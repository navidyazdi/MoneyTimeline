// 0.29: an icon (emoji) per category: the app's own, a guess from the name, or yours (state.js catIcon, engine catIconFor).
const { test, expect } = require('./fixtures');

const pad = n => String(n).padStart(2, '0');
const thisMonth = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };
const payload = (settings, items) => ({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings, items, scenarios: [], actuals: { txns: [], rules: [] } });
const usePrefs = page => page.addInitScript(p => { if (!localStorage.getItem('money-timeline-prefs')) localStorage.setItem('money-timeline-prefs', JSON.stringify(p)); localStorage.setItem('money-timeline-fullscreen-tip', String(Date.now() + 864e5)); }, { tourOffered: true, language: 'en' });
const ITEMS = [
  { id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24 },
  { id: 'rent', kind: 'expense', name: 'My rent', amount: 1200, day: 1, category: 'Housing' },
  { id: 'dog', kind: 'expense', name: 'Dog food', amount: 60, category: 'Pets' },
];

test('category icons: shown in Income & costs, Month by month and Cash flow; change one, or have none', async ({ page, request }) => {
  await usePrefs(page);
  expect((await request.put('/api/plan', { data: payload({ startMonth: thisMonth(), startDay: 1, horizon: 12, openingCurrent: 2000 }, ITEMS) })).ok()).toBeTruthy();
  await page.goto('/#plan');
  await page.locator('[data-action="kind"][data-kind="expense"]').click();
  await expect(page.locator('#itemsTable tr', { hasText: 'My rent' }).locator('.cat-ico')).toHaveText('🏠');
  await expect(page.locator('#itemsTable tr', { hasText: 'Dog food' }).locator('.cat-ico')).toHaveText('🐾');   // a guess from the name
  // change it in Categories
  await page.locator('[data-action="kind"][data-kind="categories"]').click();
  const btn = page.locator('.cat-ico-btn[data-cat="Housing"]');
  await expect(btn).toHaveText('🏠');
  await btn.click();
  await page.locator('.ico-opt', { hasText: '🛋️' }).click();
  await expect(btn).toHaveText('🛋️');
  // your own emoji, typed
  await page.locator('.cat-ico-btn[data-cat="Pets"]').click();
  await page.locator('#catIconOwn').fill('🐕');
  await page.locator('#catIconOwn').press('Enter');
  await expect(page.locator('.cat-ico-btn[data-cat="Pets"]')).toHaveText('🐕');
  // saved with the plan
  await expect.poll(async () => ((await (await request.get('/api/plan')).json()).settings.categories || {}).icons).toEqual({ Housing: '🛋️', Pets: '🐕' });
  // everywhere else too
  await page.locator('#tab-months').click();
  await page.locator('#view-months label', { hasText: 'Expand all' }).click();
  await expect(page.locator('#view-months .cat-ico', { hasText: '🛋️' }).filter({ visible: true }).first()).toBeVisible();
  await page.locator('#tab-flow').click();
  await expect(page.locator('#cfBody .cf-node', { hasText: 'Housing' }).locator('.cf-ico')).toContainText('🛋️');
  // none, and back to the suggested one
  await page.locator('#tab-plan').click();
  await page.locator('.cat-ico-btn[data-cat="Housing"]').click();
  await page.locator('[data-action="cat-icon-set"]', { hasText: 'No icon' }).click();
  await expect(page.locator('.cat-ico-btn[data-cat="Housing"] .cat-ico-none')).toBeVisible();
  await page.locator('.cat-ico-btn[data-cat="Housing"]').click();
  await page.locator('[data-action="cat-icon-reset"]').click();
  await expect(page.locator('.cat-ico-btn[data-cat="Housing"]')).toHaveText('🏠');
});
