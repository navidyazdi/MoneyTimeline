// 0.22: messages you can dismiss, the month snapshot's current account and debt link, the Lowest point card and the
// safety cushion in days, tooltips on the What if and Net worth charts, the commas in What if, the note window that
// stays open, and the flip clock. The list search: v22-search.spec.js.
const { test, expect } = require('./fixtures');

const pad = n => String(n).padStart(2, '0');
const thisMonth = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };
const inDays = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const payload = (settings, items, extra) => Object.assign({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings, items, scenarios: [], actuals: { txns: [], rules: [] } }, extra || {});
async function usePlan(page, request, settings, items, extra) {
  const r = await request.put('/api/plan', { data: payload(settings, items, extra) });
  expect(r.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.locator('#sync .st-text')).not.toHaveText('Connecting…');
}
const usePrefs = (page, more) => page.addInitScript(more => { if (!localStorage.getItem('money-timeline-prefs')) localStorage.setItem('money-timeline-prefs', JSON.stringify(Object.assign({ tourOffered: true, language: 'en', updateCheck: false }, more || {}))); localStorage.setItem('money-timeline-fullscreen-tip', String(Date.now() + 864e5)); }, more || {});
const ST = o => Object.assign({ startMonth: thisMonth(), startDay: 1, horizon: 12, openingCurrent: 2000, openingSavings: 1000 }, o || {});
const SAL = { id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24 };
const RENT = { id: 'rent', kind: 'expense', name: 'Rent', amount: 1200, day: 1 };
const MORTGAGE = { id: 'mort', kind: 'loan', name: 'Mortgage', mode: 'linear', balance: 120000, rate: 0, start: thisMonth(), end: '2099-12', day: 1, excludeDebt: true };
const kpi = (page, label) => page.locator('#snap .kpi', { hasText: label });

test('a message can be dismissed: the on track message stays away after a reload, until it says something new', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), [SAL, RENT]);
  const verdict = page.locator('#verdict');
  await expect(verdict).toBeVisible();
  await expect(verdict).toContainText('On track');
  await verdict.locator('.banner-x').click();
  await expect(verdict).toBeHidden();
  await page.reload();
  await expect(page.locator('#sync .st-text')).not.toHaveText('Connecting…');
  await expect(page.locator('#overviewBody, #kpis, #snap').first()).toBeAttached();
  await expect(verdict).toBeHidden();
  // the plan changes: the answer is a new one
  await usePlan(page, request, ST(), [SAL, Object.assign({}, RENT, { amount: 3500 })]);
  await expect(verdict).toBeVisible();
  await expect(verdict).toContainText('Not on track');
});

test('the example numbers banner can be dismissed too, and stays away after a reload', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST({ openingCurrent: 0, openingSavings: 0 }), []);
  await page.locator('#welcomeCard [data-action="demo-wizard"]').click();
  await page.locator('#demoDlg [data-action="load-demo"]').click();
  const banner = page.locator('#demoBanner');
  await expect(banner).toBeVisible();
  await banner.locator('.banner-x').click();
  await expect(banner).toHaveCount(0);
  await page.reload();
  await expect(page.locator('#sync .st-text')).not.toHaveText('Connecting…');
  await expect(page.locator('#snap')).toBeAttached();
  await expect(page.locator('#demoBanner')).toHaveCount(0);
});

test('Left over this month shows the current account at the month end, the same as the month details', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), [SAL, RENT]);
  const card = kpi(page, 'Left over this month');
  await expect(card).toBeVisible();
  const sub = card.locator('.kpi-sub', { hasText: 'Current account at month end:' });
  await expect(sub).toBeVisible();
  const amount = (await sub.locator('b').textContent()).trim();
  expect(amount).toMatch(/€/);
  const detail = page.locator('#monthCard .mc-bal', { hasText: 'Current account, end of month' }).locator('b');
  await expect(detail).toHaveText(amount);
});

test('Debt remaining: a link to the chart, and a double-click lists the debts and the loan that is not counted', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), [
    { id: 'd1', kind: 'debt', name: 'Study loan', amount: 4000, plan: 'later' },
    { id: 'd2', kind: 'debt', name: 'Car debt', amount: 1500, plan: 'later' },
    MORTGAGE]);
  const card = kpi(page, 'Debt remaining');
  const link = card.locator('[data-action="debt-chart"]');
  await expect(link).toHaveText('To the chart');   // 0.23: a small button at the bottom of the card
  await link.click();
  await expect(page.locator('.widget[data-w="debtchart"]')).toBeInViewport();
  await page.evaluate(() => window.scrollTo(0, 0));
  await card.locator('.kpi-value[data-x*="debt"]').click({ clickCount: 2 });
  await expect(page.locator('#askDlg')).toBeVisible();
  await expect(page.locator('#askTitle')).toHaveText('Debt remaining breakdown');
  const body = page.locator('#askBody');
  await expect(body).toContainText('Study loan');
  await expect(body).toContainText('Car debt');
  await expect(body).toContainText('€5,500');
  await expect(body).toContainText('Not counted: left out of debt totals');
  await expect(body.locator('.x-undated')).toContainText('Mortgage');
});

test('Lowest point: the amount, the day and a small chart; a click selects that day', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST({ openingCurrent: 1000, openingSavings: 0 }),
    [{ id: 'rent', kind: 'expense', name: 'Rent', amount: 1900, day: 1 }, { id: 'sal', kind: 'income', name: 'Salary', amount: 2000, day: 25 }]);
  const card = page.locator('.kpi-low');
  await expect(card).toBeVisible();
  await expect(card).toContainText('Lowest point');
  await expect(card).toContainText(/[−-]€900/);
  await expect(card).toContainText(/on 1(?!\d)\D/);
  await expect(card.locator('svg.low-spark')).toBeAttached();
  // 0.23: a click opens the day-by-day window around it; Show this day goes to that day
  await card.click();
  await expect(page.locator('#dayDlg')).toBeVisible();
  await page.locator('#dayDlg [data-action="day-show"]').click();
  await expect(page.locator('#snap .kpi.lead .kpi-label')).toContainText('Balance on');
});

test('the safety cushion under a month is shown in days; No savings when there are none', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST({ openingCurrent: 300, openingSavings: 0 }), [{ id: 'costs', kind: 'expense', name: 'Costs', amount: 1500, day: 1 }]);
  const cushion = page.locator('.kpi', { hasText: 'Safety cushion at the start' });
  await expect(cushion).toBeVisible();
  await expect(cushion.locator('.kpi-value')).toHaveText('6 days');
  await expect(page.locator('#snap')).toContainText('No savings');
});

test('What if: hovering the chart shows the numbers under the mouse; moving away hides them', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), [SAL, RENT]);
  const svg = page.locator('#wiChart svg');
  await svg.scrollIntoViewIfNeeded();
  const box = await svg.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.move(box.x + box.width / 2 + 3, box.y + box.height / 2);
  await expect(page.locator('#tip')).toBeVisible();
  await expect(page.locator('#tip')).toContainText('Your plan');
  await page.mouse.move(5, 5);
  await expect(page.locator('#tip')).toBeHidden();
});

test('Net worth: hovering the chart shows the numbers under the mouse; moving away hides them', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), [SAL, RENT, { id: 'h', kind: 'asset', name: 'Home', amount: 100000 }]);
  const svg = page.locator('#nwChart svg');
  await svg.scrollIntoViewIfNeeded();
  const box = await svg.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.move(box.x + box.width / 2 + 3, box.y + box.height / 2);
  await expect(page.locator('#tip')).toBeVisible();
  await expect(page.locator('#tip')).toContainText('Net worth');
  await page.mouse.move(5, 5);
  await expect(page.locator('#tip')).toBeHidden();
});

test('What if with two items left out and Your last changes: no stray commas', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), [SAL, RENT, { id: 'gym', kind: 'expense', name: 'Gym', amount: 40, day: 5 }]);
  await page.locator('#wiDrop').scrollIntoViewIfNeeded();
  await page.locator('#wiDrop').selectOption('rent');
  await page.locator('#wiDrop').selectOption('gym');
  const drops = page.locator('#wiDrops');
  await expect(drops).toContainText('Rent');
  await expect(drops).toContainText('Gym');
  expect(await drops.textContent()).not.toContain(',');
  await page.locator('#wiIncome').fill('10');
  await expect(page.locator('#wiLegend .key')).toHaveCount(2);
  expect(await page.locator('#wiLegend').textContent()).not.toContain(',');
  // a change in the plan, so there is something under "Your last changes"
  await page.locator('[data-action="add-menu"]').first().click();
  await page.locator('.menu-item[data-id="expense"]').click();
  await page.locator('#f-name').fill('Phone');
  await page.locator('#f-amount').fill('25');
  await page.locator('#dlgSave').click();
  await expect(page.locator('#dlg')).toBeHidden();
  const rows = page.locator('#recentList li');
  await expect(rows.first()).toBeVisible();
  for (const t of await rows.allTextContents()) expect(t.trim()).not.toMatch(/^,/);
  for (const t of await rows.locator('.chg-text').allTextContents()) expect(t.trim()).not.toMatch(/^,/);
});

test('the quick note window stays open on a click outside while a note is being typed, and closes when the box is empty', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), [SAL, RENT]);
  await page.locator('#noteBtn').click();
  await expect(page.locator('#noteDlg')).toBeVisible();
  await page.locator('#noteText').fill('Dentist bill next month');
  await page.waitForTimeout(700);   // a click right after the window opened is ignored
  await page.mouse.click(5, 5);
  await page.waitForTimeout(500);
  await expect(page.locator('#noteDlg')).toBeVisible();
  await expect(page.locator('#noteText')).toHaveValue('Dentist bill next month');
  await page.locator('#noteForm button[type="submit"]').click();
  await expect(page.locator('#noteText')).toHaveValue('');
  await page.mouse.click(5, 5);
  await expect(page.locator('#noteDlg')).toBeHidden();
});

test('the flip clock: digits that flip, and the seconds keep counting', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), [SAL, RENT, { id: 'trip', kind: 'event', name: 'City trip', type: 'trip', start: inDays(2) }]);
  const item = page.locator('#countdownCard .cd-item', { hasText: 'City trip' });
  await expect(item).toBeVisible();
  await expect(item.locator('.cd-u').first()).toBeVisible();
  expect(await item.locator('.cd-u').count()).toBeGreaterThan(1);
  await expect(item.locator('.cd-u[data-u="s"] .fd').first()).toBeAttached();
  const before = await item.locator('.cd-u[data-u="s"] b').textContent();
  await page.waitForTimeout(1200);
  await expect(item.locator('.cd-u[data-u="s"] b')).not.toHaveText(before);
});
