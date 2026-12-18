// 0.41: savings goals that follow an account. The goal window offers it and hides "Already saved"; the goals in one
// account share its balance, the soonest deadline first; bank transactions of the account show how it really stands on
// Overview and in Month in review; Persian and the phone show it too.
const { test, expect } = require('./fixtures');

const pad = n => String(n).padStart(2, '0');
const mAdd = k => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + k); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };
const payload = (settings, items, extra) => Object.assign({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings, items, scenarios: [], actuals: { txns: [], rules: [] } }, extra || {});
async function usePlan(page, request, settings, items, extra) {
  const r = await request.put('/api/plan', { data: payload(settings, items, extra) });
  expect(r.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.locator('#sync .st-text')).not.toHaveText('Connecting…');
}
const saved = async request => (await request.get('/api/plan')).json();
const usePrefs = (page, lang) => page.addInitScript(p => {
  localStorage.setItem('money-timeline-prefs', JSON.stringify(p));
  localStorage.setItem('money-timeline-fullscreen-tip', String(Date.now() + 864e5));
}, { tourOffered: true, checkinReminder: false, language: lang || 'en' });
const ACCTS = [
  { id: 'c1', name: 'Everyday', type: 'current', opening: 2000 },
  { id: 's1', name: 'Rainy day', type: 'savings', opening: 6000 },
  { id: 's2', name: 'Goals', type: 'savings', opening: 3000 },
];
const ST = () => ({ startMonth: mAdd(0), startDay: 1, horizon: 12, accounts: ACCTS });
const ITEMS = () => [
  { id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24 },
  { id: 'trip', kind: 'goal', name: 'Trip', target: 4000, deadline: mAdd(14), toAccount: 's2', follow: true },
];
// this month's 1st: -500 out of the goals account; last month: a deposit, so its end is known
const TXNS = () => [
  { id: 't1', date: mAdd(0) + '-01', amount: -500, name: 'To current account', acct: 's2' },
  { id: 't0', date: mAdd(-1) + '-10', amount: 300, name: 'Deposit', acct: 's2' },
];

test('goal follow: the window offers it, and goals in one account share it by deadline', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), ITEMS());
  await page.locator('#tab-plan').click();
  await page.locator('[data-action="kind"][data-kind="goal"]').click();
  const trip = page.locator('#itemsTable tr', { hasText: 'Trip' });
  await expect(trip).toContainText('€3,000');
  await expect(trip.locator('.note', { hasText: 'Goals' })).toHaveText('Follows Goals');
  // a new goal, sooner: it gets the account's money first
  await page.locator('#addBtn').click();
  await page.locator('#f-name').fill('Car');
  await page.locator('#f-target').fill('2000');
  await page.locator('#f-toAccount').selectOption({ label: 'Goals' });
  await expect(page.locator('#f-have')).toBeVisible();
  await expect(page.locator('#goalFrom')).toBeHidden();
  await page.locator('#f-follow').check();
  await expect(page.locator('#f-have')).toBeHidden();
  await expect(page.locator('#goalFrom')).toHaveText('€2,000 of the account’s balance on the start date counts for it.');
  await page.locator('#dlgSave').click();
  await expect.poll(async () => ((await saved(request)).items.find(i => i.name === 'Car') || {}).follow).toBe(true);
  await expect(page.locator('#itemsTable tr', { hasText: 'Car' })).toContainText('€2,000');
  await expect(trip).toContainText('€1,000');
  // switched off again: it uses what you typed
  await page.locator('#itemsTable tr', { hasText: 'Car' }).locator('td.nm span').first().dblclick();
  await expect(page.locator('#f-follow')).toBeChecked();
  await page.locator('#f-follow').uncheck();
  await page.locator('#f-have').fill('100');
  await page.locator('#dlgSave').click();
  await expect.poll(async () => ((await saved(request)).items.find(i => i.name === 'Car') || {}).follow).toBe(undefined);
  await expect(page.locator('#itemsTable tr', { hasText: 'Car' })).toContainText('€100');
  await expect(trip).toContainText('€3,000');
});

test('goal follow: Overview shows the real balance and how far it is from the plan', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), ITEMS(), { actuals: { txns: TXNS(), rules: [] } });
  const gl = page.locator('#goalsCard .gl', { hasText: 'Trip' });
  await expect(gl.locator('.gl-real .tag')).toHaveText('Goals');
  await expect(gl.locator('.gl-real')).toContainText('In the account: €2,500 on');
  await expect(gl.locator('.gl-real')).toContainText('€500 behind the plan');
});

test('goal follow: Month in review says what the goal has at the end of the month', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), ITEMS(), { actuals: { txns: TXNS(), rules: [] } });
  await page.locator('#reviewCard [data-action="review-open"]').click();
  await expect(page.locator('#rvBody')).toContainText('Trip has €3,000 in its account');
});

test('goal follow: in Persian', async ({ page, request }) => {
  await usePrefs(page, 'fa');
  await usePlan(page, request, ST(), ITEMS(), { actuals: { txns: TXNS(), rules: [] } });
  // names you typed stay as they are: the goal (it was translated as a word before) and the account
  const gl = page.locator('#goalsCard .gl', { hasText: 'Trip' });
  await expect(gl.locator('.gl-top')).toContainText('Trip');
  const real = gl.locator('.gl-real');
  await expect(real.locator('.tag')).toHaveText('Goals');
  await expect(real).toContainText('در حساب:');
  await expect(real).toContainText('عقب‌تر از برنامه');
  await page.locator('#tab-plan').click();
  await page.locator('[data-action="kind"][data-kind="goal"]').click();
  await expect(page.locator('#itemsTable tr', { hasText: 'Trip' }).locator('.note', { hasText: 'Goals' })).toHaveText('دنبال‌کردن Goals');
});

test('goal follow: on a phone @phone', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), ITEMS(), { actuals: { txns: TXNS(), rules: [] } });
  const real = page.locator('#goalsCard .gl', { hasText: 'Trip' }).locator('.gl-real');
  await expect(real).toContainText('€500 behind the plan');
  const box = await real.boundingBox();
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize().width);
});
