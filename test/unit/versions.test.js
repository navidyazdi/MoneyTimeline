// Unit tests for thinning out the server's saved versions (server/versions.mjs).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

test('versions: every one of the last day; then the last of each hour; after two weeks the last of each day', async () => {
  // found in a review, 2026-11-05: one version per save filled the 500 places within one session of editing
  const { versionsToDrop } = await import('../../server/versions.mjs');
  const now = Date.parse('2026-11-20T12:00:00.000Z');
  const rows = [
    // the last day: all kept, even a minute apart
    { id: 10, saved_at: '2026-11-20T11:59:00.000Z' }, { id: 9, saved_at: '2026-11-20T11:58:00.000Z' }, { id: 8, saved_at: '2026-11-19T13:00:00.000Z' },
    // older: the newest of each hour stays
    { id: 7, saved_at: '2026-11-18T09:50:00.000Z' }, { id: 6, saved_at: '2026-11-18T09:10:00.000Z' }, { id: 5, saved_at: '2026-11-18T08:30:00.000Z' },
    // more than two weeks old: the newest of each day stays
    { id: 4, saved_at: '2026-11-01T22:00:00.000Z' }, { id: 3, saved_at: '2026-11-01T06:00:00.000Z' }, { id: 2, saved_at: '2026-10-31T10:00:00.000Z' },
    { id: 1, saved_at: 'not a date' },
  ];
  assert.deepEqual(versionsToDrop(rows, now), [6, 3]);
  assert.deepEqual(versionsToDrop([], now), []);
});
