// End-to-end tests for the bugs found in the project review of 2026-10-21.
const { test, expect } = require('./fixtures');

const ym = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
const thisMonth = () => ym(new Date());
const payload = (settings, items, extra) => Object.assign({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings, items, scenarios: [], actuals: { txns: [], rules: [] } }, extra || {});
async function usePlan(page, request, settings, items, extra) {
  const r = await request.put('/api/plan', { data: payload(settings, items, extra) });
  expect(r.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.locator('#sync')).toContainText('Saved');
}
const saved = async request => (await request.get('/api/plan')).json();
const SALARY = { id: 'a', kind: 'income', name: 'Salary', amount: 3000 };

test('if the plan can’t be loaded, nothing is saved over it', async ({ page, request }) => {
  await request.put('/api/plan', { data: payload({ startMonth: thisMonth(), horizon: 12 }, [SALARY]) });
  const puts = [];
  await page.route('**/api/plan', route => {
    if (route.request().method() === 'GET') return route.fulfill({ status: 500, body: 'down' });
    puts.push(route.request().method());
    return route.continue();
  });
  await page.goto('/');
  await expect(page.locator('#sync')).toContainText('Couldn’t load your plan');
  await page.locator('#tab-plan').click();
  await page.locator('#addBtn').click();
  await page.locator('#f-name').fill('Something');
  await page.locator('#f-amount').fill('10');
  await page.locator('#dlgForm button[type="submit"]').click();
  await page.waitForTimeout(1500);
  expect(puts).toEqual([]);
  expect((await saved(request)).items.map(i => i.name)).toEqual(['Salary']);
});

test('a save over changes made in another window is refused and says so', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, [SALARY]);
  // another window saves a newer version
  await request.put('/api/plan', { data: Object.assign(payload({ startMonth: thisMonth(), horizon: 12 }, [Object.assign({}, SALARY, { amount: 9999 })]), { savedAt: new Date(Date.now() + 1000).toISOString() }) });
  await page.locator('#tab-plan').click();
  await page.locator('#itemsTable [data-action="edit"]').click();
  await page.locator('#f-amount').fill('3100');
  await page.locator('#dlgForm button[type="submit"]').click();
  await expect(page.locator('#sync')).toContainText('Changed in another window');
  expect((await saved(request)).items[0].amount).toBe(9999);
});

test('a bank rule without a word (only money in and an amount) survives a reload', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, [SALARY], { actuals: { txns: [{ id: 't1', date: thisMonth() + '-24', amount: 3000, name: 'Employer', desc: '', cat: '' }], rules: [{ dir: 'in', min: 1000, cat: 'Income' }] } });
  await page.reload();
  await expect(page.locator('#sync')).toContainText('Saved');
  await page.locator('#tab-actuals').click();
  await expect(page.locator('#rulesBox summary')).toContainText('1 rule');
});

test('"Clear examples" while a scenario is open keeps the scenario’s items out of the main plan', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, []);
  await page.locator('#welcomeCard [data-action="demo-wizard"]').click();   // the wizard, then its classic demo
  await page.locator('#demoDlg [data-action="load-demo"]').click();
  await expect(page.locator('#banners')).toContainText('example numbers');
  await page.evaluate(() => localStorage.setItem('money-timeline-scenario-color-tip', 'off'));
  await page.locator('#planRow .plan-chip').nth(1).click();
  await page.locator('#tab-plan').click();
  await page.locator('[data-action="kind"][data-kind="income"]').click();
  await page.locator('#addBtn').click();
  await page.locator('#f-name').fill('Only in the scenario');
  await page.locator('#f-amount').fill('100');
  await page.locator('#dlgForm button[type="submit"]').click();
  await page.locator('#tab-overview').click();   // the example banner shows on Overview only (0.15.2)
  await page.locator('#clearExBtn').click();
  await page.locator('#askYes').click();
  await expect.poll(async () => (await saved(request)).items.length, { timeout: 10000 }).toBe(0);
  expect((await saved(request)).scenarios.length).toBe(0);
});

test('"Delete everything" also removes scenarios, bank data and People, and can be undone', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, [SALARY], {
    scenarios: [{ id: 'sc1', name: 'Try', color: 'pink', settings: { startMonth: thisMonth(), horizon: 12 }, items: [SALARY] }],
    actuals: { txns: [{ id: 't1', date: thisMonth() + '-02', amount: -5, name: 'Cafe', desc: '', cat: '' }], rules: [{ word: 'cafe', cat: 'Going out' }] },
    people: { contacts: [{ id: 'c1', name: 'Sam' }], entries: [{ id: 'e1', contact: 'c1', date: thisMonth() + '-01', amount: 20, dir: 'gave', note: '' }] },
  });
  await page.locator('#tab-plan').click();
  await page.locator('#resetBtn').click();
  await page.locator('#askYes').click();
  await expect.poll(async () => { const p = await saved(request); return [p.items.length, p.scenarios.length, p.actuals.txns.length, p.actuals.rules.length, p.people.entries.length]; }, { timeout: 10000 }).toEqual([0, 0, 0, 0, 0]);
  await page.locator('#undoBtn').click();
  await page.locator('#askYes').click();
  await expect.poll(async () => { const p = await saved(request); return [p.items.length, p.scenarios.length, p.actuals.txns.length, p.people.entries.length]; }, { timeout: 10000 }).toEqual([1, 1, 1, 1]);
});

test('undo keeps you in the scenario you are working in', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, [SALARY], { scenarios: [{ id: 'sc1', name: 'Try', color: 'pink', settings: { startMonth: thisMonth(), horizon: 12 }, items: [SALARY] }] });
  await page.evaluate(() => localStorage.setItem('money-timeline-scenario-color-tip', 'off'));
  await page.locator('#planRow [data-plan="sc1"]').click();
  await page.locator('#tab-plan').click();
  await page.locator('#itemsTable [data-action="edit"]').click();
  await page.locator('#f-amount').fill('4000');
  await page.locator('#dlgForm button[type="submit"]').click();
  await page.locator('#undoBtn').click();
  await page.locator('#askYes').click();
  await expect(page.locator('html')).toHaveAttribute('data-plan', 'pink');
  await expect(page.locator('#planRow [data-plan="sc1"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#itemsTable')).toContainText('3,000');
});

test('"Download this page" from the server gives a page that saves into itself, not to the server', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, [SALARY]);
  await page.locator('#tab-plan').click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="download-page"]').click()]);
  const html = require('fs').readFileSync(await dl.path(), 'utf8');
  expect(html).not.toContain("name: 'the server'");   // the server's loading code is left out
  expect(html).toContain('id="mt-data"');
  expect(html).toContain('Salary');
});
