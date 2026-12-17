  import { $, E, compute, fmtDate, html, join, mLong, onAction, ordinal, uname } from './core.js';
  import { exact, money, settings, signed, state } from './state.js';
  import { newScenario, persistLocal, updatePlan } from './storage.js';
  import { render } from './overview.js';
  import { hideTip } from './charts.js';
  import { openEdit } from './focus.js';
  import { openDialog } from './dialog.js';
  import { toast } from './actions.js';
  import { drawResult } from './charts-mtql.js';
  import { chartTip } from './dashboards.js';
  /* ---------- what if: try a change and see what it does, before making it (engine.js: whatIfItems) ---------- */
  const WI = { income: 0, costs: 0, monthly: 0, drop: [] };
  let wiRes = null;   // the chart's numbers, for its tooltip
  const wiActive = () => WI.income || WI.costs || WI.monthly || WI.drop.length;
  export function renderWhatIf(c) {
    const body = $('#whatIfBody');
    if (!body || !c) return;
    if (!body.dataset.ready) {
      const range = (id, label, min, max, step, unit) => html`<label class="field wi-range" for="${id}"><span>${label} <output id="${id}Out" for="${id}"></output></span><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="0" data-unit="${unit}"></label>`;
      body.innerHTML = html`<div class="wi-controls">
          ${range('wiIncome', 'Income', -30, 30, 1, '%')}
          ${range('wiCosts', 'Regular costs', -30, 30, 1, '%')}
          ${range('wiMonthly', 'Each month, more or less', -1000, 1000, 25, 'eur')}
          <label class="field" for="wiDrop"><span>Leave out</span><select id="wiDrop"></select></label>
          <div class="wi-drops" id="wiDrops"></div>
          <div class="ag-actions"><button type="button" class="btn small ghost" data-action="wi-reset">Reset</button><button type="button" class="btn small primary" data-action="wi-save">Save as a scenario</button></div>
        </div>
        <div class="wi-result"><div id="wiSummary" aria-live="polite" translate="no"></div><div class="db-body" id="wiChart"></div><div class="db-legend" id="wiLegend"></div></div>`;
      body.dataset.ready = '1';
    }
    // the items you could leave out
    const sel = $('#wiDrop'), items = state.items.filter(it => it.active !== false && ['income', 'expense', 'loan', 'debt', 'once', 'saving', 'goal'].includes(it.kind) && !WI.drop.includes(it.id));
    sel.innerHTML = html`<option value="">${MTI18n.t('An item…')}</option>${items.map(it => html`<option value="${it.id}">${it.name || 'Untitled'}</option>`)}`;
    $('#wiDrops').innerHTML = join(WI.drop.map(id => { const it = state.items.find(x => x.id === id); return it ? html`<span class="sort-chip"><button type="button" disabled>${uname(it.name, 'Untitled')}</button><button type="button" class="sc-x" data-action="wi-undrop" data-id="${id}" aria-label="Put ${it.name || ''} back">×</button></span>` : ''; }));
    [['wiIncome', WI.income], ['wiCosts', WI.costs], ['wiMonthly', WI.monthly]].forEach(([id, v]) => { const el = $('#' + id); el.value = v; $('#' + id + 'Out').textContent = el.dataset.unit === '%' ? (v > 0 ? '+' : '') + v + '%' : (v > 0 ? '+' : v < 0 ? '−' : '') + money(Math.abs(v)); });
    // the plan with the changes, next to yours
    const c2 = compute(settings(), E.whatIfItems(state.items, WI));
    const end = c.total[c.H - 1], end2 = c2.total[c2.H - 1], diff = end2 - end;
    const v = E.verdict(c2);
    $('#wiSummary').innerHTML = !wiActive() ? html`<p class="muted">${MTI18n.t('Move a slider or leave out an item: the result shows here, next to your plan.')}</p>`
      : html`<p><b>${MTI18n.t('End of the plan')}:</b> ${money(end2)} <span class="${diff < -0.5 ? 'neg' : 'pos'}">(${signed(diff)})</span></p>
         <p><b>${MTI18n.t('Lowest point')}:</b> ${money(c2.total[c2.lo])} ${MTI18n.t('in')} ${mLong(c2.S + c2.lo)} <span class="muted">(${MTI18n.t('your plan: {}').replace('{}', money(c.total[c.lo]))})</span></p>
         <p class="wi-verdict ${v.tone}">${MTI18n.t(v.tone === 'good' ? 'Still on track.' : v.tone === 'warn' ? 'Then: watch out.' : 'Then: not on track.')} ${v.tone === 'good' ? '' : MTI18n.t(v.key === 'negative' ? 'Below zero in {}.' : v.key === 'overdrawn' ? 'Current account below zero in {}.' : 'Below your buffer in {}.').replace('{}', mLong(c2.S + v.i))}</p>`;
    const chart = $('#wiChart'), res = { type: 'series', by: 'month', buckets: c.months.map(mi => ({ t: 'month', v: mi })), lines: [{ label: MTI18n.t('Your plan'), unit: 'money', values: c.total }].concat(wiActive() ? [{ label: MTI18n.t('What if'), unit: 'money', values: c2.total }] : []) };
    const out = drawResult(res, 'line', Math.max(260, chart.clientWidth || 600), 200, new Set());
    chart.innerHTML = out.html;
    wiRes = res;
    chart.dataset.wid = 'whatif';
    $('#wiLegend').innerHTML = out.legend.length > 1 ? join(out.legend.map(x => html`<span class="key"><i class="sw" style="background:${x.color}"></i><span>${x.label}</span></span>`)) : '';
  }
  // the scenario's name says what changed
  function whatIfName() {
    const parts = [];
    if (WI.income) parts.push(MTI18n.t('income') + ' ' + (WI.income > 0 ? '+' : '') + WI.income + '%');
    if (WI.costs) parts.push(MTI18n.t('costs') + ' ' + (WI.costs > 0 ? '+' : '') + WI.costs + '%');
    if (WI.monthly) parts.push((WI.monthly > 0 ? '+' : '−') + money(Math.abs(WI.monthly)) + ' ' + MTI18n.t('a month'));
    WI.drop.forEach(id => { const it = state.items.find(x => x.id === id); if (it) parts.push(MTI18n.t('without') + ' ' + it.name); });
    return (MTI18n.t('What if') + ': ' + parts.join(', ')).slice(0, 60);
  }
  $('#whatIfBody').addEventListener('input', ev => {
    const t = ev.target, key = { wiIncome: 'income', wiCosts: 'costs', wiMonthly: 'monthly' }[t.id];
    if (!key) return;
    WI[key] = +t.value;
    renderWhatIf(state.c);
  });
  $('#whatIfBody').addEventListener('change', ev => {
    if (ev.target.id !== 'wiDrop' || !ev.target.value) return;
    WI.drop.push(ev.target.value);
    renderWhatIf(state.c);
  });
  onAction('wi-undrop', b => { WI.drop = WI.drop.filter(id => id !== b.dataset.id); renderWhatIf(state.c); });
  onAction('wi-reset', () => { Object.assign(WI, { income: 0, costs: 0, monthly: 0, drop: [] }); renderWhatIf(state.c); });
  onAction('wi-save', () => {
      if (!wiActive()) { toast(MTI18n.t('Change something first.')); return; }
      const changes = Object.assign({}, WI, { drop: WI.drop.slice() }), name = whatIfName();
      state.nextLabel = `Made the scenario “${name}”`;
      newScenario(name);   // a copy of the plan you have open, and opens it
      updatePlan({ items: E.whatIfItems(state.items, changes) });
      Object.assign(WI, { income: 0, costs: 0, monthly: 0, drop: [] });
      persistLocal();
      render();
      toast(MTI18n.t('Saved as a scenario: you are in it now.'));
  });

  /* ---------- regular payments in your bank imports, to add to the plan (engine.js: recurringPayments) ---------- */
  export function renderRecurring() {
    const box = $('#recurBox');
    if (!box) return;
    const all = state.items.concat(state.mainStash ? state.mainStash.items : []);
    const found = state.txns.length ? E.recurringPayments(state.txns, state.rules, all, state.recurIgnore) : [];
    // a plan that is still empty (you started from a bank statement): say what the import can and can't do
    const st = settings(), starting = !!state.txns.length && !state.items.some(i => !i.example) && !st.openingCurrent && !st.openingSavings;
    const guide = starting ? html`<div class="start-guide" role="note"><b>Your plan is still empty.</b><ol><li>${found.length ? 'Add the regular payments below that you expect to keep paying or getting.' : 'No payments come back every month in this file yet: a statement of 3 months or more finds more.'}</li><li>Then fill in what a statement can’t show, in Income & costs: what you have today (Starting point), yearly bills, loans and the goals you save for.</li></ol><button type="button" class="btn small primary" data-action="tab" data-tab="plan">Go to Income & costs</button></div>` : '';
    const changed = priceChangesNow();
    const prices = changed.length ? pricesHtml(changed) : '';
    box.hidden = !found.length && !guide && !prices;
    if (!found.length) { box.innerHTML = guide ? html`<div class="card-head"><div><h2>Start your plan</h2></div></div>${guide}${prices}` : prices; return; }
    box.innerHTML = html`${guide}${prices}<div class="card-head"><div><h2>Regular payments in your bank</h2><p class="sub">These come back every month for about the same amount, and aren’t in your plan yet. Add them, so the plan knows about them.</p></div></div>
      <ul class="recur-list">${found.slice(0, 12).map(f => html`<li class="recur" data-key="${f.key}"><span class="recur-main"><b>${uname(f.name)}</b><small>${f.dir === 'in' ? MTI18n.t('Money in') : MTI18n.t('Money out')} · ${MTI18n.t('about the {}').replace('{}', ordinal(f.day))} · ${MTI18n.t('{} months in a row').replace('{}', f.months)}${f.category ? ' · ' + f.category : ''}</small></span><span class="recur-amt ${f.dir === 'in' ? 'pos' : ''}">${money(f.amount)}</span><span class="ag-actions"><button type="button" class="btn small" data-action="rec-add" data-key="${f.key}">Add to plan</button><button type="button" class="btn small ghost" data-action="rec-ignore" data-key="${f.key}">Not regular</button></span></li>`)}</ul>`;
  }
  const recurOf = b => {
    const all = state.items.concat(state.mainStash ? state.mainStash.items : []);
    return E.recurringPayments(state.txns, state.rules, all, state.recurIgnore).find(x => x.key === b.dataset.key);
  };
  onAction('rec-ignore', b => {
    const f = recurOf(b);
    if (!f) return;
    updatePlan({ recurIgnore: state.recurIgnore.concat(f.key) });
    state.nextLabel = `Said “${f.name}” isn’t a regular payment`;
    persistLocal(); renderRecurring();
  });
  // a monthly payment in the plan the bank shows at another amount (engine.js: priceChanges)
  // the list of prices that changed, with Update the plan and Keep (on Bank and on Bills)
  export const pricesHtml = changed => html`<div class="card-head"><div><h2>Prices that changed</h2><p class="sub">Your bank paid a different amount than your plan has, twice in a row. Update the plan, so it counts with what you really pay or get.</p></div></div>
      <ul class="recur-list price-list">${changed.slice(0, 8).map(p => html`<li class="recur price" data-id="${p.id}"><span class="recur-main"><b>${uname(p.name)}</b><small>${MTI18n.t('In your plan: {} · last paid on {}').replace('{}', exact(p.from)).replace('{}', fmtDate(p.date))}</small></span><span class="recur-amt ${p.to > p.from === (p.dir === 'in') ? 'pos' : 'neg'}"><span class="price-was">${exact(p.from)}</span> <span class="price-arrow" aria-hidden="true">\u2192</span> ${exact(p.to)}</span><span class="ag-actions"><button type="button" class="btn small primary" data-action="price-update" data-id="${p.id}">Update the plan</button><button type="button" class="btn small ghost" data-action="price-keep" data-id="${p.id}">Keep</button></span></li>`)}</ul>`;
  export const priceChangesNow = () => state.txns.length && state.c ? E.priceChanges(state.txns, state.items, state.c.S, state.recurIgnore) : [];
  const priceOf = b => priceChangesNow().find(p => p.id === b.dataset.id);
  onAction('price-update', b => {
    const p = priceOf(b), it = p && state.items.find(x => x.id === p.id);
    if (!it) return;
    // amounts per year: which year to change is yours to say
    if (E.yearAmountsOf(it).length) { openEdit(it.id); toast(MTI18n.t('Change the amount of this year to {}.').replace('{}', exact(p.to))); return; }
    // the amount you enter is today's, and the yearly increase grows it: work back from the price in that month
    const ratio = E.amountAt(it, p.m, state.c.S) / +it.amount || 1;
    const amount = Math.round(p.to / ratio * 100) / 100;
    state.nextLabel = `Changed “${it.name}” to ${exact(p.to)}, as your bank paid`;
    updatePlan({ items: state.items.map(x => x.id === it.id ? Object.assign({}, x, { amount }) : x) });
    persistLocal(); render();
    toast(MTI18n.t('Updated: your plan counts with {} now.').replace('{}', exact(p.to)));
  });
  onAction('price-keep', b => {
    const p = priceOf(b);
    if (!p) return;
    updatePlan({ recurIgnore: state.recurIgnore.concat('price:' + p.id + ':' + p.to.toFixed(2)) });
    state.nextLabel = `Kept “${p.name}” at ${exact(p.from)} in the plan`;
    persistLocal(); render();
  });
  onAction('rec-add', b => {
    const f = recurOf(b);
    if (!f) return;
    openDialog(f.dir === 'in' ? 'income' : 'expense', { name: f.name, amount: f.amount, day: f.day, category: f.category && f.category !== 'Income' ? f.category : '' });
  });
  // the tooltip under the mouse, like on Dashboards (bug found 2026-11-06: the chart showed nothing when hovered)
  {
    const box = $('#whatIfBody');
    if (box) {
      box.addEventListener('pointermove', ev => { if (wiRes) chartTip(ev, box, wiRes, new Set()); });
      box.addEventListener('pointerleave', () => { hideTip(); const l = box.querySelector('.db-hover'); if (l) l.setAttribute('hidden', ''); });
    }
  }
