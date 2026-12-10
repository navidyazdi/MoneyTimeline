  import { $$, filterSelectOptions, html, nextEnabledIndex, raw, typeAheadIndex } from './core.js';
  /* ---------- dropdowns: every <select> gets a nicer list (like select2) ---------- */
  // Progressive enhancement. The real <select> stays in the page (visually hidden, still the source of truth: value,
  // change events and form reads keep working); a button next to it shows the choice and opens a floating list.
  // Picking sets select.value and fires input + change on the select. Not enhanced: touch screens (the phone's own
  // picker is better), selects with data-native (or inside an element with it), multiple/size, selects that already
  // have a custom control (data-cbx).
  const SEL = new WeakMap();           // select -> { btn, obs }
  const POP = { el: null, sel: null, btn: null, items: [], active: -1, q: null, draw: null, place: null, key: null, keyEl: null };
  let selSeq = 0, typedKeys = '', typedAt = 0;
  const coarse = typeof matchMedia === 'function' ? matchMedia('(pointer: coarse)') : { matches: false };
  const CHEV = raw('<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>');
  const CHECK = raw('<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>');
  const SEARCH_ICO = raw('<svg viewBox="0 0 20 20" width="17" height="17" aria-hidden="true"><circle cx="9" cy="9" r="6" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M13.5 13.5L17 17" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>');

  // what the select holds, as plain data: [{ value, label, disabled, group, index }]
  function readOptions(sel) {
    const out = [];
    const add = (o, group) => { if (!o.hidden) out.push({ value: o.value, label: (o.label || o.textContent || '').trim(), disabled: o.disabled || (!!o.parentElement && o.parentElement.tagName === 'OPTGROUP' && o.parentElement.disabled), group: group || '', index: o.index }); };
    Array.from(sel.children).forEach(c => {
      if (c.tagName === 'OPTGROUP') Array.from(c.children).forEach(o => { if (o.tagName === 'OPTION') add(o, c.label); });
      else if (c.tagName === 'OPTION') add(c, '');
    });
    return out;
  }
  function skipSelect(sel) {
    return coarse.matches || sel.multiple || sel.size > 1 || sel.hasAttribute('data-cbx') || !!sel.closest('[data-native], template') || SEL.has(sel);
  }
  function labelText(sel) {
    const l = sel.labels && sel.labels[0];
    if (!l) return sel.getAttribute('aria-label') || '';
    const c = l.cloneNode(true);
    c.querySelectorAll('select, button, input, textarea, .sel2-trigger, small').forEach(x => x.remove());
    return c.textContent.replace(/\s+/g, ' ').trim();
  }
  function enhance(sel) {
    if (skipSelect(sel)) return;
    const cs = getComputedStyle(sel);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('role', 'combobox');
    btn.setAttribute('aria-haspopup', 'listbox');
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-controls', 'sel2-list-' + (++selSeq));
    const name = labelText(sel);
    if (name) btn.setAttribute('aria-label', name);
    btn.innerHTML = html`<span class="sel2-val"></span>${CHEV}`;
    // same size as the select it replaces
    if (cs.fontSize) btn.style.fontSize = cs.fontSize;
    if (cs.minHeight && cs.minHeight !== 'auto' && cs.minHeight !== '0px') btn.style.minHeight = cs.minHeight;
    ['width', 'maxWidth', 'minWidth', 'flex', 'margin'].forEach(p => { if (sel.style[p]) btn.style[p] = sel.style[p]; });
    sel.classList.add('sel2-native');
    sel.tabIndex = -1;
    sel.after(btn);
    const entry = { btn, obs: null, base: '' };
    SEL.set(sel, entry);
    entry.obs = new MutationObserver(() => { sync(sel); if (POP.sel === sel) POP.draw(); });
    entry.obs.observe(sel, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'hidden', 'style', 'class', 'required', 'label'], characterData: true });
    sync(sel);
  }
  // the trigger shows what the select holds now
  function sync(sel) {
    const e = SEL.get(sel);
    if (!e) return;
    const { btn } = e;
    if (!sel.isConnected) { if (POP.sel === sel) closePop(); btn.remove(); e.obs.disconnect(); SEL.delete(sel); return; }
    if (btn.previousElementSibling !== sel) sel.after(btn);
    const o = sel.options[sel.selectedIndex];
    const t = o ? (o.label || o.textContent || '').trim() : '';
    const val = btn.firstElementChild;
    if (val.textContent !== t) val.textContent = t;
    // your own words (field names, categories) stay as they are, like in the select (found 2026-11-07: Dutch showed them as English left)
    const keep = !!(o && o.closest('[translate="no"]'));
    if (keep) val.setAttribute('translate', 'no'); else val.removeAttribute('translate');
    btn.disabled = sel.disabled;
    btn.hidden = sel.hidden || sel.style.display === 'none';
    if (sel.required) btn.setAttribute('aria-required', 'true'); else btn.removeAttribute('aria-required');
    const cls = 'sel2-trigger ' + Array.from(sel.classList).filter(c => c !== 'sel2-native').join(' ');
    if (e.base !== cls) { e.base = cls; btn.className = cls; }
  }

  function closePop(focusBack) {
    if (!POP.el) return;
    POP.el.remove();
    if (POP.keyEl) POP.keyEl.removeEventListener('keydown', POP.key);
    const btn = POP.btn;
    if (btn) { btn.setAttribute('aria-expanded', 'false'); btn.removeAttribute('aria-activedescendant'); if (focusBack) btn.focus(); }
    Object.assign(POP, { el: null, sel: null, btn: null, items: [], active: -1, q: null, draw: null, place: null, key: null, keyEl: null });
  }
  function pickAt(i) {
    const sel = POP.sel, it = POP.items[i];
    if (!sel || !it || it.disabled) return;
    closePop(true);
    choose(sel, it.index);
  }
  function choose(sel, index) {
    if (sel.selectedIndex === index) return;
    sel.selectedIndex = index;
    sel.dispatchEvent(new Event('input', { bubbles: true }));
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function openPop(sel) {
    const e = SEL.get(sel);
    if (!e || e.btn.disabled) return;
    if (POP.sel === sel) { closePop(); return; }
    closePop();
    const btn = e.btn;
    sync(sel);
    const items = readOptions(sel);
    const cur = sel.selectedIndex;
    const withSearch = items.length > 8;
    const host = btn.closest('dialog') || document.body;
    const el = document.createElement('div');
    el.className = 'sel2-pop';
    const listId = btn.getAttribute('aria-controls');
    el.innerHTML = html`${withSearch ? html`<div class="cbx-search">${SEARCH_ICO}<input type="text" class="cbx-q sel2-q" placeholder="Search…" aria-label="Search" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="true" aria-controls="${listId}"></div>` : ''}<div class="sel2-list" role="listbox" id="${listId}"></div>`;
    host.appendChild(el);
    btn.setAttribute('aria-expanded', 'true');
    const q = el.querySelector('.sel2-q'), list = el.querySelector('.sel2-list');
    const label = sel.getAttribute('aria-label') || btn.getAttribute('aria-label');
    if (label) list.setAttribute('aria-label', label);
    if (sel.closest('[translate="no"]')) list.setAttribute('translate', 'no');
    Object.assign(POP, { el, sel, btn, items, q, active: -1 });
    let shown = items.map((_, i) => i);        // indexes into items that are visible
    const idOf = i => listId + '-o' + i;
    const draw = () => {
      const fresh = readOptions(sel);
      if (fresh.length !== POP.items.length || fresh.some((o, i) => o.value !== POP.items[i].value || o.label !== POP.items[i].label || o.disabled !== POP.items[i].disabled)) POP.items = fresh;
      const all = POP.items, curIdx = sel.selectedIndex;
      const hit = new Set(filterSelectOptions(all, q ? q.value : '').map(o => o.index));
      shown = all.map((o, i) => i).filter(i => hit.has(all[i].index));
      const rows = []; let g = null;
      shown.forEach(i => {
        const o = all[i];
        if (o.group && o.group !== g) rows.push(html`<div class="sel2-grp" role="presentation">${o.group}</div>`);
        g = o.group;
        const on = o.index === curIdx;
        rows.push(html`<div class="sel2-opt${on ? ' on' : ''}${o.disabled ? ' dis' : ''}${i === POP.active ? ' active' : ''}" role="option" id="${idOf(i)}" aria-selected="${on}"${o.disabled ? raw(' aria-disabled="true"') : ''} data-i="${i}"><span>${o.label || '—'}</span>${on ? CHECK : ''}</div>`);
      });
      list.innerHTML = rows.length ? html`${rows}` : html`<div class="sel2-empty">No results</div>`;
      if (!shown.includes(POP.active)) setActive(shown.find(i => all[i].index === curIdx && !all[i].disabled) ?? shown.find(i => !all[i].disabled) ?? -1, false);
    };
    const setActive = (i, scroll) => {
      POP.active = i;
      const key = q || btn;
      list.querySelectorAll('.sel2-opt').forEach(x => x.classList.toggle('active', +x.dataset.i === i));
      const node = i >= 0 ? list.querySelector('[data-i="' + i + '"]') : null;
      if (node) { key.setAttribute('aria-activedescendant', node.id); if (scroll !== false) node.scrollIntoView({ block: 'nearest' }); }
      else key.removeAttribute('aria-activedescendant');
    };
    // move among the visible, enabled options
    const step = d => {
      const vis = shown.map(i => POP.items[i]);
      const at = shown.indexOf(POP.active);
      const n = d === 'first' ? nextEnabledIndex(vis, -1, 1) : d === 'last' ? nextEnabledIndex(vis, vis.length, -1) : nextEnabledIndex(vis, at < 0 ? (d > 0 ? -1 : vis.length) : at, d);
      if (n >= 0) setActive(shown[n]);
    };
    const key = ev => {
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); step(ev.key === 'ArrowDown' ? 1 : -1); }
      else if (ev.key === 'Home' && !q) { ev.preventDefault(); step('first'); }
      else if (ev.key === 'End' && !q) { ev.preventDefault(); step('last'); }
      else if (ev.key === 'Enter' || (ev.key === ' ' && !q && !typedKeys)) { ev.preventDefault(); ev.stopPropagation(); if (POP.active >= 0) pickAt(POP.active); else closePop(true); }
      else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); closePop(true); }
      else if (ev.key === 'Tab') closePop();
      else if (!q && ev.key.length === 1 && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
        ev.preventDefault();
        const now = Date.now(); typedKeys = now - typedAt > 700 ? ev.key : typedKeys + ev.key; typedAt = now;
        const i = typeAheadIndex(shown.map(j => POP.items[j]), typedKeys, shown.indexOf(POP.active));
        if (i >= 0) setActive(shown[i]);
      }
    };
    POP.key = key; POP.draw = draw; POP.keyEl = q || btn;
    (q || btn).addEventListener('keydown', key);
    if (q) q.addEventListener('input', () => { POP.active = -1; draw(); });
    el.addEventListener('mousedown', ev => { const x = ev.target.closest('.sel2-opt'); if (x) { ev.preventDefault(); pickAt(+x.dataset.i); } else if (!ev.target.closest('.sel2-q')) ev.preventDefault(); });
    el.addEventListener('mousemove', ev => { const x = ev.target.closest('.sel2-opt:not(.dis)'); if (x && +x.dataset.i !== POP.active) setActive(+x.dataset.i, false); });
    // under the trigger, or above it when there is more room there
    POP.place = () => {
      const r = btn.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight) { closePop(); return; }
      const w = Math.min(Math.max(r.width, 200), innerWidth - 16);
      el.style.width = w + 'px';
      el.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px';
      const searchH = q ? 49 : 0, below = innerHeight - r.bottom - 14, above = r.top - 14;
      const up = below < Math.min(240, items.length * 36 + searchH + 12) && above > below;
      const room = Math.max(120, (up ? above : below) - searchH - 6);
      list.style.maxHeight = Math.min(300, room) + 'px';
      const h = el.offsetHeight;
      el.style.top = (up ? Math.max(8, r.top - h - 6) : r.bottom + 6) + 'px';
    };
    draw();
    POP.place();
    const on = list.querySelector('.sel2-opt.on');
    if (on) on.scrollIntoView({ block: 'nearest' });
    typedKeys = '';
    (q || btn).focus();
  }

  // the trigger: click, Enter, Space, arrows open it; letters pickAt the next option starting with them
  document.addEventListener('click', ev => {
    const btn = ev.target.closest && ev.target.closest('.sel2-trigger');
    if (btn) {
      const sel = btn.previousElementSibling;
      if (sel && SEL.has(sel)) { ev.preventDefault(); openPop(sel); }
      return;
    }
    // a label's text opens its dropdown (the select itself is hidden)
    const lab = ev.target.closest && ev.target.closest('label');
    if (lab && lab.control && SEL.has(lab.control) && !ev.target.closest('button, a, input, select, textarea, .help')) { ev.preventDefault(); openPop(lab.control); }
  });
  document.addEventListener('keydown', ev => {
    const btn = ev.target.closest && ev.target.closest('.sel2-trigger');
    if (!btn) return;
    const sel = btn.previousElementSibling;
    if (!sel || !SEL.has(sel)) return;
    if (POP.btn === btn) return;                    // open: the list's own handler has it
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp' || ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); openPop(sel); }
    else if (ev.key.length === 1 && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      ev.preventDefault();
      const now = Date.now(); typedKeys = now - typedAt > 700 ? ev.key : typedKeys + ev.key; typedAt = now;
      const items = readOptions(sel), at = items.findIndex(o => o.index === sel.selectedIndex);
      const i = typeAheadIndex(items, typedKeys, at);
      if (i >= 0) choose(sel, items[i].index);
    }
  });
  // code that focuses the select (a form that wants an answer) lands on the trigger
  document.addEventListener('focusin', ev => { const e = ev.target instanceof HTMLSelectElement ? SEL.get(ev.target) : null; if (e && !e.btn.hidden) e.btn.focus(); });
  document.addEventListener('mousedown', ev => { if (POP.el && !POP.el.contains(ev.target) && !(POP.btn && POP.btn.contains(ev.target))) closePop(); }, true);
  window.addEventListener('resize', () => { if (POP.place) POP.place(); });
  window.addEventListener('scroll', ev => { if (POP.place && !(POP.el && POP.el.contains(ev.target))) POP.place(); }, true);
  // a change from code (select.value = …) shows in the trigger too
  document.addEventListener('change', ev => { if (ev.target instanceof HTMLSelectElement) sync(ev.target); }, true);
  if (typeof HTMLSelectElement !== 'undefined') ['value', 'selectedIndex'].forEach(p => {
    const d = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, p);
    if (d && d.set) Object.defineProperty(HTMLSelectElement.prototype, p, { configurable: true, enumerable: d.enumerable, get: d.get, set(v) { d.set.call(this, v); sync(this); } });
  });
  function scan(root) {
    if (!root || root.nodeType !== 1) return;
    if (root.tagName === 'SELECT') enhance(root);
    $$('select', root).forEach(enhance);
  }
  if (typeof MutationObserver !== 'undefined' && !coarse.matches) {
    new MutationObserver(recs => recs.forEach(r => r.addedNodes.forEach(scan))).observe(document.documentElement, { childList: true, subtree: true });
    scan(document.body);
  }

