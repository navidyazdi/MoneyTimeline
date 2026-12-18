  import { $, $$, DATE_RE, E, NOW_DAY, NOW_I, actionFor, addDays, html, mIdx, mKey, okMonth, onAction, raw, todayIso, uid } from './core.js';
  import { APP, KINDS } from './info.js';
  import { liveFormat, normSettings, noteOf, pa, parseAmount, settings, state } from './state.js';
  import { CHECKIN_LATER_KEY, FS, HOST, MV, VAULT, applyPayload, askConnectFile, clearDraft, embeddedIn, logIndex, newScenario, pageCopy, persistLocal, planName, planOf, planPayload, recordChange, redoLast, removeItem, replaceAll, restoreTo, sealed, startRecording, stayIn, switchPlan, undoAtId, undoLast, updatePlan, upsertItem } from './storage.js';
  import { render, renderCharts, renderEvents, renderMonthCard } from './overview.js';
  import { hideTip, renderFlowChart } from './charts.js';
  import { LEDGER_GROUPS, ledgerRows, renderLedger } from './months.js';
  import { catNameOk, readSettingsNow, readSettingsSoon, renameCategoryEverywhere, renderCategories, renderChanges, renderEditor, renderScenarios, scenarioColorTip, setCategories, setShowPast, whenText } from './editor.js';
  import { acctValue, multiAccounts } from './accounts.js';
  import { openEdit } from './focus.js';
  import { comboAction, setCbx } from './combobox.js';
  import { closeSearch, flash } from './search.js';
  import { FS_TIP_KEY, fullscreenTip, goFullscreen, startTour } from './tour.js';
  import { catDetail, openCheckin, peopleAction, renderHeatmap, renderPeople, slideIn } from './widgets.js';
  import { allCategories, applyRules, csvRowsToTxns, guessMapping, matchCategory, parseCsv, renderActuals, renderCsvMap } from './bank.js';
  import { applyRuleTags, openTxn } from './txns.js';
  import { clampChangelog, renderAbout, selfCheck } from './about.js';
  import { renderAgendaCard } from './agenda.js';
  import { NL_TEMPLATES, closeDialog, dlg, editing, openCopy, openDialog, readForm, updateWhen } from './dialog.js';
  import { askDeletePurchase, backupReceipts, receiptsSaved, restoreReceipts } from './purchases.js';
  import { demoDlg, loadDemo, openDemoWizard } from './demos.js';
  import { NOTE, openNotes, renderNoteCount, renderUserBanners, saveBanners } from './notes.js';
  import { renderDashboards } from './dashboards.js';
  import { renderCashflow } from './cashflow.js';
  import { renderBills } from './bills.js';
  import { DASH_DEFAULT, FEATURE_IDEAS, PREF_DEFAULTS, applyDashboard, applyPrefs, dashCancel, dashCollapse, dashLayout, dashMove, exportPrefs, openDashDialog, prefs, saveDash, savePrefs } from './prefs.js';
  import { aiAction, isLocked, lockAction, lockNow, openSealedFile, setLockMinutes } from './vault-ui.js';
  import { renderBackupCard } from './cloud-ui.js';
  import { renderDriveCard } from './gdrive-ui.js';
  import { PAGE_TITLES } from './shell.js';
  /* ---------- actions ---------- */
  export function selectMonth(i, keepFocus) {
    state.sel = i;
    render();
    if (keepFocus) { const h = $(`#flowChart .hit[data-i="${i}"]`); if (h) h.focus(); }
  }
  export function setTab(t) {
    state.tab = t;
    applyTab();
    navRecord(t);
    if (t === 'overview' && state.c && !$('#overviewBody').hidden) renderCharts(state.c);
    if (t === 'settings') { renderBackupCard(); renderDriveCard(); }
    if (t === 'dashboards') renderDashboards();
    if (t === 'flow') renderCashflow();
    if (t === 'bills') renderBills();
    if (t === 'about') requestAnimationFrame(clampChangelog);
    hideTip();
  }
  export function applyTab() {
    ['overview', 'months', 'flow', 'bills', 'dashboards', 'plan', 'agenda', 'actuals', 'people', 'settings', 'about'].forEach(t => {
      $('#view-' + t).hidden = t !== state.tab;
      const tb = $('#tab-' + t); if (tb) tb.setAttribute('aria-selected', String(t === state.tab));
    });
    // Settings and About sit at the bottom of the sidebar; on a phone Bank, People and those live under More
    $('#settingsBtn').setAttribute('aria-current', String(state.tab === 'settings'));
    $('#aboutBtn').setAttribute('aria-current', String(state.tab === 'about'));
    $('#tabMore').classList.toggle('on', ['flow', 'bills', 'dashboards', 'actuals', 'people', 'settings', 'about'].includes(state.tab));
    $('#pageTitle').textContent = PAGE_TITLES[state.tab] || 'Overview';
    $('#banners').classList.toggle('on-ov', state.tab === 'overview');   // the welcome shows on Overview only
    document.title = (state.tab === 'overview' ? '' : MTI18n.t(PAGE_TITLES[state.tab] || '') + ' · ') + 'Money Timeline';
    renderUserBanners();
  }
  // Back and Forward between pages: the buttons at the top, the browser’s buttons and a phone’s back gesture.
  // Every page you open is a step in the browser history; going back or forward doesn't add one.
  const NAV = { list: [], i: -1 };
  export function navRecord(t) {
    if (NAV.list[NAV.i] === t) return;
    NAV.list = NAV.list.slice(0, NAV.i + 1).concat(t);
    NAV.i = NAV.list.length - 1;
    try { history[NAV.i ? 'pushState' : 'replaceState']({ mtNav: NAV.i, mtTab: t }, '', '#' + t); } catch (e) { /* ignore */ }
    navButtons();
  }
  function navButtons() {
    $('#navBack').disabled = NAV.i <= 0;
    $('#navFwd').disabled = NAV.i >= NAV.list.length - 1;
  }
  function navGo(step) {
    const j = NAV.i + step;
    if (j < 0 || j >= NAV.list.length) return;
    try { if (history.state && history.state.mtNav === NAV.i) { history.go(step); return; } } catch (e) { /* no history here: go ourselves */ }
    navTo(j);
  }
  function navTo(j) {
    NAV.i = j;
    state.tab = NAV.list[j];
    navButtons();
    setTab(state.tab);   // the same page as the step: nothing is added
  }
  window.addEventListener('popstate', ev => {
    const st = ev.state;
    if (st && typeof st.mtNav === 'number' && NAV.list[st.mtNav] === st.mtTab) navTo(st.mtNav);
  });
  export function readHash() {
    const h = (location.hash || '').replace('#', '');
    if (['overview', 'months', 'flow', 'bills', 'dashboards', 'plan', 'agenda', 'actuals', 'people', 'settings', 'about'].includes(h)) state.tab = h;
  }
  let toastTimer = null;
  // the message shows first and its text a moment later, so screen readers announce it; a longer one stays longer
  // (found in a review, 2026-11-05)
  export function toast(msg) {
    const t = $('#toast');
    t.hidden = false;
    t.textContent = '';
    requestAnimationFrame(() => { t.textContent = msg; });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, Math.min(10000, 3800 + Math.max(0, String(msg).length - 60) * 50));
  }
  // Ask a question in a popup. `body` is HTML (escape what you put in). Resolves true for the main button.
  export const askDlg = $('#askDlg');
  let askDone = null;
  export function ask(o) {
    if (askDone) askDone(false);
    $('#askTitle').textContent = o.title;
    $('#askBody').innerHTML = o.body || '';
    const yes = $('#askYes'), no = $('#askNo');
    yes.textContent = o.ok || 'OK';
    yes.classList.toggle('danger', !!o.danger);
    yes.classList.toggle('primary', !o.danger);
    no.textContent = o.cancel || 'Cancel';
    no.hidden = o.cancel === false;
    if (typeof askDlg.showModal === 'function') askDlg.showModal(); else askDlg.setAttribute('open', '');
    (o.danger ? no : yes).focus();
    return new Promise(res => { askDone = v => { askDone = null; if (askDlg.open) askDlg.close(); res(v); }; });
  }
  $('#askYes').addEventListener('click', () => askDone && askDone(true));
  $('#askNo').addEventListener('click', () => askDone && askDone(false));
  // the close event comes a moment later: when the next question already opened, it isn't an answer to that one (bug found 2026-11-01)
  askDlg.addEventListener('close', () => { if (!askDlg.open && askDone) askDone(false); });
  // confirm a destructive action in a popup, then run it
  export function arm(btn, label, fn, o) {
    o = o || {};
    ask({ title: o.title || label + '?', body: o.body ? html`<p>${o.body}</p>` : '', ok: label, danger: true }).then(y => { if (y) fn(); });
  }
  // a downloaded file's name: what it is, the app version and when, day first, so every download has its own name
  // (money-timeline-v0.15.4-05-Nov-2026-1432.html); no characters a computer doesn't allow in a file name
  export function fileName(what, ext, now) {
    const d = now || new Date(), p = n => String(n).padStart(2, '0');
    const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()];
    return `${what}-v${APP.version}-${p(d.getDate())}-${mon}-${d.getFullYear()}-${p(d.getHours())}${p(d.getMinutes())}.${ext}`;
  }
  export function offerFile(filename, data, kindLabel) {
    // a host app can hand the file to the viewer its own way
    if (HOST && typeof HOST.download === 'function') {
      Promise.resolve(HOST.download(filename, data)).then(ok => { if (ok !== false) { toast('Saved ' + filename + '.'); if (kindLabel === 'backup') document.dispatchEvent(new CustomEvent('mt-backup-saved')); } }, () => showExportText(kindLabel, data));
      return;
    }
    try {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([data], { type: filename.endsWith('.csv') ? 'text/csv' : filename.endsWith('.html') ? 'text/html' : 'application/json' }));
      a.download = filename; document.body.appendChild(a); a.click(); a.remove();
      toast('Saved ' + filename + ' to your downloads.');
    } catch (e) {
      showExportText(kindLabel, data);
    }
  }
  function showExportText(label, data) {
    setTab('plan');
    $('#backupMsg').innerHTML = html`<div class="export-box"><p class="sub" style="margin:0">Downloads aren't available here. Copy the ${label} below and save it in a file.</p><textarea id="exportText" readonly></textarea><div><button class="btn small" data-action="copy-export">Copy</button> <button class="btn small ghost" data-action="close-export">Close</button></div></div>`;
    $('#exportText').value = data;
  }
  // a backup file: encrypted with your password when the plan is
  // extra: more to put in it, such as the receipts ({ files: [...] }, see purchases.js)
  async function backupJSON(extra) {
    const at = new Date().toISOString();
    return JSON.stringify(await sealed(Object.assign(planPayload(), extra || {}, { exportedAt: at, fileId: FS.fileId }), FS.savedAt || at), null, VAULT.on ? 0 : 2);
  }
  function ledgerCSV(c) {
    const q = s => { s = String(s); return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    // text that a spreadsheet would run as a formula (=, +, -, @) starts with ' instead (found in a review, 2026-11-05)
    const text = s => q(/^[=+\-@\t\r]/.test(String(s)) ? "'" + s : s);
    const lines = [['Item', 'Type'].concat(c.months.map(mKey)).map(q).join(',')];
    const f = v => (Math.round(v * 100) / 100).toFixed(2);
    for (const g of LEDGER_GROUPS) for (const r of ledgerRows(c, g)) lines.push([text(r.item.name), text(g.label + (noteOf(r) ? ' / ' + noteOf(r) : ''))].concat(r.values.map(f).map(q)).join(','));
    const add = (label, vals) => lines.push([label, 'Summary'].concat(vals.map(f)).map(q).join(','));
    add('Total in', c.totalIn); add('Total out', c.totalOut); add('Set aside', c.setAside); add('Left over (current account change)', c.leftover);
    add('Current account (end of month)', c.current); add('Savings (end of month)', c.savings); if (c.pots.length) add('Budget pots (end of month)', c.potTotal); add('Total balance (end of month)', c.total); add('Debt remaining', c.debt);
    return lines.join('\n');
  }
  function validImport(d) {
    if (!d || typeof d !== 'object' || !Array.isArray(d.items)) return null;
    const items = d.items.filter(x => x && typeof x === 'object' && KINDS[x.kind]).map(x => {
      const it = Object.assign({}, x);
      if (!it.id || !/^[A-Za-z0-9_\-.~:@+]{1,100}$/.test(it.id)) it.id = uid();
      return it;
    });
    return { settings: normSettings(d.settings), items, raw: d };
  }

  document.addEventListener('click', ev => {
    const btn = ev.target.closest('[data-action]');
    if (!btn) return;
    const a = btn.dataset.action;
    if (a === 'toggle') return; // handled on change
    const fn = actionFor(a);
    if (fn) fn(btn, ev);
  });

  onAction('tab', (btn) => { setTab(btn.dataset.tab); window.scrollTo({ top: 0 }); });
  onAction('verdict-go', (btn) => { state.selDay = null; selectMonth(+btn.dataset.i); });
  onAction('file-connect', () => { askConnectFile(); });
  onAction('kind', (btn) => { state.kindTab = btn.dataset.kind; renderEditor(state.c); });
  onAction('sort', (btn, ev) => {
    const k = state.kindTab, key = btn.dataset.key;
    const lv = (state.sort[k] || []).map(l => Object.assign({}, l));
    if (ev.shiftKey || ev.ctrlKey || ev.metaKey) {
      // add a level, flip it, then drop it
      const i = lv.findIndex(l => l.key === key);
      if (i < 0) lv.push({ key, dir: 'asc' }); else if (lv[i].dir === 'asc') lv[i].dir = 'desc'; else lv.splice(i, 1);
      if (lv.length) state.sort[k] = lv; else delete state.sort[k];
    } else if (lv.length === 1 && lv[0].key === key) {
      if (lv[0].dir === 'asc') state.sort[k] = [{ key, dir: 'desc' }]; else delete state.sort[k];
    } else state.sort[k] = [{ key, dir: 'asc' }];
    renderEditor(state.c);
  });
  onAction('sort-dir', (btn) => { const k = state.kindTab, lv = state.sort[k]; if (lv && lv[+btn.dataset.i]) { lv[+btn.dataset.i].dir = lv[+btn.dataset.i].dir === 'asc' ? 'desc' : 'asc'; renderEditor(state.c); } });
  onAction('sort-remove', (btn) => { const k = state.kindTab, lv = state.sort[k]; if (lv) { lv.splice(+btn.dataset.i, 1); if (!lv.length) delete state.sort[k]; renderEditor(state.c); } });
  onAction('sort-clear', () => { delete state.sort[state.kindTab]; renderEditor(state.c); });
  onAction('important', (btn) => { const it = state.items.find(x => x.id === btn.dataset.id); if (it) { const next = Object.assign({}, it); if (it.important) delete next.important; else next.important = true; upsertItem(next); } });
  onAction('add-event', () => { openDialog('event'); });
  onAction('task-done', (btn) => {
    const it = state.items.find(x => x.id === btn.dataset.id), at = btn.dataset.start;
    if (!it || !DATE_RE.test(at || '')) return;
    const next = Object.assign({}, it), done = new Set(Array.isArray(it.doneOn) ? it.doneOn : []);
    if (done.has(at)) done.delete(at); else done.add(at);
    if (done.size) next.doneOn = [...done].sort(); else delete next.doneOn;
    state.justDone = done.has(at) ? it.id + '|' + at : '';
    clearTimeout(state.justDoneT); state.justDoneT = setTimeout(() => { state.justDone = ''; }, 1500);
    upsertItem(next);
    toast(done.has(at) ? `Done: ${it.name || 'task'}. Nice work.` : `${it.name || 'Task'} is open again.`);
  });
  onAction('agenda-all', () => { state.showAllAgenda = !state.showAllAgenda; renderAgendaCard(state.c); });
  onAction('add', () => { if (KINDS[state.kindTab]) openDialog(state.kindTab); });
  onAction('cat-detail', (btn) => { catDetail(btn.dataset.cat); });
  onAction('heat-day', (btn) => { state.heatDay = btn.dataset.d; renderHeatmap(state.c); });
  onAction('heatmap-open', () => { const L = dashLayout(); if (L.hidden.includes('heatmap')) { L.hidden = L.hidden.filter(x => x !== 'heatmap'); saveDash(L); } setTab('overview'); setTimeout(() => flash($('#heatCard')), 80); });
  onAction('cbx-open', (btn) => { comboAction(btn); });
  onAction('fullscreen', () => { goFullscreen(); });
  onAction('fullscreen-later', () => { try { localStorage.setItem(FS_TIP_KEY, String(Date.now() + 30 * 864e5)); } catch (e) { /* ignore */ } fullscreenTip(); });
  onAction('txn-edit', (btn, ev) => { if (!ev.target.closest('details')) openTxn(btn.dataset.id); });   // "More" only unfolds the details
  onAction('undo', () => { undoLast(); });
  onAction('ai', (btn) => { aiAction(btn.dataset.ai); });
  onAction('people-add-contact', (btn) => { peopleAction('add-contact', btn); });
  onAction('people-add-entry', (btn) => { peopleAction('add-entry', btn); });
  onAction('people-del-entry', (btn) => { peopleAction('del-entry', btn); });
  onAction('people-del-contact', (btn) => { peopleAction('del-contact', btn); });
  onAction('people-filter', (btn) => { state.peopleFilter = btn.dataset.id === state.peopleFilter ? '' : btn.dataset.id; renderPeople(); });
  onAction('lock-now', () => { lockNow(); });
  onAction('lock-min', (btn) => { setLockMinutes(btn.dataset.m); });
  onAction('lock-set', () => { lockAction('set'); });
  onAction('lock-change', () => { lockAction('change'); });
  onAction('lock-remove', () => { lockAction('remove'); });
  onAction('redo', () => { redoLast(); });
  onAction('undo-at', (btn) => { undoAtId(btn.dataset.ev); });
  onAction('txns-all', () => { state.showAllTxns = !state.showAllTxns; renderActuals(state.c); });
  onAction('tour', (btn) => { startTour(btn.dataset.tourId); });
  onAction('tour-later', () => { prefs.tourOffered = true; savePrefs(); render(); toast('You can take the tour any time under About.'); });
  onAction('search-close', () => { closeSearch(); });
  onAction('cl-more', (btn) => { const dd = btn.closest('dd'); dd.classList.toggle('open'); btn.textContent = dd.classList.contains('open') ? 'Show less' : 'Show more'; });
  onAction('changelog-all', () => { state.showAllChangelog = !state.showAllChangelog; renderAbout(); });
  onAction('prefs-export', () => { exportPrefs(); });
  onAction('w-collapse', (btn) => { dashCollapse(btn.dataset.w); });
  onAction('w-move', (btn) => { dashMove(btn.dataset.w, +btn.dataset.d); });
  onAction('dash-cancel', () => { dashCancel(); });
  onAction('plan-pick', (btn) => { if (btn.dataset.plan !== state.active) { switchPlan(btn.dataset.plan); scenarioColorTip(btn.dataset.plan); } });
  onAction('dash-open', () => { openDashDialog(); });
  onAction('dash-reset', () => { saveDash(Object.assign({}, DASH_DEFAULT, { hidden: [], collapsed: [] })); });
  onAction('prefs-import', () => { $('#prefsFile').click(); });
  onAction('prefs-reset', (btn) => { arm(btn, 'Use the standard settings', () => { Object.assign(prefs, PREF_DEFAULTS); savePrefs(); applyPrefs(); applyDashboard(); render(); toast('Back to the standard settings.'); }, { title: 'Go back to the standard settings?', body: 'This will reset your name, date format, reminders, features and AI settings in this browser. Your plan, colors and password stay.' }); });
  onAction('changes-open', () => { setTab('plan'); { const card = $('#changesCard'); if (card) card.scrollIntoView({ behavior: 'smooth', block: 'start' }); } });
  onAction('changes-all', () => { state.showAllChanges = !state.showAllChanges; renderChanges(); });
  onAction('restore-to', (btn) => {
    recordChange();
    const i = logIndex(btn.dataset.ev), ev = state.log[i], later = state.log.length - 1 - i;
    if (!ev) { toast('That change is no longer in the history.'); return; }
    ask({
      title: 'Go back to this point?',
      body: html`<p>Your plan goes back to how it was right after: <b>${ev.text}</b> (${whenText(ev.at)}).</p><p>This will undo the ${later} ${later === 1 ? 'change' : 'changes'} after it. Going back is saved as a change too, so you can undo it again.</p>`,
      ok: 'Restore', danger: true,
    }).then(y => { if (y) { restoreTo(ev, `Went back to: ${ev.text}`); toast('Your plan is back to how it was then.'); } });
  });
  onAction('feature-request', () => {
    // pick what you'd like (or type it), then an email to the author is prepared; nothing is sent by itself
    ask({
      title: 'Request a feature',
      body: html`<p>What would make ${APP.name} more useful for you? Tick what you’d like, or describe it in your own words.</p>
        <div class="fr-list">${FEATURE_IDEAS.map((f, k) => html`<label class="check"><input type="checkbox" class="fr-opt" value="${k}"> ${f}</label>`)}</div>
        <label class="field fr-text" for="frText"><span>Something else, or more about it</span><textarea id="frText" rows="3" maxlength="1000" placeholder="For example: a widget that shows my holiday budget"></textarea></label>`,
      ok: 'Write the email', cancel: 'Cancel',
    }).then(y => {
      if (!y) return;
      const picked = $$('.fr-opt:checked', askDlg).map(x => FEATURE_IDEAS[+x.value]), text = ($('#frText') || {}).value || '';
      if (!picked.length && !text.trim()) { toast('Tick a feature or write what you’d like.'); return; }
      const body = (picked.length ? 'I would like:\n' + picked.map(p => '- ' + p).join('\n') + '\n\n' : '') + (text.trim() ? text.trim() + '\n\n' : '') + `---\nVersion: ${APP.name} ${APP.version}\n`;
      const href = `mailto:${APP.email}?subject=${encodeURIComponent(`Feature request: ${APP.name}`)}&body=${encodeURIComponent(body)}`;
      askDlg.dataset.mailto = href;   // the last prepared email, so it can be checked
      window.location.href = href;
    });
  });
  onAction('report-bug', () => {
    // an email to the author with the version filled in; the plan itself is never attached
    const subject = `Bug report: ${APP.name} ${APP.version}`;
    const body = `What did you do?\n\n\nWhat did you expect?\n\n\nWhat happened instead?\n\n\n---\nVersion: ${APP.name} ${APP.version}\nBrowser: ${navigator.userAgent}\nRunning in: ${HOST ? HOST.name : 'the page file'}\n`;
    const href = `mailto:${APP.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    ask({
      title: 'Report a bug',
      body: html`<p>Your email app opens with a message to ${APP.author} (<a id="bugMail" href="${href}">${APP.email}</a>), with the app version already filled in. Describe what you did, what you expected and what happened.</p><p>Your plan is not attached. A screenshot helps; add a backup only if you’re happy to share your numbers.</p>`,
      ok: 'Write the email', cancel: 'Cancel',
    }).then(y => { if (y) window.location.href = href; });
  });
  onAction('soon', (btn) => {
    $('#soonBody').textContent = `Connecting ${btn.dataset.what} isn’t available yet; it’s planned for a later version. For now you can import a CSV export from your online banking below.`;
    const d = $('#soonDlg');
    if (typeof d.showModal === 'function') d.showModal(); else d.setAttribute('open', '');
  });
  onAction('nl-menu', (btn) => { const m = $('#nlMenu'); m.hidden = !m.hidden; btn.setAttribute('aria-expanded', String(!m.hidden)); });
  onAction('nl-add', (btn) => { $('#nlMenu').hidden = true; $('#nlBtn').setAttribute('aria-expanded', 'false'); openDialog('expense', Object.assign({}, NL_TEMPLATES[btn.dataset.t])); });
  onAction('edit', (btn) => { openEdit(btn.dataset.id); });
  onAction('copy', (btn) => { openCopy(btn.dataset.id); });
  onAction('del', (btn) => { const id = btn.dataset.id; const it = state.items.find(x => x.id === id); if (it && E.isPurchase(it) && (it.purchase.files || []).length) { askDeletePurchase(it); return; } arm(btn, 'Delete', () => removeItem(id), { title: `Delete \u201c${(it && it.name) || 'this item'}\u201d?`, body: 'This will remove it from your plan. You can undo it later under Change history. To leave it out only for now, switch it off with \u201cIn plan\u201d instead.' }); });
  onAction('month-prev', () => { if (state.sel > 0) selectMonth(state.sel - 1); });
  onAction('month-next', () => { if (state.c && state.sel < state.c.H - 1) selectMonth(state.sel + 1); });
  onAction('sel-month', (btn) => { selectMonth(+btn.dataset.i); });
  onAction('grp', (btn) => { const k = btn.dataset.grp; state.ledgerOpen[k] = !state.ledgerOpen[k]; renderLedger(state.c); });
  onAction('events-all', () => { state.showAllEvents = !state.showAllEvents; renderEvents(state.c); });
  onAction('checkin', () => { openCheckin(); });
  onAction('checkin-later', () => { try { localStorage.setItem(CHECKIN_LATER_KEY, addDays(todayIso(), 7)); } catch (e) { /* storage unavailable */ } render(); });
  onAction('about', () => { setTab('about'); renderAbout(); window.scrollTo({ top: 0 }); });
  onAction('selfcheck', () => { renderAbout(selfCheck()); });
  onAction('download-page', () => { pageCopy().then(page => { if (page) offerFile(fileName('money-timeline', 'html'), page, 'page'); else toast('This browser can\u2019t make a copy of the page. Use Download backup instead.'); }); });
  onAction('draft-restore', () => { if (state.draftOffer) { state.nextLabel = 'Brought back unsaved changes'; applyPayload(state.draftOffer); state.draftOffer = null; render(); persistLocal(); toast('Your unsaved changes are back.'); } });
  onAction('draft-discard', () => { clearDraft(); state.draftOffer = null; render(); });
  onAction('plan-switch', (btn) => { switchPlan(btn.dataset.plan); scenarioColorTip(btn.dataset.plan); });
  onAction('cat-add', () => {
    const f = $('#catNew'), name = f.value.trim().slice(0, 60);
    if (!catNameOk(name)) { toast('Type a name for the new category.'); return; }
    if (allCategories().includes(name)) { toast(`“${name}” already exists.`); return; }
    const cs = settings().categories;
    setCategories({ added: cs.added.concat([name]), hidden: cs.hidden.filter(x => x !== name) });
    toast(`Added “${name}”.`);
  });
  onAction('cat-remove', (btn) => { const k = btn.dataset.cat, cs = settings().categories; const budgets = Object.assign({}, cs.budgets); delete budgets[k]; setCategories({ added: cs.added.filter(x => x !== k), budgets }); });
  onAction('cat-rename', (btn) => { state.catRenaming = btn.dataset.cat; renderCategories(state.c); const f = $('#catRename'); if (f) { f.focus(); f.select(); } });
  onAction('cat-rename-cancel', () => { state.catRenaming = null; renderCategories(state.c); });
  onAction('cat-rename-save', (btn) => {
    const from = btn.dataset.cat, to = ($('#catRename').value || '').trim().slice(0, 60);
    if (!catNameOk(to)) { toast('Use another name.'); return; }
    if (to === from) { state.catRenaming = null; renderCategories(state.c); return; }
    const exists = allCategories().includes(to) || settings().categories.hidden.includes(to);
    if (exists) arm(btn, 'Merge', () => { renameCategoryEverywhere(from, to); toast(`Merged “${from}” into “${to}”.`); }, { title: `Merge \u201c${from}\u201d into \u201c${to}\u201d?`, body: `This will move everything in \u201c${from}\u201d to \u201c${to}\u201d: items, scenarios, bank transactions and rules. \u201c${to}\u201d keeps its own budget.` });
    else { renameCategoryEverywhere(from, to); toast(`Renamed to “${to}” everywhere.`); }
  });
  onAction('scenario-new', () => { newScenario(); scenarioColorTip(state.active); toast('Scenario created. You\u2019re now editing it; your main plan is unchanged.'); });
  onAction('scenario-rename', (btn) => { state.renaming = btn.dataset.id; renderScenarios(); const f = $('#scName'); if (f) { f.focus(); f.select(); } });
  onAction('scenario-rename-save', (btn) => { const s = state.scenarios.find(x => x.id === btn.dataset.id), f = $('#scName'); if (s && f && f.value.trim()) { s.name = f.value.trim().slice(0, 60); persistLocal(); } state.renaming = null; render(); });
  onAction('scenario-delete', (btn) => { const id = btn.dataset.id; arm(btn, 'Delete', () => { if (state.active === id) switchPlan('main'); updatePlan({ scenarios: state.scenarios.filter(s => s.id !== id) }); if (state.compareWith === id) state.compareWith = ''; render(); persistLocal(); }, { title: `Delete the scenario \u201c${planName(id)}\u201d?`, body: 'This will delete the scenario. Your main plan and other scenarios stay as they are, and you can undo it under Change history.' }); });
  onAction('csv-pick', () => { $('#csvFile').click(); });
  // the welcome's second way to start: the Bank page, and the file picker straight away (same click, so the browser allows it)
  onAction('start-bank', () => { setTab('actuals'); $('#csvFile').click(); });
  onAction('csv-cancel', () => { state.csv = null; renderCsvMap(); });
  onAction('csv-import', () => {
    if (state.csv) {
      const fresh = csvRowsToTxns(state.csv.rows, state.csv.map), have = new Set(state.txns.map(x => x.id));
      // the account the file comes from, when you have several (0.33)
      if (multiAccounts()) { const mine = state.csv.mine || acctValue('', 'current'); fresh.forEach(t => { t.acct = mine; }); }
      const add = fresh.filter(x => !have.has(x.id));
      // new ones wait in To review (0.38); a rule can add a tag too
      add.forEach(t => { applyRules(t); applyRuleTags(t); t.reviewed = false; });
      updatePlan({ txns: state.txns.concat(add) }); state.csv = null;
      if (add.length) state.actMonth = add.map(x => x.date.slice(0, 7)).sort().pop();
      render(); persistLocal();
      toast(`Imported ${add.length} transactions` + (fresh.length - add.length ? `, skipped ${fresh.length - add.length} already imported` : '') + '.');
      // starting from a bank statement: the next step is right there
      const box = $('#recurBox');
      if (box && !box.hidden && box.querySelector('.start-guide')) requestAnimationFrame(() => box.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
    }
  });
  onAction('rule-add', () => {
    const w = $('#ruleWord').value.trim(), cat = matchCategory($('#ruleCat').value), dir = $('#ruleDir').value;
    const amt = id => { const s = $(id).value.trim(); if (!s) return undefined; const n = parseAmount(s); return Number.isFinite(n) ? Math.abs(Math.round(n * 100) / 100) : NaN; };
    const min = amt('#ruleMin'), max = amt('#ruleMax');
    if (!cat) { toast('Pick a category from the list.'); return; }
    if (Number.isNaN(min) || Number.isNaN(max)) { toast('Use numbers for the amounts, or leave them empty.'); return; }
    if (!w && min === undefined && max === undefined && !dir) { toast('Fill in at least one condition: a word, money in or out, or an amount.'); return; }
    if (min !== undefined && max !== undefined && min > max) { toast('The first amount should be the smaller one.'); return; }
    const r = { word: w.slice(0, 60), field: $('#ruleField').value || 'any', cat };
    if (dir) r.dir = dir;
    if (min !== undefined) r.min = min;
    if (max !== undefined) r.max = max;
    const tag = E.normTag($('#ruleTag').value);
    if (tag) r.tag = tag;
    updatePlan({ rules: state.rules.concat([r]) }); state.txns.forEach(applyRules);
    if (tag) state.txns.forEach(t => applyRuleTags(t, [r]));   // the tag goes on what the rule matches now
    // the form starts empty again (a redraw keeps what is typed in it)
    ['#ruleWord', '#ruleMin', '#ruleMax', '#ruleTag'].forEach(s => { $(s).value = ''; }); $('#ruleDir').value = ''; $('#ruleField').value = 'any'; setCbx($('#ruleCat'), '');
    render(); persistLocal();
    toast(`Rule added: ${E.describeRule(r)}`);
  });
  onAction('rule-del', (btn) => { updatePlan({ rules: state.rules.filter((_, i) => i !== +btn.dataset.i) }); state.txns.forEach(applyRules); render(); persistLocal(); });
  onAction('txns-clear', (btn) => { arm(btn, 'Remove them', () => { updatePlan({ txns: [] }); render(); persistLocal(); }, { title: 'Remove all imported bank transactions?', body: 'This will remove the imported transactions. Your plan and your rules stay, and you can import the CSV again at any time.' }); });
  onAction('clear-examples', (btn) => { arm(btn, 'Clear examples', clearExamples, { title: 'Clear the example numbers?', body: 'This will remove the example items, scenarios, bank transactions and rules, and the demo’s steps in your change history. Anything you added yourself stays.' }); });
  onAction('remove-demo', () => { askRemoveDemo(); });
  onAction('notes-open', () => { openNotes(); });
  onAction('banner-add', () => {
    updatePlan({ banners: state.banners.concat([{ id: 'b' + uid(), text: 'Your message here', tone: 'info', pages: [], on: true }]) });
    saveBanners(true);
    const inp = $('#bannerList .bn-row:last-child input[type="text"]'); if (inp) { inp.focus(); inp.select(); }
  });
  onAction('banner-del', (btn) => { updatePlan({ banners: state.banners.filter(b => b.id !== btn.dataset.id) }); saveBanners(true); });
  onAction('banner-edit', (btn) => { setTab('settings'); setTimeout(() => { const r = $(`#bannerList [data-bn="${CSS.escape(btn.dataset.id)}"]`); flash(r || $('#bannerCard')); }, 60); });
  onAction('nav-back', () => { navGo(-1); });
  onAction('nav-fwd', () => { navGo(1); });
  onAction('explain-help', () => { ask({ title: 'Where does a number come from?', body: raw('<p>Double-click a number (on a touch screen: tap it twice) to open its breakdown: every step behind it, from the balance it starts with to each payment, with the amount of each step and the balance after it.</p><p>Each breakdown has its own name, like “End-of-month total balance breakdown” or “Money out breakdown”. Money with no date at all is listed at the bottom: it isn’t counted in any month until you give it a date.</p><p>The numbers you can explain get a dotted line when the mouse is over them. In the window, click a step to see its own breakdown; Back and Forward move between the ones you opened.</p>'), cancel: false }); });
  onAction('load-demo', () => { if (demoDlg.open) demoDlg.close(); loadDemo(window.MTDemo.plan(new Date()), 'the demo family'); });
  onAction('demo-wizard', () => { openDemoWizard(); });
  onAction('export-json', () => { backupReceipts().then(extra => backupJSON(extra)).then(t => offerFile(fileName('money-timeline-backup', 'json'), t, 'backup')); });
  onAction('export-csv', () => { if (state.c) offerFile(fileName('money-timeline-month-by-month', 'csv'), ledgerCSV(state.c), 'spreadsheet data'); });
  onAction('import-json', () => { $('#importFile').click(); });
  onAction('reset-all', (btn) => {
    arm(btn, 'Delete everything', () => {
    // everything the popup promises: the main plan, scenarios, bank transactions and rules, and People (bug found 2026-10-21)
    if (state.active !== 'main') switchPlan('main');
    const keep = settings();
    state.nextLabel = 'Deleted the whole plan';
    updatePlan({ scenarios: [], mainStash: null }); state.compareWith = '';
    updatePlan({ txns: [], rules: [], people: { contacts: [], entries: [] } });
    replaceAll(normSettings({ currency: keep.currency, locale: keep.locale }), []);
    toast('Plan cleared.');
  }, { title: 'Delete your whole plan?', body: 'This will remove all items, scenarios, check-ins, bank transactions and rules, and People. Your quick notes, banners and dashboards stay. You can undo it under Change history, or download a backup first to be safe.' });
  });
  onAction('copy-export', () => { const t = $('#exportText'); const done = () => toast('Copied.'); try { navigator.clipboard.writeText(t.value).then(done, () => { t.select(); }); } catch (e) { t.select(); } });
  onAction('close-export', () => { $('#backupMsg').innerHTML = ''; });
  document.addEventListener('change', ev => {
    const t = ev.target;
    if (t.matches('[data-action="toggle"]')) {
      const it = state.items.find(x => x.id === t.dataset.id);
      if (it) upsertItem(Object.assign({}, it, { active: t.checked }));
    }
    if (t.id === 'ledgerItems') { LEDGER_GROUPS.forEach(g => { state.ledgerOpen[g.key] = t.checked; }); renderLedger(state.c); }
    if (t.id === 'sortAdd' && t.value) { const k = state.kindTab; (state.sort[k] = state.sort[k] || []).push({ key: t.value, dir: 'asc' }); renderEditor(state.c); }
    if (t.id && t.id.startsWith('s-')) readSettingsNow();
    if (t.name === 'onceView') { state.onceView = t.value; renderEditor(state.c); }
    if (t.name === 'txView') { state.txView = t.value; renderActuals(state.c); }
    if (t.name === 'txPane') { state.txPane = t.value; renderActuals(state.c); }
    if (t.id === 'txTag') { state.txTag = t.value; renderActuals(state.c); }
    if (t.name === 'mcView') { state.mcView = t.value; renderMonthCard(state.c); slideIn($('#monthCard .mc-days') || $('#monthCard .mc-lists'), t.value === 'day' ? 1 : -1); }
    if (t.name === 'heatMode') { state.heatMode = t.value; state.heatDay = ''; renderHeatmap(state.c); }
    if (t.id === 'oncePast') { setShowPast(t.checked); renderEditor(state.c); }
    if (t.id === 'onceGroup') { state.onceGroup = t.value; renderEditor(state.c); }
    if (t.dataset && t.dataset.sccolor) { const s = state.scenarios.find(x => x.id === t.dataset.sccolor); if (s) { s.color = t.value; render(); persistLocal(); } }
    if (t.dataset && t.dataset.catbudget != null) { const budgets = Object.assign({}, settings().categories.budgets), v = pa(t.value); if (v > 0) budgets[t.dataset.catbudget] = Math.round(v * 100) / 100; else delete budgets[t.dataset.catbudget]; setCategories({ budgets }); }
    if (t.dataset && t.dataset.cathide != null) { const k = t.dataset.cathide, h = settings().categories.hidden.filter(x => x !== k); setCategories({ hidden: t.checked ? h : h.concat([k]) }); }
    if (t.id === 'cmpSel') { state.compareWith = t.value; render(); }
    if (t.name === 'flowSpan') { state.flowSpan = t.value === 'all' ? 'all' : 12; if (state.c) renderFlowChart(state.c); }
    if (t.id === 'actMonth') { state.actMonth = t.value; renderActuals(state.c); }
    if (t.dataset && t.dataset.txn) {
      const x = state.txns.find(y => y.id === t.dataset.txn), cat = matchCategory(t.value);
      if (x && cat === null) { toast(`“${t.value}” isn’t a category. Pick one from the list, or add it under Income & costs → Categories.`); t.value = x.cat || ''; }
      else if (x) { x.cat = cat; x.manual = !!cat; renderActuals(state.c); persistLocal(); }
    }
    // picking a bank by hand sets its columns (and adds the column names for banks whose files have none)
    if (t.id === 'csvBank' && state.csv) {
      const bank = E.BANKS.find(b => b.id === t.value) || null, rows0 = state.csv.raw;
      const rows = bank && bank.header && !(bank.test && bank.test(rows0[0].map(h => String(h).toLowerCase()))) ? [bank.header].concat(rows0) : rows0;
      state.csv.rows = rows; state.csv.map = guessMapping(rows, bank); renderCsvMap();
    }
    if (t.dataset && t.dataset.csv && state.csv) { const m = state.csv.map; m.date = +$('#csvDate').value; m.amount = +$('#csvAmount').value; m.name = +$('#csvName').value; m.desc = +$('#csvDesc').value; m.account = +$('#csvAccount').value; m.type = +$('#csvType').value; m.sign = +$('#csvSign').value; m.fmt = $('#csvFmt').value; renderCsvMap(); }
  });
  $('#csvFile').addEventListener('change', async ev => {
    const f = ev.target.files && ev.target.files[0];
    ev.target.value = '';
    if (!f) return;
    const rows = parseCsv(await f.text());
    if (rows.length < 2) { toast('That file doesn\u2019t look like a bank export (no rows found).'); return; }
    const prep = E.prepareBankRows(rows);
    state.csv = { name: f.name, raw: rows, rows: prep.rows, map: guessMapping(prep.rows, prep.bank) };
    renderCsvMap();
  });
  document.addEventListener('input', ev => {
    const t = ev.target;
    if (t.dataset && t.dataset.fmt === 'money') liveFormat(t);
    if (t.id && t.id.startsWith('s-') && t.dataset.fmt) readSettingsSoon();
    if (dlg.contains(t)) updateWhen();
  });
  dlg.addEventListener('change', updateWhen);
  $('#dlgCancel').addEventListener('click', closeDialog);
  $('#dlgForm').addEventListener('submit', ev => {
    ev.preventDefault();
    if (!editing) return;
    const { out, errs } = readForm(editing.kind);
    // each message translated on its own: joined, no language could find them (found 2026-11-10)
    if (errs.length) { const e = $('#dlgError'); e.textContent = errs.map(s => MTI18n.t(s)).join(' '); e.hidden = false; return; }
    const item = Object.assign({ id: editing.id || uid(), kind: editing.kind, active: editing.active !== false }, out, { updatedAt: Date.now() });
    if (editing.example) item.example = true;
    const kind = editing.kind;
    const fromNote = !editing.id && NOTE.forItem;
    closeDialog();
    if (fromNote) { updatePlan({ notes: state.notes.filter(n => n.id !== fromNote.id) }); renderNoteCount(); }
    // the list it is in shows next (a purchase saved from anywhere but the One-time list: Purchases); set before the
    // redraw, so Income & costs already shows it (it used to change only on the next redraw)
    if (kind !== 'event') state.kindTab = item.purchase && state.kindTab !== 'once' ? 'purchases' : kind;
    upsertItem(item);
    receiptsSaved();
    toast(`Saved “${item.name}”.`);
  });
  $('#importFile').addEventListener('change', async ev => {
    const f = ev.target.files && ev.target.files[0];
    ev.target.value = '';
    if (!f) return;
    let parsed = null;
    try {
      const txt = await f.text();
      let d = null;
      try { d = JSON.parse(txt); } catch (e) { const em = embeddedIn(txt); d = em ? em.data : null; }   // an older Money Timeline page (.html)
      parsed = d;
    } catch (e) { parsed = null; }
    restoreData(parsed, `“${f.name}”`);
  });
  // a backup from a file or the cloud: opened with its password when encrypted, then it replaces your plan once you say so
  export async function restoreData(d, name) {
    if (MV && MV.isEnvelope(d)) { d = await openSealedFile(d, name.replace(/^“|”$/g, '')); if (!d) return; }
    const parsed = validImport(d);
    if (!parsed) { ask({ title: 'No plan found', body: raw('<p>Choose a backup (.json) or an older Money Timeline page (.html) that has your data in it.</p>'), cancel: false }); return; }
    state.pendingImport = parsed;
    // a backup with demo data in it: offer to leave it out (the backup's change history isn't restored, so it doesn't count)
    const full = Object.assign({}, parsed.raw, { settings: parsed.settings, items: parsed.items });
    delete full.log;
    const demo = demoIn(full);
    const demoBox = demo.removed.total ? html`<label class="field check" for="restoreNoDemo"><input type="checkbox" id="restoreNoDemo" checked><span>Leave out the demo data<span class="check-hint">This backup also holds ${demoSummary(demo.removed)} from the demo.</span></span></label>` : '';
    const y = await ask({ title: `Restore ${parsed.items.length} items from ${name}?`, body: html`<p>This will replace your current plan with the one in this backup. You can undo it under Change history, or download a backup first to be safe.</p>${demoBox}`, ok: 'Replace my plan', danger: true });
    const p = state.pendingImport; state.pendingImport = null;
    if (!y || !p) return;
    const noDemo = !!demoBox && !!($('#restoreNoDemo') || {}).checked;
    state.nextLabel = noDemo ? 'Restored a backup, without the demo data' : 'Restored a backup';
    applyPayload(noDemo ? demo.plan : Object.assign({}, p.raw, { settings: p.settings, items: p.items }));
    render(); persistLocal(); toast(noDemo ? 'Plan restored, without the demo data.' : 'Plan restored.');
    restoreReceipts(p.raw.files);   // a backup with receipts in it
  }

  // the demo's bank rules have no id: they are recognized by comparing with the demo plan itself
  const demoRules = () => { try { return window.MTDemo ? window.MTDemo.plan(new Date()).actuals.rules : []; } catch (e) { return []; } };
  const demoIn = p => E.stripDemo(p, demoRules());
  // Takes every trace of the demo out of your plan, so it is in no backup, file or cloud copy any more. Your own data
  // stays. Not recorded as a step in the change history: that step would hold a copy of all the demo data again.
  function removeDemo() {
    const was = state.active;
    const r = demoIn(Object.assign(planPayload(), { log: state.log }));
    if (!r.removed.total) return r.removed;
    applyPayload(r.plan);
    state.log = r.plan.log || [];
    stayIn(was);
    if (state.compareWith && !planOf(state.compareWith)) state.compareWith = '';
    state.sel = null; state.selDay = null;
    startRecording();
    render();
    persistLocal();
    return r.removed;
  }
  function demoSummary(n) {
    const part = (k, one, many) => n[k] ? `${n[k]} ${n[k] === 1 ? one : many}` : '';
    const steps = (n.history || 0) + (n.historyParts ? 1 : 0) ? `${n.history ? n.history + ' whole ' + (n.history === 1 ? 'step' : 'steps') : ''}${n.history && n.historyParts ? ' and ' : ''}${n.historyParts ? 'demo parts of ' + (n.historyParts === 1 ? 'one other change' : n.historyParts + ' other changes') : ''} in your change history` : '';
    return [part('items', 'item', 'items'), part('scenarios', 'scenario', 'scenarios'), part('txns', 'bank transaction', 'bank transactions'), part('rules', 'bank rule', 'bank rules'), part('people', 'People entry', 'People entries'), steps].filter(Boolean).join(', ');
  }
  function askRemoveDemo() {
    const n = demoIn(Object.assign(planPayload(), { log: state.log })).removed;
    if (!n.total) { ask({ title: 'No demo data', body: raw('<p>Your plan has nothing from the demo in it, so your backups don’t either.</p>'), cancel: false }); return; }
    ask({
      title: 'Remove the demo data?',
      body: html`<p>Found in your plan: <b>${demoSummary(n)}</b>.</p><p>All of it goes, also from the change history, so it isn’t in your backups, your file or your cloud copies any more. Everything you added yourself stays as it is. This can’t be undone, so download a backup first if you want to keep a copy.</p>`,
      ok: 'Remove demo data', danger: true,
    }).then(y => { if (!y) return; removeDemo(); toast('Demo data removed. Your next backup has none of it.'); });
  }
  function clearExamples() {
    // back to the main plan first, so it is the main plan's items that are kept (bug found 2026-10-21)
    if (state.active !== 'main' && settings().example) switchPlan('main');
    // everything the demo brought goes, also its bank rules and its copies in the change history (bug found 2026-11-03)
    removeDemo();   // items marked as examples go too, also when they didn't come from the demo
    state.compareWith = '';
    toast('Examples cleared. Start with your starting point.');
    setTab('plan');
  }

  // view bar
  $('#vbPick').addEventListener('change', ev => {
    const v = ev.target.value;
    if (!state.c) return;
    let mi, d = null;
    if (DATE_RE.test(v)) { mi = mIdx(v.slice(0, 7)); d = +v.slice(8, 10); } else if (okMonth(v)) mi = mIdx(v); else return;
    state.selDay = d;
    selectMonth(Math.max(0, Math.min(state.c.H - 1, mi - state.c.S)));
  });
  $('#vbPrev').addEventListener('click', () => { if (state.sel > 0) selectMonth(state.sel - 1); });
  $('#vbNext').addEventListener('click', () => { if (state.c && state.sel < state.c.H - 1) selectMonth(state.sel + 1); });
  $('#vbStart').addEventListener('click', () => { state.selDay = null; selectMonth(0); });
  $('#vbEnd').addEventListener('click', () => { if (state.c) { state.selDay = null; selectMonth(state.c.H - 1); } });
  $('#vbToday').addEventListener('click', () => { if (state.c) { state.selDay = NOW_DAY; selectMonth(NOW_I - state.c.S); } });
  // Ctrl+Z (Cmd+Z on a Mac) undoes the last change and Ctrl+Shift+Z (or Ctrl+Y) redoes it, unless you're typing in a field or a popup is open
  document.addEventListener('keydown', ev => {
    const k = String(ev.key).toLowerCase(), redo = (k === 'z' && ev.shiftKey) || (k === 'y' && !ev.shiftKey);
    if (!(ev.ctrlKey || ev.metaKey) || ev.altKey || !(k === 'z' || redo)) return;
    const t = ev.target, typing = t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
    if (typing || document.querySelector('dialog[open]') || state.mode === 'loading' || isLocked()) return;
    ev.preventDefault();
    if (redo) redoLast(); else undoLast();
  });
  // remember whether the bank rules are open while the tab redraws
  document.addEventListener('toggle', ev => { if (ev.target && ev.target.id === 'rulesBox') state.rulesOpen = ev.target.open; }, true);
  // Enter in the category fields does the same as their button
  document.addEventListener('keydown', ev => {
    if (ev.key !== 'Enter' || !ev.target || !ev.target.id) return;
    const b = ev.target.id === 'catNew' ? $('[data-action="cat-add"]') : ev.target.id === 'catRename' ? $('[data-action="cat-rename-save"]') : null;
    if (b) { ev.preventDefault(); b.click(); }
  });

