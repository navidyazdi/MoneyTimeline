  import { $, E, NOW_DAY, NOW_I, dFull, dYear, html, niceDomain, onAction, panWindow, zoomWindow } from './core.js';
  import { compact, money, state } from './state.js';
  import { selectMonth } from './actions.js';
  /* ---------- your money day by day, in a window: zoom with the mouse wheel or + and −, drag to move along ---------- */
  // Opened from the Lowest point card (around the lowest day) and from the next-days chart in the month's first card
  // (from today). The days come from engine.js (dailyTotals); zooming and moving from ui.js (zoomWindow, panWindow).
  const DC = { from: 0, to: 0, sel: null, low: -1, today: -1, drag: null };
  document.body.insertAdjacentHTML('beforeend', String(html`<dialog id="dayDlg" class="day-dlg" aria-labelledby="dayTitle">
    <div class="dlg-form">
      <div class="day-head">
        <div><h3 id="dayTitle">Your money day by day</h3><p class="sub" id="dayRange"></p></div>
        <div class="day-zoom" role="group" aria-label="Zoom">
          <button type="button" class="icon-btn" data-action="day-zoom-out" aria-label="Zoom out" title="Zoom out (or scroll down on the chart)">−</button>
          <button type="button" class="icon-btn" data-action="day-zoom-in" aria-label="Zoom in" title="Zoom in (or scroll up on the chart)">+</button>
        </div>
      </div>
      <div class="day-chart" id="dayChart" tabindex="0" aria-label="Your total money per day. Scroll or use + and − to zoom, drag or the arrow keys to move along."></div>
      <div class="day-foot"><span class="day-info" id="dayInfo" aria-live="polite"></span><span></span><button type="button" class="btn small" data-action="day-show" hidden>Show this day</button><button type="button" class="btn" data-action="day-close">Close</button></div>
    </div>
  </dialog>`));
  const dayDlg = $('#dayDlg');
  const planDays = () => (state.c && (state.c.days || (state.c.days = E.dailyTotals(state.c)))) || [];
  const dayText = p => dFull(p.mi, p.d);
  // the index of today in the plan's days, or -1
  function todayIndex(list) {
    return list.findIndex(p => p.mi === NOW_I && p.d === NOW_DAY);
  }
  export function openDayChart(opts) {
    const list = planDays();
    if (!list.length) return;
    opts = opts || {};
    const lo = E.lowestDay(list, 0, 0);
    DC.low = lo ? lo.k : -1;
    DC.today = todayIndex(list);
    DC.from = Math.max(0, opts.from == null ? 0 : opts.from);
    DC.to = Math.min(list.length - 1, opts.to == null ? list.length - 1 : opts.to);
    DC.sel = opts.focus == null ? null : opts.focus;
    if (!dayDlg.open) { if (typeof dayDlg.showModal === 'function') dayDlg.showModal(); else dayDlg.setAttribute('open', ''); }
    drawDayChart();
    $('#dayChart').focus({ preventScroll: true });
  }
  function drawDayChart() {
    const list = planDays(), box = $('#dayChart');
    if (!list.length || !box) return;
    const pts = list.slice(DC.from, DC.to + 1), n = pts.length;
    const W = Math.max(300, box.clientWidth || 640), H = Math.max(220, Math.min(340, Math.round(W * 0.42)));
    const padL = 64, padR = 14, padT = 14, padB = 30, iw = W - padL - padR, ih = H - padT - padB;
    const vals = pts.map(p => p.v), c = state.c;
    let lo = Math.min(...vals), hi = Math.max(...vals);
    if (c && c.buffer > 0 && c.buffer >= lo - (hi - lo) * 0.2 && c.buffer <= hi + (hi - lo) * 0.2) { lo = Math.min(lo, c.buffer); hi = Math.max(hi, c.buffer); }
    const dom = niceDomain(lo, hi, 4);
    const x = k => padL + (n > 1 ? iw * k / (n - 1) : iw / 2), y = v => padT + ih * (1 - (v - dom.lo) / (dom.hi - dom.lo || 1));
    const line = pts.map((p, k) => (k ? 'L' : 'M') + x(k).toFixed(1) + ',' + y(p.v).toFixed(1)).join('');
    const area = line + `L${x(n - 1).toFixed(1)},${(padT + ih).toFixed(1)}L${x(0).toFixed(1)},${(padT + ih).toFixed(1)}Z`;
    const g = [];
    dom.ticks.forEach(t => g.push(html`<line class="db-grid-l${t === 0 ? ' zero' : ''}" x1="${padL}" x2="${padL + iw}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}"/><text class="db-ax" x="${padL - 8}" y="${(y(t) + 4).toFixed(1)}" text-anchor="end">${compact(t)}</text>`));
    if (c && c.buffer > 0 && c.buffer > dom.lo && c.buffer < dom.hi) g.push(html`<line class="day-buf" x1="${padL}" x2="${padL + iw}" y1="${y(c.buffer).toFixed(1)}" y2="${y(c.buffer).toFixed(1)}"/>`);
    // about six date labels, on round steps
    const every = Math.max(1, [1, 2, 3, 5, 7, 14, 30, 61, 91, 182].find(s => n / s <= 7) || 365);
    pts.forEach((p, k) => { if (k % every === 0) g.push(html`<text class="db-ax" x="${x(k).toFixed(1)}" y="${H - 8}" text-anchor="middle">${dYear(p.mi, p.d)}</text>`); });
    g.push(html`<path class="day-area" d="${area}"/><path class="day-line" d="${line}"/>`);
    const mark = (k, cls, label) => { if (k < DC.from || k > DC.to) return; const kk = k - DC.from; g.push(html`<line class="${cls}" x1="${x(kk).toFixed(1)}" x2="${x(kk).toFixed(1)}" y1="${padT}" y2="${padT + ih}"/>${label ? html`<text class="db-ax ${cls}-t" x="${(x(kk) + 4).toFixed(1)}" y="${padT + 10}">${label}</text>` : ''}`); };
    mark(DC.today, 'day-today', MTI18n.t('Today'));
    if (DC.low >= DC.from && DC.low <= DC.to) { const kk = DC.low - DC.from; g.push(html`<circle class="day-low${list[DC.low].v < 0 ? ' neg' : ''}" cx="${x(kk).toFixed(1)}" cy="${y(list[DC.low].v).toFixed(1)}" r="5"><title>${MTI18n.t('Lowest point')}</title></circle>`); }
    if (DC.sel != null && DC.sel >= DC.from && DC.sel <= DC.to) { const kk = DC.sel - DC.from; mark(DC.sel, 'day-sel'); g.push(html`<circle class="day-dot" cx="${x(kk).toFixed(1)}" cy="${y(list[DC.sel].v).toFixed(1)}" r="4.5"/>`); }
    DC.geo = { x, y, W, padT, ih, list };
    box.innerHTML = html`<svg class="db-svg day-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${MTI18n.t('Your money day by day')}">${g}<g class="day-over"></g><rect class="day-hit" x="${padL}" y="${padT}" width="${iw}" height="${ih}" fill="transparent" data-x0="${padL}" data-w="${iw}" data-n="${n}"/></svg>`;
    $('#dayRange').textContent = `${dayText(pts[0])} – ${dayText(pts[n - 1])} · ${n} ${MTI18n.t(n === 1 ? 'day' : 'days')}`;
    $('#dayDlg [data-action="day-zoom-in"]').disabled = n <= 7;
    $('#dayDlg [data-action="day-zoom-out"]').disabled = n >= list.length;
    showSel();
  }
  // the day under the mouse or picked: its date and amount, and a button to look at it on the overview
  // the date and amount on the chart, next to the day under the mouse (or the chosen day): a line, a dot and a label
  // that moves to the other side near the edges (asked 2026-11-08: the amount must be on the chart)
  function overlay(k) {
    const over = $('#dayChart .day-over'), G = DC.geo;
    if (!over || !G) return;
    const i = k == null ? DC.sel : k;
    if (i == null || i < DC.from || i > DC.to || !G.list[i]) { over.innerHTML = ''; return; }
    const p = G.list[i], kk = i - DC.from, cx = G.x(kk), cy = G.y(p.v);
    const text = dYear(p.mi, p.d) + ' · ' + money(p.v), w = Math.round(text.length * 6.6 + 16), h = 22;
    let lx = cx + 10, ly = cy - h - 8;
    if (lx + w > G.W - 4) lx = cx - w - 10;
    if (ly < G.padT) ly = cy + 10;
    over.innerHTML = html`<line class="day-hover" x1="${cx.toFixed(1)}" x2="${cx.toFixed(1)}" y1="${G.padT}" y2="${G.padT + G.ih}"/><circle class="day-dot" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4.5"/><g class="day-label${p.v < 0 ? ' neg' : ''}"><rect x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" width="${w}" height="${h}" rx="6"/><text x="${(lx + 8).toFixed(1)}" y="${(ly + 15).toFixed(1)}">${text}</text></g>`;
  }
  function showSel(k) {
    overlay(k);
    const list = planDays(), i = k == null ? DC.sel : k, btn = $('#dayDlg [data-action="day-show"]');
    if (i == null || !list[i]) { $('#dayInfo').textContent = MTI18n.t('Point at a day to see its balance; click to choose it.'); btn.hidden = true; return; }
    const p = list[i];
    $('#dayInfo').innerHTML = html`<b>${dayText(p)}</b>: <span class="${p.v < 0 ? 'neg' : ''}">${money(p.v)}</span>${i === DC.low ? html` · ${MTI18n.t('the lowest point')}` : ''}`;
    btn.hidden = DC.sel == null;
  }
  // which day is under the mouse
  function dayAt(ev) {
    const hit = $('#dayChart .day-hit'), svg = $('#dayChart svg');
    if (!hit || !svg) return null;
    const r = svg.getBoundingClientRect(), scale = r.width / (+svg.getAttribute('width') || r.width);
    const px = (ev.clientX - r.left) / scale, x0 = +hit.dataset.x0, w = +hit.dataset.w, n = +hit.dataset.n;
    const f = Math.max(0, Math.min(1, (px - x0) / w));
    return { k: DC.from + Math.round(f * (n - 1)), f };
  }
  const zoom = (factor, at) => { const n = planDays().length; [DC.from, DC.to] = zoomWindow(DC.from, DC.to, n, factor, at, 7); drawDayChart(); };
  const pan = d => { const n = planDays().length; [DC.from, DC.to] = panWindow(DC.from, DC.to, n, d); drawDayChart(); };
  onAction('day-zoom-in', () => zoom(0.6, 0.5));
  onAction('day-zoom-out', () => zoom(1 / 0.6, 0.5));
  onAction('day-close', () => dayDlg.close());
  onAction('day-show', () => {
    const p = planDays()[DC.sel];
    if (!p) return;
    dayDlg.close();
    state.selDay = p.d; selectMonth(p.i);
  });
  const chartBox = $('#dayChart');
  chartBox.addEventListener('wheel', ev => {
    const at = dayAt(ev);
    if (!at) return;
    ev.preventDefault();   // the page doesn't scroll under the window: the wheel zooms the chart
    zoom(ev.deltaY < 0 ? 0.8 : 1.25, at.f);
  }, { passive: false });
  chartBox.addEventListener('pointerdown', ev => {
    const at = dayAt(ev);
    if (!at) return;
    DC.drag = { x: ev.clientX, from: DC.from, to: DC.to, moved: false, k: at.k };
    chartBox.setPointerCapture(ev.pointerId);
  });
  chartBox.addEventListener('pointermove', ev => {
    if (DC.drag) {
      const svg = $('#dayChart svg'), hit = $('#dayChart .day-hit');
      if (!svg || !hit) return;
      const r = svg.getBoundingClientRect(), perDay = (r.width * (+hit.dataset.w / +svg.getAttribute('width'))) / Math.max(1, DC.drag.to - DC.drag.from);
      const d = -(ev.clientX - DC.drag.x) / perDay;
      if (Math.abs(ev.clientX - DC.drag.x) > 4) DC.drag.moved = true;
      if (DC.drag.moved) { const n = planDays().length; [DC.from, DC.to] = panWindow(DC.drag.from, DC.drag.to, n, d); drawDayChart(); }
      return;
    }
    const at = dayAt(ev);
    if (at) showSel(at.k);
  });
  chartBox.addEventListener('pointerup', ev => {
    const dr = DC.drag;
    DC.drag = null;
    if (dr && !dr.moved) { DC.sel = dr.k; drawDayChart(); }
  });
  chartBox.addEventListener('pointerleave', () => { if (!DC.drag) showSel(); });
  chartBox.addEventListener('keydown', ev => {
    const step = Math.max(1, Math.round((DC.to - DC.from) / 5));
    if (ev.key === '+' || ev.key === '=') { ev.preventDefault(); zoom(0.6, 0.5); }
    else if (ev.key === '-' || ev.key === '_') { ev.preventDefault(); zoom(1 / 0.6, 0.5); }
    else if (ev.key === 'ArrowLeft') { ev.preventDefault(); pan(-step); }
    else if (ev.key === 'ArrowRight') { ev.preventDefault(); pan(step); }
  });
  window.addEventListener('resize', () => { if (dayDlg.open) drawDayChart(); });
