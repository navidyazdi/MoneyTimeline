// 0.25.4: Dutch for the text of 0.23 to 0.25.3. Messages put together from several sentences (the loan window's note,
// the window's errors) stayed English, since no language could find the joined text (found 2026-11-10); and lines
// that matched only in part came out half Dutch, half English (“See it day by dag”).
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
const usePrefs = page => page.addInitScript(() => { if (!localStorage.getItem('money-timeline-prefs')) localStorage.setItem('money-timeline-prefs', JSON.stringify({ tourOffered: true, language: 'nl', updateCheck: false })); localStorage.setItem('money-timeline-fullscreen-tip', String(Date.now() + 864e5)); });
const ST = () => ({ startMonth: thisMonth(), startDay: 1, horizon: 24, openingCurrent: 2000, openingSavings: 1000 });
const ITEMS = [
  { id: 'sal', kind: 'income', name: 'Salaris', amount: 3000, day: 24, weekend: 'before' },
  { id: 'water', kind: 'expense', name: 'Water', amount: 60, day: 2, every: 2 },
];
// English words that must not be left in a Dutch text
const ENGLISH = /\b(the|and|day|days|week|weeks|month|months|from|ago|every|payment|repayments|interest|sooner|less|name|amount|above|zero|chart|bookmark)\b/i;

test('in Dutch: the first card, the next weeks, the day chart and How often have no English left', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), ITEMS);
  const lead = page.locator('#snap .kpi.lead');
  await expect(lead.locator('.when-rel')).toHaveText('Deze maand');
  await expect(page.locator('.next-days')).toContainText('Komende 2 weken');
  await expect(page.locator('.next-spark')).toHaveAttribute('title', 'Bekijk het per dag');
  for (let k = 0; k < 4; k++) await page.locator('#vbNext').click();
  await lead.locator('.day-nav.prev').click();
  await expect(lead.locator('.when-rel')).toHaveText(/^over \d+ (weken|maanden)$/);
  await expect(page.locator('.next-days')).toContainText(/Komende 2 weken vanaf \d+ /);
  await page.locator('.next-spark').click();
  await expect(page.locator('#dayDlg')).toBeVisible();
  await expect(page.locator('#dayDlg h3, #dayDlg h2').first()).not.toHaveText(ENGLISH);
  await expect(page.locator('[data-action="day-zoom-in"]')).toHaveAttribute('aria-label', 'Inzoomen');
  await page.keyboard.press('Escape');
  await page.locator('#tab-plan').click();
  await page.locator('#kindTabs [data-kind="income"]').click();
  await expect(page.locator('#view-plan tr', { hasText: 'Salaris' }).locator('td.nowrap').first()).toHaveText('Elke 24e');
  await page.locator('#kindTabs [data-kind="expense"]').click();
  await expect(page.locator('#view-plan tr', { hasText: 'Water' }).locator('td.nowrap').first()).toHaveText('De 2e, elke 2 maanden');
});

test('in Dutch: the loan window’s note and the window’s error messages are Dutch, sentence by sentence', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, ST(), ITEMS);
  await page.locator('#tab-plan').click();
  await page.locator('#kindTabs [data-kind="loan"]').click();
  await page.locator('#addBtn').click();
  await page.locator('#f-name').fill('Auto');
  await page.locator('#f-balance').fill('10000');
  await page.locator('#f-rate').fill('6');
  await page.locator('#f-payment').fill('193.33');
  await page.locator('#f-extraMonthly').fill('100');
  const note = page.locator('#loanCalc');
  await expect(note).toContainText('Afgelost in');
  await expect(note).toContainText('Met je extra aflossingen');
  await expect(note).not.toHaveText(ENGLISH);
  await page.locator('#dlgCancel').click();
  // an empty one-time item: two messages at once
  await page.locator('#kindTabs [data-kind="once"]').click();
  await page.locator('#addBtn').click();
  await page.locator('#dlgSave').click();
  const err = page.locator('#dlgError');
  await expect(err).toBeVisible();
  await expect(err).toContainText('Geef het een naam.');
  await expect(err).toContainText('Vul een bedrag boven nul in');
  await expect(err).not.toHaveText(ENGLISH);
});
