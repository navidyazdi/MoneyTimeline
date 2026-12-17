  import { $, E, EVERY, NOW_I, dLabel, html, mIdx, mLong, mMid, onAction, raw, todayIso, uname } from './core.js';
  import { catLabel, exact, money, state } from './state.js';
  import { openDialog } from './dialog.js';
  import { priceChangesNow, pricesHtml } from './whatif.js';
  /* ---------- Bills: what you pay this month, what the bank already paid, subscriptions and the bills that don't
     come every month (engine.js: billsFor; prices that changed: priceChanges, with the buttons of the Bank page) ---------- */
  function blState() {
    if (!state.bl) state.bl = { mi: null };
    return state.bl;
  }
  const ICON_OK = raw('<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>');
  const ICON_LATE = raw('<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v5M12 16.2v.1"/></svg>');
  const ICON_SOON = raw('<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>');
  // how often, in the words of Income & costs
  const oftenText = b => b.kind === 'debt' ? 'Debt' : b.times ? b.times + '× a year' : EVERY[b.every] || 'Monthly';
  const billDay = (mi, day) => day ? dLabel(mi, day) : 'No day';
  const bankDay = iso => dLabel(mIdx(iso.slice(0, 7)), +iso.slice(8, 10));
  // the status of a bill (or of income: received, not in yet)
  function billChip(b) {
    const inc = b.kind === 'income';
    if (b.status === 'paid') {
      const other = Math.abs(b.txn.amount - b.amount) >= 0.01;
      return html`<span class="chip good bl-chip">${ICON_OK}${inc ? 'Received on ' : 'Paid on '}${bankDay(b.txn.date)}</span>${other ? html`<small class="bl-bank">Your bank: ${exact(b.txn.amount)}</small>` : ''}`;
    }
    if (b.status === 'overdue') return html`<span class="chip crit bl-chip">${ICON_LATE}${inc ? 'Not in yet' : 'Overdue'}</span>`;
    if (b.status === 'soon') return html`<span class="chip warn bl-chip">${ICON_SOON}${b.inDays === 0 ? 'Due today' : b.inDays === 1 ? 'Due tomorrow' : `Due in ${b.inDays} days`}</span>`;
    return '';
  }
  // one bill: its day, name (opens it), category and how often, amount and status
  const billRow = (b, mi) => html`<li class="bl-row" data-id="${b.id}" data-status="${b.status}">
      <span class="bl-day${b.day ? '' : ' none'}">${billDay(mi, b.day)}</span>
      <span class="bl-main"><button type="button" class="bl-name" data-action="edit" data-id="${b.id}">${uname(b.name, 'Untitled')}</button><small>${catLabel(b.category)} · ${oftenText(b)}</small></span>
      <span class="bl-amt">${exact(b.amount)}</span>
      <span class="bl-st">${billChip(b)}</span>
    </li>`;
  export function renderBills() {
    const host = $('#blMonth'); if (!host) return;
    const c = state.c; if (!c) return;
    const bs = blState(), first = c.S, lastMi = c.S + c.H - 1;
    if (bs.mi == null || bs.mi < first || bs.mi > lastMi) bs.mi = NOW_I >= first && NOW_I <= lastMi ? NOW_I : first;
    const mi = bs.mi, r = E.billsFor(c, state.txns, mi - c.S, { today: todayIso() }), isNow = mi === NOW_I;
    const hasBank = state.txns.length > 0;
    $('#blHead').innerHTML = html`<div class="cf-when bl-when">
        <button type="button" class="btn icon cf-step" data-action="bl-step" data-d="-1" aria-label="Previous"${mi > first ? '' : raw(' disabled')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 6l-6 6 6 6"/></svg></button>
        <h3 class="cf-label" translate="no">${mLong(mi)}</h3>
        <button type="button" class="btn icon cf-step" data-action="bl-step" data-d="1" aria-label="Next"${mi < lastMi ? '' : raw(' disabled')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.5 6l6 6-6 6"/></svg></button>
        ${!isNow && NOW_I >= first && NOW_I <= lastMi ? html`<button type="button" class="btn small ghost" data-action="bl-now">This month</button>` : ''}
      </div>`;
    const overdueSum = r.bills.filter(b => b.status === 'overdue').reduce((a, b) => a + b.amount, 0);
    $('#blKpis').innerHTML = html`
      <div class="kpi"><span class="kpi-label">Bills this month</span><span class="kpi-value amt">${money(r.total)}</span><span class="kpi-sub">${r.count === 1 ? '1 bill' : r.count + ' bills'}</span></div>
      <div class="kpi"><span class="kpi-label">Paid</span><span class="kpi-value amt pos">${money(r.paid)}</span><span class="kpi-sub">${hasBank ? `${r.paidCount} of ${r.count} paid, as your bank shows` : 'Import your bank statement to tick bills off'}</span></div>
      <div class="kpi"><span class="kpi-label">Left to pay</span><span class="kpi-value amt">${money(r.left)}</span><span class="kpi-sub${r.overdue ? ' neg' : ''}">${r.overdue ? `${money(overdueSum)} overdue` : 'Nothing overdue'}</span></div>
      <div class="kpi"><span class="kpi-label">Bills a year</span><span class="kpi-value amt">${money(r.year.total)}</span><span class="kpi-sub">${r.year.months < 12 ? `The next ${r.year.months} months, to the end of your plan` : `The next 12 months, about ${money(r.year.total / 12)} a month`}</span></div>`;
    // this month's bills, then the money coming in
    const empty = html`<div class="bl-empty"><p><b>No bills in ${mLong(mi)}.</b></p><p class="sub">Add rent, insurance, subscriptions and other costs that repeat in Income & costs, with the day they are paid. Loans and debts show here too.</p><button type="button" class="btn small primary" data-action="bl-add">Add a regular cost</button></div>`;
    const income = r.income.length ? html`<h3 class="bl-h3">Money coming in</h3><ul class="bl-list bl-in">${r.income.map(b => billRow(b, mi))}</ul>` : '';
    const note = !r.bills.length ? '' : !hasBank ? html`<p class="bl-note">When you import your bank statement on the Bank page, the bills you paid get a check mark here. <button type="button" class="btn small ghost" data-action="tab" data-tab="actuals">Go to Bank</button></p>`
      : r.overdue ? html`<p class="bl-note">Paid already? A bill counts as paid when your bank shows a payment in the same month with its name and about its amount. Give it the name your bank uses.</p>` : '';
    host.innerHTML = html`<div class="card-head"><div><h2>${isNow ? 'This month' : `Bills in ${mLong(mi)}`}</h2><p class="sub">Regular costs, loans and debts by the day they are due. Click one to change it.</p></div></div>
      ${r.bills.length ? html`<ul class="bl-list">${r.bills.map(b => billRow(b, mi))}</ul>` : empty}${note}${income}`;
    renderSubs(r);
    renderLater(r);
    renderPrices();
  }
  function renderSubs(r) {
    const box = $('#blSubs');
    const rows = r.subs.map(s => html`<li class="bl-sub" data-id="${s.id}"><span class="bl-main"><button type="button" class="bl-name" data-action="edit" data-id="${s.id}">${uname(s.name, 'Untitled')}</button><small>${oftenText(s)}</small></span><span class="bl-per"><span class="amt">${exact(s.monthly)}</span><small>a month</small></span><span class="bl-per"><b class="amt">${exact(s.yearly)}</b><small>a year</small></span></li>`);
    box.innerHTML = html`<div class="card-head"><div><h2>${catLabel('Subscriptions')}</h2><p class="sub">Costs in the category Subscriptions: what each one costs a month, and in the next 12 months.</p></div></div>
      ${r.subs.length ? html`<ul class="bl-list bl-subs">${rows}</ul><div class="bl-total" id="blSubsTotal"><span>All subscriptions</span><span class="bl-per"><span class="amt">${exact(r.subsMonthly)}</span><small>a month</small></span><span class="bl-per"><b class="amt">${exact(r.subsYear)}</b><small>a year</small></span></div>`
        : html`<div class="bl-empty"><p class="sub">No subscriptions yet. Give streaming, your phone, the gym or software the category Subscriptions, and they show here with what they cost a year.</p><button type="button" class="btn small" data-action="bl-add" data-cat="Subscriptions">Add a subscription</button></div>`}`;
  }
  function renderLater(r) {
    const box = $('#blLater');
    box.innerHTML = html`<div class="card-head"><div><h2>Not every month</h2><p class="sub">Quarterly, yearly and other bills in the next 12 months, so they don’t catch you out.</p></div></div>
      ${r.later.length ? html`<ul class="bl-list bl-later">${r.later.map(b => html`<li class="bl-row" data-id="${b.id}"><span class="bl-day"><b translate="no">${mMid(b.mi)}</b>${b.day ? html`<small>${dLabel(b.mi, b.day)}</small>` : ''}</span><span class="bl-main"><button type="button" class="bl-name" data-action="edit" data-id="${b.id}">${uname(b.name, 'Untitled')}</button><small>${catLabel(b.category)} · ${oftenText(b)}</small></span><span class="bl-amt">${exact(b.amount)}</span></li>`)}</ul>`
        : html`<p class="sub bl-empty">Everything in your plan comes every month. Bills you pay a few times a year, like car tax or a yearly insurance, show here with their month: choose how often in Income & costs.</p>`}`;
  }
  // a monthly bill (or income) your bank paid at another price, twice in a row: the same rows and buttons as on Bank
  function renderPrices() {
    const box = $('#blPrices');
    const changed = priceChangesNow();
    box.hidden = !changed.length;
    box.innerHTML = changed.length ? pricesHtml(changed) : '';
  }
  onAction('bl-step', b => {
    const bs = blState();
    bs.mi = (bs.mi == null ? NOW_I : bs.mi) + (+b.dataset.d);
    renderBills();
    const again = $(`#blHead [data-action="bl-step"][data-d="${b.dataset.d}"]`); if (again && !again.disabled) again.focus();
  });
  onAction('bl-now', () => { blState().mi = NOW_I; renderBills(); });
  onAction('bl-add', b => { openDialog('expense', b.dataset.cat ? { category: b.dataset.cat } : {}); });
