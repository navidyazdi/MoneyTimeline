// Money Timeline: the screen's logic that doesn't need a browser, as pure functions, so unit tests cover it
// (test/unit/ui.test.js). The parts in src/app/*.js measure the page, call these, and draw the result.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MTUi = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------- charts ---------- */
  // a chart's scale: round steps (1, 2, 2.5, 5 or 10 × a power of ten) from below min to above max, about count steps
  function niceDomain(min, max, count) {
    if (!(max > min)) { max = min + 100; }
    const rough = (max - min) / Math.max(1, count);
    const mag = Math.pow(10, Math.floor(Math.log10(rough)));
    const n = rough / mag;
    const step = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
    const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
    const ticks = [];
    for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
    return { lo, hi, ticks };
  }

  // the flow chart (Dashboards): groups with money in on the left, money out on the right, a bar in the middle.
  // groups: [{ label, v }] (v > 0 money in, v < 0 money out). What doesn't balance is a "rest" node: left over on the
  // right, or taken from your balance on the left. Returns null when there is nothing to draw.
  function flowLayout(groups, W, H, names) {
    names = names || { leftOver: 'Left over', fromBalance: 'From your balance' };
    const ins = [], outs = [];
    (groups || []).forEach(g => { const v = +g.v || 0; if (v > 0.004) ins.push({ label: g.label, v }); else if (v < -0.004) outs.push({ label: g.label, v: -v }); });
    if (!ins.length && !outs.length) return null;
    const sin = ins.reduce((a, x) => a + x.v, 0), sout = outs.reduce((a, x) => a + x.v, 0);
    if (sin > sout + 0.5) outs.push({ label: names.leftOver, v: sin - sout, rest: true });
    else if (sout > sin + 0.5) ins.push({ label: names.fromBalance, v: sout - sin, rest: true });
    const order = (a, b) => (!!a.rest - !!b.rest) || b.v - a.v;
    ins.sort(order); outs.sort(order);
    const total = Math.max(sin, sout), labelW = Math.min(170, Math.round(W * 0.27)), nodeW = 10, gap = 4;
    const h = Math.max(H, 20 * Math.max(ins.length, outs.length) + 10);
    const place = (side, x) => {
      const k = (h - 8 - gap * (side.length - 1)) / total;
      let y = 4;
      return side.map((n, i) => { const hh = Math.max(1.5, n.v * k); const o = Object.assign({}, n, { x, y, h: hh, i }); y += hh + gap; return o; });
    };
    const left = place(ins, labelW), right = place(outs, W - labelW - nodeW);
    const mid = { x: W / 2 - nodeW / 2, y: 4, h: h - 8 };
    // the bands meet the middle bar stacked in the same order
    const km = mid.h / total;
    let ym = mid.y;
    const bandsIn = left.map(n => { const hh = n.v * km; const b = { from: n.x + nodeW, to: mid.x, ya: n.y, yb: ym, h: Math.min(hh, n.h), node: n }; ym += hh; return b; });
    ym = mid.y;
    const bandsOut = right.map(n => { const hh = n.v * km; const b = { from: mid.x + nodeW, to: n.x, ya: ym, yb: n.y, h: Math.min(hh, n.h), node: n }; ym += hh; return b; });
    return { left, right, mid, bands: bandsIn.concat(bandsOut), h, total, labelW, nodeW, grow: h > H };
  }

  // the Cash flow chart: nodes in columns (col 0 .. last), bands between them as wide as the money. tree: { nodes:
  // [{ id, col, value, parent? }], links: [{ s, t, value }] } (engine flowTree). One scale for all columns, so the
  // fullest column fills the height; nodes of the last column sit next to their parent where they can. Every label
  // goes right of its node (the last column has room kept for it); lines: 2 (name and amount), 1 or 0 by height.
  // a label cut to the room it has (about px per letter), with … at the end
  function fitText(s, room, px) {
    s = String(s || ''); const max = Math.floor(room / (px || 6.8));
    if (s.length <= max) return s;
    return max < 4 ? '' : s.slice(0, max - 1).trimEnd() + '…';
  }
  function sankeyLayout(tree, W, H, o) {
    o = Object.assign({ nodeW: 12, gap: 8, minH: 2, labelW: Math.min(190, Math.round(W * 0.3)), pad: 2 }, o);
    const nodes = (tree && tree.nodes || []).filter(n => n.value > 0.004).map(n => Object.assign({}, n));
    if (!nodes.length) return null;
    const byId = new Map(nodes.map(n => [n.id, n]));
    const links = (tree.links || []).filter(l => l.value > 0.004 && byId.has(l.s) && byId.has(l.t)).map(l => Object.assign({}, l));
    const last = Math.max(...nodes.map(n => n.col));
    const cols = []; for (let c = 0; c <= last; c++) cols.push(nodes.filter(n => n.col === c));
    const span = W - o.pad - o.labelW - o.nodeW;
    // the scale: the column that needs the most room (money plus gaps) fills the height
    let k = Infinity;
    cols.forEach(col => { const sum = col.reduce((a, n) => a + n.value, 0); if (sum > 0) k = Math.min(k, (H - o.gap * (col.length - 1)) / sum); });
    if (!(k > 0) || !isFinite(k)) k = 1;
    cols.forEach((col, c) => {
      const x = o.pad + (last ? span * c / last : 0);
      col.forEach(n => { n.x = x; n.w = o.nodeW; n.h = Math.max(o.minH, n.value * k); });
    });
    const stack = (list, y0) => { let y = y0; list.forEach(n => { n.y = y; y += n.h + o.gap; }); return y - o.gap; };
    // columns of their own: centred
    cols.forEach((col, c) => {
      if (c === last && last > 2 && col.every(n => n.parent)) return;
      const hh = col.reduce((a, n) => a + n.h, 0) + o.gap * (col.length - 1);
      stack(col, Math.max(0, (H - hh) / 2));
    });
    // the last column: each parent's children together, centred on the parent, pushed down and up so they don't overlap
    if (last > 2 && cols[last].every(n => n.parent)) {
      const blocks = [];
      cols[last - 1].forEach(p => { const kids = cols[last].filter(n => n.parent === p.id); if (kids.length) blocks.push({ p, kids, h: kids.reduce((a, n) => a + n.h, 0) + o.gap * (kids.length - 1) }); });
      let cur = 0;
      blocks.forEach(b => { b.y = Math.max(cur, b.p.y + b.p.h / 2 - b.h / 2); cur = b.y + b.h + o.gap; });
      let lim = Math.max(H, cur - o.gap);
      for (let i = blocks.length - 1; i >= 0; i--) { blocks[i].y = Math.min(blocks[i].y, lim - blocks[i].h); lim = blocks[i].y - o.gap; }
      cur = 0;
      blocks.forEach(b => { b.y = Math.max(cur, b.y); cur = b.y + b.h + o.gap; stack(b.kids, b.y); });
    }
    const height = Math.max(H, ...nodes.map(n => n.y + n.h));
    // bands: leave a node in the order of their targets, arrive in the order of their sources
    const outOf = new Map(), into = new Map();
    links.forEach(l => { l.h = l.value * k; (outOf.get(l.s) || outOf.set(l.s, []).get(l.s)).push(l); (into.get(l.t) || into.set(l.t, []).get(l.t)).push(l); });
    outOf.forEach((ls, id) => { let y = byId.get(id).y; ls.sort((a, b) => byId.get(a.t).y - byId.get(b.t).y).forEach(l => { l.ys = y; y += l.h; }); });
    into.forEach((ls, id) => { let y = byId.get(id).y; ls.sort((a, b) => byId.get(a.s).y - byId.get(b.s).y).forEach(l => { l.yt = y; y += l.h; }); });
    const r1 = v => Math.round(v * 10) / 10;
    links.forEach(l => {
      const a = byId.get(l.s), b = byId.get(l.t), x0 = a.x + a.w, x1 = b.x, xm = (x0 + x1) / 2, h = Math.max(0.6, l.h);
      l.x0 = x0; l.x1 = x1;
      l.path = `M${r1(x0)},${r1(l.ys)}C${r1(xm)},${r1(l.ys)} ${r1(xm)},${r1(l.yt)} ${r1(x1)},${r1(l.yt)}L${r1(x1)},${r1(l.yt + h)}C${r1(xm)},${r1(l.yt + h)} ${r1(xm)},${r1(l.ys + h)} ${r1(x0)},${r1(l.ys + h)}Z`;
    });
    // room for a label: up to the next column's nodes, or the edge
    const colX = cols.map(col => col.length ? col[0].x : 0);
    nodes.forEach(n => { n.lx = n.x + n.w + 6; n.ly = n.y + n.h / 2; n.room = Math.max(0, (n.col < last ? colX[n.col + 1] : W) - n.lx - 4); n.lines = n.h + o.gap >= 32 ? 2 : n.h + o.gap >= 15 ? 1 : 0; });
    return { nodes, links, W, H: height, k, last };
  }

  /* ---------- the tour ---------- */
  // where the light and the box go. r: the part's rectangle; box: { w, h }; bars: the room between the sticky header
  // and (on a phone) the bottom bar; vw: the window's width; inBar: the part is in the header or the bars.
  // A part taller than the room keeps only its top lit, so the box fits under it (bug found 2026-11-05).
  function tourPlacement(o) {
    const r = o.r, B = o.bars, w = o.box.w, h = o.box.h, p = o.pad == null ? 6 : o.pad, gap = o.gap == null ? 14 : o.gap;
    let t = r.top, b = r.bottom;
    if (!o.inBar && b + p + gap + h > B.bottom - 8 && t - p - gap - h < B.top + 8) {
      t = Math.max(t, B.top + 8 + p);
      b = Math.min(b, Math.max(t + 60, B.bottom - 8 - h - gap - p));
    }
    let top = b + p + gap;
    if (top + h > B.bottom - 8) top = t - p - gap - h >= B.top + 8 ? t - p - gap - h : Math.max(B.top + 8, B.bottom - h - 8);
    return {
      spot: { left: r.left - p, top: t - p, width: r.width + 2 * p, height: b - t + 2 * p },
      box: { left: Math.max(8, Math.min(r.left, o.vw - w - 8)), top },
    };
  }
  // scroll the part to just under the header (true) or to the middle of the screen (false, when the box still fits)
  const tourScrollsToStart = (partHeight, boxHeight, bars) => (bars.bottom - bars.top - partHeight) / 2 < boxHeight + 40;

  /* ---------- small things ---------- */
  // "Navid’s" in the sidebar's title; Dutch: Navids, Anna’s, Kees’
  function possessive(name, lang) {
    name = String(name || '').trim();
    if (!name) return '';
    if (lang === 'nl') return /[sxz]$/i.test(name) ? name + '’' : /[aeiouy]$/i.test(name) ? name + '’s' : name + 's';
    return /s$/i.test(name) ? name + '’' : name + '’s';
  }
  // Settings' index: which section you are reading. tops: each section's top on screen; room: what the header and the
  // index take; atEnd: scrolled to the very end (then the last one, also when it is short)
  function activeSection(tops, room, atEnd) {
    if (!tops.length) return -1;
    if (atEnd) return tops.length - 1;
    let cur = 0;
    tops.forEach((t, i) => { if (t <= room + 40) cur = i; });
    return cur;
  }
  // the Add menu: the ids it shows (yours, or the standard ones), and the rest for under its +
  function addMenuSplit(items, chosen, isAvailable) {
    const known = new Set(items.map(it => it.id));
    const mine = Array.isArray(chosen) ? chosen.filter(id => known.has(id)) : null;
    const shown = new Set(mine || items.filter(it => it.on).map(it => it.id));
    const avail = items.filter(it => !isAvailable || isAvailable(it));
    return { shown, main: avail.filter(it => shown.has(it.id)), more: avail.filter(it => !shown.has(it.id)) };
  }

  // a remaining time (ms) as two-digit [unit, text] pairs: days, hours, minutes, seconds (never below zero)
  function clockUnits(ms) {
    const s = Math.max(0, Math.floor(ms / 1000)), p = n => String(n).padStart(2, '0');
    return [['d', p(Math.floor(s / 86400))], ['h', p(Math.floor(s / 3600) % 24)], ['m', p(Math.floor(s / 60) % 60)], ['s', p(s % 60)]];
  }
  // which characters differ between two texts of a flip clock (positions), e.g. '09' -> '10' gives [0, 1]
  function changedDigits(prev, next) {
    const out = [];
    for (let i = 0; i < next.length; i++) if (prev[i] !== next[i]) out.push(i);
    return out;
  }


  // search in a list: lower case, no accents; every typed word must be somewhere in the text
  const searchNorm = s => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const matchesSearch = (text, query) => {
    const words = searchNorm(query).split(' ').filter(Boolean);
    if (!words.length) return true;
    const t = searchNorm(text);
    return words.every(w => t.includes(w));
  };
  /* ---------- dropdowns (selects.js) ---------- */
  // options: [{ value, label, disabled, group }]. Those that match a typed search (label or group name), in order.
  function filterSelectOptions(options, query) {
    return options.filter(o => matchesSearch(o.label + ' ' + (o.group || ''), query));
  }
  // the next enabled option from index 'from' in direction dir (1 or -1), no wrapping; -1 when there is none.
  // from = -1 and dir = 1 gives the first enabled option, from = length and dir = -1 the last.
  function nextEnabledIndex(options, from, dir) {
    for (let i = from + dir; i >= 0 && i < options.length; i += dir) if (!options[i].disabled) return i;
    return -1;
  }
  // type-ahead: the enabled option to jump to after typing 'typed' (the letters typed in a row). The search starts after
  // 'from' (the current one) so typing the same letter again walks through the options starting with it; longer
  // text keeps the current one when it still matches. Wraps around. -1 when nothing starts with it.
  function typeAheadIndex(options, typed, from) {
    const t = searchNorm(typed).replace(/ +$/, ' ');
    if (!t.trim()) return -1;
    const n = options.length;
    const starts = i => !options[i].disabled && searchNorm(options[i].label).startsWith(t);
    const same = t.length > 1 && t.split('').every(c => c === t[0]);
    if (t.length > 1 && !same && from >= 0 && from < n && starts(from)) return from;
    const key = same ? t[0] : t;
    for (let k = 1; k <= n; k++) {
      const i = (((from < 0 ? -1 : from) + k) % n + n) % n;
      if (!options[i].disabled && searchNorm(options[i].label).startsWith(key)) return i;
    }
    return -1;
  }
  /* ---------- the day-by-day chart: zooming and moving along ---------- */
  // a window of days [from, to] (indexes, both included) in a plan of n days. factor < 1 zooms in, > 1 out; at
  // (0..1) is where in the window it zooms around (the mouse, or 0.5 for the buttons). At least min days, at most all.
  function zoomWindow(from, to, n, factor, at, min) {
    min = Math.min(n, min || 7);
    const span = to - from + 1, want = Math.max(min, Math.min(n, Math.round(span * factor)));
    const anchor = from + (at == null ? 0.5 : Math.max(0, Math.min(1, at))) * (span - 1);
    let f = Math.round(anchor - (anchor - from) * (want - 1) / Math.max(1, span - 1));
    f = Math.max(0, Math.min(n - want, f));
    return [f, f + want - 1];
  }
  // the window moved by d days (negative: earlier), kept inside the plan
  function panWindow(from, to, n, d) {
    const span = to - from + 1, f = Math.max(0, Math.min(n - span, from + Math.round(d)));
    return [f, f + span - 1];
  }
  // the window to show around a day (k): before and after, kept inside the plan and as wide as asked
  function windowAround(k, n, before, after) {
    const want = Math.min(n, before + after + 1);
    const f = Math.max(0, Math.min(n - want, k - before));
    return [f, f + want - 1];
  }


  // heatmap on the Month details rows: a level 0..1 per row [{ amount, dir: 'in'|'out' }], square-root scale relative to the
  // largest amount of the same direction; money in gets no level at all with fewer than 4 in-rows
  function rowHeat(rows, minIn) {
    const need = minIn == null ? 4 : minIn;
    const abs = r => Math.abs(Number(r && r.amount) || 0);
    const isIn = r => r && r.dir === 'in';
    const nIn = rows.filter(isIn).length;
    const max = { in: 0, out: 0 };
    rows.forEach(r => { const k = isIn(r) ? 'in' : 'out'; max[k] = Math.max(max[k], abs(r)); });
    return rows.map(r => {
      const k = isIn(r) ? 'in' : 'out';
      if (k === 'in' && nIn < need) return 0;
      return max[k] > 0 && abs(r) > 0 ? Math.sqrt(abs(r) / max[k]) : 0;
    });
  }
  // Hide amounts: where the money in a piece of text is. 'extra' = more currency marks (the plan's symbol and code, like 'kr', 'CHF').
  // Finds -€1,234.56, €12.3K, +$5, 1.234 €, 12 kr, 1 234,50 CHF; not dates, percentages or plain numbers.
  // Returns the pieces in order: [{ text, amt }]
  function splitAmounts(str, extra) {
    str = String(str == null ? '' : str);
    const esc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const marks = ['€', '$', '£', '¥', '₹'].concat((extra || []).filter(x => x && String(x).length <= 6).map(String));
    const cur = marks.sort((a, b) => b.length - a.length).map(esc).join('|');
    const num = "(?:\\d{1,3}(?:[.,\\u00a0\\u202f' ]\\d{3})+(?:[.,]\\d+)?|\\d+(?:[.,]\\d+)?)(?:mln|mld|[KkMBb])?";
    const sign = '[\\u2212+-]';
    const re = new RegExp('(?<![\\w.,])(?:' + sign + '?\\s?(?:' + cur + ')\\s?' + sign + '?' + num + '|' + sign + '?' + num + '\\s?(?:' + cur + ')(?!\\w))', 'g');
    const out = []; let last = 0, m;
    while ((m = re.exec(str))) {
      if (m.index > last) out.push({ text: str.slice(last, m.index), amt: false });
      out.push({ text: m[0], amt: true });
      last = m.index + m[0].length;
    }
    if (last < str.length) out.push({ text: str.slice(last), amt: false });
    return out;
  }
  const isAmountText = (str, extra) => splitAmounts(str, extra).some(p => p.amt);
  // "How often" in Income & costs's tables, in plain words: "Every 1st", "2nd every 2 months", "Monthly" (no day),
  // "3× a year" with the months as a note. The weekend rule isn't said here (Navid, 0.25.1): it is in the tooltip.
  // { every, day, months: ['Jan', 'Apr', …] } -> { main, note }
  const ordinalEn = n => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
  const EVERY_WORDS = { 1: 'Monthly', 2: 'Every 2 months', 3: 'Quarterly', 6: 'Twice a year', 12: 'Yearly' };
  function howOften(o) {
    const day = +o.day > 0 ? Math.round(+o.day) : 0, months = o.months || [], n = EVERY_WORDS[o.every] ? +o.every : 1;
    if (months.length) return { main: months.length + '× a year', note: day ? 'the ' + ordinalEn(day) + ' of ' + months.join(', ') : months.join(', ') };
    if (!day) return { main: EVERY_WORDS[n], note: '' };
    if (n === 1) return { main: 'Every ' + ordinalEn(day), note: '' };
    if (n === 12) return { main: ordinalEn(day) + ', once a year', note: '' };
    return { main: ordinalEn(day) + ' every ' + n + ' months', note: '' };
  }
  // How far a day or a month is from today, in words, for the label next to the balance you look at (asked
  // 2026-11-10): "Today", "Tomorrow", "5 days from now", "3 weeks ago", "10 months from now"; a month: "This month",
  // "Next month", "4 months ago". today: 'YYYY-MM-DD'; target: 'YYYY-MM-DD' or 'YYYY-MM'. -> { text, dir: -1 | 0 | 1 }
  function fromNow(today, target) {
    const t = String(today || ''), g = String(target || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(t) || !/^\d{4}-\d{2}(-\d{2})?$/.test(g)) return null;
    const words = (n, unit, ahead) => n + ' ' + unit + (n === 1 ? '' : 's') + (ahead ? ' from now' : ' ago');
    if (g.length === 7) {
      const m = (+g.slice(0, 4) * 12 + +g.slice(5, 7)) - (+t.slice(0, 4) * 12 + +t.slice(5, 7));
      if (m === 0) return { text: 'This month', dir: 0 };
      if (m === 1) return { text: 'Next month', dir: 1 };
      if (m === -1) return { text: 'Previous month', dir: -1 };   // not “Last month”: that is the item’s last month
      return { text: words(Math.abs(m), 'month', m > 0), dir: m > 0 ? 1 : -1 };
    }
    const utc = s => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 864e5;
    const d = Math.round(utc(g) - utc(t)), a = Math.abs(d), dir = d > 0 ? 1 : d < 0 ? -1 : 0;
    if (d === 0) return { text: 'Today', dir };
    if (d === 1) return { text: 'Tomorrow', dir };
    if (d === -1) return { text: 'Yesterday', dir };
    if (a < 14) return { text: words(a, 'day', d > 0), dir };
    if (a < 60) return { text: words(Math.round(a / 7), 'week', d > 0), dir };
    return { text: words(Math.round(a / 30.44), 'month', d > 0), dir };
  }

  // The lines of the balance chart besides the total (several accounts, 0.34): the current account and savings totals,
  // or with `each` every account of a kind that has more than one, as its own line. The first account of a kind keeps
  // the solid line, the next ones get a dash, so two lines of the same color still tell apart (also without color).
  // c: { accts: [{ id, name, type }], openAcct: { id: v }, acctBal: { id: [v…] }, openCur, current, openSav, savings }
  const LINE_DASHES = ['', '6 4', '2 3', '9 3 2 3'];
  function balanceLines(c, each) {
    const accts = c.accts || [], of = t => accts.filter(a => a.type === t);
    const many = t => of(t).length > 1 && c.acctBal && c.openAcct;
    const out = [];
    [['current', 'Current account', c.openCur, c.current], ['savings', 'Savings', c.openSav, c.savings]].forEach(([type, label, open, vals]) => {
      if (!each || !many(type)) { out.push({ key: type, type, label, own: false, k: 0, dash: '', vals: [open].concat(vals || []) }); return; }
      of(type).forEach((a, k) => out.push({ key: 'acct:' + a.id, type, label: a.name, own: true, k, dash: LINE_DASHES[k % LINE_DASHES.length], vals: [c.openAcct[a.id] || 0].concat(c.acctBal[a.id] || []) }));
    });
    return out;
  }
  // can the balance chart show each account on its own: more than one account of a kind
  const hasEachAccount = c => ['current', 'savings'].some(t => (c.accts || []).filter(a => a.type === t).length > 1);
  return { balanceLines, hasEachAccount, fromNow, howOften, splitAmounts, isAmountText, zoomWindow, panWindow, windowAround, niceDomain, flowLayout, sankeyLayout, fitText, tourPlacement, tourScrollsToStart, possessive, activeSection, addMenuSplit, clockUnits, changedDigits, matchesSearch, rowHeat, filterSelectOptions, nextEnabledIndex, typeAheadIndex };
});
