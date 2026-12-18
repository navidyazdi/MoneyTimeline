  import { $, DATE_RE, E, SHORT_M, addDays, dShort, dayOf, daysIn, fmtDate, fmtStamp, howOften, html, idxOr, isoOf, join, mIdx, mLong, mMid, mShort, num, okMonth, onAction, onceIsPast, ordinal, pad2, payMonthsOf, raw, todayIso, uname, yearAmountsOf } from './core.js';
  import { ASSET_TYPES, CURRENCIES, IMP_SVG, KINDS, KIND_ORDER } from './info.js';
  import { helpBtn } from './help-texts.js';
  import { catIcon, catLabel, exact, fmtInputNum, money, pa, potName, settings, signed, state } from './state.js';
  import { lastAction, persistLocal, planName, saveSettings, updatePlan } from './storage.js';
  import { render, sumOf } from './overview.js';
  import { accounts, acctName, acctValue, goalsReal, multiAccounts, renderAccountsBox } from './accounts.js';
  import { applyListSearch, searchBox, searchText } from './listsearch.js';
  import { allCategories } from './bank.js';
  import { setPick } from './picker.js';
  import { ask } from './actions.js';
  import { renderPurchases } from './purchases.js';
  import { applyPrefs, prefs, savePrefs } from './prefs.js';
  import { MENU, closeMenu, openMenu } from './shell.js';
  /* ---------- settings ---------- */
  export function renderSettings(st) {
    const setv = (id, v) => { const el = $('#' + id); if (document.activeElement !== el) el.value = v; };
    setPick($('#s-start'), st.startMonth + '-' + pad2(st.startDay));
    setv('s-horizon', String(st.horizon));
    setv('s-nodayout', st.noDayOut);
    setv('s-current', fmtInputNum(st.openingCurrent, 2));
    setv('s-savings', fmtInputNum(st.openingSavings, 2));
    setv('s-buffer', fmtInputNum(st.buffer, 2));
    const cs = $('#s-currency');
    if (!CURRENCIES.includes(st.currency) && !cs.querySelector(`option[value="${st.currency}"]`)) cs.insertAdjacentHTML('beforeend', html`<option value="${st.currency}">${st.currency}</option>`);
    setv('s-currency', st.currency);
    setv('s-locale', st.locale);
    $('#prefsSummary').textContent = `${st.currency} \u00b7 ${fmtInputNum(1234.56, 2)}`;
    // on a phone the card folds into one row that says what is in it
    const when = $('#s-start .pv');
    $('#startSum').textContent = [when ? when.textContent : '', 'Current account ' + money(st.openingCurrent), 'Savings ' + money(st.openingSavings), st.accounts ? st.accounts.length + ' accounts' : '', st.buffer ? 'Safety buffer ' + money(st.buffer) : ''].filter(Boolean).join(' \u00b7 ');
    renderAccountsBox(st);
  }
  onAction('start-fold', btn => {
    const open = !$('#startCard').classList.contains('open');
    $('#startCard').classList.toggle('open', open);
    btn.setAttribute('aria-expanded', String(open));
  });
  let settingsInputTimer = null;
  export function readSettingsSoon() { clearTimeout(settingsInputTimer); settingsInputTimer = setTimeout(readSettingsInputs, 600); }
  export function readSettingsNow() { clearTimeout(settingsInputTimer); readSettingsInputs(); }
  function readSettingsInputs() {
    const start = $('#s-start').value.trim();
    const patch = {
      horizon: +$('#s-horizon').value,
      noDayOut: $('#s-nodayout').value === 'last' ? 'last' : 'first',
      openingCurrent: pa($('#s-current').value),
      openingSavings: pa($('#s-savings').value),
      buffer: Math.max(0, pa($('#s-buffer').value)),
      currency: $('#s-currency').value,
      locale: $('#s-locale').value,
    };
    if (DATE_RE.test(start)) { patch.startMonth = start.slice(0, 7); patch.startDay = +start.slice(8, 10); } else if (okMonth(start)) { patch.startMonth = start; patch.startDay = 1; }
    const cur = settings();
    if (Object.keys(patch).some(k => cur[k] !== patch[k])) saveSettings(patch);
  }
  /* ---------- editor: tables, totals, sorting ---------- */
  function periodText(it) {
    const from = okMonth(it.start) ? mShort(mIdx(it.start)) : '—';
    const to = okMonth(it.end) ? mShort(mIdx(it.end)) : 'ongoing';
    return `${from} → ${to}`;
  }
  function dateText(month, day) {
    if (!okMonth(month)) return '—';
    return dShort(mIdx(month), day);
  }
  const MODE_LABEL = { balance: 'fixed payment', linear: 'linear', interest: 'interest only', until: 'fixed until a month' };
  // where a one-time item is paid from or into; with several accounts, the account's name
  const acctLabel = a => a && a.startsWith('pot:') ? potName(a.slice(4)) + ' (pot)' : multiAccounts() ? acctName(acctValue(a, null)) : !a || a === 'current' || acctValue(a, null) !== 'savings' ? 'Current account' : 'Savings';
  // with several accounts: which one a regular item uses, when it isn't the main one (a transfer: from → to)
  function acctTag(it) {
    if (!multiAccounts() || !['income', 'expense', 'loan', 'debt', 'saving', 'goal'].includes(it.kind)) return '';
    const all = accounts(), main = id => (all.find(a => a.id === id) || {}).main;
    if (it.kind === 'saving') return html`<span class="tag" translate="no">${acctName(acctValue(it.account, null))} → ${acctName(acctValue(it.toAccount || 'savings', null))}</span>`;
    const id = acctValue(it.account, 'current');
    return main(id) ? '' : html`<span class="tag" translate="no">${acctName(id)}</span>`;
  }
  function editorSpec(kind, c) {
    const info = it => c.info[it.id] || {};
    const real = kind === 'goal' ? goalsReal(c) : {};
    const realOr = it => real[it.id] || info(it);
    const haveOf = it => real[it.id] ? real[it.id].amount : num(it.have);
    const name = { label: kind === 'debt' ? 'Who or what' : 'Name', key: 'name', get: it => String(it.name || '').toLowerCase(), cell: it => html`<td class="nm"><button type="button" class="imp-btn${it.important ? ' on' : ''}" data-action="important" data-id="${it.id}" aria-pressed="${it.important ? 'true' : 'false'}" aria-label="${it.important ? 'Important, click to remove the mark from' : 'Mark as important:'} ${it.name}" title="${it.important ? 'Important (click to remove)' : 'Mark as important'}">${IMP_SVG}</button><span class="${it.important ? 'is-imp' : ''}">${uname(it.name, 'Untitled')}</span>${it.pot ? raw('<span class="tag">Budget pot</span>') : ''}${E.isPurchase(it) ? raw('<span class="tag">Purchase</span>') : ''}${acctTag(it)}${it.example ? raw('<span class="tag">Example</span>') : ''}</td>` };
    const active = { label: 'In plan', help: 'inplan', key: 'active', get: it => it.active === false ? 0 : 1, cell: it => html`<td class="ctl"><input type="checkbox" class="switch" data-action="toggle" data-id="${it.id}" ${it.active === false ? '' : 'checked'} aria-label="Include ${it.name} in the plan"></td>` };
    // the weekend rule only in the tooltip: the table says "Every 1st" (Navid, 0.25.1)
    const dayNote = it => dayOf(it) ? html`<span class="note">on the ${ordinal(dayOf(it))}</span>` : '';   // loans: under Monthly
    const weekendTip = it => it.weekend === 'before' ? 'Earlier when it falls on a weekend' : it.weekend === 'after' ? 'Later when it falls on a weekend' : '';
    const growthNote = it => num(it.growth) ? html`<span class="note">${num(it.growth) > 0 ? '+' : ''}${fmtInputNum(num(it.growth), 2)}% a year, each ${SHORT_M.format(new Date(2000, (Math.round(num(it.growthMonth)) || 1) - 1, 15))}</span>` : '';
    const monthsText = it => { const ms = payMonthsOf(it); return ms.map(m => SHORT_M.format(new Date(2000, m - 1, 15))).join(', '); };
    const every = { label: 'How often', key: 'every', get: it => payMonthsOf(it).length ? 12 / payMonthsOf(it).length : +it.every || 1, cell: it => { const h = howOften({ every: it.every, day: dayOf(it), months: payMonthsOf(it).map(m => SHORT_M.format(new Date(2000, m - 1, 15))) }), tip = weekendTip(it); return html`<td class="nowrap"${tip ? html` title="${tip}"` : ''}>${h.main}${h.note ? html`<span class="note">${h.note}</span>` : ''}</td>`; } };
    const yearsNote = it => { const ys = yearAmountsOf(it); return ys.length ? html`<span class="note">known for ${ys.map(y => y.year).join(', ')}</span>` : ''; };
    const amount = { label: 'Amount', key: 'amount', num: true, get: it => num(it.amount), cell: it => html`<td class="num">${exact(num(it.amount))}${growthNote(it)}${yearsNote(it)}</td>` };
    const period = { label: 'Period', key: 'period', get: it => idxOr(it.start, 0), cell: it => html`<td class="nowrap">${periodText(it)}</td>` };
    const perNow = it => { const s = info(it); return s.perMonthAt ? s.perMonthAt(Math.max(c.S, s.s)) : num(it.amount) / (+it.every || 1); };
    // items without a day are spread over the month: show the daily average as well
    const perMonth = { label: 'Per month', key: 'perMonth', num: true, get: perNow, cell: it => html`<td class="num">${(+it.every || 1) > 1 || payMonthsOf(it).length ? '≈ ' : ''}${money(perNow(it))}${E.spreads(it) && perNow(it) > 0 ? html`<span class="note">≈ ${exact(perNow(it) * 12 / 365)} a day</span>` : ''}</td>` };
    switch (kind) {
      case 'income': case 'saving': return { cols: [name, amount, every, period, perMonth, active] };
      case 'expense': return { cols: [name, { label: 'Category', key: 'category', get: it => String(it.category || 'Other').toLowerCase(), cell: it => html`<td>${catLabel(it.category || 'Other')}</td>` }, amount, every, period, perMonth, active] };
      case 'loan': return {
        cols: [name,
          { label: 'Monthly', key: 'payment', num: true, get: it => info(it).firstPay || 0, cell: it => { const s = info(it), x = num(it.extraMonthly); return html`<td class="num">${exact(s.firstPay || num(it.payment))}<span class="note">${MODE_LABEL[s.mode] || ''}${s.mode === 'linear' ? ', falls over time' : ''}</span>${x > 0 ? html`<span class="note">incl. ${money(x)} extra</span>` : ''}${dayNote(it)}</td>`; } },
          { label: 'First payment', key: 'first', get: it => idxOr(it.start, 0), cell: it => html`<td class="nowrap">${okMonth(it.start) ? mShort(mIdx(it.start)) : '\u2014'}</td>` },
          { label: 'Still to pay', key: 'stillToPay', num: true, get: it => info(it).startBal || 0, cell: it => { const s = info(it); return html`<td class="num">${s.mode !== 'until' ? money(s.startBal || 0) : html`${money(s.startBal || 0)}<span class="note">payments left</span>`}${it.excludeDebt ? raw('<span class="note">not in debt totals</span>') : ''}</td>`; } },
          { label: 'Interest', key: 'rate', num: true, get: it => it.mode !== 'until' ? num(it.rate) : -1, cell: it => html`<td class="num">${it.mode !== 'until' ? fmtInputNum(num(it.rate), 3) + '%' : '\u2014'}</td>` },
          { label: 'Paid off', key: 'payoff', get: it => { const s = info(it); return s.endMi == null ? Infinity : s.endMi; }, cell: it => {
              const s = info(it);
              const off = [s.never ? (s.mode === 'interest' ? raw('<span class="note">Interest only, no end date</span>') : raw('<span class="note warn">Payment doesn\u2019t cover the interest</span>')) : s.endMi != null ? mMid(s.endMi) : '\u2014'];
              if (!s.never && s.mode !== 'until' && s.totalInterest > 0.5) off.push(html`<span class="note">${money(s.totalInterest)} interest to go</span>`);
              if (!s.never && s.endMi != null && (s.baseNever || (s.baseEnd != null && s.baseEnd > s.endMi))) {
                const sooner = s.baseNever ? null : s.baseEnd - s.endMi;
                off.push(html`<span class="note" style="color:var(--good-ink)">${sooner ? sooner + ' months sooner' : 'Paid off'} with extras, ${money(Math.max(0, (s.baseNever ? 0 : s.baseInterest) - s.totalInterest))} less interest</span>`);
              }
              return html`<td class="nowrap">${off}</td>`;
            } },
          active] };
      case 'debt': return {
        cols: [name, amount,
          { label: 'Pay back', key: 'when', get: it => it.plan === 'custom' && Array.isArray(it.payments) && it.payments.length ? idxOr(it.payments[0].month, Infinity) * 32 + dayOf(it.payments[0]) : okMonth(it.month) && it.plan !== 'later' ? idxOr(it.month, Infinity) * 32 + dayOf(it) : Infinity, cell: it => {
              let plan = 'Not decided yet';
              if (it.plan === 'custom' && Array.isArray(it.payments) && it.payments.length) plan = `${it.payments.length} ${it.payments.length === 1 ? 'payment' : 'payments'} from ${dateText(it.payments[0].month, dayOf(it.payments[0]))}`;
              if (it.plan === 'lump' && okMonth(it.month)) plan = `In one go, ${dateText(it.month, dayOf(it))}`;
              if (it.plan === 'split' && okMonth(it.month)) plan = `${Math.max(1, Math.round(num(it.parts)))} monthly parts from ${dateText(it.month, dayOf(it))}`;
              return html`<td>${plan}</td>`;
            } },
          { label: 'Fully paid in', help: 'paidoff', key: 'doneBy', get: it => { const s = info(it); return s.open ? Infinity : s.endMi == null ? -1 : s.endMi; }, cell: it => { const s = info(it); return html`<td class="nowrap">${s.open ? raw('<span class="note warn">No date yet</span>') : s.endMi != null ? mMid(s.endMi) : 'Before plan start'}</td>`; } },
          active] };
      case 'once': return {
        cols: [
          { label: 'Date', key: 'date', get: it => idxOr(it.month, 0) * 32 + dayOf(it), cell: it => html`<td class="nowrap">${dateText(it.month, dayOf(it))}</td>` },
          name,
          { label: 'Amount', key: 'amount', num: true, get: it => num(it.amount) * (it.dir === 'in' ? 1 : -1), cell: it => html`<td class="num"><span class="${it.dir === 'in' ? 'pos' : 'neg'}">${it.dir === 'in' ? '+' : '\u2212'}${exact(num(it.amount))}</span></td>` },
          { label: 'Category', key: 'category', get: it => it.dir === 'in' ? '' : String(it.category || 'Other').toLowerCase(), cell: it => html`<td>${it.dir === 'in' ? raw('<span class="muted">\u2014</span>') : catLabel(it.category || 'Other')}</td>` },
          { label: 'Account', key: 'account', get: it => acctLabel(it.account), cell: it => html`<td>${acctLabel(it.account)}</td>` },
          active] };
      case 'goal': return {
        cols: [name,
          { label: 'Target', key: 'target', num: true, get: it => num(it.target), cell: it => html`<td class="num">${money(num(it.target))}</td>` },
          { label: 'By', key: 'deadline', get: it => idxOr(it.deadline, 0), cell: it => html`<td class="nowrap">${okMonth(it.deadline) ? mMid(mIdx(it.deadline)) : '\u2014'}${it.spend ? raw('<span class="note">spent then</span>') : ''}</td>` },
          // a goal that follows an account: its share of the account's real balance (goalsReal), else what you typed
          { label: 'Saved so far', key: 'have', num: true, get: it => haveOf(it), cell: it => html`<td class="num">${money(haveOf(it))}${it.follow ? html`<span class="note"><span>Follows</span> <span translate="no">${acctName(acctValue(it.toAccount, 'savings'))}</span></span>` : ''}</td>` },
          { label: 'Per month', key: 'per', num: true, get: it => info(it).per || 0, cell: it => { const g = info(it); return html`<td class="num">${money(g.per || 0)}${num(it.monthly) > 0 ? raw('<span class="note">your amount</span>') : raw('<span class="note">needed</span>')}</td>`; } },
          { label: 'Status', key: 'status', get: it => { const g = realOr(it); return g.short > 0.5 ? 1 : 0; }, cell: it => { const g = realOr(it); return html`<td class="nowrap">${g.short > 0.5 ? html`<span class="note warn">${money(g.short)} short by the deadline</span>` : g.reachedMi != null ? `Reached ${mMid(g.reachedMi)}` : '\u2014'}</td>`; } },
          active] };
      case 'asset': return {
        cols: [name,
          { label: 'What it is', key: 'assetType', get: it => String(ASSET_TYPES[it.assetType] || 'Other').toLowerCase(), cell: it => html`<td>${ASSET_TYPES[it.assetType] || 'Other'}</td>` },
          { label: 'Worth', key: 'amount', num: true, get: it => num(it.amount), cell: it => html`<td class="num">${exact(num(it.amount))}${num(it.growth) ? html`<span class="note">${num(it.growth) > 0 ? '+' : '−'}${fmtInputNum(Math.abs(num(it.growth)), 2)}% a year</span>` : ''}</td>` },
          { label: 'At the end of the plan', key: 'endValue', num: true, get: it => info(it).valueAt ? info(it).valueAt(c.S + c.H - 1) : 0, cell: it => html`<td class="num">${money(info(it).valueAt ? info(it).valueAt(c.S + c.H - 1) : 0)}</td>` },
          { label: 'Period', key: 'period', get: it => idxOr(it.start, 0), cell: it => html`<td class="nowrap">${okMonth(it.start) || okMonth(it.end) ? (okMonth(it.start) ? mShort(mIdx(it.start)) : 'Now') + ' → ' + (okMonth(it.end) ? mShort(mIdx(it.end)) : 'kept') : 'Now'}</td>` },
          active] };
    }
    return { cols: [name, active] };
  }  function defaultSorter(kind) {
    if (kind === 'expense') return (a, b) => String(a.category || '').localeCompare(String(b.category || '')) || num(b.amount) - num(a.amount);
    if (kind === 'once') return (a, b) => (idxOr(a.month, 0) - idxOr(b.month, 0)) || (dayOf(a) - dayOf(b));
    if (kind === 'loan') return (a, b) => num(b.payment) - num(a.payment);
    if (kind === 'goal') return (a, b) => idxOr(a.deadline, 0) - idxOr(b.deadline, 0);
    return (a, b) => num(b.amount) - num(a.amount);
  }
  // sort keys beyond the visible columns
  const IMPORTANT_COL = { label: 'Important first', key: 'important', get: it => it.important ? 0 : 1 };
  function sortItems(kind, items, cols) {
    const base = defaultSorter(kind);
    const keys = cols.concat([IMPORTANT_COL]);
    const levels = (state.sort[kind] || []).map(l => ({ col: keys.find(x => x.key === l.key), dir: l.dir === 'desc' ? -1 : 1 })).filter(l => l.col);
    if (!levels.length) return items.sort(base);
    return items.sort((a, b) => {
      for (const L of levels) {
        const x = L.col.get(a), y = L.col.get(b);
        const r = (typeof x === 'string' || typeof y === 'string') ? String(x).localeCompare(String(y), undefined, { numeric: true }) : ((x - y) || 0);
        if (r) return r * L.dir;
      }
      return base(a, b);
    });
  }
  function renderSortBar(cols, count, pastBox) {
    const k = state.kindTab, lv = state.sort[k] || [];
    const keys = cols.concat([IMPORTANT_COL]);
    const label = key => (keys.find(c => c.key === key) || {}).label || key;
    const chips = lv.map((l, i) => html`<span class="sort-chip"><span class="lvl">${i + 1}</span><button type="button" data-action="sort-dir" data-i="${i}" title="Click to flip the direction">${label(l.key)} <span aria-hidden="true">${l.dir === 'desc' ? '▼' : '▲'}</span><span class="sr">${l.dir === 'desc' ? 'descending' : 'ascending'}</span></button><button type="button" class="sc-x" data-action="sort-remove" data-i="${i}" aria-label="Remove ${label(l.key)} from the sort">×</button></span>`);
    const avail = keys.filter(c => !lv.some(l => l.key === c.key));
    const sel = avail.length ? html`<select id="sortAdd" aria-label="${lv.length ? 'Add another sort level' : 'Sort by'}"><option value="">${lv.length ? 'Then by…' : 'Sort by…'}</option>${avail.map(c => html`<option value="${c.key}">${c.label}</option>`)}</select>` : '';
    $('#sortBar').innerHTML = html`<span class="sb-label">Sort</span>${chips.length ? chips : raw('<span class="muted">Default order</span>')}${sel}${lv.length ? raw('<button type="button" class="btn small ghost" data-action="sort-clear">Reset</button>') : ''}${pastBox || ''}${searchBox('plan-' + k, count, 'Search this list…', '#itemsTable tbody tr:not(.empty-row):not(.grp-row):not(.sec-row):not(.ls-none)')}`;
  }
  function footRows(kind, items, c) {
    const rows = [];
    if (!items.length) return rows;
    const act = items.filter(it => it.active !== false);
    const S = c.S, H = c.H;
    const cnt = act.length === items.length ? '' : ` (${act.length} of ${items.length} in plan)`;
    if (kind === 'income' || kind === 'expense' || kind === 'saving') {
      const gk = kind === 'income' ? 'income' : kind === 'expense' ? 'costs' : 'saved';
      const at = mi => act.reduce((a, it) => { const s = c.info[it.id] || {}; return a + (s.perMonthAt ? s.perMonthAt(mi) : 0); }, 0);
      const n = Math.min(12, H);
      rows.push({ key: 'perMonth', label: `Total per month in ${mLong(S)}${cnt}`, html: money(at(S)) });
      if (H > 1) rows.push({ key: 'perMonth', label: `Total per month in ${mLong(S + H - 1)}`, html: money(at(S + H - 1)) });
      rows.push({ key: 'perMonth', label: `Total over the next ${n} months`, html: money(sumOf(c.T[gk], 0, n)) });
    } else if (kind === 'loan') {
      const L = act.map(it => c.info[it.id] || {});
      const inst = L.reduce((a, s) => a + (s.pay ? s.pay[0] : 0), 0);
      const left = L.reduce((a, s) => a + (s.startBal || 0), 0);
      const interest = act.reduce((a, it) => { const s = c.info[it.id] || {}; return a + (s.mode !== 'until' && !s.never ? (s.totalInterest || 0) : 0); }, 0);
      const ends = L.filter(s => s.endMi != null).map(s => s.endMi);
      const never = L.some(s => s.never);
      rows.push({ key: 'payment', label: `Total monthly installments in ${mLong(S)}${cnt}`, html: money(inst) });
      rows.push({ key: 'stillToPay', label: 'Total still to pay', html: money(left) });
      const leftOut = act.filter(it => it.excludeDebt).reduce((a, it) => a + ((c.info[it.id] || {}).startBal || 0), 0);
      if (leftOut > 0.5) rows.push({ key: 'stillToPay', label: 'Of which left out of debt totals', html: money(leftOut) });
      if (interest > 0.5) rows.push({ key: 'stillToPay', label: 'Interest still to pay (loans with a balance)', html: money(interest) });
      rows.push({ key: 'payoff', label: 'All loans paid off by', html: never ? raw('<span class="note warn">Not at these payments</span>') : ends.length ? mMid(Math.max(...ends)) : '—' });
    } else if (kind === 'debt') {
      const L = act.map(it => c.info[it.id] || {});
      const owed = L.reduce((a, s) => a + (s.startBal || 0), 0);
      const open = L.filter(s => s.open).reduce((a, s) => a + (s.startBal || 0), 0);
      const ends = L.filter(s => !s.open && s.endMi != null).map(s => s.endMi);
      rows.push({ key: 'amount', label: `Total still owed at the start${cnt}`, html: money(owed) });
      if (open > 0.5) rows.push({ key: 'amount', label: 'Of which not decided yet', html: money(open) });
      const leftOut = act.filter(it => it.excludeDebt).reduce((a, it) => a + ((c.info[it.id] || {}).startBal || 0), 0);
      if (leftOut > 0.5) rows.push({ key: 'amount', label: 'Of which left out of debt totals', html: money(leftOut) });
      rows.push({ key: 'doneBy', label: 'All paid back by', html: ends.length ? mMid(Math.max(...ends)) : '—' });
    } else if (kind === 'once') {
      let ins = 0, outs = 0, outside = 0;
      act.forEach(it => {
        const mi = idxOr(it.month, NaN);
        if (!(mi >= S && mi < S + H)) { outside++; return; }
        if (it.dir === 'in') ins += num(it.amount); else outs += num(it.amount);
      });
      // the totals cover everything up to the last one-time item in the plan
      const dated = act.filter(it => { const mi = idxOr(it.month, NaN); return mi >= S && mi < S + H; }).map(it => it.month + '-' + pad2(dayOf(it) || daysIn(mIdx(it.month)))).sort();
      if (dated.length) rows.push({ note: html`<b>Until ${fmtDate(dated[dated.length - 1])}</b>, the date of the last one-time item in your plan:` });
      rows.push({ key: 'amount', label: `Money in${cnt}`, html: html`<span class="pos">+${money(ins)}</span>` });
      rows.push({ key: 'amount', label: 'Money out', html: html`<span class="neg">−${money(outs)}</span>` });
      rows.push({ key: 'amount', label: 'Net', html: html`<span class="${ins - outs < -0.5 ? 'neg' : ins - outs > 0.5 ? 'pos' : ''}">${signed(ins - outs)}</span>` });
      const auto = c.rows.filter(r => r.item.virtual && r.item.kind === 'once' && r.values.some(v => v)).length;
      if (auto) rows.push({ note: `Agenda event costs and goals spent at their deadline also count as one-time spending (${auto}). They are set up in the Agenda and Goals tabs.` });
      if (outside) rows.push({ note: `${outside} ${outside === 1 ? 'item falls' : 'items fall'} outside the plan period and ${outside === 1 ? 'isn’t' : 'aren’t'} counted.` });
    } else if (kind === 'goal') {
      const G = act.map(it => c.info[it.id] || {});
      rows.push({ key: 'target', label: `Total of your goals${cnt}`, html: money(G.reduce((a, g) => a + (g.target || 0), 0)) });
      rows.push({ key: 'per', label: `Set aside per month in ${mLong(S)}`, html: money(G.reduce((a, g) => a + (g.contrib ? g.contrib[0] : 0), 0)) });
      const short = G.reduce((a, g) => a + (g.short || 0), 0);
      if (short > 0.5) rows.push({ key: 'status', label: 'Short by the deadlines', html: html`<span class="neg">${money(short)}</span>` });
    }
    return rows;
  }
  export function renderEditor(c) {
    const k = state.kindTab;
    const counts = {};
    KIND_ORDER.forEach(x => { counts[x] = 0; });
    state.items.forEach(it => { if (counts[it.kind] != null) counts[it.kind]++; });
    $('#kindTabs').innerHTML = join([KIND_ORDER.map(x => html`<button class="subtab" role="tab" aria-selected="${x === k}" data-action="kind" data-kind="${x}">${KINDS[x].tab}<span class="count">${counts[x]}</span></button>`),
      html`<button class="subtab subtab-sep" role="tab" aria-selected="${k === 'purchases'}" data-action="kind" data-kind="purchases">Purchases<span class="count">${state.items.filter(E.isPurchase).length}</span></button>`,
      html`<button class="subtab" role="tab" aria-selected="${k === 'categories'}" data-action="kind" data-kind="categories">Categories</button>`]);
    // categories and purchases are sub-tabs of their own, not a card under every list
    $('#itemsPanel').hidden = k === 'categories' || k === 'purchases';
    $('#catPanel').hidden = k !== 'categories';
    $('#purchPanel').hidden = k !== 'purchases';
    if (k === 'categories') { renderCategories(c); return; }
    if (k === 'purchases') { renderPurchases(); return; }
    $('#kindHint').textContent = KINDS[k].hint;
    $('#addBtn').textContent = KINDS[k].add;
    $('#nlBtn').hidden = k !== 'expense';
    if (k !== 'expense') { $('#nlMenu').hidden = true; $('#nlBtn').setAttribute('aria-expanded', 'false'); }
    const { cols } = editorSpec(k, c);
    const all = state.items.filter(it => it.kind === k);
    // one-time items before today are hidden, unless the box above the table is ticked
    const today = todayIso();
    const pastN = k === 'once' ? all.filter(it => onceIsPast(it, today)).length : 0;
    const hidePast = pastN > 0 && !showPast();
    const items = sortItems(k, all.filter(it => !hidePast || !onceIsPast(it, today)), cols);
    const pastBox = pastN ? html`<label class="toggle-row once-past-box" for="oncePast"><input type="checkbox" id="oncePast"${showPast() ? ' checked' : ''}> Show past items (${pastN})</label>` : '';
    const colCount = cols.length + 1;
    const lv = state.sort[k] || [];
    renderSortBar(cols, items.length, pastBox);
    renderOnceBar(k === 'once');
    const head = [cols.map(col => {
      const li = lv.findIndex(l => l.key === col.key), on = li >= 0;
      const arrow = on ? (lv[li].dir === 'desc' ? '▼' : '▲') + (lv.length > 1 ? li + 1 : '') : '▲';
      return html`<th class="${col.num ? 'num ' : ''}sortable" aria-sort="${on ? (lv[li].dir === 'desc' ? 'descending' : 'ascending') : 'none'}"><button class="sort-btn" data-action="sort" data-key="${col.key}" title="Click to sort. Shift-click, or use the Sort bar, to add another level.">${col.label}<span class="arr" aria-hidden="true">${arrow}</span></button>${col.help ? helpBtn(col.help) : ''}</th>`;
    }), raw('<th><span class="sr">Actions</span></th>')];
    let body;
    if (!items.length) {
      body = html`<tr class="empty-row"><td colspan="${colCount}">No ${KINDS[k].title} items yet. <button class="btn small" data-action="add">${KINDS[k].add}</button></td></tr>`;
    } else {
      // important items: a mark and a bold name
      const rowHtml = it => html`<tr class="${[it.active === false ? 'off' : '', it.important ? 'imp-row' : '', k === 'once' && onceIsPast(it, today) ? 'once-past' : ''].join(' ').trim()}">${cols.map(col => col.cell(it))}<td class="ctl"><span class="acts"><button class="btn small" data-action="edit" data-id="${it.id}">Edit</button><button class="btn small ghost btn-ico" data-action="copy" data-id="${it.id}" title="Copy: a new item with the same data" aria-label="Copy ${it.name || 'Untitled'}"><svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.6"/><path d="M10.5 3.2V3a1.5 1.5 0 0 0-1.5-1.5H3.5A1.5 1.5 0 0 0 2 3v5.5A1.5 1.5 0 0 0 3.5 10h.3"/></svg></button><button class="btn small ghost btn-ico" data-action="del" data-id="${it.id}" title="Delete" aria-label="Delete ${it.name || 'Untitled'}"><svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4.5h11M6.5 4.5V3a1 1 0 0 1 1-1h1a1 1 0 0 1 1 1v1.5M4 4.5l.7 8.6a1.2 1.2 0 0 0 1.2 1.1h4.2a1.2 1.2 0 0 0 1.2-1.1l.7-8.6"/></svg></button></span></td></tr>`;
      body = k === 'once' ? onceBody(items, colCount, rowHtml) : items.map(rowHtml);
    }
    const foot = footRows(k, all, c).map(r => {
      if (r.note) return html`<tr class="fnote"><td colspan="${colCount}">${r.note}</td></tr>`;
      const at = cols.findIndex(col => col.key === r.key);
      return html`<tr><td class="lbl" colspan="${at}">${r.label}</td><td class="num">${r.html}</td><td colspan="${colCount - at - 1}"></td></tr>`;
    });
    $('#itemsTable').innerHTML = html`<thead><tr>${head}</tr></thead><tbody>${body}</tbody>${foot.length ? html`<tfoot>${foot}</tfoot>` : ''}`;
    applyListSearch('plan-' + k);
  }

  const PAST_KEY = 'money-timeline-show-past';
  const showPast = () => { try { return localStorage.getItem(PAST_KEY) === '1'; } catch (err) { return false; } };
  export function setShowPast(on) { try { localStorage.setItem(PAST_KEY, on ? '1' : '0'); } catch (err) { /* storage blocked: it stays hidden */ } }
  /* ---------- one-time items: in and out together or apart, grouped by period ---------- */
  const ONCE_GROUPS = [['none', 'No grouping'], ['week', 'Week'], ['month', 'Month'], ['quarter', 'Quarter'], ['year', 'Year']];
  function oncePeriod(it, g) {
    if (!okMonth(it.month)) return { key: 'zz', label: 'No date' };
    const mi = mIdx(it.month), y = Math.floor(mi / 12);
    if (g === 'year') return { key: String(y), label: String(y) };
    if (g === 'quarter') { const q = Math.floor((mi % 12) / 3) + 1; return { key: y + '-Q' + q, label: `Q${q} ${y}` }; }
    if (g === 'month') return { key: it.month, label: mLong(mi) };
    // an item without a day counts in the week of the 1st
    const iso = isoOf(y, mi % 12, Math.min(dayOf(it) || 1, daysIn(mi)));
    const ws = +prefs.weekStart === 0 ? 0 : 1;   // weeks start on Monday, or on Sunday (Settings)
    const dow = (new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10))).getUTCDay() - ws + 7) % 7;
    const mon = addDays(iso, -dow);
    return { key: mon, label: 'Week of ' + fmtDate(mon) };
  }
  function onceBody(items, colCount, rowHtml) {
    const g = state.onceGroup || 'none';
    const signedSum = list => list.reduce((a, it) => a + (it.dir === 'in' ? 1 : -1) * num(it.amount), 0);
    const totalCell = v => html`<span class="${v < -0.005 ? 'neg' : v > 0.005 ? 'pos' : ''}">${signed(v)}</span>`;
    const grouped = list => {
      if (g === 'none') return list.map(rowHtml);
      const groups = new Map();
      list.forEach(it => { const p = oncePeriod(it, g); if (!groups.has(p.key)) groups.set(p.key, { label: p.label, items: [] }); groups.get(p.key).items.push(it); });
      return Array.from(groups.entries()).sort((a, b) => a[0].localeCompare(b[0])).map(([, grp]) =>
        [html`<tr class="grp-row"><td colspan="${colCount - 1}"><b>${grp.label}</b> <span class="muted">${grp.items.length} ${grp.items.length === 1 ? 'item' : 'items'}</span></td><td class="num">${totalCell(signedSum(grp.items))}</td></tr>`, grp.items.map(rowHtml)]);
    };
    if (state.onceView !== 'split') return grouped(items);
    const part = (dir, title) => { const list = items.filter(it => (it.dir === 'in') === (dir === 'in')); return list.length ? [html`<tr class="sec-row ${dir}"><td colspan="${colCount}">${title}</td></tr>`, grouped(list)] : ''; };
    return [part('in', 'Money in'), part('out', 'Money out')];
  }
  function renderOnceBar(show) {
    const bar = $('#onceBar');
    bar.hidden = !show;
    if (!show) return;
    const v = state.onceView === 'split' ? 'split' : 'all', g = state.onceGroup || 'none';
    bar.innerHTML = html`<div class="seg" role="radiogroup" aria-label="How to show money in and out">${[['all', 'All in one list'], ['split', 'Money in and out apart']].map(([k, t]) => html`<label><input type="radio" name="onceView" value="${k}"${k === v ? ' checked' : ''}><span>${t}</span></label>`)}</div>
      <label class="toggle-row" for="onceGroup">Group by <select id="onceGroup" class="ctl-select">${ONCE_GROUPS.map(([k, t]) => html`<option value="${k}"${k === g ? ' selected' : ''}>${t}</option>`)}</select></label>`;
  }

  /* ---------- plan switcher and comparison ---------- */
  // with scenarios, every plan is a chip under the header, in its own color
  export function renderPlanBar() {
    const row = $('#planRow');
    row.hidden = !state.scenarios.length;
    if (row.hidden) return;
    const plans = [['main', 'Main plan', 'var(--accent)']].concat(state.scenarios.map(s => [s.id, s.name, SC_COLORS[s.color] ? SC_COLORS[s.color][1] : 'var(--muted)']));
    row.innerHTML = join([raw('<span class="plan-row-label">Plans</span>'), plans.map(([id, name, color]) => html`<button type="button" class="plan-chip" data-action="plan-pick" data-plan="${id}" aria-pressed="${id === state.active}" style="--pc:${color}"><i aria-hidden="true"></i>${name}</button>`)]);
  }
  export function renderCompare(c, c2) {
    const card = $('#compareCard');
    card.hidden = !state.scenarios.length;
    if (card.hidden) return;
    const opts = [['', 'Nothing']].concat([['main', 'Main plan']].concat(state.scenarios.map(s => [s.id, s.name])).filter(([id]) => id !== state.active));
    const sel = html`<select id="cmpSel">${opts.map(([v, l]) => html`<option value="${v}"${v === state.compareWith ? ' selected' : ''}>${l}</option>`)}</select>`;
    let body = raw('<p class="sub" style="margin:0">Pick another plan to see the difference.</p>');
    if (c2) {
      const avgSave = x => (sumOf(x.totalIn, 0, x.catSpan) - sumOf(x.totalOut, 0, x.catSpan)) / x.catSpan;
      const rows = [
        ['Total balance at the end', x => x.total[x.H - 1], 1],
        ['Lowest balance', x => x.total[x.lo], 1],
        ['Saving per month (next 12 months)', avgSave, 1],
        ['Debt at the end', x => x.debt[x.H - 1], -1],
        ['Interest still to pay', x => x.interestToGo, -1],
        ['Debt-free by', x => x.debtFree, -1, true],
      ];
      body = html`<div class="table-wrap"><table class="items"><thead><tr><th></th><th class="num">${planName(state.active)}</th><th class="num">${planName(state.compareWith)}</th><th class="num">Difference</th></tr></thead><tbody>${rows.map(([l, f, good, isMonth]) => {
        const a = f(c), b = f(c2);
        if (isMonth) return html`<tr><td>${l}</td><td class="num">${a != null ? mMid(a) : '—'}</td><td class="num">${b != null ? mMid(b) : '—'}</td><td class="num">${a != null && b != null && a !== b ? html`<span class="${a < b ? 'pos' : 'neg'}">${Math.abs(a - b)} months ${a < b ? 'sooner' : 'later'}</span>` : '—'}</td></tr>`;
        const d = a - b;
        return html`<tr><td>${l}</td><td class="num">${money(a)}</td><td class="num">${money(b)}</td><td class="num"><span class="${Math.abs(d) < 0.5 ? '' : d * good > 0 ? 'pos' : 'neg'}">${signed(d)}</span></td></tr>`;
      })}</tbody></table></div><p class="dl-note">The balance chart shows the other plan’s total as a pink line.</p>`;
    }
    card.innerHTML = html`<div class="card-head"><div><h2>Compare plans</h2><p class="sub">${planName(state.active)} against another plan</p></div><label class="toggle-row" for="cmpSel">Compare with ${sel}</label></div>${body}`;
  }
  // each scenario has its own color; the main plan keeps the app's own teal
  export const SC_COLORS = { violet: ['Violet', '#7c5ce0'], orange: ['Orange', '#e0712a'], pink: ['Pink', '#d94585'], blue: ['Blue', '#3577dd'], amber: ['Amber', '#d39a12'] };
  const scColorOf = s => s && SC_COLORS[s.color] ? s.color : 'violet';
  // your main plan's color (Appearance); teal unless you pick another
  export const MAIN_COLORS = Object.assign({ teal: ['Teal', '#13917a'] }, SC_COLORS);
  const ACCENT_KEY = 'money-timeline-accent';
  export let accent = (() => { try { const v = localStorage.getItem(ACCENT_KEY); return MAIN_COLORS[v] ? v : 'teal'; } catch (e) { return 'teal'; } })();
  // the main plan's color: remembered in this browser
  export function setAccent(a) { accent = a; try { if (accent === 'teal') localStorage.removeItem(ACCENT_KEY); else localStorage.setItem(ACCENT_KEY, accent); } catch (e) { /* ignore */ } }
  export const nextScColor = () => { const used = new Set(state.scenarios.map(s => s.color).concat([accent])); return Object.keys(SC_COLORS).find(k => !used.has(k)) || Object.keys(SC_COLORS)[state.scenarios.length % 5]; };
  // the tab icon: a rising line on a square in the color of the plan you have open
  const faviconSvg = hex => html`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${hex}"/><path d="M12 50h40" stroke="#fff" stroke-opacity=".45" stroke-width="3" stroke-linecap="round"/><path d="M12 42l11-9 10 5 17-18" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="50" cy="20" r="5.5" fill="#fff"/></svg>`;
  function setFavicon(hex) {
    let l = document.getElementById('favicon');
    if (!l) { l = document.createElement('link'); l.id = 'favicon'; l.rel = 'icon'; l.type = 'image/svg+xml'; document.head.appendChild(l); }
    const href = 'data:image/svg+xml,' + encodeURIComponent(faviconSvg(hex));
    if (l.getAttribute('href') !== href) l.setAttribute('href', href);
  }
  export function applyPlanColor() {
    const root = document.documentElement;
    const s = state.active === 'main' ? null : state.scenarios.find(x => x.id === state.active);
    if (s) root.dataset.plan = scColorOf(s); else delete root.dataset.plan;
    // the scenario's name stays at the top of the screen while you scroll
    const bar = $('#scBar');
    bar.hidden = !s;
    if (s) bar.innerHTML = html`<span>Scenario <b>${s.name}</b> · a copy of your plan to try things out; your main plan isn’t affected</span><button class="btn small" data-action="plan-switch" data-plan="main">Back to the main plan</button>`;
    if (accent !== 'teal') root.dataset.accent = accent; else delete root.dataset.accent;
    setFavicon(s ? SC_COLORS[scColorOf(s)][1] : MAIN_COLORS[accent][1]);
  }
  const PLAN_TIP_KEY = 'money-timeline-scenario-color-tip';
  // the first time you open a scenario, explain why everything changed color
  export function scenarioColorTip(id) {
    if (id === 'main') return;
    if (!prefs.scenarioTip) return;
    try { if (localStorage.getItem(PLAN_TIP_KEY) === 'off') return; } catch (e) { /* storage unavailable */ }
    const s = state.scenarios.find(x => x.id === id), col = SC_COLORS[scColorOf(s)][0].toLowerCase();
    ask({
      title: `You’re now in “${planName(id)}”`,
      body: html`<p>This is a scenario: a copy of your plan to try things out. While it’s open, buttons, highlights and the bar at the top are ${col}, so you can always see you’re not changing your main plan by mistake.</p><p>Your main plan stays ${MAIN_COLORS[accent][0].toLowerCase()} and doesn’t change. Switch back with the plan picker at the top, and pick another color for the scenario under Income & costs → Scenarios.</p><label class="check"><input type="checkbox" id="askNever"> Don’t show this again</label>`,
      ok: 'Got it', cancel: false,
    }).then(() => { const n = $('#askNever'); if (n && n.checked) { prefs.scenarioTip = false; savePrefs(); applyPrefs(); try { localStorage.setItem(PLAN_TIP_KEY, 'off'); } catch (e) { /* ignore */ } } });
  }
  export function renderScenarios() {
    const el = $('#scenarioList');
    if (!state.scenarios.length) { el.innerHTML = raw('<p class="sub" style="margin:0">No scenarios yet.</p>'); return; }
    const row = (id, name, isMain) => {
      const on = state.active === id;
      const nameCell = state.renaming === id ? html`<input type="text" id="scName" value="${name}" aria-label="Scenario name" style="padding:6px 8px;border:1px solid var(--line-strong);border-radius:7px;background:var(--surface);color:var(--ink)"> <button class="btn small" data-action="scenario-rename-save" data-id="${id}">Save</button>` : html`<b>${name}</b>${on ? raw(' <span class="tag">Open</span>') : ''}`;
      const acts = [on ? '' : html`<button class="btn small" data-action="plan-switch" data-plan="${id}">Open</button>`, isMain ? '' : html`<button class="btn small ghost" data-action="scenario-rename" data-id="${id}">Rename</button><button class="btn small ghost" data-action="scenario-delete" data-id="${id}">Delete</button>`];
      const s = isMain ? null : state.scenarios.find(x => x.id === id);
      const colors = isMain ? html`<span class="muted" style="margin-left:10px;font-size:12px">${MAIN_COLORS[accent][0].toLowerCase()}, change it under Appearance</span>`
        : html`<span class="sc-colors" role="radiogroup" aria-label="Color of ${name}">${Object.keys(SC_COLORS).map(k => html`<label title="${SC_COLORS[k][0]}"><input type="radio" name="scc-${id}" value="${k}" data-sccolor="${id}"${scColorOf(s) === k ? ' checked' : ''} aria-label="${SC_COLORS[k][0]}"><span style="background:${SC_COLORS[k][1]}"></span></label>`)}</span>`;
      const dot = html`<i class="sc-dot" style="background:${isMain ? MAIN_COLORS[accent][1] : SC_COLORS[scColorOf(s)][1]}"></i>`;
      return html`<tr><td>${dot}${nameCell}${state.renaming === id ? '' : colors}</td><td class="ctl"><span class="acts">${acts}</span></td></tr>`;
    };
    el.innerHTML = html`<div class="table-wrap"><table class="items"><tbody>${row('main', 'Main plan', true)}${state.scenarios.map(s => row(s.id, s.name, false))}</tbody></table></div>`;
  }

  /* ---------- categories ---------- */
  export function renderCategories(c) {
    const cs = settings().categories, hidden = new Set(cs.hidden), added = new Set(cs.added);
    const used = E.categoriesOf(state.items);
    const txCount = new Map();
    // a split transaction counts for each category it is in (0.38)
    state.txns.forEach(t => { new Set([t.cat].concat((t.splits || []).map(p => p.cat))).forEach(k => { if (k) txCount.set(k, (txCount.get(k) || 0) + 1); }); });
    const planned = k => (c.cats.get(k) || 0) / Math.max(1, c.catSpan);
    // fixed, flexible or non-monthly (0.41): yours, or what the plan's items (or the name) suggest
    const guesses = E.spendTypeGuesses(state.items);
    const names = Array.from(new Set(allCategories().concat(cs.hidden))).sort((a, b) => planned(b) - planned(a) || a.localeCompare(b));
    const row = k => {
      const n = used.get(k) || 0, tx = txCount.get(k) || 0;
      const parts = [n ? (n === 1 ? '1 item' : `${n} items`) : '', tx ? (tx === 1 ? '1 bank transaction' : `${tx} bank transactions`) : ''].filter(Boolean);
      const usedTxt = parts.length ? html`<span class="cat-uses">${parts.map(x => html`<span>${x}</span>`)}</span>` : raw('<span class="muted">Not used</span>');
      const nameCell = state.catRenaming === k
        ? html`<input type="text" id="catRename" class="cat-input" value="${k}" list="catOthers" maxlength="60" aria-label="New name for ${k}" autocomplete="off"><datalist id="catOthers">${names.filter(x => x !== k).map(x => html`<option value="${x}"></option>`)}</datalist><small class="note">Pick an existing name to merge the two.</small>`
        : html`<button type="button" class="cat-ico-btn" data-action="cat-icon" data-cat="${k}" aria-haspopup="menu" aria-expanded="false" aria-label="Icon of ${k}" title="Change the icon">${catIcon(k) || raw('<span class="cat-ico-none">+</span>')}</button><b>${k}</b>${hidden.has(k) ? raw('<span class="tag">Hidden</span>') : ''}${added.has(k) ? raw('<span class="tag">Yours</span>') : ''}`;
      const acts = state.catRenaming === k
        ? html`<button class="btn small primary" data-action="cat-rename-save" data-cat="${k}">Save</button><button class="btn small ghost" data-action="cat-rename-cancel">Cancel</button>`
        : [html`<button class="btn small" data-action="cat-rename" data-cat="${k}">Rename</button>`, added.has(k) && !n && !tx ? html`<button class="btn small ghost" data-action="cat-remove" data-cat="${k}">Remove</button>` : ''];
      const b = cs.budgets[k];
      const type = E.spendTypeOf(k, cs, guesses), own = !!cs.types[k];
      const typeSel = html`<select class="ctl-select cat-type${own ? ' own' : ''}" data-cattype="${k}" aria-label="Type of ${k}" title="${own ? 'Chosen by you' : 'Suggested from your plan'}">${Object.keys(E.SPEND_TYPES).map(t => html`<option value="${t}"${t === type ? raw(' selected') : ''}>${E.SPEND_TYPES[t]}</option>`)}</select>`;
      return html`<tr${hidden.has(k) ? raw(' class="off"') : ''}><td class="nm">${nameCell}</td><td>${usedTxt}</td><td class="num">${planned(k) > 0.5 ? money(planned(k)) : '—'}</td><td>${typeSel}</td>
        <td class="num"><input type="text" class="cat-budget" inputmode="decimal" data-fmt="money" data-dec="0" data-catbudget="${k}" value="${b ? fmtInputNum(b, 0) : ''}" placeholder="No budget" aria-label="Monthly budget for ${k}" autocomplete="off">${b && planned(k) > b + 0.5 ? raw('<span class="note warn">plan is above budget</span>') : ''}</td>
        <td class="ctl"><input type="checkbox" class="switch" data-cathide="${k}" ${hidden.has(k) ? '' : 'checked'} aria-label="Suggest ${k} when adding items" title="${hidden.has(k) ? 'Hidden: not offered when you add an item or sort a bank transaction. Switch on to offer it again.' : 'Offered in the category list when you add an item or sort a bank transaction. Switch off to hide it.'}"></td>
        <td class="ctl"><span class="acts">${acts}</span></td></tr>`;
    };
    const totalBudget = Object.values(cs.budgets).reduce((a, v) => a + v, 0);
    $('#catSearch').innerHTML = searchBox('categories', names.length, 'Search this list…', '#catTable tbody tr:not(.ls-none)');
    $('#catTable').innerHTML = html`<thead><tr><th>Category</th><th>Used by</th><th class="num">Planned per month</th><th>Type${helpBtn('spendtype')}</th><th class="num">Budget per month</th><th class="ctl">Suggested${helpBtn('suggested')}</th><th></th></tr></thead>
      <tbody>${names.map(row)}</tbody>
      <tfoot><tr><td>Total</td><td></td><td class="num">${money(names.reduce((a, k) => a + planned(k), 0))}</td><td></td><td class="num">${totalBudget ? money(totalBudget) : '—'}</td><td></td><td></td></tr></tfoot>`;
    applyListSearch('categories');
  }
  // the type of a category: the one the plan suggests again is no choice of yours, so it follows the plan from then on
  const catTable = $('#catTable');
  if (catTable) catTable.addEventListener('change', ev => {
    const t = ev.target, k = t && t.dataset ? t.dataset.cattype : null;
    if (k == null || !E.SPEND_TYPES[t.value]) return;
    const types = Object.assign({}, settings().categories.types);
    if (E.spendTypeOf(k, null, E.spendTypeGuesses(state.items)) === t.value) delete types[k]; else types[k] = t.value;
    state.nextLabel = t.value === 'fixed' ? `Made ${k} a fixed cost` : t.value === 'flexible' ? `Made ${k} flexible spending` : `Made ${k} a non-monthly cost`;
    setCategories({ types });
  });
  // the icon of a category: a few to pick from, or type or paste any emoji
  const ICON_CHOICES = ['🏠', '🚗', '🛒', '🍽️', '☕', '📺', '📱', '💡', '⚡', '💧', '☂️', '🩺', '💊', '✈️', '🏖️', '🛋️', '🎁', '🎓', '📚', '🧸', '🐾', '👕', '💇', '🏋️', '🎉', '🎮', '🎵', '🎨', '🌱', '🧾', '💰', '💵', '💳', '🐷', '🎯', '💼', '🤝', '🔁', '📦', '⭐'];
  onAction('cat-icon', btn => {
    if (MENU.anchor === btn) { closeMenu(); return; }
    const k = btn.dataset.cat, cur = catIcon(k), own = Object.prototype.hasOwnProperty.call(settings().categories.icons, k);
    openMenu(btn, html`<div class="ico-pick" data-cat="${k}"><div class="ico-grid">${ICON_CHOICES.map(i => html`<button type="button" class="menu-item ico-opt${i === cur ? ' on' : ''}" role="menuitemradio" aria-checked="${i === cur}" data-action="cat-icon-set" data-cat="${k}" data-icon="${i}">${i}</button>`)}</div>
      <label class="ico-own"><span>Or type or paste any emoji</span><input type="text" id="catIconOwn" maxlength="16" autocomplete="off" value="${own ? cur : ''}" data-cat="${k}"></label>
      <div class="ico-acts"><button type="button" class="btn small ghost" data-action="cat-icon-set" data-cat="${k}" data-icon="">No icon</button>${own ? html`<button type="button" class="btn small ghost" data-action="cat-icon-reset" data-cat="${k}">Back to the suggested icon</button>` : ''}</div></div>`, 'Icon of ' + k);
  });
  function setCatIcon(k, icon) {
    const icons = Object.assign({}, settings().categories.icons);
    if (icon == null) delete icons[k]; else icons[k] = icon;
    closeMenu(true);
    setCategories({ icons });
  }
  onAction('cat-icon-set', b => setCatIcon(b.dataset.cat, b.dataset.icon));
  onAction('cat-icon-reset', b => setCatIcon(b.dataset.cat, null));
  document.addEventListener('keydown', ev => {
    if (ev.key !== 'Enter' || !ev.target || ev.target.id !== 'catIconOwn') return;
    ev.preventDefault();
    const v = ev.target.value.trim();
    if (v.length <= 16 && !/[<>&"]/.test(v)) setCatIcon(ev.target.dataset.cat, v);
  });
  // change the categories of the plan you are looking at, without touching anything else
  export function setCategories(patch) {
    const st = settings();
    updatePlan({ settingsDoc: Object.assign({}, st, { categories: Object.assign({}, st.categories, patch) }) });
    render();
    persistLocal();
  }
  // rename (or merge) a category in every plan, bank transaction and rule
  export function renameCategoryEverywhere(from, to) {
    const fix = s => Object.assign({}, s, { categories: E.renameInCategories((s || {}).categories, from, to) });
    updatePlan({ items: E.renameCategory(state.items, from, to) });
    updatePlan({ settingsDoc: fix(settings()) });
    if (state.mainStash) updatePlan({ mainStash: { settings: fix(state.mainStash.settings), items: E.renameCategory(state.mainStash.items, from, to) } });
    updatePlan({ scenarios: state.scenarios.map(s => s.id === state.active ? s : Object.assign({}, s, { settings: fix(s.settings), items: E.renameCategory(s.items, from, to) })) });
    state.txns.forEach(t => { if (t.cat === from) t.cat = to; (t.splits || []).forEach(p => { if (p.cat === from) p.cat = to; }); });
    state.rules.forEach(r => { if (r.cat === from) r.cat = to; });
    state.catRenaming = null;
    render();
    persistLocal();
  }
  export const catNameOk = s => s && !E.SYSTEM_CATS.includes(s) && s !== 'Not categorized';

  /* ---------- change history ---------- */
  export function whenText(iso) {
    const t = Date.parse(iso), mins = Math.round((Date.now() - t) / 60000);
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins} min ago`;
    const d = new Date(t), hm = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    const day = isoOf(d.getFullYear(), d.getMonth(), d.getDate());
    if (day === todayIso()) return 'today ' + hm;
    if (day === addDays(todayIso(), -1)) return 'yesterday ' + hm;
    return fmtDate(day) + ' ' + hm;
  }
  // newest first; the newest gets Undo, older ones "Restore to here" (only in the full list)
  function changeRows(count, withRestore) {
    const log = state.log, n = log.length;
    return log.slice(n - count).reverse().map((ev, k) => {
      const index = n - 1 - k;
      const act = lastAction();
      const btn = index === n - 1
        ? (act === 'undo' ? raw('<button class="btn small" data-action="undo">Undo</button>') : act === 'redo' ? raw('<button class="btn small" data-action="redo">Redo</button>') : '')
        : withRestore ? [(ev.kind === 'undo' || ev.kind === 'redo' ? '' : E.canUndoAlone(log, index)
            ? html`<button class="btn small ghost" data-action="undo-at" data-ev="${ev.id}">Undo</button>`
            : raw('<button class="btn small ghost" disabled title="Changed again later: use Restore to here">Undo</button>')),
          html`<button class="btn small ghost" data-action="restore-to" data-ev="${ev.id}">Restore to here</button>`] : '';
      return html`<li class="chg${ev.label ? ' lbl' : ''}"><span class="chg-when" title="${fmtStamp(Date.parse(ev.at))}">${whenText(ev.at)}</span><span class="chg-text">${ev.text}</span><span class="chg-act">${btn}</span></li>`;
    });
  }
  export function renderChanges() {
    const log = state.log, n = log.length;
    const act = lastAction(), ub = $('#undoBtn');
    ub.disabled = !act;
    ub.textContent = act === 'redo' ? 'Redo' : 'Undo last change';
    ub.dataset.action = act === 'redo' ? 'redo' : 'undo';
    // a tiny line at the bottom of every page: the last change with its Undo or Redo next to it, two more fading out
    $('#recentChanges').hidden = !n || !prefs.showRecent;
    $('#recentList').innerHTML = join(log.slice(-3).reverse().map((ev, k) => html`<li class="chg r${k}${ev.label ? ' lbl' : ''}"><span class="chg-text">${ev.text}</span>${k === 0 && act ? html` <button class="linkbtn" data-action="${act}">${act === 'redo' ? 'Redo' : 'Undo'}</button>` : ''}<span class="chg-when">${whenText(ev.at)}</span></li>`));
    const searching = !!searchText('changes').trim();
    const show = state.showAllChanges || searching ? n : Math.min(n, 15);
    $('#changesSearch').innerHTML = searchBox('changes', n, 'Search this list…', '#changeList li.chg:not(.empty)', true);
    $('#changeList').innerHTML = n ? changeRows(show, true) : raw('<li class="chg empty">No changes yet. Everything you change from now on shows up here.</li>');
    applyListSearch('changes');
    $('#changesMore').innerHTML = n > 15 && !searching ? html`<button class="btn small ghost" data-action="changes-all">${state.showAllChanges ? 'Show fewer' : `Show all ${n} changes`}</button>` : '';
  }

