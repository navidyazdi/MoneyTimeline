  import { $, html, join } from './core.js';
  import { APP, CURRENCIES } from './info.js';
  import { state } from './state.js';
  import { FS, HOST, MV, VAULT, applyPayload, clearDraft, comparable, draftKey, planPayload, readDraft, restoreHandle, startRecording, updateSync } from './storage.js';
  import { sendPendingFiles } from './files.js';
  import { render } from './overview.js';
  import { fullscreenTip } from './tour.js';
  import { renderAbout } from './about.js';
  import { initPicks } from './picker.js';
  import { NL_TEMPLATES } from './dialog.js';
  import { applyTab, navRecord, readHash, toast } from './actions.js';
  import { applyDashboard, applyLang, applyPrefs, checkNotifications } from './prefs.js';
  import { aiBtn, embeddedVault, lockConf, lockNow, recoveryUsed, renderLockForm, vaultGate } from './vault-ui.js';
  import { renderBackupCard } from './cloud-ui.js';
  import { driveReady, renderDriveCard } from './gdrive-ui.js';
  /* ---------- boot ---------- */
  // the same page (file or address) gets the same id, every time it opens
  function pageFileId() {
    const where = String(location.origin === 'null' ? '' : location.origin) + decodeURIComponent(location.pathname || '/');
    let h = 5381;
    for (let i = 0; i < where.length; i++) h = ((h * 33) ^ where.charCodeAt(i)) >>> 0;
    return 'fp' + h.toString(36);
  }
  async function startLocal() {
    state.mode = 'local';
    let d = null;
    try { const el = document.getElementById('mt-data'); d = el ? JSON.parse(el.textContent) : null; } catch (e) { d = null; }
    if (HOST && typeof HOST.load === 'function') { try { const h = await HOST.load(); if (h && typeof h === 'object') d = h; } catch (e) { FS.err = 'loadfail'; toast('Couldn\u2019t load your plan from ' + (HOST.name || 'the app') + '. Saving is paused so nothing gets overwritten; reload the page to try again.'); } }   // bug found 2026-10-21: a failed load used to let the next save overwrite the real plan
    // an encrypted plan: the lock screen asks for the password (or the recovery code) before anything is shown
    if (MV && MV.isEnvelope(d)) {
      FS.fileId = typeof d.fileId === 'string' ? d.fileId : null;
      const r = await vaultGate(d);
      VAULT.on = true; VAULT.key = r.key; VAULT.slots = d.vault.slots;
      d = Object.assign(r.plan, { fileId: d.fileId, savedAt: d.savedAt });
      if (r.via === 'recovery') setTimeout(() => recoveryUsed(), 600);
      renderLockForm();
    }
    if (d && typeof d === 'object') {
      FS.fileId = typeof d.fileId === 'string' ? d.fileId : null;
      FS.knownAt = typeof d.savedAt === 'string' ? d.savedAt : '';
      FS.savedAt = FS.knownAt;
      applyPayload(d);
      state.log = Array.isArray(d.log) ? d.log.filter(e => e && Array.isArray(e.ch)) : [];
    }
    // a page with no plan in it yet (a fresh download): an id from where the page is, so the same file finds the changes
    // it kept in this browser after a reload (bug found 2026-11-05: a new random id each time lost them)
    if (!FS.fileId) FS.fileId = pageFileId();
    // changes encrypted in this browser while the file itself was still unencrypted: the password opens them
    let rawDraft = null;
    try { rawDraft = JSON.parse(localStorage.getItem(draftKey()) || 'null'); } catch (e) { rawDraft = null; }
    if (!VAULT.on && MV && MV.isEnvelope(rawDraft)) {
      const r = await vaultGate(rawDraft);
      VAULT.on = true; VAULT.key = r.key; VAULT.slots = rawDraft.vault.slots;
      renderLockForm();
    }
    const draft = await readDraft();
    if (draft && comparable(draft) !== comparable(planPayload())) state.draftOffer = draft; else if (draft) clearDraft();
    startRecording();   // changes are recorded from here on
    render();
    restoreHandle();
    sendPendingFiles();   // receipts that didn't reach the server last time
    driveReady();   // the phone app's Google Drive backup: one now when it is due
  }
  export function boot() {
    applyLang();
    const sel = $('#s-currency');
    sel.innerHTML = join(CURRENCIES.map(c => html`<option value="${c}">${c}</option>`));
    initPicks();
    $('#nlMenu').innerHTML = html`<p>Costs that are set again every year. Pick one, then fill in what you pay now, and next year’s amount if you already know it. The yearly increase is an estimate you can change.</p>${Object.keys(NL_TEMPLATES).map(k => html`<button class="btn small" data-action="nl-add" data-t="${k}">${NL_TEMPLATES[k].name}</button>`)}`;
    $('#footMeta').innerHTML = html`${APP.name} ${APP.version} \u00b7 <button type="button" data-action="about">About</button> · <button type="button" data-action="report-bug">Report a bug</button> · <button type="button" data-action="feature-request">Request a feature</button>`;
    renderAbout();
    // the AI buttons (shown only when local AI is switched on in Settings)
    $('#view-actuals .card-head .ag-actions').insertAdjacentHTML('afterbegin', aiBtn('categorize', 'Categorize with AI'));
    $('#addBtn').insertAdjacentHTML('beforebegin', aiBtn('optimize', 'Optimize my plan with AI'));
    $('#catPanel .ag-actions').insertAdjacentHTML('afterbegin', aiBtn('categories', 'Suggest categories with AI'));
    $('#viewBar .vb-quick').insertAdjacentHTML('beforeend', aiBtn('month', 'Ask AI about this month', true));
    renderDriveCard();   // before the Settings index is made: the card is only there in the Android app
    applyPrefs();
    applyDashboard(true);   // put the widgets in place before the first drawing, so charts know their width
    if (lockConf() && !embeddedVault()) lockNow(); else document.documentElement.classList.remove('locked');
    renderBackupCard();
    setTimeout(checkNotifications, 3000);
    setTimeout(fullscreenTip, 1500);
    readHash();
    applyTab();
    navRecord(state.tab);   // the first step of Back and Forward
    updateSync();
    startLocal();
  }

