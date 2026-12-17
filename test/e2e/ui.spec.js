// End-to-end tests for screen behaviour, including a test for every bug found along the way.
const { test, expect } = require('./fixtures');

const ym = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
const thisMonth = () => ym(new Date());
const prevMonth = () => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return ym(d); };
const payload = (settings, items) => ({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings, items, scenarios: [], actuals: { txns: [], rules: [] } });
async function usePlan(page, request, settings, items) {
  const r = await request.put('/api/plan', { data: payload(settings, items) });
  expect(r.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.locator('#sync')).toContainText('Saved');
}

// Bug (2026-10-20): the reminder showed again right after a check-in dated at the start of the month.
test('check-in reminder stays away after a recent check-in, and "remind me in a week" hides it', async ({ page, request }) => {
  const items = [{ id: 'g', kind: 'expense', name: 'Groceries', amount: 600 }];
  const entry = { date: prevMonth() + '-01', at: new Date().toISOString(), planned: true, plannedCur: 0, plannedSav: 0, plannedPots: 0, plannedTotal: 0, actualCur: 0, actualSav: 0, actualPots: 0, actualTotal: 0 };
  await usePlan(page, request, { startMonth: prevMonth(), startDay: 1, horizon: 12, history: [entry] }, items);
  await expect(page.locator('#banners')).not.toContainText('Time for a check-in');
  await usePlan(page, request, { startMonth: prevMonth(), startDay: 1, horizon: 12 }, items);
  await expect(page.locator('#banners')).toContainText('Time for a check-in');
  await page.locator('[data-action="checkin-later"]').click();
  await expect(page.locator('#banners')).not.toContainText('Time for a check-in');
  await page.reload();
  await expect(page.locator('#sync')).toContainText('Saved');
  await expect(page.locator('#banners')).not.toContainText('Time for a check-in');
  await page.locator('#tab-plan').click();
  await page.locator('[data-action="checkin"]').first().click();
  await expect(page.locator('#ckFields')).toContainText('Normally today');
});

test('month by month: closed at first, one group opens on its own, "Expand all" opens every group', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12, openingCurrent: 1000 }, [
    { id: 'a', kind: 'income', name: 'Salary', amount: 3000 },
    { id: 'b', kind: 'expense', name: 'Rent', amount: 1000, category: 'Housing' },
  ]);
  await page.locator('#tab-months').click();
  await expect(page.locator('label[for="ledgerItems"]')).toHaveText(/Expand all/);
  await expect(page.locator('#ledgerItems')).not.toBeChecked();
  await expect(page.locator('#ledger tr.item')).toHaveCount(0);
  // bug found while changing the default: opening one group used to open all of them
  await page.locator('#ledger .grp-btn').first().click();
  await expect(page.locator('#ledger tr.item')).toHaveCount(1);
  await page.locator('#ledgerItems').check();
  await expect(page.locator('#ledger tr.item')).toHaveCount(2);
});

test('categories are their own sub-tab in Income & costs, with an explanation for "Suggested"', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, [{ id: 'b', kind: 'expense', name: 'Rent', amount: 1000, category: 'Housing' }]);
  await page.locator('#tab-plan').click();
  await expect(page.locator('#catPanel')).toBeHidden();
  await page.locator('[data-action="kind"][data-kind="loan"]').click();
  await expect(page.locator('#catPanel')).toBeHidden();
  await page.locator('[data-action="kind"][data-kind="categories"]').click();
  await expect(page.locator('#catPanel')).toBeVisible();
  await expect(page.locator('#itemsPanel')).toBeHidden();
  await expect(page.locator('#catTable [data-cathide="Housing"]')).toHaveAttribute('title', /Offered in the category list/);
  // explanations open with a click, not on hover (asked for 2026-11-03); a second click closes it
  const help = page.locator('#catTable .help[data-help="suggested"]');
  await help.hover();
  await page.waitForTimeout(300);
  await expect(page.locator('#helpPop')).toBeHidden();
  await help.click();
  await expect(page.locator('#helpPop')).toBeVisible();
  await expect(page.locator('#helpPop')).toContainText('offered in the list');
  await page.mouse.move(5, 5);
  await page.waitForTimeout(300);
  await expect(page.locator('#helpPop')).toBeVisible();
  await help.click();
  await expect(page.locator('#helpPop')).toBeHidden();
});

// Bug (2026-10-21): the "Budget pot" checkbox was squeezed tiny by its long label.
test('checkboxes in the item dialog keep their size next to long labels', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, []);
  await page.locator('#tab-plan').click();
  await page.locator('[data-action="kind"][data-kind="expense"]').click();
  await page.locator('#addBtn').click();
  for (const id of ['#f-pot', '#f-important']) {
    const box = await page.locator(id).boundingBox();
    expect(box.width, id).toBeGreaterThanOrEqual(16);
    expect(box.height, id).toBeGreaterThanOrEqual(16);
  }
});

// Found 2026-10-21: "Set aside" and "Regular costs" were both green and hard to tell apart.
test('"Set aside" and "Regular costs" have clearly different colors', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, [{ id: 'b', kind: 'expense', name: 'Rent', amount: 1000 }, { id: 's', kind: 'saving', name: 'Save', amount: 100 }]);
  const color = key => page.evaluate(k => getComputedStyle(document.documentElement).getPropertyValue(k).trim(), key);
  const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  const a = rgb(await color('--s3')), b = rgb(await color('--s6'));
  expect(Math.hypot(...a.map((v, i) => v - b[i]))).toBeGreaterThan(120);
  await expect(page.locator('#flowLegend')).toContainText('Set aside');
});

test('a scenario gets its own color, explained in a popup, and you can pick another', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, [{ id: 'b', kind: 'expense', name: 'Rent', amount: 1000 }]);
  const accent = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim());
  const main = await accent();
  await page.locator('#tab-plan').click();
  await page.locator('[data-action="scenario-new"]').click();
  await expect(page.locator('#askDlg')).toBeVisible();
  await expect(page.locator('#askTitle')).toContainText('You’re now in');
  await page.locator('#askNever').check();
  await page.locator('#askYes').click();
  await expect(page.locator('html')).toHaveAttribute('data-plan', 'violet');
  expect(await accent()).not.toBe(main);
  await page.locator('input[data-sccolor][value="blue"]').check({ force: true });
  await expect(page.locator('html')).toHaveAttribute('data-plan', 'blue');
  await expect.poll(async () => ((await (await request.get('/api/plan')).json()).scenarios[0] || {}).color, { timeout: 10000 }).toBe('blue');
  await page.locator('#planRow [data-plan="main"]').click();
  await expect(page.locator('html')).not.toHaveAttribute('data-plan', /.+/);
  expect(await accent()).toBe(main);
  // "don't show again" was ticked: switching back in shows no popup
  await page.locator('#planRow .plan-chip').nth(1).click();
  await expect(page.locator('html')).toHaveAttribute('data-plan', 'blue');
  await expect(page.locator('#askDlg')).toBeHidden();
});

test('deleting an item asks in a popup, and Cancel keeps it', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, [{ id: 'a', kind: 'income', name: 'Salary', amount: 3000 }]);
  await page.locator('#tab-plan').click();
  await page.locator('#itemsTable [data-action="del"]').click();
  await expect(page.locator('#askTitle')).toHaveText('Delete “Salary”?');
  await page.locator('#askNo').click();
  await expect(page.locator('#itemsTable')).toContainText('Salary');
  await page.locator('#itemsTable [data-action="del"]').click();
  await page.locator('#askYes').click();
  await expect(page.locator('#itemsTable')).not.toContainText('Salary');
});

test('"Report a bug" prepares an email to the author with the version, without the plan', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, [{ id: 'a', kind: 'income', name: 'Secret salary', amount: 3000 }]);
  await page.locator('#footMeta [data-action="report-bug"]').click();
  await expect(page.locator('#askTitle')).toHaveText('Report a bug');
  const href = decodeURIComponent(await page.locator('#bugMail').getAttribute('href'));
  expect(href).toMatch(/^mailto:moneytimeline@navidyazdi\.com\?subject=Bug report: Money Timeline \d+\.\d+\.\d+/);
  expect(href).not.toContain('Secret salary');
  await page.locator('#askNo').click();
  await expect(page.locator('#askDlg')).toBeHidden();
});

// Bug (2026-10-21): a debt without a date showed "≈ €x a day"; per-day amounts are only for everyday costs.
test('per-day amounts only for costs spread over the month; the option is in the regular cost dialog', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12, openingCurrent: 5000 }, [
    { id: 'g', kind: 'expense', name: 'Groceries', amount: 900 },
    { id: 'd', kind: 'debt', name: 'Debt to Sam', amount: 600, plan: 'lump', month: thisMonth() },
  ]);
  const card = page.locator('#monthCard');
  await expect(card.locator('.mc-row', { hasText: 'Debt to Sam' }).locator('.tag.nodate')).toHaveText('No date');
  await expect(card.locator('.mc-row', { hasText: 'Debt to Sam' })).not.toContainText('a day');
  await page.locator('#tab-plan').click();
  await page.locator('[data-action="kind"][data-kind="expense"]').click();
  await expect(page.locator('#itemsTable tr', { hasText: 'Groceries' })).toContainText('a day');
  await page.locator('#itemsTable tr', { hasText: 'Groceries' }).locator('[data-action="edit"]').click();
  await expect(page.locator('#f-spread')).toBeChecked();
  await page.locator('#f-spread').uncheck();
  await expect(page.locator('#recurCalc')).toContainText('counts on the 1st');
  await page.locator('#dlgForm button[type="submit"]').click();
  await expect(page.locator('#itemsTable tr', { hasText: 'Groceries' })).not.toContainText('a day');
  await expect.poll(async () => (await (await request.get('/api/plan')).json()).items.find(i => i.id === 'g').spread, { timeout: 10000 }).toBe(false);
  await page.locator('[data-action="kind"][data-kind="debt"]').click();
  await page.locator('#addBtn').click();
  await expect(page.locator('#f-spread')).toHaveCount(0);
});

test('yearly increase only shows when switched on; the weekend rule only once a day is picked', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, []);
  await page.locator('#tab-plan').click();
  await page.locator('[data-action="kind"][data-kind="income"]').click();
  await page.locator('#addBtn').click();
  await expect(page.locator('#f-growth')).toBeHidden();
  await expect(page.locator('#f-weekend')).toBeHidden();
  await expect(page.locator('label[for="f-hasGrowth"]')).toContainText('For rent indexation, a raise or rising insurance');
  await page.locator('#f-hasGrowth').check();
  await expect(page.locator('#f-growth')).toBeVisible();
  await page.locator('#f-day').evaluate(el => { el.value = '24'; el.dispatchEvent(new Event('change', { bubbles: true })); });
  await expect(page.locator('#f-weekend')).toBeVisible();
  await page.locator('#f-name').fill('Salary');
  await page.locator('#f-amount').fill('3000');
  await page.locator('#f-growth').fill('3');
  await page.locator('#dlgForm button[type="submit"]').click();
  await expect.poll(async () => ((await (await request.get('/api/plan')).json()).items[0] || {}).growth, { timeout: 10000 }).toBe(3);
  // switching it off again removes the increase
  await page.locator('#itemsTable [data-action="edit"]').click();
  await expect(page.locator('#f-hasGrowth')).toBeChecked();
  await page.locator('#f-hasGrowth').uncheck();
  await expect(page.locator('#f-growth')).toBeHidden();
  await page.locator('#dlgForm button[type="submit"]').click();
  await expect.poll(async () => ((await (await request.get('/api/plan')).json()).items[0] || {}).growth, { timeout: 10000 }).toBeUndefined();
});

test('the tab icon takes the color of the open plan, and Appearance sets light/dark and the main color', async ({ page, request }) => {
  const r = await request.put('/api/plan', { data: Object.assign(payload({ startMonth: thisMonth(), horizon: 12 }, [{ id: 'a', kind: 'income', name: 'Salary', amount: 3000 }]), { scenarios: [{ id: 'sc1', name: 'Try', color: 'orange', settings: { startMonth: thisMonth(), horizon: 12 }, items: [] }] }) });
  expect(r.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.locator('#sync')).toContainText('Saved');
  const icon = () => page.locator('#favicon').getAttribute('href').then(decodeURIComponent);
  expect(await icon()).toContain('#13917a');
  await page.evaluate(() => localStorage.setItem('money-timeline-scenario-color-tip', 'off'));
  await page.locator('#planRow [data-plan="sc1"]').click();
  expect(await icon()).toContain('#e0712a');
  await page.locator('#planRow [data-plan="main"]').click();
  // Appearance: dark mode and a blue main plan, remembered after reloading
  await page.locator('#themeBtn').click();
  await expect(page.locator('#themeDlg')).toBeVisible();
  await page.locator('#themeDlg').evaluate(d => Promise.all(d.getAnimations().map(a => a.finished)));   // the window has settled
  await page.locator('#themeModes input[value="dark"]').check({ force: true });
  await page.locator('#themeColors input[value="blue"]').check({ force: true });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('html')).toHaveAttribute('data-accent', 'blue');
  expect(await icon()).toContain('#3577dd');
  await page.locator('#themeDlg button[value="ok"]').click();
  await page.reload();
  await expect(page.locator('#sync')).toContainText('Saved');
  await expect(page.locator('html')).toHaveAttribute('data-accent', 'blue');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  // a scenario never gets the main plan's color by default
  await page.locator('#tab-plan').click();
  await page.locator('[data-action="scenario-new"]').click();
  await expect(page.locator('html')).not.toHaveAttribute('data-plan', 'blue');
});
