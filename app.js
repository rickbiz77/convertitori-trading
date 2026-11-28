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
    dir: 'short', openEnd: true, barrEq: true, undFut: false,
    K: '', B: '', mult: '', fx: '',
    fut: '', spot: '', bid: '', ask: '',
    qty: '', cb: '', cs: '', rate: '', days: '',
    carico: '', rev: '',
    lv: [{ type: 'Stop', v: '' }, { type: 'TP', v: '' }],
    hist: [], cal: null
  });

  const defaults = () => ({
    tab: 'etf',
    etf: { mode: 'p2e', proxy: '', etf: '', lv: [{ type: 'TP', v: '' }, { type: 'Stop', v: '' }] },
    certs: [], active: null, sub: 'setup', umode: 'esatto'
  });

  let S;
  try { S = Object.assign(defaults(), JSON.parse(localStorage.getItem(KEY) || '{}')); }
  catch (e) { S = defaults(); }
  let U = {}; // bozza del modulo "Aggiorna strike" (non salvata)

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
      (opts.right ? '<span id="' + (opts.rightId || '') + '">' + opts.right + '</span>' : '') + '</span>' + inp(key, val, opts) + '</label>';
  }
  function sel(key, val, options) {
    return '<select class="in" data-k="' + key + '">' + options.map(o => '<option' + (o === val ? ' selected' : '') + '>' + o + '</option>').join('') + '</select>';
  }
  const lvColor = t => /stop/i.test(t) ? 'redc' : /tp|target|resist/i.test(t) ? 'okc' : 'accc';

  /* ================= Numeri del certificato ================= */
  function nums(c) {
    const ref = N(c.fut) || N(c.spot) || N(c.K);
    const K = N(c.K, ref);
    return {
      dir: c.dir, K,
      B: c.barrEq ? K : N(c.B, ref || K),
      m: N(c.mult, 'dec'), fx: N(c.fx, 'dec'),
      fut: N(c.fut, K || ref), spot: N(c.spot, K || ref), undFut: c.undFut,
      bid: N(c.bid, 'dec'), ask: N(c.ask, 'dec'),
      qty: N(c.qty, 'dec'), cb: N(c.cb, 'dec'), cs: N(c.cs, 'dec'),
      rate: N(c.rate, 'dec'), days: N(c.days, 'dec'), carico: N(c.carico, 'dec')
    };
  }
  // parametri per convertire i livelli (calibrazione salvata + strike/barriera attuali)
  function conv(c) {
    if (!c.cal) return null;
    const n = nums(c);
    if (!fin(n.K) || !(n.fx > 0)) return null;
    return { dir: c.dir, K: n.K, B: fin(n.B) ? n.B : n.K, m: c.cal.m, fx: n.fx, offset: c.cal.offset, base: c.cal.base };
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
      field('Proxy ora (USD)', 'etf.proxy', e.proxy) + field('ETF EU ora (EUR)', 'etf.etf', e.etf, { ph: '' }) + '</div>' +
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
    let h = '<div class="top"><h1>Turbo</h1>' +
      (c ? '<button class="ib" data-act="menu:open" aria-label="Opzioni certificato: rinomina, duplica, elimina"><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg></button>' : '') +
      '</div>';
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
    const subs = [['setup', 'Setup e costi'], ['tp', 'Stop / TP'], ['strike', 'Aggiorna strike']];
    h += '<div class="seg" style="grid-template-columns:repeat(3,minmax(0,1fr))">' +
      subs.map(s => '<button data-act="sub:' + s[0] + '" class="' + (S.sub === s[0] ? 'on' : '') + '">' + s[1] + '</button>').join('') + '</div>';
    if (S.sub === 'tp') h += vTp(c);
    else if (S.sub === 'strike') h += vStrike(c);
    else h += vSetup(c);
    return h;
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
      field('Multiplo', 'c.mult', c.mult, { right: 'auto', rightId: 'o_mlab', ph: '', id: 'i_mult' }) +
      field('EUR/USD ora', 'c.fx', c.fx) + '</div>' +
      '<div class="small" id="o_mult"></div></div>';

    h += '<div class="card"><div class="rowsb"><div class="ttl">Prezzi ora</div>' +
      '<label class="chk" style="font-size:12px;color:var(--mut);gap:8px">Sottostante = future<span class="sw"><input type="checkbox" data-act="c:uf"' + (c.undFut ? ' checked' : '') + '><span></span></span></label></div>';
    h += '<div class="g2">' + field(c.undFut ? 'Future (sottostante)' : 'Future (tuo grafico)', 'c.fut', c.fut) +
      (c.undFut ? '<div></div>' : field('Spot (sottost. cert.)', 'c.spot', c.spot)) +
      field('Cert. denaro (bid)', 'c.bid', c.bid) + field('Cert. lettera (ask)', 'c.ask', c.ask) + '</div>';
    h += '<div class="kp"><div class="k">Base<b id="o_base">—</b></div><div class="k">Leva<b id="o_lev">—</b></div><div class="k">Dist. barriera<b id="o_dist">—</b></div></div>' +
      '<div class="warn" id="o_err"></div></div>';

    h += '<div class="card"><div class="ttl">Parametri costi</div><div class="g3">' +
      field('Quantità', 'c.qty', c.qty, { mode: 'numeric' }) + field('Comm. acq. €', 'c.cb', c.cb) + field('Comm. vend. €', 'c.cs', c.cs) +
      (c.openEnd ? field('Finanziamento %/anno (facoltativo)', 'c.rate', c.rate, { cls: 's2', ph: 'vuoto = da misurare' }) + field('Giorni tenuta', 'c.days', c.days, { mode: 'numeric' }) : '') +
      '</div></div>';
    h += '<div class="card cost"><div class="ttl">Costo reale</div><div id="o_cost" style="display:flex;flex-direction:column;gap:6px"></div></div>';
    return h;
  }

  function vTp(c) {
    let h = '<div class="card" style="flex-direction:row;justify-content:space-between;align-items:center;padding:9px 12px;font-size:12px;color:var(--mut)">' +
      '<span>Base future − spot <b class="mono" style="color:var(--tx)" id="o_tbase">—</b></span>' +
      '<span>Quantità <b class="mono" style="color:var(--tx)" id="o_tqty">—</b></span></div>';
    h += '<div class="card"><div class="g2">' + field('Prezzo di carico €', 'c.carico', c.carico, { id: 'i_car' }) +
      '<div class="k" style="align-self:end;height:44px;display:flex;flex-direction:column;justify-content:center">Prezzo ora (bid)<b id="o_now">—</b></div></div></div>';
    h += '<div class="card"><div class="rowsb"><div class="ttl">Livelli dal tuo grafico</div><button class="btn2" data-act="c:addlv">+ livello</button></div>';
    c.lv.forEach((l, i) => {
      h += '<div class="lv" id="lvb' + i + '"><div class="lvin">' +
        sel('c.lv.' + i + '.type', l.type, ['Stop', 'TP', 'TP1', 'TP2', 'TP3', 'Livello']) +
        inp('c.lv.' + i + '.v', l.v, { ph: 'livello ' + (c.undFut ? 'future' : 'grafico (future)') }) +
        '<button class="del" data-act="c:dellv:' + i + '" aria-label="Elimina livello">×</button></div>' +
        '<div class="lvout" id="ot' + i + '"></div><div id="ow' + i + '"></div></div>';
    });
    if (!c.lv.length) h += '<div class="small">Nessun livello.</div>';
    h += '<div class="small">Prezzi del certificato al denaro (bid), cioè quello che incassi vendendo. P&amp;L al netto delle commissioni.</div></div>';
    h += '<div class="card"><div class="ttl">Al contrario: certificato → grafico</div><div class="g2">' +
      field('Prezzo certificato €', 'c.rev', c.rev) +
      '<div class="g2" style="align-self:end"><div class="k">Future<b id="o_rf" class="accc">—</b></div><div class="k">Spot<b id="o_rs">—</b></div></div></div></div>';
    return h;
  }

  function vStrike(c) {
    const mode = c.openEnd ? (S.umode === 'ricalibra' ? 'ricalibra' : 'esatto') : 'ricalibra';
    const n = nums(c);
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
    h += '<div class="g2">';
    if (mode === 'esatto') {
      h += field('Nuovo strike', 'u.K', U.K, { ph: fin(n.K) ? C.toField(n.K) : '' });
      h += c.barrEq ? '' : field('Nuova barriera', 'u.B', U.B, { ph: 'come lo strike' });
      h += field('EUR/USD ora', 'u.fx', U.fx, { ph: c.fx || '' });
      h += field('Future ora (facolt.)', 'u.fut', U.fut) +
        (c.undFut ? '' : field('Spot ora (facolt.)', 'u.spot', U.spot)) +
        field('Bid ora (facolt.)', 'u.bid', U.bid) + '</div>' +
        '<div class="small">Se metti anche i prezzi di adesso ricalibra pure la base e il prezzo. Altrimenti cambia solo lo strike.</div>';
    } else {
      h += field('Future ora', 'u.fut', U.fut) + (c.undFut ? '' : field('Spot ora', 'u.spot', U.spot)) +
        field('Bid certificato ora', 'u.bid', U.bid) + field('EUR/USD ora', 'u.fx', U.fx, { ph: c.fx || '' }) + '</div>' +
        '<div class="small">' + (c.openEnd ? 'Ricava lo strike di oggi e la base dai prezzi di adesso.' : 'Ricalibra base e prezzo dai prezzi di adesso.') + '</div>';
    }
    h += '<div class="tbl" id="o_utab"></div><div class="warn" id="o_uerr"></div>' +
      '<button class="btn" data-act="u:apply" id="b_apply">Applica aggiornamento</button>' +
      '<div class="small mono" id="o_hist" style="line-height:1.6"></div></div>';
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
    else outSetup(c);
  }

  function outEtf() {
    const e = S.etf;
    const pr = N(e.proxy), et = N(e.etf, 'dec');
    e.lv.forEach((l, i) => {
      const ref = e.mode === 'e2p' ? et : pr;
      const v = N(l.v, e.mode === 'e2p' ? 'dec' : ref);
      const r = C.etfConvert(e.mode, pr, et, v);
      if (!fin(r.out)) { setH('oe' + i, '<span>—</span>'); return; }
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
    let err = '';
    if (r.err === 'ko') err = 'Il sottostante è oltre lo strike: certificato in knock-out o dati sbagliati.';
    setT('o_err', err);
    // multiplo
    const im = $('i_mult');
    if (c.mult.trim()) { setT('o_mlab', 'manuale'); setH('o_mult', ''); }
    else {
      setT('o_mlab', 'auto');
      if (im) im.placeholder = r.ok ? C.fmtMult(r.m) : 'auto';
      if (r.ok && r.mAuto) {
        setH('o_mult', r.mDev > 0.05
          ? '<span class="warn">Multiplo calcolato ' + C.fmtMult(r.mRaw) + ': non torna con un valore standard. Controlla strike, spot e cambio, oppure scrivilo a mano.</span>'
          : 'Multiplo calcolato: ' + C.fmtMult(r.m));
      } else setH('o_mult', '');
    }
    // costi
    if (!r.ok || !(n.qty > 0)) {
      setH('o_cost', '<div class="small">Compila strike, cambio, prezzi e quantità per vedere i costi.</div>');
      return;
    }
    const fi = finInfo(c);
    const k = C.costs({ dir: c.dir, ask: n.ask, bid: n.bid, qty: n.qty, cb: n.cb, cs: n.cs, m: r.m, fx: n.fx, fut: n.fut, ptsDay: fi.ptsDay, days: n.days });
    let h = '<div class="cl"><span>Controvalore</span><span class="mono">' + C.fmtEur(k.ctrv) + '</span></div>' +
      '<div class="cl"><span>Spread (' + C.fmtPct(k.spreadPct).replace('+', '') + ' del certificato)</span><span class="mono">' + C.fmtEur(k.spreadCost) + '</span></div>' +
      '<div class="cl"><span>Commissioni</span><span class="mono">' + C.fmtEur(k.comm) + '</span></div>';
    let totLab = 'Totale';
    if (c.openEnd) {
      if (k.fin == null) {
        if (fi.ptsDay == null) {
          h += '<div class="cl"><span>Finanziamento</span><span class="accc" style="font-weight:600">da misurare</span></div>' +
            '<div class="small">Si calcola dalla 2ª lettura dello strike (Aggiorna strike) o dal campo facoltativo.</div>';
        } else {
          h += '<div class="cl"><span>Finanziamento</span><span class="mono">' + C.fmt(fi.ptsDay, 2) + ' pt/g · inserisci i giorni</span></div>';
        }
        totLab = 'Totale (senza finanz.)';
      } else {
        h += '<div class="cl"><span>Finanziamento ' + C.fmt(n.days, 0) + ' gg (' + (fi.src === 'mis' ? 'misurato' : 'manuale') + ', ' + C.fmt(fi.ptsDay, 2) + ' pt/g)</span><span class="mono">' +
          (k.fin < 0 ? 'a favore ' : '') + C.fmtEur(Math.abs(k.fin)) + '</span></div>';
      }
    }
    h += '<div class="hr"></div><div class="cl" style="font-weight:600"><span style="color:var(--tx)">' + totLab + '</span><span class="mono">' +
      C.fmtEur(k.tot) + ' · ' + C.fmtPct(k.totPct).replace('+', '') + '</span></div>';
    const verso = c.dir === 'short' ? 'scendere' : 'salire';
    h += '<div class="be"><div class="cl"><span>Break-even</span><span class="mono">' + C.fmtLvl(k.beFut) + '</span></div>' +
      '<div class="d">Il future deve ' + verso + ' di ' + C.fmt(Math.abs(k.bePts), Math.abs(k.bePts) >= 10 ? 0 : 2) + ' punti solo per ripagare i costi.</div></div>';
    setH('o_cost', h);
  }

  function outTp(c) {
    const n = nums(c);
    const cv = conv(c);
    setT('o_tbase', cv ? (cv.base > 0 ? '+' : '') + C.fmtLvl(cv.base) : '—');
    setT('o_tqty', n.qty > 0 ? C.fmt(n.qty, 0) : '—');
    const ic = $('i_car'); if (ic) ic.placeholder = fin(n.ask) ? C.toField(n.ask) + ' (ask)' : '';
    const car = fin(n.carico) ? n.carico : n.ask;
    const comm = (fin(n.cb) ? n.cb : 0) + (fin(n.cs) ? n.cs : 0);
    if (!cv) {
      setT('o_now', '—');
      c.lv.forEach((l, i) => { setH('ot' + i, '<span>Completa prima "Setup e costi".</span>'); setH('ow' + i, ''); });
      setT('o_rf', '—'); setT('o_rs', '—');
      return;
    }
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
        const p = (r.price - car) * n.qty - comm;
        pnl = C.fmtEur(p, true); pct = C.fmtPct(p / (car * n.qty), 1);
      }
      const pc = pnl ? (pnl.startsWith('−') ? 'redc' : 'okc') : '';
      setH('ot' + i, '<span>spot ' + C.fmtLvl(r.spot) + (pnl ? ' · <span class="' + pc + '">' + pnl + ' · ' + pct + '</span>' : '') + '</span>' +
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
    setH('o_sinfo', (n.qty > 0 ? C.fmt(n.qty, 0) + ' pz' : '— pz') +
      ' · carico ' + (fin(n.carico) ? C.fmtCert(n.carico) : fin(n.ask) ? C.fmtCert(n.ask) : '—') +
      (h0 ? ' · aperto ' + dayStr(h0.t) : ''));
    setT('o_k0', h0 ? C.fmtLvl(h0.K) : (fin(n.K) ? C.fmtLvl(n.K) : '—'));
    const fi = finInfo(c);
    if (!c.openEnd) {
      setT('o_kest', fin(n.K) ? C.fmtLvl(n.K) : '—'); setH('o_kd', ''); setH('o_fin', '');
    } else if (hl && fi.ptsDay != null) {
      const est = C.strikeEst(hl.K, hl.t, fi.ptsDay, c.dir, Date.now());
      const dd = (Date.now() - hl.t) / 864e5;
      setT('o_kest', C.fmtLvl(est));
      setH('o_kd', '<span style="display:block;margin-top:2px">' + (c.dir === 'short' ? '−' : '+') + C.fmt(Math.abs(fi.ptsDay), 2) + ' pt/g · ' + C.fmt(dd, 0) + ' gg</span>');
    } else {
      setT('o_kest', '—'); setH('o_kd', '<span style="display:block;margin-top:2px">da misurare</span>');
    }
    if (c.openEnd) {
      setH('o_fin', fi.src === 'mis' ? 'Finanziamento misurato: ' + C.fmt(fi.ratePct, 2) + '%/anno (' + C.fmt(fi.ptsDay, 2) + ' pt/g).'
        : fi.src === 'man' ? 'Finanziamento manuale: ' + C.fmt(fi.ratePct, 2) + '%/anno.'
          : 'Finanziamento da misurare: serve un secondo strike letto almeno mezza giornata dopo il primo.');
    }
    // anteprima
    const mode = c.openEnd ? (S.umode === 'ricalibra' ? 'ricalibra' : 'esatto') : 'ricalibra';
    const btn = $('b_apply');
    if (!cv) {
      setH('o_utab', ''); setT('o_uerr', 'Completa prima "Setup e costi".');
      if (btn) btn.disabled = true;
      setH('o_hist', histHtml(c));
      return;
    }
    const ref = n.fut || n.K;
    const u = { K: N(U.K, ref), B: N(U.B, ref), fx: N(U.fx, 'dec'), fut: N(U.fut, ref), spot: N(U.spot, ref), bid: N(U.bid, 'dec') };
    const cur = Object.assign({}, cv, { barrEq: c.barrEq, undFut: c.undFut, openEnd: c.openEnd });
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
    return '<div class="ttl" style="margin:4px 0 2px">Storico</div>' + c.hist.map(x =>
      dayStr(x.t) + ' · ' + (x.mode === 'iniziale' ? 'apertura' : x.mode) + ' · strike ' + C.fmtLvl(x.K) + (c.barrEq ? '' : ' / barr. ' + C.fmtLvl(x.B))
    ).slice().reverse().join('<br>');
  }

  function applyUpdate(c) {
    const L = outStrike.last;
    if (!L) return;
    const p = L.p;
    c.K = C.toField(p.K);
    if (!c.barrEq) c.B = C.toField(p.B);
    if (p.fx > 0) c.fx = C.toField(p.fx, 6);
    c.cal = Object.assign({}, c.cal, { offset: p.offset, base: p.base });
    if (c.openEnd || !c.hist.length) c.hist.push({ t: Date.now(), K: p.K, B: p.B, mode: L.mode });
    U = {};
    save();
    render();
  }

  /* ================= Eventi ================= */
  function setPath(key, val) {
    const parts = key.split('.');
    let o;
    if (parts[0] === 'etf') o = S.etf;
    else if (parts[0] === 'c') o = cert();
    else if (parts[0] === 'u') o = U;
    if (!o) return;
    for (let i = 1; i < parts.length - 1; i++) o = o[parts[i]];
    o[parts[parts.length - 1]] = val;
  }

  const CAL_KEYS = ['c.K', 'c.B', 'c.mult', 'c.fx', 'c.fut', 'c.spot', 'c.bid', 'c.ask'];
  view.addEventListener('input', ev => {
    const el = ev.target;
    const k = el.dataset && el.dataset.k;
    if (!k) return;
    setPath(k, el.value);
    if (k.startsWith('u.')) { outputs(); return; }
    const c = cert();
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
        else if (a[1] === 'addlv') c.lv.push({ type: 'TP', v: '' });
        else if (a[1] === 'dellv') c.lv.splice(+a[2], 1);
        if (['dir', 'beq', 'uf'].includes(a[1])) recal(c);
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
      case 'menu':
        if (a[1] === 'open' && c) { $('menu-title').textContent = c.name; $('menu').hidden = false; }
        else $('menu').hidden = true;
        return;
      case 'u':
        if (a[1] === 'apply' && c) applyUpdate(c);
        return;
      default: return;
    }
    save();
    render();
  });

  $('menu').addEventListener('click', ev => { if (ev.target.id === 'menu') $('menu').hidden = true; });

  if (S.active && !cert()) S.active = S.certs.length ? S.certs[0].id : null;
  render();
})();
