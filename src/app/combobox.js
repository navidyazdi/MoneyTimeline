  import { $, $$, fmtDate, html, raw } from './core.js';
  import { catLabel, exact, fmtInputNum, parseAmount, state } from './state.js';
  import { persistLocal } from './storage.js';
  import { categoryOptions, renderActuals, txnDetails } from './bank.js';
  import { toast } from './actions.js';
  import { CHEVRON, prefs, savePrefs } from './prefs.js';
  /* ---------- a searchable list (combobox): search on top, recently used, all, "N results" and "No results" ---------- */
  // Used for categories. The trigger is a <button> whose value is the choice, so forms read it like an input.
  const CBX = { el: null, anchor: null, opts: null };
  // extra: more attributes, as safe markup (html`…`)
  export const cbxTrigger = (id, value, placeholder, extra) => html`<button type="button" class="cbx-trigger${value ? '' : ' empty'}" id="${id}" value="${value || ''}" data-action="cbx-open" data-ph="${placeholder || 'Choose'}" aria-haspopup="listbox" aria-expanded="false"${extra || ''}><span class="cbx-val">${value ? catLabel(value) : placeholder || 'Choose'}</span>${CHEVRON}</button>`;
  function closeCombo(focusBack) {
    if (!CBX.el) return;
    CBX.el.remove();
    if (CBX.anchor) { CBX.anchor.setAttribute('aria-expanded', 'false'); if (focusBack) CBX.anchor.focus(); }
    CBX.el = null; CBX.anchor = null; CBX.opts = null;
  }
  function openCombo(anchor, o) {
    closeCombo();
    CBX.anchor = anchor; CBX.opts = o;
    anchor.setAttribute('aria-expanded', 'true');
    const host = anchor.closest('dialog') || document.body;
    const el = document.createElement('div');
    el.className = 'cbx-pop';
    el.setAttribute('role', 'dialog');
    el.innerHTML = html`<div class="cbx-search">${raw('<svg viewBox="0 0 20 20" width="17" height="17" aria-hidden="true"><circle cx="9" cy="9" r="6" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M13.5 13.5L17 17" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>')}<input type="text" class="cbx-q" placeholder="${o.searchPh || 'Search…'}" aria-label="${o.searchPh || 'Search'}" autocomplete="off" spellcheck="false"><button type="button" class="cbx-clear" aria-label="Clear the search" hidden>×</button></div><div class="cbx-list" role="listbox"></div>`;
    host.appendChild(el);
    CBX.el = el;
    const q = el.querySelector('.cbx-q'), clear = el.querySelector('.cbx-clear');
    const draw = () => {
      const s = q.value.trim().toLowerCase();
      clear.hidden = !s;
      const opt = v => html`<div class="cbx-opt${v === o.value ? ' on' : ''}" role="option" aria-selected="${v === o.value}" data-v="${v}"><span>${v === '' ? (o.emptyLabel || 'None') : catLabel(v)}</span>${v === o.value ? raw('<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>') : ''}</div>`;
      let listHtml;
      if (s) {
        const hits = o.options.filter(v => v.toLowerCase().includes(s));
        listHtml = hits.length ? html`<div class="cbx-sec">${hits.length} ${hits.length === 1 ? 'result' : 'results'}</div>${hits.map(opt)}`
          : html`<div class="cbx-empty"><span class="cbx-empty-ico">${raw('<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle cx="9" cy="9" r="6" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M13.5 13.5L17 17" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>')}</span><b>No results</b><span>We couldn’t find any category with that name.</span></div>`;
      } else {
        const recent = (o.recent || []).filter(v => o.options.includes(v)).slice(0, 3);
        listHtml = html`${recent.length ? html`<div class="cbx-sec">Recently used</div>${recent.map(opt)}<div class="cbx-sep"></div>` : ''}<div class="cbx-sec">All</div>${(o.allowEmpty ? [''] : []).concat(o.options).map(opt)}`;
      }
      el.querySelector('.cbx-list').innerHTML = listHtml;
      const first = el.querySelector('.cbx-opt.on') || el.querySelector('.cbx-opt');
      $$('.cbx-opt', el).forEach(x => x.classList.toggle('active', x === first));
    };
    const pick = v => { closeCombo(true); o.onPick(v); };
    const move = d => { const all = $$('.cbx-opt', el), k = all.findIndex(x => x.classList.contains('active')); const n = all[Math.max(0, Math.min(all.length - 1, k + d))]; all.forEach(x => x.classList.toggle('active', x === n)); if (n) n.scrollIntoView({ block: 'nearest' }); };
    q.addEventListener('input', draw);
    q.addEventListener('keydown', ev => {
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); move(ev.key === 'ArrowDown' ? 1 : -1); }
      else if (ev.key === 'Enter') { ev.preventDefault(); const a = el.querySelector('.cbx-opt.active'); if (a) pick(a.dataset.v); }
      else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); closeCombo(true); }
    });
    clear.addEventListener('click', () => { q.value = ''; draw(); q.focus(); });
    el.addEventListener('mousedown', ev => { const x = ev.target.closest('.cbx-opt'); if (x) { ev.preventDefault(); pick(x.dataset.v); } });
    el.addEventListener('mousemove', ev => { const x = ev.target.closest('.cbx-opt'); if (x && !x.classList.contains('active')) $$('.cbx-opt', el).forEach(y => y.classList.toggle('active', y === x)); });
    draw();
    // under the trigger, or above it when there's no room
    const r = anchor.getBoundingClientRect(), w = Math.max(r.width, 260);
    el.style.width = w + 'px';
    el.style.left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + 'px';
    const h = el.offsetHeight;
    el.style.top = (r.bottom + 6 + h > window.innerHeight - 8 ? Math.max(8, r.top - h - 6) : r.bottom + 6) + 'px';
    q.focus();
  }
  document.addEventListener('mousedown', ev => { if (CBX.el && !CBX.el.contains(ev.target) && ev.target !== CBX.anchor && !(CBX.anchor && CBX.anchor.contains(ev.target))) closeCombo(); }, true);
  window.addEventListener('resize', () => closeCombo());
  // categories you picked lately come first
  function rememberCategory(v) { if (!v) return; prefs.recentCats = [v].concat((prefs.recentCats || []).filter(x => x !== v)).slice(0, 5); savePrefs(); }
  export function setCbx(btn, v) { btn.value = v; btn.classList.toggle('empty', !v); btn.querySelector('.cbx-val').innerHTML = v ? catLabel(v) : html`${btn.dataset.ph || 'Choose'}`; }

  /* ---------- a bank transaction: change its category and amount; the original amount stays visible ---------- */
  export const txAmountHtml = t => html`<span class="${t.amount < 0 ? 'neg' : 'pos'}">${exact(t.amount)}</span>${t.origAmount != null && Math.abs(t.origAmount - t.amount) > 0.004 ? html` <small class="was">(was ${exact(t.origAmount)} originally)</small>` : ''}`;
  let txEditing = null;
  export function openTxn(id) {
    const t = state.txns.find(x => x.id === id);
    if (!t) return;
    txEditing = id;
    $('#txTitle').textContent = t.name || t.desc || 'Transaction';
    $('#txInfo').innerHTML = html`<b>${fmtDate(t.date)}</b>${t.name && t.desc ? html` · ${t.desc}` : ''}${txnDetails(t)}`;
    $('#txCatSlot').innerHTML = cbxTrigger('txCat', t.cat || '', 'Choose a category', raw(' data-cbx="txdlg"'));
    $('#txAmt').value = fmtInputNum(t.amount, 2);
    $('#txWas').textContent = t.origAmount != null && Math.abs(t.origAmount - t.amount) > 0.004 ? `Was ${exact(t.origAmount)} originally` : 'Change it if the bank amount isn’t what it really cost you, for example when a friend paid you back part of it.';
    const d = $('#txDlg');
    if (typeof d.showModal === 'function') d.showModal(); else d.setAttribute('open', '');
  }
  $('#txCancel').addEventListener('click', () => { closeCombo(); $('#txDlg').close(); });
  $('#txForm').addEventListener('submit', ev => {
    ev.preventDefault();
    const t = state.txns.find(x => x.id === txEditing);
    if (!t) return;
    const amt = Math.round(parseAmount($('#txAmt').value) * 100) / 100;
    if (!Number.isFinite(amt) || amt === 0) { toast('Enter an amount (use − for money out).'); return; }
    // keep the bank's own amount the first time it changes; changing it back removes the note
    if (Math.abs(amt - t.amount) > 0.004) { if (t.origAmount == null) t.origAmount = t.amount; t.amount = amt; }
    if (t.origAmount != null && Math.abs(t.origAmount - t.amount) <= 0.004) delete t.origAmount;
    const cat = $('#txCat').value;
    if (cat !== (t.cat || '')) { t.cat = cat; t.manual = !!cat; rememberCategory(cat); }
    closeCombo();
    $('#txDlg').close();
    renderActuals(state.c);
    persistLocal();
  });
  export function comboAction(btn) {
    if (CBX.anchor === btn) { closeCombo(); return; }
    const kind = btn.dataset.cbx;
    openCombo(btn, {
      options: categoryOptions(), value: btn.value, recent: prefs.recentCats, searchPh: 'Search category…',
      allowEmpty: kind === 'txn' || kind === 'txdlg', emptyLabel: 'Not categorized',
      onPick: v => {
        setCbx(btn, v);
        rememberCategory(v);
        if (kind === 'txn') { const t = state.txns.find(x => x.id === btn.dataset.id); if (t) { t.cat = v; t.manual = !!v; renderActuals(state.c); persistLocal(); } }
      },
    });
  }

