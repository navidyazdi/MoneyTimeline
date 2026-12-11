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
// inside the Docker image (Dockerfile) only the app's files are copied: tests about the repository itself skip there
const whole = { skip: !fs.existsSync(path.join(root, '.git')) && 'needs the whole repository' };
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

test('the only email address in the repository and the built files is the public contact address', whole, () => {
  const found = [];
  for (const f of all()) for (const m of fs.readFileSync(path.join(root, f), 'utf8').match(EMAIL) || []) if (m !== CONTACT) found.push(`${m} in ${f}`);
  assert.deepEqual(found, []);
  assert.match(fs.readFileSync(path.join(root, 'src/app/info.js'), 'utf8'), /email: 'moneytimeline@navidyazdi\.com'/);
});

test('no name from the hidden list appears in the repository, its file names or the built files', whole, () => {
  const found = [];
  const check = (text, where) => {
    for (const w of String(text).toLowerCase().match(/[a-z]+/g) || []) {
      if (NAME_LENGTHS.has(w.length) && NAME_HASHES.has(crypto.createHash('sha256').update(w).digest('hex'))) found.push(where);
    }
  };
  for (const f of all()) { check(f, 'the file name ' + f); check(fs.readFileSync(path.join(root, f), 'utf8'), f); }
  assert.deepEqual([...new Set(found)], []);
});

test('the README download links point at files the release really has, and the license is there', whole, () => {
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  const wf = fs.readFileSync(path.join(root, '.github/workflows/release.yml'), 'utf8');
  const links = [...readme.matchAll(/https:\/\/github\.com\/navidyazdi\/MoneyTimeline\/releases\/latest\/download\/([\w-]+\.(?:apk|html))/g)].map(m => m[1]);
  for (const f of ['money-timeline.apk', 'money-timeline.html', 'money-timeline-demo.html']) assert.ok(links.includes(f), 'README links ' + f);
  for (const f of new Set(links)) assert.ok(wf.includes(f.replace('money-timeline.html', 'dist/money-timeline.html').replace('money-timeline-demo.html', 'dist/money-timeline-demo.html')), f + ' is uploaded by the release');
  assert.match(fs.readFileSync(path.join(root, 'LICENSE'), 'utf8'), /^MIT License\s+Copyright \(c\) 2026 Navid/);
  assert.match(fs.readFileSync(path.join(root, 'src/app/info.js'), 'utf8'), /repo: 'https:\/\/github\.com\/navidyazdi\/MoneyTimeline'/);
});

// Bug found 2026-12-11 on GitHub: two test files ran the build at the same time, and one read
// dist/money-timeline-demo.html while the other build had just emptied it. Built files are now put in place whole.
test('a page is never seen empty or half-written while builds run at the same time', whole, async () => {
  const { spawn } = require('node:child_process');
  const pages = ['dist/money-timeline.html', 'dist/money-timeline-demo.html', 'dist/pwa/index.html'].map(f => path.join(root, f));
  const run = () => new Promise((resolve, reject) => spawn(process.execPath, [path.join(root, 'scripts/build.mjs')], { cwd: root, stdio: 'ignore' }).on('exit', c => c === 0 ? resolve() : reject(new Error('build ' + c))));
  let done = false, reads = 0;
  const builds = Promise.all([run(), run(), run()]).finally(() => { done = true; });
  const bad = [];
  while (!done) {
    for (const p of pages) { let t = ''; try { t = fs.readFileSync(p, 'utf8'); } catch (e) { continue; } reads++; if (!t.trimEnd().endsWith('</script>') || t.length < 1e6) bad.push(path.basename(p) + ' (' + t.length + ' bytes)'); }
    await new Promise(r => setImmediate(r));
  }
  await builds;
  assert.ok(reads > 10, 'the pages were read while the builds ran');
  assert.deepEqual(bad, []);
  assert.deepEqual(fs.readdirSync(path.join(root, 'dist')).filter(f => f.endsWith('.tmp')), [], 'no temporary files left');
});

// 2026-12-11: the README became a product page with screenshots; every link and picture must lead somewhere
test('every relative link and picture in README.md and docs/*.md points at a file in the repository', whole, () => {
  const files = ['README.md', 'CHANGELOG.md', ...fs.readdirSync(path.join(root, 'docs')).filter(f => f.endsWith('.md')).map(f => 'docs/' + f)];
  let n = 0;
  for (const f of files) {
    const text = fs.readFileSync(path.join(root, f), 'utf8');
    const refs = [...text.matchAll(/\]\(([^)\s]+)\)/g), ...text.matchAll(/<img[^>]+src="([^"]+)"/g)].map(m => m[1]);
    for (const r of refs) {
      if (/^(https?:|mailto:|#)/.test(r)) continue;
      const target = path.join(root, path.dirname(f), decodeURIComponent(r.split('#')[0]));
      assert.ok(fs.existsSync(target), `${f} links ${r}, which is not there`);
      n++;
    }
  }
  assert.ok(n >= 8, 'the README and docs link their pictures and documents');
});

// 2026-12-11: a fresh clone ran with `docker compose up -d` must not need (or make) anything outside its own folder
test('docker-compose.yml mounts nothing from outside the repository folder by default', whole, () => {
  const yml = fs.readFileSync(path.join(root, 'docker-compose.yml'), 'utf8');
  const mounts = [...yml.matchAll(/^\s+- (\$\{[A-Z_]+:-([^}]+)\}|[^:\s]+):\/[\w/.-]+/gm)].map(m => m[2] || m[1]);
  assert.ok(mounts.length >= 2);
  for (const m of mounts) assert.ok(!m.startsWith('..') && !path.isAbsolute(m), 'mounts ' + m);
});
