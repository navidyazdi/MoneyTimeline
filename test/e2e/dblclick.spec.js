// One click on an item in the overview focuses it (sharp over frosted glass, with an Edit button);
// a double-click or double-tap opens its window straight away.
const { test, expect } = require('./fixtures');

const ym = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
const thisMonth = () => ym(new Date());
const plusMonths = k => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + k); return ym(d); };
const payload = (settings, items) => ({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings, items, scenarios: [], actuals: { txns: [], rules: [] } });
async function usePlan(page, request, settings, items) {
  const r = await request.put('/api/plan', { data: payload(settings, items) });
  expect(r.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.locator('#sync')).toContainText('Saved');
}
const ITEMS = [
  { id: 'a', kind: 'income', name: 'Salary', amount: 3000, day: 24 },
  { id: 'g', kind: 'expense', name: 'Groceries', amount: 600, category: 'Groceries' },
  { id: 'o', kind: 'once', dir: 'in', name: 'Bonus', amount: 900, month: plusMonths(1), day: 5 },
  { id: 'l', kind: 'loan', name: 'Car loan', balance: 1200, rate: 0, payment: 100, day: 28 },
  { id: 'ev', kind: 'event', name: 'Birthday Sam', type: 'birthday', start: thisMonth() + '-26', cost: 80 },
];
const cancel = page => page.locator('#dlg button', { hasText: 'Cancel' }).click();

test('one click focuses an item, a double-click opens it', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, ITEMS);
  const row = page.locator('#monthCard .mc-row', { hasText: 'Salary' });
  await row.click();
  await expect(row.locator('.edit-pill')).toHaveText('Edit');
  await expect(page.locator('#dlg')).toBeHidden();
  await row.dblclick();
  await expect(page.locator('#dlg')).toBeVisible();
  await expect(page.locator('#f-name')).toHaveValue('Salary');
  // bug found 2026-11-01: a click, then a quick double-click: the window opened on the first click of the double-click and the second one closed it again
  await page.waitForTimeout(600);
  await expect(page.locator('#dlg')).toBeVisible();
  await cancel(page);
  await expect(page.locator('.edit-pill')).toHaveCount(0);
});

test('a click elsewhere puts the item back', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, ITEMS);
  await page.locator('#monthCard .mc-row', { hasText: 'Salary' }).click();
  await expect(page.locator('.edit-pill')).toHaveCount(1);
  await page.locator('h1').click();
  await expect(page.locator('.edit-pill')).toHaveCount(0);
});

test('works in Upcoming, Loans and debts, the agenda and Month by month; an agenda cost opens its event', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, ITEMS);
  const open = async (locator, name) => {
    await locator.dblclick();
    await expect(page.locator('#f-name')).toHaveValue(name);
    await cancel(page);
  };
  await open(page.locator('#events .ev', { hasText: 'Bonus' }), 'Bonus');
  await open(page.locator('#payoffCard .po', { hasText: 'Car loan' }), 'Car loan');
  await open(page.locator('#agendaOv .ag', { hasText: 'Birthday Sam' }), 'Birthday Sam');
  // the birthday's cost shows as one-time spending in the month: it opens the event
  await open(page.locator('#monthCard .mc-row', { hasText: 'Birthday Sam' }).first(), 'Birthday Sam');
  await open(page.locator('#monthCard .mc-row', { hasText: 'Birthday Sam' }).last(), 'Birthday Sam');
  await page.locator('#tab-months').click();
  await page.locator('#ledgerItems').check();
  // the name opens the item; a number in the row explains itself (0.15.1)
  await open(page.locator('#ledger tr.item', { hasText: 'Groceries' }).locator('th'), 'Groceries');
});

test('double-tap on a touch screen opens it; one tap focuses', async ({ browser, request, baseURL }) => {
  // a session of its own: on this worker's server (baseURL), where usePlan puts the plan
  const ctx = await browser.newContext({ hasTouch: true, viewport: { width: 420, height: 900 }, baseURL });
  const page = await ctx.newPage();
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, ITEMS);
  const row = page.locator('#monthCard .mc-row', { hasText: 'Salary' });
  await row.scrollIntoViewIfNeeded();
  await row.tap();
  await expect(row.locator('.edit-pill')).toBeVisible();
  await row.tap();
  await expect(page.locator('#f-name')).toHaveValue('Salary');
  await ctx.close();
});

test('the keyboard: Enter opens a focused item, Escape lets go of it', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, ITEMS);
  const row = page.locator('#monthCard .mc-row', { hasText: 'Salary' });
  await row.focus();
  await page.keyboard.press(' ');
  await expect(row.locator('.edit-pill')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.edit-pill')).toHaveCount(0);
  await row.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#f-name')).toHaveValue('Salary');
});
