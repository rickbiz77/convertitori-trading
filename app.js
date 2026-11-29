/* Convertitori Trading — interfaccia */
(function () {
  'use strict';
  const C = window.Calc;
  const KEY = 'convertitori-trading-v1';
  const $ = id => document.getElementById(id);
  const view = $('view');

  /* ================= Stato ================= */
  const newCert = name => ({
    id: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name: name || 'Nuovo',
    dir: 'short', openEnd: true, barrEq: true, undFut: false, fxU: false,
    K: '', B: '', mult: '', fx: '',
    fut: '', spot: '', bid: '', ask: '',
    amt: '', qty: '', cb: '', cs: '', rate: '', days: '',
    carico: '', rev: '',
    hv: '', hp: '100', hr: '1',
    lv: [{ type: 'Stop', v: '' }, { type: 'TP', v: '' }],
    hist: [], cal: null
  });

  const defaults = () => ({
    tab: 'etf',
    etf: { mode: 'p2e', proxy: '', etf: '', lv: [{ type: 'TP', v: '' }, { type: 'Stop', v: '' }] },
    certs: [], active: null, sub: 'setup', umode: 'esatto',
    set: { comm: '0,99', free: '250' }
  });

  let S;
  try { S = Object.assign(defaults(), JSON.parse(localStorage.getItem(KEY) || '{}')); }
  catch (e) { S = defaults(); }
  if (!S.set) S.set = defaults().set;
  S.certs.forEach(c => { const d = newCert(); Object.keys(d).forEach(k => { if (c[k] === undefined) c[k] = d[k]; }); });
  let U = {}; // bozza del modulo "Aggiorna strike" (non salvata)
  let syncQ = false; // la Copertura scrive i pezzi in Setup quando cambi i suoi campi

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* spazio pieno o privato */ }
  }
  const cert = () => S.certs.find(c => c.id === S.active) || null;

  /* ================= Utilità ================= */
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const N = (v, ref) => C.parseNum(v, ref);
  const fin = x => typeof x === 'number' && isFinite(x);
  const dayStr = t => new Date(t).toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' });

  function inp(key, val, opts) {
    opts = opts || {};
    return '<input class="in" data-k="' + key + '" value="' + esc(val) + '" inputmode="' + (opts.mode || 'decimal') + '"' +
      (opts.ph ? ' placeholder="' + esc(opts.ph) + '"' : '') + (opts.dis ? ' disabled' : '') +
      (opts.id ? ' id="' + opts.id + '"' : '') + ' autocomplete="off" autocorrect="off" spellcheck="false">';
  }
  function field(label, key, val, opts) {
    opts = opts || {};
    return '<label class="f' + (opts.cls ? ' ' + opts.cls : '') + '"><span class="lh"><span>' + label + '</span>' +
      (opts.right != null ? '<span id="' + (opts.rightId || '') + '">' + opts.right + '</span>' : '') + '</span>' + inp(key, val, opts) + '</label>';
  }
  function sel(key, val, options) {
    return '<select class="in" data-k="' + key + '">' + options.map(o => '<option' + (o === val ? ' selected' : '') + '>' + o + '</option>').join('') + '</select>';
  }
  function sw(act, on, label) {
    return '<label class="chk" style="font-size:12px;color:var(--mut);gap:8px">' + label +
      '<span class="sw"><input type="checkbox" data-act="' + act + '"' + (on ? ' checked' : '') + '><span></span></span></label>';
  }
  const lvColor = t => /stop/i.test(t) ? 'redc' : /tp|target|resist/i.test(t) ? 'okc' : 'accc';

  /* ================= Numeri del certificato ================= */
  function nums(c) {
    const ref = N(c.fut) || N(c.spot) || N(c.K);
    const K = N(c.K, ref);
    const fut = N(c.fut, K || ref);
    const n = {
      dir: c.dir, K,
      B: c.barrEq ? K : N(c.B, ref || K),
      m: N(c.mult, 'dec'), fx: c.fxU ? fut : N(c.fx, 'dec'), fxU: !!c.fxU,
      fut, spot: N(c.spot, K || ref), undFut: c.undFut || !!c.fxU,
      bid: N(c.bid, 'dec'), ask: N(c.ask, 'dec'),
      amt: N(c.amt), qtyIn: N(c.qty, 'dec'),
      cbIn: N(c.cb, 'dec'), csIn: N(c.cs, 'dec'),
      rate: N(c.rate, 'dec'), days: N(c.days, 'dec'), carico: N(c.carico, 'dec')
    };
    n.comm = N(S.set.comm, 'dec'); n.free = N(S.set.free, 'dec');
    n.qtyAuto = !(n.qtyIn > 0) && n.amt > 0 && n.ask > 0;
    n.qty = n.qtyIn > 0 ? n.qtyIn : n.qtyAuto ? C.qtyFromAmount(n.amt, n.ask, fin(n.cbIn) ? n.cbIn : n.comm, fin(n.cbIn) ? NaN : n.free) : NaN;
    return n;
  }
  // commissioni: valore della scheda se scritto, altrimenti regola generale (gratis sopra soglia)
  const commBuy = (n, value) => fin(n.cbIn) ? n.cbIn : C.commFor(value, n.comm, n.free);
  const commSell = (n, value) => fin(n.csIn) ? n.csIn : C.commFor(value, n.comm, n.free);

  function missing(c) {
    const n = nums(c), m = [];
    if (!fin(n.K)) m.push('strike');
    if (!c.fxU && !(n.fx > 0)) m.push('EUR/USD');
    if (!fin(n.fut)) m.push(c.fxU ? 'EUR/USD' : 'future');
    if (!n.undFut && !fin(n.spot)) m.push('spot');
    if (!fin(n.bid)) m.push('bid del certificato');
    if (!fin(n.ask)) m.push('ask del certificato');
    return m;
  }
  function whyNot(c) {
    const m = missing(c);
    if (m.length) return 'Manca: ' + m.join(', ') + '.';
    const n = nums(c);
    if (n.ask < n.bid) return 'L\'ask è più basso del bid: probabilmente sono invertiti (bid = Vendi, ask = Acquista).';
    const r = C.calib(n);
    if (r.err === 'ko') return 'Il sottostante è oltre lo strike: certificato in knock-out o dati sbagliati.';
    return '';
  }

  // parametri per convertire i livelli (calibrazione salvata + strike/barriera attuali)
  function conv(c) {
    if (!c.cal) return null;
    const n = nums(c);
    if (!fin(n.K) || !(n.fx > 0)) return null;
    return { dir: c.dir, K: n.K, B: fin(n.B) ? n.B : n.K, m: c.cal.m, fx: n.fx, fxU: !!c.fxU, offset: c.cal.offset, base: c.cal.base, S: c.cal.S };
  }
  function recal(c) {
    const r = C.calib(nums(c));
    c.cal = r.ok ? { m: r.m, offset: r.offset, base: r.base, mAuto: r.mAuto, mDev: r.mDev, mRaw: r.mRaw, lev: r.lev, S: r.S } : null;
    return r;
  }
  // costo del finanziamento in punti/giorno: manuale > misurato > ignoto
  function finInfo(c) {
    const n = nums(c);
    if (!c.openEnd) return { ptsDay: null, src: 'scad' };
    if (fin(n.rate) && fin(n.K)) return { ptsDay: C.ptsDayFromRate(n.K, n.rate), ratePct: n.rate, src: 'man' };
    const m = C.finMeasured(c.hist, c.dir);
    if (m && Math.abs(m.ratePct) > 25) return { ptsDay: null, ratePct: m.ratePct, src: 'anom' };
    if (m) return { ptsDay: m.ptsDay, ratePct: m.ratePct, src: 'mis' };
    return { ptsDay: null, src: 'none' };
  }
  const lastH = c => (c.hist && c.hist.length ? c.hist[c.hist.length - 1] : null);
  const stale = c => c.openEnd && lastH(c) && (Date.now() - lastH(c).t) / 864e5 > 3;

  /* ================= Viste ================= */
  function render() {
    $('nav-etf').classList.toggle('on', S.tab === 'etf');
    $('nav-turbo').classList.toggle('on', S.tab === 'turbo');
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
    h += '</div>';
    return h;
  }

  /* ---------- Turbo ---------- */
  function vTurbo() {
    const c = cert();
    let h = '<div class="top"><h1>Turbo</h1><div style="display:flex;gap:8px">' +
      '<button class="ib" data-act="set:open" aria-label="Impostazioni commissioni"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg></button>' +
      (c ? '<button class="ib" data-act="menu:open" aria-label="Opzioni certificato: rinomina, duplica, elimina"><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg></button>' : '') +
      '</div></div>';
    h += '<div class="chips">';
    S.certs.forEach(x => {
      h += '<button class="chip' + (x.id === S.active ? ' on' : '') + '" data-act="cert:sel:' + x.id + '">' +
        '<span class="tag" style="background:' + (x.dir === 'long' ? 'var(--grn)' : 'var(--red)') + '">' + (x.dir === 'long' ? 'L' : 'S') + '</span>' +
        esc(x.name) + (stale(x) ? '<span class="dot" aria-label="strike da aggiornare"></span>' : '') + '</button>';
    });
    h += '<button class="chip add" data-act="cert:new" aria-label="Nuovo certificato">+</button></div>';
    if (!c) {
      return h + '<div class="empty">Nessun certificato.<br>Tocca <b class="accc">+</b> per aggiungerne uno e dagli un nome (es. "NDX SG").</div>';
    }
    const subs = [['setup', 'Setup'], ['tp', 'Stop / TP'], ['strike', 'Strike'], ['hedge', 'Copertura']];
    h += '<div class="seg" style="grid-template-columns:repeat(4,minmax(0,1fr))">' +
      subs.map(s => '<button data-act="sub:' + s[0] + '" class="' + (S.sub === s[0] ? 'on' : '') + '">' + s[1] + '</button>').join('') + '</div>';
    if (S.sub === 'tp') h += vTp(c);
    else if (S.sub === 'strike') h += vStrike(c);
    else if (S.sub === 'hedge') h += vHedge(c);
    else h += vSetup(c);
    return h;
  }

  function commPh() {
    const cm = N(S.set.comm, 'dec'), fr = N(S.set.free, 'dec');
    return 'auto ' + C.fmt(fin(cm) ? cm : 0, 2) + (fr > 0 ? ' / 0 da ' + C.fmt(fr, 0) : '');
  }

  function vSetup(c) {
    let h = '<div class="card"><div class="rowsb"><div class="ttl">Certificato</div>' +
      '<div class="seg in-card" style="grid-template-columns:repeat(2,auto)">' +
      '<button data-act="c:dir:long" class="' + (c.dir === 'long' ? 'on long' : '') + '" style="padding:0 14px">Long</button>' +
      '<button data-act="c:dir:short" class="' + (c.dir === 'short' ? 'on short' : '') + '" style="padding:0 14px">Short</button></div></div>';
    h += '<div class="seg in-card" style="grid-template-columns:repeat(2,minmax(0,1fr))">' +
      '<button data-act="c:oe:1" class="' + (c.openEnd ? 'on' : '') + '">Open end</button>' +
      '<button data-act="c:oe:0" class="' + (!c.openEnd ? 'on' : '') + '">Con scadenza</button></div>';
    h += '<div class="g2">' + field('Strike', 'c.K', c.K) +
      '<div class="f" style="display:flex;flex-direction:column;gap:4px;font-size:11px;color:var(--mut)">' +
      '<label class="chk"><span>Barriera = strike</span><input type="checkbox" data-act="c:beq"' + (c.barrEq ? ' checked' : '') + '></label>' +
      (c.barrEq ? '<input class="in" id="o_beq" disabled aria-label="Barriera" value="' + esc(c.K) + '">' : inp('c.B', c.B, { ph: 'barriera' })) + '</div>' +
      field('Multiplo', 'c.mult', c.mult, { right: 'auto', rightId: 'o_mlab', id: 'i_mult' }) +
      (c.fxU ? '<div class="k" style="align-self:end;height:44px;display:flex;flex-direction:column;justify-content:center">Cambio<b style="font-size:12px">= sottostante</b></div>' : field('EUR/USD ora', 'c.fx', c.fx)) + '</div>' +
      '<div class="small" id="o_mult"></div></div>';

    h += '<div class="card"><div class="ttl">Prezzi ora</div>' +
      '<div style="display:flex;flex-direction:column;gap:8px">' +
      sw('c:fxu', c.fxU, 'Sottostante = cambio EUR/USD') +
      (c.fxU ? '' : sw('c:uf', c.undFut, 'Sottostante = future (niente spot)')) + '</div>';
    const futLab = c.fxU ? 'EUR/USD ora' : c.undFut ? 'Future (sottostante)' : 'Future (tuo grafico)';
    h += '<div class="g2">' + field(futLab, 'c.fut', c.fut) +
      (c.fxU || c.undFut ? '<div></div>' : field('Spot (sottost. cert.)', 'c.spot', c.spot)) +
      field('Cert. denaro (bid) = Vendi', 'c.bid', c.bid) + field('Cert. lettera (ask) = Acquista', 'c.ask', c.ask) + '</div>';
    h += '<div class="kp"><div class="k">Base<b id="o_base">—</b></div><div class="k">Leva<b id="o_lev">—</b></div><div class="k">Dist. barriera<b id="o_dist">—</b></div></div>' +
      '<div class="warn" id="o_err"></div></div>';

    h += '<div class="card"><div class="ttl">Parametri costi</div><div class="g2">' +
      field('Importo da investire €', 'c.amt', c.amt, { id: 'i_amt' }) +
      field('Quantità (pezzi)', 'c.qty', c.qty, { mode: 'numeric', id: 'i_qty' }) +
      field('Comm. acq. €', 'c.cb', c.cb, { ph: commPh() }) + field('Comm. vend. €', 'c.cs', c.cs, { ph: commPh() }) +
      (c.openEnd ? field('Finanziamento %/anno (facolt.)', 'c.rate', c.rate, { ph: 'vuoto = da misurare' }) + field('Giorni tenuta', 'c.days', c.days, { mode: 'numeric' }) : '') +
      '</div><div class="small" id="o_qty"></div></div>';
    h += '<div class="card cost"><div class="ttl">Costi e risultato</div><div id="o_cost" style="display:flex;flex-direction:column;gap:6px"></div></div>';
    return h;
  }

  function vTp(c) {
    let h = '<div class="card" style="flex-direction:row;justify-content:space-between;align-items:center;padding:9px 12px;font-size:12px;color:var(--mut)">' +
      '<span>Base future − spot <b class="mono" style="color:var(--tx)" id="o_tbase">—</b></span>' +
      '<span>Pezzi <b class="mono" style="color:var(--tx)" id="o_tqty">—</b></span></div>';
    h += '<div class="warn" id="o_tmiss"></div>';
    h += '<div class="card"><div class="g2">' + field('Prezzo di carico €', 'c.carico', c.carico, { id: 'i_car' }) +
      '<div class="k" style="align-self:end;height:44px;display:flex;flex-direction:column;justify-content:center">Prezzo ora (bid)<b id="o_now">—</b></div></div></div>';
    h += '<div class="card"><div class="rowsb"><div class="ttl">Livelli dal tuo grafico</div><button class="btn2" data-act="c:addlv">+ livello</button></div>';
    c.lv.forEach((l, i) => {
      h += '<div class="lv" id="lvb' + i + '"><div class="lvin">' +
        sel('c.lv.' + i + '.type', l.type, ['Stop', 'TP', 'TP1', 'TP2', 'TP3', 'Livello']) +
        inp('c.lv.' + i + '.v', l.v, { ph: c.fxU ? 'livello EUR/USD' : 'livello ' + (c.undFut ? 'future' : 'grafico (future)') }) +
        '<button class="del" data-act="c:dellv:' + i + '" aria-label="Elimina livello">×</button></div>' +
        '<div class="lvout" id="ot' + i + '"></div><div id="ow' + i + '"></div></div>';
    });
    if (!c.lv.length) h += '<div class="small">Nessun livello.</div>';
    h += '<div class="small">Prezzi del certificato al denaro (bid), cioè quello che incassi vendendo. P&amp;L al netto delle commissioni.</div></div>';
    h += '<div class="card"><div class="ttl">Al contrario: certificato → grafico</div><div class="g2">' +
      field('Prezzo certificato €', 'c.rev', c.rev) +
      '<div class="g2" style="align-self:end"><div class="k">' + (c.fxU ? 'EUR/USD' : 'Future') + '<b id="o_rf" class="accc">—</b></div><div class="k">Spot<b id="o_rs">—</b></div></div></div></div>';
    return h;
  }

  function vStrike(c) {
    const mode = c.openEnd ? (S.umode === 'ricalibra' ? 'ricalibra' : 'esatto') : 'ricalibra';
    const n = nums(c);
    const und = c.undFut || c.fxU;
    let h = '<div class="card"><div class="small mono" id="o_sinfo"></div>' +
      '<div class="g2"><div class="k">Strike al carico<b id="o_k0">—</b></div>' +
      '<div class="k">' + (c.openEnd ? 'Strike stimato oggi' : 'Strike (fisso)') + '<b id="o_kest">—</b><span id="o_kd"></span></div></div>' +
      '<div class="small" id="o_fin"></div>';
    if (c.openEnd) {
      h += '<div class="seg in-card" style="grid-template-columns:repeat(2,minmax(0,1fr))">' +
        '<button data-act="um:esatto" class="' + (mode === 'esatto' ? 'on' : '') + '">Strike esatto</button>' +
        '<button data-act="um:ricalibra" class="' + (mode === 'ricalibra' ? 'on' : '') + '">Ricalibra da prezzi</button></div>';
    } else {
      h += '<div class="small">Certificato con scadenza: lo strike non cambia. Qui aggiorni base future − spot e cambio.</div>';
    }
    const futLab = c.fxU ? 'EUR/USD ora' : 'Future ora';
    h += '<div class="g2">';
    if (mode === 'esatto') {
      h += field('Nuovo strike', 'u.K', U.K, { ph: fin(n.K) ? C.toField(n.K) : '' });
      h += c.barrEq ? '' : field('Nuova barriera', 'u.B', U.B, { ph: 'come lo strike' });
      h += c.fxU ? '' : field('EUR/USD ora', 'u.fx', U.fx, { ph: c.fx || '' });
      h += field(futLab + ' (facolt.)', 'u.fut', U.fut) +
        (und ? '' : field('Spot ora (facolt.)', 'u.spot', U.spot)) +
        field('Bid ora (facolt.)', 'u.bid', U.bid) + '</div>' +
        '<div class="small">Se metti anche i prezzi di adesso ricalibra pure la base e il prezzo. Altrimenti cambia solo lo strike.</div>';
    } else {
      h += field(futLab, 'u.fut', U.fut) + (und ? '' : field('Spot ora', 'u.spot', U.spot)) +
        field('Bid certificato ora', 'u.bid', U.bid) + (c.fxU ? '' : field('EUR/USD ora', 'u.fx', U.fx, { ph: c.fx || '' })) + '</div>' +
        '<div class="small">' + (c.openEnd ? 'Ricava lo strike di oggi e la base dai prezzi di adesso.' : 'Ricalibra base e prezzo dai prezzi di adesso.') + '</div>';
    }
    h += '<div class="tbl" id="o_utab"></div><div class="warn" id="o_uerr"></div>' +
      '<button class="btn" data-act="u:apply" id="b_apply">Applica aggiornamento</button>' +
      '<div class="small mono" id="o_hist" style="line-height:1.6"></div></div>';
    if (c.openEnd) {
      h += '<div class="card"><div class="ttl">Aggiungi strike passato</div>' +
        '<div class="small">Per misurare subito il finanziamento: nel KID trovi "Strike alla data del KID" e la data del documento.</div>' +
        '<div class="g2"><label class="f"><span class="lh"><span>Data</span></span><input class="in" type="date" data-k="u.hd" value="' + esc(U.hd || '') + '"></label>' +
        field('Strike a quella data', 'u.hk', U.hk) + '</div>' +
        '<div class="warn" id="o_herr"></div>' +
        '<button class="btn2" data-act="h:add" style="height:44px">Aggiungi allo storico</button></div>';
    }
    return h;
  }

  function vHedge(c) {
    if (c.fxU) {
      let h = '<div class="card"><div class="ttl">Esposizione da coprire</div><div class="g2">' +
        field('Esposizione in dollari (€)', 'c.hv', c.hv, { cls: 's2', ph: 'es. 41000' }) +
        field('% da coprire', 'c.hp', c.hp) + '<div></div></div>' +
        '<div class="small">Il valore in euro di quello che hai in dollari (azioni, ETF non coperti, liquidità). ' +
        (c.dir === 'long' ? 'Il turbo long guadagna se il dollaro scende, cioè quando la tua esposizione perde.' : 'Il turbo short guadagna se il dollaro sale.') + '</div>' +
        '<div class="warn" id="o_hmiss"></div></div>';
      h += '<div class="card cost"><div class="ttl">Da comprare</div><div id="o_hbuy" style="display:flex;flex-direction:column;gap:6px"></div></div>';
      h += '<div class="card"><div class="ttl">Effetto sui tuoi livelli</div><div class="tbl" id="o_htab"></div>' +
        '<div class="small">Cambio = perdita o guadagno in euro della tua esposizione in dollari. Turbo al netto del costo e delle commissioni. I livelli sono quelli di "Stop / TP".</div></div>';
      return h;
    }
    let h = '<div class="card"><div class="ttl">Posizione da coprire</div><div class="g2">' +
      field('Valore ETF €', 'c.hv', c.hv, { cls: 's2', ph: 'es. 3000' }) +
      field('% da coprire', 'c.hp', c.hp) + field('Rapporto', 'c.hr', c.hr, { ph: '1' }) + '</div>' +
      '<div class="small">Rapporto = 1 se l\'ETF segue lo stesso indice del turbo. Se è un indice diverso, ad esempio un ETF S&amp;P 500 coperto con un turbo Nasdaq, metti quanto si muove l\'ETF per ogni 1% dell\'indice (es. 0,8).</div>' +
      '<div class="warn" id="o_hmiss"></div></div>';
    h += '<div class="card cost"><div class="ttl">Da comprare</div><div id="o_hbuy" style="display:flex;flex-direction:column;gap:6px"></div></div>';
    h += '<div class="card"><div class="ttl">Effetto sui tuoi livelli</div><div class="tbl" id="o_htab"></div>' +
      '<div class="small">ETF e turbo al netto del costo del turbo e delle commissioni. I livelli sono quelli di "Stop / TP".</div></div>';
    return h;
  }

  /* ================= Output (senza toccare i campi) ================= */
  function setH(id, html) { const el = $(id); if (el) el.innerHTML = html; }
  function setT(id, t) { const el = $(id); if (el) el.textContent = t; }

  function outputs() {
    if (S.tab === 'etf') return outEtf();
    const c = cert();
    if (!c) return;
    if (S.sub === 'tp') outTp(c);
    else if (S.sub === 'strike') outStrike(c);
    else if (S.sub === 'hedge') outHedge(c);
    else outSetup(c);
  }

  function outEtf() {
    const e = S.etf;
    const pr = N(e.proxy), et = N(e.etf, 'dec');
    e.lv.forEach((l, i) => {
      const ref = e.mode === 'e2p' ? et : pr;
      const v = N(l.v, e.mode === 'e2p' ? 'dec' : ref);
      const r = C.etfConvert(e.mode, pr, et, v);
      if (!fin(r.out)) {
        const miss = [];
        if (!(pr > 0)) miss.push('proxy ora');
        if (!(et > 0)) miss.push('ETF ora');
        setH('oe' + i, '<span>' + (fin(v) && miss.length ? 'Manca: ' + miss.join(', ') : '—') + '</span>');
        return;
      }
      const pc = r.pct;
      setH('oe' + i, '<span>' + (e.mode === 'e2p' ? 'Proxy' : 'ETF') + ' <span class="big">' +
        (e.mode === 'e2p' ? C.fmtLvl(r.out) : C.fmtCert(r.out)) + '</span></span><span class="' + (pc >= 0 ? 'okc' : 'redc') + '">' + C.fmtPct(pc) + '</span>');
    });
  }

  function outSetup(c) {
    const n = nums(c);
    const r = C.calib(n);
    setT('o_base', fin(r.base) ? (r.base > 0 ? '+' : '') + C.fmtLvl(r.base) : '—');
    setT('o_lev', r.ok ? C.fmt(r.lev, 1) + 'x' : '—');
    const B = fin(n.B) ? n.B : n.K;
    setT('o_dist', fin(r.S) && fin(B) ? C.fmtPct(Math.abs(B - r.S) / r.S).replace('+', '') : '—');
    const eq = $('o_beq'); if (eq) eq.value = c.K;
    const why = whyNot(c);
    setT('o_err', why);
    // multiplo
    const im = $('i_mult');
    if (c.mult.trim()) { setT('o_mlab', 'manuale'); setH('o_mult', ''); }
    else {
      setT('o_mlab', 'auto');
      if (im) im.placeholder = r.ok ? C.fmtMult(r.m) : 'auto';
      if (r.ok && r.mAuto) {
        setH('o_mult', r.mDev > 0.05
          ? '<span class="warn">Multiplo calcolato ' + C.fmtMult(r.mRaw) + ': non torna con un valore standard. Di solito è lo strike non aggiornato: prendi quello di oggi dalla pagina dell\'emittente.</span>'
          : 'Multiplo calcolato: ' + C.fmtMult(r.m));
      } else setH('o_mult', '');
    }
    // quantità da importo
    const iq = $('i_qty');
    if (iq) iq.placeholder = n.qtyAuto && fin(n.qty) ? String(n.qty) : '';
    const ia = $('i_amt');
    if (ia) ia.placeholder = n.qtyIn > 0 && n.ask > 0 ? C.toField(n.qtyIn * n.ask, 2) : '';
    setH('o_qty', n.qtyAuto && fin(n.qty)
      ? 'Con ' + C.fmtEur(n.amt) + ' compri <b style="color:var(--tx)">' + n.qty + ' pezzi</b>: ' + C.fmtEur(n.qty * n.ask) + ' + commissione ' + C.fmtEur(commBuy(n, n.qty * n.ask)) + '.'
      : '');
    // costi
    if (!r.ok) {
      setH('o_cost', '<div class="small">' + (why || 'Compila i dati del certificato.') + '</div>');
      return;
    }
    const fi = finInfo(c);
    const perPiece = !(n.qty > 0);
    const q = perPiece ? 1 : n.qty;
    const cb = perPiece ? 0 : commBuy(n, n.ask * q);
    const cs = perPiece ? 0 : commSell(n, n.bid * q);
    const k = C.costs({ dir: c.dir, ask: n.ask, bid: n.bid, qty: q, cb, cs, m: r.m, fx: n.fx, fut: n.fut, ptsDay: fi.ptsDay, days: n.days });
    let h = '';
    if (perPiece) h += '<div class="small">Costi per 1 pezzo, commissioni escluse. Metti l\'importo o la quantità per i totali.</div>';
    else h += '<div class="cl"><span>Controvalore</span><span class="mono">' + C.fmtEur(k.ctrv) + '</span></div>';
    h += '<div class="cl"><span>Spread (' + C.fmtPct(k.spreadPct).replace('+', '') + ' del certificato)</span><span class="mono">' + C.fmtEur(k.spreadCost) + '</span></div>';
    if (!perPiece) h += '<div class="cl"><span>Commissioni (acq. ' + C.fmt(cb, 2) + ' + vend. ' + C.fmt(cs, 2) + ')</span><span class="mono">' + C.fmtEur(k.comm) + '</span></div>';
    let totLab = 'Totale';
    if (c.openEnd) {
      if (k.fin == null) {
        if (fi.src === 'anom') {
          h += '<div class="cl"><span>Finanziamento</span><span class="redc" style="font-weight:600">anomalo</span></div>' +
            '<div class="warn">Il tasso misurato (' + C.fmt(fi.ratePct, 1) + '%/anno) non è credibile: controlla le date nello storico (tab Strike).</div>';
        } else if (fi.ptsDay == null) {
          h += '<div class="cl"><span>Finanziamento</span><span class="accc" style="font-weight:600">da misurare</span></div>' +
            '<div class="small">Si calcola dalla 2ª lettura dello strike (tab Strike) o dal campo facoltativo.</div>';
        } else {
          h += '<div class="cl"><span>Finanziamento</span><span class="mono">' + C.fmt(fi.ptsDay, fi.ptsDay < 1 ? 5 : 2) + ' pt/g · metti i giorni</span></div>';
        }
        totLab = 'Totale (senza finanz.)';
      } else {
        h += '<div class="cl"><span>Finanziamento ' + C.fmt(n.days, 0) + ' gg (' + (fi.src === 'mis' ? 'misurato' : 'manuale') + ')</span><span class="mono">' +
          (k.fin < 0 ? 'a favore ' : '') + C.fmtEur(Math.abs(k.fin)) + '</span></div>';
      }
    }
    h += '<div class="hr"></div><div class="cl" style="font-weight:600"><span style="color:var(--tx)">' + totLab + (perPiece ? ' per pezzo' : '') + '</span><span class="mono">' +
      C.fmtEur(k.tot) + ' · ' + C.fmtPct(k.totPct).replace('+', '') + '</span></div>';
    const verso = c.dir === 'short' ? 'scendere' : 'salire';
    const bp = Math.abs(k.bePts);
    const dec = bp >= 10 ? 0 : bp >= 1 ? 2 : bp >= 0.01 ? 4 : 5;
    h += '<div class="be"><div class="cl"><span>Break-even</span><span class="mono">' + C.fmtLvl(k.beFut) + '</span></div>' +
      '<div class="d">' + (c.fxU ? 'L\'EUR/USD' : 'Il future') + ' deve ' + verso + ' di ' + C.fmt(bp, dec) + ' punti solo per ripagare i costi.</div></div>';
    if (!perPiece) h += resultHtml(c, n, r, k);
    setH('o_cost', h);
  }

  // risultato netto su stop e TP + rapporto rischio/rendimento senza e con costi
  function resultHtml(c, n, r, k) {
    const cv = conv(c) || { dir: c.dir, K: n.K, B: fin(n.B) ? n.B : n.K, m: r.m, fx: n.fx, fxU: !!c.fxU, offset: r.offset, base: r.base };
    const car = fin(n.carico) ? n.carico : n.ask;
    const q = n.qty;
    const ref = n.fut || n.K;
    const finCost = k.fin || 0;
    const rows = [];
    c.lv.forEach(l => {
      const v = N(l.v, ref);
      if (!fin(v)) return;
      const x = C.certAt(v, cv);
      // netto = vendi al bid, hai comprato al carico; lo spread è mostrato tra i costi
      const net = (x.price - car) * q - commBuy(n, car * q) - (x.ko ? 0 : commSell(n, x.price * q)) - finCost;
      const costs = commBuy(n, car * q) + (x.ko ? 0 : commSell(n, x.price * q) + k.spreadCost) + finCost;
      const gross = net + costs;
      rows.push({ type: l.type, v, ko: x.ko, gross, costs, net, pct: net / (car * q) });
    });
    if (!rows.length) return '<div class="small" style="margin-top:8px">Inserisci stop e take profit in "Stop / TP" per vedere quanto guadagni e quanto perdi.</div>';
    const G = '44px 1fr 1fr 0.8fr 1.3fr';
    const f0 = x => (x > 0.5 ? '+' : x < -0.5 ? '−' : '') + C.fmt(Math.abs(x), 0);
    const cls = x => (x >= 0 ? 'okc' : 'redc');
    let h = '<div class="ttl" style="margin-top:10px;color:var(--mut)">Risultato sui tuoi livelli</div>' +
      '<div class="tr h" style="grid-template-columns:' + G + ';gap:4px;padding:0 6px"><span>Livello</span><span>Grafico</span><span>Lordo</span><span>Costi</span><span class="r">Netto</span></div>';
    rows.forEach(x => {
      h += '<div class="tr" style="grid-template-columns:' + G + ';gap:4px;padding:9px 6px;font-size:12px">' +
        '<span class="' + lvColor(x.type) + '" style="font-family:inherit;font-weight:600">' + esc(x.type) + '</span><span>' + C.fmtLvl(x.v) + '</span>' +
        '<span class="' + cls(x.gross) + '">' + (x.ko ? 'KO ' : '') + f0(x.gross) + '</span><span class="mut">' + f0(-x.costs) + '</span>' +
        '<span class="r ' + cls(x.net) + '" style="font-weight:600">' + f0(x.net) + '<br><span style="font-weight:400;font-size:11px">' + C.fmtPct(x.pct, 1) + '</span></span></div>';
    });
    h += '<div class="small">Importi in €. Lordo = movimento del certificato senza costi. Costi = spread + commissioni + finanziamento dei giorni di tenuta' +
      (c.openEnd && k.fin == null ? ' (finanziamento non incluso: ' + (n.days > 0 ? 'da misurare' : 'mancano i giorni') + ')' : '') + '.</div>';
    // rischio / rendimento
    const stop = rows.find(x => /stop/i.test(x.type));
    const tps = rows.filter(x => /tp|target/i.test(x.type));
    if (!stop || !tps.length) return h + '<div class="small">Per il rapporto rischio/rendimento servono uno Stop e almeno un TP.</div>';
    const entry = C.levelFromCert(car, cv).fut;
    const sg = c.dir === 'short' ? -1 : 1;
    const riskPts = -sg * (stop.v - entry);
    h += '<div class="ttl" style="margin-top:10px;color:var(--mut)">Rapporto rischio / rendimento</div>' +
      '<div class="tr h" style="grid-template-columns:44px 1fr 1fr;gap:6px;padding:0 6px"><span></span><span>Senza costi</span><span>Con costi</span></div>';
    tps.forEach(t => {
      const rewPts = sg * (t.v - entry);
      const lordo = riskPts > 0 && rewPts > 0 ? '1 : ' + C.fmt(rewPts / riskPts, 2) : '—';
      const netto = stop.net < 0 && t.net > 0 ? '1 : ' + C.fmt(t.net / -stop.net, 2) : '—';
      h += '<div class="tr" style="grid-template-columns:44px 1fr 1fr;gap:6px;padding:9px 6px;font-size:15px">' +
        '<span class="okc" style="font-family:inherit;font-weight:600;font-size:12px">' + esc(t.type) + '</span><span>' + lordo + '</span>' +
        '<span class="accc" style="font-weight:700">' + netto + '</span></div>';
    });
    if (riskPts <= 0) h += '<div class="warn">Lo stop è dalla parte sbagliata rispetto al prezzo di carico.</div>';
    if (stop.net < 0) {
      h += '<div style="font-size:12px;color:var(--tx2);line-height:1.4">Rischi <b class="redc">' + C.fmt(-stop.net, 0) + ' €</b> per guadagnare ' +
        tps.map(t => '<b class="okc">' + C.fmt(t.net, 0) + ' €</b> (' + esc(t.type) + ')').join(' o ') + ', costi compresi.</div>';
    }
    return h;
  }

  function outTp(c) {
    const n = nums(c);
    const cv = conv(c);
    setT('o_tbase', cv ? (cv.base > 0 ? '+' : '') + C.fmtLvl(cv.base) : '—');
    setT('o_tqty', n.qty > 0 ? C.fmt(n.qty, 0) : '—');
    const ic = $('i_car'); if (ic) ic.placeholder = fin(n.ask) ? C.toField(n.ask) + ' (ask)' : '';
    const car = fin(n.carico) ? n.carico : n.ask;
    if (!cv) {
      setT('o_tmiss', 'Completa prima "Setup". ' + whyNot(c));
      setT('o_now', '—');
      c.lv.forEach((l, i) => { setH('ot' + i, '<span>—</span>'); setH('ow' + i, ''); });
      setT('o_rf', '—'); setT('o_rs', '—');
      return;
    }
    setT('o_tmiss', '');
    const now = fin(n.fut) ? C.certAt(n.fut, cv) : null;
    setT('o_now', now && !now.ko ? C.fmtCert(now.price) + ' €' : '—');
    c.lv.forEach((l, i) => {
      const v = N(l.v, n.fut || n.K);
      const box = $('lvb' + i);
      if (!fin(v)) { setH('ot' + i, '<span>—</span>'); setH('ow' + i, ''); if (box) box.classList.remove('bad'); return; }
      const r = C.certAt(v, cv);
      const col = lvColor(l.type);
      if (r.ko) {
        setH('ot' + i, '<span>spot ' + C.fmtLvl(r.spot) + '</span><span class="redc big">KO</span>');
        setH('ow' + i, '<div class="warn">Oltre la barriera: il certificato sarebbe estinto (valore 0).</div>');
        if (box) box.classList.add('bad');
        return;
      }
      let pnl = '', pct = '';
      if (fin(car) && n.qty > 0) {
        const p = (r.price - car) * n.qty - commBuy(n, car * n.qty) - commSell(n, r.price * n.qty);
        pnl = C.fmtEur(p, true); pct = C.fmtPct(p / (car * n.qty), 1);
      }
      const pc = pnl ? (pnl.startsWith('−') ? 'redc' : 'okc') : '';
      setH('ot' + i, '<span>' + (c.fxU || c.undFut ? '' : 'spot ' + C.fmtLvl(r.spot)) + (pnl ? (c.fxU || c.undFut ? '' : ' · ') + '<span class="' + pc + '">' + pnl + ' · ' + pct + '</span>' : '') + '</span>' +
        '<span class="big ' + col + '">' + C.fmtCert(r.price) + ' €</span>');
      const near = r.distB < 0.02;
      setH('ow' + i, near ? '<div class="warn">Barriera a ' + C.fmtPct(r.distB).replace('+', '') + ' da questo livello: rischio knock-out.</div>' : '');
      if (box) box.classList.toggle('bad', near);
    });
    const rv = N(c.rev, 'dec');
    if (fin(rv)) {
      const r = C.levelFromCert(rv, cv);
      setT('o_rf', C.fmtLvl(r.fut)); setT('o_rs', C.fmtLvl(r.spot));
    } else { setT('o_rf', '—'); setT('o_rs', '—'); }
  }

  function outStrike(c) {
    const n = nums(c);
    const cv = conv(c);
    const h0 = c.hist[0], hl = lastH(c);
    const hOpen = c.hist.find(x => x.mode === 'iniziale') || h0;
    setH('o_sinfo', (n.qty > 0 ? C.fmt(n.qty, 0) + ' pz' : '— pz') +
      ' · carico ' + (fin(n.carico) ? C.fmtCert(n.carico) : fin(n.ask) ? C.fmtCert(n.ask) : '—') +
      (hOpen ? ' · aperto ' + dayStr(hOpen.t) : ''));
    setT('o_k0', hOpen ? C.fmtLvl(hOpen.K) : (fin(n.K) ? C.fmtLvl(n.K) : '—'));
    const fi = finInfo(c);
    if (!c.openEnd) {
      setT('o_kest', fin(n.K) ? C.fmtLvl(n.K) : '—'); setH('o_kd', ''); setH('o_fin', '');
    } else if (hl && fi.ptsDay != null) {
      const est = C.strikeEst(hl.K, hl.t, fi.ptsDay, c.dir, Date.now());
      const dd = (Date.now() - hl.t) / 864e5;
      setT('o_kest', C.fmtLvl(est));
      setH('o_kd', '<span style="display:block;margin-top:2px">' + (c.dir === 'short' ? '−' : '+') + C.fmt(Math.abs(fi.ptsDay), Math.abs(fi.ptsDay) < 1 ? 5 : 2) + ' pt/g · ' + C.fmt(dd, 0) + ' gg</span>');
    } else {
      setT('o_kest', '—'); setH('o_kd', '<span style="display:block;margin-top:2px">da misurare</span>');
    }
    if (c.openEnd) {
      setH('o_fin', fi.src === 'anom' ? '<span class="warn">Valore anomalo: ' + C.fmt(fi.ratePct, 1) + '%/anno. Controlla le date nello storico qui sotto: probabilmente una lettura ha la data sbagliata.</span>'
        : fi.src === 'mis' ? 'Finanziamento misurato: ' + C.fmt(fi.ratePct, 2) + '%/anno.'
        : fi.src === 'man' ? 'Finanziamento manuale: ' + C.fmt(fi.ratePct, 2) + '%/anno.'
          : 'Finanziamento da misurare: serve un secondo strike letto almeno un giorno dopo il primo.');
    }
    const mode = c.openEnd ? (S.umode === 'ricalibra' ? 'ricalibra' : 'esatto') : 'ricalibra';
    const btn = $('b_apply');
    if (!cv) {
      setH('o_utab', ''); setT('o_uerr', 'Completa prima "Setup". ' + whyNot(c));
      if (btn) btn.disabled = true;
      setH('o_hist', histHtml(c));
      outStrike.last = null;
      return;
    }
    const ref = n.fut || n.K;
    const u = { K: N(U.K, ref), B: N(U.B, ref), fx: N(U.fx, 'dec'), fut: N(U.fut, ref), spot: N(U.spot, ref), bid: N(U.bid, 'dec') };
    const cur = Object.assign({}, cv, { barrEq: c.barrEq, undFut: c.undFut, fxU: !!c.fxU, openEnd: c.openEnd });
    const p = C.updatePreview(mode, cur, u);
    const nw = p.ok ? Object.assign({}, cv, { K: p.K, B: p.B, fx: p.fx, base: p.base, offset: p.offset }) : null;
    let t = '<div class="tr h"><span>Livello</span><span>Grafico</span><span>Prima</span><span class="r">Ora</span></div>';
    let any = false;
    c.lv.forEach(l => {
      const v = N(l.v, ref);
      if (!fin(v)) return;
      any = true;
      const a = C.certAt(v, cv), b = nw ? C.certAt(v, nw) : null;
      const fa = a.ko ? 'KO' : C.fmtCert(a.price);
      const fb = !b ? '—' : b.ko ? 'KO' : C.fmtCert(b.price);
      t += '<div class="tr"><span class="' + lvColor(l.type) + '" style="font-family:inherit;font-weight:600">' + esc(l.type) + '</span><span>' + C.fmtLvl(v) +
        '</span><span' + (nw ? ' class="strike"' : '') + '>' + fa + '</span><span class="r" style="font-weight:600">' + fb + '</span></div>';
    });
    if (nw) {
      t += '<div class="small">' + (c.openEnd ? 'Nuovo strike ' + C.fmtLvl(p.K) + (c.barrEq ? '' : ' · barriera ' + C.fmtLvl(p.B)) + ' · ' : '') +
        'base ' + C.fmtLvl(p.base) + '. I livelli sul grafico restano fermi: cambiano i prezzi da mettere negli ordini.</div>';
    }
    setH('o_utab', any ? t : '<div class="small">Aggiungi i livelli in "Stop / TP" per vedere i nuovi prezzi.</div>');
    setT('o_uerr', p.ok ? '' : (Object.values(U).some(x => String(x || '').trim()) ? p.err : ''));
    if (btn) btn.disabled = !p.ok;
    setH('o_hist', histHtml(c));
    outStrike.last = p.ok ? { p, mode } : null;
  }

  function histHtml(c) {
    if (!c.hist.length) return '';
    return '<div class="ttl" style="margin:4px 0 2px">Storico</div>' + c.hist.map((x, i) =>
      '<div class="rowsb"><span>' + dayStr(x.t) + ' · ' + (x.mode === 'iniziale' ? 'apertura' : x.mode) + ' · strike ' + C.fmtLvl(x.K) +
      (c.barrEq ? '' : ' / barr. ' + C.fmtLvl(x.B)) + '</span><button class="del" style="height:32px" data-act="h:del:' + i + '" aria-label="Elimina lettura">×</button></div>'
    ).reverse().join('');
  }
  function addPastStrike(c) {
    const t = Date.parse((U.hd || '') + 'T12:00:00');
    const n = nums(c);
    const K = N(U.hk, n.K || n.fut);
    const err = !fin(t) ? 'Scegli la data.' : t > Date.now() ? 'La data deve essere passata.' : !fin(K) ? 'Inserisci lo strike.' : '';
    if (err) { setT('o_herr', err); return; }
    c.hist.push({ t, K, B: c.barrEq ? K : K + ((fin(n.B) ? n.B : n.K) - n.K), mode: 'passato' });
    c.hist.sort((a, b) => a.t - b.t);
    U = {};
    save();
    render();
  }

  function outHedge(c) {
    const n = nums(c);
    const cv = conv(c);
    const V = N(c.hv);
    const pct = fin(N(c.hp, 'dec')) ? N(c.hp, 'dec') / 100 : 1;
    const beta = !c.fxU && fin(N(c.hr, 'dec')) && N(c.hr, 'dec') > 0 ? N(c.hr, 'dec') : 1;
    if (!cv) {
      setT('o_hmiss', 'Completa prima "Setup". ' + whyNot(c));
      setH('o_hbuy', '<div class="small">—</div>'); setH('o_htab', '');
      return;
    }
    if (!(V > 0)) {
      setT('o_hmiss', '');
      setH('o_hbuy', '<div class="small">' + (c.fxU ? 'Inserisci l\'esposizione in dollari, in euro.' : 'Inserisci il valore in euro dell\'ETF da coprire.') + '</div>'); setH('o_htab', '');
      return;
    }
    setT('o_hmiss', '');
    const S0 = cv.S;
    const fxNow = c.fxU ? S0 : cv.fx;
    // sul cambio il turbo vale (S−K)·m/S: la sensibilità per pezzo è m·K/S², quindi pezzi = V·S/(m·K)
    const raw = c.fxU ? V * pct * S0 / (cv.m * cv.K) : C.hedgeQty(V, pct, beta, S0, fxNow, cv.m);
    const q = Math.max(0, Math.round(raw));
    if (syncQ && q > 0) { c.qty = String(q); c.amt = ''; save(); }
    syncQ = false;
    const ask = n.ask;
    const spend = q * ask;
    const cb = commBuy(n, spend);
    let h = '<div class="cl"><span>Pezzi da comprare</span><span class="mono" style="font-size:17px;font-weight:700;color:var(--tx)">' + q + '</span></div>' +
      '<div class="cl"><span>Costo (' + q + ' × ' + C.fmtCert(ask) + ')</span><span class="mono">' + C.fmtEur(spend) + '</span></div>' +
      '<div class="cl"><span>Commissione acquisto</span><span class="mono">' + C.fmtEur(cb) + '</span></div>' +
      '<div class="small">Copri ' + C.fmt(pct * 100, 0) + '% di ' + C.fmtEur(V) + (beta !== 1 ? ' con rapporto ' + C.fmt(beta, 2) : '') +
      '. Pezzi esatti: ' + C.fmt(raw, 2) + ' (arrotondati).</div>' +
      (String(q) === String(c.qty).trim() ? '<div class="small okc">Quantità ' + q + ' inserita anche in Setup.</div>'
        : '<div class="small">In Setup la quantità è ' + (n.qty > 0 ? C.fmt(n.qty, 0) : 'vuota') + ': la cambi lì, o modifica un campo qui sopra per riportarla a ' + q + '.</div>');
    if (c.dir !== 'short' && !c.fxU) h += '<div class="warn">Questo è un turbo long: copre una posizione short, non un ETF in portafoglio.</div>';
    setH('o_hbuy', h);
    // tabella sui livelli
    const ref = n.fut || n.K;
    let t = '<div class="tr h" style="grid-template-columns:52px 1fr 1fr 1fr 1fr"><span>Livello</span><span>Grafico</span><span>' + (c.fxU ? 'Cambio' : 'ETF') + '</span><span>Turbo</span><span class="r">Netto</span></div>';
    let any = false;
    const sg = c.dir === 'short' ? 1 : -1; // l'ETF da coprire è long quando il turbo è short
    c.lv.forEach(l => {
      const v = N(l.v, ref);
      if (!fin(v)) return;
      any = true;
      const r = C.certAt(v, cv);
      // esposizione in dollari: con turbo long perde se l'EUR/USD sale (V·(S0/S − 1)); con turbo short il contrario
      const etf = c.fxU ? (c.dir === 'long' ? 1 : -1) * V * (S0 / r.spot - 1) : sg * V * beta * (r.spot / S0 - 1);
      const tur = (r.price - ask) * q - cb - (r.ko ? 0 : commSell(n, r.price * q));
      const net = etf + tur;
      const cls = x => (x >= 0 ? 'okc' : 'redc');
      t += '<div class="tr" style="grid-template-columns:52px 1fr 1fr 1fr 1fr;font-size:12px"><span class="' + lvColor(l.type) + '" style="font-family:inherit;font-weight:600">' + esc(l.type) + '</span>' +
        '<span>' + C.fmtLvl(v) + '</span><span class="' + cls(etf) + '">' + C.fmt(etf, 0) + '</span>' +
        '<span class="' + cls(tur) + '">' + (r.ko ? 'KO ' : '') + C.fmt(tur, 0) + '</span>' +
        '<span class="r ' + cls(net) + '" style="font-weight:600">' + C.fmt(net, 0) + '</span></div>';
      if (r.ko) t += '<div class="warn">' + esc(l.type) + ': il turbo va in knock-out, oltre questo livello la copertura non c\'è più.</div>';
    });
    setH('o_htab', any ? t + '<div class="small">Importi in euro.</div>' : '<div class="small">Aggiungi i livelli in "Stop / TP" per vedere l\'effetto della copertura.</div>');
  }

  function applyUpdate(c) {
    const L = outStrike.last;
    if (!L) return;
    const p = L.p;
    c.K = C.toField(p.K, c.fxU ? 6 : 4);
    if (!c.barrEq) c.B = C.toField(p.B, c.fxU ? 6 : 4);
    if (p.fx > 0 && !c.fxU) c.fx = C.toField(p.fx, 6);
    c.cal = Object.assign({}, c.cal, { offset: p.offset, base: p.base });
    if (c.openEnd || !c.hist.length) c.hist.push({ t: Date.now(), K: p.K, B: p.B, mode: L.mode });
    U = {};
    save();
    render();
  }

  /* ================= Impostazioni commissioni ================= */
  function openSettings() {
    $('menu-title').textContent = '';
    $('menu').querySelector('.sheet').innerHTML =
      '<div class="t">Commissioni per ordine (valgono per tutti i certificati)</div>' +
      '<div class="g2">' + field('Commissione €', 's.comm', S.set.comm) + field('Gratis da € (PRIME+)', 's.free', S.set.free, { ph: 'vuoto = mai' }) + '</div>' +
      '<div class="t">Con PRIME+ gli ordini da 250 € in su sono gratis, sotto costano 0,99 €. Se nella scheda scrivi una commissione, per quel certificato vale quella.</div>' +
      '<button data-act="menu:close" class="btn" style="text-align:center">Fatto</button>';
    $('menu').hidden = false;
  }
  const MENU_HTML = $('menu').querySelector('.sheet').innerHTML;

  /* ================= Eventi ================= */
  function setPath(key, val) {
    const parts = key.split('.');
    let o;
    if (parts[0] === 'etf') o = S.etf;
    else if (parts[0] === 'c') o = cert();
    else if (parts[0] === 'u') o = U;
    else if (parts[0] === 's') o = S.set;
    if (!o) return;
    for (let i = 1; i < parts.length - 1; i++) o = o[parts[i]];
    o[parts[parts.length - 1]] = val;
  }

  const CAL_KEYS = ['c.K', 'c.B', 'c.mult', 'c.fx', 'c.fut', 'c.spot', 'c.bid', 'c.ask'];
  document.addEventListener('input', ev => {
    const el = ev.target;
    const k = el.dataset && el.dataset.k;
    if (!k) return;
    setPath(k, el.value);
    if (k.startsWith('u.')) { outputs(); return; }
    const c = cert();
    // importo e quantità si escludono: se ne scrivi uno, l'altro si svuota
    if (c && k === 'c.amt' && el.value.trim()) { c.qty = ''; const q = $('i_qty'); if (q) q.value = ''; }
    if (c && k === 'c.qty' && el.value.trim()) { c.amt = ''; const a = $('i_amt'); if (a) a.value = ''; }
    if (c && (k === 'c.hv' || k === 'c.hp' || k === 'c.hr')) syncQ = true;
    if (c && CAL_KEYS.includes(k)) recal(c);
    save();
    outputs();
  });

  // lo strike di apertura si registra quando esci dal campo
  view.addEventListener('change', ev => {
    const el = ev.target;
    const k = el.dataset && el.dataset.k;
    const c = cert();
    if (!c || (k !== 'c.K' && k !== 'c.B')) return;
    const n = nums(c);
    if (!fin(n.K)) return;
    const B = fin(n.B) ? n.B : n.K;
    if (c.hist.length <= 1) {
      c.hist = [{ t: c.hist[0] ? c.hist[0].t : Date.now(), K: n.K, B, mode: 'iniziale' }];
      save();
    }
  });

  document.addEventListener('click', ev => {
    const b = ev.target.closest('[data-act]');
    if (!b) return;
    const a = b.dataset.act.split(':');
    const c = cert();
    switch (a[0]) {
      case 'tab': S.tab = a[1]; break;
      case 'etf':
        if (a[1] === 'add') S.etf.lv.push({ type: 'Livello', v: '' });
        else if (a[1] === 'del') S.etf.lv.splice(+a[2], 1);
        else S.etf.mode = a[1];
        break;
      case 'sub': S.sub = a[1]; U = {}; break;
      case 'um': S.umode = a[1]; U = {}; break;
      case 'c':
        if (!c) return;
        if (a[1] === 'dir') c.dir = a[2];
        else if (a[1] === 'oe') c.openEnd = a[2] === '1';
        else if (a[1] === 'beq') { c.barrEq = b.checked; if (!c.barrEq && !c.B) c.B = c.K; }
        else if (a[1] === 'uf') c.undFut = b.checked;
        else if (a[1] === 'fxu') c.fxU = b.checked;
        else if (a[1] === 'addlv') c.lv.push({ type: 'TP', v: '' });
        else if (a[1] === 'dellv') c.lv.splice(+a[2], 1);
        if (['dir', 'beq', 'uf', 'fxu'].includes(a[1])) recal(c);
        break;
      case 'cert':
        if (a[1] === 'sel') { S.active = a[2]; U = {}; }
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
          x.id = newCert().id; x.name = c.name + ' copia'; x.hist = [];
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
      case 'set':
        openSettings();
        return;
      case 'menu':
        if (a[1] === 'open' && c) {
          $('menu').querySelector('.sheet').innerHTML = MENU_HTML;
          $('menu-title').textContent = c.name;
          $('menu').hidden = false;
          return;
        }
        $('menu').hidden = true;
        render();
        return;
      case 'u':
        if (a[1] === 'apply' && c) applyUpdate(c);
        return;
      case 'h':
        if (!c) return;
        if (a[1] === 'add') { addPastStrike(c); return; }
        if (a[1] === 'del') {
          if (!confirm('Eliminare questa lettura dello strike?')) return;
          c.hist.splice(+a[2], 1);
        }
        break;
      default: return;
    }
    save();
    render();
  });

  $('menu').addEventListener('click', ev => { if (ev.target.id === 'menu') { $('menu').hidden = true; render(); } });

  if (S.active && !cert()) S.active = S.certs.length ? S.certs[0].id : null;
  render();
})();
