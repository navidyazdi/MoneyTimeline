// Savings goals that follow an account (0.41): their progress comes from the real balance of the savings account they
// are kept in, shared out over the goals in deadline order; bank transactions of that account move it on.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../../src/engine.js');

const near = (a, b, msg) => assert.ok(Math.abs(a - b) <= 0.01, `${msg || ''} expected ${b}, got ${a}`);
const NOW = new Date(2026, 9, 20);
const ACCTS = [
  { id: 'c1', name: 'Everyday', type: 'current', opening: 2500 },
  { id: 's1', name: 'Rainy day', type: 'savings', opening: 6000 },
  { id: 's2', name: 'Goals', type: 'savings', opening: 3000 },
];
const BASE = { startMonth: '2026-10', startDay: 1, horizon: 24, accounts: ACCTS };
const plan = (items, s) => { const st = E.normSettings(Object.assign({}, BASE, s || {}), NOW); return { st, c: E.compute(st, items) }; };
const INCOME = { id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24 };
const car = extra => Object.assign({ id: 'car', kind: 'goal', name: 'Car', target: 2000, deadline: '2027-03', toAccount: 's2', follow: true }, extra || {});
const trip = extra => Object.assign({ id: 'trip', kind: 'goal', name: 'Trip', target: 4000, deadline: '2027-09', toAccount: 's2', follow: true }, extra || {});

test('follow: a goal without it keeps using what you typed', () => {
  const { c } = plan([INCOME, car({ follow: undefined, have: 500 })]);
  assert.equal(c.info.car.have, 500);
  assert.equal(c.info.car.follow, undefined);
  assert.deepEqual(E.followHave(E.normSettings(BASE, NOW), [car({ follow: false })]), {});
});

test('follow: the account balance is shared out in order of the deadlines, each up to its target', () => {
  const { st, c } = plan([INCOME, trip({ have: 999 }), car()]);
  // the account has 3000: the car (deadline first) gets its whole 2000, the trip the 1000 left
  assert.deepEqual(E.followHave(st, [INCOME, trip(), car()]), { car: 2000, trip: 1000 });
  assert.equal(c.info.car.have, 2000);
  assert.equal(c.info.car.follow, 's2');
  assert.equal(c.info.trip.have, 1000);   // not the 999 typed
  // the car is reached already: nothing more to set aside for it; the trip needs 3000 over 12 months
  assert.equal(c.info.car.per * c.info.car.contrib.reduce((a, v) => a + v, 0), 0);
  assert.equal(c.info.car.reachedMi, c.S);
  near(c.info.trip.per, 250);
});

test('follow: a goal in another account or past its deadline takes no share, and an inactive one keeps its own', () => {
  const st = E.normSettings(BASE, NOW);
  const items = [car({ toAccount: 's1' }), trip(), car({ id: 'old', deadline: '2026-06' }), car({ id: 'off', active: false, have: 10 })];
  assert.deepEqual(E.followHave(st, items), { car: 2000, trip: 3000 });
  const c = E.compute(st, items);
  assert.equal(c.info.off.have, 10);
});

test('follow: without settings.accounts the main savings account is followed', () => {
  const st = E.normSettings({ startMonth: '2026-10', horizon: 12, openingCurrent: 1000, openingSavings: 1500 }, NOW);
  assert.deepEqual(E.followHave(st, [car()]), { car: 1500 });   // toAccount 's2' doesn't exist: the main savings
});

test('goalReal: without bank transactions it is the plan itself', () => {
  const items = [INCOME, car(), trip()];
  const { st, c } = plan(items);
  const r = E.goalReal(st, items, c, [], '2026-10-20');
  assert.equal(r.trip.bank, 0);
  assert.equal(r.trip.date, '2026-10-01');
  assert.equal(r.trip.amount, 1000);
  near(r.trip.diff, 0);
  r.trip.progress.forEach((p, i) => near(p, c.info.trip.progress[i], `month ${i}:`));
  assert.equal(r.trip.short, 0);
});

test('goalReal: bank transactions of the account move its real balance; the plan takes over after them', () => {
  const items = [INCOME, car(), trip()];
  const { st, c } = plan(items);
  const txns = [
    { date: '2026-09-30', amount: 400, acct: 's2' },     // before the plan start: already in the balance
    { date: '2026-10-31', amount: 250, acct: 's2' },     // the trip's October contribution
    { date: '2026-11-15', amount: -600, acct: 's2' },    // money taken out
    { date: '2026-11-16', amount: 999, acct: 's1' },     // another account
    { date: '2026-11-17', amount: 999 },                 // the main current account
    { date: '2026-12-05', amount: 999, acct: 's2' },     // after today: not yet
  ];
  const r = E.goalReal(st, items, c, txns, '2026-11-20');
  // 3000 + 250 − 600 = 2650: the car keeps 2000, the trip has 650
  assert.equal(r.trip.date, '2026-11-15');
  assert.equal(r.trip.bank, 2);
  near(r.car.amount, 2000);
  near(r.trip.amount, 650);
  // the plan expected 1250 for the trip by then (1000 + October's 250; November's comes at the end of the month)
  near(r.trip.planned, 1250);
  near(r.trip.diff, -600);
  near(r.trip.progress[0], 1250, 'October, real:');
  near(r.trip.progress[1], 900, 'November: 650 + its 250 still to come');
  near(r.trip.progress[2], 1150);
  // 650 + November's 250 + 10 × 250 (December to September) = 3400: 600 short
  near(r.trip.achieved, 3400);
  near(r.trip.short, 600);
  // its share at month ends, also before the plan start, from the first transaction on
  near(r.trip.at(c.S - 1), 1000, 'the end of September is the balance on the start: 3000 − 2000');
  near(r.trip.at(c.S), 1250);
  near(r.trip.at(c.S + 1), 650);
  assert.equal(r.trip.at(c.S + 2), null);
  assert.equal(r.trip.at(c.S - 2), null);
});

test('goalReal: a goal reached for real says so', () => {
  const items = [INCOME, car()];
  const { st, c } = plan(items, { accounts: ACCTS.map(a => a.id === 's2' ? Object.assign({}, a, { opening: 500 }) : a) });
  near(c.info.car.have, 500);
  const r = E.goalReal(st, items, c, [{ date: '2026-10-10', amount: 1600, acct: 's2' }], '2026-10-20');
  near(r.car.amount, 2000);
  assert.equal(r.car.reachedMi, c.S);
  assert.equal(r.car.short, 0);
});

test('follow: a check-in keeps have up to date, so switching it off later still works', () => {
  const items = [INCOME, trip()];
  const { st, c } = plan(items);
  const res = E.applyCheckin(st, items, c, '2026-11-01', { cur: 2000, sav: 9000, accts: { c1: 2000, s1: 6000, s2: 3500 } }, '2026-11-01T10:00:00Z');
  const t = res.items.find(x => x.id === 'trip');
  assert.equal(t.follow, true);
  near(t.have, 3083.33);   // 3000 + October's (4000 − 3000) / 12
  const c2 = E.compute(res.settings, res.items);
  near(c2.info.trip.have, 3500, 'the new balance of the account');
});
