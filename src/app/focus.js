  import { $, $$, html } from './core.js';
  import { state } from './state.js';
  import { dlgOpenedAt, openDialog } from './dialog.js';
  /* ---------- an item in the overview: one click focuses it, a double-click (or double-tap) edits it ---------- */
  // agenda costs and spent goals show as one-time items; editing them opens the event or the goal they come from
  const editIdOf = it => it && (it.virtual || (it.src && !state.items.some(x => x.id === it.id)) ? it.src : it.id);
  export const editAttr = it => { const id = editIdOf(it); return id && state.items.some(x => x.id === id) ? html` data-edit="${id}" tabindex="0"` : ''; };
  let editTimer = null;
  // frosted glass over the page; what is being worked on stays sharp above it
  function glass(on, id, z, instant) {
    let g = document.getElementById(id);
    if (on) { if (!g) { g = document.createElement('div'); g.id = id; g.className = 'focus-glass'; g.style.zIndex = z; document.body.appendChild(g); } return; }
    if (!g) return;
    g.id = '';
    if (instant) { g.remove(); return; }
    g.classList.add('out'); setTimeout(() => g.remove(), 220);
  }
  export function clearEditPills(instant) {
    clearTimeout(editTimer);
    $$('.edit-pill').forEach(b => b.remove());
    $$('.editing').forEach(r => r.classList.remove('editing'));
    $$('.edit-focus').forEach(r => r.classList.remove('edit-focus'));
    glass(false, 'editGlass', 0, instant);
  }
  function showEditPill(row) {
    clearEditPills(true);
    const id = row.dataset.edit;
    if (!state.items.some(x => x.id === id)) return;
    // in a table the button goes in the first cell; elsewhere at the end of the row, over the amount
    const host = row.matches('tr') ? row.querySelector('th, td') : row;
    host.classList.add('editing');
    row.classList.add('edit-focus');
    glass(true, 'editGlass', 80);
    host.insertAdjacentHTML('beforeend', html`<button type="button" class="edit-pill" data-action="edit" data-id="${id}" title="Or double-click the item"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.4 3.6a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>Edit</button>`);
    editTimer = setTimeout(() => clearEditPills(), 8000);
  }
  // open an item's window; from a focused row the glass hands over to the window's backdrop
  export function openEdit(id) {
    const it = state.items.find(x => x.id === id);
    if (!it) { clearEditPills(); return; }
    openDialog(it.kind, it, !!document.getElementById('editGlass'));
  }
  // a double-click on an editable row shouldn't also select its words (a single click still can)
  // a double-click selects no words: not on the item, and not in its window when the first click already opened it
  // (bug found 2026-11-03: the second click landed on the window's title and selected "Edit")
  document.addEventListener('mousedown', ev => { if (ev.detail > 1 && ev.target.closest && (ev.target.closest('[data-edit]') || (ev.target.closest('#dlg') && performance.now() - dlgOpenedAt < 600)) && !ev.target.closest('input, textarea, select')) ev.preventDefault(); });
  // one click (or tap) focuses an item; a second one within a moment, or a double-click, opens it
  let lastTap = { row: null, t: 0 }, lastPointer = 'mouse';
  document.addEventListener('pointerdown', ev => { lastPointer = ev.pointerType || 'mouse'; }, true);
  document.addEventListener('click', ev => {
    const row = ev.target.closest && ev.target.closest('[data-edit]');
    if (!row || ev.target.closest('button, a, input, select, summary, label')) return;
    if (String(window.getSelection()).length) return;   // selecting words to copy them isn't a click to edit
    // on a touch screen a second tap on the focused item opens it, however long you waited
    const now = Date.now(), quick = ev.detail >= 2 || (lastTap.row === row && now - lastTap.t < 450);
    // outside the overview a single click does nothing: only a double-click (or double-tap) opens the item
    if (!row.closest('#view-overview')) { lastTap = { row, t: now }; if (quick) openEdit(row.dataset.edit); return; }
    const again = quick || (lastPointer === 'touch' && row.classList.contains('edit-focus'));
    lastTap = { row, t: now };
    if (again) { if (!row.classList.contains('edit-focus')) showEditPill(row); openEdit(row.dataset.edit); return; }
    if (!row.classList.contains('edit-focus')) showEditPill(row);
  });
  // Enter opens a focused item, Escape lets go of it
  document.addEventListener('keydown', ev => {
    if (ev.key === 'Escape' && $('.edit-pill')) { clearEditPills(); return; }
    const row = ev.target.closest && ev.target.closest('[data-edit]');
    if (!row || ev.target !== row) return;
    if (ev.key === 'Enter') { ev.preventDefault(); showEditPill(row); openEdit(row.dataset.edit); }
    else if (ev.key === ' ') { ev.preventDefault(); showEditPill(row); }
  });
  // a click anywhere else puts the row back
  document.addEventListener('click', ev => { if ($('.edit-pill') && !ev.target.closest('.edit-focus')) clearEditPills(); }, true);
  // Everywhere a row has an Edit button (Income & costs, the agenda, …): a double-click on the row opens it too.
  // The row is the nearest element around the click that holds exactly one Edit button.
  function rowEditBtn(target) {
    if (!target.closest || target.closest('button, a, input, select, textarea, summary, label, dialog, [data-edit], .edit-pill, [data-x]')) return null;
    for (let el = target; el && el !== document.body && !el.classList.contains('view'); el = el.parentElement) {
      const btns = el.querySelectorAll('[data-action="edit"]:not(.edit-pill)');
      if (btns.length === 1) return btns[0];
      if (btns.length > 1) return null;
    }
    return null;
  }
  document.addEventListener('dblclick', ev => {
    const b = rowEditBtn(ev.target);
    if (!b) return;
    if (window.getSelection) window.getSelection().removeAllRanges();
    b.click();
  });
  // 0.27: on a phone one tap opens an item in Month by month's list and in Income & costs (a number keeps its double-tap breakdown)
  document.addEventListener('click', ev => {
    if (!ev.target.closest || !matchMedia('(max-width: 720px)').matches) return;
    if (ev.target.closest('[data-x], button, a, input, select, textarea, label, summary, dialog')) return;
    const ml = ev.target.closest('#monthList [data-edit]');
    if (ml) { openEdit(ml.dataset.edit); return; }
    if (ev.target.closest('#itemsTable tbody tr')) { const b = rowEditBtn(ev.target); if (b) b.click(); }
  });
  // and that double-click selects no words
  document.addEventListener('mousedown', ev => { if (ev.detail > 1 && rowEditBtn(ev.target)) ev.preventDefault(); });

