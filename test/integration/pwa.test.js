// Integration test: the server offers what a browser needs to install the app (manifest, icon, service worker).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { mkdtempSync, mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const os = require('node:os');

const root = join(__dirname, '..', '..');
async function startServer(env) {
  const port = 20000 + Math.floor(Math.random() * 20000);
  const proc = spawn(process.execPath, [join(root, 'server/server.mjs')], { env: Object.assign({}, process.env, { PORT: String(port) }, env), stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('server did not start')), 8000);
    proc.stdout.on('data', d => { if (String(d).includes('Money Timeline on')) { clearTimeout(t); resolve(); } });
    proc.on('exit', c => reject(new Error('server exited ' + c)));
  });
  return { url: `http://127.0.0.1:${port}`, port, stop: () => proc.kill() };
}

test('server: manifest, icon and service worker for installing the app', async () => {
  const tmp = mkdtempSync(join(os.tmpdir(), 'mt-pwa-'));
  mkdirSync(join(root, 'dist'), { recursive: true });
  try { readFileSync(join(root, 'dist/money-timeline.html')); } catch (e) { writeFileSync(join(root, 'dist/money-timeline.html'), '<!doctype html><script>/* test */</script>'); }
  const s = await startServer({ DATA_DIR: join(tmp, 'data') });
  try {
    const m = await fetch(s.url + '/manifest.webmanifest');
    assert.equal(m.status, 200);
    assert.match(m.headers.get('content-type'), /^application\/manifest\+json/);
    const man = await m.json();
    assert.equal(man.name, 'Money Timeline');
    assert.equal(man.start_url, '/');
    assert.equal(man.display, 'standalone');
    assert.ok(man.icons.some(i => i.src === '/icon.svg' && i.sizes === 'any'));

    const icon = await fetch(s.url + '/icon.svg');
    assert.equal(icon.status, 200);
    assert.match(icon.headers.get('content-type'), /^image\/svg\+xml/);
    assert.match(await icon.text(), /<svg/);

    const sw = await fetch(s.url + '/sw.js');
    assert.equal(sw.status, 200);
    assert.match(sw.headers.get('content-type'), /^text\/javascript/);
    assert.equal(sw.headers.get('service-worker-allowed'), '/');
    assert.equal(sw.headers.get('cache-control'), 'no-cache');
    const code = await sw.text();
    assert.ok(!code.includes('__VERSION__'), 'the version is filled in');
    assert.ok(!/\/api/.test(code.replace(/\/\/.*$/gm, '')), 'the service worker never touches /api');

    // other host names are refused, like every other answer
    const bad = await new Promise(resolve => require('node:http').get({ host: '127.0.0.1', port: s.port, path: '/sw.js', headers: { host: 'evil.example' } }, r => { r.resume(); resolve(r.statusCode); }));
    assert.equal(bad, 403);
  } finally { s.stop(); }
});
