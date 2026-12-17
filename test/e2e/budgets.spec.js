// Budgets on Overview: per category, what you spent this month against your plan, with a bar, the pace, and
// changing a budget right there (engine.js: budgetStatus; src/app/budgets.js).
const { test, expect } = require('./fixtures');

const payload = (settings, items, extra) => Object.assign({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings, items, scenarios: [], actuals: { txns: [], rules: [] } }, extra || {});
async function usePlan(page, request, settings, items, extra) {
  const r = await request.put('/api/plan', { data: payload(settings, items, extra) });
  expect(r.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.locator('#sync .st-text')).not.toHaveText('Connecting…');
}
const saved = async request => (await request.get('/api/plan')).json();
// November's review card is dismissed, so the page starts the same way every time
const usePrefs = (page, lang) => page.addInitScript(p => { if (!localStorage.getItem('money-timeline-prefs')) localStorage.setItem('money-timeline-prefs', JSON.stringify(p)); localStorage.setItem('money-timeline-fullscreen-tip', String(Date.now() + 864e5)); localStorage.setItem('money-timeline-review-dismissed', '["2026-11"]'); }, { tourOffered: true, language: lang, checkinReminder: false });
const at = (page, iso) => page.clock.setFixedTime(new Date(iso + 'T10:00:00'));
// English the page couldn't translate, inside the budgets card (names you typed are left as they are)
const leftovers = page => page.evaluate(() => {
  const miss = new Set(MTI18n.missing()), out = [], el = document.querySelector('#budgetsCard');
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const t = n.nodeValue.replace(/\s+/g, ' ').trim();
    if (t && miss.has(t) && !n.parentElement.closest('[translate="no"]')) out.push(t);
  }
  return out;
});
const ST = { startMonth: '2026-09', startDay: 1, horizon: 24, openingCurrent: 2000, pots: { clo: 40 } };
const ITEMS = [
  { id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24 },
  { id: 'rent', kind: 'expense', name: 'Rent', amount: 1200, day: 1, category: 'Housing' },
  { id: 'gro', kind: 'expense', name: 'Food shopping', amount: 400, category: 'Groceries' },
  { id: 'fun', kind: 'expense', name: 'Eating out', amount: 100, category: 'Going out' },
  { id: 'fun2', kind: 'expense', name: 'Cinema', amount: 50, category: 'Going out' },
  { id: 'clo', kind: 'expense', name: 'Gift pot', amount: 50, category: 'Gifts', pot: true },
];
const T = (id, date, amount, name, cat) => ({ id, date, amount, name, desc: '', cat: cat || '' });
const TXNS = [
  T('d1', '2026-12-01', -1200, 'Landlord BV', 'Housing'), T('d2', '2026-12-03', -150, 'Albert Heijn', 'Groceries'), T('d3', '2026-12-10', -120, 'Albert Heijn', 'Groceries'),
  T('d4', '2026-12-11', 20, 'Albert Heijn refund', 'Groceries'), T('d5', '2026-12-06', -140, 'Pizza place', 'Going out'), T('d6', '2026-12-08', -60, 'Burger bar', 'Going out'),
  T('d7', '2026-12-05', -90, 'Gift shop', 'Gifts'), T('d8', '2026-12-14', -35, 'Some shop', ''),
  T('n1', '2026-11-01', -1200, 'Landlord BV', 'Housing'), T('n2', '2026-11-08', -380, 'Albert Heijn', 'Groceries'),
];
const row = (page, cat) => page.locator(`#budgetsCard .bg-row[data-cat="${cat}"]`);

test('Budgets: a bar per category with what is left and the pace; a category opens its plan and transactions, and Bank', async ({ page, request }) => {
  await usePrefs(page, 'en');
  await at(page, '2026-12-17');
  await usePlan(page, request, ST, ITEMS, { actuals: { txns: TXNS, rules: [] } });
  const card = page.locator('#budgetsCard');
  await expect(card.locator('h2')).toHaveText('Budgets');
  await expect(card.locator('.bg-label')).toHaveText('December 2026');
  await expect(card.locator('.bg-mini')).toContainText('15 days to go');
  await expect(card.locator('.bg-mini')).toContainText('1 category over budget');
  await expect(card.locator('.bg-asof')).toContainText('Your bank goes up to 14 Dec');   // the pace is measured on that day
  // groceries: 250 spent (a refund of 20 lowers it) of 400, faster than spread over the month
  const gro = row(page, 'Groceries');
  await expect(gro.locator('.bg-left')).toHaveText('€150 left to spend');
  await expect(gro.locator('.bg-sub')).toContainText('€250 of €400 spent');
  await expect(gro).toHaveClass(/pace-ahead/);
  await expect(gro.locator('.bg-pace')).toHaveText('A bit ahead of plan');
  await expect(gro.locator('.bg-mark')).toHaveCount(1);
  // red only when over
  await expect(row(page, 'Going out')).toHaveClass(/pace-over/);
  await expect(row(page, 'Going out').locator('.bg-left')).toHaveText('€50 over budget');
  await expect(row(page, 'Housing')).toHaveClass(/pace-ontrack/);
  // the pot: 40 at the start, 50 a month from September: 190 carried over, plus 50 this month
  await expect(row(page, 'Gifts').locator('.bg-sub')).toContainText('€90 of €240 spent');
  await expect(card.locator('.bg-others')).toContainText('Not categorized');
  // open a category: its plan items and transactions
  await gro.locator('.bg-top').click();
  await expect(gro.locator('.bg-top')).toHaveAttribute('aria-expanded', 'true');
  await expect(gro.locator('.bg-more')).toContainText('Food shopping');
  await expect(gro.locator('.bg-more')).toContainText('Albert Heijn refund');
  await expect(gro.locator('.bg-more .bg-list').nth(1).locator('li')).toHaveCount(3);
  await row(page, 'Gifts').locator('.bg-top').click();
  await expect(row(page, 'Gifts').locator('.bg-more')).toContainText('Kept from earlier months: €190');
  await expect(gro.locator('.bg-more')).toHaveCount(0);   // one open at a time
  // to Bank: only that category, in that month
  await row(page, 'Gifts').getByRole('button', { name: 'See them on Bank' }).click();
  await expect(page.locator('#view-actuals')).toBeVisible();
  await expect(page.locator('#actMonth')).toHaveValue('2026-12');
  await expect(page.locator('.bank-only')).toContainText('Only Gifts');
  await expect(page.locator('#actualsBody .tl-tx, #actualsBody tr.tx-row')).toHaveCount(1);
  await page.locator('.bank-only .sc-x').click();
  await expect(page.locator('.bank-only')).toHaveCount(0);
});

test('Budgets: change a budget right there: one item changes the plan; a category with more items gets its own budget', async ({ page, request }) => {
  await usePrefs(page, 'en');
  await at(page, '2026-12-17');
  await usePlan(page, request, ST, ITEMS, { actuals: { txns: TXNS, rules: [] } });
  const gro = row(page, 'Groceries');
  await gro.locator('.bg-top').click();
  await gro.getByRole('button', { name: 'Change budget' }).click();
  await expect(gro.locator('.bg-edit')).toContainText('This changes the item in your plan.');
  await expect(page.locator('#bgAmt')).toBeFocused();
  await page.locator('#bgAmt').fill('450');
  await gro.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#toast')).toContainText('Updated');
  await expect.poll(async () => (await saved(request)).items.find(i => i.id === 'gro').amount).toBe(450);
  await expect(gro.locator('.bg-left')).toHaveText('€200 left to spend');
  // Going out has two items: Change budget sets one budget for the category; the plan stays as it is
  const fun = row(page, 'Going out');
  await fun.locator('.bg-top').click();
  await fun.getByRole('button', { name: 'Change budget' }).click();
  await expect(fun.locator('.bg-edit')).toContainText('Your plan stays as it is.');
  await page.locator('#bgAmt').fill('250');
  await fun.getByRole('button', { name: 'Save' }).click();
  await expect.poll(async () => ((await saved(request)).settings.categories || {}).budgets).toEqual({ 'Going out': 250 });
  expect((await saved(request)).items.find(i => i.id === 'fun').amount).toBe(100);
  await expect(fun.locator('.bg-left')).toHaveText('€50 left to spend');
  await expect(fun).not.toHaveClass(/pace-over/);
  await expect(fun.locator('.bg-more')).toContainText('€250 every month, set by you. Your plan has €150 for it.');
  // and back to the plan
  await fun.getByRole('button', { name: 'Use my plan instead' }).click();
  await expect.poll(async () => ((await saved(request)).settings.categories || {}).budgets).toEqual({});
  await expect(fun.locator('.bg-left')).toHaveText('€50 over budget');
  // a plan item opens its window
  await gro.locator('.bg-top').click();
  await gro.locator('.bg-item').click();
  await expect(page.locator('#dlg')).toBeVisible();
});

test('Budgets: months that ended are final; months to come show the plan; without bank data it says how to get it', async ({ page, request }) => {
  await usePrefs(page, 'en');
  await at(page, '2026-12-17');
  await usePlan(page, request, ST, ITEMS, { actuals: { txns: TXNS, rules: [] } });
  const card = page.locator('#budgetsCard');
  await card.locator('[data-action="bg-step"][data-d="-1"]').click();
  await expect(card.locator('.bg-label')).toHaveText('November 2026');
  await expect(card.locator('.sub')).toContainText('This month is over');
  await expect(row(page, 'Groceries')).toHaveClass(/pace-done/);
  await expect(row(page, 'Groceries').locator('.bg-pace')).toHaveText('Within budget');
  await expect(row(page, 'Groceries').locator('.bg-mark')).toHaveCount(0);
  await expect(card.locator('.bg-mini')).toContainText('Not spent');
  await card.getByRole('button', { name: 'This month' }).click();
  await card.locator('[data-action="bg-step"][data-d="1"]').click();
  await expect(card.locator('.bg-label')).toHaveText('January 2027');
  await expect(card.locator('.sub')).toContainText('Your spending shows once the month starts.');
  await expect(row(page, 'Groceries')).toHaveClass(/pace-future/);
  await expect(row(page, 'Groceries').locator('.bg-left')).toHaveText('€400');
  // no bank data at all
  await usePlan(page, request, ST, ITEMS);
  await expect(card.locator('.bg-bank-note')).toContainText('See what you really spend.');
  await expect(card.getByRole('button', { name: 'Import a bank statement' })).toBeVisible();
  await expect(row(page, 'Groceries')).toHaveClass(/pace-nobank/);
  await expect(card.locator('.bg-fill').first()).toHaveAttribute('style', /width:0\.0%/);
});

test('Budgets in Dutch: every word translated, names you typed kept', async ({ page, request }) => {
  await usePrefs(page, 'nl');
  await at(page, '2026-12-17');
  await usePlan(page, request, ST, ITEMS, { actuals: { txns: TXNS, rules: [] } });
  const card = page.locator('#budgetsCard');
  await expect(card.locator('h2')).toHaveText('Budgetten');
  await row(page, 'Groceries').locator('.bg-top').click();
  await row(page, 'Groceries').locator('[data-action="bg-edit"]').click();
  await expect(row(page, 'Groceries').locator('.bg-left')).toContainText('te besteden');
  expect(await leftovers(page)).toEqual([]);
  await card.locator('[data-action="bg-step"][data-d="-1"]').click();
  expect(await leftovers(page)).toEqual([]);
});

test('Budgets on a phone, in Persian: right to left, nothing wider than the screen @phone', async ({ page, request }) => {
  await usePrefs(page, 'fa');
  await at(page, '2026-12-17');
  await usePlan(page, request, ST, ITEMS, { actuals: { txns: TXNS, rules: [] } });
  const card = page.locator('#budgetsCard');
  await card.scrollIntoViewIfNeeded();
  await expect(card.locator('h2')).toHaveText('بودجه‌ها');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await row(page, 'Groceries').locator('.bg-top').click();
  const w = await page.evaluate(() => document.documentElement.clientWidth);
  const box = await card.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(w + 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBeTruthy();
  // right to left: the bar fills from the right
  const bar = await row(page, 'Groceries').locator('.bg-bar').boundingBox(), fill = await row(page, 'Groceries').locator('.bg-fill').boundingBox();
  expect(Math.abs(fill.x + fill.width - (bar.x + bar.width))).toBeLessThan(2);
});
