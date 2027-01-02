/* Convertitori Trading — sezione "Double entry" (calcolo + interfaccia) */
(function (g) {
  'use strict';
  const T = 1.4;          // RR totale obiettivo, fisso
  const EPS = 1e-9;
  const fin = x => typeof x === 'number' && isFinite(x);
  const avg = a => a.reduce((s, x) => s + x, 0) / a.length;

  // arrotonda lo stop verso l'ingresso (long: per eccesso, short: per difetto)
  function towardEntry(x, s, dec) {
    const f = Math.pow(10, dec);
    return s > 0 ? Math.ceil(x * f - EPS) / f : Math.floor(x * f + EPS) / f;
  }

  /* ---------- calcolo di un ingresso ----------
     e: {E, S1, tps[]}, R: rischio dell'ingresso nella valuta dello strumento
     o: {s, p1, int, dec} */
  // azioni di Op1 da vendere al TPk: parti intere, l'avanzo va sui primi TP
  function qk(q, n, k) { const b = Math.floor(q / n + 1e-9), r = Math.round(q - b * n); return b + (k < r ? 1 : 0); }
  function entryCalc(e, R, o) {
    const s = o.s, p1 = o.p1, p2 = 1 - p1, dec = o.dec;
    const n = e.tps.length, d1 = s * (e.E - e.S1);
    const gk = e.tps.map(t => s * (t - e.E)), mg = avg(gk), g1 = gk[0];
    const RR1 = mg / d1;
    const r = { E: e.E, S1: e.S1, tps: e.tps, n, d1, gk, mg, g1, RR1, R, noNeed: RR1 >= T - EPS, capped: false, noOp2: false };
    let size1, size2, d2;
    if (p1 >= 1 - EPS) {
      // solo Op1: tutto il rischio su Op1, niente Op2
      r.solo = true; r.noOp2 = true; r.noNeed = false; size2 = 0;
      if (!o.int) size1 = R / d1;
      else {
        size1 = Math.floor(R / d1 / n + EPS) * n;
        if (size1 === 0) { r.err = 'rischio troppo piccolo: servono almeno ' + n + ' azioni (una per TP)'; r.needRisk = n * d1; return r; }
      }
    } else if (!o.int) {
      const req = (T - p1 * RR1) / p2;
      d2 = req > 0 ? g1 / req : Infinity;
      if (!(d2 <= d1)) { d2 = d1; r.capped = true; }
      size1 = p1 * R / d1; size2 = p2 * R / d2;
      r.RR2req = req;
    } else {
      size1 = Math.floor(p1 * R / d1 / n + EPS) * n;
      if (size1 === 0) {
        if (n * d1 <= R + EPS) size1 = n;
        else { r.err = 'rischio troppo piccolo: con size intere servono almeno ' + n + ' pezzi per Op1 (uno per TP)'; r.needRisk = n * d1; return r; }
      }
      const G1 = size1 * mg, K1 = size1 * d1;
      if (fin(e.S2fix)) {
        // S2 scelto sul grafico: resta lì, si arrotonda solo la size di Op2
        d2 = s * (e.E - e.S2fix);
        size2 = Math.floor((R - K1) / d2 + EPS);   // il rischio che resta dopo Op1 va tutto a Op2, mai oltre
        if (size2 < 1) { size2 = 0; r.noOp2 = true; }
      } else {
      size2 = Math.floor((T * R - G1) / g1 + EPS);
      if (size2 < 1) { size2 = 0; r.noOp2 = true; d2 = NaN; }
      else {
        d2 = ((G1 + size2 * g1) / T - K1) / size2;
        if (!(d2 > 0) || d2 >= d1) {
          d2 = d1; r.capped = true;
          size2 = Math.floor((R - K1) / d1 + EPS);
          if (size2 < 1) { size2 = 0; r.noOp2 = true; }
        }
      }
      }
    }
    let S2 = NaN, d2r = NaN;
    if (!r.noOp2) {
      S2 = r.capped ? e.S1 : fin(e.S2fix) ? e.S2fix : towardEntry(e.E - s * d2, s, dec);
      d2r = s * (e.E - S2);
      if (!(d2r > 0)) { r.err = 'S2 arrotondato coincide con l\'ingresso: aumenta i decimali'; return r; }
    }
    const ov = o.ov || {};
    r.calc1 = size1; r.calc2 = size2;
    if (fin(ov.n1) && ov.n1 >= 0) { size1 = Math.round(ov.n1); r.forced = true; }
    if (!r.noOp2 && fin(ov.n2) && ov.n2 >= 0) { size2 = Math.round(ov.n2); r.forced = true; }
    if (size1 + (r.noOp2 ? 0 : size2) <= 0) { r.err = 'con 0 azioni non c\'è niente da calcolare'; return r; }
    const q1k = gk.map((_, k) => o.int ? qk(size1, n, k) : size1 / n);
    const r1 = size1 * d1, r2 = r.noOp2 ? 0 : size2 * d2r;
    const G1 = q1k.reduce((a, q, k) => a + q * gk[k], 0), G2 = r.noOp2 ? 0 : size2 * g1;
    r.q1k = q1k;
    Object.assign(r, {
      size1, size2, d2: d2r, d2exact: d2, S2,
      RR2: r.noOp2 ? NaN : g1 / d2r,
      risk1: r1, risk2: r2, risk: r1 + r2, gain1: G1, gain2: G2, gain: G1 + G2,
      RRtot: (G1 + G2) / (r1 + r2), w1: r1 / (r1 + r2), w2: r2 / (r1 + r2), R1: size1 > 0 ? G1 / r1 : NaN
    });
    // scenari, stop fermi
    const back = [];
    for (let k = 1; k < n; k++) {
      let p = G2, left = size1;
      for (let j = 0; j < k; j++) { p += q1k[j] * gk[j]; left -= q1k[j]; }
      p -= left * d1;
      back.push(p);
    }
    r.sc = {
      all: G1 + G2,
      back,
      s2: r.noOp2 ? NaN : r.capped ? -(r1 + r2) : -r2 + G1,
      stop: -(r1 + r2)
    };
    return r;
  }

  /* ---------- calcolo completo ----------
     spec: {s, one (1% in valuta conto), fx (strumento per 1 unità conto), shares[] (somma 1),
            entries[{E,S1,tps}], p1, int, dec} */
  function compute(spec) {
    const out = spec.entries.map((e, i) => entryCalc(e, spec.one * spec.shares[i] * spec.fx, Object.assign({}, spec, { ov: (spec.ov || [])[i] })));
    const ok = out.filter(r => !r.err);
    const sum = k => ok.reduce((a, r) => a + r[k], 0);
    const tot = ok.length ? {
      risk: sum('risk'), gain: sum('gain'),
      cap: ok.reduce((a, r) => a + (r.size1 + r.size2) * r.E, 0),
      sc: {
        all: ok.reduce((a, r) => a + r.sc.all, 0),
        stop: ok.reduce((a, r) => a + r.sc.stop, 0),
        s2: ok.reduce((a, r) => a + (fin(r.sc.s2) ? r.sc.s2 : r.sc.all), 0)
      }
    } : null;
    if (tot) tot.RR = tot.gain / tot.risk;
    return { entries: out, tot };
  }

  // controlla l'ordine dei livelli: long S1 < E < TP1 < TP2 ...; short il contrario
  function orderErrors(e, s, label) {
    const errs = [], bad = [];
    const lt = (a, b) => s > 0 ? a < b : a > b;
    const sopra = s > 0 ? 'sopra' : 'sotto', sotto = s > 0 ? 'sotto' : 'sopra';
    if (!lt(e.S1, e.E)) { errs.push(label + 'S1 deve stare ' + sotto + ' l\'ingresso'); bad.push('S1'); }
    if (!lt(e.E, e.tps[0])) { errs.push(label + 'TP1 deve stare ' + sopra + ' l\'ingresso'); bad.push('TP0'); }
    for (let k = 1; k < e.tps.length; k++) if (!lt(e.tps[k - 1], e.tps[k])) { errs.push(label + 'TP' + (k + 1) + ' deve stare ' + sopra + ' TP' + k); bad.push('TP' + k); }
    return { errs, bad };
  }

  const core = { T, towardEntry, entryCalc, compute, orderErrors, qk };
  if (typeof module !== 'undefined' && module.exports) { module.exports = core; return; }

  /* ================= Interfaccia ================= */
  const C = g.Calc;
  const KEY = 'convertitori-de-v1';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const N = (v, ref) => C.parseNum(v, ref);
  const CCY = { EUR: '€', USD: '$', GBP: '£', CHF: 'CHF' };

  const defaults = () => ({
    id: '', name: '',
    dir: 'long', tot: '', acc: 'EUR', ins: 'EUR', fx: '', usd: false, eEur: false, cE: '$', cL: '$', cT: '$', ov: [], wPrev: '50', commC: '0,99', commF: '250', bePct: '3', beAl: '3', stAl: '3',
    nE: 1, quota: 'eq', q: ['', '', ''], E: ['', '', ''],
    own: [false, false, false], oS1: ['', '', ''], oTP: [['', '', '', '', ''], ['', '', '', '', ''], ['', '', '', '', '']],
    S1: '', nTP: 3, TP: ['', '', '', '', ''],
    ptk: '', totAuto: true, w: '50', p1: '', s2l: '', s2lE: ['', '', ''], open: [null, null, null], size: 'int', dec: '2', near: '3', sh: [null, null, null],
    etf: false, px: '', en: '', lev: ''
  });
  // più ticker: una scheda per ticker, ognuna con i suoi dati
  const KEY2 = 'convertitori-de-v2';
  const newId = () => 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  let ST;
  try { ST = JSON.parse(localStorage.getItem(KEY2) || 'null'); } catch (e) { ST = null; }
  if (!ST || !Array.isArray(ST.list)) {
    ST = { list: [], active: null };
    try {   // dati della versione con un solo ticker
      const old = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (old && String(old.E && old.E[0] || '').trim()) { const t = Object.assign(defaults(), old, { id: newId(), name: 'Ticker 1' }); ST.list.push(t); ST.active = t.id; }
    } catch (e) { /* niente */ }
  }
  ST = Object.assign({ cap: '10000', key: '', closed: [], eq: [], px: {}, eurusd: null }, ST);
  ST.list = ST.list.map(t => { const x = Object.assign(defaults(), t); if (t.usd === undefined && x.acc !== x.ins) x.usd = true; x.acc = 'EUR';
    if (x.usd && !x.etf) { x.etf = true; x.cE = x.eEur ? '€' : '$'; x.cL = '$'; x.cT = '$'; if (!x.ptk) x.ptk = x.name; } x.usd = false; if (String(x.s2l || '').trim() && !String(x.s2lE[0] || '').trim()) { x.s2lE[0] = x.s2l; x.s2l = ''; } return x; });
  let D = ST.list.find(t => t.id === ST.active) || ST.list[0] || null;
  const save = () => { try { localStorage.setItem(KEY2, JSON.stringify(ST)); } catch (e) { /* pieno */ } };

  /* ---- componenti (stesso stile del resto dell'app) ---- */
  let deSet = false;   // rotella della Double entry aperta
  // casella con la spunta verde al posto di accendi/spegni
  const check = (act, on, label) => '<button class="tick' + (on ? ' on' : '') + '" data-da="' + act + '" role="switch" aria-checked="' + (on ? 'true' : 'false') + '" aria-label="' + label + '">' +
    (on ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>' : '') + '</button>';
  // campo delle impostazioni: quando lo cambi vale per tutti i ticker
  const gfield = (label, k, v, ph) => '<label class="f"><span class="lh"><span>' + label + '</span></span><input class="in" data-dg="' + k + '" value="' + esc(v) + '" inputmode="decimal" autocomplete="off"' + (ph ? ' placeholder="' + esc(ph) + '"' : '') + '></label>';
  function inp(k, v, o) {
    o = o || {};
    return '<input class="in" data-dk="' + k + '" value="' + esc(v) + '" inputmode="' + (o.mode || 'decimal') + '"' +
      (o.ph ? ' placeholder="' + esc(o.ph) + '"' : '') + ' autocomplete="off" autocorrect="off" spellcheck="false">';
  }
  function field(label, k, v, o) {
    o = o || {};
    return '<label class="f' + (o.cls ? ' ' + o.cls : '') + '"><span class="lh"><span>' + label + '</span></span>' + inp(k, v, o) + '</label>';
  }
  function seg(act, cur, opts, cls) {
    return '<div class="seg in-card" style="grid-template-columns:repeat(' + opts.length + ',minmax(0,1fr))">' +
      opts.map(o => '<button data-da="' + act + ':' + o[0] + '" class="' + (String(cur) === String(o[0]) ? 'on' + (cls && cls[o[0]] ? ' ' + cls[o[0]] : '') : '') + '">' + o[1] + '</button>').join('') + '</div>';
  }
  const sub2 = t => '<div class="small" style="margin:6px 0 -4px;font-weight:600;letter-spacing:.04em">' + t + '</div>';

  /* ---- lettura dei campi ---- */
  function decOf() { const d = Math.round(N(D.dec)); return d >= 0 && d <= 6 ? d : 2; }
  function p1Of() {
    if (D.w === '50') return 0.5;
    if (D.w === '60') return 0.6;
    if (D.w === 'solo') return 1;
    if (!String(D.p1 || '').trim()) return 0.5;   // vuoto = 50
    const v = N(D.p1, 'dec');
    return v >= 1 && v <= 99 ? v / 100 : NaN;
  }
  function sharesOf() {
    const n = D.nE;
    // quota uguale: ogni ingresso tiene la quota che aveva quando l'hai scritto
    if (D.quota === 'eq') return { sh: Array.from({ length: n }, (_, i) => fin(D.sh[i]) ? D.sh[i] : 1 / n) };
    const q = D.q.slice(0, n).map(x => N(x, 'dec'));
    if (q.some(x => !(x > 0))) return { err: 'Quote personalizzate: scrivi la quota di ogni ingresso.' };
    const t = q.reduce((a, b) => a + b, 0);
    if (Math.abs(t - 100) > 0.01) return { err: 'Le quote degli ingressi devono fare 100% (ora fanno ' + C.fmt(t, 2).replace(/,00$/, '') + '%).' };
    return { sh: q.map(x => x / 100) };
  }
  function fxOf() {
    return 1;
    const v = N(D.fx, 'dec');
    return v > 0 ? v : NaN;
  }
  const levOf = () => { const l = N(D.lev, 'dec'); return fin(l) && l !== 0 ? l : 1; };

  // livelli scritti dall'utente (sul proxy se la conversione ETF è accesa)
  // ingressi scritti: il primo sempre, gli altri solo se hanno il prezzo
  const filledIdx = () => Array.from({ length: D.nE }, (_, i) => i).filter(i => i === 0 || String(D.E[i] || '').trim());
  function rawEntries() {
    const out = [];
    for (const i of filledIdx()) {
      const own = D.own[i];
      const S1 = N(own && String(D.oS1[i]).trim() ? D.oS1[i] : D.S1, 'dec');
      const tps = [];
      for (let k = 0; k < D.nTP; k++) tps.push(N(own && String(D.oTP[i][k]).trim() ? D.oTP[i][k] : D.TP[k], 'dec'));
      out.push({ E: N(D.E[i], 'dec'), S1, tps, idx: i });
    }
    return out;
  }
  // proxy → ETF: con leva 1 usa la conversione già presente nell'app
  function toEtf(P) {
    const px = N(D.px, 'dec'), en = N(D.en, 'dec'), L = levOf();
    if (L === 1) return C.etfConvert('p2e', px, en, P).out;
    return en * (1 + L * (P / px - 1));
  }
  function toProxy(X) {
    const px = N(D.px, 'dec'), en = N(D.en, 'dec'), L = levOf();
    if (L === 1) return C.etfConvert('e2p', px, en, X).out;
    return px * (1 + (X / en - 1) / L);
  }

  function evaluate() {
    const errs = [], bad = new Set();
    const one = N(D.tot) * 0.01;
    if (!(one > 0)) { errs.push('Scrivi la Cifra tot rischio.'); bad.add('tot'); }
    const fx = fxOf();
    const lvlTyped = i => D.w !== 'solo' && String(D.s2lE[i] || '').trim() !== '';
    const useLvl = D.w === 'free' && lvlTyped(0);
    let p1 = useLvl ? NaN : p1Of();
    if (!useLvl && !fin(p1)) { errs.push('Peso Op1: scrivi un numero da 1 a 99.'); bad.add('p1'); }
    const shq = sharesOf();
    if (shq.err) { errs.push(shq.err); for (let i = 0; i < D.nE; i++) bad.add('q.' + i); }
    let s = D.dir === 'long' ? 1 : -1;
    const raw = rawEntries();
    raw.forEach(e => {
      const i = e.idx;
      const lab = D.nE > 1 ? 'Ingresso ' + (i + 1) + ': ' : '';
      if (!fin(e.E)) { errs.push(lab + 'manca il prezzo di ingresso.'); bad.add('E.' + i); }
      if (!fin(e.S1)) { errs.push(lab + 'manca S1.'); bad.add(D.own[i] ? 'oS1.' + i : 'S1'); }
      e.tps.forEach((t, k) => { if (!fin(t)) { errs.push(lab + 'manca TP' + (k + 1) + '.'); bad.add(D.own[i] && String(D.oTP[i][k]).trim() ? 'oTP.' + i + '.' + k : 'TP.' + k); } });
    });
    let entries = raw, etfInfo = null, conv = null;
    if (D.etf) {
      // livelli da un grafico USA: si calcola tutto in euro, sul titolo europeo
      const px = N(D.px, 'dec'), en = N(D.en, 'dec'), fxv = N(D.fx, 'dec'), L = levOf();
      etfInfo = { L, sProxy: s, mode: null, missing: !(px > 0) ? 'USA' : 'europeo' };
      if (L < 0) s = -s;   // ETF inverso: sull'ETF la direzione si gira
      let toE = null, toUsd = null;
      if (px > 0 && en > 0) { toE = toEtf; toUsd = toProxy; etfInfo.mode = 'ratio'; }
      else if (fxv > 0 && L === 1) { toE = v => v / fxv; toUsd = v => v * fxv; etfInfo.mode = 'fx'; etfInfo.fx = fxv; }
      const need = D.cE !== '€' || D.cL !== '€' || D.cT !== '€' || D.w !== 'solo' && D.s2lE.some(x => String(x || '').trim());
      if (!toE && need) { errs.push('Per convertire i dollari scrivi il prezzo USA e quello europeo di adesso, oppure il cambio nella rotella.'); bad.add(px > 0 ? 'en' : 'px'); }
      else {
        const cE = v => D.cE === '€' ? v : toE(v), cL = v => D.cL === '€' ? v : toE(v), cT = v => D.cT === '€' ? v : toE(v);
        entries = raw.map(e => ({ E: cE(e.E), S1: cL(e.S1), tps: e.tps.map(cT), idx: e.idx }));
        conv = { cL, toUsd };
      }
    }
    if (errs.length) return { errs, bad };
    // ordine dei livelli (sui prezzi su cui si calcola)
    entries.forEach(e => {
      const i = e.idx;
      const lab = (D.nE > 1 ? 'Ingresso ' + (i + 1) + ': ' : '') + (D.etf ? '(sull\'ETF) ' : '');
      const oe = orderErrors(e, s, lab);
      errs.push(...oe.errs);
      oe.bad.forEach(b => {
        if (b === 'S1') bad.add(D.own[i] && String(D.oS1[i]).trim() ? 'oS1.' + i : 'S1');
        else { const k = +b.slice(2); bad.add(D.own[i] && String(D.oTP[i][k]).trim() ? 'oTP.' + i + '.' + k : 'TP.' + k); }
      });
    });
    if (errs.length) return { errs, bad };
    // S2 scelto sul grafico, uno per ingresso
    let lvl = null;
    const sotto = s > 0 ? 'sotto' : 'sopra';
    entries = entries.map(e => {
      const i = e.idx;
      if (!lvlTyped(i)) return e;
      const raw2 = N(D.s2lE[i], 'dec'), L2 = D.etf && conv ? conv.cL(raw2) : raw2;
      const d1 = s * (e.E - e.S1), d2 = s * (e.E - L2), lab = D.nE > 1 ? ' dell\'ingresso ' + (i + 1) : '';
      if (!fin(raw2) || !(d2 > 0)) { errs.push('Stop S2' + lab + ' deve stare ' + sotto + ' l\'ingresso.'); bad.add('s2lE.' + i); return e; }
      if (!(d2 < d1)) { errs.push('Stop S2' + lab + ' deve stare tra l\'ingresso e S1.'); bad.add('s2lE.' + i); return e; }
      return Object.assign({}, e, { S2fix: L2 });
    });
    if (errs.length) return { errs, bad };
    // Libero con S2 sul grafico dell'ingresso 1: il peso lo calcola l'app
    if (useLvl) {
      const e = entries[0], L2 = e.S2fix;
      const d1 = s * (e.E - e.S1), d2 = s * (e.E - L2), gk = e.tps.map(t => s * (t - e.E));
      const RR1 = avg(gk) / d1, g1 = gk[0], RR2 = g1 / d2;
      {
        // peso che porta a RR 1,4 con S2 su quel livello; se non esiste, il peso lo scrivi tu
        const pc = Math.abs(RR2 - RR1) > EPS ? (RR2 - T) / (RR2 - RR1) : NaN;
        const auto = pc >= 0.01 && pc <= 0.99;
        if (auto) p1 = pc;
        else { const m = N(D.p1, 'dec'); p1 = m >= 1 && m <= 99 ? m / 100 : 0.5; }
        lvl = { p1, auto };
      }
    }
    const shares = entries.map(e => shq.sh[e.idx]);
    const spec = { s, one, fx: 1, shares, entries, p1, int: true, dec: decOf(), ov: entries.map(e => { const o = (D.open || [])[e.idx], v = (D.ov || [])[e.idx]; return o ? Object.assign({ n1: o.q1, n2: o.q2 }, v || {}) : v || null; }) };   // a posizione aperta le azioni sono quelle comprate
    const res = compute(spec);
    res.entries.forEach((r, j) => { r.idx = entries[j].idx; });
    const used = shares.reduce((a, b) => a + b, 0);
    const missing = Array.from({ length: D.nE }, (_, i) => i).filter(i => !entries.some(e => e.idx === i));
    return { errs, bad, res, s, fx: 1, toUsd: D.etf && conv && conv.toUsd ? conv.toUsd : null, one, p1, sh: shq.sh, etfInfo, raw, used, missing, lvl, spec };
  }

  /* ---- vista ---- */
  function view() {
    const n = D ? D.nE : 1, cur = D && D.etf ? (D.cL === '€' ? ' (€)' : ' ($)') : '', curT = D && D.etf ? (D.cT === '€' ? ' (€)' : ' ($)') : '', curE = D && D.etf ? (D.cE === '€' ? ' (€)' : ' ($)') : '';
    let h = '<div class="top"><h1>Double entry</h1>' + (D ? '<div style="display:flex;gap:8px">' +
      '<button class="ib" data-da="tk:ren" aria-label="Rinomina ticker"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg></button>' +
      '<button class="ib" data-da="tk:del" aria-label="Elimina ticker"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg></button>' +
      '<button class="ib' + (deSet ? ' on' : '') + '" data-da="deset" aria-label="Impostazioni"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg></button></div>' : '') + '</div>';
    if (D && deSet) h += '<div class="card" style="border-color:var(--acc)"><div class="ttl">Impostazioni · uguali per tutti i ticker</div><div class="g2">' +
      gfield('Cifra tot rischio' + (D.totAuto ? ' (segue equity)' : ''), 'tot', D.tot) + gfield('Cambio €/$', 'fx', D.fx, 'es. 1,17') + '</div>' +
      (!D.totAuto && fin(equityNow()) ? '<button class="lnk" data-da="totauto">Usa l\'equity del Portafoglio (' + C.fmt(equityNow(), 2) + ' €)</button>' : '') +
      '<button class="btn2" style="width:100%" data-da="fxnow">Cambio di oggi</button><div class="g2">' +
      gfield('Commissione €', 'commC', D.commC) + gfield('Gratis da €', 'commF', D.commF) + '</div><div class="g3">' +
      gfield('Sotto il TP %', 'bePct', D.bePct) + gfield('Decimali', 'dec', D.dec) + gfield('Avviso stop %', 'near', D.near) + '</div>' +
      '<div class="g2">' + gfield('Avviso pareggio %', 'beAl', D.beAl, '3') + gfield('Avviso vicino stop %', 'stAl', D.stAl, '3') + '</div></div>';
    h += '<div class="chips">' + ST.list.map(t => '<button class="chip' + (D && t.id === D.id ? ' on' : '') + '" data-da="tk:sel:' + t.id + '">' +
      '<span class="tag" style="background:' + (t.dir === 'long' ? 'var(--grn)' : 'var(--red)') + '">' + (t.dir === 'long' ? 'L' : 'S') + '</span>' + esc(t.name) + '</button>').join('') +
      '<button class="chip add" data-da="tk:new" aria-label="Nuovo ticker">+</button></div>';
    if (D && D.totAuto) { const e = equityNow(); if (fin(e)) D.tot = C.toField(Math.round(e * 100) / 100, 2); }
    if (!D) return h + '<div class="empty">Nessun ticker.<br>Tocca <b class="accc">+</b> per aggiungerne uno e scrivi il nome (es. "BSX").</div>';
    h += '<div id="de_pos" style="display:contents"></div>';
    // rischio
    h += '<div class="card"><div class="rowsb"><div class="ttl">Rischio</div>' +
      seg('dir', D.dir, [['long', 'Long'], ['short', 'Short']], { long: 'long', short: 'short' }).replace('minmax(0,1fr)', 'auto') + '</div>' +
      '<div class="kp" id="de_kp"></div><div id="de_kpe" class="small"></div>' +
      '<div style="border-top:1px solid var(--line);margin-top:4px;padding-top:10px" class="rowsb"><div class="ttl" style="margin:0">Livelli da un grafico USA?</div>' +
      check('etf', D.etf, 'Livelli da un grafico USA') + '</div>' +
      (D.etf ? '<div class="g2">' +
        field('Ticker USA', 'ptk', D.ptk, { ph: D.name || 'es. SPY', mode: 'text' }) + field('Leva ETF', 'lev', D.lev, { ph: '1' }) +
        field('Prezzo USA ora ($)', 'px', D.px) + field('Prezzo europeo ora (€)', 'en', D.en) + '</div>' +
        '<button class="btn2" style="width:100%" data-da="pxnow">Prezzo USA da Finnhub</button><div class="small" id="de_pxmsg"></div>' +
        '<div class="small" id="de_ratio"></div>' +
        '<div class="rowsb"><span class="small">Ingresso in</span>' + seg('cE', D.cE, [['$', '$'], ['€', '€']]).replace('minmax(0,1fr)', '52px') + '</div>' +
        '<div class="rowsb"><span class="small">Stop (S1 e S2) in</span>' + seg('cL', D.cL, [['$', '$'], ['€', '€']]).replace('minmax(0,1fr)', '52px') + '</div>' +
        '<div class="rowsb"><span class="small">TP in</span>' + seg('cT', D.cT, [['$', '$'], ['€', '€']]).replace('minmax(0,1fr)', '52px') + '</div>' +
        '' : '') +
      '</div>';
    // ingressi
    h += '<div class="card"><div class="rowsb"><div class="ttl">Ingressi previsti</div>' +
      '</div>' +
      seg('nE', n, [[1, '1'], [2, '2'], [3, '3']]) +
      (n > 1 ? '<div class="small">Scrivi solo gli ingressi che hai. Gli altri li aggiungi quando arrivano.</div>' : '');
    if (n > 1) h += '<div class="small" style="margin-bottom:-4px">Quota di rischio per ingresso</div>' + seg('quota', D.quota, [['eq', 'Uguale'], ['cus', 'Personalizzata']]);
    for (let i = 0; i < n; i++) {
      const cus = n > 1 && D.quota === 'cus';
      h += '<div class="' + (cus ? 'g2' : '') + '">' + field((n > 1 ? 'Ingresso ' + (i + 1) + (i ? ' (quando arriva)' : '') : 'Prezzo di ingresso') + curE, 'E.' + i, D.E[i]) +
        (cus ? field('Quota %', 'q.' + i, D.q[i], { ph: C.fmt(100 / n, 2) }) : '') + '</div>';
      if (n > 1) {
        h += '<button class="lnk" data-da="own:' + i + '">' + (D.own[i] ? '▾ S1 e TP propri dell\'ingresso ' + (i + 1) : '▸ S1 e TP diversi per l\'ingresso ' + (i + 1)) + '</button>';
        if (D.own[i]) {
          h += '<div class="g3">' + field('S1', 'oS1.' + i, D.oS1[i], { ph: D.S1 || 'come sotto' });
          for (let k = 0; k < D.nTP; k++) h += field('TP' + (k + 1), 'oTP.' + i + '.' + k, D.oTP[i][k], { ph: D.TP[k] || 'come sotto' });
          h += '</div><div class="small">Campi vuoti = uguali ai livelli comuni.</div>';
        }
      }
    }
    h += '</div>';
    // stop e TP
    h += '<div class="card"><div class="ttl">Stop e TP' + (n > 1 ? ' (per tutti gli ingressi)' : '') + '</div>' +
      field('Stop S1' + cur, 'S1', D.S1) +
      (D.w !== 'solo' ? (n > 1 ? '<div class="g3">' : '') + Array.from({ length: n }, (_, i) => field((n > 1 ? 'Stop S2 ingr. ' + (i + 1) : 'Stop S2') + cur, 's2lE.' + i, D.s2lE[i], { ph: 'lo calcola l\'app' })).join('') + (n > 1 ? '</div>' : '') : '') +
      '<div class="small" style="margin-bottom:-4px">Numero di TP</div>' + seg('nTP', D.nTP, [[1, '1'], [2, '2'], [3, '3'], [4, '4'], [5, '5']]) +
      '<div class="g3">';
    for (let k = 0; k < D.nTP; k++) h += field('TP' + (k + 1) + curT, 'TP.' + k, D.TP[k]);
    h += '</div>' + (D.nTP > 1 ? '<button class="btn2" data-da="eqtp" style="width:100%">TP equidistanti</button><div class="small">Li calcola dall\'ingresso 1 e dall\'ultimo TP.</div>' : '') +
      '</div>';
    // operazioni
    h += '<div class="card"><div class="ttl">Operazioni</div>' + seg('mode', D.w === 'solo' ? 'solo' : 'dbl', [['dbl', 'Op1 + Op2'], ['solo', 'Solo Op1']]) +
      (D.w !== 'solo' ? '<div class="small" style="margin-bottom:-4px">Pesi Op1 / Op2</div>' + seg('w', D.w, [['50', '50/50'], ['60', '60/40'], ['free', 'Libero']]) : '') +
      (D.w === 'free' ? '<div class="g2">' + field('Peso Op1 (1-99)', 'p1', D.p1, { ph: '50' }) + '<label class="f"><span class="lh"><span>Peso Op2</span></span><input class="in ro" id="de_p2" readonly tabindex="-1"></label></div>' +
        '<div class="small" id="de_lvlh"></div>' : '') +
      '<div class="small">' + (D.w === 'solo' ? 'Solo Op1: tutto il rischio su Op1, stop S1, vende in parti uguali su tutti i TP.' : 'Op1 (lenta): stop S1, vende in parti uguali su tutti i TP. Op2 (aggressiva): stop S2, vende tutto al TP1.') + '</div></div>';
    // con una posizione aperta: Posizione aperta, Risultato e Cifre in alto; il piano sotto "Modifica piano"
    const hasOpen = (D.open || []).some((o, i) => o && i < D.nE), mk = '<div id="de_pos" style="display:contents"></div>';
    if (hasOpen) {
      const cut = h.indexOf(mk) + mk.length, head = h.slice(0, cut), plan = h.slice(cut);
      h = head + '<div id="de_err" class="warnbox"></div><div id="de_out"></div>' +
        '<button class="btn2" style="width:100%;margin-top:4px" data-da="mp">' + (DE._mp ? 'Chiudi piano' : 'Modifica piano ✎') + '</button>' + (DE._mp ? plan : '');
    } else {
    // risultati
    h += '<div id="de_err" class="warnbox"></div>';
    h += '<div id="de_out"></div>';
    }
    h += '<div class="small" style="text-align:center;margin:14px 0 4px">Calcolatore, non è un consiglio di investimento.</div>';
    return h;
  }
  function ccySel(k, v) {
    return '<select class="in" data-dk="' + k + '">' + Object.keys(CCY).map(c => '<option' + (c === v ? ' selected' : '') + '>' + c + '</option>').join('') + '</select>';
  }

  /* ---- posizione aperta: quello che succede dopo l'acquisto ---- */
  // commissione di un ordine (valore nella valuta dello strumento), restituita nella stessa valuta
  function commOf(o, v) {
    const c = N(D.commC, 'dec'), f = N(D.commF);
    const cc = fin(c) && c >= 0 ? c : 0.99, ff = fin(f) && f >= 0 ? f : 250;
    return Math.abs(v) / o.fx < ff ? cc * o.fx : 0;
  }
  function posState(o) {
    const st = { rem1: o.q1, rem2: o.q2, stop1: o.S1, stop2: o.S2, real: 0, tp: 0, log: [] };
    // acquisto: due ordini (Op1 e Op2)
    const cb = commOf(o, o.q1 * o.E) + (o.q2 > 0 ? commOf(o, o.q2 * o.E) : 0);
    st.real -= cb; st.cb = cb; st.log.push({ t: o.t, txt: 'aperto: ' + (o.q1 + o.q2) + ' azioni a %E · comm. ' + 'C' + cb });
    o.ev.forEach(x => {
      if (x.type === 'tp') {
        const k = st.tp, last = k === o.n - 1;
        let sell1 = last ? st.rem1 : Math.min(st.rem1, qk(o.q1, o.n, k)), sell2 = st.rem2;
        if (fin(x.q)) { sell2 = Math.min(x.q, st.rem2); sell1 = Math.min(x.q - sell2, st.rem1); }
        const q = sell1 + sell2;
        const g = q * o.s * (o.tps[k] - o.E), c = q > 0 ? commOf(o, q * o.tps[k]) : 0;
        st.real += g - c; st.rem1 -= sell1; st.rem2 -= sell2; st.tp++;
        st.log.push({ t: x.t, txt: 'TP' + (k + 1) + ' preso: venduti ' + q + ' a %T' + k + ' · G' + g + ' · comm. C' + c });
      } else if (x.type === 'stop') { st['stop' + x.op] = x.v; st.log.push({ t: x.t, txt: 'stop Op' + x.op + ' a %V' + x.v }); }
      else if (x.type === 'sl') {
        const r = st['rem' + x.op], L = st['stop' + x.op], g = r * o.s * (L - o.E), c = r > 0 ? commOf(o, r * L) : 0;
        st.real += g - c; st['rem' + x.op] = 0;
        st.log.push({ t: x.t, txt: 'stop Op' + x.op + ' preso: venduti ' + r + ' a %V' + L + ' · G' + g + ' · comm. C' + c });
      }
    });
    // uscita agli stop (ogni operazione è un ordine)
    const exitAt = (rem, L) => rem > 0 ? rem * o.s * (L - o.E) - commOf(o, rem * L) : 0;
    st.exitAt = exitAt;
    st.atStop = st.real + exitAt(st.rem1, st.stop1) + exitAt(st.rem2, st.stop2);
    // da adesso: i TP rimasti
    let all = st.real, r1 = st.rem1, r2 = st.rem2;
    const sells = [];
    for (let k = st.tp; k < o.n; k++) {
      const s1 = k === o.n - 1 ? r1 : Math.min(r1, qk(o.q1, o.n, k)), s2 = r2, q = s1 + s2;
      sells.push({ k, sell: q });
      all += q * o.s * (o.tps[k] - o.E) - (q > 0 ? commOf(o, q * o.tps[k]) : 0); r1 -= s1; r2 -= s2;
    }
    st.all = all; st.sells = sells;
    // da adesso: arriva al TPk e poi tornano gli stop
    st.back = [];
    let real = st.real; r1 = st.rem1; r2 = st.rem2;
    for (let k = st.tp; k < o.n - 1; k++) {
      const s1 = Math.min(r1, qk(o.q1, o.n, k)), s2 = r2, q = s1 + s2;
      real += q * o.s * (o.tps[k] - o.E) - (q > 0 ? commOf(o, q * o.tps[k]) : 0); r1 -= s1; r2 -= s2;
      st.back.push({ k, v: real + exitAt(r1, st.stop1) + exitAt(r2, st.stop2) });
    }
    st.closed = st.rem1 <= 0 && st.rem2 <= 0;
    return st;
  }
  // risultato dell'ingresso se scatta lo stop di op messo a v
  function resultIf(o, st, op, v) {
    // incassato + questa operazione chiusa a v (l'altra, se è ancora aperta, non si conta)
    return st.real + st.exitAt(st['rem' + op], v);
  }
  // pareggio: le azioni rimaste escono a 0, commissione della vendita compresa
  function beStop(o, st, op, dec) {
    const rem = st['rem' + op];
    if (!(rem > 0)) return NaN;
    // pareggio vero: prezzo di ingresso + la commissione della vendita
    const entry = towardEntry(o.E + o.s * commOf(o, rem * o.E) / rem, o.s, dec);
    if (st.tp < 2) return entry;
    // segue i TP: dal TP2 in poi va una % sotto il TP precedente, mai sotto l'ingresso
    const pc = N(D.bePct, 'dec'), m = (fin(pc) && pc >= 0 ? pc : 3) / 100, f = Math.pow(10, dec);
    const lvl = Math.round(o.tps[st.tp - 2] * (1 - o.s * m) * f) / f;
    return o.s * (lvl - entry) > 0 ? lvl : entry;
  }
  // stop a 0 €: tutto l'ingresso chiude a 0, commissioni comprese
  function zeroStop(o, st, op, dec) {
    const rem = st['rem' + op];
    if (!(rem > 0)) return NaN;
    const other = op === 1 ? st.exitAt(st.rem2, st.stop2) : st.exitAt(st.rem1, st.stop1);
    const z = towardEntry(o.E - o.s * (st.real + other - commOf(o, rem * o.E)) / rem, o.s, dec);
    const orig = op === 1 ? o.S1 : o.S2;   // mai più largo dello stop di partenza
    return fin(orig) && o.s * (z - orig) < 0 ? orig : z;
  }
  function posView(i, o, money, pr0, sz) {
    const st = posState(o), dec = decOf(), toAcc = x => x / o.fx;
    const uk = fin(o.uk) ? o.uk : o.etf && o.etf.lev === 1 && o.etf.en0 > 0 ? o.etf.px0 / o.etf.en0 : NaN;
    const pr = v => pr0(v) + (fin(uk) ? ' <span class="small">(' + pr0(v * uk) + ' $)</span>' : '');
    const cl = x => x >= 0 ? 'okc' : 'redc', sg = x => (x > 0.004 ? '+' : x < -0.004 ? '−' : '') + money(Math.abs(toAcc(x)));
    const day = t => new Date(t).toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' });
    let h = '<div class="card" style="border-color:var(--acc)"><div class="rowsb"><div class="ttl">Posizione aperta' + (D.nE > 1 ? ' · ingresso ' + (i + 1) : '') + '</div>' +
      '<span class="small">dal ' + day(o.t) + ' a ' + pr(o.E) + '</span></div>';
    if (!autoOk(o) && !st.closed) h += '<label class="f"><span class="lh"><span>Prezzo corrente €</span></span><input class="in" data-pmi="' + i + '" value="' + esc(o.pxMan || '') + '" placeholder="scrivi il prezzo" inputmode="decimal" autocomplete="off"></label>';
    { const pe = priceEur(o), rem = st.rem1 + st.rem2; if (fin(pe) && rem > 0) { const nowPl = st.real + rem * o.s * (pe - o.E); h += '<div class="rowsb"><span>Ora (' + C.fmt(pe, 2) + ' € · ' + (autoOk(o) ? 'da Finnhub' : 'scritto da te') + ')</span><b class="mono ' + colr(nowPl / o.fx) + '" style="font-size:18px">' + sgE(nowPl / o.fx) + '</b></div>'; } }

    alertsOf(o, st).forEach(x => { h += alertHtml(x, D.id + ':' + i, false); });
    h += '<div class="kp"><div class="k">Incassato<b class="' + cl(st.real) + '">' + sg(st.real) + '</b></div>' +
      '<div class="k">Se scattano gli stop<b class="' + cl(st.atStop) + '">' + sg(st.atStop) + '</b></div>' +
      '<div class="k">Se prende i TP rimasti<b class="' + cl(st.all) + '">' + sg(st.all) + '</b></div></div>';
    if (st.closed) h += '<div class="small" style="color:var(--tx)">Posizione chiusa. Risultato: <b class="' + cl(st.real) + '">' + sg(st.real) + '</b></div>';
    [[1, 'Op1', st.rem1, st.stop1], [2, 'Op2', st.rem2, st.stop2]].forEach(([op, name, rem, stop]) => {
      if (!(rem > 0)) return;
      const be = beStop(o, st, op, dec), z = zeroStop(o, st, op, dec);
      const btn = (act, lab, v) => '<button class="bebtn" data-da="po:' + act + ':' + i + ':' + op + '"><b>' + lab + '</b><span class="mono">' + pr(v) + '</span><span class="small">se scatta: <span class="' + cl(resultIf(o, st, op, v)) + '">' + sg(resultIf(o, st, op, v)) + '</span></span></button>';
      h += '<div class="deo"><div class="rowsb"><b>' + name + ' · ' + sz(rem) + ' azioni</b><button class="btn2" style="height:30px" data-da="po:sl:' + i + ':' + op + '">Stop preso</button></div>' +
        '<label class="f"><span class="lh"><span>Stop attuale €' + (fin(uk) ? ' (' + pr0(stop * uk) + ' $)' : '') + '</span></span><input class="in" data-pk="' + i + ':' + op + '" value="' + esc(C.fmt(stop, dec)) + '" inputmode="decimal" autocomplete="off"></label>' +
        // prima del TP1 non si tocca niente; dopo il TP1: pareggio e stop a 0 €; dopo il TP2 e oltre: stop al TP precedente e pareggio
        (st.tp >= 1 ? '<div class="g2">' + btn('be', 'Stop a pareggio', be) + (fin(z) ? btn('zero', 'Stop a 0 €', z) : '') + '</div>' : '') + '</div>';
    });
    if (!st.closed && st.tp < o.n) {
      h += '<div class="deo"><b>Prossime vendite</b><div class="mono" style="font-size:13px;line-height:1.6">' +
        st.sells.map(x => 'TP' + (x.k + 1) + ' ' + pr(o.tps[x.k]) + ': ' + (o.s > 0 ? 'vendi ' : 'ricompra ') + sz(x.sell) + ' azioni').join('<br>') + '</div>' +
        (DE._tpe === i ? (function () {
          const k = st.tp, q = st.sells[0].sell, t = o.tps[k];
          return '<div style="border:1px solid var(--acc);border-radius:10px;padding:10px;margin-top:8px"><b>TP' + (k + 1) + ' preso a ' + pr(t) + '</b>' +
            '<div class="g2" style="margin-top:6px"><label class="f"><span class="lh"><span>Azioni vendute</span></span><input class="in" id="de_tpq" value="' + q + '" inputmode="numeric" autocomplete="off"></label>' +
            '<label class="f"><span class="lh"><span>Cifra €</span></span><input class="in" id="de_tpc" value="' + C.toField(Math.round(q * t * 100) / 100, 2) + '" inputmode="decimal" autocomplete="off"></label></div>' +
            '<div class="small">Con la cifra l\'app calcola le azioni intere.</div>' +
            '<div class="g2" style="margin-top:6px"><button class="btn2" data-da="po:tpx:' + i + '">Annulla</button><button class="btn" data-da="po:tpok:' + i + '">Registra</button></div></div>';
        })() : '<button class="btn" style="width:100%;margin-top:6px" data-da="po:tpe:' + i + '">TP' + (st.tp + 1) + ' preso</button>') + '</div>';
      const row = (lab, v) => '<div class="tr" style="grid-template-columns:2fr 1fr;font-size:12px"><span style="font-family:-apple-system,system-ui,sans-serif">' + lab + '</span><span class="r ' + cl(v) + '">' + sg(v) + '</span></div>';
      h += '<div class="deo"><b>Cosa succede da adesso</b><div class="tbl">' + row('Prende i TP rimasti', st.all) +
        st.back.map(b => row('TP' + (b.k + 1) + ', poi tornano gli stop', b.v)).join('') + row('Scattano gli stop', st.atStop) + '</div></div>';
    }
    const fmtLog = txt => txt.replace(/%E/g, pr(o.E)).replace(/%T(\d)/g, (m, k) => pr(o.tps[+k])).replace(/%V(-?[\d.e+-]+)/g, (m, v) => pr(+v))
      .replace(/G(-?[\d.e+-]+)/g, (m, v) => sg(+v)).replace(/C(-?[\d.e+-]+)/g, (m, v) => money(toAcc(+v)));
    h += '<div class="deo"><div class="rowsb"><b>Storico</b>' + (o.ev.length ? '<button class="btn2" style="height:30px" data-da="po:undo:' + i + '">Annulla ultima</button>' : '') + '</div>' +
      '<div class="small" style="line-height:1.7">' + st.log.map(l => day(l.t) + ' · ' + fmtLog(l.txt)).join('<br>') + '</div>' +
      (st.closed ? '<button class="btn2" style="width:100%" data-da="po:arch:' + i + '">Archivia (il risultato resta nel Portafoglio)</button>'
        : '<button class="lnk" data-da="po:del:' + i + '" style="color:var(--red)">Togli questa posizione</button>') + '</div>';
    return h + '</div>';
  }

  /* ---- risultati ---- */
  function outputs() {
    if (!D || !$('de_out')) return;
    const dec = decOf();
    const money = x => fin(x) ? C.fmt(x, 2) + ' ' + CCY[D.acc] : '—';
    const pr = x => fin(x) ? C.fmt(x, dec) : '—';
    const sz = x => fin(x) ? C.fmt(x, 0) : '—';
    const rr = x => fin(x) ? C.fmt(x, 2) : '—';
    if ($('de_ratio')) { const px = N(D.px, 'dec'), en = N(D.en, 'dec'); $('de_ratio').textContent = px > 0 && en > 0 ? 'Rapporto: 1 $ sul titolo USA = ' + C.fmt(en / px, 4) + ' € sul titolo europeo.' : ''; }
    const ev = evaluate(); DE._last = ev.res ? ev : null;
    const useLvl = D.w === 'free' && String(D.s2lE[0] || '').trim() !== '';
    const pin = document.querySelector('[data-dk="p1"]');
    if (pin) {
      const auto = useLvl && ev.lvl && ev.lvl.auto;
      pin.readOnly = auto; pin.classList.toggle('ro', auto);
      if (auto) pin.value = C.fmt(ev.lvl.p1 * 100, 1);
      else if (document.activeElement !== pin && pin.value !== D.p1) pin.value = D.p1;
    }
    const pEff = useLvl ? (ev.lvl ? ev.lvl.p1 : NaN) : p1Of();
    const pAuto = !!(ev.lvl && ev.lvl.auto);
    if ($('de_lvlh')) $('de_lvlh').textContent = useLvl && ev.lvl && !pAuto
      ? 'Con S2 a questo livello nessun peso dà esattamente RR 1,4: il peso di Op1 lo scrivi tu (vuoto = 50). L\'RR vero è nel risultato.'
      : 'Se scrivi lo Stop S2' + (D.nE > 1 ? ' dell\'ingresso 1' : '') + ', il peso lo calcola l\'app per arrivare a RR 1,4.' + (D.nE > 1 ? ' Lo usa per tutti gli ingressi.' : '');
    if ($('de_p2')) $('de_p2').value = fin(pEff) ? C.fmt(100 - pEff * 100, pAuto ? 1 : 0) : '';
    // riquadro rischio
    const one = N(D.tot) * 0.01, shq = sharesOf(), p1 = pEff;

    if (one > 0 && fin(p1)) {
      const per = shq.sh || Array(D.nE).fill(1 / D.nE);
      const k = (l, v) => '<div class="k">' + l + '<b>' + v + '</b></div>';
      let kp = k('1%', money(one));
      if (D.quota === 'eq' || D.nE === 1) { const r0 = one * (shq.sh ? shq.sh[0] : 1 / D.nE); kp += k('Per ingresso', money(r0)) + k('Op1', money(r0 * p1)) + k('Op2', money(r0 * (1 - p1))); }
      if ($('de_kp')) $('de_kp').innerHTML = kp;
      if ($('de_kpe')) $('de_kpe').innerHTML = D.quota === 'cus' && D.nE > 1 ? per.map((x, i) => 'Ingresso ' + (i + 1) + ': ' + money(one * x) + ' · Op1 ' + money(one * x * p1) + ' · Op2 ' + money(one * x * (1 - p1))).join('<br>') : '';
    } else if ($('de_kp')) { $('de_kp').innerHTML = ''; $('de_kpe').innerHTML = ''; }

    document.querySelectorAll('[data-dk]').forEach(el => { el.style.borderColor = ev.bad.has(el.dataset.dk) ? 'var(--red)' : ''; });
    const warn = [];
    if (!ev.res) {
      if ($('de_pos')) $('de_pos').innerHTML = (D.open || []).map((o, i) => o && i < D.nE ? posView(i, o, money, pr, sz) : '').join('');
      $('de_err').innerHTML = ev.errs.map(x => '<div>⚠︎ ' + esc(x) + '</div>').join('');
      $('de_out').innerHTML = '';
      return;
    }
    const R = ev.res, fx = ev.fx, multi = D.nE > 1, s = ev.s;
    const toAcc = x => x / fx;
    R.entries.forEach((e, i) => {
      const lab = multi ? 'Ingresso ' + (e.idx + 1) + ': ' : '';
      if (e.err) { warn.push(lab + e.err + (e.needRisk ? ' (rischio minimo ' + money(toAcc(e.needRisk)) + ').' : '.')); return; }
      if (e.noNeed && !e.solo) warn.push(lab + 'Op1 da sola fa già RR ' + C.fmt(e.RR1, 2) + ': la seconda operazione non serve per arrivare a 1,4.');
      if (e.capped && !e.noOp2) warn.push(lab + 'obiettivo già superato: S2 uguale a S1.');
      if (e.noOp2 && !e.solo) warn.push(lab + 'con size intere Op2 non ha nemmeno 1 pezzo: non c\'è.');
      const near = N(D.near, 'dec');
      if (!e.noOp2 && fin(near) && e.d2 / e.E * 100 < near) warn.push(lab + 'S2 a ' + C.fmt(e.d2 / e.E * 100, 2) + '% dall\'ingresso: stop molto vicino, scatta facilmente.');
      for (let j = 0; j < i; j++) {
        const p = R.entries[j];
        if (!p.err && !p.noOp2 && s * (e.E - p.S2) <= 0) warn.push(lab + 'quando arrivi qui, Op2 dell\'ingresso ' + (p.idx + 1) + ' è già andata in stop.');
      }
    });
    if (ev.used > 1 + 1e-9) warn.push('Con gli ingressi scritti rischi ' + money(ev.one * ev.used) + ', oltre l\'1% (' + money(ev.one) + ').');
    if (R.tot && toAcc(R.tot.cap) > N(D.tot)) warn.push('Capitale investito (' + money(toAcc(R.tot.cap)) + ') maggiore della Cifra tot rischio.');
    if (D.etf && ev.etfInfo.mode === 'fx') warn.push('Conversione con il cambio ' + C.fmt(ev.etfInfo.fx, 4) + ': manca il prezzo ' + ev.etfInfo.missing + ' di adesso.');
    if (D.etf && ev.etfInfo.L !== 1) warn.push('ETF ' + (ev.etfInfo.L < 0 ? 'inverso' : 'a leva') + ': i livelli convertiti sono approssimati.');
    if (D.etf && ev.etfInfo.L < 0) warn.push('ETF inverso: sull\'ETF la direzione è ' + (s > 0 ? 'long (lo compri)' : 'short') + '.');
    $('de_err').innerHTML = warn.map(x => '<div>⚠︎ ' + esc(x) + '</div>').join('');
    if (!R.tot) { $('de_out').innerHTML = ''; return; }

    const ok = R.entries.map(e => ({ e, i: e.idx })).filter(x => !x.e.err);
    // Modifica piano: quello che cambi qui aggiorna anche la posizione aperta
    if (DE._mp) {
      // si confronta quello che scrivi (prezzo, stop, TP, S2 dal grafico, azioni cambiate a mano), non il piano ricalcolato
      const ovq = (i, n) => { const v = ((D.ov || [])[i] || {})['n' + n]; return fin(v) ? v : null; };
      const sig = (se, i) => ({ E: se.E, S1: se.S1, S2: fin(se.S2fix) ? se.S2fix : NaN, tps: se.tps.join('|'), q1: ovq(i, 1), q2: ovq(i, 2) });
      const base = DE._mpBase || {}, now = {};
      (ev.spec.entries || []).forEach(se => {
        const i = se.idx, e = R.entries.find(x => x.idx === i) || {};
        now[i] = sig(se, i);
        const o = (D.open || [])[i], b = base[i];
        if (!o || !b) return;
        const c = now[i], t = Date.now();
        if (c.E !== b.E) o.E = c.E;
        if (c.tps !== b.tps) o.tps = se.tps.slice();
        if (c.q1 !== b.q1 && c.q1 !== null) o.q1 = c.q1;
        if (c.q2 !== b.q2 && c.q2 !== null) o.q2 = c.q2;
        void e;
        [[1, 'S1'], [2, 'S2']].forEach(([op, k]) => {
          if (c[k] === b[k] || !fin(c[k]) || (op === 2 && !(o.q2 > 0))) return;
          o[k] = c[k];
          const last = o.ev[o.ev.length - 1];
          if (last && last.type === 'stop' && last.op === op && last.plan) last.v = c[k]; else o.ev.push({ t, type: 'stop', op, v: c[k], plan: true });
        });
      });
      DE._mpBase = now; save();
    }
    const s2txt = e => e.noOp2 ? '—' : pr(e.S2) + (D.etf ? ' <span class="small">(proxy ' + pr(toProxy(e.S2)) + ')</span>' : '');
    // posizioni aperte: in cima alla pagina, subito sotto i ticker
    let ph = '';
    (D.open || []).forEach((o, i) => { if (o && i < D.nE) ph += posView(i, o, money, pr, sz); });
    if ($('de_pos')) $('de_pos').innerHTML = ph;
    let h = '';
    // in alto, grandi
    h += '<div class="card cost"><div class="ttl">' + ((D.open || []).some(Boolean) ? 'Risultato' : 'Risultato') + '</div>';
    h += '<div class="rowsb" style="align-items:baseline"><span>RR totale</span><b class="mono" style="font-size:28px;color:var(--tx)">' + rr(R.tot.RR) + '</b></div>';
    if (!multi) {
      const e = ok[0].e;
      h += '<div class="kp"><div class="k">RR1<b>' + rr(e.RR1) + '</b></div><div class="k">RR2<b>' + rr(e.RR2) + '</b></div><div class="k">S2<b>' + pr(e.S2) + '</b></div></div>';
      if (D.etf && !e.noOp2 && ev.toUsd) h += '<div class="small">S2 sul grafico USA: ' + pr(ev.toUsd(e.S2)) + ' $</div>';
    } else {
      h += '<div class="tbl"><div class="tr h" style="grid-template-columns:1fr 1fr 1fr 1.4fr 1fr"><span>Ingr.</span><span>RR1</span><span>RR2</span><span>S2</span><span class="r">RR tot</span></div>' +
        ok.map(x => '<div class="tr" style="grid-template-columns:1fr 1fr 1fr 1.4fr 1fr"><span>' + (x.i + 1) + '</span><span>' + rr(x.e.RR1) + '</span><span>' + rr(x.e.RR2) + '</span><span>' + s2txt(x.e) + '</span><span class="r">' + rr(x.e.RRtot) + '</span></div>').join('') + '</div>';
    }
    if (ev.missing.length) h += '<div class="small" style="color:var(--tx)">' + (ev.missing.length === 1 ? 'Ingresso ' : 'Ingressi ') + ev.missing.map(i => i + 1).join(' e ') + ' non ancora ' + (ev.missing.length === 1 ? 'inserito' : 'inseriti') + ': restano ' + money(ev.one * Math.max(0, 1 - ev.used)) + ' di rischio.</div>';
    h += '<div class="kp"><div class="k">Rischio totale<b>' + money(toAcc(R.tot.risk)) + '</b></div><div class="k">Se va tutto bene<b class="okc">' + money(toAcc(R.tot.gain)) + '</b></div><div class="k">Capitale investito<b>' + money(toAcc(R.tot.cap)) + '</b></div></div>';
    const pw = ok.map(x => x.e).filter(e => !e.noOp2);
    if (pw.length) {
      const w1 = R.tot.risk ? ok.reduce((a, x) => a + x.e.risk1, 0) / R.tot.risk : NaN;
      h += '<div class="small">Pesi veri Op1/Op2: ' + C.fmt(w1 * 100, 1) + ' / ' + C.fmt(100 - w1 * 100, 1) + (D.etf ? ' · prezzi in € sul titolo europeo' : '') + '</div>';
    }
    h += '</div>';

    // cifre da inserire: prezzi in euro, per la borsa europea
    const prEu = v => pr(v) + ' €';
    const prE = v => pr(v) + ' €' + (ev.toUsd ? ' <span class="small">(' + pr(ev.toUsd(v)) + ' $)</span>' : '');
    const act = s > 0 ? 'Compra' : 'Vendi';
    const openBtn = i => (D.open || [])[i] ? '<div class="small" style="color:var(--acc)">✓ Aperta: la segui in "Posizione aperta" in alto.</div>'
      : '<button class="btn" style="width:100%;margin-top:8px" data-da="po:open:' + i + '">Ho comprato' + (multi ? ' l\'ingresso ' + (i + 1) : '') + '</button>';
    const rows = [];
    ok.forEach(({ e, i }) => {
      const tp1 = e.tps.map((t, k) => 'TP' + (k + 1) + ' ' + prE(t) + ' × ' + sz(e.q1k[k]));
      rows.push({ i, n: 1, calc: e.calc1, op: 'Op1', size: e.size1, price: e.E, stop: e.S1, tp: tp1, risk: e.risk1, gain: e.gain1 });
      if (!e.noOp2) rows.push({ i, n: 2, calc: e.calc2, op: 'Op2', size: e.size2, price: e.E, stop: e.S2, tp: ['TP1 ' + prE(e.tps[0]) + ' × ' + sz(e.size2)], risk: e.risk2, gain: e.gain2 });
    });
    const rowText = r => (multi ? 'Ingresso ' + (r.i + 1) + ' · ' : '') + r.op + ' · ' + act + ' ' + sz(r.size) + ' a ' + pr(r.price) + ' · Stop ' + pr(r.stop) + ' · ' + r.tp.join(' · ') + ' · Rischio ' + money(toAcc(r.risk)) + ' · Guadagno ' + money(toAcc(r.gain));
    DE._rows = rows.map(rowText);
    const cifA = h.length;
    h += '<div class="card"><div class="ttl">Cifre da inserire</div>' +
      '<div class="small">' + rows.length + ' ordini di apertura.</div>';
    rows.forEach((r, j) => {
      const cash = r.size * r.price / fx;
      h += '<div class="deo"><b>' + (multi ? 'Ingresso ' + (r.i + 1) + ' · ' : '') + r.op + '</b>' +
        (function () {
          const key = r.i + '.' + r.n, locked = (D.open || [])[r.i] && !DE._mp, editing = DE._ove === key;
          const txt = '<b>' + sz(r.size) + ' azioni</b> · <b>' + money(cash) + '</b>';
          let x = '<div style="font-size:15px"><span class="' + (s > 0 ? 'okc' : 'redc') + '" style="font-weight:700">' + act + ':</span> ' +
            (locked ? txt : '<button class="lnk" style="font-size:15px;color:var(--tx);padding:0" data-da="ove:' + (editing ? '' : key) + '">' + txt + ' <span class="accc">✎</span></button>') + '</div>';
          if (editing && !locked) x += '<div class="g2" style="margin-top:6px">' +
            '<label class="f"><span class="lh"><span>Azioni</span></span><input class="in" data-ov="' + key + '" value="' + sz(r.size) + '" inputmode="numeric" autocomplete="off"></label>' +
            '<label class="f"><span class="lh"><span>Cifra €</span></span><input class="in" data-ove="' + key + '" value="' + C.toField(Math.round(cash * 100) / 100, 2) + '" inputmode="decimal" autocomplete="off"></label></div>' +
            '<div class="small">Con la cifra l\'app calcola le azioni intere che ci stanno.</div>';
          if (r.size !== r.calc) x += '<div class="small accc">' + ((D.open || [])[r.i] ? 'Azioni comprate (col piano di adesso sarebbero ' + sz(r.calc) + ')' : 'Modificato da te (calcolo: ' + sz(r.calc) + ' azioni) · <button class="lnk" data-da="ovx:' + key + '">torna al calcolo</button>') + '</div>' +
            '<div class="small accc">⚠︎ ' + (function () {
              const e = R.entries.find(y => y.idx === r.i), w = [];
              w.push('rischio di questo ingresso ' + money(toAcc(e.risk)) + ' = ' + C.fmt(toAcc(e.risk) / N(D.tot) * 100, 2) + '% della Cifra tot rischio');
              if (e.RRtot < T - 1e-6) w.push('RR totale ' + C.fmt(e.RRtot, 2) + ', sotto 1,4');
              if (r.n === 1 && e.size1 % e.n) w.push('non si divide uguale in ' + e.n + ' TP: l\'avanzo va sui primi');
              return w.join(' · ');
            })() + '</div>';
          return x;
        })() +
        '<div class="mono" style="font-size:13px;line-height:1.6">Prezzo ' + prE(r.price) + '<br>Stop ' + prE(r.stop) + '<br>' + r.tp.join('<br>') + '</div>' +
        '<div class="small">Rischio <span class="redc">' + money(toAcc(r.risk)) + '</span> · Guadagno <span class="okc">' + money(toAcc(r.gain)) + '</span> · RR <b style="color:var(--tx)">' + rr(r.gain / r.risk) + '</b></div></div>';
      // dopo l'ultima operazione di un ingresso: il totale da comprare e da vendere a ogni TP
      const next = rows[j + 1];
      if ((!next || next.i !== r.i) && D.w !== 'solo') {
        const e = R.entries.find(x => x.idx === r.i), q = e.size1 + (e.noOp2 ? 0 : e.size2);
        const sell = e.tps.map((t, k) => e.q1k[k] + (k === 0 && !e.noOp2 ? e.size2 : 0));
        h += '<div class="deo" style="border:1px solid var(--acc);border-radius:10px;padding:10px;margin-top:8px">' +
          '<b>Totale' + (multi ? ' ingresso ' + (r.i + 1) : '') + ' (Op1 + Op2)</b>' +
          '<div style="font-size:15px"><span class="' + (s > 0 ? 'okc' : 'redc') + '" style="font-weight:700">' + act + ':</span> <b>' + sz(q) + ' azioni</b> · <b>' + money(q * e.E / fx) + '</b></div>' +
          '<div class="mono" style="font-size:13px;line-height:1.6">' + e.tps.map((t, k) => 'TP' + (k + 1) + ' ' + prE(t) + ': ' + (s > 0 ? 'vendi ' : 'ricompra ') + sz(sell[k]) + ' azioni').join('<br>') + '</div>' +
          '<div class="small">Rischio <span class="redc">' + money(toAcc(e.risk)) + '</span> · Guadagno <span class="okc">' + money(toAcc(e.gain)) + '</span> · RR <b style="color:var(--tx)">' + rr(e.RRtot) + '</b></div>' + openBtn(r.i) + '</div>';
      }
      if ((!next || next.i !== r.i) && D.w === 'solo') h += openBtn(r.i);
    });
    h += '</div>';

    // cosa succede se
    const cl = x => fin(x) ? (x >= 0 ? 'okc' : 'redc') : '';
    const cell = x => '<span class="r ' + cl(x) + '">' + (fin(x) ? (x > 0 ? '+' : x < 0 ? '−' : '') + C.fmt(Math.abs(toAcc(x)), 2) : '—') + '</span>';
    const nT = D.nTP;
    const sc = [['Tocca tutti i TP', e => e.sc.all]];
    for (let k = 1; k < nT; k++) sc.push([k === 1 ? 'TP1, poi torna a S1' : 'TP' + k + ', poi torna a S1', e => e.sc.back[k - 1]]);
    if (D.w !== 'solo') sc.push(['Scatta S2, poi Op1 fa tutti i TP', e => e.sc.s2]);
    sc.push(['Va subito a S1', e => e.sc.stop]);
    // confronto: stesso rischio, tutto su Op1
    const solo = D.w === 'solo';
    const cifB = h.length;
    let alt = null;
    if (!solo) {
      alt = compute(Object.assign({}, ev.spec, { p1: 1, entries: ev.spec.entries.map(e => Object.assign({}, e, { S2fix: undefined })) }));
      alt.entries.forEach((r, j) => { r.idx = ev.spec.entries[j].idx; });
    }
    const altOk = alt ? alt.entries.filter(e => !e.err && ok.some(x => x.i === e.idx)) : [];
    const cols = '1.8fr ' + ok.map(() => '1fr').join(' ') + (multi ? ' 1fr' : '') + (alt ? ' 1fr' : '');
    h += '<div class="card"><div class="ttl">Cosa succede se</div><div class="tbl"><div class="tr h" style="grid-template-columns:' + cols + '"><span></span>' +
      ok.map(x => '<span class="r">' + (multi ? 'Ingr. ' + (x.i + 1) : solo ? 'Risultato' : 'Op1+Op2') + '</span>').join('') + (multi ? '<span class="r">Totale</span>' : '') +
      (alt ? '<span class="r" style="color:var(--acc)">Solo Op1</span>' : '') + '</div>';
    sc.forEach(([lab, f]) => {
      const v = ok.map(x => f(x.e));
      const tot = v.reduce((a, b) => a + (fin(b) ? b : 0), 0);
      // Solo Op1 non ha S2: "scatta S2" per lui vuol dire che tocca tutti i TP
      const av = altOk.reduce((a, e) => { const x = f(e); return a + (fin(x) ? x : e.sc.all); }, 0);
      h += '<div class="tr" style="grid-template-columns:' + cols + ';font-size:12px"><span style="font-family:-apple-system,system-ui,sans-serif">' + lab + '</span>' + v.map(cell).join('') + (multi ? cell(tot) : '') + (alt ? cell(av) : '') + '</div>';
    });
    h += '</div>' + (multi ? '<div class="small">Il totale suppone che tutti gli ingressi siano stati eseguiti prima del TP1.</div>' : '') + '</div>';

    // grafico livelli
    h += '<div class="card"><div class="ttl">Livelli</div>' + chart(ok.map(x => x.e), pr) + '</div>';
    // con la posizione aperta, Cifre da inserire va sotto Livelli
    if ((D.open || []).some((o, i) => o && i < D.nE)) h = h.slice(0, cifA) + h.slice(cifB) + h.slice(cifA, cifB);
    $('de_out').innerHTML = h;
  }

  // grafico dei livelli: nome e prezzo a sinistra, colonna verde/rossa con un pallino per livello
  function chart(es, pr) {
    const GRN = '#3FB950', RED = '#F85149', ORG = '#F0A030';
    const E0 = es[0].E, multi = es.length > 1, L = [];
    es.forEach((e, i) => {
      const t = multi ? ' ' + (i + 1) : '';
      L.push({ v: e.E, c: ORG, t: 'Ingresso' + t, ent: 1 });
      if (!e.noOp2 && !e.capped) L.push({ v: e.S2, c: RED, t: 'S2' + (multi ? ' (' + (i + 1) + ')' : ''), d: 1 });
    });
    const seen = {};
    es.forEach(e => {
      if (!seen['s' + e.S1]) { seen['s' + e.S1] = 1; L.push({ v: e.S1, c: RED, t: 'S1', d: 1 }); }
      e.tps.forEach((v, k) => { if (!seen['t' + v]) { seen['t' + v] = 1; L.push({ v, c: GRN, t: 'TP' + (k + 1) }); } });
    });
    L.sort((a, b) => b.v - a.v);
    const mx = L[0].v, mn = L[L.length - 1].v, span = mx - mn || 1, GAP = 26;
    const H0 = Math.max(260, L.length * 34);
    L.forEach(l => { l.y = 14 + (mx - l.v) / span * (H0 - 28); });
    for (let i = 1; i < L.length; i++) L[i].y = Math.max(L[i].y, L[i - 1].y + GAP);
    const H = L[L.length - 1].y + 14, W = 330, bx = 250;
    const yOf = v => (L.find(l => l.v === v) || {}).y;
    const tpY = L.filter(l => l.c === GRN).map(l => l.y), sY = L.filter(l => l.t === 'S1').map(l => l.y);
    const y0 = yOf(E0), seg = (ya, yb, col) => '<rect x="' + bx + '" y="' + Math.min(ya, yb) + '" width="14" height="' + Math.abs(yb - ya) + '" rx="3" fill="' + col + '" fill-opacity=".85"/>';
    const far = arr => arr.reduce((a, y) => Math.abs(y - y0) > Math.abs(a - y0) ? y : a, y0);
    const fp = v => { const p = (v / E0 - 1) * 100; return (p > 0 ? '+' : p < 0 ? '−' : '') + C.fmt(Math.abs(p), 1) + '%'; };
    let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="Grafico dei livelli">';
    svg += seg(y0, far(tpY), GRN) + seg(y0, far(sY), RED);
    L.forEach(l => {
      svg += '<line x1="150" x2="' + (bx - 4) + '" y1="' + l.y + '" y2="' + l.y + '" stroke="' + l.c + '" stroke-width="1.5"' + (l.d ? ' stroke-dasharray="4 4"' : '') + '/>' +
        '<circle cx="' + (bx + 7) + '" cy="' + l.y + '" r="5" fill="#0D1117" stroke="' + l.c + '" stroke-width="2"/>' +
        '<text x="2" y="' + (l.y + 4) + '" fill="' + l.c + '" font-size="13" font-weight="600" font-family="-apple-system,system-ui,sans-serif">' + esc(l.t) + '</text>' +
        '<text x="78" y="' + (l.y + 4) + '" fill="#E6EDF3" font-size="13" font-family="ui-monospace,Menlo,monospace">' + esc(pr(l.v)) + '</text>' +
        (l.v !== E0 ? '<text x="' + W + '" y="' + (l.y + 4) + '" fill="' + l.c + '" font-size="11" text-anchor="end" font-family="-apple-system,system-ui,sans-serif">' + fp(l.v) + '</text>' : '');
    });
    return svg + '</svg>' + (multi ? '<div class="small">Percentuali calcolate dall\'ingresso 1.</div>' : '');
  }

  /* ---- eventi ---- */
  function setKey(k, v) {
    const p = k.split('.');
    if (p.length === 1) D[k] = v;
    else if (p.length === 2) D[p[0]][+p[1]] = v;
    else D[p[0]][+p[1]][+p[2]] = v;
  }
  document.addEventListener('input', ev => {
    const k = ev.target.dataset && ev.target.dataset.dk;
    if (!k) return;
    setKey(k, ev.target.value);
    if (k === 'tot') D.totAuto = false;
    const m = /^E\.(\d)$/.exec(k);
    if (m) { const i = +m[1]; if (!String(ev.target.value).trim()) D.sh[i] = null; else if (!fin(D.sh[i])) D.sh[i] = 1 / D.nE; }
    save();
    if (k === 'acc' || k === 'ins') return rerender();
    outputs();
  });
  document.addEventListener('input', ev => {
    const id = ev.target.id;
    if (id !== 'de_tpq' && id !== 'de_tpc') return;
    const o = D && D.open[DE._tpe]; if (!o) return;
    const t = o.tps[posState(o).tp], qi = $('de_tpq'), ci = $('de_tpc');
    if (id === 'de_tpq') { const q = N(qi.value, 'dec'); delete ci.dataset.touched; if (fin(q)) ci.value = C.toField(Math.round(q * t * 100) / 100, 2); }
    else { const c = N(ci.value, 'dec'); ci.dataset.touched = '1'; if (fin(c)) qi.value = Math.floor(c / t + 1e-9); }
  });
  document.addEventListener('change', ev => {
    const ovk = ev.target.dataset && ev.target.dataset.ov;
    if (ovk && D) {
      const [i, n] = ovk.split('.').map(Number), v = N(ev.target.value, 'dec');
      D.ov = D.ov || []; D.ov[i] = D.ov[i] || {};
      if (fin(v) && v >= 0) D.ov[i]['n' + n] = Math.round(v); else delete D.ov[i]['n' + n];
      DE._ove = null; save(); rerender(); return;
    }
    const ovek = ev.target.dataset && ev.target.dataset.ove;
    if (ovek && D) {
      const [i, n] = ovek.split('.').map(Number), v = N(ev.target.value, 'dec'), e = DE._last && DE._last.res.entries.find(y => y.idx === i);
      D.ov = D.ov || []; D.ov[i] = D.ov[i] || {};
      if (fin(v) && v >= 0 && e && e.E > 0) D.ov[i]['n' + n] = Math.floor(v / e.E + 1e-9); else delete D.ov[i]['n' + n];
      DE._ove = null; save(); rerender(); return;
    }
    const pmi = ev.target.dataset && ev.target.dataset.pmi;
    if (pmi !== undefined && D && D.open[+pmi]) { D.open[+pmi].pxMan = ev.target.value.trim(); save(); rerender(); return; }
    const dg = ev.target.dataset && ev.target.dataset.dg;
    if (dg && D) { const v = ev.target.value; ST.list.forEach(t => { t[dg] = v; if (dg === 'tot') t.totAuto = false; }); save(); rerender(); return; }
    const ck = ev.target.dataset && ev.target.dataset.ck;
    if (ck && D) { D[ck] = ev.target.value; save(); rerender(); return; }
    const pk = ev.target.dataset && ev.target.dataset.pk;
    if (pk && D) {
      const [i, op] = pk.split(':').map(Number), o = D.open[i], v = N(ev.target.value, 'dec');
      if (o && fin(v) && v > 0) { o.ev.push({ t: Date.now(), type: 'stop', op, v }); save(); }
      rerender(); return;
    }
    const k = ev.target.dataset && ev.target.dataset.dk;
    if (k === 'acc' || k === 'ins') { setKey(k, ev.target.value); save(); rerender(); }
  });
  function rerender() {
    const v = $('view'); if (!v) return;
    const y = window.scrollY;
    v.innerHTML = view(); outputs(); window.scrollTo(0, y);
  }
  function copy(text, btn) {
    const done = () => { if (btn) { const t = btn.textContent; btn.textContent = 'Copiato ✓'; setTimeout(() => { btn.textContent = t; }, 1200); } };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => fallback(text, done));
    else fallback(text, done);
  }
  function fallback(text, done) {
    const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); done(); } catch (e) { /* niente */ }
    ta.remove();
  }
  document.addEventListener('click', ev => {
    const b = ev.target.closest('[data-da]');
    if (!b) return;
    const a = b.dataset.da.split(':');
    if (a[0] === 'tk') {
      if (a[1] === 'sel') { D = ST.list.find(t => t.id === a[2]) || D; ST.active = D.id; }
      else if (a[1] === 'new') {
        const name = prompt('Nome del ticker (es. "BSX")', '');
        if (name === null) return;
        const t = Object.assign(defaults(), { id: newId(), name: name.trim().toUpperCase() || 'Ticker ' + (ST.list.length + 1) });
        if (D) ['tot', 'totAuto', 'fx', 'w', 'wPrev', 'dec', 'near', 'commC', 'commF', 'bePct', 'beAl', 'stAl'].forEach(k => { t[k] = D[k]; });   // stesse impostazioni dell'ultimo
        ST.list.push(t); D = t; ST.active = t.id;
      } else if (a[1] === 'ren' && D) {
        const name = prompt('Nuovo nome', D.name);
        if (name === null || !name.trim()) return;
        D.name = name.trim().toUpperCase();
      } else if (a[1] === 'del' && D) {
        if (!confirm('Eliminare "' + D.name + '"? I suoi dati vanno persi.')) return;
        const i = ST.list.indexOf(D);
        ST.list.splice(i, 1);
        D = ST.list[Math.max(0, i - 1)] || null; ST.active = D ? D.id : null;
      }
      save(); rerender(); window.scrollTo(0, 0); return;
    }
    if (!D) return;
    if (a[0] === 'po') {
      const i = +a[2], o = D.open[i], now = Date.now(), dec = decOf();
      if (a[1] === 'open') {
        const ev = evaluate(), e = ev.res && ev.res.entries.find(x => x.idx === i);
        if (!e || e.err) return;
        D.open[i] = { t: now, E: e.E, S1: e.S1, S2: e.noOp2 ? NaN : e.S2, tps: e.tps.slice(), n: e.n, q1: e.size1, q2: e.noOp2 ? 0 : e.size2, fx: ev.fx, s: ev.s, ev: [], uk: ev.toUsd && Math.abs(ev.toUsd(0)) < 1e-12 ? ev.toUsd(1) : null,
          sym: (D.etf ? D.ptk || D.name || '' : D.name || '').replace(/\s+/g, '').replace(/^[A-Z]+:/i, '').toUpperCase(), etf: D.etf && N(D.px, 'dec') > 0 && N(D.en, 'dec') > 0 ? { px0: N(D.px, 'dec'), en0: N(D.en, 'dec'), lev: levOf() } : null };
      } else if (!o) return;
      else if (a[1] === 'tp') o.ev.push({ t: now, type: 'tp' });
      else if (a[1] === 'tpe') { DE._tpe = i; rerender(); return; }
      else if (a[1] === 'tpx') { DE._tpe = null; rerender(); return; }
      else if (a[1] === 'tpok') {
        const st = posState(o), t = o.tps[st.tp], plan = st.sells[0].sell, qi = $('de_tpq'), ci = $('de_tpc');
        let q = N(qi && qi.value, 'dec');
        const c = N(ci && ci.value, 'dec');
        if (ci && ci.dataset.touched && fin(c)) q = Math.floor(c / t + 1e-9);
        q = Math.round(q);
        if (!fin(q) || q < 0) q = plan;
        q = Math.min(q, st.rem1 + st.rem2);
        DE._tpe = null;
        o.ev.push(q === plan ? { t: now, type: 'tp' } : { t: now, type: 'tp', q });
      }
      else if (a[1] === 'be') { const v = beStop(o, posState(o), +a[3], dec); if (fin(v)) o.ev.push({ t: now, type: 'stop', op: +a[3], v }); }
      else if (a[1] === 'zero') { const z = zeroStop(o, posState(o), +a[3], dec); if (fin(z)) o.ev.push({ t: now, type: 'stop', op: +a[3], v: z }); }
      else if (a[1] === 'sl') { if (!confirm('Lo stop di Op' + a[3] + ' è scattato?')) return; o.ev.push({ t: now, type: 'sl', op: +a[3] }); }
      else if (a[1] === 'undo') o.ev.pop();
      else if (a[1] === 'arch') { const st = posState(o); ST.closed = ST.closed || []; ST.closed.push({ name: D.name, t: now, res: st.real / o.fx, cost: (o.q1 + o.q2) * o.E / o.fx }); D.open[i] = null; }
      else if (a[1] === 'del') { if (!confirm('Togliere questa posizione? Lo storico va perso.')) return; D.open[i] = null; }
      save(); rerender(); return;
    }
    switch (a[0]) {
      case 'dir': D.dir = a[1]; break;
      case 'nE': {
        const nn = +a[1];
        if (nn === D.nE) return;
        for (let i = nn; i < 3; i++) D.sh[i] = null;
        const kept = Array.from({ length: nn }, (_, i) => i).filter(i => fin(D.sh[i]) && Math.abs(D.sh[i] - 1 / nn) > 1e-9);
        if (kept.length && !confirm('Gli ordini dell\'ingresso ' + kept.map(i => i + 1).join(' e ') + ' sono già dentro?\n\nOK = restano uguali\nAnnulla = li ricalcolo con ' + nn + (nn === 1 ? ' ingresso' : ' ingressi'))) kept.forEach(i => { D.sh[i] = 1 / nn; });
        D.nE = nn; break;
      }
      case 'quota': D.quota = a[1]; break;
      case 'nTP': D.nTP = +a[1]; break;
      case 'w': D.w = a[1]; break;
      case 'own': D.own[+a[1]] = !D.own[+a[1]]; break;
      case 'etf': D.etf = !D.etf; break;
      case 'fxnow': fxToday(); return;
      case 'totauto': ST.list.forEach(t => { t.totAuto = true; }); break;
      case 'deset': deSet = !deSet; break;
      case 'cE': D.cE = a[1]; break;
      case 'cL': D.cL = a[1]; break;
      case 'cT': D.cT = a[1]; break;
      case 'mp': DE._mp = !DE._mp; DE._mpBase = null; break;
      case 'ove': DE._ove = a[1] || null; break;
      case 'ovx': { const [i, n] = a[1].split('.').map(Number); D.ov = D.ov || []; if (D.ov[i]) { delete D.ov[i]['n' + n]; if (!fin(D.ov[i].n1) && !fin(D.ov[i].n2)) D.ov[i] = null; } break; }
      case 'pxnow': fetchUsd(); return;
      case 'mode': if (a[1] === 'solo') { if (D.w !== 'solo') D.wPrev = D.w; D.w = 'solo'; } else D.w = D.wPrev && D.wPrev !== 'solo' ? D.wPrev : '50'; break;
      case 'eqtp': {
        const E = N(D.E[0], 'dec'), last = N(D.TP[D.nTP - 1], 'dec'), dec = decOf(), f = Math.pow(10, dec);
        if (!fin(E) || !fin(last)) { const el = $('de_err'); if (el) el.innerHTML = '<div>⚠︎ Per i TP equidistanti scrivi l\'ingresso 1 e l\'ultimo TP.</div>'; return; }
        for (let k = 0; k < D.nTP - 1; k++) D.TP[k] = C.toField(Math.round((E + (last - E) * (k + 1) / D.nTP) * f) / f, dec);
        break;
      }
      case 'copy': {
        const rows = DE._rows || [];
        copy(a[1] === 'all' ? rows.join('\n') : rows[+a[1]] || '', b);
        return;
      }
      default: return;
    }
    save(); rerender();
  });

  /* ================= Portafoglio ================= */
  const eur = x => fin(x) ? C.fmt(x, 2) + ' €' : '—';
  const sgE = x => fin(x) ? (x > 0.004 ? '+' : x < -0.004 ? '−' : '') + C.fmt(Math.abs(x), 2) + ' €' : '—';
  const colr = x => !fin(x) ? '' : x > 2 ? 'okc' : x < -2 ? 'redc' : 'accc';   // in pari = ±2 €
  // prezzo di adesso in euro di una posizione aperta
  // prezzo automatico: Finnhub l'ha trovato (e non è segnato "non trovato")
  const autoOk = o => !!(o.sym && ST.px[o.sym] && ST.px[o.sym].p > 0 && !(ST.nf || {})[o.sym]);
  function priceEur(o) {
    if (!autoOk(o)) { const m = N(o.pxMan, 'dec'); return m > 0 ? m : NaN; }
    const q = ST.px[o.sym]; if (!q || !(q.p > 0)) return NaN;
    if (o.etf) { const e = o.etf; return e.en0 * (1 + (e.lev || 1) * (q.p / e.px0 - 1)); }
    const fx = ST.eurusd && ST.eurusd.v; return fx > 0 ? q.p / fx : NaN;
  }
  // avviso: il prezzo è salito oltre l'ultimo TP preso di una certa % e lo stop non è ancora a pareggio
  function beAlert(o, st) {
    if (!st || st.closed || st.tp < 1) return null;
    const pe = priceEur(o), tpv = o.tps[st.tp - 1];
    if (!fin(pe) || !fin(tpv)) return null;
    const pc = N(D.beAl, 'dec'), m = (fin(pc) && pc >= 0 ? pc : 3) / 100;
    if (o.s * (pe - tpv * (1 + o.s * m)) < 0) return null;
    const dec = decOf(), ops = [];
    [1, 2].forEach(op => {
      if (!(st['rem' + op] > 0)) return;
      // breakeven: basta che lo stop sia almeno allo stop a 0 € o allo stop a pareggio (il più basso dei due)
      const be = beStop(o, st, op, dec), z = zeroStop(o, st, op, dec);
      const lo = [be, z].filter(fin).reduce((a, v) => a === null || o.s * (v - a) < 0 ? v : a, null);
      if (lo !== null && o.s * (st['stop' + op] - lo) < -1e-9) ops.push({ op, be, z });
    });
    if (!ops.length) return null;
    // se dopo l'ultimo TP hai già toccato uno dei due pulsanti (o spostato lo stop), niente avviso
    let lastTp = -1; o.ev.forEach((x, j) => { if (x.type === 'tp') lastTp = j; });
    if (o.ev.some((x, j) => j > lastTp && (x.type === 'stop' || x.type === 'sl'))) return null;   // pulsante stop o Stop preso
    // il TP da mostrare: quello più vicino sotto il prezzo di adesso
    let k = 0; o.tps.forEach((t, j) => { if (o.s * (pe - t) >= 0) k = j + 1; });
    if (!k) k = st.tp;
    const ref = o.tps[k - 1];
    return { k, tpv: ref, pe, up: o.s * (pe / ref - 1) * 100, ops };
  }
  // avvisi sul prezzo: TP toccato, stop toccato, stop vicino
  // da € del titolo europeo a $ del ticker USA (solo se i livelli venivano da un grafico USA)
  function ukOf(o) { return fin(o.uk) ? o.uk : o.etf && o.etf.lev === 1 && o.etf.en0 > 0 ? o.etf.px0 / o.etf.en0 : NaN; }
  function pxAlerts(o, st) {
    const out = [];
    if (!st || st.closed) return out;
    const pe = priceEur(o); if (!fin(pe)) return out;
    const dec = decOf(), uk = ukOf(o), f = v => C.fmt(v, dec) + ' €' + (fin(uk) ? ' · ' + C.fmt(v * uk, dec) + ' $' : '');
    const k = st.tp, t = o.tps[k];
    if (k < o.n && fin(t) && o.s * (pe - t) >= 0) out.push({ key: 'tp:' + (k + 1) + ':' + t, cls: 'okc', short: 'TP' + (k + 1) + ' toccato', txt: 'TP' + (k + 1) + ' toccato (' + f(t) + '): premi "TP' + (k + 1) + ' preso"' });
    const pc = N(D.stAl, 'dec'), m = fin(pc) && pc >= 0 ? pc : 3;
    let near = null;
    [1, 2].forEach(op => {
      if (!(st['rem' + op] > 0)) return;
      const L = st['stop' + op]; if (!fin(L)) return;
      const d = o.s * (pe - L) / pe * 100;   // distanza dallo stop, in %
      if (near === null || d < near.d) near = { op, L, d };
    });
    if (near) {
      const name = st.rem1 > 0 && st.rem2 > 0 ? ' Op' + near.op : '';
      if (near.d <= 0) out.push({ key: 'sl:' + near.op + ':' + near.L, cls: 'redc', short: 'Stop' + name + ' toccato', txt: 'Stop' + name + ' toccato (' + f(near.L) + '): premi "Stop preso"' });
      else if (near.d < m) out.push({ key: 'near:' + near.op + ':' + near.L, cls: 'redc', short: 'Vicino allo stop' + name, txt: 'Vicino allo stop' + name + ': prezzo a ' + C.fmt(near.d, 1) + '% dallo stop (' + f(near.L) + ')' });
    }
    return out;
  }
  // tutti gli avvisi di una posizione, senza quelli tolti con ✕ (che tornano solo se la situazione passa e si ripresenta)
  function alertsOf(o, st) {
    const list = pxAlerts(o, st), al = beAlert(o, st);
    if (al) list.push({ key: 'be:' + st.tp, cls: 'accc', short: 'Metti a Breakeven', txt: 'Metti a Breakeven · Prezzo +' + C.fmt(al.up, 1) + '% sopra il TP' + al.k });
    o.dis = o.dis || {};
    if (fin(priceEur(o))) {   // senza prezzo non si sa se la situazione è passata: i ✕ restano
      const act = new Set(list.map(x => x.key));
      let ch = false;
      Object.keys(o.dis).forEach(k => { if (!act.has(k)) { delete o.dis[k]; ch = true; } });
      if (ch) save();
    }
    return list.filter(x => !o.dis[x.key]);
  }
  const alertHtml = (x, id, small) => '<span class="' + (small ? 'small ' : '') + x.cls + '" style="font-weight:600;margin:' + (small ? '4px 0 0' : '2px 0 6px') + ';display:flex;gap:6px;align-items:flex-start;width:100%">' +
    '<span style="flex:1">⚠︎ ' + esc(small && x.short ? x.short : x.txt) + '</span><span data-dx="' + id + '|' + x.key + '" role="button" aria-label="Togli avviso" style="padding:0 4px;color:var(--mut);font-weight:700">✕</span></span>';
  function openRows() {
    const rows = [];
    ST.list.forEach(t => (t.open || []).forEach((o, i) => {
      if (!o || i >= t.nE) return;
      const saveD = D; D = t; const st = posState(o);   // le commissioni sono della scheda del ticker
      const pe = priceEur(o), rem = st.rem1 + st.rem2;
      const pl = (st.real + (rem > 0 ? (fin(pe) ? rem * o.s * (pe - o.E) : NaN) : 0)) / o.fx;
      const als = alertsOf(o, st); D = saveD;
      rows.push({ als, name: t.name + ((t.open || []).filter((x, j) => x && j < t.nE).length > 1 ? ' (' + (i + 1) + ')' : ''), tk: t, i, o, st, pe, pl, atStop: st.atStop / o.fx, closed: st.closed });
    }));
    return rows;
  }
  function equityNow() {
    const cap = N(ST.cap); if (!(cap > 0)) return NaN;
    const rows = openRows(), cl = (ST.closed || []).reduce((a, c) => a + c.res, 0);
    // senza prezzo di adesso conta solo quello già incassato
    return cap + cl + rows.reduce((a, r) => a + (fin(r.pl) ? r.pl : r.st.real / r.o.fx), 0);
  }
  let pfPer = 'MAX', pfSet = false;
  const icon = path => '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">' + path + '</svg>';
  function pfView() {
    let h = '<div class="top"><h1>Portafoglio</h1><div style="display:flex;gap:8px">' +
      '<button class="ib" data-pa="refresh" aria-label="Aggiorna prezzi">' + icon('<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>') + '</button>' +
      '<button class="ib" data-pa="set" aria-label="Impostazioni">' + icon('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>') + '</button></div></div>';
    if (pfSet) h += '<div class="card"><div class="ttl">Impostazioni</div><div class="g2">' +
      '<label class="f"><span class="lh"><span>Capitale di partenza €</span></span><input class="in" data-pf="cap" value="' + esc(ST.cap) + '" inputmode="decimal"></label>' +
      '<label class="f"><span class="lh"><span>Codice Finnhub</span></span><input class="in" data-pf="key" value="' + esc(ST.key) + '" autocomplete="off" autocapitalize="off" spellcheck="false"></label></div></div>';
    h += '<div id="pf_eq"></div><div id="pf_chart"></div>' +
      '<div class="pfper">' + ['1S', '1M', '3M', 'YTD', '1A', 'MAX'].map(x => '<button data-pa="per:' + x + '" class="' + (x === pfPer ? 'on' : '') + '">' + x + '</button>').join('') + '</div>';
    h += '<div class="ttl" style="margin:6px 2px -2px;font-size:17px;letter-spacing:0;color:var(--tx);text-transform:none">Posizioni</div><div id="pf_list"></div><div id="pf_msg" class="small"></div>';
    return h;
  }
  const pctTxt = x => fin(x) ? (x > 0.004 ? '+' : x < -0.004 ? '−' : '') + C.fmt(Math.abs(x), 2) + '%' : '';
  function pfOutputs() {
    if (!$('pf_eq')) return;
    const rows = openRows(), closed = ST.closed || [];
    const cap = N(ST.cap), clSum = closed.reduce((a, c) => a + c.res, 0), opSum = rows.reduce((a, r) => a + (fin(r.pl) ? r.pl : 0), 0);
    const eq = equityNow();
    // percentuali sui soldi investiti davvero, non sul capitale
    const remOf = r => r.st.rem1 + r.st.rem2;
    // commissioni di acquisto: fanno parte dell'investito, non dell'incassato
    const cbOf = r => (r.st.cb || 0) / r.o.fx;
    const realOpen = rows.reduce((a, r) => a + r.st.real / r.o.fx + cbOf(r), 0);
    const costRem = rows.reduce((a, r) => a + (fin(r.pl) ? remOf(r) * r.o.E / r.o.fx + cbOf(r) : 0), 0);
    const costRemAll = rows.reduce((a, r) => a + remOf(r) * r.o.E / r.o.fx + cbOf(r), 0);
    const costSoldOpen = rows.reduce((a, r) => a + (r.o.q1 + r.o.q2 - remOf(r)) * r.o.E / r.o.fx, 0);
    const clCost = closed.reduce((a, c) => a + (c.cost > 0 ? c.cost : 0), 0), clResC = closed.reduce((a, c) => a + (c.cost > 0 ? c.res : 0), 0);
    const pctOn = (v, base) => base > 0 ? pctTxt(v / base * 100) : '';
    if (fin(eq)) {
      const n0 = new Date(), d = n0.getFullYear() + '-' + String(n0.getMonth() + 1).padStart(2, '0') + '-' + String(n0.getDate()).padStart(2, '0');
      ST.eq = ST.eq || [];
      const last = ST.eq[ST.eq.length - 1];
      if (last && last.d === d) last.v = eq; else ST.eq.push({ d, v: eq });
      save();
    }
    const tot = fin(eq) ? eq - cap : opSum + clSum;
    const ip = fin(eq) ? Math.floor(eq) : NaN, cents = fin(eq) ? String(Math.round((eq - Math.floor(eq)) * 100)).padStart(2, '0') : '';
    $('pf_eq').innerHTML = '<div class="pfbig"><span>' + (fin(ip) ? C.fmt(ip, 0) : '—') + '</span><span class="c">' + cents + '<br>€</span></div>' +
      '<div class="pfsub">Dall\'inizio <span class="' + colr(tot) + '">' + sgE(tot) + ((x => x ? ' · ' + x : '')(pctOn(realOpen + clResC + rows.reduce((a, r) => a + (fin(r.pl) ? r.pl - r.st.real / r.o.fx - cbOf(r) : 0), 0), costSoldOpen + clCost + costRem))) + '</span></div>';
    $('pf_chart').innerHTML = eqChart(ST.eq || [], cap);
    // posizioni: riquadri colorati, toccandoli si apre la scheda del ticker
    let h = '';
    if (!rows.length) h += '<div class="small" style="padding:8px 2px">Nessuna posizione. Entrano qui quando tocchi "Ho comprato" nella Double entry.</div>';
    else h += '<div class="pfgrid">' + rows.map(r => {
      const c = colr(r.pl), cost = (r.o.q1 + r.o.q2) * r.o.E / r.o.fx + (r.st.cb || 0) / r.o.fx, rem = r.st.rem1 + r.st.rem2;
      const sub = r.closed ? 'chiusa' : !fin(r.pe) ? 'tocca per il prezzo' : sz0(rem) + ' az. × ' + C.fmt(r.pe, 2) + ' €' + (autoOk(r.o) ? '' : ' (tuo)');
      const cbT = (r.st.cb || 0) / r.o.fx, inc = r.st.real / r.o.fx + cbT, kv = (l, v, cls) => '<span class="small" style="display:flex;justify-content:space-between;gap:4px;width:100%"><span>' + l + '</span><span class="mono ' + (cls || '') + '">' + v + '</span></span>';
      const det = !r.closed && fin(r.pe) && rem > 0 ? kv('Valore', C.fmt(rem * r.pe / r.o.fx, 2) + ' €') + kv('Investito', '−' + C.fmt(rem * r.o.E / r.o.fx + cbT, 2) + ' €') +
        (Math.abs(inc) > 0.004 ? kv('Incassato', sgE(inc), colr(inc)) : '') : '';
      const alh = (r.als || []).map(x => alertHtml(x, r.tk.id + ':' + r.i, true)).join('');
      return '<button class="pftile ' + (c || 'none') + '" data-pt="' + r.tk.id + '" data-act="tab:de"><b>' + esc(r.name) + '</b><span class="small">' + sub + '</span>' + det + alh +
        '<span class="mono v">' + (fin(r.pl) ? sgE(r.pl) : '—') + '</span><span class="mono small p">' + (fin(r.pl) && cost > 0 ? pctTxt(r.pl / cost * 100) : '') + '</span></button>';
    }).join('') + '</div>';
    // solo quello che succede alle azioni ancora in mano: l'incassato è già nella riga Incassati
    const risk = rows.reduce((a, r) => a + r.atStop - r.st.real / r.o.fx - cbOf(r), 0);
    const line = (lab, v, big, p) => '<div class="rowsb pfline' + (big ? ' big' : '') + '"><span>' + lab + '</span><b class="mono ' + colr(v) + '">' + sgE(v) + (p ? ' · ' + p : '') + '</b></div>';
    // aperte = solo le azioni ancora in mano; incassati = pezzi già venduti + posizioni chiuse
    const unreal = rows.reduce((a, r) => a + (fin(r.pl) ? r.pl - r.st.real / r.o.fx - cbOf(r) : 0), 0);
    const sub = (lab, v) => '<div class="rowsb small" style="padding-left:12px"><span>' + lab + '</span><span class="mono ' + colr(v) + '">' + sgE(v) + '</span></div>';
    h += '<div class="pfbottom">' +
      line('Incassati', realOpen + clSum, false, pctOn(realOpen + clResC, costSoldOpen + clCost)) +
      sub('TP e stop presi', realOpen) + sub('posizioni chiuse (' + closed.length + ')', clSum) +
      line('A rischio', unreal, false, pctOn(unreal, costRem)) + '<div class="small" style="padding-left:12px;margin-top:-4px">azioni ancora in mano, cambia col prezzo</div>' +
      line('<b>Totale</b>', realOpen + clSum + unreal, true, pctOn(realOpen + clResC + unreal, costSoldOpen + clCost + costRem)) +
      (rows.length ? '<div class="rowsb pfline big"><span><b>STOP</b> <span class="small">(se scattano)</span></span><b class="mono ' + colr(risk) + '">' + sgE(risk) + (costRemAll > 0 ? ' · ' + pctOn(risk, costRemAll) : '') + '</b></div>' : '') + '</div>';
    $('pf_list').innerHTML = h;
    const tm = ST.pxT ? new Date(ST.pxT).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
    if (!$('pf_msg').dataset.err) $('pf_msg').textContent = tm ? 'Prezzi aggiornati il ' + tm + '.' : '';
  }
  const sz0 = x => C.fmt(x, 0);
  function eqChart(all, cap) {
    const now = new Date(), days = { '1S': 7, '1M': 31, '3M': 92, '1A': 366 }[pfPer];
    let from = '';
    if (days) { const d0 = new Date(now - days * 864e5); from = d0.toISOString().slice(0, 10); }
    if (pfPer === 'YTD') from = now.getFullYear() + '-01-01';
    const pts = all.filter(p => p.d >= from);
    if (pts.length < 2) return '<div class="small" style="padding:30px 0;text-align:center">Il grafico si disegna dal secondo giorno.</div>';
    const W = 358, H = 160, vs = pts.map(p => p.v).concat(cap > 0 ? [cap] : []), mn = Math.min(...vs), mx = Math.max(...vs), sp = mx - mn || 1;
    const x = i => 4 + i / (pts.length - 1) * (W - 8), y = v => 10 + (mx - v) / sp * (H - 20);
    const line = pts.map((p, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(p.v).toFixed(1)).join(' ');
    let segs = '';
    for (let i = 1; i < pts.length; i++) segs += '<line x1="' + x(i - 1).toFixed(1) + '" y1="' + y(pts[i - 1].v).toFixed(1) + '" x2="' + x(i).toFixed(1) + '" y2="' + y(pts[i].v).toFixed(1) + '" stroke="' + (pts[i].v >= cap ? '#3FB950' : '#F85149') + '" stroke-width="2.2" stroke-linecap="round"/>';
    const mesi = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
    const lab = d => +d.slice(8, 10) + ' ' + mesi[+d.slice(5, 7) - 1];
    const yb = cap > 0 ? y(cap) : null;
    return '<svg viewBox="0 0 ' + W + ' ' + (H + 18) + '" width="100%" role="img" aria-label="Grafico equity">' +
      '<defs><linearGradient id="pfg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3FB950" stop-opacity=".25"/><stop offset="1" stop-color="#3FB950" stop-opacity="0"/></linearGradient></defs>' +
      (yb !== null ? '<line x1="0" x2="' + W + '" y1="' + yb + '" y2="' + yb + '" stroke="#30363D" stroke-dasharray="3 4"/><text x="' + W + '" y="' + (yb - 4) + '" fill="#8B949E" font-size="10" text-anchor="end" font-family="-apple-system,system-ui">' + C.fmt(cap, 0) + '</text>' : '') +
      '<path d="' + line + ' L' + x(pts.length - 1) + ' ' + H + ' L' + x(0) + ' ' + H + ' Z" fill="url(#pfg)"/>' + segs +
      '<text x="4" y="' + (H + 14) + '" fill="#8B949E" font-size="11" font-family="-apple-system,system-ui">' + lab(pts[0].d) + '</text>' +
      '<text x="' + (W - 4) + '" y="' + (H + 14) + '" fill="#8B949E" font-size="11" text-anchor="end" font-family="-apple-system,system-ui">' + lab(pts[pts.length - 1].d) + '</text></svg>';
  }
  async function refreshPrices() {
    const msg = $('pf_msg'), key = String(ST.key || '').replace(/\s+/g, '');
    const syms = [...new Set(openRows().filter(r => !r.closed).map(r => String(r.o.sym || '').replace(/\s+/g, '').replace(/^[A-Z]+:/i, '').toUpperCase()).filter(Boolean))];
    ST.nf = ST.nf || {};
    if (msg) { msg.dataset.err = ''; msg.textContent = 'Aggiorno i prezzi…'; }
    const errs = [];
    try {
      const r = await fetch('https://api.frankfurter.app/latest?from=EUR&to=USD');
      const j = await r.json(); if (j && j.rates && j.rates.USD > 0) ST.eurusd = { v: j.rates.USD, t: Date.now() };
    } catch (e) { errs.push('cambio euro/dollaro non disponibile'); }
    if (syms.length && !key) errs.push('manca il codice Finnhub: tocca la rotella');
    if (key) for (const sy of syms) {
      try {
        const r = await fetch('https://finnhub.io/api/v1/quote?symbol=' + encodeURIComponent(sy) + '&token=' + encodeURIComponent(key));
        if (r.status === 401 || r.status === 403) { errs.push('codice Finnhub non valido'); break; }
        const j = await r.json();
        // non trovato (es. titoli italiani): niente errore, il prezzo si scrive a mano nella scheda
        if (j && j.c > 0) { ST.px[sy] = { p: j.c, t: Date.now() }; delete ST.nf[sy]; } else ST.nf[sy] = true;
      } catch (e) { errs.push(sy + ': nessuna risposta'); }
    }
    ST.pxT = Date.now(); save();
    pfOutputs();
    if ($('de_out') && D && !(document.activeElement && document.activeElement.tagName === 'INPUT')) rerender();
    if (msg && errs.length) { msg.dataset.err = '1'; msg.innerHTML = '<span class="redc">⚠︎ ' + esc(errs.join(' · ')) + '</span>'; }
  }
  async function fetchUsd() {
    const key = String(ST.key || '').replace(/\s+/g, ''), sym = String(D && (D.ptk || D.name) || '').replace(/\s+/g, '').replace(/^[A-Z]+:/i, '').toUpperCase(), el = $('de_pxmsg');
    const say = (t, red) => { if (el) el.innerHTML = '<span class="' + (red ? 'redc' : '') + '">' + t + '</span>'; };
    if (!key) { say('Manca il codice Finnhub: mettilo nella rotella del Portafoglio.', 1); return; }
    if (!sym) { say('Scrivi il ticker USA.', 1); return; }
    say('Cerco ' + esc(sym) + ' su Finnhub…');
    try {
      const r = await fetch('https://finnhub.io/api/v1/quote?symbol=' + encodeURIComponent(sym) + '&token=' + encodeURIComponent(key)), j = await r.json();
      if (j && j.c > 0) { D.px = C.toField(j.c, 2); ST.px[sym] = { p: j.c, t: Date.now() }; save(); rerender(); const e2 = $('de_pxmsg'); if (e2) e2.innerHTML = '<span class="okc">' + esc(sym) + ' preso da Finnhub: ' + C.fmt(j.c, 2) + ' $</span>'; }
      else if (j && j.error) say('Finnhub dice: ' + esc(j.error) + ' (controlla il codice nella rotella del Portafoglio).', 1);
      else say(esc(sym) + ' non trovato su Finnhub: scrivi il prezzo USA a mano.', 1);
    } catch (e) { say('Finnhub non risponde: scrivi il prezzo USA a mano.', 1); }
  }
  async function fxToday() {
    try {
      const r = await fetch('https://api.frankfurter.app/latest?from=EUR&to=USD'), j = await r.json();
      if (j && j.rates && j.rates.USD > 0) { ST.eurusd = { v: j.rates.USD, t: Date.now() }; ST.list.forEach(t => { t.fx = C.toField(j.rates.USD, 4); }); save(); rerender(); }
    } catch (e) { const el = $('de_err'); if (el) el.innerHTML = '<div>⚠︎ Cambio di oggi non disponibile: scrivilo a mano.</div>'; }
  }
  document.addEventListener('click', ev => {
    const x = ev.target.closest('[data-dx]'); if (!x) return;
    ev.stopPropagation(); ev.preventDefault();
    const [id, key] = x.dataset.dx.split('|'), [tid, ii] = id.split(':'), tk = ST.list.find(t => t.id === tid), o = tk && (tk.open || [])[+ii];
    if (!o) return;
    o.dis = o.dis || {}; o.dis[key] = true; save();
    if ($('pf_list')) pfOutputs();
    if ($('de_out') && D) rerender();
  }, true);
  document.addEventListener('click', ev => {
    const t = ev.target.closest('[data-pt]');
    if (t) { const tk = ST.list.find(x => x.id === t.dataset.pt); if (tk) { D = tk; ST.active = tk.id; save(); } return; }   // poi l'app apre la Double entry
    const b = ev.target.closest('[data-pa]'); if (!b) return;
    const a = b.dataset.pa.split(':'), v = $('view');
    if (a[0] === 'refresh') refreshPrices();
    else if (a[0] === 'set') { pfSet = !pfSet; if (v) { v.innerHTML = pfView(); pfOutputs(); } }
    else if (a[0] === 'per') { pfPer = a[1]; if (v) { v.innerHTML = pfView(); pfOutputs(); } }
  });
  document.addEventListener('change', ev => {
    const pm = ev.target.dataset && ev.target.dataset.pm;
    if (pm) { const [id, i] = pm.split(':'), t = ST.list.find(x => x.id === id); if (t && t.open[+i]) { t.open[+i].pxMan = ev.target.value.trim(); save(); pfOutputs(); } return; }
    const k = ev.target.dataset && ev.target.dataset.pf; if (!k) return;
    ST[k] = k === 'key' ? ev.target.value.replace(/\s+/g, '') : ev.target.value.trim(); if (k === 'key') ev.target.value = ST.key; save(); pfOutputs();
    if (k === 'key' && ST.key) refreshPrices();
  });

  // prezzi aggiornati da soli quando apri l'app o ci torni (al massimo una volta al minuto)
  let lastAuto = 0;
  function autoRefresh() { if (Date.now() - lastAuto < 60e3) return; lastAuto = Date.now(); setTimeout(refreshPrices, 300); }
  window.addEventListener('load', autoRefresh);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') autoRefresh(); });
  window.addEventListener('pageshow', autoRefresh);
  const DE = { view, outputs, core, pfView, pfOutputs, refreshPrices, equityNow };
  g.DoubleEntry = DE;
})(typeof self !== 'undefined' ? self : this);
