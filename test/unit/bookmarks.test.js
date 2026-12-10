const test = require('node:test');
const assert = require('node:assert');
const E = require('../../src/engine.js');

test('normBookmarks keeps good bookmarks, sorted by date', () => {
  const r = E.normBookmarks([
    { id: 'b', month: '2027-03', day: 5, label: '  Trip  ' },
    { id: 'a', month: '2027-03' },
    { id: 'c', month: '2026-12', day: 31.7 },
  ]);
  assert.deepStrictEqual(r, [{ id: 'c', month: '2026-12', day: 31 }, { id: 'a', month: '2027-03' }, { id: 'b', month: '2027-03', day: 5, label: 'Trip' }]);
});

test('normBookmarks drops bad ones, duplicates and bad days, and cuts labels and the list', () => {
  assert.deepStrictEqual(E.normBookmarks(null), []);
  const r = E.normBookmarks([null, 5, { month: '2027-01' }, { id: 'x', month: '2027-13' }, { id: 'y', month: '2027-1' },
    { id: 'd', month: '2027-01', day: 40, label: 'z'.repeat(60) }, { id: 'd', month: '2027-02' }]);
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].day, undefined);
  assert.strictEqual(r[0].label.length, 40);
  const many = Array.from({ length: 80 }, (_, i) => ({ id: 'k' + i, month: '2027-01', day: 1 + (i % 28) }));
  assert.strictEqual(E.normBookmarks(many).length, 50);
});

test('bookmarks go through the change history', () => {
  const a = E.flattenPlan({ settings: {}, items: [] }), b = E.flattenPlan({ settings: {}, items: [], bookmarks: [{ id: 'k1', month: '2027-01', day: 3, label: 'Pay day' }] });
  const ch = E.diffPlans(a, b);
  assert.match(E.describeChanges(ch, b), /Added the bookmark “Pay day”/);
  assert.deepStrictEqual(E.unflattenPlan(b).bookmarks, [{ id: 'k1', month: '2027-01', day: 3, label: 'Pay day' }]);
});
