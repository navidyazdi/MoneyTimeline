/*
 * Money Timeline - cloud backup providers: personal cloud (WebDAV), Dropbox, Google Drive and OneDrive, and the
 * phone app's own backup to Google Drive's hidden app folder (appdata, signed in by the phone).
 * Plain HTTP calls through an injected fetch (ctx.fetch), so the same code runs in the page and on the server.
 * The app inlines this file at build time; the server and the tests load it directly in Node.
 *   provider.put(cfg, name, text, ctx)  provider.get(cfg, name, ctx) -> text | null  provider.test(cfg, ctx)
 *   ctx = { fetch, onConfig(patch) }: when a provider gets a new access token (or creates its folder) it updates
 *   cfg in place and calls ctx.onConfig(patch), so the caller can keep it.
 * Copyright (c) 2026 Navid Yazdi. MIT License.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MTCloud = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------- file names ---------- */
  const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  // the latest copy, one per weekday (the last 7 days) and one per month (the last 12 months), like WhatsApp
  function names(date) {
    const d = date instanceof Date && !isNaN(date) ? date : new Date();
    return { latest: 'money-timeline-plan.json', daily: 'money-timeline-daily-' + DAYS[d.getDay()] + '.json', monthly: 'money-timeline-monthly-' + MONTHS[d.getMonth()] + '.json' };
  }
  const pad2 = n => String(n).padStart(2, '0');
  const dayKey = d => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  // What a backup now writes: the latest copy always; the day's and the month's copy only the first time that day and
  // that month, so a mistake later on can't overwrite them too (found in a review, 2026-11-05).
  // wrote: { day: 'YYYY-MM-DD', month: 'YYYY-MM' } from the backup before; returns { names, wrote } to keep for the next one.
  function copiesToWrite(wrote, date) {
    const d = date instanceof Date && !isNaN(date) ? date : new Date(), n = names(d), day = dayKey(d), month = day.slice(0, 7);
    const out = [n.latest];
    if (!wrote || wrote.day !== day) out.push(n.daily);
    if (!wrote || wrote.month !== month) out.push(n.monthly);
    return { names: out, wrote: { day, month } };
  }
  // every copy a backup can hold, for Restore: the latest, then the last 7 days and the last 12 months, newest first
  function allCopies(date) {
    const d = date instanceof Date && !isNaN(date) ? date : new Date(), out = [{ name: names(d).latest, kind: 'latest', when: '' }];
    for (let i = 0; i < 7; i++) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() - i); out.push({ name: names(x).daily, kind: 'daily', when: DAYS[x.getDay()], ago: i }); }
    for (let i = 0; i < 12; i++) { const x = new Date(d.getFullYear(), d.getMonth() - i, 1); out.push({ name: names(x).monthly, kind: 'monthly', when: MONTHS[x.getMonth()], ago: i }); }
    return out;
  }
  const isCopyName = name => typeof name === 'string' && allCopies().some(c => c.name === name);
  // how many items, bank transactions and scenarios a backup's text holds; null when it can't tell (encrypted)
  function planCount(text) {
    let d = null;
    try { d = typeof text === 'string' ? JSON.parse(text) : text; } catch (e) { return null; }
    if (!d || typeof d !== 'object' || d.encrypted) return null;
    return (Array.isArray(d.items) ? d.items.length : 0) + (d.actuals && Array.isArray(d.actuals.txns) ? d.actuals.txns.length : 0) + (Array.isArray(d.scenarios) ? d.scenarios.length : 0);
  }

  /* ---------- endpoints (the server replaces the origins for its tests) ---------- */
  const endpoints = {
    dropbox: {
      auth: 'https://www.dropbox.com/oauth2/authorize',
      token: 'https://api.dropboxapi.com/oauth2/token',
      check: 'https://api.dropboxapi.com/2/check/user',
      upload: 'https://content.dropboxapi.com/2/files/upload',
      download: 'https://content.dropboxapi.com/2/files/download',
    },
    gdrive: {
      auth: 'https://accounts.google.com/o/oauth2/v2/auth',
      token: 'https://oauth2.googleapis.com/token',
      files: 'https://www.googleapis.com/drive/v3/files',
      upload: 'https://www.googleapis.com/upload/drive/v3/files',
    },
    // the phone app's backup: Drive's hidden app folder, signed in with the phone's Google account (no client ID here)
    appdata: {
      files: 'https://www.googleapis.com/drive/v3/files',
      upload: 'https://www.googleapis.com/upload/drive/v3/files',
      about: 'https://www.googleapis.com/drive/v3/about',
    },
    onedrive: {
      auth: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
      token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
      approot: 'https://graph.microsoft.com/v1.0/me/drive/special/approot',
    },
  };
  // point every endpoint of one provider at another origin (a mock server in tests)
  function setBase(kind, base) {
    const e = endpoints[kind];
    if (!e || !base) return;
    const b = String(base).replace(/\/+$/, '');
    Object.keys(e).forEach(k => { e[k] = e[k].replace(/^https?:\/\/[^/]+/, b); });
  }

  /* ---------- small helpers ---------- */
  const SCOPES = { gdrive: 'https://www.googleapis.com/auth/drive.file', onedrive: 'Files.ReadWrite.AppFolder offline_access' };
  const LABELS = { webdav: 'Personal cloud (WebDAV)', dropbox: 'Dropbox', gdrive: 'Google Drive', onedrive: 'OneDrive' };
  const FORM = { 'Content-Type': 'application/x-www-form-urlencoded' };
  const form = o => { const p = new URLSearchParams(); Object.keys(o).forEach(k => { if (o[k] !== undefined && o[k] !== '') p.set(k, o[k]); }); return p.toString(); };
  const query = o => '?' + form(o);
  const parse = t => { try { return JSON.parse(t); } catch (e) { return null; } };
  const toMs = v => typeof v === 'number' ? v : (Date.parse(v) || 0);
  function b64(bytes) { let s = ''; for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]); return btoa(s); }
  const b64url = bytes => b64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const utf8 = s => new TextEncoder().encode(s);
  function webCrypto() {
    const c = typeof crypto !== 'undefined' ? crypto : (typeof globalThis !== 'undefined' ? globalThis.crypto : null);
    if (!c || !c.subtle) throw new Error('This browser can’t sign in safely here (no Web Crypto). Open the page over https or from localhost.');
    return c;
  }

  // the code verifier and its SHA-256 challenge for an OAuth sign-in without a client secret (PKCE)
  async function pkce() {
    const c = webCrypto();
    const verifier = b64url(c.getRandomValues(new Uint8Array(32)));
    const challenge = b64url(new Uint8Array(await c.subtle.digest('SHA-256', utf8(verifier))));
    return { verifier, challenge };
  }

  // one request; a network failure (offline, wrong address, or a browser blocking it) becomes a plain message
  async function call(ctx, who, url, opts) {
    const f = (ctx && ctx.fetch) || (typeof fetch === 'function' ? fetch : null);
    if (!f) throw new Error('No way to reach the internet here (fetch is missing).');
    let r;
    // called as a plain function: a browser's fetch refuses to run as a method of another object
    try { r = await f(url, opts || {}); }
    catch (e) { throw new Error('Couldn’t reach ' + who + '. Check that you are online' + (who === 'the server' ? ' and that the address is right' : '') + '. If you are, the browser may have blocked the request (CORS).'); }
    const text = await r.text();
    return { status: r.status, ok: r.status >= 200 && r.status < 300, text, json: parse(text) };
  }
  // the most useful sentence from an error answer of any of the providers
  function detail(res) {
    const j = res.json;
    if (j) {
      if (typeof j.error_summary === 'string') return j.error_summary.replace(/\/\.*$/, '').replace(/\/+$/, '');
      if (j.error && typeof j.error === 'object' && j.error.message) return String(j.error.message);
      if (j.error_description) return String(j.error_description).split(/\r?\n/)[0];
      if (typeof j.error === 'string') return j.error;
    }
    return String(res.text || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160);
  }
  function fail(who, res, what) {
    const s = res.status, d = detail(res), low = (d + ' ' + res.text).toLowerCase();
    let msg;
    // (not every "quota": Google also says quota for too many requests)
    if (/storagequotaexceeded|storage quota|insufficient_space|insufficient storage|quotalimitreached/.test(low) || s === 507) msg = 'Your ' + who + ' storage is full.';
    else if (/missing_scope/.test(low)) msg = 'The ' + who + ' app is missing a permission (it needs files.content.write and files.content.read). Add them in the app’s Permissions tab, then connect again.';
    else if (s === 401) msg = who + ' didn’t accept the sign-in. Connect again.';
    else if (s === 403) msg = who + ' refused access' + (d ? ': ' + d : '.');
    else if (s === 429) msg = who + ' is busy (too many requests). It will be tried again.';
    else if (s >= 500) msg = who + ' had a problem (error ' + s + '). It will be tried again.';
    else msg = who + ' answered with error ' + s + (what ? ' while ' + what : '') + (d ? ': ' + d : '.');
    return Object.assign(new Error(msg), { status: s });
  }

  /* ---------- OAuth: sign-in links, code exchange and token refresh ---------- */
  function tokens(res) {
    const j = res.json || {};
    const out = { accessToken: j.access_token || '', expiresAt: Date.now() + (+j.expires_in || 3600) * 1000 };
    if (j.refresh_token) out.refreshToken = j.refresh_token;
    return out;
  }
  function tokenError(who, res, refreshing) {
    const j = res.json || {};
    if (refreshing && (j.error === 'invalid_grant' || res.status === 401)) return new Error(who + ' access was withdrawn or has expired. Connect again.');
    if (j.error === 'invalid_client' || j.error === 'unauthorized_client') return new Error(who + ' didn’t recognise the app (' + (j.error_description || j.error) + '). Check the app key or client ID' + (who === 'Google Drive' ? ' and secret.' : '.'));
    return new Error(who + ' refused the sign-in' + (detail(res) ? ': ' + detail(res) : '.'));
  }
  const oauth = {
    dropbox: {
      authUrl: o => endpoints.dropbox.auth + query({ client_id: o.clientId, response_type: 'code', code_challenge: o.challenge, code_challenge_method: 'S256', token_access_type: 'offline', redirect_uri: o.redirectUri, state: o.state }),
      // without a redirect address Dropbox shows the code for the user to copy (for a page opened from a file)
      exchange: (o, f) => exchange('dropbox', { code: o.code, grant_type: 'authorization_code', client_id: o.clientId, code_verifier: o.verifier, redirect_uri: o.redirectUri }, f),
    },
    gdrive: {
      // offline + consent: Google only hands out a refresh token when it asks for consent
      authUrl: o => endpoints.gdrive.auth + query({ client_id: o.clientId, redirect_uri: o.redirectUri, response_type: 'code', scope: SCOPES.gdrive, access_type: 'offline', prompt: 'consent', code_challenge: o.challenge, code_challenge_method: 'S256', state: o.state }),
      exchange: (o, f) => exchange('gdrive', { code: o.code, grant_type: 'authorization_code', client_id: o.clientId, client_secret: o.clientSecret, code_verifier: o.verifier, redirect_uri: o.redirectUri }, f),
    },
    onedrive: {
      authUrl: o => endpoints.onedrive.auth + query({ client_id: o.clientId, response_type: 'code', redirect_uri: o.redirectUri, response_mode: 'query', scope: SCOPES.onedrive, code_challenge: o.challenge, code_challenge_method: 'S256', state: o.state }),
      exchange: (o, f) => exchange('onedrive', { code: o.code, grant_type: 'authorization_code', client_id: o.clientId, scope: SCOPES.onedrive, code_verifier: o.verifier, redirect_uri: o.redirectUri }, f),
    },
  };
  async function exchange(kind, params, f) {
    const res = await call({ fetch: f }, LABELS[kind], endpoints[kind].token, { method: 'POST', headers: FORM, body: form(params) });
    if (!res.ok || !(res.json && res.json.access_token)) throw tokenError(LABELS[kind], res, false);
    const t = tokens(res);
    if (!t.refreshToken) throw new Error(LABELS[kind] + ' signed in but gave no lasting access (no refresh token). Connect again.');
    return t;
  }
  async function refresh(kind, cfg, ctx) {
    const who = LABELS[kind];
    if (!cfg.refreshToken) throw new Error('Not connected to ' + who + ' yet. Press Connect first.');
    const p = { grant_type: 'refresh_token', refresh_token: cfg.refreshToken, client_id: cfg.clientId };
    if (kind === 'gdrive') p.client_secret = cfg.clientSecret;
    if (kind === 'onedrive') p.scope = SCOPES.onedrive;
    const res = await call(ctx, who, endpoints[kind].token, { method: 'POST', headers: FORM, body: form(p) });
    if (!res.ok || !(res.json && res.json.access_token)) throw tokenError(who, res, true);
    const patch = tokens(res);
    // Microsoft rotates refresh tokens; the others keep the old one
    if (patch.refreshToken === cfg.refreshToken) delete patch.refreshToken;
    Object.assign(cfg, patch);
    if (ctx && typeof ctx.onConfig === 'function') ctx.onConfig(patch);
    return cfg.accessToken;
  }
  async function token(kind, cfg, ctx, force) {
    if (!cfg.clientId) throw new Error('Enter the ' + (kind === 'dropbox' ? 'app key' : 'client ID') + ' first.');
    if (!force && cfg.accessToken && toMs(cfg.expiresAt) - 60000 > Date.now()) return cfg.accessToken;
    return refresh(kind, cfg, ctx);
  }
  // a signed-in request; when the token turns out to be stale (401) it is refreshed once and the request repeated
  async function authed(kind, cfg, ctx, url, opts) {
    const send = t => call(ctx, LABELS[kind], url, Object.assign({}, opts, { headers: Object.assign({}, opts.headers, { Authorization: 'Bearer ' + t }) }));
    let res = await send(await token(kind, cfg, ctx, false));
    if (res.status === 401 && cfg.refreshToken && !/missing_scope/.test(res.text)) res = await send(await token(kind, cfg, ctx, true));
    return res;
  }

  /* ---------- personal cloud (WebDAV: Nextcloud, ownCloud, Synology, ...) ---------- */
  const folderOf = cfg => { const u = String(cfg.url || '').trim(); return u.endsWith('/') ? u : u + '/'; };
  function davCheck(cfg) {
    if (!/^https?:\/\/[^/]/i.test(String(cfg.url || '').trim())) throw new Error('Enter the folder address, starting with https://');
  }
  function davHeaders(cfg, extra) {
    const h = Object.assign({}, extra);
    if (cfg.username || cfg.password) h.Authorization = 'Basic ' + b64(utf8((cfg.username || '') + ':' + (cfg.password || '')));
    return h;
  }
  function davFail(cfg, res, what) {
    const s = res.status, where = folderOf(cfg);
    if (s === 401) return new Error('The user name or password was refused.');
    if (s === 403) return new Error('The server refused access to ' + where + '.');
    if (s === 404 || s === 409) return new Error('The folder doesn’t exist: ' + where);
    if (s === 405 || s === 501) return new Error('That address doesn’t look like a WebDAV folder: ' + where);
    return fail('The server', res, what);
  }
  const webdav = {
    label: LABELS.webdav,
    fields: [
      { key: 'url', label: 'Folder address', type: 'url', secret: false, placeholder: 'https://cloud.example.com/remote.php/dav/files/you/Money%20Timeline/', hint: 'The WebDAV address of a folder. Nextcloud: Files, Settings (bottom left), WebDAV, then add a folder name.' },
      { key: 'username', label: 'User name', type: 'text', secret: false, placeholder: 'you', hint: '' },
      { key: 'password', label: 'Password', type: 'password', secret: true, placeholder: '', hint: 'Use an app password if you sign in with two steps.' },
    ],
    async put(cfg, name, text, ctx) {
      davCheck(cfg);
      const send = () => call(ctx, 'the server', folderOf(cfg) + encodeURIComponent(name), { method: 'PUT', headers: davHeaders(cfg, { 'Content-Type': 'application/json' }), body: text });
      let res = await send();
      // the folder is missing: make it once and try again
      if (res.status === 404 || res.status === 409) {
        const mk = await call(ctx, 'the server', folderOf(cfg), { method: 'MKCOL', headers: davHeaders(cfg) });
        if (!mk.ok && mk.status !== 405) throw mk.status === 409 || mk.status === 404 ? new Error('The folder doesn’t exist and couldn’t be made (its parent folder is missing): ' + folderOf(cfg)) : davFail(cfg, mk, 'making the folder');
        res = await send();
      }
      if (!res.ok) throw davFail(cfg, res, 'saving');
    },
    async get(cfg, name, ctx) {
      davCheck(cfg);
      const res = await call(ctx, 'the server', folderOf(cfg) + encodeURIComponent(name), { method: 'GET', headers: davHeaders(cfg) });
      if (res.status === 404) return null;
      if (!res.ok) throw davFail(cfg, res, 'reading');
      return res.text;
    },
    async test(cfg, ctx) {
      davCheck(cfg);
      const res = await call(ctx, 'the server', folderOf(cfg), { method: 'PROPFIND', headers: davHeaders(cfg, { Depth: '0', 'Content-Type': 'application/xml' }), body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/></d:prop></d:propfind>' });
      if (res.status === 207 || res.status === 200) return;
      if (res.status === 404) throw new Error('The folder doesn’t exist: ' + folderOf(cfg) + ' Make it in your cloud first.');
      throw davFail(cfg, res, 'checking the folder');
    },
  };

  /* ---------- Dropbox (an app folder, signed in with PKCE) ---------- */
  // Dropbox-API-Arg is an HTTP header, so anything outside ASCII has to be escaped
  const dbxArg = o => JSON.stringify(o).replace(/[\u007f-￿]/g, c => '\\u' + ('000' + c.charCodeAt(0).toString(16)).slice(-4));
  const dropbox = {
    label: LABELS.dropbox,
    oauth: true,
    fields: [
      { key: 'clientId', label: 'App key', type: 'text', secret: false, placeholder: 'abc123xyz', hint: 'Make an app at dropbox.com/developers with App folder access, then copy its App key.' },
    ],
    async put(cfg, name, text, ctx) {
      const res = await authed('dropbox', cfg, ctx, endpoints.dropbox.upload, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'Dropbox-API-Arg': dbxArg({ path: '/' + name, mode: 'overwrite', mute: true }) }, body: text });
      if (!res.ok) throw fail('Dropbox', res, 'saving');
    },
    async get(cfg, name, ctx) {
      const res = await authed('dropbox', cfg, ctx, endpoints.dropbox.download, { method: 'POST', headers: { 'Dropbox-API-Arg': dbxArg({ path: '/' + name }) } });
      if (res.status === 409 && /not_found/.test(res.text)) return null;
      if (!res.ok) throw fail('Dropbox', res, 'reading');
      return res.text;
    },
    async test(cfg, ctx) {
      const res = await authed('dropbox', cfg, ctx, endpoints.dropbox.check, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"query":"money-timeline"}' });
      if (!res.ok) throw fail('Dropbox', res, 'checking');
    },
  };

  /* ---------- Google Drive (a "Money Timeline" folder; the app only sees files it made) ---------- */
  const FOLDER = 'Money Timeline', FOLDER_TYPE = 'application/vnd.google-apps.folder';
  const qs = s => '\'' + String(s).replace(/\\/g, '\\\\').replace(/'/g, '\\\'') + '\'';
  async function gList(cfg, ctx, q) {
    const res = await authed('gdrive', cfg, ctx, endpoints.gdrive.files + query({ q, fields: 'files(id,name)', spaces: 'drive', pageSize: '10' }), { method: 'GET', headers: {} });
    if (!res.ok) throw fail('Google Drive', res, 'looking for the file');
    return (res.json && res.json.files) || [];
  }
  async function gFolder(cfg, ctx) {
    if (cfg.folderId) return cfg.folderId;
    const found = await gList(cfg, ctx, 'name = ' + qs(FOLDER) + ' and mimeType = ' + qs(FOLDER_TYPE) + ' and trashed = false');
    let id = found[0] && found[0].id;
    if (!id) {
      const res = await authed('gdrive', cfg, ctx, endpoints.gdrive.files + '?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: FOLDER, mimeType: FOLDER_TYPE }) });
      if (!res.ok || !(res.json && res.json.id)) throw fail('Google Drive', res, 'making the folder');
      id = res.json.id;
    }
    cfg.folderId = id;
    if (ctx && typeof ctx.onConfig === 'function') ctx.onConfig({ folderId: id });
    return id;
  }
  async function gFind(cfg, ctx, name) {
    const folder = await gFolder(cfg, ctx);
    const files = await gList(cfg, ctx, 'name = ' + qs(name) + ' and ' + qs(folder) + ' in parents and trashed = false');
    return files[0] ? files[0].id : null;
  }
  const gdrive = {
    label: LABELS.gdrive,
    oauth: true,
    fields: [
      { key: 'clientId', label: 'Client ID', type: 'text', secret: false, placeholder: '1234-abc.apps.googleusercontent.com', hint: 'Google Cloud console: an OAuth client of type Desktop app, with the Google Drive API turned on.' },
      { key: 'clientSecret', label: 'Client secret', type: 'password', secret: true, placeholder: '', hint: 'Shown next to the client ID.' },
    ],
    async put(cfg, name, text, ctx) {
      let id = await gFind(cfg, ctx, name), res;
      if (id) res = await authed('gdrive', cfg, ctx, endpoints.gdrive.upload + '/' + encodeURIComponent(id) + '?uploadType=media', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: text });
      if (!id || res.status === 404) {
        // a new file: its name and folder (metadata) and its content in one multipart request
        const boundary = 'mt' + Date.now().toString(36) + Math.random().toString(36).slice(2);
        const body = '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify({ name, parents: [cfg.folderId] }) + '\r\n--' + boundary + '\r\nContent-Type: application/json\r\n\r\n' + text + '\r\n--' + boundary + '--';
        res = await authed('gdrive', cfg, ctx, endpoints.gdrive.upload + '?uploadType=multipart&fields=id', { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + boundary }, body });
        // the folder was deleted: forget it so the next try makes a new one
        if (res.status === 404 && cfg.folderId) { cfg.folderId = ''; if (ctx && typeof ctx.onConfig === 'function') ctx.onConfig({ folderId: '' }); }
      }
      if (!res.ok) throw fail('Google Drive', res, 'saving');
    },
    async get(cfg, name, ctx) {
      const id = await gFind(cfg, ctx, name);
      if (!id) return null;
      const res = await authed('gdrive', cfg, ctx, endpoints.gdrive.files + '/' + encodeURIComponent(id) + '?alt=media', { method: 'GET', headers: {} });
      if (res.status === 404) return null;
      if (!res.ok) throw fail('Google Drive', res, 'reading');
      return res.text;
    },
    async test(cfg, ctx) { await gFolder(cfg, ctx); },
  };

  /* ---------- OneDrive (the app's own folder: Apps/<app name>) ---------- */
  const odPath = name => endpoints.onedrive.approot + ':/' + encodeURIComponent(name) + ':/content';
  const onedrive = {
    label: LABELS.onedrive,
    oauth: true,
    fields: [
      { key: 'clientId', label: 'Application (client) ID', type: 'text', secret: false, placeholder: '00000000-0000-0000-0000-000000000000', hint: 'Azure portal, App registrations: a new app for personal and work accounts, platform Mobile and desktop applications.' },
    ],
    async put(cfg, name, text, ctx) {
      const res = await authed('onedrive', cfg, ctx, odPath(name), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: text });
      if (!res.ok) throw fail('OneDrive', res, 'saving');
    },
    async get(cfg, name, ctx) {
      const res = await authed('onedrive', cfg, ctx, odPath(name), { method: 'GET', headers: {} });
      if (res.status === 404) return null;
      if (!res.ok) throw fail('OneDrive', res, 'reading');
      return res.text;
    },
    async test(cfg, ctx) {
      const res = await authed('onedrive', cfg, ctx, endpoints.onedrive.approot, { method: 'GET', headers: {} });
      if (!res.ok) throw fail('OneDrive', res, 'checking');
    },
  };

  /* ---------- Google Drive's app folder (the Android app's backup, like WhatsApp's) ---------- */
  // A hidden folder in the user's Drive that only this app can see (scope drive.appdata). The phone signs in with
  // Google and hands out short-lived access tokens: ctx.token(fresh) -> token; fresh = the last one was refused.
  // cfg.ids remembers the id of every copy (name -> id), so an upload doesn't have to look it up first.
  const APP_FOLDER = 'appDataFolder';
  const authErr = (msg, code) => Object.assign(new Error(msg), { code });
  async function aCall(ctx, url, opts) {
    if (!ctx || typeof ctx.token !== 'function') throw authErr('Sign in with Google first.', 'signin');
    const send = async fresh => {
      const t = await ctx.token(fresh);
      try { return await call(ctx, 'Google Drive', url, Object.assign({}, opts, { headers: Object.assign({}, opts.headers, { Authorization: 'Bearer ' + t }) })); }
      catch (e) { throw authErr('Couldn’t reach Google Drive. Check that you are online.', 'offline'); }
    };
    let res = await send(false);
    // the token ran out or was withdrawn: ask the phone for a new one, once
    if (res.status === 401) res = await send(true);
    return res;
  }
  function aFail(res, what) {
    const low = (detail(res) + ' ' + res.text).toLowerCase();
    if (res.status === 401) return authErr('Google Drive didn’t accept the sign-in. Sign in again.', 'signin');
    if (res.status === 403 && /insufficient|scope|permission/.test(low) && !/quota|storage/.test(low)) return authErr('Money Timeline no longer has access to your Google Drive. Sign in again.', 'signin');
    if (res.status === 403 && /accessnotconfigured|has not been used|is disabled/.test(low)) return authErr('The Google Drive API isn’t turned on for this app yet (Google Cloud console).', 'setup');
    return fail('Google Drive', res, what);
  }
  const isBlob = b => typeof Blob !== 'undefined' && b instanceof Blob;
  const sizeOf = body => isBlob(body) ? body.size : utf8(String(body)).length;
  // a multipart upload body: the details (JSON) and the content; a Blob stays a Blob (bytes are not turned into text)
  function multipart(meta, body) {
    const boundary = 'mt' + Date.now().toString(36) + Math.random().toString(36).slice(2);
    const head = '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(meta) + '\r\n--' + boundary + '\r\nContent-Type: ' + (isBlob(body) && body.type ? body.type : 'application/json') + '\r\n\r\n';
    const tail = '\r\n--' + boundary + '--';
    return { type: 'multipart/related; boundary=' + boundary, body: isBlob(body) ? new Blob([head, body, tail]) : head + body + tail };
  }
  // every file in the app folder, newest first: [{ id, name, size, modifiedTime, props }] (props: its appProperties).
  // Page by page: a backup with receipts can hold more files than one answer gives.
  async function aList(cfg, ctx) {
    const files = [];
    let page = '';
    for (let n = 0; n < 50; n++) {
      const res = await aCall(ctx, endpoints.appdata.files + query({ spaces: APP_FOLDER, q: 'trashed = false', fields: 'nextPageToken,files(id,name,size,modifiedTime,appProperties)', orderBy: 'modifiedTime desc', pageSize: '1000', pageToken: page }), { method: 'GET', headers: {} });
      if (!res.ok) throw aFail(res, 'looking at your backups');
      ((res.json && res.json.files) || []).filter(f => f && f.id && typeof f.name === 'string').forEach(f => files.push({ id: f.id, name: f.name, size: +f.size || 0, modifiedTime: f.modifiedTime || '', props: f.appProperties && typeof f.appProperties === 'object' ? f.appProperties : {} }));
      page = res.json && typeof res.json.nextPageToken === 'string' ? res.json.nextPageToken : '';
      if (!page) break;
    }
    if (cfg) { cfg.ids = {}; files.slice().reverse().forEach(f => { cfg.ids[f.name] = f.id; }); }
    return files;
  }
  async function aId(cfg, ctx, name) {
    if (cfg.ids && cfg.ids[name]) return cfg.ids[name];
    await aList(cfg, ctx);
    return cfg.ids[name] || null;
  }
  const appdata = {
    label: LABELS.gdrive,
    scope: 'https://www.googleapis.com/auth/drive.appdata',
    list: aList,
    // saves one file: in place when it is there, a new file in the app folder when not; returns { id, size }.
    // body: text or a Blob; opts.props: small labels kept with the file (appProperties), such as whether it is encrypted
    async put(cfg, name, body, ctx, opts) {
      cfg.ids = cfg.ids || {};
      const props = opts && opts.props;
      let id = cfg.ids[name] || null, res = null;
      if (id) {
        const url = endpoints.appdata.upload + '/' + encodeURIComponent(id) + (props ? '?uploadType=multipart&fields=id' : '?uploadType=media&fields=id');
        if (props) { const m = multipart({ appProperties: props }, body); res = await aCall(ctx, url, { method: 'PATCH', headers: { 'Content-Type': m.type }, body: m.body }); }
        else res = await aCall(ctx, url, { method: 'PATCH', headers: { 'Content-Type': isBlob(body) && body.type ? body.type : 'application/json' }, body });
        if (res.status === 404) { delete cfg.ids[name]; id = null; }   // deleted in the meantime: make it again
      }
      if (!id) {
        const m = multipart(Object.assign({ name, parents: [APP_FOLDER], mimeType: 'application/json' }, props ? { appProperties: props } : {}), body);
        res = await aCall(ctx, endpoints.appdata.upload + '?uploadType=multipart&fields=id', { method: 'POST', headers: { 'Content-Type': m.type }, body: m.body });
      }
      if (!res.ok) throw aFail(res, 'saving');
      if (res.json && res.json.id) cfg.ids[name] = res.json.id;
      return { id: cfg.ids[name] || id, size: sizeOf(body) };
    },
    // the text of one copy, or null when there is none
    async get(cfg, name, ctx) {
      cfg.ids = cfg.ids || {};
      let id = await aId(cfg, ctx, name);
      if (!id) return null;
      let res = await aCall(ctx, endpoints.appdata.files + '/' + encodeURIComponent(id) + '?alt=media', { method: 'GET', headers: {} });
      if (res.status === 404) {   // an old id: look once more
        delete cfg.ids[name];
        id = await aId(cfg, ctx, name);
        if (!id) return null;
        res = await aCall(ctx, endpoints.appdata.files + '/' + encodeURIComponent(id) + '?alt=media', { method: 'GET', headers: {} });
        if (res.status === 404) return null;
      }
      if (!res.ok) throw aFail(res, 'reading');
      return res.text;
    },
    // the signed-in account, to show it: { email, name }
    async account(ctx) {
      const res = await aCall(ctx, endpoints.appdata.about + '?fields=' + encodeURIComponent('user(displayName,emailAddress)'), { method: 'GET', headers: {} });
      if (!res.ok) throw aFail(res, 'checking the account');
      const u = (res.json && res.json.user) || {};
      return { email: String(u.emailAddress || ''), name: String(u.displayName || '') };
    },
  };
  // Receipts (purchases): each one its own file in the app folder, money-timeline-file-<id>, holding the record as the
  // app keeps it (src/app/files.js: encrypted when the plan has a password). Sent once; again only when its encryption
  // changed since (a password set or removed), which the label enc ('1' or '0') on the Drive file tells.
  const FILE_PREFIX = 'money-timeline-file-';
  const fileCopyName = id => FILE_PREFIX + id;
  const fileCopyId = name => typeof name === 'string' && name.startsWith(FILE_PREFIX) ? name.slice(FILE_PREFIX.length) : null;
  // local: [{ id, encrypted }]; remote: what list() gave. Returns the ids to send.
  function filesToSend(local, remote) {
    const there = new Map();
    (remote || []).forEach(f => { const id = fileCopyId(f && f.name); if (id) there.set(id, f); });
    return (local || []).filter(r => { const f = there.get(r.id); return !f || ((f.props || {}).enc) !== (r.encrypted ? '1' : '0'); }).map(r => r.id);
  }
  // Automatic backups (the phone app): is one due? freq: daily (not yet today), weekly (7 days on), monthly (not yet
  // this month), off (only when you tap). lastAt: the last backup (ISO); no backup yet: always due.
  const FREQS = ['daily', 'weekly', 'monthly', 'off'];
  function backupDue(freq, lastAt, now) {
    if (freq === 'off' || !FREQS.includes(freq)) return false;
    const n = now instanceof Date && !isNaN(now) ? now : new Date(), t = lastAt ? new Date(toMs(lastAt)) : null;
    if (!t || isNaN(t) || !toMs(lastAt)) return true;
    if (t > n) return false;   // a clock that went back: wait for it
    if (freq === 'daily') return dayKey(t) !== dayKey(n);
    if (freq === 'monthly') return dayKey(t).slice(0, 7) !== dayKey(n).slice(0, 7);
    const days = Math.round((new Date(n.getFullYear(), n.getMonth(), n.getDate()) - new Date(t.getFullYear(), t.getMonth(), t.getDate())) / 864e5);
    return days >= 7;
  }

  return { names, copiesToWrite, allCopies, isCopyName, planCount, pkce, oauth, endpoints, setBase, providers: { webdav, dropbox, gdrive, onedrive }, appdata, backupDue, FREQS, fileCopyName, fileCopyId, filesToSend };
});
