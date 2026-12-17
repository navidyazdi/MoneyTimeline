// Integration tests for the server: saving to SQLite, versions, refusing bad input, and the backup folder.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { mkdtempSync, readdirSync, readFileSync, writeFileSync, mkdirSync } = require('node:fs');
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
  return { url: `http://127.0.0.1:${port}`, stop: () => proc.kill() };
}
const plan = n => ({ app: 'money-timeline', version: 2, settings: { startMonth: '2026-10', horizon: 12 }, items: [{ id: 'a', kind: 'income', name: 'Salary', amount: n }] });

test('server: saves, keeps versions, refuses bad input, and writes the backup folder', async () => {
  const tmp = mkdtempSync(join(os.tmpdir(), 'mt-'));
  // the app page has to exist for the server to serve it
  mkdirSync(join(root, 'dist'), { recursive: true });
  try { readFileSync(join(root, 'dist/money-timeline.html')); } catch (e) { writeFileSync(join(root, 'dist/money-timeline.html'), '<!doctype html><script>/* test */</script>'); }
  const s = await startServer({ DATA_DIR: join(tmp, 'data'), BACKUP_DIR: join(tmp, 'cloud') });
  try {
    assert.equal((await fetch(s.url + '/api/plan')).status, 204, 'no plan yet');
    for (const n of [3000, 3100, 3200]) {
      const r = await fetch(s.url + '/api/plan', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(plan(n)) });
      assert.equal(r.status, 200);
    }
    assert.equal((await (await fetch(s.url + '/api/plan')).json()).items[0].amount, 3200);
    assert.equal((await (await fetch(s.url + '/api/versions')).json()).length, 3);
    assert.equal((await fetch(s.url + '/api/plan', { method: 'PUT', body: 'not json' })).status, 400);
    assert.equal((await fetch(s.url + '/api/plan', { method: 'PUT', body: '{"hello":1}' })).status, 400);
    // backup: the latest plan plus one file per day
    const files = readdirSync(join(tmp, 'cloud')).sort();
    assert.ok(files.includes('money-timeline-plan.json'));
    assert.ok(files.some(f => /^money-timeline-\d{4}-\d{2}-\d{2}\.json$/.test(f)));
    assert.ok(!files.some(f => f.endsWith('.tmp')), 'no half-written files left');
    assert.equal(JSON.parse(readFileSync(join(tmp, 'cloud', 'money-timeline-plan.json'), 'utf8')).items[0].amount, 3200);
    const status = await (await fetch(s.url + '/api/backup')).json();
    assert.equal(status.enabled, true); assert.ok(status.lastAt); assert.equal(status.error, '');
    // the page loads and saves through the server
    const html = await (await fetch(s.url + '/')).text();
    assert.ok(html.includes('window.MoneyTimelineHost'));
  } finally { s.stop(); }
});

test('server: without a backup folder nothing is written and the status says so', async () => {
  const tmp = mkdtempSync(join(os.tmpdir(), 'mt-'));
  const s = await startServer({ DATA_DIR: join(tmp, 'data'), BACKUP_DIR: '' });
  try {
    await fetch(s.url + '/api/plan', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(plan(1)) });
    assert.deepEqual(await (await fetch(s.url + '/api/backup')).json(), { enabled: false, lastAt: '', error: '' });
  } finally { s.stop(); }
});

// Bugs found in the review of 2026-10-21
test('server: refuses a save over a newer version, other host names, a missing settings object and oversized bodies', async () => {
  const tmp = mkdtempSync(join(os.tmpdir(), 'mt-'));
  const s = await startServer({ DATA_DIR: join(tmp, 'data'), BACKUP_DIR: '' });
  const put = (body, headers) => fetch(s.url + '/api/plan', { method: 'PUT', headers: Object.assign({ 'content-type': 'application/json' }, headers || {}), body: typeof body === 'string' ? body : JSON.stringify(body) });
  try {
    const p1 = Object.assign(plan(1), { savedAt: '2026-10-21T10:00:00.000Z' });
    assert.equal((await put(p1)).status, 200);
    // a second window that started from the same version saves first...
    assert.equal((await put(Object.assign(plan(2), { savedAt: '2026-10-21T10:05:00.000Z', baseSavedAt: '2026-10-21T10:00:00.000Z' }))).status, 200);
    // ...so this one, also based on 10:00, is refused instead of silently overwriting it
    assert.equal((await put(Object.assign(plan(3), { savedAt: '2026-10-21T10:06:00.000Z', baseSavedAt: '2026-10-21T10:00:00.000Z' }))).status, 409);
    assert.equal((await (await fetch(s.url + '/api/plan')).json()).items[0].amount, 2);
    assert.equal((await (await fetch(s.url + '/api/plan')).json()).baseSavedAt, undefined, 'the base marker is not stored');
    // a tab that opened while the database was still empty (base '') can't overwrite what another tab saved since
    assert.equal((await put(Object.assign(plan(4), { savedAt: '2026-10-21T10:07:00.000Z', baseSavedAt: '' }))).status, 409);
    assert.equal((await (await fetch(s.url + '/api/plan')).json()).items[0].amount, 2);
    assert.equal((await put({ app: 'money-timeline', settings: null, items: [] })).status, 400);
    // another host name (DNS rebinding) gets nothing
    const status = await new Promise((resolve, reject) => {
      const u = new URL(s.url + '/api/plan');
      require('node:http').get({ hostname: u.hostname, port: u.port, path: u.pathname, headers: { host: 'evil.example' } }, r => { r.resume(); resolve(r.statusCode); }).on('error', reject);
    });
    assert.equal(status, 403);
    // an oversized body gets a clear 413, not a dropped connection
    const big = await put('{"x":"' + 'a'.repeat(21 * 1024 * 1024) + '"}');
    assert.equal(big.status, 413);
    assert.ok((await (await fetch(s.url + '/')).text()).includes('<script id="mt-host">'));
  } finally { s.stop(); }
});

// Security review of 2026-11-30: another web site could show the app in a hidden frame and trick a click (clickjacking)
test('server: the app refuses to be shown inside another site’s frame', async () => {
  const tmp = mkdtempSync(join(os.tmpdir(), 'mt-'));
  const s = await startServer({ DATA_DIR: join(tmp, 'data'), BACKUP_DIR: '' });
  try {
    for (const p of ['/', '/api/plan', '/oauth/callback?state=x']) {
      const r = await fetch(s.url + p);
      assert.equal(r.headers.get('x-frame-options'), 'DENY', p);
      assert.equal(r.headers.get('content-security-policy'), "frame-ancestors 'none'", p);
      assert.equal(r.headers.get('referrer-policy'), 'no-referrer', p);
    }
  } finally { s.stop(); }
});

// 0.33: receipts are kept on the server too (src/app/files.js), one file per receipt in DATA_DIR/files
test('server: stores, lists, returns and deletes receipts; refuses bad ids, other content, other sites and oversized files', async () => {
  const tmp = mkdtempSync(join(os.tmpdir(), 'mt-'));
  const dataDir = join(tmp, 'data');
  const s = await startServer({ DATA_DIR: dataDir, BACKUP_DIR: '' });
  const put = (id, body, headers) => fetch(s.url + '/api/files/' + id, { method: 'PUT', headers: Object.assign({ 'content-type': 'application/json' }, headers || {}), body: typeof body === 'string' ? body : JSON.stringify(body) });
  const photo = id => ({ id, at: '2026-12-17T10:00:00.000Z', name: 'receipt.jpg', type: 'image/jpeg', size: 4, data: Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString('base64') });
  const sealed = id => ({ id, at: '2026-12-17T10:00:00.000Z', encrypted: true, v: 1, iv: 'AAAAAAAAAAAAAAAA', data: 'c2VjcmV0' });
  try {
    assert.deepEqual(await (await fetch(s.url + '/api/files')).json(), [], 'none yet');
    assert.equal((await fetch(s.url + '/api/files/r1abc234')).status, 404);
    assert.equal((await put('r1abc234', photo('r1abc234'))).status, 200);
    assert.equal((await put('r2abc234', sealed('r2abc234'))).status, 200);
    assert.deepEqual(await (await fetch(s.url + '/api/files/r1abc234')).json(), photo('r1abc234'));
    assert.deepEqual(await (await fetch(s.url + '/api/files/r2abc234')).json(), sealed('r2abc234'));
    assert.deepEqual((await (await fetch(s.url + '/api/files')).json()).map(f => f.id).sort(), ['r1abc234', 'r2abc234']);
    assert.deepEqual(readdirSync(join(dataDir, 'files')).sort(), ['r1abc234.json', 'r2abc234.json'], 'one file each, nothing half-written');
    // ids that could point outside the folder, or aren't ids at all
    for (const bad of ['..%2F..%2Fmoney-timeline', '..%2Fx1234567', 'a%2Fb12345', 'abc', 'r1abc234.json', '%00r1abc234', 'x'.repeat(65)]) {
      assert.equal((await put(bad, photo(bad))).status, 400, bad);
      assert.equal((await fetch(s.url + '/api/files/' + bad)).status, 400, bad);
    }
    assert.equal((await fetch(s.url + '/api/files/..%2F..%2Fmoney-timeline.db')).status, 400);
    // the id in the body must be the one in the address; only photos, PDFs or encrypted files; base64 only
    assert.equal((await put('r3abc234', photo('r9zz9999'))).status, 400);
    assert.equal((await put('r3abc234', Object.assign(photo('r3abc234'), { type: 'text/html' }))).status, 400);
    assert.equal((await put('r3abc234', Object.assign(photo('r3abc234'), { data: '<script>' }))).status, 400);
    assert.equal((await put('r3abc234', 'not json')).status, 400);
    assert.equal((await put('r3abc234', [1, 2])).status, 400);
    // another site can't store or delete files
    assert.equal((await put('r3abc234', photo('r3abc234'), { origin: 'https://evil.example' })).status, 403);
    assert.equal((await fetch(s.url + '/api/files/r1abc234', { method: 'DELETE', headers: { origin: 'https://evil.example' } })).status, 403);
    // too big: a clear 413
    const big = Object.assign(photo('r4abc234'), { data: 'A'.repeat(9 * 1024 * 1024) });
    assert.equal((await put('r4abc234', big)).status, 413);
    // delete
    assert.equal((await fetch(s.url + '/api/files/r1abc234', { method: 'DELETE' })).status, 200);
    assert.equal((await fetch(s.url + '/api/files/r1abc234')).status, 404);
    assert.equal((await fetch(s.url + '/api/files/r1abc234', { method: 'DELETE' })).status, 404);
    assert.deepEqual((await (await fetch(s.url + '/api/files')).json()).map(f => f.id), ['r2abc234']);
    // the page gets the calls to reach them
    const html = await (await fetch(s.url + '/')).text();
    assert.ok(html.includes('putFile:') && html.includes('getFile:') && html.includes('listFiles:'));
  } finally { s.stop(); }
});
