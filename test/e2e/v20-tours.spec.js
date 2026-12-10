// 0.20: a tour for every page, started from Show me around (0.20.1: in the sidebar; on a phone under More).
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

const monthsAgo = (k, day) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - k); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(day); };
const tx = (id, date, amount, name) => ({ id, date, amount, name, desc: '' });
const ITEMS = [
  { id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24, weekend: 'before' },
  { id: 'rent', kind: 'expense', name: 'Rent', amount: 1000, day: 1, category: 'Housing' },
  { id: 'car', kind: 'loan', name: 'Car loan', mode: 'balance', balance: 8000, rate: 5, payment: 250, start: thisMonth(), day: 5 },
  { id: 'ev', kind: 'event', name: 'Trip', type: 'trip', start: monthsAgo(-2, 10), end: monthsAgo(-2, 14), cost: 400 },
];
const TXNS = [3, 2, 1].map(k => tx('r' + k, monthsAgo(k, 1), -1000, 'My rent')).concat([3, 2, 1].map(k => tx('s' + k, monthsAgo(k, 10), -(20 + k * 30), 'Shop')));
const setup = async (page, request) => { await usePrefs(page); await usePlan(page, request, ST(), ITEMS, { actuals: { txns: TXNS, rules: [] } }); };

const PAGES = [
  ['overview', 'Part 2: the overview'], ['months', 'Tour: Month by month'], ['dashboards', 'Tour: Dashboards'], ['plan', 'Part 1: put in your numbers'],
  ['agenda', 'Tour: Agenda'], ['actuals', 'Tour: Bank'], ['settings', 'Tour: Settings'], ['about', 'Tour: About'],
];
for (const [tab, title] of PAGES) {
  test(`the tour of the ${tab} page starts from the button and runs to the end`, async ({ page, request }) => {
    await setup(page, request);
    await page.evaluate(t => { location.hash = '#' + t; }, tab);
    const btn = page.locator('#pageTourBtn');
    await expect(btn).toBeVisible();
    await expect(btn).toHaveAttribute('aria-label', 'Show me around this page');
    const hash = await page.evaluate(() => location.hash);
    await btn.click();
    await expect(page.locator('#tourBox')).toBeVisible();
    await expect(page.locator('#tourBox .tour-part')).toContainText(title);
    for (let i = 0; i < 15; i++) {
      await expect(page.locator('#tourTitle')).not.toBeEmpty();
      // the existing Part 1 also visits the agenda: only the new tours and Part 2 are held to their page
      if (tab !== 'plan') expect(await page.evaluate(() => location.hash)).toBe(hash);
      const next = page.locator('#tourBox [data-tour="next"]');
      if (!(await next.count())) break;
      const last = (await next.textContent()).trim() === 'Done';
      const step = await page.locator('#tourBox .tour-part').textContent();
      await next.click();
      if (last) break;
      // wait for the next step to be drawn before reading it (under load the old one can still be there)
      await expect(page.locator('#tourBox .tour-part')).not.toHaveText(step);
    }
    if (tab !== 'plan' && tab !== 'overview') await expect(page.locator('#tourBox')).toBeHidden();
  });
}

test('the button is marked new until the tour of that page was started (also after a reload)', async ({ page, request }) => {
  await setup(page, request);
  await page.evaluate(() => { location.hash = '#months'; });
  const btn = page.locator('#pageTourBtn');
  await expect(btn).toHaveClass(/is-new/);
  await expect(btn).toHaveAttribute('title', 'A short tour of this page');
  // another page keeps its own mark
  await page.evaluate(() => { location.hash = '#agenda'; });
  await expect(btn).toHaveClass(/is-new/);
  await page.evaluate(() => { location.hash = '#months'; });
  await btn.click();
  await page.locator('#tourBox [data-tour="end"]').click();
  await expect(btn).not.toHaveClass(/is-new/);
  await page.reload();
  await expect(page.locator('#sync .st-text')).not.toHaveText('Connecting…');
  await page.evaluate(() => { location.hash = '#months'; });
  await expect(btn).toBeVisible();
  await expect(btn).not.toHaveClass(/is-new/);
  await page.evaluate(() => { location.hash = '#agenda'; });
  await expect(btn).toHaveClass(/is-new/);
  const seen = await page.evaluate(() => JSON.parse(localStorage.getItem('money-timeline-tours-seen')));
  expect(seen).toEqual(['months']);
});

test('About lists the tours of each page', async ({ page, request }) => {
  await setup(page, request);
  await page.evaluate(() => { location.hash = '#about'; });
  await expect(page.locator('.tour-card')).toContainText('Tours of each page:');
  await page.locator('.tour-card [data-tour-id="months"]').click();
  await expect(page.locator('#tourBox .tour-part')).toContainText('Tour: Month by month');
});

test('Show me around: in the sidebar, not next to the page title; on a phone under More, which has a dot until the tour was taken @phone', async ({ page, request }) => {
  await setup(page, request);
  await page.evaluate(() => { location.hash = '#months'; });
  await expect(page.locator('#pageTourBtn')).toBeHidden();   // the sidebar isn't there on a phone
  await expect(page.locator('.top-head button')).toHaveCount(0);   // nothing next to the title (0.20.1: it looked out of place)
  await expect(page.locator('#tabMore')).toHaveClass(/has-new/);
  await page.locator('#tabMore').click();
  await expect(page.locator('.menu .menu-item').first()).toContainText('Show me around');
  await page.locator('.menu [data-action="page-tour"]').click();
  await expect(page.locator('#tourBox .tour-part')).toContainText('Tour: Month by month');
  await page.locator('#tourBox [data-tour="next"]').click();
  expect(await page.evaluate(() => location.hash)).toBe('#months');
  await page.locator('#tourBox [data-tour="end"]').click();
  await expect(page.locator('#tabMore')).not.toHaveClass(/has-new/);
});

test('Show me around sits in the sidebar with Settings and About, not next to the page title', async ({ page, request }) => {
  await setup(page, request);
  await expect(page.locator('.side-foot #pageTourBtn')).toBeVisible();
  await expect(page.locator('#pageTourBtn')).toContainText('Show me around');
  await expect(page.locator('.top-head button')).toHaveCount(0);
});
