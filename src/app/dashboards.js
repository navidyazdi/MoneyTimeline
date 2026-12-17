  import { $, $$, E, MQ, NOW_I, compute, html, raw, uid } from './core.js';
  import { normSettings, plain, state } from './state.js';
  import { persistLocal, planName, planOf, updatePlan } from './storage.js';
  import { hideTip, showTip, tipRow } from './charts.js';
  import { arm, ask, fileName, offerFile, setTab, toast } from './actions.js';
  import { bucketLong, chartColor, drawResult, groupsOf, markdownHtml, qFmt } from './charts-mtql.js';
  import { MI_ICON, closeMenu, menuItem, openMenu } from './shell.js';
  /* ---------- dashboards: your own charts, made with queries (query.js), like a New Relic dashboard ---------- */
  // Until you change something, the page shows a starting dashboard with the overview's charts; it isn't saved with
  // your plan until then, so opening the page never changes your plan.
  const DB = { cur: null, hidden: {}, results: new Map(), starter: null, starterLang: '', drag: null, showQuery: new Set() };
  const DB_KEY = 'money-timeline-dashboard';   // the dashboard you looked at last, in this browser
  try { DB.cur = localStorage.getItem(DB_KEY) || null; } catch (e) { /* storage unavailable */ }
  function dashList() {
    if (state.dashboards.length) return state.dashboards;
    if (!DB.starter || DB.starterLang !== MTI18n.lang) { DB.starter = MQ.defaultDashboard('starter', s => MTI18n.t(s)); DB.starterLang = MTI18n.lang; }
    return [DB.starter];
  }
  const isStarter = d => !state.dashboards.length && d === DB.starter;
  function curDash() { const l = dashList(); return l.find(d => d.id === DB.cur) || l[0]; }
  function pickDash(id) { DB.cur = id; try { localStorage.setItem(DB_KEY, id); } catch (e) { /* ignore */ } renderDashboards(); }
  // before a change: the starting dashboard becomes yours (its charts keep their ids: they only need to differ within it)
  function ownDash() {
    const d = curDash();
    if (!isStarter(d)) return d;
    const id = 'd' + uid(), copy = JSON.parse(JSON.stringify(d));
    copy.id = id;
    updatePlan({ dashboards: [copy] });
    DB.cur = id;
    return copy;
  }
  function storeDashboards(label) {
    state.nextLabel = label;
    updatePlan({ dashboards: MQ.normDashboards(state.dashboards) });
    persistLocal();
    renderDashboards();
  }
  const widgetOf = (d, wid) => d.widgets.find(w => w.id === wid);
  const newId = () => 'w' + uid();

  /* what the queries read: the plan (or the one the dashboard picks), your bank transactions, and other plans */
  function queryCtx(d) {
    const calcs = new Map();
    const ids = ['main'].concat(state.scenarios.map(s => s.id));
    const calc = id => {
      if (id === state.active) return state.c;
      if (!calcs.has(id)) { const p = planOf(id); calcs.set(id, p ? compute(normSettings(p.settings), p.items) : null); }
      return calcs.get(id);
    };
    const pid = d && d.plan && ids.includes(d.plan) ? d.plan : state.active;
    return {
      c: calc(pid), nowMi: NOW_I, name: planName(pid),
      bank: state.txns.map(t => ({ date: t.date, amount: t.amount, category: E.categorize(t, state.rules) || 'Uncategorized', name: t.name || '', description: t.desc || '', tags: t.tags || [], note: t.note || '', splits: t.splits || [] })),
      plan: name => { const id = ids.find(x => planName(x).toLowerCase() === String(name).trim().toLowerCase()); const c = id && calc(id); return c && id !== pid ? { name: planName(id), c } : null; },
    };
  }
  const dashOver = d => { try { return { since: d.since ? MQ.parseTimeText(d.since) : null, until: d.until ? MQ.parseTimeText(d.until) : null }; } catch (e) { return {}; } };
  function runWidget(w, ctx, over) {
    try { return { res: MQ.runAll(w.query, ctx, over) }; } catch (e) { return { err: e }; }
  }

  /* ---------- the page ---------- */
  const DB_TIMES = [['', '', 'Each chart’s own time'], ['M', 'M+11', 'The next 12 months'], ['M-11', 'M', 'The last 12 months'], ['M-5', 'M+6', 'Around now: a year'], ['START', 'START+11', 'The first year of the plan'], ['M', 'END', 'From now to the end of the plan'], ['START', 'END', 'The whole plan']];
  const DB_ICON = {
    dots: raw('<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="5.5" cy="12" r="1.7" fill="currentColor"/><circle cx="12" cy="12" r="1.7" fill="currentColor"/><circle cx="18.5" cy="12" r="1.7" fill="currentColor"/></svg>'),
    plus: raw('<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>'),
    grip: raw('<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><g fill="currentColor"><circle cx="9" cy="6" r="1.5"/><circle cx="15" cy="6" r="1.5"/><circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/><circle cx="9" cy="18" r="1.5"/><circle cx="15" cy="18" r="1.5"/></g></svg>'),
  };
  export function renderDashboards() {
    if (!state.c) return;
    const d = curDash(), list = dashList(), starter = isStarter(d);
    const timeKey = (d.since || '') + '|' + (d.until || '');
    const presets = DB_TIMES.map(([s, u, l]) => html`<option value="${s + '|' + u}"${timeKey === s + '|' + u ? ' selected' : ''}>${l}</option>`);
    const custom = DB_TIMES.some(([s, u]) => timeKey === s + '|' + u) ? '' : html`<option value="${timeKey}" selected>${MTI18n.t('Custom') + ': ' + (d.since || '…') + ' – ' + (d.until || '…')}</option>`;
    const plans = [['', MTI18n.t('The plan you have open')]].concat(['main'].concat(state.scenarios.map(s => s.id)).map(id => [id, planName(id)]));
    $('#dbHead').innerHTML = html`
      <div class="db-bar">
        <div class="db-tabs" role="tablist" aria-label="Dashboards">${list.map(x => html`<button type="button" role="tab" class="plan-chip${x.id === d.id ? ' on' : ''}" aria-selected="${String(x.id === d.id)}" data-action="db-pick" data-id="${x.id}" translate="no">${x.name}</button>`)}<button type="button" class="plan-chip add" data-action="db-new" title="Make a new dashboard">${DB_ICON.plus}<span>New</span></button></div>
        <div class="db-tools">
          <label class="db-sel"><span>Time</span><select id="dbTime" aria-label="Time for every chart">${presets}${custom}<option value="custom">Custom…</option></select></label>
          <label class="db-sel"><span>Plan</span><select id="dbPlan" aria-label="Plan for every chart">${plans.map(([v, l]) => html`<option value="${v}"${(d.plan || '') === v ? ' selected' : ''}>${l}</option>`)}</select></label>
          <button type="button" class="btn primary small" data-action="db-add">${DB_ICON.plus}<span>Add chart</span></button>
          <button type="button" class="icon-btn" data-action="db-menu" aria-label="Dashboard actions" aria-haspopup="menu" aria-expanded="false" title="Rename, copy, share, delete">${DB_ICON.dots}</button>
        </div>
      </div>
      ${starter ? raw('<p class="db-note">This is the starting dashboard: the overview’s charts as queries. Change anything and it becomes yours, saved with your plan.</p>') : ''}`;
    const grid = $('#dbGrid');
    if (!d.widgets.length) { grid.innerHTML = html`<div class="card db-blank"><h3>This dashboard is empty</h3><p class="sub">Add a chart, or start from one of the examples.</p><button type="button" class="btn primary" data-action="db-add">${DB_ICON.plus}<span>Add chart</span></button></div>`; return; }
    grid.innerHTML = html`${d.widgets.map(w => html`<article class="card db-w w${w.w}${w.h === 2 ? ' tall' : ''}" data-wid="${w.id}">
        <header class="db-wh"><span class="db-grip" draggable="true" title="Drag to move" aria-hidden="true">${DB_ICON.grip}</span><h3 translate="no">${w.title || MTI18n.t('Untitled chart')}</h3>
        <button type="button" class="icon-btn small" data-action="db-wmenu" data-wid="${w.id}" aria-label="Chart actions: ${w.title || ''}" aria-haspopup="menu" aria-expanded="false">${DB_ICON.dots}</button></header>
        <div class="db-body" data-wid="${w.id}"></div>
        <div class="db-legend" data-wid="${w.id}"></div>
        ${w.type !== 'text' && DB.showQuery.has(w.id) ? html`<pre class="db-q" translate="no">${w.query}</pre>` : ''}
      </article>`)}`;
    const ctx = queryCtx(d), over = dashOver(d);
    DB.results.clear();
    d.widgets.forEach(w => drawWidget(w, ctx, over));
  }
  // draw one chart into its card (again after a resize or a legend click)
  function drawWidget(w, ctx, over, into) {
    const card = into || $(`#dbGrid .db-w[data-wid="${CSS.escape(w.id)}"]`);
    if (!card) return;
    const body = card.querySelector('.db-body'), leg = card.querySelector('.db-legend');
    body.dataset.type = w.type;
    if (w.type === 'text') { body.innerHTML = markdownHtml(w.text); if (leg) leg.innerHTML = ''; return; }
    let r = DB.results.get(w.id);
    if (!r || into) { r = runWidget(w, ctx || queryCtx(curDash()), over || dashOver(curDash())); if (!into) DB.results.set(w.id, r); }
    if (r.err) { body.dataset.type = 'text'; body.innerHTML = html`<div class="db-err"><b>${MTI18n.t('This query doesn’t work')}</b><span>${r.err.message}</span></div>`; if (leg) leg.innerHTML = ''; return; }
    const W = Math.max(160, Math.floor(body.clientWidth || 300)), H = Math.max(120, Math.floor(body.clientHeight || 200));
    const hidden = DB.hidden[w.id] || new Set();
    const out = drawResult(r.res, w.type, W, H, hidden, { thresholds: w.thresholds });
    body.innerHTML = out.html;
    body.classList.toggle('grow', !!out.grow);   // many groups: the card grows with its bars
    if (leg) leg.innerHTML = html`${out.legend.length > 1 ? out.legend.map(x => html`<button type="button" class="key${hidden.has(x.i) ? ' off' : ''}" data-li="${x.i}" aria-pressed="${String(!hidden.has(x.i))}" title="Show or hide"><i class="sw" style="background:${x.color}"></i><span translate="no">${x.label}</span></button>`) : ''}`;
  }
  // charts follow the width of the page
  let dbResizeT = null, dbLastW = 0;
  new ResizeObserver(() => {
    if (state.tab !== 'dashboards') return;
    const w = $('#dbGrid').clientWidth;
    if (!w || w === dbLastW) return;
    dbLastW = w;
    clearTimeout(dbResizeT);
    dbResizeT = setTimeout(() => { const d = curDash(); d.widgets.forEach(x => drawWidget(x)); }, 120);
  }).observe($('#dbGrid'));

  /* ---------- the page's buttons ---------- */
  function dashMenu(anchor) {
    const d = curDash(), more = dashList().length > 1;
    openMenu(anchor, menuItem('db-rename', 'Rename', '', 'var(--accent)', MI_ICON.go)
      + menuItem('db-dup', 'Make a copy', 'A new dashboard with the same charts', 'var(--accent)', MI_ICON.go)
      + menuItem('db-export', 'Download as a file', 'To keep or share this dashboard (.json)', 'var(--accent)', MI_ICON.go)
      + menuItem('db-import', 'Add from a file', 'A dashboard someone shared, or one you downloaded', 'var(--accent)', MI_ICON.go)
      + menuItem('db-restore', 'Add the starting dashboard', 'The overview’s charts, as a new dashboard', 'var(--accent)', MI_ICON.go)
      + (more ? menuItem('db-left', 'Move this dashboard left', '', 'var(--accent)', MI_ICON.go) : '')
      + menuItem('db-delete', 'Delete this dashboard', d.widgets.length ? `${d.widgets.length} charts` : '', 'var(--crit)', MI_ICON.go), 'Dashboard actions');
  }
  function widgetMenu(anchor, wid) {
    const d = curDash(), w = widgetOf(d, wid);
    if (!w) return;
    const others = dashList().filter(x => x.id !== d.id);
    const i = d.widgets.indexOf(w);
    openMenu(anchor, menuItem('db-edit', 'Edit', w.type === 'text' ? 'The text' : 'The query, the chart and its size', 'var(--accent)', MI_ICON.go, { wid })
      + menuItem('db-big', 'Open large', '', 'var(--accent)', MI_ICON.go, { wid })
      + (w.type !== 'text' ? menuItem('db-showq', DB.showQuery.has(wid) ? 'Hide the query' : 'Show the query', '', 'var(--accent)', MI_ICON.go, { wid }) : '')
      + menuItem('db-wdup', 'Make a copy', 'Next to this one', 'var(--accent)', MI_ICON.go, { wid })
      + others.map(o => menuItem('db-copyto', 'Copy to “' + o.name + '”', '', 'var(--accent)', MI_ICON.go, { wid, to: o.id })).join('')
      + (i > 0 ? menuItem('db-move', 'Move earlier', '', 'var(--accent)', MI_ICON.go, { wid, dir: '-1' }) : '')
      + (i < d.widgets.length - 1 ? menuItem('db-move', 'Move later', '', 'var(--accent)', MI_ICON.go, { wid, dir: '1' }) : '')
      + menuItem('db-wdel', 'Delete', '', 'var(--crit)', MI_ICON.go, { wid }), 'Chart actions');
  }
  const inputVal = id => { const el = document.getElementById(id); return el ? el.value : ''; };
  async function askName(title, value) {
    const y = await ask({ title, body: html`<label class="field" for="dbNameIn"><span>Name</span><input id="dbNameIn" maxlength="60" value="${value || ''}"></label>`, ok: 'Save' });
    const v = inputVal('dbNameIn').trim();
    return y && v ? v : null;
  }
  async function askTime(d) {
    const y = await ask({ title: 'Time for every chart', body: html`<p class="sub">Months from now (M), from the plan’s start (START) or end (END), or a month like 2027-01. Charts with their own SINCE or UNTIL keep theirs.</p><div class="fields"><label class="field" for="dbSince"><span>From</span><input id="dbSince" placeholder="M-6" value="${d.since || ''}" translate="no"></label><label class="field" for="dbUntil"><span>Until</span><input id="dbUntil" placeholder="M+12" value="${d.until || ''}" translate="no"></label></div>`, ok: 'Save' });
    if (!y) return;
    const norm = v => { v = v.trim(); if (!v) return ''; if (/^\d{4}-\d{2}$/.test(v)) v = `'${v}'`; MQ.parseTimeText(v); return v; };
    try { const s = norm(inputVal('dbSince')), u = norm(inputVal('dbUntil')); const own = ownDash(); own.since = s; own.until = u; storeDashboards('Changed the time of a dashboard'); }
    catch (e) { toast(MTI18n.t('That isn’t a month: write M, M-6, END or 2027-01.')); renderDashboards(); }
  }
  const DASH_FILE = 'money-timeline-dashboard';
  function exportDash() {
    const d = curDash();
    offerFile(fileName(DASH_FILE + '-' + (d.name || 'dashboard').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30), 'json'), JSON.stringify({ format: DASH_FILE, version: 1, dashboard: d }, null, 2), 'dashboard');
  }
  async function importDash() {
    const y = await ask({ title: 'Add a dashboard from a file', body: html`<p class="sub">Pick a dashboard file (.json), or paste its text. Only the charts come in: no numbers from someone else’s plan.</p><label class="field" for="dbImpFile"><span>File</span><input type="file" id="dbImpFile" accept=".json,application/json"></label><label class="field" for="dbImpText"><span>Or paste it here</span><textarea id="dbImpText" rows="5" translate="no"></textarea></label>`, ok: 'Add' });
    if (!y) return;
    let text = inputVal('dbImpText').trim();
    const f = document.getElementById('dbImpFile');
    if (!text && f && f.files && f.files[0]) text = await f.files[0].text();
    let d = null;
    try { const j = JSON.parse(text); d = MQ.normDashboards([j && j.dashboard ? j.dashboard : j])[0]; } catch (e) { d = null; }
    if (!d || !d.widgets) { toast(MTI18n.t('That isn’t a dashboard file.')); return; }
    d.id = 'd' + uid(); d.widgets.forEach(w => { w.id = newId(); });
    if (!state.dashboards.length) ownDash();
    updatePlan({ dashboards: state.dashboards.concat([d]) });
    DB.cur = d.id;
    storeDashboards(`Added the dashboard “${d.name}”`);
    toast(MTI18n.t('Dashboard added.'));
  }
  document.addEventListener('click', ev => {
    const b = ev.target.closest('[data-action^="db-"]');
    if (!b) return;
    const a = b.dataset.action, wid = b.dataset.wid;
    if (b.closest('.menu')) closeMenu();
    switch (a) {
      case 'db-pick': pickDash(b.dataset.id); break;
      case 'db-new': askName('A new dashboard', MTI18n.t('My dashboard')).then(name => { if (!name) return; ownDash(); const d = { id: 'd' + uid(), name, since: '', until: '', plan: '', widgets: [] }; updatePlan({ dashboards: state.dashboards.concat([d]) }); DB.cur = d.id; storeDashboards(`Made the dashboard “${name}”`); }); break;
      case 'db-menu': dashMenu(b); break;
      case 'db-wmenu': widgetMenu(b, wid); break;
      case 'db-add': if (state.tab !== 'dashboards') setTab('dashboards'); qbOpen(null); break;
      case 'db-edit': qbOpen(wid); break;
      case 'db-rename': { const d = curDash(); askName('Rename the dashboard', d.name).then(name => { if (!name) return; ownDash().name = name; storeDashboards('Renamed a dashboard'); }); break; }
      case 'db-dup': { const d = curDash(); ownDash(); const c = JSON.parse(JSON.stringify(curDash())); c.id = 'd' + uid(); c.name = (d.name + ' ' + MTI18n.t('(copy)')).slice(0, 60); c.widgets.forEach(w => { w.id = newId(); }); updatePlan({ dashboards: state.dashboards.concat([c]) }); DB.cur = c.id; storeDashboards(`Made the dashboard “${c.name}”`); break; }
      case 'db-export': exportDash(); break;
      case 'db-import': importDash(); break;
      case 'db-restore': { ownDash(); const s = MQ.defaultDashboard('d' + uid(), x => MTI18n.t(x)); s.widgets.forEach(w => { w.id = newId(); }); updatePlan({ dashboards: state.dashboards.concat([s]) }); DB.cur = s.id; storeDashboards(`Made the dashboard “${s.name}”`); break; }
      case 'db-left': { ownDash(); const i = state.dashboards.findIndex(x => x.id === DB.cur); if (i > 0) { const ds = state.dashboards.slice(); const [x] = ds.splice(i, 1); ds.splice(i - 1, 0, x); updatePlan({ dashboards: ds }); storeDashboards('Moved a dashboard'); } break; }
      case 'db-delete': {
        const d = curDash();
        arm(b, 'Delete', () => { ownDash(); updatePlan({ dashboards: state.dashboards.filter(x => x.id !== DB.cur) }); DB.cur = null; storeDashboards(`Removed the dashboard “${d.name}”`); }, { title: `Delete “${d.name}”?`, body: 'Its charts go with it. Your plan stays as it is, and you can undo this under Change history.' });
        break;
      }
      case 'db-big': openBig(wid); break;
      case 'db-showq': { if (DB.showQuery.has(wid)) DB.showQuery.delete(wid); else DB.showQuery.add(wid); renderDashboards(); break; }
      case 'db-wdup': { const d = ownDash(), w = widgetOf(d, wid); if (!w) return; const c = Object.assign(JSON.parse(JSON.stringify(w)), { id: newId(), title: (w.title + ' ' + MTI18n.t('(copy)')).slice(0, 80) }); d.widgets.splice(d.widgets.indexOf(w) + 1, 0, c); storeDashboards('Copied a chart'); break; }
      case 'db-copyto': { const from = curDash(), w = widgetOf(from, wid), to = state.dashboards.find(x => x.id === b.dataset.to); if (!w || !to) return; to.widgets.push(Object.assign(JSON.parse(JSON.stringify(w)), { id: newId() })); storeDashboards(`Copied a chart to “${to.name}”`); toast(MTI18n.t('Copied.')); break; }
      case 'db-move': { const d = ownDash(), w = widgetOf(d, wid); if (!w) return; const i = d.widgets.indexOf(w), j = i + (+b.dataset.dir); if (j < 0 || j >= d.widgets.length) return; d.widgets.splice(i, 1); d.widgets.splice(j, 0, w); storeDashboards('Moved a chart'); break; }
      case 'db-wdel': {
        const w = widgetOf(curDash(), wid);
        if (!w) return;
        arm(b, 'Delete', () => { const d = ownDash(); d.widgets = d.widgets.filter(x => x.id !== wid); storeDashboards('Removed a chart'); }, { title: `Delete “${w.title || MTI18n.t('Untitled chart')}”?`, body: 'You can undo this under Change history.' });
        break;
      }
    }
  });
  // the time and plan for every chart
  $('#dbHead').addEventListener('change', ev => {
    const t = ev.target;
    if (t.id === 'dbTime') {
      if (t.value === 'custom') { askTime(curDash()); return; }
      const [s, u] = t.value.split('|'); const d = ownDash(); d.since = s; d.until = u; storeDashboards('Changed the time of a dashboard');
    } else if (t.id === 'dbPlan') { ownDash().plan = t.value; storeDashboards('Changed the plan of a dashboard'); }
  });
  // legend: a click switches a line, a column or a slice off and on again
  $('#dbGrid').addEventListener('click', ev => {
    const k = ev.target.closest('[data-li]');
    if (!k) return;
    const card = k.closest('.db-w'), wid = card && card.dataset.wid;
    if (!wid) return;
    const set = DB.hidden[wid] = DB.hidden[wid] || new Set(), i = +k.dataset.li;
    if (set.has(i)) set.delete(i); else set.add(i);
    drawWidget(widgetOf(curDash(), wid));
  });
  // a tooltip under the mouse: the values in that period, or of that group
  // also used by the What if and Net worth charts (hidden: the lines switched off in the legend)
  export function chartTip(ev, body, res, hidden) {
    const hit = ev.target.closest('.db-hit'), row = ev.target.closest('[data-ri]');
    if (res.type === 'series' && body.querySelector('.db-hit')) {
      const r = body.querySelector('.db-hit'), box = body.querySelector('svg').getBoundingClientRect();
      const scale = box.width / (+body.querySelector('svg').getAttribute('width') || box.width);
      const x0 = +r.dataset.x0, step = +r.dataset.step, n = +r.dataset.n, bars = r.dataset.bars === '1';
      const px = (ev.clientX - box.left) / scale;
      const b = Math.max(0, Math.min(n - 1, bars ? Math.floor((px - x0) / step) : Math.round((px - x0) / step)));
      if (!hit && (px < x0 - 4 || px > x0 + step * (bars ? n : n - 1) + 4)) { hideTip(); return; }
      hidden = hidden || DB.hidden[body.dataset.wid] || new Set();
      const ln = body.querySelector('.db-hover');
      if (ln) { const cx = bars ? x0 + (b + 0.5) * step : x0 + b * step; ln.setAttribute('x1', cx); ln.setAttribute('x2', cx); ln.removeAttribute('hidden'); }
      showTip(html`<h4>${bucketLong(res.buckets[b])}</h4>${res.lines.map((l, i) => hidden.has(i) ? '' : tipRow(chartColor(i), qFmt(l.values[b], l.unit), l.label))}`, ev.clientX, ev.clientY);
      return;
    }
    if (row) {
      const i = +row.dataset.ri, g = groupsOf(res);
      showTip(html`<h4>${g.keys[i]}</h4>${g.cols.map((c, k) => tipRow(chartColor(g.single ? 0 : k), qFmt(g.rows[i][k], c.unit), c.label || ''))}`, ev.clientX, ev.clientY);
      return;
    }
    hideTip();
  }
  const tipFrom = ev => {
    const body = ev.target.closest && ev.target.closest('.db-body');
    if (!body) return;
    const wid = body.dataset.wid || (BIG.w && BIG.w.id), r = body.id === 'dbBigBody' ? BIG.r : DB.results.get(wid);
    if (!r || !r.res) return;
    chartTip(ev, body, r.res);
  };
  ['#dbGrid', '#dbBigBody'].forEach(s => {
    $(s).addEventListener('mousemove', tipFrom);
    $(s).addEventListener('mouseleave', () => { hideTip(); $$(s + ' .db-hover').forEach(l => l.setAttribute('hidden', '')); });
  });
  // drag a chart by its handle to another place
  $('#dbGrid').addEventListener('dragstart', ev => {
    const card = ev.target.closest('.db-w');
    if (!card || !ev.target.closest('.db-grip')) return;
    DB.drag = card.dataset.wid;
    card.classList.add('dragging');
    try { ev.dataTransfer.setData('text/plain', DB.drag); ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setDragImage(card, 20, 20); } catch (e) { /* older browsers */ }
  });
  $('#dbGrid').addEventListener('dragover', ev => { if (!DB.drag) return; const card = ev.target.closest('.db-w'); if (!card) return; ev.preventDefault(); $$('#dbGrid .db-w.drop').forEach(c => c !== card && c.classList.remove('drop')); card.classList.add('drop'); });
  $('#dbGrid').addEventListener('drop', ev => {
    const card = ev.target.closest('.db-w'), from = DB.drag;
    DB.drag = null;
    $$('#dbGrid .db-w').forEach(c => c.classList.remove('drop', 'dragging'));
    if (!card || !from || card.dataset.wid === from) return;
    ev.preventDefault();
    const fromIdx = curDash().widgets.findIndex(w => w.id === from), toIdx = curDash().widgets.findIndex(w => w.id === card.dataset.wid);
    const d = ownDash(), [w] = d.widgets.splice(fromIdx, 1);
    d.widgets.splice(toIdx, 0, w);
    storeDashboards('Moved a chart');
  });
  $('#dbGrid').addEventListener('dragend', () => { DB.drag = null; $$('#dbGrid .db-w').forEach(c => c.classList.remove('drop', 'dragging')); });
  // a chart in a large window
  const BIG = { w: null, r: null };
  function openBig(wid) {
    const w = widgetOf(curDash(), wid);
    if (!w) return;
    const bigDlg = $('#dbBig');
    $('#dbBigTitle').textContent = w.title || MTI18n.t('Untitled chart');
    bigDlg.showModal();
    const body = $('#dbBigBody');
    BIG.w = w;
    body.dataset.wid = w.id;
    if (w.type === 'text') { body.innerHTML = markdownHtml(w.text); return; }
    BIG.r = runWidget(w, queryCtx(curDash()), dashOver(curDash()));
    if (BIG.r.err) { body.innerHTML = html`<div class="db-err"><span>${BIG.r.err.message}</span></div>`; return; }
    const out = drawResult(BIG.r.res, w.type, Math.max(300, body.clientWidth), Math.max(260, body.clientHeight), DB.hidden[w.id], { thresholds: w.thresholds });
    body.innerHTML = html`${out.html}${out.legend.length > 1 ? html`<div class="db-legend">${out.legend.map(x => html`<span class="key"><i class="sw" style="background:${x.color}"></i><span translate="no">${x.label}</span></span>`)}</div>` : ''}`;
  }

  /* ---------- the chart builder: a form that writes the query, and the query you can edit yourself ---------- */
  const QB = { wid: null, w: null, spec: null, typing: false, ctx: null };
  const qbDlg = $('#qbDlg');
  const TYPE_LABELS = { line: 'Line', area: 'Area', bar: 'Bars', stacked: 'Stacked', donut: 'Donut', flow: 'Flow', number: 'Number', table: 'Table', heatmap: 'Heatmap', text: 'Text' };
  const WIDTH_LABELS = { 3: 'A quarter', 4: 'A third', 6: 'Half', 8: 'Two thirds', 12: 'Full width' };
  const OP_LABELS = { '=': 'is', '!=': 'is not', '<': 'below', '<=': 'at most', '>': 'above', '>=': 'at least', in: 'is one of', 'not in': 'is none of', like: 'looks like', 'not like': 'doesn’t look like' };
  const TIME_OPTS = [['', 'Not set'], ['START', 'The plan’s start'], ['M-12', '12 months ago'], ['M-6', '6 months ago'], ['M-3', '3 months ago'], ['M', 'This month'], ['M+3', 'In 3 months'], ['M+6', 'In 6 months'], ['M+11', 'In 11 months (a year from now)'], ['M+12', 'In 12 months'], ['M+24', 'In 24 months'], ['END', 'The plan’s end']];
  const TABLE_DEFAULT = { plan: { fn: 'sum', field: 'amount' }, balances: { fn: 'latest', field: 'total' }, bank: { fn: 'sum', field: 'spent' } };
  const optionHtml = (v, l, cur) => html`<option value="${v}"${String(v) === String(cur) ? ' selected' : ''}>${l}</option>`;
  function qbOpen(wid, template) {
    const d = curDash(), w = wid ? widgetOf(d, wid) : null;
    QB.wid = w ? w.id : null;
    QB.w = w ? JSON.parse(JSON.stringify(w)) : Object.assign({ id: null, title: '', type: 'bar', w: 6, h: 1, query: "SELECT sum(amount) FROM plan WHERE direction = 'out' FACET category SINCE M UNTIL M+11" }, template || {});
    QB.ctx = queryCtx(d);
    $('#qbHead').textContent = MTI18n.t(w ? 'Edit chart' : 'Add chart');
    qbDlg.showModal();
    $('#qbQuery').value = QB.w.query || '';
    qbFromText(true);
    qbRenderForm();
    qbPreview();
    const t = $('#qbTitle'); if (t) t.focus();
  }
  function qbRenderForm() {
    const w = QB.w, sp = QB.spec, text = w.type === 'text';
    $('#qbQueryBox').hidden = text;
    const fieldOpts = (table, numeric, cur, withStar) => {
      const fs = MQ.fieldsOf(table);
      return html`${withStar ? optionHtml('*', MTI18n.t('rows'), cur) : ''}${Object.keys(fs).filter(k => !numeric || ['money', 'number'].includes(fs[k].type)).map(k => optionHtml(k, k, cur))}`;
    };
    const templates = MQ.defaultDashboard('t', s => MTI18n.t(s)).widgets.filter(x => x.type !== 'text');
    const formHtml = [html`
      <label class="field" for="qbTitle"><span>Title</span><input id="qbTitle" maxlength="80" value="${w.title || ''}" placeholder="${MTI18n.t('What does this chart show?')}"></label>
      <fieldset class="field"><legend>Chart</legend><div class="seg qb-types">${MQ.TYPES.map(t => html`<label><input type="radio" name="qbType" value="${t}"${w.type === t ? ' checked' : ''}><span>${TYPE_LABELS[t]}</span></label>`)}</div></fieldset>
      <div class="qb-two">
        <label class="field" for="qbWidth"><span>Width</span><select id="qbWidth">${MQ.WIDTHS.map(v => optionHtml(v, WIDTH_LABELS[v], w.w))}</select></label>
        <label class="field" for="qbHeight"><span>Height</span><select id="qbHeight">${optionHtml(1, 'Normal', w.h)}${optionHtml(2, 'Tall', w.h)}</select></label>
      </div>`];
    if (text) {
      formHtml.push(html`<label class="field" for="qbText"><span>Text</span><textarea id="qbText" rows="9" translate="no">${w.text || ''}</textarea><small translate="no"># heading · **bold** · *italic* · - a list · [a link](https://…)</small></label>`);
    } else if (!sp) {
      formHtml.push(raw('<p class="qb-note">The query below has an error: fix it there, and the form comes back.</p>'));
    } else {
      const fs = MQ.fieldsOf(sp.table);
      const others = ['main'].concat(state.scenarios.map(s => s.id)).map(planName).filter(n => n !== QB.ctx.name);
      formHtml.push(html`
        <label class="field" for="qbTemplate"><span>Start from an example</span><select id="qbTemplate">${optionHtml('', MTI18n.t('Choose…'), '')}${templates.map((x, i) => optionHtml(i, x.title, ''))}</select></label>
        <label class="field" for="qbTable"><span>Data</span><select id="qbTable">${Object.keys(MQ.TABLES).map(t => optionHtml(t, MQ.TABLES[t].label, sp.table))}</select><small>${MQ.TABLES[sp.table].hint}</small></label>
        <div class="field"><span>Show</span>${sp.measures.map((m, i) => html`<div class="qb-line" data-mi="${i}"><select class="qb-fn" aria-label="Function" translate="no">${Object.keys(MQ.FUNCS).map(f => optionHtml(f, `${f} · ${MTI18n.t(MQ.FUNCS[f])}`, m.fn))}</select><select class="qb-field" aria-label="Field" translate="no">${fieldOpts(sp.table, m.fn !== 'count', m.field, m.fn === 'count')}</select><input class="qb-label" aria-label="Name" placeholder="${MTI18n.t('Name (optional)')}" value="${m.label || ''}" translate="no">${sp.measures.length > 1 ? html`<button type="button" class="icon-btn small" data-qb="del-measure" data-i="${i}" aria-label="Remove">×</button>` : ''}</div>`)}
          <button type="button" class="linkbtn qb-add" data-qb="add-measure">+ Another number</button></div>
        <div class="field"><span>Only rows where</span>${sp.custom ? raw('<p class="qb-note">This query’s WHERE uses OR or NOT: change it in the query.</p>') : sp.filters.map((f, i) => html`<div class="qb-line" data-fi="${i}"><select class="qb-ffield" aria-label="Field" translate="no">${Object.keys(fs).map(k => optionHtml(k, k, f.field))}</select><select class="qb-op" aria-label="Condition">${MQ.OPS.map(o => optionHtml(o, OP_LABELS[o], f.op))}</select>${fs[f.field] && fs[f.field].type === 'bool' ? html`<select class="qb-val" aria-label="Value">${optionHtml('true', MTI18n.t('Yes'), String(f.value))}${optionHtml('false', MTI18n.t('No'), String(f.value))}</select>` : html`<input class="qb-val" aria-label="Value" list="qbVals${i}" value="${valText(f.value)}" translate="no"><datalist id="qbVals${i}">${MQ.valuesOf(sp.table, f.field, QB.ctx).map(v => html`<option value="${v}">`)}</datalist>`}<button type="button" class="icon-btn small" data-qb="del-filter" data-i="${i}" aria-label="Remove">×</button></div>`)}
          ${sp.custom ? '' : raw('<button type="button" class="linkbtn qb-add" data-qb="add-filter">+ A filter</button>')}</div>
        <div class="qb-two">
          <label class="field" for="qbFacet"><span>Group by</span><select id="qbFacet" translate="no">${optionHtml('', MTI18n.t('No groups'), sp.facet)}${Object.keys(fs).filter(k => !['money', 'number'].includes(fs[k].type) || k === 'year').map(k => optionHtml(k, k, sp.facet))}</select></label>
          <label class="field" for="qbLimit"><span>At most</span><input id="qbLimit" type="number" min="1" max="100" placeholder="10" value="${sp.limit || ''}"></label>
        </div>
        <label class="field" for="qbSeries"><span>Over time</span><select id="qbSeries">${optionHtml('', MTI18n.t('No: one number per group'), sp.timeseries)}${optionHtml('month', MTI18n.t('Per month'), sp.timeseries)}${optionHtml('quarter', MTI18n.t('Per quarter'), sp.timeseries)}${optionHtml('year', MTI18n.t('Per year'), sp.timeseries)}</select></label>
        <div class="qb-two">
          <label class="field" for="qbSince"><span>From</span><select id="qbSince">${timeOpts(sp.since)}</select></label>
          <label class="field" for="qbUntil"><span>Until</span><select id="qbUntil">${timeOpts(sp.until)}</select></label>
        </div>
        ${sp.table !== 'bank' ? html`<label class="field" for="qbCompare"><span>Compare with</span><select id="qbCompare">${optionHtml('', MTI18n.t('Nothing'), sp.compare)}${others.map(n => optionHtml(n, n, sp.compare))}${sp.compare && !others.includes(sp.compare) ? optionHtml(sp.compare, sp.compare, sp.compare) : ''}</select></label>` : ''}
        ${QB.multi ? raw('<p class="qb-note">This chart has more than one query: the form shows the first one. Change the others in the query.</p>') : ''}`);
      if (w.type === 'number') {
        const th = w.thresholds || {};
        formHtml.push(html`<fieldset class="field"><legend>Warn me when the number is</legend><div class="qb-three"><select id="qbThDir" aria-label="Direction">${optionHtml('below', MTI18n.t('below'), th.dir || 'below')}${optionHtml('above', MTI18n.t('above'), th.dir)}</select><input id="qbThWarn" type="number" placeholder="${MTI18n.t('Orange at')}" value="${th.warn == null ? '' : th.warn}" aria-label="Orange at"><input id="qbThCrit" type="number" placeholder="${MTI18n.t('Red at')}" value="${th.crit == null ? '' : th.crit}" aria-label="Red at"></div></fieldset>`);
      }
    }
    $('#qbFormBody').innerHTML = html`${formHtml}`;
  }
  const valText = v => Array.isArray(v) ? v.map(valText).join(', ') : v && typeof v === 'object' && v.time ? MQ.fmtTime(v.time) : String(v == null ? '' : v);
  function timeOpts(cur) {
    const list = TIME_OPTS.slice();
    if (cur && !list.some(([v]) => v === cur)) list.push([cur, cur]);
    return html`${list.map(([v, l]) => optionHtml(v, l, cur))}`;
  }
  // a value typed in a filter, as the query wants it
  function valFrom(text, field, op, table) {
    const ty = (MQ.fieldsOf(table)[field] || {}).type;
    const one = s => {
      s = s.trim().replace(/^'(.*)'$/, '$1').replace(/^"(.*)"$/, '$1');
      if (ty === 'bool') return s === 'true';
      if (/^(M|NOW|START|END)([+-]\d+)?$/i.test(s) && (ty === 'month' || ty === 'quarter')) return { time: MQ.parseTimeText(s.toUpperCase()) };
      if ((ty === 'money' || ty === 'number') && s !== '' && Number.isFinite(+s)) return +s;
      return s;
    };
    return op === 'in' || op === 'not in' ? String(text).split(',').filter(s => s.trim()).map(one) : one(String(text));
  }
  // the form, as the builder's spec
  function qbReadForm() {
    const w = QB.w, f = $('#qbFormBody');
    w.title = inputVal('qbTitle');
    const ty = f.querySelector('input[name="qbType"]:checked'); if (ty) w.type = ty.value;
    w.w = +inputVal('qbWidth') || 6; w.h = +inputVal('qbHeight') === 2 ? 2 : 1;
    if (w.type === 'text') { w.text = inputVal('qbText') || w.text || ''; return; }
    const sp = QB.spec;
    if (!sp) return;
    const table = inputVal('qbTable') || sp.table;
    if (table !== sp.table) {   // another table: start again with what fits it
      QB.spec = { table, measures: [Object.assign({ label: '' }, TABLE_DEFAULT[table])], filters: [], facet: '', limit: '', timeseries: sp.timeseries, since: sp.since, until: sp.until, compare: table === 'bank' ? '' : sp.compare };
      return;
    }
    sp.measures = $$('.qb-line[data-mi]', f).map(l => {
      const fn = l.querySelector('.qb-fn').value, numeric = fn !== 'count';
      let field = l.querySelector('.qb-field').value;
      const fields = MQ.fieldsOf(table);
      if (numeric && (!fields[field] || !['money', 'number'].includes(fields[field].type))) field = TABLE_DEFAULT[table].field;
      return { fn, field, label: l.querySelector('.qb-label').value.trim() };
    });
    if (!sp.custom) sp.filters = $$('.qb-line[data-fi]', f).map(l => { const field = l.querySelector('.qb-ffield').value, op = l.querySelector('.qb-op').value; return { field, op, value: valFrom(l.querySelector('.qb-val').value, field, op, table) }; });
    sp.facet = inputVal('qbFacet'); sp.limit = inputVal('qbLimit'); sp.timeseries = inputVal('qbSeries');
    sp.since = inputVal('qbSince'); sp.until = inputVal('qbUntil'); sp.compare = inputVal('qbCompare');
    if (w.type === 'number') {
      const n = v => v === '' ? null : +v;
      w.thresholds = { dir: inputVal('qbThDir') || 'below', warn: n(inputVal('qbThWarn')), crit: n(inputVal('qbThCrit')) };
    }
  }
  // the form changed: write the query from it (the other queries of a chart stay as they are)
  function qbFromForm(redraw) {
    qbReadForm();
    if (QB.w.type !== 'text' && QB.spec) {
      let q;
      try {
        const sp = Object.assign({}, QB.spec);
        if (sp.custom) {   // keep the WHERE as it was written
          const p = MQ.parse(MQ.splitQueries($('#qbQuery').value)[0]);
          const mine = MQ.parse(MQ.toQuery(Object.assign({}, sp, { filters: [] })));
          mine.where = p.where;
          q = MQ.format(mine);
        } else q = MQ.toQuery(sp);
        const rest = MQ.splitQueries($('#qbQuery').value).slice(1);
        $('#qbQuery').value = [q].concat(rest).join(';\n');
        QB.w.query = $('#qbQuery').value;
        $('#qbErr').hidden = true;
      } catch (e) { qbShowErr(e); }
    }
    if (redraw) qbRenderForm();
    qbPreview();
  }
  // the query changed: fill the form from it
  function qbFromText(quiet) {
    const text = $('#qbQuery').value;
    QB.w.query = text;
    const parts = MQ.splitQueries(text);
    QB.multi = parts.length > 1;
    try {
      parts.forEach(p => MQ.parse(p));
      QB.spec = MQ.toSpec(parts[0] || '');
      $('#qbErr').hidden = true;
    } catch (e) { if (QB.w.type !== 'text') { QB.spec = null; if (!quiet || text.trim()) qbShowErr(e); } }
  }
  function qbShowErr(e) {
    const el = $('#qbErr');
    el.textContent = e.message + (e.pos >= 0 ? ' ' + MTI18n.t('(at character {})').replace('{}', e.pos + 1) : '');
    el.hidden = false;
  }
  function qbPreview() {
    const box = $('#qbPreview'), w = QB.w;
    if (w.type === 'text') { box.innerHTML = markdownHtml(w.text); return; }
    let r;
    try { r = { res: MQ.runAll(w.query, QB.ctx, dashOver(curDash())) }; } catch (e) { r = { err: e }; }
    QB.r = r;
    if (r.err) { box.innerHTML = html`<div class="db-err"><span>${r.err.message}</span></div>`; return; }
    const W = Math.max(220, box.clientWidth - 2), H = w.h === 2 ? 300 : 220;
    const out = drawResult(r.res, w.type, W, H, new Set(), { thresholds: w.thresholds });
    box.innerHTML = html`${out.html}${out.legend.length > 1 ? html`<div class="db-legend">${out.legend.map(x => html`<span class="key"><i class="sw" style="background:${x.color}"></i><span translate="no">${x.label}</span></span>`)}</div>` : ''}<small class="qb-rows">${plain(r.res.rowsSeen)} rows</small>`;
  }
  // suggestions while typing the query
  function qbSuggest() {
    const ta = $('#qbQuery'), before = ta.value.slice(0, ta.selectionStart);
    const s = MQ.suggest(before.split(';').pop(), QB.ctx);
    $('#qbSuggest').innerHTML = html`${s.options.map(o => html`<button type="button" class="chip" data-sug="${o}" data-w="${s.word}">${o}</button>`)}`;
  }
  $('#qbFormBody').addEventListener('change', ev => {
    if (ev.target.id === 'qbTemplate') {
      const t = MQ.defaultDashboard('t', s => MTI18n.t(s)).widgets.filter(x => x.type !== 'text')[+ev.target.value];
      if (!t) return;
      Object.assign(QB.w, { title: t.title, type: t.type, query: t.query, w: t.w, h: t.h });
      $('#qbQuery').value = t.query;
      qbFromText(); qbRenderForm(); qbPreview();
      return;
    }
    const redraw = ['qbTable', 'qbFacet', 'qbSeries', 'qbType'].includes(ev.target.id) || ev.target.name === 'qbType' || ev.target.classList.contains('qb-fn') || ev.target.classList.contains('qb-ffield');
    qbFromForm(redraw);
  });
  $('#qbFormBody').addEventListener('input', ev => { if (ev.target.matches('#qbTitle, .qb-label, .qb-val, #qbLimit, #qbText, #qbThWarn, #qbThCrit')) qbFromForm(false); });
  $('#qbFormBody').addEventListener('click', ev => {
    const b = ev.target.closest('[data-qb]');
    if (!b || !QB.spec) return;
    qbReadForm();
    const sp = QB.spec, i = +b.dataset.i;
    if (b.dataset.qb === 'add-measure') sp.measures.push(Object.assign({ label: '' }, TABLE_DEFAULT[sp.table]));
    else if (b.dataset.qb === 'del-measure') sp.measures.splice(i, 1);
    else if (b.dataset.qb === 'add-filter') sp.filters.push({ field: sp.table === 'balances' ? 'month' : 'category', op: '=', value: '' });
    else if (b.dataset.qb === 'del-filter') sp.filters.splice(i, 1);
    qbRenderForm();
    QB.spec = sp;
    qbFromForm(true);
  });
  let qbPreviewT = null;
  $('#qbQuery').addEventListener('input', () => {
    qbSuggest();
    // the form follows the query at once (typing goes on: the query box isn't part of the form); the preview a moment
    // later. A form that lagged behind wrote an old query over what was typed (bug found 2026-11-05)
    qbFromText();
    if (QB.spec) qbRenderForm();
    clearTimeout(qbPreviewT);
    qbPreviewT = setTimeout(qbPreview, 250);
  });
  ['click', 'keyup'].forEach(t => $('#qbQuery').addEventListener(t, ev => { if (t === 'click' || /Arrow|Home|End/.test(ev.key)) qbSuggest(); }));
  $('#qbSuggest').addEventListener('click', ev => {
    const b = ev.target.closest('[data-sug]');
    if (!b) return;
    const ta = $('#qbQuery'), pos = ta.selectionStart, w = b.dataset.w.length;
    const ins = b.dataset.sug + (/\($/.test(b.dataset.sug) ? '' : ' ');
    ta.value = ta.value.slice(0, pos - w) + ins + ta.value.slice(pos);
    ta.focus();
    ta.selectionStart = ta.selectionEnd = pos - w + ins.length;
    ta.dispatchEvent(new Event('input', { bubbles: true }));
  });
  $('#qbCancel').addEventListener('click', () => qbDlg.close());
  $('#qbForm').addEventListener('submit', ev => {
    ev.preventDefault();
    qbReadForm();
    if (QB.w.type !== 'text') QB.w.query = $('#qbQuery').value;
    const w = QB.w;
    if (w.type !== 'text') {
      try { MQ.splitQueries(w.query).forEach(q => MQ.parse(q)); if (!MQ.splitQueries(w.query).length) throw new MQ.QueryError(MTI18n.t('The query is empty. Start with SELECT.'), 0); }
      catch (e) { qbShowErr(e); $('#qbQuery').focus(); return; }
    }
    const d = ownDash();
    const clean = MQ.normWidget(Object.assign({}, w, { id: w.id && widgetOf(d, w.id) ? w.id : newId() }));
    const i = d.widgets.findIndex(x => x.id === clean.id);
    if (i >= 0) d.widgets[i] = clean; else d.widgets.push(clean);
    qbDlg.close();
    DB.results.delete(clean.id);
    storeDashboards(i >= 0 ? `Changed the chart “${clean.title || MTI18n.t('Untitled chart')}”` : `Added the chart “${clean.title || MTI18n.t('Untitled chart')}”`);
    toast(MTI18n.t('Saved.'));
  });
  // the help under the query: the tables, fields and words
  $('#qbHelp').innerHTML = html`<p>${MTI18n.t('A query reads like a sentence:')} <code translate="no">SELECT sum(amount) FROM plan WHERE direction = 'out' FACET category SINCE M UNTIL M+11</code></p>`
    + Object.keys(MQ.TABLES).map(t => html`<h5><code translate="no">${t}</code><span> · </span><span>${MQ.TABLES[t].label}</span></h5><ul>${Object.keys(MQ.fieldsOf(t)).map(f => html`<li><code translate="no">${f}</code> ${MQ.fieldsOf(t)[f].hint}</li>`)}</ul>`).join('')
    + html`<h5>${MTI18n.t('Functions')}</h5><ul>${Object.keys(MQ.FUNCS).map(f => html`<li><code translate="no">${f}()</code> ${MQ.FUNCS[f]}</li>`)}</ul>`
    + html`<h5>${MTI18n.t('After FROM')}</h5><ul>
      <li><code translate="no">WHERE</code> ${MTI18n.t('only some rows: =, !=, <, >, IN (…), LIKE \'%word%\', with AND, OR, NOT and ( )')}</li>
      <li><code translate="no">FACET</code> ${MTI18n.t('a group per category, name, month, year… (LIMIT 5: the 5 biggest, the rest as Other)')}</li>
      <li><code translate="no">SINCE / UNTIL</code> ${MTI18n.t('M is this month: M-6, M+12, START, END, \'2027-01\' or 6 MONTHS AGO')}</li>
      <li><code translate="no">TIMESERIES</code> ${MTI18n.t('a line over time, per month, quarter or year')}</li>
      <li><code translate="no">COMPARE WITH 'name'</code> ${MTI18n.t('the same numbers from another plan next to it')}</li>
      <li><code translate="no">;</code> ${MTI18n.t('more queries in one chart, for example planned next to spent')}</li></ul>`;

