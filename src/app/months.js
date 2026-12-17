  import { $, $$, NOW_I, dayOf, html, mLong, mShort, num, onAction, raw, uname } from './core.js';
  import { impBadge } from './info.js';
  import { CFG, catIcon, noteOf, plain, splain, state, xa } from './state.js';
  import { editAttr } from './focus.js';
  import { reviewRangeNow } from './review.js';
  import { selectMonth } from './actions.js';
  // the icon of a row's category (as Cash flow and Dashboards group them)
  const rowIcon = r => {
    const k = r.group === 'loans' || r.group === 'debts' ? 'Loans & debts' : r.group === 'income' || r.group === 'extra' ? (r.item.category || 'Income') : r.group === 'saved' || r.group === 'budget' ? (r.item.kind === 'goal' ? 'Goals' : 'Savings') : (r.item.category || 'Other');
    const i = catIcon(k);
    return i ? html`<span class="cat-ico" aria-hidden="true">${i}</span>` : '';
  };
  /* ---------- ledger ---------- */
  export const LEDGER_GROUPS = [
    { key: 'in', label: 'Money in', groups: ['income', 'extra'] },
    { key: 'costs', label: 'Regular costs', groups: ['costs'] },
    { key: 'loans', label: 'Loans & debts', groups: ['loans', 'debts'] },
    { key: 'spend', label: 'One-time spending', groups: ['spend'] },
    { key: 'saved', label: 'Set aside (savings, goals, budget pots)', groups: ['saved', 'budget'] },
    { key: 'move', label: 'Between your accounts', groups: ['move'] },
  ];
  export function ledgerRows(c, g) {
    const rows = c.rows.filter(r => g.groups.includes(r.group) && r.values.some(v => v));
    const firstIdx = r => r.values.findIndex(v => v);
    rows.sort((a, b) => {
      if (a.group !== b.group) return g.groups.indexOf(a.group) - g.groups.indexOf(b.group);
      if (a.group === 'costs') return String(a.item.category || '').localeCompare(String(b.item.category || '')) || num(b.item.amount) - num(a.item.amount);
      if (a.group === 'extra' || a.group === 'spend') return firstIdx(a) - firstIdx(b);
      return num(b.item.amount || b.item.payment) - num(a.item.amount || a.item.payment);
    });
    return rows;
  }
  export function renderLedger(c) {
    const sel = state.sel;
    const yr = i => (c.S + i) % 12 === 0 && i > 0 ? ' yr' : '';
    const cell = (v, i, cls, x) => html`<td class="${(cls || '') + yr(i) + (i === sel ? ' sel' : '')}"${x && Math.abs(v) >= 0.5 ? raw(xa(Object.assign({ i }, x))) : ''}>${Math.abs(v) >= 0.5 ? html`<span class="amt">${plain(v)}</span>` : raw('<span class="z">–</span>')}</td>`;
    const body = [];
    let any = false;
    const shown = [];
    for (const g of LEDGER_GROUPS) {
      const rows = ledgerRows(c, g);
      if (!rows.length) continue;
      any = true;
      const tot = c.months.map((_, i) => rows.reduce((a, r) => a + r.values[i], 0));
      shown.push(g.key);
      const open = !!state.ledgerOpen[g.key];
      body.push(html`<tr class="grp"><th scope="row" class="sticky"><button class="grp-btn" data-action="grp" data-grp="${g.key}" aria-expanded="${open}"><span class="car">▸</span>${g.label}</button></th>${tot.map((v, i) => cell(v, i, '', { what: 'groups', groups: g.groups }))}</tr>`);
      if (open) rows.forEach(r => {
        const once = r.group === 'extra' || r.group === 'spend';
        const tag = [noteOf(r), dayOf(r.item) ? 'day ' + dayOf(r.item) : ''].filter(Boolean).join(' · ');
        const ed = editAttr(r.item);
        body.push(html`<tr class="item${r.item.important ? ' imp-row' : ''}"${ed}><th scope="row" class="sticky"${ed ? raw(' title="Double-click to edit"') : ''}><span class="nm">${r.item.important ? impBadge() : ''}<span class="${r.item.important ? 'is-imp' : ''}">${rowIcon(r)}${uname(r.item.name)}</span></span>${tag ? html`<span class="ltag">${tag}</span>` : ''}</th>${r.values.map((v, i) => cell(v, i, once ? 'once' : '', { what: 'item', id: r.item.id, group: r.group }))}</tr>`);
      });
    }
    const st = (cls, label, vals, fmt, flag, what) => html`<tr class="sum ${cls}"><th scope="row" class="sticky">${label}</th>${vals.map((v, i) => html`<td class="${(flag ? flag(v, i) : '') + yr(i) + (i === sel ? ' sel' : '')}"${what ? raw(xa({ what, i })) : ''}><span class="amt">${fmt(v)}</span></td>`)}</tr>`;
    const balFlag = v => v < 0 ? 'c-crit' : (c.buffer > 0 && v < c.buffer ? 'c-warn' : '');
    body.push(st('first', 'Left over', c.leftover, v => html`<span class="${v < -0.5 ? 'neg' : ''}">${splain(v)}</span>`, null, 'left'));
    // with several accounts, each one under its total (0.33); a current account below zero is marked on its own
    const subs = type => (c.accts || []).filter(a => a.type === type).length > 1 ? c.accts.filter(a => a.type === type).map(a => html`<tr class="sum acct-sub"><th scope="row" class="sticky">${uname(a.name)}</th>${c.acctBal[a.id].map((v, i) => html`<td class="${(type === 'current' && v < -0.5 ? 'c-warn' : '') + yr(i) + (i === sel ? ' sel' : '')}"${raw(xa({ what: 'acct', id: a.id, i }))}><span class="amt">${plain(v)}</span></td>`)}</tr>`) : [];
    body.push(st('', 'Current account', c.current, plain, v => v < 0 ? 'c-warn' : '', 'cur'));
    body.push(...subs('current'));
    body.push(st('', 'Savings', c.savings, plain, null, 'sav'));
    body.push(...subs('savings'));
    if (c.pots.length) body.push(st('', 'Budget pots', c.potTotal, plain, v => v < -0.5 ? 'c-warn' : '', 'pots'));
    body.push(st('big', 'Total balance', c.total, plain, balFlag, 'total'));
    if (c.debtLines.length) body.push(st('', 'Debt remaining', c.debt, plain));
    const head = html`<thead><tr><th class="sticky" scope="col">Amounts in ${CFG.currency}</th>${c.months.map((mi, i) => html`<th scope="col" class="${(i === sel ? 'sel' : '') + yr(i)}"><button class="mh" data-action="sel-month" data-i="${i}">${mShort(mi)}</button></th>`)}</tr></thead>`;
    $('#ledger').innerHTML = any || c.openTotal ? html`${head}<tbody>${body}</tbody>` : raw('<tbody><tr class="empty-row"><td>Nothing to show yet. Add items in Income & costs.</td></tr></tbody>');
    $('#ledgerItems').checked = shown.length > 0 && shown.every(k => state.ledgerOpen[k]);
    renderMonthList(c);
  }

  /* ---------- 0.27: on a phone, one month as a list (a strip of months on top); Table shows the full table ---------- */
  const MV_KEY = 'money-timeline-months-view';
  let monthsView = (() => { try { return localStorage.getItem(MV_KEY) === 'table' ? 'table' : 'list'; } catch (e) { return 'list'; } })();
  function applyMonthsView() {
    const v = $('#view-months');
    if (v) v.dataset.mview = monthsView;
    $$('[data-action="months-view"]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === monthsView)));
  }
  onAction('months-view', btn => {
    monthsView = btn.dataset.v === 'table' ? 'table' : 'list';
    try { localStorage.setItem(MV_KEY, monthsView); } catch (e) { /* private window: only for now */ }
    applyMonthsView();
  });
  // short amounts for the strip: 20.2k, 1.3M
  const shortAmount = v => Math.abs(v) >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : Math.abs(v) >= 1e3 ? (v / 1e3).toFixed(1) + 'k' : String(Math.round(v));
  function renderMonthList(c) {
    const box = $('#monthList');
    if (!box) return;
    applyMonthsView();
    if (!c || !c.months.length) { box.innerHTML = ''; return; }
    const i = Math.max(0, Math.min(state.sel, c.months.length - 1));
    const flag = v => v < 0 ? ' crit' : (c.buffer > 0 && v < c.buffer ? ' warn' : '');
    const strip = c.months.map((mi, j) => html`<button type="button" class="ml-mo${j === i ? ' on' : ''}${flag(c.total[j])}" data-action="sel-month" data-i="${j}" aria-pressed="${j === i}"><span class="m">${mShort(mi)}</span><span class="v">${shortAmount(c.total[j])}</span></button>`);
    const groups = [];
    for (const g of LEDGER_GROUPS) {
      const rows = ledgerRows(c, g).filter(r => Math.abs(r.values[i]) >= 0.5);
      if (!rows.length) continue;
      const tot = rows.reduce((a, r) => a + r.values[i], 0), open = !!state.ledgerOpen[g.key];
      const items = open ? rows.map(r => {
        const once = r.group === 'extra' || r.group === 'spend';
        const tag = [noteOf(r), dayOf(r.item) ? 'day ' + dayOf(r.item) : ''].filter(Boolean).join(' · ');
        return html`<div class="ml-row${r.item.important ? ' imp-row' : ''}"${editAttr(r.item)}><span class="n"><span class="nm">${r.item.important ? impBadge() : ''}<span>${rowIcon(r)}${uname(r.item.name)}</span></span>${tag ? html`<small>${tag}</small>` : ''}</span><span class="a${once ? ' once' : ''}"${raw(xa({ i, what: 'item', id: r.item.id, group: r.group }))}>${plain(r.values[i])}</span></div>`;
      }) : '';
      groups.push(html`<section class="ml-grp"><button type="button" class="ml-gh" data-action="grp" data-grp="${g.key}" aria-expanded="${open}"><span class="car" aria-hidden="true">▸</span><span class="n">${g.label}<small>${rows.length} ${rows.length === 1 ? 'item' : 'items'}</small></span><span class="a${g.key === 'in' ? ' pos' : ''}">${g.key === 'in' ? '+' : ''}${plain(tot)}</span></button>${items}</section>`);
    }
    const sum = (label, v, cls, what) => html`<div class="ml-sum${cls ? ' ' + cls : ''}"><span>${label}</span><span class="a"${what ? raw(xa({ what, i })) : ''}>${plain(v)}</span></div>`;
    const left = c.leftover[i];
    // each account under its total when there is more than one of the kind (0.33)
    const subSums = type => { const of = (c.accts || []).filter(a => a.type === type); return of.length > 1 ? of.map(a => { const v = c.acctBal[a.id][i]; return html`<div class="ml-sum sub${type === 'current' && v < -0.5 ? ' warn' : ''}"><span>${uname(a.name)}</span><span class="a"${raw(xa({ what: 'acct', id: a.id, i }))}>${plain(v)}</span></div>`; }) : ''; };
    // a month that ended: its review (review.js); on a phone this list is Month by month
    const rr = c.months[i] < NOW_I ? reviewRangeNow() : null, review = rr && c.months[i] >= rr.first ? html`<button type="button" class="btn small ml-review" data-action="review-open" data-m="${c.months[i]}">Review this month</button>` : '';
    box.innerHTML = html`<div class="ml-strip" role="group" aria-label="Months">${strip}</div>
      <div class="ml-body">
        <div class="ml-tiles"><div class="ml-tile${flag(c.total[i])}"><span>Total balance</span><b${raw(xa({ what: 'total', i }))}>${plain(c.total[i])}</b></div><div class="ml-tile${left < -0.5 ? ' warn' : ''}"><span>Left over</span><b class="${left < -0.5 ? 'neg' : ''}"${raw(xa({ what: 'left', i }))}>${splain(left)}</b></div></div>
        ${review}
        ${groups.length ? html`<div class="ml-groups">${groups}</div>` : raw('<p class="muted">Nothing in this month yet. Add items in Income & costs.</p>')}
        <div class="ml-accts"><div class="ml-ah">At the end of ${mLong(c.months[i])}</div>${sum('Current account', c.current[i], c.current[i] < 0 ? 'warn' : '', 'cur')}${subSums('current')}${sum('Savings', c.savings[i], '', 'sav')}${subSums('savings')}${c.pots.length ? sum('Budget pots', c.potTotal[i], '', 'pots') : ''}${sum('Total balance', c.total[i], 'big', 'total')}${c.debtLines.length ? sum('Debt remaining', c.debt[i], 'quiet') : ''}</div>
        <p class="ml-hint">Tap an item to change it · tap a number twice to see where it comes from · swipe for the next month</p>
      </div>`;
    const s = box.querySelector('.ml-strip'), on = box.querySelector('.ml-mo.on');
    if (s && on) s.scrollLeft = on.offsetLeft - s.clientWidth / 2 + on.offsetWidth / 2;
  }
  // swipe the month sideways for the next or the previous one
  let swipe = null;
  document.addEventListener('touchstart', ev => { const b = ev.target.closest && ev.target.closest('#monthList .ml-body'); swipe = b && ev.touches.length === 1 ? { x: ev.touches[0].clientX, y: ev.touches[0].clientY } : null; }, { passive: true });
  document.addEventListener('touchend', ev => {
    if (!swipe || !state.c) return;
    const t = ev.changedTouches[0], dx = t.clientX - swipe.x, dy = t.clientY - swipe.y;
    swipe = null;
    if (Math.abs(dx) < 60 || Math.abs(dx) < 2 * Math.abs(dy)) return;
    const n = Math.max(0, Math.min(state.c.months.length - 1, state.sel + (dx < 0 ? 1 : -1)));
    if (n !== state.sel) selectMonth(n);
  }, { passive: true });
