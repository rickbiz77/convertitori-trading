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
    if (days < 1) return null;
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


  /* =====================================================================
     MODELLO v9: strike dal KID + barriera dal broker + prezzo del grafico
     ===================================================================== */
  // p: {dir, kind:'turbo'|'mini', und:'index'|'commodity'|'fx', B, kidK, kidB, bid, ask, F, U, baseOverride}
  function model(p) {
    const sg = sgnOf(p.dir);
    const r = { ok: false, err: [] };
    const fxU = p.und === 'fx';
    let base = 0;
    if (!fxU) {
      if (fin(p.baseOverride)) base = p.baseOverride;
      else if (fin(p.U) && p.U > 0) base = p.F - p.U;
    }
    r.base = base;
    const S = p.F - base;
    r.S = S;
    let K = p.B;
    if (p.kind === 'mini') K = (fin(p.kidK) && fin(p.kidB)) ? p.kidK + (p.B - p.kidB) : NaN;
    r.K = K; r.B = p.B;
    if (!fin(p.B) || !fin(p.F) || !(p.bid > 0) || !fin(p.ask) || p.ask < p.bid || !fin(K)) return r;
    const d = sg * (S - K);
    r.d = d;
    if (!(d > 0) || sg * (S - p.B) <= 0) { r.err.push('ko'); return r; }
    const mid = (p.bid + p.ask) / 2, hs = (p.ask - p.bid) / 2;
    r.mid = mid; r.hs = hs; r.fxU = fxU; r.offset = 0; r.learned = false;
    if (fxU) {
      // sul cambio il multiplo è un numero tondo (es. 100): lo arrotondo e il resto è il premio dell'emittente
      const raw = mid * S / d, st = roundStd(raw);
      r.m = st.dev < 0.05 ? st.v : raw;
      r.offset = mid - d * r.m / S;
      r.perPoint = r.m * K / (S * S);
    } else if (fin(p.slopeOverride) && p.slopeOverride > 0) {
      // sensibilità imparata da due aggiornamenti: separa il premio dal movimento
      r.slope = p.slopeOverride; r.offset = mid - d * r.slope; r.learned = true; r.perPoint = r.slope;
    } else { r.slope = mid / d; r.perPoint = r.slope; }
    r.lev = S / d;
    r.dist = sg * (S - p.B) / S;
    const fairAtS = Sl => { const dl = sg * (Sl - K); return (fxU ? dl * r.m / Sl : dl * r.slope) + r.offset; };
    r.priceAt = Fl => {
      const Sl = Fl - base;
      if (sg * (Sl - p.B) <= 0) {
        // knock-out: turbo = 0, mini = valore residuo stimato alla barriera
        const res = p.kind === 'mini' ? Math.max(0, fairAtS(p.B) - hs) : 0;
        return { ko: true, price: res, spot: Sl, distB: 0 };
      }
      return { ko: false, price: Math.max(0, fairAtS(Sl) - hs), spot: Sl, distB: sg * (Sl - p.B) / Sl };
    };
    r.levelFromPrice = price => {
      const fair = price + hs - r.offset;
      const Sl = fxU ? K / (1 - sg * fair / r.m) : K + sg * fair / r.slope;
      return { spot: Sl, F: Sl + base };
    };
    r.ok = true;
    return r;
  }

  // Finanziamento dalle letture dello strike [{t, K}], esclusi i salti (rollover, dividendi)
  function finFromReadings(readings, dir) {
    const h = (readings || []).filter(x => fin(x.K) && fin(x.t)).slice().sort((a, b) => a.t - b.t);
    if (h.length < 2) return null;
    const sg = sgnOf(dir);
    let pts = 0, days = 0; const jumps = [];
    for (let i = 1; i < h.length; i++) {
      const dd = (h[i].t - h[i - 1].t) / 864e5;
      if (dd <= 0) continue;
      const dK = h[i].K - h[i - 1].K;
      // salto: più dello 0,2% in meno di 5 giorni (= oltre il 15% annuo) -> non è finanziamento
      if (Math.abs(dK) / h[i - 1].K > 0.002 && dd < 5) { jumps.push({ t: h[i].t, dK }); continue; }
      pts += sg * dK; days += dd;
    }
    if (days < 1) return { jumps, ptsDay: null };
    const ptsDay = pts / days;
    const ratePct = ptsDay * 360 / h[0].K * 100;
    return { ptsDay, ratePct, days, from: h[0], to: h[h.length - 1], jumps, anom: Math.abs(ratePct) > 15 };
  }

  // Wall Street aperta? (orario di New York, lun-ven 9:30-16:00)
  function nyOpen(t) {
    try {
      const f = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: 'numeric', hour12: false });
      const parts = {}; f.formatToParts(new Date(t)).forEach(x => { parts[x.type] = x.value; });
      if (parts.weekday === 'Sat' || parts.weekday === 'Sun') return false;
      const mins = (+parts.hour % 24) * 60 + (+parts.minute);
      return mins >= 570 && mins < 960;
    } catch (e) { return true; }
  }

  // Copertura: pezzi per coprire V € (ETF sullo stesso indice, o esposizione in USD se cambio)
  function hedgePieces(V, pct, beta, S, perPoint) {
    if (!(V > 0 && S > 0 && perPoint > 0)) return NaN;
    return V * pct * beta / (S * perPoint);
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
    model, finFromReadings, nyOpen, hedgePieces,
    fmt, fmtLvl, fmtCert, fmtPct, fmtEur, fmtMult, toField
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else g.Calc = api;
})(typeof self !== 'undefined' ? self : this);
