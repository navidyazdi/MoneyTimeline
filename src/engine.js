/*
 * Money Timeline - calculation engine.
 * Pure functions only: no screen, no storage. Everything is recalculated from the raw plan on every change.
 * The app inlines this file at build time; the tests load it directly in Node.
 * Copyright (c) 2026 Navid Yazdi. MIT License.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MTEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------- dates and numbers ---------- */
  const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
  const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
  const num = v => { const n = typeof v === 'number' ? v : parseFloat(v); return Number.isFinite(n) ? n : 0; };
  const okMonth = s => MONTH_RE.test(String(s || ''));
  const mIdx = s => { const p = String(s).split('-').map(Number); return p[0] * 12 + (p[1] - 1); };   // months since year 0
  const mKey = i => Math.floor(i / 12) + '-' + String((i % 12) + 1).padStart(2, '0');
  const idxOr = (s, f) => okMonth(s) ? mIdx(s) : f;
  const daysIn = mi => new Date(Math.floor(mi / 12), (mi % 12) + 1, 0).getDate();
  const dayOf = it => { const n = Math.round(num(it && it.day)); return n >= 1 && n <= 31 ? n : 0; };
  const pad2 = n => String(n).padStart(2, '0');
  const isoOf = (y, m, d) => y + '-' + pad2(m + 1) + (d ? '-' + pad2(d) : '');   // m is 0-based; no d gives YYYY-MM
  const isLeap = y => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const utcDays = iso => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 864e5;
  const addDays = (iso, n) => { const t = new Date((utcDays(iso) + n) * 864e5); return t.getUTCFullYear() + '-' + pad2(t.getUTCMonth() + 1) + '-' + pad2(t.getUTCDate()); };

  /* ---------- vocabulary ---------- */
  const FIN_KINDS = ['income', 'expense', 'loan', 'debt', 'once', 'saving', 'goal'];
  const ALL_KINDS = FIN_KINDS.concat(['event', 'asset']);
  const EVERY = { 1: 'Monthly', 2: 'Every 2 months', 3: 'Quarterly', 6: 'Twice a year', 12: 'Yearly' };
  const LOAN_MODES = ['balance', 'linear', 'interest', 'until'];
  const LOCALES = ['en-US', 'de-DE', 'fr-FR'];
  const HORIZONS = [12, 18, 24, 36, 48, 60];
  const EV_LABELS = { birthday: 'Birthday', trip: 'Trip', holiday: 'Holiday', other: 'Other' };

  function normSettings(d, now) {
    d = d || {};
    const today = now || new Date();
    const start = okMonth(d.startMonth) ? d.startMonth : mKey(today.getFullYear() * 12 + today.getMonth());
    const out = {
      currency: /^[A-Z]{3}$/.test(d.currency) ? d.currency : 'EUR',
      locale: LOCALES.includes(d.locale) ? d.locale : 'en-US',
      startMonth: start,
      // balances are as of the morning of this day of the start month
      startDay: Math.max(1, Math.min(daysIn(mIdx(start)), Math.round(num(d.startDay)) || 1)),
      // money going out without a day of the month: 'first' counts it on the 1st (the safe side), 'last' on the last day
      noDayOut: d.noDayOut === 'last' ? 'last' : 'first',
      horizon: HORIZONS.includes(+d.horizon) ? +d.horizon : 24,
      openingCurrent: num(d.openingCurrent),
      openingSavings: num(d.openingSavings),
      buffer: Math.max(0, num(d.buffer)),
      pots: d.pots && typeof d.pots === 'object' ? Object.assign({}, d.pots) : {},
      history: Array.isArray(d.history) ? d.history.filter(h => h && DATE_RE.test(h.date || '')) : [],
      categories: normCategories(d.categories),
      example: !!d.example,
    };
    // several accounts (0.33): only in a plan that has them. The balances of the accounts win; openingCurrent and
    // openingSavings stay their sums, so an older version reading this plan still gets the right totals.
    const accounts = normAccounts(d.accounts, out);
    if (accounts) {
      out.accounts = accounts;
      const sum = t => Math.round(accounts.filter(a => a.type === t).reduce((x, a) => x + a.opening, 0) * 100) / 100;
      out.openingCurrent = sum('current');
      out.openingSavings = sum('savings');
    }
    return out;
  }

  /* ---------- your accounts (0.33) ---------- */
  // settings.accounts: [{ id, name, type: 'current' | 'savings', opening }], in your order. The first of each type is
  // the main one: items without an account use it, and so do the words 'current' and 'savings' that items had before.
  // Without it a plan has one current account and one savings account (openingCurrent, openingSavings).
  const ACCT_TYPES = ['current', 'savings'];
  const acctId = s => String(s == null ? '' : s).trim().slice(0, 40);
  function normAccounts(list, st) {
    if (!Array.isArray(list)) return null;
    const out = [], seen = new Set();
    list.forEach(a => {
      if (!a || typeof a !== 'object') return;
      const id = acctId(a.id);
      // 'current' and 'savings' mean "the main one", and 'pot:…' is a budget pot: never an account's own id
      if (!id || seen.has(id) || ACCT_TYPES.includes(id) || id.startsWith('pot:')) return;
      const type = a.type === 'savings' ? 'savings' : 'current';
      const name = String(a.name == null ? '' : a.name).trim().slice(0, 60) || (type === 'savings' ? 'Savings' : 'Current account');
      seen.add(id);
      out.push({ id, name, type, opening: num(a.opening) });
    });
    if (!out.length) return null;
    // there is always a current account and a savings account
    const fresh = base => { let k = 1; while (seen.has(base + k)) k++; seen.add(base + k); return base + k; };
    if (!out.some(a => a.type === 'current')) out.unshift({ id: fresh('acc'), name: 'Current account', type: 'current', opening: num(st && st.openingCurrent) });
    if (!out.some(a => a.type === 'savings')) out.push({ id: fresh('acc'), name: 'Savings', type: 'savings', opening: num(st && st.openingSavings) });
    return out;
  }
  // The accounts of a plan, each with `main` for the first of its type. A plan without settings.accounts has two,
  // with the ids 'current' and 'savings'.
  function accountsOf(st) {
    st = st || {};
    const list = Array.isArray(st.accounts) && st.accounts.length ? st.accounts
      : [{ id: 'current', name: 'Current account', type: 'current', opening: num(st.openingCurrent) }, { id: 'savings', name: 'Savings', type: 'savings', opening: num(st.openingSavings) }];
    const firsts = {};
    return list.map(a => { const main = !firsts[a.type]; firsts[a.type] = true; return Object.assign({}, a, { main }); });
  }
  // The account an item's account field points at: its id, or the main one of `type` for anything else (nothing,
  // 'current', 'savings', an account that was removed). `type` limits it to one type; null takes either.
  function resolveAccount(accts, a, type) {
    const hit = a ? accts.find(x => x.id === a) : null;
    if (hit && (!type || hit.type === type)) return hit.id;
    const t = type || (a === 'savings' ? 'savings' : 'current');
    const m = accts.find(x => x.type === t);
    return m ? m.id : accts[0].id;
  }

  /* ---------- spending categories ---------- */
  // what kind of spending a category is (0.41): see spendTypeOf
  const SPEND_TYPES = { fixed: 'Fixed', flexible: 'Flexible', nonmonthly: 'Non-monthly' };
  const DEFAULT_CATS = ['Housing', 'Car & transport', 'Subscriptions', 'Groceries', 'Insurance', 'Utilities', 'Travel', 'Furniture & home', 'Going out', 'Health', 'Gifts', 'Education', 'Other'];
  // named by the app itself, so they can't be renamed or hidden
  const SYSTEM_CATS = ['Loans & debts', 'Income', 'Ignore (transfer)'];
  const catName = s => String(s == null ? '' : s).trim().slice(0, 60);
  // { hidden: names left out of the suggestions, added: your own names not used yet, budgets: {name: per month} }
  function normCategories(d) {
    d = d && typeof d === 'object' ? d : {};
    const names = a => Array.isArray(a) ? Array.from(new Set(a.map(catName).filter(Boolean))) : [];
    const budgets = {};
    if (d.budgets && typeof d.budgets === 'object') Object.keys(d.budgets).forEach(k => { const v = num(d.budgets[k]); if (catName(k) && v > 0) budgets[catName(k)] = Math.round(v * 100) / 100; });
    // icons: an emoji per category you chose ('' = none); the rest get one from catIconFor
    const icons = {};
    if (d.icons && typeof d.icons === 'object') Object.keys(d.icons).forEach(k => { const v = d.icons[k]; if (catName(k) && typeof v === 'string' && v.trim().length <= 16 && !/[<>&"]/.test(v)) icons[catName(k)] = v.trim(); });
    // types (0.41): fixed, flexible or non-monthly per category, only where you chose one (spendTypeOf has the rest)
    const types = {};
    if (d.types && typeof d.types === 'object') Object.keys(d.types).forEach(k => { if (catName(k) && SPEND_TYPES[d.types[k]]) types[catName(k)] = d.types[k]; });
    return { hidden: names(d.hidden), added: names(d.added), budgets, icons, types };
  }
  // the icon of a category: the one you chose, the app's own for its categories, or a guess from the name
  const CAT_ICONS = { 'Housing': '🏠', 'Car & transport': '🚗', 'Subscriptions': '📺', 'Groceries': '🛒', 'Insurance': '☂️', 'Utilities': '💡', 'Travel': '✈️', 'Furniture & home': '🛋️', 'Going out': '🍽️', 'Health': '🩺', 'Gifts': '🎁', 'Education': '🎓', 'Other': '📦', 'Loans & debts': '💰', 'Income': '💵', 'Ignore (transfer)': '🔁', 'Goals': '🎯', 'Savings': '🐷' };
  const CAT_GUESS = [
    [/child|kid|baby|daycare|kinder|kind\b|baby|opvang/i, '🧸'], [/pet|dog|cat\b|huisdier|hond|kat\b/i, '🐾'], [/phone|mobile|internet|telefoon/i, '📱'],
    [/sport|gym|fitness/i, '🏋️'], [/cloth|fashion|kleding|kleren/i, '👕'], [/tax|belasting/i, '🧾'], [/saving|sparen|spaar/i, '🐷'],
    [/holiday|vacation|vakantie/i, '🏖️'], [/coffee|koffie/i, '☕'], [/beauty|hair|kapper|verzorging/i, '💇'], [/charity|donat|goede doel/i, '🤝'],
    [/hobby|hobbies/i, '🎨'], [/work|business|werk|zakelijk/i, '💼'], [/medic|doctor|pharma|dentist|tandarts|zorg/i, '💊'], [/energy|electric|gas\b|energie|stroom/i, '⚡'],
    [/water/i, '💧'], [/mortgage|rent\b|hypotheek|huur|wonen/i, '🏠'], [/car|fuel|parking|auto|benzine|vervoer|transport/i, '🚗'], [/food|restaurant|dining|eten|uit eten/i, '🍽️'],
    [/grocer|supermarket|boodschap/i, '🛒'], [/insur|verzeker/i, '☂️'], [/loan|debt|lening|schuld/i, '💰'], [/gift|present|birthday|cadeau|verjaardag/i, '🎁'],
    [/educat|school|study|course|studie|opleiding/i, '🎓'], [/travel|trip|flight|reis/i, '✈️'], [/stream|subscri|abonnement/i, '📺'], [/furnit|home|meubel|huis/i, '🛋️'],
    [/entertain|going out|fun|uitgaan/i, '🎉'], [/health|gezond/i, '🩺'], [/book|boek/i, '📚'], [/garden|tuin/i, '🌱'], [/music|muziek/i, '🎵'], [/game/i, '🎮'],
  ];
  function catIconFor(cats, name) {
    const ic = cats && cats.icons;
    if (!name) return '';
    if (ic && Object.prototype.hasOwnProperty.call(ic, name)) return ic[name];
    if (CAT_ICONS[name]) return CAT_ICONS[name];
    const g = CAT_GUESS.find(x => x[0].test(name));
    return g ? g[1] : '';
  }
  // the categories items use: regular costs, one-time spending, spent goals and agenda costs
  function categoriesOf(items) {
    const out = new Map();
    (items || []).forEach(it => {
      const k = it.kind === 'event' ? it.costCategory : (it.kind === 'expense' || (it.kind === 'once' && it.dir !== 'in') || (it.kind === 'goal' && it.spend)) ? it.category : null;
      if (k) out.set(k, (out.get(k) || 0) + 1);
    });
    return out;
  }
  // Rename a category in a list of items. Renaming to a name that is already used merges the two.
  function renameCategory(items, from, to) {
    return items.map(it => {
      if (it.category !== from && it.costCategory !== from) return it;
      const x = Object.assign({}, it);
      if (x.category === from) x.category = to;
      if (x.costCategory === from) x.costCategory = to;
      return x;
    });
  }
  function renameInCategories(cats, from, to) {
    const c = normCategories(cats);
    const swap = a => Array.from(new Set(a.map(n => n === from ? to : n)));
    const budgets = Object.assign({}, c.budgets);
    // when merging, the budget of the category you merge into wins; otherwise it moves along
    if (budgets[from] != null) { if (budgets[to] == null) budgets[to] = budgets[from]; delete budgets[from]; }
    const icons = Object.assign({}, c.icons);
    if (icons[from] != null) { if (icons[to] == null) icons[to] = icons[from]; delete icons[from]; }
    const types = Object.assign({}, c.types);
    if (types[from] != null) { if (types[to] == null) types[to] = types[from]; delete types[from]; }
    return { hidden: swap(c.hidden).filter(n => n !== to), added: swap(c.added), budgets, icons, types };
  }

  /* ---------- amounts that change over time ---------- */
  // Yearly increase: the amount you enter is today's amount; it rises by growth% in the chosen month each year after the plan start.
  function growthFactor(it, m, S) {
    const g = num(it.growth) / 100;
    if (!g) return 1;
    const t = (Math.round(num(it.growthMonth)) || 1) - 1;
    const R = Math.max(idxOr(it.start, S), S);
    if (m <= R) return 1;
    return Math.pow(1 + g, Math.floor((m - t) / 12) - Math.floor((R - t) / 12));
  }
  const yearAmountsOf = it => Array.isArray(it.yearAmounts) ? it.yearAmounts.filter(x => x && Math.round(num(x.year)) > 1900 && num(x.amount) > 0).map(x => ({ year: Math.round(num(x.year)), amount: num(x.amount) })).sort((a, b) => a.year - b.year) : [];
  // Amount of one payment in month m. Known amounts per year (for example car tax or health insurance, which change
  // every January) win; years after the last known one grow by the yearly increase; before that, today's amount applies.
  function amountAt(it, m, S) {
    const known = yearAmountsOf(it);
    if (known.length) {
      const t = (Math.round(num(it.growthMonth)) || 1) - 1;
      const priceYear = (m % 12) >= t ? Math.floor(m / 12) : Math.floor(m / 12) - 1;
      const k = known.filter(x => x.year <= priceYear).pop();
      if (k) return k.amount * Math.pow(1 + num(it.growth) / 100, priceYear - k.year);
    }
    return num(it.amount) * growthFactor(it, m, S);
  }
  const payMonthsOf = it => Array.isArray(it.payMonths) ? Array.from(new Set(it.payMonths.map(x => Math.round(num(x))).filter(x => x >= 1 && x <= 12))).sort((a, b) => a - b) : [];
  // the day an item lands on in month mi (0 = no day set), moved off a weekend when asked
  function dayIn(it, mi) {
    const d0 = dayOf(it);
    if (!d0) return 0;
    const dim = daysIn(mi);
    let d = Math.min(d0, dim);
    if (it.weekend === 'before' || it.weekend === 'after') {
      const dow = new Date(Math.floor(mi / 12), mi % 12, d).getDay();
      if (dow === 6 || dow === 0) {
        const back = dow === 6 ? 1 : 2, fwd = dow === 6 ? 2 : 1;
        if (it.weekend === 'before') d = d - back >= 1 ? d - back : d + fwd;
        else d = d + fwd <= dim ? d + fwd : d - back;
      }
    }
    return d;
  }

  // Items without a day. Everyday costs (groceries, energy, eating out, transport) can be spread evenly over the
  // month, day by day. Anything else counts on one day, so the day view never looks better than reality:
  // money going out on the 1st, money coming in and transfers to savings on the last day.
  function spreads(it) {
    if (!it || it.kind !== 'expense' || dayOf(it)) return false;
    if (typeof it.spread === 'boolean') return it.spread;
    // default: monthly costs that aren't a budget pot
    return !it.pot && !payMonthsOf(it).length && !(EVERY[it.every] && +it.every > 1);
  }
  const lastDayKinds = it => it.kind === 'income' || it.kind === 'saving' || it.kind === 'goal' || (it.kind === 'once' && it.dir === 'in') || (it.kind === 'expense' && !!it.pot);
  // the day an item counts on in month mi; 0 = spread over the month.
  // late (the setting "money going out without a day: at the end of the month"): money out without a day counts on the last day too
  function effDay(it, mi, late) {
    const d = it.kind === 'once' || it.virtual || it.ownDay ? Math.min(dayOf(it), daysIn(mi)) : dayIn(it, mi);
    if (d) return d;
    if (spreads(it)) return 0;
    return late || lastDayKinds(it) ? daysIn(mi) : 1;
  }

  /* ---------- schedules ---------- */
  function recurAmounts(it, S, H) {
    const vals = new Array(H).fill(0);
    const s = idxOr(it.start, S);
    const e = okMonth(it.end) ? mIdx(it.end) : Infinity;
    const months = payMonthsOf(it);
    const every = EVERY[it.every] ? +it.every : 1;
    const due = m => m >= s && m <= e && (months.length ? months.includes((m % 12) + 1) : (m - s) % every === 0);
    for (let i = 0; i < H; i++) { const m = S + i; if (due(m)) vals[i] = amountAt(it, m, S); }
    const perYear = months.length ? months.length : 12 / every;
    const perMonthAt = m => (m >= s && m <= e) ? amountAt(it, m, S) * perYear / 12 : 0;
    return { vals, s, e, every, amt: num(it.amount), perMonthAt, months };
  }
  function extraAt(it, m) {
    let x = 0;
    if (num(it.extraMonthly) > 0 && m >= idxOr(it.extraFrom, -Infinity)) x += num(it.extraMonthly);
    if (Array.isArray(it.extras)) it.extras.forEach(e => { if (e && okMonth(e.month) && mIdx(e.month) === m) x += num(e.amount); });
    return x;
  }
  // Loans. balance = fixed payment (annuity); linear = fixed principal plus interest until the last month;
  // interest = interest only, with the balance repaid in the last month if one is set; until = fixed payments, balance unknown.
  // S0 is the first month a payment can fall in (the month after the start when this month's installment is already paid).
  function loanSchedule(it, S, H, S0, noExtras) {
    if (S0 == null) S0 = S;
    const pay = new Array(H).fill(0), bal = new Array(H).fill(0);
    const mode = LOAN_MODES.includes(it.mode) ? it.mode : 'balance';
    const P = num(it.payment);
    const first = Math.max(idxOr(it.start, S), S0);
    // balanceFrom 'start': the balance is what was owed at the first payment, which may be before the plan; then the
    // loan runs from that month and the plan counts it from its own start (bug found 2026-11-08: a loan that started
    // last year was counted as if it started today)
    const fromStart = it.balanceFrom === 'start' && okMonth(it.start) && mIdx(it.start) < S0 && it.mode !== 'until';
    let startBal = 0, endMi = null, never = false, totalInterest = 0, firstPay = 0;
    if (mode === 'until') {
      const last = idxOr(it.end, first);
      const count = Math.max(0, last - first + 1);
      startBal = P * count;
      let b = startBal;
      for (let i = 0; i < H && S + i < first; i++) bal[i] = startBal;
      for (let m = first; m <= last; m++) {
        b -= P;
        const i = m - S;
        if (i >= H) break;
        if (i >= 0) { pay[i] = P; bal[i] = Math.max(0, b); }
      }
      endMi = count > 0 ? last : null;
      firstPay = count > 0 ? P : 0;
    } else {
      let b = num(it.balance);
      startBal = b;
      const r = Math.max(0, num(it.rate)) / 1200;
      const last = okMonth(it.end) ? mIdx(it.end) : null;
      const m0 = fromStart ? mIdx(it.start) : first;   // the loan's own first payment
      const nLin = mode === 'linear' ? Math.max(1, (last != null ? last : m0) - m0 + 1) : 0;
      const princLin = nLin ? b / nLin : 0;
      for (let i = 0; i < H && S + i < first; i++) bal[i] = b;
      let m = m0, n = 0, seen = false;
      while (b > 0.005 && n < 1200) {
        // before the plan (a loan that started earlier): the payments already happened; what is owed at the plan's
        // first payment month is the balance the plan starts with
        if (m >= S0 && !seen) { seen = true; startBal = b; n = 0; }
        const interest = b * r;
        let due;
        if (mode === 'linear') due = Math.min(princLin, b) + interest;
        else if (mode === 'interest') due = interest + (last != null && m >= last ? b : 0);
        else due = P;
        const extra = noExtras ? 0 : extraAt(it, m);
        const p = Math.max(0, Math.min(due + extra, b + interest));
        if (m >= S0) totalInterest += interest;
        b = b + interest - p;
        if (m >= S0 && n === 0) firstPay = p;
        const i = m - S;
        if (i >= 0 && i < H) { pay[i] = p; bal[i] = Math.max(0, b); }
        if (b <= 0.005) { endMi = m; break; }
        m++; n++;
      }
      if (!seen) startBal = 0;   // paid off before the plan starts
      if (b > 0.005) { never = true; endMi = null; }
    }
    return { pay, bal, startBal, endMi, never, totalInterest, first, firstPay, mode };
  }
  // What a loan still owes after its own payment in month mi (with its other extra repayments): the one-off repayment
  // that pays it off that month (asked 2026-11-10, for "Pay off the rest" in the loan window). P is the plan's start.
  // { rest, done } (done: paid off by then), or null for a month before the plan or a loan whose balance isn't known
  function loanRestAt(it, P, mi) {
    if (!it || it.mode === 'until' || !(mi >= P) || !(num(it.balance) > 0)) return null;
    const s = loanSchedule(it, P, mi - P + 1, P);
    if (s.endMi != null && s.endMi <= mi) return { rest: 0, done: true };
    return { rest: Math.max(0, Math.round(s.bal[mi - P] * 100) / 100), done: false };
  }
  // Debts: one payment, equal monthly parts, or not scheduled yet. Sd is the first month a payment can still fall in.
  // 'custom': your own list of payments (dates and amounts). o = { sd, late }: the plan's start day and the late-day setting.
  function debtPayments(it) {
    if (!Array.isArray(it.payments)) return [];
    return it.payments.filter(p => p && okMonth(p.month) && num(p.amount) > 0).map(p => ({ month: p.month, mi: mIdx(p.month), day: dayOf(p), amount: num(p.amount) }))
      .sort((a, b) => a.mi - b.mi || a.day - b.day);
  }
  function customDebt(it, S, H, Sd, o) {
    const A = num(it.amount), sd = o.sd || 1;
    const pay = new Array(H).fill(0), bal = new Array(H).fill(0);
    const list = debtPayments(it);
    let left = A, startBal = A, over = 0;
    const paid = [];
    for (const p of list) {
      const amt = Math.min(p.amount, Math.max(0, left));
      over += p.amount - amt;
      left -= amt;
      const day = p.day || (o.late ? daysIn(p.mi) : 1);
      const before = p.mi < Sd || (p.mi === S && sd > 1 && day < sd);   // already paid when the plan starts
      paid.push({ mi: p.mi, day: p.day, amount: amt, before });
      if (before) startBal -= amt;
    }
    startBal = Math.max(0, startBal);
    let b = startBal, k = 0;
    const live = paid.filter(p => !p.before);
    for (let i = 0; i < H; i++) {
      while (k < live.length && live[k].mi <= S + i) { if (live[k].mi >= S) pay[i] += live[k].amount; b = Math.max(0, b - live[k].amount); k++; }
      bal[i] = b;
    }
    const open = left > 0.005;
    const last = list.length ? list[list.length - 1].mi : null;
    return { pay, bal, startBal, endMi: !open && last != null && last >= Sd ? last : null, firstMi: list.length ? list[0].mi : null, open, parts: Math.max(1, list.length), custom: true, paid, left: Math.max(0, left), over };
  }
  function debtSchedule(it, S, H, Sd, o) {
    if (Sd == null) Sd = S;
    if (it.plan === 'custom') {
      if (debtPayments(it).length) return customDebt(it, S, H, Sd, o || {});
      return { pay: new Array(H).fill(0), bal: new Array(H).fill(num(it.amount)), startBal: num(it.amount), endMi: null, firstMi: null, open: true, parts: 1, custom: true, paid: [], left: num(it.amount), over: 0 };
    }
    const A = num(it.amount);
    const pay = new Array(H).fill(0), bal = new Array(H).fill(0);
    let startBal = A, endMi = null, firstMi = null, open = false, parts = 1;
    if (it.plan === 'later' || !okMonth(it.month)) {
      open = true;
      bal.fill(A);
    } else {
      const m0 = mIdx(it.month);
      parts = it.plan === 'split' ? Math.max(1, Math.round(num(it.parts)) || 1) : 1;
      const per = A / parts;
      firstMi = m0;
      endMi = m0 + parts - 1;
      startBal = Math.max(0, A - per * Math.max(0, Math.min(parts, Sd - m0)));
      let b = startBal;
      for (let i = 0; i < H; i++) {
        const m = S + i;
        if (m >= Math.max(m0, Sd) && m <= endMi) { pay[i] = per; b = Math.max(0, b - per); }
        bal[i] = b;
      }
      if (endMi < Sd) endMi = null;
    }
    return { pay, bal, startBal, endMi, firstMi, open, parts };
  }
  // Savings goals: save towards a target by a month; contributions are transfers to savings
  function goalSchedule(it, S, H) {
    const target = num(it.target), have = Math.min(num(it.have), target);
    // a deadline before the plan start means the goal is over: nothing more is set aside
    const dl = idxOr(it.deadline, S);
    const n = Math.max(0, dl - S + 1);
    const needed = n ? Math.max(0, (target - have) / n) : 0;
    const per = n ? (num(it.monthly) > 0 ? num(it.monthly) : needed) : 0;
    const contrib = new Array(H).fill(0), progress = new Array(H).fill(0);
    let p = have;
    for (let i = 0; i < H; i++) {
      const m = S + i;
      if (m <= dl && p < target - 0.005) { const c = Math.min(per, target - p); contrib[i] = c; p += c; }
      progress[i] = p;
    }
    let reachedMi = null;
    if (have >= target - 0.005) reachedMi = S;
    else if (per > 0 && n) { const k = Math.ceil((target - have) / per - 1e-9); if (S + k - 1 <= dl) reachedMi = S + k - 1; }
    const achieved = Math.min(target, have + per * n);
    return { target, have, dl, n, needed, per, contrib, progress, reachedMi, achieved, short: Math.max(0, target - achieved) };
  }
  /* ---------- savings goals that follow an account (0.41) ----------
     A goal with follow: true takes its progress from the real balance of the savings account it is kept in
     (toAccount), not from what you typed as "already saved". Several goals in one account share its balance in order
     of their deadlines, the soonest first, each up to its target: the goal you need first is filled first, so you see
     at once whether it is covered, and what is left over after all targets is free money. (Sharing in proportion would
     make every goal look a bit behind, even when the nearest one is fully covered.) At the plan start the real balance
     is the account's balance you entered or checked in; bank transactions of that account after it move it on
     (goalReal). After the last thing known, the plan's own contributions take over. */
  const follows = it => !!it && it.kind === 'goal' && it.follow === true && it.active !== false;
  // the goals that follow each account, in the order they get its money (deadline, then their order in the plan).
  // A goal whose deadline is before the plan start is over: it takes no share.
  function followGroups(st, items) {
    const accts = accountsOf(st), groups = new Map(), S = mIdx(st.startMonth);
    (items || []).forEach((it, k) => {
      if (!follows(it)) return;
      const dl = idxOr(it.deadline, Infinity);
      if (dl < S) return;
      const id = resolveAccount(accts, it.toAccount, 'savings');
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id).push({ it, k, dl });
    });
    groups.forEach(list => list.sort((a, b) => a.dl - b.dl || a.k - b.k));
    return { accts, groups };
  }
  // an account's balance shared out over its goals at the end of month mi (a goal spent at an earlier deadline is gone)
  function shareOut(amount, list, mi) {
    let left = Math.max(0, num(amount));
    const out = {};
    list.forEach(({ it, dl }) => {
      if (it.spend && dl < mi) { out[it.id] = 0; return; }
      const v = Math.min(Math.max(0, num(it.target)), left);
      out[it.id] = v; left -= v;
    });
    return out;
  }
  // what each goal that follows an account has at the plan start: its share of the account's balance then
  function followHave(st, items) {
    const S = mIdx(st.startMonth), { accts, groups } = followGroups(st, items), out = {};
    groups.forEach((list, id) => {
      const a = accts.find(x => x.id === id);
      Object.assign(out, shareOut(a ? a.opening : 0, list, S));
    });
    return out;
  }
  // How the goals that follow an account really stand. c: the plan computed (compute). txns: your bank transactions
  // (t.acct: the account they are of; none is the main current account). today: ISO date; later ones don't count yet.
  // Returns { [goal id]: { acct, date (the last day known), bank (transactions since the plan start), amount (its share
  // then), planned (what the plan expected it to have then), diff, progress (per plan month: real while known, then
  // the plan's contributions on top), achieved, short, reachedMi, at(mi): its share at the end of month mi, or null } }
  function goalReal(st, items, c, txns, today) {
    const { accts, groups } = followGroups(st, items), out = {}, S = c.S, H = c.H;
    const startIso = isoOf(Math.floor(S / 12), S % 12, c.sd || 1);
    const endOf = mi => isoOf(Math.floor(mi / 12), mi % 12, daysIn(mi));
    const ok = t => t && DATE_RE.test(t.date || '') && Number.isFinite(+t.amount) && (!today || t.date <= today);
    const sum = list => list.reduce((s, t) => s + num(t.amount), 0);
    groups.forEach((list, id) => {
      const a = accts.find(x => x.id === id), open = a ? num(a.opening) : 0;
      const tx = (txns || []).filter(t => ok(t) && resolveAccount(accts, t.acct, null) === id).sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0));
      const after = tx.filter(t => t.date >= startIso);
      // the real balance at the end of a day: the balance on the start date moved on (or back) by the transactions
      const balAt = iso => iso >= startIso ? open + sum(after.filter(t => t.date <= iso)) : open - sum(tx.filter(t => t.date > iso && t.date < startIso));
      const date = after.length ? after[after.length - 1].date : startIso, known = mIdx(date.slice(0, 7)), k = known - S;
      const shareNow = shareOut(balAt(date), list, known);
      // a month's end is known from the first transaction of the account to the last thing known
      const at = mi => {
        if (mi === known) return shareNow;
        if (mi > known || !tx.length || tx[0].date > endOf(mi)) return null;
        return shareOut(balAt(endOf(mi)), list, mi);
      };
      list.forEach(({ it }) => {
        const g = c.info[it.id];
        if (!g || !g.contrib) return;
        const amount = shareNow[it.id] || 0, kk = Math.min(k, H - 1);
        // this month's contribution is still to come when the last day known is before its day
        const due = k < H && +date.slice(8, 10) < effDay(it, known, c.late) ? g.contrib[kk] : 0;
        const planned = due ? (kk > 0 ? g.progress[kk - 1] : g.have) : g.progress[kk];
        let run = amount + due;
        const progress = g.progress.map((p, j) => {
          if (j < kk) { const s = at(S + j); return s ? s[it.id] || 0 : p; }
          if (j > kk) run += g.contrib[j];
          return Math.min(g.target, run);
        });
        const achieved = Math.min(g.target, amount + due + g.contrib.reduce((s, v, j) => s + (j > kk ? v : 0), 0));
        const r = progress.findIndex(p => p >= g.target - 0.005);
        out[it.id] = { acct: id, date, bank: after.length, amount, planned, diff: amount - planned, progress, achieved, short: Math.max(0, g.target - achieved), reachedMi: amount >= g.target - 0.005 ? known : r >= 0 ? S + r : null, at: mi => { const s = at(mi); return s ? s[it.id] || 0 : null; } };
      });
    });
    return out;
  }
  // Agenda: every occurrence of the events between two dates (yearly events repeat; ranges keep their length)
  function occurrences(items, fromIso, toIso) {
    const out = [];
    for (const it of items) {
      if (it.kind !== 'event' || !DATE_RE.test(it.start || '')) continue;
      const dur = DATE_RE.test(it.end || '') && it.end >= it.start ? utcDays(it.end) - utcDays(it.start) : 0;
      if (it.repeat === 'yearly') {
        const y0 = Math.max(+it.start.slice(0, 4), +fromIso.slice(0, 4) - 1), y1 = +toIso.slice(0, 4);
        for (let y = y0; y <= y1; y++) {
          let md = it.start.slice(5);
          if (md === '02-29' && !isLeap(y)) md = '02-28';
          const s = y + '-' + md, e = dur ? addDays(s, dur) : s;
          if (e >= fromIso && s <= toIso) out.push({ item: it, start: s, end: e });
        }
      } else {
        const s = it.start, e = dur ? it.end : it.start;
        if (e >= fromIso && s <= toIso) out.push({ item: it, start: s, end: e });
      }
    }
    return out.sort((a, b) => a.start.localeCompare(b.start) || String(a.item.name).localeCompare(String(b.item.name)));
  }

  // Calendar heatmap: 0 for nothing, then 1..4 by quartile of the days that have something
  function heatLevels(values) {
    const nz = values.filter(v => v > 0).sort((a, b) => a - b);
    if (!nz.length) return values.map(() => 0);
    const q = p => nz[Math.floor(p * (nz.length - 1))];   // bug found by the test: with n * p the busiest days never got the darkest color
    const t = [q(0.25), q(0.5), q(0.75)];
    return values.map(v => !(v > 0) ? 0 : v <= t[0] ? 1 : v <= t[1] ? 2 : v <= t[2] ? 3 : 4);
  }
  // Tasks: an event you do once within its dates (a tax return: March 1 until May 1). Done is kept per occurrence,
  // by its start date, so a yearly task comes back next year.
  // a one-time item is past when its date is before today (month only: its month is before this month)
  const onceIsPast = (it, today) => {
    if (!it || !okMonth(it.month) || !/^\d{4}-\d{2}-\d{2}$/.test(String(today || ''))) return false;
    const d = dayOf(it);
    if (!d) return it.month < String(today).slice(0, 7);
    return it.month + '-' + pad2(Math.min(d, daysIn(mIdx(it.month)))) < today;
  };
  const isTask = it => !!(it && it.kind === 'event' && (it.task || it.type === 'task'));
  const occDone = o => isTask(o.item) && Array.isArray(o.item.doneOn) && o.item.doneOn.includes(o.start);
  // What needs your attention on `today`: events in the next `days` days, events whose reminder has started,
  // and open tasks (also overdue ones, up to `overdueDays` back). Done tasks are left out, or with includeDone
  // kept where they were with status 'done' (so they can stay in view, struck through).
  // status: 'overdue' (a task past its last day), 'open' (a task you can do now), 'soon' (still to come), 'done'
  function attention(items, today, o) {
    o = o || {};
    const days = o.days == null ? 14 : o.days, overdue = o.overdueDays == null ? 90 : o.overdueDays;
    const remindOf = it => it.remind === '' || it.remind == null || !Number.isFinite(+it.remind) ? null : Math.max(0, Math.round(+it.remind));
    const ahead = Math.max(days, 0, ...items.filter(i => i && i.kind === 'event').map(i => remindOf(i) || 0));
    return occurrences(items, addDays(today, -overdue), addDays(today, ahead)).filter(x => o.includeDone || !occDone(x)).map(x => {
      const task = isTask(x.item), r = remindOf(x.item), done = occDone(x);
      const reminded = r != null && addDays(x.start, -r) <= today;
      let status = 'soon';
      if (task && x.end < today) status = 'overdue';
      else if (task && x.start <= today) status = 'open';
      else if (x.start < today) return null;              // an event that already started is not "coming up"
      if (status === 'soon' && x.start > addDays(today, days) && !reminded) return null;
      if (done) status = 'done';
      return Object.assign({}, x, { task, status, reminded });
    }).filter(Boolean);
  }

  /* ---------- purchases: a one-time item you bought, with details and receipts ---------- */
  // it.purchase = { store, notes, warrantyUntil, returnBy, files: [file ids] } on a one-time item (kind 'once').
  // The receipts themselves are kept outside the plan (src/app/files.js); the plan only holds their ids.
  const FILE_ID_RE = /^[A-Za-z0-9_-]{6,64}$/;
  const MAX_PURCHASE_FILES = 20;
  const realDate = s => typeof s === 'string' && DATE_RE.test(s) && addDays(s, 0) === s;   // 2027-02-30 isn't a day
  const isPurchase = it => !!(it && it.kind === 'once' && it.purchase && typeof it.purchase === 'object' && !Array.isArray(it.purchase));
  // what a purchase may hold; anything else (or the wrong type) is left out. null: not a purchase at all.
  function normPurchase(p) {
    if (!p || typeof p !== 'object' || Array.isArray(p)) return null;
    const out = {};
    const line = (v, n) => typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n) : '';
    const store = line(p.store, 80);
    if (store) out.store = store;
    const notes = typeof p.notes === 'string' ? p.notes.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, 1000) : '';
    if (notes) out.notes = notes;
    if (realDate(p.warrantyUntil)) out.warrantyUntil = p.warrantyUntil;
    if (realDate(p.returnBy)) out.returnBy = p.returnBy;
    const files = Array.isArray(p.files) ? Array.from(new Set(p.files.filter(f => typeof f === 'string' && FILE_ID_RE.test(f)))).slice(0, MAX_PURCHASE_FILES) : [];
    if (files.length) out.files = files;
    return out;
  }
  // every receipt id the items point to (to know whether a receipt is still used somewhere: another scenario, an undo)
  function purchaseFileIds(itemLists) {
    const ids = new Set();
    (itemLists || []).forEach(list => (list || []).forEach(it => { if (isPurchase(it) && Array.isArray(it.purchase.files)) it.purchase.files.forEach(f => ids.add(f)); }));
    return ids;
  }
  // the warranty and the return window on `today`: state 'ok' / 'soon' / 'ended' and the days left (negative: past)
  const WARRANTY_SOON = 30, RETURN_SOON = 7;
  function purchaseStatus(it, today) {
    const p = isPurchase(it) ? it.purchase : {}, out = {};
    const left = iso => utcDays(iso) - utcDays(today);
    if (realDate(p.warrantyUntil)) { const d = left(p.warrantyUntil); out.warranty = { until: p.warrantyUntil, days: d, state: d < 0 ? 'ended' : d <= WARRANTY_SOON ? 'soon' : 'ok' }; }
    if (realDate(p.returnBy)) { const d = left(p.returnBy); out.ret = { by: p.returnBy, days: d, state: d < 0 ? 'ended' : d <= RETURN_SOON ? 'soon' : 'ok' }; }
    return out;
  }
  // The end of a warranty and the last day to return something, as agenda events of their own (not saved: made from
  // the purchase each time). Reminded a month before the warranty ends and 3 days before the return window closes.
  const PURCHASE_REMIND = { warranty: 30, returnby: 3 };
  function purchaseEvents(items) {
    const out = [];
    (items || []).forEach(it => {
      if (!isPurchase(it) || it.active === false) return;
      const p = it.purchase, name = it.name || 'Purchase';
      if (realDate(p.warrantyUntil)) out.push({ id: 'pw-' + it.id, kind: 'event', type: 'warranty', name, purchaseLabel: 'Warranty ends', start: p.warrantyUntil, remind: PURCHASE_REMIND.warranty, virtual: true, src: it.id });
      if (realDate(p.returnBy)) out.push({ id: 'pr-' + it.id, kind: 'event', type: 'returnby', name, purchaseLabel: 'Last day to return', start: p.returnBy, remind: PURCHASE_REMIND.returnby, virtual: true, src: it.id });
    });
    return out;
  }

  /* ---------- projection ---------- */
  // an asset's value in month mi: its value at the plan's start (or in the month you get it), growing (or losing value,
  // with a negative growth) by its yearly percentage; nothing before you have it or after you sell it
  function assetValue(it, mi, S) {
    if (!it || it.kind !== 'asset' || it.active === false) return 0;
    const from = okMonth(it.start) ? mIdx(it.start) : null, to = okMonth(it.end) ? mIdx(it.end) : null;
    if ((from != null && mi < from) || (to != null && mi > to)) return 0;
    const base = from != null && from > S ? from : S;
    return Math.max(0, num(it.amount) * Math.pow(1 + num(it.growth) / 100, (mi - base) / 12));
  }

  function compute(st, rawItems) {
    const S = mIdx(st.startMonth), H = st.horizon;
    const sd = st.startDay || 1, dim0 = daysIn(S);
    const late = st.noDayOut === 'last';
    const eDay = (it, mi) => effDay(it, mi, late);
    const z = () => new Array(H).fill(0);
    const months = Array.from({ length: H }, (_, i) => S + i);
    const lastMi = S + H - 1;
    const T = { income: z(), extra: z(), costs: z(), budget: z(), loans: z(), debts: z(), spend: z(), potSpend: z(), saved: z() };
    const rows = [], debtLines = [], debtExcluded = [], excludedBal = [], events = [], info = {}, goals = [];
    // a debt counts in debt totals, unless it is left out of them like a loan (asked 2026-11-10); its payments still count
    const debtLine = (it, sch) => {
      if (it.excludeDebt) { debtExcluded.push(it); excludedBal.push(sch.bal); }
      else debtLines.push({ item: it, startBal: sch.startBal, bal: sch.bal, endMi: sch.endMi, open: sch.open, interest: 0 });
    };
    const undated = [];   // money in or out with no date at all (a one-time item without a month, a debt paid "later"): in no month
    const catSpan = Math.min(12, H);
    const cats = new Map(), catsByMonth = months.map(() => new Map());
    const addCat = (cat, i, v) => { if (!v) return; catsByMonth[i].set(cat, (catsByMonth[i].get(cat) || 0) + v); if (i < catSpan) cats.set(cat, (cats.get(cat) || 0) + v); };
    // budget pots: regular costs marked as pots keep what isn't spent
    const pots = rawItems.filter(it => it.kind === 'expense' && it.pot && it.active !== false);
    const potIds = new Set(pots.map(it => it.id));
    // your accounts (0.33): which one each row takes money from (from) or puts it in (to)
    const accts = accountsOf(st), acctType = {};
    accts.forEach(a => { acctType[a.id] = a.type; });
    const res = (a, type) => resolveAccount(accts, a, type);
    const followHv = followHave(st, rawItems);
    // the kind of account a one-time item or agenda cost uses: 'current', 'savings' or a budget pot
    const acctOf = a => { a = a || 'current'; if (a.startsWith('pot:')) return potIds.has(a.slice(4)) ? a : 'current'; if (acctType[a]) return acctType[a]; return a === 'savings' ? 'savings' : 'current'; };
    // When the plan starts mid-month, only what is still to come in that month counts: dated items on or after the
    // start day, and the remaining share of items without a day (they are spread evenly over the month, day by day).
    const restShare = (dim0 - sd + 1) / dim0;
    // In a first month that starts mid-month (after a check-in) only what is still to come counts. Money without a day
    // counts on the 1st (or the last day): on the 1st it was already paid, and is in the balances you entered.
    const firstShare = (it, group, mi) => {
      if (sd <= 1 || mi !== S) return 1;
      const d = eDay(it, S);
      if (d) return d >= sd ? 1 : 0;
      return restShare;
    };
    // loans, debts and goals keep their schedule; only the money moving in the first month is scaled
    const firstCash = (it, arr) => { const out = arr.slice(); if (sd > 1 && !eDay(it, S)) out[0] *= restShare; return out; };
    const firstAfter = it => (sd > 1 && eDay(it, S) < sd) ? S + 1 : S;
    // agenda events with a cost become one-time spending on the event's date
    const items = rawItems.slice();
    const winFrom = isoOf(Math.floor(S / 12), S % 12, 1), winTo = isoOf(Math.floor(lastMi / 12), lastMi % 12, daysIn(lastMi));
    rawItems.forEach(it => {
      if (it.kind !== 'event' || !(num(it.cost) > 0) || it.countCost === false) return;
      occurrences([it], winFrom, winTo).forEach(o => items.push({ id: 'evc-' + it.id + '-' + o.start, kind: 'once', dir: 'out', name: it.name, amount: num(it.cost), month: o.start.slice(0, 7), day: +o.start.slice(8, 10), account: it.costFrom || 'current', category: it.costCategory || EV_LABELS[it.type] || 'Other', important: !!it.important, active: true, virtual: true, src: it.id }));
    });

    // a loan's money coming in (optional) is money in on that date
    rawItems.forEach(it => {
      const r = it.kind === 'loan' && it.received;
      if (!r || !okMonth(r.month) || !(num(r.amount) > 0)) return;
      items.push({ id: 'loanin-' + it.id, kind: 'once', dir: 'in', name: (it.name || 'Loan') + ' (loan paid out)', amount: num(r.amount), month: r.month, day: dayOf(r), account: it.account || 'current', important: !!it.important, active: it.active !== false, loanIn: true, src: it.id });
    });

    for (const it of items) {
      if (!FIN_KINDS.includes(it.kind)) continue;
      const on = it.active !== false;
      if (it.kind === 'income' || it.kind === 'expense' || it.kind === 'saving') {
        const r = recurAmounts(it, S, H);
        info[it.id] = { s: r.s, e: r.e, perMonth: r.perMonthAt(Math.max(S, r.s)), perMonthAt: r.perMonthAt, months: r.months };
        if (!on) continue;
        let key = it.kind === 'income' ? 'income' : it.kind === 'saving' ? 'saved' : it.pot ? 'budget' : 'costs';
        // a transfer goes from an account (the main current account) to an account (the main savings account). From a
        // current account to a savings account it is set aside, as always; anything else only moves money between
        // your accounts ('move'): it is no money in, out or set aside.
        const row = { item: it, group: key, values: r.vals, acct: key === 'budget' ? 'pot:' + it.id : 'current' };
        if (it.kind === 'saving') {
          row.from = res(it.account, null); row.to = res(it.toAccount || 'savings', null);
          const tf = acctType[row.from], tt = acctType[row.to];
          if (!(tf === 'current' && tt === 'savings')) {
            key = row.group = 'move';
            row.fx = row.from === row.to ? { cur: 0, sav: 0 } : { cur: (tt === 'current') - (tf === 'current'), sav: (tt === 'savings') - (tf === 'savings') };
          }
        }
        // full0: the whole amount of the first month, before only the part still to come is counted
        row.full0 = r.vals[0];
        r.vals[0] *= firstShare(it, key, S);
        if (key !== 'move') r.vals.forEach((v, i) => { T[key][i] += v; if (key === 'costs' || key === 'budget') addCat(it.category || 'Other', i, v); });
        rows.push(row);
        const day = dayOf(it);
        if (r.s > S && r.s < S + H) events.push({ mi: r.s, day, type: 'start', item: it, amount: amountAt(it, r.s, S) });
        if (r.e !== Infinity && r.e >= S && r.e < S + H - 1) events.push({ mi: r.e, day, type: 'end', item: it, amount: r.perMonthAt(r.e) });
      } else if (it.kind === 'once') {
        const vals = z();
        const m = idxOr(it.month, NaN), i = m - S;
        const amt = num(it.amount);
        const acct = acctOf(it.account);
        if (!it.virtual) info[it.id] = { mi: m };
        if (!on) continue;
        const group = it.dir === 'in' ? 'extra' : 'spend';
        if (!okMonth(it.month) && !it.virtual && amt > 0) undated.push({ item: it, group, acct, amount: amt });
        if (i >= 0 && i < H) {
          const v = amt * firstShare(it, group, m);
          if (v) {
            vals[i] = v;
            if (group === 'extra') T.extra[i] += v;
            else { T.spend[i] += v; if (acct.startsWith('pot:')) T.potSpend[i] += v; else addCat(it.category || 'Other', i, v); }
            events.push({ mi: m, day: dayOf(it), type: it.dir === 'in' ? 'in' : 'out', item: it, amount: v });
          }
        }
        rows.push({ item: it, group, values: vals, full0: i === 0 && vals[0] ? amt : vals[0], acct });
      } else if (it.kind === 'loan') {
        const S0 = firstAfter(it);
        const sch = loanSchedule(it, S, H, S0);
        const base = loanSchedule(it, S, H, S0, true);
        sch.baseEnd = base.endMi; sch.baseNever = base.never; sch.baseInterest = base.totalInterest;
        info[it.id] = sch;
        if (!on) continue;
        const cash = firstCash(it, sch.pay);
        cash.forEach((v, i) => { T.loans[i] += v; addCat('Loans & debts', i, v); });
        rows.push({ item: it, group: 'loans', values: cash, full0: sch.pay[0], acct: 'current' });
        // a loan marked "leave out of debt totals" (e.g. a mortgage) still costs money each month but isn't counted as debt
        if (it.excludeDebt) { debtExcluded.push(it); excludedBal.push(sch.bal); }
        else debtLines.push({ item: it, startBal: sch.startBal, bal: sch.bal, endMi: sch.endMi, open: sch.never, interest: sch.mode !== 'until' && !sch.never ? sch.totalInterest : 0 });
        const day = dayOf(it);
        if (sch.first > S && sch.first < S + H) events.push({ mi: sch.first, day, type: 'start', item: it, amount: sch.firstPay });
        if (sch.endMi != null && sch.endMi >= S && sch.endMi < S + H) events.push({ mi: sch.endMi, day, type: 'payoff', item: it, amount: num(it.payment) || sch.firstPay });
      } else if (it.kind === 'debt') {
        const day = dayOf(it);
        const Sd = (sd > 1 && okMonth(it.month) && mIdx(it.month) <= S && eDay(it, S) < sd) ? S + 1 : S;
        const sch = debtSchedule(it, S, H, Sd, { sd, late });
        info[it.id] = sch;
        if (!on) continue;
        if (sch.custom) {
          // one row per payment, each on its own day
          sch.paid.forEach(p => {
            if (p.before) return;
            const i = p.mi - S;
            if (i < 0 || i >= H) return;
            const vals = z();
            vals[i] = p.amount; T.debts[i] += p.amount; addCat('Loans & debts', i, p.amount);
            rows.push({ item: Object.assign({}, it, { day: p.day || undefined, weekend: undefined, ownDay: true }), group: 'debts', values: vals, full0: vals[0], acct: 'current' });
            events.push({ mi: p.mi, day: p.day || 0, type: 'repay', item: it, amount: p.amount });
          });
          if (sch.open && sch.left > 0.005) undated.push({ item: it, group: 'debts', acct: 'current', amount: sch.left });
          debtLine(it, sch);
          continue;
        }
        const cash = firstCash(it, sch.pay);
        cash.forEach((v, i) => { T.debts[i] += v; addCat('Loans & debts', i, v); });
        rows.push({ item: it, group: 'debts', values: cash, full0: sch.pay[0], acct: 'current' });
        if (sch.open && num(it.amount) > 0) undated.push({ item: it, group: 'debts', acct: 'current', amount: num(it.amount) });
        debtLine(it, sch);
        if (!sch.open && sch.firstMi != null) {
          if (sch.parts === 1) {
            if (sch.firstMi >= Sd && sch.firstMi < S + H) events.push({ mi: sch.firstMi, day, type: 'repay', item: it, amount: num(it.amount) });
          } else {
            if (sch.firstMi >= Sd && sch.firstMi < S + H) events.push({ mi: sch.firstMi, day, type: 'repay-start', item: it, amount: num(it.amount) / sch.parts, parts: sch.parts });
            if (sch.endMi != null && sch.endMi > sch.firstMi && sch.endMi < S + H) events.push({ mi: sch.endMi, day, type: 'payoff', item: it, amount: num(it.amount) / sch.parts, isDebt: true });
          }
        }
      } else if (it.kind === 'goal') {
        // a goal that follows an account starts from its share of that account's balance (followHave)
        const fh = followHv[it.id];
        const g = goalSchedule(fh != null ? Object.assign({}, it, { have: fh }) : it, S, H);
        if (fh != null) g.follow = res(it.toAccount, 'savings');
        info[it.id] = g;
        if (!on) continue;
        goals.push({ item: it, g });
        const cash = firstCash(it, g.contrib);
        cash.forEach((v, i) => { T.saved[i] += v; });
        rows.push({ item: it, group: 'saved', values: cash, full0: g.contrib[0], acct: 'current' });
        if (g.reachedMi != null && g.reachedMi > S && g.reachedMi < S + H) events.push({ mi: g.reachedMi, day: 0, type: 'goal', item: it, amount: g.target });
        if (it.spend && g.n && g.dl < S + H) {
          const vals = z(), i = g.dl - S, v = g.achieved;
          vals[i] = v; T.spend[i] += v; addCat(it.category || 'Savings goals', i, v);
          rows.push({ item: Object.assign({}, it, { kind: 'once', dir: 'out', account: it.toAccount || 'savings', virtual: true, src: it.id }), group: 'spend', values: vals, acct: 'savings' });
          events.push({ mi: g.dl, day: 0, type: 'out', item: Object.assign({}, it, { account: 'savings', category: it.category || 'Savings goal' }), amount: v });
        }
      }
    }

    // which of your accounts each row takes money from and puts it in (a budget pot is none of them)
    const sidesOf = (group, acct, it) => {
      if (group === 'budget') return { from: res(it.account, 'current') };
      if (acct.startsWith('pot:')) return {};
      if (group === 'income') return { to: res(it.account, 'current') };
      if (group === 'extra') return { to: res(it.account, acct) };
      if (group === 'spend') return { from: res(it.account, acct) };
      if (group === 'saved') return { from: res(it.account, 'current'), to: res(it.toAccount, 'savings') };   // a goal
      return { from: res(it.account, 'current') };
    };
    rows.concat(undated).forEach(r => { if (!('from' in r) && !('to' in r)) Object.assign(r, sidesOf(r.group, r.acct || 'current', r.item)); });
    // money moving between your current account, savings and budget pots
    const curD = z(), savD = z(), potD = {}, acctD = {};
    pots.forEach(p => { potD[p.id] = z(); });
    accts.forEach(a => { acctD[a.id] = z(); });
    rows.forEach(r => {
      const fx = rowFx(r);
      const from = r.from !== r.to ? acctD[r.from] : null, to = r.from !== r.to ? acctD[r.to] : null;
      r.values.forEach((v, i) => {
        if (!v) return;
        curD[i] += fx.cur * v; savD[i] += fx.sav * v;
        if (fx.pot && potD[fx.pot]) potD[fx.pot][i] += fx.potSign * v;
        if (from) from[i] -= v;
        if (to) to[i] += v;
      });
    });
    // each account on its own; they add up to the current account and savings totals
    const acctBal = {}, openAcct = {};
    accts.forEach(a => {
      openAcct[a.id] = num(a.opening);
      let b = openAcct[a.id];
      acctBal[a.id] = acctD[a.id].map(d => (b += d));
    });
    const curAccts = accts.filter(a => a.type === 'current');
    const current = z(), savings = z(), potTotal = z(), total = z(), totalIn = z(), totalOut = z(), leftover = z(), debt = z(), setAside = z();
    const potBal = {};
    pots.forEach(p => { potBal[p.id] = z(); });
    let cur = st.openingCurrent, sav = st.openingSavings;
    const potRun = {};
    pots.forEach(p => { potRun[p.id] = num((st.pots || {})[p.id]); });
    const openPots = pots.reduce((a, p) => a + potRun[p.id], 0);
    for (let i = 0; i < H; i++) {
      totalIn[i] = T.income[i] + T.extra[i];
      totalOut[i] = T.costs[i] + T.loans[i] + T.debts[i] + T.spend[i];
      setAside[i] = T.saved[i] + T.budget[i];
      leftover[i] = curD[i];
      cur += curD[i]; sav += savD[i];
      let pt = 0;
      pots.forEach(p => { potRun[p.id] += potD[p.id][i]; potBal[p.id][i] = potRun[p.id]; pt += potRun[p.id]; });
      current[i] = cur; savings[i] = sav; potTotal[i] = pt; total[i] = cur + sav + pt;
      debt[i] = debtLines.reduce((a, d) => a + d.bal[i], 0);
    }
    // net worth: your money, plus what you own (assets), minus everything you owe (also loans left out of debt totals)
    const assetItems = rawItems.filter(it => it.kind === 'asset' && it.active !== false);
    const assets = z(), debtAll = z(), netWorth = z();
    for (let i = 0; i < H; i++) {
      assets[i] = assetItems.reduce((a, it) => a + assetValue(it, S + i, S), 0);
      debtAll[i] = debt[i] + excludedBal.reduce((a, b) => a + (b[i] || 0), 0);
      netWorth[i] = total[i] + assets[i] - debtAll[i];
    }
    assetItems.forEach(it => { info[it.id] = { valueAt: mi => assetValue(it, mi, S) }; });
    const openTotal = st.openingCurrent + st.openingSavings + openPots;
    const debtNow = debtLines.reduce((a, d) => a + d.startBal, 0);
    const interestToGo = debtLines.reduce((a, d) => a + d.interest, 0);
    const live = debtLines.filter(d => d.startBal > 0.5);
    let debtFree = null;
    const debtOpen = live.filter(d => d.open).length;
    if (live.length && !debtOpen) debtFree = Math.max(...live.map(d => d.endMi == null ? S : d.endMi));

    // the safety buffer is only a warning line: it never changes any amount
    const buf = st.buffer;
    let lo = 0; for (let i = 1; i < H; i++) if (total[i] < total[lo]) lo = i;
    const firstBelow = buf > 0 ? total.findIndex(v => v < buf) : -1;
    const belowCount = buf > 0 ? total.filter(v => v < buf).length : 0;
    const firstNeg = total.findIndex(v => v < 0);
    const firstCurNeg = current.findIndex(v => v < 0);
    if (firstNeg >= 0) events.push({ mi: S + firstNeg, day: 0, type: 'neg', amount: total[firstNeg] });
    if (firstBelow >= 0 && firstBelow !== firstNeg) events.push({ mi: S + firstBelow, day: 0, type: 'below', amount: total[firstBelow] });
    // with several current accounts, each one warns on its own, also when the others make up for it
    if (curAccts.length > 1) curAccts.forEach(a => { const k = acctBal[a.id].findIndex(v => v < -0.5); if (k >= 0) events.push({ mi: S + k, day: 0, type: 'acctneg', acct: { id: a.id, name: a.name }, amount: acctBal[a.id][k] }); });
    else if (firstCurNeg >= 0 && firstCurNeg !== firstNeg) events.push({ mi: S + firstCurNeg, day: 0, type: 'curneg', amount: current[firstCurNeg] });
    pots.forEach(p => { const k = potBal[p.id].findIndex(v => v < -0.5); if (k >= 0) events.push({ mi: S + k, day: 0, type: 'potneg', item: p, amount: potBal[p.id][k] }); });
    const order = { neg: 0, below: 1, curneg: 2, acctneg: 2, potneg: 3, in: 4, out: 5, repay: 6, 'repay-start': 7, payoff: 8, goal: 9, start: 10, end: 11 };
    events.sort((a, b) => a.mi - b.mi || (a.day || 0) - (b.day || 0) || order[a.type] - order[b.type]);   // bug found: by type before day put 18 Dec above 3 Dec

    const years = [];
    for (let i = 0; i < H; i++) {
      const y = Math.floor((S + i) / 12);
      let Y = years[years.length - 1];
      if (!Y || Y.year !== y) { Y = { year: y, firstMi: S + i, lastMi: S + i, months: 0, inn: 0, out: 0, saved: 0, left: 0, end: 0, debt: 0 }; years.push(Y); }
      Y.months++; Y.lastMi = S + i; Y.inn += totalIn[i]; Y.out += totalOut[i]; Y.saved += setAside[i]; Y.left += leftover[i]; Y.end = total[i]; Y.debt = debt[i];
    }

    return { S, H, sd, late, months, T, rows, undated, debtLines, events, info, cats, catsByMonth, catSpan, current, savings, potTotal, potBal, pots, goals, total, totalIn, totalOut, setAside, leftover, debt, openTotal, openCur: st.openingCurrent, openSav: st.openingSavings, openPots, openPotMap: Object.assign({}, st.pots || {}), debtNow, interestToGo, debtFree, debtOpen, debtExcluded, assets, debtAll, netWorth, hasAssets: assetItems.length > 0, excludedLines: debtExcluded.map((it, k) => ({ item: it, bal: excludedBal[k] })), lo, buffer: buf, belowCount, years, accts, acctBal, openAcct, multiAcct: accts.length > 2 };
  }

  // How a row moves money: { cur, sav, pot (id), potSign }. A transfer between your accounts brings its own.
  const rowFx = r => r.fx || effectOf(r.group, r.acct);
  function effectOf(group, acct) {
    const a = acct || 'current';
    const pot = a.startsWith('pot:') ? a.slice(4) : null;
    switch (group) {
      case 'income': return { cur: 1, sav: 0 };
      case 'extra': return pot ? { cur: 0, sav: 0, pot, potSign: 1 } : a === 'savings' ? { cur: 0, sav: 1 } : { cur: 1, sav: 0 };
      case 'spend': return pot ? { cur: 0, sav: 0, pot, potSign: -1 } : a === 'savings' ? { cur: 0, sav: -1 } : { cur: -1, sav: 0 };
      case 'saved': return { cur: -1, sav: 1 };
      case 'budget': return { cur: -1, sav: 0, pot, potSign: 1 };
      default: return { cur: -1, sav: 0 };
    }
  }
  const dayOfRow = (r, mi) => r.item.kind === 'once' || r.item.virtual || r.item.ownDay ? dayOf(r.item) : dayIn(r.item, mi);
  // Day-level view of one month. Dated items land on their day; items without a day are spread evenly over the
  // month, so on any day you see the share used so far (in the first month of a mid-month plan: over the days left).
  function runningFor(c, i) {
    const mi = c.S + i, dim = daysIn(mi);
    const d0 = i === 0 && c.sd > 1 ? c.sd - 1 : 0;
    const startCur = i === 0 ? c.openCur : c.current[i - 1];
    const startSav = i === 0 ? c.openSav : c.savings[i - 1];
    const startPot = i === 0 ? c.openPots : c.potTotal[i - 1];
    // each account on its own (0.33)
    const accts = c.accts || [], startAcct = {}, undAcct = {};
    accts.forEach(a => { startAcct[a.id] = i === 0 ? c.openAcct[a.id] : c.acctBal[a.id][i - 1]; undAcct[a.id] = 0; });
    const evs = [];
    for (const r of c.rows) {
      const v = r.values[i];
      if (!(v > 0)) continue;
      const fx = rowFx(r);
      const d = effDay(r.item, mi, c.late), nodate = !!d && !dayOfRow(r, mi);   // nodate: no day set, counted on the 1st or the last day
      // full: the whole amount for the month; amt: what counts (in a mid-month first month only the part still to come)
      evs.push({ name: r.item.name, group: r.group, acct: r.acct, item: r.item, amt: v, full: i === 0 && r.full0 > v ? r.full0 : v, cur: fx.cur * v, sav: fx.sav * v, pot: fx.pot ? fx.potSign * v : 0, from: r.from, to: r.to, day: d ? Math.min(d, dim) : 0, nodate });
    }
    evs.sort((a, b) => a.day - b.day || b.amt - a.amt);
    const dated = evs.filter(e => e.day > 0), und = evs.filter(e => !e.day);
    const undCur = und.reduce((a, e) => a + e.cur, 0), undSav = und.reduce((a, e) => a + e.sav, 0), undPot = und.reduce((a, e) => a + e.pot, 0);
    const frac = d => Math.max(0, Math.min(1, (d - d0) / (dim - d0)));
    let cur = startCur, sav = startSav, pot = startPot;
    for (const e of dated) { cur += e.cur; sav += e.sav; pot += e.pot; e.curAfter = cur + undCur * frac(e.day); e.savAfter = sav + undSav * frac(e.day); }
    und.forEach(e => { if (e.from === e.to) return; if (e.from in undAcct) undAcct[e.from] -= e.amt; if (e.to in undAcct) undAcct[e.to] += e.amt; });
    return { startCur, startSav, startPot, dim, d0, frac, rows: evs, dated, und, undCur, undSav, undPot, startAcct, undAcct };
  }
  // what a row of runningFor does to one account
  const acctEffect = (e, id) => e.from === e.to ? 0 : (e.to === id ? e.amt : 0) - (e.from === id ? e.amt : 0);
  const portion = (e, d, run) => e.day ? (e.day <= d ? 1 : 0) : run.frac(d);
  // balance at the end of day `day`
  function balanceAt(run, day) {
    const f = run.frac(day);
    let cur = run.startCur + run.undCur * f, sav = run.startSav + run.undSav * f, pot = run.startPot + run.undPot * f;
    for (const e of run.dated) { if (e.day <= day) { cur += e.cur; sav += e.sav; pot += e.pot; } }
    // each account on its own
    const accts = {};
    Object.keys(run.startAcct || {}).forEach(id => {
      let v = run.startAcct[id] + run.undAcct[id] * f;
      for (const e of run.dated) if (e.day <= day) v += acctEffect(e, id);
      accts[id] = v;
    });
    return { cur, sav, pot, total: cur + sav + pot, accts };
  }

  /* ---------- cash flow: where the money goes between two dates ---------- */
  // The plan's first and last day
  const planSpan = c => ({ from: mKey(c.S) + '-' + pad2(c.sd || 1), to: mKey(c.S + c.H - 1) + '-' + pad2(daysIn(c.S + c.H - 1)) });
  // What each plan row moves between two dates (both included, YYYY-MM-DD), with the same day rules as Month by month:
  // dated amounts count when their day is in the range, the rest is spread over the month. A whole month gives the
  // same totals as Month by month. The range is cut to the plan (clipped says so).
  function flowBetween(c, from, to) {
    const span = planSpan(c);
    const a0 = from < span.from ? span.from : from, b0 = to > span.to ? span.to : to;
    const out = { from: a0, to: b0, clipped: a0 !== from || b0 !== to, rows: [], inn: 0, out: 0, aside: 0, net: 0, dCur: 0, dSav: 0, dPot: 0, empty: true };
    if (!(a0 <= b0)) { out.from = from; out.to = to; return out; }
    const byKey = new Map(), fm = mIdx(a0.slice(0, 7)), tm = mIdx(b0.slice(0, 7));
    for (let mi = fm; mi <= tm; mi++) {
      const i = mi - c.S, run = runningFor(c, i);
      const a = mi === fm ? +a0.slice(8, 10) : 1, b = mi === tm ? +b0.slice(8, 10) : run.dim;
      const spread = run.frac(b) - run.frac(a - 1);
      for (const e of run.rows) {
        const share = e.day ? (e.day >= a && e.day <= b ? 1 : 0) : spread;
        if (!(share > 0)) continue;
        const k = e.group + '|' + (e.acct || 'current') + '|' + (e.item.id || e.name);
        let r = byKey.get(k);
        if (!r) { r = { group: e.group, acct: e.acct || 'current', item: e.item, name: e.name || 'Untitled', amount: 0, cur: 0, sav: 0, pot: 0 }; byKey.set(k, r); }
        r.amount += e.amt * share; r.cur += e.cur * share; r.sav += e.sav * share; r.pot += e.pot * share;
      }
    }
    for (const r of byKey.values()) {
      if (!(r.amount > 0.004)) continue;
      out.rows.push(r);
      // a transfer between your own accounts (0.33) is no money in, out or set aside
      const dir = r.group === 'income' || r.group === 'extra' ? 'in' : r.group === 'saved' || r.group === 'budget' ? 'aside' : r.group === 'move' ? 'move' : 'out';
      r.dir = dir;
      if (dir === 'in') out.inn += r.amount; else if (dir === 'out') out.out += r.amount; else if (dir === 'aside') out.aside += r.amount;
      out.dCur += r.cur; out.dSav += r.sav; out.dPot += r.pot;
    }
    out.rows.sort((x, y) => y.amount - x.amount);
    out.net = out.inn - out.out;
    out.empty = !out.rows.length;
    return out;
  }
  // The category a row of money out belongs to (loans and debts share one)
  const flowCategory = r => r.group === 'loans' || r.group === 'debts' ? 'Loans & debts' : (r.item.category || 'Other');
  const FLOW_TYPES = { costs: 'Regular costs', loans: 'Loans & debts', debts: 'Loans & debts', spend: 'One-time' };
  // The flow chart's tree: sources -> money in -> groups -> what is in them. view 'category': categories with the
  // items in them; view 'type': regular costs, loans & debts and one-time spending with the categories in them;
  // view 'spend' (0.41): fixed, flexible and non-monthly with the categories in them (o.typeOf: category => type).
  // Labels are in English (the page translates them); `user` marks names the user typed. Small parts beyond the
  // limits go together in one node (more: how many).
  function flowTree(f, view, o) {
    o = Object.assign({ sources: 6, groups: 9, children: 6 }, o);
    const nodes = [], links = [];
    const add = n => { nodes.push(n); return n; };
    const top = (list, max, more) => {
      list.sort((x, y) => y.value - x.value);
      if (list.length <= max) return list;
      const keep = list.slice(0, max - 1), rest = list.slice(max - 1);
      return keep.concat([more(rest)]);
    };
    // sources: what came in, by name
    const srcMap = new Map();
    f.rows.filter(r => r.dir === 'in').forEach(r => {
      const k = r.name.trim().toLowerCase();
      const s = srcMap.get(k) || { label: r.name, value: 0, items: [] };
      s.value += r.amount; s.items.push(r.item); srcMap.set(k, s);
    });
    const deficit = f.net < -0.004 ? -f.net : 0, surplus = f.net > 0.004 ? f.net : 0;
    const srcs = top([...srcMap.values()], o.sources, rest => ({ label: 'Other income', value: rest.reduce((a, x) => a + x.value, 0), more: rest.length, items: [] }));
    const mid = { id: 'in', col: 1, type: 'in', label: 'Money in', value: f.inn + deficit };
    srcs.forEach((s, k) => { add({ id: 'src' + k, col: 0, type: 'source', label: s.label, user: !s.more, value: s.value, more: s.more || 0, item: s.items.length === 1 ? s.items[0] : null }); links.push({ s: 'src' + k, t: 'in', value: s.value }); });
    if (deficit) { add({ id: 'balance', col: 0, type: 'balance', label: 'From your balance', value: deficit }); links.push({ s: 'balance', t: 'in', value: deficit }); }
    add(mid);
    // saved: what is left of the money in, split per account when every account grew
    if (surplus) {
      add({ id: 'saved', col: 2, type: 'saved', label: 'Saved', value: surplus });
      links.push({ s: 'in', t: 'saved', value: surplus });
      const parts = [['cur', 'Current account', f.dCur], ['sav', 'Savings', f.dSav], ['pot', 'Budget pots', f.dPot]].filter(p => Math.abs(p[2]) > 0.004);
      if (parts.length > 1 && parts.every(p => p[2] > 0)) parts.forEach(p => { add({ id: 'saved-' + p[0], col: 3, type: 'account', label: p[1], value: p[2], parent: 'saved' }); links.push({ s: 'saved', t: 'saved-' + p[0], value: p[2] }); });
    }
    // money out: groups and what is in them
    const gMap = new Map();
    const typeOf = view === 'spend' ? (o.typeOf || (k => spendTypeOf(k, null, null))) : null;
    f.rows.filter(r => r.dir === 'out').forEach(r => {
      const gl = view === 'spend' ? SPEND_TYPES[typeOf(flowCategory(r))] : view === 'type' ? FLOW_TYPES[r.group] || 'One-time' : flowCategory(r);
      const isLoan = r.group === 'loans' || r.group === 'debts';
      // the second step: categories (by type, and in 'spend' also Loans & debts), else the items
      const byCat = view === 'spend' || (view === 'type' && !isLoan);
      const cl = view === 'spend' ? flowCategory(r) : byCat ? (r.item.category || 'Other') : r.name;
      const g = gMap.get(gl) || { label: gl, user: false, value: 0, kids: new Map() };   // category names are translated when they are the app's own
      g.value += r.amount;
      const ck = cl.trim().toLowerCase(), ch = g.kids.get(ck) || { label: cl, user: !byCat, category: byCat, value: 0, items: [] };
      ch.value += r.amount; ch.items.push(r.item); g.kids.set(ck, ch); gMap.set(gl, g);
    });
    const groups = top([...gMap.values()], o.groups, rest => ({ label: 'Everything else', value: rest.reduce((a, x) => a + x.value, 0), more: rest.length, kids: new Map() }));
    groups.forEach((g, gi) => {
      const gid = 'g' + gi;
      add({ id: gid, col: 2, type: 'group', label: g.label, user: !g.more && g.user, category: !g.more && view !== 'type' && view !== 'spend' ? g.label : null, value: g.value, more: g.more || 0, color: gi });
      links.push({ s: 'in', t: gid, value: g.value });
      const kids = [...g.kids.values()];
      // a group with only itself in it shows no second step
      if (!kids.length || (kids.length === 1 && kids[0].label.trim().toLowerCase() === g.label.trim().toLowerCase())) return;
      top(kids, o.children, rest => ({ label: 'Other', value: rest.reduce((a, x) => a + x.value, 0), more: rest.length, items: [] })).forEach((ch, ci) => {
        const id = gid + '-' + ci;
        add({ id, col: 3, type: 'child', label: ch.label, user: !ch.more && ch.user, category: ch.category && !ch.more ? ch.label : null, value: ch.value, more: ch.more || 0, parent: gid, color: gi, item: ch.items && ch.items.length === 1 ? ch.items[0] : null });
        links.push({ s: gid, t: id, value: ch.value });
      });
    });
    return { nodes, links, total: mid.value, inn: f.inn, out: f.out, net: f.net, deficit, surplus };
  }

  // How far a loan or debt is paid off. `original` is what it was when it started (optional; loans and debts can
  // start before the plan), `startBal` what is owed at the plan start, `left` what is owed now.
  function payoffProgress(original, startBal, left) {
    const total = Math.max(num(original), num(startBal));
    const paid = Math.max(0, total - Math.max(0, num(left)));
    return { total, paid, frac: total > 0 ? Math.min(1, paid / total) : 1, before: Math.max(0, total - num(startBal)) };
  }

  /* ---------- monthly check-in ---------- */
  // What the plan expects you to have on the morning of a date (null when the date is outside the plan)
  function projectedAt(c, iso) {
    const mi = mIdx(iso.slice(0, 7)), i = mi - c.S, d = +iso.slice(8, 10);
    if (i < 0 || i >= c.H || (i === 0 && d < c.sd)) return null;
    const run = runningFor(c, i), b = balanceAt(run, d - 1);
    // each pot on its own, with the same day rules
    const pots = {};
    c.pots.forEach(pt => {
      let v = i === 0 ? num((c.openPotMap || {})[pt.id]) : c.potBal[pt.id][i - 1];
      c.rows.forEach(r => {
        if (r.acct !== 'pot:' + pt.id || !r.values[i]) return;
        const fx = rowFx(r), dd = effDay(r.item, mi, c.late);
        v += fx.potSign * r.values[i] * (dd ? (dd <= d - 1 ? 1 : 0) : run.frac(d - 1));
      });
      pots[pt.id] = v;
    });
    return { cur: b.cur, sav: b.sav, pot: b.pot, total: b.total, pots, accts: b.accts };
  }
  // What a loan still owes on the morning of a date, according to the plan
  function loanBalanceAt(c, it, iso) {
    const s = c.info[it.id];
    if (!s || !s.bal) return num(it.balance);
    const mi = mIdx(iso.slice(0, 7)), i = mi - c.S, d = +iso.slice(8, 10);
    const ed = effDay(it, mi, c.late), paidThisMonth = ed > 0 && ed < d;
    if (i < 0 || (i === 0 && !paidThisMonth)) return s.startBal;
    if (i >= c.H) return s.bal[c.H - 1];
    return paidThisMonth ? s.bal[i] : s.bal[i - 1];
  }
  // Should the page ask for a check-in? When the plan start is more than a week old, unless you checked in during
  // the last 25 days (whatever date you entered) or asked to be reminded later. `today` is an ISO date, `now` a time in ms.
  function checkinDue(st, hasItems, today, now, laterIso, isExample) {
    if (!hasItems || !DATE_RE.test(today || '')) return false;
    const S = mIdx(st.startMonth), T = mIdx(today.slice(0, 7)), d = +today.slice(8, 10);
    const startOld = T > S || (T === S && d > (st.startDay || 1) + 6 && !isExample);
    if (!startOld) return false;
    const lastAt = (st.history || []).reduce((a, h) => (h && h.at || '') > a ? h.at : a, '');
    if (lastAt && (now - Date.parse(lastAt)) / 864e5 <= 25) return false;
    return !(laterIso && laterIso >= today);
  }
  const checkinLoans = items => items.filter(it => it.kind === 'loan' && it.active !== false && it.mode !== 'until');
  // Start the plan again from real balances on a date. `actual` = { cur, sav, pots: {id: amount}, loans: {id: balance} },
  // and with several accounts `accts: {id: amount}` (cur and sav are then their sums).
  // Yearly increases are baked into the amounts, loan balances and goal progress move to the new start.
  function applyCheckin(st, items, c, iso, actual, nowIso) {
    const newMi = mIdx(iso.slice(0, 7)), newDay = +iso.slice(8, 10);
    const p = projectedAt(c, iso);
    let accounts = null;
    if (Array.isArray(st.accounts) && st.accounts.length && actual.accts) {
      const pa = (p && p.accts) || {};
      accounts = st.accounts.map(a => Object.assign({}, a, { opening: Math.round(num(actual.accts[a.id] != null ? actual.accts[a.id] : pa[a.id] != null ? pa[a.id] : a.opening) * 100) / 100 }));
      const sum = t => Math.round(accounts.filter(a => a.type === t).reduce((x, a) => x + a.opening, 0) * 100) / 100;
      actual = Object.assign({}, actual, { cur: sum('current'), sav: sum('savings') });
    }
    const pots = Object.assign({}, actual.pots || {});
    const actPots = Object.values(pots).reduce((a, v) => a + num(v), 0);
    const entry = { date: iso, at: nowIso || new Date().toISOString(), planned: !!p, plannedCur: p ? p.cur : 0, plannedSav: p ? p.sav : 0, plannedPots: p ? p.pot : 0, plannedTotal: p ? p.total : 0, actualCur: num(actual.cur), actualSav: num(actual.sav), actualPots: actPots, actualTotal: num(actual.cur) + num(actual.sav) + actPots };
    const loans = actual.loans || {};
    const newItems = items.map(it => {
      const x = Object.assign({}, it);
      if ((x.kind === 'income' || x.kind === 'expense' || x.kind === 'saving') && (num(x.growth) || yearAmountsOf(x).length)) x.amount = Math.round(amountAt(it, newMi, c.S) * 100) / 100;
      if (x.kind === 'loan' && x.active !== false && x.mode !== 'until') {
        x.balance = Math.max(0, Math.round(num(loans[it.id] != null ? loans[it.id] : loanBalanceAt(c, it, iso)) * 100) / 100);
        if (idxOr(x.start, newMi) < newMi) x.start = mKey(newMi);
      }
      if (x.kind === 'goal' && x.active !== false) {
        const g = c.info[it.id], i = newMi - c.S;
        if (g && g.progress) x.have = Math.round((i <= 0 ? g.have : g.progress[Math.min(i, c.H) - 1]) * 100) / 100;
      }
      return x;
    });
    const newSettings = Object.assign({}, st, { startMonth: mKey(newMi), startDay: newDay, openingCurrent: num(actual.cur), openingSavings: num(actual.sav), pots, history: (st.history || []).filter(h => h.date !== iso).concat([entry]), example: false });   // checking in again for the same date replaces the earlier one
    if (accounts) newSettings.accounts = accounts;
    return { settings: newSettings, items: newItems, entry };
  }

  /* ---------- bank exports (CSV): reading them, recognizing the bank, turning rows into transactions ---------- */
  function parseCsv(text) {
    text = String(text).replace(/^﻿/, '');
    const first = text.split(/\r?\n/)[0] || '';
    const delim = [';', ',', '\t'].map(d => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
    const rows = []; let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
      else if (ch === '"') q = true;
      else if (ch === delim) { row.push(cur); cur = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some(v => v.trim())) rows.push(row); row = []; }
      else cur += ch;
    }
    row.push(cur); if (row.some(v => v.trim())) rows.push(row);
    return rows.map(r => r.map(v => v.trim()));
  }
  const DATE_FORMATS = {
    'YYYYMMDD': s => /^\d{8}$/.test(s) ? [s.slice(0, 4), s.slice(4, 6), s.slice(6, 8)] : null,
    'YYYY-MM-DD': s => { const m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/); return m ? [m[1], m[2], m[3]] : null; },
    'DD-MM-YYYY': s => { const m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/); return m ? [m[3], m[2], m[1]] : null; },
    'MM/DD/YYYY': s => { const m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/); return m ? [m[3], m[1], m[2]] : null; },
  };
  function toIso(fmt, s) {
    const p = DATE_FORMATS[fmt] && DATE_FORMATS[fmt](String(s).trim());
    if (!p) return '';
    const y = +p[0], mo = +p[1], d = +p[2];
    if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= daysIn(y * 12 + mo - 1))) return '';
    return y + '-' + pad2(mo) + '-' + pad2(d);
  }
  // A date the person typed: "21-10-2026", "21 oct", "Oct 21, 2026", "2026-10-21", "today", "tomorrow".
  // kind 'date' -> "YYYY-MM-DD" (or "YYYY-MM" when whole months are allowed), 'month' -> "YYYY-MM",
  // 'dom' -> "1".."31". '' when it can't be read. The day always comes first: 1/2/2026 is 1 February, never January 2.
  const MONTH_WORDS = ['jan', 'feb', 'mar|mrt|maa', 'apr', 'may|mei', 'jun', 'jul', 'aug', 'sep', 'oct|okt', 'nov', 'dec'];
  const monthWord = w => { w = w.toLowerCase(); if (w.length < 3) return 0; const i = MONTH_WORDS.findIndex(m => m.split('|').some(a => w.startsWith(a))); return i + 1; };
  function parseTypedDate(s, o) {
    o = o || {};
    const kind = o.kind || 'date', today = o.today || '2000-01-01';
    s = String(s == null ? '' : s).trim().toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g, '$1').replace(/,/g, ' ');
    if (!s) return '';
    if (kind === 'dom') { const m = s.match(/^(?:the\s+)?(\d{1,2})$/); return m && +m[1] >= 1 && +m[1] <= 31 ? String(+m[1]) : ''; }
    const ty = +today.slice(0, 4), tm = +today.slice(5, 7), td = +today.slice(8, 10);
    if (kind === 'date' && /^(today|vandaag)$/.test(s)) return today;
    if (kind === 'date' && /^(tomorrow|morgen)$/.test(s)) { const d = new Date(ty, tm - 1, td + 1); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
    if (kind === 'month' && /^(this month|deze maand)$/.test(s)) return today.slice(0, 7);
    const year = y => { y = +y; return y < 100 ? 2000 + y : y; };
    const okDay = (y, mo, d) => mo >= 1 && mo <= 12 && d >= 1 && d <= daysIn(y * 12 + mo - 1);
    const date = (y, mo, d) => okDay(y, mo, d) ? y + '-' + pad2(mo) + '-' + pad2(d) : '';
    const month = (y, mo) => mo >= 1 && mo <= 12 && y >= 1900 && y <= 2200 ? y + '-' + pad2(mo) : '';
    const parts = s.split(/[\s\-/.]+/).filter(Boolean);
    const words = parts.map(p => /^\d+$/.test(p) ? null : monthWord(p));
    if (words.some(w => w === 0)) return '';
    const wi = words.findIndex(w => w);
    const nums = parts.filter(p => /^\d+$/.test(p));
    let y = 0, mo = 0, d = 0;
    if (wi >= 0) {                                          // "21 oct 2026", "oct 21 2026", "oct 2026"
      mo = words[wi];
      if (nums.length === 2) { const a = nums[0], b = nums[1]; if (a.length === 4) { y = +a; d = +b; } else { d = +a; y = year(b); } }
      else if (nums.length === 1) { if (nums[0].length === 4 || (kind === 'month' && nums[0].length === 2 && +nums[0] > 31)) y = year(nums[0]); else d = +nums[0]; }
      else if (nums.length) return '';
    } else {
      if (nums.length !== parts.length) return '';
      if (nums.length === 1 && /^\d{8}$/.test(nums[0])) { const n = nums[0]; y = +n.slice(0, 4); mo = +n.slice(4, 6); d = +n.slice(6); }
      else if (nums.length === 3) {
        if (nums[0].length === 4) { y = +nums[0]; mo = +nums[1]; d = +nums[2]; }
        else { d = +nums[0]; mo = +nums[1]; y = year(nums[2]); }
      } else if (nums.length === 2) {
        if (nums[0].length === 4) { y = +nums[0]; mo = +nums[1]; }       // 2026-10
        else if (nums[1].length === 4) { mo = +nums[0]; y = +nums[1]; }  // 10/2026
        else if (kind === 'month') return '';
        else { d = +nums[0]; mo = +nums[1]; }                            // 21-10
      } else if (nums.length === 1 && kind === 'date' && nums[0].length <= 2) d = +nums[0];   // "21": this month
      else return '';
    }
    if (kind === 'month') return d ? '' : month(y || ty, mo);
    if (!mo) mo = tm;
    if (!d) return o.whole && y ? month(y, mo) : '';
    return date(y || ty, mo, d);
  }
  // "1.234,56", "-45,20", "+3750.00", "(12.50)" -> numbers
  function csvAmount(s) {
    s = String(s).trim();
    if (!s) return NaN;
    const neg = /^\(.*\)$/.test(s) || /^[-−]|-$/.test(s);
    s = s.replace(/[^\d.,]/g, '');
    // money has at most two decimals: groups of three digits after one kind of mark are thousands, "1.234" and
    // "1,234" both 1234 (found in a review, 2026-11-05: they became 1.234)
    if (/^\d{1,3}([.,])\d{3}(\1\d{3})*$/.test(s)) s = s.replace(/[.,]/g, '');
    const lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
    if (lc > ld) s = s.replace(/\./g, '').replace(',', '.'); else s = s.replace(/,/g, '');
    const n = parseFloat(s);
    return Number.isFinite(n) ? (neg ? -n : n) : NaN;
  }
  // Exports of banks in the Netherlands. Banks with a header row are recognized by their column names; a few send
  // files without one, so they are recognized by what the first row looks like and get column names here.
  const has = (h, name) => h.includes(name);
  const BANKS = [
    { id: 'ing', name: 'ING', test: h => has(h, 'naam / omschrijving') && has(h, 'af bij'), fmt: 'YYYYMMDD',
      cols: { date: 'datum', amount: 'bedrag (eur)', sign: 'af bij', name: 'naam / omschrijving', desc: 'mededelingen', account: 'tegenrekening', type: 'mutatiesoort' } },
    { id: 'rabobank', name: 'Rabobank', test: h => has(h, 'naam tegenpartij') && has(h, 'omschrijving-1'), fmt: 'YYYY-MM-DD',
      cols: { date: 'datum', amount: 'bedrag', name: 'naam tegenpartij', desc: 'omschrijving-1', account: 'tegenrekening iban/bban', type: 'code' } },
    { id: 'revolut', name: 'Revolut', test: h => has(h, 'started date') && has(h, 'state'), fmt: 'YYYY-MM-DD',
      cols: { date: 'started date', amount: 'amount', fee: 'fee', desc: 'description', type: 'type' }, skip: { col: 'state', re: /^(reverted|declined|failed|pending)$/i } },
    { id: 'bunq', name: 'bunq', test: h => has(h, 'counterparty') && has(h, 'interest date'), fmt: 'YYYY-MM-DD',
      cols: { date: 'date', amount: 'amount', name: 'name', desc: 'description', account: 'counterparty' } },
    { id: 'knab', name: 'Knab', test: h => has(h, 'creditdebet') && has(h, 'tegenrekeninghouder'), fmt: 'DD-MM-YYYY',
      cols: { date: 'transactiedatum', amount: 'bedrag', sign: 'creditdebet', name: 'tegenrekeninghouder', desc: 'omschrijving', account: 'tegenrekeningnummer', type: 'betaalwijze' } },
    { id: 'abnamro', name: 'ABN AMRO', fmt: 'YYYYMMDD',
      headerless: r => r.length >= 8 && /^[A-Z]{3}$/.test(r[1]) && /^\d{8}$/.test(r[2]) && /^\d{8}$/.test(r[5]),
      header: ['Rekeningnummer', 'Muntsoort', 'Transactiedatum', 'Beginsaldo', 'Eindsaldo', 'Rentedatum', 'Bedrag', 'Omschrijving'],
      cols: { date: 'transactiedatum', amount: 'bedrag', desc: 'omschrijving' } },
    { id: 'triodos', name: 'Triodos', fmt: 'DD-MM-YYYY',
      headerless: r => r.length >= 8 && /^\d{2}-\d{2}-\d{4}$/.test(r[0]) && /^(debet|credit)$/i.test(r[3]),
      header: ['Datum', 'Rekening', 'Bedrag', 'Debet/Credit', 'Naam tegenrekening', 'Tegenrekening', 'Code', 'Omschrijving', 'Saldo na boeking'],
      cols: { date: 'datum', amount: 'bedrag', sign: 'debet/credit', name: 'naam tegenrekening', account: 'tegenrekening', type: 'code', desc: 'omschrijving' } },
    { id: 'volksbank', name: 'SNS, ASN Bank or RegioBank', fmt: 'DD-MM-YYYY',
      headerless: r => r.length >= 18 && /^\d{2}-\d{2}-\d{4}$/.test(r[0]) && /^[A-Z]{2}\d{2}[A-Z]{4}/.test(r[1]),
      header: ['Boekingsdatum', 'Rekening', 'Tegenrekening', 'Naam tegenpartij', 'Adres', 'Postcode', 'Plaats', 'Valuta rekening', 'Saldo voor mutatie', 'Valuta mutatie', 'Bedrag', 'Journaaldatum', 'Valutadatum', 'Interne code', 'Transactiecode', 'Volgnummer', 'Betalingskenmerk', 'Omschrijving', 'Afschriftnummer'],
      cols: { date: 'boekingsdatum', amount: 'bedrag', name: 'naam tegenpartij', account: 'tegenrekening', type: 'transactiecode', desc: 'omschrijving' } },
  ];
  // { rows (with a header row), bank (or null) }
  function prepareBankRows(rows) {
    if (!rows.length) return { rows, bank: null };
    const head = rows[0].map(h => String(h).toLowerCase().trim());
    const named = BANKS.find(b => b.test && b.test(head));
    if (named) return { rows, bank: named };
    const plain = BANKS.find(b => b.headerless && b.headerless(rows[0]));
    if (plain) return { rows: [plain.header.slice(0, Math.max(plain.header.length, rows[0].length))].concat(rows), bank: plain };
    return { rows, bank: null };
  }
  // which column holds what, for a known bank or by guessing from the column names
  function guessMapping(rows, bank) {
    const head = rows[0].map(h => String(h).toLowerCase().trim());
    if (bank) {
      const at = name => name ? head.indexOf(name) : -1;
      const c = bank.cols;
      return { bank: bank.id, date: Math.max(0, at(c.date)), amount: Math.max(0, at(c.amount)), name: at(c.name), desc: at(c.desc), account: at(c.account), type: at(c.type), sign: at(c.sign), fee: at(c.fee), fmt: bank.fmt, skip: bank.skip ? { col: at(bank.skip.col), re: bank.skip.re.source } : null };
    }
    const find = (re, not) => head.findIndex((h, k) => re.test(h) && !(not || []).includes(k));
    const sample = rows.slice(1, 30);
    const date = find(/date|datum|boekdatum|valuta/), amount = find(/amount|bedrag|betrag|montant|importe/);
    const name = find(/naam|name|tegenpartij|payee|counterparty|merchant|begunstigde|empf|beneficiar|rekeninghouder/);
    const desc = find(/omschrijving|description|mededeling|details|notification|verwendungszweck|memo|beschreibung|libell/, [name]);
    const account = find(/tegenrekening|counter ?account|counterparty account|iban|gegenkonto/, [name, desc]);
    // prefer a column that names the type (ING: Mutatiesoort) over a short code
    let type = find(/mutatiesoort|transaction type|buchungstext|transactietype|betaalwijze/, [name, desc, account, amount]);
    if (type < 0) type = find(/^type|soort|^code/, [name, desc, account, amount]);
    let sign = find(/af ?\/? ?bij|debit|credit|debet|soll|haben/);
    if (sign === amount) sign = -1;
    const fmt = Object.keys(DATE_FORMATS).find(f => date >= 0 && sample.length && sample.every(r => toIso(f, r[date] || ''))) || 'DD-MM-YYYY';
    return { bank: '', date: Math.max(0, date), amount: Math.max(0, amount), name, desc, account, type, sign, fee: -1, fmt, skip: null };
  }
  // the same id as earlier versions gave (they joined name and description), so importing the same file again skips them
  function txnId(t) { let h = 0; const s = t.date + '|' + t.amount + '|' + (t.name ? [t.name, t.desc].filter(Boolean).join(' · ') : t.desc); for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return 't' + (h >>> 0).toString(36) + s.length.toString(36); }
  function csvRowsToTxns(rows, m) {
    const out = [];
    const skipRe = m.skip && m.skip.col >= 0 ? new RegExp(m.skip.re, 'i') : null;
    const seenIds = {};
    rows.slice(1).forEach(r => {
      if (skipRe && skipRe.test(String(r[m.skip.col] || '').trim())) return;   // e.g. a declined card payment
      const date = toIso(m.fmt, r[m.date] || '');
      let amount = csvAmount(r[m.amount] || '');
      if (!date || !Number.isFinite(amount)) return;
      if (m.sign >= 0) { const sv = String(r[m.sign] || '').trim().toLowerCase(); if (/^(af|debit|debet|d|dr|soll|s|out|-)$/.test(sv)) amount = -Math.abs(amount); else if (/^(bij|credit|c|cr|haben|h|in|\+)$/.test(sv)) amount = Math.abs(amount); }
      if (m.fee >= 0) { const f = csvAmount(r[m.fee] || ''); if (Number.isFinite(f) && f) amount -= Math.abs(f); }
      const col = k => k >= 0 ? String(r[k] || '').trim() : '';
      const t = { date, amount: Math.round(amount * 100) / 100, name: col(m.name).slice(0, 120), desc: col(m.desc).slice(0, 300) };
      if (col(m.account)) t.account = col(m.account).slice(0, 60);
      if (col(m.type)) t.type = col(m.type).slice(0, 60);
      // everything else in the row, by column name
      const used = new Set([m.date, m.amount, m.sign, m.name, m.desc, m.account, m.type, m.fee]);
      const extra = {};
      rows[0].forEach((h, k) => { const v = String(r[k] || '').trim(); if (!used.has(k) && v && h) extra[String(h).slice(0, 40)] = v.slice(0, 200); });
      if (Object.keys(extra).length) t.extra = extra;
      // two identical rows (two coffees on the same day) stay two transactions: the second gets #2 (bug found 2026-10-21)
      const base = txnId(t), k = (seenIds[base] = (seenIds[base] || 0) + 1);
      t.id = k > 1 ? base + '#' + k : base;
      out.push(t);
    });
    return out;
  }

  /* ---------- bank transactions: rules that sort them into categories ---------- */
  // A transaction: { id, date, amount (negative = money out), name (merchant or counterparty), desc, account (theirs), type, extra: {column: value} }
  const RULE_FIELDS = { any: 'anywhere', name: 'merchant or name', desc: 'description', account: 'account number', type: 'transaction type' };
  function txnText(t, field) {
    if (field && field !== 'any') return String(t[field] || '');
    return [t.name, t.desc, t.account, t.type].concat(Object.values(t.extra || {})).filter(Boolean).join(' ');
  }
  const hasNum = v => v !== undefined && v !== null && v !== '' && Number.isFinite(+v);
  // A rule: { word, field, min, max (amounts without sign), dir: 'in' | 'out' | '', cat }. Every condition that is set must hold.
  function ruleMatches(r, t) {
    const w = String(r.word || '').trim().toLowerCase();
    if (!w && !hasNum(r.min) && !hasNum(r.max) && !r.dir) return false;   // a rule needs at least one condition
    if (w && !txnText(t, r.field).toLowerCase().includes(w)) return false;
    const a = Math.abs(num(t.amount));
    if (hasNum(r.min) && a < +r.min - 1e-9) return false;
    if (hasNum(r.max) && a > +r.max + 1e-9) return false;
    if (r.dir === 'in' && !(t.amount > 0)) return false;
    if (r.dir === 'out' && !(t.amount < 0)) return false;
    return true;
  }
  // the first matching rule wins; a category you picked by hand is never overwritten
  function categorize(t, rules) {
    if (t.manual) return t.cat || '';
    const r = (rules || []).find(x => ruleMatches(x, t));
    return r ? r.cat : (t.amount > 0 ? 'Income' : '');
  }
  function describeRule(r) {
    const parts = [];
    if (String(r.word || '').trim()) parts.push(`“${String(r.word).trim()}”` + (r.field && r.field !== 'any' ? ` in ${RULE_FIELDS[r.field] || r.field}` : ''));
    if (r.dir) parts.push(r.dir === 'in' ? 'money in' : 'money out');
    if (hasNum(r.min) && hasNum(r.max)) parts.push(`${+r.min} to ${+r.max}`);
    else if (hasNum(r.min)) parts.push(`${+r.min} or more`);
    else if (hasNum(r.max)) parts.push(`up to ${+r.max}`);
    return parts.join(', ') + ` → ${r.cat}`;
  }

  /* ---------- bank transactions: notes, tags, splits and the To review list (0.38) ---------- */
  // On a transaction, all optional: note (your own words), tags (short labels such as "vacation"), splits (parts of the
  // amount in other categories: [{ amount, cat, note }], same sign as the transaction; the rest keeps the transaction's
  // own category) and reviewed (false: waiting in To review; missing or true: looked at, as every transaction from
  // before 0.38 is).
  const MAX_TAGS = 10, TAG_LEN = 30, TXN_NOTE_LEN = 300, MAX_SPLITS = 20;
  const normTag = s => String(s == null ? '' : s).replace(/[#,]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, TAG_LEN).trim();
  // one list of tags: no doubles, at most MAX_TAGS; a text is split at commas
  function normTags(v) {
    const list = Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : [];
    const out = [];
    list.forEach(x => { const t = normTag(x); if (t && !out.includes(t) && out.length < MAX_TAGS) out.push(t); });
    return out;
  }
  // the parts of a split, checked: an amount and a category each, with the transaction's sign
  function normSplits(v, amount) {
    if (!Array.isArray(v)) return [];
    const sign = num(amount) < 0 ? -1 : 1;
    return v.filter(s => s && typeof s === 'object' && Math.abs(num(s.amount)) >= 0.005 && String(s.cat || '').trim()).slice(0, MAX_SPLITS).map(s => {
      const p = { amount: sign * Math.round(Math.abs(num(s.amount)) * 100) / 100, cat: String(s.cat).trim().slice(0, 60) };
      const note = String(s.note || '').trim().slice(0, 120);
      if (note) p.note = note;
      return p;
    });
  }
  // A transaction as loaded: the fields above checked. One without any of them comes back as it is (the same object).
  function normTxn(t) {
    if (!t || typeof t !== 'object' || !['note', 'tags', 'splits', 'reviewed'].some(k => k in t)) return t;
    const x = Object.assign({}, t);
    const note = typeof t.note === 'string' ? t.note.trim().slice(0, TXN_NOTE_LEN) : '';
    if (note) x.note = note; else delete x.note;
    const tags = normTags(t.tags);
    if (tags.length) x.tags = tags; else delete x.tags;
    const splits = normSplits(t.splits, t.amount);
    if (splits.length) x.splits = splits; else delete x.splits;
    if (typeof t.reviewed !== 'boolean') delete x.reviewed;
    return x;
  }
  const needsReview = t => !!t && t.reviewed === false;
  // What a transaction counts as per category: the rest of the amount in its own category (cat: the category to use for
  // it, default t.cat) and each split part in its own. The parts always add up to the amount.
  function txnParts(t, cat) {
    const a = num(t.amount), main = cat === undefined ? (t.cat || '') : (cat || '');
    const sp = normSplits(t.splits, a);
    if (!sp.length) return [{ amount: a, cat: main, main: true }];
    const rest = Math.round((a - sp.reduce((x, p) => x + p.amount, 0)) * 100) / 100;
    return (Math.abs(rest) >= 0.005 ? [{ amount: rest, cat: main, main: true }] : []).concat(sp);
  }
  // Why the parts you typed can't be saved, or '' when they can: every part needs an amount above zero and a category,
  // and together they can't be more than the transaction. parts: [{ amount (positive), cat }].
  function splitProblem(amount, parts) {
    const a = Math.abs(num(amount));
    for (const p of parts || []) {
      if (!(num(p.amount) > 0)) return 'amount';
      if (!String(p.cat || '').trim()) return 'category';
    }
    const sum = (parts || []).reduce((x, p) => x + Math.abs(num(p.amount)), 0);
    return sum > a + 0.005 ? 'too-much' : '';
  }
  // the tags of your transactions, most used first (to suggest them again)
  function tagsUsed(txns) {
    const n = new Map();
    (txns || []).forEach(t => (Array.isArray(t && t.tags) ? t.tags : []).forEach(g => n.set(g, (n.get(g) || 0) + 1)));
    return Array.from(n.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(e => e[0]);
  }
  // Per tag, counted the way the Bank page counts: spent (money out minus refunds, transfers left out) and income.
  // [{ tag, count, spent, inn, first, last }], the most spent first.
  function tagTotals(txns, rules) {
    const by = new Map();
    (txns || []).forEach(t => {
      const tags = Array.isArray(t && t.tags) ? t.tags : [];
      if (!tags.length || !DATE_RE.test(t.date || '')) return;
      const k = t.cat || categorize(t, rules);
      let spent = 0, inn = 0;
      txnParts(t, k).forEach(p => { if (p.cat === IGNORE_CAT) return; if (p.cat === 'Income') inn += p.amount; else spent -= p.amount; });
      tags.forEach(g => {
        const x = by.get(g) || { tag: g, count: 0, spent: 0, inn: 0, first: t.date, last: t.date };
        x.count++; x.spent += spent; x.inn += inn;
        if (t.date < x.first) x.first = t.date;
        if (t.date > x.last) x.last = t.date;
        by.set(g, x);
      });
    });
    const r2 = v => Math.round(v * 100) / 100;
    return Array.from(by.values()).map(x => Object.assign(x, { spent: r2(x.spent), inn: r2(x.inn) })).sort((a, b) => b.spent - a.spent || b.count - a.count || a.tag.localeCompare(b.tag));
  }
  // Tags that rules add: every matching rule with a tag (a rule's category still goes by the first that matches).
  function ruleTags(t, rules) {
    return normTags((rules || []).filter(r => r && r.tag && ruleMatches(r, t)).map(r => r.tag));
  }
  // Everyone you paid or who paid you, by name (payeeKey): how often, the total (money in +, out −), the average, the
  // last date, the category most of them have and the ids. [{ key, name, count, total, avg, last, cat, ids }], the most
  // often first.
  function merchants(txns, rules) {
    const by = new Map();
    (txns || []).filter(t => t && DATE_RE.test(t.date || '') && Number.isFinite(+t.amount)).forEach(t => {
      const key = payeeKey(t.name || t.desc);
      if (!key) return;
      const x = by.get(key) || { key, name: '', count: 0, total: 0, last: '', cats: new Map(), ids: [], names: [] };
      x.count++; x.total += num(t.amount); x.ids.push(t.id); x.names.push(String(t.name || t.desc || key));
      if (t.date >= x.last) { x.last = t.date; x.name = String(t.name || t.desc || key).slice(0, 80); }
      const c = t.cat || categorize(t, rules) || '';
      x.cats.set(c, (x.cats.get(c) || 0) + 1);
      by.set(key, x);
    });
    return Array.from(by.values()).map(x => {
      const cat = Array.from(x.cats.entries()).sort((a, b) => b[1] - a[1] || (a[0] ? 0 : 1) - (b[0] ? 0 : 1))[0][0];
      const total = Math.round(x.total * 100) / 100;
      // the name they all share (Albert Heijn 1234 and Albert Heijn 5678: Albert Heijn), as the bank wrote it
      // (written in capitals by one bank and not by another: the one that isn't)
      const shared = commonStart(x.names), cut = x.names.map(s => s.trim().replace(/\s+/g, ' ').slice(0, shared.length));
      const name = shared.length >= 3 ? cut.find(s => s !== s.toUpperCase()) || cut[cut.length - 1] : x.name;
      return { key: x.key, name, count: x.count, total, avg: Math.round(total / x.count * 100) / 100, last: x.last, cat, ids: x.ids };
    }).sort((a, b) => b.count - a.count || Math.abs(b.total) - Math.abs(a.total) || a.key.localeCompare(b.key));
  }
  // The start (whole words, in lower case) a list of names shares, without a number at its end (a branch or card number)
  function commonStart(names) {
    const texts = (names || []).map(s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim()).filter(Boolean);
    if (!texts.length) return '';
    let pre = texts.reduce((a, s) => { let k = 0; while (k < a.length && k < s.length && a[k] === s[k]) k++; return a.slice(0, k); });
    if (!texts.every(s => s.length === pre.length || /[\s\-*.,:#/]/.test(s[pre.length] || ' '))) pre = pre.replace(/\S*$/, '');
    return pre.replace(/[\s\d\-*.,:#/]+$/, '').trim();
  }
  // A rule that catches every transaction of one payee: the start their names share, looked for in the name (or
  // anywhere, when some have no name). { word, field }
  function ruleForPayee(list) {
    const ts = (list || []).filter(Boolean);
    const named = ts.length > 0 && ts.every(t => String(t.name || '').trim());
    const texts = ts.map(t => String((named ? t.name : t.name || t.desc) || '')).filter(s => s.trim());
    if (!texts.length) return { word: '', field: 'any' };
    let pre = commonStart(texts);
    if (pre.length < 3) pre = payeeKey(texts[0]).split(' ').slice(0, 2).join(' ');
    return { word: pre.slice(0, 60), field: named ? 'name' : 'any' };
  }
  // A few categories to pick from for a transaction in To review: the one it has (a rule's guess), Income for money in,
  // the one this payee had most often before, the ones you picked lately (recent), then the ones your transactions in
  // the same direction have most. At most n.
  function reviewChoices(t, txns, recent, n) {
    const out = [], inn = num(t.amount) > 0;
    const add = c => { if (c && !out.includes(c) && (c !== IGNORE_CAT || t.cat === IGNORE_CAT) && (c !== 'Income' || inn || t.cat === 'Income')) out.push(c); };
    add(t.cat);
    if (inn) add('Income');
    const key = payeeKey(t.name || t.desc), seen = new Map(), most = new Map();
    (txns || []).forEach(x => {
      if (!x || x === t || x.id === t.id || !x.cat || needsReview(x)) return;
      if (key && payeeKey(x.name || x.desc) === key) seen.set(x.cat, (seen.get(x.cat) || 0) + 1);
      if ((num(x.amount) > 0) === inn) most.set(x.cat, (most.get(x.cat) || 0) + 1);
    });
    const byCount = m => Array.from(m.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(e => e[0]);
    byCount(seen).forEach(add);
    (recent || []).forEach(add);
    byCount(most).forEach(add);
    return out.slice(0, n || 3);
  }

  /* ---------- people: money between you and others (optional feature) ---------- */
  // { contacts: [{ id, name, note }], entries: [{ id, contact, date, amount (> 0), dir: 'gave' | 'got', note }] }
  // "gave": you paid or lent them money; "got": they paid or lent you money (or paid you back).
  function normPeople(p) {
    p = p && typeof p === 'object' ? p : {};
    const contacts = (Array.isArray(p.contacts) ? p.contacts : []).filter(c => c && c.id && String(c.name || '').trim()).map(c => ({ id: String(c.id), name: String(c.name).trim().slice(0, 60), note: String(c.note || '').slice(0, 200) }));
    const ids = new Set(contacts.map(c => c.id));
    const entries = (Array.isArray(p.entries) ? p.entries : []).filter(e => e && e.id && ids.has(e.contact) && DATE_RE.test(e.date || '') && num(e.amount) > 0 && (e.dir === 'gave' || e.dir === 'got'))
      .map(e => ({ id: String(e.id), contact: e.contact, date: e.date, amount: Math.round(num(e.amount) * 100) / 100, dir: e.dir, note: String(e.note || '').slice(0, 200) }));
    return { contacts, entries };
  }
  // per person: what you gave, what you got, and the balance (positive: they owe you; negative: you owe them)
  function peopleBalances(p) {
    const P = normPeople(p);
    return P.contacts.map(c => {
      const es = P.entries.filter(e => e.contact === c.id);
      const gave = es.filter(e => e.dir === 'gave').reduce((a, e) => a + e.amount, 0);
      const got = es.filter(e => e.dir === 'got').reduce((a, e) => a + e.amount, 0);
      const last = es.map(e => e.date).sort().pop() || '';
      return { contact: c, gave: Math.round(gave * 100) / 100, got: Math.round(got * 100) / 100, balance: Math.round((gave - got) * 100) / 100, count: es.length, last };
    });
  }

  /* ---------- change history (an event log) ---------- */
  // Every saved change is one event: the paths that changed, each with its value before and after.
  // Replaying events forwards rebuilds the plan; replaying them backwards undoes them.
  // A plan is flattened into paths:
  //   s/<key>            main plan setting           i/<id>              main plan item
  //   c/<id>             scenario name, color, order c/<id>/s/<key>, c/<id>/i/<item id>  inside a scenario
  //   t/<id>             bank transaction            r                   bank rules
  //   pc/<id>            a person (People)           pe/<id>             money given to or received from a person
  //   n/<id>             a quick note                b/<id>              a banner
  //   d/<id>             a dashboard, with its charts and its place in the list (o)
  const clone = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v));
  function flattenPlan(p) {
    const f = {};
    const st = p.settings || {};
    Object.keys(st).forEach(k => { f['s/' + k] = clone(st[k]); });
    (p.items || []).forEach(it => { f['i/' + it.id] = clone(it); });
    (p.scenarios || []).forEach((s, o) => {
      f['c/' + s.id] = { name: s.name, color: s.color, o };
      Object.keys(s.settings || {}).forEach(k => { f['c/' + s.id + '/s/' + k] = clone(s.settings[k]); });
      (s.items || []).forEach(it => { f['c/' + s.id + '/i/' + it.id] = clone(it); });
    });
    const a = p.actuals || {};
    (a.txns || []).forEach(t => { f['t/' + t.id] = clone(t); });
    if (a.rules && a.rules.length) f.r = clone(a.rules);
    if (a.ignore && a.ignore.length) f.ri = clone(a.ignore);
    const pp = p.people || {};
    (pp.contacts || []).forEach(c => { f['pc/' + c.id] = clone(c); });
    (pp.entries || []).forEach(e => { f['pe/' + e.id] = clone(e); });
    (p.notes || []).forEach(n => { f['n/' + n.id] = clone(n); });
    (p.banners || []).forEach(b => { f['b/' + b.id] = clone(b); });
    (p.dashboards || []).forEach((d, o) => { f['d/' + d.id] = Object.assign(clone(d), { o }); });
    (p.bookmarks || []).forEach(k => { f['bk/' + k.id] = clone(k); });
    return f;
  }
  function unflattenPlan(f) {
    const p = { settings: {}, items: [], scenarios: [], actuals: { txns: [], rules: [] }, people: { contacts: [], entries: [] }, notes: [], banners: [], dashboards: [], bookmarks: [] };
    const sc = {};
    Object.keys(f).forEach(path => {
      const v = clone(f[path]), seg = path.split('/');
      if (seg[0] === 's') p.settings[seg[1]] = v;
      else if (seg[0] === 'i') p.items.push(v);
      else if (seg[0] === 't') p.actuals.txns.push(v);
      else if (seg[0] === 'r') p.actuals.rules = v;
      else if (seg[0] === 'ri') p.actuals.ignore = v;
      else if (seg[0] === 'pc') p.people.contacts.push(v);
      else if (seg[0] === 'pe') p.people.entries.push(v);
      else if (seg[0] === 'n') p.notes.push(v);
      else if (seg[0] === 'b') p.banners.push(v);
      else if (seg[0] === 'd') p.dashboards.push(v);
      else if (seg[0] === 'bk') p.bookmarks.push(v);
      else if (seg[0] === 'c') {
        const s = sc[seg[1]] = sc[seg[1]] || { id: seg[1], settings: {}, items: [] };
        if (seg.length === 2) { s.name = v.name; if (v.color) s.color = v.color; s.o = v.o; }
        else if (seg[2] === 's') s.settings[seg[3]] = v;
        else s.items.push(v);
      }
    });
    // a scenario only exists while its name entry does
    p.dashboards = p.dashboards.sort((a, b) => (a.o || 0) - (b.o || 0)).map(d => { delete d.o; return d; });
    p.scenarios = Object.values(sc).filter(s => s.name != null).sort((a, b) => (a.o || 0) - (b.o || 0)).map(s => { delete s.o; return s; });
    return p;
  }
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  function diffPlans(before, after) {
    const out = [];
    const keys = new Set(Object.keys(before).concat(Object.keys(after)));
    keys.forEach(p => { if (!same(before[p], after[p])) out.push({ p, b: clone(before[p]), a: clone(after[p]) }); });
    return out;
  }
  // dir 'after' replays the changes, 'before' undoes them
  function applyChanges(flat, changes, dir) {
    const f = Object.assign({}, flat);
    changes.forEach(ch => { const v = dir === 'before' ? ch.b : ch.a; if (v === undefined) delete f[ch.p]; else f[ch.p] = clone(v); });
    return f;
  }
  // the plan as it was right after event `index` (-1: before the first logged event), from the current plan
  function planAt(flatNow, log, index) {
    let f = flatNow;
    for (let k = log.length - 1; k > index; k--) f = applyChanges(f, log[k].ch, 'before');
    return f;
  }
  // An older event can be undone on its own only when nothing after it changed any of the same things;
  // otherwise undoing it would also wipe out those later changes (use "restore to here" instead).
  function canUndoAlone(log, k) {
    if (!log[k]) return false;
    const paths = new Set(log[k].ch.map(c => c.p));
    return log.slice(k + 1).every(ev => ev.ch.every(c => !paths.has(c.p)));
  }
  // the plan with only event k undone
  function undoOne(flatNow, log, k) {
    return canUndoAlone(log, k) ? applyChanges(flatNow, log[k].ch, 'before') : null;
  }
  const KIND_WORDS = { income: 'income', expense: 'regular cost', loan: 'loan', debt: 'debt', once: 'one-time item', saving: 'savings transfer', goal: 'savings goal', event: 'event' };
  const FIELD_WORDS = { amount: 'amount', name: 'name', day: 'day', weekend: 'weekend rule', every: 'how often', payMonths: 'months', start: 'first month', end: 'last month', category: 'category', growth: 'yearly increase', growthMonth: 'month of the increase', yearAmounts: 'amounts per year', pot: 'budget pot', spread: 'spread over the month', important: 'important', balance: 'balance', rate: 'interest', payment: 'payment', mode: 'loan type', extraMonthly: 'extra each month', extraFrom: 'extra from', extras: 'one-off repayments', excludeDebt: 'debt totals', plan: 'repayment plan', month: 'date', parts: 'parts', dir: 'direction', account: 'account', toAccount: 'account it goes to', target: 'target', deadline: 'deadline', have: 'already saved', follow: 'follows the account', monthly: 'per month', cost: 'cost', costFrom: 'paid from', costCategory: 'category', countCost: 'count the cost', type: 'type', repeat: 'repeat', tentative: 'possible', note: 'note', task: 'task', remind: 'reminder', doneOn: 'done', purchase: 'purchase details' };
  const SETTING_WORDS = { openingCurrent: 'current account', openingSavings: 'savings', buffer: 'safety buffer', startMonth: 'start date', startDay: 'start date', horizon: 'months to show', currency: 'currency', locale: 'number format', pots: 'budget pots', categories: 'categories', accounts: 'accounts' };
  const fmtNum = v => typeof v === 'number' ? String(Math.round(v * 100) / 100) : v == null || v === '' ? 'none' : typeof v === 'boolean' ? (v ? 'yes' : 'no') : String(v);
  const nameOf = (ch, key) => { const v = ch.a || ch.b || {}; return v[key] || ''; };
  // One line in plain words for a group of changes (the app adds the time and the buttons)
  function describeChanges(changes, ctx) {   // ctx: the flattened plan after the changes, for names that didn't change
    if (!changes.length) return 'No changes';
    // a check-in also moves loan balances, goal progress and yearly increases along: that is part of it
    const ck = changes.find(ch => ch.p === 's/history' && (ch.a || []).length > (ch.b || []).length);
    if (ck) {
      const e = ck.a[ck.a.length - 1];
      return `Checked in for ${e.date}` + (e.planned ? ` (${e.actualTotal - e.plannedTotal >= 0 ? '+' : '−'}${fmtNum(Math.abs(e.actualTotal - e.plannedTotal))} compared with the plan)` : '');
    }
    const parts = [];
    const groupBy = pre => changes.filter(ch => pre(ch.p));
    // scenarios first: created or deleted scenarios carry all their items with them
    const scMeta = groupBy(p => /^c\/[^/]+$/.test(p));
    const scGone = new Set(), scNew = new Set();
    scMeta.forEach(ch => {
      const id = ch.p.slice(2), nm = nameOf(ch, 'name');
      if (!ch.b) { scNew.add(id); parts.push(`Created scenario “${nm}”`); }
      else if (!ch.a) { scGone.add(id); parts.push(`Deleted scenario “${nm}”`); }
      else if (ch.b.name !== ch.a.name) parts.push(`Renamed scenario “${ch.b.name}” to “${ch.a.name}”`);
      else if (ch.b.color !== ch.a.color) parts.push(`Changed the color of “${nm}” to ${ch.a.color}`);
      else parts.push('Reordered scenarios');
    });
    const itemText = (list, where) => {
      if (!list.length) return;
      if (list.length > 3) { parts.push(`${where}Changed ${list.length} items`); return; }
      list.forEach(ch => {
        const it = ch.a || ch.b, kw = isPurchase(it) ? 'purchase' : KIND_WORDS[it.kind] || 'item';
        if (!ch.b) parts.push(`${where}Added ${kw} “${it.name || 'untitled'}”`);
        else if (!ch.a) parts.push(`${where}Deleted ${kw} “${it.name || 'untitled'}”`);
        else {
          // a missing field and its default mean the same (saving the dialog fills in defaults)
          const planStart = ctx && (ctx[ch.p.replace(/i\/[^/]+$/, 's/startMonth')]);
          const blank = (k, v) => v === undefined || v === null || v === '' || (v === false && k !== 'active') || (k === 'active' && v === true) || (k === 'every' && +v === 1) || (k === 'start' && v === planStart) || (Array.isArray(v) && !v.length);
          const keys = Array.from(new Set(Object.keys(ch.b).concat(Object.keys(ch.a)))).filter(k => k !== 'updatedAt' && !same(ch.b[k], ch.a[k]) && !(blank(k, ch.b[k]) && blank(k, ch.a[k])));
          if (keys.length === 1 && keys[0] === 'active') { parts.push(`${where}${ch.a.active === false ? 'Switched off' : 'Switched on'} “${it.name}”`); return; }
          const words = keys.map(k => { const w = FIELD_WORDS[k] || k; return (typeof ch.b[k] === 'number' || typeof ch.a[k] === 'number') && keys.length <= 2 ? `${w} ${fmtNum(ch.b[k])} → ${fmtNum(ch.a[k])}` : w; });
          parts.push(`${where}Changed “${ch.b.name || it.name}”${words.length ? ': ' + words.join(', ') : ''}`);
        }
      });
    };
    itemText(groupBy(p => p.startsWith('i/')), '');
    const settingsText = (list, where) => {
      list = list.filter(ch => !/\/example$/.test(ch.p));   // an internal flag, not something you changed
      if (!list.length) return;
      const hist = list.find(ch => ch.p.endsWith('/history') || ch.p === 's/history');
      if (hist && (hist.a || []).length > (hist.b || []).length) { parts.push(`${where}Checked in for ${hist.a[hist.a.length - 1].date}`); return; }
      const words = Array.from(new Set(list.map(ch => SETTING_WORDS[ch.p.split('/').pop()] || ch.p.split('/').pop()).filter(w => w !== 'example')));
      if (!words.length) return;
      const one = list.length === 1 && (typeof list[0].a === 'number' || typeof list[0].b === 'number');
      parts.push(`${where}Changed ${words.join(', ')}${one ? ` from ${fmtNum(list[0].b)} to ${fmtNum(list[0].a)}` : ''}`);
    };
    settingsText(groupBy(p => p.startsWith('s/')), '');
    // inside scenarios that still exist and weren't just created
    const scIds = Array.from(new Set(changes.map(ch => (ch.p.match(/^c\/([^/]+)\//) || [])[1]).filter(Boolean)));
    scIds.filter(id => !scGone.has(id) && !scNew.has(id)).forEach(id => {
      const meta = changes.find(ch => ch.p === 'c/' + id);
      const known = ctx && ctx['c/' + id];
      const where = `In “${meta ? nameOf(meta, 'name') : known ? known.name : 'a scenario'}”: `;
      itemText(groupBy(p => p.startsWith('c/' + id + '/i/')), where);
      settingsText(groupBy(p => p.startsWith('c/' + id + '/s/')), where);
    });
    const tx = groupBy(p => p.startsWith('t/'));
    if (tx.length) {
      const added = tx.filter(ch => !ch.b).length, removed = tx.filter(ch => !ch.a).length, changed = tx.length - added - removed;
      if (added) parts.push(`Imported ${added} bank ${added === 1 ? 'transaction' : 'transactions'}`);
      if (removed) parts.push(`Removed ${removed} bank ${removed === 1 ? 'transaction' : 'transactions'}`);
      if (changed === 1 && !added && !removed) { const ch = tx.find(c => c.a && c.b); parts.push(`Set the category of “${ch.a.desc}” to ${ch.a.cat || 'none'}`); }
      else if (changed) parts.push(`Changed ${changed} bank transactions`);
    }
    if (changes.some(ch => ch.p === 'r')) parts.push('Changed bank rules');
    if (changes.some(ch => ch.p === 'ri')) parts.push('Changed which bank payments are regular');
    // People
    const who = id => { const fromCh = changes.find(ch => ch.p === 'pc/' + id); const c = fromCh ? (fromCh.a || fromCh.b) : ctx && ctx['pc/' + id]; return c ? c.name : 'someone'; };
    groupBy(p => p.startsWith('pc/')).forEach(ch => { const n = nameOf(ch, 'name'); parts.push(!ch.b ? `Added ${n} to People` : !ch.a ? `Removed ${n} from People` : `Changed ${n} in People`); });
    groupBy(p => p.startsWith('n/')).forEach(ch => { const t = String((ch.a || ch.b || {}).text || '').slice(0, 40); parts.push(!ch.b ? `Wrote a quick note “${t}”` : !ch.a ? `Removed the quick note “${t}”` : `Changed the quick note “${t}”`); });
    groupBy(p => p.startsWith('b/')).forEach(ch => { const t = String((ch.a || ch.b || {}).text || '').slice(0, 40); parts.push(!ch.b ? `Added the banner “${t}”` : !ch.a ? `Removed the banner “${t}”` : `Changed the banner “${t}”`); });
    groupBy(p => p.startsWith('d/')).forEach(ch => { const n = String((ch.a || ch.b || {}).name || 'Dashboard').slice(0, 40); parts.push(!ch.b ? `Made the dashboard “${n}”` : !ch.a ? `Removed the dashboard “${n}”` : `Changed the dashboard “${n}”`); });
    groupBy(p => p.startsWith('bk/')).forEach(ch => { const k = ch.a || ch.b || {}; const t = String(k.label || '').slice(0, 40) || (k.month || '') + (k.day ? '-' + String(k.day).padStart(2, '0') : ''); parts.push(!ch.b ? `Added the bookmark “${t}”` : !ch.a ? `Removed the bookmark “${t}”` : `Changed the bookmark “${t}”`); });
    groupBy(p => p.startsWith('pe/')).forEach(ch => {
      const e = ch.a || ch.b, how = e.dir === 'gave' ? 'given to' : 'received from';
      parts.push(!ch.b ? `Noted ${fmtNum(e.amount)} ${how} ${who(e.contact)}` : !ch.a ? `Removed ${fmtNum(e.amount)} ${how} ${who(e.contact)}` : `Changed money ${how} ${who(e.contact)}`);
    });
    if (!parts.length) return 'Small changes';
    return parts.length > 3 ? parts.slice(0, 3).join('; ') + `; and ${parts.length - 3} more` : parts.join('; ');
  }
  // Add an event to the log. A change to exactly the same things within two minutes (like typing a number) joins
  // the previous event; when that brings everything back to how it was, the event disappears.
  function addEvent(log, ev, max, ctx) {
    const out = log.slice();
    const last = out[out.length - 1];
    const key = chs => chs.map(c => c.p).sort().join('\n');
    // only settings typed into a field join up; saving an item is always its own step
    const typed = chs => chs.every(c => /^(s|c\/[^/]+\/s)\//.test(c.p));
    if (last && !last.label && !ev.label && typed(ev.ch) && key(last.ch) === key(ev.ch) && Date.parse(ev.at) - Date.parse(last.at) <= 120000) {
      const ch = last.ch.map(c => ({ p: c.p, b: c.b, a: ev.ch.find(x => x.p === c.p).a })).filter(c => !same(c.b, c.a));
      out.pop();
      if (ch.length) out.push(Object.assign({}, last, { at: ev.at, ch, text: describeChanges(ch, ctx) }));
    } else out.push(ev);
    return out.slice(-(max || 200));
  }

  /* ---------- quick notes and banners ---------- */
  // a note: { id, text, at } (at: when it was written). Empty notes are dropped.
  function normNotes(arr) {
    return (Array.isArray(arr) ? arr : []).filter(n => n && n.id && String(n.text || '').trim())
      .map(n => ({ id: String(n.id), text: String(n.text).slice(0, 2000), at: typeof n.at === 'string' ? n.at : '' }));
  }
  // a banner: { id, text, tone, pages, on } (tone: info, good, warn, crit; pages: [] means every page; on: false hides it)
  const BANNER_TONES = ['info', 'good', 'warn', 'crit'];
  function normBanners(arr) {
    return (Array.isArray(arr) ? arr : []).filter(b => b && b.id && String(b.text || '').trim())
      .map(b => ({ id: String(b.id), text: String(b.text).slice(0, 300), tone: BANNER_TONES.includes(b.tone) ? b.tone : 'info', pages: Array.isArray(b.pages) ? b.pages.filter(p => typeof p === 'string').slice(0, 20) : [], on: b.on !== false }));
  }
  // a bookmark: { id, month: 'YYYY-MM', day?: 1..31, label? } (a day or a whole month you jump back to). At most 50,
  // sorted by date (a month alone before the days of that month); bad ones are dropped.
  const MAX_BOOKMARKS = 50;
  function normBookmarks(arr) {
    const seen = new Set(), out = [];
    (Array.isArray(arr) ? arr : []).forEach(b => {
      if (!b || typeof b !== 'object' || !b.id || !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(b.month || ''))) return;
      const id = String(b.id);
      if (seen.has(id)) return;
      const k = { id, month: b.month };
      const d = Math.floor(+b.day);
      if (d >= 1 && d <= 31) k.day = d;
      const label = String(b.label == null ? '' : b.label).trim().slice(0, 40);
      if (label) k.label = label;
      seen.add(id); out.push(k);
    });
    out.sort((a, b) => a.month < b.month ? -1 : a.month > b.month ? 1 : (a.day || 0) - (b.day || 0));
    return out.slice(0, MAX_BOOKMARKS);
  }
  // the banners to show on a page
  const bannersFor = (banners, page) => normBanners(banners).filter(b => b.on && (!b.pages.length || b.pages.includes(page)));

  /* ---------- where a number comes from (Ctrl+Shift+click on a number) ---------- */
  // spec: { what, i, day, id, group, groups }
  //   balances at the end of month i (or of day `day`): 'cur', 'sav', 'pots', 'pot' (with id), 'total'
  //   money in month i: 'in', 'out', 'aside', 'left', 'groups' (rows of the given groups)
  //   one item in month i: 'item' (with id and, for an item with two rows, group)
  // Returns { name, subject, title, start: { label, amount } | null, lines: [{ label, note, amount, after, day, x }],
  // total: { label, amount }, shown, runLabel, undated: [{ label, note, amount }] }:
  //   name      what the window is called, one per kind of number ("End-of-month total balance breakdown")
  //   subject   the pot or item it is about, if any
  //   start plus the lines is the total; `after` is the balance (or running total) after each line, in that order
  //   shown     the number on screen it should match; x a spec to explain a line
  //   undated   money in or out with no date at all: it counts in no month, so it is listed apart and not added
  const GROUP_WORDS = { income: 'income', extra: 'one-time income', costs: 'regular cost', budget: 'into a budget pot', loans: 'loan payment', debts: 'debt payment', spend: 'one-time spending', saved: 'set aside', move: 'between your accounts' };
  // the name of each breakdown: [at the end of the month, on a chosen day]
  const BREAKDOWN_NAMES = {
    total: ['End-of-month total balance breakdown', 'Day-end total balance breakdown'],
    cur: ['End-of-month current account breakdown', 'Day-end current account breakdown'],
    sav: ['End-of-month savings breakdown', 'Day-end savings breakdown'],
    pots: ['End-of-month budget pots breakdown', 'Day-end budget pots breakdown'],
    pot: ['End-of-month budget pot breakdown', 'Day-end budget pot breakdown'],
    acct: ['End-of-month account breakdown', 'Day-end account breakdown'],
    in: ['Money in breakdown'], out: ['Money out breakdown'], aside: ['Set aside breakdown'], groups: ['Group total breakdown'],
    net: ['In minus out breakdown'], left: ['Left over breakdown'], item: ['Item amount breakdown'], debt: ['Debt remaining breakdown'],
  };
  const BALANCE_KINDS = ['total', 'cur', 'sav', 'pots', 'pot', 'acct'];
  function explain(c, spec) {
    const out = explainSteps(c, spec);
    if (!out) return null;
    const names = BREAKDOWN_NAMES[spec.what];
    out.name = names[spec.day && names[1] ? 1 : 0];
    out.runLabel = BALANCE_KINDS.includes(spec.what) ? 'Balance' : 'Running total';
    let run = out.start ? out.start.amount : 0;
    out.lines.forEach(l => { run += l.amount; l.after = run; });
    out.undated = undatedFor(c, spec);
    if (!out.apart) out.apart = null;
    return out;
  }
  // money with no date at all that would land in this number if it had one; signed like the lines of that number
  function undatedFor(c, spec) {
    const sign = u => u.group === 'extra' ? 1 : -1;
    const pick = {
      total: u => sign(u), cur: u => u.acct === 'current' ? sign(u) : 0, left: u => u.acct === 'current' ? sign(u) : 0,
      sav: u => u.acct === 'savings' ? sign(u) : 0, acct: u => u.to === spec.id ? 1 : u.from === spec.id ? -1 : 0, pots: u => u.acct.startsWith('pot:') ? sign(u) : 0, pot: u => u.acct === 'pot:' + spec.id ? sign(u) : 0,
      in: u => u.group === 'extra' ? 1 : 0, out: u => u.group !== 'extra' ? 1 : 0, net: u => sign(u),
    }[spec.what];
    if (!pick) return [];
    return (c.undated || []).map(u => ({ u, s: pick(u) })).filter(p => p.s)
      .map(({ u, s }) => ({ label: u.item.name || 'Untitled', note: [GROUP_WORDS[u.group] || '', u.group === 'debts' ? 'no payment date' : 'no date'].filter(Boolean).join(', '), amount: s * u.amount }));
  }
  function explainSteps(c, spec) {
    const i = spec.i, mi = c.S + i;
    if (!(i >= 0 && i < c.H)) return null;
    const run = runningFor(c, i), dim = run.dim, d = spec.day ? Math.min(spec.day, dim) : 0, upTo = d || dim;
    const share = e => e.day ? (e.day <= upTo ? 1 : 0) : run.frac(upTo);
    const spreadNote = e => {
      if (e.day) return '';
      const days = dim - run.d0, done = Math.max(0, Math.min(days, upTo - run.d0));
      return done === days ? `spread over the ${days} days` : `spread: ${done} of ${days} days so far`;
    };
    const itemX = e => ({ what: 'item', i, id: e.item.id, group: e.group });
    // no day: counted on the 1st (or the last day), or spread over the month
    const dayNote = e => e.nodate ? 'no day set' : e.day ? '' : 'no day, spread over the month';
    const out = { title: '', subject: '', start: null, lines: [], total: null, shown: null };
    const balance = (key, startVal, shown, title, filter) => {
      out.title = title;
      out.start = { label: i === 0 ? 'Your starting balance' : 'End of last month', amount: startVal, day: i === 0 ? c.sd : 0 };
      let sum = startVal;
      // in the order they happen: by day, then what is spread over the month (or has no day) at the end
      run.rows.filter(e => e.day).concat(run.rows.filter(e => !e.day)).forEach(e => {
        if (filter && !filter(e)) return;
        const eff = typeof key === 'function' ? key(e) : e[key], part = share(e);
        if (!eff || !part) return;
        const amount = eff * part;
        sum += amount;
        out.lines.push({ label: e.name, note: [GROUP_WORDS[e.group] || '', e.nodate ? 'no day set' : '', spreadNote(e)].filter(Boolean).join(', '), amount, day: e.day, group: e.group, x: itemX(e) });
      });
      out.total = { label: d ? 'At the end of the day' : 'End of the month', amount: sum };
      out.shown = shown;
    };
    const at = d ? balanceAt(run, d) : null;
    switch (spec.what) {
      case 'cur': balance('cur', run.startCur, at ? at.cur : c.current[i], 'Current account'); break;
      case 'sav': balance('sav', run.startSav, at ? at.sav : c.savings[i], 'Savings'); break;
      case 'pots': balance('pot', run.startPot, at ? at.pot : c.potTotal[i], 'Budget pots'); break;
      case 'acct': {
        // one of your accounts (0.33)
        const a = (c.accts || []).find(x => x.id === spec.id);
        if (!a) return null;
        out.subject = a.name;
        balance(e => acctEffect(e, a.id), run.startAcct[a.id], at ? at.accts[a.id] : c.acctBal[a.id][i], a.name);
        break;
      }
      case 'pot': {
        const pt = c.pots.find(p => p.id === spec.id);
        if (!pt) return null;
        out.subject = pt.name;
        const st = i === 0 ? num((c.openPotMap || {})[pt.id]) : c.potBal[pt.id][i - 1];
        balance('pot', st, d ? null : c.potBal[pt.id][i], pt.name + ' (budget pot)', e => e.acct === 'pot:' + pt.id);
        break;
      }
      case 'total': {
        out.title = 'Total balance';
        const part = (what, label) => { const x = explain(c, { what, i, day: spec.day }); return { label, note: 'its own steps: click', amount: x.total.amount, x: { what, i, day: spec.day } }; };
        out.lines = [part('cur', 'Current account'), part('sav', 'Savings')];
        if (c.pots.length) out.lines.push(part('pots', 'Budget pots'));
        out.total = { label: d ? 'Total at the end of the day' : 'Total at the end of the month', amount: out.lines.reduce((a, l) => a + l.amount, 0) };
        out.shown = at ? at.total : c.total[i];
        break;
      }
      case 'in': case 'out': case 'aside': case 'groups': {
        const groups = spec.what === 'in' ? ['income', 'extra'] : spec.what === 'out' ? ['costs', 'loans', 'debts', 'spend'] : spec.what === 'aside' ? ['saved', 'budget'] : (spec.groups || []);
        out.title = spec.what === 'in' ? 'Money in' : spec.what === 'out' ? 'Money out' : spec.what === 'aside' ? 'Set aside' : 'Total';
        run.rows.filter(e => groups.includes(e.group)).forEach(e => out.lines.push({ label: e.name, note: [GROUP_WORDS[e.group] || '', e.acct && e.acct !== 'current' ? (e.acct === 'savings' ? 'from savings' : 'from a budget pot') : '', dayNote(e)].filter(Boolean).join(', '), amount: e.amt, day: e.day, group: e.group, x: itemX(e) }));
        out.total = { label: 'Total this month', amount: out.lines.reduce((a, l) => a + l.amount, 0) };
        out.shown = spec.what === 'in' ? c.totalIn[i] : spec.what === 'out' ? c.totalOut[i] : spec.what === 'aside' ? c.setAside[i] : out.total.amount;
        break;
      }
      case 'net': {
        out.title = 'Money in minus money out';
        run.rows.forEach(e => {
          const sign = e.group === 'income' || e.group === 'extra' ? 1 : ['costs', 'loans', 'debts', 'spend'].includes(e.group) ? -1 : 0;
          if (sign) out.lines.push({ label: e.name, note: [GROUP_WORDS[e.group] || '', dayNote(e)].filter(Boolean).join(', '), amount: sign * e.amt, day: e.day, group: e.group, x: itemX(e) });
        });
        out.total = { label: 'In minus out this month', amount: out.lines.reduce((a, l) => a + l.amount, 0) };
        out.shown = c.totalIn[i] - c.totalOut[i];
        break;
      }
      case 'debt': {
        // what is still owed at the end of the month, per loan and debt; loans left out of debt totals apart
        out.title = 'Debt remaining';
        (c.debtLines || []).forEach(dl => { const b = dl.bal[i] || 0; if (b > 0.005) out.lines.push({ label: dl.item.name || 'Untitled', note: dl.item.kind === 'loan' ? 'loan' : 'debt', amount: b }); });
        out.lines.sort((a, b) => b.amount - a.amount);
        out.total = { label: 'Debt remaining at the end of the month', amount: out.lines.reduce((a, l) => a + l.amount, 0) };
        out.shown = c.debt[i];
        const apart = (c.excludedLines || []).map(x => ({ label: x.item.name || 'Untitled', note: x.item.kind === 'debt' ? 'debt' : 'loan', amount: x.bal[i] || 0 })).filter(x => x.amount > 0.005);
        if (apart.length) out.apart = { title: 'Not counted: left out of debt totals', note: 'Loans and debts you marked “Leave out of debt totals”, like a mortgage. You still owe them; Net worth counts them.', rows: apart };
        break;
      }
      case 'left': {
        out.title = 'Left over';
        run.rows.forEach(e => { if (e.cur) out.lines.push({ label: e.name, note: [GROUP_WORDS[e.group] || '', dayNote(e)].filter(Boolean).join(', '), amount: e.cur, day: e.day, group: e.group, x: itemX(e) }); });
        out.total = { label: 'Left in your current account this month', amount: out.lines.reduce((a, l) => a + l.amount, 0) };
        out.shown = c.leftover[i];
        break;
      }
      case 'item': {
        const r = c.rows.find(x => x.item.id === spec.id && (!spec.group || x.group === spec.group));
        if (!r) return null;
        const it = r.item, v = r.values[i];
        out.title = it.name || 'Item';
        out.subject = out.title;
        const L = (label, amount, note, base) => out.lines.push({ label, amount, note: note || '', base });   // base: an amount the note is about (the app formats it)
        let sum = 0;
        if (it.kind === 'income' || it.kind === 'expense' || it.kind === 'saving') {
          const known = yearAmountsOf(it), base = num(it.amount), full = v ? amountAt(it, mi, c.S) : 0;
          if (!v) { L('Not due this month', 0, scheduleNote(it)); }
          else {
            const t = (Math.round(num(it.growthMonth)) || 1) - 1, priceYear = (mi % 12) >= t ? Math.floor(mi / 12) : Math.floor(mi / 12) - 1;
            const k = known.filter(x => x.year <= priceYear).pop();
            const start = k ? k.amount : base;
            L(k ? `Known amount for ${k.year}` : 'The amount you entered', start, scheduleNote(it)); sum += start;
            if (Math.abs(full - start) > 0.005) { const g = num(it.growth); L(`Yearly increase of ${g}%`, full - start, k ? `${priceYear - k.year} times since ${k.year}` : 'each year after the plan start'); sum += full - start; }
            if (Math.abs(v - full) > 0.005) { L(`Only what's still to come from day ${c.sd}`, v - full, 'the plan starts after the 1st; the rest is already in your starting balance'); sum += v - full; }
          }
        } else if (it.kind === 'loan') {
          const s = c.info[it.id] || {};
          const prev = i === 0 || !s.bal ? s.startBal : s.bal[i - 1], pay = (s.pay || [])[i] || 0, extra = extraAt(it, mi);
          const interest = it.mode === 'until' ? 0 : Math.max(0, num(prev) * num(it.rate) / 1200);
          if (!pay) L('No payment this month', 0);
          else {
            if (interest > 0.005) { L(`Interest: ${num(it.rate)}% a year on what is still owed`, Math.min(interest, pay), 'still owed:', num(prev)); sum += Math.min(interest, pay); }
            const principal = pay - Math.min(interest, pay) - Math.min(extra, pay);
            if (Math.abs(principal) > 0.005) { L('Repayment', principal); sum += principal; }
            if (extra > 0.005) { L('Extra repayment', Math.min(extra, pay)); sum += Math.min(extra, pay); }
            if (Math.abs(v - pay) > 0.005) { L(`Only what's still to come from day ${c.sd}`, v - pay); sum += v - pay; }
          }
        } else if (it.kind === 'debt') {
          const parts = it.plan === 'split' ? Math.max(1, Math.round(num(it.parts))) : 1;
          if (it.ownDay) L('A payment you planned', v);
          else L(parts > 1 ? `${num(it.amount)} paid in ${parts} parts` : 'The amount you owe, paid in one go', v); sum += v;
        } else if (it.virtual && it.target != null && !(num(it.amount) > 0)) {
          // a goal spent at its deadline: what it saved (found in a review, 2026-11-05: it showed €0 and a made-up step)
          L('What the goal saved, spent at its deadline', v); sum += v;
        } else if (it.kind === 'once' || it.virtual) {
          const a = num(it.amount);
          L(it.loanIn ? 'The loan money coming in' : it.src ? 'Cost of the event' : 'The amount you entered', a); sum += a;
          if (Math.abs(v - a) > 0.005) { L(`Only what's still to come from day ${c.sd}`, v - a); sum += v - a; }
        } else { L(GROUP_WORDS[r.group] || 'This month', v); sum += v; }
        out.total = { label: 'This month', amount: sum };
        out.shown = v;
        break;
      }
      default: return null;
    }
    return out;
  }
  function scheduleNote(it) {
    const months = payMonthsOf(it), every = EVERY[it.every] ? +it.every : 1;
    const when = months.length ? 'paid in ' + months.length + ' months of the year' : (EVERY[every] || 'Monthly').toLowerCase();
    return [when, dayOf(it) ? 'on day ' + dayOf(it) : ''].filter(Boolean).join(', ');
  }

  /* ---------- regular payments in your bank transactions, to add to the plan ---------- */
  // A name as it repeats: lowercase, without numbers (invoice and card numbers change each month) and punctuation.
  const payeeKey = s => String(s || '').toLowerCase().replace(/\d+/g, ' ').replace(/[^a-zà-ÿ ]+/g, ' ').replace(/\s+/g, ' ').trim();
  // Payments that come back every month for about the same amount (at least 3 months in a row, at most a month
  // skipped), that aren't in the plan yet and that you didn't wave away (ignore: their keys).
  // Returns [{ key, name, dir: 'in' | 'out', amount (the usual one), day (the usual day), months, last, category }].
  function recurringPayments(txns, rules, items, ignore) {
    const groups = new Map();
    (txns || []).forEach(t => {
      const nm = payeeKey(t.name || t.desc);
      if (!nm || !(Math.abs(+t.amount) > 0) || !DATE_RE.test(t.date || '')) return;
      const key = (t.amount < 0 ? 'out:' : 'in:') + nm;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(t);
    });
    const have = (items || []).map(it => payeeKey(it.name)).filter(n => n.length >= 3);
    const skip = new Set(ignore || []), out = [];
    groups.forEach((list, key) => {
      if (skip.has(key)) return;
      const months = [...new Set(list.map(t => t.date.slice(0, 7)))].sort();
      if (months.length < 3 || list.length > months.length * 1.5) return;   // about once a month
      const idx = months.map(m => mIdx(m));
      if (idx.slice(1).some((v, k) => v - idx[k] > 2)) return;              // in a row, at most a month skipped
      const amts = list.map(t => Math.abs(+t.amount)).sort((a, b) => a - b), usual = amts[Math.floor(amts.length / 2)];
      if (amts[0] < usual * 0.8 || amts[amts.length - 1] > usual * 1.25) return;   // about the same each time
      const nm = key.slice(key.indexOf(':') + 1);
      if (have.some(h => h.includes(nm) || nm.includes(h))) return;           // already in the plan
      const days = list.map(t => +t.date.slice(8, 10)).sort((a, b) => a - b), last = list.slice().sort((a, b) => a.date < b.date ? 1 : -1)[0];
      out.push({ key, name: String(last.name || last.desc || nm).slice(0, 80), dir: key.startsWith('in:') ? 'in' : 'out', amount: Math.round(usual * 100) / 100, day: days[Math.floor(days.length / 2)], months: months.length, last: last.date, category: categorize(last, rules) || '' });
    });
    return out.sort((a, b) => b.months - a.months || b.amount - a.amount);
  }

  /* ---------- a regular payment in the plan that costs something else now (a price change) ---------- */
  // For each monthly income or cost in the plan, its payments in the bank (same name, same direction): when the last
  // two agree with each other but not with the plan's amount for that month (more than 2% and 50 cents), the price
  // changed. ignore holds 'price:<id>:<amount>' for a change you kept, so it comes back only when the price moves again.
  // Returns [{ id, name, dir, from (the plan's amount), to (the bank's), date (the last payment), m (its month), months }].
  function priceChanges(txns, items, S, ignore) {
    const skip = new Set(ignore || []), out = [];
    const list = (txns || []).filter(t => Math.abs(+t.amount) > 0 && DATE_RE.test(t.date || '')).map(t => ({ t, key: payeeKey(t.name || t.desc) })).filter(x => x.key);
    (items || []).forEach(it => {
      if (!it || it.pot || (it.kind !== 'income' && it.kind !== 'expense') || !(num(it.amount) > 0)) return;
      if ((EVERY[it.every] && +it.every > 1) || payMonthsOf(it).length) return;   // monthly only
      const nm = payeeKey(it.name), dir = it.kind === 'income' ? 1 : -1;
      if (nm.length < 3) return;
      const pays = list.filter(x => Math.sign(+x.t.amount) === dir && (x.key.includes(nm) || (x.key.length >= 3 && nm.includes(x.key)))).map(x => x.t).sort((a, b) => a.date < b.date ? 1 : -1);
      const months = new Set(pays.map(t => t.date.slice(0, 7)));
      if (pays.length < 2 || months.size < 2 || pays[0].date.slice(0, 7) === pays[1].date.slice(0, 7)) return;
      const a = Math.abs(+pays[0].amount), b = Math.abs(+pays[1].amount);
      if (Math.abs(a - b) > Math.max(0.5, a * 0.01)) return;                      // the last two agree
      const m = mIdx(pays[0].date.slice(0, 7)), from = Math.round(amountAt(it, m, S) * 100) / 100, to = Math.round(a * 100) / 100;
      if (Math.abs(to - from) <= Math.max(0.5, from * 0.02)) return;              // the plan has it right
      if (skip.has('price:' + it.id + ':' + to.toFixed(2))) return;
      out.push({ id: it.id, name: it.name, dir: dir > 0 ? 'in' : 'out', from, to, date: pays[0].date, m, months: months.size });
    });
    return out.sort((x, y) => Math.abs(y.to - y.from) - Math.abs(x.to - x.from));
  }

  /* ---------- bills and subscriptions: what is due in a month, and what the bank already paid ---------- */
  // A bill is a regular cost (not a budget pot, and not everyday spending spread over the month like groceries,
  // unless it is a subscription), a loan payment or a debt payment. Regular income is listed apart, the same way.
  const SUBS_CAT = 'Subscriptions';
  function billKind(r) {
    if (r.group === 'loans') return 'loan';
    if (r.group === 'debts') return 'debt';
    if (r.group === 'income') return 'income';
    if (r.group === 'costs' && (!spreads(r.item) || r.item.category === SUBS_CAT)) return 'cost';
    return '';
  }
  const cents = v => Math.round(v * 100) / 100;
  // The bills of month i of the plan (c from compute), with txns your bank transactions. o: { today: 'YYYY-MM-DD',
  // soon: days that count as "due soon" (7) }.
  // Each bill: { id, item, name, kind ('cost', 'loan', 'debt' or 'income'), day (0: no day set), date, amount (the
  // whole amount of that month), category, sub (a subscription: category Subscriptions), every (1, 2, 3, 6, 12),
  // times (paid in that many set months a year, 0: by every), status, inDays (days from today to the date), txn }.
  // Paid: a bank payment in the same month with the same name (payeeKey, as in priceChanges), the same direction and
  // about the same amount (20% or 1 either way); each payment pays one bill. A bill whose date passed is overdue only
  // when your bank transactions reach that date, otherwise nobody knows yet ('past').
  // status: 'paid' | 'overdue' | 'soon' (within o.soon days, today included) | 'later' | 'past' | 'noday' (no day set).
  // Totals of the bills (income not counted): total, paid, left, overdue (how many), count, paidCount; year: the
  // next 12 months from this one (as far as the plan goes) { total, months }, months: [{ mi, total }] for each of them.
  // subs: each subscription { id, item, name, monthly, yearly (paid over those 12 months), every, times } and their
  // subsMonthly and subsYear; later: the payments of costs that don't come every month, in those 12 months, by month.
  function billsFor(c, txns, i, o) {
    o = o || {};
    const today = DATE_RE.test(o.today || '') ? o.today : '', soon = o.soon == null ? 7 : num(o.soon);
    const out = { mi: c.S + i, bills: [], income: [], total: 0, paid: 0, left: 0, overdue: 0, count: 0, paidCount: 0, year: { total: 0, months: 0 }, months: [], subs: [], subsMonthly: 0, subsYear: 0, later: [], bankTo: '' };
    if (!(i >= 0 && i < c.H)) return out;
    const mi = c.S + i, ym = mKey(mi), dim = daysIn(mi), y = Math.floor(mi / 12);
    const tx = (txns || []).filter(t => t && DATE_RE.test(t.date || '') && Math.abs(+t.amount) > 0);
    out.bankTo = tx.reduce((a, t) => t.date > a ? t.date : a, '');
    const inMonth = tx.filter(t => t.date.slice(0, 7) === ym).map(t => ({ t, key: payeeKey(t.name || t.desc) })).filter(x => x.key);
    // the whole amount of a month: in a first month that starts mid-month, also what was paid before the start day
    const at = (r, k) => k === 0 && r.full0 > (r.values[0] || 0) ? r.full0 : (r.values[k] || 0);
    const oftenOf = (r, kind) => kind === 'cost' || kind === 'income' ? { every: EVERY[r.item.every] ? +r.item.every : 1, times: payMonthsOf(r.item).length } : { every: kind === 'loan' ? 1 : 0, times: 0 };
    const last = Math.min(c.H - 1, i + 11);
    c.rows.forEach(r => {
      const kind = billKind(r);
      if (!kind) return;
      const it = r.item, often = oftenOf(r, kind);
      const category = kind === 'cost' ? (it.category || 'Other') : kind === 'income' ? 'Income' : 'Loans & debts';
      const base = { id: it.src && it.virtual ? it.src : it.id, item: it, name: it.name || '', kind, category, sub: kind === 'cost' && it.category === SUBS_CAT, every: often.every, times: often.times };
      const amount = at(r, i);
      if (amount > 0.004) {
        const day = Math.min(dayOfRow(r, mi), dim);
        (kind === 'income' ? out.income : out.bills).push(Object.assign({}, base, { day, date: day ? isoOf(y, mi % 12, day) : '', amount: cents(amount) }));
      }
      if (kind === 'income') return;
      // the next 12 months: subscriptions, and what doesn't come every month
      let yearly = 0, firstK = -1;
      for (let k = i; k <= last; k++) {
        const v = at(r, k);
        if (!(v > 0.004)) continue;
        yearly += v;
        if (firstK < 0) firstK = k;
        if (kind === 'cost' && (often.every > 1 || often.times)) {
          const m = c.S + k, d = Math.min(dayOfRow(r, m), daysIn(m));
          out.later.push(Object.assign({}, base, { mi: m, day: d, date: d ? isoOf(Math.floor(m / 12), m % 12, d) : '', amount: cents(v) }));
        }
      }
      if (base.sub && yearly > 0.004) {
        const inf = c.info[it.id], m = c.S + firstK;
        const monthly = inf && inf.perMonthAt ? inf.perMonthAt(Math.max(mi, m)) || inf.perMonthAt(m) : yearly / 12;
        out.subs.push(Object.assign({}, base, { monthly: cents(monthly), yearly: cents(yearly) }));
      }
    });
    const order = (a, b) => (a.day || 99) - (b.day || 99) || b.amount - a.amount || a.name.localeCompare(b.name);
    out.bills.sort(order); out.income.sort(order);
    // paid: the closest bank payment by amount, then by day
    const used = new Set();
    const match = (b, sign) => {
      const nm = payeeKey(b.name);
      if (nm.length < 3) return null;
      let best = null, bestScore = Infinity;
      inMonth.forEach((x, k) => {
        if (used.has(k) || Math.sign(+x.t.amount) !== sign) return;
        if (!(x.key.includes(nm) || (x.key.length >= 3 && nm.includes(x.key)))) return;
        const a = Math.abs(+x.t.amount), diff = Math.abs(a - b.amount);
        if (diff > Math.max(1, b.amount * 0.2)) return;
        const score = diff * 100 + Math.abs(+x.t.date.slice(8, 10) - (b.day || 15));
        if (score < bestScore) { bestScore = score; best = k; }
      });
      if (best == null) return null;
      used.add(best);
      const t = inMonth[best].t;
      return { date: t.date, amount: cents(Math.abs(+t.amount)), name: t.name || t.desc || '' };
    };
    const lastIso = isoOf(y, mi % 12, dim);
    const statusOf = b => {
      if (b.txn) return 'paid';
      const when = b.date || lastIso;
      if (today && when < today) return out.bankTo >= when ? 'overdue' : 'past';
      if (!b.date) return 'noday';
      return today && b.inDays <= soon ? 'soon' : 'later';
    };
    [[out.bills, -1], [out.income, 1]].forEach(([list, sign]) => list.forEach(b => {
      b.txn = match(b, sign);
      b.inDays = today && b.date ? utcDays(b.date) - utcDays(today) : null;
      b.status = statusOf(b);
    }));
    out.bills.forEach(b => {
      out.total += b.amount; out.count++;
      if (b.status === 'paid') { out.paid += b.amount; out.paidCount++; }
      if (b.status === 'overdue') out.overdue++;
    });
    out.total = cents(out.total); out.paid = cents(out.paid); out.left = cents(out.total - out.paid);
    for (let k = i; k <= last; k++) {
      const t = c.rows.reduce((a, r) => { const kind = billKind(r); return kind && kind !== 'income' ? a + at(r, k) : a; }, 0);
      out.months.push({ mi: c.S + k, total: cents(t) });
    }
    out.year = { total: cents(out.months.reduce((a, m) => a + m.total, 0)), months: out.months.length };
    out.subs.sort((a, b) => b.yearly - a.yearly || a.name.localeCompare(b.name));
    out.subsMonthly = cents(out.subs.reduce((a, s) => a + s.monthly, 0));
    out.subsYear = cents(out.subs.reduce((a, s) => a + s.yearly, 0));
    out.later.sort((a, b) => a.mi - b.mi || (a.day || 99) - (b.day || 99) || b.amount - a.amount);
    return out;
  }

  /* ---------- money rhythm: the days of the month most money comes in and goes out ---------- */
  // Over the next months of the plan (from month i, at most 12), the dated money in and out by day of the month; the
  // busiest day is where a 3-day window around it holds the most, so "around the 24th" means most money lands then.
  // Money spread over the month (no day) has no day and isn't counted. Returns { inDay, outDay, inShare, outShare } or
  // null for a side with nothing dated.
  function moneyRhythm(c, from, months) {
    from = Math.max(0, from || 0);
    const to = Math.min(c.H, from + (months || 12));
    const inn = new Array(32).fill(0), out = new Array(32).fill(0);
    for (let i = from; i < to; i++) {
      const run = runningFor(c, i);
      for (const e of run.dated) {
        const isIn = e.group === 'income' || e.group === 'extra';
        const isOut = ['costs', 'budget', 'loans', 'debts', 'spend'].includes(e.group);
        if (isIn) inn[e.day] += e.amt; else if (isOut) out[e.day] += e.amt;
      }
    }
    const peak = arr => {
      const total = arr.reduce((a, v) => a + v, 0);
      if (total <= 0.005) return null;
      let best = 1, bestSum = -1;
      for (let d = 1; d <= 31; d++) {
        const w = arr[d] + (arr[d - 1] || 0) + (d < 31 ? arr[d + 1] : 0);
        if (w > bestSum + 0.005) { bestSum = w; best = d; }
      }
      // the day itself within the window: the biggest of the three
      let day = best;
      [best - 1, best + 1].forEach(x => { if (x >= 1 && x <= 31 && arr[x] > arr[day]) day = x; });
      return { day, share: bestSum / total };
    };
    const a = peak(inn), b = peak(out);
    return { inDay: a ? a.day : null, inShare: a ? a.share : 0, outDay: b ? b.day : null, outShare: b ? b.share : 0 };
  }

  /* ---------- day by day: the lowest point of the plan ---------- */
  // the total balance at the end of every day of the plan (from the plan's start day): [{ i, mi, d, v }]
  function dailyTotals(c) {
    const out = [];
    for (let i = 0; i < c.H; i++) {
      const run = runningFor(c, i);
      for (let d = run.d0 + 1; d <= run.dim; d++) out.push({ i, mi: c.S + i, d, v: balanceAt(run, d).total });
    }
    return out;
  }
  // the lowest day (the first one when several are as low), and a window of days around it to draw:
  // before/after days, moved inside the plan at its start or end. Mid-month dips before payday count too, which
  // month-end balances miss.
  function lowestDay(days, before, after) {
    if (!days.length) return null;
    let k = 0;
    for (let j = 1; j < days.length; j++) if (days[j].v < days[k].v - 0.004) k = j;
    before = before == null ? 10 : before; after = after == null ? 10 : after;
    let from = Math.max(0, k - before), to = Math.min(days.length - 1, k + after);
    // keep the window as wide as asked when the low is near the start or the end
    const want = before + after;
    if (to - from < want) { if (from === 0) to = Math.min(days.length - 1, want); else if (to === days.length - 1) from = Math.max(0, to - want); }
    return { low: days[k], k, from, to, more: { left: from > 0, right: to < days.length - 1 } };
  }
  // a safety cushion in words: under a month as days or weeks ("about 5 days", "about 2 weeks"), else months
  function cushionWords(months) {
    if (months == null || !isFinite(months)) return null;
    const m = Math.max(0, months), days = Math.round(m * 30.44);
    if (m < 0.25) return days === 1 ? { n: 1, unit: 'day' } : { n: days, unit: 'days' };
    if (m < 1) { const w = Math.round(days / 7); return w === 1 ? { n: 1, unit: 'week' } : { n: w, unit: 'weeks' }; }
    return { n: Math.round(m * 10) / 10, unit: Math.round(m * 10) / 10 === 1 ? 'month' : 'months' };
  }

  /* ---------- what if: the plan with a few changes, to compare ---------- */
  // adj: { income: % more (or less) regular income, costs: % more (or less) regular costs,
  //        monthly: € more (+) or less (−) left each month, drop: [ids of items to leave out] }
  function whatIfItems(items, adj) {
    adj = adj || {};
    const scale = (it, p) => {
      const f = 1 + num(p) / 100, r = v => Math.round(num(v) * f * 100) / 100;
      return Object.assign({}, it, { amount: r(it.amount) }, Array.isArray(it.yearAmounts) ? { yearAmounts: it.yearAmounts.map(y => Object.assign({}, y, { amount: r(y.amount) })) } : {});
    };
    const drop = new Set(adj.drop || []);
    const out = (items || []).filter(it => !drop.has(it.id)).map(it => {
      if (it.active === false) return it;
      if (it.kind === 'income' && num(adj.income)) return scale(it, adj.income);
      if (it.kind === 'expense' && num(adj.costs)) return scale(it, adj.costs);
      return it;
    });
    const m = num(adj.monthly);
    if (m) out.push({ id: 'whatif-monthly', kind: m > 0 ? 'income' : 'expense', name: m > 0 ? 'What if: more each month' : 'What if: less each month', amount: Math.abs(m), category: 'Other', spread: false });
    return out;
  }

  /* ---------- a low point coming up: for a warning before it happens ---------- */
  // the first month-end from month i to i + months that is below zero, overdrawn or below your buffer; null if none
  function lowAhead(c, i, months) {
    for (let k = Math.max(0, i); k < Math.min(c.H, i + months + 1); k++) {
      if (c.total[k] < -0.5) return { i: k, key: 'negative', amount: c.total[k] };
      if (c.current[k] < -0.5) return { i: k, key: 'overdrawn', amount: c.current[k] };
      if (c.buffer > 0 && c.total[k] < c.buffer) return { i: k, key: 'buffer', amount: c.total[k] };
    }
    return null;
  }

  /* ---------- am I on track? one answer from the whole plan ---------- */
  // { tone: 'good' | 'warn' | 'crit', key, i (the month to look at, 0-based), amount, count, change }
  //   negative: the total goes below zero; overdrawn: the current account does (savings still cover it);
  //   buffer: below your safety buffer; growing / shrinking: none of that, and how it ends
  function verdict(c) {
    const H = c.H, at = i => ({ i, amount: c.total[i] });
    const negTotal = c.total.findIndex(v => v < -0.5);
    if (negTotal >= 0) return Object.assign({ tone: 'crit', key: 'negative' }, at(negTotal));
    const negCur = c.current.findIndex(v => v < -0.5);
    if (negCur >= 0) return { tone: 'warn', key: 'overdrawn', i: negCur, amount: c.current[negCur] };
    const below = c.buffer > 0 ? c.total.findIndex(v => v < c.buffer) : -1;
    if (below >= 0) return Object.assign({ tone: 'warn', key: 'buffer', count: c.total.filter(v => v < c.buffer).length }, at(below));
    const change = c.total[H - 1] - c.openTotal;
    return Object.assign({ tone: 'good', key: change >= 0 ? 'growing' : 'shrinking', change }, at(H - 1));
  }

  /* ---------- month in review: how a month that ended went ---------- */
  const NO_CAT = 'Not categorized', IGNORE_CAT = 'Ignore (transfer)';
  // Bank transactions of one month, the way the Bank page counts them: Income is money in, transfers are left out, the
  // rest is spending per category (a refund lowers its category). A split transaction counts in each of its parts'
  // categories (txnParts). byCat: Map name -> spent; uncategorized: transactions with a part without a category.
  function bankTotals(list, rules) {
    const byCat = new Map();
    let inn = 0, unc = 0;
    list.forEach(t => {
      let open = false;
      txnParts(t, t.cat || categorize(t, rules)).forEach(p => {
        const a = p.amount, k = p.cat;
        if (k === IGNORE_CAT) return;
        if (k === 'Income') { inn += a; return; }
        if (!k) open = true;
        const key = k || NO_CAT;
        byCat.set(key, (byCat.get(key) || 0) - a);
      });
      if (open) unc++;
    });
    let out = 0;
    byCat.forEach(v => { out += v; });
    return { inn, out, kept: inn - out, count: list.length, uncategorized: unc, byCat };
  }
  // The plan to look back at month mi with: the plan itself while mi is in it. A check-in moves the plan's start on, so
  // a month before the start is looked at with the same items run from the month before it (what the plan says those
  // months hold); balances are unknown then (known: false), as the opening balances are of a later date. A check-in
  // also moved the first payment of a running loan to the new start: before that start it was running too.
  // c0: the plan computed already (optional). Returns { c, i, known, real (the plan itself) }.
  function reviewPlan(st, items, mi, c0) {
    const c = c0 || compute(st, items);
    if (mi >= c.S) return { c, i: mi - c.S, known: true, real: c };
    const from = mi - 1, startKey = st.startMonth;
    const movedOn = (st.history || []).some(h => h && String(h.date || '').slice(0, 7) === startKey);
    const its = items.map(it => movedOn && it.kind === 'loan' && it.mode !== 'until' && it.start === startKey ? Object.assign({}, it, { start: mKey(from) }) : it);
    const sh = compute(Object.assign({}, st, { startMonth: mKey(from), startDay: 1, horizon: 12, openingCurrent: 0, openingSavings: 0, pots: {} }), its);
    return { c: sh, i: 1, known: false, real: c };
  }
  // How month i of plan c went. o: { txns, rules, items, history (check-ins), known (false: balances unknown),
  // S (the plan's own start, for prices), next: { c, i, known } (where to look ahead; default the month after in c) }.
  // Without bank transactions in the month it is a review of the plan only (bank: null). Amounts are positive;
  // diff = actual − planned (more than planned is above zero).
  function monthReview(c, i, o) {
    o = o || {};
    const mi = c.S + i, ym = mKey(mi), known = o.known !== false, rules = o.rules || [];
    const from = i === 0 && c.sd > 1 ? c.sd : 1;   // a plan that started mid-month counts from its first day
    const at = k => ({ inn: c.totalIn[k], out: c.totalOut[k], kept: c.totalIn[k] - c.totalOut[k], aside: c.setAside[k] });
    const plan = Object.assign(at(i), { left: c.leftover[i], debtPay: c.T.loans[i] + c.T.debts[i], end: known ? c.total[i] : null, endCur: known ? c.current[i] : null });
    const prev = i > 0 ? at(i - 1) : null;
    // spending per category: planned (as the Bank page has it) and, with bank transactions, what really went out
    const planCats = c.catsByMonth[i] || new Map();
    let planOut = 0;
    planCats.forEach(v => { planOut += v; });
    const okTx = t => t && DATE_RE.test(t.date || '') && Number.isFinite(+t.amount);
    const txns = (o.txns || []).filter(t => okTx(t) && t.date.slice(0, 7) === ym && +t.date.slice(8, 10) >= from);
    let bank = null, cats;
    if (txns.length) {
      const b = bankTotals(txns, rules), prevTx = (o.txns || []).filter(t => okTx(t) && t.date.slice(0, 7) === mKey(mi - 1));
      const pb = prevTx.length ? bankTotals(prevTx, rules) : null;
      bank = { inn: b.inn, out: b.out, kept: b.kept, count: b.count, uncategorized: b.uncategorized, planIn: plan.inn, planOut, planKept: plan.inn - planOut, prev: pb ? { inn: pb.inn, out: pb.out, kept: pb.kept } : null };
      const names = new Set(Array.from(planCats.keys()).concat(Array.from(b.byCat.keys())));
      cats = Array.from(names).map(name => { const planned = planCats.get(name) || 0, actual = b.byCat.get(name) || 0; return { name, planned, actual, diff: actual - planned }; })
        .filter(x => Math.abs(x.planned) >= 0.5 || Math.abs(x.actual) >= 0.5).sort((a, b2) => b2.actual - a.actual || b2.planned - a.planned);
    } else {
      cats = Array.from(planCats.entries()).map(([name, planned]) => ({ name, planned, actual: null, diff: null })).filter(x => x.planned >= 0.5).sort((a, b2) => b2.planned - a.planned);
    }
    // over and under the plan: more than a few euros and 5% of the plan; "not categorized" isn't a category you planned
    const tol = x => Math.max(5, Math.abs(x.planned) * 0.05);
    const real = cats.filter(x => bank && x.name !== NO_CAT);
    const over = real.filter(x => x.diff > tol(x)).sort((a, b2) => b2.diff - a.diff).slice(0, 3);
    const under = real.filter(x => -x.diff > tol(x)).sort((a, b2) => a.diff - b2.diff).slice(0, 3);
    // net worth and debt: only with known balances
    const nwShown = c.hasAssets || c.debtLines.length > 0 || c.excludedLines.length > 0;
    const netChange = known && i > 0 && nwShown ? c.netWorth[i] - c.netWorth[i - 1] : null;
    const debtDown = known && c.debtLines.length ? (i === 0 ? c.debtNow : c.debt[i - 1]) - c.debt[i] : null;
    // your real balance: the check-in closest to the month's end (from the 24th to the 7th of the next month)
    const endIso = isoOf(Math.floor(mi / 12), mi % 12, daysIn(mi)), nextFirst = mKey(mi + 1) + '-01';
    const near = h => Math.abs(utcDays(h.date) - utcDays(nextFirst));
    const ck = (o.history || []).filter(h => h && DATE_RE.test(h.date || '') && h.date >= ym + '-24' && h.date <= mKey(mi + 1) + '-07').sort((a, b2) => near(a) - near(b2))[0];
    const checkin = ck ? { date: ck.date, actual: num(ck.actualTotal), planned: ck.planned ? num(ck.plannedTotal) : null } : null;
    // prices that changed: as the bank showed them by the end of this month, with the change in this month
    const prices = o.items ? priceChanges((o.txns || []).filter(t => okTx(t) && t.date <= endIso), o.items, o.S != null ? o.S : c.S, []).filter(p => p.m === mi) : [];
    // a look at the month after: big one-time items and bills that don't come every month
    const nx = o.next || { c, i: i + 1, known };
    let next = null;
    if (nx.c && nx.i >= 0 && nx.i < nx.c.H) {
      const C = nx.c, k = nx.i;
      const once = C.rows.filter(r => (r.group === 'spend' || r.group === 'extra') && r.values[k] >= 0.5)
        .map(r => ({ name: r.item.name || '', amount: r.values[k], dir: r.group === 'extra' ? 'in' : 'out', day: dayOf(r.item), category: r.group === 'extra' ? '' : (r.item.category || 'Other') }))
        .sort((a, b2) => b2.amount - a.amount).slice(0, 4);
      const bills = C.rows.filter(r => (r.group === 'costs' || r.group === 'budget') && r.values[k] >= 0.5 && ((EVERY[r.item.every] && +r.item.every > 1) || payMonthsOf(r.item).length))
        .map(r => ({ name: r.item.name || '', amount: r.values[k], day: dayOf(r.item), every: EVERY[r.item.every] ? +r.item.every : 0, category: r.item.category || 'Other' }))
        .sort((a, b2) => b2.amount - a.amount).slice(0, 4);
      next = { mi: C.S + k, inn: C.totalIn[k], out: C.totalOut[k], kept: C.totalIn[k] - C.totalOut[k], end: nx.known === false ? null : C.total[k], once, bills };
    }
    const empty = !txns.length && plan.inn < 0.5 && plan.out < 0.5 && plan.aside < 0.5;
    // one answer: with the bank, spending against the plan; without it, what the plan expected
    let verdict;
    if (bank && planOut < 0.5 && plan.inn < 0.5) verdict = { key: 'bank-only', tone: 'neutral', amount: bank.kept };
    else if (bank) {
      const d = bank.out - planOut, t = Math.max(25, planOut * 0.03);
      verdict = d > t ? { key: 'over', tone: 'warn', amount: d } : d < -t ? { key: 'under', tone: 'good', amount: -d } : { key: 'onplan', tone: 'good', amount: Math.abs(d) };
    } else if (empty) verdict = { key: 'empty', tone: 'neutral', amount: 0 };
    else verdict = plan.kept >= -0.5 ? { key: 'plan-kept', tone: 'good', amount: plan.kept } : { key: 'plan-short', tone: 'warn', amount: -plan.kept };
    return { mi, ym, i, from: from > 1 ? from : 0, known, empty, plan, prev, bank, cats, over, under, netChange, debtDown, checkin, prices, next, verdict };
  }
  // The review of month mi (months since year 0) of a plan: works out the plan to use (reviewPlan) and looks ahead with
  // the plan itself where it covers the next month. o: { txns, rules, c (the plan computed already) }.
  function reviewMonth(st, items, mi, o) {
    o = o || {};
    const r = reviewPlan(st, items, mi, o.c), real = r.real, n = mi + 1;
    const next = n >= real.S && n < real.S + real.H ? { c: real, i: n - real.S, known: true } : { c: r.c, i: r.i + 1, known: r.known };
    return monthReview(r.c, r.i, { txns: o.txns, rules: o.rules, items, history: st.history, known: r.known, next, S: real.S });
  }
  // The months you can look back at: from the first month your plan, a check-in, your bank transactions or your change
  // history know about, to the last month that ended (at most two years back). o: { txns, firstAt (ISO date of the
  // first change), nowMi }. Returns { first, last } or null.
  function reviewRange(st, o) {
    o = o || {};
    const last = o.nowMi - 1, cands = [];
    if (okMonth(st.startMonth)) cands.push(mIdx(st.startMonth));
    (st.history || []).forEach(h => { if (h && DATE_RE.test(h.date || '')) cands.push(mIdx(h.date.slice(0, 7)) - 1); });
    (o.txns || []).forEach(t => { if (t && DATE_RE.test(t.date || '')) cands.push(mIdx(t.date.slice(0, 7))); });
    if (o.firstAt && DATE_RE.test(String(o.firstAt).slice(0, 10))) cands.push(mIdx(String(o.firstAt).slice(0, 7)));
    if (!cands.length || !Number.isFinite(last)) return null;
    const first = Math.max(last - 23, Math.min(...cands));
    return first <= last ? { first, last } : null;
  }

  /* ---------- budgets: what you spent per category during a month, against your plan (asked 2026-12-17) ---------- */
  // What one bank transaction spent, per category: [{ cat, amount }], amount above zero is money out, below zero a
  // refund. Money in (Income) and transfers between your own accounts are no spending. Budgets read transactions only
  // through here, so a transaction split over several categories can give one part per category.
  function txnSpend(t, rules) {
    // a split transaction counts each part in its own category (txnParts)
    const k = t.cat || categorize(t, rules) || '';
    return txnParts(t, k).filter(p => p.cat !== IGNORE_CAT && p.cat !== 'Income').map(p => ({ cat: p.cat || NO_CAT, amount: -num(p.amount) }));
  }
  // Budgets of month i of plan c. A category's budget is the monthly budget you set for it (Settings, Categories:
  // o.budgets) or else what your plan has for it in that month: regular costs, budget pots and one-time spending (not
  // loans and debts, which are bills). A budget pot keeps what isn't spent, so its balance at the start of the month
  // (o.known false: unknown, a month before the plan) is there too. Spent: the bank's money out minus refunds in the
  // month. Pace: where you should be by the bank's last day this month: the pot's balance from the 1st, money without a
  // day spread over the month, money with a day from that day. o: { today (ISO), budgets, known }.
  function budgetStatus(c, i, txns, rules, o) {
    o = o || {};
    const mi = c.S + i, ym = mKey(mi), dim = daysIn(mi), y = Math.floor(mi / 12), known = o.known !== false;
    const budgets = o.budgets && typeof o.budgets === 'object' ? o.budgets : {};
    const today = DATE_RE.test(o.today || '') ? o.today : '';
    const when = !today || ym < today.slice(0, 7) ? 'past' : ym > today.slice(0, 7) ? 'future' : 'now';
    const tDay = when === 'now' ? +today.slice(8, 10) : 0;
    const all = (txns || []).filter(t => t && DATE_RE.test(t.date || '') && Number.isFinite(+t.amount));
    const bankTo = all.reduce((a, t) => t.date > a ? t.date : a, '');
    // how far the bank goes in this month (0: not at all): to its last transaction, and not past today
    let asOf = bankTo >= isoOf(y, mi % 12, dim) ? dim : bankTo.slice(0, 7) === ym ? +bankTo.slice(8, 10) : 0;
    if (when === 'now') asOf = Math.min(asOf, tDay);
    if (when === 'future') asOf = 0;
    const covered = asOf > 0, final = covered && when === 'past' && asOf === dim;
    // the plan: every row's amount in the whole month (in a first month that starts mid-month too)
    const at = r => i === 0 && r.full0 > (r.values[0] || 0) ? r.full0 : (r.values[i] || 0);
    const cats = new Map();
    const cat = name => { if (!cats.has(name)) cats.set(name, { name, planned: 0, carry: 0, items: [] }); return cats.get(name); };
    c.rows.forEach(r => {
      const it = r.item, pot = r.group === 'budget';
      const ok = r.group === 'costs' || pot || (r.group === 'spend' && !String(r.acct || '').startsWith('pot:') && (!it.virtual || String(it.id).startsWith('evc-')));
      if (!ok || i < 0 || i >= c.H) return;
      const v = at(r);
      const carry = pot && known ? (i === 0 ? num(c.openPotMap[it.id]) : (c.potBal[it.id] || [])[i - 1] || 0) : 0;
      if (!(v > 0.004) && !(pot && Math.abs(carry) > 0.004)) return;
      const k = cat(it.category || 'Other');
      k.planned += v; k.carry += carry;
      k.items.push({ id: it.src && it.virtual ? it.src : it.id, name: it.name || '', amount: cents(v), day: pot ? 0 : effDay(it, mi, c.late), pot, carry: cents(carry), once: r.group === 'spend' });
    });
    Object.keys(budgets).forEach(name => { if (num(budgets[name]) > 0) cat(name); });
    // the bank: what went out per category in the month
    const spent = new Map(), txOf = new Map();
    if (covered) all.filter(t => t.date.slice(0, 7) === ym).forEach(t => txnSpend(t, rules).forEach(p => {
      spent.set(p.cat, (spent.get(p.cat) || 0) + p.amount);
      if (!txOf.has(p.cat)) txOf.set(p.cat, []);
      txOf.get(p.cat).push({ id: t.id, date: t.date, name: t.name || t.desc || '', amount: cents(p.amount) });
    }));
    const txList = name => (txOf.get(name) || []).sort((a, b) => b.date.localeCompare(a.date) || b.amount - a.amount);
    const rows = Array.from(cats.values()).map(k => {
      const own = num(budgets[k.name]) > 0 ? cents(num(budgets[k.name])) : null;
      const base = own != null ? own : k.planned, available = Math.max(0, base + k.carry), s = covered ? spent.get(k.name) || 0 : 0;
      const byDay = d => k.carry + (own != null ? base * d / dim : k.items.reduce((a, x) => a + (x.pot || !x.day ? x.amount * d / dim : d >= x.day ? x.amount : 0), 0));
      const expected = covered && !final ? Math.min(available, Math.max(0, byDay(asOf))) : null;
      let pace;
      if (!covered) pace = when === 'future' ? 'future' : 'nobank';
      else if (s > available + 0.5) pace = 'over';
      else if (final) pace = 'done';
      else pace = s > expected + Math.max(10, available * 0.1) ? 'ahead' : 'ontrack';
      return { name: k.name, source: own != null ? 'budget' : 'plan', budget: own, planned: cents(k.planned), carry: cents(k.carry), available: cents(available), spent: cents(s), left: cents(available - s),
        share: available > 0 ? s / available : s > 0.5 ? Infinity : 0, expected: expected == null ? null : cents(expected), pace, items: k.items, txns: txList(k.name) };
    }).sort((a, b) => b.available - a.available || a.name.localeCompare(b.name));
    // spending in categories without a budget
    const others = Array.from(spent.entries()).filter(([name, v]) => !cats.has(name) && Math.abs(v) >= 0.5).map(([name, v]) => ({ name, spent: cents(v), txns: txList(name) })).sort((a, b) => b.spent - a.spent);
    const sum = f => cents(rows.reduce((a, r) => a + (f(r) || 0), 0));
    return { mi, ym, when, dim, known, daysLeft: when === 'now' ? dim - tDay + 1 : when === 'future' ? dim : 0, hasBank: all.length > 0, bankTo, covered, final, asOf: covered ? isoOf(y, mi % 12, asOf) : '',
      rows, others, total: { available: sum(r => r.available), spent: sum(r => r.spent), left: sum(r => r.left), over: rows.filter(r => r.pace === 'over').length } };
  }

  /* ---------- fixed, flexible and non-monthly spending (asked 2026-12-18, like Monarch) ---------- */
  // Every spending category has a type: fixed costs that are the same every month and hard to change quickly (rent,
  // insurance, subscriptions, loan payments), flexible spending you steer day by day (groceries, going out, shopping)
  // and non-monthly costs (yearly or quarterly bills). Per category rather than per item, so bank transactions, which
  // have a category and no item, fit in too. You can choose a category's type (settings.categories.types); else it is
  // worked out from the plan's items in it, weighted by what they cost in a year, and for a category without items
  // from its name. Loans & debts are always fixed.
  const LOANS_CAT = 'Loans & debts';
  const FIXED_NAMES = /hous|\brent\b|mortgage|insur|subscri|utilit|phone|mobile|internet|energy|electric|\bgas\b|water|tax|daycare|childcare|school|tuition|educat|loan|debt|lease|hypotheek|huur|wonen|verzeker|abonnement|energie|belasting|opvang|telefoon|lening|schuld/i;
  const spendTypeByName = name => FIXED_NAMES.test(String(name || '')) ? 'fixed' : 'flexible';
  // one item's spending: its category, its type and what it costs in a year (null: no spending)
  function itemSpendType(it) {
    if (!it || it.active === false) return null;
    if (it.kind === 'expense') {
      const cat = it.category || 'Other', pm = payMonthsOf(it).length, every = EVERY[it.every] ? +it.every : 1;
      let type;
      if (it.pot) type = 'flexible';                                   // a budget pot is money you spend as you go
      else if (pm || every > 1) type = 'nonmonthly';
      else if (dayOf(it) || it.spread === false) type = 'fixed';       // the same amount on one day every month
      else if (it.spread === true) type = 'flexible';                  // spread over the month: everyday spending
      else type = spendTypeByName(cat);                                // a monthly cost without a day: its category's name decides
      return { cat, type, w: num(it.amount) * (pm || 12 / every) };
    }
    if (it.kind === 'once' && it.dir !== 'in') return { cat: it.category || 'Other', type: 'flexible', w: num(it.amount) };
    if (it.kind === 'event' && num(it.cost) > 0 && it.countCost !== false) return { cat: it.costCategory || EV_LABELS[it.type] || 'Other', type: 'flexible', w: num(it.cost) };
    if (it.kind === 'goal' && it.spend) return { cat: it.category || 'Savings goals', type: 'flexible', w: num(it.target) };
    return null;
  }
  // The type the plan's items give each category: the type with the most money in a year (a tie goes to fixed, then
  // flexible). Map name -> type.
  function spendTypeGuesses(items) {
    const w = new Map();
    (items || []).forEach(it => {
      const x = itemSpendType(it);
      if (!x || !(x.w > 0)) return;
      const m = w.get(x.cat) || { fixed: 0, flexible: 0, nonmonthly: 0 };
      m[x.type] += x.w; w.set(x.cat, m);
    });
    const out = new Map();
    w.forEach((m, k) => out.set(k, Object.keys(SPEND_TYPES).reduce((a, t) => m[t] > m[a] + 0.004 ? t : a, 'fixed')));
    return out;
  }
  // The type of a category: yours, else what the items give (guesses from spendTypeGuesses), else from its name.
  function spendTypeOf(name, cats, guesses) {
    if (name === LOANS_CAT) return 'fixed';
    const own = cats && cats.types && cats.types[name];
    if (SPEND_TYPES[own]) return own;
    return (guesses && guesses.get(name)) || spendTypeByName(name);
  }
  // name => type for a plan's items and categories
  function spendTyper(items, cats) {
    const g = spendTypeGuesses(items);
    return name => spendTypeOf(name, cats, g);
  }
  // Month i of plan c split into fixed, flexible and non-monthly: what the plan has (a category's budget the way the
  // Budgets card counts it, with what a pot kept; loan and debt payments are fixed) and, with bank transactions in the
  // month, what went out. Spending without a category is counted apart (unsorted). The flexible part has `perDay`
  // while the month runs: what is left of it per day to go. o: as budgetStatus, plus typeOf (name => type).
  function spendSplit(c, i, txns, rules, o) {
    o = o || {};
    const typeOf = o.typeOf || (name => spendTypeOf(name, null, null));
    const b = o.status || budgetStatus(c, i, txns, rules, o);   // o.status: budgetStatus of the same month, worked out already
    const by = {};
    Object.keys(SPEND_TYPES).forEach(t => { by[t] = { type: t, planned: 0, spent: 0, cats: [] }; });
    const put = (name, planned, spent) => { const t = by[typeOf(name)]; t.planned += planned; t.spent += spent; if (!t.cats.includes(name)) t.cats.push(name); };
    b.rows.forEach(r => put(r.name, r.available, r.spent));
    // loans and debts are bills, not budgets: their payments in the whole month
    if (i >= 0 && i < c.H) {
      const loans = c.rows.filter(r => r.group === 'loans' || r.group === 'debts').reduce((a, r) => a + (i === 0 && r.full0 > (r.values[0] || 0) ? r.full0 : (r.values[i] || 0)), 0);
      if (loans > 0.004) put(LOANS_CAT, loans, 0);
    }
    let unsorted = 0;
    b.others.forEach(x => { if (x.name === NO_CAT) unsorted += x.spent; else put(x.name, 0, x.spent); });
    const types = Object.keys(SPEND_TYPES).map(k => {
      const t = by[k];
      return { type: k, planned: cents(t.planned), spent: cents(t.spent), left: cents(t.planned - t.spent), cats: t.cats };
    });
    const flex = types.find(t => t.type === 'flexible');
    flex.perDay = b.covered && b.when === 'now' && b.daysLeft > 0 && flex.left > 0.5 ? cents(flex.left / b.daysLeft) : null;
    const sum = f => cents(types.reduce((a, t) => a + t[f], 0));
    return { mi: b.mi, ym: b.ym, when: b.when, covered: b.covered, final: b.final, asOf: b.asOf, daysLeft: b.daysLeft, hasBank: b.hasBank,
      types, flex, unsorted: cents(unsorted), total: { planned: sum('planned'), spent: sum('spent') }, empty: types.every(t => t.planned < 0.5 && Math.abs(t.spent) < 0.5) && Math.abs(unsorted) < 0.5 };
  }

  /* ---------- the backup reminder in the phone app (0.42) ----------
     The plan lives only on the phone. What Overview reminds you of: 'again' (Google Drive backup lost its access: sign
     in again), 'drive' (a Google Drive backup is due and waits for a tap: in the web app Google's sign-in lasts an hour),
     'file' (no Google Drive backup, and the last backup you saved is more than a week old, or the plan is a week old and
     was never saved), or ''. o: { hasPlan, drive: { signedIn, due, again }, savedAt, since (when the plan began on this
     phone), laterUntil (Later was tapped: not before), now } with ISO dates and now in ms. */
  const REMIND_DAYS = 7;
  function backupReminder(o) {
    o = o || {};
    const now = o.now == null ? Date.now() : o.now, t = iso => (iso && Date.parse(iso)) || 0;
    if (!o.hasPlan || now < t(o.laterUntil)) return '';
    const d = o.drive || {};
    if (d.signedIn) return d.again ? 'again' : d.due ? 'drive' : '';
    const last = Math.max(t(o.savedAt), t(o.since));
    return last && now - last >= REMIND_DAYS * 864e5 ? 'file' : '';
  }

  /* ---------- new versions (GitHub releases) ---------- */
  // "0.16.1" or "v0.16.1" -> [0, 16, 1]; null when it isn't a version
  const versionParts = v => { const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(v || '').trim()); return m ? [+m[1], +m[2], +m[3]] : null; };
  // is version a newer than version b?
  function versionNewer(a, b) {
    const x = versionParts(a), y = versionParts(b);
    if (!x || !y) return false;
    for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
    return false;
  }
  // the parts of GitHub's "latest release" answer the app uses; links only to github.com, or null when it doesn't fit
  function releaseFrom(j) {
    if (!j || typeof j !== 'object' || j.draft || j.prerelease) return null;
    const parts = versionParts(j.tag_name);
    if (!parts) return null;
    const gh = u => typeof u === 'string' && /^https:\/\/github\.com\//.test(u) ? u : '';
    const page = gh(j.html_url);
    const asset = (Array.isArray(j.assets) ? j.assets : []).find(a => a && a.name === 'money-timeline.html');
    return { version: parts.join('.'), page, download: (asset && gh(asset.browser_download_url)) || page, notes: String(j.body || '').slice(0, 6000), date: /^\d{4}-\d{2}-\d{2}/.test(j.published_at || '') ? j.published_at.slice(0, 10) : '' };
  }

  /* ---------- demos from the library (demos/library.json, see demos/README.md) ---------- */
  // Does a `when` ({ question: [allowed answers] }) fit the answers?
  const fits = (when, ans) => !when || Object.keys(when).every(k => (when[k] || []).map(String).includes(String(ans[k])));
  // The questions to ask for these answers so far, each with only the options that fit.
  function demoQuestions(lib, ans) {
    return ((lib && lib.questions) || []).filter(q => fits(q.when, ans)).map(q => Object.assign({}, q, { options: (q.options || []).filter(o => fits(o.when, ans)) })).filter(q => q.options.length);
  }
  // A whole plan for the answers: the blocks that fit, amounts picked by answer ("by"), multiplied ("times"),
  // and dates relative to `now`: "M+3" is a month (YYYY-MM), "M+3/15" a date (YYYY-MM-DD), "M-1" last month.
  function composeDemo(lib, ans, now, base) {
    const d = now || new Date(), M0 = d.getFullYear() * 12 + d.getMonth();
    const rel = v => {
      const m = typeof v === 'string' && /^M([+-]\d+)?(?:\/(\d{1,2}))?$/.exec(v);
      if (!m) return v;
      const mi = M0 + (+m[1] || 0);
      return m[2] ? isoOf(Math.floor(mi / 12), mi % 12, Math.min(+m[2], daysIn(mi))) : mKey(mi);
    };
    const pick = v => v && typeof v === 'object' && !Array.isArray(v) && v.by ? (v[ans[v.by]] != null ? v[ans[v.by]] : v.default) : v;
    const items = [];
    let cur = 0, sav = 0;
    ((lib && lib.blocks) || []).filter(b => fits(b.when, ans)).forEach(b => {
      if (b.opening) { cur += num(pick(b.opening.current)); sav += num(pick(b.opening.savings)); }
      (b.items || []).forEach((src, k) => {
        if (!fits(src.when, ans)) return;
        const it = { id: 'demo-' + b.id + '-' + k, active: true, example: true };
        Object.keys(src).forEach(f => { if (f !== 'when' && f !== 'times') it[f] = rel(pick(src[f])); });
        const times = src.times ? Math.max(0, Math.round(num(ans[src.times]))) : 1;
        if (src.times) { if (!times) return; ['amount', 'cost', 'target'].forEach(f => { if (it[f] != null) it[f] = num(it[f]) * times; }); }
        items.push(it);
      });
    });
    const b0 = base || {};
    const settings = { startMonth: mKey(M0), startDay: 1, horizon: 36, openingCurrent: cur, openingSavings: sav, currency: b0.currency || 'EUR', locale: b0.locale || 'en-US', example: true };
    if (b0.noDayOut) settings.noDayOut = b0.noDayOut;
    return { app: 'money-timeline', version: 2, settings, items, scenarios: [], actuals: { txns: [], rules: [] }, people: { contacts: [], entries: [] } };
  }
  // A short name for the demo, from the answers ("Employee, couple with 2 children, renting")
  function demoTitle(lib, ans) {
    const label = (id, v) => { const q = ((lib && lib.questions) || []).find(x => x.id === id); const o = q && q.options.find(x => String(x.value) === String(v)); return o ? o.label : ''; };
    return demoQuestions(lib, ans).map(q => `${q.title.replace(/\?$/, '')}: ${label(q.id, ans[q.id])}`).filter(s => !/: $/.test(s)).join(' · ');
  }

  /* ---------- demo data ---------- */
  // Everything the demo plan brings: ids starting with "demo-", items marked as examples, its bank rules (passed in,
  // they have no id), demo budget pots in the settings, and its traces in the change history (loading and clearing
  // the demo kept a full copy of every demo item there, so it went into every backup; bug found 2026-11-03).
  // Returns { plan, removed }: the plan without any of it, and how much was taken out. Your own data stays as it is.
  const isDemoId = id => String(id == null ? '' : id).startsWith('demo-');
  const DEMO_EVENTS = ['Loaded the demo plan', 'Cleared the examples'];
  function stripDemo(p, demoRules) {
    const ruleKey = r => JSON.stringify(r && typeof r === 'object' ? [r.word || '', r.cat || '', r.dir || '', r.min == null ? '' : r.min, r.max == null ? '' : r.max] : r);
    const demoR = new Set((demoRules || []).map(ruleKey));
    const demoItem = it => !!it && typeof it === 'object' && (!!it.example || isDemoId(it.id));
    const ownRules = rs => Array.isArray(rs) ? rs.filter(r => !demoR.has(ruleKey(r))) : rs;
    const ownPots = pots => { if (!pots || typeof pots !== 'object') return pots; const o = {}; Object.keys(pots).forEach(k => { if (!isDemoId(k)) o[k] = pots[k]; }); return o; };
    const removed = { items: 0, scenarios: 0, txns: 0, rules: 0, people: 0, history: 0 };
    const out = clone(p || {});
    const keepItems = arr => { const all = Array.isArray(arr) ? arr : []; const keep = all.filter(it => !demoItem(it)); removed.items += all.length - keep.length; return keep; };
    out.items = keepItems(out.items);
    // the demo's own settings (its balances and start) go back to a fresh start, as "Clear examples" does
    const ownSettings = st => {
      if (!st || typeof st !== 'object') return st;
      if (st.example) return { currency: st.currency, locale: st.locale, startMonth: st.startMonth, horizon: st.horizon };
      return Object.assign({}, st, st.pots ? { pots: ownPots(st.pots) } : {});
    };
    out.settings = ownSettings(out.settings);
    const sc = Array.isArray(out.scenarios) ? out.scenarios : [];
    out.scenarios = sc.filter(s => !isDemoId(s && s.id)).map(s => Object.assign({}, s, { items: keepItems(s.items), settings: ownSettings(s.settings) }));
    removed.scenarios = sc.length - out.scenarios.length;
    const a = out.actuals && typeof out.actuals === 'object' ? out.actuals : null;
    if (a) {
      const tx = Array.isArray(a.txns) ? a.txns : [];
      a.txns = tx.filter(t => !isDemoId(t && t.id)); removed.txns = tx.length - a.txns.length;
      const rs = Array.isArray(a.rules) ? a.rules : [];
      a.rules = ownRules(rs); removed.rules = rs.length - a.rules.length;
    }
    const pp = out.people && typeof out.people === 'object' ? out.people : null;
    if (pp) {
      const c = Array.isArray(pp.contacts) ? pp.contacts : [], e = Array.isArray(pp.entries) ? pp.entries : [];
      pp.contacts = c.filter(x => !isDemoId(x && x.id)); pp.entries = e.filter(x => !isDemoId(x && x.id) && !isDemoId(x && x.contact));
      removed.people = c.length - pp.contacts.length + e.length - pp.entries.length;
    }
    // the change history: whole demo events go, and demo parts of your own events (an event left empty goes too)
    if (Array.isArray(out.log)) {
      const demoPath = ch => {
        const seg = String(ch.p || '').split('/');
        if (seg[0] === 's' && seg[1] === 'example') return true;
        if (['i', 't', 'pc', 'pe'].includes(seg[0])) return isDemoId(seg[1]) || demoItem(ch.a) || demoItem(ch.b);
        if (seg[0] === 'c') return isDemoId(seg[1]) || (seg[2] === 'i' && (isDemoId(seg[3]) || demoItem(ch.a) || demoItem(ch.b)));
        return false;
      };
      const clean = ch => {
        const seg = String(ch.p || '').split('/');
        if (ch.p === 'r') return Object.assign({}, ch, { a: ownRules(ch.a), b: ownRules(ch.b) });
        if (seg[0] === 's' && seg[1] === 'pots') return Object.assign({}, ch, { a: ownPots(ch.a), b: ownPots(ch.b) });
        return ch;
      };
      const before = out.log.length;
      let parts = 0;
      out.log = out.log.filter(ev => ev && !DEMO_EVENTS.includes(ev.text)).map(ev => {
        const ch = (ev.ch || []).filter(c => !demoPath(c)).map(clean).filter(c => !same(c.a, c.b));
        parts += (ev.ch || []).length - ch.length;
        return Object.assign({}, ev, { ch });
      }).filter(ev => ev.ch.length);
      removed.history = before - out.log.length;   // whole events
      removed.historyParts = parts;                  // single changes taken out of events
    }
    removed.total = removed.items + removed.scenarios + removed.txns + removed.rules + removed.people + removed.history + (removed.historyParts || 0);
    return { plan: out, removed };
  }

  return {
    isDemoId, stripDemo, explain, backupReminder, verdict, moneyRhythm, dailyTotals, lowestDay, cushionWords, recurringPayments, priceChanges, payeeKey, bankTotals, reviewPlan, monthReview, reviewMonth, reviewRange, txnSpend, budgetStatus, SPEND_TYPES, itemSpendType, spendTypeGuesses, spendTypeOf, spendTyper, spendSplit, billsFor, whatIfItems, lowAhead, versionNewer, releaseFrom, demoQuestions, composeDemo, demoTitle, normNotes, normBanners, normBookmarks, MAX_BOOKMARKS, bannersFor, BANNER_TONES,
    flattenPlan, unflattenPlan, diffPlans, applyChanges, planAt, describeChanges, addEvent, canUndoAlone, undoOne,
    RULE_FIELDS, txnText, ruleMatches, categorize, describeRule, MAX_TAGS, normTag, normTags, normSplits, normTxn, needsReview, txnParts, splitProblem, tagsUsed, tagTotals, ruleTags, merchants, ruleForPayee, reviewChoices,
    parseCsv, DATE_FORMATS, toIso, parseTypedDate, csvAmount, BANKS, prepareBankRows, guessMapping, txnId, csvRowsToTxns,
    normPeople, peopleBalances,
    MONTH_RE, DATE_RE, num, okMonth, mIdx, mKey, idxOr, daysIn, dayOf, pad2, isoOf, isLeap, utcDays, addDays,
    FIN_KINDS, ALL_KINDS, assetValue, EVERY, LOAN_MODES, LOCALES, HORIZONS, EV_LABELS,
    DEFAULT_CATS, SYSTEM_CATS, CAT_ICONS, catIconFor, normCategories, categoriesOf, renameCategory, renameInCategories,
    normSettings, accountsOf, resolveAccount, growthFactor, yearAmountsOf, amountAt, payMonthsOf, dayIn, spreads, effDay, recurAmounts, extraAt, loanSchedule, loanRestAt,
    debtSchedule, debtPayments, goalSchedule, followHave, goalReal, occurrences, onceIsPast, isTask, occDone, attention, heatLevels, FILE_ID_RE, MAX_PURCHASE_FILES, isPurchase, normPurchase, purchaseFileIds,
    purchaseStatus, purchaseEvents, PURCHASE_REMIND, compute, effectOf, runningFor, portion, balanceAt,
    projectedAt, loanBalanceAt, checkinDue, checkinLoans, applyCheckin, payoffProgress, planSpan, flowBetween, flowCategory, flowTree,
  };
});
