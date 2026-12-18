  import { $, E, html, onAction } from './core.js';
  import { settings, state } from './state.js';
  import { HOST } from './storage.js';
  import { IOS } from './install.js';
  import { driveBackupNow, driveSignIn, driveState } from './gdrive-ui.js';
  /* ---------- keep a copy of your plan: the reminder on Overview in the phone app (0.42) ----------
     The plan lives only on the phone. With Google Drive backup on, Overview says when a backup waits for a tap (in the
     web app Google's sign-in lasts an hour) or when it lost its access; without it, when the last backup you saved is
     more than a week old: on an iPhone, Save a backup opens the share sheet, where Save to Files puts it in iCloud Drive.
     What is decided when is engine.js (backupReminder). Later puts it off for a day or three. */
  const SAVED_KEY = 'money-timeline-file-backup';   // when you last saved a backup file (ISO)
  const SINCE_KEY = 'money-timeline-phone-since';   // when this phone first had a plan with something in it
  const LATER_KEY = 'money-timeline-backup-later';  // not before this time (ISO)
  const bkrGet = k => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
  const bkrPut = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* asked again next time */ } };
  const onPhone = !!(HOST && HOST.phone);
  document.addEventListener('mt-backup-saved', () => { bkrPut(SAVED_KEY, new Date().toISOString()); renderBackupReminder(); });
  document.addEventListener('mt-backup-changed', () => renderBackupReminder());

  export function renderBackupReminder() {
    const card = $('#bkRemindCard');
    if (!card) return;
    const hasPlan = onPhone && state.mode !== 'loading' && state.items.length > 0 && !settings().example && !state.items.some(it => it.example) && !document.documentElement.classList.contains('locked');
    if (hasPlan && !bkrGet(SINCE_KEY)) bkrPut(SINCE_KEY, new Date().toISOString());
    const d = driveState();
    const kind = E.backupReminder({ hasPlan, drive: d, savedAt: bkrGet(SAVED_KEY), since: bkrGet(SINCE_KEY), laterUntil: bkrGet(LATER_KEY), now: Date.now() });
    card.hidden = !kind;
    card.dataset.kind = kind;
    if (!kind) { card.innerHTML = ''; return; }
    const later = html`<button type="button" class="btn small ghost" data-action="bkr-later" data-days="${kind === 'file' ? 3 : 1}">Later</button>`;
    if (kind === 'drive') card.innerHTML = html`<div class="bkr-main"><h2>Time for a backup</h2><p>Your Google Drive backup is due. Google asks you to confirm it’s you first, then it backs up by itself.</p></div>
      <div class="ag-actions"><button type="button" class="btn small primary" data-action="bkr-drive">Back up now</button>${later}</div>`;
    else if (kind === 'again') card.innerHTML = html`<div class="bkr-main"><h2>Sign in to Google again</h2><p>Money Timeline no longer has access to your Google Drive, so your backups have stopped.</p></div>
      <div class="ag-actions"><button type="button" class="btn small primary" data-action="bkr-signin">Sign in again</button>${later}</div>`;
    else card.innerHTML = html`<div class="bkr-main"><h2>Keep a copy of your plan</h2><p><span>${IOS ? 'Your plan is only on this phone. Save a backup, then choose Save to Files and iCloud Drive.' : 'Your plan is only on this phone. Save a backup to your files or your cloud.'}</span>${d.on ? html` <span>Or sign in with Google, and it backs up to your Google Drive by itself.</span>` : ''}</p></div>
      <div class="ag-actions"><button type="button" class="btn small primary" data-action="export-json">Save a backup</button>${d.on ? html`<button type="button" class="btn small" data-action="bkr-signin">Back up to Google Drive</button>` : ''}${later}</div>`;
  }
  onAction('bkr-later', btn => { bkrPut(LATER_KEY, new Date(Date.now() + (+btn.dataset.days || 1) * 864e5).toISOString()); renderBackupReminder(); });
  onAction('bkr-drive', () => { driveBackupNow(); });
  onAction('bkr-signin', () => { driveSignIn(); });
