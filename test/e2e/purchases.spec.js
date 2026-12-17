// 0.33: purchases. A one-time item with details (store, warranty, return by, notes) and receipts (photos or PDFs),
// a Purchases list under Income & costs, reminders before a warranty or return window ends, receipts in backups.
const { test, expect } = require('./fixtures');

const pad = n => String(n).padStart(2, '0');
const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const inDays = n => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
const thisMonth = () => iso(new Date()).slice(0, 7);
const payload = (settings, items, extra) => Object.assign({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings, items, scenarios: [], actuals: { txns: [], rules: [] } }, extra || {});
async function usePlan(page, request, settings, items, extra) {
  const r = await request.put('/api/plan', { data: payload(settings, items, extra) });
  expect(r.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.locator('#sync .st-text')).not.toHaveText('Connecting…');
}
const usePrefs = (page, lang) => page.addInitScript(p => { if (!localStorage.getItem('money-timeline-prefs')) localStorage.setItem('money-timeline-prefs', JSON.stringify(p)); localStorage.setItem('money-timeline-fullscreen-tip', String(Date.now() + 864e5)); }, { tourOffered: true, language: lang || 'en' });
const saved = async request => (await request.get('/api/plan')).json();
const ST = () => ({ startMonth: thisMonth(), startDay: 1, horizon: 24, openingCurrent: 2000 });
const ITEMS = [{ id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24 }];
// a photo of 2400 × 1200 pixels (a PNG made by the browser), bigger than the 1600 pixels a receipt is kept at
async function bigPhoto(page) {
  const b64 = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 2400; c.height = 1200; const g = c.getContext('2d'); g.fillStyle = '#fafafa'; g.fillRect(0, 0, 2400, 1200); g.fillStyle = '#123'; g.font = '120px sans-serif'; g.fillText('RECEIPT 499.00', 200, 600); return c.toDataURL('image/png').split(',')[1]; });
  return { name: 'receipt-photo.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') };
}

test('add a purchase with a receipt photo: in Purchases and the plan, kept after a reload, opened full size, deleted with its receipt', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), ITEMS);
  await page.locator('#addAnyBtn').click();
  await page.locator('.menu [data-action="add-item"][data-id="purchase"]').click();
  await expect(page.locator('#dlgTitle')).toHaveText('Add purchase');
  // bought today, money out, with the purchase details showing
  await expect.poll(() => page.locator('#f-when').evaluate(e => e.value)).toBe(iso(new Date()));
  await expect(page.locator('#f-isPurchase')).toBeChecked();
  await expect(page.locator('#f-store')).toBeVisible();
  await page.locator('#f-name').fill('Washing machine');
  await page.locator('#f-amount').fill('499');
  await page.locator('#f-category').fill('Furniture & home');
  await page.locator('#f-store').fill('Electro World');
  await page.locator('[data-pq="warrantyUntil"][data-months="24"]').click();   // 2 years from today
  const d = new Date(); d.setFullYear(d.getFullYear() + 2);
  await expect.poll(() => page.locator('#f-warrantyUntil').evaluate(e => e.value)).toBe(iso(d));
  await page.locator('#f-notes').fill('Serial WM-2041');
  await page.locator('#rcFile').setInputFiles(await bigPhoto(page));
  await expect(page.locator('#rcList .rc-thumb img')).toHaveCount(1);
  await page.locator('#dlgSave').click();
  await expect(page.locator('#toast')).toContainText('Saved “Washing machine”');
  // the Purchases list (Income & costs opens on it now): thumbnail, store, warranty
  await page.locator('#tab-plan').click();
  await expect(page.locator('#purchPanel')).toBeVisible();
  const row = page.locator('#purchList .pu-row', { hasText: 'Washing machine' });
  await expect(row).toContainText('Electro World');
  await expect(row).toContainText('1 receipt');
  await expect(row.locator('.chip')).toContainText('Warranty until ' + d.getDate());
  await expect(row.locator('.pu-thumb img')).toHaveCount(1);
  // saved in the plan, and the photo on the server: made smaller, as a JPEG
  await expect.poll(async () => (await saved(request)).items.some(x => x.name === 'Washing machine')).toBe(true);
  const it = (await saved(request)).items.find(x => x.name === 'Washing machine');
  expect(it).toMatchObject({ kind: 'once', dir: 'out', amount: 499, purchase: { store: 'Electro World', notes: 'Serial WM-2041', warrantyUntil: iso(d) } });
  expect(it.purchase.files).toHaveLength(1);
  const fid = it.purchase.files[0];
  const rec = await (await request.get('/api/files/' + fid)).json();
  expect(rec.type).toBe('image/jpeg');
  const dims = await page.evaluate(async b64 => { const img = new Image(); img.src = 'data:image/jpeg;base64,' + b64; await img.decode(); return [img.naturalWidth, img.naturalHeight]; }, rec.data);
  expect(dims).toEqual([1600, 800]);
  // in the One-time list too, marked as a purchase
  await page.locator('#kindTabs [data-kind="once"]').click();
  await expect(page.locator('#itemsTable tr', { hasText: 'Washing machine' }).locator('.tag')).toHaveText('Purchase');
  // a reload (a fresh browser on this computer would ask the server) keeps the receipt
  await page.reload();
  await page.locator('#tab-plan').click();
  await page.locator('#kindTabs [data-kind="purchases"]').click();
  await expect(page.locator('#purchList .pu-row .pu-thumb img')).toHaveCount(1);
  await page.locator('#purchList .pu-thumb').click();
  await expect(page.locator('#fileDlg')).toBeVisible();
  await expect(page.locator('#fileView img')).toBeVisible();
  await page.locator('#fileDlg button[value="ok"]').click();
  // delete: it asks about the receipt, and the receipt goes too
  await page.locator('#purchList .pu-row [data-action="del"]').click();
  await expect(page.locator('#askBody')).toContainText('Also delete its receipt');
  await page.locator('#askYes').click();
  await expect(page.locator('#purchList .pu-row')).toHaveCount(0);
  await expect(page.locator('#purchBody')).toContainText('No purchases yet');
  await expect.poll(async () => (await request.get('/api/files/' + fid)).status()).toBe(404);
  await expect.poll(async () => (await saved(request)).items.some(x => x.name === 'Washing machine')).toBe(false);
});

test('a receipt that isn’t a photo or a PDF is refused with a clear message; Cancel removes a receipt just added', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), ITEMS);
  await page.locator('#tab-plan').click();
  await page.locator('#kindTabs [data-kind="purchases"]').click();
  await page.locator('#purchBody [data-action="purchase-add"]').click();
  await page.locator('#rcFile').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
  await expect(page.locator('#rcErr')).toHaveText('Only photos and PDF files can be added as a receipt.');
  await page.locator('#rcFile').setInputFiles({ name: 'fake.pdf', mimeType: 'application/pdf', buffer: Buffer.from('not really a pdf') });
  await expect(page.locator('#rcErr')).toHaveText('This file isn’t a PDF that can be opened.');
  // a real (tiny) PDF is taken as it is
  await page.locator('#rcFile').setInputFiles({ name: 'invoice.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF\n') });
  await expect(page.locator('#rcList .rc-thumb')).toHaveCount(1);
  await expect(page.locator('#rcList .rc-thumb')).toContainText('PDF');
  const before = (await (await request.get('/api/files')).json()).length;
  await page.locator('#dlgCancel').click();
  await expect.poll(async () => (await (await request.get('/api/files')).json()).length).toBe(before - 1);
});

test('warranty and return-by dates show as reminders in Soon and on the agenda; Edit purchase opens the purchase', async ({ page, request }) => {
  await usePrefs(page);
  const t = iso(new Date());
  await usePlan(page, request, ST(), ITEMS.concat([
    { id: 'tv', kind: 'once', dir: 'out', name: 'Television', amount: 650, month: t.slice(0, 7), day: +t.slice(8), category: 'Furniture & home', purchase: { store: 'Screen Shop', warrantyUntil: inDays(10), returnBy: inDays(2) } },
    { id: 'old', kind: 'once', dir: 'out', name: 'Old kettle', amount: 30, month: '2025-01', day: 5, purchase: { warrantyUntil: '2026-01-05' } },
  ]));
  const soon = page.locator('#countdownCard');
  await expect(soon).toContainText('Warranty ends: Television');
  await expect(soon).toContainText('Last day to return: Television');
  await page.locator('#tab-agenda').click();
  const ag = page.locator('#agendaTab');
  await expect(ag.locator('li.ag', { hasText: 'Warranty ends' })).toContainText('Television');
  await expect(ag).not.toContainText('Old kettle');   // a warranty that ended before the plan isn't on the agenda
  await ag.locator('li.ag', { hasText: 'Last day to return' }).getByRole('button', { name: 'Edit purchase' }).click();
  await expect(page.locator('#dlgTitle')).toHaveText('Edit purchase');
  await expect(page.locator('#f-store')).toHaveValue('Screen Shop');
  await page.locator('#dlgCancel').click();
  // the list says the return window closes soon, and that the old warranty ended
  await page.locator('#tab-plan').click();
  await page.locator('#kindTabs [data-kind="purchases"]').click();
  await expect(page.locator('#purchList .pu-row', { hasText: 'Television' }).locator('.chip.warn', { hasText: 'Return by' })).toContainText('2 days left');
  await expect(page.locator('#purchList .pu-row', { hasText: 'Old kettle' })).toContainText('Warranty ended');
  await expect(page.locator('.pu-sum')).toContainText('2 purchases');
});

test('a backup holds the receipts, and restoring it puts them back', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), ITEMS);
  await page.locator('#tab-plan').click();
  await page.locator('#kindTabs [data-kind="purchases"]').click();
  await page.locator('#purchBody [data-action="purchase-add"]').click();
  await page.locator('#f-name').fill('Desk lamp');
  await page.locator('#f-amount').fill('45');
  await page.locator('#rcFile').setInputFiles(await bigPhoto(page));
  await expect(page.locator('#rcList .rc-thumb img')).toHaveCount(1);
  await page.locator('#dlgSave').click();
  await expect(page.locator('#purchList .pu-row')).toHaveCount(1);
  await expect.poll(async () => (await saved(request)).items.some(x => x.name === 'Desk lamp')).toBe(true);
  const fid = (await saved(request)).items.find(x => x.name === 'Desk lamp').purchase.files[0];
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="export-json"]').first().click()]);
  const backup = JSON.parse(require('fs').readFileSync(await dl.path(), 'utf8'));
  expect(backup.files.map(f => f.id)).toEqual([fid]);
  expect(backup.files[0].type).toBe('image/jpeg');
  // the receipt is lost everywhere (another computer, say), then the backup is restored
  await request.delete('/api/files/' + fid);
  await page.evaluate(() => new Promise(res => { const r = indexedDB.deleteDatabase('money-timeline-files'); r.onsuccess = r.onerror = r.onblocked = () => res(); }));
  await page.reload();
  await page.locator('#tab-plan').click();
  await page.locator('#kindTabs [data-kind="purchases"]').click();
  await expect(page.locator('#purchList .pu-thumb.gone')).toHaveCount(1);
  await page.locator('#importFile').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  await page.locator('#askYes').click();
  await expect(page.locator('#toast')).toContainText('Your receipt is back too.');
  await expect(page.locator('#purchList .pu-thumb img')).toHaveCount(1);
  expect((await request.get('/api/files/' + fid)).status()).toBe(200);
});

test('a password encrypts the receipts too (also one added before), and they still open after a reload', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), ITEMS);
  await page.locator('#tab-plan').click();
  await page.locator('#kindTabs [data-kind="purchases"]').click();
  await page.locator('#purchBody [data-action="purchase-add"]').click();
  await page.locator('#f-name').fill('Headphones');
  await page.locator('#f-amount').fill('120');
  await page.locator('#rcFile').setInputFiles(await bigPhoto(page));
  await expect(page.locator('#rcList .rc-thumb img')).toHaveCount(1);
  await page.locator('#dlgSave').click();
  await expect(page.locator('#purchList .pu-thumb img')).toHaveCount(1);
  await expect.poll(async () => (await saved(request)).items.some(x => x.name === 'Headphones')).toBe(true);
  const fid = (await saved(request)).items.find(x => x.name === 'Headphones').purchase.files[0];
  expect((await (await request.get('/api/files/' + fid)).json()).type).toBe('image/jpeg');
  // encrypt the plan
  const PW = 'lamp river purple cactus';
  await page.locator('#settingsBtn').click();
  await page.locator('#lk-new').fill(PW);
  await page.locator('#lk-rep').fill(PW);
  await page.locator('[data-action="lock-set"]').click();
  await page.locator('#rcOk').check();
  await page.locator('#askYes').click();
  await expect(page.locator('#askTitle')).toHaveText('Remove the unencrypted copies?');
  await page.locator('#askYes').click();
  // on the server and in this browser: encrypted, without its name or type in the clear
  await expect.poll(async () => (await (await request.get('/api/files/' + fid)).json()).encrypted).toBe(true);
  const rec = await (await request.get('/api/files/' + fid)).json();
  expect(rec.type).toBeUndefined();
  expect(rec.name).toBeUndefined();
  const local = await page.evaluate(id => new Promise(res => { const r = indexedDB.open('money-timeline-files'); r.onsuccess = () => { const q = r.result.transaction('files').objectStore('files').get(id); q.onsuccess = () => res(q.result); }; }), fid);
  expect(local.encrypted).toBe(true);
  expect(local.name).toBeUndefined();
  // a fresh start: the password opens the plan and the receipt
  await page.evaluate(() => new Promise(res => { const r = indexedDB.deleteDatabase('money-timeline-files'); r.onsuccess = r.onerror = r.onblocked = () => res(); }));
  await page.reload();
  await page.locator('#unlockPw').fill(PW);
  await page.locator('#unlockBtn').click();
  await page.locator('#tab-plan').click();
  await page.locator('#kindTabs [data-kind="purchases"]').click();
  await expect(page.locator('#purchList .pu-thumb img')).toHaveCount(1);
});

test('in Dutch nothing is left in English on Purchases and in the purchase window', async ({ page, request }) => {
  await usePrefs(page, 'nl');
  const t = iso(new Date());
  await usePlan(page, request, ST(), ITEMS.concat([
    { id: 'tv', kind: 'once', dir: 'out', name: 'Television', amount: 650, month: t.slice(0, 7), day: +t.slice(8), category: 'Furniture & home', purchase: { store: 'Screen Shop', warrantyUntil: inDays(10), returnBy: inDays(2), notes: 'Wall mount' } },
    { id: 'lamp', kind: 'once', dir: 'out', name: 'Lamp', amount: 40, month: t.slice(0, 7), day: 1, purchase: { warrantyUntil: inDays(400), returnBy: inDays(20) } },
  ]));
  await page.evaluate(() => MTI18n.clearMissing());
  await page.locator('#tab-plan').click();
  await page.locator('#kindTabs [data-kind="purchases"]').click();
  await expect(page.locator('#purchList .pu-row')).toHaveCount(2);
  await page.locator('#purchList .pu-row', { hasText: 'Television' }).locator('[data-action="edit"]').click();
  await expect(page.locator('#dlgTitle')).toHaveText('Aankoop bewerken');
  await page.locator('#dlgCancel').click();
  await page.locator('#purchPanel .editor-head [data-action="purchase-add"]').click();
  await page.locator('#rcFile').setInputFiles({ name: 'x.txt', mimeType: 'text/plain', buffer: Buffer.from('x') });
  await expect(page.locator('#rcErr')).toBeVisible();
  await page.locator('#dlgCancel').click();
  await page.locator('#tab-agenda').click();
  await expect(page.locator('#agendaTab li.ag')).toHaveCount(4);
  await page.locator('#tab-overview').click();
  await expect(page.locator('#countdownCard')).toBeVisible();
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => MTI18n.missing())).toEqual([]);
});

test('on a phone: Purchases fits the screen and a purchase is one tap away @phone', async ({ page, request }) => {
  await usePrefs(page);
  const t = iso(new Date());
  await usePlan(page, request, ST(), ITEMS.concat([{ id: 'tv', kind: 'once', dir: 'out', name: 'Television with a rather long name', amount: 650, month: t.slice(0, 7), day: +t.slice(8), purchase: { store: 'Screen Shop', warrantyUntil: inDays(700), returnBy: inDays(3) } }]));
  await page.locator('#fabAdd').click();
  await page.locator('.menu [data-action="add-item"][data-id="purchase"]').click();
  await expect(page.locator('#dlgTitle')).toHaveText('Add purchase');
  await expect(page.locator('#rcFile')).toHaveAttribute('accept', 'image/*,application/pdf');
  await page.locator('#dlgCancel').click();
  await page.locator('#tab-plan').click();
  await page.locator('#kindTabs [data-kind="purchases"]').click();
  await expect(page.locator('#purchList .pu-row')).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width);
  const r = await page.locator('#purchList .pu-row').boundingBox();
  expect(r.width).toBeLessThanOrEqual(page.viewportSize().width);
});
