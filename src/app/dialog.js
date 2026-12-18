  import { $, $$, DATE_RE, E, EVERY, LOAN_MODES, LONG_M, NOW, amountAt, dFull, dayOf, goalSchedule, html, idxOr, isTask, isoOf, join, loanSchedule, mIdx, mKey, mLong, mMid, num, okMonth, pad2, payMonthsOf, raw, recurAmounts, todayIso, yearAmountsOf } from './core.js';
  import { ASSET_TYPES, EV_TYPES, KINDS } from './info.js';
  import { helpBtn } from './help-texts.js';
  import { exact, fmtInputNum, money, pa, parseAmount, settings, state } from './state.js';
  import { accounts, acctOptions, acctValue, manyOf, multiAccounts } from './accounts.js';
  import { clearEditPills } from './focus.js';
  import { allCategories } from './bank.js';
  import { CAL_ICON, pickBtnHtml } from './picker.js';
  import { receiptIds, receiptsBusy, receiptsField, startReceipts } from './purchases.js';
  import { NOTE } from './notes.js';
  /* ---------- dialog ---------- */
  export const dlg = $('#dlg');
  export let editing = null;
  const everyOpts = Object.keys(EVERY).map(k => [k, EVERY[k]]).concat([['m', 'In specific months']]);
  const everyVal = it => payMonthsOf(it).length ? 'm' : (it.every || 1);
  // which months a bill is paid in, for installments such as municipal taxes
  function monthsField(it) {
    const on = new Set(payMonthsOf(it));
    return html`<fieldset class="field wide" data-when="every=m"><legend>Paid in${helpBtn('months')}</legend><div class="seg">${MONTH_OPTS.map(([v, t]) => html`<label><input type="checkbox" name="pm" value="${v}"${on.has(+v) ? ' checked' : ''}><span>${t.slice(0, 3)}</span></label>`)}</div></fieldset>`;
  }
  // known amounts per year, for costs that are set again every year
  const yearRow = (y, k) => html`<div class="x-row ya-row"><input type="number" class="ya-year" min="1990" max="2100" step="1" value="${y.year || ''}" placeholder="Year" aria-label="Year"><input type="text" class="x-amt" inputmode="decimal" data-fmt="money" data-dec="2" value="${y.amount ? fmtInputNum(num(y.amount), 2) : ''}" placeholder="Amount per payment" aria-label="Amount per payment that year"><button type="button" class="btn small ghost" data-x="del">Remove</button></div>`;
  function yearsField(it) {
    const rows = yearAmountsOf(it);
    return html`<div class="field wide" data-when="hasGrowth=1"><span>Known amounts per year (optional)${helpBtn('yearly')}</span><small>For car tax, health insurance, municipal or water board taxes: the amount per payment for each year you know. Later years go up by the yearly increase.</small><div class="x-list" id="yaList">${rows.map((y, k) => yearRow(y, k))}</div><div><button type="button" class="btn small" data-x="ya-add">Add a year</button></div></div>`;
  }
  const readYears = () => $$('#yaList .ya-row', dlg).map(r => ({ year: Math.round(num(r.querySelector('.ya-year').value)), amount: Math.round(pa(r.querySelector('.x-amt').value) * 100) / 100 })).filter(y => y.year > 1900 && y.amount > 0);
  const readMonths = () => $$('input[name="pm"]:checked', dlg).map(x => +x.value);
  // Dutch costs that are set again every year; amounts are left for you to fill in
  export const NL_TEMPLATES = {
    mrb: { name: 'Motorrijtuigenbelasting (car tax)', category: 'Car & transport', every: 3, growth: 4, growthMonth: 1 },
    zvw: { name: 'Zorgverzekering (health insurance)', category: 'Insurance', every: 1, growth: 5, growthMonth: 1 },
    gem: { name: 'Gemeentelijke belastingen (OZB, afval, riool)', category: 'Housing', payMonths: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11], growth: 5, growthMonth: 1 },
    ws: { name: 'Waterschapsbelasting (water board)', category: 'Housing', payMonths: [3, 4, 5, 6, 7, 8, 9, 10], growth: 6, growthMonth: 1 },
    er: { name: 'Eigen risico (health deductible)', category: 'Health', every: 12, growth: 0, growthMonth: 1 },
  };
  function fInput(id, label, value, o) {
    o = o || {};
    let type = o.type || 'text', attrs = '', v = value == null ? '' : value;
    if (type === 'money') {
      type = 'text';
      const dec = o.dec == null ? 2 : o.dec;
      attrs = html` inputmode="decimal" data-fmt="money" data-dec="${dec}"`;
      v = v === '' ? '' : fmtInputNum(num(v), dec);
    } else if (type === 'int') {
      type = 'number';
      attrs = html` step="1" min="${o.min == null ? 1 : o.min}"${o.max ? html` max="${o.max}"` : ''} inputmode="numeric"`;
    } else if (type === 'month') attrs = raw(' placeholder="YYYY-MM"');
    return html`<label class="field${o.wide ? ' wide' : ''}" for="f-${id}"${o.when ? html` data-when="${o.when}"` : ''}><span>${label}${o.help ? helpBtn(o.help) : ''}</span><input id="f-${id}" name="${id}" type="${type}" value="${v}"${attrs}${o.ph ? html` placeholder="${o.ph}"` : ''}${o.list ? html` list="${o.list}"` : ''} autocomplete="off">${o.hint ? html`<small>${o.hint}</small>` : ''}</label>`;
  }
  function fSelect(id, label, value, opts, o) {
    o = o || {};
    return html`<label class="field${o.wide ? ' wide' : ''}" for="f-${id}"${o.when ? html` data-when="${o.when}"` : ''}><span>${label}${o.help ? helpBtn(o.help) : ''}</span><select id="f-${id}" name="${id}">${opts.map(([v, t]) => html`<option value="${v}"${String(v) === String(value) ? ' selected' : ''}>${t}</option>`)}</select></label>`;
  }
  function fSeg(id, label, value, opts, o) {
    o = o || {};
    return html`<fieldset class="field wide"${o.when ? html` data-when="${o.when}"` : ''}><legend>${label}${o.help ? helpBtn(o.help) : ''}</legend><div class="seg">${opts.map(([v, t]) => html`<label><input type="radio" name="${id}" value="${v}"${String(v) === String(value) ? ' checked' : ''}><span>${t}</span></label>`)}</div></fieldset>`;
  }
  function catList() {
    const hidden = new Set(settings().categories.hidden);
    return html`<datalist id="catList">${allCategories().filter(k => !hidden.has(k)).map(c => html`<option value="${c}"></option>`)}</datalist>`;
  }
  const isoDate = (month, day) => okMonth(month) ? month + '-' + pad2(day || 1) : '';
  const whenVal = it => okMonth(it.month) ? (dayOf(it) ? isoDate(it.month, dayOf(it)) : it.month) : '';
  function fPick(id, label, value, kind, o) {
    o = o || {};
    return html`<label class="field${o.wide ? ' wide' : ''}" for="f-${id}"${o.when ? html` data-when="${o.when}"` : ''}><span>${label}${o.help ? helpBtn(o.help) : ''}</span>${pickBtnHtml('f-' + id, id, value, kind, o)}${o.hint ? html`<small>${o.hint}</small>` : ''}${o.extra || ''}</label>`;
  }
  function fCheck(id, label, on, o) {
    o = o || {};
    return html`<label class="field wide check" for="f-${id}"${o.when ? html` data-when="${o.when}"` : ''}><input type="checkbox" id="f-${id}" name="${id}"${on ? ' checked' : ''}><span>${label}${o.help ? helpBtn(o.help) : ''}${o.hint ? html`<small class="check-hint">${o.hint}</small>` : ''}</span></label>`;
  }
  const impField = it => fCheck('important', 'Important: mark this everywhere', !!it.important, { help: 'important' });
  const MONTH_OPTS = Array.from({ length: 12 }, (_, m) => [String(m + 1), LONG_M.format(new Date(2000, m, 15)).replace(/\s*\d+$/, '')]);
  const potOptions = () => state.items.filter(x => x.kind === 'expense' && x.pot && x.active !== false).map(x => ['pot:' + x.id, x.name + ' (budget pot)']);
  // where a one-time item or an agenda cost is paid from or into: your accounts (by name when you have several) or a pot
  const accountOptions = () => (multiAccounts() ? acctOptions() : [['current', 'Current account'], ['savings', 'Savings']]).concat(potOptions());
  const onceAcct = a => {
    if (a && a.startsWith('pot:')) return a;
    const id = acctValue(a, null);
    if (multiAccounts()) return id;
    return (accounts().find(x => x.id === id) || {}).type === 'savings' ? 'savings' : 'current';
  };
  const readOnceAcct = a => a.startsWith('pot:') || a === 'savings' || accounts().some(x => x.id === a) ? a : 'current';
  // several accounts (0.33): which one, only asked when there is more than one of the kind
  const acctField = (id, label, val, type) => manyOf(type) ? fSelect(id, label, acctValue(val, type), acctOptions(type)) : '';
  const readAcct = (out, v, id) => { const x = v(id); if (x && accounts().some(a => a.id === x)) out[id] = x; };
  const dayFields = (it, label, hint) => join([
    fPick('day', label || 'Day of the month (optional)', dayOf(it) || '', 'dom', { ph: 'Any day', hint: hint || 'Leave empty if it has no fixed day', help: 'daily' }),
    // a new item moves to the next working day by default; a saved item keeps what it has
    fSelect('weekend', 'If that day is a weekend', it.weekend || (it.id ? '' : 'after'), [['', 'Keep the day'], ['before', 'Move to the working day before'], ['after', 'Move to the working day after']], { help: 'weekend', when: 'day!=' }),   // only once a day is picked
  ]);
  const growthFields = it => join([
    // optional: most items never change, so the yearly fields only show when switched on
    fCheck('hasGrowth', 'Changes every year', !!num(it.growth) || yearAmountsOf(it).length > 0, { help: 'growth', hint: 'For rent indexation, a raise or rising insurance. Applies from next year on.' }),
    fInput('growth', 'Yearly increase (%)', it.growth == null ? '' : it.growth, { type: 'money', dec: 2, when: 'hasGrowth=1' }),
    fSelect('growthMonth', 'Increase each', it.growthMonth || 1, MONTH_OPTS, { when: 'hasGrowth=1' }),
  ]);
  function extraRow(e, k) {
    return html`<div class="x-row"><button type="button" class="pick" id="xm-${k}" name="xm-${k}" value="${e.month || ''}" data-pk="month" data-ph="Month" aria-haspopup="dialog" aria-label="Month of this extra repayment"><span class="pv${okMonth(e.month) ? '' : ' ph'}">${okMonth(e.month) ? mMid(mIdx(e.month)) : 'Month'}</span>${CAL_ICON}</button><input type="text" class="x-amt" inputmode="decimal" data-fmt="money" data-dec="2" value="${e.amount ? fmtInputNum(num(e.amount), 2) : ''}" placeholder="Amount" aria-label="Amount of this extra repayment"><button type="button" class="btn small ghost" data-x="del">Remove</button><div class="x-rest-line" hidden><button type="button" class="linkbtn x-rest" data-x="rest"></button><small class="x-note"></small></div></div>`;
  }
  // a debt paid back in custom parts: a date (or a whole month), an amount, and what is left after it
  function partRow(p, k) {
    const v = p && okMonth(p.month) ? (p.day ? isoDate(p.month, p.day) : p.month) : '';
    return html`<div class="x-row dp-row">${pickBtnHtml('dp-' + k, 'dp-' + k, v, 'date', { whole: true, ph: 'Date' })}<input type="text" class="x-amt" inputmode="decimal" data-fmt="money" data-dec="2" value="${p && p.amount ? fmtInputNum(num(p.amount), 2) : ''}" placeholder="Amount" aria-label="Amount of this payment"><button type="button" class="btn small ghost" data-x="del">Remove</button><small class="dp-left"></small></div>`;
  }
  const readParts = () => $$('#dpList .dp-row', dlg).map(r => {
    const d = r.querySelector('.pick').value, amount = pa(r.querySelector('.x-amt').value);
    const o = { amount: Math.round(amount * 100) / 100 };
    if (DATE_RE.test(d)) { o.month = d.slice(0, 7); o.day = +d.slice(8, 10); } else if (okMonth(d)) o.month = d; else o.month = '';
    return o;
  });
  /* a purchase: where you bought it, the warranty, the return window, receipts and notes (purchases.js) */
  const PURCHASE_HINT = 'Something you bought. It counts as one-time spending in your plan, with the store, the receipt and the warranty kept with it. You get a reminder before the warranty or the return window ends.';
  const quickDates = (field, opts) => html`<span class="pq">${opts.map(([k, n, t]) => html`<button type="button" class="pq-btn" data-pq="${field}" data-${k}="${n}">${t}</button>`)}</span>`;
  function purchaseFields(it) {
    const p = it.purchase || {}, when = 'dir=out&isPurchase=1';
    const stores = Array.from(new Set(state.items.filter(E.isPurchase).map(x => x.purchase.store).filter(Boolean))).sort();
    return join([
      fInput('store', 'Where (store or website)', p.store, { ph: 'Electronics store', list: 'storeList', when }),
      fPick('warrantyUntil', 'Warranty until (optional)', p.warrantyUntil || '', 'date', { clear: true, ph: 'No warranty', when, extra: quickDates('warrantyUntil', [['months', 12, '1 year'], ['months', 24, '2 years'], ['months', 36, '3 years']]) }),
      fPick('returnBy', 'Return by (optional)', p.returnBy || '', 'date', { clear: true, ph: 'Not set', when, extra: quickDates('returnBy', [['days', 14, '14 days'], ['days', 30, '30 days']]) }),
      receiptsField(when),
      html`<label class="field wide" for="f-notes" data-when="${when}"><span>Notes (optional)</span><textarea id="f-notes" name="notes" dir="auto" rows="2" maxlength="1000" placeholder="Serial number, size, colour, what was agreed">${p.notes || ''}</textarea></label>`,
      html`<datalist id="storeList">${stores.map(x => html`<option value="${x}"></option>`)}</datalist>`,
    ]);
  }
  function readPurchase(c) {
    const { out, errs, v, formVal } = c;
    const bought = out.month ? out.month + '-' + pad2(out.day || 1) : '';
    const date = (k, label) => { const s = v(k); if (s && !(DATE_RE.test(s) && E.addDays(s, 0) === s)) { errs.push(`\u201c${label}\u201d isn\u2019t a date.`); return ''; } return s; };
    const w = date('warrantyUntil', 'Warranty until'), r = date('returnBy', 'Return by');
    if (w && bought && w < bought) errs.push('The warranty can\u2019t end before the day you bought it.');
    if (r && bought && r < bought) errs.push('The last day to return it can\u2019t be before the day you bought it.');
    if (receiptsBusy()) errs.push('Wait a moment: a receipt is still being added.');
    out.purchase = E.normPurchase({ store: v('store'), notes: formVal('notes'), warrantyUntil: w, returnBy: r, files: receiptIds() });
  }
  let xSeq = 0;
  // the part of reading an income, expense or saving that they share; `extra` runs after the dates are read
  function readRecurring(c, extra) {
    const { out, errs, v, formVal, amount, month, dayOpt, growthOpt } = c;
    out.amount = amount('amount', 'Amount');
    if (v('every') === 'm') {
      out.every = 1;
      out.payMonths = readMonths();
      if (!out.payMonths.length) errs.push('Pick at least one month it is paid in.');
    } else out.every = +v('every') || 1;
    const years = formVal('hasGrowth') === '1' ? readYears() : [];
    if (years.length) out.yearAmounts = years;
    if ($$('#yaList .ya-row', dlg).some(r => pa(r.querySelector('.x-amt').value) > 0 && !(num(r.querySelector('.ya-year').value) > 1900))) errs.push('Enter the year for each known yearly amount.');
    out.start = month('start', 'First month');
    out.end = month('end', 'Last month', true);
    if (out.start && out.end && mIdx(out.end) < mIdx(out.start)) errs.push('The last month can\u2019t be before the first month.');
    extra();
    dayOpt();
    if (formVal('hasGrowth') === '1') growthOpt();
  }
  // each kind of item in one place: the fields of its window (`fields`) and how they are read back into an item (`read`)
  const KIND_FORMS = {
    income: {
      fields: (it, { S }) => join([
        fInput('name', 'Name', it.name, { wide: true, ph: 'Salary (net)' }),
        fInput('amount', 'Amount', it.amount, { type: 'money' }),
        fSelect('every', 'How often', everyVal(it), everyOpts),
        monthsField(it),
        fPick('start', 'First month', it.start || S, 'month'),
        fPick('end', 'Last month (optional)', it.end, 'month', { clear: true, ph: 'Keeps going' }),
        dayFields(it, '', 'For example the 24th when your salary arrives'),
        acctField('account', 'Paid into', it.account, 'current'),
        growthFields(it),
        raw('<p class="calc-note" id="recurCalc"></p>'),
        impField(it),
      ]),
      read: c => readRecurring(c, () => { readAcct(c.out, c.v, 'account'); }),
    },
    expense: {
      fields: (it, { S }) => join([
        fInput('name', 'Name', it.name, { ph: 'Lease car' }),
        fInput('category', 'Category', it.category, { list: 'catList', ph: 'Car & transport' }),
        fInput('amount', 'Amount', it.amount, { type: 'money' }),
        fSelect('every', 'How often', everyVal(it), everyOpts),
        monthsField(it),
        fPick('start', 'First month', it.start || S, 'month'),
        fPick('end', 'Last month (optional)', it.end, 'month', { clear: true, ph: 'Keeps going', hint: 'For example when a lease or contract ends' }),
        dayFields(it),
        acctField('account', 'Paid from', it.account, 'current'),
        fCheck('spread', 'Spread over the month, day by day (for groceries, energy, eating out, transport). Only used when no day is set.', it.id ? E.spreads(Object.assign({ kind: 'expense' }, it, { day: undefined })) : it.spread === true, { help: 'daily' }),   // off for a new item
        growthFields(it),
        yearsField(it),
        raw('<p class="calc-note" id="recurCalc"></p>'),
        fCheck('pot', 'Budget pot: keep what isn\u2019t spent (for travel, furniture\u2026). Pay from it with one-time items or agenda costs.', !!it.pot, { help: 'pot' }),
        impField(it),
        catList(),
      ]),
      read: c => {
        const { out, v, formVal } = c;
        readRecurring(c, () => {
          out.category = (v('category') || 'Other').slice(0, 60); if (formVal('pot') === '1') out.pot = true; out.spread = formVal('spread') === '1';
          readAcct(out, v, 'account');
        });
      },
    },
    saving: {
      fields: (it, { S }) => join([
        fInput('name', 'Name', it.name, { wide: true, ph: 'Emergency buffer' }),
        fInput('amount', 'Amount', it.amount, { type: 'money' }),
        // with several accounts, a transfer goes from any of them to any other (0.33)
        multiAccounts() ? fSelect('account', 'From', acctValue(it.account, null), acctOptions()) : '',
        multiAccounts() ? fSelect('toAccount', 'To', acctValue(it.toAccount || 'savings', null), acctOptions()) : '',
        fSelect('every', 'How often', everyVal(it), everyOpts),
        monthsField(it),
        fPick('start', 'First month', it.start || S, 'month'),
        fPick('end', 'Last month (optional)', it.end, 'month', { clear: true, ph: 'Keeps going' }),
        dayFields(it),
        growthFields(it),
        raw('<p class="calc-note" id="recurCalc"></p>'),
        impField(it),
      ]),
      read: c => readRecurring(c, () => {
        readAcct(c.out, c.v, 'account'); readAcct(c.out, c.v, 'toAccount');
        if (c.out.account && c.out.account === c.out.toAccount) c.errs.push('Pick two different accounts.');
      }),
    },
    loan: {
      fields: (it, { S }) => {
        const extras = Array.isArray(it.extras) ? it.extras : [];
        return join([
          fInput('name', 'Name', it.name, { wide: true, ph: 'Mortgage' }),
          fSeg('mode', 'Type of loan', LOAN_MODES.includes(it.mode) ? it.mode : 'balance', [['balance', 'Fixed payment'], ['linear', 'Linear'], ['interest', 'Interest only'], ['until', 'Payments until a month']], { help: 'loantype' }),
          fInput('payment', 'Monthly payment', it.payment, { type: 'money', when: 'mode=balance|until' }),
          fInput('balance', 'Outstanding balance', it.balance, { type: 'money', when: 'mode=balance|linear|interest', hint: 'What you still owe at the first payment, or today if the loan is already running' }),
          fInput('original', 'Original loan amount (optional)', it.original, { type: 'money', hint: 'What you borrowed at the start, if the loan began before this plan. Only used to show your progress.' }),
          fInput('rate', 'Interest rate per year (%)', it.rate == null ? '' : it.rate, { type: 'money', dec: 3, when: 'mode=balance|linear|interest', hint: 'Use 0 if it\u2019s interest-free' }),
          fPick('end', 'Last payment month', it.end, 'month', { clear: true, ph: 'Not set', when: 'mode=until|linear|interest', hint: 'Interest only: the month you repay the whole balance (leave empty if not planned)' }),
          fPick('start', 'First payment', it.start || S, 'month', { hint: 'In the past for a loan that is already running' }),
          fSeg('balanceFrom', 'The outstanding balance is what you owe', it.balanceFrom === 'start' ? 'start' : 'now', [['now', 'Today'], ['start', 'At the first payment']], { when: 'mode=balance|linear|interest' }),
          dayFields(it, 'Payment day (optional)', 'The day of the month the installment is taken'),
          acctField('account', 'Paid from', it.account, 'current'),
          html`<div class="field wide" data-when="mode=balance|linear|interest"><span>Extra repayments (optional)${helpBtn('extras')}</span><small>Pay off faster. The page shows how much sooner and how much interest you save.</small></div>`,
          fInput('extraMonthly', 'Extra each month', it.extraMonthly, { type: 'money', when: 'mode=balance|linear|interest' }),
          fPick('extraFrom', 'Starting', it.extraFrom || it.start || S, 'month', { when: 'mode=balance|linear|interest' }),
          html`<div class="field wide" data-when="mode=balance|linear|interest"><span>One-off extra repayments</span><div class="x-list" id="xList">${extras.map(e => extraRow(e, xSeq++))}</div><div><button type="button" class="btn small" data-x="add">Add a one-off repayment</button></div></div>`,
          raw('<p class="calc-note" id="loanCalc" data-when="mode=balance|linear|interest"></p>'),
          raw('<p class="calc-note" id="untilHint" data-when="mode=until">To pay off early, set an earlier last payment month.</p>'),
          fCheck('recv', 'The loan money comes into my account', !!it.received, { hint: 'Adds the money as money in on that date. The repayments stay as they are.' }),
          fPick('recvWhen', 'When it comes in', it.received ? whenVal(it.received) : '', 'date', { whole: true, when: 'recv=1', ph: 'Date' }),
          fInput('recvAmount', 'Amount that comes in', it.received && it.received.amount ? it.received.amount : '', { type: 'money', when: 'recv=1', ph: 'The loan balance' }),
          fCheck('nodebt', 'Leave out of debt totals (for example a mortgage). Its payments still count as money out.', !!it.excludeDebt),
          impField(it),
        ]);
      },
      read: c => {
        const { out, errs, v, formVal, amount, optAmount, month, dayOpt } = c;
        out.mode = LOAN_MODES.includes(v('mode')) ? v('mode') : 'balance';
        out.start = month('start', 'First payment');
        if (v('balanceFrom') === 'start') out.balanceFrom = 'start';
        readAcct(out, v, 'account');
        dayOpt();
        if (out.mode === 'balance' || out.mode === 'until') out.payment = amount('payment', 'Monthly payment');
        if (out.mode !== 'until') {
          out.balance = amount('balance', 'Outstanding balance');
          const r = parseAmount(v('rate'));
          out.rate = Number.isFinite(r) && r >= 0 ? Math.round(r * 1000) / 1000 : 0;
          const x = optAmount('extraMonthly');
          if (x) { out.extraMonthly = x; const f = month('extraFrom', 'Starting', true); if (f) out.extraFrom = f; }
          const extras = readExtras();
          if (extras.length) out.extras = extras;
          if ($$('#xList .x-row', dlg).some(r => !okMonth(r.querySelector('.pick').value) && pa(r.querySelector('.x-amt').value) > 0)) errs.push('Pick a month for each one-off extra repayment.');
        }
        if (out.mode === 'until' || out.mode === 'linear') out.end = month('end', 'Last payment month');
        if (out.mode === 'interest') out.end = month('end', 'Last payment month', true);
        if (out.start && out.end && mIdx(out.end) < mIdx(out.start)) errs.push('The last payment can\u2019t be before the first payment.');
        if (!out.end) delete out.end;
        if (formVal('nodebt') === '1') out.excludeDebt = true;
        { const o = optAmount('original'); if (o > 0) out.original = o; }
        if (formVal('recv') === '1') {
          const w = v('recvWhen'), r = {};
          if (DATE_RE.test(w) && !Number.isNaN(new Date(w).getTime())) { r.month = w.slice(0, 7); r.day = +w.slice(8, 10); }
          else if (okMonth(w)) r.month = w;
          else errs.push('Pick when the loan money comes in.');
          r.amount = optAmount('recvAmount') || out.balance || 0;
          if (!(r.amount > 0)) errs.push('Enter the amount that comes in.');
          else if (r.month) out.received = r;
        }
      },
    },
    debt: {
      fields: (it, { S }) => join([
        fInput('name', 'Who or what', it.name, { wide: true, ph: 'Borrowed from family' }),
        fInput('amount', 'Amount you still owe', it.amount, { type: 'money' }),
        fInput('original', 'Original amount (optional)', it.original, { type: 'money', hint: 'What it was at the start, if you already paid part of it. Only used to show your progress.' }),
        fSeg('plan', 'How you\u2019ll pay it back', it.plan === 'split' || it.plan === 'custom' ? 'parts' : it.plan || 'lump', [['lump', 'In one go'], ['parts', 'In parts'], ['later', 'Not decided yet']]),
        fSeg('partsMode', 'In parts', it.plan === 'custom' ? 'custom' : 'equal', [['equal', 'Equal per month'], ['custom', 'Custom']], { when: 'plan=parts' }),
        fPick('when', 'Payment date', whenVal(it) || S, 'date', { whole: true, when: 'plan=lump||plan=parts&partsMode=equal', hint: 'Pick a day, or choose \u201cWhole month\u201d', wide: true }),
        fInput('parts', 'Number of payments', it.parts || 3, { type: 'int', min: 2, max: 120, when: 'plan=parts&partsMode=equal', hint: 'Paid monthly, starting with the date above' }),
        raw('<p class="calc-note" id="debtEqCalc" data-when="plan=parts&partsMode=equal"></p>'),
        html`<div class="field wide" data-when="plan=parts&partsMode=custom"><span>Payments</span><small>Each payment has a date (a day, or a whole month) and an amount.</small><div class="x-list" id="dpList">${(Array.isArray(it.payments) && it.payments.length ? it.payments : [{}]).map(p => partRow(p, xSeq++))}</div><div><button type="button" class="btn small" data-x="dp-add">Add a payment</button></div></div>`,
        raw('<p class="calc-note" id="debtCustCalc" data-when="plan=parts&partsMode=custom"></p>'),
        acctField('account', 'Paid from', it.account, 'current'),
        fCheck('nodebt', 'Leave out of debt totals and the debt chart. Its payments still count as money out.', !!it.excludeDebt),
        impField(it),
      ]),
      read: c => {
        const { out, errs, v, formVal, amount, optAmount, whenValue } = c;
        if (formVal('nodebt') === '1') out.excludeDebt = true;
        out.amount = amount('amount', 'Amount you still owe');
        readAcct(out, v, 'account');
        { const o = optAmount('original'); if (o > out.amount) out.original = o; }
        const ui = ['lump', 'parts', 'later'].includes(v('plan')) ? v('plan') : 'lump';
        out.plan = ui === 'parts' ? (v('partsMode') === 'custom' ? 'custom' : 'split') : ui;
        if (out.plan === 'custom') {
          const rows = readParts();
          if (rows.some(p => p.amount > 0 && !p.month)) errs.push('Pick a date for each payment.');
          const list = rows.filter(p => p.month && p.amount > 0);
          if (!list.length) errs.push('Add at least one payment with a date and an amount.');
          list.sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0) || (a.day || 0) - (b.day || 0));
          const total = list.reduce((a, p) => a + p.amount, 0);
          if (total > out.amount + 0.005) errs.push(`The payments add up to ${money(total - out.amount)} more than the debt.`);
          out.payments = list.map(p => p.day ? { month: p.month, day: p.day, amount: p.amount } : { month: p.month, amount: p.amount });
        } else if (out.plan !== 'later') whenValue('Payment date');
        if (out.plan === 'split') {
          const p = Math.round(num(v('parts')));
          if (!(p >= 2 && p <= 120)) errs.push('Use between 2 and 120 payments.');
          out.parts = p;
        }
      },
    },
    once: {
      // a purchase is a one-time item with details: where, notes, warranty, return by and receipts (purchases.js)
      fields: (it, { S }) => join([
        fSeg('dir', 'Direction', it.dir || 'out', [['out', 'Money out'], ['in', 'Money in']]),
        fInput('name', it.purchase ? 'What you bought' : 'Name', it.name, { ph: it.purchase ? 'Washing machine' : 'New sofa' }),
        fInput('amount', 'Amount', it.amount, { type: 'money' }),
        fPick('when', 'When', whenVal(it) || S, 'date', { whole: true, hint: 'Pick a day, or choose \u201cWhole month\u201d' }),
        raw('<p class="field wide warn-text first-day-hint" id="firstDayHint" role="status" hidden></p>'),
        fInput('category', 'Category', it.category, { list: 'catList', ph: 'Furniture & home', when: 'dir=out' }),
        fSelect('account', 'Account', onceAcct(it.account), accountOptions()),
        fCheck('isPurchase', 'A purchase: keep where you bought it, the receipt and the warranty', !!it.purchase, { when: 'dir=out' }),
        purchaseFields(it),
        impField(it),
        catList(),
      ]),
      read: c => {
        const { out, v, formVal, amount, whenValue } = c;
        out.dir = v('dir') === 'in' ? 'in' : 'out';
        out.amount = amount('amount', 'Amount');
        whenValue('When');
        out.account = readOnceAcct(v('account'));
        if (out.dir === 'out') out.category = (v('category') || 'Other').slice(0, 60);
        if (out.dir === 'out' && formVal('isPurchase') === '1') readPurchase(c);
      },
    },
    goal: {
      fields: (it, { S }) => join([
        fInput('name', 'Name', it.name, { wide: true, ph: 'New car' }),
        fInput('target', 'Target amount', it.target, { type: 'money', help: 'goal' }),
        fPick('deadline', 'Reach it by', it.deadline || mKey(mIdx(S) + 11), 'month'),
        fInput('have', 'Already saved for it', it.have, { type: 'money', hint: 'This is part of your savings balance already', when: 'follow!=1' }),
        fInput('monthly', 'Set aside per month (optional)', it.monthly, { type: 'money', hint: 'Leave empty to set aside exactly what\u2019s needed' }),
        acctField('account', 'Set aside from', it.account, 'current'),
        acctField('toAccount', 'Kept in', it.toAccount, 'savings'),
        fCheck('follow', 'Follow the real balance of the account it\u2019s kept in', !!it.follow, { hint: 'Its progress is what is really in that account: the balance you entered or checked in, and the account\u2019s bank transactions. Goals in the same account share it, the soonest deadline first.' }),
        fCheck('spend', 'Spend it at the deadline (paid from savings)', !!it.spend),
        fInput('category', 'Category of the spending', it.category, { list: 'catList', ph: 'Car & transport', when: 'spend=1' }),
        raw('<p class="calc-note" id="goalFrom" data-when="follow=1"></p><p class="calc-note" id="goalCalc"></p>'),
        impField(it),
        catList(),
      ]),
      read: c => {
        const { out, v, formVal, amount, optAmount, month } = c;
        out.target = amount('target', 'Target amount');
        out.deadline = month('deadline', 'Reach it by');
        const have = optAmount('have'); if (have) out.have = have;
        const mo = optAmount('monthly'); if (mo) out.monthly = mo;
        readAcct(out, v, 'account'); readAcct(out, v, 'toAccount');
        if (formVal('follow') === '1') out.follow = true;
        if (formVal('spend') === '1') { out.spend = true; out.category = (v('category') || 'Savings goal').slice(0, 60); }
      },
    },
    asset: {
      fields: (it, { S }) => join([
        fInput('name', 'Name', it.name, { ph: 'Our home' }),
        fSelect('assetType', 'What it is', ASSET_TYPES[it.assetType] ? it.assetType : 'home', Object.keys(ASSET_TYPES).map(k => [k, ASSET_TYPES[k]])),
        fInput('amount', 'What it is worth', it.amount, { type: 'money', hint: 'Its value now, or when you get it' }),
        fInput('growth', 'Change in value per year (%)', it.growth == null ? '' : it.growth, { type: 'money', dec: 2, hint: 'For example 3 for a home, 5 for investments, −15 for a car. Leave empty if it stays the same.' }),
        fPick('start', 'You have it from (optional)', it.start, 'month', { clear: true, ph: 'Already', hint: 'When you buy it later. Its price is a one-time item or a loan.' }),
        fPick('end', 'Sold in (optional)', it.end, 'month', { clear: true, ph: 'Keep it' }),
        raw('<p class="calc-note" id="assetCalc"></p>'),
      ]),
      read: c => {
        const { out, errs, v, amount, month } = c;
        out.amount = amount('amount', 'What it is worth');
        out.assetType = ASSET_TYPES[v('assetType')] ? v('assetType') : 'other';
        const g = parseAmount(v('growth'));
        if (Number.isFinite(g) && g !== 0) { if (g < -50 || g > 50) errs.push('Use a change in value between \u221250% and 50% a year.'); else out.growth = Math.round(g * 100) / 100; }
        out.start = month('start', 'You have it from', true);
        out.end = month('end', 'Sold in', true);
        if (!out.start) delete out.start;
        if (!out.end) delete out.end;
        if (out.start && out.end && mIdx(out.end) < mIdx(out.start)) errs.push('It can\u2019t be sold before you have it.');
      },
    },
    event: {
      fields: (it, { S }) => join([
        fInput('name', 'Title', it.name, { wide: true, ph: 'Mum\u2019s birthday' }),
        fSelect('type', 'Type', it.type || 'other', Object.keys(EV_TYPES).filter(k => !EV_TYPES[k].auto).map(k => [k, EV_TYPES[k].label])),
        fPick('start', 'Date', it.start || (state.c ? isoOf(Math.floor(state.c.S / 12), state.c.S % 12, 1) : todayIso()), 'date'),
        fPick('end', 'Until (optional)', it.end || '', 'date', { clear: true, ph: 'A single day', hint: 'For trips and holidays that last several days' }),
        fCheck('repeat', 'Repeats every year (birthdays, anniversaries)', it.repeat === 'yearly'),
        fCheck('tentative', 'Not confirmed yet, a possible time', !!it.tentative),
        fCheck('task', 'A task: once you’ve done it, it’s done', isTask(Object.assign({ kind: 'event' }, it)), { hint: 'Like a tax return: Date is when you can start, Until is the deadline. Mark it done and it leaves your overview. A yearly task comes back next year.' }),
        fSelect('remind', 'Remind me', it.remind == null ? '' : String(it.remind), [['', 'No reminder'], ['0', 'On the day'], ['1', '1 day before'], ['3', '3 days before'], ['7', 'A week before'], ['14', '2 weeks before'], ['30', 'A month before'], ['60', '2 months before']]),
        fInput('cost', 'Estimated cost (optional)', it.cost, { type: 'money' }),
        fSelect('costFrom', 'Paid from', onceAcct(it.costFrom), accountOptions()),
        fInput('costCategory', 'Spending category', it.costCategory, { list: 'catList', ph: 'Travel' }),
        fCheck('countCost', 'Count the cost in the plan', it.countCost !== false),
        fInput('note', 'Note (optional)', it.note, { wide: true }),
        catList(),
      ]),
      read: c => {
        const { out, errs, v, formVal, optAmount } = c;
        out.type = EV_TYPES[v('type')] && !EV_TYPES[v('type')].auto ? v('type') : 'other';
        const s = v('start'), e = v('end');
        if (!DATE_RE.test(s)) errs.push('Pick a date for the event.'); else out.start = s;
        if (e) { if (!DATE_RE.test(e)) errs.push('The end date isn\u2019t valid.'); else if (out.start && e < out.start) errs.push('The end can\u2019t be before the start.'); else out.end = e; }
        if (formVal('repeat') === '1') out.repeat = 'yearly';
        if (formVal('tentative') === '1') out.tentative = true;
        if (formVal('task') === '1' || out.type === 'task') {
          out.task = true;
          const old = editing && editing.id && state.items.find(x => x.id === editing.id);
          if (old && Array.isArray(old.doneOn) && old.doneOn.length) out.doneOn = old.doneOn.slice();
        }
        if (/^\d+$/.test(v('remind'))) out.remind = +v('remind');
        const cost = optAmount('cost');
        if (cost) {
          out.cost = cost;
          out.costFrom = readOnceAcct(v('costFrom'));
          out.costCategory = (v('costCategory') || (EV_TYPES[out.type] || EV_TYPES.other).label).slice(0, 60);
          if (formVal('countCost') !== '1') out.countCost = false;
        }
        const note = v('note');
        if (note) out.note = note.slice(0, 200);
      },
    },
  };
  function formFields(kind, it) {
    return KIND_FORMS[kind] ? KIND_FORMS[kind].fields(it, { S: settings().startMonth }) : raw('');
  }
  function formVal(k) {
    const r = dlg.querySelector(`input[name="${k}"][type="radio"]:checked`);
    if (r) return r.value;
    const el = dlg.querySelector('#f-' + k);
    if (!el) return '';
    if (el.type === 'checkbox') return el.checked ? '1' : '';
    return el.value;
  }
  const readExtras = () => $$('#xList .x-row', dlg).map(r => ({ month: r.querySelector('.pick').value, amount: pa(r.querySelector('.x-amt').value) })).filter(e => okMonth(e.month) && e.amount > 0);
  function loanFromForm() {
    return { mode: formVal('mode'), payment: pa(formVal('payment')), balance: pa(formVal('balance')), rate: pa(formVal('rate')), start: formVal('start'), balanceFrom: formVal('balanceFrom'), end: formVal('end'), extraMonthly: pa(formVal('extraMonthly')), extraFrom: formVal('extraFrom'), extras: readExtras() };
  }
  // under each one-off extra repayment: “Pay off the rest: €4,200” (a click fills it in), or that this amount pays the
  // loan off, or that it is paid off by then (asked 2026-11-10)
  function restLines(L) {
    const P = mIdx(settings().startMonth);
    const rows = $$('#xList .x-row', dlg);
    rows.forEach((r, k) => {
      const line = r.querySelector('.x-rest-line');
      if (!line) return;
      const m = r.querySelector('.pick').value, amt = pa(r.querySelector('.x-amt').value);
      const others = rows.filter((_, j) => j !== k).map(x => ({ month: x.querySelector('.pick').value, amount: pa(x.querySelector('.x-amt').value) })).filter(e => okMonth(e.month) && e.amount > 0);
      const res = okMonth(m) ? E.loanRestAt(Object.assign({}, L, { extras: others }), P, mIdx(m)) : null;
      const link = line.querySelector('.x-rest'), note = line.querySelector('.x-note');
      line.hidden = !res;
      if (!res) return;
      const enough = !res.done && amt > 0 && amt >= res.rest - 0.005;
      link.hidden = res.done || enough;
      link.dataset.rest = String(res.rest);
      link.textContent = MTI18n.t(`Pay off the rest: ${exact(res.rest)}`);
      note.textContent = res.done ? MTI18n.t('The loan is paid off by then.') : enough ? MTI18n.t('This pays off the loan.') : '';
    });
  }
  export function updateWhen() {
    $$('[data-when]', dlg).forEach(el => {
      // "k=a|b" shows when k is a or b; "k!=" shows when k is not empty
      el.hidden = !el.dataset.when.split('||').some(alt => alt.split('&').every(cond => { const neg = cond.includes('!='), [k, v] = cond.split(neg ? '!=' : '='), hit = v.split('|').includes(formVal(k)); return neg ? !hit : hit; }));
    });
    // money out without a day counts on the 1st; in a plan that starts later that month (after a check-in), the 1st is
    // before the start, so it counts as already paid. Say so, so nothing is missed (found in a review, 2026-11-05)
    const fh = $('#firstDayHint', dlg);
    if (fh) {
      const st = settings(), show = formVal('dir') !== 'in' && st.startDay > 1 && st.noDayOut !== 'last' && formVal('when') === st.startMonth;
      fh.hidden = !show;
      if (show) fh.textContent = `Your plan starts on ${dFull(mIdx(st.startMonth), st.startDay)}: without a day this counts on the 1st, before the start, as already paid. Pick a day to count it.`;
    }
    const eq = $('#debtEqCalc', dlg);
    if (eq && !eq.hidden) {
      const A = pa(formVal('amount')), n = Math.round(num(formVal('parts'))), w = formVal('when'), m = DATE_RE.test(w) ? w.slice(0, 7) : w;
      eq.textContent = A > 0 && n >= 2 && n <= 120 && okMonth(m) ? `${money(A / n)} per month, last payment in ${mLong(mIdx(m) + n - 1)}` : '';
    }
    const cc = $('#debtCustCalc', dlg);
    if (cc && !cc.hidden) {
      const A = pa(formVal('amount'));
      const rows = $$('#dpList .dp-row', dlg).map((r, k) => ({ r, k, p: readParts()[k] }));
      rows.forEach(x => { x.key = (x.p.month || '9999-99') + '-' + String(x.p.day || 0).padStart(2, '0'); });
      let left = A, total = 0;
      rows.slice().sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : a.k - b.k).forEach(x => {
        const lab = x.r.querySelector('.dp-left');
        if (x.p.amount > 0 && A > 0) { left -= x.p.amount; total += x.p.amount; lab.textContent = left < -0.005 ? `${money(-left)} more than the debt` : `${money(left)} left`; }
        else { lab.textContent = ''; }
      });
      cc.textContent = A > 0 && total > 0 ? (left > 0.005 ? `${money(left)} still open` : left < -0.005 ? `${money(-left)} more than the debt` : 'Paid off') : '';
    }
    const calc = $('#loanCalc', dlg);
    if (calc) {
      const L = loanFromForm();
      const S0 = idxOr(L.start, mIdx(settings().startMonth));
      if (L.balance > 0 && (L.mode !== 'balance' || L.payment > 0) && (L.mode !== 'linear' || okMonth(L.end))) {
        const sch = loanSchedule(L, S0, 1), base = loanSchedule(L, S0, 1, S0, true);
        // one sentence per part, each translated on its own: joined first, no language could find it (found 2026-11-10)
        const txt = [];
        if (sch.never) txt.push(L.mode === 'interest' ? `Interest only: ${money(sch.firstPay)} a month, the balance stays until you repay it.` : 'At this payment the loan never gets paid off: the payment doesn\u2019t cover the interest.');
        else { txt.push(`Paid off in ${mLong(sch.endMi)}, ${sch.endMi - S0 + 1} payments, ${money(sch.totalInterest)} interest in total.`); if (L.mode === 'linear') txt.push(`First payment ${money(sch.firstPay)}, falling each month.`); }
        if (!sch.never && (base.never || (base.endMi != null && base.endMi > sch.endMi))) {
          const less = money(Math.max(0, (base.never ? 0 : base.totalInterest) - sch.totalInterest));
          txt.push(base.never ? `With your extra repayments: ${less} less interest.` : `With your extra repayments: ${base.endMi - sch.endMi} months sooner, ${less} less interest.`);
        }
        const planS = mIdx(settings().startMonth);
        if (L.balanceFrom === 'start' && okMonth(L.start) && mIdx(L.start) < planS && !sch.never) {
          const now = loanSchedule(L, planS, 1);
          txt.push(now.startBal > 0.5 ? `Still owed at the start of your plan: ${money(now.startBal)}.` : 'Already paid off before your plan starts.');
        }
        calc.textContent = txt.map(s => MTI18n.t(s)).join(' ');
      } else calc.textContent = L.mode === 'linear' ? 'Enter the balance and the last payment month to see the payments.' : 'Enter the payment and balance to see the payoff month.';
      restLines(L);
    }
    const rc = $('#recurCalc', dlg);
    if (rc) {
      const S = mIdx(settings().startMonth);
      const R = { amount: pa(formVal('amount')), every: formVal('every') === 'm' ? 1 : +formVal('every') || 1, payMonths: formVal('every') === 'm' ? readMonths() : [], start: formVal('start'), balanceFrom: formVal('balanceFrom'), end: formVal('end'), growth: formVal('hasGrowth') === '1' ? pa(formVal('growth')) : 0, growthMonth: +formVal('growthMonth') || 1, yearAmounts: formVal('hasGrowth') === '1' ? readYears() : [] };
      const r = recurAmounts(R, S, 1), from = Math.max(S, r.s), pm = r.perMonthAt(from);
      const parts = [];
      if (pm > 0) {
        parts.push(`About ${money(pm)} a month, ${money(pm * 12)} a year.`);
        if (!String(formVal('day')).trim()) parts.push(formVal('spread') === '1' ? `Spread over the month: about ${exact(pm * 12 / 365)} a day.` : settings().noDayOut === 'last' ? 'Without a day it counts at the end of the month.' : 'Without a day it counts on the 1st of the month.');
        // what the next years look like, when the amount changes over time
        if (R.growth || R.yearAmounts.length) {
          const y0 = Math.floor(from / 12), t = R.growthMonth - 1;
          const ys = [0, 1, 2, 3].map(k => { const m = (y0 + k) * 12 + t; return `${y0 + k}: ${money(amountAt(R, Math.max(m, from), S))}`; });
          parts.push(`Per payment from ${MONTH_OPTS[t][1]}: ${ys.join(' · ')}.`);
        }
      }
      rc.textContent = parts.join(' ');
      rc.hidden = !parts.length;
    }
    const gc = $('#goalCalc', dlg);
    if (gc) {
      const draft = { id: (editing && editing.id) || '\u0000new', kind: 'goal', follow: true, target: pa(formVal('target')), deadline: formVal('deadline'), toAccount: formVal('toAccount') || undefined };
      // following an account: what this goal has is its share of that account's balance on the plan start
      const follow = formVal('follow') === '1', st = settings();
      const have = follow ? num(E.followHave(st, state.items.filter(x => !editing || x.id !== editing.id).concat(draft))[draft.id]) : pa(formVal('have'));
      const g = goalSchedule({ target: draft.target, have, deadline: draft.deadline, monthly: pa(formVal('monthly')) }, mIdx(st.startMonth), 1);
      const gf = $('#goalFrom', dlg);
      if (gf) gf.textContent = g.target > 0 ? `${money(g.have)} of the account\u2019s balance on the start date counts for it.` : '';
      gc.textContent = g.target > 0 ? `Needed: ${money(g.needed)} a month for ${g.n} ${g.n === 1 ? 'month' : 'months'}.` + (g.short > 0.5 ? ` At ${money(g.per)} a month you\u2019d be ${money(g.short)} short.` : g.reachedMi != null ? ` Reached in ${mLong(g.reachedMi)}.` : '') : 'Enter a target to see what to set aside each month.';
    }
  }
  // copyOf: the item this is a copy of; the window then makes a new item from the same data
  export let dlgOpenedAt = -Infinity;   // when the window opened: the rest of a double-click there selects no words (focus.js)
  export function openDialog(kind, item, fromGlass, copyOf) {
    editing = copyOf ? { kind, id: null, copyOf: copyOf.id } : item ? { kind, id: item.id, example: !!item.example, active: item.active } : { kind, id: null };
    const buy = kind === 'once' && !!(item && item.purchase);
    $('#dlgTitle').textContent = copyOf ? `Copy of “${copyOf.name || 'Untitled'}”` : (item && item.id ? 'Edit ' : 'Add ') + (buy ? 'purchase' : KINDS[kind].title);
    $('#dlgIntro').textContent = copyOf ? 'A new item with the same data. What you haven’t changed yet is marked “unchanged”; change what is different and save.' : buy ? PURCHASE_HINT : KINDS[kind].hint;
    $('#dlgFields').innerHTML = formFields(kind, item || {});
    startReceipts(kind === 'once' ? item : null);
    $('#dlgError').hidden = true;
    updateWhen();
    dlg.classList.toggle('is-copy', !!copyOf);
    if (copyOf) startCopyMarks();
    // from a focused item: the frosted glass is already there, so the window's backdrop takes over without fading (no flash of a sharp page)
    dlg.classList.toggle('from-glass', !!fromGlass);
    dlgOpenedAt = performance.now();
    if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
    if (fromGlass) clearEditPills(true);
    const first = dlg.querySelector('#f-name');
    if (first) first.focus();
  }
  // A copy: every field remembers what it was; until you change it, it is marked "unchanged" (dimmed), after that
  // "changed", so you see at a glance what you still left the same (asked for 2026-11-05)
  // only what holds a value (named controls and pickers), not helpers like a picker's typing box that appears later
  const fieldSig = f => [...f.querySelectorAll('input[name], select[name], textarea[name], button[id^="f-"]')].map(i => (i.type === 'radio' || i.type === 'checkbox') ? (i.checked ? '1' : '0') : i.value).join('\u0001');
  function startCopyMarks() {
    dlg.querySelectorAll('#dlgFields .field').forEach(f => {
      f.dataset.orig = fieldSig(f);
      const lab = f.querySelector(':scope > span, :scope > legend');
      if (lab) lab.insertAdjacentHTML('beforeend', raw('<em class="copy-tag same-t">unchanged</em><em class="copy-tag chg-t">changed</em>'));
    });
    markCopy();
  }
  function markCopy() {
    if (!editing || !editing.copyOf) return;
    dlg.querySelectorAll('#dlgFields .field[data-orig]').forEach(f => {
      const same = fieldSig(f) === f.dataset.orig;
      f.classList.toggle('same', same);
      f.classList.toggle('changed', !same);
    });
  }
  ['input', 'change'].forEach(t => dlg.addEventListener(t, markCopy));
  dlg.addEventListener('click', () => setTimeout(markCopy, 0));   // rows added or removed (extra repayments, yearly amounts)
  export function openCopy(id) {
    const it = state.items.find(x => x.id === id);
    if (!it) return;
    const copy = Object.assign({}, it);
    delete copy.id; delete copy.example; delete copy.updatedAt;
    openDialog(it.kind, copy, false, it);
  }
  dlg.addEventListener('close', () => { editing = null; NOTE.forItem = null; dlg.classList.remove('from-glass', 'is-copy'); });
  export function closeDialog() { if (typeof dlg.close === 'function') dlg.close(); else dlg.removeAttribute('open'); editing = null; }
  dlg.addEventListener('click', ev => {
    const b = ev.target.closest('[data-x]');
    if (!b) return;
    if (b.dataset.x === 'dp-add') { $('#dpList', dlg).insertAdjacentHTML('beforeend', partRow({}, xSeq++)); }
    else if (b.dataset.x === 'add') { $('#xList', dlg).insertAdjacentHTML('beforeend', extraRow({}, xSeq++)); }
    else if (b.dataset.x === 'rest') {
      // pay off the rest: the amount that clears the loan in that month
      const amt = b.closest('.x-row').querySelector('.x-amt');
      amt.value = fmtInputNum(num(b.dataset.rest), 2);
      amt.dispatchEvent(new Event('input', { bubbles: true }));
    }
    else if (b.dataset.x === 'ya-add') {
      const have = readYears().map(y => y.year);
      $('#yaList', dlg).insertAdjacentHTML('beforeend', yearRow({ year: have.length ? Math.max(...have) + 1 : NOW.getFullYear() + 1 }, xSeq++));
    }
    else b.closest('.x-row').remove();
    updateWhen();
  });
  export function readForm(kind) {
    const errs = [];
    const v = k => String(formVal(k) || '').trim();
    const out = {};
    const name = v('name');
    if (!name) errs.push(kind === 'event' ? 'Give the event a title.' : 'Give it a name.');
    out.name = name.slice(0, 120);
    const amount = (k, label) => { const n = parseAmount(v(k)); if (!(n > 0)) { errs.push(`Enter an amount above zero for \u201c${label}\u201d.`); return 0; } return Math.round(n * 100) / 100; };
    const optAmount = k => { const n = parseAmount(v(k)); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0; };
    const month = (k, label, optional) => { const s = v(k); if (!s) { if (!optional) errs.push(`Pick a month for \u201c${label}\u201d.`); return ''; } if (!okMonth(s)) { errs.push(`\u201c${label}\u201d should look like 2026-10.`); return ''; } return s; };
    const dayOpt = () => {
      const s = v('day'); if (!s) return;
      const n = Math.round(num(s));
      if (n >= 1 && n <= 31) { out.day = n; if (v('weekend') === 'before' || v('weekend') === 'after') out.weekend = v('weekend'); }
      else errs.push('The day must be between 1 and 31.');
    };
    const growthOpt = () => { const g = parseAmount(v('growth')); if (Number.isFinite(g) && g !== 0) { if (g < -50 || g > 100) errs.push('Use a yearly increase between \u221250% and 100%.'); else { out.growth = Math.round(g * 100) / 100; out.growthMonth = Math.round(num(v('growthMonth'))) || 1; } } };
    // one field: a whole month (YYYY-MM) or an exact date (YYYY-MM-DD)
    const whenValue = label => {
      const s = v('when');
      if (DATE_RE.test(s) && !Number.isNaN(new Date(s).getTime())) { out.month = s.slice(0, 7); out.day = +s.slice(8, 10); }
      else if (okMonth(s)) out.month = s;
      else errs.push(`Choose a month or a date for \u201c${label}\u201d.`);
    };
    if (KIND_FORMS[kind]) KIND_FORMS[kind].read({ out, errs, v, formVal, amount, optAmount, month, dayOpt, growthOpt, whenValue });
    if (kind !== 'event' && formVal('important') === '1') out.important = true;
    return { out, errs };
  }
