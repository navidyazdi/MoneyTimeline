// Unit tests for the change history (event log): recording, replaying, undoing and describing changes.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../../src/engine.js');
const D = require('../../src/demo.js');

const NOW = new Date(2026, 9, 21);
// compare plans without caring about the order of items and transactions
const norm = p => {
  const byId = a => (a || []).slice().sort((x, y) => String(x.id).localeCompare(String(y.id)));
  return JSON.stringify({
    settings: Object.keys(p.settings || {}).sort().map(k => [k, p.settings[k]]),
    items: byId(p.items),
    scenarios: (p.scenarios || []).map(s => ({ id: s.id, name: s.name, color: s.color, settings: Object.keys(s.settings || {}).sort().map(k => [k, s.settings[k]]), items: byId(s.items) })),
    txns: byId((p.actuals || {}).txns), rules: (p.actuals || {}).rules || [],
  });
};
const demo = () => { const p = D.plan(NOW); p.settings = E.normSettings(p.settings, NOW); p.scenarios.forEach(s => { s.settings = E.normSettings(s.settings, NOW); }); return p; };
const copy = x => JSON.parse(JSON.stringify(x));

// every kind of edit the app makes, as plain functions on a plan
const EDITS = {
  'change an amount': p => { const g = p.items.find(i => i.id === 'demo-groceries'); g.amount = g.amount === 1111 ? 1200 : 1111; },
  'delete an item': p => { p.items = p.items.filter(i => i.id !== 'demo-gym'); },
  'add an item': p => { const id = 'new' + p.items.length; p.items.push({ id, kind: 'expense', name: 'Piano lessons', amount: 90, category: 'Children', active: true }); },
  'switch an item off': p => { p.items.find(i => i.id === 'demo-streaming').active = false; },
  'change the starting point': p => { p.settings.openingCurrent = 999; },
  'rename a scenario': p => { if (p.scenarios[0]) p.scenarios[0].name = 'Faster kitchen'; },
  'change a scenario color': p => { if (p.scenarios[1]) p.scenarios[1].color = 'blue'; },
  'change an item inside a scenario': p => { const k = p.scenarios[0] && p.scenarios[0].items.find(i => i.id === 'demo-kitchen'); if (k) k.extraMonthly = (k.extraMonthly || 0) + 150; },
  'delete a scenario': p => { p.scenarios.splice(1, 1); },
  'create a scenario': p => { p.scenarios.push({ id: 'scX' + p.scenarios.length + p.items.length, name: 'New job', color: 'pink', settings: copy(p.settings), items: copy(p.items) }); },
  'import bank transactions': p => { const n = p.actuals.txns.length; p.actuals.txns.push({ id: 'x1-' + n, date: '2026-10-02', amount: -12, desc: 'Bakery', cat: 'Groceries' }, { id: 'x2-' + n, date: '2026-10-03', amount: -8, desc: 'Coffee', cat: '' }); },
  'categorize a transaction': p => { if (p.actuals.txns[0]) p.actuals.txns[0].cat = p.actuals.txns[0].cat === 'Housing' ? 'Gifts' : 'Housing'; },
  'remove all transactions': p => { p.actuals.txns = []; },
  'add a rule': p => { p.actuals.rules.push({ word: 'bakery', cat: 'Groceries' }); },
  'merge categories': p => { p.items.forEach(i => { if (i.category === 'Going out') i.category = 'Gifts'; }); p.settings.categories = E.renameInCategories(p.settings.categories, 'Going out', 'Gifts'); },
  'check in': p => {
    const st = E.normSettings(p.settings, NOW), c = E.compute(st, p.items);
    const r = E.applyCheckin(st, p.items, c, '2026-10-21', { cur: 4000, sav: 15000, pots: {} }, '2026-10-21T10:00:00Z');
    p.settings = r.settings; p.items = r.items;
  },
};

test('a plan survives being flattened into paths and back', () => {
  const p = demo();
  assert.equal(norm(E.unflattenPlan(E.flattenPlan(p))), norm(p));
  assert.equal(norm(E.unflattenPlan(E.flattenPlan({ settings: {}, items: [] }))), norm({ settings: {}, items: [], scenarios: [], actuals: { txns: [], rules: [] } }));
});

for (const [name, edit] of Object.entries(EDITS)) {
  test(`event for "${name}": replaying gives the new plan, undoing gives the old one`, () => {
    const before = demo(), after = copy(before);
    edit(after);
    const fb = E.flattenPlan(before), fa = E.flattenPlan(after);
    const ch = E.diffPlans(fb, fa);
    assert.ok(ch.length > 0, 'something changed');
    assert.equal(norm(E.unflattenPlan(E.applyChanges(fb, ch, 'after'))), norm(after), 'forwards');
    assert.equal(norm(E.unflattenPlan(E.applyChanges(fa, ch, 'before'))), norm(before), 'backwards');
    // the event survives being saved as JSON (missing values are how "didn't exist" is stored)
    const saved = JSON.parse(JSON.stringify(ch));
    assert.equal(norm(E.unflattenPlan(E.applyChanges(fa, saved, 'before'))), norm(before), 'backwards after saving');
    assert.ok(E.describeChanges(ch).length > 3);
  });
}

test('no changes, no event', () => {
  const f = E.flattenPlan(demo());
  assert.deepEqual(E.diffPlans(f, E.flattenPlan(demo())), []);
});

test('restore to any point in a long history', () => {
  let p = demo();
  const snaps = [];   // the plan right after each event
  let log = [];
  const names = Object.keys(EDITS);
  for (let k = 0; k < 40; k++) {
    const before = E.flattenPlan(p);
    const next = copy(p);
    EDITS[names[(k * 7) % names.length]](next);
    const ch = E.diffPlans(before, E.flattenPlan(next));
    if (!ch.length) continue;
    log.push({ id: 'e' + k, at: new Date(Date.UTC(2026, 9, 21, 10, k * 5)).toISOString(), ch });
    snaps.push(E.flattenPlan(next));
    p = next;
  }
  const now = E.flattenPlan(p);
  snaps.forEach((s, k) => assert.equal(norm(E.unflattenPlan(E.planAt(now, log, k))), norm(E.unflattenPlan(s)), 'after event ' + k));
  assert.equal(norm(E.unflattenPlan(E.planAt(now, log, -1))), norm(demo()), 'before the first event');
});

test('undo is itself an event, so an undo can be undone', () => {
  const p0 = demo(), p1 = copy(p0);
  EDITS['delete an item'](p1);
  const f0 = E.flattenPlan(p0), f1 = E.flattenPlan(p1);
  const ev1 = { ch: E.diffPlans(f0, f1) };
  const f2 = E.applyChanges(f1, ev1.ch, 'before');          // undo
  const ev2 = { ch: E.diffPlans(f1, f2) };
  assert.equal(norm(E.unflattenPlan(f2)), norm(p0));
  const f3 = E.applyChanges(f2, ev2.ch, 'before');          // undo the undo
  assert.equal(norm(E.unflattenPlan(f3)), norm(p1));
});

test('changes are described in plain words', () => {
  const say = name => { const a = demo(), b = copy(a); EDITS[name](b); const fb = E.flattenPlan(b); return E.describeChanges(E.diffPlans(E.flattenPlan(a), fb), fb); };
  assert.equal(say('change an amount'), 'Changed “Groceries”: amount 1050 → 1111');
  assert.equal(say('delete an item'), 'Deleted regular cost “Gym (2 people)”');
  assert.equal(say('add an item'), 'Added regular cost “Piano lessons”');
  assert.equal(say('switch an item off'), 'Switched off “Streaming services”');
  assert.equal(say('change the starting point'), 'Changed current account from 3850 to 999');
  assert.equal(say('rename a scenario'), 'Renamed scenario “Pay off the kitchen loan faster” to “Faster kitchen”');
  assert.equal(say('change a scenario color'), 'Changed the color of “Daycare for both, Sanne works 3.5 days” to blue');
  assert.equal(say('change an item inside a scenario'), 'In “Pay off the kitchen loan faster”: Changed “Kitchen loan”: extra each month 350 → 500');
  assert.equal(say('delete a scenario'), 'Deleted scenario “Daycare for both, Sanne works 3.5 days”');
  assert.equal(say('create a scenario'), 'Created scenario “New job”');
  assert.equal(say('import bank transactions'), 'Imported 2 bank transactions');
  assert.match(say('categorize a transaction'), /^Set the category of .* to Housing$/);
  assert.match(say('remove all transactions'), /^Removed \d+ bank transactions$/);
  assert.equal(say('add a rule'), 'Changed bank rules');
  assert.match(say('check in'), /^Checked in for 2026-10-21/);
  assert.match(say('merge categories'), /Changed|categories/);
});

test('quick edits to the same thing join into one event, and cancel out when undone by hand', () => {
  const at = s => new Date(Date.UTC(2026, 9, 21, 10, 0, s)).toISOString();
  const ev = (b, a, s) => ({ id: 'e' + s, at: at(s), ch: [{ p: 's/openingCurrent', b, a }] });
  let log = E.addEvent([], ev(100, 1, 0));
  log = E.addEvent(log, ev(1, 15, 5));
  log = E.addEvent(log, ev(15, 150, 9));
  assert.equal(log.length, 1);
  assert.deepEqual(log[0].ch, [{ p: 's/openingCurrent', b: 100, a: 150 }]);
  log = E.addEvent(log, ev(150, 100, 20));
  assert.equal(log.length, 0, 'typed back to the original value: nothing changed');
  // a different thing, or much later, is a new event
  log = E.addEvent([ev(100, 1, 0)], { id: 'x', at: at(10), ch: [{ p: 's/buffer', b: 0, a: 500 }] });
  assert.equal(log.length, 2);
  log = E.addEvent([ev(100, 1, 0)], Object.assign(ev(1, 2, 0), { at: new Date(Date.UTC(2026, 9, 21, 10, 5)).toISOString() }));
  assert.equal(log.length, 2);
  // labeled events (undo, restore) never merge
  log = E.addEvent([ev(100, 1, 0)], Object.assign(ev(1, 100, 3), { label: 'undo' }));
  assert.equal(log.length, 2);
  // the log keeps the newest events
  let big = [];
  for (let k = 0; k < 30; k++) big = E.addEvent(big, { id: 'k' + k, at: at(k), ch: [{ p: 'i/' + k, a: { id: String(k), name: 'x' } }] }, 25);
  assert.equal(big.length, 25);
  assert.equal(big[0].id, 'k5');
});

// Bug (2026-10-21): adding and then deleting the same item within two minutes merged into nothing and vanished
// from the history; editing an item twice became one step. Only typing in setting fields may merge.
test('saving items never merges: add then delete stays two steps', () => {
  const at = s => new Date(Date.UTC(2026, 9, 21, 10, 0, s)).toISOString();
  const item = { id: 'x', kind: 'income', name: 'Side job', amount: 400 };
  let log = E.addEvent([], { id: 'e1', at: at(0), ch: [{ p: 'i/x', a: item }] });
  log = E.addEvent(log, { id: 'e2', at: at(5), ch: [{ p: 'i/x', b: item }] });
  assert.equal(log.length, 2);
  log = E.addEvent(log, { id: 'e3', at: at(9), ch: [{ p: 'c/sc1/i/x', b: item, a: Object.assign({}, item, { amount: 500 }) }] });
  log = E.addEvent(log, { id: 'e4', at: at(12), ch: [{ p: 'c/sc1/i/x', b: Object.assign({}, item, { amount: 500 }), a: Object.assign({}, item, { amount: 600 }) }] });
  assert.equal(log.length, 4);
  // settings typed inside a scenario do merge
  log = E.addEvent(log, { id: 'e5', at: at(20), ch: [{ p: 'c/sc1/s/buffer', b: 0, a: 5 }] });
  log = E.addEvent(log, { id: 'e6', at: at(22), ch: [{ p: 'c/sc1/s/buffer', b: 5, a: 500 }] });
  assert.equal(log.length, 5);
  assert.deepEqual(log[4].ch, [{ p: 'c/sc1/s/buffer', b: 0, a: 500 }]);
});

// Bug (2026-10-21): editing an amount was described as "amount, active, how often, first month, last month",
// because saving the dialog fills in default fields the item didn't have yet.
test('defaults filled in by the dialog are not described as changes', () => {
  const b = { id: 'a', kind: 'income', name: 'Salary', amount: 3000 };
  const a = { id: 'a', kind: 'income', name: 'Salary', amount: 3500, active: true, every: 1, start: '2026-10', end: '', updatedAt: 1 };
  const ctx = { 's/startMonth': '2026-10', 'i/a': a };
  assert.equal(E.describeChanges([{ p: 'i/a', b, a }], ctx), 'Changed \u201cSalary\u201d: amount 3000 \u2192 3500');
  // a real change of the first month still shows
  assert.equal(E.describeChanges([{ p: 'i/a', b, a: Object.assign({}, a, { amount: 3000, start: '2027-01' }) }], ctx), 'Changed \u201cSalary\u201d: first month');
  // inside a scenario, its own start month counts
  const sctx = { 'c/sc1/s/startMonth': '2027-03', 'c/sc1': { name: 'Try' } };
  assert.equal(E.describeChanges([{ p: 'c/sc1/i/a', b, a: Object.assign({}, a, { start: '2027-03' }) }], sctx), 'In \u201cTry\u201d: Changed \u201cSalary\u201d: amount 3000 \u2192 3500');
});

// Found 2026-10-21: in the demo, changing the buffer said only "Changed safety buffer" because the internal
// "example" flag changed with it.
test('the internal example flag does not hide the numbers of a setting change', () => {
  assert.equal(E.describeChanges([{ p: 's/buffer', b: 6000, a: 7000 }, { p: 's/example', b: true, a: false }]), 'Changed safety buffer from 6000 to 7000');
});

test('an older change can be undone on its own only when nothing later changed the same things', () => {
  let p = demo();
  const log = [];
  const step = (fn) => { const b = E.flattenPlan(p), n = copy(p); fn(n); log.push({ ch: E.diffPlans(b, E.flattenPlan(n)) }); p = n; };
  step(EDITS['change the starting point']);   // 0: s/openingCurrent
  step(EDITS['add a rule']);                  // 1: r
  step(EDITS['change an amount']);            // 2: i/demo-groceries
  step(p2 => { p2.settings.openingCurrent = 1234; });   // 3: s/openingCurrent again
  assert.equal(E.canUndoAlone(log, 0), false, 'the starting point was changed again later');
  assert.equal(E.canUndoAlone(log, 1), true);
  assert.equal(E.canUndoAlone(log, 2), true);
  assert.equal(E.canUndoAlone(log, 3), true, 'the newest can always be undone');
  assert.equal(E.undoOne(E.flattenPlan(p), log, 0), null);
  // undoing step 1 alone removes the rule and keeps everything after it
  const after = E.unflattenPlan(E.undoOne(E.flattenPlan(p), log, 1));
  const expected = copy(p); expected.actuals.rules.pop();
  assert.equal(norm(after), norm(expected));
  // undoing step 2 alone puts the old amount back, the later starting point stays
  const after2 = E.unflattenPlan(E.undoOne(E.flattenPlan(p), log, 2));
  assert.equal(after2.items.find(i => i.id === 'demo-groceries').amount, 1050);
  assert.equal(after2.settings.openingCurrent, 1234);
});

test('People: balances per person, and changes there are recorded, described and undoable', () => {
  const people = { contacts: [{ id: 'c1', name: 'Sam' }, { id: 'c2', name: 'Lena' }, { id: 'bad', name: '' }], entries: [
    { id: 'e1', contact: 'c1', date: '2026-10-01', amount: 50, dir: 'gave', note: 'Concert tickets' },
    { id: 'e2', contact: 'c1', date: '2026-10-09', amount: 20, dir: 'got', note: 'Paid back part' },
    { id: 'e3', contact: 'c2', date: '2026-10-05', amount: 35.5, dir: 'got', note: 'Dinner' },
    { id: 'e4', contact: 'nobody', date: '2026-10-05', amount: 5, dir: 'got' },
    { id: 'e5', contact: 'c2', date: 'bad', amount: 5, dir: 'got' },
  ] };
  const n = E.normPeople(people);
  assert.equal(n.contacts.length, 2, 'a contact needs a name');
  assert.equal(n.entries.length, 3, 'entries need a known person and a date');
  const b = E.peopleBalances(people);
  assert.deepEqual(b.map(x => [x.contact.name, x.gave, x.got, x.balance, x.last]), [['Sam', 50, 20, 30, '2026-10-09'], ['Lena', 0, 35.5, -35.5, '2026-10-05']]);
  // in the change history
  const before = Object.assign(demo(), { people: { contacts: [], entries: [] } });
  const after = copy(before); after.people = n;
  const fb = E.flattenPlan(before), fa = E.flattenPlan(after), ch = E.diffPlans(fb, fa);
  assert.equal(norm(E.unflattenPlan(E.applyChanges(fa, ch, 'before'))), norm(before));
  assert.deepEqual(E.unflattenPlan(E.applyChanges(fb, ch, 'after')).people.entries.map(e => e.id).sort(), ['e1', 'e2', 'e3']);
  const later = copy(after); later.people.entries.push({ id: 'e6', contact: 'c2', date: '2026-10-20', amount: 35.5, dir: 'gave', note: 'Paid Lena back' });
  const fl = E.flattenPlan(later);
  assert.equal(E.describeChanges(E.diffPlans(fa, fl), fl), 'Noted 35.5 given to Lena');
  assert.equal(E.describeChanges([{ p: 'pc/c9', a: { id: 'c9', name: 'Omid' } }]), 'Added Omid to People');
});
