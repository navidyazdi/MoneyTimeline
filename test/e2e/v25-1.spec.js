// 0.25.1: the day before/after buttons sit on the first card's top corners and don't move the page (found 2026-11-08:
// the page scrolled to the chart and the card went under the header); How often in plain words ("Every 24th").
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
const usePrefs = page => page.addInitScript(() => { if (!localStorage.getItem('money-timeline-prefs')) localStorage.setItem('money-timeline-prefs', JSON.stringify({ tourOffered: true, language: 'en', updateCheck: false })); localStorage.setItem('money-timeline-fullscreen-tip', String(Date.now() + 864e5)); });
const ST = o => Object.assign({ startMonth: thisMonth(), startDay: 1, horizon: 12, openingCurrent: 2000, openingSavings: 1000 }, o || {});
const ITEMS = [
  { id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24, weekend: 'before' },
  { id: 'rent', kind: 'expense', name: 'Rent', amount: 1200, day: 1 },
  { id: 'water', kind: 'expense', name: 'Water', amount: 60, day: 2, every: 2 },
  { id: 'gym', kind: 'expense', name: 'Gym', amount: 20 },
];

test('the day buttons sit on the card’s top corners, and stepping a day keeps the page where it is', async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await usePrefs(page);
  await usePlan(page, request, ST(), ITEMS);
  const card = page.locator('#snap .kpi.lead'), next = card.locator('.day-nav.next'), prev = card.locator('.day-nav.prev');
  await card.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, 120));
  const c = await card.boundingBox(), n = await next.boundingBox(), p = await prev.boundingBox();
  expect(n.width).toBeLessThanOrEqual(30);
  expect(n.y).toBeLessThan(c.y);                         // above the card's top edge…
  expect(n.y + n.height).toBeGreaterThan(c.y);           // …but on it
  expect(n.x + n.width).toBeGreaterThan(c.x + c.width);  // and a little outside on the right
  expect(p.x).toBeLessThan(c.x);                         // and on the left
  // a click while the card still slides in makes Playwright scroll the page to find the moving button (the test
  // failed now and then, found 2026-11-10; a person's click doesn't scroll): wait for the slide to end first
  const settled = () => page.waitForFunction(() => !document.getAnimations().some(a => a.playState === 'running'));
  await next.click();
  await expect(card.locator('.kpi-label')).toContainText(/Balance on /);
  await settled();
  const before = (await card.boundingBox()).y;   // from the first day on (the heading above may get a line longer once)
  await next.click();
  await settled();
  await next.click();
  await settled();
  // the card stays where it was on screen (the heading above may get a line longer: the browser keeps the card in place)
  expect(Math.abs((await card.boundingBox()).y - before)).toBeLessThanOrEqual(2);
  await expect(next).toBeFocused();
  // the card is still below the header, not under it
  const top = await page.locator('.top').boundingBox(), c2 = await card.boundingBox();
  expect(c2.y).toBeGreaterThan(top.y + top.height);
});

test('How often says Every 24th or 2nd every 2 months; the weekend rule is only in the tooltip', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), ITEMS);
  await page.locator('#tab-plan').click();
  await page.locator('#kindTabs [data-kind="income"]').click();
  const sal = page.locator('#view-plan tr', { hasText: 'Salary' }).locator('td.nowrap').first();
  await expect(sal).toHaveText('Every 24th');
  await expect(sal).toHaveAttribute('title', 'Earlier when it falls on a weekend');
  await page.locator('#kindTabs [data-kind="expense"]').click();
  await expect(page.locator('#view-plan tr', { hasText: 'Rent' }).locator('td.nowrap').first()).toHaveText('Every 1st');
  await expect(page.locator('#view-plan tr', { hasText: 'Water' }).locator('td.nowrap').first()).toHaveText('2nd every 2 months');
  await expect(page.locator('#view-plan tr', { hasText: 'Gym' }).locator('td.nowrap').first()).toHaveText('Monthly');
  await expect(page.locator('#view-plan')).not.toContainText('if a weekend');
});
