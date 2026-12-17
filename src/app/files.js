  import { E } from './core.js';
  import { HOST, VAULT } from './storage.js';
  /* ---------- files: receipts and other files that belong to the plan, kept next to it ----------
     A receipt is a photo (made smaller here and saved as a JPEG) or a PDF. The plan keeps only its id
     (item.purchase.files); the file itself is a record in this browser's IndexedDB, database 'money-timeline-files'. That
     works the same in the page file, with the fileServer and in the phone app. With the fileServer (its page has
     MoneyTimelineHost.putFile) every file is also stored there (/api/files/<id>), so your other devices see it.
     A record, the same everywhere (IndexedDB, the fileServer, a backup, a cloud copy):
       { id, at, name, type, size, data }                  data: the file in base64; type image/jpeg or application/pdf
       { id, at, encrypted: true, v: 1, iv, data }         with a password: name, type and the file, encrypted with the
                                                           plan's own key (AES-256-GCM), so the password opens both
     To copy every file somewhere (a cloud backup): listFiles() for the ids, getRecord(id) for what to storeRecord (encrypted
     when the plan is), putRecord(record) to bring one back. */
  const FILE_DB = 'money-timeline-files';
  const FILE_STORE = 'files';
  const FILE_TYPES = ['image/jpeg', 'application/pdf'];
  const MAX_PDF = 5 * 1024 * 1024, MAX_PHOTO = 30 * 1024 * 1024, PHOTO_SIDE = 1600, PHOTO_QUALITY = 0.8;
  const FILE_AAD = new TextEncoder().encode('money-timeline-file-v1');
  const fileUserError = msg => Object.assign(new Error(msg), { user: true });
  const newFileId = () => 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

  /* ----- IndexedDB ----- */
  let fileDbOpen = null;
  function fileDb() {
    if (!fileDbOpen) fileDbOpen = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') { reject(new Error('no storage')); return; }
      const r = indexedDB.open(FILE_DB, 1);
      r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(FILE_STORE)) r.result.createObjectStore(FILE_STORE, { keyPath: 'id' }); };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => { fileDbOpen = null; reject(r.error || new Error('storage unavailable')); };
    });
    return fileDbOpen;
  }
  async function fileRun(mode, fn) {
    const db = await fileDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(FILE_STORE, mode), req = fn(tx.objectStore(FILE_STORE));
      tx.oncomplete = () => resolve(req && req.result);
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('storage error'));
    });
  }
  const fileLocalGet = id => fileRun('readonly', s => s.get(id)).then(r => r || null);
  const fileLocalPut = rec => fileRun('readwrite', s => s.put(rec));
  const fileLocalDelete = id => fileRun('readwrite', s => s.delete(id));
  const fileLocalAll = () => fileRun('readonly', s => s.getAll()).then(r => r || []);
  const fileServer = () => HOST && typeof HOST.putFile === 'function' ? HOST : null;

  /* ----- bytes, base64 and encryption ----- */
  function fileB64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
  function fileUnB64(s) { const bin = atob(String(s)), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); return u8; }
  // what is stored, without the parts only this browser needs (pending: not on the server yet)
  const bareRecord = rec => { const r = Object.assign({}, rec); delete r.pending; return r; };
  // a record as it should be: a good id, and either an encrypted body or a file of a known type
  function okRecord(r) {
    if (!r || typeof r !== 'object' || Array.isArray(r) || typeof r.id !== 'string' || !E.FILE_ID_RE.test(r.id) || typeof r.data !== 'string' || !r.data) return false;
    if (r.encrypted === true) return typeof r.iv === 'string' && !!r.iv;
    return FILE_TYPES.includes(r.type) && Number.isFinite(+r.size);
  }
  // plain -> stored: encrypted with `key` (the plan's key) when there is one. Inside: 4 bytes with the length of the
  // details (JSON: name, type, size), the details, then the file.
  async function sealFile(rec, key) {
    if (!key) return { id: rec.id, at: rec.at, name: rec.name, type: rec.type, size: rec.size, data: rec.data };
    const meta = new TextEncoder().encode(JSON.stringify({ name: rec.name, type: rec.type, size: rec.size })), body = fileUnB64(rec.data);
    const packed = new Uint8Array(4 + meta.length + body.length);
    new DataView(packed.buffer).setUint32(0, meta.length);
    packed.set(meta, 4); packed.set(body, 4 + meta.length);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: FILE_AAD }, key, packed));
    return { id: rec.id, at: rec.at, encrypted: true, v: 1, iv: fileB64(iv), data: fileB64(data) };
  }
  // stored -> plain, or null when it can't be read here (encrypted with a key this page doesn't have)
  async function unsealFile(rec, key) {
    if (!rec) return null;
    if (rec.encrypted !== true) return { id: rec.id, at: rec.at, name: rec.name, type: rec.type, size: rec.size, data: rec.data };
    if (!key) return null;
    try {
      const packed = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fileUnB64(rec.iv), additionalData: FILE_AAD }, key, fileUnB64(rec.data)));
      const n = new DataView(packed.buffer).getUint32(0), meta = JSON.parse(new TextDecoder().decode(packed.subarray(4, 4 + n)));
      return { id: rec.id, at: rec.at, name: meta.name, type: meta.type, size: meta.size, data: fileB64(packed.subarray(4 + n)) };
    } catch (e) { return null; }
  }
  const fileKey = () => VAULT.on && VAULT.key ? VAULT.key : null;

  /* ----- making a file ready: photos smaller, PDFs as they are, nothing else ----- */
  const fileMb = n => (Math.round(n / 104857.6) / 10).toLocaleString() + ' MB';
  const isPdfBytes = u8 => u8.length > 4 && u8[0] === 0x25 && u8[1] === 0x50 && u8[2] === 0x44 && u8[3] === 0x46;   // %PDF
  const receiptJpgName = name => (String(name || 'receipt').replace(/\.[A-Za-z0-9]{1,5}$/, '') || 'receipt') + '.jpg';
  // a photo at most 1600 pixels on its longest side, as a JPEG (quality 0.8): a phone photo of 4 MB becomes about
  // 250 KB. Drawing it again also leaves out what the camera wrote in it (such as where the photo was taken).
  async function shrinkPhoto(file) {
    let src = null, url = '';
    try {
      try { src = typeof createImageBitmap === 'function' ? await createImageBitmap(file, { imageOrientation: 'from-image' }) : null; } catch (e) { src = null; }
      if (!src) { url = URL.createObjectURL(file); const img = new Image(); img.src = url; await img.decode(); src = img; }
      const w0 = src.naturalWidth || src.width, h0 = src.naturalHeight || src.height;
      if (!w0 || !h0) throw new Error('empty');
      const k = Math.min(1, PHOTO_SIDE / Math.max(w0, h0)), w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
      const cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      const g = cv.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);   // a see-through PNG gets a white background, not black
      g.drawImage(src, 0, 0, w, h);
      const blob = await new Promise(res => cv.toBlob(res, 'image/jpeg', PHOTO_QUALITY));
      if (!blob) throw new Error('no jpeg');
      return new Uint8Array(await blob.arrayBuffer());
    } catch (e) {
      throw fileUserError('This photo can’t be read here. Use a JPEG or PNG photo, or a PDF.');
    } finally {
      if (url) URL.revokeObjectURL(url);
      if (src && typeof src.close === 'function') src.close();
    }
  }
  async function prepareFile(file) {
    const type = String(file.type || '').toLowerCase(), name = String(file.name || '').slice(0, 120);
    if (type === 'application/pdf' || (!type && /\.pdf$/i.test(name))) {
      if (file.size > MAX_PDF) throw fileUserError(`This PDF is ${fileMb(file.size)}; a PDF can be up to 5 MB.`);
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!isPdfBytes(bytes)) throw fileUserError('This file isn’t a PDF that can be opened.');
      return { name: name || 'receipt.pdf', type: 'application/pdf', bytes };
    }
    if (type.startsWith('image/') || (!type && /\.(jpe?g|png|webp|gif|bmp|heic|heif|avif)$/i.test(name))) {
      if (file.size > MAX_PHOTO) throw fileUserError(`This photo is ${fileMb(file.size)}; a photo can be up to 30 MB.`);
      return { name: receiptJpgName(name), type: 'image/jpeg', bytes: await shrinkPhoto(file) };
    }
    throw fileUserError('Only photos and PDF files can be added as a receipt.');
  }

  /* ----- the files themselves ----- */
  // store a record (already as it is stored: encrypted or not) here and, with the server, there too
  async function storeRecord(rec) {
    try { await fileLocalPut(Object.assign({}, rec, fileServer() ? { pending: true } : {})); }
    catch (e) { throw fileUserError(e && e.name === 'QuotaExceededError' ? 'There is no room left in this browser’s storage for the receipt.' : 'The receipt couldn’t be saved in this browser.'); }
    const s = fileServer();
    if (s) { try { await s.putFile(rec.id, bareRecord(rec)); await fileLocalPut(bareRecord(rec)); } catch (e) { /* stays pending: sent again on the next start (sendPendingFiles) */ } }
  }
  // a file chosen by you (input type="file"): checked, made smaller when it is a photo, stored. Returns its details.
  export async function addFile(file) {
    const f = await prepareFile(file);
    const rec = { id: newFileId(), at: new Date().toISOString(), name: f.name, type: f.type, size: f.bytes.length, data: fileB64(f.bytes) };
    await storeRecord(await sealFile(rec, fileKey()));
    return { id: rec.id, name: rec.name, type: rec.type, size: rec.size, at: rec.at };
  }
  // the stored record: from this browser, or else from the server (and kept here from then on)
  export async function getRecord(id) {
    if (!E.FILE_ID_RE.test(String(id))) return null;
    let rec = null;
    try { rec = await fileLocalGet(id); } catch (e) { rec = null; }
    if (rec) return bareRecord(rec);
    const s = fileServer();
    if (s && typeof s.getFile === 'function') {
      try { rec = await s.getFile(id); } catch (e) { rec = null; }
      if (okRecord(rec) && rec.id === id) { try { await fileLocalPut(rec); } catch (e) { /* only not kept here */ } return rec; }
    }
    return null;
  }
  // a file to show: { id, name, type, size, at, blob }, or { id, locked: true } when it is encrypted with another
  // password, or null when it isn't here (removed, or another device never sent it)
  export async function getFile(id) {
    const rec = await getRecord(id);
    if (!rec) return null;
    const p = await unsealFile(rec, fileKey());
    if (!p) return { id, locked: true };
    return { id, name: p.name, type: p.type, size: p.size, at: p.at, blob: new Blob([fileUnB64(p.data)], { type: p.type }) };
  }
  // every file: { id, at, size, encrypted, pending } (this browser's, plus the server's)
  async function listFiles() {
    const out = new Map();
    try { (await fileLocalAll()).forEach(r => out.set(r.id, { id: r.id, at: r.at || '', size: r.encrypted ? null : r.size, encrypted: r.encrypted === true, pending: !!r.pending })); } catch (e) { /* no storage here */ }
    const s = fileServer();
    if (s && typeof s.listFiles === 'function') { try { (await s.listFiles()).forEach(r => { if (r && E.FILE_ID_RE.test(String(r.id)) && !out.has(r.id)) out.set(r.id, { id: r.id, at: r.at || '', size: null, encrypted: null, pending: false }); }); } catch (e) { /* offline */ } }
    return Array.from(out.values()).sort((a, b) => String(a.at).localeCompare(String(b.at)));
  }
  export async function deleteFile(id) {
    if (!E.FILE_ID_RE.test(String(id))) return;
    try { await fileLocalDelete(id); } catch (e) { /* not here */ }
    const s = fileServer();
    if (s && typeof s.deleteFile === 'function') { try { await s.deleteFile(id); } catch (e) { /* tried */ } }
  }
  // put back a record from elsewhere (a backup, a cloud copy): as it is when encrypted, or encrypted now when a
  // password is set
  async function putRecord(rec) {
    if (!okRecord(rec)) return false;
    const clean = rec.encrypted ? { id: rec.id, at: String(rec.at || ''), encrypted: true, v: 1, iv: rec.iv, data: rec.data } : { id: rec.id, at: String(rec.at || new Date().toISOString()), name: String(rec.name || 'receipt').slice(0, 120), type: rec.type, size: +rec.size, data: rec.data };
    await storeRecord(clean.encrypted ? clean : await sealFile(clean, fileKey()));
    return true;
  }

  /* ----- in a backup ----- */
  // the files of these ids, readable, for a backup file (the backup as a whole is encrypted when the plan is)
  export async function exportFiles(ids) {
    const out = [];
    for (const id of ids) {
      const rec = await getRecord(id), p = rec && await unsealFile(rec, fileKey());
      if (p) out.push(p);
    }
    return out;
  }
  // the files in a backup, put back; returns how many
  export async function importFiles(list) {
    let n = 0;
    for (const r of Array.isArray(list) ? list.slice(0, 2000) : []) { try { if (await putRecord(r)) n++; } catch (e) { /* the next one */ } }
    return n;
  }
  // how much space the files of these ids take (plain size: what a backup would hold)
  export async function filesSize(ids) {
    let n = 0;
    for (const id of ids) { const rec = await getRecord(id); if (rec) n += rec.encrypted ? Math.round(rec.data.length * 0.75) : +rec.size || 0; }
    return n;
  }

  /* ----- a password set or removed: every file follows ----- */
  // read with the key the page has now, store with `toKey` (null: not encrypted)
  export async function resealFiles(toKey) {
    let n = 0;
    for (const { id } of await listFiles()) {   // also the ones only the server has
      const r = await getRecord(id);
      if (!r) continue;
      const p = await unsealFile(r, fileKey());
      if (!p) continue;   // encrypted with a key that isn't this plan's: left as it is
      if (!!r.encrypted === !!toKey) continue;
      try { await storeRecord(await sealFile(p, toKey)); n++; } catch (e) { /* the next one */ }
    }
    return n;
  }
  // files that didn't reach the server (offline at the time): sent again
  export async function sendPendingFiles() {
    const s = fileServer();
    if (!s) return;
    let recs = [];
    try { recs = (await fileLocalAll()).filter(r => r.pending); } catch (e) { return; }
    for (const r of recs) { try { await s.putFile(r.id, bareRecord(r)); await fileLocalPut(bareRecord(r)); } catch (e) { return; } }
  }
