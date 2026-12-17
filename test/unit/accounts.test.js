// Several accounts (0.33): per-account balances, transfers between accounts, and plans without accounts unchanged.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../../src/engine.js');

const near = (a, b, msg) => assert.ok(Math.abs(a - b) <= 0.01, `${msg || ''} expected ${b}, got ${a}`);
const NOW = new Date(2026, 9, 20);
const plan = (s, items) => { const st = E.normSettings(s, NOW); return { st, c: E.compute(st, items) }; };

const BASE = { startMonth: '2026-10', startDay: 1, horizon: 24, openingCurrent: 3200, openingSavings: 8000 };
const ITEMS = [
  { id: 'sal', kind: 'income', name: 'Salary', amount: 4200, day: 24 },
  { id: 'rent', kind: 'expense', name: 'Rent', amount: 1450, day: 1, growth: 3, growthMonth: 7 },
  { id: 'groc', kind: 'expense', name: 'Groceries', amount: 650, spread: true },
  { id: 'sv', kind: 'saving', name: 'To savings', amount: 300, day: 25 },
  { id: 'car', kind: 'loan', name: 'Car loan', mode: 'balance', balance: 12000, rate: 5.9, payment: 350, day: 28 },
  { id: 'fr', kind: 'debt', name: 'Friend', amount: 1200, plan: 'later' },
  { id: 'bonus', kind: 'once', name: 'Bonus', dir: 'in', amount: 2500, month: '2026-12' },
  { id: 'sofa', kind: 'once', name: 'Sofa', dir: 'out', amount: 1800, month: '2027-02', account: 'savings' },
  { id: 'trip', kind: 'goal', name: 'Japan trip', target: 4000, have: 500, deadline: '2027-09', spend: true },
  { id: 'hol', kind: 'expense', name: 'Holidays', amount: 200, pot: true },
  { id: 'ev', kind: 'event', name: 'Weekend away', start: '2027-04-10', cost: 300, costFrom: 'savings' },
];
const ACCTS = [
  { id: 'a1', name: 'Personal', type: 'current', opening: 1200 },
  { id: 'a2', name: 'Joint', type: 'current', opening: 2000 },
  { id: 's1', name: 'Rainy day', type: 'savings', opening: 5000 },
  { id: 's2', name: 'House', type: 'savings', opening: 3000 },
];

test('accounts: a plan without them has no accounts field and the two accounts it always had', () => {
  const st = E.normSettings(BASE, NOW);
  assert.equal('accounts' in st, false);
  const list = E.accountsOf(st);
  assert.deepEqual(list.map(a => [a.id, a.type, a.opening, a.main]), [['current', 'current', 3200, true], ['savings', 'savings', 8000, true]]);
  const { c } = plan(BASE, ITEMS);
  for (let i = 0; i < c.H; i++) {
    near(c.acctBal.current[i], c.current[i], `current, month ${i}:`);
    near(c.acctBal.savings[i], c.savings[i], `savings, month ${i}:`);
  }
  assert.equal(c.multiAcct, false);
});

test('accounts: the same plan split over four accounts gives the same totals as before', () => {
  const a = plan(BASE, ITEMS).c;
  const b = plan(Object.assign({}, BASE, { accounts: ACCTS }), ITEMS).c;
  for (const k of ['current', 'savings', 'potTotal', 'total', 'totalIn', 'totalOut', 'setAside', 'leftover']) {
    for (let i = 0; i < a.H; i++) near(b[k][i], a[k][i], `${k}, month ${i}:`);
  }
  assert.deepEqual(b.events.map(e => e.type + e.mi), a.events.map(e => e.type + e.mi));
  // items without an account use the first account of their type
  near(b.acctBal.a2[a.H - 1], 2000, 'Joint has nothing on it:');
  near(b.acctBal.s2[a.H - 1], 3000, 'House has nothing on it:');
  assert.equal(b.multiAcct, true);
});

test('accounts: opening balances come from the accounts; the old fields become their sums', () => {
  const st = E.normSettings(Object.assign({}, BASE, { openingCurrent: 1, openingSavings: 2, accounts: ACCTS }), NOW);
  assert.equal(st.openingCurrent, 3200);
  assert.equal(st.openingSavings, 8000);
  assert.deepEqual(st.accounts.map(a => a.id), ['a1', 'a2', 's1', 's2']);
  const { c } = plan(Object.assign({}, BASE, { accounts: ACCTS }), []);
  assert.equal(c.openCur, 3200);
  assert.equal(c.openAcct.a2, 2000);
  near(c.acctBal.s1[5], 5000);
  // a list with only current accounts gets a savings account (and the other way around)
  const only = E.normSettings({ openingSavings: 700, accounts: [{ id: 'x', name: 'Mine', type: 'current', opening: 10 }] }, NOW);
  assert.deepEqual(only.accounts.map(a => [a.type, a.opening]), [['current', 10], ['savings', 700]]);
  // ids that mean something else, duplicates and junk are left out; an empty list is no list
  const bad = E.normSettings({ accounts: [{ id: 'current', type: 'current' }, { id: 'pot:x' }, null, { id: 'k', type: 'weird', opening: '5' }, { id: 'k', type: 'savings' }] }, NOW);
  assert.deepEqual(bad.accounts.map(a => [a.id, a.type, a.opening, a.name]), [['k', 'current', 5, 'Current account'], ['acc1', 'savings', 0, 'Savings']]);
  assert.equal('accounts' in E.normSettings({ accounts: [] }, NOW), false);
});

test('accounts: two current accounts with items on each', () => {
  const items = [
    { id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24 },
    { id: 'part', kind: 'income', name: 'Partner', amount: 1000, day: 25, account: 'a2' },
    { id: 'rent', kind: 'expense', name: 'Rent', amount: 1500, day: 1, account: 'a2' },
    { id: 'phone', kind: 'expense', name: 'Phone', amount: 50, day: 5 },
    { id: 'tv', kind: 'once', name: 'TV', dir: 'out', amount: 800, month: '2026-11', day: 3, account: 'a2' },
  ];
  const { c } = plan(Object.assign({}, BASE, { accounts: ACCTS }), items);
  // Personal: 1200 + 3000 - 50 a month
  near(c.acctBal.a1[0], 1200 + 2950);
  near(c.acctBal.a1[2], 1200 + 3 * 2950);
  // Joint: 2000 + 1000 - 1500 a month, and the TV in November: it goes below zero there
  near(c.acctBal.a2[0], 1500);
  near(c.acctBal.a2[1], 1500 - 500 - 800);
  near(c.acctBal.a2[3], 1500 - 500 - 800 - 1000);
  for (let i = 0; i < c.H; i++) near(c.acctBal.a1[i] + c.acctBal.a2[i], c.current[i], `month ${i}:`);
  // the total current account never goes below zero, but Joint does: a warning for Joint
  assert.ok(c.current.every(v => v >= 0));
  const w = c.events.filter(e => e.type === 'acctneg');
  assert.equal(w.length, 1);
  assert.equal(w[0].acct.name, 'Joint');
  assert.equal(w[0].mi, c.S + 2);
  assert.equal(c.events.filter(e => e.type === 'curneg').length, 0);
  // day by day: on the 3rd of November the TV is paid from Joint
  const run = E.runningFor(c, 1);
  near(run.startAcct.a2, 1500);
  near(E.balanceAt(run, 2).accts.a2, 1500 - 1500);
  near(E.balanceAt(run, 3).accts.a2, 1500 - 1500 - 800);
  near(E.balanceAt(run, run.dim).accts.a2, c.acctBal.a2[1]);
  near(E.balanceAt(run, run.dim).accts.a1, c.acctBal.a1[1]);
  // the breakdown of Joint adds up
  const x = E.explain(c, { what: 'acct', id: 'a2', i: 1 });
  near(x.total.amount, x.shown);
  assert.equal(x.subject, 'Joint');
});

test('accounts: a transfer between two current accounts moves money and is no money in, out or set aside', () => {
  const items = [
    { id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24 },
    { id: 'tj', kind: 'saving', name: 'To joint', amount: 700, day: 25, toAccount: 'a2' },
    { id: 'ts', kind: 'saving', name: 'To house', amount: 200, day: 26, account: 'a2', toAccount: 's2' },
    { id: 'back', kind: 'saving', name: 'From rainy day', amount: 100, day: 27, account: 's1', toAccount: 'a1' },
  ];
  const { c } = plan(Object.assign({}, BASE, { accounts: ACCTS }), items);
  const g = id => c.rows.find(r => r.item.id === id).group;
  assert.equal(g('tj'), 'move');
  assert.equal(g('ts'), 'saved');
  assert.equal(g('back'), 'move');
  near(c.setAside[0], 200);
  near(c.totalIn[0], 3000);
  near(c.totalOut[0], 0);
  near(c.acctBal.a1[0], 1200 + 3000 - 700 + 100);
  near(c.acctBal.a2[0], 2000 + 700 - 200);
  near(c.acctBal.s1[0], 5000 - 100);
  near(c.acctBal.s2[0], 3000 + 200);
  near(c.current[0], 3200 + 3000 - 200 + 100);
  near(c.savings[0], 8000 + 200 - 100);
  near(c.total[0], 3200 + 8000 + 3000);
  // cash flow leaves the moves out of money in and out
  const f = E.flowBetween(c, '2026-10-01', '2026-10-31');
  near(f.inn, 3000); near(f.out, 0); near(f.aside, 200);
  near(f.dCur, 2900); near(f.dSav, 100);
  // the breakdowns of the current account and left over still match
  for (const what of ['cur', 'sav', 'left', 'total']) { const x = E.explain(c, { what, i: 0 }); near(x.total.amount, x.shown, what); }
  for (const id of ['a1', 'a2', 's1', 's2']) { const x = E.explain(c, { what: 'acct', id, i: 0, day: 26 }); near(x.total.amount, x.shown, id); }
});

test('accounts: one-time items, goals, agenda costs and loan money go to the account they name', () => {
  const items = [
    { id: 'gift', kind: 'once', name: 'Gift', dir: 'in', amount: 500, month: '2026-10', account: 's2' },
    { id: 'fix', kind: 'once', name: 'Fix', dir: 'out', amount: 300, month: '2026-10', account: 'a2' },
    { id: 'goal', kind: 'goal', name: 'Car', target: 1200, deadline: '2026-12', account: 'a2', toAccount: 's2', spend: true },
    { id: 'ev', kind: 'event', name: 'Trip', start: '2026-11-10', cost: 400, costFrom: 's1' },
    { id: 'ln', kind: 'loan', name: 'Loan', mode: 'balance', balance: 2000, rate: 0, payment: 100, start: '2026-11', account: 'a2', received: { month: '2026-10', amount: 2000 } },
  ];
  const { c } = plan(Object.assign({}, BASE, { accounts: ACCTS }), items);
  near(c.acctBal.s2[0], 3000 + 500 + 400);
  near(c.acctBal.a2[0], 2000 - 300 - 400 + 2000);
  near(c.acctBal.s1[1], 5000 - 400);
  // the goal is spent at its deadline from the account it was saved in
  near(c.acctBal.s2[2], 3000 + 500 + 1200 - 1200);
  for (let i = 0; i < c.H; i++) {
    near(c.acctBal.a1[i] + c.acctBal.a2[i], c.current[i], `current, month ${i}:`);
    near(c.acctBal.s1[i] + c.acctBal.s2[i], c.savings[i], `savings, month ${i}:`);
  }
});

test('accounts: a removed account or the old words fall back to the main account', () => {
  const accts = E.accountsOf({ accounts: ACCTS });
  assert.equal(E.resolveAccount(accts, undefined, 'current'), 'a1');
  assert.equal(E.resolveAccount(accts, 'current', 'current'), 'a1');
  assert.equal(E.resolveAccount(accts, 'savings', null), 's1');
  assert.equal(E.resolveAccount(accts, 'gone', 'savings'), 's1');
  assert.equal(E.resolveAccount(accts, 's2', 'current'), 'a1', 'a savings account where a current one is needed');
  assert.equal(E.resolveAccount(accts, 's2', null), 's2');
});

test('accounts: a check-in sets each account and keeps the sums', () => {
  const settings = Object.assign({}, BASE, { accounts: ACCTS });
  const { st, c } = plan(settings, [{ id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24, account: 'a2' }]);
  const p = E.projectedAt(c, '2026-11-02');
  near(p.accts.a2, 5000);
  near(p.accts.a1, 1200);
  const next = E.applyCheckin(st, [], c, '2026-11-02', { accts: { a1: 1100, a2: 4900, s1: 5000, s2: 3000 }, pots: {}, loans: {} }, '2026-11-02T10:00:00Z');
  assert.deepEqual(next.settings.accounts.map(a => a.opening), [1100, 4900, 5000, 3000]);
  assert.equal(next.settings.openingCurrent, 6000);
  assert.equal(next.settings.openingSavings, 8000);
  assert.equal(next.entry.actualCur, 6000);
  near(next.entry.plannedCur, 6200);
  const back = E.normSettings(next.settings, NOW);
  assert.equal(back.openingCurrent, 6000);
});

test('accounts: dashboards leave transfers between your accounts out of money out (bug found while building 0.33)', () => {
  const Q = require('../../src/query.js');
  const items = [
    { id: 'rent', kind: 'expense', name: 'Rent', amount: 1000, day: 1 },
    { id: 'tj', kind: 'saving', name: 'To joint', amount: 700, day: 25, toAccount: 'a2' },
  ];
  const { c } = plan(Object.assign({}, BASE, { horizon: 12, accounts: ACCTS }), items);
  const r = Q.run("SELECT sum(amount) FROM plan WHERE direction = 'out'", { c, nowMi: c.S, name: 'Main plan', bank: [], plan: () => null });
  near(r.values[0], 12 * 1000);
});
