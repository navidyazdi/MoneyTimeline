// Month in review: once a month is over, Overview shows "<Month> in review"; the full review opens in a window.
const { test, expect } = require('./fixtures');

const payload = (settings, items, extra) => Object.assign({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings, items, scenarios: [], actuals: { txns: [], rules: [] } }, extra || {});
async function usePlan(page, request, settings, items, extra) {
  const r = await request.put('/api/plan', { data: payload(settings, items, extra) });
  expect(r.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.locator('#sync .st-text')).not.toHaveText('Connecting…');
}
const usePrefs = (page, lang) => page.addInitScript(p => { if (!localStorage.getItem('money-timeline-prefs')) localStorage.setItem('money-timeline-prefs', JSON.stringify(p)); localStorage.setItem('money-timeline-fullscreen-tip', String(Date.now() + 864e5)); }, { tourOffered: true, language: lang, checkinReminder: false });
// the page's clock: a fixed day, so "the month that ended" is always the same one
const at = (page, iso) => page.clock.setFixedTime(new Date(iso + 'T10:00:00'));
// English the Dutch page couldn't translate, in the review's parts of the page (names you typed are left as they are)
const leftovers = page => page.evaluate(() => {
  const miss = new Set(MTI18n.missing()), out = [];
  ['#reviewCard', '#reviewDlg', '#snapHead .snap-review', '#monthsReviewBtn'].forEach(sel => {
    const el = document.querySelector(sel);
    if (!el) return;
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const t = n.nodeValue.replace(/\s+/g, ' ').trim();
      if (t && miss.has(t) && !n.parentElement.closest('[translate="no"]')) out.push(t);
    }
  });
  return out;
});
const ST = { startMonth: '2026-09', startDay: 1, horizon: 24, openingCurrent: 2000 };
const ITEMS = [
  { id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24 },
  { id: 'rent', kind: 'expense', name: 'Rent', amount: 1200, day: 1, category: 'Housing' },
  { id: 'gro', kind: 'expense', name: 'Food shopping', amount: 400, category: 'Groceries' },
  { id: 'fun', kind: 'expense', name: 'Eating out', amount: 150, category: 'Going out' },
  { id: 'sofa', kind: 'once', dir: 'out', name: 'New sofa', amount: 900, month: '2026-12', day: 12, category: 'Furniture & home' },
];
const TXNS = [
  { id: 'n1', date: '2026-11-01', amount: -1200, name: 'Landlord BV', cat: '' },
  { id: 'n2', date: '2026-11-06', amount: -310, name: 'Albert Heijn', cat: '' },
  { id: 'n3', date: '2026-11-20', amount: -290, name: 'Albert Heijn', cat: '' },
  { id: 'n4', date: '2026-11-14', amount: -40, name: 'Pizza place', cat: '' },
  { id: 'n5', date: '2026-11-24', amount: 3000, name: 'Employer', cat: '' },
];
const RULES = [{ field: 'name', word: 'albert', cat: 'Groceries' }, { field: 'name', word: 'landlord', cat: 'Housing' }, { field: 'name', word: 'pizza', cat: 'Going out' }];

test('Month in review: the card shows once a month is over, opens the review, and steps to other months', async ({ page, request }) => {
  await usePrefs(page, 'en');
  // the last day of November: October is the month that ended
  await at(page, '2026-11-30');
  await usePlan(page, request, ST, ITEMS, { actuals: { txns: TXNS, rules: RULES } });
  const card = page.locator('#reviewCard');
  await expect(card).toBeVisible();
  await expect(card.locator('h2')).toHaveText('October in review');
  await expect(card).toContainText('Your plan only.');
  // a day later November is over
  await at(page, '2026-12-01');
  await page.reload();
  await expect(card.locator('h2')).toHaveText('November in review');
  await expect(card).toContainText('More spending than planned.');
  await expect(card).toContainText('You spent €90 more than your plan.');
  await card.getByRole('button', { name: 'See the review' }).click();
  const dlg = page.locator('#reviewDlg');
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('#rvTitle')).toHaveText('November 2026 in review');
  await expect(dlg.locator('#rvSub')).toHaveText('Your plan and 5 bank transactions');
  // the categories with their icons, and over and under the plan
  await expect(dlg.locator('.rv-cat').first()).toContainText('🏠Housing');
  await expect(dlg.locator('.rv-two')).toContainText('More than planned');
  await expect(dlg.locator('.rv-two')).toContainText('🛒Groceries');
  await expect(dlg.locator('.rv-two')).toContainText('€600 of €400 planned');
  await expect(dlg.locator('.rv-two')).toContainText('Less than planned');
  // what's next: the sofa in December
  await expect(dlg.locator('.rv-next')).toContainText('What’s next: December 2026');
  await expect(dlg.locator('.rv-next')).toContainText('New sofa');
  // the month before has no bank transactions: a review of the plan only, and it says so
  await dlg.getByRole('button', { name: 'The month before' }).click();
  await expect(dlg.locator('#rvTitle')).toHaveText('October 2026 in review');
  await expect(dlg.locator('.rv-verdict')).toContainText('Your plan only.');
  await expect(dlg).toContainText('No bank transactions for this month.');
  await dlg.getByRole('button', { name: 'The month before' }).click();
  await expect(dlg.locator('#rvTitle')).toHaveText('September 2026 in review');
  await expect(dlg.getByRole('button', { name: 'The month before' })).toBeDisabled();   // the plan starts in September
  await expect(dlg.getByRole('button', { name: 'The month after' })).toBeEnabled();
  await dlg.getByRole('button', { name: 'Close' }).click();
  await expect(dlg).toBeHidden();
  // a past month on Overview has a button to its review
  await page.locator('#vbPrev').click();
  await page.locator('#snapHead [data-action="review-open"]').click();
  await expect(dlg.locator('#rvTitle')).toHaveText('November 2026 in review');
  await dlg.getByRole('button', { name: 'Close' }).click();
  // this month hasn't ended: no button
  await page.locator('#vbNext').click();
  await expect(page.locator('#snapHead [data-action="review-open"]')).toHaveCount(0);
});

test('Month in review: dismissing the card is remembered for that month; the review stays in Month by month and search', async ({ page, request }) => {
  await usePrefs(page, 'en');
  await at(page, '2026-12-05');
  await usePlan(page, request, ST, ITEMS, { actuals: { txns: TXNS, rules: RULES } });
  const card = page.locator('#reviewCard');
  await expect(card.locator('h2')).toHaveText('November in review');
  await card.getByRole('button', { name: 'Dismiss' }).click();
  await expect(card).toBeHidden();
  await page.reload();
  await expect(page.locator('#overviewBody')).toBeVisible();
  await expect(card).toBeHidden();
  // in January, December is a new month to look back at
  await at(page, '2027-01-02');
  await page.reload();
  await expect(card.locator('h2')).toHaveText('December in review');
  // Month by month opens the last month that ended
  await page.locator('#tab-months').click();
  await page.locator('#monthsReviewBtn').click();
  await expect(page.locator('#rvTitle')).toHaveText('December 2026 in review');
  await page.locator('#reviewDlg').getByRole('button', { name: 'Close' }).click();
  // and search finds every month
  await page.keyboard.press('Control+k');
  await page.locator('#searchInput').fill('november in review');
  await expect(page.locator('#searchResults .sr-opt').first()).toContainText('November 2026 in review');
  await page.locator('#searchInput').press('Enter');
  await expect(page.locator('#rvTitle')).toHaveText('November 2026 in review');
});

test('Month in review: no card while a plan is new, or with example numbers', async ({ page, request }) => {
  await usePrefs(page, 'en');
  await at(page, '2026-12-05');
  await usePlan(page, request, Object.assign({}, ST, { startMonth: '2026-12' }), ITEMS);
  await expect(page.locator('#overviewBody')).toBeVisible();
  await expect(page.locator('#reviewCard')).toBeHidden();
  await expect(page.locator('#snapHead')).toBeVisible();
  await usePlan(page, request, ST, ITEMS.map(it => Object.assign({ example: true }, it)));
  await expect(page.locator('#overviewBody')).toBeVisible();
  await expect(page.locator('#reviewCard')).toBeHidden();
});

test('Month in review in Dutch: no English left on the card or in the review', async ({ page, request }) => {
  await usePrefs(page, 'nl');
  await at(page, '2026-12-05');
  await usePlan(page, request, ST, ITEMS.concat([{ id: 'car', kind: 'expense', name: 'Car tax', amount: 240, every: '3', start: '2026-09', category: 'Car & transport' }]), { actuals: { txns: TXNS.concat([{ id: 'n6', date: '2026-11-27', amount: -35, name: 'Some shop', cat: '' }]), rules: RULES } });
  const card = page.locator('#reviewCard');
  await expect(card.locator('h2')).toHaveText('Terugblik op november');
  const before = new Set(await page.evaluate(() => MTI18n.missing()));
  await expect(card).toContainText('Meer uitgegeven dan gepland.');
  await card.locator('[data-action="review-open"]').click();
  const dlg = page.locator('#reviewDlg');
  await expect(dlg.locator('#rvTitle')).toHaveText('Terugblik op november 2026');
  await expect(dlg).toContainText('Waar je geld heen ging');
  await expect(dlg).toContainText('1 transactie heeft nog geen categorie.');
  await expect(dlg).toContainText('Rekeningen die niet elke maand komen');
  expect(await leftovers(page)).toEqual([]);
  await dlg.locator('[data-action="review-step"][data-d="-1"]').click();
  await expect(dlg.locator('#rvTitle')).toHaveText('Terugblik op oktober 2026');
  await expect(dlg).toContainText('Alleen je plan.');
  expect(await leftovers(page)).toEqual([]);
  await dlg.locator('[data-action="review-step"][data-d="-1"]').click();
  await expect(dlg.locator('#rvTitle')).toHaveText('Terugblik op september 2026');
  await dlg.locator('[data-action="review-close"]').click();
  await page.locator('#vbPrev').click();
  await expect(page.locator('#snapHead [data-action="review-open"]')).toHaveText('Terugblik op deze maand');
  await page.locator('#tab-months').click();
  await expect(page.locator('#monthsReviewBtn')).toHaveText('Maandoverzicht');
  expect(await leftovers(page)).toEqual([]);
  expect((await page.evaluate(() => MTI18n.missing())).filter(s => !before.has(s))).toEqual([]);
});

test('Month in review on a phone, in Persian: right to left, opens as a sheet @phone', async ({ page, request }) => {
  await usePrefs(page, 'fa');
  await at(page, '2026-12-05');
  await usePlan(page, request, ST, ITEMS, { actuals: { txns: TXNS, rules: RULES } });
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  const card = page.locator('#reviewCard');
  await expect(card.locator('h2')).toHaveText('مروری بر ' + new Intl.DateTimeFormat('fa-IR-u-ca-gregory', { month: 'long' }).format(new Date(2026, 10, 15)));
  // the dismiss button sits at the start of the reading direction's end: the left in Persian
  const x = await card.locator('.rv-x').boundingBox(), box = await card.boundingBox();
  expect(x.x).toBeLessThan(box.x + box.width / 2);
  await card.locator('[data-action="review-open"]').click();
  const dlg = page.locator('#reviewDlg');
  await expect(dlg).toBeVisible();
  await expect(dlg).toContainText('پول شما کجا رفت');
  // a sheet from the bottom, the full width of the screen
  const d = await dlg.boundingBox(), vw = page.viewportSize().width;
  expect(Math.round(d.width)).toBeGreaterThanOrEqual(vw - 1);
  expect(Math.round(d.y + d.height)).toBeGreaterThanOrEqual(page.viewportSize().height - 2);
  await dlg.locator('[data-action="review-close"]').click();
  await expect(dlg).toBeHidden();
  // Month by month on a phone: a month that ended has its review under the totals
  await page.goto('/#months');
  await page.locator('#monthList .ml-mo').nth(2).click();
  await page.locator('#monthList .ml-review').click();
  await expect(dlg.locator('#rvTitle')).toHaveText('مروری بر ' + new Intl.DateTimeFormat('fa-IR-u-ca-gregory-nu-latn', { month: 'long', year: 'numeric' }).format(new Date(2026, 10, 15)));
  await dlg.locator('[data-action="review-close"]').click();
  // this month hasn't ended
  await page.locator('#monthList .ml-mo').nth(3).click();
  await expect(page.locator('#monthList .ml-review')).toHaveCount(0);
});
