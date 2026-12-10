// 0.25.3: the next weeks in the month's first card start from the day you look at, not from today (found
// 2026-11-10); the card's label has the whole date and how far it is from today ("10 months from now"); the day
// chart shows the year (’28) on dates outside this year; a debt can be left out of debt totals, like a loan.
const { test, expect } = require('./fixtures');

const pad = n => String(n).padStart(2, '0');
const thisMonth = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };
const payload = (settings, items) => ({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings, items, scenarios: [], actuals: { txns: [], rules: [] } });
async function usePlan(page, request, settings, items) {
  const r = await request.put('/api/plan', { data: payload(settings, items) });
  expect(r.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.locator('#sync .st-text')).not.toHaveText('Connecting…');
}
const usePrefs = page => page.addInitScript(() => { if (!localStorage.getItem('money-timeline-prefs')) localStorage.setItem('money-timeline-prefs', JSON.stringify({ tourOffered: true, language: 'en', updateCheck: false })); localStorage.setItem('money-timeline-fullscreen-tip', String(Date.now() + 864e5)); });
const ST = o => Object.assign({ startMonth: thisMonth(), startDay: 1, horizon: 24, openingCurrent: 2000, openingSavings: 1000 }, o || {});
const ITEMS = [
  { id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24 },
  { id: 'rent', kind: 'expense', name: 'Rent', amount: 1200, day: 1 },
];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// the month n months from the browser's today: { y, m (0-based), dim }
const ahead = async (page, n) => page.evaluate(n => { const t = new Date(); const d = new Date(t.getFullYear(), t.getMonth() + n, 1); return { y: d.getFullYear(), m: d.getMonth(), dim: new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(), ty: t.getFullYear() }; }, n);
// look at the day before the end of the month n months ahead: n times Next, then the day before
async function lookAhead(page, n) {
  for (let k = 0; k < n; k++) await page.locator('#vbNext').click();
  await page.locator('#snap .day-nav.prev').click();
  const a = await ahead(page, n);
  return Object.assign(a, { d: a.dim - 1 });
}

test('a day ahead: the label has the whole date and how far it is, and the next weeks start on that day', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), ITEMS);
  const label = page.locator('#snap .kpi.lead .kpi-label');
  await expect(label.locator('.when-rel')).toHaveText('This month');
  const a = await lookAhead(page, 10);
  await expect(label).toContainText(`Balance on ${a.d} ${MON[a.m]} ${a.y}`);
  await expect(label.locator('.when-rel')).toHaveText(/^(9|10|11) months from now$/);
  await expect(label.locator('.when-rel')).toHaveClass(/ahead/);
  const block = page.locator('.next-days');
  await expect(block).toContainText(new RegExp(`Next 2 weeks from ${a.d} ${MON[a.m]}( ’${String(a.y).slice(-2)})?`));
  await page.locator('.next-spark').click();
  await expect(page.locator('#dayDlg')).toBeVisible();
  const first = (await page.locator('#dayRange').innerText()).split('–')[0];
  expect(first).toContain(`${a.d} ${MON[a.m]}`);   // from that day, not from today
});

test('Today in the view bar: the label says Today and the next weeks start today', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), ITEMS);
  await page.locator('#vbToday').click();
  await expect(page.locator('#snap .kpi.lead .when-rel')).toHaveText('Today');
  await expect(page.locator('#snap .kpi.lead .when-rel')).toHaveClass(/now/);
  await expect(page.locator('.next-days')).toContainText(/Next 2 weeks(?! from)/);
});

test('the day chart shows the year on dates outside this year', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), ITEMS);
  const a = await lookAhead(page, 14);   // always next year or later
  expect(a.y).toBeGreaterThan(a.ty);
  await page.locator('.next-spark').click();
  await expect(page.locator('#dayDlg')).toBeVisible();
  const yy = '’' + String(a.y).slice(-2);
  const axis = await page.locator('#dayChart .db-ax').allTextContents();
  expect(axis.filter(t => /\d/.test(t)).length).toBeGreaterThan(0);
  expect(axis.filter(t => /^\d+ [A-Z][a-z]{2}/.test(t)).every(t => t.includes(yy))).toBeTruthy();
  // the label under the mouse too
  const box = await page.locator('#dayChart svg').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.locator('#dayChart .day-label')).toContainText(yy);
});

test('a debt can be left out of debt totals, like a loan: Debt remaining says it is not counted', async ({ page, request }) => {
  await usePrefs(page);
  const d = new Date(), m1 = new Date(d.getFullYear(), d.getMonth() + 2, 1), mk = x => x.getFullYear() + '-' + pad(x.getMonth() + 1);
  await usePlan(page, request, ST(), ITEMS.concat([
    { id: 'fam', kind: 'debt', name: 'Family', amount: 600, plan: 'lump', month: mk(m1) },
    { id: 'tax', kind: 'debt', name: 'Tax', amount: 300, plan: 'lump', month: mk(m1) },
  ]));
  const debtKpi = page.locator('#snap .kpi', { hasText: 'Debt remaining' });
  await expect(debtKpi.locator('.kpi-value')).toHaveText(/^€900(.00)?$/);
  await page.locator('#tab-plan').click();
  await page.locator('#kindTabs [data-kind="debt"]').click();
  await page.locator('#itemsTable tr', { hasText: 'Family' }).dblclick();
  await expect(page.locator('#dlg')).toBeVisible();
  await expect(page.locator('#f-nodebt')).not.toBeChecked();
  await page.locator('#f-nodebt').check();
  await page.locator('#dlgSave').click();
  await expect(page.locator('#dlg')).toBeHidden();
  await expect.poll(async () => ((await (await request.get('/api/plan')).json()).items.find(i => i.id === 'fam') || {}).excludeDebt, { timeout: 10000 }).toBe(true);
  await expect(page.locator('#view-plan')).toContainText('Of which left out of debt totals');
  await page.locator('#tab-overview').click();
  await expect(debtKpi.locator('.kpi-value')).toHaveText(/^€300(.00)?$/);
  await expect(debtKpi).toContainText('Not counted: Family');
  // the window keeps the tick
  await page.locator('#tab-plan').click();
  await page.locator('#itemsTable tr', { hasText: 'Family' }).dblclick();
  await expect(page.locator('#f-nodebt')).toBeChecked();
});
