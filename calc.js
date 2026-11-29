/* Convertitori Trading — calcoli (funzioni pure, testabili in Node) */
(function (g) {
  'use strict';

  // Valori standard del multiplo (serie 1-2-5)
  const STD = [];
  [-5, -4, -3, -2, -1, 0, 1, 2, 3].forEach(e => [1, 2, 5].forEach(k => STD.push(+(k * Math.pow(10, e)).toPrecision(3))));

  /**
   * Legge un numero scritto all'italiana o all'inglese.
   * ref === 'dec'  -> un punto singolo è sempre decimale (cambio, prezzi certificato, multiplo, %)
   * ref numerico   -> in caso ambiguo ("29.150") sceglie l'interpretazione più vicina a ref
   * altrimenti     -> "29.150" = 29150 (punto delle migliaia)
   */
  function parseNum(v, ref) {
    if (v == null) return NaN;
    let s = String(v).trim().replace(/[\s€$%']/g, '');
    if (!s) return NaN;
    if (s.includes(',')) {
      s = s.replace(/\./g, '').replace(',', '.');
      const n = Number(s);
      return isFinite(n) ? n : NaN;
    }
    const dots = (s.match(/\./g) || []).length;
    if (dots > 1) {
      s = s.replace(/\./g, '');
    } else if (dots === 1 && ref !== 'dec' && /^-?\d{1,3}\.\d{3}$/.test(s)) {
      const a = Number(s), b = Number(s.replace('.', ''));
      if (typeof ref === 'number' && isFinite(ref) && ref > 0) {
        return Math.abs(Math.log(Math.abs(a) / ref)) < Math.abs(Math.log(Math.abs(b) / ref)) ? a : b;
      }
      return b;
    }
    const n = Number(s);
    return isFinite(n) ? n : NaN;
  }

  function roundStd(x) {
    if (!(x > 0)) return { v: NaN, dev: Infinity };
    let best = STD[0], bd = Infinity;
    for (const c of STD) {
      const d = Math.abs(Math.log(x / c));
      if (d < bd) { bd = d; best = c; }
    }
    return { v: best, dev: Math.abs(x / best - 1) };
  }

  const sgnOf = dir => (dir === 'long' ? 1 : -1);
  const fin = x => typeof x === 'number' && isFinite(x);

  /* ---------- ETF ↔ proxy ---------- */
  function etfConvert(mode, proxyNow, etfNow, level) {
    if (!(proxyNow > 0 && etfNow > 0 && fin(level))) return { out: NaN, pct: NaN };
    if (mode === 'e2p') return { out: proxyNow * level / etfNow, pct: level / etfNow - 1 };
    return { out: etfNow * level / proxyNow, pct: level / proxyNow - 1 };
  }

  /* ---------- Turbo: calibrazione ---------- */
  // p: {dir, K, m (NaN = auto), fx, fut, spot, undFut, fxU, bid, ask}
  // fxU = il sottostante è il cambio EUR/USD: la conversione in euro usa il cambio stesso
  function calib(p) {
    const S = p.undFut || p.fxU ? p.fut : p.spot;
    p = Object.assign({}, p, { fx: p.fxU ? S : p.fx });
    const base = p.undFut || p.fxU ? 0 : p.fut - p.spot;
    const sg = sgnOf(p.dir);
    const d = sg * (S - p.K);
    const out = { S, base, d, ok: false };
    if (!(fin(S) && fin(p.K) && p.fx > 0 && fin(p.bid) && fin(p.ask) && fin(base) && p.bid >= 0 && p.ask >= p.bid)) {
      out.err = 'dati';
      return out;
    }
    if (!(d > 0)) { out.err = 'ko'; return out; }
    const mid = (p.bid + p.ask) / 2;
    if (p.m > 0) {
      out.m = p.m; out.mAuto = false; out.mDev = 0;
    } else {
      const raw = mid * p.fx / d;
      const r = roundStd(raw);
      out.m = r.v; out.mRaw = raw; out.mDev = r.dev; out.mAuto = true;
    }
    out.theo = d * out.m / p.fx;
    out.offset = p.bid - out.theo;
    out.lev = S / d;
    out.ok = true;
    return out;
  }

  // c: {dir, K, B, m, fx, fxU, offset, base}; level = livello sul grafico (future)
  function certAt(level, c) {
    const spot = level - c.base;
    const sg = sgnOf(c.dir);
    const d = sg * (spot - c.K);
    const ko = sg === -1 ? spot >= c.B : spot <= c.B;
    if (ko || !(d > 0)) return { spot, ko: true, price: 0, distB: 0 };
    const fx = c.fxU ? spot : c.fx;
    const price = Math.max(0, d * c.m / fx + c.offset);
    return { spot, ko: false, price, distB: Math.abs(c.B - spot) / spot };
  }

  function levelFromCert(price, c) {
    if (c.fxU) {
      const spot = c.K / (1 - sgnOf(c.dir) * (price - c.offset) / c.m);
      return { spot, fut: spot + c.base };
    }
    const d = (price - c.offset) * c.fx / c.m;
    const spot = c.K + sgnOf(c.dir) * d;
    return { spot, fut: spot + c.base };
  }

  /* ---------- Turbo: costi ---------- */
  // p: {dir, ask, bid, qty, cb, cs, m, fx, fut, ptsDay (punti/giorno di costo, null se ignoto), days}
  function costs(p) {
    const sg = sgnOf(p.dir);
    const r = {};
    r.ctrv = p.ask * p.qty;
    r.spreadEur = p.ask - p.bid;
    r.spreadPct = (p.ask - p.bid) / p.ask;
    r.spreadCost = (p.ask - p.bid) * p.qty;
    r.comm = (fin(p.cb) ? p.cb : 0) + (fin(p.cs) ? p.cs : 0);
    r.fin = fin(p.ptsDay) && fin(p.days) ? p.ptsDay * p.days * p.m / p.fx * p.qty : null;
    r.tot = r.spreadCost + r.comm + (r.fin || 0);
    r.totPct = r.tot / r.ctrv;
    r.bePts = (r.tot / p.qty) * p.fx / p.m;
    r.beFut = p.fut + sg * r.bePts;
    return r;
  }

  /* ---------- Finanziamento (open end) ---------- */
  // costo in punti/giorno da un tasso annuo di costo (%)
  const ptsDayFromRate = (K, ratePct) => K * ratePct / 100 / 360;

  // misura il costo dagli strike letti nel tempo: [{t, K}]
  function finMeasured(hist, dir) {
    const h = (hist || []).filter(x => fin(x.K) && fin(x.t));
    if (h.length < 2) return null;
    const a = h[0], b = h[h.length - 1];
    const days = (b.t - a.t) / 864e5;
    if (days < 0.5) return null;
    const pts = sgnOf(dir) * (b.K - a.K) / days;
    return { ptsDay: pts, ratePct: pts * 360 / a.K * 100, days };
  }

  // strike stimato: long sale col costo, short scende col costo
  function strikeEst(lastK, lastT, ptsDay, dir, now) {
    const days = (now - lastT) / 864e5;
    return lastK + sgnOf(dir) * ptsDay * days;
  }

  /* ---------- Aggiornamento posizione ---------- */
  // cur: {dir, K, B, barrEq, m, fx, offset, base, undFut, openEnd}
  // u: valori numerici del modulo {K, B, fx, fut, spot, bid}
  function updatePreview(mode, cur, u) {
    const sg = sgnOf(cur.dir);
    const und = cur.undFut || cur.fxU;
    const hasFut = fin(u.fut), hasSpot = und || fin(u.spot);
    const base = hasFut && hasSpot ? (und ? 0 : u.fut - u.spot) : cur.base;
    const S = hasFut && hasSpot ? (und ? u.fut : u.spot) : NaN;
    const fx = cur.fxU ? (fin(S) ? S : cur.fx) : (u.fx > 0 ? u.fx : cur.fx);
    const r = { K: cur.K, B: cur.B, fx, base, offset: cur.offset, m: cur.m, ok: false };

    if (mode === 'esatto') {
      if (!fin(u.K)) { r.err = 'Inserisci il nuovo strike'; return r; }
      r.K = u.K;
      r.B = cur.barrEq ? u.K : (fin(u.B) ? u.B : cur.B + (u.K - cur.K));
      if (fin(S) && fin(u.bid)) r.offset = u.bid - sg * (S - r.K) * cur.m / fx;
    } else {
      if (!(fin(S) && fin(u.bid))) {
        r.err = cur.fxU ? 'Inserisci EUR/USD e prezzo bid' : cur.undFut ? 'Inserisci future e prezzo bid' : 'Inserisci future, spot e prezzo bid';
        return r;
      }
      if (cur.openEnd) {
        const d = (u.bid - cur.offset) * fx / cur.m;
        r.K = S - sg * d;
        r.B = cur.barrEq ? r.K : cur.B + (r.K - cur.K);
      } else {
        r.offset = u.bid - sg * (S - cur.K) * cur.m / fx;
      }
    }
    r.ok = true;
    return r;
  }

  /* ---------- Commissioni e importo ---------- */
  // commissione di un ordine: gratis sopra la soglia (PRIME+), altrimenti fissa
  function commFor(value, comm, freeAbove) {
    if (!fin(comm)) return 0;
    if (fin(freeAbove) && freeAbove > 0 && fin(value) && value >= freeAbove) return 0;
    return comm;
  }
  // pezzi acquistabili con un importo, commissione compresa
  function qtyFromAmount(amount, ask, comm, freeAbove) {
    if (!(amount > 0 && ask > 0)) return NaN;
    let q = Math.floor(amount / ask + 1e-9);
    const c = commFor(q * ask, comm, freeAbove);
    if (c > 0) q = Math.floor((amount - c) / ask + 1e-9);
    return Math.max(0, q);
  }

  /* ---------- Copertura ---------- */
  // V: valore in € della posizione da coprire; pct: 0..1; beta: rapporto; S: sottostante ora;
  // fx: cambio ora; m: multiplo  -> pezzi del turbo
  function hedgeQty(V, pct, beta, S, fx, m) {
    if (!(V > 0 && S > 0 && fx > 0 && m > 0)) return NaN;
    const units = V * pct * beta * fx / S;
    return units / m;
  }

  /* ---------- Formattazione ---------- */
  const LOC = 'it-IT';
  function fmt(n, dec) {
    if (!fin(n)) return '—';
    return n.toLocaleString(LOC, { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }
  function fmtLvl(n) {
    if (!fin(n)) return '—';
    const a = Math.abs(n);
    const d = a >= 1000 ? 1 : a >= 10 ? 2 : 5;
    return n.toLocaleString(LOC, { maximumFractionDigits: d });
  }
  function fmtCert(n) {
    if (!fin(n)) return '—';
    const d = Math.abs(n) < 1 ? 3 : 2;
    return fmt(n, d);
  }
  function fmtPct(x, dec) {
    if (!fin(x)) return '—';
    const v = x * 100;
    const s = fmt(Math.abs(v), dec == null ? 2 : dec);
    return (v > 0.00001 ? '+' : v < -0.00001 ? '−' : '') + s + '%';
  }
  function fmtEur(n, signed) {
    if (!fin(n)) return '—';
    const s = fmt(Math.abs(n), 2) + ' €';
    if (!signed) return (n < 0 ? '−' : '') + s;
    return (n > 0.004 ? '+' : n < -0.004 ? '−' : '') + s;
  }
  function fmtMult(n) {
    if (!fin(n)) return '—';
    return n.toLocaleString(LOC, { maximumFractionDigits: 6 });
  }
  // per scrivere un numero in un campo (senza separatore migliaia, virgola decimale)
  function toField(n, dec) {
    if (!fin(n)) return '';
    return n.toLocaleString(LOC, { maximumFractionDigits: dec == null ? 4 : dec, useGrouping: false });
  }

  const api = {
    parseNum, roundStd, sgnOf, etfConvert, calib, certAt, levelFromCert, costs,
    ptsDayFromRate, finMeasured, strikeEst, updatePreview, commFor, qtyFromAmount, hedgeQty,
    fmt, fmtLvl, fmtCert, fmtPct, fmtEur, fmtMult, toField
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.Calc = api;
})(typeof self !== 'undefined' ? self : this);
