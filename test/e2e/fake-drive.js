// Shared by the phone tests: a plan as a backup holds it, Google Drive's API for the app folder (in memory) and the
// phone's own storage. Not a spec: Playwright only runs *.spec.js.
const { expect } = require('./fixtures');

const ym = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
const payload = items => ({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings: { startMonth: ym(new Date()), horizon: 24, openingCurrent: 1500, openingSavings: 4000 }, items, scenarios: [], actuals: { txns: [], rules: [] } });
const ITEMS = [
  { id: 's', kind: 'income', name: 'Salary', amount: 3000, day: 25 },
  { id: 'r', kind: 'expense', name: 'Rent', amount: 1200, category: 'Housing', day: 1 },
];
const EMAIL = ['sam.example', 'example.com'].join('@');   // (the repository holds no email address but the app's own)
// Google Drive's API for the app folder, in memory: { name: { id, text, modifiedTime } }
async function fakeDrive(page, files) {
  const drive = { files: files || {}, uploads: [], seq: 0, down: false };
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, PATCH, OPTIONS' };
  const json = (route, status, body) => route.fulfill({ status, headers: Object.assign({ 'content-type': 'application/json' }, cors), body: JSON.stringify(body) });
  await page.route('https://www.googleapis.com/**', async route => {
    const req = route.request(), u = new URL(req.url()), m = req.method();
    if (m === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (drive.down) return route.abort('internetdisconnected');
    if (!/^Bearer token-\d+$/.test(req.headers().authorization || '')) return json(route, 401, { error: { code: 401, message: 'Invalid Credentials' } });
    const byId = id => Object.values(drive.files).find(f => f.id === id);
    if (u.pathname === '/drive/v3/about') return json(route, 200, { user: { displayName: 'Sam Example', emailAddress: EMAIL } });
    if (u.pathname === '/drive/v3/files' && m === 'GET') {
      expect(u.searchParams.get('spaces')).toBe('appDataFolder');
      return json(route, 200, { files: Object.entries(drive.files).map(([name, f]) => ({ id: f.id, name, size: String(Buffer.byteLength(f.text)), modifiedTime: f.modifiedTime, appProperties: f.props })) });
    }
    // a multipart body: the details (JSON) and the content
    const parts = () => {
      const body = req.postDataBuffer().toString('utf8'), boundary = req.headers()['content-type'].match(/boundary=(.+)$/)[1];
      const p = body.split('--' + boundary);
      return { meta: JSON.parse(p[1].split('\r\n\r\n')[1]), text: p[2].split('\r\n\r\n').slice(1).join('\r\n\r\n').replace(/\r\n$/, '') };
    };
    if (u.pathname === '/upload/drive/v3/files' && m === 'POST') {
      const { meta, text } = parts();
      expect(meta.parents).toEqual(['appDataFolder']);
      const id = 'id' + (++drive.seq);
      drive.files[meta.name] = { id, text, props: meta.appProperties, modifiedTime: new Date().toISOString() };
      drive.uploads.push(meta.name);
      return json(route, 200, { id });
    }
    let mm = u.pathname.match(/^\/upload\/drive\/v3\/files\/([^/]+)$/);
    if (mm && m === 'PATCH') {
      const f = byId(mm[1]);
      if (!f) return json(route, 404, { error: { code: 404, message: 'File not found' } });
      if (u.searchParams.get('uploadType') === 'multipart') { const x = parts(); f.text = x.text; f.props = x.meta.appProperties; } else f.text = req.postData();
      f.modifiedTime = new Date().toISOString();
      drive.uploads.push(Object.keys(drive.files).find(k => drive.files[k] === f));
      return json(route, 200, { id: f.id });
    }
    mm = u.pathname.match(/^\/drive\/v3\/files\/([^/]+)$/);
    if (mm && u.searchParams.get('alt') === 'media') {
      const f = byId(mm[1]);
      return f ? route.fulfill({ status: 200, headers: Object.assign({ 'content-type': 'application/json' }, cors), body: f.text }) : json(route, 404, { error: { code: 404, message: 'File not found' } });
    }
    return json(route, 400, { error: { code: 400, message: 'unexpected ' + m + ' ' + u.pathname } });
  });
  return drive;
}
// a plan in the phone's own storage (IndexedDB), as the app saves it
const putPhonePlan = (page, plan) => page.evaluate(p => new Promise((res, rej) => {
  const q = indexedDB.open('money-timeline', 1);
  q.onupgradeneeded = () => q.result.createObjectStore('plan');
  q.onsuccess = () => { const tx = q.result.transaction('plan', 'readwrite'); tx.objectStore('plan').put(JSON.stringify(p), 'main'); tx.oncomplete = res; tx.onerror = () => rej(tx.error); };
}), plan);

module.exports = { ym, payload, ITEMS, EMAIL, fakeDrive, putPhonePlan };
