// Unit tests for regular payments found in bank imports, what-if plans and warnings ahead (engine.js).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../../src/engine.js');

const tx = (id, date, amount, name) => ({ id, date, amount, name, desc: '' });
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.005, `${msg || ''} expected ${b}, got ${a}`);

test('regular payments: monthly, about the same amount, in a row; not one-offs, not what the plan has, not what you waved away', () => {
  const txns = [
    // a gym, the 3rd of every month, with a changing reference number
    tx('a1', '2026-08-03', -39.99, 'BASIC-FIT 1234'), tx('a2', '2026-09-03', -39.99, 'BASIC-FIT 5678'), tx('a3', '2026-10-04', -39.99, 'BASIC-FIT 9012'),
    // salary, one month skipped is fine
    tx('s1', '2026-07-24', 3000, 'Employer BV'), tx('s2', '2026-08-24', 3010, 'Employer BV'), tx('s3', '2026-10-23', 2990, 'Employer BV'),
    // a shop: many times a month, different amounts: not regular
    tx('b1', '2026-08-01', -12, 'Albert Heijn'), tx('b2', '2026-08-05', -85, 'Albert Heijn'), tx('b3', '2026-09-02', -40, 'Albert Heijn'), tx('b4', '2026-10-01', -61, 'Albert Heijn'),
    // only twice
    tx('c1', '2026-09-10', -15, 'Spotify'), tx('c2', '2026-10-10', -15, 'Spotify'),
    // already in the plan
    tx('r1', '2026-08-01', -1200, 'Woonstichting rent'), tx('r2', '2026-09-01', -1200, 'Woonstichting rent'), tx('r3', '2026-10-01', -1200, 'Woonstichting rent'),
    // three months apart: not monthly
    tx('q1', '2026-01-15', -90, 'Water board'), tx('q2', '2026-04-15', -90, 'Water board'), tx('q3', '2026-07-15', -90, 'Water board'),
  ];
  const items = [{ id: 'rent', kind: 'expense', name: 'Woonstichting', amount: 1200 }];
  const rules = [{ word: 'basic-fit', cat: 'Health' }];
  const found = E.recurringPayments(txns, rules, items, []);
  assert.deepEqual(found.map(f => [f.name, f.dir, f.amount, f.day, f.months, f.category]), [
    ['Employer BV', 'in', 3000, 24, 3, 'Income'],
    ['BASIC-FIT 9012', 'out', 39.99, 3, 3, 'Health'],
  ]);
  assert.equal(found[1].key, 'out:basic fit');
  assert.equal(found[1].last, '2026-10-04');
  // waved away
  assert.deepEqual(E.recurringPayments(txns, rules, items, ['out:basic fit']).map(f => f.name), ['Employer BV']);
  assert.deepEqual(E.recurringPayments([], [], [], []), []);
});

test('what if: income and costs by a percentage, money each month, items left out; the rest as it was', () => {
  const items = [
    { id: 's', kind: 'income', name: 'Salary', amount: 3000 },
    { id: 'r', kind: 'expense', name: 'Rent', amount: 1000, yearAmounts: [{ year: 2027, amount: 1100 }] },
    { id: 'g', kind: 'expense', name: 'Gym', amount: 40 },
    { id: 'l', kind: 'loan', name: 'Car', balance: 5000, payment: 200 },
    { id: 'off', kind: 'expense', name: 'Off', amount: 99, active: false },
  ];
  const w = E.whatIfItems(items, { income: 10, costs: -20, monthly: -150, drop: ['g'] });
  const by = id => w.find(i => i.id === id);
  near(by('s').amount, 3300);
  near(by('r').amount, 800);
  near(by('r').yearAmounts[0].amount, 880, 'known yearly amounts too');
  assert.equal(by('g'), undefined, 'left out');
  assert.equal(by('l'), items[3], 'loans as they are');
  near(by('off').amount, 99, 'an item that is off stays as it is');
  assert.deepEqual(by('whatif-monthly'), { id: 'whatif-monthly', kind: 'expense', name: 'What if: less each month', amount: 150, category: 'Other', spread: false });
  assert.equal(items[0].amount, 3000, 'the plan itself is not changed');
  assert.deepEqual(E.whatIfItems(items, {}), items);
  // the totals follow
  const st = E.normSettings({ startMonth: '2027-01', horizon: 12, openingCurrent: 0 }, new Date(2026, 11, 1));
  const base = E.compute(st, items), more = E.compute(st, E.whatIfItems(items, { monthly: 100 }));
  near(more.total[11] - base.total[11], 1200);
});

test('a low point ahead: the first month-end below zero, overdrawn or below the buffer within the next months', () => {
  const st = E.normSettings({ startMonth: '2027-01', horizon: 12, openingCurrent: 2000, buffer: 1500 }, new Date(2026, 11, 1));
  const c = E.compute(st, [{ id: 's', kind: 'income', name: 'Salary', amount: 3000, day: 25 }, { id: 'r', kind: 'expense', name: 'Rent', amount: 3100, day: 1 }]);
  assert.equal(E.lowAhead(c, 0, 2), null, 'not in the first three months');
  assert.deepEqual(E.lowAhead(c, 3, 2), { i: 5, key: 'buffer', amount: c.total[5] });
  assert.equal(E.lowAhead(c, 0, 99).i, 5);
});
