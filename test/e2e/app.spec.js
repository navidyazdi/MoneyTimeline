// End-to-end tests: the real page in a real browser, talking to the real server.
const { test, expect } = require('./fixtures');
const E = require('../../src/engine.js');

const thisMonth = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
const payload = (settings, items) => ({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings, items, scenarios: [], actuals: { txns: [], rules: [] } });
async function usePlan(page, request, settings, items) {
  const r = await request.put('/api/plan', { data: payload(settings, items) });
  expect(r.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.locator('#sync')).toContainText('Saved');
}
// "€17,800" or "−€250" -> number
const amountOf = s => { const neg = /[−-]/.test(s); const n = parseFloat(s.replace(/[^\d.]/g, '')); return neg ? -n : n; };

test('a simple plan ends where the arithmetic says it should', async ({ page, request }) => {
  // 12 months of: salary 3,000, rent 1,000, groceries 600, 200 to savings, from 1,000 in the bank
  await usePlan(page, request, { startMonth: '2027-01', startDay: 1, horizon: 12, openingCurrent: 1000, openingSavings: 0 }, [
    { id: 'a', kind: 'income', name: 'Salary', amount: 3000, day: 24, weekend: 'before' },
    { id: 'b', kind: 'expense', name: 'Rent', amount: 1000, day: 1, category: 'Housing' },
    { id: 'c', kind: 'expense', name: 'Groceries', amount: 600, category: 'Groceries' },
    { id: 'd', kind: 'saving', name: 'To savings', amount: 200, day: 25 },
  ]);
  await page.locator('#vbEnd').click();
  const lead = page.locator('.kpi.lead');
  await expect(lead.locator('.kpi-value')).toHaveText('€17,800');
  await expect(lead).toContainText('Current account €15,400');
  await expect(lead).toContainText('Savings €2,400');
});

test('the year table shows exactly what the engine calculates', async ({ page, request }) => {
  const settings = { startMonth: '2027-03', startDay: 1, horizon: 36, openingCurrent: 2500, openingSavings: 6000, buffer: 3000 };
  const items = [
    { id: 's', kind: 'income', name: 'Salary', amount: 4100, day: 24, weekend: 'before', growth: 2.5, growthMonth: 1 },
    { id: 'r', kind: 'expense', name: 'Rent', amount: 1500, day: 1, growth: 3, growthMonth: 7, category: 'Housing' },
    { id: 'g', kind: 'expense', name: 'Groceries', amount: 700, category: 'Groceries' },
    { id: 'z', kind: 'expense', name: 'Zorgverzekering', amount: 155, category: 'Insurance', growthMonth: 1, growth: 5, yearAmounts: [{ year: 2027, amount: 155 }, { year: 2028, amount: 163 }] },
    { id: 'm', kind: 'expense', name: 'Gemeente', amount: 92, payMonths: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11], growth: 5, growthMonth: 1, category: 'Housing' },
    { id: 'l', kind: 'loan', name: 'Car loan', mode: 'balance', balance: 9000, rate: 6.5, payment: 300, day: 28 },
    { id: 'h', kind: 'loan', name: 'Mortgage', mode: 'balance', balance: 250000, rate: 3.9, payment: 1180, day: 1, excludeDebt: true },
    { id: 'd', kind: 'debt', name: 'Family', amount: 3000, plan: 'split', month: '2027-09', parts: 6 },
    { id: 'o', kind: 'once', name: 'Holiday pay', dir: 'in', amount: 2600, month: '2027-05', day: 25 },
    { id: 'p', kind: 'expense', name: 'Travel pot', amount: 250, pot: true },
    { id: 'gl', kind: 'goal', name: 'New car', target: 8000, have: 1000, deadline: '2029-02' },
  ];
  await usePlan(page, request, settings, items);
  const c = E.compute(E.normSettings(settings), items);
  const rows = await page.locator('#yearsTable tbody tr').evaluateAll(trs => trs.map(tr => [...tr.cells].map(td => td.textContent.trim())));
  expect(rows.length).toBe(c.years.length);
  c.years.forEach((Y, k) => {
    const cells = rows[k];
    expect(cells[0]).toContain(String(Y.year));
    // columns: year, income, spending, set aside, left over, end balance, debt left
    expect(amountOf(cells[1])).toBe(Math.round(Y.inn));
    expect(amountOf(cells[2])).toBe(Math.round(Y.out));
    expect(amountOf(cells[3])).toBe(Math.round(Y.saved));
    expect(Math.abs(amountOf(cells[5]) - Y.end)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(amountOf(cells[6]) - Y.debt)).toBeLessThanOrEqual(0.5);
  });
  // and the built-in calculation check passes on this plan
  await page.locator('[data-action="about"]').first().click();
  await page.locator('[data-action="selfcheck"]').click();
  await expect(page.locator('#aboutCard')).toContainText('All checks passed on your current plan.');
});

test('a change made in the page is saved on the server and is there after reloading', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12, openingCurrent: 500 }, []);
  await page.locator('#tab-plan').click();
  await page.locator('[data-action="kind"][data-kind="income"]').click();
  await page.locator('#addBtn').click();
  await page.locator('#f-name').fill('Salary e2e');
  await page.locator('#f-amount').fill('2750');
  await page.locator('#dlgForm button[type="submit"]').click();
  await expect(page.locator('#itemsTable')).toContainText('Salary e2e');
  await expect.poll(async () => (await (await request.get('/api/plan')).json()).items.map(i => i.name), { timeout: 10000 }).toContain('Salary e2e');
  await page.reload();
  await page.locator('#tab-plan').click();
  await page.locator('[data-action="kind"][data-kind="income"]').click();
  await expect(page.locator('#itemsTable')).toContainText('Salary e2e');
  const versions = await (await request.get('/api/versions')).json();
  expect(versions.length).toBeGreaterThan(1);
});

test('Dutch template: municipal taxes paid February to November, with next year known', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: '2027-01', horizon: 24, openingCurrent: 5000 }, []);
  await page.locator('#tab-plan').click();
  await page.locator('[data-action="kind"][data-kind="expense"]').click();
  await page.locator('#nlBtn').click();
  await page.locator('[data-action="nl-add"][data-t="gem"]').click();
  await expect(page.locator('#f-every')).toHaveValue('m');
  await page.locator('#f-amount').fill('90');
  await page.locator('[data-x="ya-add"]').click();
  await page.locator('#yaList .ya-year').last().fill('2028');
  await page.locator('#yaList .x-amt').last().fill('96');
  await expect(page.locator('#recurCalc')).toContainText('2028: €96');
  await page.locator('#dlgForm button[type="submit"]').click();
  await expect(page.locator('#itemsTable')).toContainText('10× a year');
  await expect.poll(async () => ((await (await request.get('/api/plan')).json()).items[0] || {}).payMonths, { timeout: 10000 }).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  const plan = await (await request.get('/api/plan')).json();
  expect(plan.items[0].payMonths).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  expect(plan.items[0].yearAmounts).toEqual([{ year: 2028, amount: 96 }]);
  // 2027: 10 x 90 (5% a year only applies after the start), 2028: 10 x 96
  const rows = await page.locator('#yearsTable tbody tr').evaluateAll(trs => trs.map(tr => tr.cells[2].textContent.trim()));
  expect(amountOf(rows[0])).toBe(900);
  expect(amountOf(rows[1])).toBe(960);
});

test('explanations open from the "?" buttons, connections say coming soon', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12, openingCurrent: 100, buffer: 1000 }, [{ id: 'x', kind: 'expense', name: 'Groceries', amount: 600 }]);
  await page.locator('#tab-plan').click();
  await page.locator('.help[data-help="buffer"]').click();
  await expect(page.locator('#helpPop')).toBeVisible();
  await expect(page.locator('#helpPop')).toContainText('only a warning line');
  await page.keyboard.press('Escape');
  await expect(page.locator('#helpPop')).toBeHidden();
  await page.locator('#tab-actuals').click();
  await page.locator('.connect').first().click();
  await expect(page.locator('#soonDlg')).toBeVisible();
  await expect(page.locator('#soonDlg')).toContainText('later version');
  await page.locator('#soonDlg button').click();
  await expect(page.locator('#soonDlg')).toBeHidden();
  // the theme switch sits at the top
  await expect(page.locator('header #themeBtn')).toBeVisible();
});

test('checking in with the planned balances leaves the future unchanged', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), startDay: 1, horizon: 24, openingCurrent: 1800, openingSavings: 4000 }, [
    { id: 'a', kind: 'income', name: 'Salary', amount: 3200, day: 24, weekend: 'before', growth: 2, growthMonth: 1 },
    { id: 'b', kind: 'expense', name: 'Groceries', amount: 620 },
    { id: 'l', kind: 'loan', name: 'Loan', balance: 6000, rate: 5, payment: 250, day: 2 },
    { id: 'g', kind: 'goal', name: 'Trip', target: 3000, deadline: '2099-01' },
  ]);
  const before = await page.locator('#yearsTable tbody tr').evaluateAll(trs => trs.map(tr => tr.cells[5].textContent.trim()));
  // on the first days of a month there is no check-in banner, so use the button of the starting point (bug found 2026-11-01)
  await page.locator('#tab-plan').click();
  await page.locator('#view-plan [data-action="checkin"]').click();
  await page.locator('#ckForm button[type="submit"]').click();
  await expect(page.locator('#toast')).toContainText('Checked in');
  await expect(page.locator('#banners')).not.toContainText('Time for a check-in');
  await page.locator('#tab-overview').click();
  const after = await page.locator('#yearsTable tbody tr').evaluateAll(trs => trs.map(tr => tr.cells[5].textContent.trim()));
  // the last year of the old plan is cut short by the new start, so compare the full years
  before.slice(0, -1).forEach((v, k) => expect(Math.abs(amountOf(after[k]) - amountOf(v))).toBeLessThanOrEqual(1));
});

test('works on a phone without sideways scrolling @phone', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12, openingCurrent: 900 }, [{ id: 'x', kind: 'expense', name: 'Groceries', amount: 600 }]);
  for (const tab of ['overview', 'months', 'plan', 'agenda', 'actuals']) {
    if (await page.locator('#tab-' + tab).isVisible()) await page.locator('#tab-' + tab).click();
    else { await page.locator('#tabMore').click(); await page.locator('.menu [data-tab="' + tab + '"]').click(); }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, 'tab ' + tab).toBeLessThanOrEqual(1);
  }
});

test('the demo plan loads from an empty plan, passes the check and clears again', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, []);
  await page.locator('#welcomeCard [data-action="demo-wizard"]').click();   // the wizard, then its classic demo
  await page.locator('#demoDlg [data-action="load-demo"]').click();
  await expect(page.locator('#banners')).toContainText('These are example numbers');
  await expect.poll(async () => (await (await request.get('/api/plan')).json()).items.length, { timeout: 10000 }).toBeGreaterThan(40);
  const saved = await (await request.get('/api/plan')).json();
  expect(saved.scenarios.length).toBe(2);
  expect(saved.actuals.txns.length).toBeGreaterThan(20);
  await page.locator('#tab-plan').click();
  await page.locator('[data-action="kind"][data-kind="expense"]').click();
  await expect(page.locator('#itemsTable')).toContainText('Daycare');
  await page.locator('[data-action="about"]').first().click();
  await page.locator('[data-action="selfcheck"]').click();
  await expect(page.locator('#aboutCard')).toContainText('All checks passed on your current plan.');
  await page.locator('#tab-overview').click();
  await page.locator('#clearExBtn').click();
  await page.locator('#askYes').click();   // confirm in the popup
  await expect.poll(async () => { const p = await (await request.get('/api/plan')).json(); return p.items.length + p.scenarios.length + p.actuals.txns.length; }, { timeout: 10000 }).toBe(0);
});

test('categories: merge one into another everywhere, hide one, budget shows in the bank tab', async ({ page, request }) => {
  const month = thisMonth();
  const r = await request.put('/api/plan', { data: Object.assign(payload({ startMonth: month, horizon: 12, openingCurrent: 4000 }, [
    { id: 'g', kind: 'expense', name: 'Supermarket', category: 'Groceries', amount: 600 },
    { id: 'f', kind: 'expense', name: 'Market', category: 'Food', amount: 100 },
  ]), { actuals: { txns: [{ id: 't1', date: month + '-03', amount: -750, desc: 'Albert Heijn', cat: 'Food' }], rules: [{ word: 'jumbo', cat: 'Food' }] } }) });
  expect(r.ok()).toBeTruthy();
  await page.goto('/');
  await page.locator('#tab-plan').click();
  await page.locator('[data-action="kind"][data-kind="categories"]').click();
  const row = name => page.locator('#catTable tbody tr', { has: page.locator('b', { hasText: new RegExp('^' + name + '$') }) });
  await row('Food').locator('[data-action="cat-rename"]').click();
  await page.locator('#catRename').fill('Groceries');
  await page.locator('[data-action="cat-rename-save"]').click();
  await expect(page.locator('#askDlg')).toContainText('Merge “Food” into “Groceries”?');
  await page.locator('#askYes').click();   // confirm the merge in the popup
  await expect(row('Food')).toHaveCount(0);
  // each count on its own (0.41: so it can be translated); the comma between them comes from the style
  await expect(row('Groceries').locator('.cat-uses > span')).toHaveText(['2 items', '1 bank transaction']);
  await row('Groceries').locator('.cat-budget').fill('700');
  await row('Groceries').locator('.cat-budget').press('Tab');
  await row('Education').locator('.switch').uncheck();
  await expect.poll(async () => (await (await request.get('/api/plan')).json()).settings.categories, { timeout: 10000 }).toEqual({ hidden: ['Education'], added: [], budgets: { Groceries: 700 }, icons: {}, types: {} });
  const saved = await (await request.get('/api/plan')).json();
  expect(saved.items.map(i => i.category)).toEqual(['Groceries', 'Groceries']);
  expect(saved.actuals.txns[0].cat).toBe('Groceries');
  expect(saved.actuals.rules[0].cat).toBe('Groceries');
  await page.locator('#tab-actuals').click();
  const bank = page.locator('#actualsBody tbody tr', { hasText: 'Groceries' }).first();
  await expect(bank).toContainText('€700');
  await expect(bank).toContainText('€50 over');
});
