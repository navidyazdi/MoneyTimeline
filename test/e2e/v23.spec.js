// 0.23: the day-by-day window (Lowest point and the next days), the next days in the month's first card, the Debt
// remaining button, the page scrolling after the theme, the Loans and debts rows lit on hover, and the question when
// "Save into this file" is given another file. The heatmap: v23-heat.spec.js.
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
const usePrefs = (page, more) => page.addInitScript(more => { if (!localStorage.getItem('money-timeline-prefs')) localStorage.setItem('money-timeline-prefs', JSON.stringify(Object.assign({ tourOffered: true, language: 'en', updateCheck: false }, more || {}))); localStorage.setItem('money-timeline-fullscreen-tip', String(Date.now() + 864e5)); }, more || {});
const ST = o => Object.assign({ startMonth: thisMonth(), startDay: 1, horizon: 12, openingCurrent: 2000, openingSavings: 1000 }, o || {});
const kpi = (page, label) => page.locator('#snap .kpi', { hasText: label });

// the page as a single file would run it, but under a file name (the server's "/" is served at /money-timeline.html)
async function useNamedFile(page, request, data) {
  const served = (await (await request.get('/')).text()).replace(/<script id="mt-host">[\s\S]*?<\/script>\s*/, '');
  const body = served.replace(/\s*$/, '\n') + '<script type="application/json" id="mt-data">' + JSON.stringify(data).replace(/</g, '\\u003c') + '</script>\n';
  await page.route(url => url.pathname === '/money-timeline.html', route => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body }));
  await page.goto('/money-timeline.html');
}

// the day-by-day window helpers
const dlg = page => page.locator('#dayDlg');
const rangeText = page => page.locator('#dayRange').innerText();
const dayCount = async page => +(/(\d+) days?$/.exec((await rangeText(page)).trim()) || [0, NaN])[1];
const firstDate = async page => Date.parse((await rangeText(page)).split('–')[0].trim());
const centre = async loc => { const b = await loc.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, box: b }; };
async function openLowest(page, request) {
  await usePrefs(page);
  await usePlan(page, request, ST({ horizon: 6, openingCurrent: 1000, openingSavings: 0 }), [
    { id: 'sal', kind: 'income', name: 'Salary', amount: 2000, day: 25 },
    { id: 'rent', kind: 'expense', name: 'Rent', amount: 1900, day: 1 }]);
  await page.locator('.kpi-low').scrollIntoViewIfNeeded();
  await page.locator('.kpi-low').click();
  await expect(dlg(page)).toBeVisible();
  await expect(page.locator('#dayChart svg.day-svg')).toBeVisible();
}

test('the day by day window opens from Lowest point, zooms, shows a day, jumps to it and closes so the page scrolls', async ({ page, request }) => {
  await openLowest(page, request);
  await expect(page.locator('#dayRange')).toHaveText(/21 days$/);
  await expect(page.locator('#dayChart svg.day-svg circle.day-low')).toHaveCount(1);
  const chart = page.locator('#dayChart');
  // the wheel zooms in
  const c = await centre(chart);
  await page.mouse.move(c.x, c.y);
  await page.mouse.wheel(0, -200);
  await expect.poll(() => dayCount(page)).toBeLessThan(21);
  const zoomed = await dayCount(page);
  // the − button zooms out
  await page.locator('[data-action="day-zoom-out"]').click();
  await page.locator('[data-action="day-zoom-out"]').click();
  await expect.poll(() => dayCount(page)).toBeGreaterThan(zoomed);
  // + again and again stops at 7 days, then the button is disabled
  const plus = page.locator('[data-action="day-zoom-in"]');
  for (let k = 0; k < 15 && await plus.isEnabled(); k++) await plus.click();
  await expect(plus).toBeDisabled();
  await expect(page.locator('#dayRange')).toHaveText(/7 days$/);
  // pointing at the chart shows a date and an amount
  await page.mouse.move(c.x + 40, c.y);
  await expect(page.locator('#dayInfo b')).toBeVisible();
  await expect(page.locator('#dayInfo')).toContainText('€');
  // a click (no drag) picks the day and offers the button
  await page.mouse.click(c.x, c.y);
  const show = page.locator('[data-action="day-show"]');
  await expect(show).toBeVisible();
  await show.click();
  await expect(dlg(page)).toBeHidden();
  await expect(page.locator('#snap .kpi.lead .kpi-label')).toContainText('Balance on ');
  // the page scrolls again
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.evaluate(() => window.scrollBy(0, 400));
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  // Esc closes the window
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator('.kpi-low').scrollIntoViewIfNeeded();
  await page.locator('.kpi-low').click();
  await expect(dlg(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dlg(page)).toBeHidden();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.evaluate(() => window.scrollBy(0, 400));
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  // the Close button closes it too
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator('.kpi-low').scrollIntoViewIfNeeded();
  await page.locator('.kpi-low').click();
  await expect(dlg(page)).toBeVisible();
  await page.locator('[data-action="day-close"]').click();
  await expect(dlg(page)).toBeHidden();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.evaluate(() => window.scrollBy(0, 400));
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
});

test('dragging the day by day chart moves along to later days', async ({ page, request }) => {
  await openLowest(page, request);
  await expect(page.locator('#dayRange')).toHaveText(/21 days$/);
  const before = await firstDate(page);
  const c = await centre(page.locator('#dayChart'));
  await page.mouse.move(c.x + 100, c.y);
  await page.mouse.down();
  await page.mouse.move(c.x, c.y, { steps: 8 });
  await page.mouse.move(c.x - 100, c.y, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => firstDate(page)).toBeGreaterThan(before);
});

test('the next days in the first card: 2 weeks to start with, 1 week is remembered, and the chart opens from today', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), [
    { id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24 },
    { id: 'rent', kind: 'expense', name: 'Rent', amount: 1200, day: 1 }]);
  const block = page.locator('.next-days');
  await expect(block).toContainText('Next 2 weeks');
  await block.locator('[data-action="next-days"][data-n="7"]').click();
  await expect(page.locator('.next-days')).toContainText('Next week');
  await page.reload();
  await expect(page.locator('#sync .st-text')).not.toHaveText('Connecting…');
  await expect(page.locator('.next-days')).toContainText('Next week');
  await page.locator('.next-spark').click();
  await expect(dlg(page)).toBeVisible();
  await expect(page.locator('#dayRange')).toHaveText(/7 days$/);
  const first = (await rangeText(page)).split('–')[0];
  const today = await page.evaluate(() => new Date().getDate());   // the browser's day (its time zone), not the test runner's
  expect(first).toMatch(new RegExp('(^|\\D)0?' + today + '(\\D|$)'));
});

test('Debt remaining has a To the chart button at the bottom of the card, and it brings the chart into view', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), [{ id: 'd1', kind: 'debt', name: 'Study loan', amount: 2000, plan: 'later' }]);
  const card = kpi(page, 'Debt remaining');
  const btn = card.locator('button', { hasText: 'To the chart' });
  await expect(btn).toBeVisible();
  await expect(btn).toHaveAttribute('data-action', 'debt-chart');
  // under the text of the card
  const b = await btn.boundingBox(), cb = await card.boundingBox();
  const subs = card.locator('.kpi-sub');
  const lastSub = await subs.nth((await subs.count()) - 1).boundingBox();
  expect(b.y).toBeGreaterThanOrEqual(lastSub.y + lastSub.height - 1);
  expect(cb.y + cb.height - (b.y + b.height)).toBeLessThan(30);
  await btn.click();
  await expect(page.locator('.widget[data-w="debtchart"]')).toBeInViewport();
});

test('after changing the theme the page still scrolls', async ({ page, request }) => {
  // bug found 2026-11-07: the page couldn't scroll after changing the theme (Done skipped the scroll unlock)
  await usePrefs(page);
  await usePlan(page, request, ST(), [
    { id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24 },
    { id: 'rent', kind: 'expense', name: 'Rent', amount: 1200, day: 1 }]);
  await page.locator('#themeBtn').click();
  const d = page.locator('#themeDlg');
  await expect(d).toBeVisible();
  await d.locator('#themeModes label:has(input[name="tmode"]:not(:checked))').first().click();
  await d.locator('button[value="ok"]').click();
  await expect(d).toBeHidden();
  await expect(page.locator('html')).not.toHaveClass(/scroll-lock/);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.evaluate(() => window.scrollBy(0, 500));
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
});

test('Loans and debts: a running row is lit when you point at it', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), [
    { id: 'mort', kind: 'loan', name: 'Mortgage', mode: 'linear', balance: 120000, rate: 0, start: thisMonth(), end: '2099-12', day: 1 },
    { id: 'car', kind: 'loan', name: 'Car loan', mode: 'linear', balance: 12000, rate: 0, start: thisMonth(), end: '2099-12', day: 1 },
    { id: 'd1', kind: 'debt', name: 'Study loan', amount: 4000, plan: 'later' }]);
  const rows = page.locator('#payoffCard .po:not(.po-done)');
  await expect(rows.first()).toBeVisible();
  expect(await rows.count()).toBeGreaterThanOrEqual(2);
  const bg = () => rows.first().evaluate(el => getComputedStyle(el).backgroundColor);
  await page.mouse.move(0, 0);
  await expect.poll(bg).toBeTruthy();
  const before = await bg();
  await rows.first().hover();
  await expect.poll(bg).not.toBe(before);
  await page.mouse.move(0, 0);
  await expect.poll(bg).toBe(before);
});

test('Save into this file: picking another file than the page asks "That’s another file", and Cancel connects nothing', async ({ page, request }) => {
  await usePrefs(page);
  await page.addInitScript(() => {
    window.showOpenFilePicker = async () => [{ kind: 'file', name: 'other.html', queryPermission: async () => 'granted', requestPermission: async () => 'granted', createWritable: async () => ({ write: async () => {}, close: async () => {} }), getFile: async () => new File([''], 'other.html') }];
  });
  await useNamedFile(page, request, payload(ST(), [{ id: 'a', kind: 'income', name: 'Salary', amount: 3000, day: 24 }]));
  await expect(page.locator('#sync')).toHaveAttribute('data-state', 'idle');
  await page.locator('#sync').click();
  await page.locator('[data-action="file-connect"]').first().click();
  await expect(page.locator('#askBody')).toContainText('In the next window, pick the file you have open now');
  await expect(page.locator('#askBody')).toContainText('money-timeline.html');
  await page.locator('#askYes').click();
  await expect(page.locator('#askTitle')).toHaveText('That’s another file');
  await expect(page.locator('#askYes')).toHaveText('Pick again');
  await expect(page.locator('#askNo')).toHaveText('Cancel');
  await page.locator('#askNo').click();
  await expect(page.locator('#askTitle')).toBeHidden();
  // nothing is connected
  await expect(page.locator('#sync')).not.toContainText('other.html');
  await page.locator('#sync').click();
  await expect(page.locator('.st-card')).not.toContainText('other.html');
  await expect(page.locator('[data-action="file-connect"]').first()).toHaveText('Save into this file');
});
