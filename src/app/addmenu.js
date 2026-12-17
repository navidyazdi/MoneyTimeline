  import { $, $$, addMenuSplit, html, join, onAction, raw } from './core.js';
  import { KINDS } from './info.js';
  import { flash, runAction } from './search.js';
  import { openDialog } from './dialog.js';
  import { setTab, toast } from './actions.js';
  import { BAG_SVG, purchasePre } from './purchases.js';
  import { NOTE } from './notes.js';
  import { prefs, savePrefs } from './prefs.js';
  import { MENU, MI_ICON, closeMenu, menuItem, openMenu } from './shell.js';
  /* ---------- the Add menu: what it shows is yours to choose (Settings, Add menu); the rest is one + away ---------- */
  // Each item: id, section, label, hint, color, icon, and what it does: a kind of item (the item window, with a preset)
  // or an action somewhere in the app. `on` = shown in the menu unless you changed it.
  const SECTIONS = ['Money in', 'Money out', 'Saving and owning', 'The agenda', 'Other'];
  const ADD_ITEMS = [
    { id: 'income', sec: 'Money in', label: () => KINDS.income.add, hint: 'Salary, allowances', color: 'var(--s1)', icon: 'in', kind: 'income', on: true },
    { id: 'once-in', sec: 'Money in', label: 'Add one-time income', hint: 'A bonus, a refund', color: 'var(--s2)', icon: 'once', kind: 'once', pre: { dir: 'in' }, on: true },
    { id: 'expense', sec: 'Money out', label: () => KINDS.expense.add, hint: 'Rent, bills, budgets', color: 'var(--s3)', icon: 'out', kind: 'expense', on: true },
    { id: 'once-out', sec: 'Money out', label: 'Add one-time spending', hint: 'A sofa, a repair', color: 'var(--s5)', icon: 'once', kind: 'once', pre: { dir: 'out' }, on: true },
    { id: 'purchase', sec: 'Money out', label: 'Add purchase', hint: 'With the receipt and warranty', color: 'var(--s5)', icon: 'bag', kind: 'once', pre: () => purchasePre(), on: true },
    { id: 'loan', sec: 'Money out', label: () => KINDS.loan.add, hint: 'Car, student loan, mortgage', color: 'var(--s4)', icon: 'loan', kind: 'loan', on: true },
    { id: 'debt', sec: 'Money out', label: () => KINDS.debt.add, hint: 'Money you owe', color: 'var(--s4)', icon: 'loan', kind: 'debt', on: true },
    { id: 'pot', sec: 'Money out', label: 'Add a budget pot', hint: 'Keeps what you don’t spend', color: 'var(--s3)', icon: 'save', kind: 'expense', pre: { pot: true, category: 'Travel' } },
    { id: 'saving', sec: 'Saving and owning', label: () => KINDS.saving.add, hint: 'Every month to savings', color: 'var(--s6)', icon: 'save', kind: 'saving', on: true },
    { id: 'goal', sec: 'Saving and owning', label: 'Add a new goal', hint: 'Save towards a target by a date', color: 'var(--s6)', icon: 'goal', kind: 'goal' },
    { id: 'asset', sec: 'Saving and owning', label: () => KINDS.asset.add, hint: 'Your home, investments', color: 'var(--s2)', icon: 'asset', kind: 'asset' },
    { id: 'event', sec: 'The agenda', label: () => KINDS.event.add, hint: 'Birthday, trip, holiday', color: 'var(--s5)', icon: 'event', kind: 'event', on: true },
    { id: 'task', sec: 'The agenda', label: 'Add a task', hint: 'A deadline to tick off', color: 'var(--s3)', icon: 'event', kind: 'event', pre: { type: 'task' } },
    { id: 'note', sec: 'Other', label: 'Write a quick note', hint: 'Turn it into an item later', color: 'var(--accent)', icon: 'note', action: () => runAction('notes-open') },
    { id: 'scenario', sec: 'Other', label: 'Make a scenario', hint: 'A copy of your plan to try things', color: 'var(--accent)', icon: 'scenario', action: () => { setTab('plan'); runAction('scenario-new'); } },
    { id: 'bank', sec: 'Other', label: 'Import bank transactions', hint: 'A CSV file from your bank', color: 'var(--accent)', icon: 'bank', action: () => { setTab('actuals'); runAction('csv-pick'); } },
    { id: 'chart', sec: 'Other', label: 'Add a chart', hint: 'To a dashboard', color: 'var(--accent)', icon: 'chart', action: () => { setTab('dashboards'); setTimeout(() => runAction('db-add'), 60); } },
    { id: 'banner', sec: 'Other', label: 'Add a banner', hint: 'Your message at the top', color: 'var(--accent)', icon: 'banner', action: () => { setTab('settings'); runAction('banner-add'); } },
    { id: 'person', sec: 'Other', label: 'Money with a person', hint: 'Lent, borrowed, shared', color: 'var(--accent)', icon: 'person', when: () => !!prefs.featPeople, action: () => setTab('people') },
  ];
  const ICONS = {
    bag: BAG_SVG,
    note: raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3.5h9l3.5 3.5v13.5H6z"/><path d="M9 11h6M9 15h4"/></svg>'),
    scenario: raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4v8a4 4 0 0 0 4 4h8"/><path d="M15 13l3 3-3 3"/><circle cx="6" cy="4" r="1.5"/></svg>'),
    bank: raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 9.5L12 4l8.5 5.5"/><path d="M5.5 10v7M10 10v7M14 10v7M18.5 10v7M3.5 20h17"/></svg>'),
    chart: raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 19.5h16"/><path d="M7 16v-5M12 16V7M17 16v-8"/></svg>'),
    banner: raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="8" rx="2"/><path d="M7 17h10M9 20.5h6"/></svg>'),
    person: raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="8.5" r="3.5"/><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5"/></svg>'),
  };
  const labelOf = it => typeof it.label === 'function' ? it.label() : it.label;
  const available = () => ADD_ITEMS.filter(it => !it.when || it.when());
  // the ids shown in the menu: yours (Settings), or the standard ones
  const addMenuShown = () => addMenuSplit(ADD_ITEMS, prefs.addMenu).shown;
  const itemBtn = it => menuItem('add-item', labelOf(it), it.hint, it.color, ICONS[it.icon] || MI_ICON[it.icon], { id: it.id });
  // the rest, behind the +: small tiles, two per row, so the menu stays short
  const tile = it => html`<button type="button" class="menu-tile" role="menuitem" data-action="add-item" data-id="${it.id}" title="${it.hint}"><span class="mi-dot" style="--c:${it.color}">${ICONS[it.icon] || MI_ICON[it.icon]}</span><span>${labelOf(it)}</span></button>`;
  const menuGroups = list => SECTIONS.map(sec => { const xs = list.filter(it => it.sec === sec); return xs.length ? html`<div class="menu-sec">${sec}</div>${xs.map(itemBtn)}` : ''; });
  export function addMenu(anchor) {
    NOTE.pending = null;
    if (MENU.anchor === anchor) { closeMenu(); return; }
    const shown = addMenuShown(), all = available();
    const main = all.filter(it => shown.has(it.id)), more = all.filter(it => !shown.has(it.id));
    openMenu(anchor, html`${menuGroups(main)}
      ${more.length ? html`<div class="menu-more" id="addMore" hidden><div class="menu-sec">More to add</div><div class="menu-tiles">${more.map(tile)}</div></div>` : ''}
      <div class="menu-foot">${more.length ? html`<button type="button" class="menu-plus" data-action="add-more" aria-expanded="false" aria-controls="addMore" aria-label="More to add" title="More to add"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></button>` : raw('<span></span>')}<button type="button" class="linkbtn menu-edit" data-action="add-customize">Edit this menu</button></div>`, 'Add');
  }
  function runItem(id) {
    const it = ADD_ITEMS.find(x => x.id === id);
    if (!it) return;
    closeMenu();
    if (it.action) { it.action(); return; }
    // a quick note you are turning into an item gives it its name
    const pre = Object.assign({}, (typeof it.pre === 'function' ? it.pre() : it.pre) || {});
    if (NOTE.pending) { pre.name = NOTE.pending.text.split('\n')[0].slice(0, 120); NOTE.forItem = NOTE.pending; NOTE.pending = null; }
    openDialog(it.kind, Object.keys(pre).length ? pre : null);
  }
  onAction('add-item', b => { runItem(b.dataset.id); });
  onAction('add-more', b => {
    const more = $('#addMore'), open = more.hidden;
    more.hidden = !open;
    b.setAttribute('aria-expanded', String(open));
    b.classList.toggle('on', open);
    // the menu grew: keep it on screen
    const m = MENU.el, r = m.getBoundingClientRect();
    if (r.bottom > innerHeight - 8) m.style.top = Math.max(8, innerHeight - 8 - r.height) + 'px';
    if (open) { const f = more.querySelector('.menu-tile'); if (f) f.focus({ preventScroll: true }); }
  });
  onAction('add-customize', () => {
    closeMenu();
    setTab('settings');
    setTimeout(() => { const c = $('#addMenuCard'); if (c) { c.scrollIntoView({ block: 'center' }); flash(c); } }, 80);
  });

  /* Settings, Add menu: a switch per item */
  function renderAddMenuSettings() {
    const box = $('#addMenuList');
    if (!box) return;
    const shown = addMenuShown();
    box.innerHTML = join(SECTIONS.map(sec => {
      const xs = ADD_ITEMS.filter(it => it.sec === sec);
      return html`<fieldset class="am-sec"><legend>${sec}</legend>${xs.map(it => html`<label class="field check"><input type="checkbox" data-am="${it.id}"${shown.has(it.id) ? ' checked' : ''}><span>${labelOf(it)}${it.when ? html` <small class="muted">${'(when People is on)'}</small>` : ''}</span></label>`)}</fieldset>`;
    }));
  }
  document.addEventListener('change', ev => {
    const t = ev.target;
    if (!t.dataset || !t.dataset.am) return;
    prefs.addMenu = $$('#addMenuList [data-am]').filter(x => x.checked).map(x => x.dataset.am);
    savePrefs();
  });
  onAction('add-menu-reset', () => {
    prefs.addMenu = null; savePrefs(); renderAddMenuSettings();
    toast('The Add menu is back to the standard items.');
  });
  renderAddMenuSettings();
