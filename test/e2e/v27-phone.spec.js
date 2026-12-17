// 0.27.0 (asked 2026-11-29): a proper phone design for the Android app and the iPhone web app. One top bar with a
// round menu button, a round Add button, Month by month as one month at a time (List, or the full Table),
// Income & costs as rows you tap, and the phone app's storage that keeps the plan on the phone.
const fs = require('fs');
const path = require('path');
const { test, expect } = require('./fixtures');

const ym = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
const thisMonth = () => ym(new Date());
const payload = (settings, items) => ({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings, items, scenarios: [], actuals: { txns: [], rules: [] } });
const ST = () => ({ startMonth: thisMonth(), horizon: 24, openingCurrent: 1500, openingSavings: 4000 });
const ITEMS = [
  { id: 's', kind: 'income', name: 'Salary', amount: 3000, day: 25 },
  { id: 'r', kind: 'expense', name: 'Rent', amount: 1200, category: 'Housing', day: 1 },
  { id: 'g', kind: 'expense', name: 'Groceries', amount: 450, category: 'Food' },
];
async function usePlan(page, request, items) {
  const r = await request.put('/api/plan', { data: payload(ST(), items || ITEMS) });
  expect(r.ok()).toBeTruthy();
  await page.addInitScript(() => localStorage.setItem('money-timeline-fullscreen-tip', String(Date.now() + 864e5)));
  await page.goto('/');
  await expect(page.locator('#sync')).toContainText('Saved');
}

test('on a phone: one top bar with a round menu button, and a round Add button @phone', async ({ page, request }) => {
  await usePlan(page, request);
  // the buttons that were in the top bar are in the menu now
  await expect(page.locator('#meBtn')).toBeVisible();
  for (const id of ['#noteBtn', '#sync', '#hideBtn']) await expect(page.locator(id)).toBeHidden();
  await page.locator('#meBtn').click();
  const menu = page.locator('.menu');
  await expect(menu).toBeVisible();
  await expect(menu).toContainText('saved');
  await expect(menu).toContainText('Quick notes');
  await expect(menu).toContainText('Hide amounts');
  await expect(menu).toContainText('Download as spreadsheet');
  await expect(menu.locator('.menu-sec')).toHaveText('Pages');
  // the menu stays on the screen
  const box = await menu.boundingBox(), vp = page.viewportSize();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(vp.width);
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  // Add: the round button above the bottom bar opens the Add menu
  const fab = page.locator('#fabAdd');
  await expect(fab).toBeVisible();
  const fb = await fab.boundingBox(), bar = await page.locator('.side').boundingBox();
  expect(fb.y + fb.height).toBeLessThanOrEqual(bar.y);
  await fab.click();
  await expect(page.locator('.menu')).toBeVisible();
  await expect(fab).toHaveAttribute('aria-expanded', 'true');
  // not on Settings
  await page.keyboard.press('Escape');
  await page.goto('/#settings');
  await expect(fab).toBeHidden();
});

test('on a phone Month by month shows one month as a list; Table shows the full table and is remembered @phone', async ({ page, request }) => {
  await usePlan(page, request);
  await page.goto('/#months');
  const list = page.locator('#monthList');
  await expect(list).toBeVisible();
  await expect(page.locator('#ledgerWrap')).toBeHidden();
  await expect(list.locator('.ml-mo')).toHaveCount(24);
  await expect(list.locator('.ml-mo.on')).toHaveCount(1);
  await expect(list.locator('.ml-tile').first()).toContainText('Total balance');
  await expect(list.locator('.ml-accts')).toContainText('Savings');
  // a group opens to show its items; tapping an item opens it
  const costs = list.locator('.ml-gh', { hasText: /cost/i }).first();
  await costs.click();
  await expect(list.locator('.ml-row', { hasText: 'Rent' })).toBeVisible();
  await list.locator('.ml-row', { hasText: 'Rent' }).locator('.nm').click();
  await expect(page.locator('#dlg')).toBeVisible();
  await expect(page.locator('#f-name')).toHaveValue('Rent');
  await page.keyboard.press('Escape');
  await expect(page.locator('#dlg')).toBeHidden();
  // another month from the strip
  const third = list.locator('.ml-mo').nth(2);
  await third.click();
  await expect(list.locator('.ml-mo').nth(2)).toHaveClass(/\bon\b/);
  // Table: the full table, remembered after a reload
  await page.locator('.ml-switch [data-v="table"]').click();
  await expect(page.locator('#ledgerWrap')).toBeVisible();
  await expect(list).toBeHidden();
  await page.reload();
  await expect(page.locator('.ml-switch [data-v="table"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#ledgerWrap')).toBeVisible();
  // nothing sticks out sideways
  const sw = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(sw).toBeLessThanOrEqual(0);
});

test('on a phone Income & costs: the starting point folds into one line, items are rows you tap @phone', async ({ page, request }) => {
  await usePlan(page, request);
  await page.goto('/#plan');
  const fold = page.locator('#startFold');
  await expect(fold).toBeVisible();
  await expect(page.locator('#startSum')).toContainText('Current');
  await expect(page.locator('#startSum')).toContainText('1,500');
  await expect(page.locator('#s-current')).toBeHidden();
  await fold.click();
  await expect(fold).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#s-current')).toBeVisible();
  await fold.click();
  await expect(page.locator('#s-current')).toBeHidden();
  // rows: no table header, the name and the amount on one line
  await expect(page.locator('#itemsTable thead')).toBeHidden();
  const row = page.locator('#itemsTable tbody tr', { hasText: 'Salary' });
  const nm = await row.locator('td.nm').boundingBox(), amt = await row.locator('td.num').first().boundingBox();
  expect(Math.abs(nm.y - amt.y)).toBeLessThan(12);
  expect(amt.x).toBeGreaterThan(nm.x + nm.width / 2);
  // the In plan switch stays; one tap on the row opens the item
  await expect(row.locator('input.switch')).toBeVisible();
  await row.locator('td.nm').click({ position: { x: 60, y: 10 } });
  await expect(page.locator('#dlg')).toBeVisible();
  await expect(page.locator('#f-name')).toHaveValue('Salary');
  const sw = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(sw).toBeLessThanOrEqual(0);
});

test('on a computer none of the phone parts show', async ({ page, request }) => {
  await usePlan(page, request);
  await expect(page.locator('#meBtn')).toBeHidden();
  await expect(page.locator('#fabAdd')).toBeHidden();
  await expect(page.locator('#noteBtn')).toBeVisible();
  await page.goto('/#months');
  await expect(page.locator('.ml-switch')).toBeHidden();
  await expect(page.locator('#monthList')).toBeHidden();
  await expect(page.locator('#ledgerWrap')).toBeVisible();
  await page.goto('/#plan');
  await expect(page.locator('#startFold')).toBeHidden();
  await expect(page.locator('#s-current')).toBeVisible();
  await expect(page.locator('#itemsTable thead')).toBeVisible();
});

// the phone app (dist/pwa): the same page with src/hosts/phone-host.js instead of the server's adapter
const PHONE_HOST = fs.readFileSync(path.join(__dirname, '../../src/hosts/phone-host.js'), 'utf8');
async function usePhoneApp(page) {
  const sent = [];
  page.on('request', r => { if (r.url().includes('/api/')) sent.push(r.method() + ' ' + r.url()); });
  await page.route(url => url.pathname === '/', async route => {
    const r = await route.fetch();
    const body = (await r.text()).replace(/<script id="mt-host">[\s\S]*?<\/script>/, () => '<script id="mt-host">\n' + PHONE_HOST + '\n</script>');
    await route.fulfill({ response: r, body });
  });
  await page.addInitScript(() => localStorage.setItem('money-timeline-fullscreen-tip', String(Date.now() + 864e5)));
  return sent;
}
const readPhonePlan = page => page.evaluate(() => new Promise((res, rej) => {
  const q = indexedDB.open('money-timeline', 1);
  q.onupgradeneeded = () => q.result.createObjectStore('plan');
  q.onsuccess = () => { const t = q.result.transaction('plan').objectStore('plan').get('main'); t.onsuccess = () => res(t.result ? JSON.parse(t.result) : null); t.onerror = () => rej(t.error); };
  q.onerror = () => rej(q.error);
}));

test('the phone app keeps the plan on the phone: saved in its storage, back after a reload, never sent @phone', async ({ page }) => {
  const sent = await usePhoneApp(page);
  await page.goto('/');
  await expect(page.locator('#sync')).toHaveAttribute('data-state', /idle|ok/);
  expect(await readPhonePlan(page)).toBeNull();
  // put a plan in the phone's storage, as a save would
  await page.evaluate(p => new Promise((res, rej) => {
    const q = indexedDB.open('money-timeline', 1);
    q.onsuccess = () => { const tx = q.result.transaction('plan', 'readwrite'); tx.objectStore('plan').put(JSON.stringify(p), 'main'); tx.oncomplete = res; tx.onerror = () => rej(tx.error); };
  }), payload(ST(), ITEMS));
  await page.reload();
  await expect(page.locator('#sync')).toContainText('Saved in this phone');
  await page.goto('/#plan');
  await expect(page.locator('#itemsTable')).toContainText('Salary');
  // a change is saved there
  await page.locator('#itemsTable tbody tr', { hasText: 'Salary' }).locator('input.switch').click();
  await expect.poll(async () => { const p = await readPhonePlan(page); return p && p.items.find(i => i.id === 's').active; }).toBe(false);
  await page.reload();
  await expect(page.locator('#itemsTable tbody tr', { hasText: 'Salary' }).locator('input.switch')).not.toBeChecked();
  // About says where the plan is
  await page.goto('/#about');
  await expect(page.locator('#view-about')).toContainText('this phone');
  expect(sent).toEqual([]);
});

// 0.27.1 (asked 2026-11-30, for the app stores): the phone app loads nothing from other servers (the font is built in,
// no update check), and About says plainly what happens with your data and that the app is not financial advice.
test('the phone app asks no other server for anything, and About has the privacy points and the advice line @phone', async ({ page, baseURL }) => {
  await usePhoneApp(page);
  const outside = [];
  page.on('request', r => { const u = new URL(r.url()); if (!r.url().startsWith(baseURL) && u.protocol.startsWith('http')) outside.push(r.url()); });
  await page.goto('/');
  await expect(page.locator('#sync')).toHaveAttribute('data-state', /idle|ok/);
  // the font is the built-in one
  expect(await page.evaluate(async () => { await document.fonts.ready; return [...document.fonts].some(f => f.family.replace(/"/g, '') === 'Inter' && f.status === 'loaded'); })).toBe(true);
  await page.goto('/#settings');
  await expect(page.locator('#updateStatus')).toContainText('never asks GitHub');
  await expect(page.locator('#updateCard input').first()).toBeDisabled();
  await page.goto('/#about');
  const card = page.locator('#privacyCard');
  await expect(card).toContainText('Money Timeline collects no data');
  await expect(card).toContainText('end-to-end encrypted');
  await expect(card.getByRole('link', { name: 'Full privacy policy' })).toHaveAttribute('href', 'privacy.html');
  await expect(page.locator('#notAdvice')).toContainText('is financial, tax, legal or investment advice');
  await page.waitForTimeout(500);
  expect(outside).toEqual([]);
});

test('on a computer About has the privacy points and the advice line too, without the phone policy link', async ({ page, request }) => {
  await usePlan(page, request);
  await page.goto('/#about');
  await expect(page.locator('#privacyCard')).toContainText('collects no data');
  await expect(page.locator('#privacyCard a')).toHaveCount(0);
  await expect(page.locator('#notAdvice')).toBeVisible();
});

// 2026-12-11: About shows the newest versions only and links to every version on GitHub
test('About shows the newest versions and links to the full list on GitHub', async ({ page, request }) => {
  await usePlan(page, request);
  await page.goto('/#about');
  const dl = page.locator('#aboutCard .changelog');
  await page.locator('button[data-action="changelog-all"]').click();
  const n = await dl.locator('dt').count();
  expect(n).toBeGreaterThan(1);
  expect(n).toBeLessThanOrEqual(5);
  await expect(page.locator('#allVersions')).toHaveAttribute('href', 'https://github.com/navidyazdi/MoneyTimeline/blob/main/CHANGELOG.md');
});
