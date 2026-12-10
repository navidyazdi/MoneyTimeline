// Unit tests for the merge-conflict check (scripts/conflicts.mjs): src/app.css was once committed with conflict
// markers still in it (2026-11-07) and the page still built.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

test('no merge conflict markers are left in the repository', async () => {
  const { conflictMarkers } = await import('../../scripts/conflicts.mjs');
  assert.deepEqual(conflictMarkers(path.join(__dirname, '..', '..')), []);
});

test('the check finds each kind of marker, and not lookalikes', async () => {
  const { markersIn } = await import('../../scripts/conflicts.mjs');
  assert.deepEqual(markersIn('a\n<<<<<<< HEAD\nb\n=======\nc\n>>>>>>> branch\nd'), [2, 4, 6]);
  assert.deepEqual(markersIn('a\r\n<<<<<<< HEAD\r\n=======\r\n>>>>>>> x\r\n'), [2, 3, 4]);
  assert.deepEqual(markersIn('/* ==================== */\n<<<<<<<< eight\n// a <<<<<<< in the middle\n========'), []);
});
