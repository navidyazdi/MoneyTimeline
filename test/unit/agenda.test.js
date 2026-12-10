// Unit tests for typed dates, tasks and reminders, and the calendar heatmap levels.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../../src/engine.js');

const TODAY = '2026-10-21';
const p = (s, o) => E.parseTypedDate(s, Object.assign({ today: TODAY }, o));

test('typed dates: numbers in the order of the date format, month names, today and tomorrow', () => {
  assert.equal(p('21-10-2026'), '2026-10-21');
  assert.equal(p('21/10/26'), '2026-10-21');
  assert.equal(p('1/2/2026'), '2026-02-01', 'the day comes first: 1 February');
  // the app has one date order, day first: a date that only works month first is refused
  assert.equal(p('10/26/2026'), '');
  assert.equal(p('26/10'), '2026-10-26');
  assert.equal(p('2026-10-21'), '2026-10-21');
  assert.equal(p('20261021'), '2026-10-21');
  assert.equal(p('Oct 21, 2026'), '2026-10-21');
  assert.equal(p('21 October 2026'), '2026-10-21');
  assert.equal(p('21st oct'), '2026-10-21', 'no year: this year');
  assert.equal(p('3 mei'), '2026-05-03', 'Dutch month names');
  assert.equal(p('21-10'), '2026-10-21');
  assert.equal(p('5'), '2026-10-05', 'a day alone: this month');
  assert.equal(p('today'), TODAY);
  assert.equal(p('tomorrow'), '2026-10-22');
  assert.equal(E.parseTypedDate('tomorrow', { today: '2026-12-31' }), '2027-01-01');
});

test('typed dates: what can’t be read gives nothing', () => {
  for (const s of ['', 'foo', '31-02-2026', '32-01-2026', '13/13/2026', 'oct 2026', '2026-13', 'next friday']) assert.equal(p(s), '', s);
  assert.equal(p('oct 2026', { whole: true }), '2026-10', 'a whole month where it is allowed');
});

test('typed months and days of the month', () => {
  assert.equal(p('oct 2026', { kind: 'month' }), '2026-10');
  assert.equal(p('10/2026', { kind: 'month' }), '2026-10');
  assert.equal(p('2027-01', { kind: 'month' }), '2027-01');
  assert.equal(p('march', { kind: 'month' }), '2026-03');
  assert.equal(p('21-10-2026', { kind: 'month' }), '', 'a full date is not a month');
  assert.equal(p('the 5th', { kind: 'dom' }), '5');
  assert.equal(p('31', { kind: 'dom' }), '31');
  assert.equal(p('32', { kind: 'dom' }), '');
});

const ev = o => Object.assign({ kind: 'event', name: 'E', type: 'other' }, o);

test('tasks: open in their window, overdue after it, gone once done (per year for yearly tasks)', () => {
  const tax = ev({ id: 'tax', name: 'Tax return', type: 'task', start: '2026-10-01', end: '2026-10-31' });
  assert.ok(E.isTask(tax));
  assert.ok(E.isTask(ev({ task: true })));
  assert.ok(!E.isTask(ev({})));
  let a = E.attention([tax], TODAY);
  assert.equal(a.length, 1);
  assert.equal(a[0].status, 'open');
  a = E.attention([tax], '2026-11-05');
  assert.equal(a[0].status, 'overdue');
  assert.deepEqual(E.attention([Object.assign({}, tax, { doneOn: ['2026-10-01'] })], TODAY), []);
  // a yearly task done last year is open again this year
  const yearly = Object.assign({}, tax, { start: '2025-10-01', end: '2025-10-31', repeat: 'yearly', doneOn: ['2025-10-01'] });
  a = E.attention([yearly], TODAY);
  assert.equal(a.length, 1);
  assert.equal(a[0].start, '2026-10-01');
  assert.ok(!E.occDone(a[0]));
  // overdue only looks back so far
  assert.deepEqual(E.attention([tax], '2027-06-01'), []);
});

test('reminders: an event shows up from its reminder day; plain events only in the next days', () => {
  const far = ev({ id: 'w', start: '2026-11-20', remind: 30 });
  const plain = ev({ id: 'c', start: '2026-11-20' });
  const a = E.attention([far, plain], TODAY, { days: 14 });
  assert.deepEqual(a.map(x => x.item.id), ['w']);
  assert.ok(a[0].reminded);
  assert.equal(a[0].status, 'soon');
  assert.deepEqual(E.attention([far], '2026-10-20', { days: 14 }), [], 'the day before the reminder starts');
  assert.deepEqual(E.attention([plain], '2026-11-10', { days: 14 }).map(x => x.item.id), ['c']);
  assert.deepEqual(E.attention([ev({ start: '2026-10-20' })], TODAY), [], 'past events are not coming up');
  assert.deepEqual(E.attention([ev({ start: TODAY, remind: 0 })], TODAY).length, 1);
});

test('heatmap levels: nothing is 0, the rest by quartile', () => {
  assert.deepEqual(E.heatLevels([0, 0]), [0, 0]);
  assert.deepEqual(E.heatLevels([0, 10, 20, 30, 40]), [0, 1, 2, 3, 4]);
  assert.deepEqual(E.heatLevels([5, 5, 5]), [1, 1, 1]);
});

test('upcoming: in date order within a month (bug: one-time items came before agenda events of earlier days)', () => {
  const st = E.normSettings({ startMonth: '2026-10', horizon: 6 }, new Date(2026, 9, 1));
  const c = E.compute(st, [
    { id: 'o', kind: 'once', dir: 'in', name: 'Bonus', amount: 900, month: '2026-12', day: 18 },
    { id: 'b', kind: 'event', name: 'Birthday', type: 'birthday', start: '1990-12-03', repeat: 'yearly', cost: 50 },
  ]);
  const dec = c.events.filter(e => e.mi === 2026 * 12 + 11 && e.day).map(e => e.day);
  assert.deepEqual(dec, dec.slice().sort((a, b) => a - b));
});
