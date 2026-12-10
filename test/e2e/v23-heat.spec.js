// 0.23: the heatmap on the Month details rows (small icon button, remembered per browser).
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
const SAL = { id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24 };
const RENT = { id: 'rent', kind: 'expense', name: 'Rent', amount: 1200, day: 1 };
const GYM = { id: 'gym', kind: 'expense', name: 'Gym', amount: 20, day: 5 };
const FOOD = { id: 'food', kind: 'expense', name: 'Insurance', amount: 300, day: 10 };
const INC = n => [1, 2, 3, 4].slice(0, n).map(k => ({ id: 'inc' + k, kind: 'income', name: 'Job ' + k, amount: 500 * k, day: 20 + k }));

const btn = page => page.locator('#monthCard [data-action="mc-heat"]');
// 0.25.1: the heatmap is only in the By day view (rows .dl-row)
const row = (page, name) => page.locator('#monthCard .dl-row', { hasText: name });
const byDay = page => page.locator('#monthCard .mc-view label', { hasText: 'By day' }).click();
const tint = async loc => (await loc.first().evaluate(el => getComputedStyle(el).backgroundColor));
const open = async (page, name) => { const d = page.locator('#monthCard details', { hasText: 'items' }); if (await d.count()) await d.first().evaluate(el => { el.open = true; }); };

test('heatmap: off by default and only in the By day view, a click tints the rows by amount, income stays plain with fewer than 4 incomes', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), [...INC(1), RENT, GYM, FOOD]);
  await expect(page.locator('#monthCard .mc-view')).toBeVisible();
  await expect(btn(page)).toHaveCount(0);   // not in the By type view
  await byDay(page);
  await expect(btn(page)).toBeVisible();
  await expect(btn(page)).toHaveAttribute('aria-pressed', 'false');
  await open(page);
  await expect(page.locator('#monthCard [data-heat]')).toHaveCount(0);
  await btn(page).click();
  await expect(btn(page)).toHaveAttribute('aria-pressed', 'true');
  await open(page);
  await expect(row(page, 'Rent')).toHaveAttribute('data-heat', 'out');
  expect(await tint(row(page, 'Rent'))).not.toBe(await tint(row(page, 'Gym')));
  await expect(row(page, 'Job 1')).not.toHaveAttribute('data-heat', /.+/);
});

test('heatmap: with 4 incomes they are tinted green, and the choice survives a reload', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), [...INC(4), RENT, GYM]);
  await byDay(page);
  await btn(page).click();
  await expect(btn(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(row(page, 'Job 4')).toHaveAttribute('data-heat', 'in');
  await page.reload();
  await expect(page.locator('#sync .st-text')).not.toHaveText('Connecting…');
  await byDay(page);
  await expect(btn(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(row(page, 'Job 4')).toHaveAttribute('data-heat', 'in');
  await btn(page).click();
  await expect(btn(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#monthCard [data-heat]')).toHaveCount(0);
});
