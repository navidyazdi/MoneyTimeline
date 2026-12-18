// Host adapter for the phone app: the Android app (Capacitor) and the iPhone web app (added to the home screen).
// The plan lives in this phone's own storage (IndexedDB) and is never sent anywhere. Only in dist/pwa (scripts/build.mjs).
(function () {
  const native = !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform());
  const DB = 'money-timeline', STORE = 'plan', KEY = 'main';
  let opened = null;
  function open() {
    if (!opened) opened = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => { opened = null; reject(req.error || new Error('storage unavailable')); };
    });
    return opened;
  }
  async function run(mode, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode), req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req && req.result);
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('storage error'));
    });
  }
  // ask the browser not to clear this storage when the phone runs low on space (Android grants it; iPhone keeps a home screen app's storage)
  let askedPersist = false;
  function keep() {
    if (askedPersist || !navigator.storage || typeof navigator.storage.persist !== 'function') return;
    askedPersist = true;
    navigator.storage.persist().catch(() => { /* fine: it stays best effort */ });
  }
  const typeOf = name => name.endsWith('.csv') ? 'text/csv' : name.endsWith('.html') ? 'text/html' : name.endsWith('.pdf') ? 'application/pdf' : /\.jpe?g$/.test(name) ? 'image/jpeg' : 'application/json';
  // a receipt (a Blob) goes to the share sheet as it is; Capacitor's Filesystem takes it in base64
  const blobB64 = blob => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, '')); r.onerror = () => reject(r.error); r.readAsDataURL(blob); });
  /* ---------- Google Drive backup in the web app (0.42) ----------
     The Android app signs in through the phone (GoogleDrivePlugin). The web app on an iPhone (or any browser) uses
     Google's sign-in for web pages: the page goes to Google and Google sends it back with a token for one hour, for
     Drive's hidden app folder only. Going there and back works in an iPhone home screen app, where pop-up windows
     don't. It is the same app folder as the Android app's (one Google Cloud project), so a backup moves between them.
     The token is kept for this session only (sessionStorage), never on disk. The build fills in the web client's id
     (GOOGLE_WEB_CLIENT_ID, docs/google-drive-backup.md); without it there is no Google Drive backup on the web. */
  const GOOGLE_ID = '__GOOGLE_WEB_CLIENT_ID__';
  const G_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
  const G_KEY = 'money-timeline-google';
  const gRead = () => { try { const v = JSON.parse(sessionStorage.getItem(G_KEY) || 'null'); return v && typeof v === 'object' ? v : {}; } catch (e) { return {}; } };
  const gWrite = v => { try { sessionStorage.setItem(G_KEY, JSON.stringify(v)); } catch (e) { /* no session storage: sign in again next time */ } };
  // the address Google sends the page back to: the app's own, as registered with Google (without index.html)
  const backTo = () => location.origin + location.pathname.replace(/index\.html$/, '');
  // back from Google: the answer is in the address (#access_token=…&state=…). It is taken out before the app reads
  // its own #page from the address, and the page you were on comes back.
  let gBack = null;
  (function cameBack() {
    let p;
    try { p = new URLSearchParams(location.hash.slice(1)); } catch (e) { return; }
    if (!p.get('state') || !(p.get('access_token') || p.get('error'))) return;
    const s = gRead();
    try { history.replaceState(null, '', location.pathname + location.search + (s.hash || '')); } catch (e) { location.hash = s.hash || ''; }
    if (!s.state || p.get('state') !== s.state) { gWrite({}); gBack = { then: '', error: 'FAILED' }; return; }
    const granted = (p.get('scope') || '').split(' ').includes(G_SCOPE);
    if (p.get('access_token') && granted) {
      gWrite({ token: p.get('access_token'), exp: Date.now() + Math.max(60, (+p.get('expires_in') || 3600) - 120) * 1000 });
      gBack = { then: s.then || 'signin' };
    } else {
      gWrite({});
      gBack = { then: s.then || 'signin', error: p.get('error') === 'access_denied' ? 'CANCELED' : p.get('access_token') ? 'NO_ACCESS' : 'FAILED' };
    }
  })();
  const fail = (code, msg) => Object.assign(new Error(msg), { code });
  // the same calls as the Android app's GoogleDrive plugin, plus `web` and what to do now that we are back
  const google = !native && /^[\w.-]+\.apps\.googleusercontent\.com$/.test(GOOGLE_ID) ? {
    web: true,
    // once, after coming back from Google: { then: 'signin' | 'backup' | 'restore', error? }
    cameBack() { const b = gBack; gBack = null; return b; },
    // o: { interactive, email, then (what to do once back), beforeLeave (save the plan first) }
    async authorize(o) {
      o = o || {};
      const s = gRead();
      if (s.token && s.exp > Date.now()) return { accessToken: s.token, scopes: G_SCOPE };
      if (!o.interactive) throw fail('TAP', 'Google asks you to confirm it’s you.');
      if (navigator.onLine === false) throw fail('OFFLINE', 'No internet connection.');
      const state = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
      if (o.beforeLeave) { try { await o.beforeLeave(); } catch (e) { /* the plan is kept in this browser all the same */ } }
      gWrite({ state, then: o.then || 'signin', hash: location.hash });
      const q = new URLSearchParams({ client_id: GOOGLE_ID, redirect_uri: backTo(), response_type: 'token', scope: G_SCOPE, state, include_granted_scopes: 'true' });
      if (o.email) q.set('login_hint', o.email); else q.set('prompt', 'select_account');
      location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + q.toString());
      return new Promise(() => { /* the page goes to Google and comes back */ });
    },
    async clearToken() { gWrite({}); },
    async signOut(o) {
      const t = (o && o.token) || gRead().token;
      gWrite({});
      if (t) { try { await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'token=' + encodeURIComponent(t) }); } catch (e) { /* removed here all the same */ } }
      return { revoked: !!t };
    },
  } : null;

  window.MoneyTimelineHost = {
    name: 'this phone',
    about: 'this phone’s own storage; nothing is sent anywhere. Download a backup now and then: if you remove the app, the plan goes with it',
    phone: true,
    installable: !native,
    google,
    async load() {
      const v = await run('readonly', s => s.get(KEY));
      return v ? JSON.parse(v) : null;
    },
    async save(data) {
      keep();
      const old = await run('readonly', s => s.get(KEY));
      const prev = old ? JSON.parse(old) : null;
      // a save on top of a newer one from another window is refused, like on the server
      if (prev && prev.savedAt && data.baseSavedAt && prev.savedAt !== data.baseSavedAt) throw Object.assign(new Error('changed elsewhere'), { conflict: true });
      const body = Object.assign({}, data); delete body.baseSavedAt;
      await run('readwrite', s => s.put(JSON.stringify(body), KEY));
    },
    // a backup, a spreadsheet or a page: the phone's share sheet (save to Files, Drive, send it), or a normal download
    async download(filename, data) {
      const P = native ? window.Capacitor.Plugins : null;
      if (P && P.Filesystem && P.Share) {
        const f = data instanceof Blob ? await P.Filesystem.writeFile({ path: filename, data: await blobB64(data), directory: 'CACHE' }) : await P.Filesystem.writeFile({ path: filename, data, directory: 'CACHE', encoding: 'utf8' });
        try { await P.Share.share({ title: filename, files: [f.uri] }); } catch (e) { return false; }   // closed without choosing: nothing to say
        return true;
      }
      const file = typeof File === 'function' ? new File([data], filename, { type: typeOf(filename) }) : null;
      if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: filename }); return true; } catch (e) { if (e && e.name === 'AbortError') return false; }
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type: typeOf(filename) }));
      a.download = filename; document.body.appendChild(a); a.click(); a.remove();
      return true;
    },
  };
  // the iPhone web app works without a connection: a small service worker keeps the page (not in the Android app, which has it built in)
  if (!native && 'serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { /* works online only: fine */ });
})();
