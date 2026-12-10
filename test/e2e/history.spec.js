// End-to-end tests for the change history: recording, undo, restore to a point, Ctrl+Z and the strip at the bottom.
const { test, expect } = require('./fixtures');

const thisMonth = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
const payload = (settings, items, extra) => Object.assign({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings, items, scenarios: [], actuals: { txns: [], rules: [] } }, extra || {});
async function usePlan(page, request, settings, items, extra) {
  const r = await request.put('/api/plan', { data: payload(settings, items, extra) });
  expect(r.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.locator('#sync')).toContainText('Saved');
}
const saved = async request => (await request.get('/api/plan')).json();
const SALARY = { id: 'a', kind: 'income', name: 'Salary', amount: 3000 };
async function addIncome(page, name, amount) {
  await page.locator('#tab-plan').click();
  await page.locator('[data-action="kind"][data-kind="income"]').click();
  await page.locator('#addBtn').click();
  await page.locator('#f-name').fill(name);
  await page.locator('#f-amount').fill(String(amount));
  await page.locator('#dlgForm button[type="submit"]').click();
}
async function editAmount(page, name, amount) {
  await page.locator('#itemsTable tr', { hasText: name }).locator('[data-action="edit"]').click();
  await page.locator('#f-amount').fill(String(amount));
  await page.locator('#dlgForm button[type="submit"]').click();
}

test('every change is recorded in words, newest first, and kept after reloading', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, [SALARY]);
  await expect(page.locator('#recentChanges')).toBeHidden();   // nothing changed yet
  await addIncome(page, 'Side job', 400);
  await editAmount(page, 'Salary', 3500);
  await page.locator('#itemsTable tr', { hasText: 'Side job' }).locator('[data-action="del"]').click();
  await page.locator('#askYes').click();
  const list = page.locator('#changeList .chg-text');
  await expect(list).toHaveText(['Deleted income “Side job”', 'Changed “Salary”: amount 3000 → 3500', 'Added income “Side job”']);
  await expect.poll(async () => ((await saved(request)).log || []).length, { timeout: 10000 }).toBe(3);
  await page.reload();
  await expect(page.locator('#sync')).toContainText('Saved');
  await expect(page.locator('#changeList .chg-text')).toHaveCount(3);
});

test('undo asks first and brings back a deleted item; then Redo, and after a redo nothing', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, [SALARY]);
  await page.locator('#tab-plan').click();
  await page.locator('#itemsTable [data-action="del"]').click();
  await page.locator('#askYes').click();
  await expect(page.locator('#itemsTable')).not.toContainText('Salary');
  // undo asks for confirmation; Cancel changes nothing
  await page.locator('#recentList [data-action="undo"]').click();
  await expect(page.locator('#askTitle')).toHaveText('Undo this change?');
  await page.locator('#askNo').click();
  await expect(page.locator('#itemsTable')).not.toContainText('Salary');
  await page.locator('#recentList [data-action="undo"]').click();
  await page.locator('#askYes').click();
  await expect(page.locator('#itemsTable')).toContainText('Salary');
  await expect(page.locator('#changeList .chg-text').first()).toHaveText('Undid: Deleted income “Salary”');
  await expect.poll(async () => (await saved(request)).items.map(i => i.name), { timeout: 10000 }).toEqual(['Salary']);
  // right after an undo: Redo, not Undo
  await expect(page.locator('#recentList [data-action="undo"]')).toHaveCount(0);
  await expect(page.locator('#changeList .chg').first().locator('[data-action="redo"]')).toHaveText('Redo');
  await page.locator('#recentList [data-action="redo"]').click();
  await expect(page.locator('#askTitle')).toHaveText('Redo this change?');
  await page.locator('#askYes').click();
  await expect(page.locator('#itemsTable')).not.toContainText('Salary');
  await expect(page.locator('#changeList .chg-text').first()).toHaveText('Redid: Deleted income “Salary”');
  // after a redo: no button at all
  await expect(page.locator('#changeList .chg').first().locator('button')).toHaveCount(0);
  await expect(page.locator('#recentList button')).toHaveCount(0);
  await expect(page.locator('#undoBtn')).toBeDisabled();
});

test('restore to any earlier point, saved as a change of its own', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, [SALARY]);
  await addIncome(page, 'Side job', 400);       // 1
  await editAmount(page, 'Salary', 3500);       // 2
  await editAmount(page, 'Salary', 4000);       // 3
  await addIncome(page, 'Rent received', 900);  // 4
  // back to right after the first change: Side job exists, salary still 3000, no rent
  await page.locator('#changeList .chg').nth(3).locator('[data-action="restore-to"]').click();   // the first change (newest first)
  await expect(page.locator('#askBody')).toContainText('This will undo the 3 changes after it');
  await page.locator('#askYes').click();
  await expect.poll(async () => (await saved(request)).items.map(i => [i.name, i.amount]).sort(), { timeout: 10000 }).toEqual([['Salary', 3000], ['Side job', 400]]);
  await expect(page.locator('#changeList .chg-text').first()).toHaveText('Went back to: Added income “Side job”');
  // and that can be undone too
  await page.locator('#undoBtn').click();
  await page.locator('#askYes').click();
  await expect.poll(async () => (await saved(request)).items.map(i => [i.name, i.amount]).sort(), { timeout: 10000 }).toEqual([['Rent received', 900], ['Salary', 4000], ['Side job', 400]]);
});

test('Ctrl+Z undoes the last change, but not while typing in a field', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, [SALARY]);
  await addIncome(page, 'Side job', 400);
  await page.locator('#s-current').click();
  await page.keyboard.press('Control+z');
  await expect(page.locator('#itemsTable')).toContainText('Side job');
  await page.locator('h1').click();
  await page.keyboard.press('Control+z');
  await page.locator('#askYes').click();
  await expect(page.locator('#itemsTable')).not.toContainText('Side job');
  // and Ctrl+Shift+Z puts it back
  await page.locator('h1').click();
  await page.keyboard.press('Control+Shift+z');
  await expect(page.locator('#askTitle')).toHaveText('Redo this change?');
  await page.locator('#askYes').click();
  await expect(page.locator('#itemsTable')).toContainText('Side job');
});

test('the last changes line is small: the newest with Undo next to it, the others fading out', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, [SALARY]);
  for (const [n, a] of [['One', 1], ['Two', 2], ['Three', 3]]) await addIncome(page, n, a);
  const items = page.locator('#recentList .chg');
  await expect(items).toHaveCount(3);
  await expect(items.first().locator('[data-action="undo"]')).toBeVisible();
  const op = k => items.nth(k).evaluate(e => Number(getComputedStyle(e).opacity));
  expect(await op(0)).toBe(1);
  expect(await op(1)).toBeLessThan(1);
  expect(await op(2)).toBeLessThan(await op(1));
  const fs = await items.first().evaluate(e => parseFloat(getComputedStyle(e).fontSize));
  expect(fs).toBeLessThanOrEqual(12.5);
  // Undo sits right after the text, not at the far side
  const t = await items.first().locator('.chg-text').boundingBox(), b = await items.first().locator('[data-action="undo"]').boundingBox();
  expect(b.x - (t.x + t.width)).toBeLessThan(20);
});

test('typing a number in steps makes one change, not one per key', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12, openingCurrent: 100 }, [SALARY]);
  await page.locator('#tab-plan').click();
  for (const v of ['2', '25', '250', '2500']) {
    await page.locator('#s-current').fill(v);
    await page.waitForTimeout(700);   // longer than the save delay, so each step is saved
  }
  await expect(page.locator('#changeList .chg')).toHaveCount(1);
  await expect(page.locator('#changeList .chg-text')).toHaveText('Changed current account from 100 to 2500');
});

test('the last three changes are at the bottom of every page, with a way to see them all', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, [SALARY]);
  for (const [n, a] of [['One', 1], ['Two', 2], ['Three', 3], ['Four', 4]]) await addIncome(page, n, a);
  for (const tab of ['overview', 'months', 'agenda', 'actuals']) {
    await page.locator('#tab-' + tab).click();
    await expect(page.locator('#recentList .chg')).toHaveCount(3);
  }
  await expect(page.locator('#recentList .chg-text').first()).toHaveText('Added income “Four”');
  await page.locator('[data-action="changes-open"]').click();
  await expect(page.locator('#view-plan')).toBeVisible();
  await expect(page.locator('#changesCard')).toBeInViewport();
  await expect(page.locator('#changeList .chg')).toHaveCount(4);
});

// Bug (2026-10-21): the delete popup said "It is removed from your plan" before anything was removed.
test('confirmation popups say what will happen, not what already happened', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, [SALARY]);
  await page.locator('#tab-plan').click();
  await page.locator('#itemsTable [data-action="del"]').click();
  await expect(page.locator('#askBody')).toContainText('This will remove it from your plan');
  await expect(page.locator('#askBody')).not.toContainText('It is removed');
  await page.locator('#askNo').click();
  await page.locator('#resetBtn').click();
  await expect(page.locator('#askBody')).toContainText('This will remove all items');
  await page.locator('#askNo').click();
  await expect(page.locator('#itemsTable')).toContainText('Salary');
});

test('a scenario frames the screen in its color and tints the background', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, [SALARY], { scenarios: [{ id: 'sc1', name: 'Try', color: 'orange', settings: { startMonth: thisMonth(), horizon: 12 }, items: [SALARY] }] });
  const look = () => page.evaluate(() => ({ frame: getComputedStyle(document.body, '::after').borderTopColor, bg: getComputedStyle(document.body).backgroundColor, plan: getComputedStyle(document.documentElement).getPropertyValue('--plan').trim() }));
  const main = await look();
  await page.evaluate(() => { try { localStorage.setItem('money-timeline-scenario-color-tip', 'off'); } catch (e) { /* ignore */ } });
  await page.locator('#planRow [data-plan="sc1"]').click();
  const sc = await look();
  expect(sc.plan).not.toBe('');
  expect(sc.frame).not.toBe(main.frame);
  expect(sc.bg).not.toBe(main.bg);
  await page.locator('#planRow [data-plan="main"]').click();
  expect((await look()).bg).toBe(main.bg);
});

test('any change in the history can be undone on its own, unless it was changed again later', async ({ page, request }) => {
  await usePlan(page, request, { startMonth: thisMonth(), horizon: 12 }, [SALARY]);
  await addIncome(page, 'A', 1);              // 0
  await editAmount(page, 'Salary', 3100);     // 1
  await addIncome(page, 'B', 2);              // 2
  await editAmount(page, 'Salary', 3200);     // 3: changes Salary again, so 1 can't be undone alone
  await addIncome(page, 'C', 3);              // 4
  await expect(page.locator('#changeList .chg').nth(3).locator('[data-action="undo-at"]')).toHaveCount(0);
  await expect(page.locator('#changeList .chg').nth(3).locator('button[disabled]')).toHaveText('Undo');
  // undo "Added B" alone: A, C and the salary stay
  await page.locator('#changeList .chg').nth(2).locator('[data-action="undo-at"]').click();
  await expect(page.locator('#askBody')).toContainText('The 2 changes you made after it stay as they are');
  await page.locator('#askYes').click();
  await expect.poll(async () => (await saved(request)).items.map(i => [i.name, i.amount]).sort(), { timeout: 10000 }).toEqual([['A', 1], ['C', 3], ['Salary', 3200]]);
  await expect(page.locator('#changeList .chg-text').first()).toHaveText('Undid: Added income “B”');
  // and it can be redone
  await page.locator('#recentList [data-action="redo"]').click();
  await page.locator('#askYes').click();
  await expect.poll(async () => (await saved(request)).items.map(i => i.name).sort(), { timeout: 10000 }).toEqual(['A', 'B', 'C', 'Salary']);
});
