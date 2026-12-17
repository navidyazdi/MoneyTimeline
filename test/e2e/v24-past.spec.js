// 0.24: past one-time items are hidden in Income & costs (a box shows them), and Month details marks today.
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

// the Month details test needs a day that is neither the 1st nor the last of the month
const today = new Date().getDate();
const dim = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).getDate();
const mid = today > 1 && today < dim;
const m = d => d.getFullYear() + '-' + pad(d.getMonth() + 1);
const monthsFrom = n => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + n); return m(d); };

test('past one-time items are hidden until the box is ticked, and the choice survives a reload', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST({ startMonth: monthsFrom(-1) }), [
    { id: 'o1', kind: 'once', dir: 'out', name: 'Old bill', amount: 50, month: monthsFrom(-1), day: 3 },
    { id: 'o2', kind: 'once', dir: 'out', name: 'Next bill', amount: 60, month: monthsFrom(2), day: 5 },
    { id: 'o3', kind: 'once', dir: 'in', name: 'Gift', amount: 70, month: monthsFrom(3), day: 5 }]);
  await page.locator('#tab-plan').click();   // the kind tabs are on Income & costs
  await page.locator('[data-action="kind"][data-kind="once"]').first().click();
  const rows = page.locator('#itemsTable tbody tr:not(.grp-row):not(.sec-row)');
  await expect(rows).toHaveCount(2);
  await expect(page.locator('#itemsTable')).not.toContainText('Old bill');
  await expect(page.locator('.once-past-box')).toContainText('Show past items (1)');
  await expect(page.locator('[data-action="kind"][data-kind="once"] .count')).toHaveText('3');
  await page.locator('#oncePast').check();
  await expect(rows).toHaveCount(3);
  await expect(page.locator('#itemsTable tr.once-past')).toContainText('Old bill');
  await page.reload();
  await expect(page.locator('#sync .st-text')).not.toHaveText('Connecting…');
  await page.locator('#tab-plan').click();   // the kind tabs are on Income & costs
  await page.locator('[data-action="kind"][data-kind="once"]').first().click();
  await expect(page.locator('#oncePast')).toBeChecked();
  await expect(page.locator('#itemsTable')).toContainText('Old bill');
});

test('Month details marks today in the day view and fades what has passed in the type view', async ({ page, request }) => {
  test.skip(!mid, 'needs a day that is neither the 1st nor the last of the month');
  await usePrefs(page);
  await usePlan(page, request, ST(), [
    { id: 'p1', kind: 'once', dir: 'out', name: 'Done thing', amount: 40, month: thisMonth(), day: today - 1 },
    { id: 'p2', kind: 'once', dir: 'out', name: 'Coming thing', amount: 45, month: thisMonth(), day: today + 1 }]);
  const card = page.locator('#monthCard');
  await card.scrollIntoViewIfNeeded();
  // type view: the past one is faded, the coming one not
  await expect(card.locator('.mc-row', { hasText: 'Done thing' })).toHaveClass(/mc-past/);
  await expect(card.locator('.mc-row', { hasText: 'Done thing' })).toHaveAttribute('title', 'Already past');
  await expect(card.locator('.mc-row', { hasText: 'Coming thing' })).not.toHaveClass(/mc-past/);
  // day view: the line sits between them
  await card.getByText('By day', { exact: true }).click();
  const line = card.locator('.dl-today');
  await expect(line).toHaveCount(1);
  await expect(line).toContainText('Today');
  const y = async loc => (await loc.boundingBox()).y;
  const yDone = await y(card.locator('.dl-row', { hasText: 'Done thing' }));
  const yLine = await y(line);
  const yNext = await y(card.locator('.dl-row', { hasText: 'Coming thing' }));
  expect(yDone).toBeLessThan(yLine);
  expect(yLine).toBeLessThan(yNext);
});
