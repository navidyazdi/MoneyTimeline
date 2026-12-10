// End-to-end tests for version 0.10: dashboard layout, No date groups, About page, new settings, original amounts.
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
const ITEMS = [
  { id: 'a', kind: 'income', name: 'Salary', amount: 3000, day: 24 },
  { id: 'r', kind: 'expense', name: 'Rent', amount: 1000, day: 1, category: 'Housing' },
  { id: 'd', kind: 'debt', name: 'Sam', amount: 300, plan: 'lump', month: thisMonth() },
  { id: 'l', kind: 'loan', name: 'Car loan', balance: 1200, original: 4800, rate: 0, payment: 100 },
  { id: 'o', kind: 'once', dir: 'out', name: 'Sofa', amount: 400, month: thisMonth(), day: 3, category: 'Furniture & home' },
];

test('dashboard: widgets fold, hide, move between columns and in order, and the layout is remembered', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12, openingCurrent: 500 }, ITEMS);
  const w = id => page.locator(`.widget[data-w="${id}"]`);
  await expect(page.locator('#boardLeft .widget[data-w="flow"]')).toBeVisible();
  await expect(page.locator('#boardRight .widget[data-w="monthcard"]')).toBeVisible();
  // fold with the small button on the widget
  await w('years').hover();
  await w('years').locator('.w-btn').click();
  await expect(w('years')).toHaveClass(/collapsed/);
  await expect(w('years').locator('#yearsTable')).toBeHidden();
  await expect(w('years').locator('.w-title')).toHaveText('Year by year');
  // Customize: hide the agenda, move the month details to the left column, move "Coming up" to the top of its column
  await page.locator('[data-action="dash-open"]').click();
  await page.locator('#dashList [data-dash="show"][data-w="agenda"]').uncheck();
  await page.locator('#dashList [data-dash="col"][data-w="monthcard"]').selectOption('left');
  await page.locator('#dashList [data-action="w-move"][data-w="coming"][data-d="-1"]').click();
  await page.locator('#dashDlg button[value="ok"]').click();
  await expect(w('agenda')).toBeHidden();
  await expect(page.locator('#boardLeft .widget[data-w="monthcard"]')).toBeVisible();
  expect(await page.locator('#boardLeft .widget').first().getAttribute('data-w')).toBe('coming');
  await page.reload();
  await expect(page.locator('#sync')).toContainText('Saved');
  await expect(w('agenda')).toBeHidden();
  await expect(w('years')).toHaveClass(/collapsed/);
  await expect(page.locator('#boardLeft .widget[data-w="monthcard"]')).toBeVisible();
  // unfold from the folded line, and go back to the standard layout
  await w('years').locator('.w-btn').click();
  await expect(w('years').locator('#yearsTable')).toBeVisible();
  await page.locator('[data-action="dash-open"]').click();
  await page.locator('[data-action="dash-reset"]').click();
  await page.locator('#dashDlg button[value="ok"]').click();
  await expect(page.locator('#boardRight .widget[data-w="monthcard"]')).toBeVisible();
  await expect(w('agenda')).toBeVisible();
});

test('the app uses the width of a large screen: the sidebar with Settings at the bottom, and the tools in the top bar', async ({ page, request }) => {
  await page.setViewportSize({ width: 1920, height: 1100 });
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, ITEMS);
  const main = await page.locator('.main').boundingBox();
  expect(main.width).toBeGreaterThan(1600);
  const side = await page.locator('.side').boundingBox(), gear = await page.locator('#settingsBtn').boundingBox();
  expect(gear.x).toBeLessThan(side.x + side.width);   // in the sidebar
  expect(gear.y).toBeGreaterThan(800);                // at its bottom
  await expect(page.locator('header.top #themeBtn')).toBeVisible();
});

test('day by day: items without a date are one group labeled "No date"', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12, openingCurrent: 2000 }, ITEMS.concat([{ id: 'x', kind: 'debt', name: 'Lena', amount: 50, plan: 'lump', month: thisMonth() }]));
  await page.locator('#monthCard .mc-view label', { hasText: 'By day' }).click();
  const grp = page.locator('#monthCard .dl-day.nodate');
  await expect(grp).toHaveCount(1);
  await expect(grp.locator('.tag.nodate')).toHaveText('No date');
  await expect(grp.locator('.dl-row')).toHaveCount(3);   // Sam, Lena and the car loan; the sofa has a date
  expect(await grp.locator('.dl-day-items').evaluate(e => getComputedStyle(e).borderLeftStyle)).toBe('dashed');
  await expect(page.locator('#monthCard')).not.toContainText('no date set');
});

test('about: the check stands out at the top, the latest 3 versions show and the rest folds open on a click', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, ITEMS);
  await page.locator('#footMeta [data-action="about"]').click();
  await expect(page.locator('#aboutCard > .card').first()).toHaveClass(/about-check/);
  await page.locator('.about-check [data-action="selfcheck"]').click();
  await expect(page.locator('.about-check')).toContainText('All checks passed');
  const dl = page.locator('#aboutCard .changelog');
  await expect(dl).toHaveClass(/faded/);
  expect(Number(await dl.locator('dd').nth(3).evaluate(e => getComputedStyle(e).opacity))).toBeLessThan(1);
  await dl.click();
  await expect(dl).not.toHaveClass(/faded/);
  expect(await dl.locator('dt').count()).toBeGreaterThan(10);
});

test('settings: date format, settings export and import, and back to the standard settings', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, ITEMS);
  await page.locator('#settingsBtn').click();
  await page.locator('#set-datefmt').selectOption('num');
  await page.locator('#set-name').fill('Navid');
  await page.locator('#set-name').press('Tab');
  // a one-time item with a day shows its date as 03/10/2026, the day first (a whole month stays a month)
  await page.locator('#tab-plan').click();
  await page.locator('[data-action="kind"][data-kind="once"]').click();
  await expect(page.locator('#itemsTable')).toContainText('03/' + thisMonth().slice(5) + '/' + thisMonth().slice(0, 4));
  await page.locator('#settingsBtn').click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="prefs-export"]').click()]);
  const file = await dl.path();
  const data = JSON.parse(require('fs').readFileSync(file, 'utf8'));
  expect(data.prefs).toMatchObject({ userName: 'Navid', dateFormat: 'num' });
  await page.locator('[data-action="prefs-reset"]').click();
  await page.locator('#askYes').click();
  await expect(page.locator('#set-datefmt')).toHaveValue('dmy');
  await expect(page.locator('#set-name')).toHaveValue('');
  await page.locator('#prefsFile').setInputFiles(file);
  await expect(page.locator('#set-name')).toHaveValue('Navid');
  await expect(page.locator('#set-datefmt')).toHaveValue('num');
  await expect(page.locator('#notifyHint')).not.toBeEmpty();
});

test('loans and debts: the original amount counts what was paid before the plan', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, ITEMS);
  const car = page.locator('#payoffCard .po', { hasText: 'Car loan' });
  // 4,800 borrowed, 1,200 left at the start, 100 paid this month: 3,700 of 4,800 paid
  await expect(car).toContainText('€3,700 of €4,800 paid');
  await expect(car.locator('.po-bar')).toHaveAttribute('aria-valuenow', '77');
  await page.locator('#tab-plan').click();
  await page.locator('[data-action="kind"][data-kind="loan"]').click();
  await page.locator('#itemsTable [data-action="edit"]').click();
  await expect(page.locator('#f-original')).toHaveValue('4,800');
});
