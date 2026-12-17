// Bank transactions (0.38): notes, tags, splits over categories, To review, merchants and making a rule from them
// (engine.js: normTxn, txnParts, splitProblem, bankTotals, tagTotals, ruleTags, merchants, ruleForPayee, reviewChoices;
// query.js: bankRows).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../../src/engine.js');
const Q = require('../../src/query.js');

const near = (a, b) => assert.ok(Math.abs(a - b) < 0.005, `${a} is not ${b}`);
// a supermarket receipt: 75 out, 15 of it household things
const SHOP = { id: 's1', date: '2026-11-06', amount: -75, name: 'Albert Heijn 1234', desc: '', cat: 'Groceries', splits: [{ amount: -15, cat: 'Furniture & home' }] };

test('normTxn: a transaction from before 0.38 comes back as it was, the same object', () => {
  const old = { id: 'a', date: '2026-11-01', amount: -10, name: 'Cafe', desc: '', cat: 'Going out', manual: true };
  assert.equal(E.normTxn(old), old);
  assert.equal(E.needsReview(old), false, 'no reviewed field: it counts as reviewed');
  assert.equal(E.needsReview({ reviewed: true }), false);
  assert.equal(E.needsReview({ reviewed: false }), true);
});

test('normTxn: note, tags, splits and reviewed are checked', () => {
  const t = E.normTxn({ id: 'b', date: '2026-11-02', amount: -80, note: '  dinner with Sam  ', tags: ['Vacation', ' vacation ', 'work, expense', '', 7, '#rome'], splits: [{ amount: 20, cat: 'Gifts', note: ' flowers ' }, { amount: 0, cat: 'X' }, { amount: 5 }, null, { amount: '12.345', cat: 'Travel' }], reviewed: 'yes' });
  assert.equal(t.note, 'dinner with Sam');
  assert.deepEqual(t.tags, ['vacation', 'work expense', '7', 'rome']);
  assert.deepEqual(t.splits, [{ amount: -20, cat: 'Gifts', note: 'flowers' }, { amount: -12.35, cat: 'Travel' }], 'the sign of the transaction, cents, only parts with an amount and a category');
  assert.ok(!('reviewed' in t), 'only true or false is kept');
  const empty = E.normTxn({ id: 'c', date: '2026-11-02', amount: 5, note: ' ', tags: [], splits: [], reviewed: false });
  assert.deepEqual(empty, { id: 'c', date: '2026-11-02', amount: 5, reviewed: false });
  assert.equal(E.normTags(Array.from({ length: 15 }, (_, k) => 't' + k)).length, E.MAX_TAGS);
  assert.equal(E.normTag('x'.repeat(50)).length, 30);
});

test('txnParts: the rest stays in the main category, the parts in theirs; together they are the amount', () => {
  assert.deepEqual(E.txnParts(SHOP).map(p => [p.cat, p.amount]), [['Groceries', -60], ['Furniture & home', -15]]);
  assert.deepEqual(E.txnParts(SHOP, 'Other').map(p => p.cat), ['Other', 'Furniture & home'], 'another main category');
  assert.deepEqual(E.txnParts({ amount: -40, cat: 'Gifts' }), [{ amount: -40, cat: 'Gifts', main: true }]);
  // split in full: nothing left for the main category
  assert.deepEqual(E.txnParts({ amount: -30, cat: 'A', splits: [{ amount: 10, cat: 'B' }, { amount: 20, cat: 'C' }] }).map(p => p.cat), ['B', 'C']);
  // parts that are more than the amount (an amount changed afterwards): still adding up to the amount
  const over = E.txnParts({ amount: -10, cat: 'A', splits: [{ amount: -15, cat: 'B' }] });
  near(over.reduce((a, p) => a + p.amount, 0), -10);
});

test('splitProblem: every part needs an amount and a category, and they can’t be more than the amount', () => {
  assert.equal(E.splitProblem(-75, [{ amount: 15, cat: 'Furniture & home' }]), '');
  assert.equal(E.splitProblem(-75, [{ amount: 75, cat: 'A' }]), '', 'exactly the amount is fine');
  assert.equal(E.splitProblem(-75, [{ amount: 0, cat: 'A' }]), 'amount');
  assert.equal(E.splitProblem(-75, [{ amount: 5, cat: ' ' }]), 'category');
  assert.equal(E.splitProblem(-75, [{ amount: 50, cat: 'A' }, { amount: 30, cat: 'B' }]), 'too-much');
  assert.equal(E.splitProblem(20, [{ amount: 5, cat: 'A' }]), '', 'money in too');
});

test('bankTotals (Bank page, Month in review): a split counts in each part’s category; transfers and income apart', () => {
  const list = [SHOP,
    { id: 's2', date: '2026-11-08', amount: -100, name: 'Card', cat: 'Travel', splits: [{ amount: -40, cat: 'Ignore (transfer)' }] },
    { id: 's3', date: '2026-11-09', amount: -50, name: 'Shop', cat: '', splits: [{ amount: -20, cat: 'Gifts' }] },
    { id: 's4', date: '2026-11-24', amount: 3000, name: 'Employer', cat: 'Income' },
    { id: 's5', date: '2026-11-25', amount: -9, name: 'Store', cat: 'Groceries', splits: [{ amount: -9, cat: 'Gifts' }] }];
  const b = E.bankTotals(list, []);
  assert.deepEqual(Object.fromEntries(b.byCat), { Groceries: 60, 'Furniture & home': 15, Travel: 60, 'Not categorized': 30, Gifts: 29 });
  near(b.out, 194);
  near(b.inn, 3000);
  assert.equal(b.uncategorized, 1, 'the one with a part without a category');
});

test('monthReview: spending per category counts the parts of a split', () => {
  const st = E.normSettings({ startMonth: '2026-10', horizon: 12, openingCurrent: 1000 }, new Date(2026, 11, 17));
  const items = [{ id: 'g', kind: 'expense', name: 'Groceries', amount: 300, category: 'Groceries' }, { id: 'h', kind: 'expense', name: 'Home', amount: 50, category: 'Furniture & home' }];
  const c = E.compute(st, items);
  const r = E.monthReview(c, 1, { txns: [SHOP], rules: [], items });
  const by = Object.fromEntries(r.cats.map(x => [x.name, x.actual]));
  assert.equal(by.Groceries, 60);
  assert.equal(by['Furniture & home'], 15);
  near(r.bank.out, 75);
});

test('dashboards: the bank table has a row per part, so FACET category counts them; tags and notes can be asked for', () => {
  const bank = [Object.assign({}, SHOP, { category: 'Groceries', tags: ['weekly', 'home'], note: 'big shop' }), { date: '2026-11-10', amount: -20, category: 'Groceries', name: 'Jumbo', description: '' }];
  const rows = Q.bankRows(bank);
  assert.deepEqual(rows.map(r => [r.category, r.amount]), [['Groceries', -60], ['Furniture & home', -15], ['Groceries', -20]]);
  assert.equal(rows[0].tags, 'weekly, home');
  const ctx = { c: E.compute(E.normSettings({ startMonth: '2026-10', horizon: 12 }, new Date(2026, 11, 17)), []), nowMi: 2026 * 12 + 11, name: 'Main plan', bank, plan: () => null };
  const res = Q.run('SELECT sum(spent) FROM bank FACET category', ctx);
  assert.deepEqual(res.keys.map((k, n) => [k.v, res.rows[n][0]]), [['Groceries', 80], ['Furniture & home', 15]]);
  assert.equal(Q.run("SELECT count(*) FROM bank WHERE tags LIKE '%home%'", ctx).values[0], 2, 'both parts of the tagged transaction');
  assert.equal(Q.run("SELECT sum(spent) FROM bank WHERE note LIKE '%big%'", ctx).values[0], 75);
});

test('billsFor still matches a split payment by its whole amount', () => {
  const c = E.compute(E.normSettings({ startMonth: '2026-12', horizon: 12 }, new Date(2026, 11, 1)), [{ id: 'ins', kind: 'expense', name: 'Health insurance', amount: 132, day: 5, category: 'Insurance' }]);
  const t = { id: 'x', date: '2026-12-05', amount: -132, name: 'Health insurance', cat: 'Insurance', splits: [{ amount: -32, cat: 'Health' }] };
  const r = E.billsFor(c, [t], 0, { today: '2026-12-10' });
  const b = r.bills.find(x => x.id === 'ins' || (x.item && x.item.id === 'ins') || x.name === 'Health insurance');
  assert.ok(b && b.txn, 'paid');
  assert.equal(Math.abs(b.txn.amount), 132, 'the whole payment, not the part left in its own category');
});

test('tagTotals: per tag what was spent (refunds lower it, transfers left out), income apart, first and last day', () => {
  const list = [
    { id: '1', date: '2026-07-02', amount: -230, name: 'KLM', cat: 'Travel', tags: ['vacation'] },
    { id: '2', date: '2026-07-05', amount: -100, name: 'Hotel', cat: 'Travel', tags: ['vacation', 'rome'], splits: [{ amount: -40, cat: 'Ignore (transfer)' }] },
    { id: '3', date: '2026-07-20', amount: 30, name: 'Hotel', cat: 'Travel', tags: ['vacation'] },   // a refund
    { id: '4', date: '2026-08-01', amount: 120, name: 'Employer', cat: 'Income', tags: ['work expense'] },
    { id: '5', date: '2026-08-02', amount: -12, name: 'Train', cat: 'Car & transport' },
    { id: '6', date: 'bad', amount: -5, tags: ['vacation'] },
  ];
  const t = E.tagTotals(list, []);
  assert.deepEqual(t.map(x => [x.tag, x.count, x.spent, x.inn, x.first, x.last]), [
    ['vacation', 3, 260, 0, '2026-07-02', '2026-07-20'],
    ['rome', 1, 60, 0, '2026-07-05', '2026-07-05'],
    ['work expense', 1, 0, 120, '2026-08-01', '2026-08-01'],
  ]);
  assert.deepEqual(E.tagsUsed(list), ['vacation', 'rome', 'work expense']);
});

test('ruleTags: every matching rule with a tag adds it; the category still goes by the first rule', () => {
  const rules = [{ word: 'netflix', cat: 'Subscriptions', tag: 'fun' }, { word: 'net', cat: 'Other', tag: 'online' }, { word: 'x', cat: 'Y' }];
  const t = { amount: -13, name: 'Netflix.com' };
  assert.deepEqual(E.ruleTags(t, rules), ['fun', 'online']);
  assert.equal(E.categorize(t, rules), 'Subscriptions');
  assert.deepEqual(E.ruleTags({ amount: -1, name: 'Bakery' }, rules), []);
});

test('merchants: grouped by name without numbers, with times, total, average, last day and the usual category', () => {
  const list = [
    { id: '1', date: '2026-11-03', amount: -38, name: 'Albert Heijn 1234', cat: 'Groceries' },
    { id: '2', date: '2026-12-02', amount: -75, name: 'Albert Heijn 1234', cat: 'Groceries' },
    { id: '3', date: '2026-12-05', amount: -42.5, name: 'ALBERT HEIJN 5678', cat: '' },
    { id: '4', date: '2026-12-08', amount: 2900, name: 'Werkgever BV', cat: 'Income' },
    { id: '5', date: '2026-12-09', amount: -3, name: '', desc: '' },
  ];
  const m = E.merchants(list, []);
  assert.equal(m.length, 2, 'a transaction without a name or description has no merchant');
  assert.deepEqual([m[0].key, m[0].count, m[0].total, m[0].avg, m[0].last, m[0].cat, m[0].ids], ['albert heijn', 3, -155.5, -51.83, '2026-12-05', 'Groceries', ['1', '2', '3']]);
  assert.equal(m[0].name, 'Albert Heijn', 'the part of the name they share, as written by the bank that doesn’t use capitals only');
  assert.equal(E.merchants([{ id: 'a', date: '2026-12-01', amount: -1, name: 'JUMBO 12' }, { id: 'b', date: '2026-12-02', amount: -1, name: 'JUMBO 34' }], [])[0].name, 'JUMBO');
  assert.equal(m[1].name, 'Werkgever BV');
});

test('ruleForPayee: the start of the name they share, whole words, without a number at the end', () => {
  assert.deepEqual(E.ruleForPayee([{ name: 'Albert Heijn 1234' }, { name: 'ALBERT HEIJN 5678' }]), { word: 'albert heijn', field: 'name' });
  assert.deepEqual(E.ruleForPayee([{ name: 'Basic-Fit NL' }, { name: 'Basic-Fit NL' }]), { word: 'basic-fit nl', field: 'name' });
  assert.equal(E.ruleForPayee([{ name: 'Jumbo Utrecht 12' }, { name: 'Jumbo Utrechtseweg' }]).word, 'jumbo', 'not half a word');
  assert.deepEqual(E.ruleForPayee([{ name: '', desc: 'Huur november' }, { name: 'Huur', desc: '' }]), { word: 'huur', field: 'any' });
  // every rule it makes really catches them
  const ts = [{ name: 'PAYPAL *SPOTIFY 3341', amount: -10 }, { name: 'PAYPAL *SPOTIFY 9912', amount: -10 }];
  const r = Object.assign(E.ruleForPayee(ts), { cat: 'Subscriptions' });
  assert.ok(ts.every(t => E.ruleMatches(r, t)), JSON.stringify(r));
});

test('reviewChoices: the rule’s guess, what this payee had before, your recent ones, then the ones used most', () => {
  const txns = [
    { id: '1', amount: -40, name: 'Albert Heijn 1', cat: 'Groceries' },
    { id: '2', amount: -10, name: 'Albert Heijn 2', cat: 'Going out' },
    { id: '3', amount: -10, name: 'Albert Heijn 3', cat: 'Going out' },
    { id: '4', amount: -10, name: 'Albert Heijn 4', cat: 'Health', reviewed: false },   // not looked at yet: no help
    { id: '5', amount: -5, name: 'Cafe', cat: 'Travel' },
    { id: '6', amount: 100, name: 'Employer', cat: 'Income' },
  ];
  assert.deepEqual(E.reviewChoices({ id: 'n', amount: -12, name: 'Albert Heijn 9', cat: 'Gifts' }, txns, ['Housing'], 3), ['Gifts', 'Going out', 'Groceries']);
  assert.deepEqual(E.reviewChoices({ id: 'n', amount: -12, name: 'New shop', cat: '' }, txns, ['Housing', 'Income'], 3), ['Housing', 'Going out', 'Groceries'], 'no Income for money out');
  assert.deepEqual(E.reviewChoices({ id: 'n', amount: 50, name: 'Someone', cat: '' }, txns, [], 2), ['Income']);
  assert.ok(!E.reviewChoices({ id: 'n', amount: -1, name: 'X', cat: '' }, [], ['Ignore (transfer)'], 3).includes('Ignore (transfer)'));
});

test('i18n: the bank texts with a value are translated whole, and “At the end of november 2026” too', () => {
  const I = require('../../src/i18n.js'), nl = require('../../src/lang-nl.js');
  I.add('nl', nl);
  I.use('nl');
  assert.equal(I.t('€60 stays in Groceries'), '€60 blijft in Boodschappen');
  assert.equal(I.t('3 to review'), '3 te bekijken');
  assert.equal(I.t('At the end of november 2026'), 'Aan het eind van november 2026', 'was “At the end van november 2026”');
  I.use('en');
});
