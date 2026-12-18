  import { $, E, EVERY, NOW_I, dLabel, fmtDate, html, mLong, onAction, raw, todayIso, uname } from './core.js';
  import { helpBtn } from './help-texts.js';
  import { catLabel, exact, fmtInputNum, money, pa, settings, state } from './state.js';
  import { persistLocal, updatePlan } from './storage.js';
  import { render } from './overview.js';
  import { setCategories } from './editor.js';
  import { openEdit } from './focus.js';
  import { reviewRangeNow } from './review.js';
  import { renderActuals } from './bank.js';
  import { setTab, toast } from './actions.js';
  /* ---------- Budgets: per category, what you spent this month against your plan (asked 2026-12-17, like Monarch) ----------
     A card on Overview, under This month: the month you live in is where you look during the month. Its own month
     steps like Cash flow and Bills; months that ended read as final, months to come show the plan only. A category's
     budget is your own budget for it (Settings, Categories) or else what the plan has for it that month; a budget pot
     adds what it kept from earlier months. The numbers come from engine.js (budgetStatus). Click a category for its
     plan items and its bank transactions, and to change its budget right there. */
  function bgState() {
    if (!state.bg) state.bg = { mi: null, open: '', edit: '' };
    return state.bg;
  }
  // from the first month you can look back at (month in review) to the end of the plan
  function bgRange(c) {
    const rr = reviewRangeNow();
    return { first: Math.min(c.S, rr ? rr.first : c.S), last: c.S + c.H - 1 };
  }
  // a month before the plan's start is worked out the way the month in review does it (its pots' balances are unknown)
  function budgetsOf(mi) {
    const st = settings(), r = E.reviewPlan(st, state.items, mi, state.c);
    return E.budgetStatus(r.c, r.i, state.txns, state.rules, { today: todayIso(), budgets: st.categories.budgets, known: r.known });
  }
  // fixed, flexible and non-monthly (0.41): the same month split by the type of each category, from the same numbers
  function typesOf(mi, status) {
    const st = settings(), r = E.reviewPlan(st, state.items, mi, state.c);
    return E.spendSplit(r.c, r.i, state.txns, state.rules, { today: todayIso(), budgets: st.categories.budgets, known: r.known, status, typeOf: E.spendTyper(state.items, st.categories) });
  }
  // three tiles: what went out of each type (or what the plan has, without the bank), and what is left to steer
  function bgTypesHtml(s) {
    if (s.empty) return '';
    const typeTile = t => {
      const over = s.covered && t.left < -0.5;
      const fill = !s.covered ? 0 : t.planned > 0 ? Math.min(100, Math.max(0, t.spent / t.planned * 100)) : t.spent > 0.5 ? 100 : 0;
      return html`<li class="st-t st-${t.type}${over ? ' over' : ''}">
        <span class="st-name">${E.SPEND_TYPES[t.type]}</span>
        <span class="st-amt"><b>${money(s.covered ? t.spent : t.planned)}</b>${s.covered ? html`<small>of ${money(t.planned)}</small>` : ''}</span>
        ${s.covered ? html`<span class="st-bar"><i style="width:${fill.toFixed(1)}%"></i></span>` : ''}
        <span class="st-cats">${t.cats.length ? t.cats.map(k => html`<span>${catLabel(k)}</span>`) : html`<span>Nothing this month</span>`}</span>
      </li>`;
    };
    const f = s.flex;
    let line = '';
    if (s.covered && f.left < -0.5) line = html`<span>Flexible spending over plan: <b class="neg">${money(-f.left)}</b></span>`;
    else if (s.covered && s.final) line = html`<span>Flexible spending not spent: <b>${money(f.left)}</b></span>`;
    else if (s.covered) line = html`<span>Flexible spending left: <b>${money(f.left)}</b></span>${f.perDay ? html`<span>About ${money(f.perDay)} a day for the rest of the month</span>` : ''}`;
    const uns = s.covered && s.unsorted > 0.5 ? html`<span>Not categorized yet: <b>${money(s.unsorted)}</b></span>` : '';
    return html`<section class="st-split" aria-label="Fixed, flexible and non-monthly">
      <div class="st-head"><h3>Fixed, flexible and non-monthly${helpBtn('spendtype')}</h3><button type="button" class="btn small ghost" data-action="st-types">Change types</button></div>
      <ul class="st-types">${s.types.map(typeTile)}</ul>
      ${line || uns ? html`<p class="rv-mini st-left">${line}${uns}</p>` : ''}
    </section>`;
  }
  const BG_ICON = raw('<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h10M4 17h6"/></svg>');
  const bgPaceWord = p => ({ ontrack: 'On track', ahead: 'A bit ahead of plan', done: 'Within budget' })[p] || '';
  // "€170 left", "€30 over", or what the budget is when there is nothing from the bank to count
  function bgLeftHtml(row, covered) {
    if (!covered) return html`<b>${money(row.available)}</b>`;
    if (row.left < -0.5) return html`<b class="neg">${money(-row.left)} over budget</b>`;
    if (row.left < 0.5) return html`<b>All spent</b>`;
    return html`<b>${money(row.left)} left to spend</b>`;
  }
  function bgBarHtml(row, r) {
    const avail = row.available;
    const fill = !r.covered ? 0 : avail > 0 ? Math.min(100, Math.max(0, row.spent / avail * 100)) : row.spent > 0.5 ? 100 : 0;
    const mark = row.expected != null && avail > 0 ? Math.min(100, row.expected / avail * 100) : null;
    const tip = mark == null ? '' : `Where your plan would be by ${fmtDate(r.asOf)}`;
    return html`<div class="bg-bar"><i class="bg-fill" style="width:${fill.toFixed(1)}%"></i>${mark == null ? '' : html`<em class="bg-mark" style="inset-inline-start:${mark.toFixed(1)}%" title="${tip}"></em>`}</div>`;
  }
  // one category: name, what is left, the bar with where you should be by now, and what you spent of what you have
  function bgRowHtml(row, r) {
    const bs = bgState(), open = bs.open === row.name;
    const sub = r.covered ? html`<span>${money(row.spent)} of ${money(row.available)} spent</span>` : html`<span>${row.source === 'budget' ? 'Your budget' : row.carry > 0.5 ? 'In your plan, with what the pot kept' : 'In your plan'}</span>`;
    return html`<li class="bg-row pace-${row.pace}${open ? ' open' : ''}" data-cat="${row.name}">
      <button type="button" class="bg-top" data-action="bg-open" data-cat="${row.name}" aria-expanded="${open}">
        <span class="bg-name">${catLabel(row.name)}</span><span class="bg-left">${bgLeftHtml(row, r.covered)}</span>
      </button>
      ${bgBarHtml(row, r)}
      <div class="bg-sub">${sub}${r.covered ? html`<span class="bg-pace">${bgPaceWord(row.pace)}</span>` : ''}</div>
      ${open ? bgMoreHtml(row, r) : ''}
    </li>`;
  }
  // a category opened: the plan items behind its budget, its transactions, and changing the budget
  function bgMoreHtml(row, r) {
    const bs = bgState(), mi = r.mi;
    const itemLine = x => html`<li><button type="button" class="bg-item" data-action="edit" data-id="${x.id}">${uname(x.name, 'Untitled')}</button><small>${x.pot ? 'Budget pot' : x.once ? 'One-time' : 'Regular cost'}${x.day ? html` · ${dLabel(mi, x.day)}` : ''}</small><span class="bg-amt">${exact(x.amount)}</span></li>`;
    const plan = html`<section class="bg-sec"><h4>${row.source === 'budget' ? 'Your budget' : 'In your plan'}</h4>
      ${row.source === 'budget' ? html`<p class="bg-note">${money(row.budget)} every month, set by you. Your plan has ${money(row.planned)} for it.</p>` : ''}
      ${row.items.length ? html`<ul class="bg-list">${row.items.map(itemLine)}</ul>` : row.source === 'budget' ? '' : html`<p class="bg-note">Nothing in your plan.</p>`}
      ${row.carry > 0.5 ? html`<p class="bg-note">Kept from earlier months: ${money(row.carry)}</p>` : row.carry < -0.5 ? html`<p class="bg-note">Spent ahead from the pot in earlier months: ${money(-row.carry)}</p>` : ''}
    </section>`;
    const TX_MAX = 6;
    const tx = r.covered ? html`<section class="bg-sec"><h4>Spent in ${mLong(mi)}</h4>
      ${row.txns.length ? html`<ul class="bg-list">${row.txns.slice(0, TX_MAX).map(t => html`<li><span class="bg-date">${fmtDate(t.date)}</span><span class="bg-tx" translate="no">${t.name}</span><span class="bg-amt${t.amount < 0 ? ' pos' : ''}">${t.amount < 0 ? '+' + exact(-t.amount) : exact(t.amount)}</span></li>`)}</ul>` : html`<p class="bg-note">No transactions in this category yet.</p>`}
      ${row.txns.length ? html`<button type="button" class="btn small ghost" data-action="bg-bank" data-cat="${row.name}" data-ym="${r.ym}">${row.txns.length > TX_MAX ? `See all ${row.txns.length} on Bank` : 'See them on Bank'}</button>` : ''}
    </section>` : '';
    const how = bgEditHow(row);
    const editor = bs.edit === row.name ? html`<div class="bg-edit">
        <label for="bgAmt">${how.kind === 'item' ? 'Amount per month' : 'Your budget per month'}</label>
        <input type="text" id="bgAmt" inputmode="decimal" data-fmt="money" data-dec="2" autocomplete="off" value="${fmtInputNum(how.kind === 'item' ? how.amount : row.source === 'budget' ? row.budget : row.planned, 2)}">
        <span class="ag-actions"><button type="button" class="btn small primary" data-action="bg-save" data-cat="${row.name}">Save</button><button type="button" class="btn small ghost" data-action="bg-cancel">Cancel</button></span>
        <small>${how.kind === 'item' ? 'This changes the item in your plan.' : row.items.length ? 'One budget for the whole category. Your plan stays as it is.' : 'One budget for the whole category, every month.'}</small>
      </div>` : '';
    const acts = bs.edit === row.name ? '' : html`<div class="bg-acts"><button type="button" class="btn small" data-action="bg-edit" data-cat="${row.name}">Change budget</button>${row.source === 'budget' && row.items.length ? html`<button type="button" class="btn small ghost" data-action="bg-plan" data-cat="${row.name}">Use my plan instead</button>` : ''}</div>`;
    return html`<div class="bg-more">${plan}${tx}${acts}${editor}</div>`;
  }
  // how "Change budget" works for a category: one plain item in the plan changes that item; anything else sets your own
  // budget for the category; an item with amounts per year or a few payments a year opens its window
  function bgEditHow(row) {
    if (row.source === 'plan' && row.items.length === 1) {
      const x = row.items[0], it = state.items.find(i => i.id === x.id);
      if (!it || it.kind === 'event' || it.kind === 'goal') return { kind: 'budget' };
      const simple = it.kind === 'once' || (!E.yearAmountsOf(it).length && !E.payMonthsOf(it).length && !(EVERY[it.every] && +it.every > 1));
      return simple ? { kind: 'item', id: it.id, name: it.name || '', amount: x.amount } : { kind: 'open', id: it.id };
    }
    return { kind: 'budget' };
  }
  export function renderBudgets(c) {
    const card = $('#budgetsCard');
    if (!card || !c) return;
    const bs = bgState(), R = bgRange(c);
    if (bs.mi == null || bs.mi < R.first || bs.mi > R.last) bs.mi = NOW_I >= R.first && NOW_I <= R.last ? NOW_I : c.S;
    const mi = bs.mi, r = budgetsOf(mi), isNow = mi === NOW_I;
    if (bs.open && !r.rows.some(x => x.name === bs.open)) { bs.open = ''; bs.edit = ''; }
    const t = r.total;
    const sub = r.when === 'future' ? 'What your plan has per category. Your spending shows once the month starts.'
      : r.final ? 'This month is over: what you spent per category, against your budgets.'
      : 'What you spent per category, against your plan. The line in a bar is where you would be by now.';
    const head = html`<div class="card-head"><div><h2>Budgets</h2><p class="sub">${sub}</p></div>
      <div class="cf-when bg-when">
        <button type="button" class="btn icon cf-step" data-action="bg-step" data-d="-1" aria-label="Previous"${mi > R.first ? '' : raw(' disabled')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 6l-6 6 6 6"/></svg></button>
        <h3 class="bg-label" translate="no">${mLong(mi)}</h3>
        <button type="button" class="btn icon cf-step" data-action="bg-step" data-d="1" aria-label="Next"${mi < R.last ? '' : raw(' disabled')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.5 6l6 6-6 6"/></svg></button>
        ${!isNow && NOW_I >= R.first && NOW_I <= R.last ? html`<button type="button" class="btn small ghost" data-action="bg-now">This month</button>` : ''}
      </div></div>`;
    if (!r.rows.length && !r.others.length) {
      card.innerHTML = html`${head}<div class="bg-empty"><p><b>No spending planned in ${mLong(mi)}.</b></p><p class="sub">Add your everyday costs, like groceries, eating out or transport, as regular costs. Each category gets a budget here.</p><button type="button" class="btn small primary" data-action="bl-add">Add a regular cost</button></div>`;
      return;
    }
    const sum = r.covered ? html`<div class="rv-mini bg-mini">
        <span>Spent <b>${money(t.spent)}</b></span><span>Budget <b>${money(t.available)}</b></span>
        <span>${t.left < -0.5 ? html`Over budget <b class="neg">${money(-t.left)}</b>` : r.final ? html`Not spent <b>${money(t.left)}</b>` : html`Still to spend <b>${money(t.left)}</b>`}</span>
        ${r.when === 'now' ? html`<span>${r.daysLeft === 1 ? 'Last day of the month' : `${r.daysLeft} days to go`}</span>` : ''}
        ${t.over ? html`<span class="neg">${t.over === 1 ? '1 category over budget' : `${t.over} categories over budget`}</span>` : ''}
      </div>` : '';
    // no bank data, none for this month yet, or only part of it
    let note = '';
    if (!r.hasBank) note = html`<div class="bg-bank-note"><p><b>See what you really spend.</b> Import a bank statement and each budget fills up with what you spent in that category.</p><button type="button" class="btn small primary" data-action="start-bank">Import a bank statement</button></div>`;
    else if (!r.covered && r.when !== 'future') note = html`<div class="bg-bank-note"><p>No bank transactions for ${mLong(mi)} yet. Your bank goes up to ${fmtDate(r.bankTo)}.</p><button type="button" class="btn small" data-action="start-bank">Import a newer statement</button></div>`;
    else if (r.covered && !r.final && r.asOf < todayIso()) note = html`<div class="bg-bank-note bg-asof"><p>Your bank goes up to ${fmtDate(r.asOf)}, so this counts what you spent until then.</p><button type="button" class="btn small ghost" data-action="start-bank">Import a newer statement</button></div>`;
    const others = r.covered && r.others.length ? html`<div class="bg-others"><span>Spent without a budget:</span>${r.others.slice(0, 6).map(o => html`<button type="button" class="chip bg-other" data-action="bg-bank" data-cat="${o.name}" data-ym="${r.ym}">${catLabel(o.name)} <span>${money(o.spent)}</span></button>`)}</div>` : '';
    const types = bgTypesHtml(typesOf(mi, r));
    card.innerHTML = html`${head}${sum}${note}${types}<ul class="bg-rows">${r.rows.map(row => bgRowHtml(row, r))}</ul>${others}`;
    if (bs.edit) { const inp = $('#bgAmt'); if (inp) { inp.focus(); inp.select(); } }
  }
  const bgRedraw = () => renderBudgets(state.c);
  onAction('bg-step', b => {
    const bs = bgState();
    bs.mi = (bs.mi == null ? NOW_I : bs.mi) + (+b.dataset.d);
    bs.open = ''; bs.edit = '';
    bgRedraw();
    const again = $(`#budgetsCard [data-action="bg-step"][data-d="${b.dataset.d}"]`); if (again && !again.disabled) again.focus();
  });
  onAction('bg-now', () => { const bs = bgState(); bs.mi = NOW_I; bs.open = ''; bs.edit = ''; bgRedraw(); });
  onAction('bg-open', b => {
    const bs = bgState(), k = b.dataset.cat;
    bs.open = bs.open === k ? '' : k; bs.edit = '';
    bgRedraw();
    const again = $(`#budgetsCard .bg-row[data-cat="${CSS.escape(k)}"] .bg-top`); if (again) again.focus();
  });
  onAction('bg-edit', b => {
    const k = b.dataset.cat, row = budgetsOf(bgState().mi).rows.find(x => x.name === k);
    if (!row) return;
    const how = bgEditHow(row);
    if (how.kind === 'open') { openEdit(how.id); return; }
    bgState().edit = k;
    bgRedraw();
  });
  onAction('bg-cancel', () => { bgState().edit = ''; bgRedraw(); });
  onAction('bg-save', b => {
    const k = b.dataset.cat, bs = bgState(), row = budgetsOf(bs.mi).rows.find(x => x.name === k), inp = $('#bgAmt');
    if (!row || !inp) return;
    const v = Math.round(pa(inp.value) * 100) / 100;
    if (!(v >= 0)) { toast('Type an amount.'); return; }
    const how = bgEditHow(row);
    bs.edit = '';
    if (how.kind === 'item') {
      const it = state.items.find(x => x.id === how.id);
      if (!it) return;
      // the amount you enter is today's; a yearly increase grows it: work back from the amount in this month
      const ratio = it.kind === 'once' ? 1 : (E.amountAt(it, bs.mi, state.c.S) / +it.amount || 1);
      const amount = Math.round(v / ratio * 100) / 100;
      state.nextLabel = `Changed “${it.name || 'Untitled'}” to ${exact(v)} from Budgets`;
      updatePlan({ items: state.items.map(x => x.id === it.id ? Object.assign({}, x, { amount }) : x) });
      persistLocal(); render();
      toast(MTI18n.t('Updated: your plan counts with {} now.').replace('{}', exact(v)));
      return;
    }
    const budgets = Object.assign({}, settings().categories.budgets);
    if (v > 0) budgets[k] = v; else delete budgets[k];
    state.nextLabel = v > 0 ? `Set the budget for ${k} to ${exact(v)}` : `Removed the budget for ${k}`;
    setCategories({ budgets });
    toast(v > 0 ? MTI18n.t('Budget for {} set to {} a month.').replace('{}', k).replace('{}', exact(v)) : 'Budget removed: your plan counts again.');
  });
  // your own budget off: the plan's amount counts again
  onAction('bg-plan', b => {
    const k = b.dataset.cat, budgets = Object.assign({}, settings().categories.budgets);
    delete budgets[k];
    state.nextLabel = `Removed the budget for ${k}`;
    setCategories({ budgets });
    toast('Budget removed: your plan counts again.');
  });
  // the types are chosen per category, under Income & costs
  onAction('st-types', () => {
    setTab('plan');
    state.kindTab = 'categories';
    render();
    const t = $('#catTable');
    if (t && t.scrollIntoView) t.scrollIntoView({ block: 'start' });
  });
  // the category's transactions on Bank, in that month
  onAction('bg-bank', b => {
    state.actMonth = b.dataset.ym;
    state.actCat = b.dataset.cat;
    renderActuals(state.c);
    setTab('actuals');
    const top = $('#actualsBody');
    if (top && top.scrollIntoView) top.scrollIntoView({ block: 'start' });
  });
