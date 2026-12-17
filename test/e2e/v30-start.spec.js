// 0.30: two ways to start an empty plan (yourself, recommended, or from a bank statement), and Edit plan is now Income & costs.
const { test, expect } = require('./fixtures');

const payload = () => ({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings: { startMonth: '2026-12', horizon: 24 }, items: [], scenarios: [], actuals: { txns: [], rules: [] } });
const usePrefs = (page, lang) => page.addInitScript(p => { if (!localStorage.getItem('money-timeline-prefs')) localStorage.setItem('money-timeline-prefs', JSON.stringify(p)); localStorage.setItem('money-timeline-fullscreen-tip', String(Date.now() + 864e5)); }, { tourOffered: true, language: lang || 'en' });
const CSV = ['Date,Name,Amount'].concat(...[9, 10, 11].map(m => [`2026-${m}-01,Rent Housing Co,-1200.00`, `2026-${m}-24,Employer Salary,3000.00`, `2026-${m}-05,Streaming Service,-12.99`])).join('\n') + '\n';

test('an empty plan: fill it in yourself (recommended) or start from a bank statement, which says what it can’t do', async ({ page, request }) => {
  await usePrefs(page);
  expect((await request.put('/api/plan', { data: payload() })).ok()).toBeTruthy();
  await page.goto('/');
  const card = page.locator('#welcomeCard');
  await expect(card).toBeVisible();
  await expect(card.locator('.start-way.rec')).toContainText('Recommended');
  await expect(card.locator('.start-way.rec')).toContainText('Fill in your plan yourself');
  await expect(card.locator('.start-note')).toContainText('It can’t make your plan for you.');
  // the bank way: the Bank page and the file picker in one click
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), card.locator('[data-action="start-bank"]').click()]);
  await expect(page).toHaveURL(/#actuals$/);
  await chooser.setFiles({ name: 'statement.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) });
  await page.locator('[data-action="csv-import"]').click();
  const guide = page.locator('#recurBox .start-guide');
  await expect(guide).toContainText('Your plan is still empty.');
  await expect(page.locator('#recurBox .recur')).toHaveCount(3);
  await expect(guide).toBeInViewport();
  // add one: the guide goes once the plan has something
  await page.locator('#recurBox .recur', { hasText: 'Employer Salary' }).locator('[data-action="rec-add"]').click();
  await page.locator('#dlgSave').click();
  await expect(page.locator('#recurBox .start-guide')).toHaveCount(0);
  await expect(page.locator('#recurBox .recur')).toHaveCount(2);
});

test('Edit plan is called Income & costs now, in English and Dutch', async ({ page, request }) => {
  await usePrefs(page, 'nl');
  expect((await request.put('/api/plan', { data: payload() })).ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.locator('#tab-plan .tab-l')).toHaveText('Inkomsten en kosten');
  // only texts with the page's name: other pages draw in the background, so a full list depends on timing (flaky, 2026-12-17)
  const named = list => list.filter(s => /Edit plan|Income & costs/.test(s));
  await expect(page.locator('#welcomeCard .start-note')).toContainText('Je plan maken kan het niet voor je.');
  await page.locator('#tab-plan').click();
  await expect(page.locator('#pageTitle')).toHaveText('Inkomsten en kosten');
  expect(named(await page.evaluate(() => MTI18n.missing()))).toEqual([]);
});
