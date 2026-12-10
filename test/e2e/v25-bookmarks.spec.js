// 0.25: bookmarks, days or months you jump back to.
const { test, expect } = require('./fixtures');

const pad = n => String(n).padStart(2, '0');
const thisMonth = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };
const payload = (settings, items) => ({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings, items, scenarios: [], actuals: { txns: [], rules: [] } });
const ST = { startMonth: thisMonth(), startDay: 1, horizon: 12, openingCurrent: 2000, openingSavings: 1000 };
const saved = async request => { const p = await (await request.get('/api/plan')).json(); const d = p.plan || p; return d.bookmarks || []; };

test('bookmark a day, jump back to it, keep it in the plan, remove it', async ({ page, request }) => {
  await page.addInitScript(() => { localStorage.setItem('money-timeline-prefs', JSON.stringify({ tourOffered: true, language: 'en', updateCheck: false })); localStorage.setItem('money-timeline-fullscreen-tip', String(Date.now() + 864e5)); });
  const r = await request.put('/api/plan', { data: payload(ST, [{ id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24 }]) });
  expect(r.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.locator('#sync .st-text')).not.toHaveText('Connecting…');
  const label = page.locator('#snap .kpi.lead .kpi-label');
  await page.locator('#snap .kpi.lead .day-nav.next').click();
  await expect(label).toContainText(/Balance on 1 /);
  await page.locator('#vbMark').click();
  await page.locator('#bmLabel').fill('Day one');
  await page.locator('#askYes').click();
  const chip = page.locator('#bmRow .bm-chip');
  await expect(chip).toHaveCount(1);
  await expect(chip).toContainText('Day one');
  await expect(chip).toHaveClass(/\bon\b/);
  await expect(page.locator('#vbMark')).toHaveText('★');
  await page.locator('#vbEnd').click();
  await expect(label).toContainText('Balance at the end of');
  await expect(chip).not.toHaveClass(/\bon\b/);
  await chip.locator('.bm-go').click();
  await expect(label).toContainText(/Balance on 1 /);
  await expect(chip).toHaveClass(/\bon\b/);
  await expect.poll(async () => (await saved(request)).map(b => b.label).join()).toBe('Day one');
  await page.reload();
  await expect(page.locator('#bmRow .bm-chip')).toHaveCount(1);
  await page.locator('#bmRow .bm-x').click();
  await expect(page.locator('#bmRow .bm-chip')).toHaveCount(0);
  await expect.poll(async () => (await saved(request)).length).toBe(0);
});
