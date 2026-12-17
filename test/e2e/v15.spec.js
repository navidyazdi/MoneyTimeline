// 0.15: the app in Dutch.
const { test, expect } = require('./fixtures');

const pad = n => String(n).padStart(2, '0');
const thisMonth = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };
// next month: a one-time item this month is hidden in Income & costs once its day has passed (the copy test failed from the 13th, found 2026-11-15)
const nextMonth = () => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + 1); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };
const payload = (settings, items, extra) => Object.assign({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings, items, scenarios: [], actuals: { txns: [], rules: [] } }, extra || {});
async function usePlan(page, request, settings, items, extra) {
  const r = await request.put('/api/plan', { data: payload(settings, items, extra) });
  expect(r.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.locator('#sync .st-text')).not.toHaveText('Connecting…');
}
const saved = async request => (await request.get('/api/plan')).json();
const prefs = lang => ({ tourOffered: true, language: lang, featPeople: true });
const usePrefs = (page, lang) => page.addInitScript(p => { if (!localStorage.getItem('money-timeline-prefs')) localStorage.setItem('money-timeline-prefs', JSON.stringify(p)); localStorage.setItem('money-timeline-fullscreen-tip', String(Date.now() + 864e5)); }, prefs(lang));
const ST = () => ({ startMonth: thisMonth(), startDay: 1, horizon: 24, openingCurrent: 2000 });
const ITEMS = [
  { id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24 },
  { id: 'rent', kind: 'expense', name: 'My rent', amount: 1200, day: 1 },
];

test('Settings, Language: the page switches to Dutch, months too, and back to English', async ({ page, request }) => {
  await usePrefs(page, 'en');
  await usePlan(page, request, ST(), ITEMS);
  await expect(page.locator('#tab-overview')).toContainText('Overview');
  await page.locator('#settingsBtn').click();
  await page.locator('#set-lang').selectOption('nl');
  await expect(page.locator('html')).toHaveAttribute('lang', 'nl');
  await expect(page.locator('#tab-overview')).toContainText('Overzicht');
  await expect(page.locator('#tab-plan')).toContainText('Inkomsten en kosten');
  await expect(page).toHaveTitle(/^Instellingen · Money Timeline$/);
  await page.locator('#tab-overview').click();
  const monthName = new Intl.DateTimeFormat('nl-NL', { month: 'long' }).format(new Date());
  await expect(page.locator('#monthCard')).toContainText(monthName);
  await expect(page.locator('#monthCard')).toContainText('Geld in');
  // it stays Dutch after a reload
  await page.reload();
  await expect(page.locator('#tab-overview')).toContainText('Overzicht');
  // and back
  await page.locator('#settingsBtn').click();
  await page.locator('#set-lang').selectOption('en');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('#tab-overview')).toContainText('Overview');
  await expect(page.locator('#settingsBtn')).toHaveAttribute('aria-label', /Settings/);
});

test('in Dutch, your own words stay as you wrote them: quick notes and banners', async ({ page, request }) => {
  await usePrefs(page, 'nl');
  await usePlan(page, request, ST(), ITEMS);
  await page.keyboard.press('Alt+n');
  await page.locator('#noteText').fill('Save');
  await page.keyboard.press('Enter');
  await expect(page.locator('#noteList .note p')).toHaveText('Save');   // not “Opslaan”
  await page.keyboard.press('Escape');
  await page.locator('#settingsBtn').click();
  await page.locator('[data-action="banner-add"]').click();
  await page.locator('#bannerList .bn-row input[type="text"]').first().fill('Important');
  await expect(page.locator('#userBanners .banner p')).toHaveText('Important');   // not “Belangrijk”
});

test('the demo wizard in Dutch asks in Dutch and loads a plan with Dutch names', async ({ page, request }) => {
  await usePrefs(page, 'nl');
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 24 }, []);
  await page.locator('#welcomeCard [data-action="demo-wizard"]').click();
  const step = page.locator('#demoStep');
  await expect(step.locator('legend')).toHaveText('Wat doe je voor werk?');
  await step.locator('.demo-opt', { hasText: 'In loondienst' }).click();
  await expect(step.locator('legend')).toHaveText('Wie horen er bij je huishouden?');
  await step.locator('.demo-opt', { hasText: 'Alleen ik' }).click();
  await step.locator('.demo-opt', { hasText: 'Een huurhuis' }).click();
  await step.locator('.demo-opt', { hasText: 'Nee' }).click();
  await expect(step).toContainText('Wat doe je voor werk: In loondienst');
  await page.locator('#demoNext').click();
  await expect(page.locator('#toast')).toContainText('Demoplan geladen');
  await expect.poll(async () => (await saved(request)).items.some(i => i.name === 'Boodschappen'), { timeout: 10000 }).toBe(true);
  const p = await saved(request);
  expect(p.items.find(i => i.name === 'Boodschappen').category).toBe('Groceries');   // categories stay the same in every language
});

test('in Dutch, no English is left on the pages of the classic demo', async ({ page, request }) => {
  test.setTimeout(180000);
  await usePrefs(page, 'nl');
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 24 }, []);
  await page.locator('#welcomeCard [data-action="demo-wizard"]').click();
  await page.locator('#demoDlg [data-action="load-demo"]').click();
  await expect(page.locator('#demoBanner')).toBeVisible();
  for (const tab of ['#tab-overview', '#tab-months', '#tab-plan', '#tab-agenda', '#tab-actuals', '#tab-people', '#settingsBtn', '#aboutBtn']) {
    await page.locator(tab).click();
    await page.waitForTimeout(300);
    if (tab === '#tab-plan') for (const k of await page.locator('[data-action="kind"]').all()) { await k.click(); await page.waitForTimeout(150); }
  }
  // names, brands and codes are the same in every language
  const SAME = /^(Money Timeline.*|Navid.*|.*@.*|https?:.*|\/backup|Ctrl K|Esc|Enter|[A-Z]{3}|Google Drive|OneDrive|Dropbox|iCloud Drive|SFTP|FTP \/ FTPS|llama3\.1|[a-z]+ \d{4})$/;
  // and what is in the plan itself: names of people, bank transactions as the bank wrote them
  const p = await saved(request);
  const data = new Set([].concat((p.people && p.people.contacts || []).map(c => c.name), p.actuals.txns.flatMap(t => [t.name, t.desc]), p.actuals.rules.map(r => r.word), p.items.map(i => i.name)).filter(Boolean));
  const left = (await page.evaluate(() => MTI18n.missing())).filter(s => !SAME.test(s) && !data.has(s) && !/^[a-z]{2} \d{1,2}$/.test(s));
  // Dutch is low priority (Navid, 2026-11-07): English left over is reported, not a failure
  if (left.length) { test.info().annotations.push({ type: 'missing Dutch', description: left.join(' | ') }); console.log('Missing Dutch (parked):', left.join(' | ')); }
});

// 0.15.1: a double-click (or double-tap) explains a number; money in is green; Back and Forward
test('a double-click on a number shows where it comes from; money in is green; Back and Forward in the window', async ({ page, request }) => {
  await usePrefs(page, 'en');
  await usePlan(page, request, ST(), ITEMS);
  const dlg = page.locator('#askDlg');
  const cur = page.locator('#monthCard .mc-bal b').first();
  await cur.click();
  await expect(dlg).toBeHidden();   // one click does nothing
  await cur.dblclick();
  await expect(page.locator('#askTitle')).toHaveText('End-of-month current account breakdown');
  expect(await page.evaluate(() => String(window.getSelection()))).toBe('');
  const table = page.locator('#askBody .x-table');
  await expect(table.locator('tr', { hasText: 'Salary' }).locator('.x-amt .pos')).toHaveText('+€3,000');
  await expect(table.locator('tr', { hasText: 'My rent' }).locator('.x-amt .pos')).toHaveCount(0);
  // Back right after opening a step (bug found 2026-11-03: two quick clicks in the window counted as a double-click on a number)
  await table.locator('tr[data-xl]', { hasText: 'My rent' }).click();
  await expect(page.locator('#askTitle')).toHaveText('Item amount breakdown');
  await expect(page.locator('#askBody .x-when')).toContainText('My rent');
  await page.locator('#askBody [data-xback]').click();
  await expect(page.locator('#askTitle')).toHaveText('End-of-month current account breakdown');
  await page.locator('#askBody [data-xfwd]').click();
  await expect(page.locator('#askTitle')).toHaveText('Item amount breakdown');
  await expect(page.locator('#askBody .x-when')).toContainText('My rent');
  await expect(page.locator('#askBody [data-xfwd]')).toHaveCount(0);
  await page.locator('#askYes').click();
  // Month by month: a double-click on a number explains it, a double-click on the name opens the item
  await page.locator('#tab-months').click();
  await page.locator('#ledger [data-action="grp"]').first().click();
  const lrow = page.locator('#ledger tr.item', { hasText: 'Salary' });
  await lrow.locator('[data-x]').first().dblclick();
  await expect(page.locator('#askTitle')).toHaveText('Item amount breakdown');
  await expect(page.locator('#askBody .x-when')).toContainText('Salary');
  await expect(page.locator('#dlg')).toBeHidden();
  await page.locator('#askYes').click();
});

test('Back and Forward between pages: the buttons at the top and the browser’s', async ({ page, request }) => {
  await usePrefs(page, 'en');
  await usePlan(page, request, ST(), ITEMS);
  await expect(page.locator('#navBack')).toBeDisabled();
  await page.locator('#tab-plan').click();
  await page.locator('#tab-agenda').click();
  await page.locator('#navBack').click();
  await expect(page.locator('#pageTitle')).toHaveText('Income & costs');
  await page.goBack();
  await expect(page.locator('#pageTitle')).toHaveText('Overview');
  await expect(page.locator('#navBack')).toBeDisabled();
  await page.locator('#navFwd').click();
  await expect(page.locator('#pageTitle')).toHaveText('Income & costs');
  await page.goForward();
  await expect(page.locator('#pageTitle')).toHaveText('Agenda');
  await expect(page.locator('#navFwd')).toBeDisabled();
  // a new page after going back drops the steps ahead
  await page.locator('#navBack').click();
  await page.locator('#settingsBtn').click();
  await expect(page.locator('#navFwd')).toBeDisabled();
});

test('on a phone, two taps on a number show where it comes from @phone', async ({ page, request }) => {
  await usePrefs(page, 'en');
  await usePlan(page, request, ST(), ITEMS);
  const cur = page.locator('#monthCard .mc-bal b').first();
  await cur.scrollIntoViewIfNeeded();
  await cur.tap();
  await expect(page.locator('#askDlg')).toBeHidden();
  await cur.tap();
  await expect(page.locator('#askTitle')).toHaveText('End-of-month current account breakdown');
});

// 0.15.2
test('on a phone the header keeps Search and Add at full size; page Back and Forward are left out @phone', async ({ page, request }) => {
  // bug found 2026-11-04: the Back and Forward buttons of 0.15.1 squeezed Search and Add to 18px on a phone
  await usePrefs(page, 'en');
  await usePlan(page, request, ST(), ITEMS);
  await expect(page.locator('#navBack')).toBeHidden();
  for (const id of ['#searchBtn', '#meBtn']) {   // 0.27: Add is the round button, the menu button is in the header
    const b = await page.locator(id).boundingBox();
    expect(b.width).toBeGreaterThanOrEqual(34);
  }
  const vw = page.viewportSize().width;
  for (const b of await page.locator('header.top button:visible').all()) expect((await b.boundingBox()).x + (await b.boundingBox()).width).toBeLessThanOrEqual(vw);
});

test('one welcome banner with example numbers, on Overview only; No thanks keeps the example banner', async ({ page, request }) => {
  await page.addInitScript(() => { if (!localStorage.getItem('money-timeline-prefs')) localStorage.setItem('money-timeline-prefs', JSON.stringify({ language: 'en' })); });
  await usePlan(page, request, ST(), ITEMS.map(i => Object.assign({ example: true }, i)));
  const banners = page.locator('#banners .banner:visible');
  await expect(banners).toHaveCount(1);
  await expect(page.locator('#demoBanner')).toContainText('New here? These are example numbers.');
  await expect(page.locator('#tourBanner')).toHaveCount(0);
  await page.locator('#tab-months').click();
  await expect(page.locator('#demoBanner')).toBeHidden();
  await page.locator('#tab-overview').click();
  await page.locator('#demoBanner [data-action="tour-later"]').click();
  await expect(page.locator('#demoBanner')).toContainText('These are example numbers.');
  await expect(page.locator('#demoBanner')).not.toContainText('New here?');
  await expect(page.locator('#demoBanner [data-action="tour"]')).toHaveText('Take a tour');
});

test('Overview: “In minus out”, and Left over says how it follows from it', async ({ page, request }) => {
  await usePrefs(page, 'en');
  await usePlan(page, request, ST(), ITEMS);
  await expect(page.locator('#snap .io-total')).toContainText('In minus out');
  await expect(page.locator('#snap')).not.toContainText('Remaining');
  // 0.22: Left over this month, with the current account at the month end under it (the ? says how they relate)
  await expect(page.locator('#snap')).toContainText('Left over this month');
  await expect(page.locator('#snap')).toContainText('Current account at month end:');
});

test('Bank: comparing with your bank comes first, the connections still to come after it', async ({ page, request }) => {
  await usePrefs(page, 'en');
  await usePlan(page, request, ST(), ITEMS);
  await page.locator('#tab-actuals').click();
  const order = await page.locator('#view-actuals > article.card h2').allTextContents();
  expect(order[0]).toContain('Compare with your bank');
  expect(order[1]).toContain('Connections');
});

// 0.15.4
test('the breakdown: its own name, the balance after every step, money out not green, and money with no date listed apart', async ({ page, request }) => {
  // asked for 2026-11-05: a name to call each breakdown by, the balance after every step, and money without a date visible
  await usePrefs(page, 'en');
  await usePlan(page, request, ST(), ITEMS.concat([{ id: 'sofa', kind: 'once', dir: 'out', name: 'New sofa', amount: 900 }, { id: 'sol', kind: 'expense', name: 'Solar panels', amount: 134.5, day: 10 }]));
  await page.locator('#monthCard .mc-bal b').first().dblclick();
  await expect(page.locator('#askTitle')).toHaveText('End-of-month current account breakdown');
  const table = page.locator('#askBody .x-table');
  await expect(table.locator('thead')).toContainText('Balance');
  // the start 2,000, rent on the 1st takes 1,200 (800 left), solar panels on the 10th 134.50, the salary on the 24th brings 3,000
  await expect(table.locator('tr', { hasText: 'My rent' }).locator('.x-run')).toHaveText('€800');
  // cents always with two decimals (bug found 2026-11-05: €134.5)
  await expect(table.locator('tr', { hasText: 'Solar panels' }).locator('.x-amt')).toHaveText('−€134.50');
  await expect(table.locator('tr', { hasText: 'Solar panels' }).locator('.x-run')).toHaveText('€665.50');
  await expect(table.locator('tr', { hasText: 'Salary' }).locator('.x-run')).toHaveText('€3,665.50');
  await expect(table.locator('tr.x-total .x-run')).toHaveText('€3,665.50');
  // the sofa has no date: listed apart, not counted
  await expect(table.locator('.x-undated')).toContainText('No date: not counted in any month');
  await expect(table.locator('.x-undated tr', { hasText: 'New sofa' })).toContainText('−€900');
  await page.locator('#askYes').click();
  // money out: amounts as they are, not green, with a running total
  await page.locator('#snap .io-row').nth(1).locator('b').dblclick();   // In, Out, In minus out
  await expect(page.locator('#askTitle')).toHaveText('Money out breakdown');
  await expect(table.locator('thead')).toContainText('Running total');
  await expect(table.locator('.x-amt .pos')).toHaveCount(0);
  await expect(table.locator('.x-undated')).toContainText('New sofa');
  await page.locator('#askYes').click();
});

test('a click outside closes a window where you only picked an option; typed text keeps it open', async ({ page, request }) => {
  // bug found 2026-11-05: Add, Add one-time income, pick Money out, click outside: the window stayed open
  await usePrefs(page, 'en');
  await usePlan(page, request, ST(), ITEMS);
  const dlg = page.locator('#dlg');
  await page.locator('#addAnyBtn').click();
  await page.locator('.menu [data-action="add-item"][data-id="once-in"]').click();
  await expect(dlg).toBeVisible();
  await dlg.locator('.seg label', { hasText: 'Money out' }).click();
  await expect(dlg.locator('input[name="dir"][value="out"]')).toBeChecked();
  await page.waitForTimeout(550);
  await page.mouse.click(5, 5);
  await expect(dlg).toBeHidden();
  // typed: stays open, so nothing is lost
  await page.locator('#addAnyBtn').click();
  await page.locator('.menu [data-action="add-item"][data-id="once-in"]').click();
  await page.locator('#f-name').fill('Bonus');
  await page.waitForTimeout(550);
  await page.mouse.click(5, 5);
  await page.waitForTimeout(400);
  await expect(dlg).toBeVisible();
  await page.keyboard.press('Escape');
});

test('downloads are named with the app version and the date and time, day first', async ({ page, request }) => {
  // asked for 2026-11-05: not the same name every time
  await usePrefs(page, 'en');
  await usePlan(page, request, ST(), ITEMS);
  await page.locator('#tab-plan').click();
  const name = /-v0\.\d+\.\d+-\d{2}-(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-\d{4}-\d{4}\./;
  const [page1] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="download-page"]').click()]);
  expect(page1.suggestedFilename()).toMatch(new RegExp('^money-timeline' + name.source + 'html$'));
  const [backup] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="export-json"]', { hasText: 'Download backup (.json)' }).click()]);
  expect(backup.suggestedFilename()).toMatch(new RegExp('^money-timeline-backup' + name.source + 'json$'));
  const today = await page.evaluate(() => { const d = new Date(); return `-${String(d.getDate()).padStart(2, '0')}-${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]}-${d.getFullYear()}-`; });   // the page's own clock
  expect(backup.suggestedFilename()).toContain(today);
});

test('Copy an item: a new window with the same data, unchanged fields marked until you change them', async ({ page, request }) => {
  // asked for 2026-11-05: copy one-time items, regular costs, loans, debts and goals; see what you left the same
  await usePrefs(page, 'en');
  await usePlan(page, request, ST(), ITEMS.concat([
    { id: 'sofa', kind: 'once', dir: 'out', name: 'New sofa', amount: 900, month: nextMonth(), day: 12, category: 'Furniture & home' },
    { id: 'sam', kind: 'debt', name: 'Sam', amount: 300, plan: 'later' },
  ]));
  await page.locator('#tab-plan').click();
  await page.locator('[data-action="kind"][data-kind="once"]').click();
  await page.locator('#itemsTable tr', { hasText: 'New sofa' }).locator('[data-action="copy"]').click();
  const dlg = page.locator('#dlg');
  await expect(page.locator('#dlgTitle')).toHaveText('Copy of “New sofa”');
  await expect(page.locator('#f-name')).toHaveValue('New sofa');
  // nothing changed yet (bug found 2026-11-05: the date's typing box, added after the window opened, counted as a change)
  await page.waitForTimeout(300);
  await expect(dlg.locator('.field.changed')).toHaveCount(0);
  const amountField = dlg.locator('.field', { has: page.locator('#f-amount') });
  await expect(amountField).toHaveClass(/same/);
  await expect(amountField.locator('.copy-tag.same-t')).toBeVisible();
  await page.locator('#f-amount').fill('450');
  await expect(amountField).toHaveClass(/changed/);
  await expect(amountField.locator('.copy-tag.chg-t')).toBeVisible();
  await expect(dlg.locator('.field', { has: page.locator('#f-name') })).toHaveClass(/same/);   // the rest stays marked
  await page.locator('#dlgSave').click();
  await expect(dlg).toBeHidden();
  // a new item next to the old one, same data apart from the amount
  await expect(page.locator('#itemsTable tr', { hasText: 'New sofa' })).toHaveCount(2);
  await expect.poll(async () => (await saved(request)).items.filter(i => i.name === 'New sofa').map(i => i.amount).sort()).toEqual([450, 900]);
  const p = await saved(request);
  const copy = p.items.find(i => i.name === 'New sofa' && i.amount === 450);
  expect(copy.id).not.toBe('sofa');
  expect(copy).toMatchObject({ kind: 'once', dir: 'out', month: nextMonth(), day: 12, category: 'Furniture & home' });
  // the other lists have Copy too
  for (const kind of ['expense', 'loan', 'debt', 'goal', 'income', 'saving']) {
    await page.locator(`[data-action="kind"][data-kind="${kind}"]`).click();
    const rows = page.locator('#itemsTable tbody tr:not(.empty-row)');
    if (await rows.count()) await expect(rows.first().locator('[data-action="copy"]')).toBeVisible();
  }
});
