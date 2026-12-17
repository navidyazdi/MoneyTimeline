// 0.11: search, compact header, typed dates, tasks and reminders, calendar heatmap, bank editing, and the smaller fixes.
const { test, expect } = require('./fixtures');

const pad = n => String(n).padStart(2, '0');
const isoOf = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const ym = d => d.getFullYear() + '-' + pad(d.getMonth() + 1);
const thisMonth = () => ym(new Date());
const inDays = n => { const d = new Date(); d.setDate(d.getDate() + n); return isoOf(d); };
const payload = (settings, items, extra) => Object.assign({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings, items, scenarios: [], actuals: { txns: [], rules: [] } }, extra || {});
async function usePlan(page, request, settings, items, extra) {
  const r = await request.put('/api/plan', { data: payload(settings, items, extra) });
  expect(r.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.locator('#sync')).toContainText('Saved');
}
const saved = async request => (await request.get('/api/plan')).json();
const setPrefs = (page, p) => page.addInitScript(v => { localStorage.setItem('money-timeline-prefs', JSON.stringify(v)); localStorage.setItem('money-timeline-fullscreen-tip', String(Date.now() + 864e5)); }, p);
const ST = () => ({ startMonth: thisMonth(), horizon: 12, openingCurrent: 2000 });
const ITEMS = [
  { id: 'a', kind: 'income', name: 'Salary', amount: 3000, day: 24 },
  { id: 'g', kind: 'expense', name: 'Groceries', amount: 600, category: 'Groceries' },
  { id: 'r', kind: 'expense', name: 'Rent', amount: 1200, category: 'Housing', day: 1 },
];
const TXNS = [
  { id: 't1', date: inDays(-3), amount: -45.2, name: 'Albert Heijn', desc: 'Groceries', cat: 'Groceries' },
  { id: 't2', date: inDays(-2), amount: -9, name: 'Bakery Bart', desc: 'Bread', cat: '' },
  { id: 't3', date: inDays(-1), amount: 3000, name: 'Employer BV', desc: 'Salary', cat: 'Income' },
];

test.beforeEach(async ({ page }) => { await setPrefs(page, {}); });

test('header: the page title and the tools on one row; the views in the sidebar', async ({ page, request }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await usePlan(page, request, ST(), ITEMS);
  const head = await page.locator('header.top').boundingBox();
  expect(head.height).toBeLessThan(76);
  const title = await page.locator('#pageTitle').boundingBox(), search = await page.locator('#searchBtn').boundingBox();
  expect(Math.abs((search.y + search.height / 2) - (title.y + title.height / 2))).toBeLessThan(14);
  await expect(page.locator('#pageTitle')).toHaveText('Overview');
  await page.locator('#tab-agenda').click();
  await expect(page.locator('#pageTitle')).toHaveText('Agenda');
  const first = await page.locator('#tab-overview').boundingBox(), last = await page.locator('#tab-actuals').boundingBox();
  expect(last.y).toBeGreaterThan(first.y + first.height - 1);   // one under the other
  expect(Math.abs(last.x - first.x)).toBeLessThan(1);
});

test('search: pages, settings, plan items and bank transactions, with the keyboard', async ({ page, request }) => {
  await usePlan(page, request, ST(), ITEMS, { actuals: { txns: TXNS, rules: [] } });
  // a plan item opens its edit window
  await page.keyboard.press('Control+k');
  await expect(page.locator('#hsearch')).toBeVisible();
  await page.locator('#searchInput').fill('rent');
  await expect(page.locator('#searchResults .sr-head').first()).toHaveText('Your plan');
  await page.locator('#searchInput').press('Enter');
  await expect(page.locator('#dlg')).toBeVisible();
  await expect(page.locator('#f-name')).toHaveValue('Rent');
  await page.locator('#dlgCancel').click();
  // a setting: the settings page opens at that field
  await page.locator('#searchBtn').click();
  await page.locator('#searchInput').fill('lock after');
  await page.locator('#searchResults .sr-opt').first().click();
  await expect(page.locator('#view-settings')).toBeVisible();
  // a bank transaction (also by part of its amount): it opens for editing
  await page.locator('#searchBtn').click();
  await page.locator('#searchInput').fill('bakery');
  await expect(page.locator('#searchResults')).toContainText('Bank transactions');
  await page.locator('#searchInput').press('Enter');
  await expect(page.locator('#txDlg')).toBeVisible();
  await expect(page.locator('#txTitle')).toHaveText('Bakery Bart');
  await page.locator('#txCancel').click();
  // the arrow keys move, and nothing found says so
  await page.locator('#searchBtn').click();
  await page.locator('#searchInput').fill('xyzzy');
  await expect(page.locator('#searchResults')).toContainText('No results');
  await page.locator('#searchInput').fill('agenda');
  await page.locator('#searchInput').press('ArrowDown');
  await expect(page.locator('#searchResults .sr-opt[aria-selected="true"]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('#hsearch')).toBeHidden();
});

test('"Customize the overview" sits under the widgets and opens the layout window', async ({ page, request }) => {
  await usePlan(page, request, ST(), ITEMS);
  await expect(page.locator('#viewBar [data-action="dash-open"]')).toHaveCount(0);
  const btn = page.locator('.board-foot [data-action="dash-open"]');
  await expect(btn).toHaveText('Customize the overview');
  await btn.click();
  await expect(page.locator('#dashTitle')).toHaveText('Customize the overview');
});

test('dates can be typed, day first: "today", 21/10/2026 or 21 oct; a date that can’t be read stops the save', async ({ page, request }) => {
  await usePlan(page, request, ST(), ITEMS);
  await page.locator('[data-action="add-event"]').first().click();
  await page.locator('#f-name').fill('Dentist');
  const typed = page.locator('#dlg .pick-wrap .pick-type').first();
  await typed.fill('tomorrow');
  await typed.press('Enter');
  // the dates as the browser sees them (Amsterdam time): near midnight the test runner can be a day behind (bug found 2026-11-01)
  const browserDay = n => page.evaluate(k => { const d = new Date(); d.setDate(d.getDate() + k); return [d.getFullYear(), d.getMonth() + 1, d.getDate()]; }, n);
  const isoDay = ([y, m, dd]) => y + '-' + pad(m) + '-' + pad(dd);
  await expect(page.locator('#f-start')).toHaveAttribute('value', isoDay(await browserDay(1)));
  await typed.fill('31/02/2026');
  await page.locator('#dlgSave').click();
  await expect(typed).toHaveClass(/bad/);
  await typed.fill('10/26/2026');   // month first is never read
  await page.locator('#dlgSave').click();
  await expect(typed).toHaveClass(/bad/);
  await expect(page.locator('#dlg')).toBeVisible();
  const [y5, m5, d5] = await browserDay(5);
  await typed.fill(`${d5}/${m5}/${y5}`);
  await page.locator('#dlgSave').click();
  await expect(page.locator('#dlg')).toBeHidden();
  await expect.poll(async () => ((await saved(request)).items.find(i => i.name === 'Dentist') || {}).start, { timeout: 10000 }).toBe(isoDay([y5, m5, d5]));
});

test('date entry settings: only the calendar, or only typing', async ({ page, request }) => {
  await setPrefs(page, { dateInputMouse: 'picker' });
  await usePlan(page, request, ST(), ITEMS);
  await page.locator('[data-action="add-event"]').first().click();
  await expect(page.locator('#dlg .pick-type')).toHaveCount(0);
  await expect(page.locator('#f-start')).toBeVisible();
  await page.locator('#dlgCancel').click();
  await page.locator('#settingsBtn').click();
  await page.locator('#set-dimouse').selectOption('type');
  await page.locator('#tab-overview').click();
  await page.locator('[data-action="add-event"]').first().click();
  await expect(page.locator('#dlg .pick-type').first()).toBeVisible();
  await expect(page.locator('#f-start')).toBeHidden();
});

test('tasks: a task stays in "Soon" until it’s done; done leaves the overview, and can be undone in the agenda', async ({ page, request }) => {
  await usePlan(page, request, ST(), ITEMS.concat([
    { id: 'tax', kind: 'event', name: 'Tax return', type: 'task', task: true, start: inDays(-10), end: inDays(20) },
    { id: 'late', kind: 'event', name: 'Renew passport', type: 'task', task: true, start: inDays(-20), end: inDays(-2) },
  ]));
  const soon = page.locator('#countdownCard');
  await expect(soon.locator('.cd-item')).toHaveCount(2);
  await expect(soon.locator('.cd-item').first()).toContainText('Renew passport');     // overdue first
  await expect(soon.locator('.cd-item').first()).toContainText('overdue');
  await expect(soon.locator('.cd-item', { hasText: 'Tax return' })).toContainText('days left');
  await soon.locator('.cd-item', { hasText: 'Tax return' }).locator('[data-action="task-done"]').click();
  await expect(page.locator('#toast')).toContainText('Done: Tax return');
  // done stays in view: struck through, faded, smaller, and last in the list
  const doneItem = soon.locator('.cd-item', { hasText: 'Tax return' });
  await expect(doneItem).toHaveClass(/done/);
  expect(await doneItem.locator('.cd-top b').evaluate(e => getComputedStyle(e).textDecorationLine + '|' + getComputedStyle(e.closest('.cd-item')).opacity)).toMatch(/line-through\|0\.5/);
  await expect(soon.locator('.cd-item').last()).toContainText('Tax return');
  await expect(page.locator('#agendaOv .ag', { hasText: 'Tax return' })).toHaveClass(/done/);
  await expect.poll(async () => ((await saved(request)).items.find(i => i.id === 'tax') || {}).doneOn, { timeout: 10000 }).toEqual([inDays(-10)]);
  await page.locator('#tab-agenda').click();
  const row = page.locator('#agendaTab .ag', { hasText: 'Tax return' });
  await expect(row).toHaveClass(/done/);
  await row.locator('[data-action="task-done"]').click();
  await expect(page.locator('#agendaTab .ag', { hasText: 'Tax return' })).not.toHaveClass(/done/);
});

test('reminders: an event far away shows up in "Soon" once its reminder starts', async ({ page, request }) => {
  await usePlan(page, request, ST(), ITEMS.concat([
    { id: 'w', kind: 'event', name: 'Wedding', type: 'other', start: inDays(25), remind: 30 },
    { id: 'x', kind: 'event', name: 'Concert', type: 'other', start: inDays(25) },
  ]));
  await expect(page.locator('#countdownCard .cd-item', { hasText: 'Wedding' })).toBeVisible();
  await expect(page.locator('#countdownCard .cd-item', { hasText: 'Wedding' }).locator('.tag')).toHaveText('reminder');
  await expect(page.locator('#countdownCard')).not.toContainText('Concert');
  // the event window has the task and reminder options
  await page.locator('#countdownCard .cd-item', { hasText: 'Wedding' }).dblclick();
  await expect(page.locator('#f-remind')).toHaveValue('30');
  await expect(page.locator('#f-task')).not.toBeChecked();
});

test('the countdown runs in the last 3 days, counting to 8:00', async ({ page, request }) => {
  await usePlan(page, request, ST(), ITEMS.concat([{ id: 'b', kind: 'event', name: 'Birthday Sam', type: 'birthday', start: inDays(2) }]));
  const item = page.locator('#countdownCard .cd-item', { hasText: 'Birthday Sam' });
  await expect(item).toHaveClass(/live/);
  await expect(item.locator('.cd-u')).toHaveCount(4);
  const hours = await page.evaluate(iso => { const [y, m, d] = iso.split('-').map(Number); return String(Math.floor((new Date(y, m - 1, d, 8) - Date.now()) / 3600000) % 24).padStart(2, '0'); }, inDays(2));
  await expect(item.locator('.cd-u[data-u="h"] b')).toHaveText(hours);   // counting to 8:00 on the day
  const before = await item.locator('.cd-u[data-u="s"] b').textContent();
  await page.waitForTimeout(2100);
  await expect(item.locator('.cd-u[data-u="s"] b')).not.toHaveText(before);
});

test('calendar heatmap: bank spending by day, click a day for its transactions; the plan ahead on the other side', async ({ page, request }) => {
  await usePlan(page, request, ST(), ITEMS, { actuals: { txns: TXNS, rules: [] } });
  const card = page.locator('#heatCard');
  await expect(card.locator('input[name="heatMode"][value="bank"]')).toBeChecked();
  await expect(card.locator('.hm-grid .hc')).toHaveCount(53 * 7);
  const day = card.locator(`.hc[data-d="${inDays(-3)}"]`);
  await expect(day).toHaveClass(/l[1-4]/);
  await day.click();
  await expect(card.locator('.hm-detail')).toContainText('Albert Heijn');
  await expect(card.locator(`.hc[data-d="${inDays(-1)}"]`)).toHaveClass(/\bin\b/);
  await card.locator('label', { hasText: 'Plan (coming)' }).click();
  await expect(card.locator('.sub')).toContainText('What your plan expects');
});

test('bank: click a transaction to edit it; a changed amount shows what it was', async ({ page, request }) => {
  await usePlan(page, request, ST(), ITEMS, { actuals: { txns: TXNS, rules: [] } });
  await page.locator('#tab-actuals').click();
  // the Bank tab shows one month: on the first days of a month, two days ago is last month (bug found 2026-11-02)
  await page.locator('#actMonth').selectOption(inDays(-2).slice(0, 7));
  await page.locator('.tl-tx', { hasText: 'Bakery Bart' }).click();
  await expect(page.locator('#txDlg')).toBeVisible();
  await page.locator('#txAmt').fill('-8,25');
  await page.locator('#txDlg [type="submit"]').click();
  const tx = page.locator('.tl-tx', { hasText: 'Bakery Bart' });
  await expect(tx.locator('.was')).toContainText('originally');
  await expect.poll(async () => ((await saved(request)).actuals.txns.find(t => t.id === 't2') || {}).origAmount, { timeout: 10000 }).toBe(-9);
});

test('month details: every amount has + or −, money in is green', async ({ page, request }) => {
  await usePlan(page, request, ST(), ITEMS);
  const salary = page.locator('#monthCard .mc-row', { hasText: 'Salary' });
  await expect(salary.locator('.pos')).toContainText('+');
  await expect(page.locator('#monthCard .mc-row', { hasText: 'Rent' })).toContainText('−');
});

test('"Coming up" is a timeline; "Where the money goes" opens the details of a category', async ({ page, request }) => {
  await usePlan(page, request, ST(), ITEMS.concat([{ id: 'o', kind: 'once', dir: 'in', name: 'Bonus', amount: 900, month: thisMonth() }]));
  await expect(page.locator('#events')).toHaveClass(/tl-events/);
  await page.locator('.cat[data-cat="Housing"] .cat-link').click();
  await expect(page.locator('#askDlg')).toBeVisible();
  await expect(page.locator('#askDlg')).toContainText('Rent');
});

test('People shows that it is experimental', async ({ page, request }) => {
  await setPrefs(page, { featPeople: true });
  await usePlan(page, request, ST(), ITEMS);
  await page.locator('#tab-people').click();
  await expect(page.locator('#peopleExperimental')).toContainText('Experimental');
});

test('totals sit next to their numbers', async ({ page, request }) => {
  await usePlan(page, request, ST(), ITEMS);
  await page.locator('#tab-plan').click();
  const lbl = page.locator('.items tfoot td.lbl').first();
  // 'end': the right in English and Dutch, the left in Persian (0.31)
  expect(await lbl.evaluate(e => getComputedStyle(e).textAlign)).toBe('end');
  expect(await lbl.evaluate(e => getComputedStyle(e).direction)).toBe('ltr');
});

test('the "?" explanation stays open when the page scrolls a little', async ({ page, request }) => {
  await usePlan(page, request, ST(), ITEMS);
  await page.locator('#tab-plan').click();
  await page.locator('.help[data-help="buffer"]').evaluate(b => b.scrollIntoView({ block: 'center' }));
  await page.locator('.help[data-help="buffer"]').click();
  await expect(page.locator('#helpPop')).toBeVisible();
  // the click may scroll the "?" to the very top edge: move it down first, so a small scroll keeps it on screen
  await page.evaluate(() => window.scrollBy(0, -300));
  await expect(page.locator('#helpPop')).toBeVisible();
  await page.mouse.wheel(0, 20);
  await page.waitForTimeout(100);
  await expect(page.locator('#helpPop')).toBeVisible();
  // it follows its "?", and closes once the "?" leaves the screen
  await page.mouse.wheel(0, 2000);
  await expect(page.locator('#helpPop')).toBeHidden();
});

test.describe('on a 14-inch screen', () => {
  test.use({ screen: { width: 1366, height: 768 } });
test('small screens: a tip to use full screen; "not now" keeps it away', async ({ page, request }) => {
  await page.addInitScript(() => { if (!sessionStorage.getItem('fs-reset')) { sessionStorage.setItem('fs-reset', '1'); localStorage.removeItem('money-timeline-fullscreen-tip'); } Object.defineProperty(screen, 'width', { get: () => 1366 }); Object.defineProperty(screen, 'height', { get: () => 768 }); });
  await page.setViewportSize({ width: 1280, height: 720 });
  await usePlan(page, request, ST(), ITEMS);
  const tip = page.locator('#fsTip');
  await expect(tip).toBeVisible({ timeout: 5000 });
  await expect(tip).toContainText('full screen');
  await tip.locator('[data-action="fullscreen"]').click();
  await expect(page.locator('#toast')).toContainText(/Thanks for paying attention|F11/);
  await page.evaluate(() => document.fullscreenElement && document.exitFullscreen());
  await page.reload();
  await page.waitForTimeout(2000);
  if (await tip.isVisible()) {
    await tip.locator('[data-action="fullscreen-later"]').click();
    await expect(tip).toHaveCount(0);
    await page.reload();
    await page.waitForTimeout(2000);
    await expect(tip).toHaveCount(0);
  }
});
});

test('lock: it opens as soon as the password is right, with a welcome; 5 wrong tries mean a wait', async ({ page, request }) => {
  await setPrefs(page, { userName: 'Navid' });
  await usePlan(page, request, ST(), ITEMS);
  await page.locator('#settingsBtn').click();
  await page.locator('#lk-new').fill('vijf appels op de fiets');
  await page.locator('#lk-rep').fill('vijf appels op de fiets');
  await page.locator('[data-action="lock-set"]').click();
  await page.locator('#rcOk').check();
  await page.locator('#askYes').click();
  await expect(page.locator('#askTitle')).toHaveText('Remove the unencrypted copies?');
  await page.locator('#askNo').click();   // keep the older versions on the server
  await page.locator('#lockBtn').click();
  const pw = page.locator('#unlockPw');
  expect(parseFloat(await pw.evaluate(e => getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(16);
  // typed, no Enter: it opens (after a short pause) and says hello by name
  await pw.pressSequentially('vijf appels op de fiets');
  await expect(page.locator('#lockScreen')).toBeHidden({ timeout: 5000 });
  await expect(page.locator('.unlock-hello')).toContainText('Welcome back, Navid!');
  // wrong five times: the box waits
  await page.locator('#lockBtn').click();
  for (let k = 0; k < 5; k++) { await pw.fill('wrong' + k); await pw.press('Enter'); await expect(page.locator('#unlockErr')).toBeVisible(); }
  await expect(page.locator('#unlockErr')).toContainText('Too many wrong tries');
  await expect(pw).toBeDisabled();
  await page.reload();
  await expect(page.locator('#unlockPw')).toBeDisabled();   // a reload doesn't reset the wait
});

test('tour: offered once on the first visit; three parts that lead into each other; End tour and Esc stop it', async ({ page, request }) => {
  await usePlan(page, request, ST(), ITEMS);
  await expect(page.locator('#tourBanner')).toBeVisible();
  await page.locator('#tourBanner [data-action="tour"]').click();
  const box = page.locator('#tourBox');
  await expect(box.locator('.tour-part')).toContainText('Part 1');
  await expect(page.locator('#tourBanner')).toHaveCount(0);
  // the spotlight sits on what is explained
  await box.locator('[data-tour="next"]').click();
  await expect(box.locator('h3')).toHaveText('Your starting point');
  await expect.poll(async () => {   // the spotlight slides into place
    const spot = await page.locator('#tourSpot').boundingBox(), card = await page.locator('#s-current').evaluate(e => e.closest('.card').getBoundingClientRect().toJSON());
    return Math.abs(spot.x + 6 - card.x) + Math.abs(spot.y + 6 - card.y);
  }).toBeLessThan(3);
  await box.locator('[data-tour="back"]').click();
  await expect(box.locator('h3')).toHaveText('Welcome to Money Timeline');
  // step by step, each one drawn before the next click (under load a click could land on the step being replaced)
  for (let k = 0; k < 40 && !(await box.locator('[data-tour="next-part"]').count()); k++) {
    const step = await box.locator('.tour-part').textContent();
    await box.locator('[data-tour="next"]').click();
    await expect(box.locator('.tour-part')).not.toHaveText(step);
  }
  await expect(async () => {   // until Part 2 shows: one more click if the first landed while it was being drawn
    if (await box.locator('[data-tour="next-part"]').count()) await box.locator('[data-tour="next-part"]').click();
    await expect(box.locator('.tour-part')).toContainText('Part 2', { timeout: 1000 });
  }).toPass({ timeout: 8000 });
  await expect(page.locator('#view-overview')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(box.locator('h3')).toHaveText('This month');   // nothing on the agenda: "Soon" is skipped
  await page.keyboard.press('Escape');
  await expect(box).toBeHidden();
  // not offered again (remembered in this browser's settings)
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('money-timeline-prefs')).tourOffered)).toBe(true);
});

test('tour: "No thanks" hides the offer; About starts the tour and the guides, like "Add my salary"', async ({ page, request }) => {
  await usePlan(page, request, ST(), ITEMS);
  await page.locator('[data-action="tour-later"]').click();
  await expect(page.locator('#tourBanner')).toHaveCount(0);
  await page.locator('#footMeta [data-action="about"]').click();
  await page.locator('.tour-card .linkbtn', { hasText: 'Add my salary' }).click();
  await expect(page.locator('#tourBox h3')).toHaveText('Go to Income');
  await page.locator('#tourBox [data-tour="next"]').click();
  await expect(page.locator('#dlg')).toBeVisible();
  await expect(page.locator('#dlg #tourBox')).toBeVisible();   // inside the open window, so it stays on top
  await page.locator('#tourBox [data-tour="next"]').click();
  await page.locator('#tourBox [data-tour="next"]').click();
  await page.locator('#tourBox [data-tour="next"]').click();   // Done
  await expect(page.locator('#tourBox')).toBeHidden();
  await expect(page.locator('#dlg')).toBeHidden();
  // tours are in the search too
  await page.keyboard.press('Control+k');
  await page.locator('#searchInput').fill('tour');
  await expect(page.locator('#searchResults')).toContainText('Tours and guides');
});

test('about: long changelog entries show 3 lines and "Show more"; the explanations can be searched', async ({ page, request }) => {
  await usePlan(page, request, ST(), ITEMS);
  await page.locator('#footMeta [data-action="about"]').click();
  const first = page.locator('#aboutCard .changelog dd').first();
  const lh = parseFloat(await first.locator('.cl-text').evaluate(e => getComputedStyle(e).lineHeight)) || 20;
  expect((await first.locator('.cl-text').boundingBox()).height).toBeLessThanOrEqual(lh * 3 + 2);
  const more = page.locator('#aboutCard .cl-more:visible').first();
  await more.click();
  await expect(more).toHaveText('Show less');
  await page.locator('#helpSearch').fill('buffer');
  const shown = page.locator('#aboutCard .help-dl dt:visible');
  expect(await shown.count()).toBeGreaterThan(0);
  expect(await shown.count()).toBeLessThan(await page.locator('#aboutCard .help-dl dt').count());
  await page.locator('#helpSearch').fill('xyzzy');
  await expect(page.locator('#helpNone')).toBeVisible();
});

test('last changes stand one under the other; the footer is centered under the page', async ({ page, request }) => {
  await usePlan(page, request, ST(), ITEMS);
  await page.locator('#tab-plan').click();
  for (const n of ['A', 'B']) {
    await page.locator('[data-action="kind"][data-kind="once"]').click();
    await page.locator('#addBtn').click();
    await page.locator('#f-name').fill('Thing ' + n);
    await page.locator('#f-amount').fill('10');
    await page.locator('#dlgSave').click();
  }
  const rows = page.locator('#recentList > li');
  await expect(rows.nth(1)).toBeVisible();
  const [a, b] = [await rows.nth(0).boundingBox(), await rows.nth(1).boundingBox()];
  expect(b.y).toBeGreaterThan(a.y + a.height - 1);
  const foot = await page.locator('footer.foot .foot-meta').boundingBox(), main = await page.locator('footer.foot').boundingBox();
  expect(Math.abs(foot.x + foot.width / 2 - (main.x + main.width / 2))).toBeLessThan(4);
});

test('tour on an empty plan: the overview part offers the demo plan, and skips what isn\u2019t there', async ({ page, request }) => {
  await usePlan(page, request, ST(), []);
  await page.locator('[data-action="tour-later"]').click();
  await page.locator('#footMeta [data-action="about"]').click();
  await page.locator('.tour-card [data-tour-id="overview"]').click();
  await expect(page.locator('#tourBox h3')).toHaveText('Your overview is still empty');
  await page.locator('#tourBox [data-tour="demo"]').click();
  await expect(page.locator('#overviewBody')).toBeVisible();
  await expect(page.locator('#tourBox h3')).toHaveText('Pick the month you look at');
  await page.keyboard.press('Escape');
});

test('tour with your own data: a part that isn\u2019t on the page (no loans) is skipped', async ({ page, request }) => {
  await usePlan(page, request, ST(), ITEMS);
  await page.locator('#tourBanner [data-action="tour"]').click();
  await page.locator('#tourBox [data-tour="next"]').click();   // starting point
  const seen = [];
  for (let k = 0; k < 40 && !(await page.locator('#tourBox [data-tour="next-part"]').count()); k++) { seen.push(await page.locator('#tourBox h3').textContent()); await page.locator('#tourBox [data-tour="next"]').click(); }
  await page.locator('#tourBox [data-tour="next-part"]').click();
  for (let k = 0; k < 40 && !(await page.locator('#tourBox [data-tour="next-part"]').count()); k++) { seen.push(await page.locator('#tourBox h3').textContent()); await page.locator('#tourBox [data-tour="next"]').click(); }
  expect(seen).not.toContain('Loans and debts');            // this plan has none
  expect(seen).not.toContain('Your overview is still empty');
  expect(seen).toContain('Calendar heatmap');
});

test('the calendar heatmap sits at the very bottom, small like an activity graph', async ({ page, request }) => {
  await usePlan(page, request, ST(), ITEMS);
  await expect(page.locator('#boardBottom > [data-w="heatmap"]')).toBeVisible();
  const cell = await page.locator('#heatCard .hm-grid .hc').first().boundingBox();
  expect(cell.width).toBeLessThanOrEqual(12);
  await page.locator('.board-foot [data-action="dash-open"]').click();
  await expect(page.locator('#dashList select[data-dash="row"][data-w="heatmap"]')).toHaveValue('bottom');
});

test('animations: By type / By day slides, another month slides in, tabs fade in a little slower', async ({ page, request }) => {
  await usePlan(page, request, ST(), ITEMS);
  await page.locator('#monthCard .mc-view label', { hasText: 'By day' }).click();
  expect(await page.locator('#monthCard .mc-days').evaluate(e => e.getAnimations().length)).toBeGreaterThan(0);
  await page.locator('#vbNext').click();
  expect(await page.locator('#snap').evaluate(e => e.getAnimations().length)).toBeGreaterThan(0);
  await page.locator('#tab-plan').click();
  expect(parseFloat(await page.locator('#view-plan').evaluate(e => getComputedStyle(e).animationDuration))).toBeGreaterThanOrEqual(0.3);
});

test('Upcoming: the dots sit on the line', async ({ page, request }) => {
  await usePlan(page, request, ST(), ITEMS.concat([{ id: 'o', kind: 'once', dir: 'in', name: 'Bonus', amount: 900, month: thisMonth() }]));
  const off = await page.locator('#events').evaluate(ol => {
    const line = getComputedStyle(ol, '::before'), lc = ol.getBoundingClientRect().left + parseFloat(line.left) + parseFloat(line.width) / 2;
    return [...ol.querySelectorAll('.ev')].map(li => { const b = getComputedStyle(li, '::before'); return Math.abs(li.getBoundingClientRect().left + parseFloat(b.left) + parseFloat(b.width) / 2 - lc); });
  });
  expect(off.length).toBeGreaterThan(0);
  off.forEach(d => expect(d).toBeLessThan(1));   // bug found: .events reset the padding, so the dots sat 20px left of the line
});

test('header: the save status is an icon with a word, details on hover and on a click; the plans are chips', async ({ page, request }) => {
  await page.setViewportSize({ width: 1920, height: 1000 });
  await usePlan(page, request, ST(), ITEMS, { scenarios: [{ id: 'sc1', name: 'New job', color: 'violet', settings: ST(), items: ITEMS }] });
  const sync = page.locator('#sync');
  await expect(sync).toHaveAttribute('data-state', 'ok');
  await expect(sync.locator('.st-ico svg')).toBeVisible();
  await expect(sync.locator('.st-text')).toHaveText('Saved');
  await expect(sync).toHaveAttribute('aria-label', /All changes are saved/);
  await sync.hover();
  await expect(page.locator('#statusTip')).toContainText('The app on this computer');
  await expect(page.locator('#statusTip')).toContainText('Encryption');
  await sync.click();
  await expect(page.locator('#statusPop [data-action="export-json"]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#statusPop')).toHaveCount(0);
  // the plans are chips under the header, the active one marked
  const row = await page.locator('#planRow').boundingBox(), head = await page.locator('header.top').boundingBox();
  expect(row.y).toBeGreaterThanOrEqual(head.y + head.height - 1);
  await expect(page.locator('#planRow .plan-chip')).toHaveText(['Main plan', 'New job']);
  await expect(page.locator('#planRow [data-plan="main"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#planRow [data-plan="sc1"]').click();
  await expect(page.locator('#planRow [data-plan="sc1"]')).toHaveAttribute('aria-pressed', 'true');
  expect((await page.locator('#searchBtn').boundingBox()).width).toBeGreaterThanOrEqual(300);
});

test('the demo banner always has "Take a tour"', async ({ page, request }) => {
  await usePlan(page, request, ST(), ITEMS.map(i => Object.assign({ example: true }, i)));
  await page.locator('[data-action="tour-later"]').click();   // the first-visit offer is gone, the demo banner keeps its button
  await page.reload();
  await expect(page.locator('#sync')).toContainText('Saved');
  await page.locator('#demoBanner [data-action="tour"]').click();
  await expect(page.locator('#tourBox .tour-part')).toContainText('Part 1');
});

test('heatmap: GitHub\u2019s greens, events marked on their first day only; the search opens centered, at most 680px wide', async ({ page, request }) => {
  await usePlan(page, request, ST(), ITEMS, { actuals: { txns: TXNS, rules: [] } });
  const bg = sel => page.locator(sel).first().evaluate(e => getComputedStyle(e).backgroundColor);
  const greens = await page.evaluate(() => ['--hm1', '--hm4'].map(v => getComputedStyle(document.documentElement).getPropertyValue(v).trim()));
  expect(greens[0]).toMatch(/^#/);
  expect(await bg('#heatCard .hm-legend .hc.l4')).not.toBe(await bg('#heatCard .hm-legend .hc.l0'));
  await page.locator('#searchBtn').click();
  const box = await page.locator('#hsearch .pal-box').boundingBox(), over = await page.locator('#hsearch').boundingBox(), vw = over.width + 2 * over.x;   // centered over the page
  expect(box.width).toBeLessThanOrEqual(681);
  expect(Math.abs(box.x + box.width / 2 - vw / 2)).toBeLessThan(3);
});

test('editing a row: a click keeps it sharp over frosted glass; a double-click opens it without a flash of the sharp page and selects no text', async ({ page, request }) => {
  await usePlan(page, request, ST(), ITEMS);
  const row = page.locator('#monthCard .mc-row', { hasText: 'Salary' });
  await row.click();
  await expect(page.locator('#editGlass')).toBeVisible();
  await expect(row).toHaveClass(/edit-focus/);
  // the Edit button sits centered under the row
  await page.waitForTimeout(300);
  const pill = await row.locator('.edit-pill').boundingBox(), box = await row.boundingBox();
  expect(pill.y).toBeGreaterThanOrEqual(box.y + box.height - 1);
  expect(Math.abs(pill.x + pill.width / 2 - (box.x + box.width / 2))).toBeLessThan(3);
  expect(pill.height).toBeLessThan(30);
  await row.dblclick();
  expect(await page.evaluate(() => String(window.getSelection()))).toBe('');   // bug found: the double-click also selected the words
  await expect(page.locator('#f-name')).toHaveValue('Salary');
  // bug found 2026-11-01: the glass faded out while the window's backdrop faded in, so the page showed sharp for a moment.
  // Now the window takes over the glass: its backdrop doesn't fade in, and the glass goes at once.
  await expect(page.locator('#dlg')).toHaveClass(/from-glass/);
  expect(await page.locator('#dlg').evaluate(d => getComputedStyle(d, '::backdrop').animationName)).toBe('none');
  expect(await page.locator('.focus-glass').count()).toBe(0);
  await page.locator('#dlgCancel').click();
  await expect(page.locator('#editGlass')).toHaveCount(0, { timeout: 2000 });
});

test('search opens in a moment over a plain dim (no blur), the sidebar stays; By day rows light up on hover', async ({ page, request }) => {
  await usePlan(page, request, ST(), ITEMS);
  await page.locator('#searchBtn').click();
  await expect(page.locator('#hsearch .pal-box')).toBeVisible();
  expect(await page.locator('#hsearch .pal-scrim').evaluate(e => getComputedStyle(e).backdropFilter)).toBe('none');
  expect(await page.locator('#hsearch .pal-box').evaluate(e => parseFloat(getComputedStyle(e).animationDuration))).toBeLessThanOrEqual(0.25);
  await expect(page.locator('#searchInput')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#hsearch')).toBeHidden({ timeout: 1000 });
  await expect(page.locator('#searchBtn')).toBeFocused();   // focus goes back where it was
  await page.locator('#monthCard .mc-view label', { hasText: 'By day' }).click();
  const r = page.locator('#monthCard .dl-row').first();
  const before = await r.evaluate(e => getComputedStyle(e).backgroundColor);
  await r.hover();
  await expect.poll(() => r.evaluate(e => getComputedStyle(e).backgroundColor)).not.toBe(before);
});

test('Customize the overview: Cancel, Esc and a click outside undo the changes; Save keeps them', async ({ page, request }) => {
  await usePlan(page, request, ST(), ITEMS);
  const open = () => page.locator('.board-foot [data-action="dash-open"]').click();
  const hideAgenda = () => page.locator('#dashList input[data-dash="show"][data-w="agenda"]').uncheck();
  const agenda = page.locator('.widget[data-w="agenda"]');
  await open(); await hideAgenda();
  await expect(agenda).toBeHidden();                       // you see it right away
  await page.locator('[data-action="dash-cancel"]').click();
  await expect(page.locator('#dashDlg')).toBeHidden();
  await expect(agenda).toBeVisible();                      // and Cancel puts it back
  await open(); await hideAgenda();
  await page.mouse.click(5, 5);                            // outside the window
  await expect(page.locator('#dashDlg')).toBeHidden();
  await expect(agenda).toBeVisible();
  await open(); await hideAgenda();
  await page.keyboard.press('Escape');
  await expect(agenda).toBeVisible();
  await open(); await hideAgenda();
  await page.locator('#dashSave').click();
  await expect(agenda).toBeHidden();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('money-timeline-prefs')).dashboard.hidden)).toContain('agenda');
});

test('windows: a soft blur behind, a soft open and close; a click outside closes one you didn\u2019t change', async ({ page, request }) => {
  await usePlan(page, request, ST(), ITEMS);
  await page.locator('[data-action="tour-later"]').click();
  const dlg = page.locator('#dlg');
  await page.locator('[data-action="add-event"]').first().click();
  await expect(dlg).toBeVisible();
  expect(await dlg.evaluate(d => getComputedStyle(d, '::backdrop').backdropFilter)).toContain('blur');
  expect(await dlg.evaluate(d => getComputedStyle(d).animationName)).toBe('dlg-in');
  // nothing changed: a click outside closes it, softly (not in its first half second: that is the rest of the click that opened it)
  await page.waitForTimeout(550);
  await page.mouse.click(5, 5);
  await expect(dlg).toHaveClass(/closing/);
  await expect(dlg).toBeHidden();
  // changed: a click outside keeps it open, so nothing is lost
  await page.locator('[data-action="add-event"]').first().click();
  await page.locator('#f-name').fill('Dentist');
  await page.mouse.click(5, 5);
  await page.waitForTimeout(400);
  await expect(dlg).toBeVisible();
  await expect(page.locator('#f-name')).toHaveValue('Dentist');
  // Esc closes softly as well
  await page.keyboard.press('Escape');
  await expect(dlg).toBeHidden();
});

test('the page behind stays still while a window or the search is open', async ({ page, request }) => {
  await usePlan(page, request, ST(), ITEMS);
  await page.locator('[data-action="tour-later"]').click();
  await page.evaluate(() => window.scrollTo(0, 200));
  const y = await page.evaluate(() => scrollY);
  await page.keyboard.press('Control+k');
  await expect(page.locator('html')).toHaveClass(/scroll-lock/);
  expect((await page.locator('#hsearch .pal-box').boundingBox()).y).toBeGreaterThanOrEqual(0);
  await page.mouse.wheel(0, 600);
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => scrollY)).toBe(y);
  await page.locator('#searchInput').fill('rent');
  await expect(page.locator('#searchResults .sr-opt[aria-selected="true"]')).toHaveCount(1);
  // the mouse moves the one highlight
  await page.locator('#searchResults .sr-opt').last().hover();
  await expect(page.locator('#searchResults .sr-opt[aria-selected="true"]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('html')).not.toHaveClass(/scroll-lock/);
  await page.locator('[data-action="add-event"]').first().click();
  await expect(page.locator('html')).toHaveClass(/scroll-lock/);
  await page.locator('#dlgCancel').click();
  await expect(page.locator('html')).not.toHaveClass(/scroll-lock/);
});

test('one click on an item shows its Edit button (no tooltip); the Edit button opens it', async ({ page, request }) => {
  await usePlan(page, request, ST(), ITEMS.concat([{ id: 'o', kind: 'once', dir: 'in', name: 'Bonus', amount: 900, month: thisMonth(), day: 28 }]));
  const row = page.locator('#monthCard .mc-row', { hasText: 'Salary' });
  expect(await row.getAttribute('title') || '').not.toMatch(/edit|click/i);
  await row.click();
  await expect(row.locator('.edit-pill')).toBeVisible();
  await row.locator('.edit-pill').click();
  await expect(page.locator('#f-name')).toHaveValue('Salary');
  await page.locator('#dlgCancel').click();
  // works in Upcoming too; a click elsewhere (on the glass) puts it away
  await page.locator('#events .ev', { hasText: 'Bonus' }).click();
  await expect(page.locator('.edit-pill')).toHaveCount(1);
  await page.mouse.click(5, 300);
  await expect(page.locator('.edit-pill')).toHaveCount(0);
});
