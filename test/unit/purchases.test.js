// 0.33: purchases, a one-time item with details and receipts (engine.js: normPurchase, purchaseStatus, purchaseEvents)
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const E = require('../../src/engine.js');

const buy = (id, purchase, more) => Object.assign({ id, kind: 'once', dir: 'out', name: 'Washing machine', amount: 499, month: '2026-12', day: 17, purchase }, more || {});

test('normPurchase keeps what a purchase may hold and drops the rest', () => {
  assert.deepStrictEqual(E.normPurchase({ store: '  Electro\n World ', notes: ' Serial WM-2041\r\nBlue ', warrantyUntil: '2028-12-17', returnBy: '2027-01-16', files: ['r1abc23', 'r1abc23', 'r9zz99x'] }),
    { store: 'Electro World', notes: 'Serial WM-2041\nBlue', warrantyUntil: '2028-12-17', returnBy: '2027-01-16', files: ['r1abc23', 'r9zz99x'] });
  // empty details are still a purchase
  assert.deepStrictEqual(E.normPurchase({}), {});
  // not a purchase at all
  assert.strictEqual(E.normPurchase(null), null);
  assert.strictEqual(E.normPurchase('yes'), null);
  assert.strictEqual(E.normPurchase([1]), null);
  // the wrong types, days that don't exist, ids that could point anywhere
  assert.deepStrictEqual(E.normPurchase({ store: 42, notes: {}, warrantyUntil: '2027-02-30', returnBy: '17-12-2026', files: ['../../etc/passwd', 'ok_id-1', 5, 'a b c d e f', 'x'.repeat(65), 'short'] }), { files: ['ok_id-1'] });
  // long text is cut, and at most 20 receipts
  const p = E.normPurchase({ store: 'S'.repeat(200), notes: 'N'.repeat(5000), files: Array.from({ length: 30 }, (_, i) => 'file' + String(i).padStart(3, '0')) });
  assert.strictEqual(p.store.length, 80);
  assert.strictEqual(p.notes.length, 1000);
  assert.strictEqual(p.files.length, E.MAX_PURCHASE_FILES);
  // control characters in a note become spaces; its lines stay
  assert.strictEqual(E.normPurchase({ notes: 'a\u0000b\nc' }).notes, 'a b\nc');
});

test('isPurchase: only a one-time item with purchase details', () => {
  assert.strictEqual(E.isPurchase(buy('a', {})), true);
  assert.strictEqual(E.isPurchase(buy('a', undefined)), false);
  assert.strictEqual(E.isPurchase({ id: 'b', kind: 'expense', purchase: {} }), false);
  assert.strictEqual(E.isPurchase(buy('a', [])), false);
});

test('purchaseStatus: the warranty and the return window, ok, soon or ended', () => {
  const it = buy('a', { warrantyUntil: '2027-01-10', returnBy: '2026-12-20' });
  assert.deepStrictEqual(E.purchaseStatus(it, '2026-12-17'), { warranty: { until: '2027-01-10', days: 24, state: 'soon' }, ret: { by: '2026-12-20', days: 3, state: 'soon' } });
  const later = E.purchaseStatus(it, '2026-12-21');
  assert.strictEqual(later.ret.state, 'ended');
  assert.strictEqual(later.ret.days, -1);
  assert.strictEqual(E.purchaseStatus(buy('b', { warrantyUntil: '2029-01-01', returnBy: '2027-01-30' }), '2026-12-17').warranty.state, 'ok');
  assert.strictEqual(E.purchaseStatus(buy('b', { returnBy: '2026-12-24' }), '2026-12-17').ret.state, 'soon');   // a week: soon
  assert.strictEqual(E.purchaseStatus(buy('b', { returnBy: '2026-12-25' }), '2026-12-17').ret.state, 'ok');
  assert.strictEqual(E.purchaseStatus(buy('c', { warrantyUntil: '2026-12-17' }), '2026-12-17').warranty.state, 'soon');   // the last day still counts
  assert.deepStrictEqual(E.purchaseStatus(buy('d', {}), '2026-12-17'), {});
  assert.deepStrictEqual(E.purchaseStatus({ id: 'e', kind: 'expense' }, '2026-12-17'), {});
});

test('purchaseEvents: a warranty end and a last day to return become agenda events with a reminder', () => {
  const items = [buy('a', { warrantyUntil: '2028-12-17', returnBy: '2027-01-16' }), buy('off', { warrantyUntil: '2028-01-01' }, { active: false }), buy('none', {}), { id: 'ev', kind: 'event', name: 'Trip', start: '2027-05-01' }];
  const ev = E.purchaseEvents(items);
  assert.deepStrictEqual(ev.map(e => [e.id, e.type, e.start, e.remind, e.src, e.purchaseLabel]), [
    ['pw-a', 'warranty', '2028-12-17', E.PURCHASE_REMIND.warranty, 'a', 'Warranty ends'],
    ['pr-a', 'returnby', '2027-01-16', E.PURCHASE_REMIND.returnby, 'a', 'Last day to return'],
  ]);
  assert.ok(ev.every(e => e.kind === 'event' && e.virtual && e.name === 'Washing machine'));
  // they work like other events: the reminder starts that many days before
  const att = E.attention(items.concat(ev), '2027-01-13', { days: 0 });
  assert.deepStrictEqual(att.map(o => [o.item.id, o.reminded]), [['pr-a', true]]);
  assert.strictEqual(E.attention(items.concat(ev), '2027-01-12', { days: 0 }).length, 0);
  // a month before the warranty ends
  assert.deepStrictEqual(E.attention(items.concat(ev), '2028-11-17', { days: 0 }).map(o => o.item.id), ['pw-a']);
});

test('purchaseFileIds: every receipt the plans still point to', () => {
  const main = [buy('a', { files: ['r1abc23', 'r2abc23'] }), buy('b', {})];
  const sc = [buy('a', { files: ['r1abc23'] }), buy('c', { files: ['r3abc23'] }), { id: 'x', kind: 'expense', purchase: { files: ['r4abc23'] } }];
  assert.deepStrictEqual([...E.purchaseFileIds([main, sc, null])].sort(), ['r1abc23', 'r2abc23', 'r3abc23']);
});

test('change history: a purchase is named as one, and its details as purchase details', () => {
  const before = E.flattenPlan({ settings: {}, items: [] });
  const added = E.flattenPlan({ settings: {}, items: [buy('a', { store: 'Electro World' })] });
  assert.strictEqual(E.describeChanges(E.diffPlans(before, added), added), 'Added purchase “Washing machine”');
  const changed = E.flattenPlan({ settings: {}, items: [buy('a', { store: 'Electro World', warrantyUntil: '2028-12-17' })] });
  assert.strictEqual(E.describeChanges(E.diffPlans(added, changed), changed), 'Changed “Washing machine”: purchase details');
});
