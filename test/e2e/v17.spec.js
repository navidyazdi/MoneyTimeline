// 0.17: the parts as modules (unit tests), and the review's layout points: the answer at the top, the month cards on a
// tablet, loans left out of debt, 12 months in the chart, years as cards on a phone, a grouped breakdown, tables that fit.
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
const usePrefs = page => page.addInitScript(() => { if (!localStorage.getItem('money-timeline-prefs')) localStorage.setItem('money-timeline-prefs', JSON.stringify({ tourOffered: true, language: 'en', updateCheck: false })); localStorage.setItem('money-timeline-fullscreen-tip', String(Date.now() + 864e5)); });
const ST = o => Object.assign({ startMonth: thisMonth(), startDay: 1, horizon: 36, openingCurrent: 2000 }, o || {});
const SAL = { id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24 };
const RENT = a => ({ id: 'rent', kind: 'expense', name: 'My rent', amount: a, day: 1, category: 'Housing' });
const COSTS = [];
for (let k = 0; k < 9; k++) COSTS.push({ id: 'c' + k, kind: 'expense', name: 'Cost ' + k, amount: 10 + k, day: 2 + k, category: 'Other' });

test('one answer at the top: on track, or the month to look at with a button that shows it', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), [SAL, RENT(1200)]);
  await expect(page.locator('#verdict')).toHaveClass(/good/);
  await expect(page.locator('#verdict')).toContainText('On track. Your money never goes below zero and grows to');
  await expect(page.locator('#verdict [data-action="verdict-go"]')).toHaveCount(0);
  // 3,500 rent: 500 a month less than the salary, so below zero in the fifth month
  await usePlan(page, request, ST(), [SAL, RENT(3500)]);
  await expect(page.locator('#verdict')).toHaveClass(/crit/);
  await expect(page.locator('#verdict')).toContainText('Not on track. Your money goes below zero in');
  await page.locator('#verdict [data-action="verdict-go"]').click();
  const d = new Date(); const m5 = new Date(d.getFullYear(), d.getMonth() + 4, 1);
  await expect(page.locator('#snapTitle')).toHaveText(m5.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }));
  // a buffer
  // a buffer: 100 a month less, from 2,000; in a year it stays above zero but goes below 1,500
  await usePlan(page, request, ST({ buffer: 1500, horizon: 12 }), [SAL, RENT(3100)]);
  await expect(page.locator('#verdict')).toHaveClass(/warn/);
  await expect(page.locator('#verdict')).toContainText('below your €1,500 safety buffer');
});

test('loans left out of debt totals show under Debt remaining; on a tablet the month cards leave no empty spot', async ({ page, request }) => {
  await usePrefs(page);
  await page.setViewportSize({ width: 900, height: 1000 });
  await usePlan(page, request, ST(), [SAL, RENT(1200), { id: 'mort', kind: 'loan', name: 'Mortgage', balance: 250000, rate: 3.5, payment: 1100, mode: 'annuity', excludeDebt: true, day: 1 }]);
  const debt = page.locator('#snap .kpi', { hasText: 'Debt remaining' });
  await expect(debt).toContainText('€0');
  await expect(debt).toContainText('Not counted: Mortgage €2');
  // three columns; the last card spans two, next to "Left over"
  const cards = await page.locator('#snap > .kpi').evaluateAll(els => els.map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(r.top)]; }));
  const box = await page.locator('#snap').evaluate(e => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)]; });
  const lastRow = cards.filter(c => c[2] === cards[cards.length - 1][2]);
  expect(Math.max(...lastRow.map(c => c[1]))).toBeGreaterThanOrEqual(box[1] - 2);
});

test('the money in and out chart: 12 months around the month you look at, or everything', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), [SAL, RENT(1200)]);
  await expect(page.locator('#flowChart .hit')).toHaveCount(12);
  await page.locator('input[name="flowSpan"][value="all"]').check({ force: true });
  await expect(page.locator('#flowChart .hit')).toHaveCount(36);
  await page.locator('input[name="flowSpan"][value="12"]').check({ force: true });
  // the window follows the month you look at: month 20 sits in it, and clicking a bar selects that month
  for (let k = 0; k < 20; k++) await page.locator('#vbNext').click();
  await expect(page.locator('#flowChart .hit[data-i="20"]')).toHaveCount(1);
  await page.locator('#flowChart .hit[data-i="22"]').click();
  await expect(page.locator('#flowChart .hit[data-i="22"]')).toHaveCount(1);
  const d = new Date(); const m = new Date(d.getFullYear(), d.getMonth() + 22, 1);
  await expect(page.locator('#snapTitle')).toHaveText(m.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }));
});

test('a long breakdown: in date order with the balance after each step, or by kind in folding groups', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), [SAL, RENT(1200)].concat(COSTS));
  await page.locator('#monthCard .mc-bal b').first().dblclick();
  await expect(page.locator('#askTitle')).toHaveText('End-of-month current account breakdown');
  await expect(page.locator('#askBody tr[data-xl]')).toHaveCount(11);
  await page.locator('#askBody .seg label', { hasText: 'By kind' }).click();
  await expect(page.locator('#askBody .x-grp-btn')).toHaveText([/Income\s*1 line/, /Regular costs\s*10 lines/]);
  await expect(page.locator('#askBody tr[data-xl]')).toHaveCount(0);
  await page.locator('#askBody .x-grp-btn', { hasText: 'Regular costs' }).click();
  await expect(page.locator('#askBody tr[data-xl]')).toHaveCount(10);
  await expect(page.locator('#askBody tr.x-grp', { hasText: 'Regular costs' }).locator('.x-amt')).toHaveText('−€1,326');
  // remembered: the next breakdown opens by kind too
  await page.locator('#askYes').click();
  await page.locator('#monthCard .mc-bal b').first().dblclick();
  await expect(page.locator('#askBody input[name="xOrder"][value="kind"]')).toBeChecked();
});

test('Income & costs’s tables fit a laptop screen', async ({ page, request }) => {
  await usePrefs(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await usePlan(page, request, ST(), [SAL, RENT(1200), { id: 'g', kind: 'expense', name: 'Groceries', amount: 400, category: 'Groceries', growth: 2.5, growthMonth: 1 },
    { id: 'l', kind: 'loan', name: 'Car loan', balance: 12000, rate: 5.9, payment: 280, mode: 'annuity', day: 28 }, { id: 'go', kind: 'goal', name: 'New car', target: 8000, deadline: thisMonth().slice(0, 4) * 1 + 2 + '-06', have: 500 }]);
  await page.locator('#tab-plan').click();
  for (const k of ['income', 'expense', 'loan', 'goal']) {
    await page.locator(`[data-action="kind"][data-kind="${k}"]`).click();
    const [w, box] = await page.locator('#itemsTable').evaluate(t => [t.scrollWidth, t.closest('.table-wrap').clientWidth]);
    expect(w, k).toBeLessThanOrEqual(box + 1);
  }
  await expect(page.locator('#itemsTable [data-action="del"]').first()).toHaveAttribute('aria-label', /^Delete /);
});

test('on a phone, Year by year is a card per year, each number with its name @phone', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), [SAL, RENT(1200)]);
  const row = page.locator('#yearsTable tbody tr').first();
  await row.scrollIntoViewIfNeeded();
  await expect(page.locator('#yearsTable thead')).toBeHidden();
  const label = await row.locator('td.num').first().evaluate(td => getComputedStyle(td, '::before').content);
  expect(label).toBe('"Income"');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width);
});
