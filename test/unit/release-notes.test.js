// Unit tests for the GitHub release text (scripts/release-notes.mjs).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const html = fs.readFileSync(path.join(root, 'src/app/info.js'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

test('the current version has a CHANGELOG entry, newest first', async () => {
  const { changelog } = await import('../../scripts/release-notes.mjs');
  const list = changelog(html);
  assert.equal(list[0][0], pkg.version, 'the newest CHANGELOG entry is the version in package.json');
  assert.ok(list.every(e => /^\d+\.\d+\.\d+$/.test(e[0]) && /^\d{4}-\d{2}-\d{2}$/.test(e[1]) && e[2].length > 10));
});

test('release notes: the version, the date day first, the changes and the download link', async () => {
  const { releaseNotes, dayFirst } = await import('../../scripts/release-notes.mjs');
  assert.equal(dayFirst('2026-11-01'), '1 Nov 2026');
  assert.equal(dayFirst('2026-10-21'), '21 Oct 2026');
  const fake = "x\n  const CHANGELOG = [\n    ['1.2.3', '2026-03-09', 'Fixed the thing. It\\u2019s better.'],\n    ['1.2.2', '2026-01-01', 'Older.'],\n  ];\n";
  const n = releaseNotes(fake, '1.2.3', 'someone/repo');
  assert.match(n, /Money Timeline 1\.2\.3\*\*, released 9 Mar 2026\./);
  assert.match(n, /Fixed the thing\. It’s better\./);
  assert.doesNotMatch(n, /Older/);
  assert.match(n, /https:\/\/github\.com\/someone\/repo\/releases\/latest\/download\/money-timeline\.html/);
  assert.throws(() => releaseNotes(fake, '9.9.9'), /no CHANGELOG entry for 9\.9\.9/);
  assert.throws(() => releaseNotes('nothing here', '1.2.3'), /No CHANGELOG list/);
});
