  import { $, DATE_LOCALE, html, onAction, raw, uid } from './core.js';
  import { state } from './state.js';
  import { FS, HOST, MV, VAULT, idbGet, idbSet, planPayload, sealed, updateSync } from './storage.js';
  import { whenText } from './editor.js';
  import { ask, restoreData, toast } from './actions.js';
  import { LOCK_ICON } from './vault-ui.js';
  import { DRIVE } from './gdrive-ui.js';
  /* ---------- cloud backup: a copy after every change, a short while after your last one ---------- */
  // Where it runs depends on where the app runs:
  //   the page file:   in this browser: a synced folder (OneDrive, Google Drive, Dropbox, iCloud Drive), Dropbox, or WebDAV
  //   the Docker app:  on the server (server/sync.mjs): its backup folder, WebDAV, Dropbox, Google Drive, OneDrive, SFTP, FTP
  //   the online page: already stored online; download a backup for your own copy
  // What is sent is exactly what is saved: encrypted when your plan is.
  export const MC = window.MTCloud;
  const BK_KEY = 'money-timeline-backup';
  export const SERVER_SYNC = !!(HOST && typeof HOST.sync === 'function');
  const ONLINE = !!(HOST && !SERVER_SYNC);
  const CAN_FOLDER = !HOST && typeof window.showDirectoryPicker === 'function';
  const BK_DELAYS = [[5, 'Right away (5 seconds)'], [15, '15 seconds'], [30, '30 seconds'], [60, '1 minute'], [300, '5 minutes'], [900, '15 minutes']];
  const BK_KINDS = {
    folder: { label: 'A synced folder', hint: 'OneDrive, Google Drive, Dropbox or iCloud Drive on this computer', color: 'var(--s1)' },
    gdrive: { label: 'Google Drive', hint: 'Straight to your Drive', color: 'var(--s3)' },
    onedrive: { label: 'OneDrive', hint: 'Straight to your OneDrive', color: 'var(--s1)' },
    dropbox: { label: 'Dropbox', hint: 'An app folder in your Dropbox', color: 'var(--s1)' },
    icloud: { label: 'iCloud Drive', hint: 'Through the iCloud Drive folder', color: 'var(--s6)' },
    webdav: { label: 'Personal cloud', hint: 'Nextcloud, ownCloud, a NAS (WebDAV)', color: 'var(--s4)' },
    sftp: { label: 'SFTP', hint: 'Your own server over SSH', color: 'var(--s2)' },
    ftp: { label: 'FTP / FTPS', hint: 'Your own server or NAS', color: 'var(--s2)' },
  };
  // why a destination isn't offered here, in plain words
  const bkWhyNot = kind => {
    if (kind === 'icloud') return SERVER_SYNC ? 'iCloud has no way in for apps like this one. Point the backup folder of the app (MT_BACKUP_DIR in docker-compose) at your iCloud Drive folder: every change is copied there and iCloud uploads it.' : 'iCloud has no way in for web pages. Choose “A synced folder” and pick your iCloud Drive folder (iCloud for Windows, or iCloud Drive in Finder on a Mac): every backup lands there and iCloud uploads it.';
    if (SERVER_SYNC) return kind === 'folder' ? 'The app’s backup folder is set in docker-compose (MT_BACKUP_DIR). Point it at a folder that OneDrive, Google Drive, Dropbox or iCloud Drive syncs.' : '';
    if (kind === 'folder' && !CAN_FOLDER) return 'Writing into a folder needs Edge or Chrome on a computer.';
    if (kind === 'gdrive' || kind === 'onedrive') return `${BK_KINDS[kind].label} only lets apps connect from a web address, not from a page file. Two ways that work: install ${kind === 'gdrive' ? 'Google Drive for desktop' : 'OneDrive'} and choose “A synced folder” with its folder, or use the app on your computer (Docker), which connects straight to ${BK_KINDS[kind].label}.`;
    if (kind === 'sftp' || kind === 'ftp') return 'A web page can’t use SFTP or FTP. The app on your computer (Docker) can: set it up there, under Settings, Cloud backup.';
    return '';
  };
  const bkConf = (() => { try { const v = JSON.parse(localStorage.getItem(BK_KEY) || 'null'); return v && Array.isArray(v.targets) ? v : null; } catch (e) { return null; } })() || { delay: 30, targets: [] };
  const BK = { timer: 0, first: 0, dirty: false, running: false, again: false, server: null, serverErr: '' };
  export function bkSave() { try { localStorage.setItem(BK_KEY, JSON.stringify(bkConf)); } catch (e) { /* storage unavailable */ } }
  export const localTargets = () => SERVER_SYNC || ONLINE ? [] : bkConf.targets;
  export const backupTargets = () => SERVER_SYNC ? ((BK.server && BK.server.targets) || []).filter(t => t.enabled !== false) : localTargets().filter(t => t.enabled !== false);
  // passwords and tokens: encrypted with your plan's key when the plan is encrypted
  export async function bkSecrets(t) {
    if (t.sealed) { if (!VAULT.on) throw new Error('Locked: open the plan with your password first.'); try { return await MV.decrypt(VAULT.key, t.sealed); } catch (e) { throw new Error('Connect it again: it was set up with another password.'); } }
    return Object.assign({}, t.sec || {});
  }
  async function bkSetSecrets(t, sec) {
    if (VAULT.on) { t.sealed = await MV.seal(VAULT.key, VAULT.slots, sec); t.sec = null; } else { t.sec = sec; t.sealed = null; }
  }
  // after encryption is turned on or off: the stored passwords follow
  export async function bkReseal() {
    for (const t of localTargets()) { try { const s = t.sealed && !VAULT.on ? null : await bkSecrets(t); if (s) await bkSetSecrets(t, s); } catch (e) { /* stays as it is */ } }
    bkSave();
  }
  const SECRET_KEYS = ['accessToken', 'refreshToken', 'expiresAt'];
  const isSecret = (kind, key) => SECRET_KEYS.includes(key) || ((MC && MC.providers[kind] && MC.providers[kind].fields) || []).some(f => f.key === key && f.secret);
  // one provider call for a browser destination
  async function bkCall(t, op, name, text) {
    if (t.kind === 'folder') {
      const dir = await idbGet('dir:' + t.id);
      if (!dir) throw new Error('The folder is gone: choose it again.');
      if ((await dir.queryPermission({ mode: 'readwrite' })) !== 'granted') throw Object.assign(new Error('Your browser needs permission again: click Allow.'), { perm: true });
      if (op === 'test') { await dir.getFileHandle('.money-timeline-test', { create: true }); await dir.removeEntry('.money-timeline-test'); return; }
      if (op === 'get') { try { return await (await (await dir.getFileHandle(name)).getFile()).text(); } catch (e) { if (e && e.name === 'NotFoundError') return null; throw e; } }
      const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
      await w.write(text); await w.close();
      return;
    }
    const p = MC && MC.providers[t.kind];
    if (!p) throw new Error('This destination isn’t available in this version.');
    const sec = await bkSecrets(t), cfg = Object.assign({}, t.cfg, sec);
    const ctx = { fetch: (u, o) => window.fetch(u, o), onConfig: async patch => {
      Object.keys(patch).forEach(k => { if (isSecret(t.kind, k)) sec[k] = patch[k]; else t.cfg[k] = patch[k]; });
      await bkSetSecrets(t, sec); bkSave();
    } };
    if (op === 'test') return p.test(cfg, ctx);
    if (op === 'get') return p.get(cfg, name, ctx);
    return p.put(cfg, name, text, ctx);
  }
  // exactly what is saved, encrypted when the plan is
  export async function backupText() {
    const at = FS.savedAt || new Date().toISOString();
    return JSON.stringify(await sealed(Object.assign(planPayload(), { fileId: FS.fileId, savedAt: at, backedUpAt: new Date().toISOString() }), at));
  }
  // a change: wait until changes stop for the chosen time, but never longer than 5× that (at least 5 minutes)
  export function backupChanged() {
    if (!localTargets().some(t => t.enabled !== false) || state.mode !== 'local') return;
    BK.dirty = true;
    if (!BK.first) BK.first = Date.now();
    clearTimeout(BK.timer);
    const d = Math.max(5, +bkConf.delay || 30) * 1000, max = Math.max(5 * d, 300000);
    BK.timer = setTimeout(runBackup, Math.max(0, Math.min(d, BK.first + max - Date.now())));
  }
  async function runBackup(only, manual) {   // only: one target; manual: Back up now
    if (!MC && localTargets().some(t => t.kind !== 'folder')) return;
    if (BK.running) { BK.again = true; return; }
    clearTimeout(BK.timer);
    const list = localTargets().filter(t => only ? t.id === only : t.enabled !== false);
    if (!list.length) { BK.dirty = false; return; }
    BK.running = true; BK.dirty = false; BK.first = 0; updateSync();
    let text = '';
    try { text = await backupText(); } catch (e) { BK.running = false; updateSync(); return; }
    // an empty plan doesn't replace a backup that has items, unless you back up by hand (found in a review, 2026-11-05)
    const pl = planPayload(), count = pl.items.length + pl.actuals.txns.length + pl.scenarios.length;
    await Promise.all(list.map(async t => {
      try {
        if (!only && !manual && count === 0 && t.lastCount > 0) { t.lastError = 'Your plan is empty, so the backup there wasn’t replaced. Use Back up now if that is what you want.'; return; }
        const w = MC ? MC.copiesToWrite(t.wrote, new Date()) : { names: ['money-timeline-plan.json'] };
        for (const n of w.names) await bkCall(t, 'put', n, text);
        t.lastAt = new Date().toISOString(); t.lastError = ''; t.lastCount = count;
        if (w.wrote) t.wrote = w.wrote;
      }
      catch (e) { t.lastError = (e && e.message) || 'Failed'; t.perm = !!(e && e.perm); }
    }));
    bkSave();
    BK.running = false;
    if (BK.again) { BK.again = false; backupChanged(); }
    updateSync();
    if (state.tab === 'settings') renderBackupCard();
  }
  export const backupPending = () => !SERVER_SYNC && (BK.dirty || BK.running);
  export function flushBackupSoon() { if (BK.dirty && !BK.running) runBackup(); }
  // leaving the page or hiding it: send what is waiting now
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushBackupSoon(); });
  // the server's backups: asked now and then, and a moment after every save
  let bkPoll = 0;
  async function serverSync(force) {
    if (!SERVER_SYNC) return null;
    if (!force && BK.server && Date.now() - BK.server._at < 4000) return BK.server;
    try { BK.server = Object.assign(await HOST.sync('GET'), { _at: Date.now() }); BK.serverErr = ''; } catch (e) { BK.serverErr = e.message; }
    updateSync();
    return BK.server;
  }
  export function serverSyncSoon() { if (!SERVER_SYNC) return; clearTimeout(bkPoll); bkPoll = setTimeout(() => serverSync(true).then(() => { if (state.tab === 'settings') renderBackupCard(); }), 1500); }
  if (SERVER_SYNC) setInterval(() => { if (document.visibilityState === 'visible') serverSync(true); }, 30000);
  export function backupStatusRows() {
    const ts = backupTargets();
    if (ONLINE) return [];
    if (!ts.length) return [['Cloud backup', 'Not set up']];
    const failed = ts.filter(t => t.lastError), last = ts.map(t => t.lastAt).filter(Boolean).sort().pop();
    const pend = SERVER_SYNC ? (BK.server && BK.server.pending) : BK.dirty || BK.running;
    const names = ts.map(t => t.label || (BK_KINDS[t.kind] || {}).label || t.kind).join(', ');
    let v = pend ? `Waiting for a pause in your changes, then to ${names}` : last ? `${names}, ${whenText(last)}` : `${names}, not yet`;
    if (failed.length) v = `Failed for ${failed.map(t => t.label || (BK_KINDS[t.kind] || {}).label).join(', ')}: ${failed[0].lastError}`;
    return [['Cloud backup', v]];
  }
  async function backupNow() {
    if (SERVER_SYNC) {
      toast('Backing up…');
      try { const r = await HOST.sync('POST', '/run'); const bad = (r.results || []).filter(x => !x.ok); toast(bad.length ? `Backup failed: ${bad[0].error}` : `Backed up to ${(r.results || []).length} ${(r.results || []).length === 1 ? 'place' : 'places'}.`); }
      catch (e) { toast('Couldn’t back up: ' + e.message); }
      await serverSync(true); renderBackupCard(); return;
    }
    if (!localTargets().length) { toast('Add a destination first, under Settings, Cloud backup.'); return; }
    await runBackup(null, true);
    const bad = localTargets().filter(t => t.enabled !== false && t.lastError);
    toast(bad.length ? `Backup failed for ${bad[0].label}: ${bad[0].lastError}` : 'Backed up.');
  }

  /* the Cloud backup card in Settings */
  const bkIcon = kind => html`<span class="bk-ico" style="--c:${(BK_KINDS[kind] || BK_KINDS.folder).color}" aria-hidden="true">${kind === 'folder' ? raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M3 7.5a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>') : kind === 'sftp' || kind === 'ftp' || kind === 'webdav' ? raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3.5" y="4" width="17" height="6.5" rx="2"/><rect x="3.5" y="13.5" width="17" height="6.5" rx="2"/><path d="M7.5 7.2h.01M7.5 16.8h.01"/></svg>') : raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M7 18.5h10.5a4 4 0 0 0 .6-7.96A6 6 0 0 0 6.6 9.1 4.75 4.75 0 0 0 7 18.5z"/></svg>')}</span>`;
  function bkItem(t, server) {
    const k = BK_KINDS[t.kind] || { label: t.kind };
    const where = t.kind === 'folder' ? (t.cfg && t.cfg.name ? `Folder “${t.cfg.name}”` : t.config && t.config.dir ? t.config.dir : 'A folder') : (t.cfg || t.config || {}).url || (t.cfg || t.config || {}).host || k.hint || '';
    const st = t.lastError ? html`<span class="bk-st err"><i></i>${t.lastError}</span>` : t.lastAt ? html`<span class="bk-st ok"><i></i>Backed up ${whenText(t.lastAt)}</span>` : html`<span class="bk-st"><i></i>Not backed up yet</span>`;
    const acts = [];
    if (t.perm) acts.push(html`<button type="button" class="btn small primary" data-action="bk-allow" data-id="${t.id}">Allow</button>`);
    if (server && t.connected === false && (BK.server.kinds || []).some(x => x.kind === t.kind && x.oauth)) acts.push(html`<button type="button" class="btn small primary" data-action="bk-oauth" data-id="${t.id}">Connect</button>`);
    acts.push(html`<button type="button" class="btn small" data-action="bk-test" data-id="${t.id}">Test</button>`);
    acts.push(html`<button type="button" class="btn small" data-action="bk-restore" data-id="${t.id}">Restore</button>`);
    if (!t.readOnly) acts.push(html`<button type="button" class="btn small ghost" data-action="bk-remove" data-id="${t.id}">Remove</button>`);
    return html`<li class="bk-item${t.enabled === false ? ' off' : ''}">${bkIcon(t.kind)}<div class="bk-main"><b>${t.label || k.label}</b><span class="bk-where">${where}</span>${st}</div><div class="bk-acts">${t.readOnly ? '' : html`<label class="toggle-row" title="Back up to this destination"><input type="checkbox" class="switch" data-bk-on="${t.id}"${t.enabled === false ? '' : ' checked'} aria-label="Back up to ${t.label || k.label}"></label>`}${acts}</div></li>`;
  }
  export async function renderBackupCard() {
    const info = $('#backupInfo'), body = $('#backupBody');
    if (!body) return;
    $('#backupNowBtn').hidden = ONLINE;
    if (ONLINE) {
      // the Android app: its own Google Drive backup is the card above this one
      info.textContent = DRIVE ? 'Your plan is saved on this phone. Google Drive backup (above) keeps a copy in your Google Drive; you can also download a backup file and keep it wherever you like.' : `Your plan is saved in ${HOST.name}: ${HOST.about || 'online'}. Download a backup now and then to keep your own copy.`;
      body.innerHTML = '';
      return;
    }
    if (SERVER_SYNC && !BK.server) await serverSync(true);
    const server = SERVER_SYNC;
    const targets = server ? ((BK.server && BK.server.targets) || []) : bkConf.targets;
    const delay = server ? (BK.server ? BK.server.delaySec : 30) : bkConf.delay;
    const kinds = server ? ['folder', 'gdrive', 'onedrive', 'dropbox', 'icloud', 'webdav', 'sftp', 'ftp'] : ['folder', 'dropbox', 'webdav', 'gdrive', 'onedrive', 'icloud', 'sftp', 'ftp'];
    const offered = k => server ? ((BK.server && BK.server.kinds) || []).some(x => x.kind === k) : (k === 'folder' ? CAN_FOLDER : k === 'dropbox' || k === 'webdav') && !!(k === 'folder' || MC);
    info.textContent = server
      ? 'The app on this computer sends a copy of your plan to the places below after every change, a short while after your last one. It keeps working while this page is closed.'
      : 'After every change this page sends a copy of your plan to the places below, a short while after your last change. It works while this page is open.';
    body.innerHTML = html`${BK.serverErr ? html`<p class="form-error">Couldn’t ask the server about backups: ${BK.serverErr}</p>` : ''}
      ${!VAULT.on ? html`<div class="bk-note"><p><b>Your backups aren’t encrypted.</b> Turn on encryption, so your cloud provider can’t read your numbers.</p><button type="button" class="btn small" data-action="go-encrypt">Encrypt my plan</button></div>` : html`<div class="bk-note ok"><p>${LOCK_ICON} Backups are encrypted with your password, like your plan.</p></div>`}
      <div class="prefs set-grid bk-delay"><label class="field" for="bk-delay"><span>Back up after your last change</span><select id="bk-delay">${BK_DELAYS.map(([s, l]) => html`<option value="${s}"${+delay === s ? ' selected' : ''}>${l}</option>`)}</select><small>Changes often come in quick bursts: one backup after a short pause instead of one for every change.</small></label></div>
      ${targets.length ? html`<ul class="bk-list">${targets.map(t => bkItem(t, server))}</ul>` : raw('<p class="muted bk-empty">No destination yet. Pick one below.</p>')}
      <p class="eyebrow bk-add-h">Add a destination</p>
      <div class="bk-add">${kinds.map(k => html`<button type="button" class="bk-kind${offered(k) ? '' : ' na'}" data-action="bk-add" data-kind="${k}">${bkIcon(k)}<span><b>${BK_KINDS[k].label}</b><small>${BK_KINDS[k].hint}</small></span></button>`)}</div>
      <p class="lock-note">Each destination gets your latest plan, plus one copy per weekday and one per month, so you can go back a week or a year.${server ? ' The backup folder from docker-compose keeps one copy per day for 30 days.' : ''}</p>`;
  }
  // a form for a destination's settings, asked in the popup until it works or you cancel
  function bkFields(fields, vals) {
    return html`<div class="fields">${fields.map(f => {
      const v = vals[f.key] != null ? vals[f.key] : '', id = 'bkf-' + f.key;
      const input = f.type === 'select' ? html`<select id="${id}">${(f.options || []).map(o => html`<option value="${o.value}"${String(v || f.options[0].value) === o.value ? ' selected' : ''}>${o.label}</option>`)}</select>`
        : f.type === 'textarea' ? html`<textarea id="${id}" rows="4" spellcheck="false" placeholder="${f.placeholder || ''}">${v}</textarea>`
        : html`<input id="${id}" type="${f.type === 'password' ? 'password' : 'text'}"${f.type === 'url' ? ' inputmode="url"' : ''} value="${v}" placeholder="${f.placeholder || ''}" autocomplete="off" spellcheck="false">`;
      return html`<label class="field${f.type === 'textarea' || f.type === 'url' ? ' wide' : ''}" for="${id}"><span>${f.label}</span>${input}${f.hint ? html`<small>${f.hint}</small>` : ''}</label>`;
    })}</div>`;
  }
  const bkRead = fields => { const o = {}; fields.forEach(f => { const el = $('#bkf-' + f.key); if (el) o[f.key] = el.value.trim(); }); return o; };
  const redirectUri = () => location.origin + '/oauth/callback';
  async function bkAdd(kind) {
    const why = bkWhyNot(kind);
    if (why) { ask({ title: BK_KINDS[kind].label, body: html`<p>${why}</p>`, cancel: false }); return; }
    if (SERVER_SYNC) return bkAddServer(kind);
    if (kind === 'folder') {
      let dir;
      try { dir = await window.showDirectoryPicker({ id: 'money-timeline-backup', mode: 'readwrite' }); } catch (e) { return; }
      const t = { id: 'b' + uid(), kind, label: `Folder ${dir.name}`, enabled: true, cfg: { name: dir.name }, sec: null };
      await idbSet('dir:' + t.id, dir);
      bkConf.targets.push(t); bkSave();
      await runBackup(t.id);
      renderBackupCard();
      toast(t.lastError ? 'Added, but the first backup failed: ' + t.lastError : `Backing up into the folder ${dir.name}. If it is synced, your plan is in the cloud too.`);
      return;
    }
    const p = MC.providers[kind];
    let vals = {}, err = '';
    for (;;) {
      const y = await ask({ title: `Back up to ${p.label}`, body: html`${kind === 'dropbox' ? raw('<p>Dropbox asks you to allow access once. You need an app key: make an app at dropbox.com/developers (Scoped access, App folder), then copy its App key.</p>') : raw('<p>Your server has to allow this page to connect (CORS). Nextcloud needs its WebDAV CORS app for that; if the test fails, use the app on your computer (Docker), which needs no CORS.</p>')}${bkFields(p.fields, vals)}${err ? html`<p class="form-error">${err}</p>` : ''}`, ok: kind === 'dropbox' ? 'Next' : 'Test and add' });
      if (!y) return;
      vals = bkRead(p.fields);
      const t = { id: 'b' + uid(), kind, label: p.label, enabled: true, cfg: {}, sec: null };
      const sec = {};
      p.fields.forEach(f => { if (f.secret) sec[f.key] = vals[f.key]; else t.cfg[f.key] = vals[f.key]; });
      try {
        if (kind === 'dropbox') {
          if (!vals.clientId) { err = 'Paste the App key.'; continue; }
          const pk = await MC.pkce();
          window.open(MC.oauth.dropbox.authUrl({ clientId: vals.clientId, challenge: pk.challenge, state: t.id }), '_blank', 'noopener');
          const ok = await ask({ title: 'Allow access in Dropbox', body: raw('<p>Dropbox opened in a new tab. Allow access there, then copy the code Dropbox shows and paste it here.</p><label class="field" for="bk-code"><span>The code from Dropbox</span><input id="bk-code" type="text" autocomplete="off" spellcheck="false"></label>'), ok: 'Connect' });
          if (!ok) return;
          Object.assign(sec, await MC.oauth.dropbox.exchange({ clientId: vals.clientId, code: ($('#bk-code').value || '').trim(), verifier: pk.verifier }, (u, o) => window.fetch(u, o)));
        }
        await bkSetSecrets(t, sec);
        await bkCall(t, 'test');
        bkConf.targets.push(t); bkSave();
        await runBackup(t.id);
        renderBackupCard();
        toast(t.lastError ? 'Added, but the first backup failed: ' + t.lastError : `Backing up to ${p.label}.`);
        return;
      } catch (e) { err = (e && e.message) || 'That didn’t work.'; }
    }
  }
  // the Docker app: the server keeps the settings and does the work
  async function bkAddServer(kind) {
    const k = (BK.server.kinds || []).find(x => x.kind === kind);
    if (!k) return;
    let vals = { label: k.label }, err = '';
    const fields = [{ key: 'label', label: 'Name', type: 'text', hint: 'How it shows in this list.' }].concat(k.fields);
    for (;;) {
      const intro = k.oauth ? html`<p>${k.label} asks you to allow access once. First register an app (see the README, “Cloud backup”), with this redirect address:</p><p class="rc-code" style="font-size:13px">${redirectUri()}</p>` : '';
      const y = await ask({ title: `Back up to ${k.label}`, body: html`${intro}${bkFields(fields, vals)}${err ? html`<p class="form-error">${err}</p>` : ''}`, ok: k.oauth ? 'Next: allow access' : 'Test and add' });
      if (!y) return;
      vals = bkRead(fields);
      const config = Object.assign({}, vals); delete config.label;
      let t;
      try { t = await HOST.sync('POST', '/targets', { kind, label: vals.label || k.label, config, enabled: true }); }
      catch (e) { err = e.message; continue; }
      if (k.oauth) { const ok = await bkOauth(t.id); if (!ok) { err = 'Access wasn’t allowed. Check the app settings and try again.'; await HOST.sync('DELETE', '/targets/' + encodeURIComponent(t.id)).catch(() => {}); continue; } }
      const r = await HOST.sync('POST', `/targets/${encodeURIComponent(t.id)}/test`).catch(e => ({ ok: false, error: e.message }));
      if (!r || !r.ok) { await HOST.sync('DELETE', '/targets/' + encodeURIComponent(t.id)).catch(() => {}); err = (r && r.error) || 'The test failed.'; continue; }
      await HOST.sync('POST', '/run').catch(() => {});
      await serverSync(true); renderBackupCard();
      toast(`Backing up to ${vals.label || k.label}.`);
      return;
    }
  }
  // sign in with the provider in a small window; the server's callback page tells this page when it is done
  function bkOauth(id) {
    return new Promise(resolve => {
      const w = window.open('oauth/start?target=' + encodeURIComponent(id), 'mt-oauth', 'width=520,height=680');
      if (!w) { toast('Allow pop-ups for this page, then try again.'); resolve(false); return; }
      let done = false;
      const finish = ok => { if (done) return; done = true; window.removeEventListener('message', onMsg); clearInterval(poll); resolve(ok); };
      const onMsg = ev => { if (ev.origin === location.origin && ev.source === w && ev.data && ev.data.mtOauth === 'done' && ev.data.target === id) finish(true); };   // only our own sign-in window
      window.addEventListener('message', onMsg);
      const poll = setInterval(async () => { if (w.closed) { const s = await serverSync(true); const t = s && (s.targets || []).find(x => x.id === id); finish(!!(t && t.connected)); } }, 800);
    });
  }
  // which copy to restore: the latest, one of the last 7 days or one of the last 12 months
  // a copy's name for people: the latest, a day's or a month's first copy
  // (the day and month in the page's language: a whole sentence in English couldn't be translated around them)
  export function copyLabel(c, now) {
    const d = now || new Date();
    const dayName = ago => new Intl.DateTimeFormat(DATE_LOCALE, { weekday: 'long' }).format(new Date(d.getFullYear(), d.getMonth(), d.getDate() - ago));
    const monthName = ago => new Intl.DateTimeFormat(DATE_LOCALE, { month: 'long', year: 'numeric' }).format(new Date(d.getFullYear(), d.getMonth() - ago, 1));
    return c.kind === 'latest' ? 'The latest copy' : c.kind === 'daily' ? (c.ago === 0 ? 'Today’s first copy' : c.ago === 1 ? 'Yesterday’s first copy' : 'The first copy of ' + dayName(c.ago)) : (c.ago === 0 ? 'This month’s first copy' : 'The first copy of ' + monthName(c.ago));
  }
  async function pickCopy() {
    const list = MC ? MC.allCopies(new Date()) : [{ name: 'money-timeline-plan.json', kind: 'latest' }];
    const now = new Date();
    const y = await ask({ title: 'Which copy?', body: html`<p class="sub">The latest copy is from the last backup. The day’s and the month’s copies are the first backup of that day or month, so they are from before any mistake made later that day.</p><label class="field" for="bkCopy"><span>Backup copy</span><select id="bkCopy">${list.map(c => html`<option value="${c.name}">${copyLabel(c, now)}</option>`)}</select></label>`, ok: 'Restore' });
    const el = document.getElementById('bkCopy');
    return y && el ? el.value : null;
  }
  async function bkRestore(id) {
    const name = await pickCopy();
    if (!name) return;
    let text = null;
    try {
      if (SERVER_SYNC) { const r = await fetch('api/sync/targets/' + encodeURIComponent(id) + '/latest?name=' + encodeURIComponent(name), { cache: 'no-store' }); if (r.status === 404) text = null; else if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'error ' + r.status); else text = await r.text(); }
      else { const t = bkConf.targets.find(x => x.id === id); text = t ? await bkCall(t, 'get', name) : null; }
    } catch (e) { toast('Couldn’t read the backup: ' + e.message); return; }
    if (!text) { toast('There is no backup there yet.'); return; }
    let d = null;
    try { d = JSON.parse(text); } catch (e) { d = null; }
    restoreData(d, 'the cloud backup');
  }
  onAction('backup-now', () => { backupNow(); });
  onAction('bk-add', b => { bkAdd(b.dataset.kind); });
  onAction('bk-restore', b => { bkRestore(b.dataset.id); });
  onAction('bk-oauth', async b => { if (await bkOauth(b.dataset.id)) { await serverSync(true); renderBackupCard(); toast('Connected.'); } });
  onAction('bk-test', async b => {
      const id = b.dataset.id;
      b.disabled = true;
      let r;
      if (SERVER_SYNC) r = await HOST.sync('POST', `/targets/${encodeURIComponent(id)}/test`).catch(e => ({ ok: false, error: e.message }));
      else { const t = bkConf.targets.find(x => x.id === id); try { await bkCall(t, 'test'); r = { ok: true }; } catch (e) { r = { ok: false, error: e.message }; } }
      b.disabled = false;
      toast(r && r.ok ? 'It works.' : 'It doesn’t work: ' + ((r && r.error) || 'unknown error'));
  });
  onAction('bk-allow', async b => {
      const id = b.dataset.id;
      const t = bkConf.targets.find(x => x.id === id), dir = t && await idbGet('dir:' + id);
      if (dir && (await dir.requestPermission({ mode: 'readwrite' })) === 'granted') { t.perm = false; t.lastError = ''; bkSave(); await runBackup(id); renderBackupCard(); }
  });
  onAction('bk-remove', async b => {
      const id = b.dataset.id;
      const y = await ask({ title: 'Stop backing up here?', body: raw('<p>The backups already there stay; nothing new is sent.</p>'), ok: 'Stop', danger: true });
      if (!y) return;
      if (SERVER_SYNC) await HOST.sync('DELETE', '/targets/' + encodeURIComponent(id)).catch(e => toast(e.message));
      else { bkConf.targets = bkConf.targets.filter(x => x.id !== id); bkSave(); }
      await serverSync(true); renderBackupCard(); updateSync();
  });
  document.addEventListener('change', async ev => {
    const t = ev.target;
    if (t.id === 'bk-delay') {
      const s = +t.value;
      if (SERVER_SYNC) { await HOST.sync('PUT', '', { delaySec: s }).catch(e => toast(e.message)); await serverSync(true); }
      else { bkConf.delay = s; bkSave(); }
      toast(`Backups go out ${s <= 5 ? 'right after' : (BK_DELAYS.find(x => x[0] === s) || [0, s + ' seconds'])[1] + ' after'} your last change.`);
    }
    if (t.dataset && t.dataset.bkOn) {
      const id = t.dataset.bkOn;
      if (SERVER_SYNC) { await HOST.sync('PUT', '/targets/' + encodeURIComponent(id), { enabled: t.checked }).catch(e => toast(e.message)); await serverSync(true); }
      else { const x = bkConf.targets.find(y => y.id === id); if (x) { x.enabled = t.checked; bkSave(); } }
      renderBackupCard(); updateSync();
    }
  });


