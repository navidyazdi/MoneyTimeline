// End-to-end tests for the Settings page: your name, numbers, week start, colors, display options, lock and AI buttons.
const { test, expect } = require('./fixtures');

const ym = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
const thisMonth = () => ym(new Date());
const plusMonths = k => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + k); return ym(d); };
const payload = (settings, items, extra) => Object.assign({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings, items, scenarios: [], actuals: { txns: [], rules: [] } }, extra || {});
async function usePlan(page, request, settings, items, extra) {
  const r = await request.put('/api/plan', { data: payload(settings, items, extra) });
  expect(r.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.locator('#sync')).toContainText('Saved');
}
const ITEMS = [{ id: 'a', kind: 'income', name: 'Salary', amount: 3000 }, { id: 'b', kind: 'expense', name: 'Rent', amount: 1234.5, category: 'Housing' }];
const openSettings = page => page.locator('#settingsBtn').click();

test('settings: name, number format and colors, and currency moved here from Income & costs', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, ITEMS);
  await page.locator('#tab-plan').click();
  await expect(page.locator('#prefsPanel')).toHaveCount(0);
  await page.locator('#gearBtn').click();   // the old gear leads to Settings
  await expect(page.locator('#view-settings')).toBeVisible();
  await page.locator('#set-name').fill('Navid');
  await page.locator('#set-name').press('Tab');
  await expect(page.locator('#planMeta')).toContainText('Navid’s plan ·');
  await page.locator('#s-locale').selectOption('de-DE');
  await expect.poll(async () => (await (await request.get('/api/plan')).json()).settings.locale, { timeout: 10000 }).toBe('de-DE');
  await expect(page.locator('#set-lang option[value="nl"]')).not.toHaveAttribute('disabled');   // Dutch since 0.15
  await expect(page.locator('#set-lang option[value="hi"]')).toHaveAttribute('disabled', '');
  // colors on the page and in the Appearance popup are the same setting
  await page.locator('#setColors input[value="pink"]').check({ force: true });
  await expect(page.locator('html')).toHaveAttribute('data-accent', 'pink');
  await page.locator('#themeBtn').click();
  await expect(page.locator('#themeColors input[value="pink"]')).toBeChecked();
  await page.locator('#themeDlg button[value="ok"]').click();
  await page.reload();
  await expect(page.locator('#sync')).toContainText('Saved');
  await expect(page.locator('#planMeta')).toContainText('Navid’s plan');
  await expect(page.locator('#snap')).toContainText('€');
});

test('weeks can start on Sunday', async ({ page, request }) => {
  // a Wednesday: in a Monday week it belongs to the Monday before, in a Sunday week to the Sunday before
  const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + 2);
  while (d.getDay() !== 3) d.setDate(d.getDate() + 1);
  const month = ym(d), day = d.getDate();
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, [{ id: 'o', kind: 'once', dir: 'out', name: 'Gift', amount: 50, month, day, category: 'Gifts' }]);
  const label = async () => { await page.locator('#tab-plan').click(); await page.locator('[data-action="kind"][data-kind="once"]').click(); await page.locator('#onceGroup').selectOption('week'); return page.locator('#itemsTable tr.grp-row').first().innerText(); };
  const monday = await label();
  await openSettings(page);
  await page.locator('#set-week').selectOption('0');
  const sunday = await label();
  expect(monday).not.toBe(sunday);
  const dayOf = s => +(s.match(/Week of (\d+)/) || [])[1];   // the day comes first: Week of 2 Dec
  expect(dayOf(monday) === day - 2 || dayOf(monday) > 25).toBeTruthy();
  expect(dayOf(sunday) === day - 3 || dayOf(sunday) > 25).toBeTruthy();
});

test('display options: the last-changes line and the check-in reminder can be switched off', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: plusMonths(-1), horizon: 12 }, ITEMS);
  await expect(page.locator('#banners')).toContainText('Time for a check-in');
  await openSettings(page);
  await page.locator('#set-checkin').uncheck();
  await page.locator('#set-recent').uncheck();
  await page.locator('#tab-overview').click();
  await expect(page.locator('#banners')).not.toContainText('Time for a check-in');
  await page.locator('#tab-plan').click();
  await page.locator('#itemsTable [data-action="del"]').first().click();
  await page.locator('#askYes').click();
  await expect(page.locator('#changeList .chg')).toHaveCount(1);
  await expect(page.locator('#recentChanges')).toBeHidden();
});

test('AI buttons only show when local AI is switched on, and explain what is missing', async ({ page, request }) => {
  const m = thisMonth();
  await usePlan(page, request, { startMonth: m, horizon: 12 }, ITEMS, { actuals: { txns: [{ id: 't1', date: m + '-02', amount: -20, desc: 'Shop', cat: '' }], rules: [] } });
  await expect(page.locator('.ai-btn:visible')).toHaveCount(0);
  await openSettings(page);
  await expect(page.locator('#aiForm')).toBeHidden();
  await page.locator('#set-ai').check();
  await expect(page.locator('#aiForm')).toBeVisible();
  await expect(page.locator('#aiStatus')).toContainText('Not set up');
  // the buttons show in the overview, Income & costs, Categories and the Bank tab
  await page.locator('#tab-overview').click();
  await expect(page.locator('#viewBar .ai-btn')).toBeVisible();
  await page.locator('#tab-plan').click();
  await expect(page.locator('#itemsPanel .ai-btn')).toBeVisible();
  await page.locator('[data-action="kind"][data-kind="categories"]').click();
  await expect(page.locator('#catPanel .ai-btn')).toBeVisible();
  await page.locator('#tab-actuals').click();
  await expect(page.locator('#view-actuals .card-head .ai-btn')).toBeVisible();
  // without an MCP server: a popup that leads to Settings
  await page.locator('#view-actuals .card-head .ai-btn').click();
  await expect(page.locator('#askTitle')).toHaveText('Set up your local AI first');
  await page.locator('#askYes').click();
  await expect(page.locator('#view-settings')).toBeVisible();
  await page.locator('#set-mcp').fill('http://localhost:3000/mcp');
  await page.locator('#set-mcp').press('Tab');
  await expect(page.locator('#aiStatus')).toContainText('Not connected yet');
  await page.locator('#tab-actuals').click();
  await page.locator('#view-actuals .card-head .ai-btn').click();
  await expect(page.locator('#askTitle')).toHaveText('Coming soon');
  await expect(page.locator('#askBody')).toContainText('http://localhost:3000/mcp');
  await page.locator('#askYes').click();
  // remembered after reloading; switching off hides them again
  await page.reload();
  await expect(page.locator('#sync')).toContainText('Saved');
  await expect(page.locator('html')).toHaveAttribute('data-ai', 'on');
  await openSettings(page);
  await page.locator('#set-ai').uncheck();
  await page.locator('#tab-overview').click();
  await expect(page.locator('.ai-btn:visible')).toHaveCount(0);
});

test('password: encrypts the plan, locks and unlocks, stays encrypted after reloading, and is turned off with the current password', async ({ page, request }) => {
  const PW = 'vijf appels op de fiets';
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, ITEMS);
  await expect(page.locator('#lockBtn')).toBeHidden();
  await openSettings(page);
  // a weak password: allowed, but only after a red warning (Choose a stronger one goes back)
  await page.locator('#lk-new').fill('tulip4242');
  await page.locator('#lk-rep').fill('tulip4242');
  await page.locator('[data-action="lock-set"]').click();
  await expect(page.locator('#askTitle')).toHaveText('This password is weak');
  await page.locator('#askNo').click();
  await page.locator('#lk-new').fill(PW);
  await expect(page.locator('#lockCard .pw-meter')).toHaveAttribute('data-score', /[34]/);
  await page.locator('#lk-rep').fill(PW + 'x');
  await page.locator('[data-action="lock-set"]').click();
  await expect(page.locator('#toast')).toContainText('aren’t the same');
  await page.locator('#lk-rep').fill(PW);
  await page.locator('[data-action="lock-set"]').click();
  // the recovery code: the next step waits until you say you saved it
  await expect(page.locator('#rcCode')).toHaveText(/^([0-9A-Z]{4}-){7}[0-9A-Z]{4}$/);
  await expect(page.locator('#askYes')).toBeDisabled();
  await page.locator('#rcOk').check();
  await page.locator('#askYes').click();
  // the server kept the unencrypted versions from before: they can go
  const before = (await (await request.get('/api/versions')).json()).length;
  await expect(page.locator('#askTitle')).toHaveText('Remove the unencrypted copies?');
  await page.locator('#askYes').click();
  await expect(page.locator('#toast')).toContainText('unencrypted older');
  await expect.poll(async () => (await (await request.get('/api/versions')).json()).length).toBeLessThan(before + 1);
  for (const v of await (await request.get('/api/versions')).json()) expect((await (await request.get('/api/versions/' + v.id)).json()).encrypted).toBe(true);
  await expect(page.locator('#lockBtn')).toBeVisible();
  await expect(page.locator('#set-lockmin')).toHaveValue('15');
  // the server only has the plan encrypted, and nothing readable is left in the browser
  await expect.poll(async () => (await (await request.get('/api/plan')).json()).encrypted, { timeout: 10000 }).toBe(true);
  const stored = JSON.stringify(await (await request.get('/api/plan')).json());
  expect(stored).not.toContain('Salary');
  expect(stored).not.toContain('1234');
  expect(await page.evaluate(() => Object.keys(localStorage).map(k => localStorage.getItem(k)).join(' '))).not.toContain('Salary');
  await page.locator('#lockBtn').click();
  await expect(page.locator('#lockScreen')).toBeVisible();
  await expect(page.locator('.app')).toBeHidden();
  await page.locator('#unlockPw').fill('wrong');
  await page.keyboard.press('Enter');
  await expect(page.locator('#unlockErr')).toContainText('That isn’t the password.');
  await page.locator('#unlockPw').fill(PW);
  await page.keyboard.press('Enter');
  await expect(page.locator('#lockScreen')).toBeHidden();
  await expect(page.locator('.app')).toBeVisible();
  await page.reload();
  await expect(page.locator('#lockTitle')).toHaveText('Your plan is encrypted');
  await page.locator('#unlockPw').fill(PW);
  await page.keyboard.press('Enter');
  await expect(page.locator('.app')).toBeVisible();
  await expect(page.locator('#sync')).toContainText('Saved');
  await openSettings(page);
  await page.locator('#lk-cur').fill('nope');
  await page.locator('[data-action="lock-remove"]').click();
  await expect(page.locator('#toast')).toContainText('current password');
  await page.locator('#lk-cur').fill(PW);
  await page.locator('[data-action="lock-remove"]').click();
  await page.locator('#askYes').click();
  await expect(page.locator('#lockBtn')).toBeHidden();
  await expect.poll(async () => (await (await request.get('/api/plan')).json()).items, { timeout: 10000 }).toHaveLength(2);
  await page.reload();
  await expect(page.locator('#lockScreen')).toBeHidden();
});

test('lock: the page locks itself after the chosen time without activity', async ({ page, request }) => {
  await page.clock.install();
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, ITEMS);
  await openSettings(page);
  await page.locator('#lk-new').fill('vijf appels op de fiets');
  await page.locator('#lk-rep').fill('vijf appels op de fiets');
  await page.locator('[data-action="lock-set"]').click();
  await page.locator('#rcOk').check();
  await page.locator('#askYes').click();
  await expect(page.locator('#askTitle')).toHaveText('Remove the unencrypted copies?');
  await page.locator('#askNo').click();   // keep the older versions
  await expect(page.locator('#lockBtn')).toBeVisible();
  await page.locator('#set-lockmin').fill('1');
  await page.locator('#set-lockmin').press('Tab');
  await page.clock.fastForward('00:40');
  await expect(page.locator('#lockScreen')).toBeHidden();
  await page.clock.fastForward('00:30');
  await expect(page.locator('#lockScreen')).toBeVisible();
});
