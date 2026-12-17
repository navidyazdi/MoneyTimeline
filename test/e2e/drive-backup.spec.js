// Google Drive backup in the Android app (asked 2026-12-17), like WhatsApp's chat backup: sign in with Google,
// back up now, automatic backups when you open or leave the app and the last one is too old, restore a copy (also
// from the welcome screen of a fresh install), and sign out. The phone's sign-in (Capacitor's GoogleDrive plugin)
// and Google Drive's API are both faked here: no request leaves the test.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('./fixtures');

const ym = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
const payload = items => ({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings: { startMonth: ym(new Date()), horizon: 24, openingCurrent: 1500, openingSavings: 4000 }, items, scenarios: [], actuals: { txns: [], rules: [] } });
const ITEMS = [
  { id: 's', kind: 'income', name: 'Salary', amount: 3000, day: 25 },
  { id: 'r', kind: 'expense', name: 'Rent', amount: 1200, category: 'Housing', day: 1 },
];
const EMAIL = ['sam.example', 'example.com'].join('@');   // (the repository holds no email address but the app's own)
const GD_KEY = 'money-timeline-gdrive';

// the phone app (dist/pwa): the same page with src/hosts/phone-host.js instead of the server's adapter
const PHONE_HOST = fs.readFileSync(path.join(__dirname, '../../src/hosts/phone-host.js'), 'utf8');
// o: { plugin: false (no Google sign-in in this app), playServices: false, granted: true (allowed before), conf, prefs }
async function usePhoneApp(page, o) {
  o = o || {};
  await page.route(url => url.pathname === '/', async route => {
    const r = await route.fetch();
    const body = (await r.text()).replace(/<script id="mt-host">[\s\S]*?<\/script>/, () => '<script id="mt-host">\n' + PHONE_HOST + '\n</script>');
    await route.fulfill({ response: r, body });
  });
  await page.addInitScript(([o, EMAIL, GD_KEY]) => {
    localStorage.setItem('money-timeline-fullscreen-tip', String(Date.now() + 864e5));
    if (!sessionStorage.getItem('gd-setup')) {
      sessionStorage.setItem('gd-setup', '1');
      if (o.granted) sessionStorage.setItem('gd-granted', '1');
      if (o.conf) localStorage.setItem(GD_KEY, JSON.stringify(o.conf));
      if (o.prefs) localStorage.setItem('money-timeline-prefs', JSON.stringify(o.prefs));
    }
    // what the app asked the phone, kept over reloads
    const log = what => { const l = JSON.parse(sessionStorage.getItem('gd-log') || '[]'); l.push(what); sessionStorage.setItem('gd-log', JSON.stringify(l)); };
    const fail = (code, msg) => { throw Object.assign(new Error(msg), { code }); };
    let n = 0;
    const Plugins = {};
    if (o.plugin !== false) Plugins.GoogleDrive = {
      async authorize(a) {
        log('authorize ' + (a.interactive ? 'interactive' : 'silent'));
        if (o.playServices === false) fail('NO_PLAY_SERVICES', 'Google Play services is missing');
        if (sessionStorage.getItem('gd-offline')) fail('OFFLINE', 'No internet connection.');
        if (!sessionStorage.getItem('gd-granted')) { if (!a.interactive) fail('NEEDS_SIGN_IN', 'Sign in with Google again.'); sessionStorage.setItem('gd-granted', '1'); }
        return { accessToken: 'token-' + (++n), scopes: 'https://www.googleapis.com/auth/drive.appdata' };
      },
      async clearToken(a) { log('clearToken'); },
      async signOut(a) { log('signOut ' + a.email); sessionStorage.removeItem('gd-granted'); return { revoked: true }; },
      addListener(ev, fn) { if (ev === 'appState') window.__appState = fn; return { remove() {} }; },
    };
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', isPluginAvailable: name => name in Plugins, Plugins };
  }, [o, EMAIL, GD_KEY]);
}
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
const phoneLog = page => page.evaluate(() => JSON.parse(sessionStorage.getItem('gd-log') || '[]'));
const conf = page => page.evaluate(k => JSON.parse(localStorage.getItem(k) || '{}'), GD_KEY);
async function openWithPlan(page, items) {
  await page.goto('/');
  await expect(page.locator('#sync')).toHaveAttribute('data-state', /idle|ok/);
  await putPhonePlan(page, payload(items || ITEMS));
  await page.reload();
  await expect(page.locator('#sync')).toHaveAttribute('data-state', 'ok');
}

test('sign in with Google, back up now: the plan goes to Drive’s app folder as the latest, the day’s and the month’s copy @phone', async ({ page }) => {
  await usePhoneApp(page);
  const drive = await fakeDrive(page);
  await openWithPlan(page);
  await page.goto('/#settings');
  const card = page.locator('#driveCard');
  await expect(card).toBeVisible();
  await expect(card.locator('h2')).toHaveText('Google Drive backup');
  await expect(page.locator('#setIndex')).toContainText('Google Drive backup');
  // signed out: one button, nothing asked of the phone yet
  await expect(card.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
  expect(await phoneLog(page)).toEqual([]);
  await card.getByRole('button', { name: 'Sign in with Google' }).click();
  // no backup there yet, and the plan has items: the first backup goes out right away
  await expect(page.locator('#gdAccount')).toHaveText(EMAIL);
  await expect(page.locator('#gdLast')).toContainText('just now');
  await expect(page.locator('#gdLast')).toContainText('KB');
  expect((await phoneLog(page))[0]).toBe('authorize interactive');
  expect(drive.uploads.sort()).toEqual(['money-timeline-daily-' + ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][new Date().getDay()] + '.json', 'money-timeline-monthly-' + ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'][new Date().getMonth()] + '.json', 'money-timeline-plan.json'].sort());
  const sent = JSON.parse(drive.files['money-timeline-plan.json'].text);
  expect(sent.items.map(i => i.name)).toEqual(['Salary', 'Rent']);
  expect(sent.backedUpAt).toBeTruthy();
  // Back up now, later the same day: only the latest copy is replaced, in place
  drive.uploads.length = 0;
  await card.getByRole('button', { name: 'Back up now' }).click();
  await expect.poll(() => drive.uploads).toEqual(['money-timeline-plan.json']);
  await expect(card.getByRole('button', { name: 'Back up now' })).toBeEnabled();
  expect(Object.keys(drive.files)).toHaveLength(3);
  // how often, said honestly; the setting is kept
  const freq = page.locator('#gd-freq');
  await expect(freq).toHaveValue('daily');
  await expect(card).toContainText('when you open or leave the app');
  await expect(card).toContainText('can’t back up while it is closed');
  await freq.selectOption('weekly');
  await expect(page.locator('#toast')).toContainText('once a week');
  expect((await conf(page)).freq).toBe('weekly');
  await expect(freq.locator('option')).toHaveText(['Daily', 'Weekly', 'Monthly', 'Only when I tap “Back up now”']);
  // not encrypted: said so, with the way to change it
  await expect(card.locator('.bk-note')).toContainText('Your backups aren’t encrypted.');
  // the general cloud card points here instead of saying nothing leaves the phone
  await expect(page.locator('#backupInfo')).toContainText('Google Drive backup (above)');
});

test('automatic backup: when the app opens and the last one is older than chosen, and when you leave the app @phone', async ({ page }) => {
  const T0 = new Date('2026-12-17T10:00:00+01:00');
  await page.clock.setFixedTime(T0);
  const old = new Date(T0.getTime() - 2 * 864e5).toISOString();
  await usePhoneApp(page, { granted: true, conf: { email: EMAIL, freq: 'daily', lastAt: old, lastSize: 900, wrote: { day: '2026-12-15', month: '2026-12' } } });
  const drive = await fakeDrive(page);
  await openWithPlan(page);
  // two days old: backed up as the app opens, without a word from you or a Google screen
  await expect.poll(() => drive.uploads.length).toBeGreaterThan(0);
  await expect.poll(async () => (await conf(page)).lastAt).toBe(T0.toISOString());
  expect(drive.uploads.sort()).toEqual(['money-timeline-daily-thursday.json', 'money-timeline-plan.json']);
  expect((await phoneLog(page)).every(l => l === 'authorize silent')).toBe(true);
  // opened again the same day: nothing to do
  drive.uploads.length = 0;
  await page.reload();
  await expect(page.locator('#sync')).toContainText('Saved in this phone');
  await page.waitForTimeout(400);
  expect(drive.uploads).toEqual([]);
  // the next day, leaving the app (it goes to the background): backed up again
  await page.clock.setFixedTime(new Date(T0.getTime() + 864e5));
  await page.evaluate(() => window.__appState({ active: false }));
  await expect.poll(() => drive.uploads.slice().sort()).toEqual(['money-timeline-daily-friday.json', 'money-timeline-plan.json']);
  // Only when I tap: never by itself
  await page.goto('/#settings');
  await page.locator('#gd-freq').selectOption('off');
  await expect(page.locator('#toast')).toContainText('only when you tap');
  drive.uploads.length = 0;
  await page.clock.setFixedTime(new Date(T0.getTime() + 5 * 864e5));
  await page.evaluate(() => window.__appState({ active: true }));
  await page.waitForTimeout(400);
  expect(drive.uploads).toEqual([]);
});

test('a fresh install with an empty plan: Restore from Google Drive on the welcome screen, choosing a copy @phone', async ({ page }) => {
  await usePhoneApp(page);
  const now = new Date().toISOString(), weekday = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'][new Date().getDay()];
  await fakeDrive(page, {
    'money-timeline-plan.json': { id: 'L', text: JSON.stringify(payload([{ id: 'x', kind: 'expense', name: 'Gym', amount: 30 }])), modifiedTime: now },
    ['money-timeline-daily-' + weekday + '.json']: { id: 'D', text: JSON.stringify(payload(ITEMS)), modifiedTime: now },
  });
  await page.goto('/');
  const btn = page.locator('#welcomeCard').getByRole('button', { name: 'Restore from Google Drive' });
  await expect(btn).toBeVisible();
  await btn.click();
  // signed in first (Google's screen), then the copies that are there
  const dlg = page.locator('#askDlg');
  await expect(dlg).toContainText('Restore from Google Drive');
  const opts = dlg.locator('#gdCopy option');
  await expect(opts).toHaveCount(2);
  await expect(opts.nth(0)).toContainText('The latest copy');
  await expect(opts.nth(1)).toContainText('Today’s first copy');
  await expect(opts.nth(0)).toContainText('KB');
  await dlg.locator('#gdCopy').selectOption({ index: 1 });
  await dlg.getByRole('button', { name: 'Restore' }).click();
  await expect(dlg).toContainText('Restore 2 items from Google Drive?');
  await dlg.getByRole('button', { name: 'Replace my plan' }).click();
  await expect(page.locator('#toast')).toContainText('Plan restored.');
  await expect(page.locator('#welcomeCard')).toBeHidden();
  await page.goto('/#plan');
  await expect(page.locator('#itemsTable')).toContainText('Salary');
  await page.goto('/#settings');
  await expect(page.locator('#gdAccount')).toHaveText(EMAIL);
  expect(await phoneLog(page)).toContain('authorize interactive');
});

test('signing in where a backup is already there offers it; sign out removes the access and stops backups @phone', async ({ page }) => {
  await usePhoneApp(page);
  const drive = await fakeDrive(page, { 'money-timeline-plan.json': { id: 'L', text: JSON.stringify(payload([{ id: 'x', kind: 'expense', name: 'Gym', amount: 30 }])), modifiedTime: new Date(Date.now() - 3 * 3600e3).toISOString() } });
  await openWithPlan(page);
  await page.goto('/#settings');
  await page.locator('#driveCard').getByRole('button', { name: 'Sign in with Google' }).click();
  const dlg = page.locator('#askDlg');
  await expect(dlg).toContainText('A backup is there already');
  await expect(dlg).toContainText(EMAIL);
  // keep this phone's plan: nothing is overwritten yet
  await dlg.getByRole('button', { name: 'Keep this phone’s plan' }).click();
  expect(drive.uploads).toEqual([]);
  await expect(page.locator('#gdLast')).toHaveText('Not backed up yet');
  // sign out
  await page.locator('#driveCard').getByRole('button', { name: 'Sign out' }).click();
  await expect(dlg).toContainText('Sign out of Google Drive?');
  await dlg.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.locator('#toast')).toContainText('Signed out');
  await expect(page.locator('#driveCard').getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
  expect(await phoneLog(page)).toContain('signOut ' + EMAIL);
  expect((await conf(page)).email).toBeUndefined();
  // nothing goes out by itself any more
  await page.evaluate(() => window.__appState({ active: false }));
  await page.waitForTimeout(300);
  expect(drive.uploads).toEqual([]);
});

test('clear errors: access removed in the Google account, and no internet @phone', async ({ page }) => {
  // access removed: the silent sign-in for the automatic backup is refused, so the card asks to sign in again
  await usePhoneApp(page, { granted: false, conf: { email: EMAIL, freq: 'daily', lastAt: '' } });
  const drive = await fakeDrive(page);
  await openWithPlan(page);
  await page.goto('/#settings');
  const card = page.locator('#driveCard');
  await expect(card.locator('.bk-st.err')).toContainText('Money Timeline no longer has access to your Google Drive. Sign in again.');
  await expect(card.getByRole('button', { name: 'Sign in again' })).toBeVisible();
  await card.getByRole('button', { name: 'Sign in again' }).click();
  await expect(page.locator('#toast')).toContainText('Signed in as');
  // the same account again: no question, the backup that was due goes out
  await expect.poll(() => drive.uploads.length).toBeGreaterThan(0);
  await expect(card.locator('.bk-st.err')).toHaveCount(0);
  // no internet
  drive.down = true;
  await card.getByRole('button', { name: 'Back up now' }).click();
  await expect(page.locator('#toast')).toContainText('Backup failed: Couldn’t reach Google Drive. Check that you are online.');
  await expect(card.locator('.bk-st.err')).toContainText('online');
  drive.down = false;
});

test('Google Play services missing: said plainly when signing in @phone', async ({ page }) => {
  await usePhoneApp(page, { playServices: false });
  await fakeDrive(page);
  await openWithPlan(page);
  await page.goto('/#settings');
  await page.locator('#driveCard').getByRole('button', { name: 'Sign in with Google' }).click();
  await expect(page.locator('#toast')).toContainText('Google Play services is missing or out of date on this phone');
  await expect(page.locator('#driveCard').getByRole('button', { name: 'Sign in with Google' })).toBeEnabled();
});

test('only in the Android app: not in the iPhone web app or on a computer @phone', async ({ page }) => {
  await usePhoneApp(page, { plugin: false });
  await page.goto('/');
  await expect(page.locator('#welcomeCard')).toBeVisible();
  await expect(page.locator('#gdWelcomeBtn')).toBeHidden();
  await page.goto('/#settings');
  await expect(page.locator('#backupCard')).toBeVisible();
  await expect(page.locator('#driveCard')).toBeHidden();
  await expect(page.locator('#setIndex')).not.toContainText('Google Drive backup');
});

test('the card in Dutch, with nothing left in English @phone', async ({ page }) => {
  await usePhoneApp(page, { granted: true, conf: { email: EMAIL, freq: 'weekly', lastAt: new Date().toISOString(), lastSize: 2048 }, prefs: { tourOffered: true, language: 'nl' } });
  await fakeDrive(page);
  await openWithPlan(page);
  const before = new Set(await page.evaluate(() => MTI18n.missing()));
  await page.goto('/#settings');
  const card = page.locator('#driveCard');
  await expect(card.locator('h2')).toHaveText('Back-up in Google Drive');
  await expect(page.locator('#gdLast')).toContainText('2 kB');
  await card.locator('[data-action="gd-restore"]').click();
  await expect(page.locator('#askDlg')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('#driveCard [data-action="gd-signout"]').click();
  await page.keyboard.press('Escape');
  const left = (await page.evaluate(() => MTI18n.missing())).filter(s => !before.has(s) && !s.includes(EMAIL));
  expect(left).toEqual([]);
});

test('signed out, in Persian (right to left), with nothing left in English @phone', async ({ page }) => {
  await usePhoneApp(page, { prefs: { tourOffered: true, language: 'fa' } });
  await fakeDrive(page);
  await page.goto('/');
  await expect(page.locator('#gdWelcomeBtn')).toHaveText('بازگردانی از گوگل درایو');
  const before = new Set(await page.evaluate(() => MTI18n.missing()));
  await page.goto('/#settings');
  const card = page.locator('#driveCard');
  await expect(card.locator('h2')).toHaveText('پشتیبان در گوگل درایو');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(card.locator('[data-action="gd-signin"]')).toHaveText('ورود با گوگل');
  // signing in, then the first backup (the plan is empty: nothing is sent, and nothing is asked)
  await card.locator('[data-action="gd-signin"]').click();
  await expect(page.locator('#gdLast')).toBeVisible();
  const left = (await page.evaluate(() => MTI18n.missing())).filter(s => !before.has(s) && !s.includes(EMAIL));
  expect(left).toEqual([]);
});

test('with a password the backup in Drive is encrypted, and restoring it asks for the password @phone', async ({ page }) => {
  const PW = 'vijf appels op de fiets';
  await usePhoneApp(page, { granted: true, conf: { email: EMAIL, freq: 'off', lastAt: new Date().toISOString(), lastSize: 900 } });
  const drive = await fakeDrive(page);
  await openWithPlan(page);
  await page.goto('/#settings');
  await page.locator('#lk-new').fill(PW);
  await page.locator('#lk-rep').fill(PW);
  await page.locator('[data-action="lock-set"]').click();
  await page.locator('#rcOk').check();
  await page.locator('#askYes').click();
  const card = page.locator('#driveCard');
  await expect(card.locator('.bk-note.ok')).toContainText('Backups are encrypted with your password, like your plan.');
  await card.getByRole('button', { name: 'Back up now' }).click();
  await expect(page.locator('#toast')).toContainText('Backed up to Google Drive.');
  const text = drive.files['money-timeline-plan.json'].text;
  expect(JSON.parse(text).encrypted).toBe(true);
  expect(text).not.toContain('Salary');
  // restore it: the password opens it
  await card.getByRole('button', { name: 'Restore' }).click();
  await page.locator('#askYes').click();
  await expect(page.locator('#askTitle')).toContainText('is encrypted');
  await page.locator('#imp-pw').fill(PW);
  await page.locator('#askYes').click();
  await expect(page.locator('#askTitle')).toHaveText('Restore 2 items from Google Drive?');
  await page.locator('#askYes').click();
  await expect(page.locator('#toast')).toContainText('Plan restored');
});


// 0.37.0: receipts (purchases) go to Drive too: each one its own file, sent once, and back with a restored plan
const FILE_ID = 'rTEST000001';
const RECEIPT = { id: FILE_ID, at: '2026-12-01T10:00:00.000Z', name: 'laptop.pdf', type: 'application/pdf', size: 9, data: Buffer.from('%PDF-1.4\n').toString('base64') };
const PURCHASE = { id: 'p1', kind: 'once', dir: 'out', name: 'Laptop', amount: 900, month: ym(new Date()), purchase: { store: 'Computer shop', files: [FILE_ID] } };
const fileDb = (page, what, rec) => page.evaluate(([what, rec]) => new Promise((res, rej) => {
  const q = indexedDB.open('money-timeline-files', 1);
  q.onupgradeneeded = () => q.result.createObjectStore('files', { keyPath: 'id' });
  q.onsuccess = () => {
    const tx = q.result.transaction('files', what === 'get' ? 'readonly' : 'readwrite'), st = tx.objectStore('files');
    const r = what === 'put' ? st.put(rec) : what === 'clear' ? st.clear() : st.get(rec);
    tx.oncomplete = () => res(what === 'get' ? r.result || null : true); tx.onerror = () => rej(tx.error);
  };
}), [what, rec]);

test('receipts go to Drive once each, next to the plan, and come back with a restored plan @phone', async ({ page }) => {
  await usePhoneApp(page, { granted: true, conf: { email: EMAIL, freq: 'off', lastAt: new Date().toISOString(), lastSize: 900 } });
  const drive = await fakeDrive(page);
  await page.goto('/');
  await fileDb(page, 'put', RECEIPT);
  await openWithPlan(page, ITEMS.concat([PURCHASE]));
  await page.goto('/#settings');
  const card = page.locator('#driveCard');
  await card.getByRole('button', { name: 'Back up now' }).click();
  await expect(page.locator('#toast')).toContainText('Backed up to Google Drive.');
  // the receipt as the app keeps it, labelled as not encrypted, sent before the plan copies
  const f = drive.files['money-timeline-file-' + FILE_ID];
  expect(JSON.parse(f.text)).toEqual(RECEIPT);
  expect(f.props).toEqual({ enc: '0' });
  expect(drive.uploads[0]).toBe('money-timeline-file-' + FILE_ID);
  expect(JSON.parse(drive.files['money-timeline-plan.json'].text).items.find(i => i.id === 'p1').purchase.files).toEqual([FILE_ID]);
  await expect(page.locator('#gdLast .gd-files')).toHaveText(/^1 receipt, \d+ KB$/);
  // the next backup doesn't send it again
  drive.uploads.length = 0;
  await card.getByRole('button', { name: 'Back up now' }).click();
  await expect.poll(() => drive.uploads).toEqual(['money-timeline-plan.json']);
  await expect(card.getByRole('button', { name: 'Back up now' })).toBeEnabled();
  // the receipt is gone from this phone (as on a new phone): restoring the plan brings it back
  await fileDb(page, 'clear');
  await page.reload();
  await card.getByRole('button', { name: 'Restore' }).click();
  const dlg = page.locator('#askDlg');
  await dlg.getByRole('button', { name: 'Restore' }).click();
  await dlg.getByRole('button', { name: 'Replace my plan' }).click();
  await expect(page.locator('#toast')).toContainText('Your receipt is back too.');
  expect(await fileDb(page, 'get', FILE_ID)).toEqual(RECEIPT);
});

test('with a password the receipt in Drive is encrypted too, and sent again when the password is set later @phone', async ({ page }) => {
  const PW = 'vijf appels op de fiets';
  await usePhoneApp(page, { granted: true, conf: { email: EMAIL, freq: 'off', lastAt: new Date().toISOString(), lastSize: 900 } });
  const drive = await fakeDrive(page);
  await page.goto('/');
  await fileDb(page, 'put', RECEIPT);
  await openWithPlan(page, ITEMS.concat([PURCHASE]));
  await page.goto('/#settings');
  const card = page.locator('#driveCard');
  await card.getByRole('button', { name: 'Back up now' }).click();
  await expect(page.locator('#toast')).toContainText('Backed up to Google Drive.');
  expect(drive.files['money-timeline-file-' + FILE_ID].props).toEqual({ enc: '0' });
  // a password now: the receipt on the phone is encrypted, and the next backup replaces the copy in Drive
  await page.locator('#lk-new').fill(PW);
  await page.locator('#lk-rep').fill(PW);
  await page.locator('[data-action="lock-set"]').click();
  await page.locator('#rcOk').check();
  await page.locator('#askYes').click();
  await expect(card.locator('.bk-note.ok')).toBeVisible();
  await expect.poll(async () => (await fileDb(page, 'get', FILE_ID) || {}).encrypted).toBe(true);
  drive.uploads.length = 0;
  await card.getByRole('button', { name: 'Back up now' }).click();
  await expect.poll(() => drive.uploads).toContain('money-timeline-plan.json');
  expect(drive.uploads).toContain('money-timeline-file-' + FILE_ID);
  const f = drive.files['money-timeline-file-' + FILE_ID];
  expect(f.props).toEqual({ enc: '1' });
  expect(JSON.parse(f.text).encrypted).toBe(true);
  expect(f.text).not.toContain('laptop.pdf');
});
