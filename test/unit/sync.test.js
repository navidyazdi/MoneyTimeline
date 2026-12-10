// Unit tests for when the synced backup runs: a quiet gap after the last change, with an upper limit.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

test('dueTime: delaySec after the last change, never later than max(5 x delaySec, 5 minutes) after the first', async () => {
  const { dueTime } = await import('../../server/sync.mjs');
  // one change: 30 s later
  assert.equal(dueTime(0, 0, 30), 30e3);
  // changes keep coming every 20 s: the gap moves along...
  assert.equal(dueTime(0, 100e3, 30), 130e3);
  // ...but stops at 5 minutes after the first change
  assert.equal(dueTime(0, 290e3, 30), 300e3);
  assert.equal(dueTime(0, 1000e3, 30), 300e3);
  // a long gap: the limit is 5 x the gap
  assert.equal(dueTime(0, 400e3, 120), 520e3);
  assert.equal(dueTime(0, 590e3, 120), 600e3);
  assert.equal(dueTime(1000, 1000, 1), 2000);
});
