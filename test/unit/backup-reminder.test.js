// The backup reminder in the phone app (0.42): what Overview reminds you of, and when.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../../src/engine.js');

const NOW = Date.parse('2026-12-18T10:00:00Z');
const ago = days => new Date(NOW - days * 864e5).toISOString();
const R = o => E.backupReminder(Object.assign({ hasPlan: true, now: NOW }, o));

test('backup reminder: nothing without a plan, or while Later holds', () => {
  assert.equal(R({ hasPlan: false, since: ago(30) }), '');
  assert.equal(R({ since: ago(30), laterUntil: new Date(NOW + 3600e3).toISOString() }), '');
  assert.equal(R({ since: ago(30), laterUntil: ago(1) }), 'file');
});

test('backup reminder: without Google Drive, a week after the plan began or after the last saved backup', () => {
  assert.equal(R({}), '', 'not known when it began: not yet');
  assert.equal(R({ since: ago(6) }), '');
  assert.equal(R({ since: ago(7) }), 'file');
  assert.equal(R({ since: ago(40), savedAt: ago(2) }), '', 'saved two days ago');
  assert.equal(R({ since: ago(40), savedAt: ago(8) }), 'file');
});

test('backup reminder: with Google Drive, only when a backup waits for a tap or the access is gone', () => {
  const drive = x => R({ since: ago(40), savedAt: ago(40), drive: Object.assign({ signedIn: true }, x) });
  assert.equal(drive({}), '', 'it backs up by itself: no reminder to save a file');
  assert.equal(drive({ due: true }), 'drive');
  assert.equal(drive({ due: true, again: true }), 'again');
  assert.equal(R({ since: ago(40), drive: { signedIn: false, due: true } }), 'file', 'not signed in: a file');
});
