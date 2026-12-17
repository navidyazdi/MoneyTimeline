// 0.26.1 (asked 2026-11-15): Income & costs, One-time shows the amount instead of an In / out column; Month by month uses the
// whole width of a wide screen; hovering an item's name there shows the ? cursor and "Double-click to edit".
const { test, expect } = require('./fixtures');

const ym = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
const thisMonth = () => ym(new Date());
const plusMonths = k => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + k); return ym(d); };
const payload = (settings, items) => ({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings, items, scenarios: [], actuals: { txns: [], rules: [] } });
async function usePlan(page, request, items) {
  const r = await request.put('/api/plan', { data: payload({ startMonth: thisMonth(), horizon: 36, openingCurrent: 1000 }, items) });
  expect(r.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.locator('#sync')).toContainText('Saved');
}
const ITEMS = [
  { id: 's', kind: 'income', name: 'Salary', amount: 3000, day: 25 },
  { id: 'o1', kind: 'once', dir: 'in', name: 'Bonus', amount: 2000, month: plusMonths(1), day: 10 },
  { id: 'o2', kind: 'once', dir: 'out', name: 'Sofa', amount: 900, month: plusMonths(2), day: 20, category: 'Furniture & home' },
];

test('One-time in Income & costs: no In / out column, the signed amount right after the name', async ({ page, request }) => {
  await usePlan(page, request, ITEMS);
  await page.locator('#tab-plan').click();
  await page.locator('[data-action="kind"][data-kind="once"]').click();
  const heads = (await page.locator('#itemsTable thead th').allTextContents()).map(t => t.trim());
  expect(heads.some(h => /In \/ out/.test(h))).toBeFalsy();
  expect(heads.findIndex(h => /^Amount/.test(h))).toBe(heads.findIndex(h => /^Name/.test(h)) + 1);
  await expect(page.locator('#itemsTable tr', { hasText: 'Bonus' }).locator('td.num')).toContainText('+');
  await expect(page.locator('#itemsTable tr', { hasText: 'Sofa' }).locator('td.num')).toContainText('−');
});

test('Month by month takes the whole width of a wide screen', async ({ page, request }) => {
  await page.setViewportSize({ width: 2400, height: 1000 });
  await usePlan(page, request, ITEMS);
  await page.locator('#tab-months').click();
  const main = await page.locator('#main').boundingBox();
  expect(main.width).toBeGreaterThan(1900);   // the rest of the app stays at 1680 at most
  const wrap = await page.locator('#ledgerWrap').boundingBox();
  expect(wrap.width).toBeGreaterThan(1800);
  // other pages keep their width
  await page.locator('#tab-plan').click();
  expect((await page.locator('#main').boundingBox()).width).toBeLessThanOrEqual(1680);
});

test('Month by month: an item name shows the ? cursor and says a double-click edits it', async ({ page, request }) => {
  await usePlan(page, request, ITEMS);
  await page.locator('#tab-months').click();
  await page.locator('#ledgerItems').check({ force: true });
  const name = page.locator('#ledger tr.item', { hasText: 'Salary' }).locator('th');
  await expect(name).toHaveAttribute('title', 'Double-click to edit');
  await name.hover();
  expect(await name.evaluate(el => getComputedStyle(el).cursor)).toBe('help');
  await name.dblclick();
  await expect(page.locator('#dlg')).toBeVisible();
  await expect(page.locator('#dlg')).toContainText('Edit income');
});
