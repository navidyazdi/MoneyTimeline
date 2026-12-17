// 0.32: Bank shows a monthly payment in the plan that the bank paid at another price; Update the plan or Keep.
const { test, expect } = require('./fixtures');

const pad = n => String(n).padStart(2, '0');
const ym = d => d.getFullYear() + '-' + pad(d.getMonth() + 1);
const monthAgo = k => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - k); return ym(d); };
const payload = (settings, items, extra) => Object.assign({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings, items, scenarios: [], actuals: { txns: [], rules: [] } }, extra || {});
async function usePlan(page, request, settings, items, extra) {
  const r = await request.put('/api/plan', { data: payload(settings, items, extra) });
  expect(r.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.locator('#sync .st-text')).not.toHaveText('Connecting…');
}
const saved = async request => (await request.get('/api/plan')).json();
const ST = () => ({ startMonth: monthAgo(3), startDay: 1, horizon: 24, openingCurrent: 2000 });
const ITEMS = [
  { id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24 },
  { id: 'ins', kind: 'expense', name: 'Health insurance', amount: 132, day: 1 },
  { id: 'gym', kind: 'expense', name: 'Gym club', amount: 30, day: 5 },
];
const TXNS = () => [
  { id: 't1', date: monthAgo(3) + '-01', amount: -132, name: 'Health insurance 4411', desc: '', cat: '' },
  { id: 't2', date: monthAgo(2) + '-01', amount: -139.5, name: 'Health insurance 4412', desc: '', cat: '' },
  { id: 't3', date: monthAgo(1) + '-01', amount: -139.5, name: 'Health insurance 4413', desc: '', cat: '' },
  { id: 't4', date: monthAgo(2) + '-05', amount: -35, name: 'Gym club', desc: '', cat: '' },
  { id: 't5', date: monthAgo(1) + '-05', amount: -35, name: 'Gym club', desc: '', cat: '' },
];

test('Bank: prices that changed; Update the plan takes the new amount, Keep leaves the plan as it is', async ({ page, request }) => {
  await page.addInitScript(() => localStorage.setItem('money-timeline-prefs', JSON.stringify({ tourOffered: true })));
  await usePlan(page, request, ST(), ITEMS, { actuals: { txns: TXNS(), rules: [] } });
  await page.locator('#tab-actuals').click();
  const box = page.locator('#recurBox');
  await expect(box).toContainText('Prices that changed');
  const ins = box.locator('.recur.price[data-id="ins"]');
  await expect(ins).toContainText('Health insurance');
  await expect(ins.locator('.recur-amt')).toContainText('139.50');
  await expect(ins.locator('.recur-amt')).toHaveClass(/neg/);   // a cost that went up
  await ins.getByRole('button', { name: 'Update the plan' }).click();
  await expect(page.locator('#toast')).toContainText('Updated');
  await expect(box.locator('.recur.price[data-id="ins"]')).toHaveCount(0);
  await expect.poll(async () => (await saved(request)).items.find(i => i.id === 'ins').amount).toBe(139.5);
  // Keep: the plan stays at 30, and the gym doesn't ask again
  await box.locator('.recur.price[data-id="gym"]').getByRole('button', { name: 'Keep' }).click();
  await expect(box.locator('.recur.price')).toHaveCount(0);
  await expect.poll(async () => (await saved(request)).actuals.ignore).toContain('price:gym:35.00');
  expect((await saved(request)).items.find(i => i.id === 'gym').amount).toBe(30);
  await page.reload();
  await page.locator('#tab-actuals').click();
  await expect(page.locator('#recurBox .recur.price')).toHaveCount(0);
});
