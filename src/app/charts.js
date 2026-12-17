  import { $, $$, balanceAt, balanceLines, dLabel, daysIn, hasEachAccount, html, isoOf, mIdx, mLong, mShort, niceDomain, occurrences, raw, uname } from './core.js';
  import { EV_TYPES, FLOW, SLOTS, chip, impBadge } from './info.js';
  import { compact, money, runningFor, signed, state } from './state.js';
  import { planName } from './storage.js';
  import { balanceOnIso, rangeText } from './agenda.js';
  import { selectMonth } from './actions.js';
  import { prefs, savePrefs } from './prefs.js';
  /* ---------- chart helpers ---------- */
  function labelStep(pxPerMonth) {
    for (const s of [1, 2, 3, 6, 12]) if (s * pxPerMonth >= 50) return s;
    return 12;
  }
  // a dashed line's key is dashed too
  const keyBg = s => s.dash ? `repeating-linear-gradient(90deg, ${s.color} 0 4px, transparent 4px 6.5px)` : s.color;
  function legendHtml(items) {
    return items.map(s => html`<span class="key"><i class="${s.line ? 'ln' : 'sw'}" style="background:${keyBg(s)}"></i>${s.own ? uname(s.label) : s.label}</span>`);
  }
  const tipEl = $('#tip');
  export function showTip(markup, x, y) {
    tipEl.innerHTML = markup; tipEl.hidden = false;
    const r = tipEl.getBoundingClientRect();
    let left = x + 16, top = y + 14;
    if (left + r.width > window.innerWidth - 8) left = x - r.width - 16;
    if (top + r.height > window.innerHeight - 8) top = Math.max(8, y - r.height - 14);
    tipEl.style.left = Math.max(8, left) + 'px'; tipEl.style.top = Math.max(8, top) + 'px';
  }
  export function hideTip() { tipEl.hidden = true; }
  export const tipRow = (color, value, label) => html`<div class="tr"><i class="ln" style="background:${color}"></i><b>${value}</b><span>${label}</span></div>`;
  export const linePath = pts => pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ',' + p[1].toFixed(1)).join('');
  function barPath(x, yBase, yEnd, w, r) {
    const h = Math.abs(yEnd - yBase);
    if (h < 0.5) return '';
    r = Math.max(0, Math.min(r, h, w / 2));
    const x1 = x + w;
    if (yEnd < yBase) return `M${x},${yBase}V${yEnd + r}Q${x},${yEnd} ${x + r},${yEnd}H${x1 - r}Q${x1},${yEnd} ${x1},${yEnd + r}V${yBase}Z`;
    return `M${x},${yBase}V${yEnd - r}Q${x},${yEnd} ${x + r},${yEnd}H${x1 - r}Q${x1},${yEnd} ${x1},${yEnd - r}V${yBase}Z`;
  }
  function pointLabel(c, p) { return p === 0 ? `Start of ${mLong(c.S)}` : `End of ${mLong(c.S + p - 1)}`; }
  // about how wide an axis label is at 11px (no layout needed): digits and Latin letters about 6px, a bit more for Persian
  const axisLabelWidth = s => Array.from(String(s)).reduce((a, ch) => a + (/[\u0600-\u06ff]/.test(ch) ? 6.6 : ch === ' ' ? 3 : 6.2), 0);
  function xAxisPoints(c, xOf, pxPer, y) {
    const step = labelStep(pxPer);
    const out = []; let lastX = -1e9;
    const startX = xOf(0);
    out.push(html`<text x="${startX}" y="${y}" text-anchor="start">Start</text>`);
    lastX = startX + 26;
    // a month's name can be long (Persian: ژانویه 2028): labels keep about their width apart (they ran together)
    let lastW = 0;
    for (let p = 1; p <= c.H; p++) {
      const mi = c.S + p - 1;
      if ((mi % 12) % step !== 0) continue;
      const x = xOf(p), label = mShort(mi), w = axisLabelWidth(label);
      if (x - lastX < Math.max(34, (w + lastW) / 2 + 8)) continue;
      out.push(html`<text x="${x}" y="${y}" text-anchor="middle">${label}</text>`);
      lastX = x; lastW = w;
    }
    return out;
  }

  /* ---------- balance chart ---------- */
  export function renderBalanceChart(c) {
    const el = $('#balChart');
    const W = Math.max(300, el.clientWidth || 700), Hh = W < 560 ? 240 : 290;
    const m = { l: 58, r: 74, t: 16, b: 28 };
    const pw = W - m.l - m.r, ph = Hh - m.t - m.b;
    const pts = (open, arr) => [open].concat(arr);
    // several accounts (0.34): "Each account" draws every account of a kind that has more than one as its own line
    const canEach = hasEachAccount(c), each = canEach && !!prefs.balEach;
    const series = [{ key: 'total', label: 'Total', color: 'var(--s1)', vals: pts(c.openTotal, c.total), line: true }]
      .concat(balanceLines(c, each).map(l => Object.assign(l, { color: l.type === 'savings' ? 'var(--s3)' : 'var(--s2)', line: true })))
      .concat(c.pots.length ? [{ key: 'pots', label: 'Budget pots', color: 'var(--s4)', vals: pts(c.openPots, c.potTotal), line: true }] : []);
    // another plan to compare with: its total, month by month, on the same axis
    const c2 = state.c2;
    const cmp = c2 ? series[0].vals.map((_, p) => { const mi2 = c.S + p - 1, j = mi2 - c2.S; if (p === 0) return c2.S === c.S ? c2.openTotal : null; return j >= 0 && j < c2.H ? c2.total[j] : null; }) : null;
    $('#balLegend').innerHTML = html`${legendHtml(series)}${canEach ? html`<label class="key bal-each" for="balEach"><input type="checkbox" id="balEach"${each ? raw(' checked') : ''}>Each account</label>` : ''}${cmp ? legendHtml([{ label: 'Total in ' + planName(state.compareWith), color: 'var(--s5)', line: true }]) : ''}${c.buffer > 0 ? html`<span class="key"><i class="sw" style="background:var(--warn-wash);border:1px solid var(--warn)"></i>Below your ${money(c.buffer)} buffer</span>` : ''}`;
    let lo = 0, hi = 0;
    series.forEach(s => s.vals.forEach(v => { lo = Math.min(lo, v); hi = Math.max(hi, v); }));
    if (cmp) cmp.forEach(v => { if (v != null) { lo = Math.min(lo, v); hi = Math.max(hi, v); } });
    hi = Math.max(hi, c.buffer * 1.15);
    const d = niceDomain(lo, hi, W < 560 ? 4 : 5);
    const n = c.H;
    const xOf = p => m.l + (p / n) * pw;
    const yOf = v => m.t + ph - ((v - d.lo) / (d.hi - d.lo)) * ph;
    const g = [];
    if (c.buffer > 0 && c.buffer > d.lo) {
      const yb = yOf(Math.min(c.buffer, d.hi));
      g.push(html`<rect x="${m.l}" y="${yb}" width="${pw}" height="${m.t + ph - yb}" fill="var(--warn-wash)" opacity="0.75"/>`);
    }
    d.ticks.forEach(t => { const y = yOf(t); g.push(html`<line class="${t === 0 ? 'base' : 'grid'}" x1="${m.l}" x2="${m.l + pw}" y1="${y}" y2="${y}"/><text x="${m.l - 8}" y="${y + 3.5}" text-anchor="end">${compact(t)}</text>`); });
    if (c.buffer > 0 && c.buffer < d.hi) {
      const yb = yOf(c.buffer);
      g.push(html`<line x1="${m.l}" x2="${m.l + pw}" y1="${yb}" y2="${yb}" stroke="var(--warn)" stroke-width="1" shape-rendering="crispEdges"/>`);
    }
    const selMi = c.S + state.sel, dim = daysIn(selMi);
    const dayN = state.selDay ? Math.min(state.selDay, dim) : 0;
    const selP = state.sel + (dayN ? dayN / dim : 1);
    const selX = xOf(selP);
    g.push(html`<line x1="${selX}" x2="${selX}" y1="${m.t}" y2="${m.t + ph}" stroke="var(--accent)" stroke-width="1" stroke-opacity=".6" shape-rendering="crispEdges"/>`);
    const tot = series[0];
    const totPts = tot.vals.map((v, p) => [xOf(p), yOf(v)]);
    const y0 = yOf(Math.max(d.lo, Math.min(d.hi, 0)));
    g.push(html`<path d="${linePath(totPts)}L${xOf(n).toFixed(1)},${y0}L${xOf(0).toFixed(1)},${y0}Z" fill="var(--s1)" fill-opacity="0.1"/>`);
    for (let k = series.length - 1; k >= 0; k--) {
      const s = series[k];
      const p = s.vals.map((v, i) => [xOf(i), yOf(v)]);
      g.push(html`<path d="${linePath(p)}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"${s.dash ? raw(` stroke-dasharray="${s.dash}"`) : ''}/>`);
    }
    if (cmp) {
      let seg = [];
      const flush = () => { if (seg.length > 1) g.push(html`<path d="${linePath(seg)}" fill="none" stroke="var(--s5)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`); seg = []; };
      cmp.forEach((v, q) => { if (v == null) flush(); else seg.push([xOf(q), yOf(v)]); });
      flush();
    }
    const lp = c.lo + 1;
    if (lp > 0 && lp < n && tot.vals[lp] < c.openTotal) {
      const x = xOf(lp), y = yOf(tot.vals[lp]);
      g.push(html`<circle cx="${x}" cy="${y}" r="4.5" fill="var(--s1)" stroke="var(--surface)" stroke-width="2"/>`);
      const lx = Math.max(m.l + 40, Math.min(m.l + pw - 40, x));
      const ly = y + 18 < m.t + ph ? y + 18 : y - 10;
      g.push(html`<text x="${lx}" y="${ly}" text-anchor="middle" class="lbl-strong">Low ${compact(tot.vals[lp])}</text>`);
    }
    const placed = [];
    // the total first, then savings before the current account (it is usually the higher line)
    series.map((s, k) => k).filter(k => series[k].key !== 'pots').sort((a, b) => (a === 0 ? -1 : b === 0 ? 1 : (series[a].type === 'savings' ? 0 : 1) - (series[b].type === 'savings' ? 0 : 1) || a - b)).forEach(k => {
      const s = series[k], v = s.vals[n], y = yOf(v);
      if (placed.some(py => Math.abs(py - y) < 13)) return;
      placed.push(y);
      g.push(html`<circle cx="${xOf(n)}" cy="${y}" r="4" fill="${s.color}" stroke="var(--surface)" stroke-width="2"/>`);
      g.push(html`<text x="${xOf(n) + 9}" y="${y + 4}" class="lbl-strong">${compact(v)}</text>`);
    });
    // marker on the selected month or date
    const run = runningFor(c, state.sel);
    const selTotal = dayN ? balanceAt(run, dayN).total : c.total[state.sel];
    g.push(html`<circle cx="${selX}" cy="${yOf(selTotal)}" r="5" fill="var(--accent)" stroke="var(--surface)" stroke-width="2"/>`);
    g.push(...xAxisPoints(c, xOf, pw / n, Hh - 8));
    g.push(html`<line class="xh" id="balXh" x1="0" x2="0" y1="${m.t}" y2="${m.t + ph}" visibility="hidden"/><g id="balDots"></g>`);
    g.push(html`<rect class="hit" id="balHit" x="${m.l - 6}" y="${m.t}" width="${pw + 12}" height="${ph}"/>`);
    // agenda events as small diamonds on the baseline
    const evLastMi = c.S + c.H - 1;
    const evOcc = occurrences(state.items, isoOf(Math.floor(c.S / 12), c.S % 12, 1), isoOf(Math.floor(evLastMi / 12), evLastMi % 12, daysIn(evLastMi)));
    evOcc.forEach((o, k) => {
      const mi2 = mIdx(o.start.slice(0, 7)), dd = +o.start.slice(8);
      if (mi2 < c.S || mi2 > evLastMi) return;
      const x = xOf((mi2 - c.S) + (dd - 0.5) / daysIn(mi2)), y = m.t + ph - 9, t = EV_TYPES[o.item.type] || EV_TYPES.other;
      g.push(html`<path class="evm" data-k="${k}" d="M${x.toFixed(1)},${y - 7}L${(x + 7).toFixed(1)},${y}L${x.toFixed(1)},${y + 7}L${(x - 7).toFixed(1)},${y}Z" fill="${t.color}" ${o.item.tentative ? raw('fill-opacity="0.5" ') : ''}stroke="var(--surface)" stroke-width="1.5"/>`);
    });
    if (evOcc.length) $('#balLegend').insertAdjacentHTML('beforeend', raw('<span class="key"><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M6 0.5L11.5 6L6 11.5L0.5 6Z" fill="var(--ink-2)"/></svg>Agenda</span>'));
    el.innerHTML = html`<svg viewBox="0 0 ${W} ${Hh}" role="img" aria-label="${each ? 'Projected balance: total and each account by month' : 'Projected balance: total, current account and savings by month'}">${g}</svg>`;

    const hit = $('#balHit', el), xh = $('#balXh', el), dots = $('#balDots', el);
    const svg = el.querySelector('svg');
    const at = ev => {
      const rect = svg.getBoundingClientRect();
      const x = (ev.clientX - rect.left) * (W / rect.width);
      return Math.max(0, Math.min(n, Math.round(((x - m.l) / pw) * n)));
    };
    const show = (p, cx, cy) => {
      const x = xOf(p);
      xh.setAttribute('x1', x); xh.setAttribute('x2', x); xh.setAttribute('visibility', 'visible');
      dots.innerHTML = html`${series.map(s => html`<circle cx="${x}" cy="${yOf(s.vals[p])}" r="4" fill="${s.color}" stroke="var(--surface)" stroke-width="2"/>`)}`;
      const tv = tot.vals[p];
      let note = '';
      if (tv < 0) note = chip('crit', 'Below zero');
      else if (c.buffer > 0 && tv < c.buffer) note = chip('warn', 'Below your safety buffer');
      showTip(html`<h4>${pointLabel(c, p)}</h4>${series.map(s => tipRow(keyBg(s), money(s.vals[p]), s.own ? uname(s.label) : s.label))}${cmp && cmp[p] != null ? html`<div class="sep"></div>${tipRow('var(--s5)', money(cmp[p]), 'Total in ' + planName(state.compareWith))}<div class="tr"><i></i><b>${signed(tot.vals[p] - cmp[p])}</b><span>Difference</span></div>` : ''}${note ? html`<div class="note">${note}</div>` : ''}`, cx, cy);
    };
    hit.addEventListener('pointermove', ev => show(at(ev), ev.clientX, ev.clientY));
    hit.addEventListener('pointerleave', () => { xh.setAttribute('visibility', 'hidden'); dots.innerHTML = ''; hideTip(); });
    hit.addEventListener('click', ev => { const p = at(ev); if (p > 0) selectMonth(p - 1); });
    $$('.evm', el).forEach(mk => {
      const o = evOcc[+mk.dataset.k], t = EV_TYPES[o.item.type] || EV_TYPES.other;
      const bal = balanceOnIso(c, o.start);
      const tipHtml = html`<h4>${o.item.name}</h4>${tipRow(t.color, rangeText(o.start, o.end), t.label + (o.item.tentative ? ', possible' : ''))}${bal != null ? html`<div class="sep"></div>${tipRow('var(--s1)', money(bal), 'Balance then')}` : ''}`;
      mk.addEventListener('pointermove', ev => showTip(tipHtml, ev.clientX, ev.clientY));
      mk.addEventListener('pointerleave', hideTip);
      mk.addEventListener('click', () => { state.selDay = +o.start.slice(8); selectMonth(mIdx(o.start.slice(0, 7)) - c.S); });
    });
  }

  document.addEventListener('change', ev => {
    if (ev.target.id !== 'balEach') return;
    prefs.balEach = ev.target.checked; savePrefs();
    if (state.c) renderBalanceChart(state.c);
    const box = $('#balEach'); if (box) box.focus();
  });

  /* ---------- in/out chart ---------- */
  export function renderFlowChart(c) {
    const el = $('#flowChart');
    const W = Math.max(300, el.clientWidth || 640), Hh = W < 560 ? 250 : 300;
    const m = { l: 56, r: 10, t: 12, b: 28 };
    const pw = W - m.l - m.r, ph = Hh - m.t - m.b;
    // 12 months around the month you look at, or everything (review, 2026-11-03: 36 thin bars were hard to read)
    const n = state.flowSpan === 'all' ? c.H : Math.min(c.H, 12);
    const w0 = Math.max(0, Math.min(c.H - n, state.sel - Math.floor(n / 2)));
    const band = pw / n, bw = Math.max(3, Math.min(28, band * 0.62));
    const val = (key, i) => key === 'loans' ? c.T.loans[i] + c.T.debts[i] : key === 'saved' ? c.setAside[i] : c.T[key][i];
    $('#flowLegend').innerHTML = legendHtml(FLOW);
    let up = 0, down = 0;
    for (let i = w0; i < w0 + n; i++) {
      up = Math.max(up, c.totalIn[i]);
      down = Math.max(down, c.totalOut[i] + c.setAside[i]);
    }
    const d = niceDomain(-down, Math.max(up, 1), W < 560 ? 4 : 6);
    const yOf = v => m.t + ph - ((v - d.lo) / (d.hi - d.lo)) * ph;
    const g = [];
    if (state.sel >= w0 && state.sel < w0 + n) g.push(html`<rect x="${m.l + (state.sel - w0) * band}" y="${m.t}" width="${band}" height="${ph}" fill="var(--accent-wash)"/>`);
    d.ticks.forEach(t => { const y = yOf(t); g.push(html`<line class="grid" x1="${m.l}" x2="${m.l + pw}" y1="${y}" y2="${y}"/><text x="${m.l - 8}" y="${y + 3.5}" text-anchor="end">${compact(t)}</text>`); });
    for (let i = w0; i < w0 + n; i++) {
      const x = m.l + (i - w0) * band + (band - bw) / 2;
      const ups = FLOW.filter(f => f.up).map(f => ({ f, v: val(f.key, i) })).filter(s => s.v > 0);
      const downs = FLOW.filter(f => !f.up).map(f => ({ f, v: val(f.key, i) })).filter(s => s.v > 0);
      let cum = 0;
      ups.forEach((s, k) => {
        let yb = yOf(cum); const ye = yOf(cum + s.v);
        if (k > 0) yb -= 2;
        if (yb - ye > 0.5) g.push(html`<path d="${barPath(x, yb, ye, bw, k === ups.length - 1 ? 4 : 0)}" fill="${s.f.color}"/>`);
        cum += s.v;
      });
      cum = 0;
      downs.forEach((s, k) => {
        let yb = yOf(-cum); const ye = yOf(-(cum + s.v));
        if (k > 0) yb += 2;
        if (ye - yb > 0.5) g.push(html`<path d="${barPath(x, yb, ye, bw, k === downs.length - 1 ? 4 : 0)}" fill="${s.f.color}"/>`);
        cum += s.v;
      });
    }
    g.push(html`<line class="base" x1="${m.l}" x2="${m.l + pw}" y1="${yOf(0)}" y2="${yOf(0)}"/>`);
    const step = labelStep(band);
    let lastX = -1e9;
    for (let i = w0; i < w0 + n; i++) {
      const mi = c.S + i;
      if ((mi % 12) % step !== 0 && i !== w0) continue;
      const x = m.l + (i - w0 + 0.5) * band;
      if (x - lastX < 40) continue;
      g.push(html`<text x="${x}" y="${Hh - 8}" text-anchor="middle">${mShort(mi)}</text>`);
      lastX = x;
    }
    for (let i = w0; i < w0 + n; i++) {
      const lbl = `${mLong(c.S + i)}: in ${money(c.totalIn[i])}, out ${money(c.totalOut[i])}, set aside ${money(c.setAside[i])}`;
      g.push(html`<rect class="hit" data-i="${i}" x="${m.l + (i - w0) * band}" y="${m.t}" width="${band}" height="${ph}" tabindex="0" role="button" aria-label="${lbl}"/>`);
    }
    el.innerHTML = html`<svg viewBox="0 0 ${W} ${Hh}" role="group" aria-label="Money in and out per month">${g}</svg>`;
    const tipFor = i => {
      const run = runningFor(c, i);
      const by = {};
      run.rows.forEach(e => { const k = e.group === 'debts' ? 'loans' : e.group === 'budget' ? 'saved' : e.group; (by[k] = by[k] || []).push(e); });
      const parts = FLOW.map(f => {
        const total = val(f.key, i);
        if (!(total > 0)) return '';
        const list = (by[f.key] || []).slice().sort((a, b) => b.amt - a.amt);
        const shown = list.slice(0, 6), more = list.length - shown.length;
        const items = shown.map(e => html`<div class="ti"><span class="n">${e.item.important ? impBadge() : ''}${uname(e.name)}${e.day ? html` <span class="muted">· ${dLabel(c.S + i, e.day)}</span>` : ''}</span><span class="a">${money(e.amt)}</span></div>`);
        return html`<div class="tg">${tipRow(f.color, money(total), f.label)}${items}${more > 0 ? html`<div class="ti more"><span class="n">and ${more} more</span></div>` : ''}</div>`;
      }).filter(Boolean);
      return html`<h4>${mLong(c.S + i)}</h4>${parts.length ? parts : raw('<div class="muted">Nothing scheduled</div>')}<div class="sep"></div><div class="tr"><i></i><b class="${c.leftover[i] < -0.5 ? 'neg' : ''}">${signed(c.leftover[i])}</b><span>Left over</span></div>`;
    };
    $$('.hit', el).forEach(h => {
      const i = +h.dataset.i;
      h.addEventListener('pointermove', ev => showTip(tipFor(i), ev.clientX, ev.clientY));
      h.addEventListener('pointerleave', hideTip);
      h.addEventListener('focus', () => { const r = h.getBoundingClientRect(); showTip(tipFor(i), r.right, r.top + 20); });
      h.addEventListener('blur', hideTip);
      h.addEventListener('click', () => selectMonth(i));
      h.addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); selectMonth(i, true); } });
    });
  }

  /* ---------- debt chart ---------- */
  export function renderDebtChart(c) {
    const el = $('#debtChart');
    const lines = c.debtLines.filter(dl => dl.startBal > 0.5 || dl.bal.some(v => v > 0.5)).sort((a, b) => b.startBal - a.startBal);
    if (!lines.length) {
      $('#debtLegend').innerHTML = '';
      $('#debtSub').textContent = 'Loans and debts you still have to pay, month by month';
      el.innerHTML = raw('<div class="chart-empty">No loans or debts in your plan.</div>');
      return;
    }
    const approx = lines.some(dl => dl.item.kind === 'loan' && dl.item.mode !== 'balance');
    $('#debtSub').textContent = 'Balances still to pay at the end of each month' + (approx ? '. Loans without a balance show the payments left.' : '');
    let layers = lines.slice(0, 5).map((dl, k) => ({ label: dl.item.name, color: SLOTS[k], vals: [dl.startBal].concat(dl.bal) }));
    if (lines.length > 5) {
      const rest = lines.slice(5);
      layers.push({ label: `Other (${rest.length})`, color: SLOTS[5], vals: [rest.reduce((a, dl) => a + dl.startBal, 0)].concat(c.months.map((_, i) => rest.reduce((a, dl) => a + dl.bal[i], 0))) });
    }
    $('#debtLegend').innerHTML = legendHtml(layers);
    const W = Math.max(300, el.clientWidth || 500), Hh = 210;
    const m = { l: 56, r: 12, t: 12, b: 28 };
    const pw = W - m.l - m.r, ph = Hh - m.t - m.b, n = c.H;
    const totals = layers[0].vals.map((_, p) => layers.reduce((a, L) => a + L.vals[p], 0));
    const d = niceDomain(0, Math.max(1, ...totals), 4);
    const xOf = p => m.l + (p / n) * pw;
    const yOf = v => m.t + ph - ((v - d.lo) / (d.hi - d.lo)) * ph;
    const g = [];
    d.ticks.forEach(t => { const y = yOf(t); g.push(html`<line class="${t === 0 ? 'base' : 'grid'}" x1="${m.l}" x2="${m.l + pw}" y1="${y}" y2="${y}"/><text x="${m.l - 8}" y="${y + 3.5}" text-anchor="end">${compact(t)}</text>`); });
    const cum = new Array(n + 1).fill(0);
    layers.forEach(L => {
      const bottom = cum.map((v, p) => [xOf(p), yOf(v)]);
      L.vals.forEach((v, p) => { cum[p] += v; });
      const top = cum.map((v, p) => [xOf(p), yOf(v)]);
      const back = bottom.slice().reverse().map(pt => 'L' + pt[0].toFixed(1) + ',' + pt[1].toFixed(1)).join('');
      g.push(html`<path d="${linePath(top)}${back}Z" fill="${L.color}" fill-opacity="0.85"/>`);
      g.push(html`<path d="${linePath(top)}" fill="none" stroke="var(--surface)" stroke-width="2" stroke-linejoin="round"/>`);
    });
    g.push(...xAxisPoints(c, xOf, pw / n, Hh - 8));
    g.push(html`<line class="xh" id="debtXh" x1="0" x2="0" y1="${m.t}" y2="${m.t + ph}" visibility="hidden"/>`);
    g.push(html`<rect class="hit" id="debtHit" x="${m.l - 6}" y="${m.t}" width="${pw + 12}" height="${ph}"/>`);
    el.innerHTML = html`<svg viewBox="0 0 ${W} ${Hh}" role="img" aria-label="Remaining debt by loan, month by month">${g}</svg>`;
    const svg = el.querySelector('svg'), hit = $('#debtHit', el), xh = $('#debtXh', el);
    const at = ev => { const r = svg.getBoundingClientRect(); const x = (ev.clientX - r.left) * (W / r.width); return Math.max(0, Math.min(n, Math.round(((x - m.l) / pw) * n))); };
    hit.addEventListener('pointermove', ev => {
      const p = at(ev), x = xOf(p);
      xh.setAttribute('x1', x); xh.setAttribute('x2', x); xh.setAttribute('visibility', 'visible');
      showTip(html`<h4>${pointLabel(c, p)}</h4>${layers.slice().reverse().map(L => tipRow(L.color, money(L.vals[p]), L.label))}<div class="sep"></div><div class="tr"><i></i><b>${money(totals[p])}</b><span>Total debt</span></div>`, ev.clientX, ev.clientY);
    });
    hit.addEventListener('pointerleave', () => { xh.setAttribute('visibility', 'hidden'); hideTip(); });
  }

