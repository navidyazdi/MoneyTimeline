  import { $$, html, matchesSearch, raw } from './core.js';
  import { render } from './overview.js';
  /* ---------- a search box for every data list with more than 4 rows ---------- */
  // The list draws searchBox(…) at its top and, right after it has put its rows in the page, calls applyListSearch(id).
  // Filtering only hides rows (`hidden`), so sorting and totals keep working. What was typed lives in QUERY (per list), not in the plan,
  // so a redraw after an edit keeps the search.
  const QUERY = new Map();
  const MAG = raw('<svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true"><circle cx="9" cy="9" r="6" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M13.5 13.5L17 17" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>');
  // parts of a row that are buttons or labels, not what the row says
  const SKIP = '.acts, .ctl, .chg-act, .ag-bl, .sr, .help, [data-ls-skip]';
  export const searchText = id => QUERY.get(id) || '';
  // rows: a CSS selector for this list's rows. full: the list normally shows only the newest rows, so while searching it must be drawn in full (the list is redrawn when a search starts and ends).
  export function searchBox(id, count, placeholder, rows, full) {
    if (!(count > 4)) return html``;
    return html`<label class="lsearch" data-ls="${id}" data-ls-rows="${rows}"${full ? raw(' data-ls-full="1"') : ''}>${MAG}<input type="text" class="ls-in" value="${searchText(id)}" placeholder="${placeholder}" aria-label="${placeholder}" autocomplete="off" spellcheck="false"><span class="ls-count" aria-live="polite"></span></label>`;
  }
  function rowText(row) {
    const c = row.cloneNode(true);
    c.querySelectorAll(SKIP).forEach(x => x.parentNode.removeChild(x));
    return c.textContent;
  }
  export function applyListSearch(id) {
    const box = document.querySelector('.lsearch[data-ls="' + id + '"]');
    if (!box) return;
    const q = searchText(id), rows = $$(box.dataset.lsRows);
    rows.forEach(r => { r.hidden = !matchesSearch(rowText(r), q); });
    const shown = rows.filter(r => !r.hidden).length;
    new Set(rows.map(r => r.parentElement)).forEach(p => {
      Array.from(p.children).filter(x => x.classList.contains('ls-none')).forEach(x => p.removeChild(x));
      // a group heading (one-time items) goes when everything under it is hidden
      let head = null, any = false;
      const close = () => { if (head) head.hidden = !!q.trim() && !any; };
      Array.from(p.children).forEach(ch => {
        if (ch.matches('.grp-row, .sec-row')) { if (head && (ch.matches('.sec-row') || head.matches('.grp-row'))) close(); head = ch; any = false; }
        else if (rows.includes(ch) && !ch.hidden) any = true;
      });
      close();
    });
    // a group of rows inside the list (a day on the timeline, a month of the agenda)
    $$('.tl-day, ol.agenda', box.closest('#actualsBody, #agendaTab') || document).forEach(g => {
      const gone = !!q.trim() && !g.querySelector('.tl-tx:not([hidden]), li.ag:not([hidden])');
      g.hidden = gone;
      const h = g.previousElementSibling;
      if (g.matches('ol.agenda') && h && h.matches('h3.ag-month')) h.hidden = gone;
    });
    box.querySelector('.ls-count').textContent = q.trim() ? MTI18n.t('{} of {}').replace('{}', shown).replace('{}', rows.length) : '';
    if (q.trim() && !shown && rows.length) {
      const p = rows[0].parentElement, tag = p.matches('tbody') ? 'tr' : p.matches('ul, ol') ? 'li' : 'div';
      const none = document.createElement(tag);
      none.className = 'ls-none' + (tag === 'tr' ? ' empty-row' : '');
      const msg = MTI18n.t('Nothing matches “{}”').replace('{}', q.trim());
      if (tag === 'tr') { const td = document.createElement('td'); td.colSpan = 99; td.textContent = msg; none.appendChild(td); } else none.textContent = msg;
      p.appendChild(none);
    }
  }
  function setQuery(box, value) {
    const id = box.dataset.ls, had = !!searchText(id).trim();
    QUERY.set(id, value);
    const input = box.querySelector('input');
    if (input.value !== value) input.value = value;
    if (box.dataset.lsFull && had !== !!value.trim()) {
      render();
      const again = document.querySelector('.lsearch[data-ls="' + id + '"] input');
      if (again) { again.focus(); again.setSelectionRange(value.length, value.length); }
    } else applyListSearch(id);
  }
  document.addEventListener('input', ev => {
    const box = ev.target.closest && ev.target.closest('.lsearch');
    if (box) setQuery(box, ev.target.value);
  });
  document.addEventListener('keydown', ev => {
    const box = ev.key === 'Escape' && ev.target.closest && ev.target.closest('.lsearch');
    if (box && ev.target.value) { ev.preventDefault(); ev.stopPropagation(); setQuery(box, ''); }
  });
