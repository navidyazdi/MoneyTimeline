// 0.14: demo wizard, quick notes, banners, double-click to edit everywhere, paid-off loans.
const { test, expect } = require('./fixtures');

const pad = n => String(n).padStart(2, '0');
const ym = d => d.getFullYear() + '-' + pad(d.getMonth() + 1);
const thisMonth = () => ym(new Date());
const plusMonths = n => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + n); return ym(d); };
const payload = (settings, items, extra) => Object.assign({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings, items, scenarios: [], actuals: { txns: [], rules: [] } }, extra || {});
async function usePlan(page, request, settings, items, extra) {
  const r = await request.put('/api/plan', { data: payload(settings, items, extra) });
  expect(r.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.locator('#sync')).toContainText('Saved');
}
const saved = async request => (await request.get('/api/plan')).json();
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('money-timeline-prefs', JSON.stringify({ tourOffered: true })); localStorage.setItem('money-timeline-fullscreen-tip', String(Date.now() + 864e5)); });
});
const ST = () => ({ startMonth: thisMonth(), startDay: 1, horizon: 24, openingCurrent: 2000 });
const ITEMS = [
  { id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24 },
  { id: 'rent', kind: 'expense', name: 'Rent', amount: 1200, day: 1 },
];

test('the demo wizard asks one question at a time and builds a demo from the library', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 24 }, []);
  await page.locator('#welcomeCard [data-action="demo-wizard"]').click();
  const step = page.locator('#demoStep');
  await expect(step.locator('legend')).toHaveText('What do you do for a living?');
  await expect(page.locator('#demoBack')).toBeHidden();
  await step.locator('.demo-opt', { hasText: 'Freelancer' }).click();
  await expect(step.locator('legend')).toHaveText('Who is in your household?');
  await step.locator('.demo-opt', { hasText: 'Me, my partner and children' }).click();
  await expect(step.locator('legend')).toHaveText('What does your partner do?');
  // Back undoes the last answer
  await page.locator('#demoBack').click();
  await expect(step.locator('legend')).toHaveText('Who is in your household?');
  await step.locator('.demo-opt', { hasText: 'Me, my partner and children' }).click();
  await step.locator('.demo-opt', { hasText: 'Employee' }).click();
  await expect(step.locator('legend')).toHaveText('How many children?');
  await step.locator('.demo-opt', { hasText: 'Two' }).click();
  await expect(step.locator('legend')).toHaveText('Where do you live?');
  await expect(step.locator('.demo-opt', { hasText: 'A room' })).toHaveCount(0);   // only students get the room
  await step.locator('.demo-opt', { hasText: 'A rented home' }).click();
  await step.locator('.demo-opt', { hasText: 'Yes' }).click();
  await expect(page.locator('#demoNext')).toHaveText('Load this demo');
  await expect(step).toContainText('Freelancer');
  await page.locator('#demoNext').click();
  await expect(page.locator('#toast')).toContainText('Demo plan loaded');
  await expect(page.locator('#demoBanner')).toBeVisible();
  await expect.poll(async () => (await saved(request)).items.some(i => i.name === 'Invoices paid (incl. 21% VAT)'), { timeout: 10000 }).toBe(true);
  const p = await saved(request);
  expect(p.items.find(i => i.name.startsWith('Kinderbijslag')).amount).toBe(600);
  expect(p.items.every(i => i.id.startsWith('demo-') && i.example)).toBe(true);
});

test('quick notes: Alt+N, Enter saves, a note becomes an item and then goes', async ({ page, request }) => {
  await usePlan(page, request, ST(), ITEMS);
  await page.keyboard.press('Alt+n');
  await expect(page.locator('#noteDlg')).toBeVisible();
  await page.locator('#noteText').fill('Dentist bill');
  await page.keyboard.press('Enter');
  await page.locator('#noteText').fill('Ask landlord about the heating');
  await page.locator('#noteForm button[type="submit"]').click();
  await expect(page.locator('#noteList .note')).toHaveCount(2);
  await expect(page.locator('#noteCount')).toHaveText('2');
  await expect.poll(async () => ((await saved(request)).notes || []).map(n => n.text), { timeout: 10000 }).toEqual(['Dentist bill', 'Ask landlord about the heating']);
  // edit keeps the note until the new text is saved
  await page.locator('#noteList .note', { hasText: 'landlord' }).locator('[data-note-act="edit"]').click();
  await expect(page.locator('#noteText')).toHaveValue('Ask landlord about the heating');
  await page.locator('#noteText').fill('Ask landlord about the boiler');
  await page.keyboard.press('Enter');
  await expect(page.locator('#noteList .note')).toHaveCount(2);
  await expect(page.locator('#noteList')).toContainText('boiler');
  // turn the dentist note into one-time spending: the window opens with its name, saving removes the note
  await page.locator('#noteList .note', { hasText: 'Dentist' }).locator('[data-note-act="plan"]').click();
  await page.locator('.menu [data-action="add-item"][data-id="once-in"]').click();
  await expect(page.locator('#f-name')).toHaveValue('Dentist bill');
  await page.locator('#f-amount').fill('120');
  await page.locator('#dlgForm button[type="submit"]').click();
  await expect(page.locator('#noteCount')).toHaveText('1');
  await expect.poll(async () => { const p = await saved(request); return [p.items.some(i => i.name === 'Dentist bill'), (p.notes || []).length]; }, { timeout: 10000 }).toEqual([true, 1]);
  // a normal Add afterwards doesn't get the note's name
  await page.locator('#addAnyBtn').click();
  await page.locator('.menu [data-action="add-item"][data-id="once-in"]').click();
  await expect(page.locator('#f-name')).toHaveValue('');
});

test('banners: your own message on every page, or only on the pages you tick', async ({ page, request }) => {
  await usePlan(page, request, ST(), ITEMS);
  await page.locator('#settingsBtn').click();
  await page.locator('[data-action="banner-add"]').click();
  const row = page.locator('#bannerList .bn-row').first();
  await row.locator('input[type="text"]').fill('No new subscriptions this year');
  await row.locator('select').selectOption('warn');
  await expect(page.locator('#userBanners .banner.u-warn')).toHaveText(/No new subscriptions this year/);
  await page.locator('#tab-plan').click();
  await expect(page.locator('#userBanners')).toContainText('No new subscriptions');
  // only on the overview
  await page.locator('#settingsBtn').click();
  await page.locator('#bannerList [data-bn-page="overview"]').check();
  await expect(page.locator('#userBanners')).not.toContainText('No new subscriptions');
  await page.locator('#tab-overview').click();
  await expect(page.locator('#userBanners')).toContainText('No new subscriptions');
  await expect.poll(async () => ((await saved(request)).banners || [])[0], { timeout: 10000 }).toMatchObject({ text: 'No new subscriptions this year', tone: 'warn', pages: ['overview'], on: true });
  // switched off: gone everywhere; it comes back after a reload as it was saved
  await page.locator('#settingsBtn').click();
  await page.locator('#bannerList [data-bn-f="on"]').uncheck();
  await page.locator('#tab-overview').click();
  await expect(page.locator('#userBanners .banner')).toHaveCount(0);
  await expect.poll(async () => ((await saved(request)).banners || [])[0].on, { timeout: 10000 }).toBe(false);
  await page.reload();
  await expect(page.locator('#sync')).toContainText('Saved');
  await expect(page.locator('#userBanners .banner')).toHaveCount(0);
});

test('double-click opens an item on every page with an Edit button; outside the overview one click does nothing', async ({ page, request }) => {
  await usePlan(page, request, ST(), ITEMS.concat([{ id: 'ev', kind: 'event', name: 'Dentist', type: 'other', start: thisMonth() + '-20' }]));
  const dlg = page.locator('#dlg');
  // Income & costs: a double-click on the row
  await page.locator('#tab-plan').click();
  await page.locator('[data-action="kind"][data-kind="expense"]').click();
  const row = page.locator('#itemsTable tr', { hasText: 'Rent' });
  await row.locator('td').nth(1).click();
  await expect(dlg).toBeHidden();
  await row.locator('td').nth(1).dblclick();
  await expect(page.locator('#f-name')).toHaveValue('Rent');
  expect(await page.evaluate(() => String(window.getSelection()))).toBe('');
  await page.locator('#dlg button', { hasText: 'Cancel' }).click();
  // Month by month: one click shows no Edit button, a double-click opens it
  await page.locator('#tab-months').click();
  await page.locator('#ledger [data-action="grp"]').first().click();
  const lrow = page.locator('#ledger tr.item', { hasText: 'Salary' });
  await lrow.locator('th').click();
  await expect(page.locator('.edit-pill')).toHaveCount(0);
  await lrow.locator('th').dblclick();
  await expect(page.locator('#f-name')).toHaveValue('Salary');
  await page.locator('#dlg button', { hasText: 'Cancel' }).click();
  // the agenda
  await page.locator('#tab-agenda').click();
  await page.locator('#view-agenda li, #view-agenda .ag', { hasText: 'Dentist' }).first().dblclick();
  await expect(page.locator('#f-name')).toHaveValue('Dentist');
});

test('a loan that is paid off is struck through, faded and at the bottom', async ({ page, request }) => {
  await usePlan(page, request, ST(), ITEMS.concat([
    { id: 'small', kind: 'loan', name: 'Phone loan', mode: 'balance', balance: 300, rate: 0, payment: 100, day: 2 },
    { id: 'big', kind: 'loan', name: 'Car loan', mode: 'balance', balance: 9000, rate: 5, payment: 300, day: 2 },
  ]));
  const card = page.locator('#payoffCard');
  await expect(card.locator('.po', { hasText: 'Phone loan' })).not.toHaveClass(/po-done/);
  // three months on, the phone loan is paid off
  for (let k = 0; k < 3; k++) await page.locator('#vbNext').click();
  const done = card.locator('.po', { hasText: 'Phone loan' });
  await expect(done).toHaveClass(/po-done/);
  await expect(done.locator('.po-check')).toHaveText('Paid off');
  await expect(done.locator('.po-name')).toHaveCSS('text-decoration-line', 'line-through');
  expect(Number(await done.evaluate(el => getComputedStyle(el).opacity))).toBeLessThan(0.7);
  await expect(card.locator('.po').last()).toHaveClass(/po-done/);
});
