  import { $, $$, E, daysIn, fitText, fmtDate, html, mIdx, mKey, mLong, onAction, pad2, raw, sankeyLayout, todayIso } from './core.js';
  import { catIcon, money, pct, settings, signed, state } from './state.js';
  import { hideTip, showTip, tipRow } from './charts.js';
  import { editAttr } from './focus.js';
  import { pickBtnHtml } from './picker.js';
  import { chartColor } from './charts-mtql.js';
  /* ---------- Cash flow: where the money goes, for a month, quarter, year, the whole plan or your own dates ---------- */
  // The engine works out what each plan row moves between two dates (flowBetween) and the tree of the chart
  // (flowTree); ui.js places it (sankeyLayout). Here: the period, the numbers on top, the chart and the list under it.
  const CF_PERIODS = [['month', 'Month'], ['quarter', 'Quarter'], ['year', 'Year'], ['plan', 'Whole plan'], ['custom', 'Custom']];
  const CF_STEP = { month: 1, quarter: 3, year: 12 };
  function cfState() {
    if (!state.cf) state.cf = { per: 'month', anchor: '', from: '', to: '', view: 'category' };
    return state.cf;
  }
  const lastOf = mi => mKey(mi) + '-' + pad2(daysIn(mi));
  // the dates of the period that holds `anchor`
  function cfRange(cf, span) {
    const mi = mIdx(cf.anchor.slice(0, 7));
    if (cf.per === 'plan') return { from: span.from, to: span.to };
    if (cf.per === 'custom') return { from: cf.from || span.from, to: cf.to || span.to };
    if (cf.per === 'quarter') { const q = mi - (mi % 3); return { from: mKey(q) + '-01', to: lastOf(q + 2) }; }
    if (cf.per === 'year') { const y = mi - (mi % 12); return { from: mKey(y) + '-01', to: lastOf(y + 11) }; }
    return { from: mKey(mi) + '-01', to: lastOf(mi) };
  }
  function cfLabel(cf, r) {
    const mi = mIdx(r.from.slice(0, 7)), y = Math.floor(mi / 12);
    if (cf.per === 'month') return mLong(mi);
    if (cf.per === 'quarter') return 'Q' + (Math.floor((mi % 12) / 3) + 1) + ' ' + y;
    if (cf.per === 'year') return String(y);
    return fmtDate(r.from) + ' – ' + fmtDate(r.to);
  }
  // a node's name (the page translates the app's words; names you typed keep translate="no")
  const cfName = n => n.more ? n.more + ' more' : n.label;
  const cfColor = n => n.type === 'source' ? 'var(--good)' : n.type === 'balance' ? 'var(--warn)' : n.type === 'saved' || n.type === 'account' ? 'var(--good)' : n.type === 'in' ? 'var(--accent)' : n.more ? 'color-mix(in srgb, var(--ink) 40%, transparent)' : chartColor(n.color || 0);
  let cfLast = null;   // what was drawn last: { tree, layout, f }
  export function renderCashflow() {
    const host = $('#cfBody'); if (!host) return;
    const c = state.c; if (!c) return;
    const cf = cfState(), span = E.planSpan(c), today = todayIso();
    if (!cf.anchor) cf.anchor = today >= span.from && today <= span.to ? today : span.from;
    const r = cfRange(cf, span), f = E.flowBetween(c, r.from, r.to);
    const step = CF_STEP[cf.per];
    const prevOk = step && r.from > span.from, nextOk = step && r.to < span.to;
    const narrow = host.clientWidth < 640;
    $('#cfHead').innerHTML = html`
      <div class="cf-bar">
        <div class="seg cf-per" role="radiogroup" aria-label="Period">${CF_PERIODS.map(([k, t]) => html`<label><input type="radio" name="cfPer" value="${k}"${cf.per === k ? ' checked' : ''}><span>${t}</span></label>`)}</div>
        <div class="seg cf-view" role="radiogroup" aria-label="Group by">${[['category', 'By category'], ['type', 'By type'], ['spend', 'Fixed & flexible']].map(([k, t]) => html`<label><input type="radio" name="cfView" value="${k}"${cf.view === k ? ' checked' : ''}><span>${t}</span></label>`)}</div>
      </div>
      <div class="cf-when">
        ${step ? html`<button type="button" class="btn icon cf-step" data-action="cf-step" data-d="-1" aria-label="Previous"${prevOk ? '' : raw(' disabled')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 6l-6 6 6 6"/></svg></button>` : ''}
        ${cf.per === 'custom'
          ? html`<span class="cf-dates">${pickBtnHtml('cfFrom', 'cfFrom', r.from, 'date')}<span aria-hidden="true">–</span>${pickBtnHtml('cfTo', 'cfTo', r.to, 'date')}</span>`
          : html`<h3 class="cf-label"${cf.per === 'quarter' ? '' : raw(' translate="no"')}>${cfLabel(cf, r)}</h3>`}
        ${step ? html`<button type="button" class="btn icon cf-step" data-action="cf-step" data-d="1" aria-label="Next"${nextOk ? '' : raw(' disabled')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.5 6l6 6-6 6"/></svg></button>` : ''}
      </div>
      ${f.clipped && !f.empty && cf.per !== 'plan' ? html`<p class="cf-note">Your plan runs from ${fmtDate(span.from)} to ${fmtDate(span.to)}, so this shows ${fmtDate(f.from)} to ${fmtDate(f.to)}.</p>` : ''}`;
    if (f.empty) {
      cfLast = null;
      $('#cfKpis').innerHTML = '';
      host.innerHTML = html`<p class="empty cf-empty">${f.from > span.to || f.to < span.from ? html`This period is outside your plan, which runs from ${fmtDate(span.from)} to ${fmtDate(span.to)}.` : 'No money comes in or goes out in this period.'}</p>`;
      return;
    }
    const rate = f.inn > 0 ? f.net / f.inn : NaN;
    $('#cfKpis').innerHTML = html`
      <div class="kpi"><span class="kpi-label">Money in</span><span class="kpi-value amt">${money(f.inn)}</span></div>
      <div class="kpi"><span class="kpi-label">Money out</span><span class="kpi-value amt">${money(f.out)}</span><span class="kpi-sub">Costs, loans and spending</span></div>
      <div class="kpi"><span class="kpi-label">In minus out</span><span class="kpi-value amt ${f.net < -0.5 ? 'neg' : 'pos'}">${signed(f.net)}</span><span class="kpi-sub">${f.net < -0.5 ? 'Taken from your balance' : 'What you keep'}</span></div>
      <div class="kpi"><span class="kpi-label">Savings rate</span><span class="kpi-value ${rate < 0 ? 'neg' : ''}">${pct(rate)}</span><span class="kpi-sub">Of the money in</span></div>`;
    // fixed & flexible (0.41): each category's type, yours or the one the plan suggests
    const tree = E.flowTree(f, cf.view, cf.view === 'spend' ? { typeOf: E.spendTyper(state.items, settings().categories) } : null);
    // on a narrow screen the chart has three columns; what is in each group is in the list under it
    const shown = narrow ? { nodes: tree.nodes.filter(n => n.col < 3), links: tree.links } : tree;
    const W = Math.max(300, host.clientWidth), rows = Math.max(...[0, 1, 2, 3].map(k => shown.nodes.filter(n => n.col === k).length));
    const H = Math.max(narrow ? 300 : 340, Math.min(720, rows * (narrow ? 34 : 40)));
    const L = sankeyLayout(shown, W, H, narrow ? { labelW: Math.min(150, Math.round(W * 0.36)), gap: 6 } : null);
    cfLast = { tree, L, f };
    host.innerHTML = cfChart(L, tree.total) + cfList(tree);
    // an amount after its name: where the name really ends
    $$('#cfBody .cf-amt').forEach(t => { const nm = t.previousElementSibling; if (nm && nm.getComputedTextLength) t.setAttribute('x', (+nm.getAttribute('x') + nm.getComputedTextLength() + 6).toFixed(1)); });
  }
  function cfChart(L, total) {
    const share = v => total > 0 ? pct(v / total) : '';
    const grads = L.links.map((l, k) => {
      const a = L.nodes.find(n => n.id === l.s), b = L.nodes.find(n => n.id === l.t);
      return html`<linearGradient id="cfg${k}" gradientUnits="userSpaceOnUse" x1="${l.x0}" x2="${l.x1}" y1="0" y2="0"><stop offset="0" style="stop-color:${cfColor(a)}"/><stop offset="1" style="stop-color:${cfColor(b)}"/></linearGradient>`;
    });
    const bands = L.links.map((l, k) => html`<path class="cf-band" d="${l.path}" fill="url(#cfg${k})" data-s="${l.s}" data-t="${l.t}" data-v="${l.value}"/>`);
    const nodes = L.nodes.map(n => {
      const name = n.user ? cfName(n) : MTI18n.t(cfName(n)), icon = n.category ? catIcon(n.category) : '', amt = money(n.value);
      // the name gets the room there is; on one line the amount goes after it when both fit
      const iconW = icon ? 20 : 0, withAmt = n.lines === 1 && fitText(name, n.room - iconW - amt.length * 6.6 - 6) === name;
      const shownName = n.lines ? fitText(name, n.room - iconW - (withAmt ? amt.length * 6.6 + 6 : 0)) : '';
      const lines = shownName ? n.lines : 0;
      // amounts are <text> of their own, so Hide amounts can blur them (a filter doesn't work on part of a text)
      const lab = lines === 0 ? '' : html`<text class="cf-lab" x="${n.lx}" y="${lines === 2 ? n.ly - 3 : n.ly + 4}">${icon ? html`<tspan class="cf-ico">${icon} </tspan>` : ''}<tspan class="cf-name">${shownName}</tspan></text>${withAmt ? html`<text class="cf-amt amt" x="${n.lx + iconW + shownName.length * 6.8 + 6}" y="${n.ly + 4}">${amt}</text>` : ''}${lines === 2 ? html`<text class="cf-sub amt" x="${n.lx}" y="${n.ly + 12}">${amt}${n.type !== 'in' ? ' (' + share(n.value) + ')' : ''}</text>` : ''}`;
      return html`<g class="cf-node" data-id="${n.id}" translate="no"${n.item ? editAttr(n.item) : raw(' tabindex="0"')} role="img" aria-label="${name}: ${money(n.value)}"><rect x="${n.x}" y="${n.y}" width="${n.w}" height="${Math.max(1, n.h)}" rx="3" fill="${cfColor(n)}"/>${lab}</g>`;
    });
    return html`<div class="cf-chart"><svg class="cf-svg" viewBox="0 0 ${L.W} ${L.H + 14}" width="${L.W}" height="${L.H + 14}" role="group" aria-label="Where the money goes"><defs>${grads}</defs><g class="cf-bands">${bands}</g><g class="cf-nodes">${nodes}</g></svg></div>`;
  }
  // the same numbers as a list: every group with what is in it (on a phone this is where the details are)
  function cfList(tree) {
    const total = tree.total, share = v => total > 0 ? pct(v / total) : '';
    const kidsOf = id => tree.nodes.filter(n => n.parent === id);
    const line = (n, cls) => html`<li class="${cls}"><span class="cf-dot" style="background:${cfColor(n)}"></span><span class="cf-ln"${n.item ? editAttr(n.item) : ''}>${n.category && catIcon(n.category) ? html`<span class="cf-ico" aria-hidden="true">${catIcon(n.category)}</span> ` : ''}<span${n.user ? raw(' translate="no"') : ''}>${cfName(n)}</span></span><span class="cf-lv amt">${money(n.value)}</span><span class="cf-lp">${share(n.value)}</span></li>`;
    const ins = tree.nodes.filter(n => n.col === 0), outs = tree.nodes.filter(n => n.col === 2);
    const block = (title, list) => html`<section class="cf-sec"><h4>${title}</h4><ul class="cf-ul">${list.map(n => html`${line(n, 'cf-g')}${kidsOf(n.id).map(k => line(k, 'cf-k'))}`)}</ul></section>`;
    return html`<div class="cf-list">${block('Where it comes from', ins)}${block('Where it goes', outs)}</div>`;
  }
  // hovering or focusing a node lights its bands and the nodes they reach; the tip says how much
  function cfLight(id) {
    const svg = $('#cfBody .cf-svg'); if (!svg || !cfLast) return;
    if (!id) { svg.classList.remove('lit'); $$('#cfBody .on').forEach(e => e.classList.remove('on')); return; }
    const ids = new Set([id]), L = cfLast.L;
    // up to the start and down to the end
    let grow = true;
    const up = new Set([id]), down = new Set([id]);
    while (grow) { grow = false; L.links.forEach(l => { if (down.has(l.s) && !down.has(l.t)) { down.add(l.t); grow = true; } if (up.has(l.t) && !up.has(l.s)) { up.add(l.s); grow = true; } }); }
    up.forEach(x => ids.add(x)); down.forEach(x => ids.add(x));
    svg.classList.add('lit');
    $$('#cfBody .cf-node').forEach(g => g.classList.toggle('on', ids.has(g.dataset.id)));
    $$('#cfBody .cf-band').forEach(p => p.classList.toggle('on', (down.has(p.dataset.s) && down.has(p.dataset.t)) || (up.has(p.dataset.s) && up.has(p.dataset.t))));
  }
  function cfTip(id, x, y) {
    if (!cfLast) return;
    const n = cfLast.L.nodes.find(k => k.id === id); if (!n) return;
    const total = cfLast.tree.total;
    showTip(html`<div class="th"${n.user ? raw(' translate="no"') : ''}>${cfName(n)}</div>${tipRow(cfColor(n), money(n.value), total > 0 && n.type !== 'in' ? pct(n.value / total) + ' of the money in' : '')}${n.item ? html`<div class="tr tip-hint">Double-click to edit</div>` : ''}`, x, y);
  }
  const cfBody = $('#cfBody');
  if (cfBody) {
    // a new width draws the chart again (once per frame)
    let cfW = 0, cfQueued = false;
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => {
      if (cfQueued) return;
      cfQueued = true;
      requestAnimationFrame(() => { cfQueued = false; const w = cfBody.clientWidth; if (w && w !== cfW && state.tab === 'flow') { cfW = w; renderCashflow(); } });
    }).observe(cfBody);
    // a node, or a band (it stands for what it flows into)
    const target = ev => { const g = ev.target.closest('.cf-node'); if (g) return g.dataset.id; const p = ev.target.closest('.cf-band'); return p ? p.dataset.t : ''; };
    cfBody.addEventListener('pointerover', ev => { const id = target(ev); if (id) { cfLight(id); cfTip(id, ev.clientX, ev.clientY); } });
    cfBody.addEventListener('pointermove', ev => { const id = target(ev); if (id) cfTip(id, ev.clientX, ev.clientY); });
    cfBody.addEventListener('pointerout', ev => { const r = ev.relatedTarget; if (target(ev) && !(r && r.closest && r.closest('.cf-node, .cf-band'))) { cfLight(null); hideTip(); } });
    cfBody.addEventListener('focusin', ev => { const g = ev.target.closest('.cf-node'); if (g) { cfLight(g.dataset.id); const b = g.getBoundingClientRect(); cfTip(g.dataset.id, b.right, b.top); } });
    cfBody.addEventListener('focusout', () => { cfLight(null); hideTip(); });
  }
  const cfHead = $('#cfHead');
  if (cfHead) cfHead.addEventListener('change', ev => {
    const t = ev.target, cf = cfState();
    if (t.name === 'cfPer') {
      if (t.value === 'custom' && !cf.from) { const r = cfRange(cf, E.planSpan(state.c)); cf.from = r.from; cf.to = r.to; }
      cf.per = t.value;
    } else if (t.name === 'cfView') cf.view = t.value;
    else if (t.id === 'cfFrom' || t.id === 'cfTo') {
      if (!/^\d{4}-\d\d-\d\d$/.test(t.value)) return;
      if (t.id === 'cfFrom') cf.from = t.value; else cf.to = t.value;
      if (cf.from > cf.to) { const x = cf.from; cf.from = cf.to; cf.to = x; }
    } else return;
    renderCashflow();
  });
  onAction('cf-step', b => {
    const cf = cfState(), mi = mIdx(cf.anchor.slice(0, 7)) + (+b.dataset.d) * CF_STEP[cf.per];
    cf.anchor = mKey(mi) + '-01';
    renderCashflow();
    const again = $(`#cfHead [data-action="cf-step"][data-d="${b.dataset.d}"]`); if (again && !again.disabled) again.focus();
  });
