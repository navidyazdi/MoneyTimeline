// 0.25: a debt paid back in parts (equal per month or custom), and a loan's money coming in.
const { test, expect } = require('./fixtures');

const pad = n => String(n).padStart(2, '0');
const plusMonths = k => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + k); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };
const thisMonth = () => plusMonths(0);
const payload = (settings, items) => ({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings, items, scenarios: [], actuals: { txns: [], rules: [] } });
async function usePlan(page, request, settings, items) {
  const r = await request.put('/api/plan', { data: payload(settings, items) });
  expect(r.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.locator('#sync .st-text')).not.toHaveText('Connecting…');
}
const usePrefs = page => page.addInitScript(() => { if (!localStorage.getItem('money-timeline-prefs')) localStorage.setItem('money-timeline-prefs', JSON.stringify({ tourOffered: true, language: 'en', updateCheck: false })); localStorage.setItem('money-timeline-fullscreen-tip', String(Date.now() + 864e5)); });
const ST = o => Object.assign({ startMonth: thisMonth(), startDay: 1, horizon: 12, openingCurrent: 2000, openingSavings: 1000 }, o || {});
// type a date in the box next to the picker button, day first, as a person would: 2026-12 -> 12/2026, 2026-12-28 -> 28/12/2026
async function setPick(loc, v) {
  const p = v.split('-'), text = p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : `${p[1]}/${p[0]}`;
  const typed = loc.locator('xpath=preceding-sibling::input[contains(@class,"pick-type")]');
  await typed.fill(text);
  await typed.press('Enter');
}

test('a debt paid in custom parts says what is still open, and the Loans and debts card shows it', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), [{ id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 25 }]);
  await page.locator('#tab-plan').click();
  await page.locator('#kindTabs [data-kind="debt"]').click();
  await page.locator('#addBtn').click();
  await page.locator('#f-name').fill('Borrowed from family');
  await page.locator('#f-amount').fill('2000');
  await page.locator('#dlg').getByText('In parts', { exact: true }).first().click();
  await page.locator('#dlg').getByText('Custom', { exact: true }).click();
  await setPick(page.locator('#dpList .dp-row').nth(0).locator('.pick'), plusMonths(1));
  await page.locator('#dpList .dp-row').nth(0).locator('.x-amt').fill('1000');
  await page.locator('#dlg [data-x="dp-add"]').click();
  await setPick(page.locator('#dpList .dp-row').nth(1).locator('.pick'), plusMonths(2));
  await page.locator('#dpList .dp-row').nth(1).locator('.x-amt').fill('500');
  await expect(page.locator('#debtCustCalc')).toContainText('€500 still open');
  await expect(page.locator('#dpList .dp-row').nth(0).locator('.dp-left')).toContainText('€1,000 left');
  await page.locator('#dlgSave').click();
  await expect(page.locator('#dlg')).toBeHidden();
  await expect.poll(async () => ((await (await request.get('/api/plan')).json()).items.find(i => i.id !== 'sal') || {}).plan, { timeout: 10000 }).toBe('custom');
  await page.locator('#tab-overview').click();
  await expect(page.locator('#payoffCard .po', { hasText: 'Borrowed from family' })).toContainText('€500 still open');
});

test('a debt paid in custom parts that adds up to more than the debt cannot be saved', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), []);
  await page.locator('#tab-plan').click();
  await page.locator('#kindTabs [data-kind="debt"]').click();
  await page.locator('#addBtn').click();
  await page.locator('#f-name').fill('Sam');
  await page.locator('#f-amount').fill('500');
  await page.locator('#dlg').getByText('In parts', { exact: true }).first().click();
  await page.locator('#dlg').getByText('Custom', { exact: true }).click();
  await setPick(page.locator('#dpList .dp-row').nth(0).locator('.pick'), plusMonths(1));
  await page.locator('#dpList .dp-row').nth(0).locator('.x-amt').fill('800');
  await expect(page.locator('#debtCustCalc')).toContainText('€300 more than the debt');
  await page.locator('#dlgSave').click();
  await expect(page.locator('#dlgError')).toContainText('more than the debt');
});

test('equal parts say how much per month and when the last payment is', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), []);
  await page.locator('#tab-plan').click();
  await page.locator('#kindTabs [data-kind="debt"]').click();
  await page.locator('#addBtn').click();
  await page.locator('#f-amount').fill('900');
  await page.locator('#dlg').getByText('In parts', { exact: true }).first().click();
  await setPick(page.locator('#f-when'), plusMonths(1));
  await page.locator('#f-parts').fill('3');
  await expect(page.locator('#debtEqCalc')).toContainText('€300 per month, last payment in');
});

test('a loan whose money comes in adds money in that month in Month details', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), [{ id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 25 }]);
  await page.locator('#tab-plan').click();
  await page.locator('#kindTabs [data-kind="loan"]').click();
  await page.locator('#addBtn').click();
  await page.locator('#f-name').fill('Car loan');
  await page.locator('#f-payment').fill('300');
  await page.locator('#f-balance').fill('9000');
  await page.locator('#f-rate').fill('5');
  await expect(page.locator('#f-recvWhen')).toBeHidden();
  await page.locator('#f-recv').check();
  await setPick(page.locator('#f-recvWhen'), thisMonth() + '-28');
  await page.locator('#dlgSave').click();
  await expect(page.locator('#dlg')).toBeHidden();
  await expect.poll(async () => ((await (await request.get('/api/plan')).json()).items.find(i => i.id !== 'sal') || {}).received, { timeout: 10000 }).toEqual({ month: thisMonth(), day: 28, amount: 9000 });
  await page.locator('#tab-overview').click();
  await expect(page.locator('#monthCard')).toBeVisible();

  await expect(page.locator('#monthCard')).toContainText('Car loan (loan paid out)');
});
