// Loose ends of 0.33–0.37: page tours for Bills, Purchases and the Month in review window (every step fits, also on a
// phone), each account on the balance chart, the Bank page before your plan starts, and small bugs found trying the
// new features in English, Dutch and Persian.
const { test, expect } = require('./fixtures');

const pad = n => String(n).padStart(2, '0');
const now = new Date(), ym = d => d.getFullYear() + '-' + pad(d.getMonth() + 1);
const mo = k => ym(new Date(now.getFullYear(), now.getMonth() + k, 1));
const THIS = mo(0);
const payload = (settings, items, extra) => Object.assign({ app: 'money-timeline', version: 2, fileId: 'f-e2e', savedAt: new Date().toISOString(), settings, items, scenarios: [], actuals: { txns: [], rules: [] } }, extra || {});
async function usePlan(page, request, settings, items, extra) {
  const r = await request.put('/api/plan', { data: payload(settings, items, extra) });
  expect(r.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.locator('#sync .st-text')).not.toHaveText('Connecting…');
}
const usePrefs = (page, lang, more) => page.addInitScript(p => { if (!localStorage.getItem('money-timeline-prefs')) localStorage.setItem('money-timeline-prefs', JSON.stringify(p)); localStorage.setItem('money-timeline-fullscreen-tip', String(Date.now() + 864e5)); }, Object.assign({ tourOffered: true, language: lang || 'en', checkinReminder: false, updateCheck: false }, more || {}));
const ACCTS = [{ id: 'a1', name: 'Mine', type: 'current', opening: 1500 }, { id: 'a2', name: 'Joint', type: 'current', opening: 800 }, { id: 'a3', name: 'Savings', type: 'savings', opening: 4000 }, { id: 'a4', name: 'Holiday pot', type: 'savings', opening: 600 }];
const ST = o => Object.assign({ startMonth: mo(-2), startDay: 1, horizon: 24, openingCurrent: 2300, openingSavings: 4600, buffer: 500 }, o || {});
const ITEMS = [
  { id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 24 },
  { id: 'rent', kind: 'expense', name: 'Rent', amount: 1200, day: 1, category: 'Housing' },
  { id: 'net', kind: 'expense', name: 'Netflix', amount: 13.99, day: 20, category: 'Subscriptions' },
  { id: 'ins', kind: 'expense', name: 'Car insurance', amount: 480, every: 12, start: mo(2), day: 14, category: 'Car & transport' },
  { id: 'groc', kind: 'expense', name: 'Groceries', amount: 400, category: 'Groceries' },
  { id: 'tv', kind: 'once', dir: 'out', name: 'Television', amount: 650, month: THIS, day: 1, category: 'Furniture & home', purchase: { store: 'Screen Shop', warrantyUntil: mo(24) + '-01', returnBy: mo(1) + '-01' } },
];
const tx = (id, date, amount, name, cat) => ({ id, date, amount, name, desc: '', cat: cat || '' });
const TXNS = [tx('r1', mo(-1) + '-01', -1200, 'RENT', 'Housing'), tx('g1', mo(-1) + '-08', -380, 'Supermarket', 'Groceries'), tx('s1', mo(-1) + '-24', 3000, 'Employer', 'Income'),
  tx('r0', mo(-4) + '-01', -1200, 'RENT', 'Housing'), tx('g0', mo(-4) + '-08', -350, 'Supermarket', 'Groceries')];
const setup = (page, request, o) => usePlan(page, request, ST(o && o.st), ITEMS, { actuals: { txns: TXNS, rules: [] } });

// every step of the tour that is open: the box on screen, under the header, not over the part it is about
async function walkTour(page, title) {
  await expect(page.locator('#tourBox .tour-part')).toContainText(title);
  const seen = [];
  for (let k = 0; k < 12; k++) {
    await page.waitForTimeout(300);
    const m = await page.evaluate(() => {
      const b = document.getElementById('tourBox').getBoundingClientRect(), s = document.getElementById('tourSpot').style;
      const head = document.querySelector('header.top').getBoundingClientRect().bottom, inDlg = !!document.getElementById('tourBox').closest('dialog');
      const sp = { l: parseFloat(s.left), t: parseFloat(s.top), w: parseFloat(s.width), h: parseFloat(s.height) };
      const overlap = sp.w > 0 && !(b.right <= sp.l || b.left >= sp.l + sp.w || b.bottom <= sp.t || b.top >= sp.t + sp.h);
      return { title: document.getElementById('tourTitle').textContent, lit: sp.w > 0, overlap, onScreen: b.top >= 0 && b.bottom <= innerHeight + 1 && b.left >= 0 && b.right <= innerWidth + 1, underHeader: inDlg || b.top >= head - 1, spotFits: sp.h <= innerHeight };
    });
    seen.push(m.title);
    expect(m, m.title).toMatchObject({ lit: true, overlap: false, onScreen: true, underHeader: true, spotFits: true });
    const next = page.locator('#tourBox [data-tour="next"]');
    const last = (await next.textContent()).trim() === 'Done';
    const step = await page.locator('#tourBox .tour-part').textContent();
    await next.click();
    if (last) break;
    await expect(page.locator('#tourBox .tour-part')).not.toHaveText(step);
  }
  await expect(page.locator('#tourBox')).toBeHidden();
  return seen;
}
const startBills = async (page, phone) => {
  await page.evaluate(() => { location.hash = '#bills'; });
  if (phone) { await page.locator('#tabMore').click(); await page.locator('.menu [data-action="page-tour"]').click(); }
  else { await expect(page.locator('#pageTourBtn')).toBeVisible(); await page.locator('#pageTourBtn').click(); }
};
const startPurchases = async (page, phone) => {
  await page.evaluate(() => { location.hash = '#plan'; });
  await page.locator('#kindTabs [data-kind="purchases"]').click();
  if (phone) { await page.locator('#tabMore').click(); await page.locator('.menu [data-action="page-tour"]').click(); }
  else { await page.locator('#pageTourBtn').click(); }
};
const startReview = async page => {
  await page.locator('#reviewCard [data-action="review-open"]').click();
  await expect(page.locator('#reviewDlg')).toBeVisible();
  await page.locator('#reviewDlg [data-action="tour"][data-tour-id="review"]').click();
};

for (const phone of [false, true]) {
  const tag = phone ? ' @phone' : '';
  test(`tour of Bills: from Show me around, every step fits${tag}`, async ({ page, request }) => {
    await usePrefs(page); await setup(page, request);
    await startBills(page, phone);
    expect(await walkTour(page, 'Tour: Bills')).toEqual(['One month at a time', 'What you pay', 'By the day they are due', 'Subscriptions', 'Not every month']);
    expect(await page.evaluate(() => location.hash)).toBe('#bills');
  });
  test(`tour of Purchases: Show me around on Income & costs, Purchases is its own tour; every step fits${tag}`, async ({ page, request }) => {
    await usePrefs(page); await setup(page, request);
    await startPurchases(page, phone);
    expect(await walkTour(page, 'Tour: Purchases')).toEqual(['Add a purchase', 'Your purchases', 'Receipts', 'Warranty and returns']);
    await expect(page.locator('#purchPanel')).toBeVisible();
  });
  test(`tour of the Month in review window: started in the window, every step fits and the window stays open${tag}`, async ({ page, request }) => {
    await usePrefs(page); await setup(page, request);
    await startReview(page);
    expect(await walkTour(page, 'Tour: Month in review')).toEqual(['The answer first', 'The numbers', 'Where the money went', 'What’s next', 'Other months']);
    await expect(page.locator('#reviewDlg')).toBeVisible();
  });
}

test('Show me around follows the sub-tab of Income & costs: Purchases has its own tour, the other lists part 1', async ({ page, request }) => {
  await usePrefs(page); await setup(page, request);
  await page.evaluate(() => { location.hash = '#plan'; });
  const btn = page.locator('#pageTourBtn');
  await page.locator('#kindTabs [data-kind="purchases"]').click();
  await expect(btn).toHaveClass(/is-new/);
  await btn.click();
  await expect(page.locator('#tourBox .tour-part')).toContainText('Tour: Purchases');
  await page.locator('#tourBox [data-tour="end"]').click();
  await expect(btn).not.toHaveClass(/is-new/);
  await page.locator('#kindTabs [data-kind="income"]').click();
  await expect(btn).toHaveClass(/is-new/);   // part 1 wasn't taken yet
  await btn.click();
  await expect(page.locator('#tourBox .tour-part')).toContainText('Part 1');
});

test('the new tours are listed under About, and work in Dutch', async ({ page, request }) => {
  await usePrefs(page, 'nl'); await setup(page, request);
  await page.evaluate(() => { location.hash = '#about'; });
  for (const id of ['bills', 'purchases', 'review']) await expect(page.locator(`.tour-card [data-tour-id="${id}"]`)).toBeVisible();
  await expect(page.locator('.tour-card [data-tour-id="bills"]')).toHaveText('Rondleiding: Rekeningen');
  // the Month in review tour from About opens the window itself
  await page.locator('.tour-card [data-tour-id="review"]').click();
  await expect(page.locator('#reviewDlg')).toBeVisible();
  await expect(page.locator('#tourTitle')).toHaveText('Eerst het antwoord');
});

test('Each account on the balance chart: every account of a kind with more than one gets its own line and tooltip row; remembered', async ({ page, request }) => {
  await usePrefs(page); await setup(page, request, { st: { accounts: ACCTS } });
  const chart = page.locator('#balChart'), legend = page.locator('#balLegend');
  await chart.scrollIntoViewIfNeeded();
  const lines = () => chart.locator('svg > path[fill="none"]');
  await expect(legend).toContainText('Current account');
  const each = legend.locator('#balEach');
  await expect(each).not.toBeChecked();
  await expect(lines()).toHaveCount(3);   // total, current, savings
  await each.check();
  await expect(lines()).toHaveCount(5);
  await expect(legend).not.toContainText('Current account');
  for (const n of ['Mine', 'Joint', 'Savings', 'Holiday pot']) await expect(legend).toContainText(n);
  await expect(chart.locator('svg > path[stroke-dasharray]')).toHaveCount(2);   // Joint and Holiday pot: dashed
  // the tooltip: a row for each account, and they add up to the total
  const box = await chart.locator('#balHit').boundingBox();
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2);
  const tip = page.locator('#tip');
  await expect(tip).toBeVisible();
  for (const n of ['Total', 'Mine', 'Joint', 'Savings', 'Holiday pot']) await expect(tip).toContainText(n);
  await page.reload();
  await expect(page.locator('#sync .st-text')).not.toHaveText('Connecting…');
  await expect(page.locator('#balEach')).toBeChecked();
  await expect(lines()).toHaveCount(5);
});

test('Each account is only offered with more than one account of a kind', async ({ page, request }) => {
  await usePrefs(page, 'en', { balEach: true }); await setup(page, request);
  await page.locator('#balChart').scrollIntoViewIfNeeded();
  await expect(page.locator('#balLegend')).toContainText('Savings');
  await expect(page.locator('#balEach')).toHaveCount(0);
  await expect(page.locator('#balChart svg > path[fill="none"]')).toHaveCount(3);
});

test('Bank: a month before your plan starts is compared with your items as they are now', async ({ page, request }) => {
  await usePrefs(page); await setup(page, request);
  await page.evaluate(() => { location.hash = '#actuals'; });
  await page.locator('#actMonth').selectOption(mo(-4));
  const body = page.locator('#actualsBody');
  await expect(body).toContainText('This month is before your plan starts');
  await expect(body).not.toContainText('outside your plan');
  const row = body.locator('table.items tbody tr', { hasText: 'Housing' });
  await expect(row.locator('td').nth(1)).toHaveText('€1,200');   // planned
  await expect(row.locator('td').nth(3)).toHaveText('€1,200');   // actual
  await expect(body.locator('tfoot tr', { hasText: 'Income' }).locator('td').nth(1)).toHaveText('€3,000');
  // a month in the plan: no note
  await page.locator('#actMonth').selectOption(mo(-1));
  await expect(body).not.toContainText('before your plan starts');
});

// found 2026-12-17: a text box's placeholder was never translated (the purchase's notes stayed English in Dutch)
test('Dutch: the notes of a purchase have a Dutch placeholder', async ({ page, request }) => {
  await usePrefs(page, 'nl'); await setup(page, request);
  await page.evaluate(() => { location.hash = '#plan'; });
  await page.locator('#kindTabs [data-kind="purchases"]').click();
  await page.locator('#purchPanel .editor-head [data-action="purchase-add"]').click();
  await expect(page.locator('#f-notes')).toHaveAttribute('placeholder', 'Serienummer, maat, kleur, wat er is afgesproken');
});

// found 2026-12-17: folded Starting point on a phone said "Current €2,300 · … · Buffer €500" in Dutch and Persian,
// and the accounts under the balance ran together without spaces around the dots ("Joint −€2,800·Savings")
for (const lang of ['nl', 'fa']) {
  test(`phone, ${lang}: Starting point folded is in your language @phone`, async ({ page, request }) => {
    await usePrefs(page, lang); await setup(page, request, { st: { accounts: ACCTS } });
    await page.evaluate(() => { location.hash = '#plan'; });
    const sum = page.locator('#startSum');
    await expect(sum).toBeVisible();
    await expect(sum).toContainText(lang === 'nl' ? 'Veiligheidsbuffer' : 'ذخیرهٔ احتیاطی');
    const text = await sum.textContent();
    if (lang === 'fa') expect(text.replace(/EUR/g, '')).not.toMatch(/[A-Za-z]{3,}/);
    else expect(text).not.toMatch(/\b(Current|Savings|accounts|Buffer)\b/);
  });
}
test('phone: the accounts under the balance have a space on each side of the dots @phone', async ({ page, request }) => {
  await usePrefs(page); await setup(page, request, { st: { accounts: ACCTS } });
  const items = page.locator('#snap .acct-list .acct-item');
  await expect(items).toHaveCount(4);
  const gap = await page.locator('#snap .acct-list').evaluate(el => {
    const it = el.querySelectorAll('.acct-item'), a = it[0].getBoundingClientRect(), b = it[1].getBoundingClientRect();
    return Math.abs(a.top - b.top) < 2 ? b.left - a.right : null;
  });
  if (gap != null) expect(gap).toBeGreaterThan(8);   // " · " between them, not "·"
});

// found 2026-12-17: in Persian the balance chart's labels were placed right to left: the amounts at the end of the
// lines sat on the lines, the amounts of the axis on the chart, and the month names ran into each other
test('phone, Persian: the balance chart keeps its labels clear of the lines and of each other @phone', async ({ page, request }) => {
  await usePrefs(page, 'fa'); await setup(page, request, { st: { accounts: ACCTS } });
  const chart = page.locator('#balChart');
  await chart.scrollIntoViewIfNeeded();
  const m = await chart.evaluate(el => {
    const svg = el.querySelector('svg'), plotRight = svg.querySelector('#balHit').getBoundingClientRect().right - 6;
    const plotLeft = svg.querySelector('#balHit').getBoundingClientRect().left + 6;
    const texts = Array.from(svg.querySelectorAll('text')).map(t => ({ t: t.textContent.replace(/[\u2066-\u2069]/g, ''), r: t.getBoundingClientRect() }));
    const axis = texts.filter(x => x.r.top > svg.getBoundingClientRect().bottom - 24).sort((a, b) => a.r.left - b.r.left);
    const clash = axis.slice(1).filter((x, k) => x.r.left < axis[k].r.right).map(x => x.t);
    const ends = texts.filter(x => /K$|^€/.test(x.t) && x.r.left > plotRight - 40 && x.r.top < svg.getBoundingClientRect().bottom - 24);
    const yAxis = texts.filter(x => x.r.right <= plotLeft + 2 && x.r.left < plotLeft);
    return { clash, axisN: axis.length, endsLeft: ends.map(x => x.r.left - plotRight), yInside: texts.filter(x => /^€/.test(x.t) && x.r.left < plotLeft && x.r.right > plotLeft + 2).map(x => x.t), yN: yAxis.length };
  });
  expect(m.axisN).toBeGreaterThan(1);
  expect(m.clash).toEqual([]);
  expect(m.endsLeft.length).toBeGreaterThan(0);
  for (const d of m.endsLeft) expect(d).toBeGreaterThan(0);   // to the right of the last point
  expect(m.yInside).toEqual([]);   // the amounts of the axis end before the chart starts
});

// found 2026-12-17: the check-in window put your account names through the translation (an account called
// "Savings" became "Spaarrekening"), and the countdown for screen readers stayed English
test('Dutch: the check-in window shows your account names as you typed them', async ({ page, request }) => {
  await usePrefs(page, 'nl'); await setup(page, request, { st: { accounts: ACCTS } });
  await page.evaluate(() => { location.hash = '#plan'; });
  const btn = page.locator('#view-plan [data-action="checkin"]').first();
  await expect(btn).toBeVisible();
  await btn.click();
  const dlg = page.locator('dialog[open]');
  await expect(dlg.locator('label[for="ck-acct-a3"] > span')).toHaveText('Savings');
  await expect(dlg.locator('label[for="ck-acct-a2"] > span')).toHaveText('Joint');
  // found the same day: "Matches the plan" (with a capital) had no translation
  await expect(dlg.locator('label[for="ck-acct-a3"] small')).toContainText('Klopt met het plan');
});

// found 2026-12-17: in Persian a negative amount in a field read 2,800− (the minus after it)
test('phone, Persian: amounts you type read left to right, the minus in front @phone', async ({ page, request }) => {
  await usePrefs(page, 'fa'); await setup(page, request, { st: { accounts: ACCTS.map(a => a.id === 'a2' ? Object.assign({}, a, { opening: -200 }) : a) } });
  await page.evaluate(() => { location.hash = '#plan'; });
  await page.locator('#startFold').click();
  const bal = page.locator('#acctBox .acct-row[data-id="a2"] .acct-bal');
  await expect(bal).toHaveValue('-200');
  expect(await bal.evaluate(el => getComputedStyle(el).direction)).toBe('ltr');
  // the minus is drawn on the left of the digits
  const leftOfDigits = await bal.evaluate(el => {
    const r = document.createRange(), t = document.createElement('span');
    const cs = getComputedStyle(el); t.style.cssText = `font:${cs.font};direction:${cs.direction};unicode-bidi:plaintext;position:absolute;visibility:hidden;white-space:pre`;
    t.textContent = el.value; document.body.appendChild(t);
    r.setStart(t.firstChild, 0); r.setEnd(t.firstChild, 1); const minus = r.getBoundingClientRect();
    r.setStart(t.firstChild, 1); r.setEnd(t.firstChild, 2); const digit = r.getBoundingClientRect();
    t.remove(); return minus.left < digit.left;
  });
  expect(leftOfDigits).toBe(true);
});

test('Dutch: the countdown of a return window is spoken in Dutch', async ({ page, request }) => {
  await usePrefs(page, 'nl');
  const d = new Date(); d.setDate(d.getDate() + 2);
  const iso = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  await usePlan(page, request, ST(), [{ id: 'tv', kind: 'once', dir: 'out', name: 'Television', amount: 650, month: THIS, day: 1, purchase: { returnBy: iso } }], { actuals: { txns: TXNS, rules: [] } });
  const sr = page.locator('#countdownCard .cd-sr').first();
  await expect(sr).toHaveCount(1);
  await expect(sr).toHaveText(/^\d+ dag(en)? \d+ uur \d+ minu(ut|ten)$/);
});
