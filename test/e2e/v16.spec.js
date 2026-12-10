// 0.16: dashboards, charts made with queries (src/query.js, src/app/dashboards.js).
const { test, expect } = require('./fixtures');

const pad = n => String(n).padStart(2, '0');
const thisMonth = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };
const payload = (settings, items, extra) => Object.assign({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings, items, scenarios: [], actuals: { txns: [], rules: [] } }, extra || {});
async function usePlan(page, request, settings, items, extra) {
  const r = await request.put('/api/plan', { data: payload(settings, items, extra) });
  expect(r.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.locator('#sync .st-text')).not.toHaveText('Connecting…');
}
const saved = async request => (await request.get('/api/plan')).json();
const usePrefs = (page, lang) => page.addInitScript(p => { if (!localStorage.getItem('money-timeline-prefs')) localStorage.setItem('money-timeline-prefs', JSON.stringify(p)); localStorage.setItem('money-timeline-fullscreen-tip', String(Date.now() + 864e5)); localStorage.removeItem('money-timeline-dashboard'); }, { tourOffered: true, language: lang || 'en', featPeople: true });
const ST = () => ({ startMonth: thisMonth(), startDay: 1, horizon: 24, openingCurrent: 2000 });
const ITEMS = [
  { id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24 },
  { id: 'rent', kind: 'expense', name: 'My rent', amount: 1200, day: 1, category: 'Housing' },
  { id: 'groc', kind: 'expense', name: 'Groceries', amount: 400, category: 'Groceries' },
];
const openDashboards = async page => { await page.locator('#tab-dashboards').click(); await expect(page.locator('#dbGrid .db-w').first()).toBeVisible(); };
const card = (page, title) => page.locator('#dbGrid .db-w', { has: page.locator('h3', { hasText: title }) });

test('the starting dashboard: the overview’s charts as queries, the same numbers, and not saved until you change it', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), ITEMS);
  await openDashboards(page);
  await expect(page.locator('.db-note')).toContainText('starting dashboard');
  await expect(page.locator('.db-tabs .plan-chip.on')).toHaveText('My charts');
  // the total at the end of the plan is the overview's number: 2,000 + 24 × (3,000 − 1,600)
  await expect(card(page, 'Total at the end of the plan').locator('.db-num b')).toHaveText('€35,600');
  await expect(card(page, 'Balance over time').locator('svg.db-svg path').first()).toBeVisible();
  await expect(card(page, 'Where the money goes, per month').locator('.db-dn-list')).toContainText('Housing');
  await expect(card(page, 'Year by year').locator('table')).toBeVisible();
  // opening the page changed nothing
  expect((await saved(request)).dashboards || []).toEqual([]);
});

test('the chart builder: the form writes the query, the query fills the form, mistakes are explained, and Save keeps it', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), ITEMS);
  await openDashboards(page);
  await page.locator('#dbHead [data-action="db-add"]').click();
  const dlg = page.locator('#qbDlg'), q = page.locator('#qbQuery');
  await expect(dlg).toBeVisible();
  await expect(q).toHaveValue("SELECT sum(amount) FROM plan WHERE direction = 'out' FACET category SINCE M UNTIL M+11");
  await expect(page.locator('#qbPreview .db-svg')).toBeVisible();
  // the form writes the query
  await page.locator('#qbSeries').selectOption('quarter');
  await expect(q).toHaveValue(/TIMESERIES quarter$/);
  await page.locator('#qbTable').selectOption('balances');
  await expect(q).toHaveValue(/^SELECT latest\(total\) FROM balances/);
  // the query fills the form
  await q.fill("SELECT monthly(amount) AS 'Per month' FROM plan WHERE direction = 'out' FACET name SINCE M UNTIL M+11 LIMIT 5");
  await expect(page.locator('#qbTable')).toHaveValue('plan');
  await expect(page.locator('#qbFacet')).toHaveValue('name');
  await expect(page.locator('#qbLimit')).toHaveValue('5');
  await expect(page.locator('.qb-line[data-mi="0"] select.qb-fn')).toHaveValue('monthly');
  await expect(page.locator('.qb-line[data-mi="0"] .qb-label')).toHaveValue('Per month');
  await expect(page.locator('#qbPreview')).toContainText('My rent');
  // a mistake: said where and what was meant
  await q.fill('SELECT sum(amout) FROM plan');
  await expect(page.locator('#qbErr')).toContainText('Did you mean “amount”?');
  await expect(page.locator('#qbErr')).toContainText('at character 12');
  await page.locator('#qbSave').click();
  await expect(dlg).toBeVisible();   // not saved with an error
  await q.fill("SELECT monthly(amount) AS 'Per month' FROM plan WHERE direction = 'out' FACET name SINCE M UNTIL M+11 LIMIT 5");
  await page.locator('#qbTitle').fill('My biggest costs');
  await dlg.locator('.qb-types label', { hasText: 'Donut' }).click();
  await page.locator('#qbWidth').selectOption('12');
  await page.locator('#qbSave').click();
  await expect(dlg).toBeHidden();
  // the starting dashboard became yours, with the new chart at the end, full width
  await expect(page.locator('.db-note')).toHaveCount(0);
  const mine = card(page, 'My biggest costs');
  await expect(mine).toHaveClass(/w12/);
  await expect(mine.locator('.db-dn-list')).toContainText('My rent');
  await expect.poll(async () => ((await saved(request)).dashboards || []).length, { timeout: 10000 }).toBe(1);
  const d = (await saved(request)).dashboards[0];
  const w = d.widgets.find(x => x.title === 'My biggest costs');
  expect(w).toMatchObject({ type: 'donut', w: 12, query: "SELECT monthly(amount) AS 'Per month' FROM plan WHERE direction = 'out' FACET name SINCE M UNTIL M+11 LIMIT 5" });
  expect(d.widgets.length).toBe(16);   // the starting dashboard's 15 charts (0.18: the flow chart, 0.19: net worth) and the new one
  // still there after a reload
  await page.reload();
  await openDashboards(page);
  await expect(card(page, 'My biggest costs')).toBeVisible();
  // the change history says what happened
  await page.locator('#tab-plan').click();
  await expect(page.locator('#changeList')).toContainText('Added the chart “My biggest costs”');
});

test('a dashboard’s time and plan for every chart; comparing plans; a legend click hides a line', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), ITEMS, { scenarios: [{ id: 'sc1', name: 'Cheaper rent', color: 'pink', settings: ST(), items: ITEMS.map(i => i.id === 'rent' ? Object.assign({}, i, { amount: 900 }) : i) }] });
  await openDashboards(page);
  const total = card(page, 'Total at the end of the plan').locator('.db-num b');
  await expect(total).toHaveText('€35,600');
  // the plan for every chart
  await page.locator('#dbPlan').selectOption('sc1');
  await expect(total).toHaveText('€42,800');
  await page.locator('#dbPlan').selectOption('');
  // the time for every chart: "Money in per month" over the next 12 months is the salary
  await page.locator('#dbTime').selectOption('M|M+11');
  await expect(card(page, 'Money in per month').locator('.db-num b')).toHaveText('€3,000');
  await expect.poll(async () => ((await saved(request)).dashboards || [])[0] && (await saved(request)).dashboards[0].since).toBe('M');
  // a chart that compares
  await page.locator('#dbHead [data-action="db-add"]').click();
  await page.locator('#qbQuery').fill("SELECT latest(total) AS 'Total' FROM balances TIMESERIES COMPARE WITH 'Cheaper rent'");
  await page.locator('#qbTitle').fill('Compared');
  await page.locator('#qbDlg .qb-types label', { hasText: 'Line' }).click();
  await page.locator('#qbSave').click();
  const cmp = card(page, 'Compared');
  await expect(cmp.locator('.db-legend .key')).toHaveText(['Total · Main plan', 'Total · Cheaper rent']);
  await expect(cmp.locator('svg path[stroke]')).toHaveCount(2);
  await cmp.locator('.db-legend .key').first().click();
  await expect(cmp.locator('.db-legend .key').first()).toHaveClass(/off/);
  await expect(cmp.locator('svg path[stroke]')).toHaveCount(1);
  // the tooltip shows both plans' values for a month
  await cmp.locator('.db-legend .key').first().click();
  const box = await cmp.locator('.db-hit').boundingBox();
  await page.mouse.move(box.x + box.width - 3, box.y + box.height / 2);
  // the dashboard's time (the next 12 months) applies: the last month is a year from now, 12 × 1,400 and 12 × 1,700 later
  await expect(page.locator('#tip')).toContainText('€18,800');
  await expect(page.locator('#tip')).toContainText('€22,400');
});

test('charts: copy, move, copy to another dashboard, open large, delete and undo; dashboards: new, rename, share as a file', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), ITEMS);
  await openDashboards(page);
  const titles = () => page.locator('#dbGrid .db-w h3').allTextContents();
  const menu = async (title, action) => { await card(page, title).locator('[data-action="db-wmenu"]').click(); await page.locator(`.menu [data-action="${action}"]`).first().click(); };
  // copy, then move it
  await menu('Lowest total balance', 'db-wdup');
  expect((await titles()).slice(1, 4)).toEqual(['Total at the end of the plan', 'Lowest total balance', 'Lowest total balance (copy)']);
  await menu('Lowest total balance (copy)', 'db-move');   // the first move in the menu: earlier
  expect((await titles()).slice(1, 4)).toEqual(['Total at the end of the plan', 'Lowest total balance (copy)', 'Lowest total balance']);
  // open large
  await menu('Balance over time', 'db-big');
  await expect(page.locator('#dbBig')).toBeVisible();
  await expect(page.locator('#dbBigTitle')).toHaveText('Balance over time');
  await expect(page.locator('#dbBigBody svg')).toBeVisible();
  await page.locator('#dbBig button[value="ok"]').click();
  // show the query
  await menu('Debt over time', 'db-showq');
  await expect(card(page, 'Debt over time').locator('.db-q')).toHaveText("SELECT latest(debt) AS 'Debt' FROM balances TIMESERIES");
  // delete, then undo with Ctrl+Z
  await menu('Lowest total balance (copy)', 'db-wdel');
  await page.locator('#askYes').click();
  await expect(card(page, 'Lowest total balance (copy)')).toHaveCount(0);
  await page.locator('body').click({ position: { x: 5, y: 300 } });
  await page.keyboard.press('Control+z');
  await page.locator('#askYes').click();
  await expect(card(page, 'Lowest total balance (copy)')).toHaveCount(1);
  // a new dashboard, a chart copied into it, renamed
  await page.locator('[data-action="db-new"]').click();
  await page.locator('#dbNameIn').fill('Spending');
  await page.locator('#askYes').click();
  await expect(page.locator('.db-tabs .plan-chip.on')).toHaveText('Spending');
  await expect(page.locator('.db-blank')).toBeVisible();
  await page.locator('.db-tabs [data-action="db-pick"]', { hasText: 'My charts' }).click();
  await menu('Year by year', 'db-copyto');
  await page.locator('.db-tabs [data-action="db-pick"]', { hasText: 'Spending' }).click();
  expect(await titles()).toEqual(['Year by year']);
  await page.locator('[data-action="db-menu"]').click();
  await page.locator('.menu [data-action="db-rename"]').click();
  await page.locator('#dbNameIn').fill('Years');
  await page.locator('#askYes').click();
  await expect(page.locator('.db-tabs .plan-chip.on')).toHaveText('Years');
  // download it as a file, then add it back from that file
  await page.locator('[data-action="db-menu"]').click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('.menu [data-action="db-export"]').click()]);
  expect(dl.suggestedFilename()).toMatch(/^money-timeline-dashboard-years-v0\.\d+\.\d+-.*\.json$/);
  const file = require('fs').readFileSync(await dl.path(), 'utf8');
  expect(JSON.parse(file)).toMatchObject({ format: 'money-timeline-dashboard', version: 1, dashboard: { name: 'Years' } });
  await page.locator('[data-action="db-menu"]').click();
  await page.locator('.menu [data-action="db-import"]').click();
  await page.locator('#dbImpText').fill(file);
  await page.locator('#askYes').click();
  await expect(page.locator('.db-tabs [data-action="db-pick"]')).toHaveText(['My charts', 'Years', 'Years']);
  await expect.poll(async () => ((await saved(request)).dashboards || []).map(d => d.name)).toEqual(['My charts', 'Years', 'Years']);
  // delete a dashboard
  await page.locator('[data-action="db-menu"]').click();
  await page.locator('.menu [data-action="db-delete"]').click();
  await expect(page.locator('#askTitle')).toHaveText('Delete “Years”?');
  await page.locator('#askYes').click();
  await expect(page.locator('.db-tabs [data-action="db-pick"]')).toHaveText(['My charts', 'Years']);
});

test('planned next to spent: two queries in one chart, and a number that turns red below a threshold', async ({ page, request }) => {
  await usePrefs(page);
  const d = new Date(), m = thisMonth();
  await usePlan(page, request, ST(), ITEMS, { actuals: { txns: [
    { id: 't1', date: m + '-03', amount: -320, name: 'Albert Heijn', desc: '' },
    { id: 't2', date: m + '-10', amount: -60, name: 'Jumbo', desc: '' },
  ], rules: [{ word: 'albert', cat: 'Groceries' }, { word: 'jumbo', cat: 'Groceries' }] } });
  void d;
  await openDashboards(page);
  await page.locator('#dbHead [data-action="db-add"]').click();
  await page.locator('#qbQuery').fill("SELECT sum(amount) AS 'Planned' FROM plan WHERE direction = 'out' FACET category SINCE M UNTIL M; SELECT sum(spent) AS 'Spent' FROM bank FACET category SINCE M UNTIL M");
  await expect(page.locator('.qb-note')).toContainText('more than one query');
  await page.locator('#qbTitle').fill('This month');
  await page.locator('#qbDlg .qb-types label', { hasText: 'Table' }).click();
  await page.locator('#qbSave').click();
  const t = card(page, 'This month').locator('table');
  await expect(t.locator('thead')).toContainText('Planned');
  await expect(t.locator('thead')).toContainText('Spent');
  await expect(t.locator('tr', { hasText: 'Groceries' })).toContainText('€400');
  await expect(t.locator('tr', { hasText: 'Groceries' })).toContainText('€380');
  // a number with a warning: red below 5,000
  await page.locator('#dbHead [data-action="db-add"]').click();
  await page.locator('#qbDlg .qb-types label', { hasText: 'Number' }).click();
  await page.locator('#qbQuery').fill("SELECT min(total) AS 'Lowest' FROM balances");
  await page.locator('#qbThCrit').fill('5000');
  await page.locator('#qbTitle').fill('Lowest point');
  await page.locator('#qbSave').click();
  await expect(card(page, 'Lowest point').locator('.db-num')).toHaveClass(/crit/);
});

test('in Dutch, the dashboards page and the builder have no English left', async ({ page, request }) => {
  await usePrefs(page, 'nl');
  await usePlan(page, request, ST(), ITEMS);
  await page.locator('#tab-dashboards').click();
  await expect(page.locator('.db-tabs .plan-chip.on')).toHaveText('Mijn grafieken');
  await page.evaluate(() => MTI18n.clearMissing());
  await page.locator('#dbHead [data-action="db-menu"]').click();
  await page.keyboard.press('Escape');
  await page.locator('#dbGrid [data-action="db-wmenu"]').first().click();
  await page.keyboard.press('Escape');
  await page.locator('#dbHead [data-action="db-add"]').click();
  await page.locator('.qb-help summary').click();
  await page.locator('[data-qb="add-filter"]').click();
  await page.locator('#qbDlg .qb-types label').nth(5).click();   // number: the warning fields
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => MTI18n.missing())).toEqual([]);
});

test('on a phone: Dashboards is under More, and its tools fit the screen @phone', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), ITEMS);
  await page.locator('#tabMore').click();
  await page.locator('.menu [data-tab="dashboards"]').click();
  await expect(page.locator('#pageTitle')).toHaveText('Dashboards');
  await expect(page.locator('#dbGrid .db-w').first()).toBeVisible();
  const head = await page.locator('#dbHead').boundingBox();
  for (const el of await page.locator('#dbHead select, #dbHead button:visible').all()) {
    const b = await el.boundingBox();
    expect(b.x + b.width).toBeLessThanOrEqual(head.x + head.width + 0.5);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width);
});

// 0.16.1: new versions from GitHub releases (the request is answered here, so no network is needed)
const RELEASE = v => ({ tag_name: 'v' + v, html_url: `https://github.com/navidyazdi/MoneyTimeline/releases/tag/v${v}`, body: `**Money Timeline ${v}**, released 6 Nov 2026.\n\n- Something new`, published_at: '2026-11-06T10:00:00Z', assets: [{ name: 'money-timeline.html', browser_download_url: `https://github.com/navidyazdi/MoneyTimeline/releases/download/v${v}/money-timeline.html` }] });
async function github(page, answer) {
  const asked = [];
  await page.route('https://api.github.com/**', route => { asked.push({ url: route.request().url(), headers: route.request().headers() }); return answer.status ? route.fulfill({ status: answer.status, json: {} }) : route.fulfill({ json: answer }); });
  return asked;
}

test('new versions: asked once; No asks nothing; Yes checks GitHub and shows what’s new and how to update', async ({ page, request }) => {
  await usePrefs(page);
  const asked = await github(page, RELEASE('9.9.9'));
  await usePlan(page, request, ST(), ITEMS);
  const ask = page.locator('#updAskBanner');
  await expect(ask).toContainText('Hear about new versions?');
  await expect(ask).toContainText('nothing about you or your plan');
  await ask.locator('[data-action="upd-no"]').click();
  await expect(ask).toHaveCount(0);
  await page.locator('#settingsBtn').click();
  await expect(page.locator('#set-updates')).not.toBeChecked();
  await expect(page.locator('#updateStatus')).toContainText('doesn’t ask GitHub anything');
  expect(asked).toEqual([]);
  // switched on in Settings: it checks, once
  await page.locator('#set-updates').check();
  await expect(page.locator('#updateStatus')).toContainText(/version 9\.9\.9 is out\. You have 0\.\d+\.\d+/);
  expect(asked.length).toBe(1);
  expect(asked[0].url).toBe('https://api.github.com/repos/navidyazdi/MoneyTimeline/releases/latest');
  expect(asked[0].headers.cookie).toBeUndefined();
  // the banner, on every page
  const b = page.locator('#updBanner');
  await expect(b).toContainText('Money Timeline 9.9.9 is out.');
  await b.locator('[data-action="upd-notes"]').click();
  await expect(page.locator('#askTitle')).toHaveText('What’s new in 9.9.9');
  await expect(page.locator('#askBody')).toContainText('Something new');
  await page.locator('#askYes').click();
  await b.locator('[data-action="upd-how"]').click();
  await expect(page.locator('#askTitle')).toHaveText('Update to 9.9.9');
  await expect(page.locator('#askBody')).toContainText('git pull');   // the Docker app's steps
  await page.locator('#askYes').click();
  // not now: gone for a week; a reload doesn't ask again (once a day)
  await b.locator('[data-action="upd-later"]').click();
  await expect(b).toHaveCount(0);
  await page.reload();
  await expect(page.locator('#sync .st-text')).not.toHaveText('Connecting…');
  await expect(page.locator('#updBanner')).toHaveCount(0);
  expect(asked.length).toBe(1);
});

test('new versions: skip one, the newest already, and a project that isn’t public yet', async ({ page, request }) => {
  await page.addInitScript(() => { localStorage.setItem('money-timeline-prefs', JSON.stringify({ tourOffered: true, language: 'en', updateCheck: true })); });
  await github(page, RELEASE('9.9.9'));
  await usePlan(page, request, ST(), ITEMS);
  await page.locator('#updBanner [data-action="upd-skip"]').click();
  await expect(page.locator('#updBanner')).toHaveCount(0);
  await expect(page.locator('#updAskBanner')).toHaveCount(0);   // already said yes
  // the newest already
  await page.unroute('https://api.github.com/**');
  await github(page, RELEASE('0.0.1'));
  await page.locator('#settingsBtn').click();
  await page.locator('[data-action="update-check"]').click();
  await expect(page.locator('#updateStatus')).toContainText(/you have the newest version \(0\.\d+\.\d+\)/);
  await expect(page.locator('#toast')).toContainText('You have the newest version.');
  // GitHub answers 404 while the project is private
  await page.unroute('https://api.github.com/**');
  await github(page, { status: 404 });
  await page.locator('[data-action="update-check"]').click();
  await expect(page.locator('#updateStatus')).toContainText('the project isn’t public');
});

// 0.16.2: fixes from a review of the whole app
async function useFile(page, data) {   // the page as a file: without the server, and with or without a plan inside
  await page.route(url => url.pathname === '/', async route => {
    const r = await route.fetch();
    let html = (await r.text()).replace(/<script id="mt-host">[\s\S]*?<\/script>\s*/, '');
    if (data) html = html.replace(/\s*$/, '\n') + '<script type="application/json" id="mt-data">' + JSON.stringify(data).replace(/</g, '\u003c') + '</script>\n';
    await route.fulfill({ response: r, body: html });
  });
  await page.goto('/');
}

test('a fresh page keeps what you did in this browser after a reload, also when it is only a quick note', async ({ page }) => {
  // found in a review: a page with no plan in it got a new id each time, so its changes were never found again; and a
  // draft with only notes or banners counted as "no changes"
  await usePrefs(page);
  await useFile(page);
  await page.locator('#noteBtn').click();
  await page.locator('#noteText').fill('Ask about the dentist bill');
  await page.locator('#noteText').press('Enter');
  await page.locator('#noteClose').click();
  await page.waitForTimeout(600);
  await page.reload();
  await expect(page.locator('#banners')).toContainText('You have changes that weren’t saved into the file');
  await page.locator('[data-action="draft-restore"]').click();
  await page.locator('#noteBtn').click();
  await expect(page.locator('#noteList')).toContainText('Ask about the dentist bill');
});

test('an id from a backup can’t put HTML in the page, and names you typed stay as typed in Dutch', async ({ page, request }) => {
  await usePrefs(page, 'nl');
  const bad = 'x"><img src=x onerror="window.__pwned=1">';
  await usePlan(page, request, ST(), ITEMS.concat([{ id: bad, kind: 'expense', name: 'Savings', amount: 50, pot: true, day: 3 }]));
  await page.locator('#tab-plan').click();
  await page.locator('[data-action="checkin"]').first().click();   // the check-in lists the budget pots by their ids
  await expect(page.locator('#ckDlg')).toBeVisible();
  expect(await page.evaluate(() => window.__pwned)).toBeUndefined();
  await page.keyboard.press('Escape');
  // "Savings" is your name for the pot: in Dutch it stays "Savings"
  await page.locator('#tab-overview').click();
  await expect(page.locator('#monthCard')).toContainText('Savings');
});

test('a one-time cost without a day in the first month of a plan that starts mid-month: the window says it won’t count', async ({ page, request }) => {
  await usePrefs(page);
  const st = Object.assign(ST(), { startDay: 15 });
  await usePlan(page, request, st, ITEMS);
  await page.locator('#addAnyBtn').click();
  await page.locator('.menu [data-action="add-item"][data-id="once-out"]').click();
  const hint = page.locator('#firstDayHint');
  await expect(hint).toBeVisible();
  await expect(hint).toContainText('counts on the 1st, before the start');
  await page.locator('#dlg .seg label', { hasText: 'Money in' }).click();
  await expect(hint).toBeHidden();
});

test('the spreadsheet export can’t carry a formula; the rule form keeps what you type while the page redraws', async ({ page, request }) => {
  await usePrefs(page);
  const m = thisMonth();
  await usePlan(page, request, ST(), ITEMS.concat([{ id: 'f', kind: 'expense', name: '=HYPERLINK("http://x")', amount: 10, day: 2 }]), { actuals: { txns: [{ id: 't1', date: m + '-03', amount: -20, name: 'Shop', desc: '' }], rules: [] } });
  await page.locator('#tab-months').click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="export-csv"]').first().click()]);
  const csv = require('fs').readFileSync(await dl.path(), 'utf8');
  expect(csv).toContain(`"'=HYPERLINK(""http://x"")"`);
  expect(csv).not.toMatch(/(^|,)"?=HYPERLINK/m);
  // the rule form
  await page.locator('#tab-actuals').click();
  await page.locator('#rulesBox summary').click();
  await page.locator('#ruleWord').fill('shop');
  await page.locator('input[name="txView"][value="list"]').check({ force: true });   // the Bank page draws again
  await expect(page.locator('#ruleWord')).toHaveValue('shop');
});

test('the overview’s numbers open their breakdown from the keyboard', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), ITEMS);
  const n = page.locator('#monthCard [data-x]').first();
  await expect(n).toHaveAttribute('tabindex', '0');
  await n.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#askTitle')).toContainText('breakdown');
  const line = page.locator('#askBody tr[data-xl]').first();
  await line.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#askTitle')).toHaveText('Item amount breakdown');
});

test('loading a demo asks first when you have bank transactions of your own, even without items', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), [], { actuals: { txns: [{ id: 't1', date: thisMonth() + '-03', amount: -20, name: 'Shop', desc: '' }], rules: [] } });
  await page.locator('#tab-plan').click();
  await page.locator('#view-plan [data-action="demo-wizard"]').click();   // the wizard, then its classic demo
  await page.locator('#demoDlg [data-action="load-demo"]').click();
  await expect(page.locator('#askTitle')).toHaveText('Replace your plan with the demo?');
  await page.locator('#askNo').click();
  expect((await saved(request)).actuals.txns.length).toBe(1);
});
