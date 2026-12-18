// End-to-end tests for version 0.9: People, bank timeline and bank recognition, loans and debts widget,
// feature requests and the cloud backup card.
const { test, expect } = require('./fixtures');

const ym = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
const thisMonth = () => ym(new Date());
const plusMonths = k => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + k); return ym(d); };
const payload = (settings, items, extra) => Object.assign({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings, items, scenarios: [], actuals: { txns: [], rules: [] } }, extra || {});
async function usePlan(page, request, settings, items, extra) {
  const r = await request.put('/api/plan', { data: payload(settings, items, extra) });
  expect(r.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.locator('#sync')).toContainText('Saved');
}
const saved = async request => (await request.get('/api/plan')).json();

test('People is on by default (0.43) and can be switched off; people, entries and balances, all saved and undoable', async ({ page, request }) => {
  // saved settings from before 0.43 said off for everyone who never switched it on: it comes on once
  await page.addInitScript(() => { if (!sessionStorage.getItem('v09-once')) { sessionStorage.setItem('v09-once', '1'); localStorage.setItem('money-timeline-prefs', JSON.stringify({ tourOffered: true, featPeople: false })); } });
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, [{ id: 'a', kind: 'income', name: 'Salary', amount: 3000 }]);
  await expect(page.locator('#tab-people')).toBeVisible();
  // switched off in Settings, it stays off
  await page.locator('#settingsBtn').click();
  await page.locator('#set-people').uncheck();
  await expect(page.locator('#tab-people')).toBeHidden();
  await page.reload();
  await expect(page.locator('#tab-people')).toBeHidden();
  await page.locator('#settingsBtn').click();
  await page.locator('#set-people').check();
  await expect(page.locator('#tab-people')).toBeVisible();
  await page.locator('#tab-people').click();
  for (const n of ['Sam', 'Lena']) { await page.locator('#ppName').fill(n); await page.locator('[data-action="people-add-contact"]').click(); }
  // I lent Sam 50, Sam paid back 20; Lena paid 35.50 for me
  const add = async (who, dir, amount, note) => {
    await page.locator('#ppWho').selectOption({ label: who });
    await page.locator(`input[name="ppDir"][value="${dir}"]`).check({ force: true });
    await page.locator('#ppAmt').fill(String(amount));
    await page.locator('#ppNote').fill(note);
    await page.locator('[data-action="people-add-entry"]').click();
  };
  await add('Sam', 'gave', 50, 'Concert tickets');
  await add('Sam', 'got', 20, 'Paid back');
  await add('Lena', 'got', 35.5, 'Dinner');
  await expect(page.locator('.pp-card', { hasText: 'Sam' })).toContainText('owes you €30');
  await expect(page.locator('.pp-card', { hasText: 'Lena' })).toContainText('you owe €35.50');
  await expect(page.locator('.pp-sum')).toContainText('They owe you €30');
  await expect.poll(async () => ((await saved(request)).people || {}).entries?.length || 0, { timeout: 10000 }).toBe(3);
  await expect(page.locator('#changeList .chg-text').first()).toHaveText('Noted 35.5 received from Lena');
  // filter by person, then delete an entry and undo it
  await page.locator('.pp-card', { hasText: 'Sam' }).locator('.pp-pick').click();
  await expect(page.locator('#peopleBody .pp-row')).toHaveCount(2);
  await page.locator('#peopleBody .pp-row', { hasText: 'Paid back' }).locator('[data-action="people-del-entry"]').click();
  await expect(page.locator('.pp-card', { hasText: 'Sam' })).toContainText('owes you €50');
  await page.locator('#recentList [data-action="undo"]').click();
  await page.locator('#askYes').click();
  await expect(page.locator('.pp-card', { hasText: 'Sam' })).toContainText('owes you €30');
  // People doesn't change the plan
  await page.locator('#tab-overview').click();
  await expect(page.locator('#snap .io-total b')).toHaveText('+€3,000');
});

test('bank: a Revolut export is recognized, and transactions can be shown on a timeline', async ({ page, request }) => {
  const m = thisMonth();
  const csv = ['Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance',
    `CARD_PAYMENT,Current,${m}-03 12:03:44,${m}-03 13:00:00,Albert Heijn,-45.20,0.00,EUR,COMPLETED,954.80`,
    `CARD_PAYMENT,Current,${m}-03 18:00:00,${m}-03 18:10:00,Bakery,-4.50,0.00,EUR,COMPLETED,950.30`,
    `TOPUP,Current,${m}-05 08:00:00,${m}-05 08:00:01,Top-up,100.00,0.00,EUR,COMPLETED,1050.30`,
    `CARD_PAYMENT,Current,${m}-06 10:00:00,,Coffee,-3.20,0.00,EUR,DECLINED,1050.30`].join('\n');
  await usePlan(page, request, { startMonth: m, horizon: 12 }, [{ id: 'g', kind: 'expense', name: 'Groceries', amount: 600, category: 'Groceries' }]);
  await page.locator('#tab-actuals').click();
  await page.locator('#csvFile').setInputFiles({ name: 'revolut.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await expect(page.locator('#csvMap')).toContainText('Recognized as an export from Revolut');
  await expect(page.locator('#csvBank')).toHaveValue('revolut');
  await page.locator('[data-action="csv-import"]').click();
  await expect.poll(async () => (await saved(request)).actuals.txns.length, { timeout: 10000 }).toBe(3);   // the declined one is skipped
  await expect(page.locator('input[name="txView"][value="timeline"]')).toBeChecked();   // the timeline is the default
  await expect(page.locator('.tx-line .tl-day')).toHaveCount(2);
  await expect(page.locator('.tx-line .tl-day').first()).toContainText('+€100');
  await expect(page.locator('.tx-line .tl-day').nth(1).locator('.tl-tx')).toHaveCount(2);
  await expect(page.locator('.tx-line .tl-tx.out .tl-amt').first()).toContainText('−');
});

test('overview: loans and debts with progress bars, in two lists', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 24 }, [
    { id: 'l', kind: 'loan', name: 'Car loan', balance: 1200, rate: 0, payment: 100 },
    { id: 'm', kind: 'loan', name: 'Mortgage', balance: 200000, rate: 3, payment: 1000, excludeDebt: true },
    { id: 'd', kind: 'debt', name: 'Sam', amount: 600, plan: 'split', month: thisMonth(), parts: 3 },
    { id: 'x', kind: 'debt', name: 'Tax office', amount: 300, plan: 'later' },
  ]);
  const card = page.locator('#payoffCard');
  await expect(card.locator('.po-sec h3')).toHaveText([/Loans/, /Debts/]);
  const car = card.locator('.po', { hasText: 'Car loan' });
  await expect(car).toContainText('€1,100 left');
  await expect(car.locator('.po-bar')).toHaveAttribute('aria-valuenow', '8');
  await expect(card.locator('.po', { hasText: 'Mortgage' })).toContainText('not in debt totals');
  await expect(card.locator('.po', { hasText: 'Sam' }).locator('.po-bar')).toHaveAttribute('aria-valuenow', '33');
  await expect(card.locator('.po', { hasText: 'Tax office' })).toContainText('No date yet');
  // later month: further along
  await page.locator('#vbEnd').click();
  await expect(car.locator('.po-bar')).toHaveAttribute('aria-valuenow', '100');
});

test('request a feature: pick ideas or type one, and an email to the author is prepared', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, []);
  await page.locator('#footMeta [data-action="feature-request"]').click();
  await expect(page.locator('#askTitle')).toHaveText('Request a feature');
  await expect(page.locator('.fr-opt')).toHaveCount(12);
  await expect(page.locator('#askBody')).toContainText('Track stock, share and crypto prices');
  await expect(page.locator('#askBody')).toContainText('A reminder to import my bank transactions');
  await expect(page.locator('#askBody')).toContainText('My own widgets on the overview');
  // nothing picked: a hint, no email
  await page.locator('#askYes').click();
  await expect(page.locator('#toast')).toContainText('Tick a feature');
  await page.locator('#footMeta [data-action="feature-request"]').click();
  await page.locator('.fr-opt').first().check();
  await page.locator('#frText').fill('A savings jar view');
  await page.locator('#askYes').click();
  const mail = decodeURIComponent(await page.locator('#askDlg').getAttribute('data-mailto'));
  expect(mail).toMatch(/^mailto:moneytimeline@navidyazdi\.com\?subject=Feature request: Money Timeline/);
  expect(mail).toContain('- Track stock, share and crypto prices');
  expect(mail).toContain('A savings jar view');
  expect(mail).toMatch(/Version: Money Timeline 0\.\d+\.\d+/);
});

test('settings: the cloud backup card shows the backup folder of the server, backed up after a change', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, [{ id: 'a', kind: 'income', name: 'Salary', amount: 3000 }]);
  await page.locator('#tab-plan').click();
  await page.locator('#itemsTable [data-action="edit"]').click();
  await page.locator('#f-amount').fill('3100');
  await page.locator('#dlgForm button[type="submit"]').click();
  await expect.poll(async () => (await (await request.get('/api/backup')).json()).lastAt, { timeout: 10000 }).not.toBe('');
  await page.locator('#settingsBtn').click();
  await expect(page.locator('#backupInfo')).toContainText('after every change');
  await expect(page.locator('#backupBody .bk-item', { hasText: 'Backup folder' })).toContainText('Backed up');
});
