// 0.28: Cash flow, where the money goes (src/app/cashflow.js; the numbers: engine flowBetween and flowTree).
const { test, expect } = require('./fixtures');

const pad = n => String(n).padStart(2, '0');
const thisMonth = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };
const nextMonth = () => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + 1); return { iso: d.getFullYear() + '-' + pad(d.getMonth() + 1), days: new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate() }; };
const payload = (settings, items) => ({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings, items, scenarios: [], actuals: { txns: [], rules: [] } });
async function usePlan(page, request, items) {
  const r = await request.put('/api/plan', { data: payload({ startMonth: thisMonth(), startDay: 1, horizon: 24, openingCurrent: 2000 }, items || ITEMS) });
  expect(r.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.locator('#sync .st-text')).not.toHaveText('Connecting…');
}
const usePrefs = (page, lang) => page.addInitScript(p => { if (!localStorage.getItem('money-timeline-prefs')) localStorage.setItem('money-timeline-prefs', JSON.stringify(p)); localStorage.setItem('money-timeline-fullscreen-tip', String(Date.now() + 864e5)); }, { tourOffered: true, language: lang || 'en' });
const ITEMS = [
  { id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24 },
  { id: 'rent', kind: 'expense', name: 'My rent', amount: 1200, day: 1, category: 'Housing' },
  { id: 'groc', kind: 'expense', name: 'Weekly shopping', amount: 400, category: 'Groceries' },
  { id: 'sv', kind: 'saving', name: 'To savings', amount: 500, day: 25 },
];
const kpi = (page, label) => page.locator('#cfKpis .kpi', { has: page.locator('.kpi-label', { hasText: label }) }).locator('.kpi-value');
const node = (page, name) => page.locator('#cfBody .cf-node', { has: page.locator('.cf-name', { hasText: name }) });
const openFlow = async page => { await page.locator('#tab-flow').click(); await expect(page.locator('#cfBody .cf-svg')).toBeVisible(); };

test('Cash flow: this month by default, the totals of Month by month, a chart from income to the items, and the list', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request);
  await openFlow(page);
  await expect(page).toHaveURL(/#flow$/);
  await expect(page.locator('#pageTitle')).toHaveText('Cash flow');
  await expect(page.locator('.cf-label')).toHaveText(new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' }).format(new Date()));
  await expect(kpi(page, 'Money in')).toHaveText('€3,000');
  await expect(kpi(page, 'Money out')).toHaveText('€1,600');
  await expect(kpi(page, 'In minus out')).toHaveText('+€1,400');
  await expect(kpi(page, 'Savings rate')).toHaveText('47%');
  for (const n of ['Salary', 'Money in', 'Saved', 'Housing', 'My rent', 'Groceries', 'Weekly shopping']) await expect(node(page, n)).toHaveCount(1);
  // what you keep, per account: 500 to savings, the rest stays on the current account
  await expect(node(page, 'Savings')).toHaveAttribute('aria-label', 'Savings: €500');
  await expect(node(page, 'Current account')).toHaveAttribute('aria-label', 'Current account: €900');
  await expect(page.locator('.cf-list')).toContainText('My rent');
  await expect(page.locator('.cf-list li', { hasText: 'Housing' })).toContainText('40%');
  // the first month can't go back
  await expect(page.locator('[data-action="cf-step"][data-d="-1"]')).toBeDisabled();
});

test('Cash flow periods: next month, quarter, year, the whole plan and your own dates', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request);
  await openFlow(page);
  await page.locator('[data-action="cf-step"][data-d="1"]').click();
  await expect(page.locator('[data-action="cf-step"][data-d="-1"]')).toBeEnabled();
  await expect(kpi(page, 'Money out')).toHaveText('€1,600');
  await page.locator('.cf-per label', { hasText: 'Quarter' }).click();
  await expect(page.locator('.cf-label')).toHaveText(/^Q[1-4] \d{4}$/);
  await page.locator('.cf-per label', { hasText: 'Whole plan' }).click();
  await expect(kpi(page, 'Money in')).toHaveText('€72,000');
  await expect(kpi(page, 'Money out')).toHaveText('€38,400');
  await expect(page.locator('[data-action="cf-step"]')).toHaveCount(0);
  // By type: regular costs with the categories in them
  await page.locator('.cf-view label', { hasText: 'By type' }).click();
  await expect(node(page, 'Regular costs')).toHaveCount(1);
  await expect(node(page, 'Housing')).toHaveCount(1);
  await expect(node(page, 'My rent')).toHaveCount(0);
  await page.locator('.cf-view label', { hasText: 'By category' }).click();
  // your own dates: the first 10 days of next month have the rent (the 1st) and 10 days of shopping, no salary yet
  await page.locator('.cf-per label', { hasText: 'Custom' }).click();
  await expect(page.locator('#cfFrom')).toBeVisible();
  const nm = nextMonth();
  const setPick = (id, v) => page.locator(id).evaluate((b, v) => { b.value = v; b.dispatchEvent(new Event('change', { bubbles: true })); }, v);
  await setPick('#cfFrom', nm.iso + '-01');
  await setPick('#cfTo', nm.iso + '-10');
  await expect(kpi(page, 'Money in')).toHaveText('€0');
  await expect(kpi(page, 'Money out')).toHaveText('€' + (1200 + Math.round(400 * 10 / nm.days)).toLocaleString('en-US'));
  // before the plan: said plainly, and the part inside the plan is shown
  await setPick('#cfFrom', '2001-01-01');
  await expect(page.locator('.cf-note')).toContainText('Your plan runs from');
});

test('Cash flow chart: pointing lights the path, double-click opens the item, Hide amounts blurs the money', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request);
  await openFlow(page);
  await node(page, 'My rent').locator('rect').hover();
  await expect(page.locator('#cfBody .cf-svg')).toHaveClass(/lit/);
  await expect(node(page, 'Housing')).toHaveClass(/on/);
  await expect(node(page, 'Salary')).toHaveClass(/on/);
  await expect(node(page, 'Groceries')).not.toHaveClass(/on/);
  await expect(page.locator('#tip')).toContainText('My rent');
  await node(page, 'My rent').locator('rect').dblclick();
  await expect(page.locator('#dlg')).toBeVisible();
  await expect(page.locator('#dlg input[name="name"]')).toHaveValue('My rent');
  await page.locator('#dlg button', { hasText: 'Cancel' }).click();
  await page.keyboard.press('Alt+h');
  await expect(page.locator('html')).toHaveClass(/hide-amounts/);
  await expect.poll(() => kpi(page, 'Money in').evaluate(el => getComputedStyle(el).filter)).not.toBe('none');
  await expect.poll(() => page.locator('#cfBody .cf-sub').first().evaluate(el => getComputedStyle(el).filter)).not.toBe('none');
  expect(await node(page, 'Housing').locator('.cf-lab').evaluate(el => getComputedStyle(el).filter)).toBe('none');
});

test('Cash flow in Dutch: every word translated, names you typed kept', async ({ page, request }) => {
  await usePrefs(page, 'nl');
  await usePlan(page, request);
  const before = new Set(await page.evaluate(() => MTI18n.missing()));
  await page.locator('#tab-flow').click();
  await expect(page.locator('#pageTitle')).toHaveText('Geldstroom');
  await expect(kpi(page, 'Spaarquote')).toHaveText('47%');
  await expect(node(page, 'Boodschappen')).toHaveCount(1);
  await expect(node(page, 'My rent')).toHaveCount(1);
  for (const per of ['Kwartaal', 'Jaar', 'Hele plan', 'Eigen keuze']) await page.locator('.cf-per label', { hasText: per }).click();
  await page.locator('.cf-view label', { hasText: 'Per soort' }).click();
  const names = new Set(ITEMS.map(i => i.name));
  const left = (await page.evaluate(() => MTI18n.missing())).filter(s => !before.has(s) && !names.has(s) && !/^Q\d/.test(s));
  expect(left).toEqual([]);
});

test('Cash flow on a phone: under More, three columns, the items in the list @phone', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request);
  await page.locator('#tabMore').click();
  await page.locator('.menu-item', { hasText: 'Cash flow' }).click();
  await expect(page.locator('#cfBody .cf-svg')).toBeVisible();
  await expect(page.locator('#tabMore')).toHaveClass(/on/);
  await expect(node(page, 'Housing')).toHaveCount(1);
  await expect(node(page, 'My rent')).toHaveCount(0);
  await expect(page.locator('.cf-list')).toContainText('My rent');
  // nothing wider than the screen
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
