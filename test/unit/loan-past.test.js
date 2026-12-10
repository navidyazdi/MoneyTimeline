// A loan that started before the plan (bug found 2026-11-08: a loan that started last year was counted as if it
// started today). With balanceFrom 'start' the balance is what was owed at the first payment: the loan runs from then.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../../src/engine.js');

const S = E.mIdx('2026-11');
const L = o => Object.assign({ kind: 'loan', mode: 'balance', balance: 9000, rate: 5, payment: 300, start: '2025-10' }, o || {});

test('a loan that started last year, with the balance from its first payment: what is owed today, and the payoff', () => {
  const now = E.loanSchedule(L({ balanceFrom: 'start' }), S, 48);
  // 13 payments of 300 (Oct 2025 … Oct 2026) with 5% interest leave about 5,501
  assert.ok(Math.abs(now.startBal - 5501) < 2, `owed at the plan start: ${now.startBal}`);
  assert.equal(E.mKey(now.endMi), '2028-06');
  assert.equal(now.pay[0], 300, 'the plan’s first month has a payment');
  assert.ok(now.bal[0] < now.startBal, 'and the balance goes down from there');
  // the same loan with the balance meaning today (as before 0.24.0): unchanged
  const old = E.loanSchedule(L(), S, 48);
  assert.equal(old.startBal, 9000);
  assert.equal(E.mKey(old.endMi), '2029-07');
});

test('a loan already paid off before the plan starts owes nothing in it; linear loans count their months from the real start', () => {
  const done = E.loanSchedule(L({ balanceFrom: 'start', balance: 1000, start: '2024-01' }), S, 24);
  assert.equal(done.startBal, 0);
  assert.ok(done.pay.every(p => p === 0));
  const lin = E.loanSchedule(L({ mode: 'linear', balanceFrom: 'start', balance: 2400, rate: 0, start: '2026-01', end: '2027-12' }), S, 24);
  // 24 months of 100: 10 paid before November 2026 → 1,400 left
  assert.ok(Math.abs(lin.startBal - 1400) < 0.01, `linear: ${lin.startBal}`);
  assert.equal(E.mKey(lin.endMi), '2027-12');
  // the whole plan: debt at the start is what is still owed
  const c = E.compute({ startMonth: '2026-11', startDay: 1, horizon: 24, openingCurrent: 1000, openingSavings: 0 }, [Object.assign({ id: 'l' }, L({ balanceFrom: 'start' }))]);
  assert.ok(Math.abs(c.debtNow - 5501) < 2);
});
