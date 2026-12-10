  import { esc, flowLayout, html, join, mLong, mShort, niceDomain, raw } from './core.js';
  import { compact, money, plain } from './state.js';
  import { linePath } from './charts.js';
  /* ---------- drawing a query's result: every chart type a dashboard has (results from query.js runAll) ---------- */
  const CHART_COLORS = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)', 'var(--s5)', 'var(--s6)', 'var(--accent)', 'color-mix(in srgb, var(--ink) 45%, transparent)'];
  export const chartColor = i => CHART_COLORS[i % CHART_COLORS.length];
  // a value as it is shown: money, a number of rows, or "—" for nothing
  export const qFmt = (v, unit) => v == null || !Number.isFinite(v) ? '—' : unit === 'count' ? plain(v) : unit === 'number' ? plain(v) : money(v);
  const qAxis = (v, unit) => unit === 'money' ? compact(v) : plain(v);
  // the name of a group or a period
  function keyLabel(k) {
    if (!k) return '';
    if (k.t === 'month') return mShort(k.v);
    if (k.t === 'quarter') return `Q${(k.v % 4) + 1} ${Math.floor(k.v / 4)}`;
    if (k.t === 'year') return String(k.v);
    if (k.t === 'bool') return k.v ? MTI18n.t('Yes') : MTI18n.t('No');
    if (k.t === 'other') return MTI18n.t('Other');
    return String(k.v);
  }
  export const bucketLong = k => k.t === 'month' ? mLong(k.v) : keyLabel(k);
  const noData = msg => html`<div class="db-empty">${msg || 'No data for this query.'}</div>`;

  // what a result can be drawn as: a series (lines), groups (facets) or single values
  // returns { html, legend: [{ label, color, i }] }; hidden: indexes of lines/columns switched off in the legend
  export function drawResult(res, type, W, H, hidden, opts) {
    hidden = hidden || new Set(); opts = opts || {};
    if (!res) return { html: noData(), legend: [] };
    if (type === 'table') return { html: tableHtml(res), legend: [] };
    if (type === 'number') return { html: numberHtml(res, opts.thresholds, W, H), legend: [] };
    if (type === 'heatmap') return { html: heatmapHtml(res, W), legend: [] };
    if (type === 'donut') return donutHtml(res, W, H, hidden);
    if (type === 'flow') return flowHtml(res, W, H);
    if (res.type === 'series') {
      if (!res.buckets.length) return { html: noData(), legend: [] };
      return seriesHtml(res, type, W, H, hidden);
    }
    // groups and single values: horizontal bars (a line over groups makes no sense)
    return barsHtml(res, W, H, hidden, type === 'stacked');
  }
  // the columns of a facet or value result as series, for the shared bar and donut code
  export function groupsOf(res) {
    if (res.type === 'facet') return { keys: res.keys.map(keyLabel), cols: res.cols, rows: res.rows };
    if (res.type === 'value') return { keys: res.cols.map(c => c.label), cols: [{ label: '', unit: res.cols[0] ? res.cols[0].unit : 'money' }], rows: res.values.map(v => [v]), single: true };
    // a series: the total of each line
    return { keys: res.lines.map(l => l.label), cols: [{ label: '', unit: (res.lines[0] || {}).unit }], rows: res.lines.map(l => [l.values.reduce((a, v) => a + (v || 0), 0)]), single: true };
  }

  /* lines, areas, bars and stacked bars over time */
  function seriesHtml(res, type, W, H, hidden) {
    const all = res.lines.map((l, i) => Object.assign({}, l, { color: chartColor(i), i }));
    const lines = all.filter(l => !hidden.has(l.i));
    const n = res.buckets.length, unit = (all[0] || {}).unit || 'money';
    const bars = type === 'bar' || type === 'stacked';
    const padL = 54, padR = 12, padT = 10, padB = 24, iw = Math.max(40, W - padL - padR), ih = Math.max(40, H - padT - padB);
    let lo = Infinity, hi = -Infinity;
    if (type === 'stacked') {
      for (let b = 0; b < n; b++) { let p = 0, m = 0; lines.forEach(l => { const v = l.values[b] || 0; if (v >= 0) p += v; else m += v; }); hi = Math.max(hi, p); lo = Math.min(lo, m); }
    } else lines.forEach(l => l.values.forEach(v => { if (v != null) { lo = Math.min(lo, v); hi = Math.max(hi, v); } }));
    if (!Number.isFinite(lo)) { lo = 0; hi = 0; }
    if (bars || type === 'area' || lo > 0 && lo < hi * 0.35) lo = Math.min(lo, 0);
    if (bars || type === 'area') hi = Math.max(hi, 0);
    const dom = niceDomain(lo, hi, Math.max(2, Math.min(5, Math.floor(ih / 45))));
    const y = v => padT + (dom.hi - v) / (dom.hi - dom.lo || 1) * ih;
    const step = iw / Math.max(1, bars ? n : n - 1);
    const x = b => bars ? padL + (b + 0.5) * step : (n === 1 ? padL + iw / 2 : padL + b * step);
    const g = [];
    dom.ticks.forEach(t => { g.push(html`<line class="db-grid-l${t === 0 ? ' zero' : ''}" x1="${padL}" x2="${padL + iw}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}"/><text class="db-ax" x="${padL - 6}" y="${(y(t) + 4).toFixed(1)}" text-anchor="end">${qAxis(t, unit)}</text>`); });
    const every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(iw / 58))));
    res.buckets.forEach((k, b) => { if (b % every === 0) g.push(html`<text class="db-ax" x="${x(b).toFixed(1)}" y="${H - 6}" text-anchor="middle">${keyLabel(k)}</text>`); });
    if (bars) {
      const gw = Math.max(2, step * 0.72);
      if (type === 'stacked') {
        for (let b = 0; b < n; b++) {
          let p = 0, m = 0;
          lines.forEach(l => {
            const v = l.values[b] || 0; if (!v) return;
            const from = v >= 0 ? p : m, to = from + v;
            if (v >= 0) p = to; else m = to;
            g.push(html`<rect x="${(x(b) - gw / 2).toFixed(1)}" y="${Math.min(y(from), y(to)).toFixed(1)}" width="${gw.toFixed(1)}" height="${Math.max(0.5, Math.abs(y(to) - y(from))).toFixed(1)}" rx="1.5" fill="${l.color}"/>`);
          });
        }
      } else {
        const bw = gw / Math.max(1, lines.length);
        lines.forEach((l, k) => l.values.forEach((v, b) => {
          if (!v) return;
          const bx = x(b) - gw / 2 + k * bw;
          g.push(html`<rect x="${bx.toFixed(1)}" y="${Math.min(y(0), y(v)).toFixed(1)}" width="${Math.max(1, bw - 1).toFixed(1)}" height="${Math.max(0.5, Math.abs(y(v) - y(0))).toFixed(1)}" rx="1.5" fill="${l.color}"/>`);
        }));
      }
    } else {
      lines.forEach(l => {
        const pts = l.values.map((v, b) => v == null ? null : [x(b), y(v)]);
        // a gap where there is no value
        const runs = []; let cur = [];
        pts.forEach(p => { if (p) cur.push(p); else if (cur.length) { runs.push(cur); cur = []; } });
        if (cur.length) runs.push(cur);
        runs.forEach(r => {
          if (type === 'area' && r.length > 1) g.push(html`<path d="${linePath(r)}L${r[r.length - 1][0].toFixed(1)},${y(Math.max(dom.lo, 0)).toFixed(1)}L${r[0][0].toFixed(1)},${y(Math.max(dom.lo, 0)).toFixed(1)}Z" fill="${l.color}" opacity=".16"/>`);
          g.push(r.length > 1 ? html`<path d="${linePath(r)}" fill="none" stroke="${l.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>` : html`<circle cx="${r[0][0].toFixed(1)}" cy="${r[0][1].toFixed(1)}" r="3" fill="${l.color}"/>`);
        });
      });
    }
    // where the mouse is: a line and the values (the tooltip comes from data-* in dashboards.js)
    g.push(html`<line class="db-hover" x1="0" x2="0" y1="${padT}" y2="${padT + ih}" hidden/><rect class="db-hit" x="${padL}" y="${padT}" width="${iw}" height="${ih}" fill="transparent" data-x0="${padL}" data-step="${step}" data-n="${n}" data-bars="${bars ? 1 : 0}"/>`);
    return { html: html`<svg class="db-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img">${g}</svg>`, legend: all.map(l => ({ label: l.label, color: l.color, i: l.i })) };
  }

  /* groups: horizontal bars, biggest first (a value result: one bar per number) */
  function barsHtml(res, W, H, hidden, stacked) {
    const gr = groupsOf(res);
    if (!gr.keys.length) return { html: noData(), legend: [] };
    const cols = gr.cols.map((c, i) => Object.assign({}, c, { color: chartColor(gr.single ? 0 : i), i })).filter(c => !hidden.has(c.i));
    const unit = (gr.cols[0] || {}).unit || 'money';
    const labelW = Math.min(170, Math.max(70, Math.round(W * 0.3))), padR = 70, iw = Math.max(30, W - labelW - padR - 8);
    const rowH = Math.max(18, Math.min(34, (H - 6) / gr.keys.length));
    const h = Math.max(H, Math.round(rowH * gr.keys.length + 6));
    let lo = 0, hi = 0;
    gr.rows.forEach(r => {
      if (stacked && cols.length > 1) { let p = 0, m = 0; cols.forEach(c => { const v = r[c.i] || 0; if (v >= 0) p += v; else m += v; }); hi = Math.max(hi, p); lo = Math.min(lo, m); }
      else cols.forEach(c => { const v = r[c.i]; if (v != null) { hi = Math.max(hi, v); lo = Math.min(lo, v); } });
    });
    const span = (hi - lo) || 1, xx = v => labelW + (v - lo) / span * iw;
    const g = [];
    gr.keys.forEach((k, ri) => {
      const top = 3 + ri * rowH, r = gr.rows[ri];
      g.push(html`<g class="db-row" data-ri="${ri}"><rect x="0" y="${top.toFixed(1)}" width="${W}" height="${rowH.toFixed(1)}" fill="transparent"/><text class="db-lab" translate="no" x="${labelW - 8}" y="${(top + rowH / 2 + 4).toFixed(1)}" text-anchor="end">${k.length > 26 ? k.slice(0, 25) + '…' : k}</text>`);
      if (stacked && cols.length > 1) {
        let p = 0;
        cols.forEach(c => { const v = r[c.i] || 0; if (v <= 0) return; g.push(html`<rect x="${xx(p).toFixed(1)}" y="${(top + rowH * 0.18).toFixed(1)}" width="${Math.max(0.5, xx(p + v) - xx(p)).toFixed(1)}" height="${(rowH * 0.64).toFixed(1)}" rx="2" fill="${c.color}"/>`); p += v; });
        g.push(html`<text class="db-val" x="${(xx(p) + 6).toFixed(1)}" y="${(top + rowH / 2 + 4).toFixed(1)}">${qFmt(p, unit)}</text>`);
      } else {
        const bh = rowH * 0.64 / Math.max(1, cols.length);
        cols.forEach((c, k2) => {
          const v = r[c.i]; if (v == null) return;
          // from the zero line to the value (lo <= 0 <= hi always)
          g.push(html`<rect x="${Math.min(xx(0), xx(v)).toFixed(1)}" y="${(top + rowH * 0.18 + k2 * bh).toFixed(1)}" width="${Math.max(0.5, Math.abs(xx(v) - xx(0))).toFixed(1)}" height="${Math.max(2, bh - 1).toFixed(1)}" rx="2" fill="${c.color}"/>`);
        });
        if (cols.length === 1 && r[cols[0].i] != null) g.push(html`<text class="db-val" x="${(Math.max(xx(r[cols[0].i]), xx(0)) + 6).toFixed(1)}" y="${(top + rowH / 2 + 4).toFixed(1)}">${qFmt(r[cols[0].i], unit)}</text>`);
      }
      g.push(raw('</g>'));
    });
    if (lo < 0) g.push(html`<line class="db-grid-l zero" x1="${xx(0).toFixed(1)}" x2="${xx(0).toFixed(1)}" y1="2" y2="${h - 2}"/>`);
    const legend = gr.single ? [] : gr.cols.map((c, i) => ({ label: c.label, color: chartColor(i), i }));
    return { html: html`<svg class="db-svg" viewBox="0 0 ${W} ${h}" width="${W}" height="${h}" role="img">${g}</svg>`, legend, grow: h > H };
  }

  /* a donut: the share of each group (by the first number) */
  function donutHtml(res, W, H, hidden) {
    const gr = groupsOf(res);
    const items = gr.keys.map((k, i) => ({ label: k, v: Math.abs(gr.rows[i][0] || 0), i, color: chartColor(i) })).filter(x => x.v > 0.004);
    if (!items.length) return { html: noData(), legend: [] };
    const shown = items.filter(x => !hidden.has(x.i)), total = shown.reduce((a, x) => a + x.v, 0) || 1, unit = (gr.cols[0] || {}).unit;
    const size = Math.max(90, Math.min(H - 8, W * 0.46)), r = size / 2, cx = r + 4, cy = H / 2, ri = r * 0.62;
    let a0 = -Math.PI / 2;
    const g = [];
    shown.forEach(x => {
      const a1 = a0 + x.v / total * Math.PI * 2, large = a1 - a0 > Math.PI ? 1 : 0;
      const p = (a, rr) => [cx + rr * Math.cos(a), cy + rr * Math.sin(a)].map(n => n.toFixed(2)).join(',');
      const d = shown.length === 1 ? `M${cx - r},${cy}a${r},${r} 0 1,0 ${2 * r},0a${r},${r} 0 1,0 ${-2 * r},0M${cx - ri},${cy}a${ri},${ri} 0 1,1 ${2 * ri},0a${ri},${ri} 0 1,1 ${-2 * ri},0Z`
        : `M${p(a0, r)}A${r},${r} 0 ${large} 1 ${p(a1, r)}L${p(a1, ri)}A${ri},${ri} 0 ${large} 0 ${p(a0, ri)}Z`;
      g.push(html`<path d="${d}" fill="${x.color}" fill-rule="evenodd" class="db-slice" data-ri="${x.i}"/>`);
      a0 = a1;
    });
    g.push(html`<text class="db-dn-total" x="${cx}" y="${cy + 2}" text-anchor="middle">${qAxis(total, unit)}</text><text class="db-ax" x="${cx}" y="${cy + 16}" text-anchor="middle">${MTI18n.t('Total')}</text>`);
    const list = items.map(x => html`<li class="${hidden.has(x.i) ? 'off' : ''}" data-li="${x.i}"><i style="background:${x.color}"></i><span>${x.label}</span><b>${qFmt(x.v, unit)}</b><small>${hidden.has(x.i) ? '' : Math.round(x.v / total * 100) + '%'}</small></li>`);
    return { html: html`<div class="db-donut"><svg class="db-svg" viewBox="0 0 ${size + 8} ${H}" width="${size + 8}" height="${H}" role="img">${g}</svg><ul class="db-dn-list">${list}</ul></div>`, legend: [] };
  }

  /* a flow: groups with money in on the left, through your money in the middle, to where it goes on the right
     (a positive number is money in, a negative one money out: SELECT sum(signed) FROM plan FACET category) */
  function flowHtml(res, W, H) {
    const gr = groupsOf(res), unit = (gr.cols[0] || {}).unit;
    // where everything goes: ui.js (flowLayout, unit-tested); here only the drawing
    const lay = flowLayout(gr.keys.map((k, i) => ({ label: k, v: gr.rows[i][0] || 0 })), W, H, { leftOver: MTI18n.t('Left over'), fromBalance: MTI18n.t('From your balance') });
    if (!lay) return { html: noData(), legend: [] };
    const { mid, h, nodeW } = lay;
    const color = (n, right) => n.rest ? (right ? 'var(--good)' : 'var(--muted)') : chartColor(right ? n.i + 2 : n.i);
    const L = lay.left.map(n => Object.assign(n, { color: color(n, false) })), R = lay.right.map(n => Object.assign(n, { color: color(n, true) }));
    const band = (bd) => { const a = bd.from, b = bd.to, ya = bd.ya, yb = bd.yb, hh = bd.h, c1 = (a + b) / 2; return html`<path d="M${a},${ya}C${c1},${ya} ${c1},${yb} ${b},${yb}L${b},${yb + hh}C${c1},${yb + hh} ${c1},${ya + hh} ${a},${ya + hh}Z" fill="${bd.node.color}" opacity=".28"/>`; };
    const g = lay.bands.map(band);
    const node = (n, anchor, tx) => html`<rect x="${n.x}" y="${n.y.toFixed(1)}" width="${nodeW}" height="${n.h.toFixed(1)}" rx="2" fill="${n.color}"/><text class="db-lab" x="${tx}" y="${(n.y + n.h / 2 + 4).toFixed(1)}" text-anchor="${anchor}"><tspan>${n.label.length > 22 ? n.label.slice(0, 21) + '…' : n.label}</tspan><tspan translate="no"> · ${qFmt(n.v, unit)}</tspan></text>`;
    L.forEach(n => { g.push(node(n, 'end', n.x - 6)); });
    R.forEach(n => { g.push(node(n, 'start', n.x + nodeW + 6)); });
    g.push(html`<rect x="${mid.x}" y="${mid.y}" width="${nodeW}" height="${mid.h}" rx="2" fill="var(--accent)"/>`);
    return { html: html`<svg class="db-svg" viewBox="0 0 ${W} ${h}" width="${W}" height="${h}" role="img" aria-label="${MTI18n.t('Where the money comes from and goes')}">${g}</svg>`, legend: [], grow: lay.grow };
  }

  /* one big number per column (a series: the last value, with a small line under it) */
  function numberHtml(res, th, W, H) {
    let items;
    if (res.type === 'value') items = res.cols.map((c, i) => ({ label: c.label, unit: c.unit, v: res.values[i] }));
    else if (res.type === 'facet') items = res.cols.map((c, i) => ({ label: c.label, unit: c.unit, v: res.rows.reduce((a, r) => a + (r[i] || 0), 0) }));
    else items = res.lines.map(l => { const vs = l.values.filter(v => v != null); return { label: l.label, unit: l.unit, v: vs.length ? vs[vs.length - 1] : null, spark: l.values }; });
    if (!items.length) return noData();
    const tone = v => {
      if (!th || v == null) return '';
      const bad = lim => lim != null && (th.dir === 'above' ? v > lim : v < lim);
      return bad(th.crit) ? ' crit' : bad(th.warn) ? ' warn' : ' ok';
    };
    const spark = vals => {
      const vs = vals.map(v => v == null ? null : v), ok = vs.filter(v => v != null);
      if (ok.length < 2) return '';
      const lo = Math.min(...ok), hi = Math.max(...ok), w = 120, h = 26;
      const pts = vs.map((v, i) => v == null ? null : [i / (vs.length - 1) * w, h - 2 - (v - lo) / ((hi - lo) || 1) * (h - 4)]).filter(Boolean);
      return html`<svg class="db-spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true"><path d="${linePath(pts)}" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>`;
    };
    return html`<div class="db-nums n${Math.min(items.length, 4)}">${items.slice(0, 8).map(x => html`<div class="db-num${tone(x.v)}"><b>${qFmt(x.v, x.unit)}</b><span translate="no">${x.label}</span>${x.spark ? spark(x.spark) : ''}</div>`)}</div>`;
  }

  /* a table: groups or periods down, the numbers across */
  function tableHtml(res) {
    let head, body;
    if (res.type === 'value') {
      head = res.cols.map(c => html`<th class="num" translate="no">${c.label}</th>`);
      body = [html`<tr>${res.values.map((v, i) => html`<td class="num">${qFmt(v, res.cols[i].unit)}</td>`)}</tr>`];
    } else if (res.type === 'facet') {
      head = [html`<th>${MTI18n.t(res.facet === 'month' || res.facet === 'quarter' || res.facet === 'year' ? 'Period' : 'Group')}</th>`, ...res.cols.map(c => html`<th class="num" translate="no">${c.label}</th>`)];
      body = res.keys.map((k, ri) => html`<tr><th scope="row">${keyLabel(k)}</th>${res.rows[ri].map((v, i) => html`<td class="num">${qFmt(v, res.cols[i].unit)}</td>`)}</tr>`);
    } else {
      head = [html`<th>${MTI18n.t('Period')}</th>`, ...res.lines.map(l => html`<th class="num" translate="no">${l.label}</th>`)];
      body = res.buckets.map((k, b) => html`<tr><th scope="row">${keyLabel(k)}</th>${res.lines.map(l => html`<td class="num">${qFmt(l.values[b], l.unit)}</td>`)}</tr>`);
    }
    if (!body.length) return noData();
    return html`<div class="table-wrap db-table"><table class="items"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
  }

  /* a heatmap: lines (or groups) down, periods (or numbers) across, darker where the amount is bigger */
  function heatmapHtml(res, W) {
    let rows, cols, unit;
    if (res.type === 'series') { rows = res.lines.map(l => ({ label: l.label, vals: l.values })); cols = res.buckets.map(keyLabel); unit = (res.lines[0] || {}).unit; }
    else if (res.type === 'facet') { rows = res.keys.map((k, i) => ({ label: keyLabel(k), vals: res.rows[i] })); cols = res.cols.map(c => c.label); unit = (res.cols[0] || {}).unit; }
    else { rows = [{ label: '', vals: res.values }]; cols = res.cols.map(c => c.label); unit = (res.cols[0] || {}).unit; }
    if (!rows.length || !cols.length) return noData();
    const max = Math.max(...rows.map(r => Math.max(...r.vals.map(v => Math.abs(v || 0))))) || 1;
    const cell = v => { const f = v == null ? 0 : Math.abs(v) / max; return html`<td style="--f:${(Math.round(f * 100) / 100)}" title="${qFmt(v, unit)}"${v != null && v < 0 ? raw(' class="neg"') : ''}>${f > 0.004 ? '' : ''}</td>`; };
    return html`<div class="db-heat"><table><thead><tr><th></th>${cols.map(c => html`<th>${c}</th>`)}</tr></thead><tbody>${rows.map(r => html`<tr><th scope="row">${r.label}</th>${r.vals.map(cell)}</tr>`)}</tbody></table></div>`;
  }

  /* a note: a small, safe part of Markdown (# headings, **bold**, *italic*, `code`, - lists, [links](https://…)) */
  export function markdownHtml(src) {
    const inline = s => raw(esc(s)
      .replace(/`([^`]+)`/g, (m, a) => html`<code>${raw(a)}</code>`)
      .replace(/\*\*([^*]+)\*\*/g, (m, a) => html`<b>${raw(a)}</b>`)
      .replace(/(^|[^*])\*([^*]+)\*/g, (m, a, b) => html`${raw(a)}<i>${raw(b)}</i>`)
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (m, t, u) => html`<a href="${raw(u)}" target="_blank" rel="noopener noreferrer">${raw(t)}</a>`));
    const out = []; let list = null, para = [];
    const flush = () => { if (para.length) { out.push(html`<p>${join(para.map(inline), raw('<br>'))}</p>`); para = []; } if (list) { out.push(html`<ul>${list.map(x => html`<li>${inline(x)}</li>`)}</ul>`); list = null; } };
    String(src || '').split(/\r?\n/).forEach(line => {
      const h = /^(#{1,3})\s+(.*)$/.exec(line), li = /^\s*[-*]\s+(.*)$/.exec(line);
      if (h) { flush(); const hx = inline(h[2]); out.push(h[1].length === 1 ? html`<h4>${hx}</h4>` : h[1].length === 2 ? html`<h5>${hx}</h5>` : html`<h6>${hx}</h6>`); }
      else if (li) { if (para.length) { out.push(html`<p>${join(para.map(inline), raw('<br>'))}</p>`); para = []; } (list = list || []).push(li[1]); }
      else if (!line.trim()) flush();
      else { if (list) { out.push(html`<ul>${list.map(x => html`<li>${inline(x)}</li>`)}</ul>`); list = null; } para.push(line); }
    });
    flush();
    return html`<div class="db-md" translate="no">${out}</div>`;
  }
