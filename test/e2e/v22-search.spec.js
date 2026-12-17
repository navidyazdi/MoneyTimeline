// 0.22: a search box on every data list with more than 4 rows (listsearch.js).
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
const cost = (id, name, amount) => ({ id, kind: 'expense', name, amount, day: 3, category: 'Groceries' });
const NAMES = [['c1', 'Café Zürich', 40], ['c2', 'Gym', 30], ['c3', 'Gym towels', 5], ['c4', 'Rent', 1200], ['c5', 'Water', 20], ['c6', 'Insurance', 90]];
const goTo = (page, tab) => page.evaluate(t => { location.hash = '#' + t; }, tab);
const planTab = async page => { await goTo(page, 'plan'); await page.locator('[data-action="kind"][data-kind="expense"]').click(); };

test('Income & costs: the search box shows from 5 rows, filters by every word, ignores accents, says n of m and Esc clears', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), NAMES.map(n => cost(...n)));
  await planTab(page);
  const box = page.locator('.lsearch[data-ls="plan-expense"] input');
  await expect(box).toBeVisible();
  await box.fill('gym');
  await expect(page.locator('#itemsTable tbody tr:visible')).toHaveCount(2);
  await expect(page.locator('.lsearch[data-ls="plan-expense"] .ls-count')).toHaveText('2 of 6');
  await box.fill('gym tow');
  await expect(page.locator('#itemsTable tbody tr:visible')).toHaveCount(1);
  await box.fill('cafe zurich');
  await expect(page.locator('#itemsTable tbody tr:visible')).toHaveCount(1);
  await box.fill('nothing-like-this');
  await expect(page.locator('#itemsTable tbody .ls-none')).toContainText('Nothing matches “nothing-like-this”');
  await box.press('Escape');
  await expect(box).toHaveValue('');
  await expect(page.locator('#itemsTable tbody tr:visible')).toHaveCount(6);
});

test('Income & costs: no search box with 4 rows', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), NAMES.slice(0, 4).map(n => cost(...n)));
  await planTab(page);
  await expect(page.locator('#itemsTable tbody tr')).toHaveCount(4);
  await expect(page.locator('.lsearch')).toHaveCount(0);
});

test('Income & costs: what you typed survives the page redrawing after an edit', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), NAMES.map(n => cost(...n)));
  await planTab(page);
  const box = page.locator('.lsearch[data-ls="plan-expense"] input');
  await box.fill('gym');
  await page.locator('#itemsTable tbody tr:visible [data-action="edit"]').first().click();
  await page.locator('#f-name').fill('Gym plus');
  await page.locator('#dlgSave').click();
  await expect(page.locator('#itemsTable')).toContainText('Gym plus');
  await expect(page.locator('.lsearch[data-ls="plan-expense"] input')).toHaveValue('gym');
  await expect(page.locator('#itemsTable tbody tr:visible')).toHaveCount(2);
  await expect(page.locator('.lsearch[data-ls="plan-expense"] .ls-count')).toHaveText('2 of 6');
});

test('Bank: the transactions list has a search box and finds rows, also those behind Show all', async ({ page, request }) => {
  await usePrefs(page);
  const tx = (id, date, amount, name) => ({ id, date, amount, name, desc: '' });
  const txns = ['Albert Heijn', 'Gym Co', 'Shell', 'Bakker Bart', 'Netflix', 'Zara'].map((n, k) => tx('t' + k, thisMonth() + '-' + pad(1 + k), -10 - k, n))
    .concat([1, 2, 3, 4, 5, 6, 7, 8, 9].map(k => tx('x' + k, thisMonth() + '-' + pad(10 + k), -3, 'Filler ' + k)));
  await usePlan(page, request, ST(), [], { actuals: { txns, rules: [] } });
  await goTo(page, 'actuals');
  const box = page.locator('.lsearch[data-ls="bank-txns"] input');
  await expect(box).toBeVisible();
  await box.fill('netflix');
  await expect(page.locator('#actualsBody .tl-tx:visible')).toHaveCount(1);
  await expect(page.locator('.lsearch[data-ls="bank-txns"] .ls-count')).toHaveText('1 of 15');
  await box.fill('qqq');
  await expect(page.locator('#actualsBody .ls-none')).toContainText('Nothing matches “qqq”');
  await box.press('Escape');
  await expect(page.locator('#actualsBody .tl-tx:visible').first()).toBeVisible();
});
