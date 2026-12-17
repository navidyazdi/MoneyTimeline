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
  window.MoneyTimelineHost = {
    name: 'this phone',
    about: 'this phone’s own storage; nothing is sent anywhere. Download a backup now and then: if you remove the app, the plan goes with it',
    phone: true,
    installable: !native,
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
