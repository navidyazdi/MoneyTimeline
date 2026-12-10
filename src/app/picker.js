  import { $, $$, DATE_RE, E, SHORT_M, dFull, dateFmt, daysIn, html, isoOf, mIdx, mLong, mMid, num, okMonth, ordinal, raw, todayIso } from './core.js';
  import { state } from './state.js';
  import { toast } from './actions.js';
  import { prefs } from './prefs.js';
  /* ---------- picker: month, date and day of the month ---------- */
  export const CAL_ICON = raw('<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="3" width="12" height="11" rx="2"/><path d="M2 6.5h12M5.5 1.8v2.4M10.5 1.8v2.4"/></svg>');
  const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
  const PK = { el: null, btn: null, kind: '', mode: 'days', y: 0, m: 0, cur: '', min: '', max: '' };
  function pickText(kind, v) {
    if (kind === 'month') return okMonth(v) ? mMid(mIdx(v)) : '';
    if (kind === 'date') {
      if (DATE_RE.test(v)) return dFull(mIdx(v.slice(0, 7)), +v.slice(8, 10));
      if (okMonth(v)) return mLong(mIdx(v)) + ' (whole month)';
      return '';
    }
    if (kind === 'dom') { const n = Math.round(num(v)); return n >= 1 && n <= 31 ? 'The ' + ordinal(n) : ''; }
    return '';
  }
  export function setPick(btn, v) {
    btn.value = v || '';
    const t = pickText(btn.dataset.pk, btn.value);
    const pv = btn.querySelector('.pv');
    if (pv) { pv.textContent = t || btn.dataset.ph || 'Choose'; pv.classList.toggle('ph', !t); }
    const ti = btn.parentElement && btn.parentElement.classList.contains('pick-wrap') && btn.parentElement.querySelector('.pick-type');
    if (ti && document.activeElement !== ti) { ti.value = typedText(btn.dataset.pk, btn.value); ti.classList.remove('bad'); ti.removeAttribute('aria-invalid'); }
  }
  // the days your total money is below zero (engine.js: dailyTotals), red in the calendar (asked 2026-11-08)
  function negDays() {
    const c = state.c;
    if (!c) return new Set();
    if (!c.negIso) {
      if (!c.days) c.days = E.dailyTotals(c);
      c.negIso = new Set(c.days.filter(p => p.v < -0.005).map(p => isoOf(Math.floor(p.mi / 12), p.mi % 12, p.d)));
    }
    return c.negIso;
  }
  export function pickBtnHtml(domId, name, value, kind, o) {
    o = o || {};
    const t = pickText(kind, String(value == null ? '' : value));
    return html`<button type="button" class="pick" id="${domId}" name="${name}" value="${value == null ? '' : value}" data-pk="${kind}" data-ph="${o.ph || 'Choose'}"${o.clear ? raw(' data-clear="1"') : ''}${o.whole ? raw(' data-whole="1"') : ''} aria-haspopup="dialog" aria-expanded="false"><span class="pv${t ? '' : ' ph'}">${t || o.ph || 'Choose'}</span>${CAL_ICON}</button>`;
  }
  export function initPicks() {
    $$('.pick').forEach(b => { if (!b.querySelector('svg')) b.insertAdjacentHTML('beforeend', CAL_ICON); });
    typePicks(document);
    new MutationObserver(() => typePicks(document)).observe(document.body, { childList: true, subtree: true });
  }
  /* typing a date: 'both' shows a text box next to the calendar button, 'type' hides the button,
     'picker' keeps only the button. Touch screens and mouse screens have their own setting. */
  const dateEntry = () => {
    const touch = window.matchMedia && matchMedia('(pointer: coarse)').matches;
    try { return (touch ? prefs.dateInputTouch : prefs.dateInputMouse) || (touch ? 'picker' : 'both'); } catch (e) { return touch ? 'picker' : 'both'; }
  };
  function typedText(kind, v) {
    v = String(v || '');
    if (kind === 'dom') return v;
    const numeric = dateFmt() === 'num';
    if (okMonth(v)) return numeric ? v.slice(5) + '/' + v.slice(0, 4) : SHORT_M.format(new Date(+v.slice(0, 4), +v.slice(5) - 1, 15)) + ' ' + v.slice(0, 4);
    if (!DATE_RE.test(v)) return '';
    return numeric ? v.slice(8, 10) + '/' + v.slice(5, 7) + '/' + v.slice(0, 4) : +v.slice(8, 10) + ' ' + SHORT_M.format(new Date(+v.slice(0, 4), +v.slice(5, 7) - 1, 15)) + ' ' + v.slice(0, 4);
  }
  const TYPE_HINT = { date: () => 'e.g. 21 oct or 21/10/2026', month: () => 'e.g. Oct 2026 or 10/2026', dom: () => 'Day, e.g. 25' };
  function typePicks(root) {
    const mode = dateEntry();
    root.querySelectorAll('.pick:not([data-tx])').forEach(btn => {
      btn.dataset.tx = mode;
      if (mode === 'picker' || !TYPE_HINT[btn.dataset.pk]) return;
      const wrap = document.createElement('span');
      wrap.className = 'pick-wrap' + (mode === 'type' ? ' type-only' : '');
      btn.replaceWith(wrap);
      const inp = document.createElement('input');
      inp.type = 'text'; inp.className = 'pick-type'; inp.autocomplete = 'off';
      inp.inputMode = btn.dataset.pk === 'dom' ? 'numeric' : 'text';
      inp.placeholder = TYPE_HINT[btn.dataset.pk]();
      inp.value = typedText(btn.dataset.pk, btn.value);
      inp.setAttribute('aria-label', btn.getAttribute('aria-label') || (btn.closest('label') && btn.closest('label').querySelector('span') ? btn.closest('label').querySelector('span').textContent : 'Date') || 'Date');
      wrap.append(inp, btn);
      if (mode === 'type') btn.tabIndex = -1;
    });
  }
  function commitTyped(inp) {
    const btn = inp.parentElement && inp.parentElement.querySelector('.pick');
    if (!btn) return true;
    const s = inp.value.trim(), kind = btn.dataset.pk;
    let v = s ? E.parseTypedDate(s, { kind, today: todayIso(), whole: !!btn.dataset.whole }) : '';
    const bad = s ? !v || (kind === 'date' && DATE_RE.test(v) && ((btn.dataset.min && v < btn.dataset.min) || (btn.dataset.max && v > btn.dataset.max)))
      : !(btn.dataset.clear || kind === 'dom');
    inp.classList.toggle('bad', bad);
    inp.setAttribute('aria-invalid', bad ? 'true' : 'false');
    if (bad) { inp.title = s ? 'We couldn’t read this date. Try 21/10/2026, 21 oct or today: the day comes first.' : 'Please enter a date.'; return false; }
    inp.title = '';
    if (v !== btn.value) { setPick(btn, v); btn.dispatchEvent(new Event('change', { bubbles: true })); }
    else inp.value = typedText(kind, v);
    return true;
  }
  document.addEventListener('change', ev => { if (ev.target.classList && ev.target.classList.contains('pick-type')) { ev.stopPropagation(); commitTyped(ev.target); } }, true);
  document.addEventListener('keydown', ev => {
    if (ev.key !== 'Enter' || !ev.target.classList || !ev.target.classList.contains('pick-type')) return;
    ev.preventDefault();          // Enter reads the date; it doesn't save the form
    commitTyped(ev.target);
  });
  // a date typed and not read yet: read it, and stop if it can't be read. Only the boxes on screen: a field hidden
  // by its switch (the loan's "When it comes in" while that box is off) is left empty and must not block Save
  // (found 2026-11-07: a loan or debt couldn't be saved at all).
  document.addEventListener('submit', ev => {
    const bad = [...ev.target.querySelectorAll('.pick-type')].filter(i => i.getClientRects().length && !commitTyped(i));
    if (bad.length) { ev.preventDefault(); ev.stopImmediatePropagation(); bad[0].focus(); toast('Please check the date: we couldn’t read it.'); }
  }, true);
  const pkRange = iso => (!PK.min || iso >= PK.min) && (!PK.max || iso <= PK.max);
  const pkMonthOk = ym => (!PK.min || ym >= PK.min.slice(0, 7)) && (!PK.max || ym <= PK.max.slice(0, 7));
  function pkClamp(iso) { if (PK.min && iso < PK.min) return PK.min; if (PK.max && iso > PK.max) return PK.max; return iso; }
  function pkClose(focusBack) {
    if (!PK.el) return;
    PK.el.remove(); PK.el = null;
    if (PK.btn) { PK.btn.setAttribute('aria-expanded', 'false'); if (focusBack) PK.btn.focus(); }
    PK.btn = null;
  }
  function pkOpen(btn) {
    if (PK.btn === btn) { pkClose(true); return; }
    pkClose(false);
    PK.btn = btn; PK.kind = btn.dataset.pk; PK.min = btn.dataset.min || ''; PK.max = btn.dataset.max || '';
    const v = btn.value, today = todayIso();
    if (PK.kind === 'dom') { PK.mode = 'dom'; PK.cur = String(Math.round(num(v)) || 1); }
    else if (PK.kind === 'month') {
      PK.mode = 'months';
      const ym = okMonth(v) ? v : today.slice(0, 7);
      PK.cur = ym; PK.y = +ym.slice(0, 4); PK.m = +ym.slice(5) - 1;
    } else {
      PK.mode = 'days';
      const iso = pkClamp(DATE_RE.test(v) ? v : okMonth(v) ? v + '-01' : today);
      PK.cur = iso; PK.y = +iso.slice(0, 4); PK.m = +iso.slice(5, 7) - 1;
    }
    const el = document.createElement('div');
    el.className = 'picker';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', PK.kind === 'dom' ? 'Choose a day of the month' : PK.kind === 'month' ? 'Choose a month' : 'Choose a date');
    el.addEventListener('click', pkClick);
    el.addEventListener('keydown', pkKey);
    (btn.closest('dialog') || document.body).appendChild(el);
    PK.el = el;
    btn.setAttribute('aria-expanded', 'true');
    pkRender(true);
  }
  function pkPlace() {
    const el = PK.el;
    if (!el) return;
    if (window.innerWidth <= 520) { el.style.left = ''; el.style.top = ''; return; }
    const r = PK.btn.getBoundingClientRect();
    const w = el.offsetWidth, h = el.offsetHeight;
    const left = Math.min(Math.max(8, r.left), window.innerWidth - w - 8);
    let top = r.bottom + 6;
    if (top + h > window.innerHeight - 8) top = r.top - h - 6 >= 8 ? r.top - h - 6 : Math.max(8, window.innerHeight - h - 8);
    el.style.left = left + 'px';
    el.style.top = top + 'px';
  }
  function pkRender(focus) {
    const el = PK.el;
    if (!el) return;
    const btn = PK.btn, val = btn.value, today = todayIso();
    const nav = (title, clickable) => html`<div class="pk-head"><button type="button" class="pk-nav" data-pk-act="prev" aria-label="Previous">\u2039</button>${clickable ? html`<button type="button" class="pk-title" data-pk-act="title" aria-label="Pick another month or year">${title}</button>` : html`<span class="pk-title static">${title}</span>`}<button type="button" class="pk-nav" data-pk-act="next" aria-label="Next">\u203a</button></div>`;
    const act = (a, label, cls, dis) => html`<button type="button" class="btn small${cls ? ' ' + cls : ''}" data-pk-act="${a}"${dis ? ' disabled' : ''}>${label}</button>`;
    let head = '', body = '', foot = [];
    if (PK.mode === 'days') {
      const lead = (new Date(PK.y, PK.m, 1).getDay() + 6) % 7;
      const start = new Date(PK.y, PK.m, 1 - lead);
      const cells = [];
      for (let i = 0; i < 42; i++) {
        const dt = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
        const iso = isoOf(dt.getFullYear(), dt.getMonth(), dt.getDate());
        const label = dFull(dt.getFullYear() * 12 + dt.getMonth(), dt.getDate());
        const below = negDays().has(iso);
        cells.push(html`<button type="button" class="pk-cell${dt.getMonth() !== PK.m ? ' out' : ''}${iso === today ? ' today' : ''}${below ? ' neg' : ''}" data-iso="${iso}" tabindex="${iso === PK.cur ? 0 : -1}" aria-label="${below ? label + ' · ' + MTI18n.t('your money is below zero') : label}"${below ? html` title="${MTI18n.t('Your money is below zero on this day')}"` : ''} aria-pressed="${iso === val ? 'true' : 'false'}"${pkRange(iso) ? '' : ' disabled'}>${dt.getDate()}</button>`);
      }
      head = nav(mLong(PK.y * 12 + PK.m), true);
      body = html`<div class="pk-grid">${WEEKDAYS.map(d => html`<span class="pk-dow">${d}</span>`)}${cells}</div>`;
      foot = [btn.dataset.whole ? act('whole', 'Whole month') : '', btn.dataset.clear ? act('clear', 'Clear', 'ghost') : '', act('today', 'Today', '', !pkRange(today))];
      // the month bar: its Plan start and Plan end buttons are here too (on a phone they don't fit in the bar)
      if (btn.id === 'vbPick') foot = [act('start', 'Plan start', 'ghost'), foot, act('end', 'Plan end', 'ghost')];
    } else if (PK.mode === 'months') {
      head = nav(String(PK.y), false);
      const cells = [];
      for (let m = 0; m < 12; m++) {
        const ym = isoOf(PK.y, m, 0);
        cells.push(html`<button type="button" class="pk-cell" data-ym="${ym}" tabindex="${ym === PK.cur ? 0 : -1}" aria-label="${mLong(PK.y * 12 + m)}" aria-pressed="${(PK.kind === 'month' ? ym === val : false) ? 'true' : 'false'}"${pkMonthOk(ym) ? '' : ' disabled'}>${SHORT_M.format(new Date(PK.y, m, 15))}</button>`);
      }
      body = html`<div class="pk-grid months">${cells}</div>`;
      if (PK.kind === 'month') foot = [btn.dataset.clear ? act('clear', 'Clear', 'ghost') : '', act('today', 'This month', '', !pkMonthOk(today.slice(0, 7)))];
    } else {
      head = raw('<div class="pk-head"><span></span><span class="pk-title static">Day of the month</span><span></span></div>');
      const cells = [];
      for (let d = 1; d <= 31; d++) cells.push(html`<button type="button" class="pk-cell" data-d="${d}" tabindex="${String(d) === PK.cur ? 0 : -1}" aria-label="${ordinal(d)}" aria-pressed="${String(d) === val ? 'true' : 'false'}">${d}</button>`);
      body = html`<div class="pk-grid">${cells}</div>`;
      foot = act('any', 'Any day', 'ghost');
    }
    el.innerHTML = html`${head}${body}<div class="pk-foot">${foot}</div>`;
    pkPlace();
    if (focus) { const f = el.querySelector('.pk-cell[tabindex="0"]:not(:disabled)') || el.querySelector('.pk-cell:not(:disabled)'); if (f) f.focus({ preventScroll: true }); }
  }
  function pkChoose(v) {
    const b = PK.btn;
    if (!b) return;
    setPick(b, v);
    pkClose(true);
    b.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function pkClick(ev) {
    const t = ev.target.closest('button');
    if (!t || t.disabled) return;
    if (t.classList.contains('pk-cell')) {
      if (PK.mode === 'days') return pkChoose(t.dataset.iso);
      if (PK.mode === 'dom') return pkChoose(t.dataset.d);
      const ym = t.dataset.ym;
      if (PK.kind === 'month') return pkChoose(ym);
      const dim = daysIn(+ym.slice(0, 4) * 12 + (+ym.slice(5) - 1));
      PK.y = +ym.slice(0, 4); PK.m = +ym.slice(5) - 1;
      PK.cur = pkClamp(isoOf(PK.y, PK.m, Math.min(+PK.cur.slice(8, 10) || 1, dim)));
      PK.mode = 'days';
      return pkRender(true);
    }
    switch (t.dataset.pkAct) {
      case 'prev': case 'next': {
        const s = t.dataset.pkAct === 'prev' ? -1 : 1;
        if (PK.mode === 'days') {
          const d = new Date(PK.y, PK.m + s, 1);
          PK.y = d.getFullYear(); PK.m = d.getMonth();
          const dim = daysIn(PK.y * 12 + PK.m);
          PK.cur = pkClamp(isoOf(PK.y, PK.m, Math.min(+PK.cur.slice(8, 10) || 1, dim)));
        } else { PK.y += s; PK.cur = PK.y + '-' + PK.cur.slice(5, 7); }
        pkRender(false);
        { const again = PK.el && PK.el.querySelector(`[data-pk-act="${t.dataset.pkAct}"]`); if (again) again.focus({ preventScroll: true }); }
        break;
      }
      case 'title': PK.mode = 'months'; PK.cur = isoOf(PK.y, PK.m, 0); pkRender(true); break;
      case 'clear': case 'any': pkChoose(''); break;
      case 'whole': pkChoose(isoOf(PK.y, PK.m, 0)); break;
      case 'today': pkChoose(PK.kind === 'month' ? todayIso().slice(0, 7) : todayIso()); break;
      case 'start': pkClose(true); $('#vbStart').click(); break;
      case 'end': pkClose(true); $('#vbEnd').click(); break;
    }
  }
  function shiftMonths(d, n) {
    const day = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + n);
    d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  }
  function pkKey(ev) {
    const k = ev.key;
    if (!ev.target.classList || !ev.target.classList.contains('pk-cell')) return;
    let handled = true;
    if (PK.mode === 'days') {
      const d = new Date(+PK.cur.slice(0, 4), +PK.cur.slice(5, 7) - 1, +PK.cur.slice(8, 10));
      const dow = (d.getDay() + 6) % 7;
      switch (k) {
        case 'ArrowLeft': d.setDate(d.getDate() - 1); break;
        case 'ArrowRight': d.setDate(d.getDate() + 1); break;
        case 'ArrowUp': d.setDate(d.getDate() - 7); break;
        case 'ArrowDown': d.setDate(d.getDate() + 7); break;
        case 'Home': d.setDate(d.getDate() - dow); break;
        case 'End': d.setDate(d.getDate() + (6 - dow)); break;
        case 'PageUp': shiftMonths(d, ev.shiftKey ? -12 : -1); break;
        case 'PageDown': shiftMonths(d, ev.shiftKey ? 12 : 1); break;
        default: handled = false;
      }
      if (handled) {
        const iso = pkClamp(isoOf(d.getFullYear(), d.getMonth(), d.getDate()));
        PK.cur = iso; PK.y = +iso.slice(0, 4); PK.m = +iso.slice(5, 7) - 1;
      }
    } else if (PK.mode === 'months') {
      let idx = +PK.cur.slice(0, 4) * 12 + (+PK.cur.slice(5, 7) - 1);
      switch (k) {
        case 'ArrowLeft': idx -= 1; break;
        case 'ArrowRight': idx += 1; break;
        case 'ArrowUp': idx -= 3; break;
        case 'ArrowDown': idx += 3; break;
        case 'PageUp': idx -= 12; break;
        case 'PageDown': idx += 12; break;
        case 'Home': idx -= idx % 12; break;
        case 'End': idx += 11 - (idx % 12); break;
        default: handled = false;
      }
      if (handled) {
        const ym = isoOf(Math.floor(idx / 12), idx % 12, 0);
        if (pkMonthOk(ym)) { PK.cur = ym; PK.y = Math.floor(idx / 12); }
      }
    } else {
      let n = +PK.cur;
      switch (k) {
        case 'ArrowLeft': n -= 1; break;
        case 'ArrowRight': n += 1; break;
        case 'ArrowUp': n -= 7; break;
        case 'ArrowDown': n += 7; break;
        case 'Home': n = 1; break;
        case 'End': n = 31; break;
        default: handled = false;
      }
      if (handled) PK.cur = String(Math.max(1, Math.min(31, n)));
    }
    if (handled) { ev.preventDefault(); pkRender(true); }
  }
  // open from any trigger; close on Escape, outside click, focus leaving, scrolling
  document.addEventListener('click', ev => {
    const b = ev.target.closest('button.pick');
    if (b) { ev.preventDefault(); pkOpen(b); }
  });
  document.addEventListener('keydown', ev => {
    if (ev.key === 'Escape' && PK.el) { ev.preventDefault(); ev.stopPropagation(); pkClose(true); return; }
    if (ev.key === 'ArrowDown' && !PK.el && ev.target.matches && ev.target.matches('button.pick')) { ev.preventDefault(); pkOpen(ev.target); }
  }, true);
  document.addEventListener('pointerdown', ev => {
    if (PK.el && !PK.el.contains(ev.target) && !(PK.btn && PK.btn.contains(ev.target))) pkClose(false);
  });
  document.addEventListener('focusin', ev => {
    if (PK.el && !PK.el.contains(ev.target) && !(PK.btn && PK.btn.contains(ev.target))) pkClose(false);
  });
  window.addEventListener('scroll', ev => {
    if (PK.el && window.innerWidth > 520 && !PK.el.contains(ev.target)) pkClose(false);
  }, true);
  window.addEventListener('resize', pkPlace);

