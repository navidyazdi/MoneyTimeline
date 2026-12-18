// Fixed, flexible and non-monthly: the month split by the type of each category in the Budgets card, a third grouping
// in Cash flow, and the type per category under Income & costs, Categories (engine.js: spendSplit, spendTyper).
const { test, expect } = require('./fixtures');

const payload = (settings, items, extra) => Object.assign({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings, items, scenarios: [], actuals: { txns: [], rules: [] } }, extra || {});
async function usePlan(page, request, settings, items, extra) {
  const r = await request.put('/api/plan', { data: payload(settings, items, extra) });
  expect(r.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.locator('#sync .st-text')).not.toHaveText('Connecting…');
}
const saved = async request => (await request.get('/api/plan')).json();
const usePrefs = (page, lang) => page.addInitScript(p => { if (!localStorage.getItem('money-timeline-prefs')) localStorage.setItem('money-timeline-prefs', JSON.stringify(p)); localStorage.setItem('money-timeline-fullscreen-tip', String(Date.now() + 864e5)); localStorage.setItem('money-timeline-review-dismissed', '["2026-11"]'); }, { tourOffered: true, language: lang, checkinReminder: false });
const at = (page, iso) => page.clock.setFixedTime(new Date(iso + 'T10:00:00'));
// English the page couldn't translate inside an element (names you typed are left as they are)
const leftovers = (page, sel) => page.evaluate(s => {
  const miss = new Set(MTI18n.missing()), out = [], el = document.querySelector(s);
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const t = n.nodeValue.replace(/\s+/g, ' ').trim();
    if (t && miss.has(t) && !n.parentElement.closest('[translate="no"]')) out.push(t);
  }
  return out;
}, sel);
const ST = { startMonth: '2026-09', startDay: 1, horizon: 24, openingCurrent: 2000, pots: { clo: 40 } };
const ITEMS = [
  { id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24 },
  { id: 'rent', kind: 'expense', name: 'Rent', amount: 1200, day: 1, category: 'Housing' },
  { id: 'gro', kind: 'expense', name: 'Food shopping', amount: 400, category: 'Groceries' },
  { id: 'fun', kind: 'expense', name: 'Eating out', amount: 150, category: 'Going out' },
  { id: 'clo', kind: 'expense', name: 'Gift pot', amount: 50, category: 'Gifts', pot: true },
  { id: 'car', kind: 'expense', name: 'Car insurance', amount: 480, every: 12, start: '2026-12', day: 20, category: 'Car & transport' },
];
const T = (id, date, amount, name, cat) => ({ id, date, amount, name, desc: '', cat: cat || '' });
const TXNS = [
  T('d1', '2026-12-01', -1200, 'Landlord BV', 'Housing'), T('d2', '2026-12-03', -150, 'Albert Heijn', 'Groceries'), T('d3', '2026-12-10', -120, 'Albert Heijn', 'Groceries'),
  T('d4', '2026-12-11', 20, 'Albert Heijn refund', 'Groceries'), T('d5', '2026-12-06', -200, 'Pizza place', 'Going out'),
  T('d7', '2026-12-05', -90, 'Gift shop', 'Gifts'), T('d8', '2026-12-14', -35, 'Some shop', ''),
];
const tile = (page, t) => page.locator(`#budgetsCard .st-t.st-${t}`);

test('Budgets: fixed, flexible and non-monthly this month, with what is left of the flexible part', async ({ page, request }) => {
  await usePrefs(page, 'en');
  await at(page, '2026-12-17');
  await usePlan(page, request, ST, ITEMS, { actuals: { txns: TXNS, rules: [] } });
  const split = page.locator('#budgetsCard .st-split');
  await expect(split.locator('h3')).toHaveText('Fixed, flexible and non-monthly');
  // fixed: the rent, paid; flexible: groceries, going out and the gift pot (with what it kept); non-monthly: the car insurance on the 20th
  await expect(tile(page, 'fixed').locator('.st-name')).toHaveText('Fixed');
  await expect(tile(page, 'fixed').locator('.st-amt')).toHaveText('€1,200of €1,200');
  await expect(tile(page, 'fixed').locator('.st-cats')).toContainText('Housing');
  await expect(tile(page, 'flexible').locator('.st-amt')).toHaveText('€540of €790');
  await expect(tile(page, 'flexible').locator('.st-cats')).toContainText('Groceries');
  await expect(tile(page, 'flexible').locator('.st-bar i')).toHaveAttribute('style', /width:68\.4%/);
  await expect(tile(page, 'nonmonthly').locator('.st-amt')).toHaveText('€0of €480');
  await expect(tile(page, 'nonmonthly').locator('.st-cats')).toContainText('Car & transport');
  await expect(split.locator('.st-left')).toContainText('Flexible spending left: €250');
  await expect(split.locator('.st-left')).toContainText('About €17 a day for the rest of the month');   // 250 over 15 days
  await expect(split.locator('.st-left')).toContainText('Not categorized yet: €35');
  // a month to come: the plan only
  await page.locator('#budgetsCard [data-action="bg-step"][data-d="1"]').click();
  await expect(tile(page, 'flexible').locator('.st-amt')).toHaveText('€840');   // the pot kept 240 by then
  await expect(tile(page, 'nonmonthly').locator('.st-cats')).toHaveText('Nothing this month');
  await expect(split.locator('.st-left')).toHaveCount(0);
});

test('Categories: choose the type of a category; Budgets and Cash flow follow it, and the suggestion comes back', async ({ page, request }) => {
  await usePrefs(page, 'en');
  await at(page, '2026-12-17');
  await usePlan(page, request, ST, ITEMS, { actuals: { txns: TXNS, rules: [] } });
  await page.locator('#budgetsCard').getByRole('button', { name: 'Change types' }).click();
  await expect(page.locator('#catPanel')).toBeVisible();
  const sel = page.locator('#catTable select[data-cattype="Groceries"]');
  await expect(sel).toHaveValue('flexible');   // suggested: spread over the month
  await expect(page.locator('#catTable select[data-cattype="Housing"]')).toHaveValue('fixed');
  await expect(page.locator('#catTable select[data-cattype="Car & transport"]')).toHaveValue('nonmonthly');
  await sel.selectOption('fixed');
  await expect.poll(async () => ((await saved(request)).settings.categories || {}).types).toEqual({ Groceries: 'fixed' });
  await expect(page.locator('#catTable select[data-cattype="Groceries"]')).toHaveClass(/own/);
  await page.locator('#tab-overview').click();
  await expect(tile(page, 'fixed').locator('.st-amt')).toHaveText('€1,450of €1,600');
  await expect(tile(page, 'fixed').locator('.st-cats')).toContainText('Groceries');
  // Cash flow: the third grouping
  await page.locator('#tab-flow').click();
  await expect(page.locator('#cfBody .cf-svg')).toBeVisible();
  await page.locator('.cf-view label', { hasText: 'Fixed & flexible' }).click();
  await expect(page.locator('#cfBody .cf-list .cf-g', { hasText: 'Flexible' })).toHaveCount(1);
  await expect(page.locator('#cfBody .cf-list')).toContainText('Fixed');
  await expect(page.locator('#cfBody .cf-list')).toContainText('Non-monthly');
  await expect(page.locator('#cfBody .cf-list .cf-k', { hasText: 'Groceries' })).toHaveCount(1);
  // back to what the plan suggests: no choice of yours is kept
  await page.locator('#tab-plan').click();
  await page.locator('#catTable select[data-cattype="Groceries"]').selectOption('flexible');
  await expect.poll(async () => ((await saved(request)).settings.categories || {}).types).toEqual({});
  await expect(page.locator('#catTable select[data-cattype="Groceries"]')).not.toHaveClass(/own/);
});

test('Fixed and flexible in Dutch: every word translated', async ({ page, request }) => {
  await usePrefs(page, 'nl');
  await at(page, '2026-12-17');
  await usePlan(page, request, ST, ITEMS, { actuals: { txns: TXNS, rules: [] } });
  await expect(tile(page, 'fixed').locator('.st-name')).toHaveText('Vast');
  expect(await leftovers(page, '#budgetsCard .st-split')).toEqual([]);
  await page.locator('#budgetsCard [data-action="st-types"]').click();
  await expect(page.locator('#catPanel')).toBeVisible();
  expect(await leftovers(page, '#catTable')).toEqual([]);
  // how often a category is used, in Dutch too (it was one English text: "1 item, 1 bank transaction")
  await expect(page.locator('#catTable tr', { hasText: 'Boodschappen' }).locator('.cat-uses')).toContainText('banktransactie');
  await page.locator('#tab-flow').click();
  await page.locator('.cf-view label', { hasText: 'Vast en flexibel' }).click();
  await expect(page.locator('#cfBody .cf-list .cf-g', { hasText: 'Flexibel' })).toHaveCount(1);
  expect(await leftovers(page, '#cfHead')).toEqual([]);
  expect(await leftovers(page, '#cfBody .cf-list')).toEqual([]);
});

test('Fixed and flexible on a phone, in Persian: right to left, translated, nothing wider than the screen @phone', async ({ page, request }) => {
  await usePrefs(page, 'fa');
  await at(page, '2026-12-17');
  await usePlan(page, request, ST, ITEMS, { actuals: { txns: TXNS, rules: [] } });
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  const split = page.locator('#budgetsCard .st-split');
  await split.scrollIntoViewIfNeeded();
  await expect(tile(page, 'fixed').locator('.st-name')).toHaveText('ثابت');
  await expect(tile(page, 'flexible').locator('.st-name')).toHaveText('منعطف');
  await expect(split.locator('.st-left')).toContainText('خرج منعطفِ باقی‌مانده');
  expect(await leftovers(page, '#budgetsCard .st-split')).toEqual([]);
  const w = await page.evaluate(() => document.documentElement.clientWidth);
  const box = await split.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(w + 1);
  // one tile per line on a phone, each as wide as the card
  const a = await tile(page, 'fixed').boundingBox(), b = await tile(page, 'flexible').boundingBox();
  expect(b.y).toBeGreaterThan(a.y + a.height - 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBeTruthy();
  // the categories in a tile with a Persian comma between them
  expect(await tile(page, 'flexible').locator('.st-cats > span:nth-child(2)').evaluate(el => getComputedStyle(el, '::before').content)).toBe('"، "');
  // right to left: the bar fills from the right
  const bar = await tile(page, 'flexible').locator('.st-bar').boundingBox(), fill = await tile(page, 'flexible').locator('.st-bar i').boundingBox();
  expect(Math.abs(fill.x + fill.width - (bar.x + bar.width))).toBeLessThan(2);
});
