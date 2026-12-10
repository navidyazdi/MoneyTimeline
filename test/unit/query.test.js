// Unit tests for the dashboard query language (src/query.js).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../../src/engine.js');
const Q = require('../../src/query.js');

const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.005, `${msg || ''} expected ${b}, got ${a}`);
const S = 2027 * 12;   // January 2027
const ST = { startMonth: '2027-01', startDay: 1, horizon: 12, openingCurrent: 5000, openingSavings: 1000 };
const ITEMS = [
  { id: 'sal', kind: 'income', name: 'Salary', amount: 3000, day: 25 },
  { id: 'rent', kind: 'expense', name: 'Rent', amount: 1000, day: 1, category: 'Housing' },
  { id: 'groc', kind: 'expense', name: 'Groceries', amount: 400, category: 'Groceries' },
  { id: 'sofa', kind: 'once', dir: 'out', name: 'Sofa', amount: 900, month: '2027-03', day: 5, category: 'Furniture & home' },
  { id: 'save', kind: 'saving', name: 'To savings', amount: 200, day: 26 },
];
const plan = (st, items) => E.compute(E.normSettings(st, new Date(2026, 11, 1)), items);
const c = plan(ST, ITEMS);
const other = plan(ST, ITEMS.map(i => i.id === 'rent' ? Object.assign({}, i, { amount: 1200 }) : i));
const BANK = [
  { date: '2026-11-03', amount: -50, category: 'Groceries', name: 'Albert Heijn', description: '' },
  { date: '2026-12-10', amount: -80, category: 'Groceries', name: 'Jumbo', description: '' },
  { date: '2026-12-12', amount: -30, category: 'Eating out', name: 'Cafe', description: '' },
  { date: '2026-12-25', amount: 2900, category: 'Income', name: 'Employer', description: 'salary' },
];
const ctx = { c, nowMi: S + 2, name: 'Main plan', bank: BANK, plan: n => n.toLowerCase() === 'bigger rent' ? { name: 'Bigger rent', c: other } : null };
const run = (q, over) => Q.run(q, ctx, over);
const val = q => run(q).values[0];

test('query: totals, filters and the functions over planned money', () => {
  near(val("SELECT sum(amount) FROM plan WHERE direction = 'out'"), 12 * 1400 + 900);
  near(val("SELECT monthly(amount) FROM plan WHERE direction = 'out'"), (12 * 1400 + 900) / 12, 'monthly: per month of the range');
  near(val("SELECT sum(amount) FROM plan WHERE name LIKE '%RENT%'"), 12000, 'LIKE ignores case');
  near(val("SELECT sum(amount) FROM plan WHERE category IN ('housing', 'Groceries')"), 12 * 1400);
  near(val("SELECT sum(amount) FROM plan WHERE NOT direction = 'out'"), 12 * 3200, 'income and saving');
  near(val("SELECT sum(signed) FROM plan"), 12 * (3000 - 1400 - 200) - 900);
  near(val("SELECT sum(amount) FROM plan WHERE direction = 'out' AND month >= '2027-07'"), 6 * 1400);
  near(val("SELECT sum(amount) FROM plan WHERE direction = 'out' AND (kind = 'one-time' OR category = 'Housing')"), 12000 + 900);
  near(val("SELECT count(*) FROM plan WHERE kind = 'one-time'"), 1);
  near(val("SELECT max(amount) FROM plan WHERE direction = 'out'"), 1000);
  near(val("SELECT avg(amount) FROM plan WHERE name = 'Rent'"), 1000);
  near(val("SELECT sum(amount) FROM plan WHERE kind = 'saving'"), 2400);
  near(val("SELECT latest(amount) FROM plan WHERE direction = 'out'"), 1400, 'latest: the last month');
  near(val("SELECT earliest(amount) FROM plan WHERE direction = 'out'"), 1400);
  // time: M is this month (March 2027 here), START and END the plan's ends
  near(val("SELECT sum(amount) FROM plan WHERE direction = 'out' SINCE M UNTIL M"), 2300, 'March: rent, groceries and the sofa');
  near(val("SELECT sum(amount) FROM plan WHERE direction = 'out' SINCE START UNTIL START+1"), 2800);
  near(val("SELECT sum(amount) FROM plan WHERE direction = 'out' SINCE '2027-11' UNTIL END"), 2800);
  near(val("SELECT sum(amount) FROM plan WHERE direction = 'out' SINCE 2 MONTHS AGO UNTIL NOW"), 3 * 1400 + 900);
  near(val("SELECT sum(amount) FROM plan WHERE direction = 'out' AND month = M"), 2300);
  // before the plan starts there is nothing; monthly() counts only the plan's months
  near(val("SELECT monthly(amount) FROM plan WHERE name = 'Rent' SINCE '2026-01' UNTIL '2027-02'"), 1000);
});

test('query: balances, one row per month, match the engine', () => {
  near(val('SELECT latest(total) FROM balances'), c.total[11]);
  near(val('SELECT min(total) FROM balances'), Math.min(...c.total));
  near(val('SELECT count(*) FROM balances'), 12);
  near(val('SELECT sum(moneyIn) FROM balances'), c.totalIn.reduce((a, v) => a + v, 0));
  near(val('SELECT latest(savings) FROM balances SINCE START UNTIL START+2'), c.savings[2]);
  near(val('SELECT sum(leftOver) FROM balances'), c.leftover.reduce((a, v) => a + v, 0));
});

test('query: FACET groups, biggest first, the rest as Other; by year in time order', () => {
  const r = run("SELECT sum(amount) FROM plan WHERE direction = 'out' FACET category");
  assert.equal(r.type, 'facet');
  assert.deepEqual(r.keys.map(k => k.v), ['Housing', 'Groceries', 'Furniture & home']);
  assert.deepEqual(r.rows.map(x => Math.round(x[0])), [12000, 4800, 900]);
  const lim = run("SELECT sum(amount) FROM plan WHERE direction = 'out' FACET category LIMIT 1");
  assert.deepEqual(lim.keys.map(k => k.v), ['Housing', 'Other']);
  near(lim.rows[1][0], 5700);
  const years = run('SELECT sum(moneyIn), latest(total) FROM balances FACET year');
  assert.deepEqual(years.keys, [{ t: 'year', v: 2027 }]);
  assert.equal(years.cols.length, 2);
  const months = run("SELECT sum(amount) FROM plan WHERE direction = 'out' FACET month");
  assert.equal(months.keys.length, 12);
  assert.deepEqual(months.keys[0], { t: 'month', v: S });
  const imp = run('SELECT count(*) FROM plan FACET important');
  assert.deepEqual(imp.keys, [{ t: 'bool', v: false }]);
});

test('query: TIMESERIES by month, quarter and year; with FACET one line per group', () => {
  const r = run("SELECT sum(amount) AS 'Out' FROM plan WHERE direction = 'out' TIMESERIES");
  assert.equal(r.type, 'series');
  assert.equal(r.buckets.length, 12);
  assert.equal(r.lines[0].label, 'Out');
  assert.deepEqual(r.lines[0].values.map(Math.round), [1400, 1400, 2300, 1400, 1400, 1400, 1400, 1400, 1400, 1400, 1400, 1400]);
  const q = run("SELECT sum(amount) FROM plan WHERE direction = 'out' TIMESERIES quarter");
  assert.deepEqual(q.lines[0].values.map(Math.round), [5100, 4200, 4200, 4200]);
  const m = run("SELECT monthly(amount) FROM plan WHERE direction = 'out' TIMESERIES quarter");
  near(m.lines[0].values[0], 1700, 'monthly within a quarter');
  const bal = run('SELECT latest(total), latest(current) FROM balances TIMESERIES year');
  assert.equal(bal.lines.length, 2);
  near(bal.lines[0].values[0], c.total[11]);
  const f = run("SELECT sum(amount) FROM plan WHERE direction = 'out' FACET category TIMESERIES");
  assert.deepEqual(f.lines.map(l => l.label), ['Housing', 'Groceries', 'Furniture & home']);
  assert.deepEqual(f.lines[2].values.map(Math.round), [0, 0, 900, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
});

test('query: COMPARE WITH another plan, and the bank table', () => {
  const v = run("SELECT sum(amount) FROM plan WHERE name = 'Rent' COMPARE WITH 'Bigger rent'");
  assert.deepEqual(v.cols.map(x => x.label), ['sum(amount) · Main plan', 'sum(amount) · Bigger rent']);
  assert.deepEqual(v.values.map(Math.round), [12000, 14400]);
  const s = run("SELECT latest(total) FROM balances TIMESERIES COMPARE WITH SCENARIO 'bigger rent'");
  assert.equal(s.lines.length, 2);
  near(s.lines[0].values[11] - s.lines[1].values[11], 2400, 'the difference at the end: 12 × 200 more rent');
  const fc = run("SELECT sum(amount) FROM plan WHERE direction = 'out' FACET category COMPARE WITH 'Bigger rent'");
  assert.deepEqual(fc.rows[0].map(Math.round), [12000, 14400]);
  assert.throws(() => run("SELECT sum(amount) FROM plan COMPARE WITH 'Nope'"), /There is no plan called “Nope”/);
  // bank: all months it has, by default
  const b = run('SELECT sum(amount) FROM bank WHERE amount < 0 FACET category');
  assert.deepEqual(b.keys.map(k => k.v), ['Groceries', 'Eating out']);
  assert.deepEqual(b.rows.map(x => x[0]), [-130, -30]);
  near(val("SELECT sum(amount) FROM bank WHERE amount < 0 SINCE '2026-12' UNTIL '2026-12'"), -110);
  near(val("SELECT count(*) FROM bank WHERE description LIKE '%salary%'"), 1);
  const bt = run('SELECT sum(amount) FROM bank WHERE amount < 0 TIMESERIES');
  assert.equal(bt.buckets.length, 2, 'November and December');
  assert.throws(() => Q.parse("SELECT sum(amount) FROM bank COMPARE WITH 'x'"), /COMPARE WITH works for plan and balances/);
});

test('query: a dashboard’s time applies to a query without its own', () => {
  near(run("SELECT sum(amount) FROM plan WHERE direction = 'out'", { since: { base: 'M', n: 0 }, until: { base: 'M', n: 0 } }).values[0], 2300);
  near(run("SELECT sum(amount) FROM plan WHERE direction = 'out' SINCE START UNTIL START", { since: { base: 'M', n: 0 } }).values[0], 1400, 'its own time wins');
});

test('query: clear errors with a place, and “did you mean”', () => {
  const err = (q, re) => { try { Q.parse(q); } catch (e) { assert.ok(e instanceof Q.QueryError, 'a QueryError'); assert.match(e.message, re); return e; } assert.fail('expected an error for ' + q); };
  err('', /empty/);
  err('sum(amount) FROM plan', /Expected SELECT/);
  const e = err('SELECT sum(amount) FROM plans', /no table “plans”\. Did you mean “plan”\?/);
  assert.equal(e.pos, 24);
  err('SELECT sum(amout) FROM plan', /no field “amout”\. Did you mean “amount”\?/);
  err('SELECT summ(amount) FROM plan', /isn’t a function\. Did you mean “sum”\?/);
  err('SELECT sum(name) FROM plan', /isn’t a number/);
  err('SELECT sum(*) FROM plan', /only count\(\*\)/);
  err("SELECT sum(amount) FROM plan WHERE name = 'Rent", /isn’t closed/);
  err('SELECT sum(amount) FROM plan FACET amount', /FACET groups by a text/);
  err('SELECT sum(amount) FROM plan WHERE kind', /Expected =, !=/);
  err('SELECT sum(amount) FROM plan SINCE M SINCE M', /twice/);
  err('SELECT sum(amount) FROM plan TIMESERIES week', /month, quarter or year/);
  err('SELECT sum(amount) FROM plan GROUP BY name', /doesn’t belong here/);
  err('SELECT sum(amount), count(*) FROM plan FACET name TIMESERIES', /one thing/);
  assert.throws(() => run('SELECT sum(amount) FROM plan SINCE M+2 UNTIL M'), /SINCE is after UNTIL/);
});

test('query: text -> parsed -> text is stable; the builder’s form and the query match both ways', () => {
  const qs = [
    "SELECT sum(amount) AS 'Out' FROM plan WHERE direction = 'out' AND category IN ('Housing', 'Groceries') FACET name SINCE M-6 UNTIL M+12 LIMIT 5",
    "SELECT latest(total), min(current) FROM balances SINCE START UNTIL '2027-06' TIMESERIES quarter COMPARE WITH 'Bigger rent'",
    "SELECT count(*) FROM plan WHERE (kind = 'cost' OR kind = 'loan') AND NOT important = true",
    "SELECT sum(amount) FROM bank WHERE name NOT LIKE '%x%' AND amount < -10 AND month >= M-3",
  ];
  for (const q of qs) { const f = Q.format(Q.parse(q)); assert.equal(Q.format(Q.parse(f)), f, q); }
  const spec = { table: 'plan', measures: [{ fn: 'monthly', field: 'amount', label: 'Per month' }], filters: [{ field: 'direction', op: '=', value: 'out' }, { field: 'category', op: 'not in', value: ['Housing'] }], facet: 'category', limit: 5, timeseries: '', since: 'M', until: 'M+11', compare: '' };
  const text = Q.toQuery(spec);
  assert.equal(text, "SELECT monthly(amount) AS 'Per month' FROM plan WHERE direction = 'out' AND category NOT IN ('Housing') FACET category SINCE M UNTIL M+11 LIMIT 5");
  const back = Q.toSpec(text);
  assert.deepEqual(Object.assign({}, back, { custom: undefined }), Object.assign({}, spec, { custom: undefined }));
  assert.equal(Q.toSpec("SELECT count(*) FROM plan WHERE kind = 'cost' OR kind = 'loan'").custom, true, 'OR can’t be shown as a list');
  assert.equal(Q.toQuery({ table: 'balances', measures: [{ fn: 'count' }] }), 'SELECT count(*) FROM balances');
});

test('query: suggestions while typing, and the values a field has', () => {
  assert.deepEqual(Q.suggest('SELECT sum(amount) FROM ').options, ['plan', 'balances', 'bank']);
  assert.ok(Q.suggest('SELECT sum(amount) FROM plan WHERE cat').options.includes('category'));
  assert.ok(Q.suggest('SELECT s').options.includes('sum('));
  assert.ok(Q.suggest('SELECT sum(amount) FROM plan TIMESERIES ').options.includes('quarter'));
  assert.ok(Q.suggest("SELECT sum(amount) FROM plan WHERE category = ", ctx).options.includes("'Housing'"));
  assert.deepEqual(Q.valuesOf('plan', 'direction', ctx).sort(), ['aside', 'in', 'out']);
});

test('dashboards: stored ones are checked; the default one has charts that all run', () => {
  const d = Q.normDashboards([
    { id: 'd1', name: '  ', since: 'M-3', until: 'nonsense', widgets: [
      { id: 'a', title: 'A', type: 'line', query: 'SELECT count(*) FROM plan', w: 7 },
      { id: 'a', title: 'twice', type: 'bar', query: 'x' },
      { id: 'b', type: 'pie', query: 'q' },
      { id: 't', type: 'text', text: 'Hello', query: 'ignored' },
      { id: 'n', type: 'number', query: 'q', thresholds: { warn: '100', crit: '', dir: 'above' } },
      null,
    ] },
    { id: 'd1', name: 'Again' },
    { name: 'No id' },
  ]);
  assert.equal(d.length, 1);
  assert.equal(d[0].name, 'Dashboard');
  assert.equal(d[0].since, 'M-3');
  assert.equal(d[0].until, '', 'a time that doesn’t read is dropped');
  assert.deepEqual(d[0].widgets.map(w => w.id), ['a', 'b', 't', 'n']);
  assert.equal(d[0].widgets[0].w, 6, 'widths are 3, 4, 6, 8 or 12');
  assert.equal(d[0].widgets[1].type, 'line', 'an unknown type becomes a line');
  assert.deepEqual(d[0].widgets[2], { id: 't', title: '', type: 'text', w: 6, h: 1, text: 'Hello' });
  assert.deepEqual(d[0].widgets[3].thresholds, { warn: 100, crit: null, dir: 'above' });
  const def = Q.defaultDashboard('dflt');
  assert.deepEqual(Q.normDashboards([def])[0], def, 'the default dashboard is already in its stored shape');
  for (const w of def.widgets) if (w.type !== 'text') assert.doesNotThrow(() => Q.runAll(w.query, ctx), w.title);
  for (const w of def.widgets) if (w.type !== 'text') assert.doesNotThrow(() => Q.runAll(w.query, Object.assign({}, ctx, { bank: [] })), w.title + ' without bank data');
  const nl = Q.defaultDashboard('nl', s => s === 'Total' ? "Totaal (all'in)" : s);
  assert.ok(nl.widgets.find(w => w.type === 'number').query.includes("AS 'Totaal (all\\'in)'"), 'labels in your language, quotes escaped');
  assert.equal(Q.parse(nl.widgets.find(w => w.type === 'number').query).select[0].label, "Totaal (all'in)");
  assert.doesNotThrow(() => Q.parse(nl.widgets.find(w => w.type === 'number').query));
});

test('query: several queries in one chart, separated by ;, are put side by side', () => {
  assert.deepEqual(Q.splitQueries("SELECT count(*) FROM plan WHERE name = 'a;b'; SELECT count(*) FROM bank ;"), ["SELECT count(*) FROM plan WHERE name = 'a;b'", 'SELECT count(*) FROM bank']);
  // planned per category next to what the bank says was spent
  const r = Q.runAll("SELECT sum(amount) AS 'Planned' FROM plan WHERE direction = 'out' FACET category SINCE '2026-11' UNTIL '2027-01'; SELECT sum(spent) AS 'Spent' FROM bank WHERE spent > 0 FACET category", ctx);
  assert.equal(r.type, 'facet');
  assert.deepEqual(r.cols.map(c => c.label), ['Planned', 'Spent']);
  const row = name => r.rows[r.keys.findIndex(k => k.v === name)];
  assert.deepEqual(row('Groceries'), [400, 130]);
  assert.deepEqual(row('Housing'), [1000, null], 'nothing spent on it: empty, not 0');
  assert.deepEqual(row('Eating out'), [null, 30]);
  const s = Q.runAll("SELECT sum(moneyOut) FROM balances SINCE '2026-11' UNTIL '2027-01' TIMESERIES; SELECT sum(spent) FROM bank TIMESERIES", ctx);
  assert.deepEqual(s.buckets.map(b => b.v), [S - 2, S - 1, S]);
  assert.deepEqual(s.lines[1].values, [50, 110, null]);
  near(Q.runAll('SELECT count(*) FROM plan; SELECT count(*) FROM bank', ctx).values[1], 4);
  assert.throws(() => Q.runAll('SELECT count(*) FROM plan; SELECT count(*) FROM plan FACET name', ctx), /same shape/);
  assert.throws(() => Q.runAll('SELECT count(*) FROM plan; SELECT count(*) FROM plans', ctx), /Query 2: There is no table/);
  assert.throws(() => Q.runAll(' ; ', ctx), /empty/);
  near(val('SELECT sum(received) FROM bank'), 2900);
});

test('dashboards go through the change history like the rest of the plan, in their order', () => {
  const d1 = Q.defaultDashboard('d1'), d2 = Object.assign(Q.defaultDashboard('d2'), { name: 'Second' });
  const before = { settings: {}, items: [], dashboards: [d1] };
  const after = { settings: {}, items: [], dashboards: [d2, Object.assign({}, d1, { name: 'Renamed' })] };
  const fb = E.flattenPlan(before), fa = E.flattenPlan(after);
  assert.deepEqual(E.unflattenPlan(fa).dashboards, after.dashboards, 'back as it was, in the same order');
  const ch = E.diffPlans(fb, fa);
  const text = E.describeChanges(ch, fa);
  assert.match(text, /Made the dashboard “Second”/);
  assert.match(text, /Changed the dashboard “Renamed”/);
  assert.deepEqual(E.unflattenPlan(E.applyChanges(fa, ch, 'before')).dashboards, before.dashboards, 'undo');
  assert.match(E.describeChanges(E.diffPlans(fa, fb), fb), /Removed the dashboard “Second”/);
});
