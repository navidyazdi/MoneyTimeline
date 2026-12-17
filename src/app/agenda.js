  import { $, DATE_RE, E, attention, balanceAt, dLabel, daysIn, fmtDate, html, isTask, isoOf, join, mIdx, mLong, occDone, occurrences, raw, todayIso, uname, yy } from './core.js';
  import { EV_TYPES } from './info.js';
  import { money, runningFor, state } from './state.js';
  import { editAttr } from './focus.js';
  import { applyListSearch, searchBox } from './listsearch.js';
  /* ---------- agenda ---------- */
  // your events, plus the end of each purchase's warranty and return window (made from the purchases, not saved)
  export const agendaItems = () => state.items.concat(E.purchaseEvents(state.items));
  const evTitle = it => html`${it.purchaseLabel ? html`<span class="ag-pre">${it.purchaseLabel}:</span> ` : ''}${uname(it.name, 'Untitled')}`;
  export function rangeText(s, e) {
    if (!e || e === s) return fmtDate(s);
    const a = mIdx(s.slice(0, 7)), b = mIdx(e.slice(0, 7));
    if (a === b) return dLabel(a, +s.slice(8, 10)) + '\u2013' + (+e.slice(8, 10)) + ' \u2019' + yy(a);
    return fmtDate(s) + ' \u2013 ' + fmtDate(e);
  }
  export function balanceOnIso(c, iso) {
    const i = mIdx(iso.slice(0, 7)) - c.S;
    if (i < 0 || i >= c.H) return null;
    return balanceAt(runningFor(c, i), +iso.slice(8, 10)).total;
  }
  function agendaItemHtml(o, c, withActions) {
    const it = o.item, t = EV_TYPES[it.type] || EV_TYPES.other;
    const bal = balanceOnIso(c, o.start);
    const meta = [html`<i class="dot" style="background:${t.color}"></i>${t.label}${it.repeat === 'yearly' ? ' \u00b7 every year' : ''}`];
    if (it.tentative) meta.push(raw('<span class="chip dashed">Possible</span>'));
    const task = isTask(it), done = task && occDone(o), today = todayIso();
    if (task) meta.push(done ? raw('<span class="chip done">✓ Done</span>') : o.end < today ? raw('<span class="chip late">Overdue</span>') : o.start <= today ? raw('<span class="chip open">To do now</span>') : raw('<span class="chip">Task</span>'));
    if (it.remind != null && !done) meta.push(html`<span class="ag-remind" title="Reminder">⏰ ${it.remind ? it.remind + (it.remind === 1 ? ' day' : ' days') + ' before' : 'on the day'}</span>`);
    const doneBtn = task ? html`<button class="btn small${done ? ' ghost' : ' primary'}" data-action="task-done" data-id="${it.id}" data-start="${o.start}">${done ? 'Not done' : 'Mark done'}</button>` : '';
    if (it.note) meta.push(it.note);
    // a purchase's warranty or return window: Edit opens the purchase, and it goes with the purchase
    const acts = it.virtual ? html`<span class="acts"><button class="btn small" data-action="edit" data-id="${it.src}">Edit purchase</button></span>` : html`<span class="acts">${doneBtn}<button class="btn small" data-action="edit" data-id="${it.id}">Edit</button><button class="btn small ghost" data-action="del" data-id="${it.id}">Delete</button></span>`;
    const end = html`${bal != null ? html`<span class="ag-bal">${money(bal)}</span><span class="ag-bl">balance then</span>` : raw('<span class="ag-bl">outside your plan</span>')}${withActions ? acts : doneBtn ? html`<span class="acts">${doneBtn}</span>` : ''}`;
    return html`<li class="ag${o.end < today && !(task && !done) ? ' past' : ''}${done ? ' done' : ''}${done && state.justDone === it.id + '|' + o.start ? ' just' : ''}${task && !done && o.end < today ? ' late' : ''}"${editAttr(o.item)}><span class="ag-date">${rangeText(o.start, o.end)}</span><span class="ag-main"><span class="ag-title">${evTitle(it)}</span><span class="ag-meta">${join(meta, ' ')}</span></span><span class="ag-end">${end}</span></li>`;
  }
  export function renderAgendaCard(c) {
    const mi = c.S + state.sel, dim = daysIn(mi);
    const from = isoOf(Math.floor(mi / 12), mi % 12, state.selDay ? Math.min(state.selDay, dim) : 1);
    const lastMi = c.S + c.H - 1;
    const to = isoOf(Math.floor(lastMi / 12), lastMi % 12, daysIn(lastMi));
    const all = agendaItems();
    const open = attention(all, todayIso(), { days: 0 }).filter(o => o.task && o.status !== 'soon');
    const openKeys = new Set(open.map(o => o.item.id + o.start));
    const list = open.concat(occurrences(all, from, to).filter(o => !openKeys.has(o.item.id + o.start)));
    const hasAny = all.some(i => i.kind === 'event');
    $('#agendaSub').textContent = list.length ? `From ${fmtDate(from)} to the end of your plan, with the balance you\u2019ll have at the time.` : hasAny ? `Nothing on the agenda from ${fmtDate(from)} on.` : 'Birthdays, trips, holidays. Add what you want to keep in view.';
    const limit = state.showAllAgenda ? list.length : 5;
    $('#agendaOv').innerHTML = list.length ? list.slice(0, limit).map(o => agendaItemHtml(o, c, false)).join('') : raw('<li class="ag"><span></span><span class="muted">No events yet. Use Add event for a birthday, a trip or a holiday.</span></li>');
    $('#agendaMore').innerHTML = list.length > 5 ? html`<button class="btn small ghost" data-action="agenda-all">${state.showAllAgenda ? 'Show fewer' : `Show all ${list.length}`}</button>` : '';
  }
  export function renderAgendaTab(c) {
    const el = $('#agendaTab');
    const all = agendaItems(), evItems = all.filter(i => i.kind === 'event');
    if (!evItems.length) {
      el.innerHTML = raw('<div class="chart-empty">Nothing on your agenda yet. Add a birthday, a trip you might take or your holidays.</div>');
      return;
    }
    const lastMi = c.S + c.H - 1;
    const inWin = occurrences(all, isoOf(Math.floor(c.S / 12), c.S % 12, 1), isoOf(Math.floor(lastMi / 12), lastMi % 12, daysIn(lastMi)));
    const inIds = new Set(inWin.map(o => o.item.id));
    const outside = evItems.filter(i => !inIds.has(i.id) && !i.virtual).sort((a, b) => String(a.start).localeCompare(String(b.start)));
    const agendaHtml = [];
    let cur = '';
    inWin.forEach(o => {
      const h = DATE_RE.test(o.start) ? mLong(mIdx(o.start.slice(0, 7))) : '';
      if (h !== cur) { if (cur) agendaHtml.push(raw('</ol>')); agendaHtml.push(html`<h3 class="ag-month">${h}</h3><ol class="agenda">`); cur = h; }
      agendaHtml.push(agendaItemHtml(o, c, true));
    });
    if (cur) agendaHtml.push(raw('</ol>'));
    if (outside.length) agendaHtml.push(html`<h3 class="ag-month">Outside your plan period</h3><ol class="agenda">${outside.map(it => agendaItemHtml({ item: it, start: it.start, end: it.end || it.start }, c, true))}</ol>`);
    el.innerHTML = html`${searchBox('agenda', inWin.length + outside.length, 'Search this list…', '#agendaTab li.ag')}${join(agendaHtml)}`;
    applyListSearch('agenda');
  }
