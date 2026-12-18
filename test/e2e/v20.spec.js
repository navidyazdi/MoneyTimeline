// 0.20: the Add menu is yours to choose (the rest under a +), your name in the title, an index on Settings, and a
// Compare plans row that made the Overview scroll sideways on a phone. The page tours: v20-tours.spec.js.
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
const SAL = { id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24 };
const mainIds = page => page.locator('.menu .menu-item[data-action="add-item"]').evaluateAll(bs => bs.map(b => b.dataset.id));
const moreIds = page => page.locator('.menu .menu-tile').evaluateAll(bs => bs.map(b => b.dataset.id));

test('the Add menu: the standard items, and the rest (a new goal, an asset, a task…) under the + at the end', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), [SAL]);
  await page.locator('#addAnyBtn').click();
  expect(await mainIds(page)).toEqual(['income', 'once-in', 'expense', 'once-out', 'purchase', 'loan', 'debt', 'saving', 'event']);
  await expect(page.locator('#addMore')).toBeHidden();
  const plus = page.locator('.menu [data-action="add-more"]');
  await expect(plus).toHaveAttribute('aria-expanded', 'false');
  await plus.click();
  await expect(page.locator('.menu')).toBeVisible();   // the + doesn't close the menu
  await expect(plus).toHaveAttribute('aria-expanded', 'true');
  expect(await moreIds(page)).toEqual(expect.arrayContaining(['goal', 'asset', 'pot', 'task', 'note', 'scenario', 'bank', 'chart', 'banner']));
  expect(await moreIds(page)).toContain('person');   // People is on by default (0.43)
  // the whole menu stays on screen
  const box = await page.locator('.menu').boundingBox(), vp = page.viewportSize();
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(vp.height + 1);
  await page.locator('.menu-tile[data-id="goal"]').click();
  await expect(page.locator('#dlgTitle')).toHaveText('Add savings goal');
  await page.locator('#dlgCancel').click();
  // a budget pot: a regular cost with the pot ticked; a task: an event of the type task
  await page.locator('#addAnyBtn').click();
  await page.locator('.menu [data-action="add-more"]').click();
  await page.locator('.menu-tile[data-id="pot"]').click();
  await expect(page.locator('#dlgTitle')).toHaveText('Add regular cost');
  await expect(page.locator('#dlgFields input[name="pot"]')).toBeChecked();
  await page.locator('#dlgCancel').click();
  await page.locator('#addAnyBtn').click();
  await page.locator('.menu [data-action="add-more"]').click();
  await page.locator('.menu-tile[data-id="task"]').click();
  await expect(page.locator('#f-type')).toHaveValue('task');
  await page.locator('#dlgCancel').click();
});

test('Settings, Add menu: choose what the menu shows; kept after a reload; Standard menu puts it back', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), [SAL]);
  await page.locator('#addAnyBtn').click();
  await page.locator('.menu [data-action="add-customize"]').click();   // Edit this menu
  await expect(page.locator('#addMenuCard')).toBeInViewport();
  await page.locator('#addMenuList [data-am="goal"]').check();
  await page.locator('#addMenuList [data-am="debt"]').uncheck();
  await page.reload();
  await expect(page.locator('#sync .st-text')).not.toHaveText('Connecting…');
  await page.locator('#addAnyBtn').click();
  const main = await mainIds(page);
  expect(main).toContain('goal');
  expect(main).not.toContain('debt');
  expect(await moreIds(page)).toContain('debt');
  await page.keyboard.press('Escape');
  await page.evaluate(() => { location.hash = '#settings'; });
  await expect(page.locator('#addMenuList [data-am="goal"]')).toBeChecked();
  await page.locator('[data-action="add-menu-reset"]').click();
  await expect(page.locator('#addMenuList [data-am="goal"]')).not.toBeChecked();
  await expect(page.locator('#addMenuList [data-am="debt"]')).toBeChecked();
});

test('your name in the title: “Sam’s” with Money Timeline small under it; not twice on a big screen', async ({ page, request }) => {
  await usePrefs(page, { userName: 'Sam' });
  await usePlan(page, request, ST(), [SAL]);
  await expect(page.locator('#brandOwner')).toHaveText('Sam’s');
  await expect(page.locator('#brandName .brand-app')).toHaveText('Money Timeline');
  const sizes = await page.evaluate(() => [parseFloat(getComputedStyle(document.getElementById('brandOwner')).fontSize), parseFloat(getComputedStyle(document.querySelector('#brandName .brand-app')).fontSize)]);
  expect(sizes[1]).toBeLessThan(sizes[0]);
  const ownerTop = await page.locator('#brandOwner').boundingBox(), appTop = await page.locator('#brandName .brand-app').boundingBox();
  expect(appTop.y).toBeGreaterThan(ownerTop.y + ownerTop.height - 2);   // on its own line
  // the sidebar shows it: the line under the page title doesn't repeat it
  await expect(page.locator('#planMeta .meta-owner')).toBeHidden();
  // change the name in Settings
  await page.evaluate(() => { location.hash = '#settings'; });
  await page.locator('[data-pref="userName"]').fill('James');
  await page.locator('[data-pref="userName"]').blur();
  await expect(page.locator('#brandOwner')).toHaveText('James’');
  await page.locator('[data-pref="userName"]').fill('');
  await page.locator('[data-pref="userName"]').blur();
  await expect(page.locator('#brandOwner')).toBeHidden();
  await expect(page.locator('#brandName .brand-app')).toHaveText('Money Timeline');
});

test('Settings has an index of its sections: a click goes there, and the section you read is marked', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), [SAL]);
  await page.evaluate(() => { location.hash = '#settings'; });
  const idx = page.locator('#setIndex');
  await expect(idx.locator('.set-chip')).toHaveCount(await page.locator('#view-settings > article.card:not([hidden]) h2').count());
  await idx.locator('[data-set-go="notifyCard"]').click();
  await expect.poll(async () => Math.round((await page.locator('#notifyCard').boundingBox()).y), { timeout: 3000 }).toBeLessThan(200);
  await expect(idx.locator('[data-set-go="notifyCard"]')).toHaveAttribute('aria-current', 'true');
  await expect(idx).toBeInViewport();   // it stays at the top
});

test('the phone: the Overview with a scenario doesn’t scroll sideways; the name is under the page title @phone', async ({ page, request }) => {
  await usePrefs(page, { userName: 'Sam' });
  const sc = { id: 'sc1', name: 'A scenario with a rather long name to compare with', items: [SAL], settings: ST() };
  await usePlan(page, request, ST(), [SAL], { scenarios: [sc] });
  await expect(page.locator('#cmpSel')).toBeAttached();
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over).toBeLessThanOrEqual(1);
  await expect(page.locator('#planMeta .meta-owner')).toBeVisible();
  await expect(page.locator('#planMeta')).toContainText('Sam’s plan');
  // the Add menu fits the phone, also with the + open (0.27: Add is the round button)
  await page.locator('#fabAdd').click();
  await page.locator('.menu [data-action="add-more"]').click();
  const box = await page.locator('.menu').boundingBox(), vp = page.viewportSize();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(vp.width + 1);
  expect(box.y + box.height).toBeLessThanOrEqual(vp.height + 1);
});
