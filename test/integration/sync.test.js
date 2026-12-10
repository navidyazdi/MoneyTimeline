// Integration tests for the synced cloud backup: the server with small mock WebDAV, FTP and Dropbox servers
// in the test itself (no network). Waiting for a quiet gap, one upload for several quick saves, hidden secrets,
// retry, sending what is waiting on stop, SFTP errors, OAuth sign-in, and locked (encrypted) plans.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { mkdtempSync, readFileSync, writeFileSync, mkdirSync } = require('node:fs');
const { join } = require('node:path');
const os = require('node:os');
const http = require('node:http');
const net = require('node:net');
const crypto = require('node:crypto');

const root = join(__dirname, '..', '..');
const MASK = '••••';
const NAMES = ['money-timeline-plan.json', /^money-timeline-daily-[a-z]+day\.json$/, /^money-timeline-monthly-[a-z]+\.json$/];

async function startServer(env) {
  mkdirSync(join(root, 'dist'), { recursive: true });
  try { readFileSync(join(root, 'dist/money-timeline.html')); } catch (e) { writeFileSync(join(root, 'dist/money-timeline.html'), '<!doctype html><script>/* test */</script>'); }
  const port = 20000 + Math.floor(Math.random() * 20000);
  const tmp = mkdtempSync(join(os.tmpdir(), 'mt-sync-'));
  const proc = spawn(process.execPath, [join(root, 'server/server.mjs')], {
    env: Object.assign({}, process.env, { PORT: String(port), DATA_DIR: join(tmp, 'data'), BACKUP_DIR: '', SYNC_MIN_DELAY: '1', SYNC_RETRY_SEC: '1' }, env),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  proc.stderr.on('data', d => { out += d; });
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('server did not start')), 8000);
    proc.stdout.on('data', d => { if (String(d).includes('Money Timeline on')) { clearTimeout(t); resolve(); } });
    proc.on('exit', c => reject(new Error('server exited ' + c + ' ' + out)));
  });
  const url = `http://127.0.0.1:${port}`;
  const api = async (method, path, body, headers) => {
    const r = await fetch(url + path, { method, headers: Object.assign({ 'content-type': 'application/json' }, headers || {}), body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)), redirect: 'manual' });
    const text = await r.text();
    let json = null; try { json = JSON.parse(text); } catch (e) { json = null; }
    return { status: r.status, text, json, headers: r.headers };
  };
  const exited = new Promise(resolve => proc.on('exit', resolve));
  return { url, port, api, proc, exited, stop: () => { proc.kill(); return exited; } };
}
const plan = n => ({ app: 'money-timeline', version: 2, settings: { startMonth: '2026-10', horizon: 12 }, items: [{ id: 'a', kind: 'income', name: 'Salary', amount: n }] });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, ms, what) {
  const end = Date.now() + (ms || 10000);
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timed out waiting for ' + (what || 'it')); await sleep(100); }
}
const listen = srv => new Promise(r => srv.listen(0, '127.0.0.1', () => r(srv.address().port)));
const target = async (s, id) => (await s.api('GET', '/api/sync')).json.targets.find(t => t.id === id);

/* ---------- a tiny WebDAV server: one user, folders made with MKCOL ---------- */
function davServer() {
  const st = { files: new Map(), dirs: new Set(['/dav/']), puts: [], failNext: 0, auth: 'Basic ' + Buffer.from('me:pässword').toString('base64') };
  st.srv = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (req.headers.authorization !== st.auth) { res.writeHead(401, { 'www-authenticate': 'Basic realm="x"' }); return res.end(); }
      if (req.method === 'PROPFIND') { res.writeHead(st.dirs.has(p) ? 207 : 404); return res.end('<d:multistatus xmlns:d="DAV:"/>'); }
      if (req.method === 'MKCOL') { st.dirs.add(p); res.writeHead(201); return res.end(); }
      const dir = p.slice(0, p.lastIndexOf('/') + 1), name = p.slice(dir.length);
      if (req.method === 'PUT') {
        if (st.failNext > 0) { st.failNext--; res.writeHead(500); return res.end('boom'); }
        if (!st.dirs.has(dir)) { res.writeHead(409); return res.end(); }
        st.files.set(p, Buffer.concat(chunks).toString('utf8')); st.puts.push(name); res.writeHead(201); return res.end();
      }
      if (req.method === 'GET') { if (!st.files.has(p)) { res.writeHead(404); return res.end(); } res.writeHead(200); return res.end(st.files.get(p)); }
      res.writeHead(405); res.end();
    });
  });
  return st;
}

/* ---------- a tiny FTP / FTPS server: passive mode only, files in memory ---------- */
// a self-signed certificate for 127.0.0.1, only for these tests
const TEST_TLS = {
  key: `-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgzWK7Xqgo1WKf4nq1
dQEYhoeLnh1kEPozeUPoh13TF8ShRANCAARcBq1/A+hSbfssTNpNTbXMtjIBoDEB
XuVfaxCik+OHgcAfQ2VoLq/gEFqvkEpt2NQnoYfJ1008xrUplIM3qN3b
-----END PRIVATE KEY-----`,
  cert: `-----BEGIN CERTIFICATE-----
MIIBmzCCAUGgAwIBAgIUVf67cwMKSxp8ZwhF6FMtX2m/zZYwCgYIKoZIzj0EAwIw
FDESMBAGA1UEAwwJbG9jYWxob3N0MCAXDTI2MTEwMTIxNDY1M1oYDzIxMjYxMDA4
MjE0NjUzWjAUMRIwEAYDVQQDDAlsb2NhbGhvc3QwWTATBgcqhkjOPQIBBggqhkjO
PQMBBwNCAARcBq1/A+hSbfssTNpNTbXMtjIBoDEBXuVfaxCik+OHgcAfQ2VoLq/g
EFqvkEpt2NQnoYfJ1008xrUplIM3qN3bo28wbTAdBgNVHQ4EFgQU2Kp3QaH+hSsp
eE7qlS71jNW0iTAwHwYDVR0jBBgwFoAU2Kp3QaH+hSspeE7qlS71jNW0iTAwDwYD
VR0TAQH/BAUwAwEB/zAaBgNVHREEEzARgglsb2NhbGhvc3SHBH8AAAEwCgYIKoZI
zj0EAwIDSAAwRQIhAJGHMLqXYxJ3ZvYRTXKKXI7Ees5plSq3pi4oq2DJtiPxAiAg
p/SeVM5JjPUZKnbCaVkE3AaBwmVWT8/Cec6Vc3OwZA==
-----END CERTIFICATE-----`,
};
function ftpServer(opts) {
  const o = opts || {}, tls = require('node:tls');
  const st = { files: new Map(), dirs: new Set(['/']), stors: [], cmds: [], secureData: 0 };
  const onClient = raw => {
    let sock = raw, cwd = '/', data = null, chain = Promise.resolve(), buf = '', prot = false;
    const say = l => sock.write(l + '\r\n');
    const passive = () => new Promise(resolve => {
      const ds = net.createServer();
      // after PROT P the data connection is encrypted too
      const conn = new Promise(r => ds.once('connection', c => { ds.close(); if (prot) { st.secureData++; r(new tls.TLSSocket(c, Object.assign({ isServer: true }, TEST_TLS))); } else r(c); }));
      ds.listen(0, '127.0.0.1', () => { data = conn; resolve(ds.address().port); });
    });
    const read = d => {
      buf += d; let i;
      while ((i = buf.indexOf('\r\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 2); chain = chain.then(() => handle(line)); }
    };
    const abs = n => (n.startsWith('/') ? n : (cwd === '/' ? '/' : cwd + '/') + n).replace(/\/+$/, '') || '/';
    async function handle(line) {
      const sp = line.indexOf(' '), cmd = (sp < 0 ? line : line.slice(0, sp)).toUpperCase(), arg = sp < 0 ? '' : line.slice(sp + 1);
      st.cmds.push(cmd);
      if (cmd === 'AUTH') {
        if (!o.explicit) return say('502 no TLS here');
        say('234 go ahead');
        raw.removeAllListeners('data');
        sock = new tls.TLSSocket(raw, Object.assign({ isServer: true }, TEST_TLS));
        sock.on('error', () => {}); sock.on('data', read);
        return;
      }
      if (cmd === 'PBSZ') return say('200 PBSZ=0');
      if (cmd === 'PROT') { prot = arg === 'P'; return say('200 protection ' + arg); }
      if (o.explicit && !prot && (cmd === 'USER' || cmd === 'STOR')) return say('530 TLS required');
      if (cmd === 'USER') return say('331 password please');
      if (cmd === 'PASS') return say(arg === 'secret' ? '230 welcome' : '530 Login incorrect.');
      if (cmd === 'TYPE') return say('200 binary');
      if (cmd === 'CWD') { const d = abs(arg); if (!st.dirs.has(d)) return say('550 no such folder'); cwd = d; return say('250 ok'); }
      if (cmd === 'MKD') { st.dirs.add(abs(arg)); return say('257 "' + abs(arg) + '" made'); }
      if (cmd === 'EPSV') { if (opts && opts.noEpsv) return say('502 not here'); return say(`229 Entering Extended Passive Mode (|||${await passive()}|)`); }
      if (cmd === 'PASV') { const port = await passive(); return say(`227 Entering Passive Mode (10,0,0,9,${port >> 8},${port & 255})`); }
      if (cmd === 'STOR') {
        const c = await data; say('150 go');
        const chunks = []; await new Promise(r => { c.on('data', d => chunks.push(d)); c.on('end', r); });
        st.files.set(abs(arg), Buffer.concat(chunks).toString('utf8')); st.stors.push(arg);
        return say('226 stored');
      }
      if (cmd === 'RETR') {
        const f = st.files.get(abs(arg)), c = await data;
        if (f === undefined) { c.destroy(); return say('550 not found'); }
        say('150 sending'); await new Promise(r => c.end(f, r)); return say('226 sent');
      }
      if (cmd === 'QUIT') { say('221 bye'); return sock.end(); }
      return say('502 not implemented');
    }
    say('220 mock ftp');
    sock.on('error', () => {});
    sock.on('data', read);
  };
  st.srv = o.implicit ? tls.createServer(TEST_TLS, onClient) : net.createServer(onClient);
  return st;
}

test('sync: plans locked with a passphrase are saved; anything else is still refused', async () => {
  const s = await startServer({});
  try {
    const env = { app: 'money-timeline', encrypted: true, savedAt: '2026-11-01T10:00:00.000Z', vault: { v: 1, kdf: 'PBKDF2', iv: 'aaa', data: 'bbb' } };
    assert.equal((await s.api('PUT', '/api/plan', env)).status, 200);
    assert.deepEqual((await s.api('GET', '/api/plan')).json, env);
    // the conflict check reads the plain savedAt of the envelope
    assert.equal((await s.api('PUT', '/api/plan', Object.assign({}, env, { savedAt: '2026-11-01T10:05:00.000Z', baseSavedAt: '2026-11-01T10:00:00.000Z' }))).status, 200);
    assert.equal((await s.api('PUT', '/api/plan', Object.assign({}, env, { baseSavedAt: '2026-11-01T10:00:00.000Z' }))).status, 409);
    for (const bad of [{ encrypted: true }, { encrypted: 'yes', vault: {} }, { encrypted: true, vault: [] }, { encrypted: true, vault: 'x' }, { vault: {} }, [], { hello: 1 }]) {
      assert.equal((await s.api('PUT', '/api/plan', bad)).status, 400, JSON.stringify(bad));
    }
    // a plain plan can replace the locked one (the passphrase was removed)
    assert.equal((await s.api('PUT', '/api/plan', plan(5))).status, 200);
  } finally { await s.stop(); }
});

test('sync: WebDAV target, secrets hidden, several quick saves give one upload per file', async () => {
  const dav = davServer(), dport = await listen(dav.srv);
  const s = await startServer({});
  try {
    assert.equal((await s.api('PUT', '/api/sync', { delaySec: 0 })).status, 400);
    assert.equal((await s.api('PUT', '/api/sync', { delaySec: 3601 })).status, 400);
    assert.equal((await s.api('PUT', '/api/sync', { delaySec: 1 })).json.delaySec, 1);
    const st = (await s.api('GET', '/api/sync')).json;
    assert.deepEqual(st.kinds.map(k => k.kind), ['webdav', 'dropbox', 'gdrive', 'onedrive', 'ftp', 'sftp']);
    assert.deepEqual(st.kinds.filter(k => k.oauth).map(k => k.kind), ['dropbox', 'gdrive', 'onedrive']);
    assert.equal(st.pending, false); assert.equal(st.nextAt, null);
    const made = await s.api('POST', '/api/sync/targets', { kind: 'webdav', label: 'Nextcloud', config: { url: `http://127.0.0.1:${dport}/dav/Money Timeline/`, username: 'me', password: 'pässword', junk: 'dropped' } });
    assert.equal(made.status, 201);
    const id = made.json.id;
    assert.equal(made.json.config.password, MASK); assert.equal(made.json.config.junk, undefined); assert.equal(made.json.connected, true);
    const all = await s.api('GET', '/api/sync');
    assert.ok(!all.text.includes('pässword'), 'the password is never sent back');
    // sending the mask back keeps the stored password; the folder doesn't exist yet
    assert.equal((await s.api('PUT', '/api/sync/targets/' + id, { label: 'My cloud', config: { password: MASK, username: 'me' } })).json.label, 'My cloud');
    const t1 = (await s.api('POST', `/api/sync/targets/${id}/test`)).json;
    assert.equal(t1.ok, false); assert.match(t1.error, /folder doesn.t exist/);
    // three quick saves: one upload of each file, after the quiet gap, with the plan exactly as stored
    for (const n of [1, 2, 3]) { assert.equal((await s.api('PUT', '/api/plan', plan(n))).status, 200); await sleep(80); }
    const mid = (await s.api('GET', '/api/sync')).json;
    assert.equal(mid.pending, true); assert.ok(mid.nextAt);
    assert.equal(dav.puts.length, 0, 'nothing sent before the quiet gap');
    await waitFor(async () => (await target(s, id)).lastAt, 8000, 'the backup');
    await sleep(1500);
    assert.equal(dav.puts.length, 3, 'one upload per file: ' + dav.puts.join(', '));
    assert.equal(dav.puts[0], NAMES[0]); assert.match(dav.puts[1], NAMES[1]); assert.match(dav.puts[2], NAMES[2]);
    const stored = (await s.api('GET', '/api/plan')).text;
    assert.equal(dav.files.get('/dav/Money Timeline/money-timeline-plan.json'), stored);
    assert.equal(JSON.parse(stored).items[0].amount, 3);
    assert.equal((await target(s, id)).lastError, '');
    assert.deepEqual((await s.api('POST', `/api/sync/targets/${id}/test`)).json, { ok: true });
    // restore: the latest copy from the cloud
    const latest = await s.api('GET', `/api/sync/targets/${id}/latest`);
    assert.equal(latest.status, 200); assert.equal(latest.text, stored);
    // a failed upload is tried once more a little later
    dav.failNext = 1;
    await s.api('PUT', '/api/plan', plan(4));
    await waitFor(async () => (await target(s, id)).lastError, 8000, 'the failure');
    assert.match((await target(s, id)).lastError, /error 500/);
    await waitFor(async () => (await target(s, id)).lastError === '', 8000, 'the retry');
    assert.equal(JSON.parse(dav.files.get('/dav/Money Timeline/money-timeline-plan.json')).items[0].amount, 4);
    // the day's and the month's copies stay the first of the day (found in a review, 2026-11-05): a mistake later that
    // day doesn't overwrite them, and Restore can bring them back
    const today = require('../../src/cloud.js').names(new Date());
    assert.equal(JSON.parse(dav.files.get('/dav/Money Timeline/' + today.daily)).items[0].amount, 3);
    assert.equal(JSON.parse(dav.files.get('/dav/Money Timeline/' + today.monthly)).items[0].amount, 3);
    assert.equal(JSON.parse((await s.api('GET', `/api/sync/targets/${id}/latest?name=${today.daily}`)).text).items[0].amount, 3);
    assert.equal(JSON.parse((await s.api('GET', `/api/sync/targets/${id}/latest?name=../../etc/passwd`)).text).items[0].amount, 4, 'any other name: the latest copy');
    // an empty plan doesn't replace a backup with items in it; Back up now does
    await s.api('PUT', '/api/plan', Object.assign(plan(5), { items: [] }));
    await waitFor(async () => /empty/.test((await target(s, id)).lastError), 8000, 'the empty plan held back');
    assert.equal(JSON.parse(dav.files.get('/dav/Money Timeline/money-timeline-plan.json')).items[0].amount, 4);
    assert.deepEqual((await s.api('POST', '/api/sync/run')).json.results.map(r => r.ok), [true]);
    assert.deepEqual(JSON.parse(dav.files.get('/dav/Money Timeline/money-timeline-plan.json')).items, []);
    // a wrong password is a plain message
    await s.api('PUT', '/api/sync/targets/' + id, { config: { password: 'wrong' } });
    assert.deepEqual((await s.api('POST', `/api/sync/targets/${id}/test`)).json, { ok: false, error: 'The user name or password was refused.' });
    const run = (await s.api('POST', '/api/sync/run')).json;
    assert.deepEqual(run.results, [{ id, ok: false, error: 'The user name or password was refused.' }]);
    // another site can't drive the API, unknown kinds are refused, deleting works
    assert.equal((await s.api('POST', '/api/sync/run', undefined, { origin: 'http://evil.example' })).status, 403);
    assert.equal((await s.api('POST', '/api/sync/targets', { kind: 'gopher' })).status, 400);
    assert.equal((await s.api('POST', '/api/sync/targets', { kind: 'webdav', config: { url: 'ftp://x' } })).status, 400);
    assert.equal((await s.api('DELETE', '/api/sync/targets/' + id)).status, 200);
    assert.equal((await s.api('POST', `/api/sync/targets/${id}/test`)).status, 404);
  } finally { await s.stop(); dav.srv.close(); }
});

test('sync: FTP upload and download end to end, through EPSV and PASV', async () => {
  for (const opts of [{}, { noEpsv: true }]) {
    const ftp = ftpServer(opts), fport = await listen(ftp.srv);
    const s = await startServer({});
    try {
      await s.api('PUT', '/api/sync', { delaySec: 1 });
      const id = (await s.api('POST', '/api/sync/targets', { kind: 'ftp', config: { host: '127.0.0.1', port: String(fport), secure: 'none', username: 'navid', password: 'secret', path: 'backups/mt' } })).json.id;
      assert.deepEqual((await s.api('POST', `/api/sync/targets/${id}/test`)).json, { ok: true });
      assert.ok(ftp.dirs.has('/backups/mt'), 'the folder is made');
      for (const n of [7, 8, 9]) { await s.api('PUT', '/api/plan', plan(n)); await sleep(50); }
      await waitFor(async () => (await target(s, id)).lastAt, 8000, 'the FTP backup');
      await sleep(1200);
      assert.equal(ftp.stors.length, 3, 'one upload per file: ' + ftp.stors.join(', '));
      assert.equal(ftp.stors[0], NAMES[0]); assert.match(ftp.stors[1], NAMES[1]); assert.match(ftp.stors[2], NAMES[2]);
      const stored = (await s.api('GET', '/api/plan')).text;
      assert.equal(ftp.files.get('/backups/mt/money-timeline-plan.json'), stored);
      assert.ok(ftp.cmds.includes(opts.noEpsv ? 'PASV' : 'EPSV'));
      const latest = await s.api('GET', `/api/sync/targets/${id}/latest`);
      assert.equal(latest.status, 200); assert.equal(latest.text, stored);
      await s.api('PUT', '/api/sync/targets/' + id, { config: { password: 'nope' } });
      assert.deepEqual((await s.api('POST', `/api/sync/targets/${id}/test`)).json, { ok: false, error: 'The FTP user name or password was refused.' });
      // a closed port is a plain message too
      await s.api('PUT', '/api/sync/targets/' + id, { config: { port: '1' } });
      const closed = (await s.api('POST', `/api/sync/targets/${id}/test`)).json;
      assert.equal(closed.ok, false); assert.match(closed.error, /refused the connection on port 1/);
      // the view never shows the password
      assert.equal((await target(s, id)).config.password, MASK);
    } finally { await s.stop(); ftp.srv.close(); }
  }
});

test('sync: FTPS with explicit and implicit TLS, data connections encrypted too', async () => {
  for (const mode of ['explicit', 'implicit']) {
    const ftp = ftpServer({ [mode]: true }), fport = await listen(ftp.srv);
    const s = await startServer({});
    try {
      const cfg = { host: '127.0.0.1', port: String(fport), secure: mode, certificate: 'check', username: 'navid', password: 'secret', path: '/mt' };
      const id = (await s.api('POST', '/api/sync/targets', { kind: 'ftp', config: cfg })).json.id;
      // a self-signed certificate is refused unless the user accepts any certificate
      const t = (await s.api('POST', `/api/sync/targets/${id}/test`)).json;
      assert.equal(t.ok, false); assert.match(t.error, /certificate isn.t trusted.*Accept any certificate/);
      await s.api('PUT', '/api/sync/targets/' + id, { config: { certificate: 'any' } });
      assert.deepEqual((await s.api('POST', `/api/sync/targets/${id}/test`)).json, { ok: true }, mode);
      await s.api('PUT', '/api/plan', plan(21));
      assert.deepEqual((await s.api('POST', '/api/sync/run')).json.results, [{ id, ok: true, error: '' }]);
      assert.equal(ftp.stors.length, 3);
      assert.equal(ftp.secureData, 3);
      assert.equal(JSON.parse(ftp.files.get('/mt/money-timeline-plan.json')).items[0].amount, 21);
      assert.equal(JSON.parse((await s.api('GET', `/api/sync/targets/${id}/latest`)).text).items[0].amount, 21);
      // (the first AUTH is the connection that refused the certificate)
      if (mode === 'explicit') assert.ok(ftp.cmds.join(' ').startsWith('AUTH AUTH PBSZ PROT USER PASS TYPE'), ftp.cmds.join(' '));
    } finally { await s.stop(); ftp.srv.close(); }
  }
  // a server without TLS, asked for explicit TLS
  const plain = ftpServer({}), pport = await listen(plain.srv);
  const s = await startServer({});
  try {
    const id = (await s.api('POST', '/api/sync/targets', { kind: 'ftp', config: { host: '127.0.0.1', port: String(pport), secure: 'explicit', username: 'navid', password: 'secret' } })).json.id;
    assert.match((await s.api('POST', `/api/sync/targets/${id}/test`)).json.error, /doesn.t offer TLS/);
  } finally { await s.stop(); plain.srv.close(); }
});

test('sync: what is waiting is sent when the server is stopped', async () => {
  const dav = davServer(), dport = await listen(dav.srv);
  dav.dirs.add('/dav/mt/');
  const s = await startServer({});
  try {
    await s.api('PUT', '/api/sync', { delaySec: 600 });
    await s.api('POST', '/api/sync/targets', { kind: 'webdav', config: { url: `http://127.0.0.1:${dport}/dav/mt`, username: 'me', password: 'pässword' } });
    await s.api('PUT', '/api/plan', plan(42));
    assert.equal((await s.api('GET', '/api/sync')).json.pending, true);
    assert.equal(dav.puts.length, 0);
    s.proc.kill('SIGTERM');
    await s.exited;
    assert.equal(dav.puts.length, 3);
    assert.equal(JSON.parse(dav.files.get('/dav/mt/money-timeline-plan.json')).items[0].amount, 42);
  } finally { s.proc.kill(); dav.srv.close(); }
});

test('sync: SFTP without the program or the server gives a clean error', async () => {
  const s = await startServer({ SFTP_TIMEOUT_MS: '20000' });
  try {
    const id = (await s.api('POST', '/api/sync/targets', { kind: 'sftp', config: { host: '127.0.0.1', port: '1', username: 'navid', password: 'pw', path: 'mt' } })).json.id;
    const r = (await s.api('POST', `/api/sync/targets/${id}/test`)).json;
    assert.equal(r.ok, false);
    // either "isn't installed" (no sftp/sshpass here) or "refused the connection" (installed, nothing listening)
    assert.match(r.error, /isn.t installed|refused the connection|didn.t answer|SFTP failed/);
    assert.ok(!/\n\s+at /.test(r.error), 'no stack trace');
    // values that could be read as options or commands are refused before anything runs
    await s.api('PUT', '/api/sync/targets/' + id, { config: { host: '-oProxyCommand=touch /tmp/x' } });
    assert.match((await s.api('POST', `/api/sync/targets/${id}/test`)).json.error, /server address can only have/);
    await s.api('PUT', '/api/sync/targets/' + id, { config: { host: 'nas.local', path: 'mt"\n!rm -rf ~' } });
    assert.match((await s.api('POST', `/api/sync/targets/${id}/test`)).json.error, /can.t contain quotes/);
    assert.equal((await target(s, id)).config.password, MASK);
  } finally { await s.stop(); }
});

test('sync: Dropbox sign-in through /oauth/start and /oauth/callback, then a backup with the new token', async () => {
  const seen = { token: [], uploads: [] };
  const mock = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      if (req.url === '/oauth2/token') {
        seen.token.push(Object.fromEntries(new URLSearchParams(body)));
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ access_token: 'AT-1', expires_in: 14400, refresh_token: 'RT-1', token_type: 'bearer' }));
      }
      if (req.url === '/2/files/upload') {
        seen.uploads.push({ auth: req.headers.authorization, arg: JSON.parse(req.headers['dropbox-api-arg']), body });
        res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{}');
      }
      res.writeHead(404); res.end();
    });
  });
  const mport = await listen(mock);
  const s = await startServer({ MT_OAUTH_BASE_DROPBOX: `http://127.0.0.1:${mport}` });
  try {
    const id = (await s.api('POST', '/api/sync/targets', { kind: 'dropbox', config: { clientId: 'appkey1' } })).json.id;
    assert.equal((await target(s, id)).connected, false);
    const start = await s.api('GET', '/oauth/start?target=' + id);
    assert.equal(start.status, 302);
    const loc = new URL(start.headers.get('location'));
    assert.equal(loc.origin + loc.pathname, `http://127.0.0.1:${mport}/oauth2/authorize`);
    const q = Object.fromEntries(loc.searchParams);
    assert.equal(q.client_id, 'appkey1'); assert.equal(q.response_type, 'code'); assert.equal(q.token_access_type, 'offline');
    assert.equal(q.code_challenge_method, 'S256'); assert.match(q.state, /^[0-9a-f]{32}$/);
    assert.equal(q.redirect_uri, `http://127.0.0.1:${s.port}/oauth/callback`, 'built from the Host the page was opened under');
    // a made-up state is refused
    const bad = await s.api('GET', '/oauth/callback?code=x&state=nope');
    assert.equal(bad.status, 400); assert.match(bad.text, /old or was already used/);
    const cb = await s.api('GET', `/oauth/callback?code=THE-CODE&state=${q.state}`);
    assert.equal(cb.status, 200);
    assert.match(cb.text, /Connected to Dropbox\. You can close this window\./);
    assert.match(cb.text, /window\.opener\.postMessage\(\{ mtOauth: 'done', target: \d+ \}, location\.origin\)/, 'only to the app on the same address');
    const tk = seen.token[0];
    assert.equal(tk.code, 'THE-CODE'); assert.equal(tk.grant_type, 'authorization_code'); assert.equal(tk.client_id, 'appkey1');
    assert.equal(tk.redirect_uri, q.redirect_uri);
    assert.equal(crypto.createHash('sha256').update(tk.code_verifier).digest('base64url'), q.code_challenge, 'the verifier matches the challenge');
    // the state works only once
    assert.equal((await s.api('GET', `/oauth/callback?code=THE-CODE&state=${q.state}`)).status, 400);
    const t = await target(s, id);
    assert.equal(t.connected, true); assert.equal(t.config.refreshToken, MASK); assert.equal(t.config.accessToken, MASK);
    // a backup now uses the new token
    await s.api('PUT', '/api/plan', plan(11));
    const run = (await s.api('POST', '/api/sync/run')).json;
    assert.deepEqual(run.results, [{ id, ok: true, error: '' }]);
    assert.equal(seen.uploads.length, 3);
    assert.equal(seen.uploads[0].auth, 'Bearer AT-1');
    assert.deepEqual(seen.uploads[0].arg, { path: '/money-timeline-plan.json', mode: 'overwrite', mute: true });
    assert.equal(JSON.parse(seen.uploads[0].body).items[0].amount, 11);
    // the provider said no
    const again = new URL((await s.api('GET', '/oauth/start?target=' + id)).headers.get('location')).searchParams.get('state');
    const denied = await s.api('GET', `/oauth/callback?error=access_denied&error_description=The+user+denied&state=${again}`);
    assert.equal(denied.status, 400); assert.match(denied.text, /Dropbox said: The user denied/);
    // a new app key drops the old sign-in
    await s.api('PUT', '/api/sync/targets/' + id, { config: { clientId: 'otherkey' } });
    assert.equal((await target(s, id)).connected, false);
    // a target without an app key can't start
    const none = (await s.api('POST', '/api/sync/targets', { kind: 'onedrive', config: {} })).json.id;
    const ns = await s.api('GET', '/oauth/start?target=' + none);
    assert.equal(ns.status, 400); assert.match(ns.text, /client ID first/);
  } finally { await s.stop(); mock.close(); }
});

test('sync: the backup folder is listed as a fixed target and can be tested and read back', async () => {
  const tmp = mkdtempSync(join(os.tmpdir(), 'mt-folder-'));
  const s = await startServer({ BACKUP_DIR: join(tmp, 'cloud') });
  try {
    await s.api('PUT', '/api/plan', plan(3));
    const f = (await s.api('GET', '/api/sync')).json.targets[0];
    assert.equal(f.id, 'folder'); assert.equal(f.kind, 'folder'); assert.equal(f.readOnly, true); assert.ok(f.lastAt);
    assert.deepEqual((await s.api('POST', '/api/sync/targets/folder/test')).json, { ok: true });
    assert.equal(JSON.parse((await s.api('GET', '/api/sync/targets/folder/latest')).text).items[0].amount, 3);
    assert.equal((await s.api('DELETE', '/api/sync/targets/folder')).status, 400);
    assert.deepEqual((await s.api('POST', '/api/sync/run')).json.results, [{ id: 'folder', ok: true, error: '' }]);
  } finally { await s.stop(); }
});
