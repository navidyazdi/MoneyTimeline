// Unit tests for the phone app (0.27.0): the build's dist/pwa and the Android project in mobile/ (docs/phone-app.md).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..', '..');
// inside the Docker image (Dockerfile) only the app's files are copied: tests about the repository itself skip there
const whole = { skip: !fs.existsSync(path.join(root, '.git')) && 'needs the whole repository' };
const pwa = path.join(root, 'dist/pwa');
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
let built = false;
function build() {
  if (!built) execFileSync(process.execPath, [path.join(root, 'scripts/build.mjs')], { cwd: root, stdio: 'ignore' });
  built = true;
}

test('the phone build has the page with the phone storage, the manifest, the icons and a service worker', () => {
  build();
  for (const f of ['index.html', 'manifest.webmanifest', 'sw.js', 'icon.svg', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png', '_headers', 'demos/library.json']) {
    assert.ok(fs.existsSync(path.join(pwa, f)), f);
  }
  const page = fs.readFileSync(path.join(pwa, 'index.html'), 'utf8');
  const plain = fs.readFileSync(path.join(root, 'dist/money-timeline.html'), 'utf8'), n = s => s.split('window.MoneyTimelineHost = {').length;
  assert.equal(n(page), n(plain) + 1, 'one storage adapter added to the plain page');
  assert.ok(page.indexOf('<script id="mt-host">') < page.indexOf('<script>'), 'the adapter comes before the app');
  assert.match(page, /name: 'this phone'/);
  assert.doesNotMatch(page, /api\/plan/, 'nothing that sends the plan to a server');
  assert.match(page, /viewport-fit=cover/);
  assert.match(page, /<link rel="manifest" href="manifest.webmanifest">/);
  assert.match(page, /<link rel="apple-touch-icon" href="apple-touch-icon.png">/);
  assert.doesNotMatch(page, /<script type="application\/json" id="mt-data">/, 'an empty plan: the made-up demo is only in the demo page');
  // every file the manifest and the service worker name is there; relative paths, so any folder on any host works
  const man = JSON.parse(fs.readFileSync(path.join(pwa, 'manifest.webmanifest'), 'utf8'));
  assert.equal(man.display, 'standalone');
  assert.equal(man.start_url, './');
  for (const i of man.icons) assert.ok(fs.existsSync(path.join(pwa, i.src)), i.src);
  assert.ok(man.icons.some(i => i.purpose === 'maskable'));
  const sw = fs.readFileSync(path.join(pwa, 'sw.js'), 'utf8');
  assert.ok(sw.includes(`'${version}'`), 'the cache is named after the version, so an update replaces it');
  for (const f of JSON.parse(sw.match(/const FILES = (\[[^\]]*\])/)[1].replace(/'/g, '"'))) {
    assert.ok(f === './' || fs.existsSync(path.join(pwa, f)), f);
  }
});

test('the PNG icons have the sizes they say', () => {
  const size = f => { const b = fs.readFileSync(path.join(root, 'src/pwa', f)); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
  assert.deepEqual(size('icon-192.png'), [192, 192]);
  assert.deepEqual(size('icon-512.png'), [512, 512]);
  assert.deepEqual(size('icon-maskable-512.png'), [512, 512]);
  assert.deepEqual(size('apple-touch-icon.png'), [180, 180]);
});

// mobile/ is not in the Docker image's build (Dockerfile): there this one is skipped; GitHub Actions has the whole repository
test('the Android app takes the phone build, its version from package.json, and keeps the plan off cloud backup', { skip: !fs.existsSync(path.join(root, 'mobile')) }, () => {
  const cap = JSON.parse(fs.readFileSync(path.join(root, 'mobile/capacitor.config.json'), 'utf8'));
  assert.equal(cap.webDir, '../dist/pwa');
  const gradle = fs.readFileSync(path.join(root, 'mobile/android/app/build.gradle'), 'utf8');
  assert.match(gradle, /package\.json/);
  assert.match(gradle, /versionName appVersion/);
  const manifest = fs.readFileSync(path.join(root, 'mobile/android/app/src/main/AndroidManifest.xml'), 'utf8');
  assert.match(manifest, /android:allowBackup="false"/);
  const deps = JSON.parse(fs.readFileSync(path.join(root, 'mobile/package.json'), 'utf8')).dependencies;
  for (const [n, v] of Object.entries(deps)) assert.match(v, /^\d+\.\d+\.\d+$/, n + ' at an exact version');
  assert.ok(!fs.existsSync(path.join(root, 'mobile/android/app/src/main/assets/public/index.html')) || fs.readFileSync(path.join(root, 'mobile/android/.gitignore'), 'utf8').includes('app/src/main/assets/public'), 'the copied build is not kept in the repository');
});

// 0.27.1: nothing is loaded from other servers (Google Play's data rules), and the store listing has a privacy policy
test('no built page loads a font or anything else from another server', () => {
  build();
  for (const f of ['dist/money-timeline.html', 'dist/money-timeline-demo.html', 'dist/artifact.html', 'dist/pwa/index.html'].filter(f => fs.existsSync(path.join(root, f)))) {
    const page = fs.readFileSync(path.join(root, f), 'utf8');
    assert.doesNotMatch(page, /fonts\.googleapis|fonts\.gstatic/, f);
    assert.doesNotMatch(page, /<link[^>]+href="https?:/, f + ': no outside stylesheet');
    assert.match(page, /@font-face \{ font-family: "Inter";[^}]*url\(data:font\/woff2;base64,/, f + ': the font is built in');
  }
});

test('the phone app never checks GitHub for updates', () => {
  const code = fs.readFileSync(path.join(root, 'src/app/updates.js'), 'utf8');
  assert.match(code, /const onlinePage = \(\) => !!\(HOST && \(HOST\.name === 'this page' \|\| HOST\.phone\)\)/);
  assert.match(fs.readFileSync(path.join(root, 'src/hosts/phone-host.js'), 'utf8'), /phone: true/);
});

test('the phone build has the privacy policy, with the points the app stores ask for', () => {
  build();
  const p = fs.readFileSync(path.join(pwa, 'privacy.html'), 'utf8');
  for (const s of ['Money Timeline collects no data', 'no ads, no analytics, no tracking', 'automatic backup is turned off', 'optional and end-to-end encrypted', 'Not financial advice', 'Last updated']) assert.ok(p.includes(s), s);
  assert.doesNotMatch(p, /<script|https?:\/\//, 'a plain page that loads nothing');
  assert.doesNotMatch(p, /[\w.+-]+@[\w-]+\.[a-z]/i, 'no email address on the public page');
});

test('the web app host sends headers that keep it out of other sites’ frames', () => {
  build();
  const h = fs.readFileSync(path.join(pwa, '_headers'), 'utf8');
  const all = h.slice(h.indexOf('/*'));
  assert.match(all, /X-Frame-Options: DENY/);
  assert.match(all, /Content-Security-Policy: frame-ancestors 'none'/);
  assert.match(all, /Permissions-Policy: camera=\(\)/);
});

test('the release workflow runs actions pinned to a commit, not a tag that can be moved', whole, () => {
  const wf = fs.readFileSync(path.join(root, '.github/workflows/release.yml'), 'utf8');
  const uses = [...wf.matchAll(/uses: (\S+)/g)].map(m => m[1]);
  assert.ok(uses.length >= 5);
  for (const u of uses) assert.match(u, /@[0-9a-f]{40}$/, u);
});
