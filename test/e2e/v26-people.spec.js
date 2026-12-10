// 0.26.0: the People page, designed again (asked 2026-11-10): totals on top, the people on the left (a row you swipe on a
// phone), the person you picked with Settle up, a form to record money and the activity with the balance after each
// entry. The date box was the browser's own and showed 11/10/2026, month first (found 2026-11-10): it is the app's picker now.
const { test, expect } = require('./fixtures');

const pad = n => String(n).padStart(2, '0');
const thisMonth = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };
const payload = (settings, items, people) => ({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings, items, scenarios: [], actuals: { txns: [], rules: [] }, people });
async function usePlan(page, request, people) {
  const r = await request.put('/api/plan', { data: payload({ startMonth: thisMonth(), horizon: 12, openingCurrent: 1000 }, [{ id: 'a', kind: 'income', name: 'Salary', amount: 3000 }], people) });
  expect(r.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.locator('#sync .st-text')).not.toHaveText('Connecting…');
}
const usePrefs = page => page.addInitScript(() => { if (!localStorage.getItem('money-timeline-prefs')) localStorage.setItem('money-timeline-prefs', JSON.stringify({ tourOffered: true, language: 'en', updateCheck: false, featPeople: true })); localStorage.setItem('money-timeline-fullscreen-tip', String(Date.now() + 864e5)); });
const PEOPLE = {
  contacts: [{ id: 'ps', name: 'Sam Jansen', note: '' }, { id: 'pl', name: 'Lena', note: '' }],
  entries: [
    { id: 'e1', contact: 'ps', date: '2026-09-12', amount: 50, dir: 'gave', note: 'Concert tickets' },
    { id: 'e2', contact: 'ps', date: '2026-10-03', amount: 20, dir: 'got', note: 'Paid back' },
    { id: 'e3', contact: 'pl', date: '2026-10-18', amount: 35.5, dir: 'got', note: 'Dinner' },
  ],
};
const saved = async request => (await request.get('/api/plan')).json();

test('with nobody yet the page asks who you share money with, and the first person starts the list', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, { contacts: [], entries: [] });
  await page.locator('#tab-people').click();
  await expect(page.locator('.pp-empty')).toContainText('Who do you share money with?');
  await page.locator('#ppName').fill('Noor');
  await page.locator('[data-action="people-add-contact"]').click();
  await expect(page.locator('.pp-card', { hasText: 'Noor' })).toContainText('settled');
  await expect(page.locator('.pp-card', { hasText: 'Noor' })).toContainText('No entries yet');
});

test('the totals, a person with the balance after every entry, and Settle up', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, PEOPLE);
  await page.locator('#tab-people').click();
  const tiles = page.locator('.pp-tile');
  await expect(tiles.nth(0)).toContainText('They owe you €30');
  await expect(tiles.nth(1)).toContainText('You owe €35.50');
  await expect(tiles.nth(2)).toContainText('−€5.50');
  await expect(page.locator('.pp-card', { hasText: 'Sam Jansen' }).locator('.pp-av')).toHaveText('SJ');
  // pick Sam: only his entries, newest first, each with the balance after it
  await page.locator('.pp-card', { hasText: 'Sam Jansen' }).locator('.pp-pick').click();
  await expect(page.locator('.pp-head h3')).toHaveText('Sam Jansen');
  await expect(page.locator('.pp-head')).toContainText('owes you €30');
  const rows = page.locator('#peopleBody .pp-row');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('Paid back');
  await expect(rows.nth(0)).toContainText('Balance: owes you €30');
  await expect(rows.nth(1)).toContainText('Balance: owes you €50');
  await expect(page.locator('label[for="ppWho"]')).toBeHidden();   // his page: no need to pick him again
  // Settle up fills in what clears it: Sam pays you back 30
  await page.locator('[data-action="people-settle"]').click();
  await expect(page.locator('input[name="ppDir"][value="got"]')).toBeChecked();
  await expect(page.locator('#ppAmt')).toHaveValue(/^30(\.00)?$/);   // whole amounts without cents, as everywhere
  await expect(page.locator('#ppNote')).toHaveValue('Settled up');
  await page.locator('[data-action="people-add-entry"]').click();
  await expect(page.locator('.pp-card', { hasText: 'Sam Jansen' })).toContainText('settled');
  await expect(rows.nth(0)).toContainText('Balance: settled');
  await expect(page.locator('[data-action="people-settle"]')).toHaveCount(0);   // nothing left to settle
  await expect.poll(async () => ((await saved(request)).people.entries || []).length, { timeout: 10000 }).toBe(4);
  // still on Sam's page after adding
  await expect(page.locator('.pp-head h3')).toHaveText('Sam Jansen');
});

test('the date is the app’s own picker, day first, not the browser’s date box', async ({ page, request }) => {
  await usePrefs(page);
  await usePlan(page, request, PEOPLE);
  await page.locator('#tab-people').click();
  await expect(page.locator('#peopleBody input[type="date"]')).toHaveCount(0);
  await expect(page.locator('#ppDate')).toHaveClass(/pick/);
  const typed = page.locator('#ppDate').locator('xpath=preceding-sibling::input[contains(@class,"pick-type")]');
  await expect(typed).toHaveValue(/^\d{1,2} [A-Z][a-z]{2} \d{4}$/);
  // a date typed day first is the one saved
  await typed.fill('03/10/2026');
  await page.locator('#ppAmt').fill('12');
  await page.locator('#ppNote').fill('Coffee');
  await page.locator('[data-action="people-add-entry"]').click();
  await expect.poll(async () => ((await saved(request)).people.entries.find(e => e.note === 'Coffee') || {}).date, { timeout: 10000 }).toBe('2026-10-03');
});

test('on a phone the people are a row you swipe and the page doesn’t scroll sideways @phone', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await usePrefs(page);
  await usePlan(page, request, PEOPLE);
  await page.locator('#tabMore').click();
  await page.locator('[data-tab="people"]').last().click();
  await expect(page.locator('.pp-tile').first()).toBeVisible();
  const row = page.locator('.pp-people');
  expect(await row.evaluate(el => getComputedStyle(el).display)).toBe('flex');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBeTruthy();
  // each entry fits the screen: amount and delete stay inside
  const r = await page.locator('#peopleBody .pp-row').first().boundingBox();
  const d = await page.locator('#peopleBody .pp-row').first().locator('.pp-del').boundingBox();
  expect(d.x + d.width).toBeLessThanOrEqual(r.x + r.width + 1);
});
