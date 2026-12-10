// 0.13: where a number comes from (Ctrl+Shift+click), and removing the demo data from the plan and its backups.
const { test, expect } = require('./fixtures');

const pad = n => String(n).padStart(2, '0');
const thisMonth = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };
const payload = (settings, items, extra) => Object.assign({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings, items, scenarios: [], actuals: { txns: [], rules: [] } }, extra || {});
async function usePlan(page, request, settings, items, extra) {
  const r = await request.put('/api/plan', { data: payload(settings, items, extra) });
  expect(r.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.locator('#sync')).toContainText('Saved');
}
const saved = async request => (await request.get('/api/plan')).json();
const X = { modifiers: ['Control', 'Shift'] };
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('money-timeline-prefs', JSON.stringify({ tourOffered: true })); localStorage.setItem('money-timeline-fullscreen-tip', String(Date.now() + 864e5)); });
});
const ITEMS = [
  { id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24 },
  { id: 'rent', kind: 'expense', name: 'Rent', amount: 1200, day: 1, growth: 3, growthMonth: 1 },
];
const ST = () => ({ startMonth: thisMonth(), startDay: 1, horizon: 24, openingCurrent: 2000 });

test('Ctrl+Shift+click a number: every step behind it, and a click on a step explains that one', async ({ page, request }) => {
  await usePlan(page, request, ST(), ITEMS);
  const dlg = page.locator('#askDlg');
  // a plain click on a number opens nothing
  const cur = page.locator('#monthCard .mc-bal b').first();
  await cur.click();
  await expect(dlg).toBeHidden();
  // holding the keys marks the numbers that can be explained
  await page.keyboard.down('Control'); await page.keyboard.down('Shift');
  await expect(page.locator('body')).toHaveClass(/x-mode/);
  await page.keyboard.up('Shift'); await page.keyboard.up('Control');
  await expect(page.locator('body')).not.toHaveClass(/x-mode/);
  // the current account at the end of this month: start, rent, salary, total
  await cur.click(X);
  await expect(dlg).toBeVisible();
  await expect(page.locator('#askTitle')).toHaveText('End-of-month current account breakdown');
  const table = page.locator('#askBody .x-table');
  await expect(table.locator('tr.x-start')).toContainText('Your starting balance');
  await expect(table.locator('tr.x-start')).toContainText('2,000');
  await expect(table.locator('tr', { hasText: 'Rent' })).toContainText('−€1,200');
  await expect(table.locator('tr', { hasText: 'Salary' })).toContainText('+€3,000');
  await expect(table.locator('tr.x-total')).toContainText('3,800');
  await expect(page.locator('#askBody .x-check')).toContainText('adds up to the number on screen');
  // a step opens its own explanation; Back goes up again
  await table.locator('tr[data-xl]', { hasText: 'Rent' }).click();
  await expect(page.locator('#askTitle')).toHaveText('Item amount breakdown');
  await expect(page.locator('#askBody .x-when')).toContainText('Rent');
  await expect(page.locator('#askBody')).toContainText('The amount you entered');
  await page.locator('#askBody [data-xback]').click();
  await expect(page.locator('#askTitle')).toHaveText('End-of-month current account breakdown');
  await page.locator('#askYes').click();
  await expect(dlg).toBeHidden();
  // in Month by month: the total balance of the second month
  await page.locator('#tab-months').click();
  await page.locator('#ledger tr.big td').nth(1).click(X);
  await expect(page.locator('#askTitle')).toHaveText('End-of-month total balance breakdown');
  await expect(page.locator('#askBody .x-table')).toContainText('Current account');
  await expect(page.locator('#askBody .x-check')).toContainText('adds up');
  await page.locator('#askYes').click();
});

test('Clear examples takes every trace of the demo out, also from the change history and the bank rules', async ({ page, request }) => {
  // bug found 2026-11-03: after Clear examples, the demo's rules and a copy of every demo item stayed in the backup
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 24 }, []);   // an empty plan shows the welcome card
  await page.locator('#welcomeCard [data-action="demo-wizard"]').click();   // the wizard, then its classic demo
  await page.locator('#demoDlg [data-action="load-demo"]').click();
  await expect(page.locator('#demoBanner')).toBeVisible();
  await expect.poll(async () => JSON.stringify(await saved(request)).includes('demo-'), { timeout: 10000 }).toBe(true);
  await page.locator('#demoBanner [data-action="clear-examples"]').click();
  await page.locator('#askYes').click();
  await expect.poll(async () => JSON.stringify(await saved(request)).includes('demo-'), { timeout: 10000 }).toBe(false);
  const p = await saved(request);
  expect(p.items).toEqual([]);
  expect(p.actuals.rules).toEqual([]);
  expect(JSON.stringify(p.log || [])).not.toContain('Loaded the demo plan');
});

test('Remove demo data: the demo goes from the plan and its history, your own items and changes stay', async ({ page, request }) => {
  const demoItem = { id: 'demo-groceries', kind: 'expense', name: 'Groceries', amount: 1050, example: true, active: true };
  const log = [
    { id: 'l1', at: new Date(Date.now() - 3600e3).toISOString(), text: 'Loaded the demo plan', label: true, ch: [{ p: 'i/demo-groceries', a: demoItem }] },
    { id: 'l2', at: new Date().toISOString(), text: 'Added Salary', ch: [{ p: 'i/sal', a: ITEMS[0] }] },
  ];
  await usePlan(page, request, ST(), ITEMS.concat([demoItem]), { log, actuals: { txns: [{ id: 'demo-tx-1-5', date: '2026-10-01', amount: -5, name: 'Coffee' }], rules: [] } });
  await page.locator('#tab-plan').click();
  await page.locator('[data-action="remove-demo"]').click();
  await expect(page.locator('#askBody')).toContainText('1 item');
  await expect(page.locator('#askBody')).toContainText('1 bank transaction');
  await expect(page.locator('#askBody')).toContainText('change history');
  await page.locator('#askYes').click();
  await expect(page.locator('#toast')).toContainText('Demo data removed');
  await expect.poll(async () => JSON.stringify(await saved(request)).includes('demo-'), { timeout: 10000 }).toBe(false);
  const p = await saved(request);
  expect(p.items.map(i => i.id).sort()).toEqual(['rent', 'sal']);
  expect(p.log.map(e => e.id)).toEqual(['l2']);
  // nothing left: it says so
  await page.locator('[data-action="remove-demo"]').click();
  await expect(page.locator('#askTitle')).toHaveText('No demo data');
  await page.locator('#askYes').click();
});

test('Restore from backup can leave the demo data out', async ({ page, request }) => {
  await usePlan(page, request, ST(), []);
  await page.locator('#tab-plan').click();
  const backup = payload(ST(), [{ id: 'mine', kind: 'expense', name: 'My rent', amount: 900, day: 1 }, { id: 'demo-water', kind: 'expense', name: 'Drinking water', amount: 24, example: true }],
    { scenarios: [{ id: 'demo-sc-house', name: 'Bigger house', settings: ST(), items: [] }] });
  await page.locator('#importFile').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  await expect(page.locator('#restoreNoDemo')).toBeChecked();
  await expect(page.locator('#askBody')).toContainText('1 item, 1 scenario');
  await page.locator('#askYes').click();
  await expect(page.locator('#toast')).toContainText('without the demo data');
  await expect.poll(async () => (await saved(request)).items.map(i => i.id), { timeout: 10000 }).toEqual(['mine']);
  expect(JSON.stringify(await saved(request))).not.toContain('demo-');
});
