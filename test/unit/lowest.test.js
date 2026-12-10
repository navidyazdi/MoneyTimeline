// Unit tests for the lowest point day by day and the safety cushion in words (engine.js).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../../src/engine.js');

const ST = o => Object.assign({ startMonth: '2026-11', startDay: 1, horizon: 3, openingCurrent: 1000, openingSavings: 0 }, o || {});

test('day by day: the lowest point is the day before payday, which month-end balances miss', () => {
  // rent on the 1st, salary on the 25th: the balance dips every month until the 25th
  const c = E.compute(ST(), [{ id: 'sal', kind: 'income', name: 'Salary', amount: 2000, day: 25 }, { id: 'rent', kind: 'expense', name: 'Rent', amount: 1900, day: 1 }]);
  const days = E.dailyTotals(c);
  assert.equal(days.length, 30 + 31 + 31, 'every day of Nov, Dec and Jan');
  assert.deepEqual([days[0].d, days[0].v], [1, -900], 'rent on the 1st');
  const lo = E.lowestDay(days, 10, 10);
  assert.deepEqual([lo.low.i, lo.low.d, lo.low.v], [0, 1, -900], 'the first and lowest dip');
  assert.ok(Math.min(...c.total) > lo.low.v, 'month-end totals never show it');
  // the window: 20 days, kept inside the plan at its start
  assert.equal(lo.from, 0);
  assert.equal(lo.to, 20);
  assert.deepEqual(lo.more, { left: false, right: true });
});

test('the window around the low: days before and after, more to see on both sides in the middle of a plan', () => {
  const days = Array.from({ length: 100 }, (_, k) => ({ i: 0, d: k + 1, v: Math.abs(k - 50) }));
  const lo = E.lowestDay(days, 10, 10);
  assert.equal(lo.k, 50);
  assert.deepEqual([lo.from, lo.to], [40, 60]);
  assert.deepEqual(lo.more, { left: true, right: true });
  const end = E.lowestDay(days.map((x, k) => Object.assign({}, x, { v: 100 - k })), 10, 10);
  assert.deepEqual([end.k, end.from, end.to, end.more.right], [99, 79, 99, false], 'at the end: the window stays 20 days wide');
  assert.equal(E.lowestDay([], 10, 10), null);
});

test('the safety cushion in words: days or weeks under a month, months from one month', () => {
  assert.deepEqual(E.cushionWords(0.2), { n: 6, unit: 'days' });
  assert.deepEqual(E.cushionWords(0.03), { n: 1, unit: 'day' });
  assert.deepEqual(E.cushionWords(0), { n: 0, unit: 'days' });
  assert.deepEqual(E.cushionWords(0.5), { n: 2, unit: 'weeks' });
  assert.deepEqual(E.cushionWords(0.27), { n: 1, unit: 'week' });
  assert.deepEqual(E.cushionWords(2.43), { n: 2.4, unit: 'months' });
  assert.deepEqual(E.cushionWords(1), { n: 1, unit: 'month' });
  assert.deepEqual(E.cushionWords(-3), { n: 0, unit: 'days' });
  assert.equal(E.cushionWords(null), null);
});

test('money rhythm: the day most money comes in and goes out, a 3-day window around it; undated money is not counted', () => {
  const c = E.compute(ST({ horizon: 12 }), [
    { id: 's', kind: 'income', name: 'Salary', amount: 3000, day: 24 },
    { id: 'r', kind: 'expense', name: 'Rent', amount: 1200, day: 1 },
    { id: 'g', kind: 'expense', name: 'Gym', amount: 40, day: 15 },
    { id: 't', kind: 'expense', name: 'Tax', amount: 300, day: 28 },
    { id: 'f', kind: 'expense', name: 'Food', amount: 400 },   // no day: spread, no rhythm
  ]);
  const r = E.moneyRhythm(c, 0, 12);
  assert.equal(r.inDay, 24);
  assert.equal(r.outDay, 1);
  assert.ok(r.outShare > 0.7 && r.outShare < 0.8, 'rent is most of the dated money out');
  // several small payments close together outweigh one bigger one far away
  const c2 = E.compute(ST({ horizon: 3 }), [
    { id: 'a', kind: 'expense', name: 'A', amount: 300, day: 9 }, { id: 'b', kind: 'expense', name: 'B', amount: 300, day: 10 },
    { id: 'c', kind: 'expense', name: 'C', amount: 300, day: 11 }, { id: 'd', kind: 'expense', name: 'D', amount: 700, day: 25 },
  ]);
  assert.equal(E.moneyRhythm(c2, 0, 3).outDay, 10, 'the middle of the three');
  assert.equal(E.moneyRhythm(c2, 0, 3).inDay, null, 'no income: nothing to say');
});
