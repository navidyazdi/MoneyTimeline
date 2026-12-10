// 0.24: Hide amounts (eye button in the header, Alt+H): money is blurred, and it stays on after a reload.
const { test, expect } = require('./fixtures');

const pad = n => String(n).padStart(2, '0');
const thisMonth = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };
const payload = (settings, items) => ({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings, items, scenarios: [], actuals: { txns: [], rules: [] } });
async function usePlan(page, request) {
  await page.addInitScript(() => { if (!localStorage.getItem('money-timeline-prefs')) localStorage.setItem('money-timeline-prefs', JSON.stringify({ tourOffered: true, language: 'en', updateCheck: false })); localStorage.setItem('money-timeline-fullscreen-tip', String(Date.now() + 864e5)); });
  const r = await request.put('/api/plan', { data: payload({ startMonth: thisMonth(), startDay: 1, horizon: 12, openingCurrent: 2000, openingSavings: 1000 }, [
    { id: 'sal', kind: 'income', name: 'Salary', amount: 2000, day: 25 },
    { id: 'rent', kind: 'expense', name: 'Rent', amount: 900, day: 1 }]) });
  expect(r.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.locator('#sync .st-text')).not.toHaveText('Connecting…');
}
const filterOf = loc => loc.evaluate(el => getComputedStyle(el).filter);

test('Hide amounts: the eye button blurs the money, a reload keeps it, Alt+H toggles', async ({ page, request }) => {
  await usePlan(page, request);
  const btn = page.locator('#hideBtn');
  await expect(btn).toHaveAttribute('aria-pressed', 'false');
  const kpi = page.locator('.kpi-value').first();
  await expect(kpi).toBeVisible();
  expect(await filterOf(kpi)).toBe('none');

  await btn.click();
  await expect(btn).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('html')).toHaveClass(/hide-amounts/);
  await expect.poll(() => page.locator('.kpi-value .amt').first().evaluate(el => getComputedStyle(el).filter)).not.toBe('none');
  expect(await filterOf(btn)).toBe('none');

  await page.reload();
  await expect(page.locator('#sync .st-text')).not.toHaveText('Connecting…');
  await expect(page.locator('html')).toHaveClass(/hide-amounts/);
  await expect(page.locator('#hideBtn')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => page.locator('.kpi-value .amt').count()).toBeGreaterThan(0);

  await page.keyboard.press('Alt+H');
  await expect(page.locator('html')).not.toHaveClass(/hide-amounts/);
  await expect(page.locator('#hideBtn')).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Alt+H');
  await expect(page.locator('html')).toHaveClass(/hide-amounts/);
  await page.locator('#hideBtn').click();
  await page.reload();
  await expect(page.locator('#sync .st-text')).not.toHaveText('Connecting…');
  await expect(page.locator('html')).not.toHaveClass(/hide-amounts/);
});
