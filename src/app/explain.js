  import { $, $$, E, dFull, dLabel, html, mLong, raw } from './core.js';
  import { HELP } from './help-texts.js';
  import { exact, money, state } from './state.js';
  import { clearEditPills } from './focus.js';
  import { ask, askDlg, toast } from './actions.js';
  /* ---------- where a number comes from: a double-click (or double-tap) on it; Ctrl+Shift+click works too ---------- */
  const X = { stack: [], fwd: [], byKind: false, open: new Set() };
  // the kinds a long breakdown can be grouped in, in this order (review, 2026-11-03: a balance had some 30 lines)
  const X_GROUPS = [['income', 'Income'], ['extra', 'One-time income'], ['costs', 'Regular costs'], ['budget', 'Into budget pots'], ['loans', 'Loan payments'], ['debts', 'Debt payments'], ['spend', 'One-time spending'], ['saved', 'Set aside'], ['move', 'Between your accounts']];
  const X_GROUP_FROM = 8;   // from this many lines on, the window offers the grouped view
  try { X.byKind = localStorage.getItem('money-timeline-breakdown') === 'kind'; } catch (e) { /* storage unavailable */ }
  function explainHtml(spec) {
    const c = state.c, x = c && E.explain(c, spec);
    if (!x) return null;
    const mi = c.S + spec.i;
    const when = spec.day ? dFull(mi, spec.day) : mLong(mi);
    // a signed list (a balance, in minus out, left over) gets + and -, money in is green; a list of money out, money set
    // aside or the parts of one item shows the amounts as they are
    const unsigned = ['out', 'aside', 'groups', 'item'].includes(spec.what);
    const amt = v => unsigned ? exact(Math.abs(v)) : v > 0.004 ? html`<span class="pos">+${exact(v)}</span>` : (v < -0.004 ? '−' : '') + exact(Math.abs(v));
    const bal = v => (v < -0.004 ? '−' : '') + exact(Math.abs(v));   // a balance or running total: as it is
    const note = l => [l.note, l.base != null ? exact(l.base) : ''].filter(Boolean).join(' ');
    const label = l => html`<td>${l.label}${l.day ? html` <span class="muted">${dLabel(mi, l.day)}</span>` : ''}${note(l) ? html`<small>${note(l)}</small>` : ''}</td>`;
    // each step: what it adds or takes away, then the balance (or running total) after it
    const row = l => html`<tr${l.x ? html` data-xl="${JSON.stringify(l.x)}" tabindex="0" role="button" title="Show how this one is worked out"` : ''}>${label(l)}<td class="x-amt">${amt(l.amount)}</td><td class="x-run">${l.after == null ? '' : bal(l.after)}</td></tr>`;
    const balRow = (l, cls) => html`<tr class="${cls}">${label(l)}<td class="x-amt"></td><td class="x-run">${bal(l.amount)}</td></tr>`;
    // in date order, with the balance after every step; or by kind: a folding group per kind with its subtotal
    const canGroup = x.lines.length >= X_GROUP_FROM && x.lines.every(l => l.group);
    const byKind = canGroup && X.byKind;
    const grouped = () => X_GROUPS.map(([g, name]) => {
      const ls = x.lines.filter(l => l.group === g);
      if (!ls.length) return '';
      const open = X.open.has(g), sum = ls.reduce((a, l) => a + l.amount, 0);
      return html`<tr class="x-grp"><td><button type="button" class="x-grp-btn" data-xgrp="${g}" aria-expanded="${open}"><span class="car">${open ? '▾' : '▸'}</span><span>${name}</span><small>${ls.length} ${ls.length === 1 ? 'line' : 'lines'}</small></button></td><td class="x-amt">${amt(sum)}</td><td class="x-run"></td></tr>${open ? ls.map(l => row(Object.assign({}, l, { after: null }))) : ''}`;
    });
    const lines = !x.lines.length ? raw('<tr><td colspan="3" class="muted">Nothing this month.</td></tr>') : byKind ? grouped() : x.lines.map(row);
    // money with no date at all: in no month, so listed apart and not added up
    const undated = x.undated.length ? html`<tbody class="x-undated"><tr class="x-sec"><td colspan="3">No date: not counted in any month<small>Give these a date in Income & costs to count them in your plan.</small></td></tr>${x.undated.map(l => html`<tr>${label(l)}<td class="x-amt">${amt(l.amount)}</td><td class="x-run"></td></tr>`)}</tbody>` : '';
    // amounts shown apart and not added (the debt breakdown: loans left out of debt totals)
    const apart = x.apart ? html`<tbody class="x-undated"><tr class="x-sec"><td colspan="3">${x.apart.title}<small>${x.apart.note}</small></td></tr>${x.apart.rows.map(r => html`<tr><td>${r.label}${r.note ? html`<small>${r.note}</small>` : ''}</td><td class="x-amt">${money(r.amount)}</td><td></td></tr>`)}</tbody>` : '';
    const ok = x.shown == null || Math.abs(x.total.amount - x.shown) < 0.01;
    return {
      title: x.name,
      body: html`${X.stack.length || X.fwd.length ? html`<div class="x-nav">${X.stack.length ? raw('<button type="button" class="btn small ghost x-back" data-xback>‹ Back</button>') : ''}${X.fwd.length ? raw('<button type="button" class="btn small ghost x-fwd" data-xfwd>Forward ›</button>') : ''}</div>` : ''}
        <div class="x-when-row"><p class="x-when">${x.subject ? html`<b translate="no">${x.subject}</b><span> · </span>` : ''}<span translate="no">${when}</span></p>${canGroup ? html`<div class="seg small" role="radiogroup" aria-label="Order"><label><input type="radio" name="xOrder" value="date"${byKind ? '' : ' checked'}><span>In date order</span></label><label><input type="radio" name="xOrder" value="kind"${byKind ? ' checked' : ''}><span>By kind</span></label></div>` : ''}</div>
        <table class="x-table"><thead><tr><th></th><th class="x-amt">Amount</th><th class="x-run">${byKind ? '' : x.runLabel}</th></tr></thead><tbody>${x.start ? balRow(x.start, 'x-start') : ''}${lines}${balRow({ label: x.total.label, amount: x.total.amount }, 'x-total')}</tbody>${undated}${apart}</table>
        <p class="x-check${ok ? '' : ' off'}">${ok ? 'This adds up to the number on screen' + (x.shown != null ? ` (${money(x.shown)}, rounded)` : '') + '.' : `This doesn’t match the number on screen (${exact(x.shown)}). Please report it as a bug.`}${x.lines.some(l => l.x) ? ' Click a line to see how it is worked out.' : ''}</p>`,
    };
  }
  function showExplain(spec) {
    const h = explainHtml(spec);
    if (!h) { toast('There’s nothing to explain for this number.'); return; }
    X.spec = spec;
    if (askDlg.open && askDlg.dataset.explain) { $('#askTitle').textContent = h.title; $('#askBody').innerHTML = h.body; return; }
    ask({ title: h.title, body: h.body, ok: 'Close', cancel: false }).then(() => { delete askDlg.dataset.explain; X.stack = []; X.fwd = []; });
    askDlg.dataset.explain = '1';
  }
  // inside the window: a line opens its own explanation; Back and Forward move between the ones you opened
  $('#askBody').addEventListener('click', ev => {
    if (!askDlg.dataset.explain) return;
    if (ev.target.closest('[data-xback]')) { const prev = X.stack.pop(); if (prev) { X.fwd.push(X.spec); showExplain(prev); } return; }
    if (ev.target.closest('[data-xfwd]')) { const next = X.fwd.pop(); if (next) { X.stack.push(X.spec); showExplain(next); } return; }
    const gb = ev.target.closest('[data-xgrp]');
    if (gb) { const g = gb.dataset.xgrp; if (X.open.has(g)) X.open.delete(g); else X.open.add(g); showExplain(X.spec); const again = $(`#askBody [data-xgrp="${g}"]`); if (again) again.focus(); return; }
    const tr = ev.target.closest('tr[data-xl]');
    if (!tr) return;
    let spec = null; try { spec = JSON.parse(tr.dataset.xl); } catch (e) { return; }
    X.stack.push(X.spec); X.fwd = [];
    showExplain(spec);
  });
  $('#askBody').addEventListener('change', ev => {
    if (!askDlg.dataset.explain || ev.target.name !== 'xOrder') return;
    X.byKind = ev.target.value === 'kind';
    try { localStorage.setItem('money-timeline-breakdown', X.byKind ? 'kind' : 'date'); } catch (e) { /* ignore */ }
    showExplain(X.spec);
  });
  const xKeys = ev => (ev.ctrlKey || ev.metaKey) && ev.shiftKey;
  // a double-click, or two taps on a touch screen, opens the number; before the item around it (which opens on a
  // double-click too) gets the click. The first click does what it always did.
  let lastXClick = { el: null, t: 0 };
  document.addEventListener('click', ev => {
    const el = ev.target.closest && ev.target.closest('[data-x]');
    if (!el) return;
    const now = Date.now(), twice = ev.detail >= 2 || (lastXClick.el === el && now - lastXClick.t < 450);
    if (!twice && !xKeys(ev)) { lastXClick = { el, t: now }; return; }
    lastXClick = { el: null, t: 0 };
    ev.preventDefault(); ev.stopPropagation();
    let spec = null; try { spec = JSON.parse(el.dataset.x); } catch (e) { return; }
    if (askDlg.open && !askDlg.dataset.explain) return;   // another question is open
    window.getSelection && window.getSelection().removeAllRanges();
    clearEditPills();
    if (askDlg.open) { X.stack.push(X.spec); X.fwd = []; }
    showExplain(spec);
  }, true);
  // from the keyboard: the overview's numbers and the window's lines are reachable with Tab and open with Enter (or Space)
  // (found in a review, 2026-11-05: only a mouse or a finger could open a breakdown). Not every number in Month by month:
  // hundreds of stops would make Tab useless there.
  export function focusableNumbers() {
    $$('#snap [data-x], #kpis [data-x], #monthCard [data-x]').forEach(el => {
      if (el.tabIndex === 0) return;
      el.tabIndex = 0; el.setAttribute('role', 'button');
      el.setAttribute('aria-description', 'Enter: its breakdown');
    });
  }
  document.addEventListener('keydown', ev => {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    const t = ev.target;
    if (t.matches && t.matches('tr[data-xl]')) { ev.preventDefault(); t.click(); return; }
    if (!(t.matches && t.matches('[data-x]'))) return;
    let spec = null; try { spec = JSON.parse(t.dataset.x); } catch (e) { return; }
    ev.preventDefault();
    if (askDlg.open && !askDlg.dataset.explain) return;
    if (askDlg.open) { X.stack.push(X.spec); X.fwd = []; }
    showExplain(spec);
  });
  // the double-click selects no words
  document.addEventListener('mousedown', ev => { if (ev.detail > 1 && ev.target.closest && ev.target.closest('[data-x]')) ev.preventDefault(); });
  document.addEventListener('dblclick', () => { if (askDlg.dataset.explain && window.getSelection) window.getSelection().removeAllRanges(); });
  // holding the keys shows which numbers can be explained
  const xMode = on => document.body.classList.toggle('x-mode', !!on);
  document.addEventListener('keydown', ev => { if ((ev.key === 'Shift' || ev.key === 'Control' || ev.key === 'Meta') && xKeys(ev)) xMode(true); });
  document.addEventListener('keyup', ev => { if (!xKeys(ev)) xMode(false); });
  window.addEventListener('blur', () => xMode(false));

  /* ---------- explanations popover ---------- */
  const helpPop = $('#helpPop');
  let helpFor = null;   // opened with a click (or Enter), stays until you click elsewhere, click the "?" again or press Escape
  export function closeHelp() {
    if (helpFor) helpFor.setAttribute('aria-expanded', 'false');
    helpFor = null;
    helpPop.hidden = true;
  }
  function openHelp(b) {
    const h = HELP[b.dataset.help];
    if (!h) return;
    closeHelp();
    // inside a dialog the popover has to live in the dialog, or the dialog would cover it
    const host = b.closest('dialog') || document.body;
    if (helpPop.parentNode !== host) host.appendChild(helpPop);
    $('#helpTitle').textContent = h[0];
    $('#helpBody').textContent = h[1];
    helpPop.hidden = false;
    helpFor = b;
    b.setAttribute('aria-expanded', 'true');
    placeHelp();
  }
  function placeHelp() {
    let b = helpFor; if (!b) return;
    if (!b.isConnected) {   // the page was drawn again: follow the same "?" in the new page
      const again = [...document.querySelectorAll(`.help[data-help="${b.dataset.help}"]`)].find(x => x.offsetParent);
      if (again) { again.setAttribute('aria-expanded', 'true'); helpFor = b = again; }
    }
    const r = b.getBoundingClientRect(), w = helpPop.offsetWidth, ht = helpPop.offsetHeight;
    if (r.bottom < 0 || r.top > window.innerHeight || !b.isConnected) { closeHelp(); return; }
    const left = Math.max(16, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 16));
    const top = r.bottom + 8 + ht > window.innerHeight - 8 ? Math.max(8, r.top - ht - 8) : r.bottom + 8;
    helpPop.style.left = left + 'px';
    helpPop.style.top = top + 'px';
  }
  // capture phase, so a "?" inside a label doesn't also tick the checkbox or open a picker
  document.addEventListener('click', ev => {
    const b = ev.target.closest && ev.target.closest('.help');
    // only a click opens an explanation (not hovering); the same "?" again closes it
    if (b) {
      ev.preventDefault(); ev.stopPropagation();
      const same = helpFor && (helpFor === b || (!helpFor.isConnected && helpFor.dataset.help === b.dataset.help));
      if (same) closeHelp(); else openHelp(b);
      return;
    }
    if (helpFor && !ev.target.closest('#helpPop')) closeHelp();
  }, true);
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && helpFor) { const b = helpFor; closeHelp(); b.focus(); ev.preventDefault(); } }, true);
  window.addEventListener('resize', closeHelp);
  // scrolling moves the explanation along with its "?" (it closes once the "?" leaves the screen)
  window.addEventListener('scroll', () => { if (helpFor) placeHelp(); }, { passive: true, capture: true });

