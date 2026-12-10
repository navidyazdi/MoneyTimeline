// 0.25: a debt paid back in custom parts, and a loan's money coming in.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../../src/engine.js');

const near = (a, b, msg) => assert.ok(Math.abs(a - b) <= 0.01, `${msg || ''} expected ${b}, got ${a}`);
const ST = { startMonth: '2026-11', startDay: 1, horizon: 6, openingCurrent: 5000, openingSavings: 0 };
const mk = (items, s) => E.compute(E.normSettings(Object.assign({}, ST, s || {}), new Date(2026, 10, 7)), items);

test('custom parts: payments land on their months and the balance falls', () => {
  const it = { id: 'd', kind: 'debt', name: 'Family', amount: 2000, plan: 'custom', payments: [{ month: '2026-12', day: 5, amount: 1000 }, { month: '2027-01', amount: 500 }] };
  const sch = E.debtSchedule(it, E.mIdx('2026-11'), 6);
  assert.deepEqual(sch.pay.map(Math.round), [0, 1000, 500, 0, 0, 0]);
  assert.deepEqual(sch.bal.map(Math.round), [2000, 1000, 500, 500, 500, 500]);
  assert.equal(sch.open, true);
  assert.equal(sch.endMi, null);
  near(sch.left, 500);
});

test('custom parts that add up to the debt end in the last payment month', () => {
  const it = { id: 'd', kind: 'debt', amount: 1500, plan: 'custom', payments: [{ month: '2027-01', amount: 500 }, { month: '2026-12', amount: 1000 }] };
  const sch = E.debtSchedule(it, E.mIdx('2026-11'), 6);
  assert.equal(sch.open, false);
  assert.equal(sch.endMi, E.mIdx('2027-01'));
  near(sch.bal[2], 0);
});

test('custom parts before the plan start count as already paid', () => {
  const it = { id: 'd', kind: 'debt', amount: 2000, plan: 'custom', payments: [{ month: '2026-09', amount: 700 }, { month: '2026-12', amount: 1300 }] };
  const sch = E.debtSchedule(it, E.mIdx('2026-11'), 3);
  near(sch.startBal, 1300);
  assert.deepEqual(sch.pay.map(Math.round), [0, 1300, 0]);
  assert.equal(sch.open, false);
});

test('custom parts with more than the debt are capped at the debt', () => {
  const it = { id: 'd', kind: 'debt', amount: 1000, plan: 'custom', payments: [{ month: '2026-12', amount: 800 }, { month: '2027-01', amount: 500 }] };
  const sch = E.debtSchedule(it, E.mIdx('2026-11'), 4);
  near(sch.over, 300);
  near(sch.pay[2], 200);
  near(sch.bal[3], 0);
});

test('custom parts flow through compute: rows on their day, events, debt lines, open remainder', () => {
  const it = { id: 'd', kind: 'debt', name: 'Family', amount: 2000, plan: 'custom', payments: [{ month: '2026-12', day: 5, amount: 1000 }, { month: '2027-01', amount: 500 }] };
  const c = mk([it]);
  near(c.T.debts[1], 1000); near(c.T.debts[2], 500);
  near(c.totalOut[1], 1000);
  const rows = c.rows.filter(r => r.group === 'debts');
  assert.equal(rows.length, 2);
  assert.equal(E.effDay(rows[0].item, E.mIdx('2026-12'), false), 5);
  assert.equal(c.events.filter(e => e.type === 'repay').length, 2);
  assert.equal(c.debtLines.length, 1);
  assert.equal(c.debtLines[0].open, true);
  near(c.debt[5], 500);
  near(c.undated.reduce((a, u) => a + u.amount, 0), 500);
  near(c.current[1], 5000 - 1000);
});

test('equal parts still work as before', () => {
  const c = mk([{ id: 'd', kind: 'debt', amount: 900, plan: 'split', parts: 3, month: '2026-12' }]);
  assert.deepEqual(c.T.debts.slice(0, 6).map(Math.round), [0, 300, 300, 300, 0, 0]);
});

test('a loan’s money coming in is money in on that date, and nothing when it is off', () => {
  const loan = { id: 'l', kind: 'loan', name: 'Car loan', mode: 'balance', payment: 200, balance: 5000, rate: 5, start: '2026-12' };
  const off = mk([loan]);
  assert.ok(off.totalIn.every(v => v === 0));
  const on = mk([Object.assign({}, loan, { received: { month: '2026-12', day: 10, amount: 5000 } })]);
  near(on.totalIn[1], 5000);
  near(on.totalIn[0], 0);
  const row = on.rows.find(r => r.group === 'extra');
  assert.equal(row.item.name, 'Car loan (loan paid out)');
  assert.equal(E.effDay(row.item, E.mIdx('2026-12'), false), 10);
  near(on.current[1] - off.current[1], 5000);
  // repayments are unchanged
  near(on.T.loans[1], off.T.loans[1]);
});

// 0.25.3 (asked 2026-11-10): a debt can be left out of debt totals and the debt chart, like a loan
test('a debt left out of debt totals: its payments still count, debt remaining and debt-free leave it out, net worth counts it', () => {
  const st = E.normSettings({ startMonth: '2026-11', horizon: 12, openingCurrent: 5000 });
  const items = [
    { id: 'fam', kind: 'debt', name: 'Family', amount: 1200, plan: 'split', parts: 4, month: '2026-12', excludeDebt: true },
    { id: 'tax', kind: 'debt', name: 'Tax', amount: 300, plan: 'lump', month: '2027-01' },
  ];
  const c = E.compute(st, items);
  assert.equal(c.debtLines.length, 1);
  assert.equal(c.debtLines[0].item.id, 'tax');
  assert.equal(c.debtNow, 300);
  assert.deepEqual(c.debtExcluded.map(it => it.id), ['fam']);
  assert.equal(c.debt[0], 300);                       // November: only the tax debt counts
  assert.equal(c.debtAll[0], 1500);                   // net worth still counts what you owe the family
  assert.equal(c.netWorth[0], c.total[0] - 1500);
  assert.equal(c.T.debts[1], 300);                    // December: its first part is still money out
  assert.equal(c.debtFree, E.mIdx('2027-01'));        // debt-free goes by the tax debt only
  const x = E.explain(c, { what: 'debt', i: 1 });
  assert.equal(x.total.amount, 300);
  assert.deepEqual(x.apart.rows.map(r => [r.label, r.note, r.amount]), [['Family', 'debt', 900]]);
  // a custom debt can be left out too
  const c2 = E.compute(st, [{ id: 'cu', kind: 'debt', name: 'Friend', amount: 500, plan: 'custom', payments: [{ month: '2026-12', amount: 200 }], excludeDebt: true }]);
  assert.equal(c2.debtLines.length, 0);
  assert.equal(c2.debt[0], 0);
  assert.equal(c2.debtAll[1], 300);
});

// 0.25.5 (asked 2026-11-10): Pay off the rest in the loan window: what clears the loan in a month, with its other extras
test('loanRestAt: the one-off repayment that pays a loan off in a month', () => {
  const P = E.mIdx('2030-01');
  const L = { mode: 'balance', balance: 1200, rate: 0, payment: 100, start: '2030-01' };
  assert.deepEqual(E.loanRestAt(L, P, E.mIdx('2030-03')), { rest: 900, done: false });
  assert.deepEqual(E.loanRestAt(Object.assign({}, L, { extras: [{ month: '2030-02', amount: 200 }] }), P, E.mIdx('2030-03')), { rest: 700, done: false });
  assert.deepEqual(E.loanRestAt(L, P, E.mIdx('2030-12')), { rest: 0, done: true }, 'the last regular payment pays it off anyway');
  assert.deepEqual(E.loanRestAt(L, P, E.mIdx('2031-02')), { rest: 0, done: true });
  assert.equal(E.loanRestAt(L, P, E.mIdx('2029-12')), null, 'before the plan');
  assert.equal(E.loanRestAt({ mode: 'until', payment: 100, start: '2030-01', end: '2030-12' }, P, E.mIdx('2030-03')), null);
  // with interest: 10,000 at 12% a year, 1,000 a month: 9,100 after January, 8,191 after February
  const I = { mode: 'balance', balance: 10000, rate: 12, payment: 1000, start: '2030-01' };
  const r = E.loanRestAt(I, P, E.mIdx('2030-02'));
  assert.equal(r.rest, 8191);
  // and that amount as a one-off repayment in February pays the loan off then
  const s = E.loanSchedule(Object.assign({}, I, { extras: [{ month: '2030-02', amount: r.rest }] }), P, 24);
  assert.equal(s.endMi, E.mIdx('2030-02'));
  assert.ok(s.bal[1] < 0.005);
});
