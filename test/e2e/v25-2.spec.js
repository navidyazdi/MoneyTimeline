// 0.25.2: Hide amounts also blurs Month by month, the big balance on the Overview is blurred harder,
// and the empty-plan welcome card offers "Load a backup".
const { test, expect } = require('./fixtures');

const pad = n => String(n).padStart(2, '0');
const thisMonth = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };
const payload = (settings, items) => ({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings, items, scenarios: [], actuals: { txns: [], rules: [] } });
async function usePrefs(page) {
  await page.addInitScript(() => { if (!localStorage.getItem('money-timeline-prefs')) localStorage.setItem('money-timeline-prefs', JSON.stringify({ tourOffered: true, language: 'en', updateCheck: false })); localStorage.setItem('money-timeline-fullscreen-tip', String(Date.now() + 864e5)); });
}
async function usePlan(page, request, items, settings) {
  await usePrefs(page);
  const r = await request.put('/api/plan', { data: payload(Object.assign({ startMonth: thisMonth(), startDay: 1, horizon: 12, openingCurrent: 2000, openingSavings: 1000 }, settings || {}), items) });
  expect(r.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.locator('#sync .st-text')).not.toHaveText('Connecting…');
}
const ITEMS = [
  { id: 'sal', kind: 'income', name: 'Salary', amount: 2000, day: 25 },
  { id: 'rent', kind: 'expense', name: 'Rent', amount: 900, day: 1 }];
const blurPx = loc => loc.evaluate(el => { const m = /blur\(([\d.]+)px\)/.exec(getComputedStyle(el).filter); return m ? parseFloat(m[1]) : 0; });

test('Hide amounts blurs the amounts on Month by month, and the lead balance harder than a normal amount', async ({ page, request }) => {
  await usePlan(page, request, ITEMS);
  await page.locator('#hideBtn').click();
  await expect(page.locator('html')).toHaveClass(/hide-amounts/);

  const lead = page.locator('#snap .kpi.lead .kpi-value .amt').first();
  const normal = page.locator('#snap .kpi.inout .amt, #snap .kpi:not(.lead) .amt').first();
  await expect.poll(() => blurPx(lead)).toBeGreaterThan(10);
  await expect.poll(() => blurPx(normal)).toBeGreaterThan(0);
  expect(await blurPx(lead)).toBeGreaterThan(await blurPx(normal));
  // and Whole plan's Total balance at the end of …
  const hero = page.locator('.kpi.hero .kpi-value .amt').first();
  await expect.poll(() => blurPx(hero)).toBeGreaterThan(10);

  await page.locator('#tab-months').click();
  await expect(page.locator('#view-months')).toBeVisible();
  const cells = page.locator('#ledger tbody td .amt');
  await expect.poll(() => cells.count()).toBeGreaterThan(0);
  expect(await cells.first().evaluate(el => getComputedStyle(el).filter)).toContain('blur');
  // every cell that shows a number is blurred (the "–" for nothing is not an amount)
  const unblurred = await page.locator('#ledger tbody td').evaluateAll(tds => tds.filter(td => /\d/.test(td.textContent) && !td.querySelector('.amt')).length);
  expect(unblurred).toBe(0);
});

test('The welcome card of an empty plan has a Load a backup button that opens the file chooser', async ({ page, request }) => {
  await usePrefs(page);
  const r = await request.put('/api/plan', { data: payload({ startMonth: thisMonth(), startDay: 1, horizon: 12 }, []) });
  expect(r.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.locator('#welcomeCard')).toBeVisible();
  const btn = page.locator('#welcomeCard').getByRole('button', { name: 'Load a backup' });
  await expect(btn).toBeVisible();
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), btn.click()]);
  expect(chooser.isMultiple()).toBe(false);
});
