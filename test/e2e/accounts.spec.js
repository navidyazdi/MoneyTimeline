// 0.33: several accounts. A second current account with its own items and balance, a warning when it goes below zero
// while the total doesn't, kept after a reload; a plan without accounts stays as it was.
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
const saved = async request => (await request.get('/api/plan')).json();
const ST = () => ({ startMonth: thisMonth(), startDay: 1, horizon: 12, openingCurrent: 2000, openingSavings: 5000 });
const ITEMS = [
  { id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24 },
  { id: 'phone', kind: 'expense', name: 'Phone', amount: 40, day: 5 },
];
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('money-timeline-prefs', JSON.stringify({ tourOffered: true, checkinReminder: false })));
});

test('accounts: add a second current account, pay rent from it, see its own balance and a warning', async ({ page, request }) => {
  await usePlan(page, request, ST(), ITEMS);
  await page.locator('#tab-plan').click();
  // without accounts: the two balance fields, and a way to add one
  await expect(page.locator('#s-current')).toBeVisible();
  await page.locator('#acctBox [data-action="acct-add"][data-type="current"]').click();
  await expect(page.locator('#s-current')).toBeHidden();
  const rows = page.locator('#acctBox .acct-row');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0).locator('.acct-name')).toHaveValue('Current account');
  await expect(rows.nth(0).locator('.acct-bal')).toHaveValue('2,000');
  const joint = rows.nth(1);
  await expect(joint.locator('.acct-name')).toBeFocused();
  await joint.locator('.acct-name').fill('Joint');
  await joint.locator('.acct-bal').fill('300');
  await joint.locator('.acct-bal').press('Tab');
  await expect.poll(async () => ((await saved(request)).settings.accounts || []).map(a => a.name + ':' + a.opening).join(' ')).toBe('Current account:2000 Joint:300 Savings:5000');
  expect((await saved(request)).settings.openingCurrent).toBe(2300);
  // the rent, paid from Joint: the window asks which account
  await page.locator('[data-action="kind"][data-kind="expense"]').click();
  await page.locator('#addBtn').click();
  await page.locator('#f-name').fill('Rent');
  await page.locator('#f-amount').fill('500');
  const acct = page.locator('#f-account');
  await expect(acct.locator('option')).toHaveText(['Current account', 'Joint']);
  await acct.selectOption({ label: 'Joint' });
  await page.locator('#dlgSave').click();
  await expect(page.locator('#itemsTable')).toContainText('Rent');
  await expect(page.locator('#itemsTable tr', { hasText: 'Rent' }).locator('.tag')).toHaveText('Joint');
  const jointId = (await saved(request)).settings.accounts[1].id;
  await expect.poll(async () => ((await saved(request)).items.find(i => i.name === 'Rent') || {}).account).toBe(jointId);
  // Month by month: each current account under the total; Joint goes below zero in the first month, the total doesn't
  const check = async () => {
    await page.locator('#tab-months').click();
    const sub = page.locator('#ledger tr.acct-sub');
    await expect(sub).toHaveCount(2);
    await expect(sub.nth(0).locator('th')).toHaveText('Current account');
    await expect(sub.nth(1).locator('th')).toHaveText('Joint');
    await expect(sub.nth(1).locator('td').nth(0)).toHaveText('−200');
    await expect(sub.nth(1).locator('td').nth(1)).toHaveText('−700');
    await expect(sub.nth(1).locator('td').nth(0)).toHaveClass(/c-warn/);
    await expect(sub.nth(0).locator('td').nth(0)).toHaveText('4,960');
    await expect(page.locator('#ledger tr.sum', { hasText: 'Current account' }).first().locator('td').nth(0)).toHaveText('4,760');
    // the Overview warns about Joint and lists every account
    await page.locator('#tab-overview').click();
    await expect(page.locator('#events')).toContainText('Joint goes below zero');
    await expect(page.locator('#snap .acct-list')).toContainText('Joint');
    await expect(page.locator('#snap .acct-list')).toContainText('Savings');
  };
  await check();
  // a breakdown of Joint's balance adds up
  await page.locator('#tab-months').click();
  await page.locator('#ledger tr.acct-sub').nth(1).locator('td').nth(0).dblclick();
  await expect(page.locator('#askBody')).toContainText('This adds up to the number on screen');
  await expect(page.locator('#askBody')).toContainText('Rent');
  await page.locator('#askYes').click();
  // kept after a reload
  await page.reload();
  await check();
});

test('accounts: a transfer between two current accounts, and removing an account moves its items', async ({ page, request }) => {
  const accounts = [{ id: 'a1', name: 'Personal', type: 'current', opening: 1000 }, { id: 'a2', name: 'Joint', type: 'current', opening: 0 }, { id: 's1', name: 'Savings', type: 'savings', opening: 5000 }];
  await usePlan(page, request, Object.assign(ST(), { accounts }), ITEMS.concat([
    { id: 'rent', kind: 'expense', name: 'Rent', amount: 800, day: 1, account: 'a2' },
    { id: 'tj', kind: 'saving', name: 'To joint', amount: 800, day: 25, toAccount: 'a2' },
  ]));
  await page.locator('#tab-months').click();
  await expect(page.locator('#ledger tr.grp', { hasText: 'Between your accounts' })).toBeVisible();
  // set aside stays empty: moving money between your own accounts isn't saving
  await expect(page.locator('#ledger tr.grp', { hasText: 'Set aside' })).toHaveCount(0);
  await expect(page.locator('#ledger tr.acct-sub').nth(1).locator('td').nth(0)).toHaveText('0');
  // remove Joint: its rent and the transfer move to Personal
  await page.locator('#tab-plan').click();
  await page.locator('#acctBox [data-action="acct-del"][data-id="a2"]').click();
  await expect(page.locator('#askBody')).toContainText('2 items use it. They move to Personal.');
  await page.locator('#askYes').click();
  await expect(page.locator('#acctBox .acct-row')).toHaveCount(2);
  await expect.poll(async () => (await saved(request)).items.find(i => i.id === 'rent').account).toBe('a1');
  const p = await saved(request);
  expect(p.settings.accounts.map(a => a.id)).toEqual(['a1', 's1']);
  expect(p.items.find(i => i.id === 'tj').account).toBeUndefined();
  // the last savings account can't be removed
  await expect(page.locator('#acctBox [data-action="acct-del"][data-id="s1"]')).toBeDisabled();
});

test('accounts: a plan without accounts looks and saves as before', async ({ page, request }) => {
  await usePlan(page, request, ST(), ITEMS);
  await page.locator('#tab-months').click();
  await expect(page.locator('#ledger tr.acct-sub')).toHaveCount(0);
  await expect(page.locator('#ledger tr.sum', { hasText: 'Current account' }).locator('td').nth(0)).toHaveText('4,960');
  await page.locator('#tab-overview').click();
  await expect(page.locator('#snap .acct-list')).toHaveCount(0);
  await page.locator('#tab-plan').click();
  await expect(page.locator('#acctBox .acct-intro')).toBeVisible();
  await page.locator('#s-current').fill('2500');
  await page.locator('#s-current').press('Tab');
  await expect.poll(async () => (await saved(request)).settings.openingCurrent).toBe(2500);
  expect('accounts' in (await saved(request)).settings).toBe(false);
  await page.locator('[data-action="kind"][data-kind="expense"]').click();
  await page.locator('#addBtn').click();
  await expect(page.locator('#f-account')).toHaveCount(0);   // one current account: no question
});

test('accounts: the check-in asks each account, Bank filters by account @phone', async ({ page, request }) => {
  const accounts = [{ id: 'a1', name: 'Personal', type: 'current', opening: 1000 }, { id: 'a2', name: 'Joint', type: 'current', opening: 500 }, { id: 's1', name: 'Savings', type: 'savings', opening: 5000 }];
  const m = thisMonth();
  await usePlan(page, request, Object.assign(ST(), { accounts }), ITEMS, { actuals: { rules: [], txns: [
    { id: 't1', date: m + '-02', amount: -45, name: 'Supermarket', desc: '', cat: '', acct: 'a2' },
    { id: 't2', date: m + '-03', amount: -12, name: 'Coffee bar', desc: '', cat: '' },
  ] } });
  // Month by month on a phone: the accounts under their totals
  await page.locator('#tab-months').click();
  await expect(page.locator('#monthList .ml-sum.sub')).toHaveCount(2);
  await expect(page.locator('#monthList .ml-sum.sub').nth(1)).toContainText('Joint');
  // Bank: one account's transactions
  await page.goto('/#actuals');
  await expect(page.locator('#actualsBody')).toContainText('Coffee bar');
  await page.locator('#actAcct').selectOption({ label: 'Joint' });
  await expect(page.locator('#actualsBody')).toContainText('Supermarket');
  await expect(page.locator('#actualsBody')).not.toContainText('Coffee bar');
  // check-in: one field per account; the sums are saved for older versions
  await page.goto('/#plan');
  await page.locator('#startFold').click();
  await page.locator('#startCard [data-action="checkin"]').click();
  await expect(page.locator('#ckFields input[id^="ck-acct-"]')).toHaveCount(3);
  await expect(page.locator('#ck-cur')).toHaveCount(0);
  await page.locator('#ck-acct-a2').fill('750');
  await page.locator('#ckForm button[type="submit"]').click();
  await expect.poll(async () => (await saved(request)).settings.accounts.find(a => a.id === 'a2').opening).toBe(750);
  const st = (await saved(request)).settings;
  expect(st.openingCurrent).toBe(Math.round((st.accounts[0].opening + 750) * 100) / 100);
});

test('accounts: a bank file is imported for the account you pick', async ({ page, request }) => {
  const accounts = [{ id: 'a1', name: 'Personal', type: 'current', opening: 1000 }, { id: 'a2', name: 'Joint', type: 'current', opening: 500 }, { id: 's1', name: 'Savings', type: 'savings', opening: 5000 }];
  await usePlan(page, request, Object.assign(ST(), { accounts }), ITEMS);
  await page.locator('#tab-actuals').click();
  const d = new Date(), day = pad(d.getDate()) + '-' + pad(d.getMonth() + 1) + '-' + d.getFullYear();
  await page.locator('#csvFile').setInputFiles({ name: 'joint.csv', mimeType: 'text/csv', buffer: Buffer.from(`Date;Amount;Description\n${day};-23,50;Bakery\n`) });
  await expect(page.locator('#csvMine')).toBeVisible();
  await page.locator('#csvMine').selectOption({ label: 'Joint' });
  await page.locator('[data-action="csv-import"]').click();
  await expect.poll(async () => ((await saved(request)).actuals.txns[0] || {}).acct).toBe('a2');
});
