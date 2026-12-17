  import { $, $$, E, html, join, raw, uid } from './core.js';
  import { state } from './state.js';
  import { persistLocal, updatePlan } from './storage.js';
  import { dismissable } from './overview.js';
  import { whenText } from './editor.js';
  import { toast } from './actions.js';
  import { isLocked } from './vault-ui.js';
  import { addMenu } from './addmenu.js';
  /* ---------- quick notes: write it down now, add it to the plan later ---------- */
  const noteDlg = $('#noteDlg');
  export const NOTE = { pending: null };   // the note being turned into an item
  export function renderNoteCount() {
    const n = state.notes.length, el = $('#noteCount');
    el.hidden = !n; el.textContent = n > 99 ? '99+' : String(n);
    $('#noteBtn').setAttribute('aria-label', n ? `Quick notes, ${n} written` : 'Quick notes');
  }
  function renderNotes() {
    $('#noteList').innerHTML = join(state.notes.slice().reverse().map(n => html`<li class="note" data-note="${n.id}"><p translate="no">${n.text}</p><small>${n.at ? whenText(n.at) : ''}</small><span class="acts"><button type="button" class="btn small" data-note-act="plan" title="Add it to your plan as an item">Add to plan</button><button type="button" class="btn small ghost" data-note-act="edit">Edit</button><button type="button" class="btn small ghost" data-note-act="del" aria-label="Delete this note">Delete</button></span></li>`));
  }
  export function openNotes() {
    if (isLocked()) return;
    renderNotes();
    if (!noteDlg.open) { if (typeof noteDlg.showModal === 'function') noteDlg.showModal(); else noteDlg.setAttribute('open', ''); }
    $('#noteText').focus();
  }
  function saveNotes(label) { state.nextLabel = label || null; renderNotes(); renderNoteCount(); persistLocal(); }
  function addNote(text) {
    const t = String(text || '').trim();
    if (!t) return false;
    updatePlan({ notes: state.notes.concat([{ id: 'n' + uid(), text: t.slice(0, 2000), at: new Date().toISOString() }]) });
    saveNotes();
    return true;
  }
  const removeNote = id => { updatePlan({ notes: state.notes.filter(n => n.id !== id) }); saveNotes(); };
  $('#noteForm').addEventListener('submit', ev => {
    ev.preventDefault();
    const t = $('#noteText').value.trim(), n = NOTE.editing && state.notes.find(x => x.id === NOTE.editing);
    // a note you are editing keeps its place until you save the new text
    if (n && t) { updatePlan({ notes: state.notes.map(x => x === n ? Object.assign({}, x, { text: t.slice(0, 2000) }) : x) }); NOTE.editing = null; saveNotes(); $('#noteText').value = ''; toast('Note changed.'); }
    else if (addNote(t)) { $('#noteText').value = ''; toast('Note saved.'); }
    $('#noteText').focus();
  });
  noteDlg.addEventListener('close', () => { NOTE.editing = null; });
  $('#noteText').addEventListener('keydown', ev => { if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); $('#noteForm').requestSubmit(); } });
  $('#noteClose').addEventListener('click', () => noteDlg.close());
  $('#noteList').addEventListener('click', ev => {
    const b = ev.target.closest('[data-note-act]'); if (!b) return;
    const id = b.closest('[data-note]').dataset.note, n = state.notes.find(x => x.id === id);
    if (!n) return;
    if (b.dataset.noteAct === 'del') removeNote(id);
    else if (b.dataset.noteAct === 'edit') { NOTE.editing = id; $('#noteText').value = n.text; $('#noteText').focus(); }
    else if (b.dataset.noteAct === 'plan') {
      // choose what kind of item it becomes; its window opens with the note as the name.
      // The menu opens after this click (bug found 2026-11-03: this same click closed it again right away)
      ev.stopPropagation();
      noteDlg.close();
      setTimeout(() => { addMenu(['#noteBtn', '#addAnyBtn', '#fabAdd'].map(s => $(s)).find(b => b && b.offsetParent) || $('#addAnyBtn')); NOTE.pending = { id, text: n.text }; }, 0);
    }
  });
  document.addEventListener('keydown', ev => { if (ev.altKey && !ev.ctrlKey && !ev.metaKey && (ev.key === 'n' || ev.key === 'N' || ev.code === 'KeyN')) { ev.preventDefault(); openNotes(); } });

  /* ---------- banners: your own message at the top, on every page or only some ---------- */
  const BANNER_PAGES = [['overview', 'Overview'], ['months', 'Month by month'], ['plan', 'Income & costs'], ['agenda', 'Agenda'], ['actuals', 'Bank'], ['people', 'People'], ['settings', 'Settings']];
  const TONE_WORDS = { info: 'Note', good: 'Good news', warn: 'Warning', crit: 'Important' };
  export function renderUserBanners() {
    const el = $('#userBanners'); if (!el) return;
    el.innerHTML = join(E.bannersFor(state.banners, state.tab).map(b => html`<div class="banner user u-${b.tone}" data-banner="${b.id}"><p translate="no">${b.text}</p><button type="button" class="btn small ghost b-edit" data-action="banner-edit" data-id="${b.id}" title="Change or hide this banner in Settings">Edit</button></div>`));
    dismissable(el);   // your own banners can be dismissed too, until you change their text
  }
  export function renderBannerCard() {
    const el = $('#bannerList'); if (!el || el.contains(document.activeElement)) return;   // not while you type in it
    el.innerHTML = state.banners.length ? join(state.banners.map(b => html`<div class="bn-row" data-bn="${b.id}">
        <input type="checkbox" class="switch" data-bn-f="on"${b.on ? ' checked' : ''} aria-label="Show this banner">
        <input type="text" data-bn-f="text" value="${b.text}" maxlength="300" aria-label="Banner text">
        <select class="ctl-select" data-bn-f="tone" aria-label="Color">${E.BANNER_TONES.map(t => html`<option value="${t}"${b.tone === t ? ' selected' : ''}>${TONE_WORDS[t]}</option>`)}</select>
        <button type="button" class="btn small ghost danger-text bn-del" data-action="banner-del" data-id="${b.id}">Delete</button>
        <div class="bn-pages"><span>Show on:</span>${BANNER_PAGES.map(([k, l]) => html`<label><input type="checkbox" data-bn-page="${k}"${b.pages.includes(k) ? ' checked' : ''}>${l}</label>`)}<span class="muted">${b.pages.length ? '' : '(none ticked: every page)'}</span></div>
      </div>`)) : raw('<p class="muted" style="margin:0">No banners yet.</p>');
  }
  export function saveBanners(redrawCard) {
    renderUserBanners();
    if (redrawCard) { const el = $('#bannerList'); if (el && el.contains(document.activeElement)) document.activeElement.blur(); renderBannerCard(); }
    persistLocal();
  }
  let bannerTyping = null;
  $('#bannerList').addEventListener('input', ev => {
    const row = ev.target.closest('[data-bn]'); if (!row || ev.target.dataset.bnF !== 'text') return;
    const b = state.banners.find(x => x.id === row.dataset.bn); if (!b) return;
    b.text = ev.target.value.slice(0, 300);
    renderUserBanners();
    clearTimeout(bannerTyping); bannerTyping = setTimeout(() => { if (b.text.trim()) persistLocal(); }, 500);
  });
  $('#bannerList').addEventListener('change', ev => {
    const row = ev.target.closest('[data-bn]'); if (!row) return;
    const b = state.banners.find(x => x.id === row.dataset.bn); if (!b) return;
    const fld = ev.target.dataset.bnF;
    if (fld === 'on') b.on = ev.target.checked;
    else if (fld === 'tone') b.tone = ev.target.value;
    else if (fld === 'text') { if (!b.text.trim()) { updatePlan({ banners: state.banners.filter(x => x !== b) }); saveBanners(true); return; } }
    else if (ev.target.dataset.bnPage) b.pages = $$('[data-bn-page]', row).filter(x => x.checked).map(x => x.dataset.bnPage);
    saveBanners(fld !== 'text');
  });

