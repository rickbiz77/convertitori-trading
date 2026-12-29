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
  function entryCalc(e, R, o) {
    const s = o.s, p1 = o.p1, p2 = 1 - p1, dec = o.dec;
    const n = e.tps.length, d1 = s * (e.E - e.S1);
    const gk = e.tps.map(t => s * (t - e.E)), mg = avg(gk), g1 = gk[0];
    const RR1 = mg / d1;
    const r = { E: e.E, S1: e.S1, tps: e.tps, n, d1, gk, mg, g1, RR1, R, noNeed: RR1 >= T - EPS, capped: false, noOp2: false };
    let size1, size2, d2;
    if (!o.int) {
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
    const r1 = size1 * d1, r2 = r.noOp2 ? 0 : size2 * d2r;
    const G1 = size1 * mg, G2 = r.noOp2 ? 0 : size2 * g1;
    Object.assign(r, {
      size1, size2, d2: d2r, d2exact: d2, S2,
      RR2: r.noOp2 ? NaN : g1 / d2r,
      risk1: r1, risk2: r2, risk: r1 + r2, gain1: G1, gain2: G2, gain: G1 + G2,
      RRtot: (G1 + G2) / (r1 + r2), w1: r1 / (r1 + r2), w2: r2 / (r1 + r2)
    });
    // scenari, stop fermi
    const back = [];
    for (let k = 1; k < n; k++) {
      let p = G2;
      for (let j = 0; j < k; j++) p += size1 / n * gk[j];
      p -= size1 * (n - k) / n * d1;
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
    const out = spec.entries.map((e, i) => entryCalc(e, spec.one * spec.shares[i] * spec.fx, spec));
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

  const core = { T, towardEntry, entryCalc, compute, orderErrors };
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
    dir: 'long', tot: '', acc: 'EUR', ins: 'EUR', fx: '',
    nE: 1, quota: 'eq', q: ['', '', ''], E: ['', '', ''],
    own: [false, false, false], oS1: ['', '', ''], oTP: [['', '', '', '', ''], ['', '', '', '', ''], ['', '', '', '', '']],
    S1: '', nTP: 3, TP: ['', '', '', '', ''],
    w: '50', p1: '', s2l: '', size: 'int', dec: '2', near: '3', sh: [null, null, null],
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
  ST.list = ST.list.map(t => Object.assign(defaults(), t));
  let D = ST.list.find(t => t.id === ST.active) || ST.list[0] || null;
  const save = () => { try { localStorage.setItem(KEY2, JSON.stringify(ST)); } catch (e) { /* pieno */ } };

  /* ---- componenti (stesso stile del resto dell'app) ---- */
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
    if (D.acc === D.ins) return 1;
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
    if (!(fx > 0)) { errs.push('Scrivi il cambio tra ' + D.acc + ' e ' + D.ins + '.'); bad.add('fx'); }
    const useLvl = D.w === 'free' && String(D.s2l || '').trim() !== '';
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
    let entries = raw, etfInfo = null;
    if (D.etf) {
      const px = N(D.px, 'dec'), en = N(D.en, 'dec');
      if (!(px > 0)) { errs.push('Scrivi il prezzo del proxy adesso.'); bad.add('px'); }
      if (!(en > 0)) { errs.push('Scrivi il prezzo dell\'ETF adesso.'); bad.add('en'); }
      const L = levOf();
      etfInfo = { L, sProxy: s };
      if (L < 0) s = -s;   // ETF inverso: sull'ETF la direzione si gira
      if (px > 0 && en > 0) entries = raw.map(e => ({ E: toEtf(e.E), S1: toEtf(e.S1), tps: e.tps.map(toEtf), idx: e.idx }));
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
    // ripartizione dal livello S2 scelto sul grafico (calcolata sull'ingresso 1)
    let lvl = null;
    if (useLvl) {
      const e = entries[0], raw2 = N(D.s2l, 'dec');
      const L2 = D.etf ? toEtf(raw2) : raw2;
      const d1 = s * (e.E - e.S1), d2 = s * (e.E - L2), gk = e.tps.map(t => s * (t - e.E));
      const RR1 = avg(gk) / d1, g1 = gk[0], RR2 = g1 / d2;
      const sotto = s > 0 ? 'sotto' : 'sopra', sopra = s > 0 ? 'sopra' : 'sotto';
      if (!fin(raw2) || !(d2 > 0)) { errs.push('S2 sul grafico deve stare ' + sotto + ' l\'ingresso 1.'); bad.add('s2l'); }
      else if (!(d2 < d1)) { errs.push('S2 sul grafico deve stare tra l\'ingresso 1 e S1.'); bad.add('s2l'); }
      else {
        // peso che porta a RR 1,4 con S2 su quel livello; se non esiste, il peso lo scrivi tu
        const pc = Math.abs(RR2 - RR1) > EPS ? (RR2 - T) / (RR2 - RR1) : NaN;
        const auto = pc >= 0.01 && pc <= 0.99;
        if (auto) p1 = pc;
        else { const m = N(D.p1, 'dec'); p1 = m >= 1 && m <= 99 ? m / 100 : 0.5; }
        lvl = { p1, auto };
        entries[0] = Object.assign({}, e, { S2fix: L2 });
      }
      if (errs.length) return { errs, bad };
    }
    const shares = entries.map(e => shq.sh[e.idx]);
    const res = compute({ s, one, fx, shares, entries, p1, int: true, dec: decOf() });
    res.entries.forEach((r, j) => { r.idx = entries[j].idx; });
    const used = shares.reduce((a, b) => a + b, 0);
    const missing = Array.from({ length: D.nE }, (_, i) => i).filter(i => !entries.some(e => e.idx === i));
    return { errs, bad, res, s, fx, one, p1, sh: shq.sh, etfInfo, raw, used, missing, lvl };
  }

  /* ---- vista ---- */
  function view() {
    const n = D ? D.nE : 1;
    let h = '<div class="top"><h1>Double entry</h1>' + (D ? '<div style="display:flex;gap:8px">' +
      '<button class="ib" data-da="tk:ren" aria-label="Rinomina ticker"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg></button>' +
      '<button class="ib" data-da="tk:del" aria-label="Elimina ticker"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/></svg></button></div>' : '') + '</div>';
    h += '<div class="chips">' + ST.list.map(t => '<button class="chip' + (D && t.id === D.id ? ' on' : '') + '" data-da="tk:sel:' + t.id + '">' +
      '<span class="tag" style="background:' + (t.dir === 'long' ? 'var(--grn)' : 'var(--red)') + '">' + (t.dir === 'long' ? 'L' : 'S') + '</span>' + esc(t.name) + '</button>').join('') +
      '<button class="chip add" data-da="tk:new" aria-label="Nuovo ticker">+</button></div>';
    if (!D) return h + '<div class="empty">Nessun ticker.<br>Tocca <b class="accc">+</b> per aggiungerne uno e scrivi il nome (es. "BSX").</div>';
    // rischio
    h += '<div class="card"><div class="rowsb"><div class="ttl">Rischio</div>' +
      seg('dir', D.dir, [['long', 'Long'], ['short', 'Short']], { long: 'long', short: 'short' }).replace('minmax(0,1fr)', 'auto') + '</div>' +
      field('Cifra tot rischio (' + D.acc + ')', 'tot', D.tot, { ph: 'es. 10000' }) +
      '<div class="kp" id="de_kp"></div><div id="de_kpe" class="small"></div>' +
      '<div class="g3"><label class="f"><span class="lh"><span>Valuta conto</span></span>' + ccySel('acc', D.acc) + '</label>' +
      '<label class="f"><span class="lh"><span>Valuta strumento</span></span>' + ccySel('ins', D.ins) + '</label>' +
      (D.acc !== D.ins ? field('1 ' + D.acc + ' = ? ' + D.ins, 'fx', D.fx, { ph: '1' }) : '<label class="f"><span class="lh"><span>Cambio</span></span><input class="in ro" value="1" readonly tabindex="-1"></label>') +
      '</div></div>';
    // ingressi
    h += '<div class="card"><div class="ttl">Ingressi previsti</div>' + seg('nE', n, [[1, '1'], [2, '2'], [3, '3']]) +
      (n > 1 ? '<div class="small">Scrivi solo gli ingressi che hai. Gli altri li aggiungi quando arrivano.</div>' : '');
    if (n > 1) h += '<div class="small" style="margin-bottom:-4px">Quota di rischio per ingresso</div>' + seg('quota', D.quota, [['eq', 'Uguale'], ['cus', 'Personalizzata']]);
    for (let i = 0; i < n; i++) {
      h += '<div class="g2">' + field(n > 1 ? 'Ingresso ' + (i + 1) + (i ? ' (quando arriva)' : '') : 'Prezzo di ingresso', 'E.' + i, D.E[i], { cls: n > 1 && D.quota === 'cus' ? '' : 's2' }) +
        (n > 1 && D.quota === 'cus' ? field('Quota %', 'q.' + i, D.q[i], { ph: C.fmt(100 / n, 2) }) : '') + '</div>';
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
      field('Stop S1', 'S1', D.S1) +
      '<div class="small" style="margin-bottom:-4px">Numero di TP</div>' + seg('nTP', D.nTP, [[1, '1'], [2, '2'], [3, '3'], [4, '4'], [5, '5']]) +
      '<div class="g3">';
    for (let k = 0; k < D.nTP; k++) h += field('TP' + (k + 1), 'TP.' + k, D.TP[k]);
    h += '</div>' + (D.nTP > 1 ? '<button class="btn2" data-da="eqtp" style="width:100%">TP equidistanti</button><div class="small">Li calcola dall\'ingresso 1 e dall\'ultimo TP.</div>' : '') +
      '<div class="small">S2 lo calcola il programma per arrivare a RR totale 1,4.</div></div>';
    // operazioni
    h += '<div class="card"><div class="ttl">Op1 e Op2</div>' +
      '<div class="small" style="margin-bottom:-4px">Pesi Op1 / Op2</div>' + seg('w', D.w, [['50', '50/50'], ['60', '60/40'], ['free', 'Libero']]) +
      (D.w === 'free' ? field('S2 sul grafico (facoltativo)', 's2l', D.s2l, { ph: 'es. il POC o un minimo' }) +
        '<div class="g2">' + field('Peso Op1 (1-99)', 'p1', D.p1, { ph: '50' }) + '<label class="f"><span class="lh"><span>Peso Op2</span></span><input class="in ro" id="de_p2" readonly tabindex="-1"></label></div>' +
        '<div class="small" id="de_lvlh">Se scrivi S2 sul grafico, il peso lo calcola l\'app per arrivare a RR 1,4.' + (D.nE > 1 ? ' Lo calcola sull\'ingresso 1 e lo usa per tutti.' : '') + '</div>' : '') +
      '<div class="g2">' + field('Decimali del prezzo', 'dec', D.dec, { mode: 'numeric', ph: '2' }) + field('Avviso stop vicino sotto %', 'near', D.near, { ph: '3' }) + '</div>' +
      '<div class="small">Op1 (lenta): stop S1, vende in parti uguali su tutti i TP. Op2 (aggressiva): stop S2, vende tutto al TP1.</div></div>';
    // ETF
    h += '<div class="card"><div class="rowsb"><div class="ttl">ETF e proxy</div>' +
      '<button class="btn2" data-da="etf">' + (D.etf ? 'Spegni' : 'Accendi') + '</button></div>' +
      (D.etf ? '<div class="small">I livelli sopra sono sul proxy: il programma li converte nei prezzi dell\'ETF e calcola lì.</div><div class="g3">' +
        field('Proxy ora', 'px', D.px) + field('ETF ora', 'en', D.en) + field('Leva ETF', 'lev', D.lev, { ph: '1' }) + '</div>' +
        '<div class="small">Leva: 1 normale, −1 inverso, 2 o 3 a leva, −2 o −3 inverso a leva.</div>'
        : '<div class="small">Accendi se i livelli sono sul grafico del proxy USA e compri l\'ETF europeo.</div>') + '</div>';
    // risultati
    h += '<div id="de_err" class="warnbox"></div>';
    h += '<div id="de_out"></div>';
    h += '<div class="small" style="text-align:center;margin:14px 0 4px">Calcolatore, non è un consiglio di investimento.</div>';
    return h;
  }
  function ccySel(k, v) {
    return '<select class="in" data-dk="' + k + '">' + Object.keys(CCY).map(c => '<option' + (c === v ? ' selected' : '') + '>' + c + '</option>').join('') + '</select>';
  }

  /* ---- risultati ---- */
  function outputs() {
    if (!D || !$('de_out')) return;
    const dec = decOf();
    const money = x => fin(x) ? C.fmt(x, 2) + ' ' + CCY[D.acc] : '—';
    const pr = x => fin(x) ? C.fmt(x, dec) : '—';
    const sz = x => fin(x) ? C.fmt(x, 0) : '—';
    const rr = x => fin(x) ? C.fmt(x, 2) : '—';
    const ev = evaluate();
    const useLvl = D.w === 'free' && String(D.s2l || '').trim() !== '';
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
      : 'Se scrivi S2 sul grafico, il peso lo calcola l\'app per arrivare a RR 1,4.' + (D.nE > 1 ? ' Lo calcola sull\'ingresso 1 e lo usa per tutti.' : '');
    if ($('de_p2')) $('de_p2').value = fin(pEff) ? C.fmt(100 - pEff * 100, pAuto ? 1 : 0) : '';
    // riquadro rischio
    const one = N(D.tot) * 0.01, shq = sharesOf(), p1 = pEff;

    if (one > 0 && fin(p1)) {
      const per = shq.sh || Array(D.nE).fill(1 / D.nE);
      const k = (l, v) => '<div class="k">' + l + '<b>' + v + '</b></div>';
      let kp = k('1%', money(one));
      if (D.quota === 'eq' || D.nE === 1) { const r0 = one * (shq.sh ? shq.sh[0] : 1 / D.nE); kp += k('Per ingresso', money(r0)) + k('Op1', money(r0 * p1)) + k('Op2', money(r0 * (1 - p1))); }
      $('de_kp').innerHTML = kp;
      $('de_kpe').innerHTML = D.quota === 'cus' && D.nE > 1 ? per.map((x, i) => 'Ingresso ' + (i + 1) + ': ' + money(one * x) + ' · Op1 ' + money(one * x * p1) + ' · Op2 ' + money(one * x * (1 - p1))).join('<br>') : '';
    } else { $('de_kp').innerHTML = ''; $('de_kpe').innerHTML = ''; }

    document.querySelectorAll('[data-dk]').forEach(el => { el.style.borderColor = ev.bad.has(el.dataset.dk) ? 'var(--red)' : ''; });
    const warn = [];
    if (!ev.res) {
      $('de_err').innerHTML = ev.errs.map(x => '<div>⚠︎ ' + esc(x) + '</div>').join('');
      $('de_out').innerHTML = '';
      return;
    }
    const R = ev.res, fx = ev.fx, multi = D.nE > 1, s = ev.s;
    const toAcc = x => x / fx;
    R.entries.forEach((e, i) => {
      const lab = multi ? 'Ingresso ' + (e.idx + 1) + ': ' : '';
      if (e.err) { warn.push(lab + e.err + (e.needRisk ? ' (rischio minimo ' + money(toAcc(e.needRisk)) + ').' : '.')); return; }
      if (e.noNeed) warn.push(lab + 'Op1 da sola fa già RR ' + C.fmt(e.RR1, 2) + ': la seconda operazione non serve per arrivare a 1,4.');
      if (e.capped && !e.noOp2) warn.push(lab + 'obiettivo già superato: S2 uguale a S1.');
      if (e.noOp2) warn.push(lab + 'con size intere Op2 non ha nemmeno 1 pezzo: non c\'è.');
      const near = N(D.near, 'dec');
      if (!e.noOp2 && fin(near) && e.d2 / e.E * 100 < near) warn.push(lab + 'S2 a ' + C.fmt(e.d2 / e.E * 100, 2) + '% dall\'ingresso: stop molto vicino, scatta facilmente.');
      for (let j = 0; j < i; j++) {
        const p = R.entries[j];
        if (!p.err && !p.noOp2 && s * (e.E - p.S2) <= 0) warn.push(lab + 'quando arrivi qui, Op2 dell\'ingresso ' + (p.idx + 1) + ' è già andata in stop.');
      }
    });
    if (ev.used > 1 + 1e-9) warn.push('Con gli ingressi scritti rischi ' + money(ev.one * ev.used) + ', oltre l\'1% (' + money(ev.one) + ').');
    if (R.tot && toAcc(R.tot.cap) > N(D.tot)) warn.push('Capitale investito (' + money(toAcc(R.tot.cap)) + ') maggiore della Cifra tot rischio.');
    if (D.etf && ev.etfInfo.L !== 1) warn.push('ETF ' + (ev.etfInfo.L < 0 ? 'inverso' : 'a leva') + ': i livelli convertiti sono approssimati.');
    if (D.etf && ev.etfInfo.L < 0) warn.push('ETF inverso: sull\'ETF la direzione è ' + (s > 0 ? 'long (lo compri)' : 'short') + '.');
    $('de_err').innerHTML = warn.map(x => '<div>⚠︎ ' + esc(x) + '</div>').join('');
    if (!R.tot) { $('de_out').innerHTML = ''; return; }

    const ok = R.entries.map(e => ({ e, i: e.idx })).filter(x => !x.e.err);
    const s2txt = e => e.noOp2 ? '—' : pr(e.S2) + (D.etf ? ' <span class="small">(proxy ' + pr(toProxy(e.S2)) + ')</span>' : '');
    // in alto, grandi
    let h = '<div class="card cost"><div class="ttl">Risultato</div>';
    h += '<div class="rowsb" style="align-items:baseline"><span>RR totale</span><b class="mono" style="font-size:28px;color:var(--tx)">' + rr(R.tot.RR) + '</b></div>';
    if (!multi) {
      const e = ok[0].e;
      h += '<div class="kp"><div class="k">RR1<b>' + rr(e.RR1) + '</b></div><div class="k">RR2<b>' + rr(e.RR2) + '</b></div><div class="k">S2<b>' + pr(e.S2) + '</b></div></div>';
      if (D.etf && !e.noOp2) h += '<div class="small">S2 sul proxy: ' + pr(toProxy(e.S2)) + '</div>';
    } else {
      h += '<div class="tbl"><div class="tr h" style="grid-template-columns:1fr 1fr 1fr 1.4fr 1fr"><span>Ingr.</span><span>RR1</span><span>RR2</span><span>S2</span><span class="r">RR tot</span></div>' +
        ok.map(x => '<div class="tr" style="grid-template-columns:1fr 1fr 1fr 1.4fr 1fr"><span>' + (x.i + 1) + '</span><span>' + rr(x.e.RR1) + '</span><span>' + rr(x.e.RR2) + '</span><span>' + s2txt(x.e) + '</span><span class="r">' + rr(x.e.RRtot) + '</span></div>').join('') + '</div>';
    }
    if (ev.missing.length) h += '<div class="small" style="color:var(--tx)">' + (ev.missing.length === 1 ? 'Ingresso ' : 'Ingressi ') + ev.missing.map(i => i + 1).join(' e ') + ' non ancora ' + (ev.missing.length === 1 ? 'inserito' : 'inseriti') + ': restano ' + money(ev.one * Math.max(0, 1 - ev.used)) + ' di rischio.</div>';
    h += '<div class="kp"><div class="k">Rischio totale<b>' + money(toAcc(R.tot.risk)) + '</b></div><div class="k">Se va tutto bene<b class="okc">' + money(toAcc(R.tot.gain)) + '</b></div><div class="k">Capitale investito<b>' + money(toAcc(R.tot.cap)) + '</b></div></div>';
    const pw = ok.map(x => x.e).filter(e => !e.noOp2);
    if (pw.length) {
      const w1 = R.tot.risk ? ok.reduce((a, x) => a + x.e.risk1, 0) / R.tot.risk : NaN;
      h += '<div class="small">Pesi veri Op1/Op2: ' + C.fmt(w1 * 100, 1) + ' / ' + C.fmt(100 - w1 * 100, 1) + (D.etf ? ' · prezzi in ' + D.ins + ' sull\'ETF' : '') + '</div>';
    }
    h += '</div>';

    // cifre da inserire
    const act = s > 0 ? 'Compra' : 'Vendi';
    const rows = [];
    ok.forEach(({ e, i }) => {
      const tp1 = e.tps.map((t, k) => 'TP' + (k + 1) + ' ' + pr(t) + ' × ' + sz(e.size1 / e.n));
      rows.push({ i, op: 'Op1', size: e.size1, price: e.E, stop: e.S1, tp: tp1, risk: e.risk1, gain: e.gain1 });
      if (!e.noOp2) rows.push({ i, op: 'Op2', size: e.size2, price: e.E, stop: e.S2, tp: ['TP1 ' + pr(e.tps[0]) + ' × ' + sz(e.size2)], risk: e.risk2, gain: e.gain2 });
    });
    const rowText = r => (multi ? 'Ingresso ' + (r.i + 1) + ' · ' : '') + r.op + ' · ' + act + ' ' + sz(r.size) + ' a ' + pr(r.price) + ' · Stop ' + pr(r.stop) + ' · ' + r.tp.join(' · ') + ' · Rischio ' + money(toAcc(r.risk)) + ' · Guadagno ' + money(toAcc(r.gain));
    DE._rows = rows.map(rowText);
    h += '<div class="card"><div class="ttl">Cifre da inserire</div>' +
      '<div class="small">' + rows.length + ' ordini di apertura.</div>';
    rows.forEach((r, j) => {
      const cash = r.size * r.price / fx;
      h += '<div class="deo"><b>' + (multi ? 'Ingresso ' + (r.i + 1) + ' · ' : '') + r.op + '</b>' +
        '<div style="font-size:15px"><span class="' + (s > 0 ? 'okc' : 'redc') + '" style="font-weight:700">' + act + ':</span> <b>' + sz(r.size) + ' azioni</b> · <b>' + money(cash) + '</b></div>' +
        '<div class="mono" style="font-size:13px;line-height:1.6">Prezzo ' + pr(r.price) + '<br>Stop ' + pr(r.stop) + '<br>' + r.tp.join('<br>') + '</div>' +
        '<div class="small">Rischio <span class="redc">' + money(toAcc(r.risk)) + '</span> · Guadagno <span class="okc">' + money(toAcc(r.gain)) + '</span> · RR <b style="color:var(--tx)">' + rr(r.gain / r.risk) + '</b></div></div>';
      // dopo l'ultima operazione di un ingresso: il totale da comprare e da vendere a ogni TP
      const next = rows[j + 1];
      if (!next || next.i !== r.i) {
        const e = R.entries.find(x => x.idx === r.i), q = e.size1 + (e.noOp2 ? 0 : e.size2);
        const sell = e.tps.map((t, k) => e.size1 / e.n + (k === 0 && !e.noOp2 ? e.size2 : 0));
        h += '<div class="deo" style="border:1px solid var(--acc);border-radius:10px;padding:10px;margin-top:8px">' +
          '<b>Totale' + (multi ? ' ingresso ' + (r.i + 1) : '') + ' (Op1 + Op2)</b>' +
          '<div style="font-size:15px"><span class="' + (s > 0 ? 'okc' : 'redc') + '" style="font-weight:700">' + act + ':</span> <b>' + sz(q) + ' azioni</b> · <b>' + money(q * e.E / fx) + '</b></div>' +
          '<div class="mono" style="font-size:13px;line-height:1.6">' + e.tps.map((t, k) => 'TP' + (k + 1) + ' ' + pr(t) + ': ' + (s > 0 ? 'vendi ' : 'ricompra ') + sz(sell[k]) + ' azioni').join('<br>') + '</div>' +
          '<div class="small">Rischio <span class="redc">' + money(toAcc(e.risk)) + '</span> · Guadagno <span class="okc">' + money(toAcc(e.gain)) + '</span> · RR <b style="color:var(--tx)">' + rr(e.RRtot) + '</b></div></div>';
      }
    });
    h += '</div>';

    // cosa succede se
    const cl = x => fin(x) ? (x >= 0 ? 'okc' : 'redc') : '';
    const cell = x => '<span class="r ' + cl(x) + '">' + (fin(x) ? (x > 0 ? '+' : x < 0 ? '−' : '') + C.fmt(Math.abs(toAcc(x)), 2) : '—') + '</span>';
    const nT = D.nTP;
    const sc = [['Tocca tutti i TP', e => e.sc.all]];
    for (let k = 1; k < nT; k++) sc.push([k === 1 ? 'TP1, poi torna a S1' : 'TP' + k + ', poi torna a S1', e => e.sc.back[k - 1]]);
    sc.push(['Scatta S2, poi Op1 fa tutti i TP', e => e.sc.s2]);
    sc.push(['Va subito a S1', e => e.sc.stop]);
    const cols = '1.8fr ' + ok.map(() => '1fr').join(' ') + (multi ? ' 1fr' : '');
    h += '<div class="card"><div class="ttl">Cosa succede se</div><div class="tbl"><div class="tr h" style="grid-template-columns:' + cols + '"><span></span>' +
      ok.map(x => '<span class="r">' + (multi ? 'Ingr. ' + (x.i + 1) : 'Risultato') + '</span>').join('') + (multi ? '<span class="r">Totale</span>' : '') + '</div>';
    sc.forEach(([lab, f]) => {
      const v = ok.map(x => f(x.e));
      const tot = v.reduce((a, b) => a + (fin(b) ? b : 0), 0);
      h += '<div class="tr" style="grid-template-columns:' + cols + ';font-size:12px"><span style="font-family:-apple-system,system-ui,sans-serif">' + lab + '</span>' + v.map(cell).join('') + (multi ? cell(tot) : '') + '</div>';
    });
    h += '</div><div class="small">Importi in ' + D.acc + '.' + (ok.some(x => x.e.capped) ? ' Dove S2 = S1, "scatta S2" vuol dire stop di tutte e due.' : '') +
      (multi ? ' Il totale suppone che tutti gli ingressi siano stati eseguiti prima del TP1.' : '') + '</div></div>';

    // grafico livelli
    h += '<div class="card"><div class="ttl">Livelli</div>' + chart(ok.map(x => x.e), pr) + '</div>';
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
    const m = /^E\.(\d)$/.exec(k);
    if (m) { const i = +m[1]; if (!String(ev.target.value).trim()) D.sh[i] = null; else if (!fin(D.sh[i])) D.sh[i] = 1 / D.nE; }
    save();
    if (k === 'acc' || k === 'ins') return rerender();
    outputs();
  });
  document.addEventListener('change', ev => {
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
        if (D) ['tot', 'acc', 'ins', 'fx', 'w', 'dec', 'near'].forEach(k => { t[k] = D[k]; });   // stesse impostazioni dell'ultimo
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

  const DE = { view, outputs, core };
  g.DoubleEntry = DE;
})(typeof self !== 'undefined' ? self : this);
