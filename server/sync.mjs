// Synced backup: after a change to the plan, a copy goes to every cloud target the user set up, once the
// changes have stopped for delaySec (but never later than max(5 x delaySec, 5 minutes) after the first one).
// Three files per target: the latest copy, one per weekday and one per month (src/cloud.js names()).
// Targets and their settings (secrets included) live in the SQLite database next to the plan; the API never
// returns a secret: it shows "••••", and "••••" sent back means "keep what is stored".
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { ftp } from './ftp.mjs';
import { makeSftp } from './sftp.mjs';

const require = createRequire(import.meta.url);
const MTCloud = require('../src/cloud.js');

export const MASK = '••••';
const TOKEN_KEYS = ['accessToken', 'refreshToken'];
const KEEP_KEYS = ['expiresAt', 'folderId'];
const OAUTH = ['dropbox', 'gdrive', 'onedrive'];

// when the backup is due (ms): delaySec after the last change, but at most max(5 x delaySec, 5 minutes) after the first
export const dueTime = (firstAt, lastAt, delaySec) => Math.min(lastAt + delaySec * 1000, firstAt + Math.max(5 * delaySec * 1000, 300000));

export function createSync({ db, dataDir, getPlan, folder, env = process.env, log = console }) {
  // tests point the OAuth providers at a mock server
  OAUTH.forEach(k => { const base = env['MT_OAUTH_BASE_' + k.toUpperCase()]; if (base) MTCloud.setBase(k, base); });
  const MIN_DELAY = Math.max(1, +env.SYNC_MIN_DELAY || 5), MAX_DELAY = 3600;
  const RETRY_MS = (+env.SYNC_RETRY_SEC || 60) * 1000;
  const RUN_TIMEOUT = +env.SYNC_TIMEOUT_MS || 120000;
  const providers = Object.assign({}, MTCloud.providers, { ftp, sftp: makeSftp(dataDir) });

  db.exec(`
    CREATE TABLE IF NOT EXISTS sync_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sync_targets (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, label TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 1, config TEXT NOT NULL DEFAULT '{}', last_at TEXT NOT NULL DEFAULT '', last_error TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
  `);
  const q = {
    getSetting: db.prepare('SELECT value FROM sync_settings WHERE key = ?'),
    setSetting: db.prepare('INSERT INTO sync_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'),
    delSetting: db.prepare('DELETE FROM sync_settings WHERE key = ?'),
    all: db.prepare('SELECT * FROM sync_targets ORDER BY id'),
    one: db.prepare('SELECT * FROM sync_targets WHERE id = ?'),
    add: db.prepare('INSERT INTO sync_targets (kind, label, enabled, config, created_at) VALUES (?, ?, ?, ?, ?)'),
    edit: db.prepare('UPDATE sync_targets SET label = ?, enabled = ?, config = ? WHERE id = ?'),
    config: db.prepare('UPDATE sync_targets SET config = ? WHERE id = ?'),
    result: db.prepare('UPDATE sync_targets SET last_at = ?, last_error = ? WHERE id = ?'),
    fail: db.prepare('UPDATE sync_targets SET last_error = ? WHERE id = ?'),
    del: db.prepare('DELETE FROM sync_targets WHERE id = ?'),
  };
  const setting = (k, d) => { const r = q.getSetting.get(k); return r ? r.value : d; };
  const delaySec = () => +setting('delaySec', '30') || 30;
  const bad = msg => Object.assign(new Error(msg), { status: 400 });
  const cfgOf = row => { try { return JSON.parse(row.config) || {}; } catch (e) { return {}; } };

  /* ---------- targets ---------- */
  const secretKeys = kind => providers[kind].fields.filter(f => f.secret).map(f => f.key).concat(TOKEN_KEYS);
  function connected(kind, c) {
    if (OAUTH.includes(kind)) return !!c.refreshToken;
    if (kind === 'webdav') return !!c.url;
    return !!(c.host && (c.password || c.privateKey || kind === 'ftp'));
  }
  function view(row) {
    const c = cfgOf(row), shown = {};
    const keys = providers[row.kind] ? providers[row.kind].fields.map(f => f.key).concat(TOKEN_KEYS, KEEP_KEYS) : [];
    const secret = providers[row.kind] ? secretKeys(row.kind) : [];
    keys.forEach(k => { if (c[k] !== undefined && c[k] !== '') shown[k] = secret.includes(k) ? MASK : c[k]; });
    return { id: row.id, kind: row.kind, label: row.label, enabled: !!row.enabled, connected: providers[row.kind] ? connected(row.kind, c) : false, lastAt: row.last_at, lastError: row.last_error, config: shown };
  }
  // the env backup folder, shown as a target that can't be changed here
  function folderView() {
    return { id: 'folder', kind: 'folder', label: 'Backup folder', enabled: true, connected: true, readOnly: true, lastAt: folder.state.lastAt, lastError: folder.state.error, config: { dir: folder.dir } };
  }
  function list() { return (folder.dir ? [folderView()] : []).concat(q.all.all().map(view)); }
  // a new config from what the client sent: unknown keys are dropped, "••••" keeps the stored secret,
  // and a new app key or client ID drops the old sign-in (it belonged to the other app)
  function merge(kind, stored, sent) {
    if (sent !== undefined && (!sent || typeof sent !== 'object' || Array.isArray(sent))) throw bad('config has to be an object');
    const out = Object.assign({}, stored), allowed = providers[kind].fields.map(f => f.key).concat(TOKEN_KEYS, KEEP_KEYS);
    Object.keys(sent || {}).forEach(k => {
      if (!allowed.includes(k)) return;
      const v = sent[k];
      if (v === MASK) return;
      if (v === null || v === '') delete out[k];
      else out[k] = k === 'expiresAt' ? +v || 0 : String(v);
    });
    if (OAUTH.includes(kind) && stored.clientId !== undefined && out.clientId !== stored.clientId && !(sent && sent.refreshToken)) TOKEN_KEYS.concat(KEEP_KEYS).forEach(k => delete out[k]);
    if (kind === 'webdav' && out.url && !/^https?:\/\//i.test(out.url)) throw bad('The folder address has to start with https:// or http://');
    if ((kind === 'ftp' || kind === 'sftp') && out.port && !/^\d{1,5}$/.test(out.port)) throw bad('The port has to be a number.');
    if (kind === 'ftp' && out.secure && !['none', 'explicit', 'implicit'].includes(out.secure)) throw bad('secure has to be none, explicit or implicit');
    return out;
  }
  const labelOf = (v, kind) => { const s = String(v == null ? '' : v).trim().slice(0, 100); return s || providers[kind].label; };
  function create(body) {
    const b = body || {}, kind = b.kind;
    if (!providers[kind]) throw bad('unknown kind; use one of ' + Object.keys(providers).join(', '));
    const c = merge(kind, {}, b.config || {});
    const r = q.add.run(kind, labelOf(b.label, kind), b.enabled === false ? 0 : 1, JSON.stringify(c), new Date().toISOString());
    return view(q.one.get(Number(r.lastInsertRowid)));
  }
  function update(id, body) {
    const row = q.one.get(id), b = body || {};
    if (!row) return null;
    const c = merge(row.kind, cfgOf(row), b.config);
    q.edit.run(b.label !== undefined ? labelOf(b.label, row.kind) : row.label, b.enabled !== undefined ? (b.enabled ? 1 : 0) : row.enabled, JSON.stringify(c), id);
    if (!b.enabled && b.enabled !== undefined) cancelRetry(id);
    return view(q.one.get(id));
  }
  function remove(id) { cancelRetry(id); return q.del.run(id).changes > 0; }
  function setDelay(v) {
    const n = Number(v);
    if (!Number.isInteger(n) || n < MIN_DELAY || n > MAX_DELAY) throw bad(`delaySec has to be a whole number from ${MIN_DELAY} to ${MAX_DELAY}`);
    q.setSetting.run('delaySec', String(n));
    return n;
  }

  // what a provider gets: fetch with a time limit, and onConfig to keep new tokens (merged into what is stored now)
  function ctxFor(id) {
    return {
      id,
      fetch: (url, opts) => fetch(url, Object.assign({}, opts, { signal: AbortSignal.timeout(60000) })),
      onConfig: patch => { const row = q.one.get(id); if (row) q.config.run(JSON.stringify(Object.assign(cfgOf(row), patch)), id); },
    };
  }
  const limit = (p, what) => Promise.race([p, new Promise((_, reject) => setTimeout(() => reject(new Error(what + ' took too long and was stopped.')), RUN_TIMEOUT).unref())]);
  const message = e => String((e && e.message) || e || 'unknown error').slice(0, 500);

  /* ---------- running a backup ---------- */
  let timer = null, dueAt = 0, firstAt = 0, running = Promise.resolve();
  const retries = new Map();   // target id -> { timer, at }
  function cancelRetry(id) { const r = retries.get(id); if (r) { clearTimeout(r.timer); retries.delete(id); } }
  const enabledRows = () => q.all.all().filter(r => r.enabled && providers[r.kind]);

  async function runOne(row, files, retry) {
    cancelRetry(row.id);
    const p = providers[row.kind], cfg = cfgOf(row), ctx = ctxFor(row.id);
    try {
      await limit(p.putAll ? p.putAll(cfg, files, ctx) : (async () => { for (const f of files) await p.put(cfg, f.name, f.text, ctx); })(), 'The backup');
      q.result.run(new Date().toISOString(), '', row.id);
      return { id: row.id, ok: true, error: '' };
    } catch (e) {
      const error = message(e);
      q.fail.run(error, row.id);
      log.warn(`Cloud backup to ${row.label} failed: ${error}`);
      // one more try a minute later (a new change brings its own tries)
      if (retry) { const at = Date.now() + RETRY_MS; retries.set(row.id, { at, timer: setTimeout(() => { retries.delete(row.id); const r = q.one.get(row.id); if (r && r.enabled) run([r], false); }, RETRY_MS) }); }
      return { id: row.id, ok: false, error };
    }
  }
  // one backup at a time, so two never write the same files at once; it always sends the plan as stored now
  // the day's and the month's copies are written the first time that day and month; an empty plan doesn't replace a
  // backup that has items unless you back up by hand (found in a review, 2026-11-05)
  function run(rows, retry, manual) {
    const job = running.then(async () => {
      const plan = getPlan();
      if (!plan) return rows.map(r => ({ id: r.id, ok: false, error: 'There is no plan to back up yet.' }));
      const now = new Date(), count = MTCloud.planCount(plan.json);
      const results = await Promise.all(rows.map(async r => {
        let w = {};
        try { w = JSON.parse(setting('wrote:' + r.id, '{}')) || {}; } catch (e) { w = {}; }
        if (!manual && count === 0 && w.count > 0) { const error = 'Your plan is empty, so the backup there wasn’t replaced. Use Back up now if that is what you want.'; q.fail.run(error, r.id); return { id: r.id, ok: false, error }; }
        const c = MTCloud.copiesToWrite(w, now);
        const res = await runOne(r, c.names.map(name => ({ name, text: plan.json })), retry);
        if (res.ok) q.setSetting.run('wrote:' + r.id, JSON.stringify(Object.assign(c.wrote, { count: count == null ? w.count : count })));
        return res;
      }));
      if (!timer) q.delSetting.run('dirtySince');
      return results;
    });
    running = job.catch(() => {});
    return job;
  }
  function fire() { timer = null; dueAt = 0; firstAt = 0; return run(enabledRows(), true); }
  // called after every save: wait for a quiet gap after the last change, but not forever while changes keep coming
  function changed() {
    if (!enabledRows().length) return;
    const now = Date.now();
    if (!firstAt) { firstAt = now; q.setSetting.run('dirtySince', new Date(now).toISOString()); }
    dueAt = dueTime(firstAt, now, delaySec());
    clearTimeout(timer);
    timer = setTimeout(fire, Math.max(0, dueAt - now));
  }
  // "back up now": everything, including the backup folder
  async function runNow() {
    clearTimeout(timer); timer = null; dueAt = 0; firstAt = 0;
    const results = await run(enabledRows(), true, true);
    if (folder.dir) results.unshift(folder.write());
    return results;
  }
  // before the server stops: send what is waiting, within a time limit
  async function flush(ms) {
    const rows = timer ? enabledRows() : [...retries.keys()].map(id => q.one.get(id)).filter(r => r && r.enabled);
    clearTimeout(timer); timer = null;
    retries.forEach(r => clearTimeout(r.timer)); retries.clear();
    const work = rows.length ? run(rows, false) : running;
    await Promise.race([work.catch(() => {}), new Promise(resolve => setTimeout(resolve, ms))]);
  }
  function status() {
    const next = [dueAt].concat([...retries.values()].map(r => r.at)).filter(Boolean);
    return {
      delaySec: delaySec(), minDelaySec: MIN_DELAY, pending: !!timer || retries.size > 0,
      nextAt: next.length ? new Date(Math.min(...next)).toISOString() : null,
      targets: list(),
      kinds: Object.keys(providers).map(kind => ({ kind, label: providers[kind].label, fields: providers[kind].fields, oauth: OAUTH.includes(kind) })),
    };
  }
  async function test(id) {
    if (id === 'folder') return folder.dir ? folder.test() : null;
    const row = q.one.get(id);
    if (!row) return null;
    try { await limit(providers[row.kind].test(cfgOf(row), ctxFor(row.id)), 'The test'); return { ok: true }; }
    catch (e) { return { ok: false, error: message(e) }; }
  }
  // the latest copy from a target (for restoring); undefined when the target doesn't exist, null when there is no copy
  async function latest(id, which) {
    const name = MTCloud.isCopyName(which) ? which : MTCloud.names().latest;
    if (id === 'folder') return folder.dir ? folder.read(name) : undefined;
    const row = q.one.get(id);
    if (!row) return undefined;
    return limit(providers[row.kind].get(cfgOf(row), name, ctxFor(row.id)), 'Reading the backup');
  }

  /* ---------- OAuth sign-in (Dropbox, Google Drive, OneDrive) ---------- */
  const states = new Map();   // state -> { id, verifier, redirectUri, at }; kept 15 minutes, in memory only
  async function oauthStart(id, redirectUri) {
    const row = q.one.get(id);
    if (!row || !OAUTH.includes(row.kind)) throw bad('That target doesn’t sign in with an account.');
    const c = cfgOf(row);
    if (!c.clientId) throw bad(`Enter the ${row.kind === 'dropbox' ? 'app key' : 'client ID'} first, then connect.`);
    if (row.kind === 'gdrive' && !c.clientSecret) throw bad('Enter the client secret first, then connect.');
    const now = Date.now();
    states.forEach((s, k) => { if (now - s.at > 15 * 60000) states.delete(k); });
    const { verifier, challenge } = await MTCloud.pkce(), state = randomBytes(16).toString('hex');
    states.set(state, { id, verifier, redirectUri, at: now });
    return MTCloud.oauth[row.kind].authUrl({ clientId: c.clientId, redirectUri, challenge, state });
  }
  async function oauthCallback(params) {
    const s = states.get(params.state || '');
    if (!s) throw bad('This sign-in link is old or was already used. Start again from Money Timeline.');
    states.delete(params.state);
    const row = q.one.get(s.id);
    if (!row) throw bad('That backup target was deleted.');
    const label = MTCloud.providers[row.kind].label;
    if (params.error) throw bad(`${label} said: ${params.error_description || params.error}`);
    if (!params.code) throw bad(`${label} sent no sign-in code.`);
    const c = cfgOf(row);
    const t = await MTCloud.oauth[row.kind].exchange({ clientId: c.clientId, clientSecret: c.clientSecret, code: params.code, verifier: s.verifier, redirectUri: s.redirectUri }, ctxFor(row.id).fetch);
    // a new sign-in may be another account: its Drive folder is looked up again
    const next = Object.assign(c, t); delete next.folderId;
    q.config.run(JSON.stringify(next), row.id);
    q.fail.run('', row.id);
    return { id: row.id, label, kind: row.kind };
  }

  // a change that was waiting when the server stopped is sent soon after it starts again
  if (setting('dirtySince', '')) changed();

  return {
    status, list, create, update, remove, setDelay, changed, runNow, flush, test, latest, oauthStart, oauthCallback,
    stop: () => { clearTimeout(timer); timer = null; retries.forEach(r => clearTimeout(r.timer)); retries.clear(); },
  };
}
