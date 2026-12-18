// Unit tests for the GitHub release text (scripts/release-notes.mjs).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', '..');
const html = fs.readFileSync(path.join(root, 'src/app/info.js'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
// inside the Docker image (Dockerfile) only the app's files are copied: tests about the repository itself skip there
const whole = { skip: !fs.existsSync(path.join(root, '.git')) && 'needs the whole repository' };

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
  assert.match(n, /`money-timeline\.apk`: the Android app/);
  assert.match(n, /iPhone: open https:\/\/someone\.github\.io\/repo\/ in Safari, tap Share, then Add to Home Screen\./);
  assert.doesNotMatch(releaseNotes(fake, '1.2.3'), /iPhone/, 'no address without the repository');
  assert.match(releaseNotes(fake, '1.2.3', 'navidyazdi/MoneyTimeline'), /iPhone: open https:\/\/money\.navidyazdi\.com\/ in Safari/, 'our own address, not github.io');
  assert.throws(() => releaseNotes(fake, '9.9.9'), /no CHANGELOG entry for 9\.9\.9/);
  assert.throws(() => releaseNotes('nothing here', '1.2.3'), /No CHANGELOG list/);
});

// 2026-12-11: the app keeps only the newest versions (smaller page); every version is in CHANGELOG.md
test('the app keeps at most 5 versions, and CHANGELOG.md has each of them, word for word, plus all older ones', whole, async () => {
  const { changelog, dayFirst } = await import('../../scripts/release-notes.mjs');
  const list = changelog(html);
  assert.ok(list.length >= 1 && list.length <= 5, `src/app/info.js has ${list.length} versions: keep at most 5 and move older ones to CHANGELOG.md only`);
  const md = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8').replace(/\r\n/g, '\n');
  const heads = [...md.matchAll(/^## (\d+\.\d+\.\d+) \((.+)\)$/gm)].map(m => m[1]);
  assert.equal(heads[0], pkg.version, 'CHANGELOG.md starts with the current version');
  assert.equal(new Set(heads).size, heads.length, 'each version once');
  assert.ok(heads.length > list.length, 'the older versions are kept in CHANGELOG.md');
  for (const [v, d, t] of list) assert.ok(md.includes(`## ${v} (${dayFirst(d)})\n\n${t}\n`), v + ' is in CHANGELOG.md with the same date and text');
});

// 2026-12-18: the notes still said "Edit plan → Backup" after the page was renamed Income & costs (0.30)
test('release notes: the page they send you to is one the app has', async () => {
  const { releaseNotes } = await import('../../scripts/release-notes.mjs');
  const appHtml = fs.readFileSync(path.join(root, 'src/app.html'), 'utf8');
  const fake = "x\n  const CHANGELOG = [\n    ['1.2.3', '2026-03-09', 'Fixed the thing.'],\n  ];\n";
  const page = (releaseNotes(fake, '1.2.3').match(/go to (.+?) → Backup/) || [])[1];
  assert.ok(page, 'the notes say where Backup is');
  assert.ok(appHtml.includes('<span class="tab-l">' + page.replace(/&/g, '&amp;') + '</span>'), `"${page}" is not the name of a page in the app`);
});
