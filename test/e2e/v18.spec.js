// 0.18: what if (sliders and leaving items out, saved as a scenario), regular payments found in the bank imports,
// a warning a month ahead, and a flow chart of where the money goes on Dashboards.
const { test, expect } = require('./fixtures');

const pad = n => String(n).padStart(2, '0');
const thisMonth = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };
const monthsAgo = (k, day) => { const d = new Date(); const m = new Date(d.getFullYear(), d.getMonth() - k, 1); return m.getFullYear() + '-' + pad(m.getMonth() + 1) + '-' + pad(day); };
const payload = (settings, items, extra) => Object.assign({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings, items, scenarios: [], actuals: { txns: [], rules: [] } }, extra || {});
async function usePlan(page, request, settings, items, extra) {
  const r = await request.put('/api/plan', { data: payload(settings, items, extra) });
  expect(r.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.locator('#sync .st-text')).not.toHaveText('Connecting…');
}
const usePrefs = (page, more) => page.addInitScript(more => { if (!localStorage.getItem('money-timeline-prefs')) localStorage.setItem('money-timeline-prefs', JSON.stringify(Object.assign({ tourOffered: true, language: 'en', updateCheck: false }, more || {}))); localStorage.setItem('money-timeline-fullscreen-tip', String(Date.now() + 864e5)); }, more || {});
const ST = o => Object.assign({ startMonth: thisMonth(), startDay: 1, horizon: 12, openingCurrent: 2000 }, o || {});
const SAL = { id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24 };
const RENT = a => ({ id: 'rent', kind: 'expense', name: 'My rent', amount: a, day: 1, category: 'Housing' });
const goTo = (page, tab) => page.evaluate(t => { location.hash = '#' + t; }, tab);

test('what if: a slider shows the result next to the plan; save it as a scenario and your plan stays as it was', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), [SAL, RENT(1200)]);
  const sum = page.locator('#wiSummary');
  await expect(sum).toContainText('Move a slider or leave out an item');
  // rent is the only regular cost: 10% more is 120 a month, 1,440 in the twelve months
  await page.locator('#wiCosts').fill('10');
  await expect(page.locator('#wiCostsOut')).toHaveText('+10%');
  await expect(sum).toContainText('End of the plan');
  await expect(sum).toContainText('(−€1,440)');
  await expect(sum).toContainText('Still on track.');
  await expect(page.locator('#wiLegend')).toContainText('What if');
  // a lot less each month: not on track any more
  await page.locator('#wiIncome').fill('-30');
  await page.locator('#wiMonthly').fill('-1000');
  await expect(sum).toContainText('Then: not on track. Below zero in');
  await page.locator('#wiIncome').fill('0');
  await page.locator('#wiMonthly').fill('0');
  // save: a scenario with the change, opened
  await page.locator('[data-action="wi-save"]').click();
  await expect(page.locator('#scBar')).toContainText('What if: costs +10%');
  await expect(sum).toContainText('Move a slider');   // the sliders start again from the scenario
  const plan = await (await request.get('/api/plan')).json().catch(() => null);
  if (plan && plan.items) expect(plan.items.find(i => i.id === 'rent').amount).toBe(1200);   // the main plan is not changed
  await expect(page.locator('#scBar')).toContainText('Back to the main plan');
});

test('what if: leave an item out, and put it back', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), [SAL, RENT(1200)]);
  await page.locator('#wiDrop').selectOption('rent');
  await expect(page.locator('#wiDrops')).toContainText('My rent');
  await expect(page.locator('#wiSummary')).toContainText('(+€14,400)');
  await expect(page.locator('#wiDrop option[value="rent"]')).toHaveCount(0);
  await page.locator('[data-action="wi-undrop"]').click();
  await expect(page.locator('#wiDrops')).toBeEmpty();
  await expect(page.locator('#wiSummary')).toContainText('Move a slider');
  // nothing changed: saving says so
  await page.locator('[data-action="wi-save"]').click();
  await expect(page.locator('body')).toContainText('Change something first.');
});

test('regular payments in the bank: shown on the Bank page, add one to the plan or say it isn’t regular (kept with the plan)', async ({ page, request }) => {
  await usePrefs(page);
  const tx = (id, date, amount, name) => ({ id, date, amount, name, desc: '' });
  const txns = [3, 2, 1].map(k => tx('g' + k, monthsAgo(k, 5), -30, 'Gym Co ' + (100 + k)))
    .concat([3, 2, 1].map(k => tx('r' + k, monthsAgo(k, 1), -1200, 'My rent')))
    .concat([3, 2, 1].map(k => tx('s' + k, monthsAgo(k, 10), -(20 + k * 30), 'Shop')));
  await usePlan(page, request, ST(), [SAL, RENT(1200)], { actuals: { txns, rules: [] } });
  await goTo(page, 'actuals');
  const box = page.locator('#recurBox');
  await expect(box).toBeVisible();
  await expect(box).toContainText('Regular payments in your bank');
  await expect(box.locator('.recur')).toHaveCount(1);   // not the rent (in the plan), not the shop (different amounts)
  await expect(box).toContainText('Gym Co 101');
  await expect(box).toContainText('about the 5th');
  await expect(box).toContainText('3 months in a row');
  await box.locator('[data-action="rec-add"]').click();
  await expect(page.locator('#dlg')).toBeVisible();
  await expect(page.locator('#f-name')).toHaveValue('Gym Co 101');
  await expect(page.locator('#f-amount')).toHaveValue('30');
  await page.locator('#dlgCancel').click();
  await box.locator('[data-action="rec-ignore"]').click();
  await expect(box).toBeHidden();
  // saved with the plan, so it stays away after a reload
  await expect.poll(async () => ((await (await request.get('/api/plan')).json()).actuals || {}).ignore || []).toEqual(['out:gym co']);
  await page.reload();
  await goTo(page, 'actuals');
  await expect(page.locator('#csvFile')).toBeAttached();
  await expect(box).toBeHidden();
});

test('a warning a month ahead: a notification when the money goes below zero soon, once', async ({ page, request }) => {
  await page.addInitScript(() => {
    window.__notes = [];
    window.Notification = class { constructor(title, o) { window.__notes.push({ title, body: o && o.body }); } static get permission() { return 'granted'; } static requestPermission() { return Promise.resolve('granted'); } };
  });
  await usePrefs(page, { notifyAhead: true });
  // 1,000 to start, 1,500 out on the 1st: below zero this month
  await usePlan(page, request, ST({ openingCurrent: 1000 }), [RENT(1500)]);
  await expect.poll(() => page.evaluate(() => window.__notes.length), { timeout: 10000 }).toBe(1);
  const n = await page.evaluate(() => window.__notes[0]);
  expect(n.title).toBe('Money Timeline: watch out');
  expect(n.body).toMatch(/^Your money goes below zero in \w+ \d{4}\.$/);
  // not again after a reload
  await page.reload();
  await expect(page.locator('#sync .st-text')).not.toHaveText('Connecting…');
  await page.waitForTimeout(4000);
  expect(await page.evaluate(() => window.__notes.length)).toBe(0);
  // the setting is in Settings, Notifications
  await goTo(page, 'settings');
  await expect(page.locator('#set-ahead')).toBeChecked();
});

test('Dashboards: the flow chart shows where this month’s money comes from and goes, with what is left over', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), [SAL, RENT(1200), { id: 'food', kind: 'expense', name: 'Food', amount: 400, day: 3, category: 'Groceries' }]);
  await goTo(page, 'dashboards');
  const flow = page.locator('[data-type="flow"]').first();
  await expect(flow).toBeVisible();
  await expect(flow.locator('svg')).toHaveAttribute('aria-label', 'Where the money comes from and goes');
  await expect(flow).toContainText('Income · €3,000');
  await expect(flow).toContainText('Housing · €1,200');
  await expect(flow).toContainText('Groceries · €400');
  await expect(flow).toContainText('Left over · €1,400');
});
