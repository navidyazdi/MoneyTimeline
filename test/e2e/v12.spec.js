// 0.12: encryption, cloud backup, the new shell (sidebar, rail, bottom bar), the Add menu and the save status.
const { test, expect } = require('./fixtures');
const http = require('http');
const crypto = require('crypto');
const V = require('../../src/vault.js');

const pad = n => String(n).padStart(2, '0');
const ym = d => d.getFullYear() + '-' + pad(d.getMonth() + 1);
const thisMonth = () => ym(new Date());
const payload = (settings, items, extra) => Object.assign({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings, items, scenarios: [], actuals: { txns: [], rules: [] } }, extra || {});
async function usePlan(page, request, settings, items, extra) {
  const r = await request.put('/api/plan', { data: payload(settings, items, extra) });
  expect(r.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.locator('#sync')).toContainText('Saved');
}
// the page as a single file would run it: no server behind it, the plan inside the page
async function useFile(page, data) {
  await page.route(url => url.pathname === '/', async route => {
    const r = await route.fetch();
    let html = (await r.text()).replace(/<script id="mt-host">[\s\S]*?<\/script>\s*/, '');
    if (data) html = html.replace(/\s*$/, '\n') + '<script type="application/json" id="mt-data">' + JSON.stringify(data).replace(/</g, '\\u003c') + '</script>\n';
    await route.fulfill({ response: r, body: html });
  });
  await page.goto('/');
}
const setPrefs = (page, p) => page.addInitScript(v => { localStorage.setItem('money-timeline-prefs', JSON.stringify(v)); localStorage.setItem('money-timeline-fullscreen-tip', String(Date.now() + 864e5)); }, p);
const ST = () => ({ startMonth: thisMonth(), horizon: 12, openingCurrent: 2000 });
const ITEMS = [
  { id: 'a', kind: 'income', name: 'Salary', amount: 3000, day: 24 },
  { id: 'r', kind: 'expense', name: 'Rent', amount: 1200, category: 'Housing', day: 1 },
];
const PW = 'vijf appels op de fiets';
async function encrypt(page, keepOld) {
  await page.locator('#settingsBtn').click();
  await page.locator('#lk-new').fill(PW);
  await page.locator('#lk-rep').fill(PW);
  await page.locator('[data-action="lock-set"]').click();
  const code = await page.locator('#rcCode').textContent();
  await page.locator('#rcOk').check();
  await page.locator('#askYes').click();
  if (keepOld !== undefined) { await expect(page.locator('#askTitle')).toHaveText('Remove the unencrypted copies?'); await page.locator(keepOld ? '#askNo' : '#askYes').click(); }
  return code;
}
test.beforeEach(async ({ page }) => { await setPrefs(page, { tourOffered: true }); });

test('page file: encrypted while the file isn’t connected, the page says so; after a reload the password opens the changes kept in this browser', async ({ page }) => {
  await useFile(page, payload(ST(), ITEMS));
  await expect(page.locator('#sync')).toHaveAttribute('data-state', 'idle');
  await encrypt(page);
  // bug found 2026-11-01: a second question right after the first closed itself (the first one's close event answered it)
  await expect(page.locator('#askBody')).toContainText('Your file isn’t connected yet');
  await page.locator('#askYes').click();
  const draft = await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('money-timeline-draft')).map(k => localStorage.getItem(k)).join(''));
  expect(draft).toContain('"encrypted":true');
  expect(draft).not.toContain('Salary');
  // bug found 2026-11-01: after a reload the encrypted changes were dropped without a word
  await page.reload();
  await expect(page.locator('#lockTitle')).toHaveText('Your plan is encrypted');
  await page.locator('#unlockPw').fill(PW);
  await page.keyboard.press('Enter');
  await expect(page.locator('.app')).toBeVisible();
  await page.locator('#settingsBtn').click();
  await expect(page.locator('#lockCard .vault-badge')).toHaveText('Encrypted');
});

test('page file: an encrypted plan opens with the recovery code, which asks for a new password straight away', async ({ page }) => {
  const v = await V.create(PW);
  const env = await V.seal(v.key, v.slots, payload(ST(), ITEMS), { fileId: 'f-e2e', savedAt: new Date().toISOString() });
  await useFile(page, env);
  await expect(page.locator('#lockScreen')).toBeVisible();
  await expect(page.locator('#loadingCard')).toBeHidden();   // nothing of the plan shows before the password
  await page.locator('#unlockPw').fill(v.recovery.toLowerCase());
  await page.keyboard.press('Enter');
  await expect(page.locator('#askTitle')).toHaveText('Choose a new password');
  await page.locator('#rc-new').fill('drie peren in de mand');
  await page.locator('#rc-rep').fill('drie peren in de mand');
  await page.locator('#askYes').click();
  await expect(page.locator('#toast')).toContainText('New password saved');
  await page.locator('#lockBtn').click();
  await page.locator('#unlockPw').fill('drie peren in de mand');
  await page.keyboard.press('Enter');
  await expect(page.locator('#lockScreen')).toBeHidden();
  await expect(page.locator('#monthCard')).toContainText('Salary');
});

test('the lock of 0.8 to 0.11 still opens, and offers to encrypt the plan', async ({ page, request }) => {
  const salt = crypto.randomBytes(16).toString('hex'), iter = 1000;
  const hash = crypto.pbkdf2Sync('tulip42', Buffer.from(salt, 'hex'), iter, 32, 'sha256').toString('hex');
  await page.addInitScript(c => localStorage.setItem('money-timeline-lock', c), JSON.stringify({ salt, iter, hash }));
  await page.request.put('/api/plan', { data: payload(ST(), ITEMS) });
  await page.goto('/');
  await expect(page.locator('#lockScreen')).toBeVisible();
  await page.locator('#unlockPw').fill('tulip42');
  await expect(page.locator('#lockScreen')).toBeHidden();
  await expect(page.locator('#encryptBanner')).toContainText('isn’t encrypted');
  await page.locator('#encryptBanner [data-action="go-encrypt"]').click();
  await expect(page.locator('#view-settings')).toBeVisible();
  await expect(page.locator('#lk-new')).toBeFocused();
});

test('an encrypted backup file asks for its password before it can be restored', async ({ page, request }) => {
  await usePlan(page, request, ST(), ITEMS);
  const v = await V.create(PW);
  const env = await V.seal(v.key, v.slots, payload(ST(), ITEMS.concat([{ id: 'b', kind: 'once', dir: 'in', name: 'Bonus', amount: 500, month: thisMonth() }])));
  await page.locator('#tab-plan').click();
  await page.locator('#importFile').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(env)) });
  await expect(page.locator('#askTitle')).toContainText('is encrypted');
  await page.locator('#imp-pw').fill('wrong password');
  await page.locator('#askYes').click();
  await expect(page.locator('#askBody')).toContainText('isn’t the password of this backup');
  await page.locator('#imp-pw').fill(PW);
  await page.locator('#askYes').click();
  await expect(page.locator('#askTitle')).toHaveText('Restore 3 items from “backup.json”?');
  await page.locator('#askYes').click();
  await expect(page.locator('#toast')).toContainText('Plan restored');
});

test('page file: back up to a personal cloud (WebDAV) a short while after the last change; closing the page with a backup waiting asks first', async ({ page }) => {
  const puts = [];
  await page.route(/\/dav\//, async route => {
    const req = route.request(), m = req.method();
    if (m === 'PUT') { puts.push({ name: decodeURIComponent(req.url().split('/').pop()), body: req.postData(), at: Date.now() }); return route.fulfill({ status: 201, body: '' }); }
    if (m === 'PROPFIND') return route.fulfill({ status: 207, contentType: 'application/xml', body: '<?xml version="1.0"?><d:multistatus xmlns:d="DAV:"/>' });
    if (m === 'GET') { const f = puts.filter(p => p.name === 'money-timeline-plan.json').pop(); return f ? route.fulfill({ status: 200, body: f.body }) : route.fulfill({ status: 404, body: '' }); }
    return route.fulfill({ status: 201, body: '' });
  });
  await useFile(page, payload(ST(), ITEMS));
  await page.locator('#settingsBtn').click();
  await expect(page.locator('#backupBody .bk-note')).toContainText('aren’t encrypted');
  await page.locator('#bk-delay').selectOption('5');
  await page.locator('.bk-kind[data-kind="webdav"]').click();
  await page.locator('#bkf-url').fill(new URL('/dav/MoneyTimeline/', page.url()).href);
  await page.locator('#bkf-username').fill('navid');
  await page.locator('#bkf-password').fill('app-password');
  await page.locator('#askYes').click();
  await expect(page.locator('#backupBody .bk-item')).toContainText('Backed up');
  // the latest plan, one copy for the weekday and one for the month
  const names = puts.map(p => p.name);
  expect(names.some(n => /^money-timeline-daily-[a-z]+day\.json$/.test(n))).toBe(true);
  expect(names.some(n => /^money-timeline-monthly-[a-z]+\.json$/.test(n))).toBe(true);
  expect(puts.map(p => p.name)).toContain('money-timeline-plan.json');
  expect(puts).toHaveLength(3);
  expect(JSON.parse(puts[0].body).items).toHaveLength(2);
  // three quick changes: one backup, after the pause
  puts.length = 0;
  await page.locator('#tab-plan').click();
  for (const n of [3100, 3200, 3300]) {
    await page.locator('#itemsTable [data-action="edit"]').first().click();
    await page.locator('#f-amount').fill(String(n));
    await page.locator('#dlgSave').click();
  }
  await page.waitForTimeout(1500);
  expect(puts).toHaveLength(0);   // still waiting for a pause
  // 0.16.2: later the same day only the latest copy; the day's and the month's stay the first of the day
  await expect.poll(() => puts.length, { timeout: 12000 }).toBe(1);
  expect(puts[0].name).toBe('money-timeline-plan.json');
  expect(JSON.parse(puts.find(p => p.name === 'money-timeline-plan.json').body).items.find(i => i.id === 'a').amount).toBe(3300);
  // a change and closing at once: the page asks first
  await page.locator('#itemsTable [data-action="edit"]').first().click();
  await page.locator('#f-amount').fill('3400');
  await page.locator('#dlgSave').click();
  let asked = '';
  page.on('dialog', d => { asked = d.type(); d.dismiss(); });
  await page.close({ runBeforeUnload: true });
  await expect.poll(() => asked).toBe('beforeunload');
});

test('Docker app: back up to a personal cloud through the server, test it and restore from it', async ({ page, request }) => {
  const files = {};
  const dav = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      const name = decodeURIComponent(req.url.split('/').pop());
      if (req.method === 'PROPFIND') { res.writeHead(207, { 'content-type': 'application/xml' }); return res.end('<?xml version="1.0"?><d:multistatus xmlns:d="DAV:"/>'); }
      if (req.method === 'PUT') { files[name] = body; res.writeHead(201); return res.end(); }
      if (req.method === 'GET') { if (files[name]) { res.writeHead(200); return res.end(files[name]); } res.writeHead(404); return res.end(); }
      res.writeHead(201); res.end();
    });
  });
  await new Promise(r => dav.listen(0, '127.0.0.1', r));
  try {
    await usePlan(page, request, ST(), ITEMS);
    await page.locator('#settingsBtn').click();
    await page.locator('.bk-kind[data-kind="webdav"]').click();
    await page.locator('#bkf-label').fill('My NAS');
    await page.locator('#bkf-url').fill(`http://127.0.0.1:${dav.address().port}/dav/`);
    await page.locator('#bkf-username').fill('navid');
    await page.locator('#bkf-password').fill('p4ss-xyz-9');
    await page.locator('#askYes').click();
    await expect(page.locator('#backupBody .bk-item', { hasText: 'My NAS' })).toBeVisible();
    await expect.poll(() => Object.keys(files).length, { timeout: 10000 }).toBe(3);
    // the password never comes back to the page
    expect(JSON.stringify(await (await request.get('/api/sync')).json())).not.toContain('p4ss-xyz-9');
    await page.locator('#backupBody .bk-item', { hasText: 'My NAS' }).locator('[data-action="bk-test"]').click();
    await expect(page.locator('#toast')).toContainText('It works');
    await page.locator('#backupBody .bk-item', { hasText: 'My NAS' }).locator('[data-action="bk-restore"]').click();
    // 0.16.2: first which copy (the latest, a day's or a month's)
    await expect(page.locator('#askTitle')).toHaveText('Which copy?');
    await expect(page.locator('#bkCopy option')).toHaveCount(20);
    await page.locator('#askYes').click();
    await expect(page.locator('#askTitle')).toContainText('Restore 2 items');
    await page.locator('#askNo').click();
    // the status says where the backups go
    await page.locator('#sync').hover();
    await expect(page.locator('#statusTip')).toContainText('My NAS');
  } finally {
    // leave the server as it was: a destination left behind changes what later tests see (after encrypting, a note about older cloud copies)
    const s = await (await request.get('/api/sync')).json();
    for (const t of s.targets.filter(x => !x.readOnly)) await request.delete('/api/sync/targets/' + encodeURIComponent(t.id));
    dav.close();
  }
});

test('the shell: an icon rail on a tablet, a bottom bar with More on a phone; Add opens the right window; windows are sheets on a phone', async ({ browser, request, baseURL }) => {
  const base = baseURL;   // this worker's server, where usePlan puts the plan
  const tablet = await browser.newContext({ viewport: { width: 900, height: 1100 }, baseURL: base });
  let page = await tablet.newPage();
  await setPrefs(page, { tourOffered: true });
  await usePlan(page, request, ST(), ITEMS);
  const side = await page.locator('.side').boundingBox();
  expect(side.width).toBeLessThan(100);
  await expect(page.locator('.brand-name')).toBeHidden();
  const t = await page.locator('#tab-months').boundingBox(), ico = await page.locator('#tab-months .ico').boundingBox(), lbl = await page.locator('#tab-months .tab-l').boundingBox();
  expect(lbl.y).toBeGreaterThan(ico.y + ico.height - 1);   // the label under the icon
  expect(t.height).toBeGreaterThan(50);
  await tablet.close();

  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, baseURL: base });
  page = await phone.newPage();
  await setPrefs(page, { tourOffered: true });
  await usePlan(page, request, ST(), ITEMS);
  const bar = await page.locator('.side').boundingBox();
  expect(bar.y + bar.height).toBeGreaterThan(840);   // at the bottom
  await expect(page.locator('#tab-actuals')).toBeHidden();
  await expect(page.locator('#tab-months .tab-s')).toHaveText('Months');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.locator('#tabMore').click();
  await page.locator('.menu [data-tab="actuals"]').click();
  await expect(page.locator('#pageTitle')).toHaveText('Bank');
  await expect(page.locator('#tabMore')).toHaveClass(/on/);
  await page.locator('#fabAdd').click();   // 0.27: on a phone Add is the round button above the bottom bar
  await page.locator('.menu [data-action="add-item"][data-id="expense"]').click();
  await expect(page.locator('#dlgTitle')).toHaveText('Add regular cost');
  await page.waitForTimeout(400);
  const d = await page.locator('#dlg').boundingBox();
  expect(Math.abs(d.y + d.height - 844)).toBeLessThan(2);   // a sheet from the bottom
  expect(d.width).toBeGreaterThan(385);
  await phone.close();
});

test('Add menu on a computer: one-time income opens with money in already chosen; the keyboard moves through it', async ({ page, request }) => {
  await usePlan(page, request, ST(), ITEMS);
  await page.locator('#addAnyBtn').click();
  await expect(page.locator('.menu .menu-item').first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('.menu .menu-item').nth(1)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#dlgTitle')).toHaveText('Add one-time item');
  await page.locator('#dlgCancel').click();
  await page.locator('#addAnyBtn').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.menu')).toHaveCount(0);
  await expect(page.locator('#addAnyBtn')).toBeFocused();
});

test('the source file on its own says it can’t run, instead of "Loading" forever', async ({ page }) => {
  // without its engine (as src/app.html opened by itself): bug found 2026-11-01
  await page.addInitScript(() => Object.defineProperty(window, 'MTEngine', { configurable: false, get: () => undefined, set: () => {} }));
  await page.goto('/');
  await expect(page.locator('#loadingCard')).toContainText('This file can’t run on its own');
  await expect(page.locator('#loadingCard')).toContainText('dist/money-timeline.html');
});

test('a weak password is allowed after a red warning, and a red banner stays until it is changed', async ({ page, request }) => {
  await usePlan(page, request, ST(), ITEMS);
  await page.locator('#settingsBtn').click();
  await page.locator('#lk-new').fill('1234');
  // right under the field, in red, while typing
  const hint = page.locator('#lockCard .pw-meter-text');
  await expect(hint).toHaveClass(/weak/);
  await expect(hint).toContainText('Weak password: under 8 characters');
  expect(await hint.evaluate(e => getComputedStyle(e).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
  await page.locator('#lk-rep').fill('1234');
  await page.locator('[data-action="lock-set"]').click();
  // a red window: the button only works once the risk is ticked
  await expect(page.locator('#askTitle')).toHaveText('This password is weak');
  await expect(page.locator('#askBody .weak-box')).toBeVisible();
  await expect(page.locator('#askYes')).toHaveClass(/danger/);
  await expect(page.locator('#askYes')).toBeDisabled();
  await page.locator('#weakOk').check();
  await page.locator('#askYes').click();
  await page.locator('#rcOk').check();
  await page.locator('#askYes').click();
  await expect(page.locator('#askTitle')).toHaveText('Remove the unencrypted copies?');
  await page.locator('#askNo').click();   // keep the older versions on the server
  await expect(page.locator('#askDlg')).toBeHidden();
  await expect.poll(async () => (await (await request.get('/api/plan')).json()).encrypted, { timeout: 10000 }).toBe(true);
  // a red banner on every page, the Settings card and the save status say it too
  const banner = page.locator('#weakBanner');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText('Your password is weak');
  await expect(page.locator('#lockCard .vault-badge.weak')).toHaveText('Weak password');
  await page.locator('#tab-overview').click();
  await expect(banner).toBeVisible();
  await expect(banner).toHaveClass(/danger/);
  await expect(banner).toHaveAttribute('role', 'alert');
  expect(await banner.evaluate(e => getComputedStyle(e).boxShadow)).toContain('inset');   // the red bar on its left
  await page.locator('#sync').hover();
  await expect(page.locator('#statusTip')).toContainText('the password is weak');
  // after a reload the password typed to open it is weak again: the banner is back (nothing about it is stored)
  await page.reload();
  await page.locator('#unlockPw').fill('1234');
  await page.keyboard.press('Enter');
  await expect(page.locator('#weakBanner')).toBeVisible();
  // a strong password: the banner goes
  await page.locator('#weakBanner [data-action="go-password"]').click();
  await expect(page.locator('#lk-cur')).toBeFocused();
  await page.locator('#lk-cur').fill('1234');
  await page.locator('#lk-new').fill(PW);
  await page.locator('#lk-rep').fill(PW);
  await page.locator('[data-action="lock-change"]').click();
  await expect(page.locator('#toast')).toContainText('Password changed. Your recovery code still works.');
  await expect(page.locator('#weakBanner')).toHaveCount(0);
});

test('0.12.2: search results fade in one after another on every letter, as in 0.11', async ({ page, request }) => {
  // bug found 2026-11-03: 0.12.1 kept rows that were already on screen still, which lost the soft animation of 0.11
  await setPrefs(page, { tourOffered: true });
  await usePlan(page, request, ST(), ITEMS);
  await page.keyboard.press('Control+k');
  const res = page.locator('#searchResults');
  const anims = () => res.evaluate(e => e.getAnimations({ subtree: true }).map(a => ({ k: a.effect.target.dataset.k || '', el: a.effect.target.className, d: a.effect.getTiming().duration, delay: a.effect.getTiming().delay })));
  await page.locator('#searchInput').pressSequentially('re');
  // the results fade in one after another, short and soft
  const first = await anims();
  expect(first.filter(a => a.el === 'sr-opt').length).toBeGreaterThan(0);
  expect(first.every(a => a.d <= 260 && a.delay <= 13 * 22)).toBe(true);
  expect(new Set(first.filter(a => a.el === 'sr-opt').map(a => a.delay)).size).toBeGreaterThan(1);
  await page.waitForTimeout(600);
  // one more letter: the rows that stay fade in again too, one after another
  const before = await res.evaluate(e => [...e.querySelectorAll('.sr-opt')].map(b => b.dataset.k));
  await page.keyboard.type('n');
  const kept = await res.evaluate((e, before) => [...e.querySelectorAll('.sr-opt')].map(b => b.dataset.k).filter(k => before.includes(k)), before);
  expect(kept.length).toBeGreaterThan(0);
  const again = (await anims()).filter(a => a.el === 'sr-opt');
  expect(again.filter(a => kept.includes(a.k)).length).toBeGreaterThan(0);
  expect(new Set(again.map(a => a.delay)).size).toBeGreaterThan(1);
  await page.keyboard.press('Escape');
});

test('0.12.1: with reduced motion the search results just appear', async ({ page, request }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await setPrefs(page, { tourOffered: true });
  await usePlan(page, request, ST(), ITEMS);
  await page.keyboard.press('Control+k');
  await page.locator('#searchInput').fill('rent');
  await expect(page.locator('#searchResults .sr-opt').first()).toBeVisible();
  expect(await page.locator('#searchResults').evaluate(e => e.getAnimations({ subtree: true }).length)).toBe(0);
});

test('0.12.1: a change made while a save is running is saved too, and the status ends on Saved', async ({ page, request }) => {
  // bug found 2026-11-02: the second change was never saved and the status stayed on "Saving…"
  await setPrefs(page, { tourOffered: true });
  await usePlan(page, request, ST(), ITEMS);
  // a slow server, like the online page's storage
  await page.route('**/api/plan', async route => { if (route.request().method() === 'PUT') await new Promise(r => setTimeout(r, 1200)); await route.continue(); });
  await page.locator('#tab-plan').click();
  await page.locator('#kindTabs [data-kind="income"]').click();
  const put = page.waitForRequest(r => r.url().endsWith('/api/plan') && r.method() === 'PUT');
  await page.locator('input[data-action="toggle"][data-id="a"]').uncheck();
  await put;
  // the first save is still on its way: change something else
  await page.locator('#kindTabs [data-kind="expense"]').click();
  await page.locator('input[data-action="toggle"][data-id="r"]').uncheck();
  await expect(page.locator('#sync')).toContainText('Saved', { timeout: 8000 });
  const plan = await (await request.get('/api/plan')).json();
  expect(plan.items.find(i => i.id === 'a').active).toBe(false);
  expect(plan.items.find(i => i.id === 'r').active).toBe(false);
});

test('0.12.2: page file not connected: after a change the status says Not saved, without a spinner', async ({ page }) => {
  // bug found 2026-11-03: the spinner kept turning while nothing was saving (the file wasn't connected)
  await useFile(page, payload(ST(), ITEMS));
  await page.locator('#tab-plan').click();
  await page.locator('#kindTabs [data-kind="income"]').click();
  await page.locator('input[data-action="toggle"][data-id="a"]').uncheck();
  await page.waitForTimeout(1000);
  await expect(page.locator('#sync')).toHaveAttribute('data-state', 'idle');
  await expect(page.locator('#sync')).toContainText('Not saved');
  await expect(page.locator('#sync .spin')).toHaveCount(0);
});

test('0.12.2: a save that never answers ends as Not saved, and is tried again', async ({ page, request }) => {
  // bug found 2026-11-03: a save without an answer left the spinner turning forever
  await page.clock.install();
  await usePlan(page, request, ST(), ITEMS);
  let hang = true;
  await page.route('**/api/plan', async route => { if (route.request().method() === 'PUT' && hang) return; await route.continue(); });
  await page.locator('#tab-plan').click();
  await page.locator('#kindTabs [data-kind="income"]').click();
  await page.locator('input[data-action="toggle"][data-id="a"]').uncheck();
  await page.clock.runFor(1000);
  await expect(page.locator('#sync')).toHaveAttribute('data-state', 'busy');
  await page.clock.runFor(21000);
  await expect(page.locator('#sync')).toHaveAttribute('data-state', 'err');
  await expect(page.locator('#sync')).toContainText('Not saved');
  // the server answers again: the retry 30 seconds later saves the change
  hang = false;
  await page.clock.runFor(31000);
  await expect(page.locator('#sync')).toContainText('Saved');
  const plan = await (await request.get('/api/plan')).json();
  expect(plan.items.find(i => i.id === 'a').active).toBe(false);
});

test('0.12.2: month details of a plan that starts on the 2nd show the whole bill, with what is still to come', async ({ page, request }) => {
  // bug found 2026-11-03: a 20 water bill showed as 19 in the first month
  await usePlan(page, request, { startMonth: thisMonth(), startDay: 2, horizon: 12, openingCurrent: 2000 }, [{ id: 'w', kind: 'expense', name: 'Water', amount: 20, category: 'Utilities' }]);
  const card = page.locator('#monthCard');
  await card.locator('.mc-group details summary').click();
  const row = card.locator('.mc-row', { hasText: 'Water' });
  await expect(row.locator('.amt')).toHaveText('−€20');
  await expect(row).toContainText('still to come from 2');
  await expect(card.locator('.mc-foot')).toContainText('Each item shows its whole amount');
});

test('0.12.2: the check-in shows how far your real balances are from the plan while you type', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), startDay: 1, horizon: 12, openingCurrent: 1800, openingSavings: 4000 }, []);
  await page.locator('#tab-plan').click();
  await page.locator('#view-plan [data-action="checkin"]').click();
  const total = page.locator('#ckTotal');
  await expect(total).toContainText('matches the plan');
  await page.locator('#ck-cur').fill('1765');
  await expect(page.locator('label[for="ck-cur"] small')).toContainText('€35 less than the plan expected');
  await expect(total).toContainText('€35 less than the plan expected');
  await expect(total).toContainText('maybe a cost that isn’t in your plan yet');
  await page.locator('#ck-sav').fill('4050');
  await expect(total).toContainText('€15 more than the plan expected');
  await page.locator('#ckCancel').click();
});

test('0.12.2: page file: no separate save icon; the save status offers Save into this file', async ({ page }) => {
  await useFile(page, payload(ST(), ITEMS));
  await expect(page.locator('#sync')).toHaveAttribute('data-state', 'idle');
  await expect(page.locator('#fileBtn')).toHaveCount(0);
  await page.locator('#sync').click();
  await expect(page.locator('[data-action="file-connect"]').first()).toBeVisible();
  await expect(page.locator('[data-action="file-connect"]').first()).toHaveText('Save into this file');
});

test('0.12.3: new items: not spread over the month, and a weekend moves to the next working day; saved items keep theirs', async ({ page, request }) => {
  await usePlan(page, request, ST(), [{ id: 'g', kind: 'expense', name: 'Groceries', amount: 400 }, { id: 'k', kind: 'expense', name: 'Gym', amount: 30, day: 5, spread: false }]);
  await page.locator('#tab-plan').click();
  await page.locator('[data-action="kind"][data-kind="expense"]').click();
  await page.locator('#addBtn').click();
  await expect(page.locator('#f-spread')).not.toBeChecked();
  await expect(page.locator('#f-weekend')).toHaveValue('after');
  await page.locator('#f-name').fill('Phone');
  await page.locator('#f-amount').fill('25');
  // type the day like a person would (with typing on, the text box next to the picker is what is saved)
  const typed = page.locator('label[for="f-day"] .pick-type');
  if (await typed.count()) { await typed.fill('6'); await typed.press('Tab'); }
  else await page.locator('#f-day').evaluate(el => { el.value = '6'; el.dispatchEvent(new Event('change', { bubbles: true })); });
  await expect(page.locator('#f-weekend')).toBeVisible();
  await expect(page.locator('#f-weekend')).toHaveValue('after');
  await page.locator('#dlgForm button[type="submit"]').click();
  await expect.poll(async () => (await (await request.get('/api/plan')).json()).items.find(i => i.name === 'Phone'), { timeout: 10000 }).toMatchObject({ spread: false, weekend: 'after', day: 6 });
  // a saved item without the weekend rule keeps "Keep the day"; groceries saved before keep being spread
  await page.locator('#itemsTable tr', { hasText: 'Gym' }).locator('[data-action="edit"]').click();
  await expect(page.locator('#f-weekend')).toHaveValue('');
  await page.locator('#dlgCancel').click();
  await page.locator('#itemsTable tr', { hasText: 'Groceries' }).locator('[data-action="edit"]').click();
  await expect(page.locator('#f-spread')).toBeChecked();
});

test('0.12.3: money going out without a day can count at the end of the month', async ({ page, request }) => {
  // bug found 2026-11-03: with bills that go out around payday, early in the month the plan showed every bill already paid
  await usePlan(page, request, { startMonth: thisMonth(), startDay: 1, horizon: 12, openingCurrent: 1500 }, [
    { id: 's', kind: 'income', name: 'Salary', amount: 3000 },
    { id: 'r', kind: 'expense', name: 'Rent', amount: 1200, spread: false },
  ]);
  await page.locator('#tab-plan').click();
  await expect(page.locator('#s-nodayout')).toHaveValue('first');
  await page.locator('#s-nodayout').selectOption('last');
  await expect.poll(async () => (await (await request.get('/api/plan')).json()).settings.noDayOut, { timeout: 10000 }).toBe('last');
  // the day view: rent is on the last day now, like the salary
  await page.locator('#tab-overview').click();
  await page.locator('#monthCard input[name="mcView"][value="day"]').check({ force: true });
  const days = page.locator('#monthCard .mc-days');
  await expect(days).toContainText('Other items without a date count on the last day');
  await expect(days.locator('.lowest')).toContainText('€1,500');
  await page.reload();
  await page.locator('#tab-plan').click();
  await expect(page.locator('#s-nodayout')).toHaveValue('last');
});

test('0.12.4: search finds the Starting point fields on Income & costs, and the new choice fits its box', async ({ page, request }) => {
  // bug found 2026-11-03: search only knew the fields on the Settings page, so "starting point" found nothing
  await usePlan(page, request, ST(), ITEMS);
  await page.keyboard.press('Control+k');
  await page.locator('#searchInput').fill('money going out');
  const hit = page.locator('#searchResults .sr-opt', { hasText: 'Money going out without a day' });
  await expect(hit).toBeVisible();
  await expect(hit).toContainText('Income & costs, Starting point');
  await hit.click();
  await expect(page.locator('#view-plan')).toBeVisible();
  await expect(page.locator('#s-nodayout + .sel2-trigger')).toBeInViewport();
  await page.keyboard.press('Control+k');
  await page.locator('#searchInput').fill('starting point');
  await expect(page.locator('#searchResults .sr-opt', { hasText: 'Starting point' }).first()).toBeVisible();
  await page.keyboard.press('Escape');
  // the chosen option is shown in full, not cut off
  const fits = await page.locator('#s-nodayout').evaluate(el => { el.value = 'last'; return el.scrollWidth <= el.clientWidth; });
  expect(fits).toBe(true);
});

test('0.12.4: a page as downloaded (no plan in it yet) can be connected, and the first save puts the plan into it', async ({ page, request }) => {
  // bug found 2026-11-03: "Save into this file" refused the downloaded release as "not a Money Timeline page"
  const served = (await (await request.get('/')).text()).replace(/<script id="mt-host">[\s\S]*?<\/script>\s*/, '');
  expect(served).not.toContain('<script type="application/json" id="mt-data">');
  // the browser's file picker, with that page as the file on disk
  await page.addInitScript(text => {
    window.__file = text;
    const handle = {
      kind: 'file', name: 'money-timeline.html',
      getFile: async () => ({ text: async () => window.__file }),
      createWritable: async () => { let out = ''; return { write: async t => { out = t; }, close: async () => { window.__file = out; } }; },
      queryPermission: async () => 'granted', requestPermission: async () => 'granted',
    };
    window.showOpenFilePicker = async () => [handle];
  }, served);
  await useFile(page);
  await page.locator('#sync').click();
  await page.locator('[data-action="file-connect"]').first().click();
  await page.locator('#askYes').click();
  await expect(page.locator('#toast')).toContainText('Saving into money-timeline.html');
  await expect(page.locator('#sync')).toContainText('Saved');
  const file = await page.evaluate(() => window.__file);
  expect(file).toContain('<script type="application/json" id="mt-data">');
  expect(file.startsWith(served.replace(/\s*$/, ''))).toBe(true);   // the app itself is left as it was
  // a later save replaces the block instead of adding a second one
  await page.locator('#tab-plan').click();
  await page.locator('#s-nodayout').selectOption('last');
  await expect.poll(() => page.evaluate(() => window.__file.includes('"noDayOut":"last"')), { timeout: 10000 }).toBe(true);
  expect((await page.evaluate(() => window.__file)).split('<script type="application/json" id="mt-data">').length).toBe(2);
});
