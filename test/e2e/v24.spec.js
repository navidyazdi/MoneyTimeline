// 0.24: the money rhythm line, the day arrows on the month's first card, the amount on the day-by-day chart,
// the days below zero in red (Upcoming and the date picker), and a loan that started before the plan.
const { test, expect } = require('./fixtures');

const pad = n => String(n).padStart(2, '0');
const thisMonth = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };
const payload = (settings, items, extra) => Object.assign({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings, items, scenarios: [], actuals: { txns: [], rules: [] } }, extra || {});
async function usePlan(page, request, settings, items, extra) {
  const r = await request.put('/api/plan', { data: payload(settings, items, extra) });
  expect(r.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.locator('#sync .st-text')).not.toHaveText('Connecting…');
}
const usePrefs = (page, more) => page.addInitScript(more => { if (!localStorage.getItem('money-timeline-prefs')) localStorage.setItem('money-timeline-prefs', JSON.stringify(Object.assign({ tourOffered: true, language: 'en', updateCheck: false }, more || {}))); localStorage.setItem('money-timeline-fullscreen-tip', String(Date.now() + 864e5)); }, more || {});
const ST = o => Object.assign({ startMonth: thisMonth(), startDay: 1, horizon: 12, openingCurrent: 2000, openingSavings: 1000 }, o || {});

test('the month details say which day you earn and spend the most', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), [
    { id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24 },
    { id: 'rent', kind: 'expense', name: 'Rent', amount: 1200, day: 1 }]);
  const line = page.locator('#monthCard .mc-rhythm');
  await expect(line).toContainText('You earn the most around the 24th');
  await expect(line).toContainText('spend the most around the 1st');
});

test('the arrows on the first card go to the day after and the day before', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), [
    { id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24 },
    { id: 'rent', kind: 'expense', name: 'Rent', amount: 1200, day: 1 }]);
  const dim = await page.evaluate(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); });
  const label = page.locator('#snap .kpi.lead .kpi-label');
  const prev = page.locator('#snap .kpi.lead .day-nav.prev');
  await expect(label).toContainText('Balance at the end of');
  await page.locator('#snap .kpi.lead .day-nav.next').click();
  await expect(label).toContainText(/Balance on 1 /);
  await prev.click();
  await expect(label).toContainText(new RegExp('Balance on ' + dim + ' '));
  await prev.click();
  await expect(label).toContainText(new RegExp('Balance on ' + (dim - 1) + ' '));
  // keep going back: at the first day of the plan the button is disabled
  for (let k = 0; k < 40 && await prev.isEnabled(); k++) await prev.click();
  await expect(prev).toBeDisabled();
  await expect(label).toContainText(/Balance on 1 /);
});

test('the day by day window shows the date and amount on the chart', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST({ horizon: 6, openingCurrent: 1000, openingSavings: 0 }), [
    { id: 'sal', kind: 'income', name: 'Salary', amount: 2000, day: 25 },
    { id: 'rent', kind: 'expense', name: 'Rent', amount: 1900, day: 1 }]);
  await page.locator('.kpi-low').scrollIntoViewIfNeeded();
  await page.locator('.kpi-low').click();
  await expect(page.locator('#dayDlg')).toBeVisible();
  const chart = page.locator('#dayChart');
  await expect(chart.locator('svg.day-svg')).toBeVisible();
  // the lowest day is chosen: its label is already on the chart
  await expect(page.locator('#dayChart .day-label')).toHaveCount(1);
  const b = await chart.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  const text = page.locator('#dayChart .day-label text');
  await expect(text).toContainText('€');
  await expect(text).toContainText(/\d/);
  // away from the chart the label shows the chosen day again
  await page.mouse.move(2, 2);
  await expect(page.locator('#dayChart .day-label')).toHaveCount(1);
  await expect(page.locator('#dayChart .day-label text')).toContainText('€');
});

test('below zero shows in red in Upcoming and in the date picker', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST({ openingCurrent: 100, openingSavings: 0 }), [
    { id: 'rent', kind: 'expense', name: 'Rent', amount: 500, day: 2 }]);
  const short = page.locator('.ev.ev-short');
  await expect(short.first()).toBeVisible();
  await expect(short.first()).toContainText('Shortfall');
  // the picker closes when the page scrolls: scroll first, and click again if the scroll into view came late
  // (the test failed now and then under load, also before 0.25.4)
  const picker = page.locator('.picker');
  await page.locator('#vbPick').scrollIntoViewIfNeeded();
  await expect(async () => {
    if (!(await picker.isVisible())) await page.locator('#vbPick').click();
    await expect(picker).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 8000 });
  expect(await picker.locator('.pk-cell.neg').count()).toBeGreaterThan(0);
  await expect(picker.locator('.pk-cell[data-iso="' + thisMonth() + '-01"]')).not.toHaveClass(/neg/);
  await expect(picker.locator('.pk-cell[data-iso="' + thisMonth() + '-02"]')).toHaveClass(/neg/);
});

test('a loan that started last year counts what is still owed at the start of the plan', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), [{ id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 25 }]);
  await page.locator('#tab-plan').click();
  await page.locator('#kindTabs [data-kind="loan"]').click();
  await page.locator('#addBtn').click();
  await page.locator('#f-name').fill('Car loan');
  await page.locator('#f-payment').fill('300');
  await page.locator('#f-balance').fill('9000');
  await page.locator('#f-rate').fill('5');
  // the first payment, 13 months before this month: typed as MM/YYYY in the box next to the picker button
  const ym = await page.evaluate(() => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 13); return String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear(); });
  const typed = page.locator('#f-start').locator('xpath=preceding-sibling::input[contains(@class,"pick-type")]');
  await typed.fill(ym);
  await typed.press('Enter');
  await page.locator('#dlg').getByText('At the first payment', { exact: true }).click();
  await expect(page.locator('#loanCalc')).toContainText('Still owed at the start of your plan');
  await page.locator('#dlgSave').click();
  await expect(page.locator('#dlg')).toBeHidden();
  await page.locator('#tab-overview').click();
  const car = page.locator('#payoffCard .po', { hasText: 'Car loan' });
  await expect(car).toBeVisible();
  await expect(car).not.toContainText('€9,000 of');
});
