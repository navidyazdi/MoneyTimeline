  import { $, $$, html, join, raw } from './core.js';
  import { state } from './state.js';
  import { HOST, statusInfo } from './storage.js';
  import { boot } from './boot.js';
  import { lastChartWidth, renderCharts } from './overview.js';
  import { hideTip } from './charts.js';
  import { MAIN_COLORS, accent, applyPlanColor, renderScenarios, setAccent } from './editor.js';
  import { flash } from './search.js';
  import { pageTourOf } from './page-tours.js';
  import { toReview } from './txns.js';
  import { readHash, setTab } from './actions.js';
  import { prefs } from './prefs.js';
  import { hasLock } from './vault-ui.js';
  import { addMenu } from './addmenu.js';
  /* ---------- the shell: page titles, the quick Add menu and the More sheet on phones ---------- */
  export const PAGE_TITLES = { overview: 'Overview', months: 'Month by month', flow: 'Cash flow', bills: 'Bills', dashboards: 'Dashboards', plan: 'Income & costs', agenda: 'Agenda', actuals: 'Bank', people: 'People', settings: 'Settings', about: 'About' };
  // the top bar gets a hairline once the page scrolls under it
  window.addEventListener('scroll', () => { const s = window.scrollY > 4; const top = $('header.top'); if (top.classList.contains('stuck') !== s) top.classList.toggle('stuck', s); }, { passive: true });
  export const MENU = { el: null, anchor: null };
  export function closeMenu(focusBack) {
    if (!MENU.el) return;
    MENU.el.remove();
    if (MENU.anchor) { MENU.anchor.setAttribute('aria-expanded', 'false'); if (focusBack) MENU.anchor.focus(); }
    MENU.el = null; MENU.anchor = null;
  }
  // data: more data- attributes, { tab: 'settings' } -> data-tab="settings"
  const dataAttrs = data => Object.entries(data || {}).map(([k, v]) => html` data-${raw(k)}="${v}"`);
  export const menuItem = (action, label, hint, color, icon, data) => html`<button type="button" class="menu-item" role="menuitem" data-action="${action}"${dataAttrs(data)}><span class="mi-dot" style="--c:${color}">${icon}</span><span>${label}${hint ? html`<small>${hint}</small>` : ''}</span></button>`;
  export const MI_ICON = {
    in: raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>'),
    out: raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12l7 7 7-7"/></svg>'),
    loan: raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="18" height="12" rx="2"/><path d="M3 10h18"/></svg>'),
    once: raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l2.6 5.6 6.1.6-4.6 4.1 1.3 6L12 16.3 6.6 19.3l1.3-6L3.3 9.2l6.1-.6z"/></svg>'),
    save: raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M12 5v14"/><circle cx="12" cy="12" r="9"/></svg>'),
    goal: raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/></svg>'),
    event: raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="15.5" rx="2.2"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>'),
    asset: raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/></svg>'),
    tour: raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M14.8 9.2l-1.6 4-4 1.6 1.6-4z"/></svg>'),
    go: raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>'),
  };
  export function openMenu(anchor, content, label) {
    closeMenu();
    const el = document.createElement('div');
    el.className = 'menu'; el.setAttribute('role', 'menu'); el.setAttribute('aria-label', label);
    el.innerHTML = content;
    document.body.appendChild(el);
    MENU.el = el; MENU.anchor = anchor;
    anchor.setAttribute('aria-expanded', 'true');
    const r = anchor.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
    el.style.left = Math.max(8, Math.min(r.right - w, innerWidth - w - 8)) + 'px';
    el.style.top = (r.bottom + 8 + h > innerHeight - 8 ? Math.max(8, r.top - h - 8) : r.bottom + 8) + 'px';
    const first = el.querySelector('.menu-item'); if (first) first.focus({ preventScroll: true });
  }
  function moreMenu(anchor) {
    if (MENU.anchor === anchor) { closeMenu(); return; }
    const go = (tab, label, hint) => menuItem('tab', label, hint, 'var(--accent)', MI_ICON.go, { tab });
    const phone = matchMedia('(max-width: 720px)').matches, st = statusInfo();
    const top = phone ? html`${menuItem('status-settings', st.title, st.short === 'Saved' ? 'Backups and where your plan is kept' : st.text, st.st === 'err' ? 'var(--crit)' : st.st === 'ok' ? 'var(--good)' : 'var(--warn)', MI_ICON.save)}${menuItem('notes-open', 'Quick notes', 'Write something down, add it later', 'var(--accent)', MI_ICON.go)}${menuItem('hide-amounts', document.documentElement.classList.contains('hide-amounts') ? 'Show amounts' : 'Hide amounts', 'For when someone looks along', 'var(--accent)', MI_ICON.go)}${menuItem('export-csv', 'Download as spreadsheet', 'Month by month as .csv', 'var(--accent)', MI_ICON.go)}<div class="menu-sec">Pages</div>` : '';
    openMenu(anchor, html`${pageTourOf(state.tab) ? menuItem('page-tour', 'Show me around', 'A short tour of this page', 'var(--accent)', MI_ICON.tour) : ''}${top}${go('flow', 'Cash flow', 'Where the money goes')}${go('bills', 'Bills', 'What you pay this month, and subscriptions')}${go('dashboards', 'Dashboards', 'Your own charts')}${go('actuals', 'Bank', toReview().length ? `${toReview().length} to review` : 'Your transactions and rules')}${prefs.featPeople ? go('people', 'People', 'Money between you and others') : ''}${go('settings', 'Settings', 'Password, backups, colors')}${menuItem('about', 'About', 'Version, help and the tour', 'var(--accent)', MI_ICON.go)}${menuItem('theme-open', 'Light or dark', 'And the color of your plan', 'var(--accent)', MI_ICON.go)}${hasLock() ? menuItem('lock-now', 'Lock now', 'Hide the app until you type your password', 'var(--accent)', MI_ICON.go) : ''}`, 'More');
  }
  document.addEventListener('click', ev => {
    const b = ev.target.closest('[data-action]');
    if (MENU.el && !ev.target.closest('.menu') && (!b || (b !== MENU.anchor))) closeMenu();
    if (!b) return;
    const a = b.dataset.action;
    if (a === 'add-menu') addMenu(b);
    else if (a === 'more-open') moreMenu(b);
    else if (a === 'theme-open') { closeMenu(); $('#themeBtn').click(); }
    else if (a === 'status-settings') { setTab('settings'); setTimeout(() => flash($('#backupCard')), 80); }
    else if (MENU.el && b.closest('.menu') && a !== 'add-more') closeMenu();   // the Add menu's + opens more inside the menu
  });
  document.addEventListener('keydown', ev => {
    if (!MENU.el) return;
    if (ev.key === 'Escape') { ev.preventDefault(); closeMenu(true); }
    else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      const all = $$('.menu-item', MENU.el), k = all.indexOf(document.activeElement);
      all[(k + (ev.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length].focus();
    }
  });
  window.addEventListener('resize', () => closeMenu());

  /* ---------- theme ---------- */
  // "auto" removes data-theme so the OS setting decides; the early script in <head> applies a saved choice
  const THEME_KEY = 'money-timeline-theme';
  function applyTheme(t) {
    const root = document.documentElement;
    if (t === 'light' || t === 'dark') root.setAttribute('data-theme', t); else root.removeAttribute('data-theme');
  }
  const svg16 = inner => html`<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
  export const THEMES = [
    { id: 'auto', label: 'Auto', icon: svg16(raw('<circle cx="8" cy="8" r="5.6"/><path d="M8 2.4a5.6 5.6 0 0 1 0 11.2z" fill="currentColor" stroke="none"/>')) },
    { id: 'light', label: 'Light', icon: svg16(raw('<circle cx="8" cy="8" r="2.8"/><path d="M8 1.6v1.5M8 12.9v1.5M1.6 8h1.5M12.9 8h1.5M3.5 3.5l1.1 1.1M11.4 11.4l1.1 1.1M3.5 12.5l1.1-1.1M11.4 4.6l1.1-1.1"/>')) },
    { id: 'dark', label: 'Dark', icon: svg16(raw('<path d="M13.4 9.6A5.6 5.6 0 0 1 6.4 2.6a5.6 5.6 0 1 0 7 7z"/>')) },
  ];
  export let theme = 'auto';
  // light, dark or auto: remembered in this browser
  export function setTheme(t) { theme = t; applyTheme(theme); showTheme(); try { if (theme === 'auto') localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, theme); } catch (e) { /* ignore */ } }
  function showTheme() {
    const i = THEMES.findIndex(x => x.id === theme), cur = THEMES[i], next = THEMES[(i + 1) % THEMES.length];
    const b = $('#themeBtn');
    b.innerHTML = cur.icon;
    b.title = `Appearance (${cur.label.toLowerCase()}): light or dark, and the color of your plan`;
    b.setAttribute('aria-label', b.title);
  }
  try { const v = localStorage.getItem(THEME_KEY); if (v === 'light' || v === 'dark') theme = v; } catch (e) { /* storage unavailable */ }
  applyTheme(theme);
  // a host that has its own light/dark setting can hide the switch
  if (HOST && HOST.hideTheme) $('#themeBtn').hidden = true;
  showTheme();
  // Appearance: light or dark, and the color of your main plan (kept in this browser, like the theme)
  const themeDlg = $('#themeDlg');
  // the same choices in the Appearance popup and on the Settings page
  export function renderAppearance() {
    const modes = join(THEMES.map(t => html`<label><input type="radio" name="tmode" value="${t.id}"${t.id === theme ? ' checked' : ''}><span>${t.label}</span></label>`));
    const colors = join(Object.keys(MAIN_COLORS).map(k => html`<label title="${MAIN_COLORS[k][0]}"><input type="radio" name="tcolor" value="${k}"${k === accent ? ' checked' : ''} aria-label="${MAIN_COLORS[k][0]}"><span style="background:${MAIN_COLORS[k][1]}"></span></label>`));
    $('#themeModes').innerHTML = modes; $('#setModes').innerHTML = modes;
    $('#themeColors').innerHTML = colors; $('#setColors').innerHTML = colors;
  }
  $('#themeBtn').addEventListener('click', () => {
    renderAppearance();
    if (typeof themeDlg.showModal === 'function') themeDlg.showModal(); else themeDlg.setAttribute('open', '');
  });
  document.addEventListener('change', ev => {
    const t = ev.target;
    if (t.name === 'tmode') {
      setTheme(t.value);
      renderAppearance();
    }
    if (t.name === 'tcolor' && MAIN_COLORS[t.value]) {
      setAccent(t.value);
      applyPlanColor();
      renderAppearance();
      if (state.mode !== 'loading') renderScenarios();
    }
  });
  renderAppearance();
  window.addEventListener('hashchange', () => { readHash(); setTab(state.tab); });
  let rzQueued = false;
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(() => {
      if (rzQueued) return;
      rzQueued = true;
      requestAnimationFrame(() => {
        rzQueued = false;
        const w = $('#overviewBody').clientWidth;
        if (state.c && state.tab === 'overview' && w && w !== lastChartWidth) renderCharts(state.c);
      });
    }).observe($('#overviewBody'));
  }
  window.addEventListener('scroll', hideTip, { passive: true });

  // the data block sits at the very end of the file, so wait until it has been parsed
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
