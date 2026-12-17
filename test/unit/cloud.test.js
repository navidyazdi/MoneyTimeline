// Unit tests for the cloud backup providers (src/cloud.js) with a fake fetch: the requests they make, token
// refresh, the retry after a 401, and the messages the user sees when something goes wrong.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../../src/cloud.js');

// a fake fetch: answers from a list of [match, status, body] in order of the calls, and records every request
function fake(answers) {
  const calls = [];
  const f = async (url, opts) => {
    const o = opts || {};
    calls.push({ url, method: o.method || 'GET', headers: o.headers || {}, body: o.body });
    const a = typeof answers === 'function' ? answers(url, o, calls.length - 1) : answers[calls.length - 1];
    if (!a) throw new Error('unexpected request ' + (o.method || 'GET') + ' ' + url);
    if (a === 'offline') throw new TypeError('fetch failed');
    const [status, body] = a;
    return { status, text: async () => typeof body === 'string' ? body : JSON.stringify(body) };
  };
  return { f, calls };
}
const ctxOf = (fk, patches) => ({ fetch: fk.f, onConfig: p => patches && patches.push(p) });
const fresh = () => Date.now() + 3600e3;
const form = body => Object.fromEntries(new URLSearchParams(body));

test('names: latest, weekday and month in English, from local time', () => {
  assert.deepEqual(C.names(new Date(2026, 0, 5, 23, 59)), { latest: 'money-timeline-plan.json', daily: 'money-timeline-daily-monday.json', monthly: 'money-timeline-monthly-january.json' });
  assert.equal(C.names(new Date(2026, 11, 27)).daily, 'money-timeline-daily-sunday.json');
  assert.equal(C.names(new Date(2026, 11, 27)).monthly, 'money-timeline-monthly-december.json');
  assert.equal(C.names().latest, 'money-timeline-plan.json');
});

test('pkce: a 43-character verifier and its S256 challenge', async () => {
  const { verifier, challenge } = await C.pkce();
  assert.match(verifier, /^[A-Za-z0-9_-]{43}$/);
  const want = require('node:crypto').createHash('sha256').update(verifier).digest('base64url');
  assert.equal(challenge, want);
  assert.notEqual((await C.pkce()).verifier, verifier);
});

test('every provider has a label and the fields the user types', () => {
  const P = C.providers;
  assert.deepEqual(Object.keys(P).sort(), ['dropbox', 'gdrive', 'onedrive', 'webdav']);
  assert.equal(P.webdav.label, 'Personal cloud (WebDAV)');
  assert.equal(P.dropbox.label, 'Dropbox'); assert.equal(P.gdrive.label, 'Google Drive'); assert.equal(P.onedrive.label, 'OneDrive');
  for (const k of Object.keys(P)) for (const f of P[k].fields) {
    assert.ok(f.key && f.label && ['text', 'password', 'url'].includes(f.type) && typeof f.secret === 'boolean', k + '.' + f.key);
  }
  assert.ok(P.webdav.fields.find(f => f.key === 'password').secret);
  assert.ok(P.gdrive.fields.find(f => f.key === 'clientSecret').secret);
});

/* ---------- WebDAV ---------- */
const dav = { url: 'https://cloud.example.com/remote.php/dav/files/me/Money Timeline', username: 'me', password: 'pässword' };
test('webdav: PUT with basic auth (UTF-8 password) into the folder', async () => {
  const fk = fake([[201, '']]);
  await C.providers.webdav.put(dav, 'money-timeline-plan.json', '{"a":1}', ctxOf(fk));
  const c = fk.calls[0];
  assert.equal(c.method, 'PUT');
  assert.equal(c.url, 'https://cloud.example.com/remote.php/dav/files/me/Money Timeline/money-timeline-plan.json');
  assert.equal(c.headers.Authorization, 'Basic ' + Buffer.from('me:pässword', 'utf8').toString('base64'));
  assert.equal(c.body, '{"a":1}');
});
test('webdav: a missing folder is made once (MKCOL) and the upload repeated', async () => {
  const fk = fake([[404, ''], [201, ''], [201, '']]);
  await C.providers.webdav.put(dav, 'x.json', '{}', ctxOf(fk));
  assert.deepEqual(fk.calls.map(c => c.method), ['PUT', 'MKCOL', 'PUT']);
  assert.equal(fk.calls[1].url, 'https://cloud.example.com/remote.php/dav/files/me/Money Timeline/');
  const fk2 = fake([[409, ''], [409, '']]);
  await assert.rejects(C.providers.webdav.put(dav, 'x.json', '{}', ctxOf(fk2)), /parent folder is missing/);
});
test('webdav: get returns the text, or null when it is not there', async () => {
  assert.equal(await C.providers.webdav.get(dav, 'a.json', ctxOf(fake([[200, '{"x":2}']]))), '{"x":2}');
  assert.equal(await C.providers.webdav.get(dav, 'a.json', ctxOf(fake([[404, 'nope']]))), null);
});
test('webdav: test is a PROPFIND Depth 0 and explains what went wrong', async () => {
  const fk = fake([[207, '<multistatus/>']]);
  await C.providers.webdav.test(dav, ctxOf(fk));
  assert.equal(fk.calls[0].method, 'PROPFIND'); assert.equal(fk.calls[0].headers.Depth, '0');
  await assert.rejects(C.providers.webdav.test(dav, ctxOf(fake([[401, '']]))), /user name or password was refused/);
  await assert.rejects(C.providers.webdav.test(dav, ctxOf(fake([[404, '']]))), /folder doesn.t exist/);
  await assert.rejects(C.providers.webdav.test(dav, ctxOf(fake([[405, '']]))), /doesn.t look like a WebDAV folder/);
  await assert.rejects(C.providers.webdav.test(dav, ctxOf(fake(['offline']))), /Couldn.t reach the server.*online.*CORS/);
  await assert.rejects(C.providers.webdav.test({ url: 'cloud.example.com' }, ctxOf(fake([]))), /starting with https/);
  await assert.rejects(C.providers.webdav.put(dav, 'a', '{}', ctxOf(fake([[507, '']]))), /storage is full/);
});
test('the injected fetch is called as a plain function (a browser fetch refuses to run as a method)', async () => {
  let self = 'unset';
  const ctx = { fetch: function () { self = this; return Promise.resolve({ status: 200, text: async () => 'ok' }); } };
  await C.providers.webdav.get(dav, 'a', ctx);
  assert.notEqual(self, ctx);
});

/* ---------- Dropbox ---------- */
test('dropbox: sign-in link with PKCE and offline access; without a redirect address for the copy-the-code flow', () => {
  const u = new URL(C.oauth.dropbox.authUrl({ clientId: 'key1', challenge: 'ch', state: 'st', redirectUri: 'http://localhost:8080/oauth/callback' }));
  assert.equal(u.origin + u.pathname, 'https://www.dropbox.com/oauth2/authorize');
  const s = Object.fromEntries(u.searchParams);
  assert.deepEqual(s, { client_id: 'key1', response_type: 'code', code_challenge: 'ch', code_challenge_method: 'S256', token_access_type: 'offline', redirect_uri: 'http://localhost:8080/oauth/callback', state: 'st' });
  const v = new URL(C.oauth.dropbox.authUrl({ clientId: 'key1', challenge: 'ch' }));
  assert.equal(v.searchParams.has('redirect_uri'), false);
  assert.equal(v.searchParams.has('state'), false);
});
test('dropbox: exchange sends the verifier and no secret, and returns lasting tokens', async () => {
  const fk = fake([[200, { access_token: 'AT', expires_in: 14400, refresh_token: 'RT', token_type: 'bearer' }]]);
  const t0 = Date.now();
  const t = await C.oauth.dropbox.exchange({ clientId: 'key1', code: 'CODE', verifier: 'VER' }, fk.f);
  assert.equal(fk.calls[0].url, 'https://api.dropboxapi.com/oauth2/token');
  assert.deepEqual(form(fk.calls[0].body), { code: 'CODE', grant_type: 'authorization_code', client_id: 'key1', code_verifier: 'VER' });
  assert.equal(t.accessToken, 'AT'); assert.equal(t.refreshToken, 'RT');
  assert.ok(t.expiresAt >= t0 + 14400e3 && t.expiresAt <= Date.now() + 14400e3);
  await assert.rejects(C.oauth.dropbox.exchange({ clientId: 'k', code: 'c', verifier: 'v' }, fake([[400, { error: 'invalid_grant', error_description: 'code doesn\'t exist or has expired' }]]).f), /Dropbox refused the sign-in: code doesn't exist/);
});
test('dropbox: upload overwrites /<name> in the app folder', async () => {
  const fk = fake([[200, { name: 'x' }]]);
  await C.providers.dropbox.put({ clientId: 'k', accessToken: 'AT', refreshToken: 'RT', expiresAt: fresh() }, 'money-timeline-plan.json', '{"p":1}', ctxOf(fk));
  const c = fk.calls[0];
  assert.equal(c.url, 'https://content.dropboxapi.com/2/files/upload');
  assert.equal(c.method, 'POST');
  assert.equal(c.headers.Authorization, 'Bearer AT');
  assert.deepEqual(JSON.parse(c.headers['Dropbox-API-Arg']), { path: '/money-timeline-plan.json', mode: 'overwrite', mute: true });
  assert.equal(c.headers['Content-Type'], 'application/octet-stream');
  assert.equal(c.body, '{"p":1}');
});
test('dropbox: an expired token is refreshed first (60 s margin) and the new one passed to onConfig', async () => {
  const fk = fake([[200, { access_token: 'AT2', expires_in: 14400 }], [200, '{"p":1}']]);
  const cfg = { clientId: 'k', accessToken: 'AT', refreshToken: 'RT', expiresAt: Date.now() + 30e3 }, patches = [];
  assert.equal(await C.providers.dropbox.get(cfg, 'money-timeline-plan.json', ctxOf(fk, patches)), '{"p":1}');
  assert.equal(fk.calls[0].url, 'https://api.dropboxapi.com/oauth2/token');
  assert.deepEqual(form(fk.calls[0].body), { grant_type: 'refresh_token', refresh_token: 'RT', client_id: 'k' });
  assert.equal(fk.calls[1].url, 'https://content.dropboxapi.com/2/files/download');
  assert.equal(fk.calls[1].headers.Authorization, 'Bearer AT2');
  assert.equal(patches.length, 1); assert.equal(patches[0].accessToken, 'AT2'); assert.equal(patches[0].refreshToken, undefined);
  assert.equal(cfg.accessToken, 'AT2', 'cfg is updated in place');
});
test('dropbox: a 401 refreshes once and repeats the request; a second 401 is a plain message', async () => {
  const fk = fake([[401, { error_summary: 'expired_access_token/' }], [200, { access_token: 'AT2', expires_in: 100 }], [200, {}]]);
  await C.providers.dropbox.put({ clientId: 'k', accessToken: 'AT', refreshToken: 'RT', expiresAt: fresh() }, 'a.json', '{}', ctxOf(fk));
  assert.deepEqual(fk.calls.map(c => c.url.replace(/^https:\/\/[^/]+/, '')), ['/2/files/upload', '/oauth2/token', '/2/files/upload']);
  assert.equal(fk.calls[2].headers.Authorization, 'Bearer AT2');
  const fk2 = fake([[401, {}], [200, { access_token: 'AT2', expires_in: 100 }], [401, {}]]);
  await assert.rejects(C.providers.dropbox.put({ clientId: 'k', accessToken: 'AT', refreshToken: 'RT', expiresAt: fresh() }, 'a.json', '{}', ctxOf(fk2)), /Dropbox didn.t accept the sign-in. Connect again/);
  assert.equal(fk2.calls.length, 3, 'only one retry');
});
test('dropbox: download of a missing file is null; missing permissions and withdrawn access are explained', async () => {
  const ok = { clientId: 'k', accessToken: 'AT', refreshToken: 'RT', expiresAt: fresh() };
  assert.equal(await C.providers.dropbox.get(ok, 'a.json', ctxOf(fake([[409, { error_summary: 'path/not_found/..' }]]))), null);
  await assert.rejects(C.providers.dropbox.put(ok, 'a.json', '{}', ctxOf(fake([[401, { error_summary: 'missing_scope/..', error: { '.tag': 'missing_scope', required_scope: 'files.content.write' } }]]))), /missing a permission.*files.content.write/);
  await assert.rejects(C.providers.dropbox.test({ clientId: 'k', refreshToken: 'RT' }, ctxOf(fake([[400, { error: 'invalid_grant' }]]))), /Dropbox access was withdrawn or has expired. Connect again/);
  await assert.rejects(C.providers.dropbox.test({ clientId: 'k' }, ctxOf(fake([]))), /Not connected to Dropbox yet/);
  await assert.rejects(C.providers.dropbox.test({}, ctxOf(fake([]))), /Enter the app key first/);
  await assert.rejects(C.providers.dropbox.put(ok, 'a.json', '{}', ctxOf(fake(['offline']))), /Couldn.t reach Dropbox/);
  await assert.rejects(C.providers.dropbox.put(ok, 'a.json', '{}', ctxOf(fake([[507, { error_summary: 'path/insufficient_space/' }]]))), /Dropbox storage is full/);
  const fk = fake([[200, { result: 'money-timeline' }]]);
  await C.providers.dropbox.test(ok, ctxOf(fk));
  assert.equal(fk.calls[0].url, 'https://api.dropboxapi.com/2/check/user');
});

/* ---------- Google Drive ---------- */
const gcfg = () => ({ clientId: 'cid', clientSecret: 'sec', accessToken: 'AT', refreshToken: 'RT', expiresAt: fresh() });
test('gdrive: sign-in link asks for drive.file, offline access and consent, with PKCE', () => {
  const u = new URL(C.oauth.gdrive.authUrl({ clientId: 'cid', redirectUri: 'http://localhost:8080/oauth/callback', challenge: 'ch', state: 'st' }));
  assert.equal(u.origin + u.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  const s = Object.fromEntries(u.searchParams);
  assert.equal(s.scope, 'https://www.googleapis.com/auth/drive.file');
  assert.equal(s.access_type, 'offline'); assert.equal(s.prompt, 'consent'); assert.equal(s.code_challenge_method, 'S256'); assert.equal(s.response_type, 'code');
});
test('gdrive: exchange and refresh send the client secret', async () => {
  const fk = fake([[200, { access_token: 'AT', expires_in: 3599, refresh_token: 'RT' }]]);
  await C.oauth.gdrive.exchange({ clientId: 'cid', clientSecret: 'sec', code: 'C', verifier: 'V', redirectUri: 'http://localhost:8080/oauth/callback' }, fk.f);
  assert.equal(fk.calls[0].url, 'https://oauth2.googleapis.com/token');
  assert.deepEqual(form(fk.calls[0].body), { code: 'C', grant_type: 'authorization_code', client_id: 'cid', client_secret: 'sec', code_verifier: 'V', redirect_uri: 'http://localhost:8080/oauth/callback' });
  // Google gives no refresh token on a repeated consent without prompt=consent: that is an error, not a silent half-connection
  await assert.rejects(C.oauth.gdrive.exchange({ clientId: 'c', code: 'C', verifier: 'V' }, fake([[200, { access_token: 'AT', expires_in: 10 }]]).f), /no refresh token/);
  const fr = fake([[200, { access_token: 'AT2', expires_in: 3599 }], [200, { files: [{ id: 'F1' }] }]]);
  await C.providers.gdrive.test(Object.assign(gcfg(), { expiresAt: 0 }), ctxOf(fr));
  assert.deepEqual(form(fr.calls[0].body), { grant_type: 'refresh_token', refresh_token: 'RT', client_id: 'cid', client_secret: 'sec' });
});
test('gdrive: first upload makes the "Money Timeline" folder, keeps its id, and creates the file (multipart)', async () => {
  const fk = fake([
    [200, { files: [] }],              // no folder yet
    [200, { id: 'FOLDER' }],           // folder made
    [200, { files: [] }],              // no file yet
    [200, { id: 'FILE' }],             // file made
  ]);
  const cfg = gcfg(), patches = [];
  await C.providers.gdrive.put(cfg, 'money-timeline-plan.json', '{"p":1}', ctxOf(fk, patches));
  const [find, mk, list, up] = fk.calls;
  const fq = new URL(find.url).searchParams.get('q');
  assert.equal(fq, 'name = \'Money Timeline\' and mimeType = \'application/vnd.google-apps.folder\' and trashed = false');
  assert.equal(find.headers.Authorization, 'Bearer AT');
  assert.equal(mk.method, 'POST'); assert.match(mk.url, /^https:\/\/www\.googleapis\.com\/drive\/v3\/files/);
  assert.deepEqual(JSON.parse(mk.body), { name: 'Money Timeline', mimeType: 'application/vnd.google-apps.folder' });
  assert.deepEqual(patches, [{ folderId: 'FOLDER' }]); assert.equal(cfg.folderId, 'FOLDER');
  assert.equal(new URL(list.url).searchParams.get('q'), 'name = \'money-timeline-plan.json\' and \'FOLDER\' in parents and trashed = false');
  assert.equal(up.method, 'POST'); assert.equal(up.url, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id');
  const boundary = up.headers['Content-Type'].match(/^multipart\/related; boundary=(.+)$/)[1];
  const parts = up.body.split('--' + boundary);
  assert.equal(parts.length, 4); assert.equal(parts[3], '--');
  assert.deepEqual(JSON.parse(parts[1].split('\r\n\r\n')[1]), { name: 'money-timeline-plan.json', parents: ['FOLDER'] });
  assert.equal(parts[2].split('\r\n\r\n')[1], '{"p":1}\r\n');
});
test('gdrive: a later upload updates the file in place (PATCH uploadType=media); get uses alt=media', async () => {
  const fk = fake([[200, { files: [{ id: 'FILE' }] }], [200, { id: 'FILE' }]]);
  await C.providers.gdrive.put(Object.assign(gcfg(), { folderId: 'FOLDER' }), 'a.json', '{"p":2}', ctxOf(fk));
  assert.equal(fk.calls[1].method, 'PATCH');
  assert.equal(fk.calls[1].url, 'https://www.googleapis.com/upload/drive/v3/files/FILE?uploadType=media');
  assert.equal(fk.calls[1].body, '{"p":2}');
  const g = fake([[200, { files: [{ id: 'FILE' }] }], [200, '{"p":2}']]);
  assert.equal(await C.providers.gdrive.get(Object.assign(gcfg(), { folderId: 'FOLDER' }), 'a.json', ctxOf(g)), '{"p":2}');
  assert.equal(g.calls[1].url, 'https://www.googleapis.com/drive/v3/files/FILE?alt=media');
  assert.equal(await C.providers.gdrive.get(Object.assign(gcfg(), { folderId: 'FOLDER' }), 'a.json', ctxOf(fake([[200, { files: [] }]]))), null);
  await assert.rejects(C.providers.gdrive.put(Object.assign(gcfg(), { folderId: 'F' }), 'a.json', '{}', ctxOf(fake([[200, { files: [{ id: 'X' }] }], [403, { error: { code: 403, message: 'The user\'s Drive storage quota has been exceeded.', errors: [{ reason: 'storageQuotaExceeded' }] } }]]))), /Google Drive storage is full/);
  await assert.rejects(C.providers.gdrive.test(gcfg(), ctxOf(fake([[403, { error: { message: 'Google Drive API has not been used in project 123' } }]]))), /Google Drive refused access: Google Drive API has not been used/);
});

/* ---------- OneDrive ---------- */
const ocfg = () => ({ clientId: 'app', accessToken: 'AT', refreshToken: 'RT', expiresAt: fresh() });
test('onedrive: sign-in link for any account (common), app folder scope and offline access', () => {
  const u = new URL(C.oauth.onedrive.authUrl({ clientId: 'app', redirectUri: 'http://localhost:8080/oauth/callback', challenge: 'ch', state: 'st' }));
  assert.equal(u.origin + u.pathname, 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize');
  assert.equal(u.searchParams.get('scope'), 'Files.ReadWrite.AppFolder offline_access');
  assert.equal(u.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(u.searchParams.get('redirect_uri'), 'http://localhost:8080/oauth/callback');
});
test('onedrive: PUT and GET :/content in the app folder; a rotated refresh token is passed on', async () => {
  const fk = fake([[201, { id: 'x' }]]);
  await C.providers.onedrive.put(ocfg(), 'money-timeline-daily-monday.json', '{"p":1}', ctxOf(fk));
  assert.equal(fk.calls[0].method, 'PUT');
  assert.equal(fk.calls[0].url, 'https://graph.microsoft.com/v1.0/me/drive/special/approot:/money-timeline-daily-monday.json:/content');
  assert.equal(fk.calls[0].headers.Authorization, 'Bearer AT');
  const g = fake([[200, { access_token: 'AT2', refresh_token: 'RT2', expires_in: 3600 }], [404, { error: { code: 'itemNotFound' } }]]);
  const patches = [], cfg = Object.assign(ocfg(), { expiresAt: 0 });
  assert.equal(await C.providers.onedrive.get(cfg, 'a.json', ctxOf(g, patches)), null);
  assert.equal(g.calls[0].url, 'https://login.microsoftonline.com/common/oauth2/v2.0/token');
  assert.deepEqual(form(g.calls[0].body), { grant_type: 'refresh_token', refresh_token: 'RT', client_id: 'app', scope: 'Files.ReadWrite.AppFolder offline_access' });
  assert.equal(patches[0].refreshToken, 'RT2'); assert.equal(cfg.refreshToken, 'RT2');
  const t = fake([[200, { id: 'root' }]]);
  await C.providers.onedrive.test(ocfg(), ctxOf(t));
  assert.equal(t.calls[0].url, 'https://graph.microsoft.com/v1.0/me/drive/special/approot');
  await assert.rejects(C.providers.onedrive.put(ocfg(), 'a', '{}', ctxOf(fake([[503, '']]))), /OneDrive had a problem \(error 503\)/);
  await assert.rejects(C.providers.onedrive.test({ clientId: 'app', refreshToken: 'RT' }, ctxOf(fake([[400, { error: 'invalid_grant', error_description: 'AADSTS70000: expired' }]]))), /OneDrive access was withdrawn/);
  const ex = fake([[200, { access_token: 'A', refresh_token: 'R', expires_in: 3600 }]]);
  await C.oauth.onedrive.exchange({ clientId: 'app', code: 'C', verifier: 'V', redirectUri: 'http://localhost:8080/oauth/callback' }, ex.f);
  assert.equal(form(ex.calls[0].body).client_secret, undefined, 'a public client sends no secret');
  assert.equal(form(ex.calls[0].body).scope, 'Files.ReadWrite.AppFolder offline_access');
});

test('setBase points every endpoint of one provider at another server', () => {
  const before = Object.assign({}, C.endpoints.onedrive);
  C.setBase('onedrive', 'http://127.0.0.1:9999/');
  assert.equal(C.endpoints.onedrive.token, 'http://127.0.0.1:9999/common/oauth2/v2.0/token');
  assert.equal(C.endpoints.onedrive.approot, 'http://127.0.0.1:9999/v1.0/me/drive/special/approot');
  Object.assign(C.endpoints.onedrive, before);
  assert.equal(C.endpoints.dropbox.upload, 'https://content.dropboxapi.com/2/files/upload');
});

test('copies: the day’s and month’s copy only the first time that day and month; Restore can pick any of them', () => {
  // found in a review, 2026-11-05: every backup overwrote all three, so a mistake reached them all within a minute
  const d = new Date(2026, 10, 5, 9, 0);
  const first = C.copiesToWrite(undefined, d);
  assert.deepEqual(first.names, ['money-timeline-plan.json', 'money-timeline-daily-thursday.json', 'money-timeline-monthly-november.json']);
  assert.deepEqual(first.wrote, { day: '2026-11-05', month: '2026-11' });
  assert.deepEqual(C.copiesToWrite(first.wrote, new Date(2026, 10, 5, 18, 0)).names, ['money-timeline-plan.json'], 'later that day: only the latest');
  assert.deepEqual(C.copiesToWrite(first.wrote, new Date(2026, 10, 6, 8, 0)).names, ['money-timeline-plan.json', 'money-timeline-daily-friday.json'], 'the next day');
  assert.deepEqual(C.copiesToWrite(first.wrote, new Date(2026, 11, 1)).names.length, 3, 'a new month');
  const all = C.allCopies(d);
  assert.equal(all.length, 1 + 7 + 12);
  assert.deepEqual(all.slice(0, 3).map(c => c.name), ['money-timeline-plan.json', 'money-timeline-daily-thursday.json', 'money-timeline-daily-wednesday.json']);
  assert.equal(all[8].name, 'money-timeline-monthly-november.json');
  assert.equal(all[19].name, 'money-timeline-monthly-december.json', 'twelve months back');
  assert.equal(C.isCopyName('money-timeline-daily-monday.json'), true);
  assert.equal(C.isCopyName('../secret.json'), false);
  // how much a backup holds, to keep an empty plan from replacing a full one
  assert.equal(C.planCount(JSON.stringify({ items: [1, 2], actuals: { txns: [1] }, scenarios: [] })), 3);
  assert.equal(C.planCount('{"items":[]}'), 0);
  assert.equal(C.planCount('{"encrypted":true,"vault":{}}'), null, 'encrypted: can’t tell');
  assert.equal(C.planCount('not json'), null);
});

/* ---------- Google Drive's app folder (the Android app's backup) ---------- */
// the phone hands out the tokens: ctx.token(fresh); no client ID, secret or refresh token in the page
const actx = (fk, tokens) => { const asked = []; let n = 0; return { fetch: fk.f, asked, token: async fresh => { asked.push(!!fresh); return (tokens || ['AT', 'AT2'])[fresh ? ++n : n]; } }; };
test('appdata: list asks the hidden app folder and remembers each copy’s id', async () => {
  const fk = fake([[200, { files: [{ id: 'L', name: 'money-timeline-plan.json', size: '1234', modifiedTime: '2026-12-17T10:00:00.000Z' }, { id: 'D', name: 'money-timeline-daily-thursday.json', size: '1200', modifiedTime: '2026-12-17T08:00:00.000Z' }] }]]);
  const cfg = {}, ctx = actx(fk);
  const files = await C.appdata.list(cfg, ctx);
  const u = new URL(fk.calls[0].url);
  assert.equal(u.origin + u.pathname, 'https://www.googleapis.com/drive/v3/files');
  assert.equal(u.searchParams.get('spaces'), 'appDataFolder');
  assert.equal(u.searchParams.get('q'), 'trashed = false');
  assert.equal(u.searchParams.get('fields'), 'nextPageToken,files(id,name,size,modifiedTime,appProperties)');
  assert.equal(fk.calls[0].headers.Authorization, 'Bearer AT');
  assert.deepEqual(files.map(f => [f.name, f.size]), [['money-timeline-plan.json', 1234], ['money-timeline-daily-thursday.json', 1200]]);
  assert.deepEqual(cfg.ids, { 'money-timeline-plan.json': 'L', 'money-timeline-daily-thursday.json': 'D' });
  assert.equal(C.appdata.scope, 'https://www.googleapis.com/auth/drive.appdata');
});
test('appdata: a new copy is one multipart upload into appDataFolder; a known one is updated in place', async () => {
  const fk = fake([[200, { id: 'NEW' }], [200, { id: 'NEW' }]]);
  const cfg = { ids: {} }, ctx = actx(fk);
  const r = await C.appdata.put(cfg, 'money-timeline-plan.json', '{"p":"é"}', ctx);
  const up = fk.calls[0];
  assert.equal(up.method, 'POST');
  assert.equal(up.url, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id');
  const boundary = up.headers['Content-Type'].match(/^multipart\/related; boundary=(.+)$/)[1];
  const parts = up.body.split('--' + boundary);
  assert.deepEqual(JSON.parse(parts[1].split('\r\n\r\n')[1]), { name: 'money-timeline-plan.json', parents: ['appDataFolder'], mimeType: 'application/json' });
  assert.equal(parts[2].split('\r\n\r\n')[1], '{"p":"é"}\r\n');
  assert.deepEqual(r, { id: 'NEW', size: 10 }, 'the size in bytes (é is two)');
  assert.equal(cfg.ids['money-timeline-plan.json'], 'NEW');
  await C.appdata.put(cfg, 'money-timeline-plan.json', '{"p":2}', ctx);
  assert.equal(fk.calls[1].method, 'PATCH');
  assert.equal(fk.calls[1].url, 'https://www.googleapis.com/upload/drive/v3/files/NEW?uploadType=media&fields=id');
  assert.equal(fk.calls[1].body, '{"p":2}');
});
test('appdata: a copy deleted in the meantime is made again', async () => {
  const fk = fake([[404, { error: { code: 404, message: 'File not found: OLD.' } }], [200, { id: 'NEW' }]]);
  const cfg = { ids: { 'a.json': 'OLD' } };
  await C.appdata.put(cfg, 'a.json', '{}', actx(fk));
  assert.equal(fk.calls[1].method, 'POST');
  assert.equal(cfg.ids['a.json'], 'NEW');
});
test('appdata: get downloads with alt=media, looks the id up when it doesn’t know it, and is null when there is no copy', async () => {
  const fk = fake([[200, { files: [{ id: 'L', name: 'money-timeline-plan.json' }] }], [200, '{"items":[]}']]);
  const cfg = {};
  assert.equal(await C.appdata.get(cfg, 'money-timeline-plan.json', actx(fk)), '{"items":[]}');
  assert.equal(fk.calls[1].url, 'https://www.googleapis.com/drive/v3/files/L?alt=media');
  assert.equal(await C.appdata.get({}, 'money-timeline-daily-monday.json', actx(fake([[200, { files: [] }]]))), null);
  // an id that went stale: looked up once more
  const st = fake([[404, ''], [200, { files: [{ id: 'L2', name: 'a.json' }] }], [200, 'x']]);
  assert.equal(await C.appdata.get({ ids: { 'a.json': 'L' } }, 'a.json', actx(st)), 'x');
});
test('appdata: a refused token is replaced once by a fresh one from the phone; then “sign in again”', async () => {
  const fk = fake([[401, { error: { code: 401, message: 'Invalid Credentials' } }], [200, { files: [] }]]);
  const ctx = actx(fk);
  await C.appdata.list({}, ctx);
  assert.deepEqual(ctx.asked, [false, true]);
  assert.equal(fk.calls[1].headers.Authorization, 'Bearer AT2');
  const twice = fake([[401, ''], [401, '']]);
  await assert.rejects(C.appdata.list({}, actx(twice)), e => e.code === 'signin' && /Sign in again/.test(e.message));
  // access removed in the Google account: insufficient permissions
  await assert.rejects(C.appdata.list({}, actx(fake([[403, { error: { code: 403, message: 'Request had insufficient authentication scopes.' } }]]))), e => e.code === 'signin' && /no longer has access/.test(e.message));
  // the Drive API isn't turned on in the Cloud project
  await assert.rejects(C.appdata.list({}, actx(fake([[403, { error: { code: 403, message: 'Google Drive API has not been used in project 123 before or it is disabled.' } }]]))), e => e.code === 'setup');
  // full Drive: the usual message
  await assert.rejects(C.appdata.put({}, 'a.json', '{}', actx(fake([[403, { error: { message: 'The user\'s Drive storage quota has been exceeded.', errors: [{ reason: 'storageQuotaExceeded' }] } }]]))), /Google Drive storage is full/);
  // no internet
  await assert.rejects(C.appdata.list({}, actx(fake(['offline']))), e => e.code === 'offline' && /online/.test(e.message));
  // no token: the phone's error comes through as it is
  await assert.rejects(C.appdata.list({}, { fetch: fake([]).f, token: async () => { throw Object.assign(new Error('No Play services'), { code: 'NO_PLAY_SERVICES' }); } }), e => e.code === 'NO_PLAY_SERVICES');
  await assert.rejects(C.appdata.list({}, { fetch: fake([]).f }), e => e.code === 'signin');
});
test('appdata: account shows the email of the signed-in Google account', async () => {
  const email = ['sam', 'example.com'].join('@');   // (the repository holds no email address but the app's own)
  const fk = fake([[200, { user: { displayName: 'Sam Example', emailAddress: email } }]]);
  assert.deepEqual(await C.appdata.account(actx(fk)), { email, name: 'Sam Example' });
  const u = new URL(fk.calls[0].url);
  assert.equal(u.origin + u.pathname, 'https://www.googleapis.com/drive/v3/about');
  assert.equal(u.searchParams.get('fields'), 'user(displayName,emailAddress)');
  const before = Object.assign({}, C.endpoints.appdata);
  C.setBase('appdata', 'http://127.0.0.1:9/');
  assert.equal(C.endpoints.appdata.upload, 'http://127.0.0.1:9/upload/drive/v3/files');
  Object.assign(C.endpoints.appdata, before);
});
test('backupDue: daily once a day, weekly after 7 days, monthly once a month, never when only by hand', () => {
  const at = (y, m, d, h) => new Date(y, m, d, h || 12).toISOString();
  const now = new Date(2026, 11, 17, 9, 0);
  for (const f of ['daily', 'weekly', 'monthly']) assert.equal(C.backupDue(f, '', now), true, f + ': no backup yet');
  assert.equal(C.backupDue('daily', at(2026, 11, 17, 1), now), false, 'already today');
  assert.equal(C.backupDue('daily', at(2026, 11, 16, 23), now), true, 'yesterday evening');
  assert.equal(C.backupDue('weekly', at(2026, 11, 11), now), false, '6 days ago');
  assert.equal(C.backupDue('weekly', at(2026, 11, 10, 23), now), true, '7 days ago');
  assert.equal(C.backupDue('monthly', at(2026, 11, 1, 0), now), false, 'this month');
  assert.equal(C.backupDue('monthly', at(2026, 10, 30, 23), now), true, 'last month');
  assert.equal(C.backupDue('off', '', now), false, 'only when you tap');
  assert.equal(C.backupDue('sometimes', '', now), false, 'an unknown setting backs up nothing by itself');
  assert.equal(C.backupDue('daily', at(2026, 11, 20), now), false, 'a clock that went back');
  assert.equal(C.backupDue('daily', 'garbage', now), true);
  assert.deepEqual(C.FREQS, ['daily', 'weekly', 'monthly', 'off']);
});

test('appdata: list reads every page (a backup with many receipts), with each file’s labels', async () => {
  const fk = fake([
    [200, { nextPageToken: 'P2', files: [{ id: 'A', name: 'money-timeline-file-rabc123', size: '10', appProperties: { enc: '1' } }] }],
    [200, { files: [{ id: 'B', name: 'money-timeline-plan.json', size: '5' }] }],
  ]);
  const cfg = {};
  const files = await C.appdata.list(cfg, actx(fk));
  assert.equal(new URL(fk.calls[0].url).searchParams.get('pageToken'), null);
  assert.equal(new URL(fk.calls[1].url).searchParams.get('pageToken'), 'P2');
  assert.deepEqual(files.map(f => [f.name, f.props]), [['money-timeline-file-rabc123', { enc: '1' }], ['money-timeline-plan.json', {}]]);
  assert.deepEqual(cfg.ids, { 'money-timeline-file-rabc123': 'A', 'money-timeline-plan.json': 'B' });
});
test('appdata: a Blob body is uploaded as bytes, with labels (appProperties); a labelled update is a multipart PATCH', async () => {
  const fk = fake([[200, { id: 'F1' }], [200, { id: 'F1' }]]);
  const cfg = { ids: {} }, blob = new Blob([new Uint8Array([0, 255, 1, 2])], { type: 'application/octet-stream' });
  const r = await C.appdata.put(cfg, 'money-timeline-file-rabc123', blob, actx(fk), { props: { enc: '0' } });
  assert.deepEqual(r, { id: 'F1', size: 4 });
  const up = fk.calls[0];
  assert.equal(up.method, 'POST');
  assert.ok(up.body instanceof Blob, 'the bytes are not turned into text');
  const bytes = new Uint8Array(await up.body.arrayBuffer()), text = Buffer.from(bytes).toString('latin1');
  const boundary = up.headers['Content-Type'].match(/boundary=(.+)$/)[1];
  const parts = text.split('--' + boundary);
  assert.deepEqual(JSON.parse(parts[1].split('\r\n\r\n')[1]), { name: 'money-timeline-file-rabc123', parents: ['appDataFolder'], mimeType: 'application/json', appProperties: { enc: '0' } });
  assert.match(parts[2], /^\r\nContent-Type: application\/octet-stream\r\n\r\n\x00\xff\x01\x02\r\n$/);
  await C.appdata.put(cfg, 'money-timeline-file-rabc123', '{"x":1}', actx(fk), { props: { enc: '1' } });
  const p = fk.calls[1];
  assert.equal(p.method, 'PATCH');
  assert.equal(p.url, 'https://www.googleapis.com/upload/drive/v3/files/F1?uploadType=multipart&fields=id');
  const b2 = p.headers['Content-Type'].match(/boundary=(.+)$/)[1];
  assert.deepEqual(JSON.parse(p.body.split('--' + b2)[1].split('\r\n\r\n')[1]), { appProperties: { enc: '1' } });
});

test('receipts: one Drive file each, sent once, and again when its encryption changed', () => {
  assert.equal(C.fileCopyName('rabc123'), 'money-timeline-file-rabc123');
  assert.equal(C.fileCopyId('money-timeline-file-rabc123'), 'rabc123');
  assert.equal(C.fileCopyId('money-timeline-plan.json'), null);
  const remote = [
    { name: 'money-timeline-plan.json', props: {} },
    { name: 'money-timeline-file-rA00001', props: { enc: '0' } },
    { name: 'money-timeline-file-rB00002', props: { enc: '0' } },
    { name: 'money-timeline-file-rC00003', props: {} },
  ];
  const local = [{ id: 'rA00001', encrypted: false }, { id: 'rB00002', encrypted: true }, { id: 'rC00003', encrypted: false }, { id: 'rD00004', encrypted: false }];
  // A is there as it is; B was sent before the password was set; C has no label (sent by hand?); D is new
  assert.deepEqual(C.filesToSend(local, remote), ['rB00002', 'rC00003', 'rD00004']);
  assert.deepEqual(C.filesToSend([], remote), []);
  assert.deepEqual(C.filesToSend(local.slice(0, 1), []), ['rA00001']);
});
