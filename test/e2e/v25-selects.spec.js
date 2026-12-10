// 0.25: dropdowns that look like select2 (src/app/selects.js): a trigger button, a floating list, the real select stays the source of truth.
const { test, expect } = require('./fixtures');

const pad = n => String(n).padStart(2, '0');
const thisMonth = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };
const payload = (settings, items) => ({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings, items, scenarios: [], actuals: { txns: [], rules: [] } });
async function usePlan(page, request, hash) {
  const settings = { startMonth: thisMonth(), startDay: 1, horizon: 12, openingCurrent: 2000, openingSavings: 1000 };
  const r = await request.put('/api/plan', { data: payload(settings, [{ id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24 }]) });
  expect(r.ok()).toBeTruthy();
  await page.addInitScript(() => { localStorage.setItem('money-timeline-prefs', JSON.stringify({ tourOffered: true, language: 'en', updateCheck: false })); localStorage.setItem('money-timeline-fullscreen-tip', String(Date.now() + 864e5)); });
  await page.goto('/' + (hash || ''));
  await expect(page.locator('#sync .st-text')).not.toHaveText('Connecting…');
}
const trigger = (page, id) => page.locator('#' + id + ' + .sel2-trigger');

test('Settings: the currency dropdown shows the choice, searches, picks with Enter and closes with Esc', async ({ page, request }) => {
  await usePlan(page, request, '#settings');
  const cur = trigger(page, 's-currency');
  await cur.scrollIntoViewIfNeeded();
  await expect(cur).toContainText('EUR');
  await expect(cur).toHaveAttribute('role', 'combobox');
  await expect(cur).toHaveAttribute('aria-expanded', 'false');
  await cur.click();
  await expect(cur).toHaveAttribute('aria-expanded', 'true');
  const pop = page.locator('.sel2-pop');
  await expect(pop).toBeVisible();
  await expect(pop.locator('[role="option"][aria-selected="true"]')).toContainText('EUR');
  // a long list: a search box on top that filters
  const q = pop.locator('.sel2-q');
  await expect(q).toBeFocused();
  const all = await pop.locator('.sel2-opt').count();
  await q.fill('usd');
  await expect(pop.locator('.sel2-opt')).toHaveCount(1);
  expect(all).toBeGreaterThan(8);
  await q.fill('zzzz');
  await expect(pop.locator('.sel2-empty')).toBeVisible();
  await q.fill('gb');
  await page.keyboard.press('Enter');
  await expect(pop).toHaveCount(0);
  await expect(page.locator('#s-currency')).toHaveValue('GBP');
  await expect(cur).toContainText('GBP');
  await expect(page.locator('#pageSub, header').first()).toContainText('GBP');
  // Esc closes without changing anything, and the keys move through the list
  await cur.focus();
  await page.keyboard.press('ArrowDown');
  await expect(pop).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(pop).toHaveCount(0);
  await expect(page.locator('#s-currency')).toHaveValue('GBP');
});

test('Settings: a short list has no search box; arrows and Enter pick; clicking an option picks too', async ({ page, request }) => {
  await usePlan(page, request, '#settings');
  const fmt = trigger(page, 'set-datefmt');
  await fmt.scrollIntoViewIfNeeded();
  await expect(fmt).toContainText('21 Oct 2026');
  await fmt.click();
  const pop = page.locator('.sel2-pop');
  await expect(pop.locator('.sel2-q')).toHaveCount(0);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.locator('#set-datefmt')).toHaveValue('num');
  await expect(fmt).toContainText('21/10/2026');
  await fmt.click();
  await pop.locator('.sel2-opt', { hasText: '21 Oct 2026' }).click();
  await expect(page.locator('#set-datefmt')).toHaveValue('dmy');
  // clicking the label opens the list too
  await page.locator('label[for="set-datefmt"] > span').first().click();
  await expect(pop).toBeVisible();
  await page.keyboard.press('Escape');
});

test('the item window: "How often" picks from the dropdown, above the dialog', async ({ page, request }) => {
  await usePlan(page, request, '#editor');
  await page.locator('#addAnyBtn').click();
  await page.locator('[data-action="add-item"]', { hasText: 'regular cost' }).click();
  const dlg = page.locator('#dlg');
  await expect(dlg).toBeVisible();
  const every = trigger(page, 'f-every');
  await expect(every).toContainText('Monthly');
  await every.click();
  const pop = dlg.locator('.sel2-pop');
  await expect(pop).toBeVisible();
  await pop.locator('.sel2-opt', { hasText: 'Quarterly' }).click();
  await expect(page.locator('#f-every')).toHaveValue('3');
  await expect(every).toContainText('Quarterly');
  // Esc closes the list but not the window
  await every.click();
  await page.keyboard.press('Escape');
  await expect(pop).toHaveCount(0);
  await expect(dlg).toBeVisible();
  // code can still set the real select
  await page.locator('#f-every').selectOption('12');
  await expect(every).toContainText('Yearly');
});

test('on a phone the native select stays (no custom trigger) @phone', async ({ page, request }) => {
  await usePlan(page, request, '#settings');
  await expect(page.locator('#s-currency')).toBeAttached();
  await expect(page.locator('.sel2-trigger')).toHaveCount(0);
  await expect(page.locator('select.sel2-native')).toHaveCount(0);
});
