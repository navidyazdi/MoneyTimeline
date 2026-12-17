  import { $, $$, fmtDate, html, join, num, onAction, raw, todayIso } from './core.js';
  import { APP, ICON } from './info.js';
  import { state } from './state.js';
  import { FS, HOST, MV, VAULT, flushSave, persistLocal } from './storage.js';
  import { resealFiles } from './files.js';
  import { render } from './overview.js';
  import { clearEditPills } from './focus.js';
  import { closeSearch, flash } from './search.js';
  import { ask, fileName, offerFile, setTab, toast } from './actions.js';
  import { closeHelp } from './explain.js';
  import { prefs, savePrefs } from './prefs.js';
  import { SERVER_SYNC, backupTargets, bkReseal, bkSave, bkSecrets, localTargets, renderBackupCard } from './cloud-ui.js';
  import { renderDriveCard } from './gdrive-ui.js';
  /* ---------- AI (only the buttons for now) ---------- */
  const AI_TASKS = {
    categorize: 'Sorting your bank transactions into categories',
    rules: 'Suggesting rules from your transactions',
    optimize: 'Looking for ways to improve your plan',
    categories: 'Suggesting a better set of categories',
    month: 'Explaining this month and what to watch',
    test: 'Testing the connection',
  };
  export function aiAction(task) {
    const what = AI_TASKS[task] || 'This AI feature';
    if (!prefs.mcpUrl) {
      ask({ title: 'Set up your local AI first', body: html`<p>${what} needs an AI model on your own computer, reached through an MCP server.</p><p>Add the server address in Settings → AI.</p>`, ok: 'Open Settings', cancel: 'Not now' })
        .then(y => { if (y) { setTab('settings'); $('#aiCard').scrollIntoView({ block: 'start' }); } });
      return;
    }
    ask({ title: 'Coming soon', body: html`<p>${what} will use your local AI at <b>${prefs.mcpUrl}</b>${prefs.aiModel ? ` (${prefs.aiModel})` : ''}. It’s planned for a later version; nothing is sent anywhere yet.</p>`, cancel: false });
  }
  const AI_ICON = raw('<svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true"><path d="M10 2.5l1.6 4.2 4.2 1.6-4.2 1.6L10 14.1l-1.6-4.2-4.2-1.6 4.2-1.6zM15.5 12.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" fill="currentColor"/></svg>');
  export const aiBtn = (task, label, small) => html`<button type="button" class="btn ai-btn ai-only${small ? ' small' : ''}" data-action="ai" data-ai="${task}">${AI_ICON}${label}</button>`;

  /* ---------- password and encryption: the plan is stored encrypted, and the page locks after a time without activity ---------- */
  // With a password the plan is encrypted with AES-256 (vault.js) wherever it is stored: in the file, in this browser,
  // on the server, in backups and in the cloud. Older versions (0.8 to 0.11) had a lock that only hid the page:
  // it still opens, and offers to encrypt.
  const LOCK_KEY = 'money-timeline-lock';
  export const lockConf = () => { try { const v = JSON.parse(localStorage.getItem(LOCK_KEY) || 'null'); return v && v.hash && v.salt ? v : null; } catch (e) { return null; } };
  const canHash = !!(window.crypto && crypto.subtle && window.TextEncoder);
  const canEncrypt = !!(MV && MV.supported());
  const toHex = buf => Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
  async function hashPassword(pw, saltHex, iter) {
    const salt = new Uint8Array(saltHex.match(/../g).map(h => parseInt(h, 16)));
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
    return toHex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256));
  }
  async function checkPassword(pw) { const c = lockConf(); return !!c && (await hashPassword(pw, c.salt, c.iter || 150000)) === c.hash; }
  export const hasLock = () => VAULT.on || !!lockConf();
  // the page file itself holds an encrypted plan (known before it has loaded)
  export const embeddedVault = () => { try { const el = document.getElementById('mt-data'); return !!(el && MV && MV.isEnvelope(JSON.parse(el.textContent))); } catch (e) { return false; } };
  let lastActive = Date.now();
  export const isLocked = () => document.documentElement.classList.contains('locked');
  let gate = null;   // { env, resolve }: an encrypted plan waiting for its password
  function lockTexts() {
    const t = gate ? ['Your plan is encrypted', 'Password', 'Forgot it? Type your recovery code instead.'] : VAULT.on ? ['Money Timeline is locked', 'Password', 'Your plan stays encrypted. Forgot it? Type your recovery code.'] : ['Money Timeline is locked', 'Type your password', 'It opens as soon as the password is right.'];
    $('#lockTitle').textContent = t[0];
    $('#unlockLabel').textContent = t[1];
    $('#unlockHint').textContent = t[2];
    $('#lockScreen').classList.toggle('vault', !!(gate || VAULT.on));
  }
  export function lockNow() {
    if (!hasLock() && !gate) return;
    $$('dialog[open]').forEach(d => d.close());
    closeHelp(); closeSearch(true); clearEditPills();
    document.documentElement.classList.add('locked');
    lockTexts();
    $('#unlockPw').value = '';
    $('#unlockErr').hidden = true;
    if (!unlockWait()) setTimeout(() => $('#unlockPw').focus(), 0);
  }
  // an encrypted plan: wait at the lock screen until the password or the recovery code opens it
  export function vaultGate(env) { return new Promise(resolve => { gate = { env, resolve }; lockNow(); }); }
  // Wrong passwords: after 5 tries the box waits 30 seconds, and twice as long after each next 5 (kept across reloads).
  const LOCK_FAILS_KEY = 'money-timeline-lock-fails', LOCK_TRIES = 5;
  const lockFails = () => { try { return JSON.parse(localStorage.getItem(LOCK_FAILS_KEY) || 'null') || { n: 0, until: 0 }; } catch (e) { return { n: 0, until: 0 }; } };
  const saveFails = f => { try { if (f) localStorage.setItem(LOCK_FAILS_KEY, JSON.stringify(f)); else localStorage.removeItem(LOCK_FAILS_KEY); } catch (e) { /* ignore */ } };
  let unlockWaitTimer = null;
  function unlockWait() {
    const f = lockFails(), left = Math.ceil((f.until - Date.now()) / 1000), inp = $('#unlockPw'), e = $('#unlockErr');
    clearTimeout(unlockWaitTimer);
    if (left > 0) {
      inp.disabled = true; $('#unlockBtn').disabled = true;
      e.textContent = `Too many wrong tries. Try again in ${left} ${left === 1 ? 'second' : 'seconds'}.`; e.hidden = false;
      unlockWaitTimer = setTimeout(unlockWait, 1000);
      return true;
    }
    if (inp.disabled) { inp.disabled = false; $('#unlockBtn').disabled = false; e.hidden = true; inp.focus(); }
    return false;
  }
  function unlocked(via) {
    document.documentElement.classList.remove('locked');
    $('#lockScreen').classList.remove('busy');
    lastActive = Date.now();
    saveFails(null);
    $('#unlockPw').value = '';
    const w = document.createElement('div');
    w.className = 'unlock-hello'; w.setAttribute('role', 'status');
    w.innerHTML = html`<b>${prefs.userName ? `Welcome back, ${prefs.userName}!` : 'Welcome back!'}</b><span>${greeting()}</span>`;
    document.body.appendChild(w);
    setTimeout(() => w.remove(), 2200);
    if (via === 'recovery' && VAULT.on && !gate) setTimeout(recoveryUsed, 500);
  }
  const greeting = () => { const hr = new Date().getHours(); return hr < 6 ? 'Up late? Your plan is ready.' : hr < 12 ? 'Good morning.' : hr < 18 ? 'Good afternoon.' : 'Good evening.'; };
  // the password (or the recovery code) for what is locked now; true when it opened
  async function tryUnlock(pw) {
    if (gate) {
      try { const r = await MV.unlock(gate.env, pw); const g = gate; gate = null; VAULT.weak = r.via === 'password' && isWeak(pw); unlocked(); g.resolve(r); return true; }
      catch (e) { if (e.code === 'damaged') { const er = $('#unlockErr'); er.textContent = 'The password is right, but the plan in this file is damaged. Restore a backup.'; er.hidden = false; } return false; }
    }
    if (VAULT.on) { const via = await MV.check(VAULT.slots, pw); if (via) { if (via === 'password') VAULT.weak = isWeak(pw); unlocked(via); return true; } return false; }
    if (await checkPassword(pw)) { unlocked(); return true; }
    return false;
  }
  // it opens as soon as the typed password is right: no button needed (wrong guesses while typing don't count)
  let unlockCheck = 0;
  $('#unlockPw').addEventListener('input', () => {
    const pw = $('#unlockPw').value, n = ++unlockCheck;
    $('#unlockErr').hidden = true;
    if (!pw || lockFails().until > Date.now()) return;
    // an encrypted plan takes a moment to check (600,000 rounds), so it waits until you pause typing
    setTimeout(async () => { if (n !== unlockCheck || !isLocked()) return; const v = $('#unlockPw').value; if (v === pw) await tryUnlock(pw); }, gate || VAULT.on ? 550 : 200);
  });
  $('#unlockForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    if (unlockWait()) return;
    unlockCheck++;
    $('#lockScreen').classList.add('busy');
    const ok = await tryUnlock($('#unlockPw').value);
    $('#lockScreen').classList.remove('busy');
    if (ok || !isLocked()) return;
    const f = lockFails(); f.n++;
    if (f.n % LOCK_TRIES === 0) f.until = Date.now() + 30000 * Math.pow(2, f.n / LOCK_TRIES - 1);
    saveFails(f);
    if (unlockWait()) return;
    const e = $('#unlockErr'), left = LOCK_TRIES - (f.n % LOCK_TRIES);
    e.textContent = `That isn’t the password. ${left} ${left === 1 ? 'try' : 'tries'} left before a short wait.`; e.hidden = false;
    $('#unlockPw').select();
  });
  ['pointerdown', 'keydown', 'wheel', 'touchstart', 'mousemove'].forEach(t => document.addEventListener(t, () => { if (!isLocked()) lastActive = Date.now(); }, { passive: true, capture: true }));
  setInterval(() => { if (hasLock() && prefs.lockMinutes > 0 && !isLocked() && Date.now() - lastActive > prefs.lockMinutes * 60000) lockNow(); }, 5000);
  const LOCK_TIMES = [[0, 'Never'], [1, 'After 1 minute'], [5, 'After 5 minutes'], [15, 'After 15 minutes'], [30, 'After 30 minutes'], [60, 'After 1 hour']];

  // a password field with a show button and, for new passwords, a meter that says how hard it is to guess
  const EYE = raw('<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>');
  const pwField = (id, label, auto, meter) => html`<label class="field" for="${id}"><span>${label}</span><span class="pw-wrap"><input type="password" id="${id}" autocomplete="${auto}" spellcheck="false"${meter ? ' data-meter="1"' : ''}><button type="button" class="pw-eye" data-action="pw-reveal" aria-label="Show the password" title="Show the password">${EYE}</button></span>${meter ? html`<span class="pw-meter" data-score="" aria-hidden="true"><i></i><i></i><i></i><i></i></span><small class="pw-meter-text" aria-live="polite">Use at least 8 characters. Four random words work well.</small>` : ''}</label>`;
  // weak: under 8 characters, or easy to guess; allowed, but only with a clear red warning
  const isWeak = pw => !MV.goodEnough(pw);
  const weakText = pw => { const s = MV.strength(pw); return `Someone who gets a copy of your file or a backup could guess it in ${s.crack}, and then read your whole plan.`; };
  function meterUpdate(inp) {
    const f = inp.closest('.field'), m = f && f.querySelector('.pw-meter'), t = f && f.querySelector('.pw-meter-text');
    if (!m) return;
    const s = MV.strength(inp.value), weak = !!inp.value && isWeak(inp.value);
    m.dataset.score = inp.value ? String(s.score) : '';
    t.classList.toggle('weak', weak);
    t.innerHTML = !inp.value ? 'Use at least 8 characters. Four random words work well.'
      : weak ? html`${ICON.crit}<span><b>Weak password${inp.value.length < 8 ? ': under 8 characters' : ''}.</b> ${weakText(inp.value)} You can still use it, at your own risk.</span>`
      : html`${s.label}: guessing it would take ${s.crack}.`;
  }
  document.addEventListener('input', ev => { if (ev.target.dataset && ev.target.dataset.meter) meterUpdate(ev.target); });

  export function renderLockForm() {
    const has = hasLock();
    $('#lockBtn').hidden = !has;
    const legacy = !VAULT.on && !!lockConf();
    $('#lockSub').textContent = VAULT.on ? 'Your plan is encrypted with your password. Without it, or your recovery code, nobody can read it.'
      : legacy ? 'Your password hides the page, but your plan itself isn’t encrypted yet.'
      : 'Encrypt your plan with a password. It is then stored encrypted everywhere: in the file, in this browser, on the server, in backups and in the cloud.';
    if (!canEncrypt) { $('#lockForm').innerHTML = raw('<p class="field wide">This browser can’t encrypt. Open the page in Edge, Chrome, Firefox or Safari.</p>'); return; }
    const minutes = html`<label class="field" for="set-lockmin"><span>Lock after (minutes without activity)</span><input type="number" id="set-lockmin" min="0" max="1440" step="1" inputmode="numeric" value="${+prefs.lockMinutes || 0}"><small>0 means never. Common: ${join(LOCK_TIMES.filter(x => x[0]).map(x => html`<button type="button" class="linkbtn" data-action="lock-min" data-m="${x[0]}">${x[0]}</button>`), ', ')}.</small></label>
         <div class="field" style="align-content:end"><button class="btn" type="button" data-action="lock-now">Lock now</button></div>`;
    if (VAULT.on) {
      $('#lockForm').innerHTML = html`<div class="field wide vault-state"><span class="vault-badge">${LOCK_ICON}Encrypted</span>${VAULT.weak ? html`<span class="vault-badge weak">${ICON.crit}Weak password</span>` : ''}<span class="muted">AES-256-GCM, a key from your password with PBKDF2 (600,000 rounds).</span></div>${VAULT.weak ? html`<div class="field wide weak-box">${ICON.crit}<div><b>Your password is weak.</b><p>Anyone who gets a copy of your file or a backup could guess it and read your plan. Choose a stronger one below.</p></div></div>` : ''}
         ${minutes}
         <div class="field wide sec-head"><b>Change the password</b></div>
         ${pwField('lk-cur', 'Current password', 'current-password')}${pwField('lk-new', 'New password', 'new-password', true)}${pwField('lk-rep', 'Repeat the new password', 'new-password')}
         <div class="field wide ag-actions"><button class="btn primary" type="button" data-action="lock-change">Change password</button><button class="btn" type="button" data-action="vault-recovery">New recovery code</button><span class="spacer"></span><button class="btn ghost danger-text" type="button" data-action="lock-remove">Turn off encryption</button></div>
         <p class="field wide lock-note">For a new recovery code or to turn encryption off, fill in your current password first. Keep your recovery code somewhere safe, away from this computer: it is the only way in if you forget the password.</p>`;
      return;
    }
    $('#lockForm').innerHTML = html`${legacy ? minutes : ''}
         ${legacy ? raw('<div class="field wide sec-head"><b>Encrypt your plan</b></div>') : ''}
         ${pwField('lk-new', 'Password', 'new-password', true)}${pwField('lk-rep', 'Repeat the password', 'new-password')}
         <div class="field" style="align-content:end"><button class="btn primary" type="button" data-action="lock-set">Encrypt my plan</button></div>
         <p class="field wide lock-note">You get a recovery code too. If you forget the password and lose the recovery code, your plan can’t be opened by anyone, not even the author of this app.${legacy ? raw(' <button type="button" class="linkbtn" data-action="lock-remove">Remove the old lock</button> (needs its password in the first field).') : ''}</p>`;
  }
  // any number of minutes (0 = never), typed or picked from the common ones
  export function setLockMinutes(v) {
    const m = Math.max(0, Math.min(1440, Math.round(num(v))));
    prefs.lockMinutes = m; savePrefs();
    const el = $('#set-lockmin'); if (el) el.value = m;
    toast(m ? `The page locks after ${m} ${m === 1 ? 'minute' : 'minutes'} without activity.` : 'The page no longer locks by itself.');
  }
  document.addEventListener('change', ev => { if (ev.target.id === 'set-lockmin') setLockMinutes(ev.target.value); });
  export const LOCK_ICON = raw('<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4.5" y="10.5" width="15" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/></svg>');
  // the recovery code, once: copy it or save it as a file; the next step only goes on once you say it's kept
  function showRecovery(code, ok, intro) {
    const p = ask({
      title: 'Your recovery code',
      body: html`<p>${intro || 'If you ever forget your password, this code opens your plan instead.'} Write it down or save it somewhere safe, away from this computer, for example in a password manager. You see it only now.</p>
        <p class="rc-code" id="rcCode">${code}</p>
        <div class="ag-actions"><button type="button" class="btn small" data-action="rc-copy">Copy</button><button type="button" class="btn small" data-action="rc-save">Save as a file</button></div>
        <label class="field check rc-ok" for="rcOk"><input type="checkbox" id="rcOk"><span>I have saved my recovery code</span></label>`,
      ok: ok || 'Done', cancel: 'Cancel',
    });
    $('#askYes').disabled = true;
    return p.then(v => { $('#askYes').disabled = false; return v; });
  }
  document.addEventListener('change', ev => { if (ev.target.id === 'rcOk') $('#askYes').disabled = !ev.target.checked; });
  onAction('pw-reveal', b => { const i = b.parentNode.querySelector('input'); const show = i.type === 'password'; i.type = show ? 'text' : 'password'; b.setAttribute('aria-label', show ? 'Hide the password' : 'Show the password'); b.title = b.getAttribute('aria-label'); b.classList.toggle('on', show); });
  onAction('rc-copy', () => { const t = $('#rcCode').textContent; try { navigator.clipboard.writeText(t).then(() => toast('Recovery code copied.'), () => toast('Select the code and copy it.')); } catch (e) { toast('Select the code and copy it.'); } });
  onAction('rc-save', () => { offerFile(fileName('money-timeline-recovery-code', 'txt'), `${APP.name} recovery code\n\n${$('#rcCode').textContent}\n\nThis code opens your encrypted plan if you forget your password. Keep it safe and private.\nMade on ${fmtDate(todayIso())}.\n`, 'recovery code'); });
  onAction('vault-recovery', () => { vaultRecovery(); });
  onAction('go-password', () => { setTab('settings'); setTimeout(() => { flash($('#lockCard')); const i = $('#lk-cur'); if (i) i.focus({ preventScroll: true }); }, 80); });
  onAction('go-encrypt', () => { setTab('settings'); setTimeout(() => { flash($('#lockCard')); const i = $('#lk-new'); if (i) i.focus({ preventScroll: true }); }, 80); });
  // after the save that writes it encrypted: where old, unencrypted copies may still be
  function afterEncryptNote() {
    const notConnected = state.mode === 'local' && !HOST && !(FS.handle && FS.perm);
    const cloud = backupTargets().some(x => !(SERVER_SYNC && x.kind === 'folder')) ? raw('<p><b>Your cloud backups from before today aren’t encrypted.</b> New backups are; delete the older copies in your cloud if you want them gone.</p>') : '';
    return html`${notConnected ? raw('<p><b>Your file isn’t connected yet.</b> Until you click the save status at the top, choose Save into this file and pick this file, the file on your disk still holds the unencrypted plan.</p>') : ''}${cloud}`;
  }
  const fv = id => { const el = $('#' + id); return el ? el.value : ''; };
  async function checkNew(a, b) {
    a = a == null ? fv('lk-new') : a; b = b == null ? fv('lk-rep') : b;
    if (!a) { toast('Type a password.'); return false; }
    if (a !== b) { toast('The two passwords aren’t the same.'); return false; }
    return isWeak(a) ? confirmWeak(a) : true;
  }
  async function confirmWeak(pw) {
    const p = ask({
      title: 'This password is weak',
      body: html`<div class="weak-box">${ICON.crit}<div><b>Your plan will be easy to break into.</b><p>${weakText(pw)} Encryption is only as strong as its password.</p></div></div>
        <p>A stronger one is easy to remember: four random words, like “lamp river purple cactus”.</p>
        <label class="field check" for="weakOk"><input type="checkbox" id="weakOk"><span>I understand the risk and want to use this weak password</span></label>`,
      ok: 'Use the weak password', cancel: 'Choose a stronger one', danger: true,
    });
    $('#askYes').disabled = true;
    const y = await p;
    $('#askYes').disabled = false;
    return y;
  }
  document.addEventListener('change', ev => { if (ev.target.id === 'weakOk') $('#askYes').disabled = !ev.target.checked; });
  // the backup cards say whether backups are encrypted: redrawn as soon as that changes
  function backupCardsChanged() { renderBackupCard(); renderDriveCard(); }
  export async function lockAction(kind) {
    if (kind === 'set') {
      const pw = fv('lk-new');
      if (!(await checkNew())) return;
      const made = await MV.create(pw);
      if (!(await showRecovery(made.recovery, 'Encrypt my plan'))) { toast('Nothing changed: your plan isn’t encrypted.'); return; }
      VAULT.on = true; VAULT.key = made.key; VAULT.slots = made.slots; VAULT.weak = isWeak(pw);
      try { localStorage.removeItem(LOCK_KEY); } catch (e) { /* ignore */ }
      if (!prefs.lockMinutes) { prefs.lockMinutes = 15; savePrefs(); }
      await bkReseal();
      await resealFiles(VAULT.key);   // the receipts too
      state.nextLabel = 'Encrypted the plan with a password';
      persistLocal();
      clearTimeout(FS.timer); FS.timer = null; await flushSave();   // the encrypted plan is stored before the old copies can go
      renderLockForm(); render(); backupCardsChanged();
      const purged = await vaultPurgeOld();
      const note = String(afterEncryptNote());
      if (note) ask({ title: 'Encrypted', body: note, cancel: false });
      else toast('Your plan is encrypted. It locks when it opens and after 15 minutes without activity.' + purged);
    } else if (kind === 'change') {
      if (VAULT.on) {
        if (!(await MV.checkPassword(VAULT.slots, fv('lk-cur')))) { toast('The current password isn’t right.'); return; }
        const pw = fv('lk-new');
        if (!(await checkNew())) return;
        VAULT.slots = await MV.setPassword(VAULT.key, VAULT.slots, pw);
        VAULT.weak = isWeak(pw);
        FS.rev++; persistLocal();
        renderLockForm(); render();
        toast(VAULT.weak ? 'Password changed. It is weak: change it to a stronger one soon.' : 'Password changed. Your recovery code still works.');
      }
    } else if (kind === 'remove') {
      if (VAULT.on) {
        if (!(await MV.checkPassword(VAULT.slots, fv('lk-cur')))) { toast('Type your current password to turn encryption off.'); return; }
        const y = await ask({ title: 'Turn off encryption?', body: raw('<p>Your plan will be stored without encryption again: anyone who gets the file, a backup or this browser’s storage can read your numbers. The page stops asking for a password.</p>'), ok: 'Turn off encryption', danger: true });
        if (!y) return;
        for (const tg of localTargets()) { try { tg.sec = await bkSecrets(tg); tg.sealed = null; } catch (e) { /* stays */ } }
        bkSave();
        await resealFiles(null);   // the receipts readable again, while the key is still here
        VAULT.on = false; VAULT.key = null; VAULT.slots = null; VAULT.weak = false;
        state.nextLabel = 'Turned off encryption';
        FS.rev++; persistLocal();
        renderLockForm(); render(); backupCardsChanged();
        toast('Encryption is off.');
      } else {
        if (!(await checkPassword(fv('lk-new')))) { toast('Type the old lock’s password in the first field to remove it.'); return; }
        try { localStorage.removeItem(LOCK_KEY); } catch (e) { /* ignore */ }
        renderLockForm(); render();
        toast('The old lock is removed.');
      }
    }
  }
  async function vaultRecovery() {
    if (!VAULT.on) return;
    if (!(await MV.checkPassword(VAULT.slots, fv('lk-cur')))) { toast('Type your current password first.'); return; }
    const nr = await MV.newRecovery(VAULT.key, VAULT.slots);
    if (!(await showRecovery(nr.recovery, 'Use the new code', 'Your old recovery code stops working.'))) { toast('Nothing changed: your old recovery code still works.'); return; }
    VAULT.slots = nr.slots;
    FS.rev++; persistLocal();
    toast('New recovery code saved with your plan.');
  }
  // opened with the recovery code: ask for a new password straight away
  export async function recoveryUsed() {
    const y = await ask({ title: 'Choose a new password', body: html`<p>You opened your plan with the recovery code. Choose a new password now; the recovery code keeps working.</p><div class="prefs set-grid">${pwField('rc-new', 'New password', 'new-password', true)}${pwField('rc-rep', 'Repeat it', 'new-password')}</div>`, ok: 'Save the new password', cancel: 'Later' });
    if (!y) return;
    const a = fv('rc-new');
    if (!(await checkNew(a, fv('rc-rep')))) { toast('No new password yet. Choose one under Settings, Password and encryption.'); return; }
    VAULT.slots = await MV.setPassword(VAULT.key, VAULT.slots, a);
    VAULT.weak = isWeak(a);
    FS.rev++; persistLocal();
    render();
    toast('New password saved.');
  }
  // an encrypted backup file: ask for its password (it can be another one than today's)
  export async function openSealedFile(env, name) {
    for (let tries = 0; tries < 5; tries++) {
      const y = await ask({ title: `“${name}” is encrypted`, body: html`<p>Type the password this backup was made with, or its recovery code.</p>${pwField('imp-pw', 'Password', 'current-password')}${tries ? raw('<p class="form-error">That isn’t the password of this backup.</p>') : ''}`, ok: 'Open' });
      if (!y) return null;
      try { return (await MV.unlock(env, fv('imp-pw'))).plan; } catch (e) { if (e.code === 'damaged') { toast('The password is right, but the file is damaged.'); return null; } }
    }
    return null;
  }
  // the server keeps every saved version: the ones from before encryption can be removed
  async function vaultPurgeOld() {
    if (!HOST || typeof HOST.purgeUnencrypted !== 'function') return '';
    const y = await ask({ title: 'Remove the unencrypted copies?', body: html`<p>${HOST.name} still has the versions it saved before you turned on encryption${HOST.backup ? ', and the daily copies in its backup folder' : ''}. Remove them, so only encrypted copies are left?</p>`, ok: 'Remove them', cancel: 'Keep them' });
    if (!y) return '';
    try { const r = await HOST.purgeUnencrypted(), n = r && r.removed != null ? r.removed : 0; return ` Removed ${n} unencrypted older ${n === 1 ? 'copy' : 'copies'}.`; } catch (e) { return ' Couldn’t remove the older unencrypted copies.'; }
  }

