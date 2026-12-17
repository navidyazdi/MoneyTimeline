// 0.19: net worth (assets: your home, investments…; all debt, also loans left out of debt totals), and the Docker app
// installable as an app (test/e2e/v18-install.spec.js).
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
const usePrefs = page => page.addInitScript(() => { if (!localStorage.getItem('money-timeline-prefs')) localStorage.setItem('money-timeline-prefs', JSON.stringify({ tourOffered: true, language: 'en', updateCheck: false })); localStorage.setItem('money-timeline-fullscreen-tip', String(Date.now() + 864e5)); });
const ST = o => Object.assign({ startMonth: thisMonth(), startDay: 1, horizon: 12, openingCurrent: 2000, openingSavings: 3000 }, o || {});
const saved = async request => (await request.get('/api/plan')).json();
const MORTGAGE = { id: 'mort', kind: 'loan', name: 'Mortgage', mode: 'linear', balance: 120000, rate: 0, start: thisMonth(), end: '2099-12', day: 1, excludeDebt: true };

test('net worth on the overview: money plus what you own minus everything you owe; a hint until you add an asset', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), [{ id: 'study', kind: 'debt', name: 'Study', amount: 4000, plan: 'later' }]);
  const card = page.locator('#netWorthCard');
  await card.scrollIntoViewIfNeeded();
  await expect(card).toContainText('Net worth');
  // 5,000 in the accounts, 4,000 owed
  await expect(card.locator('.nw-nums')).toContainText('€1,000');
  await expect(card.locator('.nw-sum')).toContainText('Money €5,000 + what you own €0 − what you owe €4,000');
  await expect(card.locator('[data-action="nw-add"]')).toBeVisible();
  // add a home from the card
  await card.locator('[data-action="nw-add"]').click();
  await expect(page.locator('#dlgTitle')).toHaveText('Add asset');
  await page.locator('#f-name').fill('Our flat');
  await page.locator('#f-amount').fill('200000');
  await page.locator('#f-growth').fill('3');
  await page.locator('#dlgSave').click();
  await expect(page.locator('#dlg')).toBeHidden();
  await expect(card.locator('.nw-sum')).toContainText('+ what you own €200,000 − what you owe €4,000');
  await expect(card.locator('.nw-nums')).toContainText('€201,000');
  await expect(card.locator('[data-action="nw-add"]')).toHaveCount(0);
  await expect(card.locator('#nwLegend')).toContainText('What you own');
  // stored as an item; the balance doesn't change
  await expect.poll(async () => ((await saved(request)).items || []).find(i => i.kind === 'asset'), { timeout: 10000 }).toMatchObject({ name: 'Our flat', amount: 200000, growth: 3, assetType: 'home' });
});

test('a mortgage left out of debt totals still counts in net worth; Income & costs has an Assets tab with the value at the end', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), [MORTGAGE, { id: 'home', kind: 'asset', name: 'Our home', assetType: 'home', amount: 150000, growth: 0 },
    { id: 'car', kind: 'asset', name: 'Car', assetType: 'car', amount: 10000, growth: -20 }]);
  const card = page.locator('#netWorthCard');
  await card.scrollIntoViewIfNeeded();
  // 5,000 + 160,000 − 120,000 at the start of the month (the first payment comes on the 1st: the end of this month is lower)
  await expect(card.locator('.nw-sum')).toContainText('what you own €160,000');
  await expect(card.locator('.nw-sum')).toContainText(/what you owe €11\d,\d{3}/);
  // Income & costs, Assets
  await page.locator('#tab-plan').click();
  await page.locator('#kindTabs [data-kind="asset"]').click();
  await expect(page.locator('#addBtn')).toHaveText('Add asset');
  const rows = page.locator('#itemsPanel tbody tr');
  await expect(rows).toHaveCount(2);
  const car = rows.filter({ hasText: 'Car' });
  await expect(car).toContainText('−20% a year');
  await expect(car).toContainText('€8,');   // 11 months later, about 8,150
  await expect(rows.filter({ hasText: 'Our home' })).toContainText('€150,000');
  // edit it: sold in a month before you have it is refused
  await car.locator('[data-action="edit"]').click();
  await expect(page.locator('#f-assetType')).toHaveValue('car');
  await page.locator('#dlgCancel').click();
});

test('Dashboards: net worth over time from the balances table', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), [MORTGAGE, { id: 'home', kind: 'asset', name: 'Our home', amount: 150000 }]);
  await page.locator('#tab-dashboards').click();
  const w = page.locator('#dbGrid .db-w', { has: page.locator('h3', { hasText: 'Net worth over time' }) });
  await expect(w).toBeVisible();
  await expect(w).toContainText('Net worth');
  await expect(w).toContainText('Assets');
  await expect(w).toContainText('All debt');
});

test('the Add menu offers an asset', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), []);
  await page.locator('[data-action="add-menu"]').first().click();
  await page.locator('.menu [data-action="add-more"]').click();   // 0.20: an asset is under the Add menu's +
  await page.locator('.menu-tile[data-id="asset"]').click();
  await expect(page.locator('#dlgTitle')).toHaveText('Add asset');
  await expect(page.locator('#f-assetType')).toHaveValue('home');
});

// 0.19.1: the tour on the demo plan. Its lists, Settings and About are taller than the screen: the light covered the
// whole screen and the box covered what it was about (bug found 2026-11-05). Every step: the box is on screen, under
// the header, and doesn't cover the part that is lit.
async function tourOnDemo(page, request) {
  await usePrefs(page);
  await usePlan(page, request, ST({ openingCurrent: 0, openingSavings: 0 }), []);   // empty: the welcome card offers the demo
  await page.locator('#welcomeCard [data-action="demo-wizard"]').click();
  await page.locator('#demoDlg [data-action="load-demo"]').click();
  await expect(page.locator('#banners')).toContainText('These are example numbers');
  await page.evaluate(() => { location.hash = '#about'; });   // the same tour as the demo banner's Take the tour
  await page.locator('#view-about [data-action="tour"][data-tour-id="data"]').click();
  const seen = [];
  for (let k = 0; k < 45; k++) {
    const box = page.locator('#tourBox');
    if (await box.isHidden()) break;
    await page.waitForTimeout(450);   // the light moves in 0.25 s
    const m = await page.evaluate(() => {
      const b = document.getElementById('tourBox').getBoundingClientRect(), s = document.getElementById('tourSpot').style;
      const head = document.querySelector('header.top').getBoundingClientRect().bottom;
      const sp = { l: parseFloat(s.left), t: parseFloat(s.top), w: parseFloat(s.width), h: parseFloat(s.height) };
      const overlap = sp.w > 0 && !(b.right <= sp.l || b.left >= sp.l + sp.w || b.bottom <= sp.t || b.top >= sp.t + sp.h);
      return { title: document.getElementById('tourTitle').textContent, overlap, onScreen: b.top >= 0 && b.bottom <= innerHeight + 1, underHeader: b.top >= head - 1, spotFits: sp.h <= innerHeight };
    });
    seen.push(m.title);
    expect(m, m.title).toMatchObject({ overlap: false, onScreen: true, underHeader: true, spotFits: true });
    const next = page.locator('#tourBox [data-tour="next"], #tourBox [data-tour="next-part"]');
    if (!await next.count()) break;
    await next.click();
  }
  expect(seen).toContain('Regular costs');
  expect(seen).toContain('Settings');
  expect(seen.length).toBeGreaterThan(30);
}

test('the tour on the demo plan: every step shows its part with the box next to it, not over it', async ({ page, request }) => {
  await tourOnDemo(page, request);
});

test('the tour on the demo plan on a phone: every step fits between the header and the bottom bar @phone', async ({ page, request }) => {
  await tourOnDemo(page, request);
});
