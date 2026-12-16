// Unit tests for Cash flow: what moves between two dates (flowBetween) and the flow chart's tree (flowTree).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../../src/engine.js');

const near = (a, b, msg) => assert.ok(Math.abs(a - b) <= 0.01, `${msg || ''} expected ${b}, got ${a}`);
const planOf = (s, items) => E.compute(E.normSettings(s, new Date(2026, 9, 20)), items);
const lastDay = mi => E.mKey(mi) + '-' + String(E.daysIn(mi)).padStart(2, '0');

const ITEMS = [
  { id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 25 },
  { id: 'side', kind: 'income', name: 'Side job', amount: 300, every: 3, start: '2026-11' },
  { id: 'rent', kind: 'expense', name: 'Rent', amount: 1200, day: 1, category: 'Housing' },
  { id: 'groc', kind: 'expense', name: 'Groceries', amount: 620, category: 'Groceries' },
  { id: 'net', kind: 'expense', name: 'Internet', amount: 45, day: 10, category: 'Utilities' },
  { id: 'sv', kind: 'saving', name: 'To savings', amount: 400, day: 26 },
  { id: 'car', kind: 'loan', name: 'Car loan', mode: 'balance', balance: 8000, rate: 5, payment: 250, day: 28 },
  { id: 'tv', kind: 'once', name: 'New TV', dir: 'out', amount: 2500, month: '2027-02', account: 'savings', category: 'Furniture & home' },
];

test('Cash flow: a whole month gives the same money in, out and set aside as Month by month', () => {
  const c = planOf({ startMonth: '2026-10', horizon: 24 }, ITEMS);
  for (let i = 0; i < c.H; i++) {
    const mi = c.S + i, f = E.flowBetween(c, E.mKey(mi) + '-01', lastDay(mi));
    near(f.inn, c.totalIn[i], 'in ' + E.mKey(mi));
    near(f.out, c.totalOut[i], 'out ' + E.mKey(mi));
    near(f.aside, c.setAside[i], 'aside ' + E.mKey(mi));
    assert.equal(f.clipped, false);
  }
});

test('Cash flow: the whole plan adds up, and what is left equals what the accounts grew', () => {
  const c = planOf({ startMonth: '2026-10', horizon: 24 }, ITEMS);
  const f = E.flowBetween(c, '2000-01-01', '2100-12-31');
  near(f.inn, c.totalIn.reduce((a, b) => a + b, 0));
  near(f.out, c.totalOut.reduce((a, b) => a + b, 0));
  near(f.net, f.dCur + f.dSav + f.dPot, 'in minus out is the change of all accounts together');
  near(f.dCur + f.dSav + f.dPot, c.total[c.H - 1] - c.openTotal, 'and the change of the total balance');
  assert.equal(f.clipped, true, 'a range wider than the plan is cut to it');
  assert.deepEqual([f.from, f.to], ['2026-10-01', '2028-09-30']);
});

test('Cash flow: a few days count dated amounts on their day and spread the rest', () => {
  const c = planOf({ startMonth: '2026-10', horizon: 12 }, ITEMS);
  // 1-10 Nov 2026: rent (1st) and internet (10th), groceries spread over 10 of 30 days, no salary yet (25th)
  const f = E.flowBetween(c, '2026-11-01', '2026-11-10');
  const by = n => (f.rows.find(r => r.name === n) || { amount: 0 }).amount;
  near(by('Rent'), 1200); near(by('Internet'), 45); near(by('Groceries'), 620 * 10 / 30);
  near(by('Salary'), 0); near(by('To savings'), 0);
  // two halves make the whole month
  const a = E.flowBetween(c, '2026-11-01', '2026-11-15'), b = E.flowBetween(c, '2026-11-16', '2026-11-30');
  near(a.out + b.out, c.totalOut[1]); near(a.inn + b.inn, c.totalIn[1]);
});

test('Cash flow: in a plan that starts mid-month, the first month only counts the days still to come', () => {
  const c = planOf({ startMonth: '2026-10', startDay: 16, horizon: 12 }, ITEMS);
  assert.equal(E.planSpan(c).from, '2026-10-16');
  const f = E.flowBetween(c, '2026-10-01', '2026-10-31');
  assert.equal(f.from, '2026-10-16'); assert.equal(f.clipped, true);
  near(f.out, c.totalOut[0]); near(f.inn, c.totalIn[0]);
  // a range before the plan starts is empty
  const g = E.flowBetween(c, '2026-09-01', '2026-10-15');
  assert.equal(g.empty, true); assert.equal(g.inn, 0);
});

test('Cash flow tree: sources, money in, saved split per account, categories with their items', () => {
  const c = planOf({ startMonth: '2026-10', horizon: 12 }, ITEMS);
  const f = E.flowBetween(c, '2026-11-01', '2026-11-30'), t = E.flowTree(f, 'category');
  const node = id => t.nodes.find(n => n.id === id), byLabel = l => t.nodes.find(n => n.label === l);
  near(node('in').value, f.inn);
  assert.deepEqual(t.nodes.filter(n => n.col === 0).map(n => n.label), ['Salary', 'Side job']);
  near(node('saved').value, f.net, 'saved is in minus out');
  assert.deepEqual(t.nodes.filter(n => n.parent === 'saved').map(n => n.label).sort(), ['Current account', 'Savings']);
  assert.equal(byLabel('Housing').category, 'Housing'); assert.equal(byLabel('Housing').user, false, 'category names can be translated');
  const loans = byLabel('Loans & debts');
  assert.deepEqual(t.nodes.filter(n => n.parent === loans.id).map(n => n.label), ['Car loan']);
  assert.deepEqual(t.nodes.filter(n => n.parent === byLabel('Housing').id).map(n => n.label), ['Rent'], 'a category shows the items in it');
  // every link leaving a node adds up to it (what flows in flows out)
  for (const n of t.nodes) {
    const outs = t.links.filter(l => l.s === n.id);
    if (outs.length) near(outs.reduce((a, l) => a + l.value, 0), n.value, 'out of ' + n.label);
  }
  near(t.links.filter(l => l.t === 'in').reduce((a, l) => a + l.value, 0), node('in').value, 'into money in');
});

test('Cash flow tree: spending more than comes in takes the rest from your balance, and nothing is saved', () => {
  const c = planOf({ startMonth: '2026-10', horizon: 12 }, ITEMS);
  const f = E.flowBetween(c, '2027-02-01', '2027-02-28'), t = E.flowTree(f, 'category');
  assert.ok(f.net < 0, 'the TV makes February negative');
  const bal = t.nodes.find(n => n.type === 'balance');
  near(bal.value, -f.net);
  assert.equal(t.nodes.some(n => n.type === 'saved'), false);
  near(t.total, f.out, 'the middle is what went out');
});

test('Cash flow tree by type: regular costs, loans and one-time, with categories inside; small parts go together', () => {
  const c = planOf({ startMonth: '2026-10', horizon: 12 }, ITEMS);
  const t = E.flowTree(E.flowBetween(c, '2027-01-01', '2027-09-30'), 'type');
  const groups = t.nodes.filter(n => n.type === 'group').map(n => n.label);
  assert.deepEqual(groups.sort(), ['Loans & debts', 'One-time', 'Regular costs']);
  const reg = t.nodes.find(n => n.label === 'Regular costs');
  assert.deepEqual(t.nodes.filter(n => n.parent === reg.id).map(n => n.label), ['Housing', 'Groceries', 'Utilities']);
  assert.ok(t.nodes.filter(n => n.parent === reg.id).every(n => n.category === n.label && !n.user));
  // limits: 3 groups at most keeps 2 and puts the rest together
  const small = E.flowTree(E.flowBetween(c, '2027-01-01', '2027-09-30'), 'category', { groups: 3 });
  const g = small.nodes.filter(n => n.type === 'group');
  assert.equal(g.length, 3);
  assert.equal(g[2].label, 'Everything else'); assert.ok(g[2].more >= 2);
});
