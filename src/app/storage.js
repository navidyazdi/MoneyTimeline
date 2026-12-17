  import { $, DATE_RE, E, MQ, PAGE_SNAPSHOT, html, raw, uid } from './core.js';
  import { APP_VERSION, KINDS } from './info.js';
  import { normSettings, settings, state } from './state.js';
  import { render } from './overview.js';
  import { SC_COLORS, nextScColor, renderChanges, whenText } from './editor.js';
  import { ask, toast } from './actions.js';
  import { backupChanged, backupPending, backupStatusRows, backupTargets, flushBackupSoon, serverSyncSoon } from './cloud-ui.js';
  /* ---------- plans, scenarios and what gets saved ---------- */
  // only items the app knows, with an id of plain characters: ids end up in the page (found in a review, 2026-11-05:
  // a backup with an id like x"><img onerror=…> could run script)
  const safeId = id => String(id).replace(/[^\w.:-]/g, '_').slice(0, 100);
  // a purchase's details are checked too: only a one-time item can be a purchase (engine.js: normPurchase)
  const cleanPurchase = x => {
    if (!('purchase' in x)) return x;
    const p = x.kind === 'once' ? E.normPurchase(x.purchase) : null, y = Object.assign({}, x);
    if (p) y.purchase = p; else delete y.purchase;
    return y;
  };
  const cleanItems = arr => Array.isArray(arr) ? arr.filter(x => x && typeof x === 'object' && KINDS[x.kind] && x.id).map(x => cleanPurchase(safeId(x.id) === x.id ? x : Object.assign({}, x, { id: safeId(x.id) }))) : [];
  const clone = o => JSON.parse(JSON.stringify(o));
  const normRule = r => { if (!('tag' in r)) return r; const y = Object.assign({}, r), g = E.normTag(r.tag); if (g) y.tag = g; else delete y.tag; return y; };
  // Everything that is saved: the main plan, the scenarios and imported bank transactions
  // Every change to the plan's data (what is saved) goes through here: one place that changes it, so you can see who
  // changes what (scripts/modules.mjs refuses state.items = …, state.txns.push(…) and the like in other parts).
  // updatePlan({ txns: state.txns.concat(add) }); saving and drawing again stay with the caller, as before.
  const PLAN_FIELDS = ['items', 'scenarios', 'txns', 'rules', 'recurIgnore', 'people', 'notes', 'banners', 'dashboards', 'bookmarks', 'settingsDoc', 'mainStash', 'active'];
  export function updatePlan(changes) {
    for (const k of Object.keys(changes)) {
      if (!PLAN_FIELDS.includes(k)) throw new Error(`updatePlan: ${k} isn't part of the plan's data`);
      state[k] = changes[k];
    }
  }
  export function planPayload() {
    const live = { settings: settings(), items: state.items };
    const main = state.active === 'main' ? live : (state.mainStash || live);
    const scenarios = state.scenarios.map(s => s.id === state.active ? { id: s.id, name: s.name, color: s.color, settings: live.settings, items: live.items } : { id: s.id, name: s.name, color: s.color, settings: normSettings(s.settings), items: s.items });
    return { app: 'money-timeline', version: 2, appVersion: APP_VERSION, settings: normSettings(main.settings), items: main.items, scenarios, actuals: { txns: state.txns, rules: state.rules, ignore: state.recurIgnore }, people: state.people, notes: state.notes, banners: state.banners, dashboards: state.dashboards, bookmarks: state.bookmarks, log: state.log };
  }
  export function applyPayload(d) {
    state.people = E.normPeople(d.people);
    state.notes = E.normNotes(d.notes);
    state.banners = E.normBanners(d.banners);
    state.dashboards = MQ.normDashboards(d.dashboards);
    state.bookmarks = E.normBookmarks(d.bookmarks);
    state.settingsDoc = d.settings && typeof d.settings === 'object' ? d.settings : null;
    state.items = cleanItems(d.items);
    state.scenarios = Array.isArray(d.scenarios) ? d.scenarios.filter(s => s && s.id && s.name).map(s => ({ id: safeId(s.id), name: String(s.name).slice(0, 60), color: SC_COLORS[s.color] ? s.color : undefined, settings: s.settings || null, items: cleanItems(s.items) })) : [];
    state.scenarios.forEach(s => { if (!s.color) s.color = nextScColor(); });   // older files have no scenario colors yet
    state.active = 'main'; state.mainStash = null;
    if (state.compareWith && state.compareWith !== 'main' && !state.scenarios.some(s => s.id === state.compareWith)) state.compareWith = '';
    const a = d.actuals && typeof d.actuals === 'object' ? d.actuals : {};
    // notes, tags, splits and To review (0.38) checked; a transaction without them stays exactly as it was
    state.txns = Array.isArray(a.txns) ? a.txns.filter(x => x && DATE_RE.test(x.date || '') && Number.isFinite(+x.amount)).map(E.normTxn) : [];
    state.recurIgnore = Array.isArray(a.ignore) ? a.ignore.filter(x => typeof x === 'string').slice(0, 500) : [];   // regular payments you waved away
    // a rule needs a category and at least one condition: a word, money in or out, or an amount
    // (0.38: a rule can add a tag too)
    state.rules = Array.isArray(a.rules) ? a.rules.filter(r => r && r.cat && (String(r.word || '').trim() || r.dir || (r.min !== undefined && r.min !== '') || (r.max !== undefined && r.max !== ''))).map(normRule) : [];
  }
  export function planOf(id) {
    if (id === state.active) return { settings: state.settingsDoc, items: state.items };
    if (id === 'main') return state.mainStash;
    return state.scenarios.find(s => s.id === id) || null;
  }
  export const planName = id => id === 'main' ? 'Main plan' : ((state.scenarios.find(s => s.id === id) || {}).name || 'Scenario');
  export function switchPlan(id) {
    if (id === state.active) return;
    const target = planOf(id);
    if (!target) return;
    const live = { settings: state.settingsDoc, items: state.items };
    if (state.active === 'main') state.mainStash = live;
    else { const s = state.scenarios.find(x => x.id === state.active); if (s) { s.settings = live.settings; s.items = live.items; } }
    state.settingsDoc = target.settings;
    state.items = target.items.slice();
    state.active = id;
    if (id === 'main') state.mainStash = null;
    if (state.compareWith === id) state.compareWith = '';
    render();
  }
  export function newScenario(name) {
    const s = { id: 'sc' + uid(), name: (name || 'Scenario ' + (state.scenarios.length + 1)).slice(0, 60), color: nextScColor(), settings: clone(state.settingsDoc || settings()), items: clone(state.items) };
    state.scenarios.push(s);
    const from = state.active;
    switchPlan(s.id);
    if (!state.compareWith) state.compareWith = from;
    persistLocal();
    render();
  }

  /* ---------- persistence ---------- */
  export function upsertItem(item) {
    const i = state.items.findIndex(x => x.id === item.id);
    if (i >= 0) state.items[i] = item; else state.items.push(item);
    render();
    persistLocal();
  }
  export function removeItem(id) {
    state.items = state.items.filter(x => x.id !== id);
    render();
    persistLocal();
  }
  let settingsTimer = null;
  export function saveSettings(patch) {
    state.settingsDoc = Object.assign({}, settings(), patch, { example: false });
    render();
    clearTimeout(settingsTimer);
    settingsTimer = setTimeout(persistLocal, 450);
  }
  export function replaceAll(newSettings, newItems) {
    state.items = newItems.slice();
    state.settingsDoc = newSettings;
    render();
    persistLocal();
  }

  // A host app (for example a small local server) can take over loading and saving by defining, before this page loads:
  //   window.MoneyTimelineHost = { name: 'My app', load: async () => data | null, save: async data => {} }
  // `data` has the same shape as the JSON block at the end of this file.
  export const HOST = window.MoneyTimelineHost && typeof window.MoneyTimelineHost.save === 'function' ? window.MoneyTimelineHost : null;

  /* ----- save into this file (File System Access, Edge/Chrome) ----- */
  export const FS = { supported: !HOST && typeof window.showOpenFilePicker === 'function', handle: null, perm: false, rev: 0, savedRev: 0, saving: false, err: '', fileId: null, knownAt: '', savedAt: '', timer: null };
  const DATA_TAG = '<scr' + 'ipt type="application/json" id="mt-data">';   // html-check-ignore
  const DATA_END = '</scr' + 'ipt>';   // html-check-ignore
  const fsDirty = () => FS.rev !== FS.savedRev;
  const saveAhead = () => FS.saving || !!FS.timer;
  function queueSave(ms) { clearTimeout(FS.timer); FS.timer = setTimeout(() => { FS.timer = null; flushSave(); }, ms); }
  // a save that never answers (a lost connection, storage that hangs) ends as "Couldn't save" instead of spinning forever
  const SAVE_TIMEOUT = 20000;
  const inTime = (p, ms) => Promise.race([p, new Promise((res, rej) => setTimeout(() => rej(Object.assign(new Error('timeout'), { timeout: true })), ms))]);
  /* ----- encryption: with a password, the plan is only ever stored encrypted (see vault.js) ----- */
  export const MV = window.MTVault;
  export const VAULT = { on: false, key: null, slots: null, weak: false };   // weak: worked out from the password you typed, never stored
  // what gets stored: the plan, or the plan encrypted with your password (fileId and savedAt stay readable for the conflict checks)
  export async function sealed(obj, at) { return VAULT.on ? MV.seal(VAULT.key, VAULT.slots, obj, { fileId: FS.fileId, savedAt: at, appVersion: APP_VERSION }) : obj; }
  const fileBody = async at => JSON.stringify(await sealed(Object.assign(planPayload(), { fileId: FS.fileId, savedAt: at }), at)).replace(/</g, '\\u003c');
  /* ----- change history: every saved change becomes an event (see engine.js) ----- */
  let logBase = null;   // the plan as of the last recorded event
  const LOG_MAX = 200, LOG_MAX_CHARS = 400000;
  // the change history records changes from here on (after loading, or a restore that starts it again)
  export function startRecording() { logBase = E.flattenPlan(planPayload()); }
  export function recordChange() {
    if (!logBase) return;
    const now = E.flattenPlan(planPayload());
    const ch = E.diffPlans(logBase, now);
    const label = state.nextLabel;
    state.nextLabel = null;
    logBase = now;
    if (!ch.length) return;
    const ev = { id: uid(), at: new Date().toISOString(), text: label || E.describeChanges(ch, now), ch };
    if (label) ev.label = true;
    if (state.nextKind) ev.kind = state.nextKind;   // 'undo', 'redo' or 'restore'
    state.nextKind = null;
    state.log = E.addEvent(state.log, ev, LOG_MAX, now);
    // keep the saved file small: the oldest events go first
    while (state.log.length > 1 && JSON.stringify(state.log).length > LOG_MAX_CHARS) state.log.shift();
  }
  // after an undo or restore, stay in the scenario you were looking at, if it still exists (bug found 2026-10-21)
  export function stayIn(id) { if (id && id !== 'main' && state.scenarios.some(s => s.id === id)) switchPlan(id); }
  // bring the plan back to how it was right after event `index` (-1: before the first one); saved as a new event
  // the history's buttons name a change by its id: its place moves when the oldest change is let go, which can happen
  // in the recordChange() just before (found in a review, 2026-11-05: Undo then undid the change after the one clicked)
  export const logIndex = id => state.log.findIndex(e => e.id === id);
  export function restoreTo(index, label, kind) {
    const ev = typeof index === 'object' ? index : null;
    recordChange();
    if (ev) { index = state.log.indexOf(ev); if (index < 0) { toast('That change is no longer in the history.'); return; } }
    const target = E.unflattenPlan(E.planAt(E.flattenPlan(planPayload()), state.log, index));
    state.nextLabel = label;
    state.nextKind = kind || 'restore';
    const was = state.active;
    applyPayload(target);
    stayIn(was);
    state.sel = null; state.selDay = null;
    render();
    persistLocal();
  }
  // what the newest change offers: Undo; Redo right after an undo; nothing right after a redo
  export const lastAction = () => { const last = state.log[state.log.length - 1]; return !last ? '' : last.kind === 'undo' ? 'redo' : last.kind === 'redo' ? '' : 'undo'; };
  const undoneText = ev => String(ev.text).replace(/^Undid: /, '');
  export function redoLast() {
    recordChange();
    const last = state.log[state.log.length - 1];
    if (!last || last.kind !== 'undo') { toast('Nothing to redo.'); return; }
    ask({
      title: 'Redo this change?',
      body: html`<p><b>${undoneText(last)}</b></p><p>This puts back the change you just undid.</p>`,
      ok: 'Redo',
    }).then(y => {
      if (!y || state.log[state.log.length - 1] !== last) return;
      restoreTo(state.log.length - 2, `Redid: ${undoneText(last)}`, 'redo');
      toast(`Redone: ${undoneText(last)}`);
    });
  }
  export function undoLast() {
    recordChange();
    const last = state.log[state.log.length - 1];
    if (!last) { toast('Nothing to undo.'); return; }
    if (lastAction() === 'redo') { toast('Your last step was an undo. Use Redo (Ctrl+Shift+Z) to put it back.'); return; }
    if (lastAction() !== 'undo') { toast('Nothing to undo: your last step was a redo.'); return; }
    undoAt(state.log.length - 1);
  }
  // undo one change from the history, keeping everything after it (see engine.js: canUndoAlone)
  export function undoAtId(id) { recordChange(); const k = logIndex(id); if (k < 0) { toast('That change is no longer in the history.'); return; } undoAt(k); }
  function undoAt(k) {
    recordChange();
    const ev = state.log[k];
    if (!ev) return;
    if (!E.canUndoAlone(state.log, k)) { toast('This was changed again later. Use “Restore to here” to go back to that point.'); return; }
    const later = state.log.length - 1 - k;
    ask({
      title: 'Undo this change?',
      body: html`<p><b>${ev.text}</b> (${whenText(ev.at)})</p><p>${later ? `The ${later} ${later === 1 ? 'change' : 'changes'} you made after it ${later === 1 ? 'stays' : 'stay'} as ${later === 1 ? 'it is' : 'they are'}. ` : ''}Undoing is saved as a change too, so you can redo it if you change your mind.</p>`,
      ok: 'Undo',
    }).then(y => {
      if (!y) return;
      recordChange();
      k = state.log.indexOf(ev);   // where it is now
      if (k < 0 || !E.canUndoAlone(state.log, k)) return;
      const flat = E.undoOne(E.flattenPlan(planPayload()), state.log, k);
      state.nextLabel = `Undid: ${ev.text}`;
      state.nextKind = 'undo';
      const was = state.active;
      applyPayload(E.unflattenPlan(flat));
      stayIn(was);
      state.sel = null; state.selDay = null;
      render();
      persistLocal();
      toast(`Undone: ${ev.text}`);
    });
  }
  export function persistLocal() {
    recordChange();
    if (state.mode !== 'loading') renderChanges();
    FS.rev++;
    writeDraft();
    backupChanged();
    updateSync();
    if (HOST || (FS.handle && FS.perm)) queueSave(600);
  }
  // a safety copy in the browser, so changes survive a closed tab even before they are saved into the file
  export const draftKey = () => 'money-timeline-draft:' + FS.fileId;
  export const CHECKIN_LATER_KEY = 'money-timeline-checkin-later';   // "remind me in a week": the date to ask again
  // encrypted too when the plan is: nothing readable is left in the browser's storage
  let draftSeq = 0;
  async function writeDraft() {
    const n = ++draftSeq;
    try { const d = await sealed(Object.assign(planPayload(), { draftAt: new Date().toISOString() }), FS.savedAt); if (n === draftSeq) { localStorage.setItem(draftKey(), JSON.stringify(d)); if (FS.draftFull) { FS.draftFull = false; updateSync(); } } } catch (e) { if (e && (e.name === 'QuotaExceededError' || e.code === 22)) { if (!FS.draftFull) toast('This browser’s storage is full: the copy of your changes here couldn’t be kept. Save into the file, or download a backup.'); FS.draftFull = true; updateSync(); } /* else: storage unavailable */ }
  }
  export function clearDraft() { draftSeq++; try { localStorage.removeItem(draftKey()); } catch (e) { /* ignore */ } }
  export async function readDraft() {
    try {
      const s = localStorage.getItem(draftKey()), d = s ? JSON.parse(s) : null;
      if (!MV || !MV.isEnvelope(d)) return d;
      return VAULT.on ? await MV.decrypt(VAULT.key, d) : null;   // a draft from another password can't be read: it is dropped
    } catch (e) { return null; }
  }
  // everything that is saved, the way the change history sees it, so no part is missed (bug found 2026-11-05: a draft
  // with only quick notes or banners counted as "no changes" and was thrown away)
  export const comparable = d => {
    const f = E.flattenPlan({ settings: normSettings(d.settings), items: d.items || [], scenarios: d.scenarios || [], actuals: d.actuals || { txns: [], rules: [] }, people: E.normPeople(d.people), notes: E.normNotes(d.notes), banners: E.normBanners(d.banners), dashboards: MQ.normDashboards(d.dashboards), bookmarks: E.normBookmarks(d.bookmarks) });
    return JSON.stringify(Object.keys(f).sort().map(k => [k, f[k]]));
  };
  // remember which file this page saves into (Edge/Chrome can then reconnect without the file picker)
  function idbOpen() { return new Promise((res, rej) => { const r = indexedDB.open('money-timeline', 1); r.onupgradeneeded = () => r.result.createObjectStore('handles'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
  export async function idbGet(key) { try { const db = await idbOpen(); return await new Promise(res => { const q = db.transaction('handles').objectStore('handles').get(key); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); }); } catch (e) { return null; } }
  export async function idbSet(key, val) { try { const db = await idbOpen(); await new Promise(res => { const tx = db.transaction('handles', 'readwrite'); tx.objectStore('handles').put(val, key); tx.oncomplete = res; tx.onerror = res; }); } catch (e) { /* ignore */ } }

  // the Money Timeline app itself, with or without a plan in it
  const isAppPage = text => text.includes("name: 'Money Timeline'") && text.includes("getElementById('mt-data')");
  export function embeddedIn(text) {
    const a = text.lastIndexOf(DATA_TAG);
    if (a < 0) return null;
    const from = a + DATA_TAG.length, to = text.indexOf(DATA_END, from);
    if (to < 0) return null;
    let d = null;
    try { d = JSON.parse(text.slice(from, to)); } catch (e) { d = null; }
    return { from, to, data: d && typeof d === 'object' ? d : {} };
  }
  export async function flushSave() {
    if (FS.saving || !fsDirty() || FS.err === 'conflict' || FS.err === 'loadfail') return;
    clearTimeout(FS.timer); FS.timer = null;
    if (HOST) {
      FS.saving = true; FS.err = ''; updateSync();
      const rev = FS.rev, at = new Date().toISOString();
      // baseSavedAt: the version this page started from, so a host can refuse a save over newer changes from elsewhere
      try { await inTime(HOST.save(Object.assign(await sealed(Object.assign(planPayload(), { fileId: FS.fileId, savedAt: at }), at), { baseSavedAt: FS.savedAt || '' })), SAVE_TIMEOUT); FS.savedRev = rev; FS.savedAt = at; if (!fsDirty()) clearDraft(); serverSyncSoon(); }
      catch (e) {
        if (e && e.conflict) { FS.err = 'conflict'; toast('Your plan was changed in another window. Reload the page to see the latest; your changes here are kept in this browser.'); }
        else { FS.err = 'fail'; toast('Couldn\u2019t save. Your changes are kept in this browser for now; trying again in 30 seconds.'); }
      }
      finally { FS.saving = false; updateSync(); }
      // a change made while this save was running: save that one too; after a failed save, try again a bit later
      if (fsDirty() && !FS.err) queueSave(300);
      else if (fsDirty() && FS.err === 'fail') queueSave(30000);
      return;
    }
    if (!FS.handle || !FS.perm) return;
    FS.saving = true; FS.err = ''; updateSync();
    const rev = FS.rev;
    try {
      const text = await (await FS.handle.getFile()).text();
      const e = embeddedIn(text);
      const bad = k => Object.assign(new Error(k), { kind: k });
      // a page as downloaded (the release, an empty plan) has no data block yet: the first save adds it
      // (bug found 2026-11-03: such a page was refused as "not a Money Timeline page")
      if (!e && !isAppPage(text)) throw bad('not-ours');
      if (e && e.data.fileId && e.data.fileId !== FS.fileId) throw bad('other');
      if (e && (e.data.savedAt || '') !== FS.knownAt) throw bad('newer');
      const at = new Date().toISOString();
      const body = await fileBody(at);   // first: a failure here leaves the file untouched (found in a review, 2026-11-05)
      const w = await FS.handle.createWritable();
      await w.write(e ? text.slice(0, e.from) + body + text.slice(e.to) : text.replace(/\s*$/, '\n') + DATA_TAG + body + DATA_END + '\n');
      await w.close();
      FS.savedRev = rev; FS.knownAt = at; FS.savedAt = at;
      if (!fsDirty()) clearDraft();
    } catch (err) {
      const kind = err && err.kind;
      if (kind === 'other') { FS.handle = null; FS.perm = false; toast('That file holds a different plan. Choose the file you opened this page from.'); }
      else if (kind === 'not-ours') { FS.handle = null; FS.perm = false; toast('That file isn\u2019t a Money Timeline page.'); }
      else if (kind === 'newer') { FS.err = 'conflict'; toast('The file was saved from another window. Your changes are kept in this browser; reload to continue.'); }
      else if (err && err.name === 'NotAllowedError') { FS.perm = false; toast('Permission to edit the file was removed. Click the save status at the top and choose Reconnect the file to keep saving.'); }
      else if (err && err.name === 'NotFoundError') { FS.handle = null; FS.perm = false; toast('The file can\u2019t be found. Choose it again.'); }
      else { FS.err = 'fail'; toast('Couldn\u2019t save into the file. Your changes are kept in this browser for now; it tries again in half a minute.'); setTimeout(() => { if (FS.err === 'fail' && FS.handle && FS.perm) { FS.err = ''; queueSave(0); } }, 30000); }
    } finally {
      FS.saving = false; updateSync();
    }
    if (fsDirty() && !FS.err && FS.handle && FS.perm) queueSave(300);
  }
  async function connectFile() {
    if (!FS.supported) return;
    try {
      if (!FS.handle) {
        const picked = await window.showOpenFilePicker({ id: 'money-timeline', mode: 'readwrite', multiple: false, excludeAcceptAllOption: true, types: [{ description: pageName() ? 'This page: ' + pageName() : 'Money Timeline page', accept: { 'text/html': ['.html', '.htm'] } }] });
        // another file than the page you have open: ask first (it would then hold your plan, and this page wouldn't)
        if (pageName() && picked[0].name !== pageName()) {
          const yes = await ask({ title: 'That’s another file', body: html`<p>You picked <b>${picked[0].name}</b>, but the page you have open is <b>${pageName()}</b>. To save into this page, pick <b>${pageName()}</b>.</p>`, ok: 'Pick again', cancel: 'Cancel' });
          if (yes) return connectFile();
          updateSync();
          return;
        }
        FS.handle = picked[0];
      }
      let p = await FS.handle.queryPermission({ mode: 'readwrite' });
      if (p !== 'granted') p = await FS.handle.requestPermission({ mode: 'readwrite' });
      FS.perm = p === 'granted';
      if (!FS.perm) { updateSync(); toast('Permission to edit the file wasn\u2019t granted.'); return; }
      FS.err = '';
      idbSet('file:' + FS.fileId, FS.handle);
      FS.rev++;
      await flushSave();
      if (FS.handle && FS.perm && !FS.err) toast('Saving into ' + FS.handle.name + '. Changes now save automatically.');
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      updateSync();
      toast(FS.handle ? 'Click the save status at the top, choose Save into this file and allow editing to start saving.' : 'Couldn\u2019t open the file picker. Download a backup to keep a copy.');
    }
  }
  export async function restoreHandle() {
    if (!FS.supported) return;
    const h = await idbGet('file:' + FS.fileId);
    if (!h) return;
    FS.handle = h;
    try { FS.perm = (await h.queryPermission({ mode: 'readwrite' })) === 'granted'; } catch (e) { FS.perm = false; }
    updateSync();
    if (FS.perm && fsDirty()) flushSave();
  }
  function fileStatus() {
    const dirty = fsDirty();
    // the browser's storage is full and nothing else has the changes yet: say so (found in a review, 2026-11-05)
    if (FS.draftFull && dirty && !(FS.handle && FS.perm) && !HOST) return { st: 'err', text: 'Not kept: this browser’s storage is full. Download a backup' };
    if (HOST) {
      if (FS.err === 'loadfail') return { st: 'err', text: 'Couldn\u2019t load your plan, reload the page' };
      if (FS.err === 'conflict') return { st: 'err', text: 'Changed in another window, reload' };
      if (FS.err === 'fail') return { st: 'err', text: 'Couldn\u2019t save' };
      if (dirty && !saveAhead()) return { st: 'idle', text: 'Not saved yet, kept in this browser' };
      return { st: dirty ? 'busy' : 'ok', text: dirty ? 'Saving\u2026' : 'Saved' + (HOST.name ? ' in ' + HOST.name : '') };
    }
    if (!FS.supported) return { st: 'idle', text: dirty ? 'Kept in this browser (use Edge or Chrome to save into the file)' : 'Saving into the file needs Edge or Chrome' };
    if (FS.err === 'conflict') return { st: 'err', text: 'File changed elsewhere, reload' };
    if (FS.err === 'fail') return { st: 'err', text: 'Couldn\u2019t save into the file' };
    if (FS.handle && FS.perm) return { st: dirty ? (saveAhead() ? 'busy' : 'idle') : 'ok', text: dirty ? (saveAhead() ? 'Saving\u2026' : 'Not saved into the file yet (kept in this browser)') : 'Saved in ' + FS.handle.name };
    // nothing is saving: no spinner, the status says the changes are only in this browser
    return { st: 'idle', text: dirty ? 'Not saved into the file yet (kept in this browser)' : 'Not connected to the file' };
  }
  // explain what will happen first, then open the browser's file picker
  // the page you have open (a downloaded file: its name and its folder)
  const pageName = () => { try { return decodeURIComponent(location.pathname.split('/').pop()) || ''; } catch (e) { return ''; } };
  const pageFolder = () => { try { if (location.protocol !== 'file:') return ''; const p = decodeURIComponent(location.pathname).replace(/^\/([A-Za-z]:)/, '$1'); const f = p.slice(0, p.lastIndexOf('/') + 1); return /^[A-Za-z]:/.test(f) ? f.replace(/\//g, '\\') : f; } catch (e) { return ''; } };
  export function askConnectFile() {
    const page = pageName(), folder = pageFolder();
    const name = page ? html`<b>${page}</b>` : 'the page you have open';
    ask(FS.handle
      ? { title: 'Reconnect your file', body: html`<p>Your browser needs permission again to save into ${name}. Click Allow in the next step.</p>`, ok: 'Reconnect', cancel: 'Not now' }
      : { title: 'Save your plan into this file', body: html`<p class="pick-this"><b>In the next window, pick the file you have open now:</b> ${name}${folder ? html` in <code translate="no">${folder}</code>` : ''}.</p><p>Your plan is saved into that same file, so it saves itself: every change goes into it automatically, and it opens with your plan next time. Don’t pick another file or make a new one. Nothing is uploaded anywhere.</p>`, ok: 'Pick the file', cancel: 'Not now' })
      .then(y => { if (y) connectFile(); });
  }
  window.addEventListener('beforeunload', ev => { if (fsDirty() || backupPending()) { writeDraft(); flushBackupSoon(); ev.preventDefault(); ev.returnValue = ''; } });
  /* ----- the save status: one clear icon, a short word, and the details on hover (or a click) ----- */
  const ST_ICONS = {
    ok: raw('<svg class="pop" viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10" cy="10" r="8"/><path d="M6.4 10.3l2.4 2.4 4.8-5"/></svg>'),
    busy: raw('<svg class="spin" viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="10" cy="10" r="8" stroke-opacity=".22"/><path d="M10 2a8 8 0 0 1 8 8"/></svg>'),
    idle: raw('<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><circle cx="10" cy="10" r="8" stroke-dasharray="3.2 2.6"/><circle cx="10" cy="10" r="2.6" fill="currentColor" stroke="none"/></svg>'),
    err: raw('<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 2.6l8 14H2z"/><path d="M10 8v3.6"/><circle cx="10" cy="14.2" r=".7" fill="currentColor"/></svg>'),
  };
  const ST_LOCK = raw('<span class="st-lock"><svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg></span>');
  // everything the status says, in one place: the button, the hover card and the details
  export function statusInfo() {
    if (state.mode !== 'local') return { st: 'idle', short: 'Loading…', text: 'Loading your plan…', title: 'Loading your plan', rows: [], acts: [] };
    const s = fileStatus(), dirty = fsDirty();
    const where = HOST ? (HOST.name === 'the server' ? 'The app on this computer (SQLite), every version kept' : HOST.name === 'this page' ? 'This online page’s own storage' : HOST.name)
      : FS.handle && FS.perm ? `The file ${FS.handle.name}` : FS.supported ? 'Only in this browser, until you connect the file' : 'Only in this browser';
    const short = s.st === 'ok' ? 'Saved' : s.st === 'busy' ? 'Saving…' : s.st === 'err' ? (FS.err === 'conflict' ? 'Reload' : 'Not saved') : dirty ? 'Not saved' : 'Browser only';
    const title = s.st === 'ok' ? 'All changes are saved' : s.st === 'busy' ? 'Saving your changes…' : s.st === 'err' ? 'Your changes aren’t saved' : dirty ? 'Changes not saved into the file yet' : 'Not saving into the file yet';
    const rows = [['Where', where]];
    if (FS.savedAt) rows.push(['Last saved', whenText(FS.savedAt)]);
    rows.push(['Encryption', VAULT.on ? (VAULT.weak ? 'On, but the password is weak' : 'On: stored encrypted with your password') : 'Off']);
    backupStatusRows().forEach(r => rows.push(r));
    if (s.st !== 'ok' && s.st !== 'busy') rows.push(['What now', s.text]);
    const acts = [];
    if (state.mode === 'local' && FS.supported && !(FS.handle && FS.perm)) acts.push(['file-connect', FS.handle ? 'Reconnect the file' : 'Save into this file', true]);
    if (backupTargets().length) acts.push(['backup-now', 'Back up now']);
    acts.push(['export-json', 'Download a backup']);
    acts.push(['status-settings', 'Saving and backups…']);
    return { st: s.st, short, text: s.text, title, rows, acts };
  }
  function statusCard(info, full) {
    return html`<div class="st-card"><h4><span class="st-dot ${info.st}"></span>${info.title}</h4><dl>${info.rows.map(([k, v]) => html`<dt>${k}</dt><dd>${v}</dd>`)}</dl>${full ? html`<div class="ag-actions">${info.acts.map(([a, l, p]) => html`<button type="button" class="btn small${p ? ' primary' : ''}" data-action="${a}">${l}</button>`)}</div>` : ''}</div>`;
  }
  let stLast = '';
  export function updateSync() {
    const el = $('#sync');
    const info = statusInfo();
    const key = info.st + '|' + VAULT.on;
    el.dataset.state = info.st;
    // the icon is only redrawn when the state changes, so the check pops in once
    if (key !== stLast) { el.querySelector('.st-ico').innerHTML = ST_ICONS[info.st] + (VAULT.on ? ST_LOCK : ''); stLast = key; }
    el.querySelector('.st-text').textContent = info.short;
    el.setAttribute('aria-label', `${info.title}. ${info.text}${VAULT.on ? '. Encrypted' : ''}. Show the details`);
    let sr = el.querySelector('.sr');
    if (!sr) { sr = document.createElement('span'); sr.className = 'sr'; el.appendChild(sr); }
    sr.textContent = info.text;
    if (STC.pop) STC.pop.innerHTML = statusCard(info, true);
  }
  // a card under the status: on hover after a moment, or pinned with a click
  const STC = { hover: null, pop: null, t: 0 };
  function placeUnder(card, anchor) {
    const r = anchor.getBoundingClientRect(), w = card.offsetWidth;
    card.style.left = Math.max(8, Math.min(r.right - w, innerWidth - w - 8)) + 'px';
    card.style.top = (r.bottom + 8) + 'px';
  }
  function statusHover(on) {
    clearTimeout(STC.t);
    if (!on) { if (STC.hover) { STC.hover.remove(); STC.hover = null; } return; }
    if (STC.pop || matchMedia('(hover: none)').matches) return;
    STC.t = setTimeout(() => {
      if (STC.pop) return;
      const c = document.createElement('div');
      c.className = 'hover-card'; c.id = 'statusTip'; c.setAttribute('role', 'tooltip');
      c.innerHTML = statusCard(statusInfo(), false);
      document.body.appendChild(c); STC.hover = c; placeUnder(c, $('#sync'));
    }, 280);
  }
  function statusPop(open) {
    statusHover(false);
    if (STC.pop) { STC.pop.remove(); STC.pop = null; $('#sync').setAttribute('aria-expanded', 'false'); }
    if (!open) return;
    const c = document.createElement('div');
    c.className = 'pop-card'; c.id = 'statusPop'; c.setAttribute('role', 'dialog'); c.setAttribute('aria-label', 'Saving');
    document.body.appendChild(c); STC.pop = c;
    c.innerHTML = statusCard(statusInfo(), true);
    placeUnder(c, $('#sync'));
    $('#sync').setAttribute('aria-expanded', 'true');
  }
  $('#sync').addEventListener('pointerenter', ev => { if (ev.pointerType === 'mouse') statusHover(true); });
  $('#sync').addEventListener('pointerleave', () => statusHover(false));
  $('#sync').addEventListener('focus', () => { if ($('#sync').matches(':focus-visible')) statusHover(true); });
  $('#sync').addEventListener('blur', () => statusHover(false));
  document.addEventListener('click', ev => {
    if (ev.target.closest('#sync')) { statusPop(!STC.pop); return; }
    if (STC.pop && (!ev.target.closest('#statusPop') || ev.target.closest('[data-action]'))) statusPop(false);
  }, true);
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && STC.pop) { statusPop(false); $('#sync').focus(); } });
  window.addEventListener('resize', () => { statusPop(false); statusHover(false); });
  // a copy of this page with the current plan inside: works in any browser and as a portable backup
  export async function pageCopy() {
    if (!PAGE_SNAPSHOT) return '';
    const block = DATA_TAG + await fileBody(FS.savedAt || '') + DATA_END + '\n';
    const i = PAGE_SNAPSHOT.lastIndexOf('</body>');   // html-check-ignore
    return i < 0 ? PAGE_SNAPSHOT + '\n' + block : PAGE_SNAPSHOT.slice(0, i) + block + PAGE_SNAPSHOT.slice(i);
  }

