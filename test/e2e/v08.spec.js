// End-to-end tests for version 0.8: one-time items, important rows, hover, scenario bar, bank tab, version numbers.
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
const cssVar = (page, name) => page.evaluate(n => { const el = document.createElement('span'); el.style.color = `var(${n})`; document.body.appendChild(el); const c = getComputedStyle(el).color; el.remove(); return c; }, name);

test('version numbers are below 1', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, []);
  await expect(page.locator('#footMeta')).toHaveText(/Money Timeline 0\.\d+\.\d+/);
  await page.locator('#footMeta [data-action="about"]').click();
  await page.locator('[data-action="changelog-all"]').last().click();   // the older versions are folded away
  const versions = await page.locator('#aboutCard .changelog dt').allTextContents();
  const nums = versions.map(v => (v.match(/^(\d+)\.\d+\.\d+/) || [])[1]).filter(Boolean);
  expect(nums.length).toBeGreaterThan(3);   // the app keeps the newest 5; every version is in CHANGELOG.md
  expect(nums.every(n => n === '0')).toBeTruthy();
});

test('important items get a mark in the accent color and a bold name, not red', async ({ page, request }) => {
  // 0.15.2: red means money going out or a problem, so an important salary in red read as a loss
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, [
    { id: 'a', kind: 'expense', name: 'Rent', amount: 1000, important: true, category: 'Housing' },
    { id: 'b', kind: 'expense', name: 'Gym', amount: 40, category: 'Health' },
  ]);
  await page.locator('#tab-plan').click();
  await page.locator('[data-action="kind"][data-kind="expense"]').click();
  const red = await cssVar(page, '--crit-ink'), accent = await cssVar(page, '--accent');
  const row = name => page.locator('#itemsTable tr', { hasText: name });
  expect(await row('Rent').locator('td.num').first().evaluate(td => getComputedStyle(td).color)).not.toBe(red);
  expect(await row('Rent').locator('.imp-btn.on').evaluate(b => getComputedStyle(b).color)).toBe(accent);
  expect(Number(await row('Rent').locator('.is-imp').evaluate(n => getComputedStyle(n).fontWeight))).toBeGreaterThanOrEqual(600);
  await expect(row('Gym').locator('.is-imp')).toHaveCount(0);
});

test('debts explain "In plan" and say when they are fully paid', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, [{ id: 'd', kind: 'debt', name: 'Sam', amount: 600, plan: 'split', month: plusMonths(1), parts: 3 }]);
  await page.locator('#tab-plan').click();
  await page.locator('[data-action="kind"][data-kind="debt"]').click();
  await expect(page.locator('#itemsTable thead')).toContainText('Fully paid in');
  await expect(page.locator('#itemsTable thead')).not.toContainText('Done by');
  await page.locator('#itemsTable thead .help[data-help="inplan"]').click();
  await expect(page.locator('#helpPop')).toContainText('counts in every number');
});

test('one-time items: icons, green and red amounts, apart or together, grouped, and totals until the last date', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 24 }, [
    { id: 'o1', kind: 'once', dir: 'in', name: 'Bonus', amount: 2000, month: plusMonths(1), day: 10 },
    { id: 'o2', kind: 'once', dir: 'out', name: 'Sofa', amount: 900, month: plusMonths(1), day: 20, category: 'Furniture & home' },
    { id: 'o3', kind: 'once', dir: 'out', name: 'Car repair', amount: 400, month: plusMonths(5), day: 3, category: 'Car & transport' },
  ]);
  await page.locator('#tab-plan').click();
  await page.locator('[data-action="kind"][data-kind="once"]').click();
  // 0.26.1: no In / out column; the amount comes right after the name
  await expect(page.locator('#itemsTable .dir-ico')).toHaveCount(0);
  await expect(page.locator('#itemsTable thead th').nth(2)).toContainText('Amount');
  await expect(page.locator('#itemsTable thead')).not.toContainText('In / out');
  const green = await cssVar(page, '--good-ink'), red = await cssVar(page, '--crit-ink');
  expect(await page.locator('#itemsTable tr', { hasText: 'Bonus' }).locator('td.num span').evaluate(s => getComputedStyle(s).color)).toBe(green);
  expect(await page.locator('#itemsTable tr', { hasText: 'Sofa' }).locator('td.num span').evaluate(s => getComputedStyle(s).color)).toBe(red);
  // totals say until when
  const last = await page.evaluate(m => { const d = new Date(+m.slice(0, 4), +m.slice(5, 7) - 1, 3); return '3 ' + d.toLocaleDateString('en-US', { month: 'short' }); }, plusMonths(5));   // the day comes first
  await expect(page.locator('#itemsTable tfoot')).toContainText('Until ' + last);
  // apart
  await page.locator('#onceBar input[value="split"]').check({ force: true });
  await expect(page.locator('#itemsTable tr.sec-row')).toHaveText(['Money in', 'Money out']);
  // grouped by month: two months with items
  await page.locator('#onceGroup').selectOption('month');
  await expect(page.locator('#itemsTable tr.grp-row')).toHaveCount(3);   // in: 1 month, out: 2 months
  await page.locator('#onceBar input[value="all"]').check({ force: true });
  await expect(page.locator('#itemsTable tr.grp-row')).toHaveCount(2);
  await expect(page.locator('#itemsTable tr.grp-row').first()).toContainText('+€1,100');
  await page.locator('#onceGroup').selectOption('year');
  await expect(page.locator('#itemsTable tr.grp-row').first()).toContainText(String(new Date().getFullYear()).slice(0, 2));
});

test('table rows light up under the mouse', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, [{ id: 'a', kind: 'income', name: 'Salary', amount: 3000 }, { id: 'b', kind: 'income', name: 'Side job', amount: 400 }]);
  await page.locator('#tab-plan').click();
  const bg = name => page.locator('#itemsTable tr', { hasText: name }).locator('td').first().evaluate(td => getComputedStyle(td).backgroundColor);
  const before = await bg('Salary');
  await page.locator('#itemsTable tr', { hasText: 'Salary' }).locator('td').nth(1).hover();
  expect(await bg('Salary')).not.toBe(before);
  expect(await bg('Side job')).toBe(before);
});

test('the scenario name stays at the top of the screen while scrolling', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, [{ id: 'a', kind: 'income', name: 'Salary', amount: 3000 }], { scenarios: [{ id: 'sc1', name: 'New job', color: 'pink', settings: { startMonth: thisMonth(), horizon: 12 }, items: Array.from({ length: 30 }, (_, k) => ({ id: 'x' + k, kind: 'expense', name: 'Cost ' + k, amount: 10 + k, category: 'Other' })) }] });
  await expect(page.locator('#scBar')).toBeHidden();
  await page.evaluate(() => localStorage.setItem('money-timeline-scenario-color-tip', 'off'));
  await page.locator('#planRow [data-plan="sc1"]').click();
  await expect(page.locator('#scBar')).toBeVisible();
  await expect(page.locator('#scBar')).toContainText('New job');
  await page.locator('#tab-plan').click();
  await page.evaluate(() => window.scrollTo(0, 3000));
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(500);   // really scrolled
  await page.waitForTimeout(300);
  const box = await page.locator('#scBar').boundingBox();
  expect(box.y).toBeLessThanOrEqual(1);
  await page.locator('#scBar [data-action="plan-switch"]').click();
  await expect(page.locator('#scBar')).toBeHidden();
});

test('bank: the last 10 transactions, type to find a category, rules folded under a clear title', async ({ page, request }) => {
  const m = thisMonth();
  const txns = Array.from({ length: 25 }, (_, k) => ({ id: 't' + k, date: m + '-' + String(1 + (k % 28)).padStart(2, '0'), amount: -(10 + k), desc: 'Shop ' + k, cat: '' }));
  await usePlan(page, request, { startMonth: m, horizon: 12 }, [{ id: 'g', kind: 'expense', name: 'Groceries', amount: 600, category: 'Groceries' }], { actuals: { txns, rules: [{ word: 'jumbo', cat: 'Groceries' }] } });
  await page.locator('#tab-actuals').click();
  // the timeline is the default; the list is one click away
  await expect(page.locator('#actualsBody .tx-line')).toBeVisible();
  await page.locator('#actualsBody label', { hasText: 'List' }).click();
  const rows = page.locator('#actualsBody .tx-wrap tbody tr');
  await expect(rows).toHaveCount(13);   // 10 plus 3 fading out
  expect(Number(await rows.nth(12).evaluate(r => getComputedStyle(r).opacity))).toBeLessThan(0.5);
  await expect(page.locator('#actualsBody .tx-wrap')).toHaveClass(/faded/);
  await page.locator('[data-action="txns-all"]').click();
  await expect(rows).toHaveCount(25);
  // bug found here: after "show all" the list was still faded at the bottom
  await expect(page.locator('#actualsBody .tx-wrap')).not.toHaveClass(/faded/);
  // rules: folded, with a clear title
  await expect(page.locator('#rulesBox')).not.toHaveAttribute('open', '');
  await expect(page.locator('#rulesBox summary')).toContainText('Automatic categories (rules)');
  await expect(page.locator('#rulesBox summary')).toContainText('1 rule');
  // search a category (any capitals) in the category list; a name that isn't there says so
  const box = page.locator('#actualsBody .tx-row .cbx-trigger').first();
  const id = await box.getAttribute('data-id');
  await box.click();
  await page.locator('.cbx-pop .cbx-q').fill('GROC');
  await expect(page.locator('.cbx-pop .cbx-opt')).toHaveCount(1);
  await page.locator('.cbx-pop .cbx-q').press('Enter');
  await expect.poll(async () => ((await (await request.get('/api/plan')).json()).actuals.txns.find(t => t.id === id) || {}).cat, { timeout: 10000 }).toBe('Groceries');
  await page.locator('#actualsBody .tx-row .cbx-trigger').nth(1).click();
  await page.locator('.cbx-pop .cbx-q').fill('nonsense');
  await expect(page.locator('.cbx-pop .cbx-empty')).toContainText('No results');
  await page.keyboard.press('Escape');
  await expect(page.locator('.cbx-pop')).toHaveCount(0);
  // the month picker and category boxes line up in height with the buttons
  const h = async sel => (await page.locator(sel).first().boundingBox()).height;
  expect(Math.abs(await h('#actMonth + .sel2-trigger') - 34)).toBeLessThanOrEqual(2);
});

test('bank import keeps merchant, description, account, type and other columns; rules can use them and amounts', async ({ page, request }) => {
  const m = thisMonth().replace('-', '');
  const csv = [
    '"Datum";"Naam / Omschrijving";"Rekening";"Tegenrekening";"Code";"Af Bij";"Bedrag (EUR)";"Mutatiesoort";"Mededelingen"',
    `"${m}03";"Albert Heijn 1234";"NL01INGB0000000001";"";"BA";"Af";"45,20";"Betaalautomaat";"Pasvolgnr: 001 12:03"`,
    `"${m}05";"Albert Heijn 1234";"NL01INGB0000000001";"";"BA";"Af";"310,00";"Betaalautomaat";"Pasvolgnr: 001 18:40"`,
    `"${m}06";"Woonstichting";"NL01INGB0000000001";"NL12RABO0123456789";"IC";"Af";"1450,00";"Incasso";"Huur"`,
    `"${m}24";"Werkgever BV";"NL01INGB0000000001";"NL99INGB0001234567";"OV";"Bij";"3750,00";"Overschrijving";"Salaris"`,
  ].join('\n');
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, [{ id: 'g', kind: 'expense', name: 'Groceries', amount: 600, category: 'Groceries' }]);
  await page.locator('#tab-actuals').click();
  await page.locator('#csvFile').setInputFiles({ name: 'ing.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  // the columns are recognized
  await expect(page.locator('#csvName option:checked')).toHaveText('Naam / Omschrijving');
  await expect(page.locator('#csvDesc option:checked')).toHaveText('Mededelingen');
  await expect(page.locator('#csvAccount option:checked')).toHaveText('Tegenrekening');
  await page.locator('[data-action="csv-import"]').click();
  const saved = async () => (await (await request.get('/api/plan')).json()).actuals.txns;
  await expect.poll(async () => (await saved()).length, { timeout: 10000 }).toBe(4);
  const rent = (await saved()).find(t => t.name === 'Woonstichting');
  expect(rent).toMatchObject({ desc: 'Huur', account: 'NL12RABO0123456789', amount: -1450 });
  // bug found here: the type was taken from the short Code column (IC) instead of Mutatiesoort (Incasso)
  expect(rent.type).toBe('Incasso');
  expect(rent.extra).toMatchObject({ Code: 'IC', Rekening: 'NL01INGB0000000001' });
  // the list shows the merchant in bold and the description under it, the rest folded away
  await page.locator('#actualsBody label', { hasText: 'List' }).click();
  const row = page.locator('#actualsBody .tx-wrap tr', { hasText: 'Woonstichting' });
  await expect(row.locator('b')).toHaveText('Woonstichting');
  await expect(row.locator('.tx-desc')).toHaveText('Huur');
  await row.locator('.tx-info summary').click();
  await expect(row.locator('.tx-info')).toContainText('NL12RABO0123456789');
  await expect(row.locator('.tx-info')).toContainText('Incasso');
  // a rule on the merchant with a maximum amount: the 45.20 is groceries, the 310 is not
  await page.locator('#rulesBox summary').click();
  await page.locator('#ruleField').selectOption('name');
  await page.locator('#ruleWord').fill('albert heijn');
  await page.locator('#ruleDir').selectOption('out');
  await page.locator('#ruleMax').fill('100');
  await page.locator('#ruleCat').click();
  await page.locator('.cbx-pop .cbx-q').fill('Groceries');
  await page.locator('.cbx-pop .cbx-q').press('Enter');
  await page.locator('[data-action="rule-add"]').click();
  await expect(page.locator('#rulesBox')).toContainText('“albert heijn” in merchant or name, money out, up to 100 → Groceries');
  // and a rule on the type alone
  await page.locator('#ruleField').selectOption('type');
  await page.locator('#ruleWord').fill('incasso');
  await page.locator('#ruleCat').click();
  await page.locator('.cbx-pop .cbx-q').fill('housing');
  await page.locator('.cbx-pop .cbx-q').press('Enter');
  await page.locator('[data-action="rule-add"]').click();
  await expect.poll(async () => (await saved()).map(t => [t.name, t.amount, t.cat]).sort(), { timeout: 10000 }).toEqual([
    ['Albert Heijn 1234', -310, ''], ['Albert Heijn 1234', -45.2, 'Groceries'], ['Werkgever BV', 3750, 'Income'], ['Woonstichting', -1450, 'Housing'],
  ]);
  // importing the same file again adds nothing
  await page.locator('#csvFile').setInputFiles({ name: 'ing.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await page.locator('[data-action="csv-import"]').click();
  await expect(page.locator('#toast')).toContainText('Imported 0 transactions');
});

test('overview: money in and out in one tile with the remainder in green or red; "Coming up" under the chart', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12, openingCurrent: 500 }, [
    { id: 'a', kind: 'income', name: 'Salary', amount: 3000 },
    { id: 'b', kind: 'expense', name: 'Rent', amount: 1000, category: 'Housing' },
    { id: 'o', kind: 'once', dir: 'out', name: 'Sofa', amount: 900, month: plusMonths(2), category: 'Furniture & home' },
  ]);
  const tile = page.locator('#snap .kpi.inout');
  await expect(tile.locator('.io-row')).toHaveCount(3);
  await expect(tile.locator('.io-total b')).toHaveText('+€2,000');
  const green = await cssVar(page, '--good-ink'), red = await cssVar(page, '--crit-ink');
  expect(await tile.locator('.io-total b').evaluate(b => getComputedStyle(b).color)).toBe(green);
  // in and out themselves are not colored
  const inColor = await tile.locator('.io-row').first().locator('b').evaluate(b => getComputedStyle(b).color);
  expect(inColor).not.toBe(green); expect(inColor).not.toBe(red);
  await expect(page.locator('#snap .kpi .kpi-label', { hasText: /^Money in$/ })).toHaveCount(0);
  // "Coming up" sits right under the money in and out chart
  const chart = await page.locator('#flowChart').evaluate(e => e.closest('.card').getBoundingClientRect().toJSON());
  const coming = await page.locator('#comingCard').boundingBox();
  expect(Math.abs(coming.x - chart.x)).toBeLessThan(2);
  expect(coming.y - chart.bottom).toBeLessThan(30);
  await expect(page.locator('#comingCard')).toContainText('Sofa');
});
