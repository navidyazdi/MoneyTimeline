// Unit tests for the screen's logic that needs no browser (src/ui.js).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const U = require('../../src/ui.js');

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b}, got ${a}`);
const overlap = (a, b) => !(a.left + a.width <= b.left || b.left + b.width <= a.left || a.top + a.height <= b.top || b.top + b.height <= a.top);

test('How often in plain words: Every 1st, 2nd every 2 months, no weekend rule', () => {
  assert.deepEqual(U.howOften({ every: 1, day: 1 }), { main: 'Every 1st', note: '' });
  assert.deepEqual(U.howOften({ day: 22 }), { main: 'Every 22nd', note: '' });
  assert.deepEqual(U.howOften({ every: 2, day: 2 }), { main: '2nd every 2 months', note: '' });
  assert.deepEqual(U.howOften({ every: 3, day: 13 }), { main: '13th every 3 months', note: '' });
  assert.deepEqual(U.howOften({ every: 12, day: 31 }), { main: '31st, once a year', note: '' });
  assert.deepEqual(U.howOften({ every: 1 }), { main: 'Monthly', note: '' });
  assert.deepEqual(U.howOften({ every: 6 }), { main: 'Twice a year', note: '' });
  assert.deepEqual(U.howOften({ every: 1, day: 3, months: ['Jan', 'Jul'] }), { main: '2× a year', note: 'the 3rd of Jan, Jul' });
  assert.deepEqual(U.howOften({ every: 7, day: 5 }), { main: 'Every 5th', note: '' }, 'an unknown frequency counts as monthly');
});

test('How far a day or month is from today: Today, 5 days from now, 3 weeks ago, 10 months from now', () => {
  const t = '2026-11-10', w = g => U.fromNow(t, g).text;
  assert.equal(w('2026-11-10'), 'Today');
  assert.equal(w('2026-11-11'), 'Tomorrow');
  assert.equal(w('2026-11-09'), 'Yesterday');
  assert.equal(w('2026-11-15'), '5 days from now');
  assert.equal(w('2026-10-31'), '10 days ago');
  assert.equal(w('2026-12-01'), '3 weeks from now');
  assert.equal(w('2026-09-20'), '7 weeks ago');
  assert.equal(w('2027-09-23'), '10 months from now');
  assert.equal(w('2028-11-10'), '24 months from now');
  assert.equal(w('2025-11-10'), '12 months ago');
  assert.equal(w('2026-11'), 'This month');
  assert.equal(w('2026-12'), 'Next month');
  assert.equal(w('2026-10'), 'Previous month');
  assert.equal(w('2027-09'), '10 months from now');
  assert.equal(w('2026-07'), '4 months ago');
  assert.equal(U.fromNow(t, '2027-09-23').dir, 1);
  assert.equal(U.fromNow(t, '2026-11-10').dir, 0);
  assert.equal(U.fromNow(t, '2026-07').dir, -1);
  assert.equal(U.fromNow('', '2026-07'), null);
  // across a change to summer time the days still count whole (UTC)
  assert.equal(w('2027-03-30'), '5 months from now');
});

test('chart scales: round steps that cover the numbers', () => {
  assert.deepEqual(U.niceDomain(0, 9500, 5), { lo: 0, hi: 10000, ticks: [0, 2000, 4000, 6000, 8000, 10000] });
  assert.deepEqual(U.niceDomain(-1200, 3400, 4), { lo: -2000, hi: 4000, ticks: [-2000, 0, 2000, 4000] });
  const flat = U.niceDomain(50, 50, 4);   // nothing changes: still a scale
  assert.ok(flat.hi > flat.lo && flat.ticks.length >= 2);
  const d = U.niceDomain(0.3, 7.9, 4);
  assert.ok(d.lo <= 0.3 && d.hi >= 7.9 && d.ticks.every((t, i) => !i || t > d.ticks[i - 1]));
});

test('the flow chart: money in on the left, out on the right, what is left over (or taken from your balance) as the last node', () => {
  const lay = U.flowLayout([{ label: 'Salary', v: 3000 }, { label: 'Rent', v: -1200 }, { label: 'Food', v: -400 }, { label: 'Nothing', v: 0 }], 800, 300);
  assert.deepEqual(lay.left.map(n => n.label), ['Salary']);
  assert.deepEqual(lay.right.map(n => [n.label, n.v, !!n.rest]), [['Rent', 1200, false], ['Food', 400, false], ['Left over', 1400, true]]);
  assert.equal(lay.total, 3000);
  // each side fills the chart's height, top to bottom, in order
  for (const side of [lay.left, lay.right]) {
    side.forEach((n, i) => { if (i) assert.ok(n.y > side[i - 1].y); });
    const last = side[side.length - 1];
    assert.ok(Math.abs(last.y + last.h - (lay.h - 4)) < 0.01);
  }
  // the bands from the right side start one after the other along the whole middle bar
  const outs = lay.bands.filter(b => b.from > lay.mid.x), km = lay.mid.h / lay.total;
  outs.forEach((b, i) => { if (i) assert.ok(Math.abs(b.ya - (outs[i - 1].ya + outs[i - 1].node.v * km)) < 0.01); });
  const lastOut = outs[outs.length - 1];
  assert.ok(Math.abs(lastOut.ya + lastOut.node.v * km - (lay.mid.y + lay.mid.h)) < 0.01);
  assert.ok(outs.every(b => b.h <= b.node.h + 1e-9), 'a band is never thicker than its node');
  // more out than in: the difference comes from your balance, on the left
  const short = U.flowLayout([{ label: 'Salary', v: 1000 }, { label: 'Rent', v: -1500 }], 800, 300, { leftOver: 'L', fromBalance: 'From your balance' });
  assert.deepEqual(short.left.map(n => [n.label, n.v]), [['Salary', 1000], ['From your balance', 500]]);
  assert.equal(short.right.length, 1);
  // a tiny group still shows; many groups make the chart taller
  const many = U.flowLayout([{ label: 'In', v: 100000 }].concat(Array.from({ length: 20 }, (_, i) => ({ label: 'c' + i, v: -1 }))), 800, 200);
  assert.ok(many.right.every(n => n.h >= 1.5));
  assert.ok(many.h > 200 && many.grow);
  assert.equal(U.flowLayout([{ label: 'x', v: 0 }], 800, 300), null);
});

test('the tour: a part taller than the screen lights only its top, with the box under it, between header and bottom bar (bug 2026-11-05)', () => {
  const box = { w: 380, h: 210 }, laptop = { top: 64, bottom: 800 }, phone = { top: 59, bottom: 767 };
  // the demo plan's list of regular costs: 3,000 px
  for (const [bars, vw] of [[laptop, 1366], [phone, 375]]) {
    const r = { left: 100, top: bars.top + 18, width: Math.min(890, vw - 30), bottom: bars.top + 18 + 3000, height: 3000 };
    const p = U.tourPlacement({ r, box, bars, vw });
    const boxRect = { left: p.box.left, top: p.box.top, width: box.w, height: box.h };
    assert.ok(!overlap(p.spot, boxRect), 'the box doesn’t cover the lit part');
    assert.ok(p.spot.top >= bars.top, 'the light starts under the header');
    assert.ok(p.box.top >= bars.top + 8 && p.box.top + box.h <= bars.bottom - 8, 'the box is between header and bottom bar');
    assert.ok(p.box.left >= 8 && p.box.left + box.w <= vw - 8 || vw < box.w + 16, 'the box is on screen');
  }
  // a small part in the middle: the box under it, the whole part lit
  const small = U.tourPlacement({ r: { left: 200, top: 300, width: 300, bottom: 360, height: 60 }, box, bars: laptop, vw: 1366 });
  assert.equal(small.spot.height, 72);
  assert.equal(small.box.top, 360 + 6 + 14);
  // near the bottom: the box above it
  const low = U.tourPlacement({ r: { left: 200, top: 700, width: 300, bottom: 760, height: 60 }, box, bars: laptop, vw: 1366 });
  assert.equal(low.box.top, 700 - 6 - 14 - 210);
  // a button in the phone's bottom bar is lit as it is, with the box above it
  const inBar = U.tourPlacement({ r: { left: 219, top: 767, width: 83, bottom: 831, height: 64 }, box, bars: phone, vw: 375, inBar: true });
  assert.equal(inBar.spot.height, 76);
  assert.ok(inBar.box.top + box.h <= 767);
  // scrolling: the middle when the box fits next to the part, else just under the header
  assert.equal(U.tourScrollsToStart(100, 210, laptop), false);
  assert.equal(U.tourScrollsToStart(400, 210, laptop), true);
});

test('your name in the title: Navid’s, James’; in Dutch Navids, Anna’s, Kees’', () => {
  assert.equal(U.possessive('Navid', 'en'), 'Navid’s');
  assert.equal(U.possessive('James', 'en'), 'James’');
  assert.equal(U.possessive('  Sam ', 'en'), 'Sam’s');
  assert.equal(U.possessive('Navid', 'nl'), 'Navids');
  assert.equal(U.possessive('Anna', 'nl'), 'Anna’s');
  assert.equal(U.possessive('Kees', 'nl'), 'Kees’');
  assert.equal(U.possessive('', 'en'), '');
});

test('Settings’ index: the section you read is the last one whose top passed the header; at the very end the last one', () => {
  assert.equal(U.activeSection([120, 500, 900], 100, false), 0);
  assert.equal(U.activeSection([-400, 130, 700], 100, false), 1);
  assert.equal(U.activeSection([-900, -300, 500], 100, true), 2);
  assert.equal(U.activeSection([], 100, false), -1);
});

test('the Add menu: the standard items, or the ones you chose (unknown ids left out); the rest is for under the +', () => {
  const items = [{ id: 'a', on: true }, { id: 'b', on: true }, { id: 'c' }, { id: 'p', when: true }];
  let s = U.addMenuSplit(items, null, it => !it.when);
  assert.deepEqual([...s.shown], ['a', 'b']);
  assert.deepEqual(s.main.map(x => x.id), ['a', 'b']);
  assert.deepEqual(s.more.map(x => x.id), ['c'], 'People’s item only when People is on');
  s = U.addMenuSplit(items, ['c', 'gone', 'a'], () => true);
  assert.deepEqual([...s.shown], ['c', 'a']);
  assert.deepEqual(s.main.map(x => x.id), ['a', 'c']);
  assert.deepEqual(s.more.map(x => x.id), ['b', 'p']);
  assert.deepEqual([...U.addMenuSplit(items, [], () => true).shown], [], 'you can hide everything');
});

test('flip clock: splits a time into days, hours, minutes, seconds and finds the digits that change', () => {
  const t = (2 * 86400 + 9 * 3600 + 14 * 60 + 9) * 1000;
  assert.deepEqual(U.clockUnits(t), [['d', '02'], ['h', '09'], ['m', '14'], ['s', '09']]);
  assert.deepEqual(U.clockUnits(-5000), [['d', '00'], ['h', '00'], ['m', '00'], ['s', '00']], 'never below zero');
  assert.deepEqual(U.changedDigits('09', '08'), [1]);
  assert.deepEqual(U.changedDigits('10', '09'), [0, 1]);
  assert.deepEqual(U.changedDigits('59', '59'), []);
});

test('matchesSearch: no case, no accents, every word must be there, empty matches all', () => {
  assert.equal(U.matchesSearch('Café Zürich  €40,00', 'cafe zurich'), true);
  assert.equal(U.matchesSearch('Gym towels', 'GYM tow'), true);
  assert.equal(U.matchesSearch('Gym towels', 'gym water'), false);
  assert.equal(U.matchesSearch('Rent 21/10/2026', '21/10'), true);
  assert.equal(U.matchesSearch('anything', ''), true);
  assert.equal(U.matchesSearch('anything', '   '), true);
  assert.equal(U.matchesSearch(null, 'x'), false);
});

test('the day-by-day chart: zooming in and out around a point, moving along, and a window around a day, all inside the plan', () => {
  // 100 days, showing 40..59 (20 days): zoom in around the middle, then out
  assert.deepEqual(U.zoomWindow(40, 59, 100, 0.5, 0.5), [45, 54]);
  assert.deepEqual(U.zoomWindow(40, 59, 100, 2, 0.5), [30, 69]);
  // around the mouse at the left edge: the left edge stays
  assert.deepEqual(U.zoomWindow(40, 59, 100, 0.5, 0), [40, 49]);
  // never fewer than 7 days, never more than the plan, never outside it
  assert.deepEqual(U.zoomWindow(45, 54, 100, 0.1, 0.5), [47, 53]);
  assert.deepEqual(U.zoomWindow(0, 99, 100, 3, 0.5), [0, 99]);
  assert.deepEqual(U.zoomWindow(90, 99, 100, 2, 1), [80, 99]);
  // moving along
  assert.deepEqual(U.panWindow(40, 59, 100, 15), [55, 74]);
  assert.deepEqual(U.panWindow(40, 59, 100, 90), [80, 99]);
  assert.deepEqual(U.panWindow(40, 59, 100, -90), [0, 19]);
  // around a day: as wide as asked, moved inside the plan at its ends
  assert.deepEqual(U.windowAround(50, 100, 10, 10), [40, 60]);
  assert.deepEqual(U.windowAround(2, 100, 10, 10), [0, 20]);
  assert.deepEqual(U.windowAround(98, 100, 10, 10), [79, 99]);
  assert.deepEqual(U.windowAround(5, 8, 10, 10), [0, 7]);
});

test('rowHeat: square-root level per row, relative to the largest of the same direction', () => {
  const lv = U.rowHeat([{ amount: 100, dir: 'out' }, { amount: 25, dir: 'out' }, { amount: 0, dir: 'out' }, { amount: -400, dir: 'out' }]);
  assert.deepEqual(lv, [0.5, 0.25, 0, 1]);
  assert.deepEqual(U.rowHeat([]), []);
});

test('rowHeat: money in gets no level with fewer than 4 income rows, and is scaled apart from money out', () => {
  const few = U.rowHeat([{ amount: 3000, dir: 'in' }, { amount: 2000, dir: 'in' }, { amount: 3000, dir: 'in' }, { amount: 50, dir: 'out' }]);
  assert.deepEqual(few, [0, 0, 0, 1]);
  const four = U.rowHeat([{ amount: 400, dir: 'in' }, { amount: 100, dir: 'in' }, { amount: 100, dir: 'in' }, { amount: 0, dir: 'in' }, { amount: 50, dir: 'out' }]);
  assert.deepEqual(four, [1, 0.5, 0.5, 0, 1]);
});

test('hide amounts: money is found by its shape, dates and percentages are not', () => {
  const yes = ['−€1,234.56', '-€5', '+$5', '€12.3K', '€1.2M', '1.234 €', '1 234,50 €', '£950', '€ 40', '12 kr', '1.234,56 CHF'];
  yes.forEach(s => assert.equal(U.isAmountText(s, ['kr', 'CHF']), true, s));
  ['21 Oct 2026', '89% of income', '12 months', '3 days', 'Rent', '2026-11-07', '€', 'abc1234'].forEach(s => assert.equal(U.isAmountText(s), false, s));
  assert.deepEqual(U.splitAmounts('Balance −€1,234.56 on 5 May'), [{ text: 'Balance ', amt: false }, { text: '−€1,234.56', amt: true }, { text: ' on 5 May', amt: false }]);
  assert.deepEqual(U.splitAmounts('€10 to €20').filter(p => p.amt).map(p => p.text), ['€10', '€20']);
  assert.equal(U.isAmountText('12 kr'), false);
});

test('dropdowns: the search keeps options whose label or group matches, in order', () => {
  const opts = [{ label: 'Euro', group: 'Europe' }, { label: 'Zloty', group: 'Europe' }, { label: 'Dollar', group: 'Americas' }, { label: 'Café', group: '' }];
  assert.equal(U.filterSelectOptions(opts, '').length, 4);
  assert.deepEqual(U.filterSelectOptions(opts, 'doll').map(o => o.label), ['Dollar']);
  assert.deepEqual(U.filterSelectOptions(opts, 'europe').map(o => o.label), ['Euro', 'Zloty']);
  assert.deepEqual(U.filterSelectOptions(opts, 'cafe').map(o => o.label), ['Café']);
  assert.deepEqual(U.filterSelectOptions(opts, 'nothing'), []);
});

test('dropdowns: next enabled option skips disabled ones and does not wrap', () => {
  const o = [{ disabled: true }, {}, { disabled: true }, {}, {}];
  assert.equal(U.nextEnabledIndex(o, -1, 1), 1);
  assert.equal(U.nextEnabledIndex(o, 1, 1), 3);
  assert.equal(U.nextEnabledIndex(o, 4, 1), -1);
  assert.equal(U.nextEnabledIndex(o, 3, -1), 1);
  assert.equal(U.nextEnabledIndex(o, 1, -1), -1);
  assert.equal(U.nextEnabledIndex(o, o.length, -1), 4);
});

test('dropdowns: type-ahead jumps to the next option starting with the letters, wrapping around', () => {
  const o = [{ label: 'Monthly' }, { label: 'Every 2 months' }, { label: 'Yearly' }, { label: 'Every year', disabled: true }, { label: 'Euro' }];
  assert.equal(U.typeAheadIndex(o, 'y', -1), 2);
  assert.equal(U.typeAheadIndex(o, 'e', 0), 1);
  assert.equal(U.typeAheadIndex(o, 'e', 1), 4);     // the disabled one is skipped
  assert.equal(U.typeAheadIndex(o, 'e', 4), 1);     // wraps
  assert.equal(U.typeAheadIndex(o, 'ee', 1), 4);    // the same letter again walks on
  assert.equal(U.typeAheadIndex(o, 'eu', 1), 4);
  assert.equal(U.typeAheadIndex(o, 'ev', 1), 1);    // keeps the current one while it still matches
  assert.equal(U.typeAheadIndex(o, 'q', 0), -1);
  assert.equal(U.typeAheadIndex(o, '', 0), -1);
});

test('Cash flow chart layout: columns fill the height on one scale, nothing overlaps, bands match the money', () => {
  const E = require('../../src/engine.js');
  const c = E.compute(E.normSettings({ startMonth: '2026-10', horizon: 12 }, new Date(2026, 9, 20)), [
    { id: 'a', kind: 'income', name: 'Salary', amount: 3000 }, { id: 'b', kind: 'income', name: 'Rent from room', amount: 500 },
    { id: 'r', kind: 'expense', name: 'Rent', amount: 1200, category: 'Housing' }, { id: 'e', kind: 'expense', name: 'Energy', amount: 150, category: 'Housing' },
    { id: 'g', kind: 'expense', name: 'Groceries', amount: 600, category: 'Groceries' }, { id: 'n', kind: 'expense', name: 'Netflix', amount: 14, category: 'Subscriptions' },
    { id: 's', kind: 'saving', name: 'To savings', amount: 500 },
  ]);
  const tree = E.flowTree(E.flowBetween(c, '2026-11-01', '2026-11-30'), 'category');
  const L = U.sankeyLayout(tree, 900, 400);
  assert.equal(L.last, 3);
  const cols = [0, 1, 2, 3].map(k => L.nodes.filter(n => n.col === k).sort((a, b) => a.y - b.y));
  cols.forEach((col, k) => {
    col.forEach((n, i) => {
      assert.ok(n.y >= 0 && n.y + n.h <= L.H + 0.01, `${n.label} inside the chart`);
      assert.ok(n.x >= 0 && n.x + n.w + 100 <= 900, `${n.label} leaves room for its label`);
      if (i) assert.ok(n.y >= col[i - 1].y + col[i - 1].h - 0.01, `${n.label} under ${col[i - 1].label} in column ${k}`);
    });
  });
  const mid = cols[1][0];
  assert.equal(mid.id, 'in');
  near(Math.max(...cols.map(col => col.reduce((a, n) => a + n.h, 0) + 8 * (col.length - 1))), 400, 0.5, 'the fullest column fills the height');
  // every band is as wide as its money; the bands leaving a node cover it from top to bottom
  L.links.forEach(l => near(l.h, l.value * L.k, 0.01));
  const leaving = L.links.filter(l => l.s === 'in').sort((a, b) => a.ys - b.ys);
  near(leaving[0].ys, mid.y, 0.01); near(leaving[leaving.length - 1].ys + leaving[leaving.length - 1].h, mid.y + mid.h, 0.5);
  // children sit next to their parent where they can
  const housing = L.nodes.find(n => n.label === 'Housing'), kids = L.nodes.filter(n => n.parent === housing.id);
  assert.deepEqual(kids.map(n => n.label), ['Rent', 'Energy']);
  assert.ok(Math.abs((kids[0].y + kids[1].y + kids[1].h) / 2 - (housing.y + housing.h / 2)) < 20, 'centred on Housing');
  // big nodes get two label lines, a tiny one none (its tooltip says it)
  assert.equal(mid.lines, 2);
  assert.equal(L.nodes.find(n => n.label === 'Netflix').lines, 0);
  assert.ok(L.links.every(l => /^M[\d.]+,[\d.]+C/.test(l.path)));
  assert.equal(U.sankeyLayout({ nodes: [], links: [] }, 900, 400), null);
});

// several accounts (0.34): the balance chart can show each account as its own line
test('balance chart lines: the two totals, or each account of a kind that has more than one, dashed after the first', () => {
  const c = {
    accts: [{ id: 'a', name: 'Mine', type: 'current' }, { id: 'j', name: 'Joint', type: 'current' }, { id: 's', name: 'Savings', type: 'savings' }],
    openAcct: { a: 100, j: 50, s: 1000 }, acctBal: { a: [110, 120], j: [40, 30], s: [1000, 1010] },
    openCur: 150, current: [150, 150], openSav: 1000, savings: [1000, 1010],
  };
  assert.equal(U.hasEachAccount(c), true);
  const two = U.balanceLines(c, false);
  assert.deepEqual(two.map(l => [l.key, l.label, l.own, l.vals]), [['current', 'Current account', false, [150, 150, 150]], ['savings', 'Savings', false, [1000, 1000, 1010]]]);
  const each = U.balanceLines(c, true);
  // one savings account: its kind stays one line, with the words of the app (not a name you typed)
  assert.deepEqual(each.map(l => [l.key, l.label, l.type, l.own, l.dash, l.vals]), [
    ['acct:a', 'Mine', 'current', true, '', [100, 110, 120]],
    ['acct:j', 'Joint', 'current', true, '6 4', [50, 40, 30]],
    ['savings', 'Savings', 'savings', false, '', [1000, 1000, 1010]],
  ]);
  // the accounts add up to the total of their kind, month by month
  [0, 1, 2].forEach(p => assert.equal(each[0].vals[p] + each[1].vals[p], two[0].vals[p]));
  // a plan with one account of each kind (or none listed): nothing to split
  const plain = { accts: [{ id: 'current', name: 'Current account', type: 'current' }, { id: 'savings', name: 'Savings', type: 'savings' }], openCur: 1, current: [2], openSav: 3, savings: [4] };
  assert.equal(U.hasEachAccount(plain), false);
  assert.equal(U.hasEachAccount({}), false);
  assert.deepEqual(U.balanceLines(plain, true).map(l => l.key), ['current', 'savings']);
  // a fifth account of a kind gets the dashes again from the start
  const many = { accts: [0, 1, 2, 3, 4].map(k => ({ id: 'c' + k, name: 'C' + k, type: 'current' })), openAcct: {}, acctBal: {}, current: [], savings: [] };
  assert.deepEqual(U.balanceLines(many, true).filter(l => l.type === 'current').map(l => l.dash), ['', '6 4', '2 3', '9 3 2 3', '']);
});
