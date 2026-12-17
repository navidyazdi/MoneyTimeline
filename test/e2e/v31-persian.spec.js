// 0.31: the app in Persian, right to left.
const { test, expect } = require('./fixtures');

const pad = n => String(n).padStart(2, '0');
const thisMonth = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };
const payload = (settings, items) => ({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings, items, scenarios: [], actuals: { txns: [], rules: [] } });
async function usePlan(page, request, settings, items) {
  const r = await request.put('/api/plan', { data: payload(settings, items) });
  expect(r.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.locator('#sync .st-text')).not.toHaveText('Connecting…');
}
const usePrefs = (page, lang) => page.addInitScript(p => { if (!localStorage.getItem('money-timeline-prefs')) localStorage.setItem('money-timeline-prefs', JSON.stringify(p)); localStorage.setItem('money-timeline-fullscreen-tip', String(Date.now() + 864e5)); }, { tourOffered: true, language: lang });
const ST = () => ({ startMonth: thisMonth(), startDay: 1, horizon: 24, openingCurrent: 2000 });
const ITEMS = [
  { id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24 },
  { id: 'rent', kind: 'expense', name: 'My rent', amount: 1200, day: 1 },
];

test('Settings, Language: Persian turns the page right to left, months too, and English turns it back', async ({ page, request }) => {
  await usePrefs(page, 'en');
  await usePlan(page, request, ST(), ITEMS);
  await page.locator('#settingsBtn').click();
  await expect(page.locator('#set-lang option[value="fa"]')).toHaveText('فارسی');
  await page.locator('#set-lang').selectOption('fa');
  await expect(page.locator('html')).toHaveAttribute('lang', 'fa');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('#tab-overview')).toContainText('نمای کلی');
  await expect(page.locator('#tab-plan')).toContainText('درآمد و هزینه‌ها');
  await page.locator('#tab-overview').click();
  const monthName = new Intl.DateTimeFormat('fa-IR-u-ca-gregory', { month: 'long' }).format(new Date());
  await expect(page.locator('#monthCard')).toContainText(monthName);
  // a select's arrow sits on the left, where its text ends (it covered the text in windows; found 2026-12-17)
  await page.locator('#settingsBtn').click();
  const pos = await page.locator('#set-lang').evaluate(el => getComputedStyle(el).backgroundPosition);
  expect(pos).not.toContain('right');
  expect(pos.startsWith('10px') || pos.startsWith('left')).toBeTruthy();
  await page.locator('#tab-overview').click();
  // the side bar moved to the right
  const side = await page.locator('.side').boundingBox(), main = await page.locator('#main').boundingBox();
  expect(side.x).toBeGreaterThan(main.x);
  // stays Persian after a reload
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await page.locator('#settingsBtn').click();
  await page.locator('#set-lang').selectOption('en');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
  await expect(page.locator('#tab-overview')).toContainText('Overview');
});

test('Persian: amounts keep their sign and euro sign in reading order, and days read as Persian ordinals', async ({ page, request }) => {
  await usePrefs(page, 'fa');
  await usePlan(page, request, ST(), ITEMS);
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  // a text with an amount wraps the amount in a left-to-right isolate, so −€1,200 doesn't turn into €1,200−
  const isolated = await page.locator('#monthCard').evaluate(el => {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); const out = [];
    for (let n; (n = w.nextNode());) if (/€/.test(n.nodeValue)) out.push(n.nodeValue);
    return out;
  });
  expect(isolated.length).toBeGreaterThan(0);
  for (const s of isolated) expect(s, s).toMatch(/\u2066[^\u2069]*€[^\u2069]*\u2069/);
  await page.locator('#tab-plan').click();
  await expect(page.locator('#itemsTable')).toContainText('24ام');
  await expect(page.locator('#itemsTable')).not.toContainText('24e');
  // the cash flow chart keeps running left to right
  await page.locator('#tab-flow').click();
  await expect(page.locator('#cfBody .cf-svg')).toBeVisible();
  // the chart redraws once after it shows: a removed chart has no style, so ask again until it settles (flaky, 2026-12-17)
  await expect.poll(() => page.locator('#cfBody .cf-svg').evaluate(el => el.isConnected ? getComputedStyle(el).direction : '')).toBe('ltr');
});
