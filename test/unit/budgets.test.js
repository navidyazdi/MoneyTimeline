// Budgets: what you spent per category during a month, against your plan (engine.js: budgetStatus, txnSpend)
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const E = require('../../src/engine.js');

const DEC = 2026 * 12 + 11, NOV = DEC - 1, JAN = DEC + 1;
const ST = o => E.normSettings(Object.assign({ startMonth: '2026-09', startDay: 1, horizon: 24, openingCurrent: 2000, openingSavings: 1000 }, o), new Date(2026, 11, 17));
const ITEMS = [
  { id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24 },
  { id: 'rent', kind: 'expense', name: 'Rent', amount: 1200, day: 1, category: 'Housing' },
  { id: 'gro', kind: 'expense', name: 'Groceries', amount: 400, category: 'Groceries' },   // spread over the month
  { id: 'clo', kind: 'expense', name: 'Clothes', amount: 50, category: 'Clothes', pot: true },   // a budget pot
  { id: 'sofa', kind: 'once', dir: 'out', name: 'New sofa', amount: 900, month: '2026-12', day: 12, category: 'Furniture & home' },
  { id: 'car', kind: 'loan', name: 'Car loan', amount: 5000, payment: 200, rate: 0, start: '2026-09', day: 5 },
];
const RULES = [{ field: 'name', word: 'albert', cat: 'Groceries' }, { field: 'name', word: 'landlord', cat: 'Housing' }, { field: 'name', word: 'zara', cat: 'Clothes' }, { field: 'name', word: 'own savings', cat: 'Ignore (transfer)' }];
const tx = (date, name, amount, cat) => ({ id: date + name + amount, date, name, amount, cat: cat || '' });
const DEC_TX = [
  tx('2026-12-01', 'Landlord BV', -1200), tx('2026-12-03', 'Albert Heijn', -150), tx('2026-12-10', 'Albert Heijn', -100),
  tx('2026-12-11', 'Albert Heijn refund', 20),   // a refund lowers what you spent
  tx('2026-12-05', 'Zara', -180), tx('2026-12-15', 'Some shop', -35), tx('2026-12-14', 'Employer', 3000), tx('2026-12-14', 'To own savings', -300),
];
const NOV_TX = [tx('2026-11-01', 'Landlord BV', -1200), tx('2026-11-08', 'Albert Heijn', -260), tx('2026-11-21', 'Albert Heijn', -120)];
const row = (r, name) => r.rows.find(x => x.name === name);

test('txnSpend: money out per category; refunds lower it; income and transfers are no spending', () => {
  assert.deepStrictEqual(E.txnSpend(tx('2026-12-03', 'Albert Heijn', -150), RULES), [{ cat: 'Groceries', amount: 150 }]);
  assert.deepStrictEqual(E.txnSpend(tx('2026-12-11', 'Albert Heijn refund', 20), RULES), [{ cat: 'Groceries', amount: -20 }]);
  assert.deepStrictEqual(E.txnSpend(tx('2026-12-14', 'Employer', 3000), RULES), []);
  assert.deepStrictEqual(E.txnSpend(tx('2026-12-14', 'To own savings', -300), RULES), []);
  assert.deepStrictEqual(E.txnSpend(tx('2026-12-15', 'Some shop', -35), RULES), [{ cat: 'Not categorized', amount: 35 }]);
  assert.deepStrictEqual(E.txnSpend(tx('2026-12-15', 'Some shop', -35, 'Gifts'), RULES), [{ cat: 'Gifts', amount: 35 }]);   // a category you picked
});

test('budgetStatus this month: planned per category, spent from the bank, what is left and the pace', () => {
  const c = E.compute(ST(), ITEMS);
  const r = E.budgetStatus(c, DEC - c.S, DEC_TX, RULES, { today: '2026-12-17' });
  assert.deepStrictEqual([r.when, r.covered, r.final, r.asOf, r.daysLeft, r.hasBank], ['now', true, false, '2026-12-15', 15, true]);
  // loans are bills, not a budget; categories by size
  assert.deepStrictEqual(r.rows.map(x => x.name), ['Housing', 'Furniture & home', 'Groceries', 'Clothes']);
  const g = row(r, 'Groceries');
  assert.deepStrictEqual([g.source, g.planned, g.available, g.spent, g.left], ['plan', 400, 400, 230, 170]);
  assert.strictEqual(g.expected, Math.round(400 * 15 / 31 * 100) / 100);   // spread: 15 of 31 days, up to the bank's last day
  assert.strictEqual(g.pace, 'ontrack');
  assert.strictEqual(g.txns.length, 3);
  assert.strictEqual(g.txns[0].date, '2026-12-11');   // newest first
  // a cost with a day counts from that day: rent on the 1st is all expected, the sofa on the 12th too
  assert.deepStrictEqual([row(r, 'Housing').expected, row(r, 'Housing').pace], [1200, 'ontrack']);
  const sofa = row(r, 'Furniture & home');
  assert.deepStrictEqual([sofa.expected, sofa.spent, sofa.left, sofa.pace], [900, 0, 900, 'ontrack']);
  assert.deepStrictEqual(sofa.items.map(x => [x.id, x.amount, x.day, x.once]), [['sofa', 900, 12, true]]);
  // spending without a budget, and the totals
  assert.deepStrictEqual(r.others.map(x => [x.name, x.spent]), [['Not categorized', 35]]);
  assert.deepStrictEqual(r.total, { available: 1200 + 900 + 400 + 200, spent: 1200 + 230 + 180, left: 2700 - 1610, over: 0 });
});

test('budgetStatus pace: a bit ahead, then over (red only when over)', () => {
  const c = E.compute(ST(), ITEMS), i = DEC - c.S, today = '2026-12-17';
  const ahead = E.budgetStatus(c, i, DEC_TX.concat([tx('2026-12-12', 'Albert Heijn', -60)]), RULES, { today });
  assert.deepStrictEqual([row(ahead, 'Groceries').spent, row(ahead, 'Groceries').pace], [290, 'ahead']);   // 193.55 expected + 40
  const over = E.budgetStatus(c, i, DEC_TX.concat([tx('2026-12-12', 'Albert Heijn', -200)]), RULES, { today });
  assert.deepStrictEqual([row(over, 'Groceries').left, row(over, 'Groceries').pace, over.total.over], [-30, 'over', 1]);
  // the bank only up to the 3rd: the pace is measured on the 3rd, not today
  const early = E.budgetStatus(c, i, [tx('2026-12-03', 'Albert Heijn', -90)], RULES, { today });
  assert.deepStrictEqual([early.asOf, row(early, 'Groceries').expected, row(early, 'Groceries').pace], ['2026-12-03', Math.round(400 * 3 / 31 * 100) / 100, 'ahead']);
});

test('budgetStatus: a budget pot keeps what is left; its balance at the start of the month adds to what you can spend', () => {
  const c = E.compute(ST({ pots: { clo: 30 } }), ITEMS);
  const r = E.budgetStatus(c, DEC - c.S, DEC_TX, RULES, { today: '2026-12-17' });
  const k = row(r, 'Clothes');
  // 30 at the start, 50 in September, October and November: 180 carried over, plus 50 this month
  assert.deepStrictEqual([k.planned, k.carry, k.available, k.spent, k.left], [50, 180, 230, 180, 50]);
  assert.strictEqual(k.expected, Math.round((180 + 50 * 15 / 31) * 100) / 100);   // the carry is there from the 1st
  assert.strictEqual(k.pace, 'ontrack');
  assert.deepStrictEqual(k.items.map(x => [x.id, x.pot, x.carry]), [['clo', true, 180]]);
  // in the plan's first month the pot's opening balance is the carry
  const first = E.budgetStatus(c, 0, [], RULES, { today: '2026-12-17' });
  assert.strictEqual(row(first, 'Clothes').carry, 30);
  // a month before the plan (balances unknown): nothing carried over
  assert.strictEqual(row(E.budgetStatus(c, DEC - c.S, DEC_TX, RULES, { today: '2026-12-17', known: false }), 'Clothes').carry, 0);
});

test('budgetStatus for a month that ended is final; one the bank only partly covers is not', () => {
  const c = E.compute(ST(), ITEMS), i = NOV - c.S;
  const r = E.budgetStatus(c, i, NOV_TX.concat(DEC_TX), RULES, { today: '2026-12-17' });
  assert.deepStrictEqual([r.when, r.final, r.asOf, r.daysLeft], ['past', true, '2026-11-30', 0]);
  const g = row(r, 'Groceries');
  assert.deepStrictEqual([g.spent, g.left, g.expected, g.pace], [380, 20, null, 'done']);
  const over = E.budgetStatus(c, i, NOV_TX.concat([tx('2026-11-28', 'Albert Heijn', -40)], DEC_TX), RULES, { today: '2026-12-17' });
  assert.deepStrictEqual([row(over, 'Groceries').left, row(over, 'Groceries').pace], [-20, 'over']);
  // the statement stops on 21 November: not final, measured on the 21st
  const part = E.budgetStatus(c, i, NOV_TX, RULES, { today: '2026-12-17' });
  assert.deepStrictEqual([part.final, part.asOf, row(part, 'Groceries').expected, row(part, 'Groceries').pace], [false, '2026-11-21', 280, 'ahead']);   // 380 by the 21st
});

test('budgetStatus without bank data, for a month to come, and with your own category budgets', () => {
  const c = E.compute(ST(), ITEMS);
  const none = E.budgetStatus(c, DEC - c.S, [], RULES, { today: '2026-12-17' });
  assert.deepStrictEqual([none.hasBank, none.covered, none.asOf, none.bankTo], [false, false, '', '']);
  assert.deepStrictEqual(none.rows.map(x => [x.name, x.spent, x.pace, x.expected]), [['Housing', 0, 'nobank', null], ['Furniture & home', 0, 'nobank', null], ['Groceries', 0, 'nobank', null], ['Clothes', 0, 'nobank', null]]);
  assert.deepStrictEqual(none.others, []);
  // the bank stops before this month: there is bank data, but none for this month yet
  const old = E.budgetStatus(c, DEC - c.S, NOV_TX, RULES, { today: '2026-12-17' });
  assert.deepStrictEqual([old.hasBank, old.covered, row(old, 'Groceries').pace], [true, false, 'nobank']);
  // January: still to come
  const jan = E.budgetStatus(c, JAN - c.S, DEC_TX, RULES, { today: '2026-12-17' });
  assert.deepStrictEqual([jan.when, jan.daysLeft, row(jan, 'Groceries').pace, row(jan, 'Groceries').spent], ['future', 31, 'future', 0]);
  assert.strictEqual(row(jan, 'Furniture & home'), undefined);   // the sofa is a December thing
  // a budget you set wins over the plan, also for a category the plan doesn't have
  const own = E.budgetStatus(c, DEC - c.S, DEC_TX, RULES, { today: '2026-12-17', budgets: { Groceries: 500, Gifts: 100 } });
  const g = row(own, 'Groceries');
  assert.deepStrictEqual([g.source, g.budget, g.planned, g.available, g.left], ['budget', 500, 400, 500, 270]);
  assert.strictEqual(g.expected, Math.round(500 * 15 / 31 * 100) / 100);
  assert.deepStrictEqual([row(own, 'Gifts').available, row(own, 'Gifts').items], [100, []]);
});

test('budgetStatus in a first month that starts mid-month: the whole month counts', () => {
  const c = E.compute(ST({ startMonth: '2026-12', startDay: 10 }), ITEMS);
  const r = E.budgetStatus(c, 0, DEC_TX, RULES, { today: '2026-12-17' });
  assert.deepStrictEqual([row(r, 'Groceries').planned, row(r, 'Housing').planned, row(r, 'Groceries').spent], [400, 1200, 230]);
});

test('budgets count each part of a split transaction in its own category (0.39: splits met budgets)', () => {
  const parts = E.txnSpend({ date: '2026-12-03', name: 'Supermarket', amount: -75, cat: 'Groceries', splits: [{ amount: 15, cat: 'Furniture & home' }] }, []);
  assert.deepEqual(parts.map(p => [p.cat, p.amount]), [['Groceries', 60], ['Furniture & home', 15]]);
  // a part in Ignore (transfer) isn't spending; the rest still is
  const t2 = E.txnSpend({ date: '2026-12-03', name: 'Card', amount: -100, cat: 'Going out', splits: [{ amount: 40, cat: 'Ignore (transfer)' }] }, []);
  assert.deepEqual(t2.map(p => [p.cat, p.amount]), [['Going out', 60]]);
});
