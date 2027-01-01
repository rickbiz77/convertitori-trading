/* Convertitori Trading v9 — interfaccia */
(function () {
  'use strict';
  const C = window.Calc;
  const KEY = 'convertitori-trading-v1';
  const $ = id => document.getElementById(id);
  const view = $('view');
  const MIN10 = 10 * 60 * 1000, DAY = 864e5;

  /* ================= Stato ================= */
  const newCert = name => ({
    v: 9,
    id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name: name || 'Nuovo',
    dir: 'short', kind: 'turbo', und: 'index',
    kidK: '', kidB: '', kidDate: '',
    B: '', bid: '', ask: '', F: '', U: '',
    ts: {},
    qty: '', amt: '', carico: '', cb: '', cs: '', rate: '', days: '',
    rev: '', hv: '', hp: '100', hr: '1',
    lv: [{ type: 'Stop', v: '' }, { type: 'TP', v: '' }],
    hist: [], trades: [], lastBase: null, needsReview: false
  });

  const defaults = () => ({
    tab: 'etf',
    etf: { mode: 'p2e', proxy: '', etf: '', lv: [{ type: 'TP', v: '' }, { type: 'Stop', v: '' }] },
    certs: [], active: null, sub: 'setup',
    set: { comm: '0,99', free: '250' }
  });

  let S;
  try { S = Object.assign(defaults(), JSON.parse(localStorage.getItem(KEY) || '{}')); }
  catch (e) { S = defaults(); }
  if (!S.set) S.set = defaults().set;
  if (!['setup', 'tp', 'agg', 'hedge'].includes(S.sub)) S.sub = 'setup';

  // migrazione delle schede della versione precedente
  function migrate(c) {
    if (c.v === 9) { const d = newCert(); Object.keys(d).forEach(k => { if (c[k] === undefined) c[k] = d[k]; }); return c; }
    const n = newCert(c.name);
    n.id = c.id; n.dir = c.dir || 'short';
    n.kind = c.barrEq === false ? 'mini' : 'turbo';
    n.und = c.fxU ? 'fx' : c.undFut ? 'commodity' : 'index';
    n.B = c.barrEq === false ? (c.B || '') : (c.K || '');
    n.bid = c.bid || ''; n.ask = c.ask || ''; n.F = c.fut || '';
    n.U = (c.fxU || c.undFut) ? '' : (c.spot || '');
    ['qty', 'amt', 'carico', 'cb', 'cs', 'rate', 'days', 'rev', 'hv', 'hp', 'hr'].forEach(k => { if (c[k] != null) n[k] = c[k]; });
    if (Array.isArray(c.lv)) n.lv = c.lv;
    n.hist = (c.hist || []).filter(x => isFinite(x.K)).map(x => ({ t: x.t, K: x.K, B: x.B, src: x.mode === 'passato' ? 'kid' : 'vecchio' }));
    n.needsReview = true;
    return n;
  }
  S.certs = S.certs.map(migrate);
  let U = {};        // modulo "Aggiorna" (non salvato)
  let unlocked = false;
  let PZ = null;        // riquadro "± pezzi" aperto (non salvato)
  const isSaved = c => c.hist.some(x => x.src === 'apertura' || x.src === 'agg'); // Setup sbloccato con "Correggi" (si richiude cambiando pagina)
  // posizione salvata = c'è già un'istantanea di apertura o un aggiornamento
  const isLocked = c => !unlocked && c.hist.some(x => x.src === 'apertura' || x.src === 'agg');
  let syncQ = false; // la Copertura scrive i pezzi in Setup

  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* pieno o privato */ } }
  const cert = () => S.certs.find(c => c.id === S.active) || null;

  /* ================= Utilità ================= */
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const N = (v, ref) => C.parseNum(v, ref);
  const fin = x => typeof x === 'number' && isFinite(x);
  const dayStr = t => new Date(t).toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' });
  const hm = t => new Date(t).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
  const dateT = s => { const t = Date.parse((s || '') + 'T12:00:00'); return fin(t) ? t : NaN; };

  function inp(key, val, o) {
    o = o || {};
    return '<input class="in' + (o.ro ? ' ro' : '') + '" data-k="' + key + '" value="' + esc(val) + '"' + (o.ro ? ' readonly tabindex="-1"' : '') + (o.type ? ' type="' + o.type + '"' : ' inputmode="' + (o.mode || 'decimal') + '"') +
      (o.ph ? ' placeholder="' + esc(o.ph) + '"' : '') + (o.id ? ' id="' + o.id + '"' : '') + (o.bad ? ' style="border-color:var(--red)"' : '') +
      ' autocomplete="off" autocorrect="off" spellcheck="false">';
  }
  function field(label, key, val, o) {
    o = o || {};
    return '<label class="f' + (o.cls ? ' ' + o.cls : '') + '"><span class="lh"><span>' + label + '</span>' +
      (o.right != null ? '<span id="' + (o.rightId || '') + '">' + o.right + '</span>' : '') + '</span>' + inp(key, val, o) + '</label>';
  }
  function sel(key, val, options) {
    return '<select class="in" data-k="' + key + '">' + options.map(o => '<option' + (o === val ? ' selected' : '') + '>' + o + '</option>').join('') + '</select>';
  }
  function segBtns(act, cur, opts, cls) {
    return '<div class="seg in-card" style="grid-template-columns:repeat(' + opts.length + ',minmax(0,1fr))">' +
      opts.map(o => '<button data-act="' + act + ':' + o[0] + '" class="' + (cur === o[0] ? 'on' + (cls && cls[o[0]] ? ' ' + cls[o[0]] : '') : '') + '">' + o[1] + '</button>').join('') + '</div>';
  }
  const lvColor = t => /stop/i.test(t) ? 'redc' : /tp|target|resist/i.test(t) ? 'okc' : 'accc';
  const sub2 = t => '<div style="font-size:11px;font-weight:600;color:var(--mut);margin-top:2px">' + t + '</div>';

  /* ================= Numeri e modello del certificato ================= */
  function nums(c) {
    const ref = N(c.F) || N(c.B) || N(c.kidK);
    const n = {
      dir: c.dir, kind: c.kind, und: c.und,
      B: N(c.B, ref), kidK: N(c.kidK, ref), kidB: N(c.kidB, ref), kidT: dateT(c.kidDate),
      bid: N(c.bid, 'dec'), ask: N(c.ask, 'dec'), F: N(c.F, ref), U: N(c.U, ref),
      amt: N(c.amt), qtyIn: N(c.qty, 'dec'), carico: N(c.carico, 'dec'),
      cbIn: N(c.cb, 'dec'), csIn: N(c.cs, 'dec'), rate: N(c.rate, 'dec'), days: N(c.days, 'dec')
    };
    n.comm = N(S.set.comm, 'dec'); n.free = N(S.set.free);
    n.qtyAuto = !(n.qtyIn > 0) && n.amt > 0 && n.ask > 0;
    n.qty = n.qtyIn > 0 ? n.qtyIn : n.qtyAuto ? C.qtyFromAmount(n.amt, n.ask, fin(n.cbIn) ? n.cbIn : n.comm, fin(n.cbIn) ? NaN : n.free) : NaN;
    n.car = fin(n.carico) ? n.carico : n.ask;
    return n;
  }
  const commBuy = (n, v) => fin(n.cbIn) ? n.cbIn : C.commFor(v, n.comm, n.free);
  const commSell = (n, v) => fin(n.csIn) ? n.csIn : C.commFor(v, n.comm, n.free);

  // stato di Wall Street per gli indici: a mercato chiuso lo spot è fermo -> uso l'ultima base buona
  function baseInfo(c, n) {
    if (c.und !== 'index') return { override: NaN, note: '' };
    const tF = c.ts.F || Date.now();
    if (C.nyOpen(tF)) return { override: NaN, note: '' };
    if (c.lastBase && fin(c.lastBase.v)) {
      return { override: c.lastBase.v, note: 'Wall Street chiusa: lo spot è fermo, uso la differenza grafico − spot delle ' + hm(c.lastBase.t) + ' del ' + dayStr(c.lastBase.t) + ' (' + C.fmtLvl(c.lastBase.v) + ' punti).' };
    }
    return { override: NaN, note: 'Wall Street chiusa: lo spot dell\'indice è fermo a ieri sera, stop e TP possono essere imprecisi. Aggiorna dopo le 15:30.' };
  }
  // sensibilità imparata: due istantanee con distanza dalla barriera cambiata di almeno il 15%
  function learnedSlope(c) {
    if (c.und === 'fx') return NaN;
    const h = c.hist.filter(x => fin(x.d) && fin(x.mid)).sort((a, b) => a.t - b.t);
    for (let i = h.length - 1; i > 0; i--) {
      for (let j = i - 1; j >= 0; j--) {
        const a = h[j], b = h[i];
        if (Math.abs(b.d - a.d) / a.d > 0.15) {
          const sl = (b.mid - a.mid) / (b.d - a.d), raw = b.mid / b.d;
          if (sl > 0.8 * raw && sl < 1.25 * raw) return sl;
          return NaN;
        }
      }
    }
    return NaN;
  }
  function modelOf(c, over) {
    const n = Object.assign(nums(c), over || {});
    const bi = over && 'baseOverride' in over ? { override: over.baseOverride, note: '' } : baseInfo(c, n);
    const M = C.model({ dir: c.dir, kind: c.kind, und: c.und, B: n.B, kidK: n.kidK, kidB: n.kidB, bid: n.bid, ask: n.ask, F: n.F, U: n.U, baseOverride: bi.override, slopeOverride: learnedSlope(c) });
    M.n = n; M.baseNote = bi.note;
    return M;
  }
  function missing(c, n) {
    const m = [];
    if (c.kind === 'mini' && (!fin(n.kidK) || !fin(n.kidB))) m.push('strike e barriera del KID');
    if (!fin(n.B)) m.push('barriera KO');
    if (!(n.bid > 0)) m.push('Vendi');
    if (!fin(n.ask)) m.push('Acquista');
    if (!fin(n.F)) m.push('prezzo del grafico');
    if (c.und === 'index' && !fin(n.U) && !(c.lastBase && !C.nyOpen(c.ts.F || Date.now()))) m.push('spot dell\'indice');
    return m;
  }
  // avvisi: dati mancanti, incoerenti, copiati in momenti diversi
  function problems(c, M) {
    const n = M.n, out = [];
    const m = missing(c, n);
    if (m.length) out.push('Manca: ' + m.join(', ') + '.');
    if (fin(n.bid) && n.bid <= 0) out.push('Il prezzo Vendi è zero: il mercato del certificato è chiuso, riprova quando è aperto.');
    if (fin(n.ask) && fin(n.bid) && n.ask < n.bid) out.push('Acquista è più basso di Vendi: probabilmente sono invertiti.');
    if (M.err.includes('ko')) out.push('Con questi numeri il sottostante è oltre la barriera: certificato in knock-out o dati sbagliati.');
    if (c.und === 'index' && fin(n.U) && fin(n.F) && Math.abs(n.F - n.U) / n.U > 0.02) out.push('Grafico e spot differiscono di più del 2%: controlla di aver copiato i prezzi giusti.');
    const indexClosed = c.und === 'index' && c.lastBase && !C.nyOpen(c.ts.F || Date.now());
    const keys = ['bid', 'ask', 'F'].concat(c.und !== 'fx' && String(c.U).trim() && !indexClosed ? ['U'] : []);
    const ts = keys.map(k => c.ts[k]).filter(fin);
    if (ts.length > 1 && Math.max.apply(null, ts) - Math.min.apply(null, ts) > MIN10) {
      const newest = Math.max.apply(null, ts);
      const names = { B: 'barriera', bid: 'Vendi', ask: 'Acquista', F: 'grafico', U: c.und === 'index' ? 'spot' : 'sottostante' };
      const old = keys.filter(k => fin(c.ts[k]) && newest - c.ts[k] > MIN10).map(k => names[k] + ' (' + hm(c.ts[k]) + ')');
      out.push('Numeri copiati in momenti diversi: ' + old.join(', ') + ' contro ' + hm(newest) + '. Ricopiali, finché non lo fai i risultati non sono affidabili.');
    }
    if (M.baseNote) out.push(M.baseNote);
    return out;
  }
  const isStale = c => (Date.now() - lastSnapT(c)) / DAY > 3 && c.hist.some(x => x.src === 'apertura' || x.src === 'agg');
  const lastSnapT = c => c.hist.filter(x => x.src !== 'kid').reduce((a, x) => Math.max(a, x.t), 0);

  // letture dello strike: KID + istantanee salvate
  function readings(c, n) {
    const r = c.hist.filter(x => fin(x.K) && x.src !== 'vecchio' && x.newB !== false).map(x => ({ t: x.t, K: x.K, src: x.src }));
    if (fin(n.kidK) && fin(n.kidT)) r.push({ t: n.kidT, K: n.kidK, src: 'kid' });
    return r;
  }
  function finInfo(c, M) {
    const n = M.n;
    if (fin(n.rate) && fin(M.K)) return { ptsDay: C.ptsDayFromRate(M.K, n.rate), ratePct: n.rate, src: 'man' };
    const f = C.finFromReadings(readings(c, n), c.dir);
    if (!f || f.ptsDay == null) return { ptsDay: null, src: 'none', jumps: f ? f.jumps : [] };
    if (f.anom) return { ptsDay: null, src: 'anom', ratePct: f.ratePct, f };
    return { ptsDay: f.ptsDay, ratePct: f.ratePct, src: 'mis', f };
  }
  // controllo di coerenza: la sensibilità del certificato deve restare quasi uguale tra due istantanee
  function coherence(c) {
    const h = c.hist.filter(x => fin(x.sens)).sort((a, b) => a.t - b.t);
    if (h.length < 2) return null;
    const a = h[h.length - 2], b = h[h.length - 1];
    const diff = Math.abs(b.sens / a.sens - 1);
    return { ok: diff < 0.04, diff };
  }
  function snapshot(c, M, src) {
    const n = M.n;
    return { t: Date.now(), src, K: M.K, B: n.B, bid: n.bid, ask: n.ask, F: n.F, U: n.U, base: M.base, sens: M.fxU ? M.m : M.mid / M.d, d: M.d, mid: M.mid };
  }
  function rememberBase(c, M) {
    if (c.und === 'index' && M.ok && fin(M.n.U) && C.nyOpen(c.ts.F || Date.now()) && fin(c.ts.U) && Math.abs((c.ts.U || 0) - (c.ts.F || 0)) < MIN10) {
      c.lastBase = { v: M.base, t: c.ts.F };
    }
  }

  /* ================= Viste ================= */
  function render() {
    $('nav-etf').classList.toggle('on', S.tab === 'etf');
    $('nav-turbo').classList.toggle('on', S.tab === 'turbo');
    $('nav-de').classList.toggle('on', S.tab === 'de');
    $('nav-pf').classList.toggle('on', S.tab === 'pf');
    if (S.tab === 'pf') { view.innerHTML = window.DoubleEntry.pfView(); window.DoubleEntry.pfOutputs(); return; }
    if (S.tab === 'de') { view.innerHTML = window.DoubleEntry.view(); window.DoubleEntry.outputs(); return; }
    view.innerHTML = S.tab === 'etf' ? vEtf() : vTurbo();
    outputs();
  }

  /* ---------- ETF ---------- */
  function vEtf() {
    const e = S.etf, p2e = e.mode !== 'e2p';
    let h = '<div class="top"><h1>ETF ↔ Proxy</h1></div>';
    h += '<div class="seg" style="grid-template-columns:repeat(2,minmax(0,1fr))">' +
      '<button data-act="etf:p2e" class="' + (p2e ? 'on' : '') + '">Proxy → ETF</button>' +
      '<button data-act="etf:e2p" class="' + (!p2e ? 'on' : '') + '">ETF → Proxy</button></div>';
    h += '<div class="card"><div class="ttl">Punto di aggancio</div><div class="g2">' +
      field('Proxy ora (USD)', 'etf.proxy', e.proxy) + field('ETF EU ora (EUR)', 'etf.etf', e.etf) + '</div>' +
      '<div class="small">Prendi i due prezzi nello stesso momento, tra le 15:30 e la chiusura europea.</div></div>';
    h += '<div class="card"><div class="rowsb"><div class="ttl">Livelli ' + (p2e ? 'proxy → ETF' : 'ETF → proxy') + '</div>' +
      '<button class="btn2" data-act="etf:add">+ livello</button></div>';
    e.lv.forEach((l, i) => {
      h += '<div class="lv"><div class="lvin">' +
        sel('etf.lv.' + i + '.type', l.type, ['TP', 'Stop', 'Supporto', 'Resistenza', 'Livello']) +
        inp('etf.lv.' + i + '.v', l.v, { ph: p2e ? 'livello proxy' : 'livello ETF' }) +
        '<button class="del" data-act="etf:del:' + i + '" aria-label="Elimina livello">×</button></div>' +
        '<div class="lvout" id="oe' + i + '"></div></div>';
    });
    if (!e.lv.length) h += '<div class="small">Nessun livello.</div>';
    return h + '</div>';
  }

  /* ---------- Turbo ---------- */
  function vTurbo() {
    const c = cert();
    let h = '<div class="top"><h1>Turbo</h1><div style="display:flex;gap:8px">' +
      '<button class="ib" data-act="set:open" aria-label="Impostazioni e backup"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg></button>' +
      (c ? '<button class="ib" data-act="menu:open" aria-label="Opzioni certificato: rinomina, duplica, elimina"><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg></button>' : '') +
      '</div></div>';
    h += '<div class="chips">';
    S.certs.forEach(x => {
      h += '<button class="chip' + (x.id === S.active ? ' on' : '') + '" data-act="cert:sel:' + x.id + '">' +
        '<span class="tag" style="background:' + (x.dir === 'long' ? 'var(--grn)' : 'var(--red)') + '">' + (x.dir === 'long' ? 'L' : 'S') + '</span>' +
        esc(x.name) + (isStale(x) || x.needsReview ? '<span class="dot" aria-label="da aggiornare"></span>' : '') + '</button>';
    });
    h += '<button class="chip add" data-act="cert:new" aria-label="Nuovo certificato">+</button></div>';
    if (!c) return h + '<div class="empty">Nessun certificato.<br>Tocca <b class="accc">+</b> per aggiungerne uno e dagli un nome (es. "NDX SG").</div>';
    const subs = [['setup', 'Setup'], ['tp', 'Stop / TP'], ['agg', 'Aggiorna'], ['hedge', 'Copertura']];
    h += '<div class="seg" style="grid-template-columns:repeat(4,minmax(0,1fr))">' +
      subs.map(s => '<button data-act="sub:' + s[0] + '" class="' + (S.sub === s[0] ? 'on' : '') + '">' + s[1] + '</button>').join('') + '</div>';
    if (c.needsReview) {
      h += '<div class="banner red"><span>Scheda della versione precedente: completa in Setup strike e data dal KID e controlla barriera e prezzi.</span>' +
        '<button class="btn2" data-act="c:reviewed">Fatto</button></div>';
    } else if (isStale(c) && S.sub !== 'agg') {
      h += '<button class="banner" data-act="sub:agg"><span>Prezzi non aggiornati da <b>' + Math.floor((Date.now() - lastSnapT(c)) / DAY) + ' giorni</b>: ricopiali per misurare il finanziamento.</span><b class="accc">Aggiorna ›</b></button>';
    }
    if (S.sub === 'tp') h += vTp(c);
    else if (S.sub === 'agg') h += vAgg(c);
    else if (S.sub === 'hedge') h += vHedge(c);
    else h += vSetup(c);
    return h;
  }

  const tsLab = (c, k) => fin(c.ts[k]) ? ' · ' + hm(c.ts[k]) : '';
  function commPh() {
    const cm = N(S.set.comm, 'dec'), fr = N(S.set.free);
    return 'auto ' + C.fmt(fin(cm) ? cm : 0, 2) + (fr > 0 ? ' / 0 da ' + C.fmt(fr, 0) : '');
  }

  function vSetup(c) {
    const L = isLocked(c), saved = c.hist.some(x => x.src === 'apertura' || x.src === 'agg'), ro = { ro: L };
    const lk = (o) => Object.assign({}, o || {}, ro);
    let h = '';
    if (saved) h += L
      ? '<div class="lockbar"><span>🔒 Dati bloccati. I prezzi nuovi si mettono in <b>Aggiorna</b>.</span><button data-act="lock:open">Correggi</button></div>'
      : '<div class="lockbar open"><span>✏️ Stai correggendo i dati. Le correzioni non entrano nello storico.</span><button data-act="lock:close">Fatto</button></div>';
    h += '<div class="card' + (L ? ' locked' : '') + '"><div class="rowsb"><div class="ttl">Certificato</div>' +
      '<div class="seg in-card" style="grid-template-columns:repeat(2,auto)">' +
      '<button data-act="c:dir:long" class="' + (c.dir === 'long' ? 'on long' : '') + '" style="padding:0 14px">Long</button>' +
      '<button data-act="c:dir:short" class="' + (c.dir === 'short' ? 'on short' : '') + '" style="padding:0 14px">Short</button></div></div>';
    h += segBtns('c:kind', c.kind, [['turbo', 'Turbo'], ['mini', 'Mini-Future']]);
    h += '<div class="small" style="margin-bottom:-4px">Tipo di sottostante</div>' + segBtns('c:und', c.und, [['index', 'Indice'], ['commodity', 'Materia prima'], ['fx', 'Cambio']]);
    h += sub2('DAL KID') + '<div class="g2">' +
      field('Strike alla data del KID', 'c.kidK', c.kidK, lk()) +
      (c.kind === 'mini' ? field('Barriera alla data del KID', 'c.kidB', c.kidB, lk()) : '') +
      (L ? field('Data del KID', 'c.kidDateRO', c.kidDate ? c.kidDate.split('-').reverse().join('/') : '', { ro: true, cls: c.kind === 'mini' ? 's2' : '' })
        : field('Data del KID', 'c.kidDate', c.kidDate, { type: 'date', cls: c.kind === 'mini' ? 's2' : '' })) + '</div>';
    h += sub2('DAL BROKER (pagina del certificato)') + '<div class="g2">' +
      field('Barriera KO' + tsLab(c, 'B'), 'c.B', c.B, lk({ cls: 's2' })) +
      field('Vendi' + tsLab(c, 'bid'), 'c.bid', c.bid, lk()) + field('Acquista' + tsLab(c, 'ask'), 'c.ask', c.ask, lk()) + '</div>';
    h += sub2('DAL GRAFICO') + '<div class="g2">' +
      field('Prezzo adesso sul tuo grafico' + tsLab(c, 'F'), 'c.F', c.F, lk({ cls: c.und === 'fx' ? 's2' : '' })) +
      (c.und === 'index' ? field('Spot dell\'indice (es. NDX)' + tsLab(c, 'U'), 'c.U', c.U, lk()) : '') +
      (c.und === 'commodity' ? field('Sottostante del certificato' + tsLab(c, 'U'), 'c.U', c.U, lk({ ph: 'se diverso dal grafico' })) : '') + '</div>' +
      (c.und === 'commodity' ? '<div class="small">Solo se il certificato usa un\'altra scadenza del future (es. WTI Febbraio 2027 = CLG2027 su TradingView). Se il tuo grafico è già su quella, lascia vuoto.</div>' : '');
    h += '<div class="kp"><div class="k">Dist. KO<b id="o_dist">—</b></div><div class="k">Leva<b id="o_lev">—</b></div><div class="k">Spread<b id="o_spr">—</b></div></div>' +
      '<div id="o_err" class="warnbox"></div>' +
      '<div id="o_fin" class="k" style="font-size:12px"></div></div>';

    h += '<div class="card"><div class="ttl">Posizione</div><div class="g3' + (L ? ' locked' : '') + '">' +
      field('Pezzi', 'c.qty', c.qty, lk({ mode: 'numeric', id: 'i_qty' })) +
      field('o Costo acq. ora €', 'c.amt', c.amt, lk({ id: 'i_amt' })) +
      field('Prezzo carico €', 'c.carico', c.carico, lk({ id: 'i_car' })) + '</div><div class="g2">' +
      field('Comm. acq. €', 'c.cb', c.cb, lk({ ph: commPh() })) + field('Comm. vend. €', 'c.cs', c.cs, lk({ ph: commPh() })) +
      field('Finanziamento %/anno (facolt.)', 'c.rate', c.rate, lk({ ph: 'vuoto = misurato' })) + field('Giorni tenuta', 'c.days', c.days, { mode: 'numeric' }) +
      '</div><div class="small" id="o_qty"></div>' + (saved ? pzHtml(c) : '') + '</div>';
    h += '<div class="card cost"><div class="ttl">Costi e risultato</div><div id="o_cost" style="display:flex;flex-direction:column;gap:6px"></div></div>';
    return h;
  }

  function vTp(c) {
    let h = '<div class="card" style="flex-direction:row;justify-content:space-between;align-items:center;padding:9px 12px;font-size:12px;color:var(--mut)">' +
      '<span>Carico <b class="mono" style="color:var(--tx)" id="o_tcar">—</b></span><span>Pezzi <b class="mono" style="color:var(--tx)" id="o_tqty">—</b></span>' +
      '<span>Ora <b class="mono" style="color:var(--tx)" id="o_now">—</b></span></div>';
    h += '<div id="o_tmiss" class="warnbox"></div>';
    h += '<div class="card"><div class="rowsb"><div class="ttl">Livelli dal tuo grafico</div><button class="btn2" data-act="c:addlv">+ livello</button></div>';
    c.lv.forEach((l, i) => {
      h += '<div class="lv" id="lvb' + i + '"><div class="lvin">' +
        sel('c.lv.' + i + '.type', l.type, ['Stop', 'TP', 'TP1', 'TP2', 'TP3', 'Livello']) +
        inp('c.lv.' + i + '.v', l.v, { ph: 'livello sul tuo grafico' }) +
        '<button class="del" data-act="c:dellv:' + i + '" aria-label="Elimina livello">×</button></div>' +
        '<div class="lvout" id="ot' + i + '"></div><div id="ow' + i + '"></div></div>';
    });
    if (!c.lv.length) h += '<div class="small">Nessun livello.</div>';
    h += '<div class="small">Prezzi del certificato al Vendi (quello che incassi). P&amp;L al netto delle commissioni. Prezzo di carico e pezzi si cambiano in Setup.</div></div>';
    h += '<div class="card"><div class="ttl">Al contrario: certificato → grafico</div><div class="g2">' +
      field('Prezzo certificato €', 'c.rev', c.rev) +
      '<div class="k" style="align-self:end;height:44px;display:flex;flex-direction:column;justify-content:center">Sul tuo grafico<b id="o_rf" class="accc">—</b></div></div></div>';
    return h;
  }

  function vAgg(c) {
    const n = nums(c);
    let h = '<div class="card"><div class="rowsb"><div class="ttl">Aggiorna prezzi</div><span class="small mono">' +
      (lastSnapT(c) ? 'ultimo: ' + dayStr(lastSnapT(c)) : 'nessun aggiornamento') + '</span></div>' +
      '<div class="small">Scrivi solo quello che è cambiato. I campi che lasci vuoti restano come prima (il valore in grigio). Servono sempre Vendi e il prezzo del grafico di adesso.</div><div class="g2">' +
      field('Barriera KO', 'u.B', U.B, { ph: c.B, cls: 's2' }) +
      field('Vendi', 'u.bid', U.bid, { ph: c.bid }) + field('Acquista', 'u.ask', U.ask, { ph: c.ask }) +
      field('Prezzo sul tuo grafico', 'u.F', U.F, { ph: c.F, cls: c.und === 'index' ? '' : 's2' }) +
      (c.und === 'index' ? field('Spot dell\'indice', 'u.U', U.U, { ph: c.U }) : '') +
      (c.und === 'commodity' && String(c.U).trim() ? field('Sottostante del certificato', 'u.U', U.U, { ph: c.U, cls: 's2' }) : '') +
      '</div><div id="o_uerr" class="warnbox"></div>' +
      '<button class="btn" data-act="u:save" id="b_save">Salva aggiornamento</button></div>';
    h += '<div class="card"><div class="ttl">Finanziamento</div><div id="o_afin" style="display:flex;flex-direction:column;gap:6px;font-size:13px"></div></div>';
    h += '<div class="card"><div class="ttl">Prezzi da mettere negli ordini</div><div class="tbl" id="o_utab"></div></div>';
    h += '<div class="card"><div class="ttl">Storico</div><div id="o_hist" class="small mono" style="line-height:1.6"></div></div>';
    return h;
  }

  function vHedge(c) {
    const fx = c.und === 'fx';
    let h = '<div class="card"><div class="ttl">' + (fx ? 'Esposizione da coprire' : 'Posizione da coprire') + '</div><div class="g2">' +
      field(fx ? 'Esposizione in dollari (€)' : 'Valore ETF €', 'c.hv', c.hv, { cls: 's2', ph: fx ? 'es. 41000' : 'es. 3000' }) +
      field('% da coprire', 'c.hp', c.hp) + (fx ? '<div></div>' : field('Rapporto', 'c.hr', c.hr, { ph: '1' })) + '</div>' +
      '<div class="small">' + (fx ? 'Il valore in euro di quello che hai in dollari.' : 'Rapporto = 1 se l\'ETF segue lo stesso indice del turbo. Se è un indice diverso, metti quanto si muove l\'ETF per ogni 1% dell\'indice (es. 0,8).') + '</div>' +
      '<div id="o_hmiss" class="warnbox"></div></div>';
    h += '<div class="card cost"><div class="ttl">' + (isSaved(c) ? 'Pezzi per la copertura' : 'Da comprare') + '</div><div id="o_hbuy" style="display:flex;flex-direction:column;gap:6px"></div>' + (isSaved(c) ? pzHtml(c) : '') + '</div>';
    h += '<div class="card"><div class="ttl">Effetto sui tuoi livelli</div><div class="tbl" id="o_htab"></div>' +
      '<div class="small">Importi in €, turbo al netto di costo e commissioni. I livelli sono quelli di "Stop / TP".</div></div>';
    return h;
  }

  /* ================= Output ================= */
  function setH(id, html) { const el = $(id); if (el) el.innerHTML = html; }
  function setT(id, t) { const el = $(id); if (el) el.textContent = t; }
  const warnList = arr => arr.map(x => '<div>⚠︎ ' + esc(x) + '</div>').join('');

  function outputs() {
    if (S.tab === 'etf') return outEtf();
    if (S.tab === 'de') return window.DoubleEntry.outputs();
    if (S.tab === 'pf') return window.DoubleEntry.pfOutputs();
    const c = cert();
    if (!c) return;
    const M = modelOf(c);
    if (S.sub === 'tp') outTp(c, M);
    else if (S.sub === 'agg') outAgg(c, M);
    else if (S.sub === 'hedge') outHedge(c, M);
    else outSetup(c, M);
  }

  function outEtf() {
    const e = S.etf;
    const pr = N(e.proxy), et = N(e.etf, 'dec');
    e.lv.forEach((l, i) => {
      const v = N(l.v, e.mode === 'e2p' ? 'dec' : pr);
      const r = C.etfConvert(e.mode, pr, et, v);
      if (!fin(r.out)) {
        const miss = [];
        if (!(pr > 0)) miss.push('proxy ora');
        if (!(et > 0)) miss.push('ETF ora');
        setH('oe' + i, '<span>' + (fin(v) && miss.length ? 'Manca: ' + miss.join(', ') : '—') + '</span>');
        return;
      }
      setH('oe' + i, '<span>' + (e.mode === 'e2p' ? 'Proxy' : 'ETF') + ' <span class="big">' +
        (e.mode === 'e2p' ? C.fmtLvl(r.out) : C.fmtCert(r.out)) + '</span></span><span class="' + (r.pct >= 0 ? 'okc' : 'redc') + '">' + C.fmtPct(r.pct) + '</span>');
    });
  }

  const eur = x => C.fmtEur(x);
  function finHtml(c, M, long) {
    const fi = finInfo(c, M), n = M.n;
    const q = n.qty > 0 ? n.qty : NaN;
    if (fi.src === 'anom') return '<span class="redc">Finanziamento anomalo (' + C.fmt(fi.ratePct, 1) + '%/anno): controlla data e strike del KID o lo storico.</span>';
    if (fi.ptsDay == null) {
      return 'Finanziamento: <b class="accc">da misurare</b>' + (long ? '<div class="small" style="margin-top:3px">Inserisci strike e data del KID, oppure aggiorna i prezzi tra qualche giorno.</div>' : '') +
        (fi.jumps && fi.jumps.length ? '<div class="small">Salto della barriera il ' + dayStr(fi.jumps[0].t) + ' (rollover o dividendo): escluso dal calcolo.</div>' : '');
    }
    if (!M.ok) return 'Finanziamento: ' + C.fmt(fi.ratePct, 2) + '%/anno';
    const perDayPiece = fi.ptsDay * M.perPoint;
    let h = '<div class="rowsb"><span>Finanziamento' + (fi.src === 'man' ? ' (manuale)' : '') + '</span><b class="mono">' +
      (fin(q) ? (perDayPiece < 0 ? 'a favore ' : '') + eur(Math.abs(perDayPiece * q)) + '/giorno · ' : '') + C.fmt(fi.ratePct, 2) + '%/anno' + (fi.src === 'mis' ? ' <span class="okc">✓</span>' : '') + '</b></div>';
    if (fi.src === 'mis' && long) {
      h += '<div class="small" style="margin-top:3px">Misurato da ' + C.fmtLvl(fi.f.from.K) + ' (' + dayStr(fi.f.from.t) + ') a ' + C.fmtLvl(fi.f.to.K) + ' (' + dayStr(fi.f.to.t) + ')' +
        (fin(q) ? ': ' + eur(Math.abs(perDayPiece * q)) + ' al giorno sui tuoi ' + C.fmt(q, 0) + ' pezzi.' : '.') + '</div>';
      if (fi.f.jumps.length) h += '<div class="small">Salto della barriera il ' + dayStr(fi.f.jumps[0].t) + ' (rollover o dividendo): escluso dal calcolo.</div>';
    }
    return h;
  }

  function outSetup(c, M) {
    pzOut(c);
    const n = M.n;
    setT('o_dist', M.ok ? C.fmt(M.dist * 100, 2) + '%' : '—');
    setT('o_lev', M.ok ? C.fmt(M.lev, 1) + 'x' : '—');
    setT('o_spr', fin(n.bid) && n.ask >= n.bid && n.ask > 0 ? C.fmt((n.ask - n.bid) / n.ask * 100, 2) + '%' : '—');
    setH('o_err', warnList(problems(c, M)));
    setH('o_fin', finHtml(c, M, true));
    const iq = $('i_qty'); if (iq) iq.placeholder = n.qtyAuto && fin(n.qty) ? String(n.qty) : '';
    const ia = $('i_amt'); if (ia) ia.placeholder = n.qtyIn > 0 && n.ask > 0 ? C.toField(n.qtyIn * n.ask, 2) : '';
    const ic = $('i_car'); if (ic) ic.placeholder = fin(n.ask) ? C.toField(n.ask) + ' (ora)' : '';
    setH('o_qty', n.qtyAuto && fin(n.qty) ? 'Con ' + eur(n.amt) + ' compri <b style="color:var(--tx)">' + n.qty + ' pezzi</b>: ' + eur(n.qty * n.ask) + ' + commissione ' + eur(commBuy(n, n.qty * n.ask)) + '.' : '');
    if (!M.ok) { setH('o_cost', '<div class="small">Completa i dati del certificato per vedere costi e risultato.</div>'); return; }
    const fi = finInfo(c, M);
    const perPiece = !(n.qty > 0), q = perPiece ? 1 : n.qty;
    const cb = perPiece ? 0 : commBuy(n, n.car * q), cs = perPiece ? 0 : commSell(n, n.bid * q);
    const spreadCost = (n.ask - n.bid) * q;
    const finCost = fi.ptsDay != null && fin(n.days) ? fi.ptsDay * M.perPoint * n.days * q : null;
    const tot = spreadCost + cb + cs + (finCost || 0);
    const ctrv = n.car * q;
    let h = perPiece ? '<div class="small">Costi per 1 pezzo, commissioni escluse. Metti pezzi o costo d\'acquisto per i totali.</div>'
      : '<div class="cl"><span>Controvalore (carico ' + C.fmtCert(n.car) + ')</span><span class="mono">' + eur(ctrv) + '</span></div>';
    h += '<div class="cl"><span>Spread (' + C.fmt((n.ask - n.bid) / n.ask * 100, 2) + '% del certificato)</span><span class="mono">' + eur(spreadCost) + '</span></div>';
    if (!perPiece) h += '<div class="cl"><span>Commissioni (acq. ' + C.fmt(cb, 2) + ' + vend. ' + C.fmt(cs, 2) + ')</span><span class="mono">' + eur(cb + cs) + '</span></div>';
    let totLab = 'Totale';
    if (finCost != null) h += '<div class="cl"><span>Finanziamento ' + C.fmt(n.days, 0) + ' gg</span><span class="mono">' + (finCost < 0 ? 'a favore ' : '') + eur(Math.abs(finCost)) + '</span></div>';
    else { h += '<div class="cl"><span>Finanziamento</span><span class="accc" style="font-weight:600">' + (fi.ptsDay == null ? 'da misurare' : 'metti i giorni') + '</span></div>'; totLab = 'Totale (senza finanz.)'; }
    h += '<div class="hr"></div><div class="cl" style="font-weight:600"><span style="color:var(--tx)">' + totLab + (perPiece ? ' per pezzo' : '') + '</span><span class="mono">' + eur(tot) + ' · ' + C.fmt(tot / ctrv * 100, 2) + '%</span></div>';
    const bePts = (tot / q) / M.perPoint, sg = c.dir === 'short' ? -1 : 1;
    const dec = bePts >= 10 ? 0 : bePts >= 1 ? 2 : bePts >= 0.01 ? 4 : 5;
    h += '<div class="be"><div class="cl"><span>Break-even</span><span class="mono">' + C.fmtLvl(n.F + sg * bePts) + '</span></div>' +
      '<div class="d">Il tuo grafico deve ' + (sg < 0 ? 'scendere' : 'salire') + ' di ' + C.fmt(bePts, dec) + ' punti solo per ripagare i costi.</div></div>';
    if (!perPiece) h += resultHtml(c, M, { spreadCost, cb, finCost: finCost || 0 });
    setH('o_cost', h);
  }

  function resultHtml(c, M, k) {
    const n = M.n, q = n.qty, car = n.car, ref = n.F;
    const rows = [];
    c.lv.forEach(l => {
      const v = N(l.v, ref);
      if (!fin(v)) return;
      const x = M.priceAt(v);
      const net = (x.price - car) * q - k.cb - (x.ko && c.kind === 'turbo' ? 0 : commSell(n, x.price * q)) - k.finCost;
      const costs = k.cb + (x.ko && c.kind === 'turbo' ? 0 : commSell(n, x.price * q) + k.spreadCost) + k.finCost;
      rows.push({ type: l.type, v, ko: x.ko, gross: net + costs, costs, net, pct: net / (car * q) });
    });
    if (!rows.length) return '<div class="small" style="margin-top:8px">Inserisci stop e take profit in "Stop / TP" per vedere quanto guadagni e quanto perdi.</div>';
    const G = '44px 1fr 1fr 0.8fr 1.3fr';
    const f0 = x => (x > 0.5 ? '+' : x < -0.5 ? '−' : '') + C.fmt(Math.abs(x), 0);
    const cls = x => (x >= 0 ? 'okc' : 'redc');
    let h = '<div class="ttl" style="margin-top:10px;color:var(--mut)">Risultato sui tuoi livelli</div>' +
      '<div class="tr h" style="grid-template-columns:' + G + ';gap:4px;padding:0 6px"><span>Livello</span><span>Grafico</span><span>Lordo</span><span>Costi</span><span class="r">Netto</span></div>';
    rows.forEach(x => {
      h += '<div class="tr" style="grid-template-columns:' + G + ';gap:4px;padding:9px 6px;font-size:12px"><span class="' + lvColor(x.type) + '" style="font-family:inherit;font-weight:600">' + esc(x.type) + '</span><span>' + C.fmtLvl(x.v) + '</span>' +
        '<span class="' + cls(x.gross) + '">' + (x.ko ? 'KO ' : '') + f0(x.gross) + '</span><span class="mut">' + f0(-x.costs) + '</span>' +
        '<span class="r ' + cls(x.net) + '" style="font-weight:600">' + f0(x.net) + '<br><span style="font-weight:400;font-size:11px">' + C.fmtPct(x.pct, 1) + '</span></span></div>';
    });
    h += '<div class="small">Importi in €. Lordo = movimento del certificato senza costi. Costi = spread + commissioni + finanziamento dei giorni di tenuta.</div>';
    const stop = rows.find(x => /stop/i.test(x.type)), tps = rows.filter(x => /tp|target/i.test(x.type));
    if (!stop || !tps.length) return h + '<div class="small">Per il rapporto rischio/rendimento servono uno Stop e almeno un TP.</div>';
    const entry = M.levelFromPrice(car).F, sg = c.dir === 'short' ? -1 : 1;
    const riskPts = -sg * (stop.v - entry);
    h += '<div class="ttl" style="margin-top:10px;color:var(--mut)">Rapporto rischio / rendimento</div>' +
      '<div class="tr h" style="grid-template-columns:44px 1fr 1fr;gap:6px;padding:0 6px"><span></span><span>Senza costi</span><span>Con costi</span></div>';
    tps.forEach(t => {
      const rew = sg * (t.v - entry);
      h += '<div class="tr" style="grid-template-columns:44px 1fr 1fr;gap:6px;padding:9px 6px;font-size:15px"><span class="okc" style="font-family:inherit;font-weight:600;font-size:12px">' + esc(t.type) + '</span>' +
        '<span>' + (riskPts > 0 && rew > 0 ? '1 : ' + C.fmt(rew / riskPts, 2) : '—') + '</span><span class="accc" style="font-weight:700">' + (stop.net < 0 && t.net > 0 ? '1 : ' + C.fmt(t.net / -stop.net, 2) : '—') + '</span></div>';
    });
    if (riskPts <= 0) h += '<div class="warn">Lo stop è dalla parte sbagliata rispetto al prezzo di carico.</div>';
    if (stop.net < 0) h += '<div style="font-size:12px;color:var(--tx2);line-height:1.4">Rischi <b class="redc">' + C.fmt(-stop.net, 0) + ' €</b> per guadagnare ' +
      tps.map(t => '<b class="okc">' + C.fmt(t.net, 0) + ' €</b> (' + esc(t.type) + ')').join(' o ') + ', costi compresi.</div>';
    return h;
  }

  function outTp(c, M) {
    const n = M.n;
    setT('o_tcar', fin(n.car) ? C.fmtCert(n.car) : '—');
    setT('o_tqty', n.qty > 0 ? C.fmt(n.qty, 0) : '—');
    if (!M.ok) {
      setH('o_tmiss', warnList(['Completa prima Setup.'].concat(problems(c, M))));
      setT('o_now', '—'); c.lv.forEach((l, i) => { setH('ot' + i, '<span>—</span>'); setH('ow' + i, ''); }); setT('o_rf', '—');
      return;
    }
    setH('o_tmiss', warnList(problems(c, M)));
    setT('o_now', C.fmtCert(M.priceAt(n.F).price) + ' €');
    const comm = n.qty > 0 ? commBuy(n, n.car * n.qty) : 0;
    c.lv.forEach((l, i) => {
      const v = N(l.v, n.F), box = $('lvb' + i);
      if (!fin(v)) { setH('ot' + i, '<span>—</span>'); setH('ow' + i, ''); if (box) box.classList.remove('bad'); return; }
      const r = M.priceAt(v);
      if (r.ko) {
        setH('ot' + i, '<span>' + (c.kind === 'mini' ? 'rimborso stimato' : 'certificato estinto') + '</span><span class="redc big">KO' + (c.kind === 'mini' ? ' ' + C.fmtCert(r.price) + ' €' : '') + '</span>');
        setH('ow' + i, '<div class="warn">Oltre la barriera: ' + (c.kind === 'mini' ? 'il Mini-Future si chiude e ti restituisce il valore residuo (stima).' : 'il turbo si estingue e vale 0.') + '</div>');
        if (box) box.classList.add('bad');
        return;
      }
      let pnl = '';
      if (fin(n.car) && n.qty > 0) {
        const p = (r.price - n.car) * n.qty - comm - commSell(n, r.price * n.qty);
        pnl = '<span class="' + (p >= 0 ? 'okc' : 'redc') + '">' + C.fmtEur(p, true) + ' · ' + C.fmtPct(p / (n.car * n.qty), 1) + '</span>';
      }
      setH('ot' + i, '<span>' + pnl + '</span><span class="big ' + lvColor(l.type) + '">' + C.fmtCert(r.price) + ' €</span>');
      const near = r.distB < 0.02;
      setH('ow' + i, near ? '<div class="warn">Barriera a ' + C.fmt(r.distB * 100, 2) + '% da questo livello: rischio knock-out.</div>' : '');
      if (box) box.classList.toggle('bad', near);
    });
    const rv = N(c.rev, 'dec');
    setT('o_rf', fin(rv) ? C.fmtLvl(M.levelFromPrice(rv).F) : '—');
  }

  // campi lasciati vuoti = valore attuale (quello scritto in grigio)
  const typed = k => String(U[k] || '').trim() !== '';
  function aggValues(c) {
    const n = nums(c), ref = n.F || n.B;
    const pick = (k, r) => typed(k) ? N(U[k], r) : N(c[k], r);
    const v = { B: pick('B', ref), bid: pick('bid', 'dec'), ask: pick('ask', 'dec'), F: pick('F', ref), U: pick('U', ref) };
    const need = ['B', 'bid', 'ask', 'F'];
    const filled = ['B', 'bid', 'ask', 'F', 'U'].filter(typed);
    return { v, need, filled };
  }
  function outAgg(c, M) {
    const A = aggValues(c);
    const errs = [];
    let M2 = null;
    if (A.filled.length) {
      const miss = A.need.filter(k => !fin(A.v[k]));
      const names = { B: 'barriera', bid: 'Vendi', ask: 'Acquista', F: 'grafico', U: 'spot' };
      if (miss.length) errs.push('Manca: ' + miss.map(k => names[k]).join(', ') + '.');
      else if (!typed('bid') || !typed('F')) errs.push('Per aggiornare servono almeno Vendi e il prezzo del grafico di adesso. Gli altri campi, se li lasci vuoti, restano come sono.');
      else {
        const over = { B: A.v.B, bid: A.v.bid, ask: A.v.ask, F: A.v.F };
        if (c.und !== 'fx' && fin(A.v.U)) over.U = A.v.U;
        // spot non ricopiato: tengo la differenza grafico − spot di prima, non lo spot vecchio
        if (c.und === 'index' && !typed('U') && M.ok && fin(A.v.F)) over.U = A.v.F - M.base;
        const n0 = nums(c);
        const closed = c.und === 'index' && !C.nyOpen(Date.now());
        if (closed && c.lastBase && typed('U')) over.baseOverride = c.lastBase.v;
        if (c.und === 'commodity' && !fin(A.v.U)) over.U = NaN;
        M2 = modelOf(c, over);
        if (!(over.bid > 0)) errs.push('Il prezzo Vendi è zero: il mercato del certificato è chiuso, riprova quando è aperto.');
        if (over.ask < over.bid) errs.push('Acquista è più basso di Vendi: probabilmente sono invertiti.');
        if (c.und === 'index' && !typed('U')) errs.push('Spot non ricopiato: uso la stessa differenza grafico − spot di prima (' + C.fmtLvl(M.base) + ' punti).');
        else if (closed) errs.push(c.lastBase ? 'Wall Street chiusa: lo spot è fermo, uso l\'ultima differenza grafico − spot buona.' : 'Wall Street chiusa: lo spot è fermo, i prezzi possono essere imprecisi.');
        if (typed('B') && fin(n0.B) && fin(A.v.B) && Math.abs(A.v.B - n0.B) / n0.B > 0.002 && (Date.now() - lastSnapT(c)) / DAY < 5) {
          errs.push('La barriera si è spostata più del normale (' + C.fmtLvl(A.v.B - n0.B) + '): rollover o dividendo. Controlla che il tuo grafico sia sulla stessa scadenza del certificato.');
        }
        if (M2.ok && M.ok) {
          const s1 = M.fxU ? M.m : M.slope, s2 = M2.fxU ? M2.m : M2.slope;
          if (Math.abs(s2 / s1 - 1) > 0.04) errs.push('Il certificato non si è mosso in linea con il tuo grafico (' + C.fmt(Math.abs(s2 / s1 - 1) * 100, 1) + '%): il grafico potrebbe non seguire lo stesso sottostante del certificato.');
        }
      }
    }
    setH('o_uerr', warnList(errs));
    const okSave = M2 && M2.ok && typed('bid') && typed('F');
    const btn = $('b_save'); if (btn) btn.disabled = !okSave;
    outAgg.pending = okSave ? M2 : null;
    setH('o_afin', finHtml(c, M, true) + cohHtml(c));
    // tabella prima/ora
    let t = '<div class="tr h"><span>Livello</span><span>Grafico</span><span>Ora</span><span class="r">Nuovo</span></div>';
    let any = false;
    c.lv.forEach(l => {
      const v = N(l.v, M.n.F); if (!fin(v)) return; any = true;
      const a = M.ok ? M.priceAt(v) : null, b = M2 && M2.ok ? M2.priceAt(v) : null;
      const f = x => !x ? '—' : x.ko ? 'KO' : C.fmtCert(x.price);
      t += '<div class="tr"><span class="' + lvColor(l.type) + '" style="font-family:inherit;font-weight:600">' + esc(l.type) + '</span><span>' + C.fmtLvl(v) + '</span><span' + (b ? ' class="strike"' : '') + '>' + f(a) + '</span><span class="r" style="font-weight:600">' + f(b) + '</span></div>';
    });
    setH('o_utab', any ? t + '<div class="small">I livelli sul grafico restano fermi: cambiano solo i prezzi del certificato.</div>' : '<div class="small">Aggiungi i livelli in "Stop / TP".</div>');
    // storico
    const rows = c.hist.map((x, i) => ({ x, i })).concat(fin(M.n.kidK) && fin(M.n.kidT) ? [{ x: { t: M.n.kidT, src: 'kid', K: M.n.kidK }, i: -1 }] : [])
      .sort((a, b) => b.x.t - a.x.t);
    const tr = c.trades || [];
    const trRows = tr.map((x, i) => '<div class="rowsb"><span>' + dayStr(x.t) + ' · <b class="' + (x.s === '+' ? 'okc' : 'redc') + '">' + (x.s === '+' ? '+' : '−') + x.q + ' pezzi</b> a ' + C.fmtCert(x.p) + '</span>' +
      (i === tr.length - 1 ? '<button class="btn2" style="height:30px" data-act="pz:undo">Annulla</button>' : '') + '</div>');
    const allRows = rows.map(r => ({ t: r.x.t, h: null, r })).concat(tr.map((x, i) => ({ t: x.t, h: trRows[i] }))).sort((a, b) => b.t - a.t);
    const rowH = r => '<div class="rowsb"><span>' + dayStr(r.x.t) + ' · ' + ({ kid: 'KID · strike', apertura: 'apertura · barriera', agg: r.x.newB === false ? 'prezzi · barriera (uguale)' : 'barriera', vecchio: 'vecchia versione · strike' }[r.x.src] || '') + ' ' + C.fmtLvl(r.x.src === 'kid' || r.x.src === 'vecchio' ? r.x.K : r.x.B) +
      (fin(r.x.bid) ? ' · vendi ' + C.fmtCert(r.x.bid) : '') + '</span>' + (r.i >= 0 ? '<button class="del" style="height:32px" data-act="h:del:' + r.i + '" aria-label="Elimina">×</button>' : '') + '</div>';
    setH('o_hist', allRows.length ? allRows.map(a => a.h || rowH(a.r)).join('') : 'Nessun dato salvato.');
  }
  function cohHtml(c) {
    const k = coherence(c);
    if (!k) return '';
    return '<div class="rowsb"><span>Controllo coerenza prezzi</span><b class="' + (k.ok ? 'okc' : 'redc') + '">' + (k.ok ? 'ok ✓' : 'non torna (' + C.fmt(k.diff * 100, 1) + '%)') + '</b></div>';
  }
  function saveAgg(c) {
    const M2 = outAgg.pending; if (!M2) return;
    const A = aggValues(c), now = Date.now();
    const M0 = modelOf(c);
    ['B', 'bid', 'ask', 'F', 'U'].forEach(k => { if (typed(k)) { c[k] = U[k]; c.ts[k] = now; } });
    if (c.und === 'index' && !typed('U') && M0.ok && fin(A.v.F)) { c.U = C.toField(A.v.F - M0.base, 2); c.ts.U = now; }
    const M = modelOf(c);
    if (M.ok) {
      rememberBase(c, M);
      const snap = snapshot(c, M, c.hist.some(x => x.src === 'apertura') ? 'agg' : 'apertura');
      // la barriera non ricopiata non è una nuova lettura dello strike: non entra nel finanziamento
      if (!typed('B')) snap.newB = false;
      c.hist.push(snap);
    }
    c.needsReview = false;
    U = {};
    save(); render();
    void A;
  }

  function hedgeDiff(have, need) {
    if (!(have > 0)) return '<div class="small">In Setup non ci sono pezzi.</div>';
    const d = need - have;
    if (d === 0) return '<div class="small okc">Hai ' + have + ' pezzi: la copertura è giusta ✓</div>';
    return '<div class="warnbox" style="display:block"><div>Hai <b>' + have + '</b> pezzi, per coprire ne servono <b>' + need + '</b>: ' + (d > 0 ? 'aggiungi ' : 'togli ') + Math.abs(d) + '.</div></div>';
  }

  /* ---- ± pezzi: aggiunte e riduzioni dopo l'apertura ---- */
  function pzHtml(c) {
    if (!PZ) return '<button class="btn2" style="width:100%;margin-top:8px" data-act="pz:open">± pezzi</button>';
    const n = nums(c);
    return '<div class="pzbox">' + segBtns('pz:s', PZ.s, [['+', '+ Aggiungi'], ['-', '− Togli']], { '+': 'long', '-': 'short' }) +
      '<div class="g3">' + field('Pezzi', 'z.q', PZ.q, { mode: 'numeric' }) +
      field('Prezzo €', 'z.p', PZ.p, { ph: fin(PZ.s === '+' ? n.ask : n.bid) ? C.fmtCert(PZ.s === '+' ? n.ask : n.bid) : '' }) +
      field('Commiss. €', 'z.cm', PZ.cm, { ph: 'auto' }) + '</div>' +
      '<div id="o_pz" class="small" style="line-height:1.6"></div>' +
      '<div class="g2"><button class="btn2" data-act="pz:cancel">Annulla</button><button class="btn" id="b_pz" data-act="pz:ok">Conferma</button></div></div>';
  }
  function pzCalc(c) {
    const n = nums(c), q0 = Math.round(n.qty), car0 = n.car, q = N(PZ.q);
    const p = String(PZ.p || '').trim() ? N(PZ.p, 'dec') : (PZ.s === '+' ? n.ask : n.bid);
    if (!(q0 > 0) || !fin(car0)) return { err: 'In Setup mancano pezzi o prezzo di carico.' };
    if (!(q > 0) || q !== Math.round(q)) return { err: 'Scrivi quanti pezzi.' };
    if (!(p > 0)) return { err: 'Scrivi il prezzo.' };
    const cm = String(PZ.cm || '').trim() ? N(PZ.cm, 'dec') : C.commFor(q * p, n.comm, n.free);
    const cb0 = commBuy(n, car0 * q0);
    if (PZ.s === '+') {
      const nq = q0 + q;
      return { q, p, cm, q0, nq, car: (q0 * car0 + q * p) / nq, cb: cb0 + cm };
    }
    if (q >= q0) return { err: 'Hai ' + q0 + ' pezzi: puoi toglierne al massimo ' + (q0 - 1) + '. Per chiudere tutto elimina la scheda.' };
    const nq = q0 - q;
    return { q, p, cm, q0, nq, car: car0, cb: cb0 * nq / q0, real: (p - car0) * q - cm - cb0 * q / q0 };
  }
  function pzOut(c) {
    if (!PZ || !$('o_pz')) return;
    const r = pzCalc(c), b = $('b_pz');
    if (b) b.disabled = !!r.err;
    if (r.err) return setH('o_pz', '<span class="redc">' + esc(r.err) + '</span>');
    setH('o_pz', 'Pezzi: ' + r.q0 + ' → <b style="color:var(--tx)">' + r.nq + '</b> · Carico: <b style="color:var(--tx)">' + C.fmtCert(r.car) + '</b> · Commissione: ' + eur(r.cm) +
      (fin(r.real) ? '<br>Risultato dei pezzi tolti: <b class="' + (r.real >= 0 ? 'okc' : 'redc') + '">' + C.fmtEur(r.real, true) + '</b>' : ''));
  }
  function pzConfirm(c) {
    const r = pzCalc(c); if (r.err) return;
    c.trades = c.trades || [];
    c.trades.push({ t: Date.now(), s: PZ.s, q: r.q, p: r.p, cm: r.cm, prev: { qty: c.qty, amt: c.amt, carico: c.carico, cb: c.cb } });
    c.qty = String(r.nq); c.amt = ''; c.carico = C.toField(r.car, 4); c.cb = C.toField(r.cb, 2);
    PZ = null;
  }

  function outHedge(c, M) {
    const n = M.n, fx = c.und === 'fx';
    const V = N(c.hv), pct = fin(N(c.hp, 'dec')) ? N(c.hp, 'dec') / 100 : 1;
    const beta = !fx && fin(N(c.hr, 'dec')) && N(c.hr, 'dec') > 0 ? N(c.hr, 'dec') : 1;
    if (!M.ok) { setH('o_hmiss', warnList(['Completa prima Setup.'].concat(problems(c, M)))); setH('o_hbuy', '<div class="small">—</div>'); setH('o_htab', ''); return; }
    setH('o_hmiss', '');
    if (!(V > 0)) { setH('o_hbuy', '<div class="small">' + (fx ? 'Inserisci l\'esposizione in dollari, in euro.' : 'Inserisci il valore in euro dell\'ETF da coprire.') + '</div>'); setH('o_htab', ''); return; }
    const raw = C.hedgePieces(V, pct, beta, M.S, M.perPoint), q = Math.max(0, Math.round(raw));
    const saved = isSaved(c);
    if (syncQ && q > 0 && !saved) { c.qty = String(q); c.amt = ''; save(); }
    syncQ = false;
    const spend = q * n.ask, cb = commBuy(n, spend);
    let h = '<div class="cl"><span>Pezzi da comprare</span><span class="mono" style="font-size:17px;font-weight:700;color:var(--tx)">' + q + '</span></div>' +
      '<div class="cl"><span>Costo (' + q + ' × ' + C.fmtCert(n.ask) + ')</span><span class="mono">' + eur(spend) + '</span></div>' +
      '<div class="cl"><span>Commissione acquisto</span><span class="mono">' + eur(cb) + '</span></div>' +
      '<div class="small">Copri ' + C.fmt(pct * 100, 0) + '% di ' + eur(V) + (beta !== 1 ? ' con rapporto ' + C.fmt(beta, 2) : '') + '. Pezzi esatti: ' + C.fmt(raw, 2) + ' (arrotondati).</div>' +
      (saved ? hedgeDiff(n.qty, q)
        : String(q) === String(c.qty).trim() ? '<div class="small okc">Quantità ' + q + ' inserita anche in Setup.</div>' : '<div class="small">In Setup i pezzi sono ' + (n.qty > 0 ? C.fmt(n.qty, 0) : 'vuoti') + ': li cambi lì, o modifica un campo qui sopra per riportarli a ' + q + '.</div>');
    if (saved) h = h.replace('Pezzi da comprare', 'Pezzi che servono');
    setH('o_hbuy', h);
    pzOut(c, M);
    const posSg = fx ? (c.dir === 'long' ? 1 : -1) : (c.dir === 'short' ? 1 : -1);
    let t = '<div class="tr h" style="grid-template-columns:52px 1fr 1fr 1fr 1fr"><span>Livello</span><span>Grafico</span><span>' + (fx ? 'Cambio' : 'ETF') + '</span><span>Turbo</span><span class="r">Netto</span></div>', any = false;
    c.lv.forEach(l => {
      const v = N(l.v, n.F); if (!fin(v)) return; any = true;
      const r = M.priceAt(v);
      const pos = fx ? posSg * V * (M.S / r.spot - 1) : posSg * V * beta * (r.spot / M.S - 1);
      const tur = (r.price - n.ask) * q - cb - (r.ko && c.kind === 'turbo' ? 0 : commSell(n, r.price * q));
      const net = pos + tur, cl = x => x >= 0 ? 'okc' : 'redc';
      t += '<div class="tr" style="grid-template-columns:52px 1fr 1fr 1fr 1fr;font-size:12px"><span class="' + lvColor(l.type) + '" style="font-family:inherit;font-weight:600">' + esc(l.type) + '</span><span>' + C.fmtLvl(v) + '</span>' +
        '<span class="' + cl(pos) + '">' + C.fmt(pos, 0) + '</span><span class="' + cl(tur) + '">' + (r.ko ? 'KO ' : '') + C.fmt(tur, 0) + '</span><span class="r ' + cl(net) + '" style="font-weight:600">' + C.fmt(net, 0) + '</span></div>';
      if (r.ko) t += '<div class="warn">' + esc(l.type) + ': il certificato va in knock-out, oltre questo livello la copertura non c\'è più.</div>';
    });
    setH('o_htab', any ? t : '<div class="small">Aggiungi i livelli in "Stop / TP" per vedere l\'effetto della copertura.</div>');
  }

  /* ================= Impostazioni e backup ================= */
  const MENU_HTML = $('menu').querySelector('.sheet').innerHTML;
  function openSettings() {
    $('menu').querySelector('.sheet').innerHTML =
      '<div class="t">Commissioni per ordine (valgono per tutti i certificati)</div>' +
      '<div class="g2">' + field('Commissione €', 's.comm', S.set.comm) + field('Gratis da € (PRIME+)', 's.free', S.set.free, { ph: 'vuoto = mai' }) + '</div>' +
      '<div class="t">Backup: copia i dati e salvali nelle Note. Per ripristinarli incolla il testo e tocca Importa.</div>' +
      '<textarea id="bk" class="in" style="height:80px;font-size:12px;padding:8px" placeholder="incolla qui per importare"></textarea>' +
      '<div class="g2"><button data-act="bk:exp">Esporta (copia)</button><button data-act="bk:imp">Importa</button></div>' +
      '<button data-act="menu:close" class="btn" style="text-align:center">Fatto</button>';
    $('menu').hidden = false;
  }

  /* ================= Eventi ================= */
  function setPath(key, val) {
    const p = key.split('.');
    let o = p[0] === 'etf' ? S.etf : p[0] === 'c' ? cert() : p[0] === 'u' ? U : p[0] === 'z' ? PZ : p[0] === 's' ? S.set : null;
    if (!o) return;
    for (let i = 1; i < p.length - 1; i++) o = o[p[i]];
    o[p[p.length - 1]] = val;
  }
  const TS_KEYS = { 'c.B': 'B', 'c.bid': 'bid', 'c.ask': 'ask', 'c.F': 'F', 'c.U': 'U' };
  document.addEventListener('input', ev => {
    const el = ev.target, k = el.dataset && el.dataset.k;
    if (!k) return;
    setPath(k, el.value);
    if (k.startsWith('u.')) { outputs(); return; }
    if (k.startsWith('z.')) { const c0 = cert(); if (c0) pzOut(c0); return; }
    const c = cert();
    if (c && TS_KEYS[k]) c.ts[TS_KEYS[k]] = Date.now();
    if (c && k === 'c.amt' && el.value.trim()) { c.qty = ''; const q = $('i_qty'); if (q) q.value = ''; }
    if (c && k === 'c.qty' && el.value.trim()) { c.amt = ''; const a = $('i_amt'); if (a) a.value = ''; }
    if (c && (k === 'c.hv' || k === 'c.hp' || k === 'c.hr')) syncQ = true;
    save(); outputs();
  });
  // l'istantanea di apertura si registra quando esci da un campo e i dati sono completi
  view.addEventListener('change', ev => {
    const c = cert(), k = ev.target.dataset && ev.target.dataset.k;
    if (!c || !k || !(TS_KEYS[k] || k === 'c.kidK' || k === 'c.kidB' || k === 'c.kidDate')) return;
    const M = modelOf(c);
    if (!M.ok) { outputs(); return; }
    rememberBase(c, M);
    const agg = c.hist.some(x => x.src === 'agg');
    const i = c.hist.findIndex(x => x.src === 'apertura');
    if (!agg) { const s = snapshot(c, M, 'apertura'); if (i >= 0) { s.t = c.hist[i].t; c.hist[i] = s; } else c.hist.push(s); }
    save();
    if (k === 'c.kidDate' || k === 'c.kidK') render(); else outputs();
  });

  document.addEventListener('click', ev => {
    const b = ev.target.closest('[data-act]');
    if (!b) return;
    const a = b.dataset.act.split(':');
    const c = cert();
    switch (a[0]) {
      case 'tab': S.tab = a[1]; unlocked = false; if (a[1] === 'pf') setTimeout(() => window.DoubleEntry.refreshPrices(), 50); break;
      case 'etf':
        if (a[1] === 'add') S.etf.lv.push({ type: 'Livello', v: '' });
        else if (a[1] === 'del') S.etf.lv.splice(+a[2], 1);
        else S.etf.mode = a[1];
        break;
      case 'sub': S.sub = a[1]; U = {}; unlocked = false; PZ = null; break;
      case 'lock': unlocked = a[1] === 'open'; break;
      case 'pz':
        if (!c) return;
        if (a[1] === 'open') PZ = { s: '+', q: '', p: '', cm: '' };
        else if (a[1] === 'cancel') PZ = null;
        else if (a[1] === 's') { PZ.s = a[2]; PZ.p = ''; }
        else if (a[1] === 'ok') pzConfirm(c);
        else if (a[1] === 'undo' && c.trades && c.trades.length) { const tr = c.trades.pop(); Object.assign(c, tr.prev); }
        break;
      case 'c':
        if (!c) return;
        if ((a[1] === 'dir' || a[1] === 'kind' || a[1] === 'und') && isLocked(c)) return;
        if (a[1] === 'dir') c.dir = a[2];
        else if (a[1] === 'kind') c.kind = a[2];
        else if (a[1] === 'und') c.und = a[2];
        else if (a[1] === 'addlv') c.lv.push({ type: 'TP', v: '' });
        else if (a[1] === 'dellv') c.lv.splice(+a[2], 1);
        else if (a[1] === 'reviewed') c.needsReview = false;
        break;
      case 'cert':
        if (a[1] === 'sel') { S.active = a[2]; U = {}; unlocked = false; PZ = null; }
        else if (a[1] === 'new') {
          const name = prompt('Nome del certificato (es. "NDX SG")', '');
          if (name === null) return;
          const x = newCert(name.trim() || 'Certificato ' + (S.certs.length + 1));
          S.certs.push(x); S.active = x.id; S.sub = 'setup'; U = {};
        } else if (a[1] === 'rename' && c) {
          const name = prompt('Nuovo nome', c.name);
          if (name !== null && name.trim()) c.name = name.trim();
          $('menu').hidden = true;
        } else if (a[1] === 'dup' && c) {
          const x = JSON.parse(JSON.stringify(c));
          x.id = newCert().id; x.name = c.name + ' copia'; x.hist = []; x.lastBase = null;
          S.certs.splice(S.certs.indexOf(c) + 1, 0, x); S.active = x.id; U = {};
          $('menu').hidden = true;
        } else if (a[1] === 'del' && c) {
          $('menu').hidden = true;
          if (!confirm('Eliminare "' + c.name + '"? I suoi dati vanno persi.')) return;
          const i = S.certs.indexOf(c);
          S.certs.splice(i, 1);
          S.active = S.certs.length ? S.certs[Math.max(0, i - 1)].id : null;
          U = {};
        }
        break;
      case 'set': openSettings(); return;
      case 'bk': {
        const ta = $('bk');
        if (a[1] === 'exp') {
          const txt = JSON.stringify(S);
          ta.value = txt;
          try { navigator.clipboard.writeText(txt).then(() => alert('Dati copiati: incollali nelle Note per tenerli al sicuro.')); } catch (e) { ta.select(); }
        } else {
          try {
            const d = JSON.parse(ta.value);
            if (!d || !Array.isArray(d.certs)) throw new Error('x');
            if (!confirm('Sostituire tutti i dati attuali con quelli incollati?')) return;
            S = Object.assign(defaults(), d); S.certs = S.certs.map(migrate); save();
            $('menu').hidden = true; render();
          } catch (e) { alert('Testo non valido: incolla esattamente quello copiato con Esporta.'); }
        }
        return;
      }
      case 'menu':
        if (a[1] === 'open' && c) {
          $('menu').querySelector('.sheet').innerHTML = MENU_HTML;
          $('menu-title').textContent = c.name;
          $('menu').hidden = false;
          return;
        }
        $('menu').hidden = true; render();
        return;
      case 'u':
        if (a[1] === 'save' && c) saveAgg(c);
        return;
      case 'h':
        if (!c) return;
        if (a[1] === 'del') { if (!confirm('Eliminare questa riga dello storico?')) return; c.hist.splice(+a[2], 1); }
        break;
      default: return;
    }
    save(); render();
  });
  $('menu').addEventListener('click', ev => { if (ev.target.id === 'menu') { $('menu').hidden = true; render(); } });

  if (S.active && !cert()) S.active = S.certs.length ? S.certs[0].id : null;
  save();
  render();
})();
