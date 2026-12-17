// 0.38: bank transactions. New imports wait in To review (a number on Bank), a note, tags and a split in the
// transaction window, your own account, spending per category with the parts of a split, a list per tag, merchants
// with a rule in one go, and a plan from before loads as it was.
const { test, expect } = require('./fixtures');

const pad = n => String(n).padStart(2, '0');
const now = new Date();
const thisMonth = () => now.getFullYear() + '-' + pad(now.getMonth() + 1);
const day = d => thisMonth() + '-' + pad(d);
const payload = (settings, items, extra) => Object.assign({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings, items, scenarios: [], actuals: { txns: [], rules: [] } }, extra || {});
async function usePlan(page, request, settings, items, extra) {
  const r = await request.put('/api/plan', { data: payload(settings, items, extra) });
  expect(r.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.locator('#sync .st-text')).not.toHaveText('Connecting…');
}
const usePrefs = (page, lang) => page.addInitScript(p => { if (!localStorage.getItem('money-timeline-prefs')) localStorage.setItem('money-timeline-prefs', JSON.stringify(p)); localStorage.setItem('money-timeline-fullscreen-tip', String(Date.now() + 864e5)); }, { tourOffered: true, checkinReminder: false, language: lang || 'en' });
const saved = async request => (await request.get('/api/plan')).json();
const txOf = async (request, id) => ((await saved(request)).actuals.txns || []).find(t => t.id === id) || {};
const ST = () => ({ startMonth: thisMonth(), startDay: 1, horizon: 12, openingCurrent: 2000, openingSavings: 3000 });
const ITEMS = [
  { id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24 },
  { id: 'gro', kind: 'expense', name: 'Groceries', amount: 300, category: 'Groceries' },
];
const ACCOUNTS = [{ id: 'a1', name: 'Personal', type: 'current', opening: 1000 }, { id: 'a2', name: 'Joint', type: 'current', opening: 1000 }, { id: 's1', name: 'Savings', type: 'savings', opening: 3000 }];
const SHOP = () => ({ id: 's1', date: day(2), amount: -75, name: 'Albert Heijn 1234', desc: 'Betaalautomaat', cat: 'Groceries' });
const KLM = () => ({ id: 'k1', date: day(3), amount: -230, name: 'KLM', desc: 'Flight Rome', cat: 'Travel', manual: true, tags: ['vacation'] });
// a category from the searchable list that opens under a category button
async function pickCategory(page, trigger, name) {
  await trigger.click();
  await page.locator('.cbx-pop .cbx-q').fill(name);
  await page.locator('.cbx-pop .cbx-q').press('Enter');
}

test.beforeEach(async ({ page }) => { await usePrefs(page); });

test('import: new transactions wait in To review with a number on Bank; a category or Reviewed takes them out', async ({ page, request }) => {
  const old = { id: 'old1', date: day(1), amount: -5, name: 'Old cafe', desc: '', cat: '' };
  await usePlan(page, request, ST(), ITEMS, { actuals: { txns: [old], rules: [{ word: 'bakery', cat: 'Groceries', tag: 'treats' }] } });
  await page.locator('#tab-actuals').click();
  // what was there before counts as reviewed: no list, no number
  await expect(page.locator('#txReview')).toHaveCount(0);
  await expect(page.locator('#tab-actuals .tab-badge')).toHaveCount(0);
  const d = pad(now.getDate()) + '-' + pad(now.getMonth() + 1) + '-' + now.getFullYear();
  await page.locator('#csvFile').setInputFiles({ name: 'bank.csv', mimeType: 'text/csv', buffer: Buffer.from(`Date;Amount;Name;Description\n${d};-23,50;Bakery Bram;Bread\n${d};-12,00;Cinema City;Tickets\n${d};-4,10;Bakery Bram;Croissant\n`) });
  await page.locator('[data-action="csv-import"]').click();
  const rows = page.locator('#txReview .txr-row');
  await expect(rows).toHaveCount(3);
  await expect(page.locator('#tab-actuals .tab-badge')).toContainText('3');
  await expect(page.locator('#txReview')).not.toContainText('Old cafe');
  // the rule's category and tag; it still waits for you
  await expect.poll(async () => (await saved(request)).actuals.txns.filter(t => t.name === 'Bakery Bram').map(t => [t.cat, t.reviewed, (t.tags || []).join()])).toEqual([['Groceries', false, 'treats'], ['Groceries', false, 'treats']]);
  // without a category first: the cinema, sorted with Other…
  const cinema = rows.first();
  await expect(cinema).toContainText('Cinema City');
  await pickCategory(page, cinema.locator('[data-cbx="review"]'), 'Going out');
  await expect(rows).toHaveCount(2);
  await expect.poll(async () => { const t = (await saved(request)).actuals.txns.find(x => x.name === 'Cinema City'); return [t.cat, t.manual, t.reviewed]; }).toEqual(['Going out', true, true]);
  // a bakery: its rule's guess is the chosen one; Reviewed keeps it
  const first = rows.first();
  await expect(first.locator('.txr-cat.on')).toContainText('Groceries');
  await first.locator('[data-action="txr-done"]').click();
  await expect(rows).toHaveCount(1);
  await expect(page.locator('#tab-actuals .tab-badge')).toContainText('1');
  // the last one with a quick category button (Going out is a recent one now)
  await rows.first().locator('.txr-cat', { hasText: 'Going out' }).click();
  await expect(page.locator('#txReview')).toHaveCount(0);
  await expect(page.locator('#tab-actuals .tab-badge')).toHaveCount(0);
  await expect.poll(async () => (await saved(request)).actuals.txns.filter(t => t.reviewed === false).length).toBe(0);
  const all = (await saved(request)).actuals.txns;
  expect(all.find(t => t.id === 'old1')).toEqual(old);   // untouched
});

test('Mark all reviewed empties the list at once', async ({ page, request }) => {
  const txns = [1, 2, 3, 4, 5, 6, 7, 8].map(k => ({ id: 'n' + k, date: day(k), amount: -k, name: 'Shop ' + 'abcdefgh'[k - 1], desc: '', cat: k % 2 ? 'Groceries' : '', reviewed: false }));
  await usePlan(page, request, ST(), ITEMS, { actuals: { txns, rules: [] } });
  await page.locator('#tab-actuals').click();
  await expect(page.locator('#txReview .txr-row')).toHaveCount(6);
  await page.locator('[data-action="txr-more"]').click();
  await expect(page.locator('#txReview .txr-row')).toHaveCount(8);
  await page.locator('[data-action="txr-all"]').click();
  await expect(page.locator('#toast')).toContainText('Marked 8 transactions as reviewed.');
  await expect(page.locator('#txReview')).toHaveCount(0);
  await expect.poll(async () => (await saved(request)).actuals.txns.every(t => t.reviewed === true)).toBe(true);
});

test('the transaction window: tags, a note, a split over categories and your own account', async ({ page, request }) => {
  const more = [1, 2, 3].map(k => ({ id: 'e' + k, date: day(1), amount: -k, name: 'Kiosk ' + k, desc: '', cat: 'Other' }));
  await usePlan(page, request, Object.assign(ST(), { accounts: ACCOUNTS }), ITEMS, { actuals: { txns: [SHOP(), KLM()].concat(more), rules: [] } });
  await page.locator('#tab-actuals').click();
  await page.locator('.tl-tx[data-id="s1"]').click();
  await expect(page.locator('#txDlg')).toBeVisible();
  // tags: typed with Enter, and one used before
  await page.locator('#txTagIn').fill('Weekly');
  await page.locator('#txTagIn').press('Enter');
  await page.locator('#txTagSugg [data-tag="vacation"]').click();
  await expect(page.locator('#txTagBox .tg-chip')).toHaveText(['weekly×', 'vacation×']);
  await page.locator('#txNote').fill('Light bulbs too');
  // split: 15 of it for the home; the rest stays in Groceries
  await page.locator('[data-action="txd-split-add"]').click();
  await page.locator('#txSplit .sp-amt').fill('15');
  await pickCategory(page, page.locator('#txSplit [data-cbx="split"]'), 'Furniture & home');
  await expect(page.locator('#txSplitRest')).toHaveText('€60 stays in Groceries');
  // your own account
  await expect(page.locator('#txAcct option')).toHaveText(['Personal', 'Joint', 'Savings']);
  await page.locator('#txAcct').selectOption({ label: 'Joint' });
  await page.locator('#txForm button[type="submit"]').click();
  await expect(page.locator('#txDlg')).toBeHidden();
  await expect.poll(async () => { const t = await txOf(request, 's1'); return [t.tags, t.note, t.splits, t.acct]; }).toEqual([['weekly', 'vacation'], 'Light bulbs too', [{ amount: -15, cat: 'Furniture & home' }], 'a2']);
  // spending per category counts the parts
  const cat = name => page.locator('#actualsBody table.items tbody tr', { hasText: name }).first();
  await expect(cat('Furniture & home')).toContainText('€15');
  await expect(cat('Groceries')).toContainText('€60');
  // shown under the name, and found by the list's search
  const row = page.locator('.tl-tx[data-id="s1"]');
  await expect(row.locator('.tx-note')).toHaveText('Light bulbs too');
  await expect(row.locator('.tx-split-line')).toContainText('Furniture & home €15');
  await page.locator('.lsearch[data-ls="bank-txns"] input').fill('bulbs');
  await expect(page.locator('.tl-tx:not([hidden])')).toHaveCount(1);
  await page.locator('.lsearch[data-ls="bank-txns"] input').fill('');
  // only the Joint account: the shop is there now
  await page.locator('#actAcct').selectOption({ label: 'Joint' });
  await expect(page.locator('.tl-tx')).toHaveCount(1);
  await page.locator('#actAcct').selectOption({ label: 'All accounts' });
  await expect(page.locator('.tl-tx')).toHaveCount(5);
  // parts more than the amount: not saved
  await page.locator('.tl-tx[data-id="s1"]').click();
  await page.locator('#txSplit .sp-amt').fill('100');
  await expect(page.locator('#txSplitRest')).toHaveClass(/warn/);
  await page.locator('#txForm button[type="submit"]').click();
  await expect(page.locator('#toast')).toContainText('The parts add up to more than the amount.');
  await expect(page.locator('#txDlg')).toBeVisible();
  // removing the part takes the split away
  await page.locator('#txSplit [data-action="txd-split-del"]').click();
  await page.locator('#txForm button[type="submit"]').click();
  await expect.poll(async () => 'splits' in await txOf(request, 's1')).toBe(false);
});

test('tags: a list per tag with what it cost, and the transactions of one tag', async ({ page, request }) => {
  const shop = Object.assign(SHOP(), { tags: ['vacation', 'weekly'], splits: [{ amount: -15, cat: 'Furniture & home' }] });
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 10), prevDay = prev.getFullYear() + '-' + pad(prev.getMonth() + 1) + '-10';
  const hotel = { id: 'h1', date: prevDay, amount: -60, name: 'Hotel Roma', desc: '', cat: 'Travel', tags: ['vacation'] };
  await usePlan(page, request, ST(), ITEMS, { actuals: { txns: [shop, KLM(), hotel], rules: [] } });
  await page.locator('#tab-actuals').click();
  await page.locator('input[name="txPane"][value="tags"]').check({ force: true });
  const rows = page.locator('#actualsBody table.tg-table tbody tr');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('vacation');
  await expect(rows.nth(0)).toContainText('3');
  await expect(rows.nth(0)).toContainText('€365');
  await expect(rows.nth(1)).toContainText('weekly');
  // a tag shows its transactions of every month
  await rows.nth(0).click();
  await expect(page.locator('input[name="txPane"][value="list"]')).toBeChecked();
  await expect(page.locator('#txTag')).toHaveValue('vacation');
  await expect(page.locator('.tg-filter')).toContainText('3 transactions, €365 spent');
  await expect(page.locator('.tl-tx')).toHaveCount(3);
  await page.locator('[data-action="tag-clear"]').click();
  await expect(page.locator('.tl-tx')).toHaveCount(2);   // this month again
});

test('merchants: one row per name with times, total and average; a rule from it goes first and sorts them', async ({ page, request }) => {
  const txns = [
    { id: 'm1', date: day(2), amount: -38, name: 'Albert Heijn 1234', desc: '', cat: 'Other' },
    { id: 'm2', date: day(5), amount: -42.5, name: 'ALBERT HEIJN 5678', desc: '', cat: 'Other' },
    { id: 'm3', date: day(8), amount: 2900, name: 'Werkgever BV', desc: 'Salary', cat: 'Income' },
  ].concat(['Kiosk', 'Bakery', 'Garage'].map((n, k) => ({ id: 'x' + k, date: day(1), amount: -1 - k, name: n, desc: '', cat: 'Other' })));
  await usePlan(page, request, ST(), ITEMS, { actuals: { txns, rules: [{ word: 'heijn', cat: 'Other' }] } });
  await page.locator('#tab-actuals').click();
  await page.locator('input[name="txPane"][value="merchants"]').check({ force: true });
  const rows = page.locator('#actualsBody tr.pay-row');
  await expect(rows).toHaveCount(5);
  await expect(rows.nth(0)).toContainText('Albert Heijn');
  await expect(rows.nth(0).locator('td').nth(2)).toHaveText('2');
  await expect(rows.nth(0).locator('td').nth(3)).toHaveText('−€80.50');
  await expect(rows.nth(0).locator('td').nth(4)).toHaveText('−€40.25');
  // the list's search finds a name (found while building it: the search looked for rows that weren't there)
  const more = page.locator('.lsearch[data-ls="bank-merch"] input');
  await more.fill('werk');
  await expect(page.locator('#actualsBody tr.pay-row:not([hidden])')).toHaveCount(1);
  await more.fill('');
  await rows.nth(0).click();
  await expect(page.locator('.pay-txns li')).toHaveCount(2);
  await expect(page.locator('#payWord')).toHaveValue('albert heijn');
  await pickCategory(page, page.locator('#payCat'), 'Groceries');
  await page.locator('[data-action="merch-rule"]').click();
  await expect(page.locator('#toast')).toContainText('Rule added');
  await expect.poll(async () => (await saved(request)).actuals.rules[0]).toEqual({ word: 'albert heijn', field: 'name', cat: 'Groceries' });
  expect((await saved(request)).actuals.txns.filter(t => t.id === 'm1' || t.id === 'm2').map(t => t.cat)).toEqual(['Groceries', 'Groceries']);
});

test('a plan from before notes, tags and splits loads as it was, and a rule from it keeps its tag', async ({ page, request }) => {
  const txns = [SHOP(), { id: 'x2', date: day(4), amount: -9, name: 'Cafe', desc: '', cat: 'Going out', manual: true, origAmount: -12 }];
  await usePlan(page, request, ST(), ITEMS, { actuals: { txns, rules: [{ word: 'cafe', cat: 'Going out' }] } });
  await page.locator('#tab-actuals').click();
  await expect(page.locator('#actualsBody .tl-tx')).toHaveCount(2);
  await expect(page.locator('#txReview')).toHaveCount(0);
  // a change somewhere else saves the plan: the transactions stay exactly the same
  await page.locator('#rulesBox summary').click();
  await page.locator('#ruleWord').fill('heijn');
  await pickCategory(page, page.locator('#ruleCat'), 'Groceries');
  await page.locator('#ruleTag').fill('Supermarket');
  await page.locator('[data-action="rule-add"]').click();
  await expect.poll(async () => (await saved(request)).actuals.rules.length).toBe(2);
  const s = await saved(request);
  expect(s.actuals.rules[1]).toEqual({ word: 'heijn', field: 'any', cat: 'Groceries', tag: 'supermarket' });
  expect(s.actuals.txns[1]).toEqual(txns[1]);
  expect(s.actuals.txns[0]).toEqual(Object.assign(SHOP(), { tags: ['supermarket'] }));   // the new rule's tag
  await expect(page.locator('#rulesBox .sort-chip .tx-tag')).toHaveText('supermarket');
});

test('in Dutch nothing is left in English on Bank, To review, merchants, tags and the transaction window', async ({ page, request }) => {
  await page.addInitScript(() => { const p = JSON.parse(localStorage.getItem('money-timeline-prefs') || '{}'); p.language = 'nl'; localStorage.setItem('money-timeline-prefs', JSON.stringify(p)); });
  const shop = Object.assign(SHOP(), { tags: ['weekly'], note: 'Lampen', splits: [{ amount: -15, cat: 'Furniture & home' }] });
  const review = { id: 'r1', date: day(6), amount: -12, name: 'Cinema City', desc: '', cat: '', reviewed: false };
  const txns = [shop, KLM(), review].concat([1, 2, 3, 4, 5, 6].map(k => ({ id: 'q' + k, date: day(k + 6), amount: -k, name: 'Shop ' + k, desc: '', cat: 'Groceries', reviewed: false })));
  await usePlan(page, request, Object.assign(ST(), { accounts: ACCOUNTS }), ITEMS, { actuals: { txns, rules: [{ word: 'klm', cat: 'Travel', tag: 'vacation' }] } });
  await page.evaluate(() => MTI18n.clearMissing());
  await page.locator('#tab-actuals').click();
  await expect(page.locator('#txReview .txr-row')).toHaveCount(6);
  await expect(page.locator('#txReview h3')).toContainText('Te bekijken');
  await page.locator('#rulesBox summary').click();
  await page.locator('.tl-tx[data-id="s1"]').click();
  await expect(page.locator('#txSplitRest')).toBeVisible();
  await page.locator('#txForm [data-action="txd-split-add"]').click();
  await page.locator('#txCancel').click();
  await page.locator('.tl-tx[data-id="k1"]').click();
  await page.locator('#txCancel').click();
  await page.locator('input[name="txPane"][value="merchants"]').check({ force: true });
  await page.locator('#actualsBody tr.pay-row').first().click();
  await expect(page.locator('#payWord')).toBeVisible();
  await page.locator('input[name="txPane"][value="tags"]').check({ force: true });
  await page.locator('#actualsBody table.tg-table tbody tr').first().click();
  await expect(page.locator('.tg-filter')).toBeVisible();
  await page.locator('[data-action="txr-more"]').click();
  await page.locator('#txReview [data-action="txr-done"]').first().click();
  await expect(page.locator('#txReview .txr-row')).toHaveCount(6);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => MTI18n.missing())).toEqual([]);
});

test('on a phone: To review and the transaction window fit the screen, and More shows there is something to review @phone', async ({ page, request }) => {
  const txns = [Object.assign(SHOP(), { reviewed: false, tags: ['weekly'], note: 'A rather long note about what was in this shopping bag', splits: [{ amount: -15, cat: 'Furniture & home' }] }), Object.assign(KLM(), { reviewed: false })];
  await usePlan(page, request, ST(), ITEMS, { actuals: { txns, rules: [] } });
  await expect(page.locator('#tabMore')).toHaveClass(/has-review/);
  await page.locator('#tabMore').click();
  await page.locator('.menu-item', { hasText: 'Bank' }).click();
  await expect(page.locator('#txReview .txr-row')).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.locator('#txReview .txr-main', { hasText: 'Albert Heijn' }).click();
  await expect(page.locator('#txDlg')).toBeVisible();
  await expect(page.locator('#txSplit .sp-row')).toHaveCount(1);
  const fits = await page.evaluate(() => { const d = document.querySelector('#txDlg'); return Array.from(d.querySelectorAll('input, button, textarea')).every(el => { const r = el.getBoundingClientRect(); return r.width === 0 || (r.left >= -1 && r.right <= window.innerWidth + 1); }); });
  expect(fits).toBe(true);
  await page.locator('#txForm button[type="submit"]').click();
  await expect(page.locator('#txReview .txr-row')).toHaveCount(1);   // saving the window is reviewing it
  await page.locator('[data-action="txr-done"]').click();
  await expect(page.locator('#tabMore')).not.toHaveClass(/has-review/);
});
