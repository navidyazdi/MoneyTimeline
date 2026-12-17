/*
 * Money Timeline - the query language behind dashboards (MTQL), in the style of New Relic's NRQL.
 * Pure functions only: parse a query, run it on the calculated plan (engine.js `compute`), turn the chart builder's form
 * into a query and back, and check stored dashboards. The app inlines this file at build time; the tests load it in Node.
 *
 *   SELECT sum(amount) FROM plan WHERE direction = 'out' FACET category SINCE M UNTIL M+11 LIMIT 8
 *   SELECT latest(total) AS 'Total' FROM balances TIMESERIES COMPARE WITH 'Bigger house'
 *   SELECT sum(amount) FROM bank WHERE amount < 0 FACET category SINCE 6 MONTHS AGO
 *
 * Copyright (c) 2026 Navid Yazdi. MIT License.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MTQuery = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------- the tables and their fields ---------- */
  // type: money (an amount), number, text, bool, month (a month index: year * 12 + month - 1)
  const TABLES = {
    plan: {
      label: 'Planned money', hint: 'Every planned payment in every month: income, costs, loans, debts, one-time items, saving',
      fields: {
        amount: { type: 'money', hint: 'The amount, always positive' },
        signed: { type: 'money', hint: 'The amount with a sign: money in +, money out and set aside −' },
        name: { type: 'text', hint: 'The item’s name' },
        kind: { type: 'text', hint: 'income, cost, loan, debt, one-time, saving, goal or agenda' },
        direction: { type: 'text', hint: 'in, out or aside (set aside: savings, goals, budget pots)' },
        category: { type: 'text', hint: 'The category' },
        account: { type: 'text', hint: 'current, savings or pot: the account it is paid from or into' },
        important: { type: 'bool', hint: 'Marked as important' },
      },
    },
    balances: {
      label: 'Balances per month', hint: 'One row per month: the balances at the end of it and its totals',
      fields: {
        total: { type: 'money', hint: 'Total balance at the end of the month' },
        current: { type: 'money', hint: 'Current account at the end of the month' },
        savings: { type: 'money', hint: 'Savings at the end of the month' },
        pots: { type: 'money', hint: 'Budget pots at the end of the month' },
        debt: { type: 'money', hint: 'Debt still to pay at the end of the month' },
        assets: { type: 'money', hint: 'What you own at the end of the month: your home, investments… (Income & costs, Assets)' },
        allDebt: { type: 'money', hint: 'Everything you owe, also loans left out of debt totals (like a mortgage)' },
        netWorth: { type: 'money', hint: 'Net worth: your money plus assets, minus everything you owe' },
        moneyIn: { type: 'money', hint: 'Money in during the month' },
        moneyOut: { type: 'money', hint: 'Money out during the month' },
        setAside: { type: 'money', hint: 'Set aside during the month' },
        leftOver: { type: 'money', hint: 'What the current account went up or down' },
      },
    },
    bank: {
      label: 'Bank transactions', hint: 'Your imported bank transactions (Bank page)',
      fields: {
        amount: { type: 'money', hint: 'The amount: money in +, money out −' },
        spent: { type: 'money', hint: 'Money out, as a positive amount (0 for money in)' },
        received: { type: 'money', hint: 'Money in (0 for money out)' },
        category: { type: 'text', hint: 'The category (from your rules, or picked by hand)' },
        name: { type: 'text', hint: 'Who paid or was paid' },
        description: { type: 'text', hint: 'The description' },
        tags: { type: 'text', hint: 'Its tags, as one text: vacation, work expense' },
        note: { type: 'text', hint: 'Your note on it' },
        date: { type: 'text', hint: 'The day, as YYYY-MM-DD' },
      },
    },
  };
  // every table also has these, worked out from the month
  const TIME_FIELDS = { month: { type: 'month', hint: 'The month' }, quarter: { type: 'quarter', hint: 'The quarter' }, year: { type: 'number', hint: 'The year' } };
  const fieldsOf = table => Object.assign({}, TABLES[table].fields, TIME_FIELDS);
  const FUNCS = {
    sum: 'Total', avg: 'Average per row', min: 'Lowest', max: 'Highest', count: 'Number of rows',
    latest: 'In the last month', earliest: 'In the first month', monthly: 'Average per month',
  };
  const FUNC_ALIASES = { average: 'avg' };
  const BUCKETS = ['month', 'quarter', 'year'];
  const KEYWORDS = ['SELECT', 'FROM', 'WHERE', 'AND', 'OR', 'NOT', 'IN', 'LIKE', 'FACET', 'SINCE', 'UNTIL', 'TIMESERIES', 'COMPARE', 'WITH', 'SCENARIO', 'LIMIT', 'AS', 'TRUE', 'FALSE', 'MONTH', 'MONTHS', 'YEAR', 'YEARS', 'AGO', 'AHEAD', 'M', 'NOW', 'START', 'END'];
  const OPS = ['=', '!=', '<', '<=', '>', '>=', 'in', 'not in', 'like', 'not like'];

  /* ---------- errors with a place in the query ---------- */
  class QueryError extends Error {
    constructor(message, pos) { super(message); this.name = 'QueryError'; this.pos = pos == null ? -1 : pos; }
  }
  // the closest word, for "did you mean"
  function closest(word, list) {
    const w = String(word).toLowerCase();
    let best = null, bd = Infinity;
    for (const c of list) {
      const s = c.toLowerCase(), m = w.length, n = s.length, d = Array.from({ length: m + 1 }, (_, i) => [i]);
      for (let j = 1; j <= n; j++) d[0][j] = j;
      for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (w[i - 1] === s[j - 1] ? 0 : 1));
      if (d[m][n] < bd) { bd = d[m][n]; best = c; }
    }
    return best && bd <= Math.max(2, Math.floor(w.length / 3)) ? best : null;
  }
  const didYouMean = (word, list) => { const c = closest(word, list); return c ? ` Did you mean “${c}”?` : ''; };

  /* ---------- reading the text ---------- */
  function tokenize(src) {
    const out = [];
    let i = 0;
    while (i < src.length) {
      const ch = src[i];
      if (/\s/.test(ch)) { i++; continue; }
      if (ch === '-' && src[i + 1] === '-') { while (i < src.length && src[i] !== '\n') i++; continue; }   // -- a comment
      const start = i;
      if (ch === "'" || ch === '"') {
        let s = ''; i++;
        while (i < src.length && src[i] !== ch) {
          if (src[i] === '\\' && i + 1 < src.length) { s += src[i + 1]; i += 2; continue; }
          s += src[i++];
        }
        if (i >= src.length) throw new QueryError('A text in quotes isn’t closed.', start);
        i++;
        out.push({ t: 'str', v: s, pos: start });
        continue;
      }
      if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(src[i + 1] || ''))) {
        while (i < src.length && /[0-9.]/.test(src[i])) i++;
        const v = Number(src.slice(start, i));
        if (!Number.isFinite(v)) throw new QueryError(`“${src.slice(start, i)}” isn’t a number.`, start);
        out.push({ t: 'num', v, pos: start });
        continue;
      }
      if (/[A-Za-z_]/.test(ch)) {
        while (i < src.length && /[A-Za-z0-9_]/.test(src[i])) i++;
        const w = src.slice(start, i);
        out.push({ t: 'word', v: w, up: w.toUpperCase(), pos: start });
        continue;
      }
      const two = src.slice(i, i + 2);
      if (['<=', '>=', '!=', '<>'].includes(two)) { out.push({ t: 'op', v: two === '<>' ? '!=' : two, pos: start }); i += 2; continue; }
      if ('=<>(),*+-'.includes(ch)) { out.push({ t: 'op', v: ch, pos: start }); i++; continue; }
      throw new QueryError(`“${ch}” can’t be used here.`, start);
    }
    out.push({ t: 'end', pos: src.length });
    return out;
  }

  /* ---------- parsing ---------- */
  // Returns { select: [{ fn, field, label }], from, where, facet, limit, timeseries, since, until, compare }
  //   where: null | { and: [...] } | { or: [...] } | { not: node } | { field, op, value }
  //   since/until: null | { base: 'M' | 'START' | 'END' | 'abs', n, mi }  (abs: mi is the month; else n months from base)
  function parse(src) {
    const tk = tokenize(String(src || ''));
    let p = 0;
    const peek = () => tk[p];
    const isWord = (w, k) => { const t = tk[p + (k || 0)]; return t.t === 'word' && t.up === w; };
    const isOp = v => tk[p].t === 'op' && tk[p].v === v;
    const next = () => tk[p++];
    const fail = (msg, t) => { throw new QueryError(msg, (t || peek()).pos); };
    const expectWord = (w, what) => { if (!isWord(w)) fail(`Expected ${w}${what ? ' ' + what : ''} here.`); return next(); };
    const expectOp = v => { if (!isOp(v)) fail(`Expected “${v}” here.`); return next(); };
    const q = { select: [], from: '', where: null, facet: null, limit: null, timeseries: null, since: null, until: null, compare: null };

    if (!tk.length || peek().t === 'end') fail('The query is empty. Start with SELECT.');
    expectWord('SELECT', '(every query starts with it)');
    // the list of what to show; checked against the table once FROM is known
    do {
      const f = next();
      if (f.t !== 'word') fail('Expected a function here, like sum(amount).', f);
      const fn = FUNC_ALIASES[f.v.toLowerCase()] || f.v.toLowerCase();
      if (!FUNCS[fn]) fail(`“${f.v}” isn’t a function.${didYouMean(f.v, Object.keys(FUNCS))} Use ${Object.keys(FUNCS).join(', ')}.`, f);
      expectOp('(');
      let field, tok = f;
      if (isOp('*')) { next(); field = '*'; }
      else { const a = next(); if (a.t !== 'word') fail('Expected a field here, like amount.', a); field = a.v; tok = a; }
      expectOp(')');
      let label = '';
      if (isWord('AS')) { next(); const l = next(); if (l.t !== 'str' && l.t !== 'word') fail('Expected a name after AS, in quotes.', l); label = l.v; }
      q.select.push({ fn, field, label, tok });
    } while (isOp(',') && next());

    expectWord('FROM');
    const tb = next();
    if (tb.t !== 'word') fail('Expected a table after FROM: plan, balances or bank.', tb);
    const from = tb.v.toLowerCase();
    if (!TABLES[from]) fail(`There is no table “${tb.v}”.${didYouMean(tb.v, Object.keys(TABLES))} Use plan, balances or bank.`, tb);
    q.from = from;
    const fields = fieldsOf(from);
    const fieldName = t => {
      if (t.t !== 'word') fail('Expected a field here.', t);
      const name = Object.keys(fields).find(k => k.toLowerCase() === t.v.toLowerCase());
      if (!name) fail(`“${from}” has no field “${t.v}”.${didYouMean(t.v, Object.keys(fields))} Its fields: ${Object.keys(fields).join(', ')}.`, t);
      return name;
    };
    q.select.forEach(s => {
      const tok = s.tok;
      delete s.tok;
      if (s.field === '*') { if (s.fn !== 'count') fail(`${s.fn}(*) doesn’t work: only count(*) does. Name a field, like ${s.fn}(amount).`, tok); return; }
      s.field = fieldName(tok);
      const ty = fields[s.field].type;
      if (s.fn !== 'count' && !['money', 'number'].includes(ty)) fail(`${s.fn}(${s.field}) can’t be worked out: “${s.field}” isn’t a number. Use count(${s.field}) or another field.`, tok);
    });

    // a time: M, M+3, M-6, NOW, START, END, '2027-01', or 6 MONTHS AGO / 2 YEARS AHEAD
    const time = () => {
      const t = peek();
      if (t.t === 'str') {
        next();
        const m = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(t.v.trim());
        if (!m || +m[2] < 1 || +m[2] > 12) fail(`“${t.v}” isn’t a month. Write it like '2027-01'.`, t);
        return { base: 'abs', n: 0, mi: +m[1] * 12 + (+m[2] - 1) };
      }
      if (t.t === 'num') {
        next();
        const unit = next();
        if (unit.t !== 'word' || !['MONTH', 'MONTHS', 'YEAR', 'YEARS'].includes(unit.up)) fail('Expected MONTHS or YEARS after the number, like 6 MONTHS AGO.', unit);
        const k = Math.round(t.v) * (unit.up.startsWith('YEAR') ? 12 : 1);
        const dir = next();
        if (dir.t !== 'word' || !['AGO', 'AHEAD'].includes(dir.up)) fail('Expected AGO or AHEAD here, like 6 MONTHS AGO.', dir);
        return { base: 'M', n: dir.up === 'AGO' ? -k : k };
      }
      if (t.t === 'word' && ['M', 'NOW', 'START', 'END'].includes(t.up)) {
        next();
        let n = 0;
        if (isOp('+') || isOp('-')) {
          const s = next(), v = next();
          if (v.t !== 'num') fail('Expected a number of months here, like M+3.', v);
          n = (s.v === '-' ? -1 : 1) * Math.round(v.v);
        }
        return { base: t.up === 'NOW' ? 'M' : t.up, n };
      }
      fail('Expected a month here: M (this month), M+3, M-6, START, END or a month like \'2027-01\'.', t);
    };
    // a value in a condition
    const value = () => {
      const t = peek();
      if (t.t === 'str') { next(); return t.v; }
      if (t.t === 'num') { next(); return t.v; }
      if (isOp('-') && tk[p + 1].t === 'num') { next(); return -next().v; }
      if (t.t === 'word' && (t.up === 'TRUE' || t.up === 'FALSE')) { next(); return t.up === 'TRUE'; }
      if (t.t === 'word' && ['M', 'NOW', 'START', 'END'].includes(t.up)) return { time: time() };
      fail('Expected a value here: a number, true, false, or a text in quotes.', t);
    };
    const comparison = () => {
      const f = next(), field = fieldName(f);
      let op;
      if (isWord('NOT')) { next(); if (isWord('IN')) { next(); op = 'not in'; } else if (isWord('LIKE')) { next(); op = 'not like'; } else fail('Expected IN or LIKE after NOT.'); }
      else if (isWord('IN')) { next(); op = 'in'; }
      else if (isWord('LIKE')) { next(); op = 'like'; }
      else if (peek().t === 'op' && ['=', '!=', '<', '<=', '>', '>='].includes(peek().v)) op = next().v;
      else fail(`Expected =, !=, <, >, IN or LIKE after “${f.v}”.`);
      let v;
      if (op === 'in' || op === 'not in') {
        expectOp('(');
        v = [];
        do v.push(value()); while (isOp(',') && next());
        expectOp(')');
      } else v = value();
      if ((op === 'like' || op === 'not like') && typeof v !== 'string') fail('LIKE needs a text in quotes, like \'%rent%\'.', f);
      return { field, op, value: v };
    };
    const factor = () => {
      if (isWord('NOT')) { next(); return { not: factor() }; }
      if (isOp('(')) { next(); const c = cond(); expectOp(')'); return c; }
      return comparison();
    };
    const term = () => { const items = [factor()]; while (isWord('AND')) { next(); items.push(factor()); } return items.length === 1 ? items[0] : { and: items }; };
    const cond = () => { const items = [term()]; while (isWord('OR')) { next(); items.push(term()); } return items.length === 1 ? items[0] : { or: items }; };

    const seen = new Set();
    const once = (w, t) => { if (seen.has(w)) fail(`${w} is in the query twice.`, t); seen.add(w); };
    while (peek().t !== 'end') {
      const t = peek();
      if (isWord('WHERE')) { once('WHERE', t); next(); q.where = cond(); }
      else if (isWord('FACET')) {
        once('FACET', t); next();
        const f = next(), name = fieldName(f);
        if (['money', 'number'].includes(fields[name].type) && name !== 'year') fail(`FACET groups by a text, like category or name; “${name}” is a number.`, f);
        q.facet = name;
      }
      else if (isWord('LIMIT')) { once('LIMIT', t); next(); const n = next(); if (n.t !== 'num' || n.v < 1) fail('Expected a number after LIMIT, like LIMIT 10.', n); q.limit = Math.min(100, Math.round(n.v)); }
      else if (isWord('SINCE')) { once('SINCE', t); next(); q.since = time(); }
      else if (isWord('UNTIL')) { once('UNTIL', t); next(); q.until = time(); }
      else if (isWord('TIMESERIES')) {
        once('TIMESERIES', t); next();
        q.timeseries = 'month';
        if (peek().t === 'word' && !KEYWORDS.includes(peek().up)) {
          const b = next(), w = b.v.toLowerCase().replace(/^by_?/, '');
          if (!BUCKETS.includes(w)) fail(`TIMESERIES groups by month, quarter or year, not “${b.v}”.`, b);
          q.timeseries = w;
        } else if (peek().t === 'word' && ['MONTH', 'YEAR'].includes(peek().up)) q.timeseries = next().up.toLowerCase();
        else if (peek().t === 'word' && peek().up === 'QUARTER') { next(); q.timeseries = 'quarter'; }
      }
      else if (isWord('COMPARE')) {
        once('COMPARE', t); next(); expectWord('WITH');
        if (isWord('SCENARIO')) next();
        const s = next();
        if (s.t !== 'str') fail('Expected the name of a plan in quotes, like COMPARE WITH \'Bigger house\'.', s);
        q.compare = s.v;
      }
      else fail(`“${t.v}” doesn’t belong here.${t.t === 'word' ? didYouMean(t.v, ['WHERE', 'FACET', 'SINCE', 'UNTIL', 'TIMESERIES', 'COMPARE', 'LIMIT']) : ''} After FROM come WHERE, FACET, SINCE, UNTIL, TIMESERIES, COMPARE WITH or LIMIT.`, t);
    }
    if (q.compare && q.from === 'bank') throw new QueryError('COMPARE WITH works for plan and balances: your bank transactions are the same in every plan.', -1);
    if (q.facet && q.timeseries && q.select.length > 1) throw new QueryError('With FACET and TIMESERIES together, show one thing: one line per group.', -1);
    return q;
  }

  /* ---------- the rows of each table ---------- */
  const KIND_WORDS = { income: 'income', expense: 'cost', loan: 'loan', debt: 'debt', once: 'one-time', saving: 'saving', goal: 'goal' };
  const DIR_OF = { income: 'in', extra: 'in', costs: 'out', loans: 'out', debts: 'out', spend: 'out', saved: 'aside', budget: 'aside' };
  function categoryOf(r) {
    const it = r.item;
    if (r.group === 'loans' || r.group === 'debts') return 'Loans & debts';
    if (r.group === 'saved') return it.kind === 'goal' ? 'Goals' : 'Savings';
    if (r.group === 'income' || r.group === 'extra') return it.category || 'Income';
    return it.category || 'Other';
  }
  const accountOf = a => !a || a === 'current' ? 'current' : a === 'savings' ? 'savings' : 'pot';
  function planRows(c) {
    const out = [];
    for (const r of c.rows) {
      if (r.group === 'move') continue;   // between your own accounts (0.33): no money in, out or set aside
      const dir = DIR_OF[r.group] || 'out', kind = r.item.virtual ? 'agenda' : (KIND_WORDS[r.item.kind] || r.item.kind);
      const base = { name: r.item.name || 'Untitled', kind, direction: dir, category: categoryOf(r), account: accountOf(r.acct), important: !!r.item.important };
      r.values.forEach((v, i) => { if (v > 0.004) out.push(Object.assign({ month: c.S + i, amount: v, signed: dir === 'in' ? v : -v }, base)); });
    }
    return out;
  }
  function balanceRows(c) {
    const out = [];
    for (let i = 0; i < c.H; i++) out.push({ month: c.S + i, total: c.total[i], current: c.current[i], savings: c.savings[i], pots: c.potTotal[i], debt: c.debt[i], assets: c.assets ? c.assets[i] : 0, allDebt: c.debtAll ? c.debtAll[i] : c.debt[i], netWorth: c.netWorth ? c.netWorth[i] : c.total[i] - c.debt[i], moneyIn: c.totalIn[i], moneyOut: c.totalOut[i], setAside: c.setAside[i], leftOver: c.leftover[i] });
    return out;
  }
  // bank: [{ date, amount, category, name, description, tags, note, splits }] (the app works out each category from your
  // rules). A split transaction (splits: [{ amount, cat }], with the transaction's sign) is one row per part: the rest
  // of the amount in its own category, each part in the part's category, so spending per category counts them.
  function bankParts(t) {
    const a = +t.amount, sp = (Array.isArray(t.splits) ? t.splits : []).filter(s => s && Math.abs(+s.amount) >= 0.005 && s.cat);
    if (!sp.length) return [{ amount: a, category: t.category }];
    const parts = sp.map(s => ({ amount: (a < 0 ? -1 : 1) * Math.abs(+s.amount), category: String(s.cat) }));
    const rest = Math.round((a - parts.reduce((x, p) => x + p.amount, 0)) * 100) / 100;
    return (Math.abs(rest) >= 0.005 ? [{ amount: rest, category: t.category }] : []).concat(parts);
  }
  function bankRows(bank) {
    const out = [];
    (bank || []).filter(t => t && /^\d{4}-\d{2}-\d{2}$/.test(t.date || '') && Number.isFinite(+t.amount)).forEach(t => {
      const base = { month: +t.date.slice(0, 4) * 12 + (+t.date.slice(5, 7) - 1), date: t.date, name: t.name || '', description: t.description || '', tags: Array.isArray(t.tags) ? t.tags.join(', ') : '', note: t.note || '' };
      bankParts(t).forEach(p => out.push(Object.assign({ amount: p.amount, spent: Math.max(0, -p.amount), received: Math.max(0, p.amount), category: p.category || 'Uncategorized' }, base)));
    });
    return out;
  }
  function valueOf(row, field) {
    if (field === 'year') return Math.floor(row.month / 12);
    if (field === 'quarter') return Math.floor(row.month / 12) * 4 + Math.floor((row.month % 12) / 3);
    return row[field];
  }

  /* ---------- conditions ---------- */
  const likeRe = pat => new RegExp('^' + pat.split('%').map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/_/g, '.')).join('.*') + '$', 'i');
  function cmpValue(field, v, ctx) {
    if (v && typeof v === 'object' && v.time) return resolveTime(v.time, ctx);
    if (field === 'month' && typeof v === 'string' && /^\d{4}-\d{2}$/.test(v)) return +v.slice(0, 4) * 12 + (+v.slice(5, 7) - 1);
    return v;
  }
  function test(node, row, ctx) {
    if (!node) return true;
    if (node.and) return node.and.every(n => test(n, row, ctx));
    if (node.or) return node.or.some(n => test(n, row, ctx));
    if (node.not) return !test(node.not, row, ctx);
    const a = valueOf(row, node.field);
    const eq = (x, y) => typeof x === 'string' && typeof y === 'string' ? x.toLowerCase() === y.toLowerCase() : x === y || (typeof x === 'number' && typeof y === 'string' && y.trim() !== '' && x === +y);
    const b = Array.isArray(node.value) ? node.value.map(v => cmpValue(node.field, v, ctx)) : cmpValue(node.field, node.value, ctx);
    switch (node.op) {
      case '=': return eq(a, b);
      case '!=': return !eq(a, b);
      case '<': return a < b;
      case '<=': return a <= b;
      case '>': return a > b;
      case '>=': return a >= b;
      case 'in': return b.some(v => eq(a, v));
      case 'not in': return !b.some(v => eq(a, v));
      case 'like': return likeRe(b).test(String(a));
      case 'not like': return !likeRe(b).test(String(a));
    }
    return false;
  }

  /* ---------- time ---------- */
  function resolveTime(t, ctx) {
    if (!t) return null;
    if (t.base === 'abs') return t.mi;
    const c = ctx.c;
    const base = t.base === 'START' ? c.S : t.base === 'END' ? c.S + c.H - 1 : ctx.nowMi;
    return base + (t.n || 0);
  }
  function bucketKey(mi, by) { return by === 'year' ? Math.floor(mi / 12) : by === 'quarter' ? Math.floor(mi / 12) * 4 + Math.floor((mi % 12) / 3) : mi; }
  function bucketStart(k, by) { return by === 'year' ? k * 12 : by === 'quarter' ? Math.floor(k / 4) * 12 + (k % 4) * 3 : k; }
  function bucketLen(k, by) { return by === 'year' ? 12 : by === 'quarter' ? 3 : 1; }

  /* ---------- working out the numbers ---------- */
  function aggregate(fn, field, rows, months) {
    if (fn === 'count') return field === '*' ? rows.length : rows.filter(r => valueOf(r, field) != null && valueOf(r, field) !== '').length;
    const vals = rows.map(r => +valueOf(r, field)).filter(Number.isFinite);
    switch (fn) {
      case 'sum': return vals.reduce((a, v) => a + v, 0);
      case 'avg': return vals.length ? vals.reduce((a, v) => a + v, 0) / vals.length : null;
      case 'min': return vals.length ? Math.min(...vals) : null;
      case 'max': return vals.length ? Math.max(...vals) : null;
      case 'monthly': return months > 0 ? vals.reduce((a, v) => a + v, 0) / months : null;
      case 'latest': case 'earliest': {
        if (!rows.length) return null;
        const m = rows.reduce((a, r) => fn === 'latest' ? Math.max(a, r.month) : Math.min(a, r.month), fn === 'latest' ? -Infinity : Infinity);
        return rows.filter(r => r.month === m).reduce((a, r) => a + (+valueOf(r, field) || 0), 0);
      }
    }
    return null;
  }
  const unitOf = (s, table) => s.fn === 'count' ? 'count' : (fieldsOf(table)[s.field] || {}).type === 'money' ? 'money' : 'number';
  const labelOf = s => s.label || `${s.fn}(${s.field})`;

  // ctx: { c, nowMi, bank, name, plan(name) -> { name, c } | null }; over: { since, until } from the dashboard (used when
  // the query has none). Returns
  //   { type: 'value', cols: [{ label, unit, plan }], values: [n] }
  //   { type: 'facet', facet, keys: [{ t, v }], cols, rows: [[n]] }
  //   { type: 'series', by, buckets: [{ t, v }], lines: [{ label, unit, plan, values: [n] }] }
  // plus range: [from, to] (month indexes) and rowsSeen.
  function run(q, ctx, over) {
    if (typeof q === 'string') q = parse(q);
    over = over || {};
    const plans = [{ name: ctx.name || 'This plan', c: ctx.c }];
    if (q.compare) {
      const other = ctx.plan && ctx.plan(q.compare);
      if (!other) throw new QueryError(`There is no plan called “${q.compare}”.`, -1);
      plans.push(other);
    }
    // the months to look at: the query's own, else the dashboard's, else everything there is
    const rowsFor = c => q.from === 'plan' ? planRows(c) : q.from === 'balances' ? balanceRows(c) : bankRows(ctx.bank);
    const all = plans.map(pl => rowsFor(pl.c));
    let lo, hi;
    if (q.from === 'bank') {
      const ms = all[0].map(r => r.month);
      lo = ms.length ? Math.min(...ms) : ctx.nowMi; hi = ms.length ? Math.max(...ms) : ctx.nowMi;
    } else { lo = ctx.c.S; hi = ctx.c.S + ctx.c.H - 1; }
    const since = q.since ? resolveTime(q.since, ctx) : over.since ? resolveTime(over.since, ctx) : null;
    const until = q.until ? resolveTime(q.until, ctx) : over.until ? resolveTime(over.until, ctx) : null;
    const from = since != null ? since : lo, to = until != null ? until : hi;
    if (from > to) throw new QueryError('SINCE is after UNTIL: there are no months in between.', -1);
    // the plan only has months from its start to its end
    const dataFrom = q.from === 'bank' ? from : Math.max(from, lo), dataTo = q.from === 'bank' ? to : Math.min(to, hi);
    const months = Math.max(0, dataTo - dataFrom + 1);
    const pick = rows => rows.filter(r => r.month >= from && r.month <= to && test(q.where, r, ctx));
    const sets = all.map(pick);
    const multi = plans.length > 1;
    const cols = [];
    plans.forEach(pl => q.select.forEach(s => cols.push({ label: labelOf(s) + (multi ? ' · ' + pl.name : ''), unit: unitOf(s, q.from), plan: pl.name, s })));
    const res = { range: [from, to], rowsSeen: sets.reduce((a, s) => a + s.length, 0) };
    const timeFacet = BUCKETS.includes(q.facet);

    if (q.timeseries) {
      const by = q.timeseries, keys = [];
      for (let m = from; m <= to; m++) { const k = bucketKey(m, by); if (keys[keys.length - 1] !== k) keys.push(k); }
      const inBucket = (rows, k) => rows.filter(r => bucketKey(r.month, by) === k);
      const monthsIn = k => { const s = Math.max(bucketStart(k, by), dataFrom), e = Math.min(bucketStart(k, by) + bucketLen(k, by) - 1, dataTo); return Math.max(0, e - s + 1); };
      const lines = [];
      if (q.facet) {
        const s = q.select[0];
        sets.forEach((rows, pi) => {
          const groups = facetGroups(rows, q, s, months, timeFacet);
          groups.forEach(g => lines.push({ label: g.label + (multi ? ' · ' + plans[pi].name : ''), key: g.key, unit: unitOf(s, q.from), plan: plans[pi].name, values: keys.map(k => aggregate(s.fn, s.field, inBucket(g.rows, k), monthsIn(k))) }));
        });
      } else {
        sets.forEach((rows, pi) => q.select.forEach(s => lines.push({ label: labelOf(s) + (multi ? ' · ' + plans[pi].name : ''), unit: unitOf(s, q.from), plan: plans[pi].name, values: keys.map(k => aggregate(s.fn, s.field, inBucket(rows, k), monthsIn(k))) })));
      }
      return Object.assign(res, { type: 'series', by, buckets: keys.map(v => ({ t: by, v })), lines });
    }
    if (q.facet) {
      // the groups of the first plan decide the order; a compared plan uses the same groups
      const s0 = q.select[0];
      const groups = facetGroups(sets[0], q, s0, months, timeFacet);
      if (multi) sets.slice(1).forEach(rows => facetGroups(rows, Object.assign({}, q, { limit: 1000 }), s0, months, timeFacet).forEach(g => { if (!groups.some(x => sameKey(x.key, g.key)) && !groups.some(x => x.other)) groups.push(Object.assign({}, g, { rows: [] })); }));
      const rows = groups.map(g => {
        const out = [];
        sets.forEach(set => {
          const inG = g.other ? set.filter(r => !groups.some(x => !x.other && sameKey(x.key, keyOf(r, q.facet)))) : set.filter(r => sameKey(keyOf(r, q.facet), g.key));
          q.select.forEach(s => out.push(aggregate(s.fn, s.field, inG, months)));
        });
        return out;
      });
      return Object.assign(res, { type: 'facet', facet: q.facet, keys: groups.map(g => g.other ? { t: 'other', v: 'Other' } : g.key), cols: cols.map(({ label, unit, plan }) => ({ label, unit, plan })), rows });
    }
    const values = [];
    sets.forEach(set => q.select.forEach(s => values.push(aggregate(s.fn, s.field, set, months))));
    return Object.assign(res, { type: 'value', cols: cols.map(({ label, unit, plan }) => ({ label, unit, plan })), values });
  }
  const keyOf = (r, field) => {
    const v = valueOf(r, field);
    if (BUCKETS.includes(field)) return { t: field, v };
    if (typeof v === 'boolean') return { t: 'bool', v };
    return { t: 'text', v: v == null || v === '' ? '(none)' : String(v) };
  };
  const sameKey = (a, b) => a.t === b.t && (a.t === 'text' ? String(a.v).toLowerCase() === String(b.v).toLowerCase() : a.v === b.v);
  // the groups of a FACET: by time in time order, else the biggest first, the rest together as "Other"
  function facetGroups(rows, q, s, months, timeFacet) {
    const map = new Map();
    rows.forEach(r => {
      const k = keyOf(r, q.facet), id = k.t + ':' + (k.t === 'text' ? String(k.v).toLowerCase() : k.v);
      if (!map.has(id)) map.set(id, { key: k, label: String(k.v), rows: [] });
      map.get(id).rows.push(r);
    });
    let groups = [...map.values()];
    if (timeFacet) { groups.sort((a, b) => a.key.v - b.key.v); return q.limit ? groups.slice(0, q.limit) : groups; }
    groups.forEach(g => { g.size = Math.abs(aggregate(s.fn, s.field, g.rows, months) || 0); });
    groups.sort((a, b) => b.size - a.size || String(a.label).localeCompare(String(b.label)));
    const limit = q.limit || 10;
    if (groups.length > limit) {
      const rest = groups.slice(limit);
      groups = groups.slice(0, limit);
      groups.push({ key: { t: 'other', v: 'Other' }, label: 'Other', other: true, rows: [].concat(...rest.map(g => g.rows)) });
    }
    return groups;
  }

  /* ---------- several queries in one chart, separated by ";" ---------- */
  // for example what you planned per category next to what your bank says you spent
  function splitQueries(text) {
    const out = [];
    let cur = '', quote = '';
    for (let i = 0; i < String(text || '').length; i++) {
      const ch = text[i];
      if (quote) { cur += ch; if (ch === '\\') { cur += text[++i] || ''; continue; } if (ch === quote) quote = ''; continue; }
      if (ch === "'" || ch === '"') { quote = ch; cur += ch; continue; }
      if (ch === ';') { out.push(cur); cur = ''; continue; }
      cur += ch;
    }
    out.push(cur);
    return out.map(s => s.trim()).filter(Boolean);
  }
  const keyId = k => k.t + ':' + (k.t === 'text' ? String(k.v).toLowerCase() : k.v);
  function runAll(text, ctx, over) {
    const qs = splitQueries(text);
    if (!qs.length) throw new QueryError('The query is empty. Start with SELECT.', 0);
    const rs = qs.map((q, i) => { try { return run(q, ctx, over); } catch (e) { if (qs.length > 1 && e instanceof QueryError) e.message = `Query ${i + 1}: ${e.message}`; throw e; } });
    if (rs.length === 1) return rs[0];
    const type = rs[0].type;
    if (rs.some(r => r.type !== type)) throw new QueryError('All queries in one chart need the same shape: all with FACET, all with TIMESERIES, or neither.', -1);
    const out = { type, range: [Math.min(...rs.map(r => r.range[0])), Math.max(...rs.map(r => r.range[1]))], rowsSeen: rs.reduce((a, r) => a + r.rowsSeen, 0) };
    if (type === 'value') return Object.assign(out, { cols: [].concat(...rs.map(r => r.cols)), values: [].concat(...rs.map(r => r.values)) });
    if (type === 'facet') {
      const keys = [], at = new Map();
      rs.forEach(r => r.keys.forEach(k => { const id = keyId(k); if (!at.has(id)) { at.set(id, keys.length); keys.push(k); } }));
      const rows = keys.map(() => []);
      rs.forEach(r => {
        const pos = new Map(r.keys.map((k, i) => [keyId(k), i]));
        keys.forEach((k, i) => { const j = pos.get(keyId(k)); r.cols.forEach((_, c) => rows[i].push(j == null ? null : r.rows[j][c])); });
      });
      return Object.assign(out, { facet: rs[0].facet, keys, cols: [].concat(...rs.map(r => r.cols)), rows });
    }
    if (rs.some(r => r.by !== rs[0].by)) throw new QueryError('All queries in one chart need the same TIMESERIES: month, quarter or year.', -1);
    const vs = [...new Set([].concat(...rs.map(r => r.buckets.map(b => b.v))))].sort((a, b) => a - b);
    const lines = [];
    rs.forEach(r => { const pos = new Map(r.buckets.map((b, i) => [b.v, i])); r.lines.forEach(l => lines.push(Object.assign({}, l, { values: vs.map(v => pos.has(v) ? l.values[pos.get(v)] : null) }))); });
    return Object.assign(out, { by: rs[0].by, buckets: vs.map(v => ({ t: rs[0].by, v })), lines });
  }

  /* ---------- the builder's form <-> the query text ---------- */
  // spec: { table, measures: [{ fn, field, label }], filters: [{ field, op, value }], facet, limit, timeseries, since, until, compare }
  // (since/until as text: 'M-6', 'START', '2027-01'; '' for none). custom: true when the WHERE can't be shown as a list.
  const fmtTime = t => !t ? '' : t.base === 'abs' ? `'${Math.floor(t.mi / 12)}-${String(t.mi % 12 + 1).padStart(2, '0')}'` : t.base + (t.n > 0 ? '+' + t.n : t.n < 0 ? '-' + -t.n : '');
  const quote = s => "'" + String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
  function fmtValue(v) {
    if (Array.isArray(v)) return '(' + v.map(fmtValue).join(', ') + ')';
    if (v && typeof v === 'object' && v.time) return fmtTime(v.time);
    if (typeof v === 'boolean') return v ? 'true' : 'false';
    if (typeof v === 'number') return String(v);
    return quote(v);
  }
  function fmtCond(n, top) {
    if (n.and) return n.and.map(x => fmtCond(x)).join(' AND ');
    if (n.or) { const s = n.or.map(x => fmtCond(x)).join(' OR '); return top ? s : '(' + s + ')'; }
    if (n.not) return 'NOT ' + (n.not.field ? fmtCond(n.not) : '(' + fmtCond(n.not, true) + ')');
    return `${n.field} ${n.op.toUpperCase()} ${fmtValue(n.value)}`;
  }
  // a parsed query back to text, in the usual order
  function format(q) {
    const parts = ['SELECT ' + q.select.map(s => `${s.fn}(${s.field})${s.label ? ' AS ' + quote(s.label) : ''}`).join(', '), 'FROM ' + q.from];
    if (q.where) parts.push('WHERE ' + fmtCond(q.where, true));
    if (q.facet) parts.push('FACET ' + q.facet);
    if (q.since) parts.push('SINCE ' + fmtTime(q.since));
    if (q.until) parts.push('UNTIL ' + fmtTime(q.until));
    if (q.timeseries) parts.push('TIMESERIES' + (q.timeseries !== 'month' ? ' ' + q.timeseries : ''));
    if (q.compare) parts.push('COMPARE WITH ' + quote(q.compare));
    if (q.limit) parts.push('LIMIT ' + q.limit);
    return parts.join(' ');
  }
  function parseTimeText(s) {
    if (!s) return null;
    return parse(`SELECT count(*) FROM balances SINCE ${s}`).since;
  }
  function toQuery(spec) {
    const measures = (spec.measures || []).filter(m => m && m.fn);
    const q = {
      select: (measures.length ? measures : [{ fn: 'count', field: '*' }]).map(m => ({ fn: m.fn, field: m.fn === 'count' && !m.field ? '*' : m.field || '*', label: m.label || '' })),
      from: spec.table || 'plan', where: null, facet: spec.facet || null, limit: spec.limit ? +spec.limit : null,
      timeseries: spec.timeseries || null, since: parseTimeText(spec.since), until: parseTimeText(spec.until), compare: spec.compare || null,
    };
    const conds = (spec.filters || []).filter(f => f && f.field && f.op).map(f => ({ field: f.field, op: f.op, value: f.value }));
    if (conds.length) q.where = conds.length === 1 ? conds[0] : { and: conds };
    return format(q);
  }
  function toSpec(q) {
    if (typeof q === 'string') q = parse(q);
    const spec = {
      table: q.from, measures: q.select.map(s => ({ fn: s.fn, field: s.field, label: s.label || '' })), filters: [], facet: q.facet || '', limit: q.limit || '',
      timeseries: q.timeseries || '', since: fmtTime(q.since), until: fmtTime(q.until), compare: q.compare || '', custom: false,
    };
    const flat = !q.where ? [] : q.where.and ? q.where.and : [q.where];
    if (flat.every(n => n.field)) spec.filters = flat.map(n => ({ field: n.field, op: n.op, value: n.value }));
    else spec.custom = true;
    return spec;
  }
  // the values a field has, to suggest in a filter (the most used first)
  function valuesOf(table, field, ctx) {
    const rows = table === 'plan' ? planRows(ctx.c) : table === 'balances' ? balanceRows(ctx.c) : bankRows(ctx.bank);
    const count = new Map();
    rows.forEach(r => { const v = valueOf(r, field); if (typeof v === 'string' && v) count.set(v, (count.get(v) || 0) + 1); });
    return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 60).map(e => e[0]);
  }
  // words to offer while typing: what fits after the text before the cursor
  function suggest(text, ctx) {
    const before = String(text || ''), m = /([A-Za-z_]*)$/.exec(before), word = m ? m[1] : '';
    const prev = before.slice(0, before.length - word.length).trimEnd();
    const table = (/\bFROM\s+([A-Za-z_]+)/i.exec(before) || [])[1];
    const tbl = table && TABLES[table.toLowerCase()] ? table.toLowerCase() : null;
    let opts;
    if (/\bFROM$/i.test(prev)) opts = Object.keys(TABLES);
    else if (/(^|\s)SELECT$/i.test(prev) || /,$/.test(prev) && !/\bFROM\b/i.test(before)) opts = Object.keys(FUNCS).map(f => f + '(');
    else if (/\($/.test(prev) && !/\bFROM\b/i.test(before)) opts = ['*'].concat(Object.keys(tbl ? fieldsOf(tbl) : Object.assign({}, TABLES.plan.fields, TABLES.balances.fields, TIME_FIELDS)));
    else if (/\b(WHERE|AND|OR|NOT|FACET)$/i.test(prev)) opts = Object.keys(tbl ? fieldsOf(tbl) : TIME_FIELDS);
    else if (/\b(SINCE|UNTIL)$/i.test(prev)) opts = ['M', 'M-6', 'M+12', 'START', 'END'];
    else if (/\bTIMESERIES$/i.test(prev)) opts = BUCKETS;
    else if (/(=|!=|IN \(|LIKE)\s*$/i.test(prev) && tbl && ctx) {
      const f = (/([A-Za-z_]+)\s*(=|!=|IN \(|LIKE)\s*$/i.exec(prev) || [])[1];
      opts = f && fieldsOf(tbl)[f] ? valuesOf(tbl, f, ctx).map(quote) : [];
    } else opts = ['WHERE', 'FACET', 'SINCE', 'UNTIL', 'TIMESERIES', 'COMPARE WITH', 'LIMIT', 'AND', 'OR', 'AS'];
    const w = word.toLowerCase();
    return { word, options: opts.filter(o => o.toLowerCase().startsWith(w) && o.toLowerCase() !== w).slice(0, 12) };
  }

  /* ---------- dashboards as they are stored with the plan ---------- */
  // [{ id, name, since, until, plan, widgets: [{ id, title, type, query, text, w, h, thresholds, hidden }] }]
  //   type: line, area, bar, stacked, donut, flow, number, table, heatmap or text (a note in simple Markdown)
  //   w: width in twelfths (3, 4, 6, 8 or 12); h: 1 (normal) or 2 (tall)
  //   thresholds (number widgets): { warn, crit, dir: 'below' | 'above' }
  const TYPES = ['line', 'area', 'bar', 'stacked', 'donut', 'flow', 'number', 'table', 'heatmap', 'text'];
  const WIDTHS = [3, 4, 6, 8, 12];
  const str = (v, n) => String(v == null ? '' : v).slice(0, n);
  const timeText = v => { if (!v) return ''; try { return parseTimeText(String(v)) ? String(v).slice(0, 20) : ''; } catch (e) { return ''; } };
  function normWidget(w) {
    if (!w || typeof w !== 'object' || !w.id) return null;
    const type = TYPES.includes(w.type) ? w.type : 'line';
    const out = { id: str(w.id, 40), title: str(w.title, 80), type, w: WIDTHS.includes(+w.w) ? +w.w : 6, h: +w.h === 2 ? 2 : 1 };
    if (type === 'text') out.text = str(w.text, 5000);
    else out.query = str(w.query, 2000);
    if (type === 'number' && w.thresholds && typeof w.thresholds === 'object') {
      const n = v => v === '' || v == null || !Number.isFinite(+v) ? null : +v;
      const th = { warn: n(w.thresholds.warn), crit: n(w.thresholds.crit), dir: w.thresholds.dir === 'above' ? 'above' : 'below' };
      if (th.warn != null || th.crit != null) out.thresholds = th;
    }
    return out;
  }
  function normDashboards(arr) {
    const seen = new Set();
    return (Array.isArray(arr) ? arr : []).filter(d => d && d.id && !seen.has(d.id) && seen.add(d.id)).slice(0, 50).map(d => {
      const ws = new Set();
      return {
        id: str(d.id, 40), name: str(d.name, 60).trim() || 'Dashboard', since: timeText(d.since), until: timeText(d.until), plan: str(d.plan, 40),
        widgets: (Array.isArray(d.widgets) ? d.widgets : []).map(normWidget).filter(w => w && !ws.has(w.id) && ws.add(w.id)).slice(0, 60),
      };
    });
  }
  // the dashboard you start with: the overview's charts, as queries you can change. t translates a title.
  function defaultDashboard(id, t) {
    t = t || (s => s);
    let n = 0;
    const L = s => quote(t(s));   // a label in the query, in your language
    const w = (title, type, query, width, more) => Object.assign({ id: id + '-w' + (++n), title: t(title), type, query, w: width || 6, h: 1 }, more || {});
    return {
      id, name: t('My charts'), since: '', until: '', plan: '',
      widgets: [
        { id: id + '-w0', title: t('About this dashboard'), type: 'text', w: 12, h: 1, text: t('These charts are made with queries, and every one can be changed: open ⋯ on a chart and choose Edit. Add your own with **Add chart**, or start a new dashboard. The time and plan at the top apply to every chart that doesn’t set its own.') },
        w('Total at the end of the plan', 'number', `SELECT latest(total) AS ${L('Total')} FROM balances`, 3),
        w('Lowest total balance', 'number', `SELECT min(total) AS ${L('Lowest')} FROM balances`, 3),
        w('Money in per month', 'number', `SELECT monthly(moneyIn) AS ${L('Money in')} FROM balances SINCE M UNTIL M+11`, 3),
        w('Money out per month', 'number', `SELECT monthly(moneyOut) AS ${L('Money out')} FROM balances SINCE M UNTIL M+11`, 3),
        w('Balance over time', 'line', `SELECT latest(total) AS ${L('Total')}, latest(current) AS ${L('Current account')}, latest(savings) AS ${L('Savings')}, latest(pots) AS ${L('Budget pots')} FROM balances TIMESERIES`, 12, { h: 2 }),
        w('Money in and out, next 12 months', 'bar', `SELECT sum(moneyIn) AS ${L('Money in')}, sum(moneyOut) AS ${L('Money out')} FROM balances SINCE M UNTIL M+11 TIMESERIES`, 6),
        w('Where the money goes, per month', 'donut', "SELECT monthly(amount) FROM plan WHERE direction = 'out' FACET category SINCE M UNTIL M+11 LIMIT 8", 6),
        w('Where this month’s money goes', 'flow', "SELECT sum(signed) FROM plan FACET category SINCE M UNTIL M LIMIT 12", 12, { h: 2 }),
        w('Costs per category over time', 'stacked', "SELECT sum(amount) FROM plan WHERE direction = 'out' FACET category SINCE M UNTIL M+11 TIMESERIES LIMIT 6", 6),
        w('Net worth over time', 'line', `SELECT latest(netWorth) AS ${L('Net worth')}, latest(assets) AS ${L('Assets')}, latest(allDebt) AS ${L('All debt')} FROM balances TIMESERIES`, 6),
        w('Debt over time', 'area', `SELECT latest(debt) AS ${L('Debt')} FROM balances TIMESERIES`, 6),
        w('Biggest costs, per month', 'bar', `SELECT monthly(amount) AS ${L('Per month')} FROM plan WHERE direction = 'out' FACET name SINCE M UNTIL M+11 LIMIT 10`, 6),
        w('Year by year', 'table', `SELECT sum(moneyIn) AS ${L('Money in')}, sum(moneyOut) AS ${L('Money out')}, sum(setAside) AS ${L('Set aside')}, latest(total) AS ${L('End balance')} FROM balances FACET year`, 6),
        w('Planned and spent per category, last 6 months', 'bar', `SELECT monthly(amount) AS ${L('Planned')} FROM plan WHERE direction = 'out' FACET category SINCE M-5 UNTIL M LIMIT 10; SELECT monthly(spent) AS ${L('Spent (bank)')} FROM bank WHERE spent > 0 FACET category SINCE M-5 UNTIL M LIMIT 10`, 12),
      ],
    };
  }

  return { TABLES, TIME_FIELDS, FUNCS, BUCKETS, OPS, TYPES, WIDTHS, QueryError, fieldsOf, tokenize, parse, run, runAll, splitQueries, format, fmtTime, fmtValue, parseTimeText, toQuery, toSpec, valuesOf, suggest, normDashboards, normWidget, defaultDashboard, planRows, balanceRows, bankRows, resolveTime };
});
