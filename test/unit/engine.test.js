// Unit tests for the calculation engine. Run: node --test "test/unit/*.test.js"
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../../src/engine.js');
const { reference, monthOf } = require('./reference.js');

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= (tol == null ? 0.01 : tol), `${msg || ''} expected ${b}, got ${a}`);
const plan = (s, items) => { const st = E.normSettings(s, new Date(2026, 9, 20)); return { st, items, c: E.compute(st, items) }; };

// A plan with a bit of everything that the independent reference model understands
const RICH = [
  { id: 'sal', kind: 'income', name: 'Salary', amount: 4200, day: 24, weekend: 'before', growth: 2, growthMonth: 1 },
  { id: 'side', kind: 'income', name: 'Side job', amount: 600, every: 3, start: '2026-11', end: '2027-11' },
  { id: 'rent', kind: 'expense', name: 'Rent', amount: 1450, day: 1, growth: 3, growthMonth: 7 },
  { id: 'groc', kind: 'expense', name: 'Groceries', amount: 650 },
  { id: 'ins', kind: 'expense', name: 'Car insurance', amount: 480, every: 12, start: '2027-03' },
  { id: 'mrb', kind: 'expense', name: 'Car tax', amount: 98, growthMonth: 1, growth: 4, yearAmounts: [{ year: 2026, amount: 98 }, { year: 2027, amount: 104 }] },
  { id: 'gem', kind: 'expense', name: 'Municipal taxes', amount: 85, payMonths: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11], growth: 5, growthMonth: 1 },
  { id: 'sv', kind: 'saving', name: 'To savings', amount: 300, day: 25 },
  { id: 'car', kind: 'loan', name: 'Car loan', mode: 'balance', balance: 12000, rate: 5.9, payment: 350, day: 28 },
  { id: 'stu', kind: 'loan', name: 'Study loan', mode: 'linear', balance: 9000, rate: 2.5, start: '2026-10', end: '2029-09' },
  { id: 'ex', kind: 'loan', name: 'Extra paid', mode: 'balance', balance: 5000, rate: 7, payment: 150, extraMonthly: 50 },
  { id: 'fr', kind: 'debt', name: 'Friend', amount: 1200, plan: 'split', month: '2027-01', parts: 4 },
  { id: 'tax', kind: 'debt', name: 'Tax office', amount: 900, plan: 'lump', month: '2027-05' },
  { id: 'bonus', kind: 'once', name: 'Bonus', dir: 'in', amount: 2500, month: '2026-12' },
  { id: 'sofa', kind: 'once', name: 'Sofa', dir: 'out', amount: 1800, month: '2027-02', account: 'savings' },
  { id: 'trip', kind: 'goal', name: 'Japan trip', target: 4000, have: 500, deadline: '2027-09' },
  { id: 'off', kind: 'expense', name: 'Switched off', amount: 999, active: false },
];
const RICH_SETTINGS = { startMonth: '2026-10', startDay: 1, horizon: 48, openingCurrent: 3200, openingSavings: 8000 };

test('engine matches the independent reference model month by month', () => {
  const { st, c } = plan(RICH_SETTINGS, RICH);
  const ref = reference(st, RICH);
  ref.forEach((r, i) => {
    near(c.current[i], r.cur, 0.01, `current, month ${i}:`);
    near(c.savings[i], r.sav, 0.01, `savings, month ${i}:`);
    near(c.total[i], r.total, 0.01, `total, month ${i}:`);
    near(c.totalIn[i], r.inn, 0.01, `money in, month ${i}:`);
    near(c.totalOut[i], r.spent, 0.01, `money out, month ${i}:`);
  });
});

test('reference agrees for every opening month of the year', () => {
  for (let mo = 1; mo <= 12; mo++) {
    const s = Object.assign({}, RICH_SETTINGS, { startMonth: '2027-' + String(mo).padStart(2, '0'), horizon: 36 });
    const items = RICH.map(it => Object.assign({}, it, it.kind === 'loan' && it.mode === 'linear' ? { start: s.startMonth, end: '2030-06' } : {}));
    const { st, c } = plan(s, items);
    reference(st, items).forEach((r, i) => near(c.total[i], r.total, 0.01, `start ${s.startMonth}, month ${i}:`));
  }
});

test('invariants: totals, accounts, day view and rows agree', () => {
  const items = RICH.concat([
    { id: 'pot', kind: 'expense', name: 'Travel pot', amount: 200, pot: true },
    { id: 'potsp', kind: 'once', name: 'Weekend away', dir: 'out', amount: 450, month: '2027-04', day: 12, account: 'pot:pot' },
    { id: 'bd', kind: 'event', name: 'Birthday', type: 'birthday', start: '2026-12-03', repeat: 'yearly', cost: 150 },
  ]);
  for (const sd of [1, 9, 20, 31]) {
    const { c } = plan(Object.assign({}, RICH_SETTINGS, { startDay: sd, pots: { pot: 120 } }), items);
    for (let i = 0; i < c.H; i++) {
      const prev = i === 0 ? c.openTotal : c.total[i - 1];
      near(c.total[i] - prev, c.totalIn[i] - c.totalOut[i], 0.01, `flow, start day ${sd}, month ${i}:`);
      near(c.total[i], c.current[i] + c.savings[i] + c.potTotal[i], 0.01, 'accounts add up:');
      const run = E.runningFor(c, i);
      near(E.balanceAt(run, run.dim).total, c.total[i], 0.01, `day view ends on month end, month ${i}:`);
      const sumIn = c.rows.filter(r => r.group === 'income' || r.group === 'extra').reduce((a, r) => a + r.values[i], 0);
      near(sumIn, c.totalIn[i], 0.01, 'rows in:');
    }
  }
});

test('known answers worked out by formula', () => {
  const S = E.mIdx('2030-01');
  const ann = E.loanSchedule({ mode: 'balance', balance: 10000, rate: 6, payment: 193.33, start: '2030-01' }, S, 120);
  assert.equal(ann.endMi - S + 1, 60, 'fixed payment 193.33 on 10,000 at 6% takes 60 months');
  // closed form for the number of annuity payments: n = -ln(1 - rB/P) / ln(1 + r)
  const r = 0.05 / 12, B = 20000, P = 400;
  const ann2 = E.loanSchedule({ mode: 'balance', balance: B, rate: 5, payment: P, start: '2030-01' }, S, 200);
  assert.equal(ann2.endMi - S + 1, Math.ceil(-Math.log(1 - r * B / P) / Math.log(1 + r)));
  const lin = E.loanSchedule({ mode: 'linear', balance: 12000, rate: 5, start: '2030-01', end: '2030-12' }, S, 24);
  near(lin.totalInterest, 12000 * 0.05 / 12 * 13 / 2, 0.01, 'linear interest = B·r·(n+1)/2');
  near(lin.pay[0], 1000 + 50, 0.01, 'linear first payment');
  const io = E.loanSchedule({ mode: 'interest', balance: 50000, rate: 3, start: '2030-01', end: '2031-12' }, S, 36);
  near(io.pay[0], 125); near(io.pay[23], 50125);
  const until = E.loanSchedule({ mode: 'until', payment: 250, start: '2030-01', end: '2030-10' }, S, 24);
  assert.equal(until.startBal, 2500); assert.equal(until.endMi, E.mIdx('2030-10'));
  const gr = E.recurAmounts({ amount: 1000, every: 1, start: '2030-01', growth: 3, growthMonth: 7 }, S, 36);
  near(gr.vals[5], 1000, 0.001); near(gr.vals[6], 1030, 0.001); near(gr.vals[18], 1060.9, 0.001);
  assert.equal(E.dayIn({ day: 24, weekend: 'before' }, E.mIdx('2026-10')), 23, 'Sat 24 Oct 2026 -> Fri 23');
  assert.equal(E.dayIn({ day: 24, weekend: 'after' }, E.mIdx('2026-10')), 26, 'Sat 24 Oct 2026 -> Mon 26');
  assert.equal(E.dayIn({ day: 31 }, E.mIdx('2027-02')), 28, 'the 31st lands on the last day of February');
  const dbt = E.debtSchedule({ amount: 1200, plan: 'split', month: '2030-02', parts: 4 }, S, 12);
  assert.deepEqual(dbt.pay.slice(0, 6), [0, 300, 300, 300, 300, 0]);
});

test('yearly amounts: known amounts per year, then the yearly increase', () => {
  const S = E.mIdx('2026-10');
  const it = { amount: 98, growth: 4, growthMonth: 1, yearAmounts: [{ year: 2026, amount: 98 }, { year: 2027, amount: 104 }] };
  near(E.amountAt(it, E.mIdx('2026-12'), S), 98);
  near(E.amountAt(it, E.mIdx('2027-01'), S), 104);
  near(E.amountAt(it, E.mIdx('2028-01'), S), 108.16);
  near(E.amountAt(it, E.mIdx('2029-06'), S), 104 * 1.04 * 1.04);
  // health insurance known for next year only: today's amount until January, the known amount after
  const zv = { amount: 152, growthMonth: 1, yearAmounts: [{ year: 2027, amount: 161.5 }] };
  near(E.amountAt(zv, E.mIdx('2026-11'), S), 152);
  near(E.amountAt(zv, E.mIdx('2027-02'), S), 161.5);
  near(E.amountAt(zv, E.mIdx('2031-02'), S), 161.5, 0.001, 'no increase set: stays at the last known amount');
});

test('specific payment months: paid in those months only, averaged per month', () => {
  const S = E.mIdx('2027-01');
  const r = E.recurAmounts({ amount: 85, payMonths: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11] }, S, 12);
  assert.deepEqual(r.vals.map(v => v ? 1 : 0), [0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0]);
  near(r.perMonthAt(S), 85 * 10 / 12);
  const q = E.recurAmounts({ amount: 300, every: 3, start: '2027-02' }, S, 12);
  near(q.perMonthAt(S + 1), 100);
});

test('the safety buffer is only a warning: it never changes any amount', () => {
  const a = plan(Object.assign({}, RICH_SETTINGS, { buffer: 0 }), RICH).c;
  const b = plan(Object.assign({}, RICH_SETTINGS, { buffer: 25000 }), RICH).c;
  assert.deepEqual(a.total, b.total);
  assert.deepEqual(a.current, b.current);
  assert.ok(b.belowCount > 0 && a.belowCount === 0, 'months below the buffer are counted');
  assert.ok(b.events.some(e => e.type === 'below'), 'a warning is raised');
});

test('a plan starting mid-month only counts what is still to come', () => {
  // October has 31 days; starting on the 16th leaves 16 days
  const { c } = plan({ startMonth: '2026-10', startDay: 16, horizon: 12, openingCurrent: 1000 }, [
    { id: 'g', kind: 'expense', name: 'Groceries', amount: 620 },
    { id: 'early', kind: 'expense', name: 'Paid already', amount: 100, day: 5 },
    { id: 'late', kind: 'income', name: 'Salary', amount: 3000, day: 24 },
  ]);
  near(c.totalOut[0], 620 * 16 / 31);
  near(c.totalIn[0], 3000);
  near(c.totalOut[1], 720);
});

test('month details of a mid-month first month: each item keeps its whole amount next to the part still to come', () => {
  // bug found 2026-11-03: a 20 water bill showed as 19 in the month details of a plan starting on 2 Nov
  const { c } = plan({ startMonth: '2026-11', startDay: 2, horizon: 12, openingCurrent: 1000 }, [
    { id: 'w', kind: 'expense', name: 'Water', amount: 20, category: 'Utilities' },
    { id: 'i', kind: 'expense', name: 'Insurance', amount: 120, day: 28 },
    { id: 'p', kind: 'income', name: 'Salary', amount: 3000 },
  ]);
  const row = (run, id) => run.rows.find(e => e.item.id === id);
  const nov = E.runningFor(c, 0);
  near(row(nov, 'w').full, 20);
  near(row(nov, 'w').amt, 20 * 29 / 30);
  near(row(nov, 'i').full, 120); near(row(nov, 'i').amt, 120);
  near(row(nov, 'p').full, 3000); near(row(nov, 'p').amt, 3000);
  near(c.totalOut[0], 20 * 29 / 30 + 120);   // the totals still count only what is to come
  const dec = E.runningFor(c, 1);
  near(row(dec, 'w').full, 20); near(row(dec, 'w').amt, 20);
});

test('money going out without a day: on the 1st by default, or at the end of the month when chosen', () => {
  // bug found 2026-11-03: with bills that go out around payday, the 3rd of the month showed every bill already paid,
  // and a plan starting on the 3rd left those bills out of the first month altogether
  const items = [
    { id: 's', kind: 'income', name: 'Salary', amount: 3000 },
    { id: 'r', kind: 'expense', name: 'Rent', amount: 1200, spread: false },
    { id: 'l', kind: 'loan', name: 'Car', balance: 5000, rate: 0, payment: 250 },
  ];
  assert.equal(E.normSettings({}).noDayOut, 'first');
  assert.equal(E.normSettings({ noDayOut: 'last' }).noDayOut, 'last');
  assert.equal(E.normSettings({ noDayOut: 'whenever' }).noDayOut, 'first');
  const first = plan({ startMonth: '2026-11', horizon: 3, openingCurrent: 1500 }, items).c;
  const last = plan({ startMonth: '2026-11', horizon: 3, openingCurrent: 1500, noDayOut: 'last' }, items).c;
  near(E.balanceAt(E.runningFor(first, 0), 3).cur, 1500 - 1200 - 250);
  near(E.balanceAt(E.runningFor(last, 0), 3).cur, 1500);
  near(last.current[0], first.current[0]);   // the month ends the same
  // a plan that starts on the 3rd: at the end of the month, rent and the loan still count in November
  const late3 = plan({ startMonth: '2026-11', startDay: 3, horizon: 3, openingCurrent: 1500, noDayOut: 'last' }, items).c;
  near(late3.totalOut[0], 1200 + 250);
  near(late3.current[0], 1500 + 3000 - 1200 - 250);
  near(E.loanBalanceAt(late3, items[2], '2026-11-10'), 5000);   // not paid yet on the 10th
  const first3 = plan({ startMonth: '2026-11', startDay: 3, horizon: 3, openingCurrent: 1500 }, items).c;
  near(first3.totalOut[0], 0);   // on the 1st: already paid before the balances were taken
});

test('groceries without a day are spent evenly, day by day', () => {
  const { c } = plan({ startMonth: '2026-11', horizon: 12, openingCurrent: 2000 }, [{ id: 'g', kind: 'expense', name: 'Groceries', amount: 1200 }]);
  const run = E.runningFor(c, 0);  // November: 30 days, so 40 a day
  near(2000 - E.balanceAt(run, 1).total, 40);
  near(2000 - E.balanceAt(run, 15).total, 600);
  near(E.balanceAt(run, 30).total, 800);
});

test('loans: a mortgage left out of debt totals still costs money; loans that never end add no interest', () => {
  const { c } = plan({ startMonth: '2026-10', horizon: 24 }, [
    { id: 'm', kind: 'loan', name: 'Mortgage', balance: 300000, rate: 3.8, payment: 1400, excludeDebt: true },
    { id: 'n', kind: 'loan', name: 'Never ends', balance: 10000, rate: 12, payment: 50 },
  ]);
  assert.ok(c.debtExcluded.some(it => it.id === 'm'));
  assert.ok(!c.debtLines.some(d => d.item.id === 'm'));
  near(c.T.loans[0], 1450);
  assert.equal(c.interestToGo, 0, 'a loan that is never paid off has no total interest');
  assert.equal(c.debtFree, null);
});

test('goals: a deadline already passed sets nothing aside; spending a goal takes it from savings', () => {
  const past = plan({ startMonth: '2026-10', horizon: 12 }, [{ id: 'g', kind: 'goal', target: 1000, have: 200, deadline: '2026-05' }]).c;
  assert.equal(past.T.saved.reduce((a, v) => a + v, 0), 0);
  const spend = plan({ startMonth: '2026-10', horizon: 12, openingSavings: 0 }, [{ id: 'g', kind: 'goal', target: 1200, deadline: '2027-09', spend: true }]).c;
  near(spend.T.saved[0], 100);
  near(spend.savings[11], 0, 0.01, 'saved up, then spent in the deadline month');
});

test('agenda events with a cost count as spending on their date', () => {
  const { c } = plan({ startMonth: '2026-10', horizon: 24 }, [{ id: 'b', kind: 'event', name: 'Birthday', type: 'birthday', start: '2020-12-03', repeat: 'yearly', cost: 150 }]);
  near(c.totalOut[2], 150); near(c.totalOut[14], 150); near(c.totalOut[3], 0);
  const off = plan({ startMonth: '2026-10', horizon: 24 }, [{ id: 'b', kind: 'event', start: '2026-12-03', cost: 150, countCost: false }]).c;
  near(off.totalOut[2], 0);
});

test('budget pots keep what is not spent', () => {
  const { c } = plan({ startMonth: '2027-01', horizon: 12, openingCurrent: 5000, pots: { p: 100 } }, [
    { id: 'p', kind: 'expense', name: 'Furniture', amount: 150, pot: true },
    { id: 'x', kind: 'once', name: 'Chair', dir: 'out', amount: 400, month: '2027-03', account: 'pot:p' },
  ]);
  near(c.potBal.p[0], 250); near(c.potBal.p[2], 150); near(c.potBal.p[11], 1500);
  near(c.current[11], 5000 - 1800);
  near(c.totalOut[2], 400, 0.01, 'spending from a pot is money out');
});

test('check-in with the planned balances does not change the future', () => {
  const items = RICH.concat([
    { id: 'pot', kind: 'expense', name: 'Travel pot', amount: 200, pot: true },
    { id: 'potsp', kind: 'once', name: 'Weekend away', dir: 'out', amount: 450, month: '2027-04', day: 12, account: 'pot:pot' },
  ]);
  const base = plan(Object.assign({}, RICH_SETTINGS, { pots: { pot: 120 } }), items);
  for (const iso of ['2026-11-15', '2027-02-01', '2027-08-03', '2028-12-28']) {
    const p = E.projectedAt(base.c, iso);
    const loans = {};
    E.checkinLoans(items).forEach(it => { loans[it.id] = E.loanBalanceAt(base.c, it, iso); });
    const next = E.applyCheckin(base.st, items, base.c, iso, { cur: p.cur, sav: p.sav, pots: p.pots, loans }, '2026-10-20T00:00:00Z');
    const c2 = E.compute(E.normSettings(next.settings), next.items);
    assert.equal(next.settings.startDay, +iso.slice(8, 10));
    near(next.entry.actualTotal, next.entry.plannedTotal, 0.001, 'entry records no difference');
    for (let j = 0; j < c2.H; j++) {
      const i = c2.S + j - base.c.S;
      if (i >= base.c.H) break;
      // amounts with a yearly increase are stored rounded to cents, so allow a cent per month
      near(c2.total[j], base.c.total[i], 0.02 + 0.01 * j, `check-in ${iso}, month ${E.mKey(c2.S + j)}:`);
      near(c2.debt[j], base.c.debt[i], 0.05, `debt after check-in ${iso}, month ${E.mKey(c2.S + j)}:`);
    }
  }
});

test('check-in with different balances shifts the future by exactly the difference', () => {
  const base = plan(RICH_SETTINGS, RICH);
  const iso = '2027-03-10', p = E.projectedAt(base.c, iso);
  const loans = {};
  E.checkinLoans(RICH).forEach(it => { loans[it.id] = E.loanBalanceAt(base.c, it, iso); });
  const next = E.applyCheckin(base.st, RICH, base.c, iso, { cur: p.cur - 250, sav: p.sav + 1000, loans }, 'x');
  const c2 = E.compute(E.normSettings(next.settings), next.items);
  near(next.entry.actualTotal - next.entry.plannedTotal, 750);
  for (let j = 0; j < 12; j++) near(c2.total[j], base.c.total[c2.S + j - base.c.S] + 750, 0.05);
});

test('settings are cleaned up', () => {
  const s = E.normSettings({ currency: 'eur', horizon: 7, startMonth: '2026-02', startDay: 31, buffer: -5, history: [{ date: 'bad' }] }, new Date(2026, 9, 1));
  assert.equal(s.currency, 'EUR'); assert.equal(s.horizon, 24); assert.equal(s.startDay, 28); assert.equal(s.buffer, 0);
  assert.equal(s.history.length, 0);
  assert.equal(E.normSettings({}, new Date(2026, 9, 1)).startMonth, '2026-10');
  assert.equal(monthOf('2026-10'), E.mIdx('2026-10'));
});

test('the demo plan uses every feature and its numbers add up', () => {
  const D = require('../../src/demo.js');
  for (const now of [new Date(2026, 9, 20), new Date(2027, 0, 1), new Date(2027, 6, 31)]) {
    const p = D.plan(now);
    const st = E.normSettings(p.settings, now), c = E.compute(st, p.items);
    for (const k of E.ALL_KINDS) assert.ok(p.items.some(i => i.kind === k), 'demo has a ' + k);
    for (const mode of E.LOAN_MODES) assert.ok(p.items.some(i => i.kind === 'loan' && i.mode === mode), 'demo has a ' + mode + ' loan');
    assert.ok(p.items.some(i => i.payMonths) && p.items.some(i => i.yearAmounts) && p.items.some(i => i.pot) && p.items.some(i => i.active === false));
    assert.equal(new Set(p.items.map(i => i.id)).size, p.items.length, 'ids are unique');
    assert.ok(p.items.every(i => i.example), 'every demo item is marked as an example');
    for (let i = 0; i < c.H; i++) {
      const prev = i === 0 ? c.openTotal : c.total[i - 1];
      near(c.total[i] - prev, c.totalIn[i] - c.totalOut[i], 0.01, 'demo flow:');
    }
    assert.ok(Math.min(...c.total) > 0, 'the demo family never runs out of money');
    p.scenarios.forEach(s => E.compute(E.normSettings(s.settings, now), s.items));
  }
});

test('categories: rename, merge, hide and budgets', () => {
  const items = [
    { id: 'a', kind: 'expense', category: 'Groceries', amount: 500 },
    { id: 'b', kind: 'once', dir: 'out', category: 'Food', amount: 80, month: '2027-01' },
    { id: 'c', kind: 'event', costCategory: 'Food', start: '2027-02-01', cost: 40 },
    { id: 'd', kind: 'income', amount: 3000 },
    { id: 'e', kind: 'goal', spend: true, category: 'Car', target: 100, deadline: '2027-05' },
  ];
  assert.deepEqual([...E.categoriesOf(items)], [['Groceries', 1], ['Food', 2], ['Car', 1]]);
  const merged = E.renameCategory(items, 'Food', 'Groceries');
  assert.deepEqual([...E.categoriesOf(merged)], [['Groceries', 3], ['Car', 1]]);
  assert.equal(merged[3], items[3], 'items without the category are untouched');
  assert.equal(items[1].category, 'Food', 'the original list is not changed');
  // budgets move along with a rename; when merging, the target keeps its own budget
  assert.deepEqual(E.renameInCategories({ budgets: { Food: 300 }, hidden: ['Food'] }, 'Food', 'Eating'), { hidden: [], added: [], budgets: { Eating: 300 }, icons: {}, types: {} });
  assert.deepEqual(E.renameInCategories({ budgets: { Food: 300, Groceries: 900 } }, 'Food', 'Groceries').budgets, { Groceries: 900 });
  const n = E.normCategories({ hidden: ['Other', 'Other', ' '], added: ['Kids'], budgets: { Kids: '250', Bad: -5, '': 10 } });
  assert.deepEqual(n, { hidden: ['Other'], added: ['Kids'], budgets: { Kids: 250 }, icons: {}, types: {} });
  // categories never change the projection
  const st = { startMonth: '2027-01', horizon: 12, openingCurrent: 1000 };
  const a = E.compute(E.normSettings(st), items), b = E.compute(E.normSettings(Object.assign({ categories: { budgets: { Groceries: 1 }, hidden: ['Groceries'] } }, st)), merged);
  assert.deepEqual(a.total, b.total);
  assert.equal(b.cats.get('Groceries'), 500 * 12 + 80 + 40);
});

test('checking in twice for the same date keeps one entry', () => {
  const base = plan(RICH_SETTINGS, RICH);
  const iso = '2026-10-01';
  const a = E.applyCheckin(base.st, RICH, base.c, iso, { cur: 3200, sav: 8000 }, '2026-10-20T21:00:00Z');
  const st2 = E.normSettings(a.settings);
  const b = E.applyCheckin(st2, a.items, E.compute(st2, a.items), iso, { cur: 3300, sav: 8000 }, '2026-10-20T21:01:00Z');
  assert.equal(b.settings.history.length, 1);
  assert.equal(b.settings.history[0].actualCur, 3300);
});

// Bug (2026-10-20): the check-in reminder kept showing right after checking in, because a check-in dated at the
// start of the month left the plan start "old". A recent check-in must silence it, whatever date was entered.
test('check-in reminder: not after a recent check-in, not before a week has passed, and "remind me later" works', () => {
  const now = Date.parse('2026-10-20T22:00:00Z'), today = '2026-10-20';
  const st = h => E.normSettings({ startMonth: '2026-10', startDay: 1, history: h }, new Date(2026, 9, 20));
  assert.equal(E.checkinDue(st([]), true, today, now, '', false), true, 'plan started 19 days ago, never checked in');
  assert.equal(E.checkinDue(st([{ date: '2026-10-01', at: '2026-10-20T21:47:07Z' }]), true, today, now, '', false), false, 'checked in tonight, dated Oct 1');
  assert.equal(E.checkinDue(st([{ date: '2026-09-01', at: '2026-09-01T09:00:00Z' }]), true, today, now, '', false), true, 'last check-in 7 weeks ago');
  assert.equal(E.checkinDue(st([]), true, '2026-10-05', now, '', false), false, 'plan started only 4 days ago');
  assert.equal(E.checkinDue(st([]), true, today, now, '2026-10-27', false), false, 'asked to be reminded next week');
  assert.equal(E.checkinDue(st([]), true, today, now, '2026-10-19', false), true, 'the reminder date has passed');
  assert.equal(E.checkinDue(st([]), false, today, now, '', false), false, 'empty plan');
  assert.equal(E.checkinDue(E.normSettings({ startMonth: '2026-08' }), true, today, now, '', true), true, 'example plan from an earlier month');
});

// Bug (2026-10-21): a debt without a date showed "≈ €x a day". Only everyday costs are spread over the month;
// other items without a day count on the 1st (money out) or the last day (money in).
test('only everyday costs are spread per day; other undated items count on one day', () => {
  const items = [
    { id: 'g', kind: 'expense', name: 'Groceries', amount: 900 },
    { id: 'g2', kind: 'expense', name: 'Lunch money, not spread', amount: 100, spread: false },
    { id: 'ins', kind: 'expense', name: 'Yearly insurance', amount: 360, every: 12, start: '2026-11' },
    { id: 'd', kind: 'debt', name: 'Debt', amount: 600, plan: 'lump', month: '2026-11' },
    { id: 'l', kind: 'loan', name: 'Loan', balance: 5000, rate: 0, payment: 200 },
    { id: 'o', kind: 'once', dir: 'in', name: 'Refund', amount: 1000, month: '2026-11' },
    { id: 'e', kind: 'expense', name: 'Energy on the 5th', amount: 150, day: 5, spread: true },
  ];
  assert.deepEqual(items.map(E.spreads), [true, false, false, false, false, false, false]);
  const { c } = plan({ startMonth: '2026-11', horizon: 12, openingCurrent: 5000 }, items);
  const run = E.runningFor(c, 0);   // November: 30 days
  assert.deepEqual(run.und.map(e => e.name), ['Groceries']);
  const byName = n => run.rows.find(r => r.name === n);
  assert.equal(byName('Debt').day, 1); assert.ok(byName('Debt').nodate);
  assert.equal(byName('Loan').day, 1);
  assert.equal(byName('Refund').day, 30);
  assert.equal(byName('Energy on the 5th').day, 5); assert.ok(!byName('Energy on the 5th').nodate);
  near(E.balanceAt(run, 1).total, 5000 - 100 - 360 - 600 - 200 - 900 / 30);
  near(E.balanceAt(run, 29).total, 5000 - 100 - 360 - 600 - 200 - 150 - 900 * 29 / 30);
  near(E.balanceAt(run, 30).total, c.total[0]);
  // starting mid-month: money out without a date counted on the 1st has already happened
  const mid = plan({ startMonth: '2026-11', startDay: 15, horizon: 12, openingCurrent: 5000 }, items).c;
  near(mid.T.debts[0], 0); near(mid.T.loans[0], 0); near(mid.T.loans[1], 200);
  near(mid.T.costs[0], 900 * 16 / 30);
  near(mid.T.extra[0], 1000);
});

// Found 2026-10-21: progress of a loan that began before the plan only counted from the plan start.
test('payoff progress counts from the original amount when it is known', () => {
  near(E.payoffProgress(0, 1000, 600).frac, 0.4);
  const p = E.payoffProgress(5000, 1000, 600);
  near(p.total, 5000); near(p.paid, 4400); near(p.frac, 0.88); near(p.before, 4000);
  near(E.payoffProgress(500, 1000, 1000).total, 1000, 0.01, 'an original below the balance is ignored');
  near(E.payoffProgress(0, 0, 0).frac, 1);
});

test('explain: every number adds up from its steps, for balances, money in and out, days and single items', () => {
  // asked for 2026-11-03: Ctrl+Shift+click a number to see the whole calculation behind it
  const pot = { id: 'hol', kind: 'expense', name: 'Holiday pot', amount: 150, pot: true };
  const items = RICH.concat([pot, { id: 'tick', kind: 'once', name: 'Tickets', dir: 'out', amount: 400, month: '2027-04', account: 'pot:hol' }]);
  for (const s of [RICH_SETTINGS, Object.assign({}, RICH_SETTINGS, { startDay: 17 }), Object.assign({}, RICH_SETTINGS, { startDay: 9, noDayOut: 'last' })]) {
    const { c } = plan(Object.assign({ pots: { hol: 200 } }, s), items);
    for (let i = 0; i < 30; i++) {
      for (const what of ['cur', 'sav', 'pots', 'total', 'in', 'out', 'aside', 'left', 'net']) {
        const x = E.explain(c, { what, i });
        near(x.total.amount, x.shown, 0.01, `${what}, month ${i}, start day ${s.startDay}:`);
        near((x.start ? x.start.amount : 0) + x.lines.reduce((a, l) => a + l.amount, 0), x.total.amount, 0.01, `${what} lines, month ${i}:`);
        if (x.lines.length) near(x.lines[x.lines.length - 1].after, x.total.amount, 0.01, `${what}: the balance after the last step is the total, month ${i}:`);
      }
      const p = E.explain(c, { what: 'pot', id: 'hol', i });
      near(p.total.amount, p.shown, 0.01, `pot, month ${i}:`);
      for (const day of [1, 10, 24, 28]) {
        const x = E.explain(c, { what: 'total', i, day });
        near(x.total.amount, x.shown, 0.01, `total on day ${day}, month ${i}:`);
        const cur = E.explain(c, { what: 'cur', i, day });
        near(cur.total.amount, cur.shown, 0.01, `current account on day ${day}, month ${i}:`);
      }
      c.rows.forEach(r => {
        const x = E.explain(c, { what: 'item', i, id: r.item.id, group: r.group });
        near(x.total.amount, x.shown, 0.01, `${r.item.name}, month ${i}:`);
      });
    }
  }
});

test('explain: the steps say why, like a yearly increase, a known amount, loan interest and a mid-month start', () => {
  const { c } = plan(Object.assign({}, RICH_SETTINGS, { startDay: 16 }), RICH);
  const labels = x => x.lines.map(l => l.label).join(' | ');
  // rent goes up 3% each July: in July 2027 the increase shows as its own step
  const rentJul = E.explain(c, { what: 'item', id: 'rent', i: 9 });
  assert.match(labels(rentJul), /The amount you entered \| Yearly increase of 3%/);
  near(rentJul.lines[0].amount, 1450); near(rentJul.lines[1].amount, 1450 * 0.03);
  // car tax uses the known amount for 2027
  assert.match(labels(E.explain(c, { what: 'item', id: 'mrb', i: 3 })), /Known amount for 2027/);
  // a loan payment is interest plus repayment
  const loan = E.explain(c, { what: 'item', id: 'car', i: 2 });
  assert.match(labels(loan), /Interest: 5.9% a year .* \| Repayment/);
  // groceries in the first month: only what's still to come from the 16th
  const groc = E.explain(c, { what: 'item', id: 'groc', i: 0 });
  assert.match(labels(groc), /Only what's still to come from day 16/);
  near(groc.total.amount, 650 * 16 / 31);
  // a balance starts from last month's end and lists the steps of the month
  const cur = E.explain(c, { what: 'cur', i: 1 });
  assert.equal(cur.start.label, 'End of last month');
  near(cur.start.amount, c.current[0]);
  assert.ok(cur.lines.some(l => l.label === 'Rent' && l.amount < 0));
  assert.ok(cur.lines.some(l => l.label === 'Salary' && l.amount > 0));
  assert.equal(E.explain(c, { what: 'cur', i: 99 }), null);
});

test('explain: money without a day is in the breakdown, money with no date at all is listed apart; each breakdown has a name', () => {
  // asked for 2026-11-05: are money in and out without a date shown in the breakdown? And a name for each one,
  // and the balance after every step.
  const { c } = plan({ startMonth: '2027-01', startDay: 1, horizon: 12, openingCurrent: 1000, openingSavings: 0 }, [
    { id: 'rent', kind: 'expense', name: 'Rent', amount: 1200, day: 1 },
    { id: 'phone', kind: 'expense', name: 'Phone', amount: 30, spread: false },   // no day: counted on the 1st
    { id: 'sal', kind: 'income', name: 'Salary', amount: 3000 },                   // no day: counted on the last day
    { id: 'gym', kind: 'expense', name: 'Gym', amount: 40 },                       // no day: spread over the month
    { id: 'sofa', kind: 'once', dir: 'out', name: 'Sofa', amount: 900 },           // no month at all
    { id: 'bonus', kind: 'once', dir: 'in', name: 'Bonus', amount: 500 },          // no month at all
    { id: 'sam', kind: 'debt', name: 'Sam', amount: 300, plan: 'later' },          // no payment date
  ]);
  const cur = E.explain(c, { what: 'cur', i: 0 });
  assert.equal(cur.name, 'End-of-month current account breakdown');
  assert.equal(cur.runLabel, 'Balance');
  // in the order they happen, what is spread over the month at the end; the balance after every step
  assert.deepEqual(cur.lines.map(l => l.label), ['Rent', 'Phone', 'Salary', 'Gym']);
  assert.deepEqual(cur.lines.map(l => Math.round(l.after)), [-200, -230, 2770, 2730]);
  near(cur.total.amount, cur.shown);
  assert.match(cur.lines.find(l => l.label === 'Phone').note, /no day set/);
  assert.match(cur.lines.find(l => l.label === 'Salary').note, /no day set/);
  assert.match(cur.lines.find(l => l.label === 'Gym').note, /spread over the 31 days/);
  // no date at all: listed apart, signed, and not in the total
  assert.deepEqual(cur.undated.map(u => [u.label, u.amount]), [['Sofa', -900], ['Bonus', 500], ['Sam', -300]]);
  assert.match(cur.undated.find(u => u.label === 'Sam').note, /no payment date/);
  // money out: the ones without a day are there and say so; the undated ones are listed apart
  const out = E.explain(c, { what: 'out', i: 0 });
  assert.equal(out.name, 'Money out breakdown');
  assert.equal(out.runLabel, 'Running total');
  assert.match(out.lines.find(l => l.label === 'Phone').note, /no day set/);
  assert.match(out.lines.find(l => l.label === 'Gym').note, /no day, spread over the month/);
  near(out.total.amount, 1270); near(out.shown, 1270);
  assert.deepEqual(out.undated.map(u => [u.label, u.amount]), [['Sofa', 900], ['Sam', 300]]);
  assert.deepEqual(E.explain(c, { what: 'in', i: 0 }).undated.map(u => u.label), ['Bonus']);
  assert.deepEqual(E.explain(c, { what: 'sav', i: 0 }).undated, []);
  assert.deepEqual(E.explain(c, { what: 'aside', i: 0 }).undated, []);
  // never counted in any month
  near(c.totalOut.reduce((a, v) => a + v, 0), 12 * 1270);
  near(c.totalIn.reduce((a, v) => a + v, 0), 12 * 3000);
  // the names of the others
  assert.equal(E.explain(c, { what: 'total', i: 0 }).name, 'End-of-month total balance breakdown');
  assert.equal(E.explain(c, { what: 'total', i: 0, day: 10 }).name, 'Day-end total balance breakdown');
  assert.equal(E.explain(c, { what: 'net', i: 0 }).name, 'In minus out breakdown');
  const rent = E.explain(c, { what: 'item', id: 'rent', i: 0 });
  assert.equal(rent.name, 'Item amount breakdown');
  assert.equal(rent.subject, 'Rent');
});

test('demo data: everything the demo brings goes, also from the change history; your own data stays', () => {
  // bug found 2026-11-03: after "Clear examples" the demo's bank rules and full copies of every demo item stayed in
  // the change history, so they were in every backup
  const D = require('../../src/demo.js');
  const demo = D.plan(new Date(2026, 10, 3));
  const mine = { id: 'own1', kind: 'expense', name: 'My rent', amount: 1200, day: 28 };
  const myRule = { word: 'albert heijn', field: 'any', cat: 'Groceries' };
  const p = {
    settings: Object.assign({}, demo.settings, { pots: Object.assign({ mypot: 10 }, demo.settings.pots) }),
    items: demo.items.concat([mine]),
    scenarios: demo.scenarios.concat([{ id: 'sc1', name: 'Mine', settings: {}, items: [mine, demo.items[0]] }]),
    actuals: { txns: demo.actuals.txns.concat([{ id: 'tx1', date: '2026-11-01', amount: -20, name: 'Shop' }]), rules: demo.actuals.rules.concat([myRule]) },
    people: { contacts: demo.people.contacts.concat([{ id: 'me1', name: 'Kim' }]), entries: demo.people.entries.slice() },
    log: [
      { id: 'e1', at: '2026-11-01T10:00:00Z', text: 'Loaded the demo plan', label: true, ch: demo.items.map(it => ({ p: 'i/' + it.id, a: it })) },
      { id: 'e2', at: '2026-11-02T10:00:00Z', text: 'Added My rent', ch: [{ p: 'i/own1', a: mine }] },
      { id: 'e3', at: '2026-11-02T11:00:00Z', text: 'Several changes', ch: [{ p: 'i/' + demo.items[1].id, b: demo.items[1], a: Object.assign({}, demo.items[1], { amount: 1 }) }, { p: 's/buffer', b: 0, a: 500 }] },
      { id: 'e4', at: '2026-11-02T12:00:00Z', text: 'Cleared the examples', label: true, ch: demo.items.map(it => ({ p: 'i/' + it.id, b: it })) },
      { id: 'e5', at: '2026-11-02T13:00:00Z', text: 'Bank rules', ch: [{ p: 'r', b: demo.actuals.rules, a: demo.actuals.rules.concat([myRule]) }] },
    ],
  };
  const { plan: out, removed } = E.stripDemo(p, demo.actuals.rules);
  assert.deepEqual(out.items.map(i => i.id), ['own1']);
  assert.deepEqual(out.scenarios.map(s => s.id), ['sc1']);
  assert.deepEqual(out.scenarios[0].items.map(i => i.id), ['own1']);
  assert.deepEqual(out.actuals.txns.map(t => t.id), ['tx1']);
  assert.deepEqual(out.actuals.rules, [myRule]);
  assert.deepEqual(out.people.contacts.map(x => x.id), ['me1']);
  assert.deepEqual(out.people.entries, []);
  assert.equal(out.settings.example, undefined);   // the demo's settings go back to a fresh start
  // the history: whole demo events go; the demo part of a mixed event goes; your own changes stay
  assert.deepEqual(out.log.map(e => e.id), ['e2', 'e3', 'e5']);
  assert.deepEqual(out.log[1].ch.map(c => c.p), ['s/buffer']);
  assert.deepEqual(out.log[2].ch[0].b, []); assert.deepEqual(out.log[2].ch[0].a, [myRule]);
  const text = JSON.stringify(out);
  assert.ok(!text.includes('demo-'), 'no demo ids left anywhere');
  assert.ok(removed.items >= demo.items.length && removed.rules === demo.actuals.rules.length && removed.history === 2 && removed.historyParts > 0);
  // the original is left untouched, and a plan without demo data comes back the same
  assert.ok(JSON.stringify(p).includes('demo-'));
  const clean = E.stripDemo(out, demo.actuals.rules);
  assert.equal(clean.removed.total, 0);
  assert.deepEqual(clean.plan, out);
});

test('demo library: every combination of answers makes a full, working plan with dates from today', () => {
  const lib = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '../../demos/library.json'), 'utf8'));
  const now = new Date(2026, 10, 3);
  // walk the wizard: every answer to every question that is asked
  const all = [];
  const walk = ans => {
    const q = E.demoQuestions(lib, ans).find(x => ans[x.id] === undefined);
    if (!q) { all.push(ans); return; }
    q.options.forEach(o => walk(Object.assign({}, ans, { [q.id]: o.value })));
  };
  walk({});
  assert.ok(all.length >= 60, `${all.length} combinations`);
  const kinds = new Set(['income', 'expense', 'saving', 'loan', 'debt', 'once', 'goal', 'event']);
  all.forEach(ans => {
    const p = E.composeDemo(lib, ans, now);
    const name = JSON.stringify(ans);
    assert.ok(p.items.length >= 10, name);
    assert.equal(new Set(p.items.map(i => i.id)).size, p.items.length, 'unique ids: ' + name);
    p.items.forEach(it => {
      assert.ok(kinds.has(it.kind) && it.id.startsWith('demo-') && it.example, name);
      // nothing left unresolved: no "M+3" dates, no { by: ... } amounts
      const text = JSON.stringify(it);
      assert.ok(!/"M[+-]?\d*(\/\d+)?"/.test(text) && !text.includes('"by"'), 'resolved: ' + text);
    });
    const st = E.normSettings(p.settings, now);
    assert.equal(st.startMonth, '2026-11');
    const c = E.compute(st, p.items);
    assert.ok(c.total.every(Number.isFinite), 'numbers: ' + name);
    assert.ok(c.totalIn[1] > 0 && c.totalOut[1] > 0, 'money in and out: ' + name);
    assert.ok(E.demoTitle(lib, ans).length > 10);
    // removing the demo takes all of it
    assert.equal(E.stripDemo(p, []).plan.items.length, 0);
  });
  // the answers shape the plan
  const emp = E.composeDemo(lib, { work: 'employee', household: 'family', partner: 'employee', kids: '2', home: 'own', car: 'yes' }, now);
  assert.ok(emp.items.some(i => i.kind === 'loan' && i.balance === 390000), 'a family mortgage');
  assert.equal(emp.items.find(i => i.name.startsWith('Kinderbijslag')).amount, 600, 'child benefit for two');
  assert.ok(emp.items.some(i => i.name === "Partner's salary (net)"));
  const stu = E.composeDemo(lib, { work: 'student', household: 'single', home: 'room', car: 'no' }, now);
  assert.ok(stu.items.some(i => i.name === 'Rent (room, all-in)') && !stu.items.some(i => i.name === 'Public transport'));
  assert.equal(stu.items.find(i => i.kind === 'event').start, '2027-01-14');
  // options that don't fit aren't offered: a student isn't asked about owning a home, a single person not about a partner
  assert.deepEqual(E.demoQuestions(lib, { work: 'student' }).find(q => q.id === 'home').options.map(o => o.value), ['room', 'rent']);
  assert.ok(!E.demoQuestions(lib, { household: 'single' }).some(q => q.id === 'partner'));
});

test('explain: a goal spent at its deadline shows what it saved, not €0 and a made-up step', () => {
  // found in a review, 2026-11-05
  const { c } = plan({ startMonth: '2027-01', startDay: 9, horizon: 12, openingCurrent: 5000, openingSavings: 0 }, [
    { id: 'car', kind: 'goal', name: 'Car', target: 1200, deadline: '2027-06', spend: true },
  ]);
  const r = c.rows.find(x => x.item.src === 'car');
  const i = r.values.findIndex(v => v > 0);
  const x = E.explain(c, { what: 'item', i, id: r.item.id, group: r.group });
  assert.deepEqual(x.lines.map(l => l.label), ['What the goal saved, spent at its deadline']);
  near(x.total.amount, x.shown);
  near(x.total.amount, r.values[i]);
});

test('am I on track: below zero, an overdrawn current account, below the buffer, or growing / going down', () => {
  // asked for in a review, 2026-11-05: one answer at the top of the overview
  const base = { startMonth: '2027-01', startDay: 1, horizon: 12, openingCurrent: 2000, openingSavings: 0, buffer: 0 };
  const sal = { id: 's', kind: 'income', name: 'Salary', amount: 3000, day: 25 };
  const rent = a => ({ id: 'r', kind: 'expense', name: 'Rent', amount: a, day: 1 });
  let v = E.verdict(plan(base, [sal, rent(1000)]).c);
  assert.deepEqual([v.tone, v.key, v.i], ['good', 'growing', 11]);
  near(v.change, 24000);
  v = E.verdict(plan(base, [sal, rent(3100)]).c);
  assert.deepEqual([v.tone, v.key], ['good', 'shrinking'], '100 a month less, but 2,000 to start: never below zero in a year');
  v = E.verdict(plan(Object.assign({}, base, { buffer: 1500 }), [sal, rent(3100)]).c);
  assert.deepEqual([v.tone, v.key, v.i, v.count], ['warn', 'buffer', 5, 7], 'below 1,500 from the 6th month');
  v = E.verdict(plan(base, [sal, rent(3500)]).c);
  assert.deepEqual([v.tone, v.key, v.i], ['crit', 'negative', 4], '500 a month less: below zero in the 5th month');
  // the current account below zero while savings cover it
  v = E.verdict(plan(Object.assign({}, base, { openingCurrent: 100, openingSavings: 5000 }), [sal, rent(3200)]).c);
  assert.deepEqual([v.tone, v.key, v.i], ['warn', 'overdrawn', 0]);
});

test('category icons: the app’s own, a guess from the name, yours, none, and they move along with a rename', () => {
  const none = E.normCategories({});
  assert.equal(E.catIconFor(none, 'Housing'), '🏠');
  assert.equal(E.catIconFor(none, 'Loans & debts'), '💰');
  assert.equal(E.catIconFor(none, 'Children'), '🧸', 'a guess from the name');
  assert.equal(E.catIconFor(none, 'Huisdieren'), '🐾', 'Dutch names too');
  assert.equal(E.catIconFor(none, 'Zzz'), '');
  const mine = E.normCategories({ icons: { Housing: '🏡', Children: '', Bad: '<b>', Long: 'x'.repeat(30) } });
  assert.deepEqual(mine.icons, { Housing: '🏡', Children: '' }, 'unsafe or long icons are dropped');
  assert.equal(E.catIconFor(mine, 'Housing'), '🏡');
  assert.equal(E.catIconFor(mine, 'Children'), '', 'no icon when you chose none');
  assert.deepEqual(E.renameInCategories({ icons: { Food: '🍕' } }, 'Food', 'Eating').icons, { Eating: '🍕' });
  assert.deepEqual(E.renameInCategories({ icons: { Food: '🍕', Groceries: '🛒' } }, 'Food', 'Groceries').icons, { Groceries: '🛒' }, 'merging keeps the icon of the one you merge into');
  assert.ok(E.DEFAULT_CATS.concat(E.SYSTEM_CATS).every(k => E.CAT_ICONS[k]), 'every built-in category has an icon');
});
