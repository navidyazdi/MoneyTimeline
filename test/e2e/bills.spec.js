// Bills: this month's bills with their status from the bank, subscriptions, what doesn't come every month
// (src/app/bills.js; the numbers: engine billsFor).
const { test, expect } = require('./fixtures');

const pad = n => String(n).padStart(2, '0');
const now = new Date(), D = now.getDate(), DIM = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
const ym = d => d.getFullYear() + '-' + pad(d.getMonth() + 1);
const THIS = ym(now);
const monthOff = k => { const d = new Date(now.getFullYear(), now.getMonth() + k, 1); return ym(d); };
const payload = (settings, items, extra) => Object.assign({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings, items, scenarios: [], actuals: { txns: [], rules: [] } }, extra || {});
async function usePlan(page, request, items, extra) {
  const r = await request.put('/api/plan', { data: payload({ startMonth: THIS, startDay: 1, horizon: 24, openingCurrent: 2000 }, items || ITEMS, extra) });
  expect(r.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.locator('#sync .st-text')).not.toHaveText('Connecting…');
}
const saved = async request => (await request.get('/api/plan')).json();
const usePrefs = (page, lang) => page.addInitScript(p => { if (!localStorage.getItem('money-timeline-prefs')) localStorage.setItem('money-timeline-prefs', JSON.stringify(p)); localStorage.setItem('money-timeline-fullscreen-tip', String(Date.now() + 864e5)); }, { tourOffered: true, language: lang || 'en' });
const soonDay = D + 3 <= DIM ? D + 3 : 0;
const ITEMS = [
  { id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24 },
  { id: 'rent', kind: 'expense', name: 'My rent', amount: 1200, day: 1, category: 'Housing' },
  { id: 'phone', kind: 'expense', name: 'Phone plan', amount: 25, day: 2, category: 'Utilities' },
  { id: 'gym', kind: 'expense', name: 'Gym club', amount: 30, day: soonDay || 28, category: 'Health' },
  { id: 'net', kind: 'expense', name: 'Netflix', amount: 13.99, day: 20, category: 'Subscriptions' },
  { id: 'cloud', kind: 'expense', name: 'Cloud storage', amount: 99, every: 12, start: monthOff(2), day: 14, category: 'Subscriptions' },
  { id: 'groc', kind: 'expense', name: 'Weekly shopping', amount: 400, category: 'Groceries' },
  { id: 'car', kind: 'loan', name: 'Car loan', mode: 'until', payment: 250, end: monthOff(10), day: 28 },
];
const TXNS = () => [
  { id: 't1', date: THIS + '-01', amount: -1200, name: 'MY RENT 4411', desc: '', cat: '' },
  { id: 't2', date: THIS + '-' + pad(Math.max(1, D - 1)), amount: -4.5, name: 'Coffee bar', desc: '', cat: '' },
];
const kpi = (page, label) => page.locator('#blKpis .kpi', { has: page.locator('.kpi-label', { hasText: label }) }).locator('.kpi-value');
const row = (page, id) => page.locator(`#blMonth .bl-row[data-id="${id}"]`);
const openBills = async page => { await page.locator('#tab-bills').click(); await expect(page.locator('#blMonth .bl-list').first()).toBeVisible(); };

test('Bills: this month by due day, paid from the bank, overdue and due soon; a bill opens when clicked', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ITEMS, { actuals: { txns: TXNS(), rules: [] } });
  await openBills(page);
  await expect(page).toHaveURL(/#bills$/);
  await expect(page.locator('#pageTitle')).toHaveText('Bills');
  await expect(page.locator('#blHead .cf-label')).toHaveText(new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' }).format(now));
  // bills by day; groceries spread over the month and the salary aren't bills; the salary is under Money coming in
  const ids = await page.locator('#blMonth .bl-list:not(.bl-in) .bl-row').evaluateAll(els => els.map(e => e.dataset.id));
  const AMT = { car: 250 };
  const want = ITEMS.filter(i => ['rent', 'phone', 'gym', 'net', 'car'].includes(i.id)).sort((x, y) => x.day - y.day || (AMT[y.id] || y.amount) - (AMT[x.id] || x.amount)).map(i => i.id);
  expect(ids).toEqual(want);
  await expect(page.locator('#blMonth .bl-in .bl-row[data-id="sal"]')).toHaveCount(1);
  await expect(row(page, 'groc')).toHaveCount(0);
  await expect(row(page, 'rent')).toHaveAttribute('data-status', 'paid');
  await expect(row(page, 'rent').locator('.bl-chip')).toHaveText(/^Paid on 1 /);
  await expect(row(page, 'rent')).toContainText('Housing');
  await expect(kpi(page, 'Bills this month')).toHaveText('€1,519');
  await expect(kpi(page, 'Paid')).toHaveText('€1,200');
  await expect(kpi(page, 'Left to pay')).toHaveText('€319');
  if (D >= 3) {
    // the bank reaches yesterday: the phone bill on the 2nd has no payment
    await expect(row(page, 'phone')).toHaveAttribute('data-status', 'overdue');
    await expect(row(page, 'phone').locator('.bl-chip')).toHaveText('Overdue');
    await expect(page.locator('#blKpis')).toContainText('€25 overdue');
    await expect(page.locator('#blMonth .bl-note')).toContainText('Paid already?');
  }
  if (soonDay) await expect(row(page, 'gym').locator('.bl-chip')).toHaveText('Due in 3 days');
  // a click on the name opens the bill
  await row(page, 'rent').locator('.bl-name').click();
  await expect(page.locator('#dlg')).toBeVisible();
  await expect(page.locator('#dlg input[name="name"]')).toHaveValue('My rent');
});

test('Bills: subscriptions a month and a year, bills that don’t come every month, other months', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request);
  await openBills(page);
  const subs = page.locator('#blSubs');
  await expect(subs.locator('.bl-sub')).toHaveCount(2);
  await expect(subs.locator('.bl-sub[data-id="cloud"]')).toContainText('€8.25');
  await expect(subs.locator('.bl-sub[data-id="cloud"]')).toContainText('€99');
  await expect(subs.locator('.bl-sub[data-id="net"]')).toContainText('€167.88');
  // 12 × 13.99 + 99
  await expect(page.locator('#blSubsTotal')).toContainText('€266.88');
  // the yearly cloud storage in two months, with its month
  const later = page.locator('#blLater .bl-row[data-id="cloud"]');
  await expect(later).toHaveCount(1);
  await expect(later).toContainText('Yearly');
  // no bank statement: nothing is paid, and the page says how to tick bills off
  await expect(page.locator('#blMonth .bl-note')).toContainText('import your bank statement');
  await expect(page.locator('#blMonth .bl-chip', { hasText: 'Overdue' })).toHaveCount(0);
  // two months on: the cloud storage is a bill then
  await page.locator('[data-action="bl-step"][data-d="1"]').click();
  await page.locator('[data-action="bl-step"][data-d="1"]').click();
  await expect(row(page, 'cloud')).toHaveCount(1);
  await expect(page.locator('#blMonth h2')).toHaveText(/^Bills in /);
  await page.locator('[data-action="bl-now"]').click();
  await expect(page.locator('#blMonth h2')).toHaveText('This month');
  // the first month of the plan can't go back
  await expect(page.locator('[data-action="bl-step"][data-d="-1"]')).toBeDisabled();
  // Hide amounts blurs them
  await page.locator('#hideBtn').click();
  await expect.poll(() => kpi(page, 'Bills this month').evaluate(el => getComputedStyle(el).filter)).not.toBe('none');
});

test('Bills: prices that changed, with Keep; an empty month says how to add bills', async ({ page, request }) => {
  await usePrefs(page);
  const txns = [
    { id: 'p1', date: monthOff(-2) + '-05', amount: -15.99, name: 'Netflix.com', desc: '', cat: '' },
    { id: 'p2', date: monthOff(-1) + '-05', amount: -15.99, name: 'Netflix.com', desc: '', cat: '' },
  ];
  await usePlan(page, request, ITEMS, { actuals: { txns, rules: [] } });
  await openBills(page);
  const prices = page.locator('#blPrices');
  await expect(prices).toBeVisible();
  await expect(prices.locator('.recur.price[data-id="net"]')).toContainText('15.99');
  await prices.locator('.recur.price[data-id="net"]').getByRole('button', { name: 'Keep' }).click();
  await expect(prices).toBeHidden();
  await expect.poll(async () => (await saved(request)).actuals.ignore).toContain('price:net:15.99');
  // a plan with income only
  await usePlan(page, request, [ITEMS[0]]);
  await page.locator('#tab-bills').click();
  await expect(page.locator('#blMonth .bl-empty')).toContainText('No bills in');
  await expect(page.locator('#blSubs')).toContainText('No subscriptions yet');
  await expect(page.locator('#blLater')).toContainText('Everything in your plan comes every month');
  await page.locator('#blSubs [data-action="bl-add"]').click();
  await expect(page.locator('#dlg')).toBeVisible();
});

test('Bills in Dutch: every word translated, names you typed kept', async ({ page, request }) => {
  await usePrefs(page, 'nl');
  await usePlan(page, request, ITEMS, { actuals: { txns: TXNS().concat({ id: 't3', date: THIS + '-' + pad(Math.min(D, 24)), amount: 3000, name: 'Salary', desc: '', cat: '' }), rules: [] } });
  const before = new Set(await page.evaluate(() => MTI18n.missing()));
  await page.locator('#tab-bills').click();
  await expect(page.locator('#pageTitle')).toHaveText('Rekeningen');
  await expect(kpi(page, 'Rekeningen deze maand')).toHaveText('€1,519');
  await expect(row(page, 'rent').locator('.bl-chip')).toHaveText(/^Betaald op 1 /);
  await expect(page.locator('#blSubs h2')).toContainText('Abonnementen');
  await expect(row(page, 'rent').locator('.bl-name')).toHaveText('My rent');
  await page.locator('[data-action="bl-step"][data-d="1"]').click();
  await page.locator('[data-action="bl-now"]').click();
  const names = new Set(ITEMS.map(i => i.name));
  const left = (await page.evaluate(() => MTI18n.missing())).filter(s => !before.has(s) && !names.has(s));
  expect(left).toEqual([]);
  // the empty page, without a bank statement
  await usePlan(page, request, [ITEMS[0]]);
  await page.locator('#tab-bills').click();
  await expect(page.locator('#blMonth .bl-empty')).toContainText('Geen rekeningen in');
  const left2 = (await page.evaluate(() => MTI18n.missing())).filter(s => !before.has(s) && !names.has(s));
  expect(left2).toEqual([]);
});

test('Bills on a phone: under More, one column, nothing wider than the screen @phone', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ITEMS, { actuals: { txns: TXNS(), rules: [] } });
  await page.locator('#tabMore').click();
  await page.locator('.menu-item', { hasText: 'Bills' }).click();
  await expect(page.locator('#view-bills')).toBeVisible();
  await expect(page.locator('#tabMore')).toHaveClass(/on/);
  await expect(row(page, 'rent')).toHaveAttribute('data-status', 'paid');
  await expect(page.locator('#blSubsTotal')).toContainText('€266.88');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('Bills says what it is: the regular costs and loan payments from Your plan, and the way there (0.43)', async ({ page, request }) => {
  await usePrefs(page, 'en');
  await usePlan(page, request);
  await openBills(page);
  const intro = page.locator('#view-bills .bl-intro');
  await expect(intro).toContainText('Your bills, one month at a time.');
  await expect(intro).toContainText('they are the regular costs and loan payments from Your plan');
  await intro.getByRole('button', { name: 'Add or change a bill in Your plan' }).click();
  await expect(page.locator('#pageTitle')).toHaveText('Your plan');
  await expect(page.locator('#view-plan')).toBeVisible();
});

test('the menu: Your plan comes right after Overview, People is there from the start (0.43)', async ({ page, request }) => {
  await usePrefs(page, 'en');
  await usePlan(page, request);
  const tabs = await page.locator('nav.tabs > .tab:not([hidden])').evaluateAll(els => els.map(e => e.id));
  expect(tabs.slice(0, 3)).toEqual(['tab-overview', 'tab-plan', 'tab-months']);
  expect(tabs).toContain('tab-people');
  await expect(page.locator('#tab-plan .tab-l')).toHaveText('Your plan');
});
