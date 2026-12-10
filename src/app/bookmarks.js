  import { $, E, dShort, daysIn, html, join, mIdx, mKey, onAction, uid } from './core.js';
  import { state } from './state.js';
  import { persistLocal, updatePlan } from './storage.js';
  import { ask, selectMonth, toast } from './actions.js';
  /* ---------- bookmarks: days or months you jump back to (chips under the Overview's view bar) ---------- */
  // state.bookmarks: [{ id, month: 'YYYY-MM', day?, label? }], part of the plan's data (checked by E.normBookmarks)
  const curKey = () => ({ month: mKey(state.c.S + state.sel), day: state.selDay ? Math.min(state.selDay, daysIn(state.c.S + state.sel)) : 0 });
  const sameAs = (b, k) => b.month === k.month && (b.day || 0) === k.day;
  const findCur = () => state.c ? state.bookmarks.find(b => sameAs(b, curKey())) : null;
  function saveBookmarks(list, label) {
    state.nextLabel = label;
    updatePlan({ bookmarks: E.normBookmarks(list) });
    persistLocal();
    renderBookmarks();
  }
  // the button in the view bar and the chips; drawn with the view bar
  export function renderBookmarks() {
    const c = state.c, row = $('#bmRow'), btn = $('#vbMark');
    if (!c || !row || !btn) return;
    const on = !!findCur(), day = !!curKey().day;
    btn.textContent = on ? '★' : '☆';
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', String(on));
    const tip = on ? (day ? 'Remove the bookmark of this day' : 'Remove the bookmark of this month') : (day ? 'Bookmark this day' : 'Bookmark this month');
    btn.title = tip; btn.setAttribute('aria-label', tip);
    row.hidden = !state.bookmarks.length;
    const cur = curKey();
    row.innerHTML = join(state.bookmarks.map(b => {
      const mi = mIdx(b.month), inPlan = mi >= c.S && mi < c.S + c.H, date = dShort(mi, b.day || 0);
      const here = sameAs(b, cur) && inPlan;
      return html`<span class="bm-chip${here ? ' on' : ''}${inPlan ? '' : ' out'}" data-bm="${b.id}"><button type="button" class="bm-go" data-action="bookmark-go" data-id="${b.id}"${inPlan ? '' : ' disabled'} aria-current="${here}" title="${inPlan ? (b.label ? date : 'Jump to this day') : 'Outside your plan'}"><span translate="no">${b.label || date}</span></button><button type="button" class="bm-x" data-action="bookmark-del" data-id="${b.id}" aria-label="Remove this bookmark" title="Remove this bookmark">×</button></span>`;
    }));
  }
  onAction('bookmark-toggle', async () => {
    if (!state.c) return;
    const k = curKey(), have = findCur();
    if (have) { saveBookmarks(state.bookmarks.filter(b => b !== have), `Removed the bookmark “${have.label || have.month}”`); toast('Bookmark removed'); return; }
    if (state.bookmarks.length >= E.MAX_BOOKMARKS) { toast('That’s the most bookmarks (50). Remove one first.'); return; }
    const date = dShort(state.c.S + state.sel, k.day);
    const y = await ask({
      title: k.day ? 'Bookmark this day' : 'Bookmark this month',
      body: html`<label class="field" for="bmLabel"><span>Name (optional)</span><input id="bmLabel" maxlength="40" placeholder="${date}" autocomplete="off" translate="no"></label>`,
      ok: 'Bookmark',
    });
    if (!y) return;
    const el = document.getElementById('bmLabel'), label = el ? el.value.trim().slice(0, 40) : '';
    const bm = { id: 'k' + uid(), month: k.month };
    if (k.day) bm.day = k.day;
    if (label) bm.label = label;
    saveBookmarks(state.bookmarks.concat([bm]), `Added the bookmark “${label || date}”`);
    toast('Bookmarked');
  });
  onAction('bookmark-go', (btn) => {
    const b = state.bookmarks.find(x => x.id === btn.dataset.id), c = state.c;
    if (!b || !c) return;
    const mi = mIdx(b.month);
    if (mi < c.S || mi >= c.S + c.H) return;
    state.selDay = b.day ? Math.min(b.day, daysIn(mi)) : null;
    selectMonth(mi - c.S);
  });
  onAction('bookmark-del', (btn) => {
    const b = state.bookmarks.find(x => x.id === btn.dataset.id);
    if (!b) return;
    saveBookmarks(state.bookmarks.filter(x => x !== b), `Removed the bookmark “${b.label || b.month}”`);
    toast('Bookmark removed');
  });
