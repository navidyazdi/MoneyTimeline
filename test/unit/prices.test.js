// 0.32: a regular payment in the plan that the bank shows at another price (engine.js: priceChanges)
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const E = require('../../src/engine.js');

const S = 2026 * 12 + 9;   // the plan starts Oct 2026
const tx = (date, name, amount) => ({ date, name, amount });
const ITEMS = [
  { id: 'ins', kind: 'expense', name: 'Health insurance', amount: 132 },
  { id: 'sal', kind: 'income', name: 'Salary Acme', amount: 3000 },
  { id: 'car', kind: 'expense', name: 'Car tax', amount: 300, every: '3' },
];

test('priceChanges: two payments in a row at a new price are a change; the plan amount and the new one', () => {
  const txns = [tx('2026-10-01', 'HEALTH INSURANCE 12345', -132), tx('2026-11-01', 'Health insurance 23456', -139.5), tx('2026-12-01', 'Health insurance 34567', -139.5)];
  const r = E.priceChanges(txns, ITEMS, S, []);
  assert.strictEqual(r.length, 1);
  assert.deepStrictEqual({ id: r[0].id, dir: r[0].dir, from: r[0].from, to: r[0].to, date: r[0].date, months: r[0].months }, { id: 'ins', dir: 'out', from: 132, to: 139.5, date: '2026-12-01', months: 3 });
});

test('priceChanges: one odd payment, a small difference, money the other way or a quarterly item is no change', () => {
  // only the last one differs: could be a one-off
  assert.deepStrictEqual(E.priceChanges([tx('2026-11-01', 'Health insurance', -132), tx('2026-12-01', 'Health insurance', -150)], ITEMS, S, []), []);
  // 1%: rounding, not a new price
  assert.deepStrictEqual(E.priceChanges([tx('2026-11-01', 'Health insurance', -133), tx('2026-12-01', 'Health insurance', -133)], ITEMS, S, []), []);
  // a refund from the insurer isn't its premium
  assert.deepStrictEqual(E.priceChanges([tx('2026-11-01', 'Health insurance', 80), tx('2026-12-01', 'Health insurance', 80)], ITEMS, S, []), []);
  // quarterly: the payments don't come every month
  assert.deepStrictEqual(E.priceChanges([tx('2026-10-01', 'Car tax', -320), tx('2027-01-01', 'Car tax', -320)], ITEMS, S, []), []);
  // two payments in the same month
  assert.deepStrictEqual(E.priceChanges([tx('2026-12-01', 'Health insurance', -140), tx('2026-12-15', 'Health insurance', -140)], ITEMS, S, []), []);
});

test('priceChanges: a raise counts too; Keep hides it until the price moves again', () => {
  const txns = [tx('2026-11-24', 'Salary Acme BV', 3150), tx('2026-12-24', 'Salary Acme BV', 3150)];
  const r = E.priceChanges(txns, ITEMS, S, []);
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].dir, 'in');
  assert.strictEqual(r[0].to, 3150);
  assert.deepStrictEqual(E.priceChanges(txns, ITEMS, S, ['price:sal:3150.00']), []);
  assert.strictEqual(E.priceChanges(txns.concat(tx('2027-01-24', 'Salary Acme BV', 3200), tx('2027-02-24', 'Salary Acme BV', 3200)), ITEMS, S, ['price:sal:3150.00'])[0].to, 3200);
});

test('priceChanges: compares with the plan amount of that month, after the yearly increase', () => {
  const it = [{ id: 'rent', kind: 'expense', name: 'Rent', amount: 1000, growth: 5, growthMonth: 1 }];
  // January 2027: the plan already counts 1,050
  assert.deepStrictEqual(E.priceChanges([tx('2027-01-01', 'Rent', -1050), tx('2027-02-01', 'Rent', -1050)], it, S, []), []);
  const r = E.priceChanges([tx('2027-01-01', 'Rent', -1100), tx('2027-02-01', 'Rent', -1100)], it, S, []);
  assert.strictEqual(r[0].from, 1050);
  assert.strictEqual(r[0].to, 1100);
});
