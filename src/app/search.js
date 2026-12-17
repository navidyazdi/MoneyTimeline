  import { $, $$, DATE_RE, E, fmtDate, html, join, mIdx, mLong, mMid, num, okMonth, raw } from './core.js';
  import { KINDS, KIND_ORDER } from './info.js';
  import { HELP } from './help-texts.js';
  import { exact, fmtInputNum, money, state } from './state.js';
  import { whenText } from './editor.js';
  import { clearEditPills } from './focus.js';
  import { TOURS, TOUR_GUIDES, startTour } from './tour.js';
  import { PAGE_TOUR_LIST } from './page-tours.js';
  import { catDetail } from './widgets.js';
  import { openReview, reviewRangeNow } from './review.js';
  import { allCategories } from './bank.js';
  import { openTxn } from './txns.js';
  import { openDialog } from './dialog.js';
  import { setTab } from './actions.js';
  import { newPurchase } from './purchases.js';
  import { openNotes } from './notes.js';
  import { prefs } from './prefs.js';
  import { hasLock, isLocked } from './vault-ui.js';
  /* ---------- search everything: pages, actions, settings and your own data ---------- */
  const fold = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  export function runAction(action, data) {   // runs a data-action as if its button was clicked
    const b = document.createElement('button');
    b.type = 'button'; b.hidden = true; b.dataset.action = action;
    Object.assign(b.dataset, data || {});
    document.body.appendChild(b); b.click(); b.remove();
  }
  export function flash(el) {
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el.classList.remove('found'); void el.offsetWidth; el.classList.add('found');
    const f = el.matches('input,select,textarea,button') ? el : el.querySelector('input,select,textarea');
    if (f) setTimeout(() => f.focus({ preventScroll: true }), 350);
  }
  function searchIndex() {
    const R = [];
    const add = (group, title, sub, go, extra, subHay) => R.push({ group, title, sub: sub || '', go, hay: fold(title + ' ' + (subHay === false ? '' : sub || '') + ' ' + (extra || '')) });
    const tabs = [['overview', 'Overview', 'dashboard home widgets budgets spending per category'], ['months', 'Month by month', 'ledger table balance per month'], ['flow', 'Cash flow', 'where the money goes sankey sources spending categories savings rate'], ['bills', 'Bills', 'bills subscriptions recurring due paid overdue rent insurance yearly quarterly'], ['dashboards', 'Dashboards', 'charts custom query graphs widgets new relic'], ['plan', 'Income & costs', 'income costs loans debts savings goals'], ['agenda', 'Agenda', 'events birthdays trips holidays tasks calendar'], ['actuals', 'Bank', 'transactions import csv rules categories'], ['settings', 'Settings', 'preferences options'], ['about', 'About', 'version changelog license help how the numbers work']];
    if (prefs.featPeople) tabs.splice(6, 0, ['people', 'People', 'money lent borrowed friends family']);
    tabs.forEach(([t, n, x]) => add('Pages', n, 'Go to ' + n, () => setTab(t), x));
    KIND_ORDER.concat('event').forEach(k => add('Actions', KINDS[k].add, KINDS[k].tab, () => openDialog(k), 'new create ' + KINDS[k].title));
    add('Actions', 'Add purchase', 'With the receipt and warranty', () => newPurchase(), 'new buy bought receipt warranty return store shop');
    add('Pages', 'Purchases', 'Income & costs', () => runAction('purchases-open'), 'receipts warranty return bought shopping');
    [['Customize the overview', 'Show, hide, fold and move the overview widgets', 'dash-open', 'layout widgets arrange dashboard'],
     ['Add a chart', 'A chart of your own on a dashboard, made with a query', 'db-add', 'chart graph query dashboard widget new'],
     ['Calendar heatmap', 'Spending and events, day by day', 'heatmap-open', 'calendar heat map days activity'],
     ['Download a backup', 'Your whole plan as a file', 'export-json', 'export save json'],
     ['Export to a spreadsheet', 'Month by month as CSV', 'export-csv', 'csv excel'],
     ['Load a backup', 'Open a saved plan file', 'import-json', 'restore import open'],
     ['Your changes', 'History, undo and restore', 'changes-all', 'history log undo redo events'],
     ['Report a bug', 'Tell the author what went wrong', 'report-bug', 'problem issue feedback'],
     ['Request a feature', 'Ideas for the app', 'feature-request', 'idea wish'],
     ['Check the calculations', 'Run the self-check', 'selfcheck', 'test verify'],
     ['Breakdown of a number', 'Double-click a number to see where it comes from', 'explain-help', 'why where from how worked out calculation breakdown steps explain'],
     ['Remove demo data', 'Take the demo out of your plan and backups', 'remove-demo', 'example clear clean backup'],
     ['Write a quick note', 'Alt+N, add it to your plan later', 'notes-open', 'note notes jot memo remember later'],
     ['Add a banner', 'Your own message at the top of the page', 'banner-add', 'banner message reminder']].forEach(([n, s, a, x]) => add('Actions', n, s, () => { if (a === 'selfcheck') setTab('about'); runAction(a); }, x));
    // month in review: the last month that ended, and each month before it you can look back at (review.js)
    const rr = reviewRangeNow();
    if (rr) {
      add('Actions', 'Month in review', `How ${mLong(rr.last)} went`, () => openReview(rr.last), 'recap summary look back last month report how did it go');
      for (let m = rr.last; m >= rr.first; m--) { const mi = m; add('Month in review', `${mLong(mi)} in review`, 'Money in and out, categories, against your plan', () => openReview(mi), 'recap summary look back month review'); }
    }
    ['data', 'overview', 'advanced'].concat(PAGE_TOUR_LIST.filter(k => k !== 'review' || rr), TOUR_GUIDES).forEach(k => add('Tours and guides', TOURS[k].title, TOURS[k].steps.length + ' steps', () => startTour(k), 'tour guide help how do i start learn'));
    if (hasLock()) add('Actions', 'Lock now', 'Hide the app until you enter your password', () => runAction('lock-now'), 'password');
    // the fields of the Settings page, and of Starting point on Income & costs (bug found 2026-11-03: search couldn't find Starting point)
    const fieldCards = (cards, tab, page) => cards.forEach(card => {
      const h = card.querySelector('h2'); const sec = h ? h.childNodes[0].textContent.trim() : page;
      card.querySelectorAll('label').forEach(l => {
        const t = (l.querySelector('span') || l).textContent.trim().replace(/\s+/g, ' ');
        if (!t || t.length > 90) return;
        const opts = [...l.querySelectorAll('option')].map(o => o.textContent).join(' ');
        add('Settings', t, tab === 'settings' ? sec : `${page}, ${sec}`, () => { setTab(tab); setTimeout(() => flash(l), 60); }, ((l.querySelector('small') || {}).textContent || '') + ' ' + opts, false);
      });
      if (h) add('Settings', sec, page, () => { setTab(tab); setTimeout(() => flash(card), 60); }, ((card.querySelector('.sub') || {}).textContent || '') + ' ' + (card.dataset.search || ''));
    });
    fieldCards($$('#view-settings article.card'), 'settings', 'Settings');
    fieldCards([$('#startCard')].filter(Boolean), 'plan', 'Income & costs');
    state.items.forEach(it => {
      const k = KINDS[it.kind]; if (!k) return;
      const amt = it.kind === 'event' ? num(it.cost) : it.kind === 'loan' || it.kind === 'debt' ? num(it.balance) || num(it.amount) : num(it.amount);
      const when = it.start || it.date || it.month || '';
      add('Your plan', it.name || k.title, k.title.charAt(0).toUpperCase() + k.title.slice(1) + (amt ? ' · ' + money(amt) : '') + (when ? ' · ' + (DATE_RE.test(when) ? fmtDate(when) : okMonth(when) ? mMid(mIdx(when)) : '') : ''),
        () => openDialog(it.kind, it), [it.category, it.note, it.type, amt, fmtInputNum(amt, 2)].concat(E.isPurchase(it) ? ['purchase', it.purchase.store, it.purchase.notes] : []).join(' '));
    });
    // your note and tags are found too (0.38)
    state.txns.forEach(t => add('Bank transactions', t.name || t.desc || 'Transaction', fmtDate(t.date) + ' · ' + exact(t.amount) + (t.cat ? ' · ' + t.cat : '') + (t.note ? ' · ' + t.note : ''),
      () => { setTab('actuals'); openTxn(t.id); }, [t.desc, t.cat, t.type, t.account, t.amount, fmtInputNum(Math.abs(t.amount), 2), t.note || '', (t.tags || []).join(' '), (t.splits || []).map(p => p.cat + ' ' + (p.note || '')).join(' ')].join(' ')));
    if (prefs.featPeople) (state.people.contacts || []).forEach(c => add('People', c.name, c.note || 'Person', () => setTab('people'), (state.people.entries || []).filter(e => e.contact === c.id).map(e => e.note + ' ' + e.amount).join(' ')));
    allCategories().forEach(c => add('Categories', c, 'Where the money goes', () => catDetail(c)));
    state.notes.forEach(n => add('Quick notes', n.text.split('\n')[0].slice(0, 80), n.at ? whenText(n.at) : 'Note', () => openNotes(), n.text));
    return R;
  }
  const SR = { list: [], i: 0, index: null, hAnim: null };
  // Showing results: the list grows softly to its new height and the results fade in one after another,
  // as in 0.11. Results that were already on screen stay still, so typing more letters never flickers.
  function searchRun(q) {
    const words = fold(q).split(/\s+/).filter(Boolean);
    const box = $('#searchResults');
    const h0 = softStart(box);
    if (!words.length) { SR.list = []; box.innerHTML = raw('<p class="sr-empty" data-k="hint">Type to search pages, settings, your plan, bank transactions and more.</p>'); softResults(box, h0); return; }
    const ft = fold;
    const hits = SR.index.filter(r => words.every(w => r.hay.includes(w)))
      .map(r => ({ r, s: (ft(r.title).startsWith(words[0]) ? 0 : ft(r.title).includes(words[0]) ? 1 : 2) }))
      .sort((a, b) => a.s - b.s);
    const groups = new Map();
    hits.forEach(({ r }) => { const g = groups.get(r.group) || []; if (g.length < 8) g.push(r); groups.set(r.group, g); });
    SR.list = [...groups.values()].flat(); SR.i = 0;
    if (!SR.list.length) { box.innerHTML = html`<p class="sr-empty" data-k="none"><b>No results</b><br>Nothing matches “${q}”.</p>`; softResults(box, h0); return; }
    let n = 0;
    const key = (...p) => p.join('\u0001');
    box.innerHTML = join([...groups].map(([g, rs]) => html`<div class="sr-group"><p class="sr-head" data-k="${key('g', g)}">${g}</p>${rs.map(r => html`<button type="button" class="sr-opt" role="option" id="sr-${n}" data-i="${n++}" data-k="${key(g, r.title, r.sub)}" tabindex="-1"><span class="sr-t">${r.title}</span><span class="sr-s">${r.sub}</span></button>`)}</div>`));
    box.scrollTop = 0;
    searchMark();
    softResults(box, h0);
  }
  const calm = () => !document.body.animate || matchMedia('(prefers-reduced-motion: reduce)').matches;
  // the height the list has on screen right now (also halfway through growing), before it changes
  function softStart(box) {
    const h0 = box.offsetHeight;
    if (SR.hAnim) { SR.hAnim.cancel(); SR.hAnim = null; }
    return h0;
  }
  function softResults(box, h0) {
    if (calm() || $('#hsearch').hidden) return;
    // grow or shrink to the new height (not on a phone, where the search fills the screen)
    const h1 = box.offsetHeight;
    if (Math.abs(h1 - h0) > 2 && getComputedStyle(box.closest('.pal-box')).maxHeight !== 'none') {
      SR.hAnim = box.animate([{ height: h0 + 'px' }, { height: h1 + 'px' }], { duration: 240, easing: 'cubic-bezier(.2,.8,.2,1)' });
      SR.hAnim.onfinish = () => { SR.hAnim = null; };
    }
    // as in 0.11: on every letter the results fade in again, one after another
    $$('.sr-head, .sr-opt, .sr-empty', box).slice(0, 14)
      .forEach((el, k) => el.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 260, delay: k * 22, easing: 'ease-out', fill: 'backwards' }));
  }
  function searchMark() {
    $$('#searchResults .sr-opt').forEach(b => b.setAttribute('aria-selected', String(+b.dataset.i === SR.i)));
    const cur = $(`#searchResults .sr-opt[data-i="${SR.i}"]`);
    $('#searchInput').setAttribute('aria-activedescendant', cur ? cur.id : '');
    if (cur) cur.scrollIntoView({ block: 'nearest' });
  }
  function searchGo(i) {
    const r = SR.list[i]; if (!r) return;
    closeSearch(true);
    r.go();
  }
  const searchOpen = () => !$('#hsearch').hidden;
  let searchFrom = null;   // what had focus, so it gets it back
  function openSearch() {
    if (isLocked()) return;
    const hs = $('#hsearch'), inp = $('#searchInput');
    if (searchOpen()) { inp.focus(); inp.select(); return; }
    clearEditPills();
    searchFrom = document.activeElement;
    SR.index = searchIndex();
    inp.value = '';
    searchRun('');
    hs.classList.remove('closing');
    hs.hidden = false;
    scrollLock();
    inp.focus({ preventScroll: true });
  }
  export function closeSearch(now) {
    const hs = $('#hsearch');
    if (!searchOpen()) return;
    const done = () => { hs.hidden = true; hs.classList.remove('closing'); scrollLock(); };
    if (now || matchMedia('(prefers-reduced-motion: reduce)').matches) { done(); return; }
    hs.classList.add('closing');
    setTimeout(done, 140);
    if (searchFrom && searchFrom.focus && document.contains(searchFrom)) searchFrom.focus({ preventScroll: true });
  }
  $('#searchInput').addEventListener('input', ev => searchRun(ev.target.value));
  $('#searchInput').addEventListener('keydown', ev => {
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); if (SR.list.length) { SR.i = (SR.i + (ev.key === 'ArrowDown' ? 1 : SR.list.length - 1)) % SR.list.length; searchMark(); } }
    else if (ev.key === 'Enter') { ev.preventDefault(); searchGo(SR.i); }
    else if (ev.key === 'Escape') { ev.preventDefault(); closeSearch(); }   // a search box would only clear itself
  });
  $('#searchResults').addEventListener('click', ev => { const b = ev.target.closest('.sr-opt'); if (b) searchGo(+b.dataset.i); });
  // the mouse moves the selection too, so there is only ever one highlighted result
  $('#searchResults').addEventListener('pointermove', ev => { const b = ev.target.closest('.sr-opt'); if (b && +b.dataset.i !== SR.i) { SR.i = +b.dataset.i; $$('#searchResults .sr-opt').forEach(x => x.setAttribute('aria-selected', String(x === b))); } });
  $('#hsearch').addEventListener('keydown', ev => { if (ev.key === 'Tab') { ev.preventDefault(); $('#searchInput').focus(); } });   // focus stays in the search
  $('#searchBtn').addEventListener('click', openSearch);
  document.addEventListener('keydown', ev => {
    const typing = ev.target.closest && ev.target.closest('input,textarea,select,[contenteditable="true"]');
    if (((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') || (ev.key === '/' && !typing && !document.querySelector('dialog[open]'))) { ev.preventDefault(); openSearch(); }
  });

  document.addEventListener('input', ev => {
    if (ev.target.id !== 'helpSearch') return;
    const words = fold(ev.target.value).split(/\s+/).filter(Boolean);
    let n = 0;
    Object.keys(HELP).forEach(k => {
      const ok = words.every(w => fold(HELP[k][0] + ' ' + HELP[k][1]).includes(w));
      if (ok) n++;
      $$(`#aboutCard .help-dl [data-k="${CSS.escape(k)}"]`).forEach(x => { x.hidden = !ok; });
    });
    $('#helpNone').hidden = n > 0;
  });

