// Unit tests for net worth (engine.js: assetValue, compute → assets, debtAll, netWorth).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../../src/engine.js');

const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.5, `${msg || ''} expected ${b}, got ${a}`);
const ST = o => Object.assign({ startMonth: '2026-11', startDay: 1, horizon: 36, openingCurrent: 1000, openingSavings: 4000 }, o || {});

test('an asset grows (or loses value) by its yearly percentage, only while you have it', () => {
  const S = E.mIdx('2026-11');
  const home = { id: 'h', kind: 'asset', name: 'Home', amount: 300000, growth: 3 };
  near(E.assetValue(home, S, S), 300000, 'at the start');
  near(E.assetValue(home, S + 12, S), 309000, 'a year later');
  near(E.assetValue(home, S + 24, S), 318270, 'two years later');
  const car = { id: 'c', kind: 'asset', name: 'Car', amount: 20000, growth: -15, start: '2027-05', end: '2028-05' };
  assert.equal(E.assetValue(car, S, S), 0, 'not yet bought');
  near(E.assetValue(car, S + 6, S), 20000, 'worth its price when you get it');
  near(E.assetValue(car, S + 18, S), 17000, 'a year later, 15% less');
  assert.equal(E.assetValue(car, S + 19, S), 0, 'sold');
  assert.equal(E.assetValue(Object.assign({}, home, { active: false }), S, S), 0, 'switched off');
  assert.equal(E.assetValue({ kind: 'expense', amount: 10 }, S, S), 0, 'not an asset');
});

test('net worth: money plus assets minus all debt, also loans left out of debt totals; assets don’t change the balance', () => {
  const items = [
    { id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24 },
    { id: 'home', kind: 'asset', name: 'Home', amount: 300000, growth: 2 },
    { id: 'mort', kind: 'loan', name: 'Mortgage', mode: 'linear', balance: 240000, rate: 0, start: '2026-11', end: '2046-10', excludeDebt: true },
    { id: 'stu', kind: 'debt', name: 'Study', amount: 5000, plan: 'later' },
  ];
  const c = E.compute(ST(), items);
  const without = E.compute(ST(), items.filter(i => i.kind !== 'asset'));
  assert.deepEqual(c.total, without.total, 'an asset is not money in or out');
  assert.equal(c.hasAssets, true);
  assert.equal(without.hasAssets, false);
  for (const i of [0, 12, 35]) {
    near(c.debtAll[i], c.debt[i] + c.info.mort.bal[i], 'all debt = counted debt + the mortgage, month ' + i);
    near(c.netWorth[i], c.total[i] + c.assets[i] - c.debtAll[i], 'net worth, month ' + i);
  }
  near(c.debt[0], 5000, 'the mortgage is left out of the debt total');
  near(c.debtAll[0], 5000 + 239000, 'but not out of everything you owe (after the first payment of 1,000)');
  near(c.assets[12], 306000, 'the home a year later');
});

test('the balances table has assets, allDebt and netWorth for dashboards', () => {
  const Q = require('../../src/query.js');
  const c = E.compute(ST({ horizon: 12 }), [{ id: 'h', kind: 'asset', name: 'Home', amount: 100000 }, { id: 'd', kind: 'debt', name: 'Loan', amount: 2000, plan: 'later' }]);
  const r = Q.run("SELECT latest(netWorth), latest(assets), latest(allDebt) FROM balances", { c });
  assert.deepEqual(r.values.map(Math.round), [1000 + 4000 + 100000 - 2000, 100000, 2000]);
});
