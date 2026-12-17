// Money Timeline server: serves the app and keeps your plan in a SQLite database.
//   GET  /               the app, with a small adapter that loads and saves through this server
//   GET  /api/plan       the current plan (204 when there is none yet)
//   PUT  /api/plan       save the plan (or a plan locked with a passphrase); every save is also kept as a version
//   GET  /api/versions   the saved versions (newest first), GET /api/versions/:id one of them
//   GET  /api/backup     the backup folder's status
//   /api/files           receipts (src/app/files.js): GET the list, GET/PUT/DELETE /api/files/:id one file, kept in DATA_DIR/files
//   /api/sync...         synced cloud backup (server/sync.mjs): settings, targets, test, run now, latest copy
//   GET  /oauth/start?target=:id, /oauth/callback   signing in to Dropbox, Google Drive or OneDrive
//   GET  /health         for Docker
//   GET  /manifest.webmanifest, /icon.svg, /sw.js   what the browser needs to install the app (service worker: server/sw.js)
// Settings (environment): PORT (8080), DATA_DIR (./data), KEEP_VERSIONS (500), BACKUP_DIR, SEED_FROM, ALLOWED_HOSTS
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, renameSync, readdirSync, unlinkSync, mkdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { createSync } from './sync.mjs';
import { versionsToDrop } from './versions.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = +process.env.PORT || 8080;
// only this computer by default (in Docker the port is published to 127.0.0.1 only); HOST=0.0.0.0 inside the container
const BIND = process.env.HOST || '127.0.0.1';
// names the page may be opened under; other names are refused, so a web page elsewhere can't reach your plan (DNS rebinding)
const ALLOWED_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'].concat(String(process.env.ALLOWED_HOSTS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean)));
const DATA_DIR = process.env.DATA_DIR || join(root, 'data');
const KEEP = +process.env.KEEP_VERSIONS || 500;
const MAX_BODY = 20 * 1024 * 1024;
// Receipts and other files of the plan: one JSON record per file in DATA_DIR/files (see src/app/files.js), encrypted
// by the page when the plan has a password. A PDF can be up to 5 MB, in base64 about 6.7 MB: 8 MB leaves room.
const FILES_DIR = join(DATA_DIR, 'files');
const MAX_FILE_BODY = 8 * 1024 * 1024;
// a strict id: letters, digits, - and _ only, so a name can never point outside the files folder
const FILE_ID = /^[A-Za-z0-9_-]{6,64}$/;
const FILE_TYPES = ['image/jpeg', 'application/pdf'];
const B64 = /^[A-Za-z0-9+/]*={0,2}$/;
const isFileRecord = (d, id) => !!d && typeof d === 'object' && !Array.isArray(d) && d.id === id && typeof d.data === 'string' && d.data.length > 0 && B64.test(d.data) &&
  (d.encrypted === true ? typeof d.iv === 'string' && B64.test(d.iv) : FILE_TYPES.includes(d.type) && Number.isFinite(d.size));
const filePath = id => join(FILES_DIR, id + '.json');
// Optional backup folder: after every save the plan is also written there as JSON (plus one copy per day, the
// last 30 days). Point it at a OneDrive, Dropbox, Google Drive or iCloud Drive folder and the plan is backed up to the cloud.
const BACKUP_DIR = process.env.BACKUP_DIR || '';
const backupState = { dir: BACKUP_DIR, lastAt: '', error: '' };
function writeBackup(json, at) {
  if (!BACKUP_DIR) return;
  try {
    mkdirSync(BACKUP_DIR, { recursive: true });
    const put = (name, text) => { const tmp = join(BACKUP_DIR, '.' + name + '.tmp'); writeFileSync(tmp, text); renameSync(tmp, join(BACKUP_DIR, name)); };
    const pretty = JSON.stringify(JSON.parse(json), null, 2);
    put('money-timeline-plan.json', pretty);
    put(`money-timeline-${at.slice(0, 10)}.json`, pretty);
    readdirSync(BACKUP_DIR).filter(f => /^money-timeline-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().slice(0, -30).forEach(f => unlinkSync(join(BACKUP_DIR, f)));
    backupState.lastAt = at; backupState.error = '';
  } catch (e) { backupState.error = e.message; console.warn('Backup failed:', e.message); }
}
// a plan, or a plan locked with a passphrase (src/vault.js: { encrypted: true, vault: {...}, savedAt }); nothing else
const isPlan = d => !!d && typeof d === 'object' && !Array.isArray(d) && (
  (Array.isArray(d.items) && !!d.settings && typeof d.settings === 'object') ||
  (d.encrypted === true && !!d.vault && typeof d.vault === 'object' && !Array.isArray(d.vault)));

mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(join(DATA_DIR, 'money-timeline.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS plan (id INTEGER PRIMARY KEY CHECK (id = 1), json TEXT NOT NULL, saved_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS versions (id INTEGER PRIMARY KEY AUTOINCREMENT, json TEXT NOT NULL, saved_at TEXT NOT NULL, app_version TEXT);
`);
const q = {
  get: db.prepare('SELECT json FROM plan WHERE id = 1'),
  put: db.prepare('INSERT INTO plan (id, json, saved_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json, saved_at = excluded.saved_at'),
  addVersion: db.prepare('INSERT INTO versions (json, saved_at, app_version) VALUES (?, ?, ?)'),
  prune: db.prepare('DELETE FROM versions WHERE id <= (SELECT id FROM versions ORDER BY id DESC LIMIT 1 OFFSET ?)'),
  versionTimes: db.prepare('SELECT id, saved_at FROM versions ORDER BY id DESC'),
  dropVersion: db.prepare('DELETE FROM versions WHERE id = ?'),
  versions: db.prepare('SELECT id, saved_at AS savedAt, app_version AS appVersion, length(json) AS size FROM versions ORDER BY id DESC LIMIT 200'),
  version: db.prepare('SELECT json FROM versions WHERE id = ?'),
  allVersions: db.prepare('SELECT id, json FROM versions'),
  dropVersion: db.prepare('DELETE FROM versions WHERE id = ?'),
};
// after you turn on encryption: the versions and daily backup files from before it are removed on request,
// so only encrypted copies of the plan are left on this computer
const isSealed = text => { try { const d = JSON.parse(text); return d && d.encrypted === true && !!d.vault; } catch (e) { return false; } };
function purgeUnencrypted() {
  let removed = 0;
  db.exec('BEGIN');
  try { for (const row of q.allVersions.all()) if (!isSealed(row.json)) { q.dropVersion.run(row.id); removed++; } db.exec('COMMIT'); }
  catch (e) { db.exec('ROLLBACK'); throw e; }
  if (BACKUP_DIR) {
    try {
      for (const name of readdirSync(BACKUP_DIR).filter(n => /^money-timeline-.*\.json$/.test(n))) {
        const p = join(BACKUP_DIR, name);
        if (!isSealed(readFileSync(p, 'utf8'))) { unlinkSync(p); removed++; }
      }
    } catch (e) { console.warn('Couldn’t clean the backup folder:', e.message); }
  }
  return removed;
}

// First start: take the plan from an existing Money Timeline page or backup (SEED_FROM), if there is one
const SEED = process.env.SEED_FROM;
if (SEED && !q.get.get()) {
  try {
    let text = readFileSync(SEED, 'utf8');
    const tag = '<script type="application/json" id="mt-data">';
    const at = text.lastIndexOf(tag);
    if (at >= 0) text = text.slice(at + tag.length, text.indexOf('</script>', at));
    const d = JSON.parse(text);
    if (isPlan(d)) {
      const now = new Date().toISOString(), json = JSON.stringify(d);
      q.put.run(json, now); q.addVersion.run(json, now, 'seed');
      console.log(d.encrypted ? `Imported the locked plan from ${SEED}` : `Imported ${d.items.length} items from ${SEED}`);
    }
  } catch (e) { console.warn(`Couldn't import ${SEED}: ${e.message}`); }
}

// the backup folder as the sync module sees it: written on every save (as before), and listed with the cloud targets
const folder = {
  dir: BACKUP_DIR, state: backupState,
  write() {
    const row = q.get.get();
    if (!row) return { id: 'folder', ok: false, error: 'There is no plan to back up yet.' };
    writeBackup(row.json, new Date().toISOString());
    return { id: 'folder', ok: !backupState.error, error: backupState.error };
  },
  test() {
    try { mkdirSync(BACKUP_DIR, { recursive: true }); const f = join(BACKUP_DIR, '.money-timeline-test.tmp'); writeFileSync(f, 'ok'); unlinkSync(f); return { ok: true }; }
    catch (e) { return { ok: false, error: `Can’t write to the backup folder ${BACKUP_DIR}: ${e.message}` }; }
  },
  read(name) { try { return readFileSync(join(BACKUP_DIR, name), 'utf8'); } catch (e) { return null; } },
};
const sync = createSync({ db, dataDir: DATA_DIR, getPlan: () => q.get.get(), folder });

// the page loads and saves through these two calls instead of writing into the HTML file
const HOST = `<script id="mt-host">
window.MoneyTimelineHost = {
  name: 'the server',
  about: 'a SQLite database on this computer, with every saved version kept',
  backup: () => fetch('api/backup', { cache: 'no-store' }).then(r => r.json()),
  load: () => fetch('api/plan', { cache: 'no-store' }).then(r => { if (r.status === 204) return null; if (!r.ok) throw new Error('load ' + r.status); return r.json(); }),
  purgeUnencrypted: () => fetch('api/versions/purge-unencrypted', { method: 'POST' }).then(r => { if (!r.ok) throw new Error('purge ' + r.status); return r.json(); }),
  // synced cloud backup, run by the server (see server/sync.mjs)
  sync: (method, path, body) => fetch('api/sync' + (path || ''), { method, cache: 'no-store', headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined }).then(async r => { const t = await r.text(); let d = null; try { d = t ? JSON.parse(t) : null; } catch (e) { d = t; } if (!r.ok) throw Object.assign(new Error((d && d.error) || 'error ' + r.status), { status: r.status }); return d; }),
  // receipts (src/app/files.js): kept on the server too, so your other devices see them
  putFile: (id, rec) => fetch('api/files/' + encodeURIComponent(id), { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(rec) }).then(r => { if (!r.ok) throw new Error('file ' + r.status); }),
  getFile: id => fetch('api/files/' + encodeURIComponent(id), { cache: 'no-store' }).then(r => { if (r.status === 404) return null; if (!r.ok) throw new Error('file ' + r.status); return r.json(); }),
  deleteFile: id => fetch('api/files/' + encodeURIComponent(id), { method: 'DELETE' }).then(r => { if (!r.ok && r.status !== 404) throw new Error('file ' + r.status); }),
  listFiles: () => fetch('api/files', { cache: 'no-store' }).then(r => { if (!r.ok) throw new Error('files ' + r.status); return r.json(); }),
  save: data => fetch('api/plan', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) }).then(r => { if (r.status === 409) throw Object.assign(new Error('changed elsewhere'), { conflict: true }); if (!r.ok) throw new Error('save ' + r.status); }),
};
</script>`;
let page = null;
function appPage() {
  if (page && process.env.NODE_ENV === 'production') return page;
  const html = readFileSync(join(root, 'dist/money-timeline.html'), 'utf8');
  page = html.replace(/<script>/, () => HOST + '\n<script>');
  return page;
}

const APP_VERSION = (() => { try { return String(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version || '0'); } catch (e) { return '0'; } })();
const MANIFEST = {
  name: 'Money Timeline', short_name: 'Money', start_url: '/', scope: '/', display: 'standalone',
  background_color: '#f4f5f7', theme_color: '#0e7c6b',
  icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
};

function send(res, status, body, type, headers) {
  res.writeHead(status, Object.assign({ 'content-type': type || 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'content-security-policy': "frame-ancestors 'none'", 'referrer-policy': 'no-referrer' }, headers));
  res.end(body);
}
const json = (res, status, o) => send(res, status, JSON.stringify(o));
function readBody(req, limit) {
  const max = limit || MAX_BODY;
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    let over = false;
    req.on('data', c => { if (over) return; size += c.length; if (size > max) { over = true; chunks.length = 0; reject(Object.assign(new Error('too large'), { status: 413 })); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
async function readJson(req) {
  const text = await readBody(req);
  if (!text.trim()) return {};
  try { const o = JSON.parse(text); if (o && typeof o === 'object' && !Array.isArray(o)) return o; } catch (e) { /* below */ }
  throw Object.assign(new Error('not a JSON object'), { status: 400 });
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' })[c]);
// the small page the sign-in window ends on; it tells the app and closes itself
function oauthPage(res, status, title, text, target) {
  const script = target ? `<script>window.opener && window.opener.postMessage({ mtOauth: 'done', target: ${JSON.stringify(target)} }, location.origin); setTimeout(function () { window.close(); }, 300);</script>` : '';
  send(res, status, `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>
<body style="font: 16px/1.5 system-ui, sans-serif; max-width: 32em; margin: 4em auto; padding: 0 16px"><h1 style="font-size: 1.3em">${esc(title)}</h1><p>${esc(text)}</p>${script}</body></html>`, 'text/html; charset=utf-8');
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const hostName = String(req.headers.host || '').toLowerCase().replace(/:\d+$/, '');
    if (!ALLOWED_HOSTS.has(hostName)) return send(res, 403, '{"error":"this server only answers on localhost; set ALLOWED_HOSTS to add other names"}');
    // a change sent by a page on another site (a form or a plain POST needs no CORS permission) is refused
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.headers.origin) {
      let o = ''; try { o = new URL(req.headers.origin).hostname.toLowerCase(); } catch (e) { o = ''; }
      if (!ALLOWED_HOSTS.has(o)) return send(res, 403, '{"error":"requests from other sites are refused"}');
    }
    const p = url.pathname;
    if (req.method === 'GET' && (p === '/' || p === '/index.html')) return send(res, 200, appPage(), 'text/html; charset=utf-8');
    if (req.method === 'GET' && p === '/health') return send(res, 200, '{"ok":true}');
    // installable app (PWA): manifest, icon and a small service worker
    if (req.method === 'GET' && p === '/manifest.webmanifest') return send(res, 200, JSON.stringify(MANIFEST), 'application/manifest+json', { 'cache-control': 'no-cache' });
    if (req.method === 'GET' && p === '/icon.svg') return send(res, 200, readFileSync(join(root, 'server/icon.svg'), 'utf8'), 'image/svg+xml', { 'cache-control': 'max-age=3600' });
    if (req.method === 'GET' && p === '/sw.js') return send(res, 200, readFileSync(join(root, 'server/sw.js'), 'utf8').replace('__VERSION__', () => APP_VERSION), 'text/javascript; charset=utf-8', { 'cache-control': 'no-cache', 'service-worker-allowed': '/' });
    // the demo library the demo wizard builds plans from (made-up data, see demos/README.md)
    if (req.method === 'GET' && p === '/demos/library.json') { try { return send(res, 200, readFileSync(join(root, 'dist/demos/library.json'), 'utf8'), 'application/json; charset=utf-8', { 'cache-control': 'max-age=3600' }); } catch (e) { return send(res, 404, '{"error":"no demo library"}'); } }
    if (p === '/api/plan' && req.method === 'GET') {
      const row = q.get.get();
      return row ? send(res, 200, row.json) : send(res, 204, '');
    }
    if (p === '/api/plan' && req.method === 'PUT') {
      const text = await readBody(req);
      let d;
      try { d = JSON.parse(text); } catch (e) { return send(res, 400, '{"error":"not JSON"}'); }
      if (!isPlan(d)) return send(res, 400, '{"error":"not a Money Timeline plan"}');
      // refuse a save made on top of an older version (for example a second tab): the page then asks you to reload;
      // also from a page that opened while the database was empty (base '') once a plan is stored (bug found 2026-11-05)
      const stored = q.get.get(), base = d.baseSavedAt;
      if (stored && base !== undefined) { let cur = ''; try { cur = JSON.parse(stored.json).savedAt || ''; } catch (e) { cur = ''; } if (cur !== String(base || '')) return send(res, 409, '{"error":"changed elsewhere"}'); }
      delete d.baseSavedAt;
      const at = new Date().toISOString(), json = JSON.stringify(d);
      db.exec('BEGIN');
      try { q.put.run(json, at); q.addVersion.run(json, at, String(d.appVersion || '')); versionsToDrop(q.versionTimes.all(), Date.now()).forEach(id => q.dropVersion.run(id)); q.prune.run(KEEP); db.exec('COMMIT'); writeBackup(json, at); }
      catch (e) { db.exec('ROLLBACK'); throw e; }
      sync.changed();
      return send(res, 200, JSON.stringify({ ok: true, savedAt: at }));
    }
    if (p === '/api/versions' && req.method === 'GET') return send(res, 200, JSON.stringify(q.versions.all()));
    if (p === '/api/versions/purge-unencrypted' && req.method === 'POST') {
      const row = q.get.get();
      if (!row || !isSealed(row.json)) return send(res, 409, '{"error":"the plan itself isn’t encrypted"}');
      return send(res, 200, JSON.stringify({ removed: purgeUnencrypted() }));
    }
    if (p === '/api/backup' && req.method === 'GET') return send(res, 200, JSON.stringify({ enabled: !!BACKUP_DIR, lastAt: backupState.lastAt, error: backupState.error }));
    // receipts: the list, and one file by its id
    if (p === '/api/files' && req.method === 'GET') {
      let names = [];
      try { names = readdirSync(FILES_DIR); } catch (e) { names = []; }
      const list = names.map(n => n.match(/^([A-Za-z0-9_-]{6,64})\.json$/)).filter(Boolean).map(x => { const st = statSync(join(FILES_DIR, x[0])); return { id: x[1], size: st.size, at: st.mtime.toISOString() }; });
      return json(res, 200, list);
    }
    const fm = p.match(/^\/api\/files\/([^/]*)$/);
    if (fm) {
      let id = '';
      try { id = decodeURIComponent(fm[1]); } catch (e) { id = ''; }
      if (!FILE_ID.test(id)) return json(res, 400, { error: 'not a file id' });
      if (req.method === 'GET') { try { return send(res, 200, readFileSync(filePath(id), 'utf8')); } catch (e) { return json(res, 404, { error: 'not found' }); } }
      if (req.method === 'PUT') {
        const text = await readBody(req, MAX_FILE_BODY);
        let d;
        try { d = JSON.parse(text); } catch (e) { return json(res, 400, { error: 'not JSON' }); }
        if (!isFileRecord(d, id)) return json(res, 400, { error: 'not a Money Timeline file' });
        mkdirSync(FILES_DIR, { recursive: true });
        const tmp = join(FILES_DIR, '.' + id + '.tmp');
        writeFileSync(tmp, JSON.stringify(d)); renameSync(tmp, filePath(id));
        return json(res, 200, { ok: true });
      }
      if (req.method === 'DELETE') {
        if (!existsSync(filePath(id))) return json(res, 404, { error: 'not found' });
        unlinkSync(filePath(id));
        return json(res, 200, { ok: true });
      }
      return json(res, 405, { error: 'method not allowed' });
    }
    const m = p.match(/^\/api\/versions\/(\d+)$/);
    if (m && req.method === 'GET') { const row = q.version.get(+m[1]); return row ? send(res, 200, row.json) : send(res, 404, '{"error":"not found"}'); }

    // synced cloud backup
    if (p === '/api/sync' && req.method === 'GET') return json(res, 200, sync.status());
    if (p === '/api/sync' && req.method === 'PUT') { const b = await readJson(req); sync.setDelay(b.delaySec); return json(res, 200, sync.status()); }
    if (p === '/api/sync/run' && req.method === 'POST') return json(res, 200, { results: await sync.runNow() });
    if (p === '/api/sync/targets' && req.method === 'POST') return json(res, 201, sync.create(await readJson(req)));
    const t = p.match(/^\/api\/sync\/targets\/(\d+|folder)(\/test|\/latest)?$/);
    if (t) {
      const id = t[1] === 'folder' ? 'folder' : +t[1], sub = t[2] || '';
      if (sub === '/test' && req.method === 'POST') { const r = await sync.test(id); return r ? json(res, 200, r) : json(res, 404, { error: 'not found' }); }
      if (sub === '/latest' && req.method === 'GET') {
        let text;
        try { text = await sync.latest(id, url.searchParams.get('name')); } catch (e) { return json(res, 502, { error: e.message }); }
        return text === undefined ? json(res, 404, { error: 'not found' }) : text === null ? json(res, 404, { error: 'There is no backup there yet.' }) : send(res, 200, text);
      }
      if (!sub && id === 'folder' && (req.method === 'PUT' || req.method === 'DELETE')) return json(res, 400, { error: 'The backup folder is set with BACKUP_DIR (MT_BACKUP_DIR in docker-compose.yml).' });
      if (!sub && req.method === 'PUT') { const r = sync.update(id, await readJson(req)); return r ? json(res, 200, r) : json(res, 404, { error: 'not found' }); }
      if (!sub && req.method === 'DELETE') return sync.remove(id) ? json(res, 200, { ok: true }) : json(res, 404, { error: 'not found' });
    }
    // OAuth: the redirect address is built from the name the page was opened under, so it matches the one registered
    if (p === '/oauth/start' && req.method === 'GET') {
      const id = +url.searchParams.get('target');
      try { return send(res, 302, '', 'text/plain', { location: await sync.oauthStart(id, `http://${req.headers.host}/oauth/callback`) }); }
      catch (e) { if (!e.status) throw e; return oauthPage(res, 400, 'Couldn’t start the sign-in', e.message); }
    }
    if (p === '/oauth/callback' && req.method === 'GET') {
      try { const r = await sync.oauthCallback(Object.fromEntries(url.searchParams)); return oauthPage(res, 200, `Connected to ${r.label}`, `Connected to ${r.label}. You can close this window.`, r.id); }
      catch (e) { return oauthPage(res, 400, 'Not connected', e.message); }
    }
    send(res, 404, '{"error":"not found"}');
  } catch (e) {
    send(res, e.status || 500, JSON.stringify({ error: e.status ? e.message : 'server error' }));
    if (!e.status) console.error(e);
  }
});
server.listen(PORT, BIND, () => console.log(`Money Timeline on http://localhost:${PORT} (listening on ${BIND}, data in ${DATA_DIR})`));
// before stopping, send the cloud backups that are still waiting (Docker gives 10 seconds)
let stopping = false;
const stop = async () => {
  if (stopping) return; stopping = true;
  server.close();
  try { await sync.flush(+process.env.SYNC_FLUSH_MS || 8000); } catch (e) { console.warn('Cloud backup on stop failed:', e.message); }
  sync.stop(); db.close(); process.exit(0);
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
