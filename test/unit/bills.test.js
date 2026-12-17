// Unit tests for Bills: what is due in a month, what the bank already paid, subscriptions and bills that don't come
// every month (engine.js: billsFor).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../../src/engine.js');

const planOf = (s, items) => E.compute(E.normSettings(s, new Date(2026, 11, 1)), items);
const tx = (date, name, amount) => ({ date, name, amount });
const ITEMS = [
  { id: 'sal', kind: 'income', name: 'Salary Acme', amount: 3000, day: 24 },
  { id: 'rent', kind: 'expense', name: 'Rent', amount: 1200, day: 1, category: 'Housing' },
  { id: 'ins', kind: 'expense', name: 'Health insurance', amount: 132, day: 5, category: 'Insurance' },
  { id: 'net', kind: 'expense', name: 'Netflix', amount: 13.99, day: 20, category: 'Subscriptions' },
  { id: 'gym', kind: 'expense', name: 'Gym club', amount: 30, category: 'Subscriptions' },          // no day: still a subscription
  { id: 'cloud', kind: 'expense', name: 'Cloud storage', amount: 99, every: 12, start: '2027-03', day: 14, category: 'Subscriptions' },
  { id: 'groc', kind: 'expense', name: 'Groceries', amount: 600, category: 'Groceries' },              // spread over the month: not a bill
  { id: 'pot', kind: 'expense', name: 'Holiday pot', amount: 150, pot: true, category: 'Travel' },   // a budget pot: not a bill
  { id: 'tax', kind: 'expense', name: 'Car tax', amount: 240, every: 3, start: '2027-01', day: 10, category: 'Car & transport' },
  { id: 'water', kind: 'expense', name: 'Water', amount: 60, payMonths: [4, 10], day: 15, category: 'Utilities' },
  { id: 'car', kind: 'loan', name: 'Car loan', mode: 'until', payment: 250, end: '2027-06', day: 28 },
  { id: 'aunt', kind: 'debt', name: 'Aunt Mia', amount: 500, plan: 'once', month: '2027-02', day: 3 },
  { id: 'sv', kind: 'saving', name: 'To savings', amount: 400, day: 26 },
];
const c = planOf({ startMonth: '2026-12', horizon: 24 }, ITEMS);
const ids = list => list.map(b => b.id);

test('billsFor: the bills of a month by due day, with income apart; no budget pots, savings or everyday spending', () => {
  const r = E.billsFor(c, [], 0, { today: '2026-12-01' });
  assert.equal(r.mi, E.mIdx('2026-12'));
  assert.deepEqual(ids(r.bills), ['rent', 'ins', 'net', 'car', 'gym']);   // by day; no day last
  assert.deepEqual(ids(r.income), ['sal']);
  const rent = r.bills[0];
  assert.equal(rent.date, '2026-12-01');
  assert.equal(rent.kind, 'cost');
  assert.equal(rent.category, 'Housing');
  assert.equal(r.bills.find(b => b.id === 'car').category, 'Loans & debts');
  assert.equal(r.bills.find(b => b.id === 'gym').day, 0);
  assert.equal(r.total, 1200 + 132 + 13.99 + 250 + 30);
  assert.equal(r.count, 5);
});

test('billsFor: a bank payment with the same name and about the amount, in that month, is the bill paid', () => {
  const txns = [
    tx('2026-12-01', 'RENT HOUSING CO 2026-12', -1200),
    tx('2026-12-05', 'Health insurance 4411', -139.5),     // a bit more: still paid (and a price change, elsewhere)
    tx('2026-11-20', 'Netflix', -13.99),                    // last month: not this month's
    tx('2026-12-06', 'Gym club', -95),                      // far off the amount: not this bill
    tx('2026-12-24', 'Salary Acme BV', 3000),
    tx('2026-12-07', 'Rent', 1200),                         // money in with the name: not a payment
  ];
  const r = E.billsFor(c, txns, 0, { today: '2026-12-10' });
  const by = id => r.bills.concat(r.income).find(b => b.id === id);
  assert.equal(by('rent').status, 'paid');
  assert.deepEqual(by('rent').txn, { date: '2026-12-01', amount: 1200, name: 'RENT HOUSING CO 2026-12' });
  assert.equal(by('ins').status, 'paid');
  assert.equal(by('ins').txn.amount, 139.5);
  assert.notEqual(by('net').status, 'paid');
  assert.notEqual(by('gym').status, 'paid');
  assert.equal(by('sal').status, 'paid');
  assert.equal(r.paid, 1332);
  assert.equal(r.paidCount, 2);
  assert.equal(r.left, Math.round((r.total - 1332) * 100) / 100);
  // one payment pays one bill: two bills with the same name need two payments
  const twice = planOf({ startMonth: '2026-12', horizon: 12 }, [{ id: 'a', kind: 'expense', name: 'Phone', amount: 20, day: 3 }, { id: 'b', kind: 'expense', name: 'Phone', amount: 20, day: 18 }]);
  const t = E.billsFor(twice, [tx('2026-12-03', 'Phone', -20), tx('2026-12-19', 'Bakery', -4)], 0, { today: '2026-12-20' });
  assert.deepEqual(t.bills.map(b => b.status), ['paid', 'overdue']);
});

test('billsFor: overdue only when the bank reaches the date; due soon within a week; no day set', () => {
  const txns = [tx('2026-12-21', 'Coffee', -3)];   // the bank goes up to the 21st
  const r = E.billsFor(c, txns, 0, { today: '2026-12-22' });
  const by = id => r.bills.find(b => b.id === id);
  assert.equal(by('rent').status, 'overdue');
  assert.equal(by('net').status, 'overdue');       // the 20th
  assert.equal(by('car').status, 'soon');          // the 28th: in 6 days
  assert.equal(by('car').inDays, 6);
  assert.equal(by('gym').status, 'noday');
  assert.equal(r.overdue, 3);                      // rent, insurance, Netflix
  // without bank transactions a date that passed is just past: nobody knows whether it was paid
  const none = E.billsFor(c, [], 0, { today: '2026-12-22' });
  assert.equal(none.bills.find(b => b.id === 'rent').status, 'past');
  assert.equal(none.overdue, 0);
  // a month later, nothing is due soon yet; the bank doesn't reach it
  const jan = E.billsFor(c, txns, 1, { today: '2026-12-22' });
  assert.equal(jan.bills.find(b => b.id === 'rent').status, 'later');
  assert.equal(jan.bills.find(b => b.id === 'car').status, 'later');
  // the 1st of next month is within a week of 28 Dec
  assert.equal(E.billsFor(c, txns, 1, { today: '2026-12-28' }).bills.find(b => b.id === 'rent').status, 'soon');
  // a whole month that passed: a bill without a day is overdue when the bank covers the month
  const old = E.billsFor(c, [tx('2027-02-02', 'Coffee', -3)], 0, { today: '2027-02-02' });
  assert.equal(old.bills.find(b => b.id === 'gym').status, 'overdue');
});

test('billsFor: quarterly, yearly and set-month bills in the next 12 months, and debts and loans when they are due', () => {
  const r = E.billsFor(c, [], 0, { today: '2026-12-01' });
  const later = r.later.map(b => b.id + ' ' + E.mKey(b.mi));
  assert.deepEqual(later, ['tax 2027-01', 'cloud 2027-03', 'tax 2027-04', 'water 2027-04', 'tax 2027-07', 'tax 2027-10', 'water 2027-10']);
  assert.equal(r.later[0].date, '2027-01-10');
  assert.equal(r.later[0].every, 3);
  assert.equal(r.later.find(b => b.id === 'water').times, 2);
  const feb = E.billsFor(c, [], 2, { today: '2026-12-01' });
  assert.ok(ids(feb.bills).includes('aunt'));
  assert.equal(feb.bills.find(b => b.id === 'aunt').kind, 'debt');
  assert.equal(feb.bills.find(b => b.id === 'aunt').date, '2027-02-03');
  // the loan's last payment is in June
  assert.ok(ids(E.billsFor(c, [], 6, {}).bills).includes('car'));
  assert.ok(!ids(E.billsFor(c, [], 7, {}).bills).includes('car'));
});

test('billsFor: totals per month and for the next 12 months; subscriptions a month and a year', () => {
  const r = E.billsFor(c, [], 0, { today: '2026-12-01' });
  assert.equal(r.months.length, 12);
  assert.equal(r.months[0].total, r.total);
  const monthly = 1200 + 132 + 13.99 + 30;
  // Jan 2027: monthly bills + loan + car tax
  assert.equal(r.months[1].total, Math.round((monthly + 250 + 240) * 100) / 100);
  // Feb: + the debt to Aunt Mia
  assert.equal(r.months[2].total, Math.round((monthly + 250 + 500) * 100) / 100);
  const expectYear = monthly * 12 + 250 * 7 + 500 + 240 * 4 + 99 + 60 * 2;
  assert.ok(Math.abs(r.year.total - expectYear) < 0.02, r.year.total + ' vs ' + expectYear);
  assert.equal(r.year.months, 12);
  // subscriptions: Netflix and the gym every month, cloud storage once a year
  const subs = Object.fromEntries(r.subs.map(s => [s.id, s]));
  assert.deepEqual(Object.keys(subs).sort(), ['cloud', 'gym', 'net']);
  assert.equal(subs.net.monthly, 13.99);
  assert.equal(subs.net.yearly, 167.88);
  assert.equal(subs.cloud.monthly, 8.25);
  assert.equal(subs.cloud.yearly, 99);
  assert.equal(r.subsYear, Math.round((167.88 + 360 + 99) * 100) / 100);
  assert.equal(r.subsMonthly, Math.round((13.99 + 30 + 8.25) * 100) / 100);
  // near the end of the plan the year is shorter
  const end = E.billsFor(c, [], 20, {});
  assert.equal(end.year.months, 4);
});

test('billsFor: yearly increase, a month outside the plan and an empty plan', () => {
  const p = planOf({ startMonth: '2026-12', horizon: 24 }, [{ id: 'r', kind: 'expense', name: 'Rent', amount: 1000, day: 1, growth: 3, growthMonth: 1 }]);
  assert.equal(E.billsFor(p, [], 0, {}).bills[0].amount, 1000);
  assert.equal(E.billsFor(p, [], 1, {}).bills[0].amount, 1030);
  assert.equal(E.billsFor(p, [], -1, {}).bills.length, 0);
  assert.equal(E.billsFor(p, [], 24, {}).total, 0);
  const empty = E.billsFor(planOf({ startMonth: '2026-12', horizon: 12 }, []), [], 0, {});
  assert.deepEqual([empty.bills.length, empty.total, empty.subs.length, empty.later.length], [0, 0, 0, 0]);
});

test('billsFor: a plan that starts mid-month still shows the whole bill of that month', () => {
  const p = planOf({ startMonth: '2026-12', startDay: 10, horizon: 12 }, [{ id: 'r', kind: 'expense', name: 'Rent', amount: 1000, day: 1 }]);
  const r = E.billsFor(p, [tx('2026-12-01', 'Rent', -1000)], 0, { today: '2026-12-12' });
  assert.equal(r.bills.length, 1);
  assert.equal(r.bills[0].amount, 1000);
  assert.equal(r.bills[0].status, 'paid');
});
