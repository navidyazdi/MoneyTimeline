// Fixed, flexible and non-monthly spending (engine.js: itemSpendType, spendTypeGuesses, spendTypeOf, spendSplit, flowTree 'spend')
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const E = require('../../src/engine.js');

const DEC = 2026 * 12 + 11;
const ST = o => E.normSettings(Object.assign({ startMonth: '2026-09', startDay: 1, horizon: 24, openingCurrent: 2000, openingSavings: 1000 }, o), new Date(2026, 11, 17));
const ITEMS = [
  { id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24 },
  { id: 'rent', kind: 'expense', name: 'Rent', amount: 1200, day: 1, category: 'Housing' },
  { id: 'gro', kind: 'expense', name: 'Groceries', amount: 400, category: 'Groceries' },   // spread over the month
  { id: 'clo', kind: 'expense', name: 'Clothes', amount: 50, category: 'Clothes', pot: true },   // a budget pot
  { id: 'sofa', kind: 'once', dir: 'out', name: 'New sofa', amount: 900, month: '2026-12', day: 12, category: 'Furniture & home' },
  { id: 'cins', kind: 'expense', name: 'Car insurance', amount: 600, every: 12, start: '2026-12', day: 20, category: 'Car & transport' },
  { id: 'car', kind: 'loan', name: 'Car loan', balance: 5000, payment: 200, rate: 0, start: '2026-09', day: 5 },
];
const RULES = [{ field: 'name', word: 'albert', cat: 'Groceries' }, { field: 'name', word: 'landlord', cat: 'Housing' }, { field: 'name', word: 'zara', cat: 'Clothes' }, { field: 'name', word: 'car bank', cat: 'Loans & debts' }];
const tx = (date, name, amount, cat) => ({ id: date + name + amount, date, name, amount, cat: cat || '' });
const DEC_TX = [
  tx('2026-12-01', 'Landlord BV', -1200), tx('2026-12-03', 'Albert Heijn', -150), tx('2026-12-10', 'Albert Heijn', -100),
  tx('2026-12-11', 'Albert Heijn refund', 20), tx('2026-12-05', 'Zara', -180), tx('2026-12-15', 'Some shop', -35), tx('2026-12-14', 'Employer', 3000),
];
const typeOf = (r, t) => r.types.find(x => x.type === t);

test('itemSpendType: the type of one item', () => {
  const t = it => (E.itemSpendType(it) || {}).type;
  assert.strictEqual(t({ kind: 'expense', amount: 10, day: 3, category: 'Gym' }), 'fixed');                 // a day every month
  assert.strictEqual(t({ kind: 'expense', amount: 10, spread: true, category: 'Housing' }), 'flexible');     // spread over the month
  assert.strictEqual(t({ kind: 'expense', amount: 10, spread: false, category: 'Groceries' }), 'fixed');
  assert.strictEqual(t({ kind: 'expense', amount: 10, pot: true, category: 'Housing' }), 'flexible');        // a budget pot
  assert.strictEqual(t({ kind: 'expense', amount: 10, every: 3, day: 1 }), 'nonmonthly');
  assert.strictEqual(t({ kind: 'expense', amount: 10, payMonths: [2, 3, 4], day: 1 }), 'nonmonthly');
  // a monthly cost without a day: its category's name decides
  assert.strictEqual(t({ kind: 'expense', amount: 10, category: 'Subscriptions' }), 'fixed');
  assert.strictEqual(t({ kind: 'expense', amount: 10, category: 'Groceries' }), 'flexible');
  assert.strictEqual(t({ kind: 'once', dir: 'out', amount: 10 }), 'flexible');
  assert.strictEqual(t({ kind: 'event', cost: 80, type: 'birthday' }), 'flexible');
  assert.strictEqual(E.itemSpendType({ kind: 'event', cost: 80, type: 'birthday' }).cat, 'Birthday');
  assert.strictEqual(E.itemSpendType({ kind: 'once', dir: 'in', amount: 10 }), null);
  assert.strictEqual(E.itemSpendType({ kind: 'income', amount: 10 }), null);
  assert.strictEqual(E.itemSpendType({ kind: 'expense', amount: 10, active: false }), null);   // not in the plan
  // what it costs in a year
  assert.strictEqual(E.itemSpendType({ kind: 'expense', amount: 100, every: 3 }).w, 400);
  assert.strictEqual(E.itemSpendType({ kind: 'expense', amount: 50, payMonths: [1, 2] }).w, 100);
  assert.strictEqual(E.itemSpendType({ kind: 'expense', amount: 50 }).w, 600);
});

test('spendTypeGuesses: the type with the most money in a year wins', () => {
  const g = E.spendTypeGuesses([
    { kind: 'expense', amount: 120, day: 1, category: 'Insurance' },               // 1440 a year, fixed
    { kind: 'expense', amount: 600, every: 12, day: 1, category: 'Insurance' },    // 600 a year, non-monthly
    { kind: 'expense', amount: 300, every: 12, day: 1, category: 'Car' },
    { kind: 'expense', amount: 20, day: 1, category: 'Car' },                       // 240 a year, fixed: less than 300
    { kind: 'expense', amount: 100, spread: true, category: 'Phone' },             // spread: flexible, whatever the name
    { kind: 'expense', amount: 0, day: 1, category: 'Empty' },                     // nothing to weigh
  ]);
  assert.strictEqual(g.get('Insurance'), 'fixed');
  assert.strictEqual(g.get('Car'), 'nonmonthly');
  assert.strictEqual(g.get('Phone'), 'flexible');
  assert.strictEqual(g.has('Empty'), false);
});

test('spendTypeOf: your choice, then the items, then the name; Loans & debts are always fixed', () => {
  const g = new Map([['Groceries', 'flexible'], ['Car', 'nonmonthly']]);
  const cats = E.normCategories({ types: { Car: 'fixed', Gifts: 'nonmonthly', 'Loans & debts': 'flexible' } });
  assert.strictEqual(E.spendTypeOf('Car', cats, g), 'fixed');
  assert.strictEqual(E.spendTypeOf('Groceries', cats, g), 'flexible');
  assert.strictEqual(E.spendTypeOf('Gifts', cats, g), 'nonmonthly');
  assert.strictEqual(E.spendTypeOf('Loans & debts', cats, g), 'fixed');
  // no items: the name
  assert.strictEqual(E.spendTypeOf('Insurance', cats, g), 'fixed');
  assert.strictEqual(E.spendTypeOf('Huur', cats, g), 'fixed');
  assert.strictEqual(E.spendTypeOf('Going out', cats, g), 'flexible');
  const f = E.spendTyper(ITEMS, cats);
  assert.deepStrictEqual(['Housing', 'Groceries', 'Clothes', 'Furniture & home', 'Car & transport', 'Car'].map(f), ['fixed', 'flexible', 'flexible', 'flexible', 'nonmonthly', 'fixed']);
});

test('normCategories keeps only real types; old plans without types load; rename moves the type', () => {
  assert.deepStrictEqual(E.normCategories({}).types, {});
  assert.deepStrictEqual(E.normCategories({ hidden: ['Other'] }).types, {});
  assert.deepStrictEqual(E.normCategories({ types: { ' Rent ': 'fixed', Food: 'weekly', '': 'fixed', X: 3 } }).types, { Rent: 'fixed' });
  assert.deepStrictEqual(E.normCategories({ types: 'fixed' }).types, {});
  assert.deepStrictEqual(E.normSettings({ categories: { types: { Gifts: 'nonmonthly' } } }).categories.types, { Gifts: 'nonmonthly' });
  assert.deepStrictEqual(E.renameInCategories({ types: { Food: 'flexible' } }, 'Food', 'Eating').types, { Eating: 'flexible' });
  // merging: the type of the category you merge into wins
  assert.deepStrictEqual(E.renameInCategories({ types: { Food: 'flexible', Eating: 'fixed' } }, 'Food', 'Eating').types, { Eating: 'fixed' });
});

test('spendSplit this month: planned and spent per type, flexible left and per day', () => {
  const c = E.compute(ST(), ITEMS), cats = E.normCategories({});
  const r = E.spendSplit(c, DEC - c.S, DEC_TX, RULES, { today: '2026-12-17', typeOf: E.spendTyper(ITEMS, cats) });
  assert.deepStrictEqual([r.when, r.covered, r.final, r.daysLeft], ['now', true, false, 15]);
  const fx = typeOf(r, 'fixed'), fl = typeOf(r, 'flexible'), nm = typeOf(r, 'nonmonthly');
  // fixed: rent and the car loan's payment (a bill: in the plan, not in the bank yet)
  assert.deepStrictEqual([fx.planned, fx.spent, fx.left], [1400, 1200, 200]);
  assert.deepStrictEqual(fx.cats.sort(), ['Housing', 'Loans & debts']);
  // flexible: groceries (spread), the clothes pot with what it kept since September, the sofa (one-time)
  assert.deepStrictEqual([fl.planned, fl.spent, fl.left], [400 + 200 + 900, 230 + 180, 1500 - 410]);
  assert.strictEqual(fl.perDay, Math.round(1090 / 15 * 100) / 100);
  assert.strictEqual(r.flex, fl);
  assert.deepStrictEqual([nm.planned, nm.spent, nm.cats], [600, 0, ['Car & transport']]);
  // spending without a category isn't put in a type
  assert.strictEqual(r.unsorted, 35);
  assert.deepStrictEqual(r.total, { planned: 3500, spent: 1610 });
  assert.strictEqual(r.empty, false);
});

test('spendSplit: your type for a category moves it; loan payments in the bank count as fixed', () => {
  const c = E.compute(ST(), ITEMS), cats = E.normCategories({ types: { 'Furniture & home': 'nonmonthly' } });
  const r = E.spendSplit(c, DEC - c.S, DEC_TX.concat([tx('2026-12-05', 'Car bank', -200)]), RULES, { today: '2026-12-17', typeOf: E.spendTyper(ITEMS, cats) });
  assert.deepStrictEqual([typeOf(r, 'flexible').planned, typeOf(r, 'nonmonthly').planned], [600, 1500]);
  assert.deepStrictEqual([typeOf(r, 'fixed').spent, typeOf(r, 'fixed').left], [1400, 0]);
});

test('spendSplit without the bank, in a month to come and a month that ended', () => {
  const c = E.compute(ST(), ITEMS), f = E.spendTyper(ITEMS, E.normCategories({}));
  const plan = E.spendSplit(c, DEC - c.S, [], RULES, { today: '2026-12-17', typeOf: f });
  assert.deepStrictEqual([plan.covered, plan.hasBank, typeOf(plan, 'fixed').spent, plan.flex.perDay], [false, false, 0, null]);
  assert.strictEqual(typeOf(plan, 'fixed').planned, 1400);
  const next = E.spendSplit(c, DEC + 1 - c.S, DEC_TX, RULES, { today: '2026-12-17', typeOf: f });
  assert.deepStrictEqual([next.when, next.covered, typeOf(next, 'nonmonthly').planned, next.flex.perDay], ['future', false, 0, null]);
  const done = E.spendSplit(c, DEC - c.S, DEC_TX.concat([tx('2027-01-02', 'Albert Heijn', -10)]), RULES, { today: '2027-01-05', typeOf: f });
  assert.deepStrictEqual([done.when, done.final, done.flex.perDay], ['past', true, null]);
  // no spending at all
  const none = E.spendSplit(E.compute(ST(), [ITEMS[0]]), 3, [], RULES, { today: '2026-12-17' });
  assert.strictEqual(none.empty, true);
});

test('flowTree by fixed and flexible: the three types with their categories in them', () => {
  const c = E.compute(ST(), ITEMS), f = E.flowBetween(c, '2026-12-01', '2026-12-31');
  const t = E.flowTree(f, 'spend', { typeOf: E.spendTyper(ITEMS, E.normCategories({})) });
  const groups = t.nodes.filter(n => n.type === 'group');
  assert.deepStrictEqual(groups.map(g => [g.label, Math.round(g.value)]), [['Flexible', 1300], ['Fixed', 1400], ['Non-monthly', 600]].sort((a, b) => b[1] - a[1]));
  groups.forEach(g => assert.strictEqual(g.category, null));
  const kids = id => t.nodes.filter(n => n.parent === id).map(n => [n.label, n.category]);
  const fixed = groups.find(g => g.label === 'Fixed');
  assert.deepStrictEqual(kids(fixed.id).sort(), [['Housing', 'Housing'], ['Loans & debts', 'Loans & debts']]);
  // the other views stay as they were
  assert.ok(E.flowTree(f, 'category').nodes.some(n => n.type === 'group' && n.label === 'Housing'));
  assert.ok(E.flowTree(f, 'type').nodes.some(n => n.type === 'group' && n.label === 'Regular costs'));
});
