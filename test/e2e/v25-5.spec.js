// 0.25.5: paying off a loan early from its window. Under a one-off extra repayment, "Pay off the rest: €…" fills in what
// clears the loan that month; the line then says the amount pays the loan off. A loan with payments until a month says
// how to pay it off early (asked 2026-11-10).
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
const ST = () => ({ startMonth: thisMonth(), startDay: 1, horizon: 36, openingCurrent: 20000, openingSavings: 0 });
const LOAN = { id: 'car', kind: 'loan', name: 'Car loan', mode: 'balance', balance: 10000, rate: 6, payment: 193.33, start: thisMonth(), day: 5 };
// the month six months from now, as the picker's typing box reads it (MM/YYYY)
const sixAhead = () => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + 6); return { typed: pad(d.getMonth() + 1) + '/' + d.getFullYear(), key: d.getFullYear() + '-' + pad(d.getMonth() + 1) }; };

test('Pay off the rest fills in what clears the loan that month, and the loan is then paid off in that month', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), [LOAN]);
  await page.locator('#tab-plan').click();
  await page.locator('#kindTabs [data-kind="loan"]').click();
  await page.locator('#itemsTable tr', { hasText: 'Car loan' }).dblclick();
  await expect(page.locator('#dlg')).toBeVisible();
  await page.locator('#dlg [data-x="add"]').click();
  const row = page.locator('#xList .x-row').first();
  const m = sixAhead();
  const typed = row.locator('.pick').locator('xpath=preceding-sibling::input[contains(@class,"pick-type")]');
  await typed.fill(m.typed);
  await typed.press('Enter');
  const link = row.locator('.x-rest');
  await expect(link).toBeVisible();
  await expect(link).toHaveText(/^Pay off the rest: €[\d,]+(\.\d\d)?$/);   // to the cent (a whole amount has none)
  const rest = +(await link.textContent()).replace(/[^\d.]/g, '');
  expect(rest).toBeGreaterThan(8000);
  expect(rest).toBeLessThan(10000);
  await link.click();
  await expect(row.locator('.x-amt')).toHaveValue(/^[\d,]+\.\d\d$/);   // the box always shows two decimals
  expect(+(await row.locator('.x-amt').inputValue()).replace(/,/g, '')).toBeCloseTo(rest, 2);
  await expect(link).toBeHidden();
  await expect(row.locator('.x-note')).toHaveText('This pays off the loan.');
  const monthName = await page.evaluate(k => new Date(+k.slice(0, 4), +k.slice(5) - 1, 15).toLocaleString('en-US', { month: 'long' }), m.key);
  await expect(page.locator('#loanCalc')).toContainText(`Paid off in ${monthName}`);
  await expect(page.locator('#loanCalc')).toContainText('With your extra repayments');
  // less than the rest: the link comes back
  await row.locator('.x-amt').fill('100');
  await expect(link).toBeVisible();
  await expect(row.locator('.x-note')).toHaveText('');
  // saved with the full amount: the loan is paid off in that month
  await link.click();
  await page.locator('#dlgSave').click();
  await expect(page.locator('#dlg')).toBeHidden();
  await expect.poll(async () => { const p = await (await request.get('/api/plan')).json(); const l = p.items.find(i => i.id === 'car'); return l.extras && l.extras[0] && l.extras[0].month; }, { timeout: 10000 }).toBe(m.key);
});

test('a loan with payments until a month says how to pay it off early', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), [Object.assign({}, LOAN, { mode: 'until', end: '2030-12' })]);
  await page.locator('#tab-plan').click();
  await page.locator('#kindTabs [data-kind="loan"]').click();
  await page.locator('#itemsTable tr', { hasText: 'Car loan' }).dblclick();
  await expect(page.locator('#untilHint')).toBeVisible();
  await expect(page.locator('#untilHint')).toHaveText('To pay off early, set an earlier last payment month.');
  await page.locator('input[name="mode"][value="balance"]').check({ force: true });
  await expect(page.locator('#untilHint')).toBeHidden();
});
