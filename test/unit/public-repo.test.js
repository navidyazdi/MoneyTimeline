// What the public repository and every built file may show (asked 2026-11-30 and 2026-12-11):
// - no personal email address: the only one is the app's public contact address;
// - none of the names on the list below. The test holds only their SHA-256 hashes, so it doesn't show them either.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..', '..');
const CONTACT = 'moneytimeline@navidyazdi.com';
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const BINARY = /\.(png|jpe?g|ico|woff2?|jar|jks|apk|zip)$/i;
const NAME_HASHES = new Set([
  'c857d09db23e6822e3600bc06ad8d58f92ed62bc8efd81c753f77048662cb97d',
  'c70eca6b0f88f44d81a41311647e50fda1ac454ec04ffd442b0eb4743a993131',
]);
const NAME_LENGTHS = new Set([6, 9]);

// the files in the repository (as git lists them) and the files the build makes for release
function files() {
  execFileSync(process.execPath, [path.join(root, 'scripts/build.mjs')], { cwd: root, stdio: 'ignore' });
  const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
  const built = ['dist/money-timeline.html', 'dist/money-timeline-demo.html'];
  const walk = d => fs.readdirSync(path.join(root, d), { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(d + '/' + e.name) : [d + '/' + e.name]);
  return [...new Set(tracked.concat(built, walk('dist/pwa')))].filter(f => !BINARY.test(f) && fs.existsSync(path.join(root, f)));
}
let list = null;
const all = () => (list = list || files());

test('the only email address in the repository and the built files is the public contact address', () => {
  const found = [];
  for (const f of all()) for (const m of fs.readFileSync(path.join(root, f), 'utf8').match(EMAIL) || []) if (m !== CONTACT) found.push(`${m} in ${f}`);
  assert.deepEqual(found, []);
  assert.match(fs.readFileSync(path.join(root, 'src/app/info.js'), 'utf8'), /email: 'moneytimeline@navidyazdi\.com'/);
});

test('no name from the hidden list appears in the repository, its file names or the built files', () => {
  const found = [];
  const check = (text, where) => {
    for (const w of String(text).toLowerCase().match(/[a-z]+/g) || []) {
      if (NAME_LENGTHS.has(w.length) && NAME_HASHES.has(crypto.createHash('sha256').update(w).digest('hex'))) found.push(where);
    }
  };
  for (const f of all()) { check(f, 'the file name ' + f); check(fs.readFileSync(path.join(root, f), 'utf8'), f); }
  assert.deepEqual([...new Set(found)], []);
});

test('the README download links point at files the release really has, and the license is there', () => {
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  const wf = fs.readFileSync(path.join(root, '.github/workflows/release.yml'), 'utf8');
  const links = [...readme.matchAll(/https:\/\/github\.com\/navidyazdi\/MoneyTimeline\/releases\/latest\/download\/([\w-]+\.(?:apk|html))/g)].map(m => m[1]);
  for (const f of ['money-timeline.apk', 'money-timeline.html', 'money-timeline-demo.html']) assert.ok(links.includes(f), 'README links ' + f);
  for (const f of new Set(links)) assert.ok(wf.includes(f.replace('money-timeline.html', 'dist/money-timeline.html').replace('money-timeline-demo.html', 'dist/money-timeline-demo.html')), f + ' is uploaded by the release');
  assert.match(fs.readFileSync(path.join(root, 'LICENSE'), 'utf8'), /^MIT License\s+Copyright \(c\) 2026 Navid/);
  assert.match(fs.readFileSync(path.join(root, 'src/app/info.js'), 'utf8'), /repo: 'https:\/\/github\.com\/navidyazdi\/MoneyTimeline'/);
});
