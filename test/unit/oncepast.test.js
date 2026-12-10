'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../../src/engine.js');

test('onceIsPast: month-only items are past when their month is before this month, dated ones when the date is before today', () => {
  const t = '2026-11-07';
  assert.equal(E.onceIsPast({ month: '2026-10' }, t), true);
  assert.equal(E.onceIsPast({ month: '2026-11' }, t), false);
  assert.equal(E.onceIsPast({ month: '2026-12' }, t), false);
  assert.equal(E.onceIsPast({ month: '2026-11', day: 6 }, t), true);
  assert.equal(E.onceIsPast({ month: '2026-11', day: 7 }, t), false);
  assert.equal(E.onceIsPast({ month: '2026-11', day: 8 }, t), false);
  assert.equal(E.onceIsPast({ month: '2026-02', day: 31 }, '2026-03-01'), true);
  assert.equal(E.onceIsPast({ month: '2025-12', day: 31 }, t), true);
  assert.equal(E.onceIsPast({ month: 'oops' }, t), false);
  assert.equal(E.onceIsPast(null, t), false);
});
