  import { $, $$, E, NOW_I, activeSection, addDays, attention, fmtDate, html, join, mIdx, mLong, possessive, raw, refreshToday, setDateLocale, todayIso } from './core.js';
  import { APP } from './info.js';
  import { money, state } from './state.js';
  import { VAULT } from './storage.js';
  import { render, renderCharts } from './overview.js';
  import { MAIN_COLORS, accent, applyPlanColor, setAccent } from './editor.js';
  import { agendaItems } from './agenda.js';
  import { applyTab, fileName, offerFile, setTab, toast } from './actions.js';
  import { maybeCheckUpdate, renderUpdateCard } from './updates.js';
  import { isLocked, renderLockForm } from './vault-ui.js';
  import { THEMES, renderAppearance, setTheme, theme } from './shell.js';
  /* ---------- settings kept in this browser ---------- */
  const PREFS_KEY = 'money-timeline-prefs';
  export const PREF_DEFAULTS = { dashboard: null, addMenu: null, recentCats: [], userName: '', language: (l => /^nl\b/i.test(l) ? 'nl' : /^fa\b/i.test(l) ? 'fa' : 'en')((typeof navigator !== 'undefined' && navigator.language) || ''), weekStart: '1', dateFormat: 'dmy', notifyImportant: false, featPeople: true, checkinReminder: true, showRecent: true, scenarioTip: true, aiEnabled: false, mcpUrl: '', aiModel: '', lockMinutes: 0, tourOffered: false, dateInputMouse: 'both', dateInputTouch: 'picker', balEach: false };
  export const prefs = Object.assign({}, PREF_DEFAULTS, (() => { try { return JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') || {}; } catch (e) { return {}; } })());
  // 0.43: People is on by default. Saved settings hold every setting, so it was saved as off for everyone who never
  // switched it on: it is switched on once (Settings can switch it off again, and that stays)
  if (!prefs.peopleOn043) { prefs.featPeople = true; prefs.peopleOn043 = true; }
  export function savePrefs() { try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch (e) { /* storage unavailable */ } }
  // the language of the page (Settings, You). Dutch goes over the English text as the page draws: src/i18n.js
  export function applyLang() {
    const l = MTI18n.has(prefs.language) ? prefs.language : 'en';
    if (l === MTI18n.lang && document.documentElement.lang === l) return;
    // Persian: Persian month names of the Gregorian calendar (the plan's months), with the digits the amounts use
    setDateLocale(l === 'nl' ? 'nl-NL' : l === 'fa' ? 'fa-IR-u-ca-gregory-nu-latn' : 'en-US');
    document.documentElement.lang = l;
    document.documentElement.dir = l === 'fa' ? 'rtl' : 'ltr';
    MTI18n.use(l, document.body);
    if (state.mode !== 'loading') applyTab();   // the window title
  }
  // the sidebar's title: your name (Settings, You), with Money Timeline small under it
  function renderBrand() {
    const own = $('#brandOwner'), name = String(prefs.userName || '').trim();
    const ini = $('#meIni');
    if (ini) { ini.textContent = name ? Array.from(name)[0].toUpperCase() : ''; ini.classList.toggle('none', !name); }
    if (!own) return;
    own.textContent = possessive(name, prefs.language);
    own.hidden = !name;
    $('#brandName').classList.toggle('has-owner', !!name);
    $('#brandName').title = name ? possessive(name, prefs.language) + ' Money Timeline' : '';
  }
  export function applyPrefs() {
    applyLang();
    renderBrand();
    renderSettingsIndex();   // a feature switched on or off shows or hides a card
    document.documentElement.dataset.ai = prefs.aiEnabled ? 'on' : 'off';   // shows or hides every AI button
    $$('[data-pref]').forEach(el => { if (el.type === 'checkbox') el.checked = !!prefs[el.dataset.pref]; else if (document.activeElement !== el) el.value = prefs[el.dataset.pref] || ''; });
    $('#aiForm').hidden = !prefs.aiEnabled;
    // optional features: their tab only shows when switched on
    $('#tab-people').hidden = !prefs.featPeople;
    if (!prefs.featPeople && state.tab === 'people') setTab('overview');
    $('#aiStatus').innerHTML = !prefs.mcpUrl ? 'Not set up: add the address of your MCP server to use the AI buttons.' : `Not connected yet: AI features come in a later version. The buttons are there so you can see where they will be.`;
    renderLockForm();
    notifyHint();
    renderUpdateCard();
    maybeCheckUpdate();
  }
  document.addEventListener('change', ev => {
    const el = ev.target;
    if (!el.dataset || !el.dataset.pref) return;
    prefs[el.dataset.pref] = el.type === 'checkbox' ? el.checked : el.value.trim();
    savePrefs();
    applyPrefs();
    if (state.mode !== 'loading') render();
  });

  // important payments due tomorrow, from the plan (one-time items, regular costs, loans and debts with a date)
  function importantTomorrow() {
    const c = state.c;
    if (!c) return [];
    const t = addDays(todayIso(), 1), mi = mIdx(t.slice(0, 7)), i = mi - c.S, d = +t.slice(8, 10);
    if (i < 0 || i >= c.H) return [];
    return E.runningFor(c, i).rows.filter(e => e.item.important && e.day === d && !e.nodate && e.cur < 0).map(e => ({ name: e.name, amt: e.amt, key: t + '|' + e.item.id }));
  }
  const NOTIFIED_KEY = 'money-timeline-notified';
  // with encryption on, a notification only says that something is due: no names or amounts on the lock screen
  // (found in a review, 2026-11-05)
  export function checkNotifications() {
    if (!(prefs.notifyImportant || prefs.notifyAhead) || typeof Notification === 'undefined' || Notification.permission !== 'granted' || isLocked()) return;
    let done = [];
    try { done = JSON.parse(localStorage.getItem(NOTIFIED_KEY) || '[]'); } catch (e) { done = []; }
    const due = !prefs.notifyImportant ? [] : importantTomorrow().filter(x => !done.includes(x.key));
    due.forEach(x => { try { new Notification(MTI18n.t(`${APP.name}: tomorrow`), { body: VAULT.on ? MTI18n.t('An important payment is due tomorrow.') : `${x.name}: ${money(x.amt)}`, tag: x.key }); } catch (e) { /* not allowed here */ } });
    // agenda reminders: once per event and date
    const rem = !prefs.notifyImportant ? [] : attention(agendaItems(), todayIso(), { days: 0 }).filter(o => o.reminded && o.status !== 'overdue').map(o => ({ key: 'r:' + o.item.id + ':' + o.start, o })).filter(x => !done.includes(x.key));
    rem.forEach(({ key, o }) => { try { new Notification(MTI18n.t(`${APP.name}: reminder`), { body: VAULT.on ? MTI18n.t('Something on your agenda needs you.') : `${o.item.purchaseLabel ? MTI18n.t(o.item.purchaseLabel) + ', ' : ''}${o.item.name || 'Agenda'}: ${o.task ? MTI18n.t('due ' + fmtDate(o.end)) : fmtDate(o.start)}`, tag: key }); } catch (e) { /* not allowed here */ } });
    due.push(...rem);
    // a low point coming up, this month or the next (Settings: warn me a month ahead), once per month it is about
    if (prefs.notifyAhead && state.c) {
      const a = E.lowAhead(state.c, NOW_I - state.c.S, 1);
      const key = a && 'ahead:' + a.key + ':' + (state.c.S + a.i);
      if (a && !done.includes(key)) {
        const when = mLong(state.c.S + a.i);
        const text = VAULT.on ? MTI18n.t('Your money gets low soon. Open Money Timeline to see when.') : MTI18n.t(a.key === 'negative' ? 'Your money goes below zero in {}.' : a.key === 'overdrawn' ? 'Your current account goes below zero in {}.' : 'Your money goes below your safety buffer in {}.').replace('{}', when);
        try { new Notification(MTI18n.t(`${APP.name}: watch out`), { body: text, tag: key }); } catch (e) { /* not allowed here */ }
        due.push({ key });
      }
    }
    if (due.length) { try { localStorage.setItem(NOTIFIED_KEY, JSON.stringify(done.concat(due.map(x => x.key)).slice(-200))); } catch (e) { /* ignore */ } }
  }
  setInterval(checkNotifications, 60 * 60 * 1000);
  // a new day while the page is open: everything that says "today" follows (and tomorrow's reminders are checked)
  const onNewDay = () => { if (refreshToday() && state.mode !== 'loading') { render(); checkNotifications(); } };
  setInterval(onNewDay, 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) onNewDay(); });
  function notifyHint() {
    const el = $('#notifyHint');
    if (!el) return;
    el.textContent = typeof Notification === 'undefined' ? 'This browser can’t show notifications.'
      : Notification.permission === 'denied' ? 'Notifications are blocked for this page in your browser settings.'
      : 'Only while this page is open in a tab. Your browser asks for permission the first time.';
  }
  document.addEventListener('change', async ev => {
    if ((ev.target.id !== 'set-notify' && ev.target.id !== 'set-ahead') || !ev.target.checked || typeof Notification === 'undefined') return;
    if (Notification.permission === 'default') { try { await Notification.requestPermission(); } catch (e) { /* ignore */ } }
    if (Notification.permission !== 'granted') { prefs[ev.target.dataset.pref] = false; savePrefs(); applyPrefs(); toast('Your browser didn’t allow notifications for this page.'); }
    notifyHint();
    checkNotifications();
  });
  // take your settings to another browser (without the password)
  export function exportPrefs() {
    const data = { app: 'money-timeline-settings', version: 1, prefs, theme, accent };
    offerFile(fileName('money-timeline-settings', 'json'), JSON.stringify(data, null, 2), 'settings');
  }
  $('#prefsFile').addEventListener('change', async ev => {
    const f = ev.target.files && ev.target.files[0];
    ev.target.value = '';
    if (!f) return;
    let d = null;
    try { d = JSON.parse(await f.text()); } catch (e) { d = null; }
    if (!d || d.app !== 'money-timeline-settings' || typeof d.prefs !== 'object') { toast('That file doesn’t contain Money Timeline settings.'); return; }
    Object.keys(PREF_DEFAULTS).forEach(k => { if (d.prefs[k] !== undefined && typeof d.prefs[k] === typeof PREF_DEFAULTS[k]) prefs[k] = d.prefs[k]; });
    savePrefs();
    if (THEMES.some(t => t.id === d.theme)) setTheme(d.theme);
    if (MAIN_COLORS[d.accent]) setAccent(d.accent);
    applyPrefs(); applyPlanColor(); renderAppearance(); render();
    toast('Settings loaded.');
  });

  /* ---------- the dashboard: which widgets show, where, and which are folded (kept in this browser) ---------- */
  // wide widgets live in the full-width top row; the others in two columns, so tall ones don't leave gaps
  const WIDGETS = {
    countdown: { title: 'Soon and to do', wide: true }, heatmap: { title: 'Calendar heatmap', wide: true }, month: { title: 'This month', wide: true }, budgets: { title: 'Budgets', wide: true }, plan: { title: 'Whole plan', wide: true }, compare: { title: 'Compare plans', wide: true }, whatif: { title: 'What if', wide: true }, balance: { title: 'Balance over time', wide: true },
    flow: { title: 'Money in and out' }, coming: { title: 'Upcoming' }, monthcard: { title: 'Month details' }, payoff: { title: 'Loans and debts' }, agenda: { title: 'Agenda' },
    goals: { title: 'Goals and budget pots' }, history: { title: 'Check-ins' }, years: { title: 'Year by year' }, cats: { title: 'Where the money goes' }, debtchart: { title: 'Debt remaining' }, networth: { title: 'Net worth' },
  };
  export const DASH_DEFAULT = { top: ['countdown', 'month', 'budgets', 'plan', 'compare', 'whatif', 'balance'], left: ['flow', 'coming', 'payoff', 'agenda'], right: ['monthcard', 'goals', 'history', 'years', 'cats', 'debtchart', 'networth'], bottom: ['heatmap'], hidden: [], collapsed: [] };
  // every widget exactly once, in a place that fits it
  export function dashLayout() {
    const d = prefs.dashboard && typeof prefs.dashboard === 'object' ? prefs.dashboard : {};
    const seen = new Set(), pick = (list, ok) => (Array.isArray(list) ? list : []).filter(id => WIDGETS[id] && ok(id) && !seen.has(id) && seen.add(id));
    const L = { top: pick(d.top, id => WIDGETS[id].wide), left: pick(d.left, id => !WIDGETS[id].wide), right: pick(d.right, id => !WIDGETS[id].wide), bottom: pick(d.bottom, id => WIDGETS[id].wide) };
    // widgets added in a later version go to their standard place, also in a layout you saved earlier
    ['top', 'left', 'right', 'bottom'].forEach(k => DASH_DEFAULT[k].forEach(id => { if (!seen.has(id)) { seen.add(id); L[k].splice(Math.min(DASH_DEFAULT[k].indexOf(id), L[k].length), 0, id); } }));
    L.hidden = (Array.isArray(d.hidden) ? d.hidden : []).filter(id => WIDGETS[id]);
    L.collapsed = (Array.isArray(d.collapsed) ? d.collapsed : []).filter(id => WIDGETS[id]);
    return L;
  }
  export function saveDash(L) { prefs.dashboard = { top: L.top, left: L.left, right: L.right, bottom: L.bottom, hidden: L.hidden, collapsed: L.collapsed }; savePrefs(); applyDashboard(); renderDashDialog(); }
  export const CHEVRON = raw('<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>');
  export function applyDashboard(fromRender) {
    const L = dashLayout(), store = $('#boardStore');
    const el = id => $(`.widget[data-w="${id}"]`);
    const place = (ids, parent) => ids.forEach(id => { const w = el(id); if (w) parent.appendChild(w); });
    place(L.top, $('#boardTop')); place(L.left, $('#boardLeft')); place(L.right, $('#boardRight')); place(L.bottom, $('#boardBottom'));
    $$('.widget').forEach(w => {
      const id = w.dataset.w, collapsed = L.collapsed.includes(id);
      if (!w.querySelector(':scope > .w-bar')) w.insertAdjacentHTML('afterbegin', html`<div class="w-bar"><span class="w-title">${WIDGETS[id] ? WIDGETS[id].title : id}</span><button type="button" class="w-btn" data-action="w-collapse" data-w="${id}">${CHEVRON}</button></div>`);
      const b = w.querySelector('.w-btn');
      b.setAttribute('aria-expanded', String(!collapsed));
      b.setAttribute('aria-label', (collapsed ? 'Unfold ' : 'Fold ') + (WIDGETS[id] || {}).title);
      b.title = collapsed ? 'Unfold' : 'Fold';
      w.classList.toggle('collapsed', collapsed);
      // a widget whose content has nothing to show right now (for example no scenarios to compare) stays out of sight
      const content = Array.from(w.children).filter(x => !x.classList.contains('w-bar'));
      w.hidden = L.hidden.includes(id) || (content.length > 0 && content.every(x => x.hidden));
    });
    if (store.children.length) Array.from(store.children).forEach(w => $('#boardRight').appendChild(w));
    if (!fromRender && state.c && state.tab === 'overview' && !$('#overviewBody').hidden) renderCharts(state.c);
  }
  // the layout when the window opened: Cancel, Esc or a click outside go back to it
  let DASH_BEFORE = null;
  // open Customize the overview, remembering the layout so Cancel can bring it back
  export function openDashDialog() { DASH_BEFORE = JSON.stringify(prefs.dashboard || null); renderDashDialog(); const d = $('#dashDlg'); if (typeof d.showModal === 'function') d.showModal(); else d.setAttribute('open', ''); }
  export function dashCancel() {
    const d = $('#dashDlg');
    if (DASH_BEFORE != null && JSON.stringify(prefs.dashboard || null) !== DASH_BEFORE) { prefs.dashboard = JSON.parse(DASH_BEFORE); savePrefs(); applyDashboard(); }
    DASH_BEFORE = null;
    if (d.open) d.close('cancel');
  }
  $('#dashDlg').addEventListener('cancel', ev => { ev.preventDefault(); dashCancel(); });   // Esc
  $('#dashDlg').addEventListener('click', ev => {   // a click on the backdrop, outside the window
    if (ev.target !== ev.currentTarget) return;
    const r = ev.currentTarget.getBoundingClientRect();
    if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) dashCancel();
  });
  $('#dashDlg').addEventListener('close', () => { if (DASH_BEFORE != null && $('#dashDlg').returnValue === 'ok') DASH_BEFORE = null; });
  function renderDashDialog() {
    const box = $('#dashList');
    if (!box) return;
    const L = dashLayout();
    const row = (id, where, k, n) => html`<tr><td><b>${WIDGETS[id].title}</b></td>
      <td class="ctl"><input type="checkbox" class="switch" data-dash="show" data-w="${id}"${L.hidden.includes(id) ? '' : ' checked'} aria-label="Show ${WIDGETS[id].title}"></td>
      <td class="ctl"><input type="checkbox" class="switch" data-dash="open" data-w="${id}"${L.collapsed.includes(id) ? '' : ' checked'} aria-label="${WIDGETS[id].title} unfolded"></td>
      <td>${WIDGETS[id].wide ? html`<select class="ctl-select" data-dash="row" data-w="${id}" aria-label="Row of ${WIDGETS[id].title}"><option value="top"${where === 'top' ? ' selected' : ''}>Top row (full width)</option><option value="bottom"${where === 'bottom' ? ' selected' : ''}>Bottom row (full width)</option></select>` : html`<select class="ctl-select" data-dash="col" data-w="${id}" aria-label="Column of ${WIDGETS[id].title}"><option value="left"${where === 'left' ? ' selected' : ''}>Left column</option><option value="right"${where === 'right' ? ' selected' : ''}>Right column</option></select>`}</td>
      <td class="ctl"><span class="acts"><button type="button" class="btn small ghost" data-action="w-move" data-w="${id}" data-d="-1"${k === 0 ? ' disabled' : ''} aria-label="Move ${WIDGETS[id].title} up">↑</button><button type="button" class="btn small ghost" data-action="w-move" data-w="${id}" data-d="1"${k === n - 1 ? ' disabled' : ''} aria-label="Move ${WIDGETS[id].title} down">↓</button></span></td></tr>`;
    const part = (title, where) => html`<tr class="sec-row"><td colspan="5">${title}</td></tr>${L[where].map((id, k) => row(id, where, k, L[where].length))}`;
    box.innerHTML = html`<thead><tr><th>Widget</th><th class="ctl">Show</th><th class="ctl">Unfolded</th><th>Place</th><th class="ctl">Order</th></tr></thead><tbody>${part('Top row', 'top')}${part('Left column', 'left')}${part('Right column', 'right')}${part('Bottom row', 'bottom')}</tbody>`;
  }
  function dashChange(t) {
    const L = dashLayout(), id = t.dataset.w;
    if (t.dataset.dash === 'show') L.hidden = t.checked ? L.hidden.filter(x => x !== id) : L.hidden.concat([id]);
    if (t.dataset.dash === 'open') L.collapsed = t.checked ? L.collapsed.filter(x => x !== id) : L.collapsed.concat([id]);
    if (t.dataset.dash === 'row') { const from = t.value === 'top' ? 'bottom' : 'top'; L[from] = L[from].filter(x => x !== id); if (!L[t.value].includes(id)) L[t.value].push(id); }
    if (t.dataset.dash === 'col') { const from = t.value === 'left' ? 'right' : 'left'; L[from] = L[from].filter(x => x !== id); if (!L[t.value].includes(id)) L[t.value].push(id); }
    saveDash(L);
  }
  export function dashMove(id, d) {
    const L = dashLayout(), where = ['top', 'left', 'right', 'bottom'].find(k => L[k].includes(id)), list = L[where], k = list.indexOf(id), j = k + d;
    if (j < 0 || j >= list.length) return;
    [list[k], list[j]] = [list[j], list[k]];
    saveDash(L);
  }
  export function dashCollapse(id) {
    const L = dashLayout();
    L.collapsed = L.collapsed.includes(id) ? L.collapsed.filter(x => x !== id) : L.collapsed.concat([id]);
    // fold and unfold smoothly: measure the height before and after, then animate between them
    const w = $(`.widget[data-w="${id}"]`), h1 = w ? w.getBoundingClientRect().height : 0;
    saveDash(L);
    if (w && w.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const h2 = w.getBoundingClientRect().height;
      w.style.overflow = 'hidden';
      w.animate([{ height: h1 + 'px' }, { height: h2 + 'px' }], { duration: 220, easing: 'cubic-bezier(.2,.7,.2,1)' }).onfinish = () => { w.style.overflow = ''; };
    }
  }
  document.addEventListener('change', ev => { if (ev.target.dataset && ev.target.dataset.dash) dashChange(ev.target); });

  // ideas to choose from in "Request a feature"
  export const FEATURE_IDEAS = [
    'Track stock, share and crypto prices',
    'A reminder to import my bank transactions',
    'My own widgets on the overview',
    'Connect my bank directly (open banking)',
    'Share a plan with my partner',
    'A phone app',
    'More than one currency',
    'Receipts and attachments with my items',
    'A Dutch tax overview (box 1 and box 3)',
    'Pension and retirement planning',
    'A calendar of my money, day by day',
    'The app in German or Hindi',
  ];

  /* ---------- Settings: an index of its sections at the top, the one you are reading lit ---------- */
  const setCards = () => $$('#view-settings > article.card').filter(c => !c.hidden && c.querySelector('h2'));
  function renderSettingsIndex() {
    const nav = $('#setIndex');
    if (!nav) return;
    nav.innerHTML = join(setCards().map((c, i) => {
      if (!c.id) c.id = 'setSec' + i;
      const h = c.querySelector('h2'), name = [...h.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim();
      return html`<button type="button" class="set-chip" data-set-go="${c.id}">${name}</button>`;
    }));
    markSettingsIndex();
  }
  // the room the sticky header and this index take at the top
  const setTopRoom = () => { const t = $('header.top'), n = $('#setIndex'); return (t ? t.getBoundingClientRect().bottom : 0) + (n ? n.offsetHeight : 0) + 12; };
  function markSettingsIndex() {
    const nav = $('#setIndex');
    if (!nav || state.tab !== 'settings') return;
    const room = setTopRoom(), cards = setCards();
    const cur = cards[activeSection(cards.map(c => c.getBoundingClientRect().top), room, innerHeight + scrollY >= document.documentElement.scrollHeight - 4)];
    $$('.set-chip', nav).forEach(b => {
      const on = !!cur && b.dataset.setGo === cur.id;
      if (on && b.getAttribute('aria-current') !== 'true') { const l = b.offsetLeft - 16; if (l < nav.scrollLeft || b.offsetLeft + b.offsetWidth > nav.scrollLeft + nav.clientWidth) nav.scrollLeft = Math.max(0, l); }
      if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    });
  }
  document.addEventListener('click', ev => {
    const b = ev.target.closest('[data-set-go]');
    if (!b) return;
    const c = document.getElementById(b.dataset.setGo);
    if (!c) return;
    const still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: c.getBoundingClientRect().top + scrollY - setTopRoom(), behavior: still ? 'auto' : 'smooth' });
  });
  let setIdxRaf = 0;
  window.addEventListener('scroll', () => { if (setIdxRaf) return; setIdxRaf = requestAnimationFrame(() => { setIdxRaf = 0; markSettingsIndex(); }); }, { passive: true });
  renderSettingsIndex();
