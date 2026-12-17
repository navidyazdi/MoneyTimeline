// Month in review: how a month that ended went (engine.js: monthReview, reviewMonth, reviewPlan, reviewRange)
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const E = require('../../src/engine.js');

const NOV = 2026 * 12 + 10, DEC = NOV + 1, OCT = NOV - 1, SEP = NOV - 2;
const ST = o => E.normSettings(Object.assign({ startMonth: '2026-09', startDay: 1, horizon: 24, openingCurrent: 2000, openingSavings: 1000 }, o), new Date(2026, 11, 17));
const ITEMS = [
  { id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24 },
  { id: 'rent', kind: 'expense', name: 'Rent', amount: 1200, day: 1, category: 'Housing' },
  { id: 'gro', kind: 'expense', name: 'Groceries', amount: 400, category: 'Groceries' },
  { id: 'fun', kind: 'expense', name: 'Eating out', amount: 150, category: 'Going out' },
  { id: 'car', kind: 'expense', name: 'Car tax', amount: 300, every: '3', start: '2026-09', category: 'Car & transport' },   // Sep, Dec, Mar…
  { id: 'sofa', kind: 'once', dir: 'out', name: 'New sofa', amount: 900, month: '2026-12', day: 12, category: 'Furniture & home' },
  { id: 'gift', kind: 'once', dir: 'in', name: 'Gift from aunt', amount: 250, month: '2026-12' },
  { id: 'sv', kind: 'saving', name: 'To savings', amount: 200, day: 25 },
];
const RULES = [{ field: 'name', word: 'albert', cat: 'Groceries' }, { field: 'name', word: 'landlord', cat: 'Housing' }, { field: 'name', word: 'pizza', cat: 'Going out' }, { field: 'name', word: 'own savings', cat: 'Ignore (transfer)' }];
const tx = (date, name, amount, cat) => ({ id: date + name + amount, date, name, amount, cat: cat || '' });
const NOV_TX = [
  tx('2026-11-01', 'Landlord BV', -1200), tx('2026-11-06', 'Albert Heijn', -260), tx('2026-11-20', 'Albert Heijn', -240.5),
  tx('2026-11-14', 'Pizza place', -40), tx('2026-11-24', 'Employer', 3000), tx('2026-11-25', 'To own savings', -200), tx('2026-11-27', 'Some shop', -35),
];
const OCT_TX = [tx('2026-10-01', 'Landlord BV', -1200), tx('2026-10-08', 'Albert Heijn', -380), tx('2026-10-24', 'Employer', 3000)];

test('monthReview, plan only: what the plan had, against the month before, categories by size, and it says so', () => {
  const st = ST(), c = E.compute(st, ITEMS);
  const r = E.monthReview(c, NOV - c.S, { items: ITEMS });
  assert.strictEqual(r.bank, null);
  assert.strictEqual(r.verdict.key, 'plan-kept');
  assert.strictEqual(r.verdict.tone, 'good');
  assert.deepStrictEqual({ inn: r.plan.inn, out: r.plan.out, kept: r.plan.kept, aside: r.plan.aside }, { inn: 3000, out: 1750, kept: 1250, aside: 200 });
  assert.strictEqual(r.plan.end, c.total[NOV - c.S]);
  assert.deepStrictEqual(r.prev, { inn: 3000, out: 1750, kept: 1250, aside: 200 });
  assert.deepStrictEqual(r.cats.map(x => [x.name, x.planned, x.actual]), [['Housing', 1200, null], ['Groceries', 400, null], ['Going out', 150, null]]);
  assert.deepStrictEqual([r.over, r.under], [[], []]);
  assert.strictEqual(r.from, 0);
  assert.strictEqual(r.known, true);
  // a month where more goes out than in
  const d = E.monthReview(c, DEC - c.S, {});
  assert.strictEqual(d.verdict.key, 'plan-kept');   // 3250 in, 2950 out
  const short = E.monthReview(E.compute(st, ITEMS.concat([{ id: 'trip', kind: 'once', dir: 'out', name: 'Trip', amount: 2000, month: '2026-11', category: 'Travel' }])), NOV - c.S, {});
  assert.deepStrictEqual([short.verdict.key, short.verdict.tone, short.verdict.amount], ['plan-short', 'warn', 750]);
});

test('monthReview with bank transactions: actual per category against the plan, over and under, transfers left out', () => {
  const st = ST(), c = E.compute(st, ITEMS);
  const r = E.monthReview(c, NOV - c.S, { txns: NOV_TX.concat(OCT_TX), rules: RULES });
  assert.ok(r.bank);
  assert.strictEqual(r.bank.count, 7);
  assert.strictEqual(r.bank.inn, 3000);
  assert.strictEqual(r.bank.out, 1200 + 500.5 + 40 + 35);   // the transfer to savings isn't spending
  assert.strictEqual(r.bank.uncategorized, 1);
  assert.strictEqual(r.bank.planOut, 1750);
  const by = Object.fromEntries(r.cats.map(x => [x.name, [x.planned, x.actual]]));
  assert.deepStrictEqual(by, { Housing: [1200, 1200], Groceries: [400, 500.5], 'Going out': [150, 40], 'Not categorized': [0, 35] });
  assert.deepStrictEqual(r.over.map(x => [x.name, Math.round(x.diff * 10) / 10]), [['Groceries', 100.5]]);
  assert.deepStrictEqual(r.under.map(x => [x.name, x.diff]), [['Going out', -110]]);
  // 1775.5 out against 1750 planned: within 3% of the plan (52.50) counts as on plan
  assert.strictEqual(r.verdict.key, 'onplan');
  // the bank's month before
  assert.deepStrictEqual(r.bank.prev, { inn: 3000, out: 1580, kept: 1420 });
  // a category you picked by hand wins over the rules
  const hand = E.monthReview(c, NOV - c.S, { txns: [Object.assign(tx('2026-11-14', 'Pizza place', -40), { cat: 'Gifts', manual: true })], rules: RULES });
  assert.deepStrictEqual(hand.cats.find(x => x.name === 'Gifts').actual, 40);
});

test('monthReview verdict: more or less spending than planned', () => {
  const st = ST(), c = E.compute(st, ITEMS), i = NOV - c.S;
  const over = E.monthReview(c, i, { txns: NOV_TX.concat([tx('2026-11-29', 'Albert Heijn', -300)]), rules: RULES });
  assert.deepStrictEqual([over.verdict.key, over.verdict.tone, Math.round(over.verdict.amount)], ['over', 'warn', 326]);
  const under = E.monthReview(c, i, { txns: [tx('2026-11-01', 'Landlord BV', -1200), tx('2026-11-24', 'Employer', 3000)], rules: RULES });
  assert.deepStrictEqual([under.verdict.key, under.verdict.tone, under.verdict.amount], ['under', 'good', 550]);
  assert.deepStrictEqual(under.under.map(x => x.name), ['Groceries', 'Going out']);
});

test('monthReview: the first month of a plan has no month before; a plan started mid-month counts from its first day', () => {
  const st = ST({ startMonth: '2026-11', startDay: 15 }), c = E.compute(st, ITEMS);
  const r = E.monthReview(c, 0, { txns: NOV_TX, rules: RULES });
  assert.strictEqual(r.prev, null);
  assert.strictEqual(r.from, 15);
  // only what came after the 15th: the rent (1 Nov) and the first shopping (6 Nov) are left out, like in the plan
  assert.strictEqual(r.bank.count, 4);
  assert.strictEqual(r.cats.find(x => x.name === 'Housing'), undefined);
  assert.strictEqual(r.netChange, null);
});

test('monthReview: an empty plan, with and without a bank', () => {
  const st = ST(), c = E.compute(st, []);
  const r = E.monthReview(c, NOV - c.S, {});
  assert.strictEqual(r.empty, true);
  assert.strictEqual(r.verdict.key, 'empty');
  assert.deepStrictEqual(r.cats, []);
  assert.strictEqual(r.next.once.length, 0);
  const b = E.monthReview(c, NOV - c.S, { txns: NOV_TX, rules: RULES });
  assert.strictEqual(b.empty, false);
  assert.strictEqual(b.verdict.key, 'bank-only');
  assert.deepStrictEqual(b.over, [{ name: 'Housing', planned: 0, actual: 1200, diff: 1200 }, { name: 'Groceries', planned: 0, actual: 500.5, diff: 500.5 }, { name: 'Going out', planned: 0, actual: 40, diff: 40 }]);
});

test('monthReview looks ahead: big one-time items and bills that don’t come every month, and the balance at the end', () => {
  const st = ST(), c = E.compute(st, ITEMS);
  const r = E.monthReview(c, NOV - c.S, {});
  assert.strictEqual(r.next.mi, DEC);
  assert.deepStrictEqual(r.next.once.map(x => [x.name, x.amount, x.dir, x.day]), [['New sofa', 900, 'out', 12], ['Gift from aunt', 250, 'in', 0]]);
  assert.deepStrictEqual(r.next.bills.map(x => [x.name, x.amount, x.every]), [['Car tax', 300, 3]]);
  assert.strictEqual(r.next.end, c.total[DEC - c.S]);
  assert.strictEqual(r.next.inn, 3250);
  // the last month of a plan has nothing after it
  assert.strictEqual(E.monthReview(c, c.H - 1, {}).next, null);
});

test('monthReview: debt paid off, net worth, a check-in near the month end and prices that changed in the month', () => {
  const items = ITEMS.concat([{ id: 'ln', kind: 'loan', name: 'Car loan', mode: 'balance', balance: 6000, rate: 0, payment: 300, day: 28 }, { id: 'ins', kind: 'expense', name: 'Health insurance', amount: 132, day: 1, category: 'Insurance' }]);
  const history = [{ date: '2026-12-02', at: '2026-12-02T09:00:00Z', planned: true, plannedTotal: 5000, actualTotal: 5120 }, { date: '2026-11-10', at: '2026-11-10T09:00:00Z', planned: true, plannedTotal: 1, actualTotal: 2 }];
  const st = ST({ history }), c = E.compute(st, items);
  const txns = [tx('2026-10-01', 'Health insurance 1', -139.5), tx('2026-11-01', 'Health insurance 2', -139.5), tx('2026-12-01', 'Health insurance 3', -139.5)];
  const r = E.monthReview(c, NOV - c.S, { txns, items, history: st.history });
  assert.strictEqual(r.debtDown, 300);
  assert.strictEqual(Math.round(r.netChange), Math.round(c.netWorth[NOV - c.S] - c.netWorth[OCT - c.S]));
  assert.strictEqual(r.plan.debtPay, 300);
  assert.deepStrictEqual(r.checkin, { date: '2026-12-02', actual: 5120, planned: 5000 });   // the one on 10 Nov is mid-month
  assert.deepStrictEqual(r.prices.map(p => [p.id, p.from, p.to]), [['ins', 132, 139.5]]);
  // a month before the change: nothing yet (the bank is read as it was then)
  assert.deepStrictEqual(E.monthReview(c, SEP - c.S, { txns, items }).prices, []);
});

test('reviewMonth: a month before the plan start (after a check-in) uses the plan’s items; balances unknown', () => {
  const history = [{ date: '2026-12-03', at: '2026-12-03T09:00:00Z', planned: true, plannedTotal: 7000, actualTotal: 6900 }];
  const items = ITEMS.concat([{ id: 'ln', kind: 'loan', name: 'Car loan', mode: 'balance', balance: 5000, rate: 0, payment: 250, start: '2026-12' }]);
  const st = ST({ startMonth: '2026-12', startDay: 3, history });
  const r = E.reviewMonth(st, items, NOV, { txns: NOV_TX.concat(OCT_TX), rules: RULES });
  assert.strictEqual(r.known, false);
  assert.strictEqual(r.plan.end, null);
  assert.strictEqual(r.mi, NOV);
  assert.strictEqual(r.plan.inn, 3000);
  // the loan's first payment was moved to December by the check-in: it was running in November too
  assert.strictEqual(r.plan.debtPay, 250);
  assert.strictEqual(r.bank.planOut, 1750 + 250);
  assert.ok(r.prev);
  assert.deepStrictEqual(r.checkin, { date: '2026-12-03', actual: 6900, planned: 7000 });
  // the month after is in the plan itself: its balance is known
  assert.strictEqual(r.next.mi, DEC);
  assert.ok(r.next.end != null);
  // without a check-in at the start, a loan that starts then is a new one
  const fresh = E.reviewMonth(ST({ startMonth: '2026-12' }), items, NOV, {});
  assert.strictEqual(fresh.plan.debtPay, 0);
  // a month inside the plan uses the plan itself
  const inPlan = E.reviewMonth(ST(), ITEMS, NOV, {});
  assert.strictEqual(inPlan.known, true);
  assert.strictEqual(inPlan.plan.end, E.compute(ST(), ITEMS).total[NOV - SEP]);
});

test('reviewRange: from the first month the plan, a check-in, the bank or the history knows, to the last month that ended', () => {
  assert.deepStrictEqual(E.reviewRange(ST(), { nowMi: DEC }), { first: SEP, last: NOV });
  // a plan made this month: nothing to look back at yet
  assert.strictEqual(E.reviewRange(ST({ startMonth: '2026-12' }), { nowMi: DEC }), null);
  // a check-in on 3 Dec means the plan ran in November
  assert.deepStrictEqual(E.reviewRange(ST({ startMonth: '2026-12', history: [{ date: '2026-12-03' }] }), { nowMi: DEC }), { first: NOV, last: NOV });
  // bank transactions and the change history count too
  assert.deepStrictEqual(E.reviewRange(ST({ startMonth: '2026-12' }), { nowMi: DEC, txns: OCT_TX }), { first: OCT, last: NOV });
  assert.deepStrictEqual(E.reviewRange(ST({ startMonth: '2026-12' }), { nowMi: DEC, firstAt: '2026-09-20T10:00:00.000Z' }), { first: SEP, last: NOV });
  // at most two years back
  assert.deepStrictEqual(E.reviewRange(ST({ startMonth: '2020-01' }), { nowMi: DEC }), { first: DEC - 24, last: NOV });
});
