  import { $, html, onAction, raw } from './core.js';
  import { state } from './state.js';
  import { FS, VAULT, flushSave, planPayload } from './storage.js';
  import { getRecord } from './files.js';
  import { whenText } from './editor.js';
  import { ask, restoreData, toast } from './actions.js';
  import { fileRefs, restoreReceipts } from './purchases.js';
  import { LOCK_ICON } from './vault-ui.js';
  import { MC, backupText, copyLabel } from './cloud-ui.js';
  /* ---------- Google Drive backup in the Android app, like WhatsApp's chat backup ---------- */
  // The phone signs in with its Google account (mobile/android: GoogleDrivePlugin) and hands out short-lived tokens
  // for Drive's hidden app folder; this part does the Drive calls (MTCloud.appdata) and the Settings card.
  // A backup is exactly what the cloud backup sends (backupText): encrypted when your plan is. It holds the latest
  // copy plus one per weekday and one per month. Receipts (purchases) go next to them, one Drive file each, as the
  // record files.js keeps (encrypted with the plan's key when there is a password); each is sent once, before the
  // plan copies that refer to it. Receipts are never deleted from Drive: an older day's or month's copy may need them. Automatic backups run when the app opens or goes to the background
  // and the last one is older than you chose: a page can't run while the app is closed, and the card says so.
  // What is kept on the phone (localStorage): the account's email, how often, and the last backup. No token is stored.
  const GD_KEY = 'money-timeline-gdrive';
  const GD_LATEST = 'money-timeline-plan.json';
  // the Android app's sign-in (GoogleDrivePlugin), or in the web app Google's sign-in for web pages (phone-host.js:
  // the page goes to Google and comes back, so a sign-in, a backup or a restore goes on after the page opens again)
  const gdPlugin = () => {
    const C = window.Capacitor;
    if (!C || typeof C.isNativePlatform !== 'function' || !C.isNativePlatform() || !C.Plugins) {
      const H = window.MoneyTimelineHost;
      return (H && H.google) || null;
    }
    if (typeof C.isPluginAvailable === 'function' && !C.isPluginAvailable('GoogleDrive')) return null;
    return C.Plugins.GoogleDrive || null;
  };
  export const DRIVE = !!(window.MTCloud && window.MTCloud.appdata && gdPlugin());
  const WEB = DRIVE && !!gdPlugin().web;
  // web: go to Google to confirm it's you, and do `then` once back (the plan is saved first)
  const gdGoToGoogle = then => gdPlugin().authorize({ interactive: true, then, email: gdConf.email || '', beforeLeave: flushSave });
  const GD_FREQS = [['daily', 'Daily'], ['weekly', 'Weekly'], ['monthly', 'Monthly'], ['off', 'Only when I tap “Back up now”']];
  const gdConf = (() => { try { const v = JSON.parse(localStorage.getItem(GD_KEY) || 'null'); return v && typeof v === 'object' ? v : null; } catch (e) { return null; } })() || {};
  if (!window.MTCloud || !window.MTCloud.FREQS.includes(gdConf.freq)) gdConf.freq = 'daily';
  // due: in the web app, a backup is due but Google's sign-in of this session ran out (a tap goes on with it)
  const GD = { cfg: { ids: {} }, listed: false, token: '', tokenAt: 0, running: false, busy: '', ready: false, due: false };
  const gdSave = () => { try { localStorage.setItem(GD_KEY, JSON.stringify(gdConf)); } catch (e) { /* storage unavailable */ } };

  // the token for Drive: the phone's, asked again after 50 minutes or when Drive refused it
  async function gdToken(fresh) {
    if (!fresh && GD.token && Date.now() - GD.tokenAt < 50 * 60000) return GD.token;
    const P = gdPlugin();
    if (!P) throw Object.assign(new Error('Google sign-in isn’t available here.'), { code: 'FAILED' });
    if (fresh && GD.token) { try { await P.clearToken({ token: GD.token }); } catch (e) { /* the next one is new anyway */ } }
    GD.token = '';
    const r = await P.authorize({ interactive: false, email: gdConf.email || '' });
    GD.token = r.accessToken; GD.tokenAt = Date.now();
    return GD.token;
  }
  const gdCtx = () => ({ fetch: (u, o) => window.fetch(u, o), token: gdToken });
  // what went wrong, in plain words; a sign-in that has to be done again is remembered
  const GD_AGAIN = ['NEEDS_SIGN_IN', 'NO_ACCESS', 'signin'];
  function gdExplain(e) {
    const code = e && e.code;
    if (code === 'OFFLINE' || navigator.onLine === false) return 'No internet connection. Connect and try again.';
    if (code === 'NO_PLAY_SERVICES') return 'Google Play services is missing or out of date on this phone, so Google sign-in can’t work. Update it from the Play Store, or use Download a backup instead.';
    if (code === 'NEEDS_SIGN_IN' || code === 'signin') return 'Money Timeline no longer has access to your Google Drive. Sign in again.';
    if (code === 'NO_ACCESS') return 'Google Drive access wasn’t allowed. Sign in again and tick the box for Google Drive.';
    if (code === 'CANCELED') return 'Sign-in was cancelled.';
    if (code === 'TAP') return 'Google asks you to confirm it’s you. Tap Back up now.';
    if (code === 'FAILED' && WEB) return 'Google sign-in didn’t work. Try again.';
    if (code === 'NOT_CONFIGURED') return 'Google doesn’t recognise this copy of the app, so it can’t sign in. Use Download a backup for now.';
    return (e && e.message) || 'Something went wrong.';
  }
  const gdPlanCount = () => { const pl = planPayload(); return pl.items.length + pl.actuals.txns.length + pl.scenarios.length; };
  const gdSize = b => b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';

  // signs in (Google shows its screens: choose an account, allow access) and finds the account's email;
  // 'new' for an account this phone didn't back up to before, 'again' for the same one, false when it didn't work
  async function gdSignIn() {
    const P = gdPlugin();
    if (!P || GD.busy) return false;
    GD.busy = 'signin'; renderDriveCard();
    try {
      const r = await P.authorize({ interactive: true, then: GD.then || 'signin', email: gdConf.email || '', beforeLeave: flushSave });   // web: the page goes to Google here
      GD.token = r.accessToken; GD.tokenAt = Date.now();
      return await gdSignedIn();
    } catch (e) {
      if (e && e.code !== 'CANCELED') toast(gdExplain(e));
      return false;
    } finally { GD.busy = ''; renderDriveCard(); }
  }
  // signed in: which account it is; 'new' or 'again' as gdSignIn
  async function gdSignedIn() {
    const who = await MC.appdata.account(gdCtx());
    const same = !!gdConf.email && who.email === gdConf.email;
    if (!same) { gdConf.wrote = null; gdConf.lastAt = ''; gdConf.lastSize = 0; gdConf.lastFiles = 0; gdConf.lastFilesSize = 0; }   // another account: its own backups
    gdConf.email = who.email; gdConf.name = who.name; gdConf.again = false; gdConf.lastError = ''; gdConf.lastTry = '';
    GD.cfg = { ids: {} }; GD.listed = false;
    gdSave();
    return same ? 'again' : 'new';
  }
  // the copies there are, newest first (and their ids for the next upload)
  async function gdList() {
    const files = await MC.appdata.list(GD.cfg, gdCtx());
    GD.listed = true;
    return files;
  }

  // Back up now (manual) or an automatic backup
  async function gdBackup(manual) {
    if (!DRIVE || !gdConf.email || GD.running) return false;
    // web: Google's sign-in lasts an hour; Back up now goes to Google to confirm and backs up once back
    if (manual && WEB) { try { await gdToken(); } catch (e) { if (e && e.code === 'TAP') { await gdGoToGoogle('backup'); return false; } } }
    if (manual && gdPlanCount() === 0 && !(await ask({ title: 'Back up an empty plan?', body: raw('<p>Your plan is empty. Backing it up replaces the latest copy in Google Drive with an empty plan; the day’s and the month’s copies stay.</p>'), ok: 'Back up anyway' }))) return false;
    GD.running = true; renderDriveCard();
    const now = new Date();
    try {
      const text = await backupText();
      const remote = await gdList();
      const rc = await gdSendReceipts(remote);   // first the receipts, so no plan copy refers to one that isn't there
      const w = MC.copiesToWrite(gdConf.wrote, now);
      let size = 0;
      for (const n of w.names) size = (await MC.appdata.put(GD.cfg, n, text, gdCtx())).size;
      Object.assign(gdConf, { lastAt: now.toISOString(), lastSize: size, lastFiles: rc.count, lastFilesSize: rc.size, wrote: w.wrote, lastError: '', lastTry: '', again: false, lastCount: gdPlanCount() });
      GD.due = false;
      return true;
    } catch (e) {
      // web, automatic: the sign-in of this session ran out. Not an error: the backup waits for a tap (Overview says so)
      if (e && e.code === 'TAP') { GD.due = true; driveChanged(); return false; }
      Object.assign(gdConf, { lastError: gdExplain(e), lastTry: now.toISOString(), again: GD_AGAIN.includes(e && e.code) });
      return false;
    } finally { GD.running = false; gdSave(); driveChanged(); }
  }
  // the receipts your plan refers to (main plan and scenarios) that Drive doesn't have yet, or has with another
  // encryption; returns how many receipts and how many bytes the backup holds for this plan
  async function gdSendReceipts(remote) {
    const local = [];
    for (const id of fileRefs()) { const rec = await getRecord(id); if (rec) local.push({ id, encrypted: rec.encrypted === true, rec }); }
    const sizes = new Map(remote.filter(f => MC.fileCopyId(f.name)).map(f => [MC.fileCopyId(f.name), f.size]));
    const send = new Set(MC.filesToSend(local, remote));
    for (const r of local) {
      if (!send.has(r.id)) continue;
      const body = new Blob([JSON.stringify(r.rec)], { type: 'application/json' });
      const put = await MC.appdata.put(GD.cfg, MC.fileCopyName(r.id), body, gdCtx(), { props: { enc: r.encrypted ? '1' : '0' } });
      sizes.set(r.id, put.size);
    }
    return { count: local.length, size: local.reduce((n, r) => n + (sizes.get(r.id) || 0), 0) };
  }
  // after a restore: the receipts the plan now refers to that aren't on this phone come back from Drive
  async function gdRestoreReceipts() {
    const missing = [];
    for (const id of fileRefs()) { if (!(await getRecord(id))) missing.push(id); }
    if (!missing.length) return;
    try {
      await gdList();
      const recs = [];
      for (const id of missing) {
        if (!GD.cfg.ids[MC.fileCopyName(id)]) continue;   // never sent (it wasn't on the phone that backed up)
        let rec = null;
        try { rec = JSON.parse((await MC.appdata.get(GD.cfg, MC.fileCopyName(id), gdCtx())) || 'null'); } catch (e) { rec = null; }
        if (rec && rec.id === id) recs.push(rec);
      }
      await restoreReceipts(recs);
    } catch (e) { toast('Your plan is back, but its receipts couldn’t be read: ' + gdExplain(e)); }
  }
  // automatic: when the app opens or goes to the background and the last backup is older than you chose
  function driveAuto() {
    if (!DRIVE || !GD.ready || !gdConf.email || gdConf.again || GD.running || GD.busy) return;
    if (state.mode !== 'local' || FS.err === 'loadfail' || document.documentElement.classList.contains('locked')) return;
    if (!MC.backupDue(gdConf.freq, gdConf.lastAt, new Date())) return;
    if (gdConf.lastError && gdConf.lastTry && Date.now() - Date.parse(gdConf.lastTry) < 15 * 60000) return;   // it failed a moment ago: later
    if (gdPlanCount() === 0) return;   // nothing to keep, and never an empty plan over a full backup by itself
    gdBackup(false);
  }
  // the plan is loaded (boot): from now on a backup has something to send
  export function driveReady() {
    if (!DRIVE) return;
    GD.ready = true;
    const back = WEB ? gdPlugin().cameBack() : null;
    if (back) cameBack(back);
    else driveAuto();
    renderDriveCard();
  }
  // web: back from Google, go on with what you tapped (sign in, back up, restore)
  async function cameBack(back) {
    if (back.error) { if (back.error !== 'CANCELED') toast(gdExplain({ code: back.error })); else toast('Sign-in was cancelled.'); return; }
    let r = null;
    try { GD.busy = 'signin'; renderDriveCard(); r = await gdSignedIn(); } catch (e) { toast(gdExplain(e)); return; } finally { GD.busy = ''; renderDriveCard(); }
    if (back.then === 'restore') { await gdRestore(); return; }
    if (back.then === 'backup') { const ok = await gdBackup(true); toast(ok ? 'Backed up to Google Drive.' : gdConf.lastError ? 'Backup failed: ' + gdConf.lastError : 'Not backed up.'); return; }
    toast(`Signed in as ${gdConf.email}`);
    if (r === 'new') await gdAfterSignIn(); else driveAuto();
  }
  // for the backup reminder on Overview (phone-backup.js): signed in, and a backup that waits for a tap
  export const driveState = () => ({ on: DRIVE, web: WEB, signedIn: !!gdConf.email, due: GD.due || (!!gdConf.email && !!gdConf.again), again: !!gdConf.again, lastAt: gdConf.lastAt || '' });
  export const driveBackupNow = async () => { const ok = await gdBackup(true); if (ok) toast('Backed up to Google Drive.'); else if (gdConf.lastError) toast('Backup failed: ' + gdConf.lastError); return ok; };
  export const driveSignIn = () => gdSignInAndGo();
  async function gdSignInAndGo() { const r = await gdSignIn(); if (r) { toast(`Signed in as ${gdConf.email}`); if (r === 'new') await gdAfterSignIn(); else driveAuto(); } }
  // tell the Overview reminder that something changed
  const driveChanged = () => { renderDriveCard(); document.dispatchEvent(new CustomEvent('mt-backup-changed')); };
  document.addEventListener('visibilitychange', () => driveAuto());
  if (DRIVE) {
    // the app itself says when it goes to the background or comes back (more reliable than the page in a WebView)
    try { const P = gdPlugin(); if (P && typeof P.addListener === 'function') P.addListener('appState', () => driveAuto()); } catch (e) { /* visibilitychange is enough */ }
  }

  // Restore: pick one of the copies in Drive (the latest, a weekday, a month) and load it like a downloaded backup
  async function gdRestore() {
    if (!DRIVE || GD.busy) return;
    if ((!gdConf.email || gdConf.again) && !(await gdSignIn())) return;
    if (WEB) { try { await gdToken(); } catch (e) { if (e && e.code === 'TAP') { await gdGoToGoogle('restore'); return; } toast(gdExplain(e)); return; } }
    GD.busy = 'restore'; renderDriveCard();
    let files;
    try { files = await gdList(); } catch (e) { GD.busy = ''; renderDriveCard(); toast(gdExplain(e)); return; }
    GD.busy = ''; renderDriveCard();
    const now = new Date();
    const copies = MC.allCopies(now).map(c => Object.assign({}, c, { file: files.find(f => f.name === c.name) })).filter(c => c.file);
    if (!copies.length) { ask({ title: 'No backup found', body: html`<p>This Google account has no Money Timeline backup yet:</p><p><b translate="no">${gdConf.email}</b></p>`, cancel: false }); return; }
    const y = await ask({ title: 'Restore from Google Drive', body: html`<p class="sub">The latest copy is from the last backup. The day’s and the month’s copies are the first backup of that day or month, so they are from before any mistake made later that day.</p><label class="field" for="gdCopy"><span>Backup copy</span><select id="gdCopy">${copies.map(c => html`<option value="${c.name}">${copyLabel(c, now)} · ${c.file.modifiedTime ? whenText(c.file.modifiedTime) : ''} · ${gdSize(c.file.size)}</option>`)}</select></label>`, ok: 'Restore' });
    const el = document.getElementById('gdCopy');
    if (!y || !el) return;
    const name = el.value;
    let text = null;
    GD.busy = 'restore'; renderDriveCard();
    try { text = await MC.appdata.get(GD.cfg, name, gdCtx()); } catch (e) { toast('Couldn’t read the backup: ' + gdExplain(e)); return; } finally { GD.busy = ''; renderDriveCard(); }
    if (!text) { toast('That copy isn’t there any more.'); return; }
    let d = null;
    try { d = JSON.parse(text); } catch (e) { d = null; }
    await restoreData(d, 'Google Drive');
    await gdRestoreReceipts();
  }
  // after signing in: a backup that is there already can come back; otherwise the first backup goes out now
  async function gdAfterSignIn() {
    let files = [];
    try { files = await gdList(); } catch (e) { toast(gdExplain(e)); return; }
    const latest = files.find(f => f.name === GD_LATEST);
    if (latest) {
      const empty = gdPlanCount() === 0;
      const y = await ask({ title: 'A backup is there already', body: html`<p>Found a backup from ${whenText(latest.modifiedTime)} in this Google account:</p><p><b translate="no">${gdConf.email}</b></p><p>${empty ? 'Restore it to get your plan back on this phone.' : 'Restore it to replace the plan on this phone, or keep this phone’s plan: its next backup replaces the latest copy there.'}</p>`, ok: 'Restore', cancel: empty ? 'Not now' : 'Keep this phone’s plan' });
      if (y) {
        let text = null;
        try { text = await MC.appdata.get(GD.cfg, GD_LATEST, gdCtx()); } catch (e) { toast('Couldn’t read the backup: ' + gdExplain(e)); return; }
        let d = null;
        try { d = JSON.parse(text || ''); } catch (e) { d = null; }
        await restoreData(d, 'Google Drive');
        await gdRestoreReceipts();
      }
      return;
    }
    if (gdPlanCount() > 0 && await gdBackup(false)) toast('Backed up to Google Drive.');
  }
  async function gdSignOut() {
    const y = await ask({ title: 'Sign out of Google Drive?', body: raw('<p>Backups stop, and Money Timeline’s access to your Google Drive is removed. The backups already there stay, in a hidden folder of your Drive (Google Drive, Settings, Manage apps).</p>'), ok: 'Sign out', danger: true });
    if (!y) return;
    const P = gdPlugin();
    try { if (P) await P.signOut({ email: gdConf.email || '', token: GD.token || '' }); } catch (e) { /* removed on this phone all the same */ }
    GD.token = ''; GD.tokenAt = 0; GD.cfg = { ids: {} }; GD.listed = false;
    ['email', 'name', 'lastAt', 'lastSize', 'lastFiles', 'lastFilesSize', 'wrote', 'lastError', 'lastTry', 'again', 'lastCount'].forEach(k => { delete gdConf[k]; });
    gdSave(); renderDriveCard();
    toast('Signed out. Backups to Google Drive have stopped.');
  }

  /* the Google Drive backup card in Settings, and Restore from Google Drive on the welcome screen */
  const GD_ICON = raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M8.5 3.5h7l6 10.5-3.5 6h-12L2.5 14z"/><path d="M8.5 3.5 15 14.5H2.5M15.5 3.5 9 14.5l-3 5.5M18 20l-3-5.5h6.5"/></svg>');
  export function renderDriveCard() {
    const card = $('#driveCard'), welcome = $('#gdWelcomeBtn');
    if (welcome) welcome.hidden = !DRIVE;
    if (!card) return;
    card.hidden = !DRIVE;
    if (!DRIVE) return;
    const body = $('#driveBody'), signedIn = !!gdConf.email;
    const busy = GD.running || !!GD.busy;
    const files = gdConf.lastAt && gdConf.lastFiles ? html`<span class="gd-files">${gdConf.lastFiles === 1 ? `1 receipt, ${gdSize(gdConf.lastFilesSize || 0)}` : `${gdConf.lastFiles} receipts, ${gdSize(gdConf.lastFilesSize || 0)}`}</span>` : '';
    const last = gdConf.lastAt ? html`${whenText(gdConf.lastAt)} · ${gdSize(gdConf.lastSize || 0)}${files}` : 'Not backed up yet';
    const status = GD.running ? html`<span class="bk-st"><i></i>Backing up…</span>` : gdConf.lastError ? html`<span class="bk-st err"><i></i>${gdConf.lastError}</span>` : '';
    body.innerHTML = !signedIn ? html`
      <div class="gd-intro"><span class="bk-ico gd-ico" style="--c:var(--s3)">${GD_ICON}</span><p>Sign in with your Google account to back up your plan to your Google Drive. If you lose your phone or reinstall the app, you get your plan back from there.</p></div>
      <div class="ag-actions"><button type="button" class="btn primary" data-action="gd-signin"${busy ? ' disabled' : ''}>${GD.busy === 'signin' ? 'Signing in…' : 'Sign in with Google'}</button><button type="button" class="btn" data-action="gd-restore"${busy ? ' disabled' : ''}>Restore from Google Drive</button></div>
      <p class="lock-note">Your plan goes to a hidden folder in your own Google Drive that only Money Timeline can open. It never goes through us.${WEB ? html` <span>The Android app uses the same backup, so you can move your plan between an iPhone and an Android phone.</span>` : ''}</p>`
      : html`
      <dl class="gd-facts">
        <div><dt>Last backup</dt><dd id="gdLast">${last}</dd></div>
        <div><dt>Google account</dt><dd translate="no" id="gdAccount">${gdConf.email}</dd></div>
      </dl>
      ${status ? html`<p class="gd-status">${status}</p>` : ''}
      <div class="ag-actions">${gdConf.again ? html`<button type="button" class="btn primary" data-action="gd-signin"${busy ? ' disabled' : ''}>Sign in again</button>` : ''}<button type="button" class="btn${gdConf.again ? '' : ' primary'}" data-action="gd-backup"${busy ? ' disabled' : ''}>${GD.running ? 'Backing up…' : 'Back up now'}</button><button type="button" class="btn" data-action="gd-restore"${busy ? ' disabled' : ''}>Restore</button></div>
      <div class="prefs set-grid"><label class="field" for="gd-freq"><span>Back up to Google Drive</span><select id="gd-freq">${GD_FREQS.map(([v, l]) => html`<option value="${v}"${gdConf.freq === v ? ' selected' : ''}>${l}</option>`)}</select><small>${WEB ? 'Automatic backups happen when you open or leave the app and the last one is older than this. On the web, Google asks you to confirm it’s you about once an hour: when a backup is due after that, Overview asks you to tap.' : 'Automatic backups happen when you open or leave the app and the last one is older than this. The app can’t back up while it is closed.'}</small></label></div>
      ${!VAULT.on ? html`<div class="bk-note"><p><b>Your backups aren’t encrypted.</b> Turn on encryption, so nobody who gets into your Google account can read your numbers.</p><button type="button" class="btn small" data-action="go-encrypt">Encrypt my plan</button></div>` : html`<div class="bk-note ok"><p>${LOCK_ICON} Backups are encrypted with your password, like your plan.</p></div>`}
      <p class="lock-note">Google Drive keeps your latest plan, plus one copy per weekday and one per month, and your receipts, in a hidden folder that only Money Timeline can open. It counts toward your Google storage.</p>
      <div class="ag-actions"><button type="button" class="btn ghost" data-action="gd-signout"${busy ? ' disabled' : ''}>Sign out</button></div>`;
  }
  onAction('gd-signin', async () => {
    const r = await gdSignIn();
    if (!r) return;
    toast(`Signed in as ${gdConf.email}`);
    if (r === 'new') await gdAfterSignIn(); else driveAuto();
  });
  onAction('gd-backup', async () => { const ok = await gdBackup(true); toast(ok ? 'Backed up to Google Drive.' : gdConf.lastError ? 'Backup failed: ' + gdConf.lastError : 'Not backed up.'); });
  onAction('gd-restore', () => { GD.then = 'restore'; gdRestore().finally(() => { GD.then = ''; }); });
  onAction('gd-signout', () => { gdSignOut(); });
  document.addEventListener('change', ev => {
    const t = ev.target;
    if (t.id !== 'gd-freq') return;
    gdConf.freq = MC.FREQS.includes(t.value) ? t.value : 'daily';
    gdSave();
    toast({ daily: 'Backing up once a day, when you open or leave the app.', weekly: 'Backing up once a week, when you open or leave the app.', monthly: 'Backing up once a month, when you open or leave the app.', off: 'Backing up only when you tap Back up now.' }[gdConf.freq]);
    driveAuto();
  });
