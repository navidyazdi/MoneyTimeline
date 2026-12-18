  import { $, $$, DATE_RE, E, SHORT_M, addDays, attention, changedDigits, clockUnits, fmtDate, html, isoOf, join, mLong, mMid, num, occurrences, onAction, raw, todayIso, uid, uname } from './core.js';
  import { EV_TYPES, chip, impBadge } from './info.js';
  import { helpBtn } from './help-texts.js';
  import { CFG, exact, fmtInputNum, money, pa, settings, signed, state } from './state.js';
  import { persistLocal, updatePlan } from './storage.js';
  import { render } from './overview.js';
  import { acctName, goalsReal } from './accounts.js';
  import { editAttr } from './focus.js';
  import { applyListSearch, searchBox } from './listsearch.js';
  import { pickBtnHtml } from './picker.js';
  import { agendaItems } from './agenda.js';
  import { arm, ask, toast } from './actions.js';
  import { prefs } from './prefs.js';
  /* ---------- Soon: a countdown to agenda events in the next 14 days (an event starts at 8:00 on its day) ---------- */
  const COUNTDOWN_DAYS = 14, LIVE_HOURS = 72;
  // what to show: events in the next 14 days, events whose reminder started, and tasks still to do.
  // An event starts at 8:00 on its day; a task you can do now counts down to the end of its last day.
  function upcomingEvents() {
    const now = Date.now(), today = todayIso();
    const at = (iso, h, m) => { const [y, mo, d] = iso.split('-').map(Number); return new Date(y, mo - 1, d, h, m || 0, 0).getTime(); };
    const rank = { overdue: 0, open: 1, soon: 2, done: 3 };
    return attention(agendaItems(), today, { days: COUNTDOWN_DAYS, includeDone: true })
      .map(o => Object.assign({}, o, { at: o.status === 'soon' ? at(o.start, 8) : at(o.end, 23, 59) }))
      .filter(o => (o.status !== 'soon' && o.status !== 'done') || o.at > now - 16 * 3600 * 1000 || (o.status === 'done' && o.end >= today))   // today's events stay until the evening
      .sort((a, b) => rank[a.status] - rank[b.status] || a.at - b.at).slice(0, 6);
  }
  // a flip card for one digit: the new digit sits underneath, the old one folds away on top (see CSS)
  const flipDigit = c => html`<i class="fd" data-d="${c}" data-p="${c}"><span>${c}</span></i>`;
  const flipUnit = ([u, v]) => html`<span class="cd-u" data-u="${u}" aria-hidden="true"><b>${flipDigit(v[0])}${flipDigit(v[1])}</b><small>${u}</small></span>`;
  // the time for screen readers: it changes once a minute
  // (in your language: the whole line didn't match the dictionary, so it stayed English, found 2026-12-17)
  const cdUnit = (n, one, many) => n === 1 ? MTI18n.t(one) : MTI18n.t(many).replace('{}', n);
  const cdSpoken = ms => { const [d, h, m] = clockUnits(ms).map(x => +x[1]); return [cdUnit(d, '1 day', '{} days'), cdUnit(h, '1 hour', '{} hours'), cdUnit(m, '1 minute', '{} minutes')].join(' '); };
  export function renderCountdown() {
    const card = $('#countdownCard');
    if (!card) return;
    const list = upcomingEvents();
    card.hidden = !list.length;
    if (!list.length) return;
    const tasks = list.filter(o => o.task).length;
    card.innerHTML = html`<div class="card-head"><div><h2>Soon${tasks ? ' and to do' : ''}</h2><p class="sub">Agenda events in the next ${COUNTDOWN_DAYS} days, reminders you asked for${tasks ? ', and tasks until you mark them done' : ''}. In the last 3 days the clock runs.</p></div><button class="btn small ghost" data-action="tab" data-tab="agenda">Agenda</button></div>
      <div class="cd-list">${list.map(o => {
        const t = EV_TYPES[o.item.type] || EV_TYPES.other, left = o.at - Date.now();
        const live = o.status !== 'overdue' && o.status !== 'done' && left <= LIVE_HOURS * 3600 * 1000;
        const dayN = Math.max(0, Math.ceil(left / 86400000));
        const when = o.status === 'soon' ? (o.task && o.end !== o.start ? 'From ' + fmtDate(o.start) + ' until ' + fmtDate(o.end) : fmtDate(o.start)) + (live ? ' · 08:00' : '') : (o.end !== o.start ? 'Until ' : 'Due ') + fmtDate(o.end);
        const label = o.status === 'done' ? raw('<span class="cd-days">\u2713 Done</span>') : o.status === 'overdue' ? html`<span class="cd-days late"><b>${Math.round((Date.now() - o.at) / 86400000) || 1}</b> days overdue</span>`
          : html`<span class="cd-days"><b>${dayN}</b> ${(dayN === 1 ? 'day ' : 'days ') + (o.status === 'open' ? 'left' : 'to go')}</span>`;
        return html`<div class="cd-item${live ? ' live' : ''}${o.status !== 'soon' ? ' cd-task ' + o.status : ''}${state.justDone === o.item.id + '|' + o.start ? ' just' : ''}" data-at="${o.at}"${editAttr(o.item)} style="--dot:${t.color}">
          <div class="cd-top"><i class="dot" style="background:${t.color}"></i><b>${o.item.purchaseLabel ? html`<span class="ag-pre">${o.item.purchaseLabel}:</span> ` : ''}${uname(o.item.name, 'Untitled')}</b>${o.item.tentative ? raw('<span class="tag">possible</span>') : ''}${o.reminded && o.status === 'soon' && o.start > addDays(todayIso(), COUNTDOWN_DAYS) ? raw('<span class="tag">reminder</span>') : ''}</div>
          <div class="cd-when">${when}${o.item.cost && o.item.countCost !== false ? ` · ${money(o.item.cost)}` : ''}</div>
          <div class="cd-clock" aria-live="off">${live ? html`${clockUnits(left).map(flipUnit)}<span class="cd-sr">${cdSpoken(left)}</span>` : label}</div>
          ${o.task ? html`<button class="btn small cd-done${o.status === 'done' ? ' ghost' : ''}" data-action="task-done" data-id="${o.item.id}" data-start="${o.start}">${o.status === 'done' ? 'Not done' : '\u2713 Mark done'}</button>` : ''}
        </div>`;
      })}</div>`;
  }
  // the running clocks: only the digits that change are touched, and they flip
  const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  setInterval(() => {
    $$('.cd-item.live').forEach(el => {
      const left = +el.dataset.at - Date.now();
      if (left <= -16 * 3600 * 1000) { renderCountdown(); return; }
      clockUnits(left).forEach(([u, v]) => {
        const digits = el.querySelectorAll(`.cd-u[data-u="${u}"] .fd`);
        const old = Array.from(digits, d => d.dataset.d).join('');
        changedDigits(old, v).forEach(i => {
          const d = digits[i];
          if (!d) return;
          d.dataset.p = d.dataset.d; d.dataset.d = v[i]; d.firstChild.textContent = v[i];
          if (reduceMotion()) return;
          d.classList.remove('flip'); void d.offsetWidth; d.classList.add('flip');
        });
      });
      const sr = el.querySelector('.cd-sr'), say = cdSpoken(left);
      if (sr && sr.textContent !== say) sr.textContent = say;
      if (left <= 0) el.classList.add('now');
    });
  }, 1000);

  // slide content in from the side it comes from (dir 1: from the right, -1: from the left)
  export function slideIn(el, dir) {
    if (!el || !el.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    el.animate([{ opacity: 0, transform: `translateX(${dir * 18}px)` }, { opacity: 1, transform: 'none' }], { duration: 280, easing: 'cubic-bezier(.2,.7,.2,1)' });
  }
  /* ---------- calendar heatmap: a year of days, darker where more money goes out ---------- */
  const HEAT_WEEKS = 53;
  function heatData(c, mode) {
    const days = new Map(), today = todayIso();
    const day = iso => { let d = days.get(iso); if (!d) { d = { out: 0, inn: 0, lines: [], ev: [] }; days.set(iso, d); } return d; };
    let end;
    if (mode === 'bank') {
      state.txns.forEach(t => { const d = day(t.date); if (t.amount < 0) d.out -= t.amount; else d.inn += t.amount; d.lines.push([t.name || t.desc || 'Transaction', t.amount]); });
      end = state.txns.reduce((m, t) => t.date > m ? t.date : m, '') || today;
      if (end > today) end = today;
    } else {
      const from = isoOf(Math.floor(c.S / 12), c.S % 12, 1) > today ? isoOf(Math.floor(c.S / 12), c.S % 12, 1) : today;
      for (let i = 0; i < c.H; i++) {
        const mi = c.S + i, run = E.runningFor(c, i);
        run.rows.forEach(e => {
          if (!e.day || e.nodate || !e.cur) return;
          const iso = isoOf(Math.floor(mi / 12), mi % 12, e.day);
          if (iso < from) return;
          const d = day(iso); if (e.cur < 0) d.out -= e.cur; else d.inn += e.cur; d.lines.push([e.name, e.cur]);
        });
      }
      occurrences(state.items, from, addDays(from, HEAT_WEEKS * 7)).forEach(o => { day(o.start).ev.push((o.item.name || 'Event') + (o.end !== o.start ? ' (until ' + fmtDate(o.end) + ')' : '')); });
      end = addDays(from, HEAT_WEEKS * 7 - 1);
    }
    if (mode === 'bank') occurrences(state.items, addDays(end, -HEAT_WEEKS * 7), end).forEach(o => { day(o.start).ev.push((o.item.name || 'Event') + (o.end !== o.start ? ' (until ' + fmtDate(o.end) + ')' : '')); });
    return { days, end };
  }
  export function renderHeatmap(c) {
    const card = $('#heatCard');
    if (!card || !c) return;
    const hasTx = state.txns.length > 0;
    const mode = state.heatMode || (hasTx ? 'bank' : 'plan');
    const { days, end } = heatData(c, mode);
    const wk = +(prefs.weekStart || 1);                       // 1: weeks start on Monday, 0: on Sunday
    const dowOf = iso => (new Date(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)).getDay() - wk + 7) % 7;
    const last = addDays(end, 6 - dowOf(end)), first = addDays(last, -HEAT_WEEKS * 7 + 1);
    const isos = []; for (let iso = first; iso <= last; iso = addDays(iso, 1)) isos.push(iso);
    const lv = E.heatLevels(isos.map(iso => (days.get(iso) || {}).out || 0));
    const today = todayIso();
    const cells = [], months = [];
    let lastM = '';
    isos.forEach((iso, k) => {
      const col = Math.floor(k / 7) + 2, row = dowOf(iso) + 2, d = days.get(iso);
      if (row === 2 && iso.slice(5, 7) !== lastM) { lastM = iso.slice(5, 7); if (k > 0 || +iso.slice(8, 10) <= 21) months.push(html`<span class="hm-m" style="grid-column:${col} / span 4">${SHORT_M.format(new Date(+iso.slice(0, 4), +lastM - 1, 15))}</span>`); }
      const outside = mode === 'bank' ? iso > today : iso < (end && addDays(end, -HEAT_WEEKS * 7 + 1));
      const tip = fmtDate(iso) + (d && d.out ? ' · −' + money(d.out) + ' out' : '') + (d && d.inn ? ' · +' + money(d.inn) + ' in' : '') + (d && d.ev.length ? ' · ' + d.ev.join(', ') : '');
      cells.push(html`<button type="button" class="hc l${lv[k]}${d && d.inn ? ' in' : ''}${d && d.ev.length ? ' ev' : ''}${iso === today ? ' today' : ''}${iso === state.heatDay ? ' sel' : ''}${outside ? ' off' : ''}" style="grid-column:${col};grid-row:${row}" data-action="heat-day" data-d="${iso}" title="${tip}" aria-label="${tip}"></button>`);
    });
    const dl = (wk === 1 ? ['Mon', '', 'Wed', '', 'Fri', '', ''] : ['Sun', '', 'Tue', '', 'Thu', '', 'Sat']).map((t, i) => html`<span class="hm-dl" style="grid-row:${i + 2}">${t}</span>`);
    let detail = mode === 'bank' ? (hasTx ? 'Click a day to see its transactions.' : 'Import a bank export (Bank tab) to see your real spending here.') : 'Click a day to see what your plan expects.';
    const sel = state.heatDay && days.get(state.heatDay);
    if (state.heatDay) {
      const ls = sel ? sel.lines.slice().sort((a, b) => a[1] - b[1]) : [];
      detail = html`<b>${fmtDate(state.heatDay)}</b> ${ls.length || (sel && sel.ev.length) ? html`${sel.ev.length ? html`<span class="hm-evs">${sel.ev.join(', ')}</span> ` : ''}${ls.slice(0, 8).map(([n, a]) => html`<span class="hm-line">${n} <span class="${a > 0 ? 'pos' : ''}">${a > 0 ? '+' : '−'}${money(Math.abs(a))}</span></span>`)}${ls.length > 8 ? html` <span class="muted">and ${ls.length - 8} more</span>` : ''}` : raw('<span class="muted">Nothing on this day.</span>')}`;
    }
    const total = [...days.entries()].filter(([iso]) => iso >= first && iso <= last).reduce((a, [, d]) => a + d.out, 0);
    card.innerHTML = html`<div class="card-head"><div><h2>Calendar heatmap</h2><p class="sub">${mode === 'bank' ? `Your bank spending, the last 12 months: ${money(total)} out.` : `What your plan expects, the next 12 months: ${money(total)} out of your current account on known days.`}</p></div>
      <div class="seg heat-mode" role="radiogroup" aria-label="What to show">${[['bank', 'Bank (past)'], ['plan', 'Plan (coming)']].map(([v, t]) => html`<label><input type="radio" name="heatMode" value="${v}"${v === mode ? ' checked' : ''}><span>${t}</span></label>`)}</div></div>
      <div class="hm-scroll"><div class="hm-grid" style="--weeks:${HEAT_WEEKS + 1}">${months}${dl}${cells}</div></div>
      <div class="hm-legend"><span>Less</span>${[0, 1, 2, 3, 4].map(l => html`<i class="hc l${l}"></i>`)}<span>More money out</span><span class="hm-key"><i class="hc in"></i> money in</span><span class="hm-key"><i class="hc ev"></i> agenda event</span></div>
      <p class="hm-detail">${detail}</p>`;
  }

  /* ---------- "Where the money goes": what is in a category ---------- */
  export function catDetail(cat) {
    const c = state.c, span = c.catSpan;
    // the rows that make up the category, the same way the engine counts them (pots and savings left out)
    const catOf = r => r.group === 'loans' || r.group === 'debts' ? 'Loans & debts'
      : r.group === 'costs' || r.group === 'budget' ? (r.item.category || 'Other')
      : r.group === 'spend' && !String(r.acct || '').startsWith('pot:') ? (r.item.category || (r.item.kind === 'goal' ? 'Savings goals' : 'Other')) : null;
    const rows = c.rows.filter(r => catOf(r) === cat).map(r => ({ r, total: r.values.slice(0, span).reduce((a, v) => a + v, 0) })).filter(x => x.total > 0.005).sort((a, b) => b.total - a.total);
    const total = rows.reduce((a, x) => a + x.total, 0), budget = settings().categories.budgets[cat];
    ask({
      title: cat,
      body: html`<p>${money(total / span)} a month on average over the next ${span} months, ${money(total)} in total${budget ? `; your budget is ${money(budget)} a month` : ''}.</p>
        <div class="table-wrap"><table class="items"><thead><tr><th>Item</th><th class="num">Per month</th><th class="num">Next ${span} months</th></tr></thead><tbody>${rows.map(x => html`<tr${editAttr(x.r.item)}><td>${x.r.item.important ? impBadge() : ''}${x.r.item.name || 'Untitled'}${x.r.item.virtual ? raw(' <span class="tag">agenda</span>') : ''}</td><td class="num">${money(x.total / span)}</td><td class="num">${money(x.total)}</td></tr>`)}</tbody></table></div>`,
      ok: 'Close', cancel: false,
    });
  }

  /* ---------- People (optional): money between you and others ---------- */
  // A new design (0.26.0, asked 2026-11-10): totals on top, the people on the left (on a phone a row you swipe), and on
  // the right the person you picked (or everyone): their balance with Settle up, a form to record money, and the
  // activity with the balance after every entry. Dates use the app's own picker: the browser's date box showed
  // 11/10/2026, month first (found 2026-11-10).
  const PP_HUES = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)', 'var(--s5)', 'var(--s6)'];
  const ppHue = name => { let h = 0; for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return PP_HUES[h % PP_HUES.length]; };
  const ppInitials = name => String(name).trim().split(/\s+/).slice(0, 2).map(w => w.charAt(0).toUpperCase()).join('') || '?';
  const ppAvatar = (name, cls) => html`<span class="pp-av${cls ? ' ' + cls : ''}" style="--av:${ppHue(name)}" aria-hidden="true" translate="no">${ppInitials(name)}</span>`;
  const PP_TRASH = raw('<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M5.5 7l1 12a2 2 0 0 0 2 1.8h7a2 2 0 0 0 2-1.8l1-12M9 7V4.8A.8.8 0 0 1 9.8 4h4.4a.8.8 0 0 1 .8.8V7"/></svg>');
  const ppBalText = v => v > 0.005 ? html`<span class="pos">owes you ${exact(v)}</span>` : v < -0.005 ? html`<span class="neg">you owe ${exact(-v)}</span>` : raw('<span class="muted">settled</span>');
  export function renderPeople() {
    const el = $('#peopleBody');
    if (!el) return;
    const P = state.people, bal = E.peopleBalances(P);
    const f = state.peopleFilter && P.contacts.some(c => c.id === state.peopleFilter) ? state.peopleFilter : '';
    const owed = bal.filter(b => b.balance > 0.005), owe = bal.filter(b => b.balance < -0.005);
    const owedToMe = owed.reduce((a, b) => a + b.balance, 0), iOwe = owe.reduce((a, b) => a - b.balance, 0), net = owedToMe - iOwe;
    const nPeople = n => `${n} ${n === 1 ? 'person' : 'people'}`;
    if (!P.contacts.length) {
      el.innerHTML = html`<div class="pp-empty">
          <span class="pp-empty-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="9" cy="8.5" r="3.5"/><path d="M3 20c.6-3.4 3-5.5 6-5.5s5.4 2.1 6 5.5"/><path d="M15.5 5.3a3.4 3.4 0 0 1 0 6.4M17.6 14.8c1.8.7 3 2.5 3.4 5.2"/></svg></span>
          <h3>Who do you share money with?</h3>
          <p class="sub">Add a friend, family member or colleague. Then note what you paid or lent them and what they paid you; the balance per person follows.</p>
          <div class="pp-add"><input type="text" id="ppName" maxlength="60" placeholder="Name" aria-label="Name of a new person" autocomplete="off"><button class="btn primary small" data-action="people-add-contact">Add person</button></div>
        </div>`;
      return;
    }
    // every entry with the balance with that person after it (oldest first), shown newest first
    const run = {};
    const all = P.entries.slice().sort((a, b) => a.date.localeCompare(b.date) || String(a.id).localeCompare(String(b.id))).map(e => {
      run[e.contact] = (run[e.contact] || 0) + (e.dir === 'gave' ? e.amount : -e.amount);
      return Object.assign({}, e, { after: run[e.contact] });
    });
    const entries = all.filter(e => !f || e.contact === f).reverse();
    const nameOfC = id => (P.contacts.find(c => c.id === id) || {}).name || '?';
    const me = f ? bal.find(b => b.contact.id === f) : null;
    const card = b => html`<div class="pp-card${f === b.contact.id ? ' on' : ''}"><button type="button" class="pp-pick" data-action="people-filter" data-id="${b.contact.id}" aria-pressed="${f === b.contact.id}">${ppAvatar(b.contact.name)}<span class="pp-who"><b translate="no">${b.contact.name}</b><small>${b.count ? `${b.count} ${b.count === 1 ? 'entry' : 'entries'}${b.last ? ' · last ' + fmtDate(b.last) : ''}` : 'No entries yet'}</small></span><span class="pp-bal">${ppBalText(b.balance)}</span></button></div>`;
    const head = me ? html`<div class="pp-head">
          ${ppAvatar(me.contact.name, 'lg')}
          <div class="pp-head-t"><h3 translate="no">${me.contact.name}</h3><p class="pp-head-bal">${ppBalText(me.balance)}</p><p class="sub">${me.count ? `${me.count} ${me.count === 1 ? 'entry' : 'entries'} · you gave ${exact(me.gave)}, you got ${exact(me.got)}` : 'No entries yet'}</p></div>
          <div class="pp-head-act">${Math.abs(me.balance) > 0.005 ? html`<button type="button" class="btn small primary" data-action="people-settle" data-id="${me.contact.id}">Settle up</button>` : ''}<button type="button" class="btn small ghost" data-action="people-del-contact" data-id="${me.contact.id}">Remove</button></div>
        </div>`
      : html`<div class="pp-head"><div class="pp-head-t"><h3>Everyone</h3><p class="sub">${P.entries.length} ${P.entries.length === 1 ? 'entry' : 'entries'} with ${nPeople(P.contacts.length)}. Pick a person to see only theirs.</p></div></div>`;
    const row = e => html`<li class="pp-row ${e.dir === 'got' ? 'in' : 'out'}">
        <span class="pp-date">${fmtDate(e.date)}</span>
        ${f ? '' : ppAvatar(nameOfC(e.contact), 'sm')}
        <span class="pp-what">${f ? '' : html`<b translate="no">${nameOfC(e.contact)}</b>`}<span class="pp-dir">${e.dir === 'got' ? 'They paid me' : 'I paid or lent'}</span>${e.note ? html`<span class="pp-note" translate="no">${e.note}</span>` : ''}</span>
        <span class="pp-amt"><b class="${e.dir === 'got' ? 'pos' : 'neg'}">${e.dir === 'got' ? '+' : '−'}${exact(e.amount)}</b><small>${MTI18n.t('Balance:')} ${ppBalText(e.after)}</small></span>
        <button type="button" class="icon-btn pp-del" data-action="people-del-entry" data-id="${e.id}" aria-label="Delete" title="Delete">${PP_TRASH}</button>
      </li>`;
    el.innerHTML = html`
      <div class="pp-sum">
        <div class="pp-tile"><span class="pp-tl">They owe you</span> <b class="pos">${exact(owedToMe)}</b> <small>${owed.length ? nPeople(owed.length) : 'Nobody'}</small></div>
        <div class="pp-tile"><span class="pp-tl">You owe</span> <b class="neg">${exact(iOwe)}</b> <small>${owe.length ? nPeople(owe.length) : 'Nobody'}</small></div>
        <div class="pp-tile"><span class="pp-tl">All in all</span> <b class="${net > 0.005 ? 'pos' : net < -0.005 ? 'neg' : ''}">${net < -0.005 ? '−' : net > 0.005 ? '+' : ''}${exact(Math.abs(net))}</b> <small>${net > 0.005 ? 'More is owed to you' : net < -0.005 ? 'You owe more than you are owed' : 'Everything is settled'}</small></div>
      </div>
      <div class="pp-main">
        <aside class="pp-side" aria-label="People">
          ${searchBox('people', bal.length, 'Search people…', '#peopleBody .pp-card:not(.pp-all)')}
          <div class="pp-people">
            <div class="pp-card pp-all${f ? '' : ' on'}"><button type="button" class="pp-pick" data-action="people-filter" data-id="" aria-pressed="${!f}"><span class="pp-av all" aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="9" cy="9" r="3"/><circle cx="16.5" cy="10" r="2.4"/><path d="M4 19c.5-3 2.4-4.6 5-4.6s4.5 1.6 5 4.6M14.5 15c2.5 0 4.2 1.4 4.6 4"/></svg></span><span class="pp-who"><b>Everyone</b><small>${nPeople(P.contacts.length)}</small></span></button></div>
            ${bal.sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance) || a.contact.name.localeCompare(b.contact.name)).map(card)}
          </div>
          <div class="pp-add"><input type="text" id="ppName" maxlength="60" placeholder="New person’s name" aria-label="Name of a new person" autocomplete="off"><button class="btn small" data-action="people-add-contact">Add person</button></div>
        </aside>
        <section class="pp-detail">
          ${head}
          <div class="pp-form" id="ppForm">
            <div class="pp-form-top"><span class="pp-form-t">Record money</span><div class="seg pp-seg" role="radiogroup" aria-label="What happened"><label><input type="radio" name="ppDir" value="gave" checked><span>I paid or lent</span></label><label><input type="radio" name="ppDir" value="got"><span>They paid me</span></label></div></div>
            <div class="pp-fields${f ? ' one' : ''}">
              <label class="field${f ? ' pp-hide' : ''}" for="ppWho"><span>Person</span><select id="ppWho">${P.contacts.map(c => html`<option value="${c.id}"${c.id === f ? ' selected' : ''}>${c.name}</option>`)}</select></label>
              <label class="field" for="ppAmt"><span>Amount</span><input type="text" id="ppAmt" inputmode="decimal" data-fmt="money" data-dec="2" placeholder="0.00" autocomplete="off"></label>
              <label class="field" for="ppDate"><span>Date</span>${pickBtnHtml('ppDate', 'ppDate', todayIso(), 'date')}</label>
              <label class="field pp-note-f" for="ppNote"><span>What for (optional)</span><input type="text" id="ppNote" maxlength="200" placeholder="Concert tickets" autocomplete="off"></label>
              <div class="field pp-go"><button class="btn primary" data-action="people-add-entry">Add</button></div>
            </div>
          </div>
          <div class="pp-act-head"><h4>Activity</h4>${searchBox('people-entries', entries.length, 'Search activity…', '#peopleBody .pp-row')}</div>
          ${entries.length ? html`<ol class="pp-rows">${entries.map(row)}</ol>` : html`<p class="pp-none">${f ? 'Nothing with this person yet. Record the first amount above.' : 'No entries yet. Record the first amount above.'}</p>`}
        </section>
      </div>`;
    applyListSearch('people');
    applyListSearch('people-entries');
    // on a phone the people are a row you swipe: keep the one you picked in view
    const on = el.querySelector('.pp-people .pp-card.on'), rowEl = el.querySelector('.pp-people');
    if (on && rowEl && rowEl.scrollWidth > rowEl.clientWidth) rowEl.scrollLeft = Math.max(0, on.offsetLeft - rowEl.offsetLeft - 8);
  }
  // Settle up: the form filled in with what clears the balance (they pay you back, or you pay them); you still press Add
  function settleUp(id) {
    const b = E.peopleBalances(state.people).find(x => x.contact.id === id);
    if (!b || Math.abs(b.balance) < 0.005) return;
    const dir = $(`input[name="ppDir"][value="${b.balance > 0 ? 'got' : 'gave'}"]`);
    if (dir) dir.checked = true;
    const who = $('#ppWho');
    if (who) { who.value = id; who.dispatchEvent(new Event('change', { bubbles: true })); }
    const amt = $('#ppAmt');
    amt.value = fmtInputNum(Math.abs(b.balance), 2);
    $('#ppNote').value = MTI18n.t('Settled up');
    $('#ppForm').classList.remove('flash-once'); void $('#ppForm').offsetWidth; $('#ppForm').classList.add('flash-once');
    amt.focus();
    amt.select();
  }
  onAction('people-settle', btn => settleUp(btn.dataset.id));
  export function peopleAction(kind, btn) {
    const P = state.people;
    if (kind === 'add-contact') {
      const name = $('#ppName').value.trim();
      if (!name) { toast('Type a name.'); return; }
      if (P.contacts.some(c => c.name.toLowerCase() === name.toLowerCase())) { toast(`${name} is already in the list.`); return; }
      updatePlan({ people: { contacts: P.contacts.concat([{ id: 'p' + uid(), name: name.slice(0, 60), note: '' }]), entries: P.entries } });
    } else if (kind === 'add-entry') {
      const amount = Math.round(pa($('#ppAmt').value) * 100) / 100, date = $('#ppDate').value, dirEl = $('input[name="ppDir"]:checked');
      if (!(amount > 0)) { toast('Enter an amount above zero.'); return; }
      if (!DATE_RE.test(date)) { toast('Pick a date.'); return; }
      const e = { id: 'e' + uid(), contact: $('#ppWho').value, date, amount, dir: dirEl ? dirEl.value : 'gave', note: $('#ppNote').value.trim().slice(0, 200) };
      updatePlan({ people: { contacts: P.contacts, entries: P.entries.concat([e]) } });
      // you stay where you are: on a person's page, or with everyone (where the Person box picks who)
    } else if (kind === 'del-entry') {
      updatePlan({ people: { contacts: P.contacts, entries: P.entries.filter(e => e.id !== btn.dataset.id) } });
    } else if (kind === 'del-contact') {
      const c = P.contacts.find(x => x.id === btn.dataset.id), n = P.entries.filter(e => e.contact === btn.dataset.id).length;
      if (!c) return;
      arm(btn, 'Remove', () => {
        updatePlan({ people: { contacts: P.contacts.filter(x => x.id !== c.id), entries: P.entries.filter(e => e.contact !== c.id) } });
        if (state.peopleFilter === c.id) state.peopleFilter = '';
        renderPeople(); persistLocal();
      }, { title: `Remove ${c.name}?`, body: n ? html`This will also remove the ${n} ${n === 1 ? 'entry' : 'entries'} with ${c.name}. You can undo it under Change history.` : 'You can undo it under Change history.' });
      return;
    }
    renderPeople();
    persistLocal();
  }

  /* ---------- loans and debts, each with a progress bar ---------- */
  // a loan or debt with nothing left at the month you look at (and something to pay in the first place)
  const isPaidOff = (s, left) => !s.open && !s.never && (s.startBal || 0) > 0.5 && left < 0.5;
  export function renderPayoffs(c) {
    const card = $('#payoffCard'), i = state.sel, mi = c.S + i;
    const loans = state.items.filter(it => it.kind === 'loan' && it.active !== false);
    const debts = state.items.filter(it => it.kind === 'debt' && it.active !== false);
    card.hidden = !loans.length && !debts.length;
    if (card.hidden) return;
    const row = (it, s, kind) => {
      const start = s.startBal || 0, left = s.bal ? Math.max(0, s.bal[i] || 0) : start;
      // with the original amount filled in, progress also counts what was paid before the plan started
      const pr = E.payoffProgress(it.original, start, left), paid = pr.paid, frac = pr.frac;
      let when;
      if (kind === 'debt' && s.open && s.custom && s.left > 0.005 && s.paid && s.paid.length) when = html`<span class="note warn">${money(s.left)} still open</span>`;
      else if (kind === 'debt' && s.open) when = raw('<span class="note warn">No date yet</span>');
      else if (s.never) when = it.mode === 'interest' ? 'Interest only' : raw('<span class="note warn">Never paid off at this payment</span>');
      else if (s.endMi == null) when = 'Paid off';
      else when = (s.endMi <= mi ? 'Last payment ' : 'Paid off in ') + mMid(s.endMi);
      const done = isPaidOff(s, left);
      return html`<li class="po${it.important ? ' imp-row' : ''}${done ? ' po-done' : ''}"${editAttr(it)}><div class="po-top"><span class="po-name">${uname(it.name, 'Untitled')}${done ? raw('<span class="po-check" aria-label="Paid off"><svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 8.4l2.8 2.8 6-6.4"/></svg>Paid off</span>') : ''}${it.excludeDebt ? raw('<span class="tag">not in debt totals</span>') : ''}</span><span class="po-left">${money(left)} <small>left</small></span></div>
        <div class="po-bar" role="progressbar" aria-label="${it.name} paid off" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(frac * 100)}"><i style="width:${(frac * 100).toFixed(1)}%"></i></div>
        <div class="po-sub"><span>${money(paid)} of ${money(pr.total)} paid${pr.total > 0 ? ` · ${Math.round(frac * 100)}%` : ''}</span><span>${when}</span></div></li>`;
    };
    const section = (title, list, kind) => {
      if (!list.length) return '';
      const leftOf = s => s.bal ? Math.max(0, s.bal[i] || 0) : (s.startBal || 0);
      // the ones still running first (biggest first), the paid-off ones at the bottom
      const rows = list.map(it => ({ it, s: c.info[it.id] || {} })).sort((a, b) => (isPaidOff(a.s, leftOf(a.s)) - isPaidOff(b.s, leftOf(b.s))) || (b.s.startBal || 0) - (a.s.startBal || 0));
      const total = rows.reduce((a, r) => a + (r.s.bal ? Math.max(0, r.s.bal[i] || 0) : (r.s.startBal || 0)), 0);
      return html`<div class="po-sec"><h3>${title}<span>${money(total)} left</span></h3><ul class="po-list">${rows.map(r => row(r.it, r.s, kind))}</ul></div>`;
    };
    card.innerHTML = html`<div class="card-head"><div><h2>Loans and debts</h2><p class="sub">How far along you are at the end of ${mLong(mi)}. Fill in the original amount of a loan or debt to count what you paid before your plan started</p></div></div>${section('Loans', loans, 'loan')}${section('Debts', debts, 'debt')}`;
  }

  /* ---------- goals, budget pots and check-ins in the overview ---------- */
  export function renderGoalsCard(c) {
    const card = $('#goalsCard');
    card.hidden = !c.goals.length && !c.pots.length;
    if (card.hidden) return;
    const i = state.sel;
    const real = goalsReal(c);
    const goals = c.goals.map(({ item, g: plan }) => {
      // a goal that follows an account: its real share while known, then the plan on top (engine goalReal)
      const r = real[item.id], g = r ? Object.assign({}, plan, { progress: r.progress, short: r.short, reachedMi: r.reachedMi }) : plan;
      const p = g.progress[i], share = g.target > 0 ? Math.min(1, p / g.target) : 0;
      const status = p >= g.target - 0.5 ? chip('good', 'Reached') : g.short > 0.5 ? chip('warn', `${money(g.short)} short by ${mMid(g.dl)}`) : chip('neutral', `On track for ${mMid(g.reachedMi != null ? g.reachedMi : g.dl)}`);
      // how it really stands next to the plan, once the bank says more than the balance on the start date
      const vs = r && r.bank && Math.abs(r.diff) >= 0.5 ? (r.diff > 0 ? chip('good', `${money(r.diff)} ahead of the plan`) : chip('warn', `${money(-r.diff)} behind the plan`)) : '';
      const real0 = r ? html`<div class="gl-real"><span class="tag" translate="no">${acctName(r.acct)}</span><span>${r.bank ? `In the account: ${money(r.amount)} on ${fmtDate(r.date)}` : `In the account on the start date: ${money(r.amount)}`}</span>${vs}</div>` : '';
      return html`<div class="gl"${editAttr(item)}><div class="gl-top">${uname(item.name, 'Untitled')}<span class="amt">${money(p)} <small class="muted">of ${money(g.target)}</small></span></div><span class="bar-track"><span class="bar-fill" style="display:block;width:${(share * 100).toFixed(1)}%;background:var(--s6)"></span></span><div class="gl-sub">${money(g.per)} a month until ${mMid(g.dl)} ${status}</div>${real0}</div>`;
    });
    const pots = c.pots.map(pt => { const b = c.potBal[pt.id][i]; return html`<div class="mc-bal"><span>${pt.name} <small class="muted">${money(num(pt.amount) / (+pt.every || 1))} a month in</small></span><b class="${b < -0.5 ? 'neg' : ''}">${money(b)}</b></div>`; });
    card.innerHTML = html`<div class="card-head"><div><h2>Goals and budget pots${helpBtn('pot')}</h2><p class="sub">Where they stand at the end of ${mLong(c.S + i)}</p></div></div>${goals.length ? html`<div class="gls">${goals}</div>` : ''}${pots.length ? html`<div class="mc-group" style="margin-top:14px"><h3>Budget pots</h3>${pots}</div>` : ''}`;
  }
  export function renderHistory() {
    const card = $('#historyCard'), h = settings().history;
    card.hidden = !h.length;
    if (card.hidden) return;
    const rows = h.slice().reverse().slice(0, 24).map(e => {
      const d = e.planned ? e.actualTotal - e.plannedTotal : null;
      return html`<tr><td class="nowrap">${fmtDate(e.date)}</td><td class="num">${e.planned ? money(e.plannedTotal) : '—'}</td><td class="num">${money(e.actualTotal)}</td><td class="num">${d == null ? '—' : html`<span class="${Math.abs(d) < 0.5 ? '' : d > 0 ? 'pos' : 'neg'}">${signed(d)}</span>`}</td></tr>`;
    });
    card.innerHTML = html`<div class="card-head"><div><h2>Plan vs actual</h2><p class="sub">Your total money at each check-in, next to what the plan expected</p></div></div><div class="table-wrap"><table class="items"><thead><tr><th>Check-in</th><th class="num">Plan expected</th><th class="num">You had</th><th class="num">Difference</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }

  /* ---------- monthly check-in ---------- */
  const ckDlg = $('#ckDlg');
  // projected balances and loan balances on the morning of a date, from the current plan (see engine.js)
  const projectedAt = iso => E.projectedAt(state.c, iso);
  const loanBalanceAt = (it, iso) => E.loanBalanceAt(state.c, it, iso);
  const ckLoans = () => E.checkinLoans(state.items);
  // exp: what the plan expected; the hint then says how far what you type is from it
  function fInputCk(id, label, value, hint, neg, exp) {
    // id comes from an item (a pot or a loan): escaped, like everything from the plan (found in a review, 2026-11-05)
    return html`<label class="field" for="${id}"><span>${label}</span><input type="text" id="${id}" inputmode="decimal" data-fmt="money" data-dec="2"${neg ? raw(' data-neg="1"') : ''}${exp != null ? html` data-exp="${num(exp)}"` : ''} value="${fmtInputNum(Math.round(num(value) * 100) / 100, 2)}" autocomplete="off"><small data-hint="${hint}">${hint}</small></label>`;
  }
  // as you type your real balances: the difference with the plan, per field and in total, so a missed item stands out
  const ckGap = d => Math.abs(d) < 0.5 ? 'matches the plan' : `${money(Math.abs(d))} ${d < 0 ? 'less' : 'more'} than the plan expected`;
  function ckDiffs() {
    const ins = $$('#ckFields input[data-exp]');
    let tot = 0;
    ins.forEach(inp => {
      const d = pa(inp.value) - num(inp.dataset.exp), s = inp.parentNode.querySelector('small');
      tot += d;
      s.textContent = `${s.dataset.hint} · ${ckGap(d)[0].toUpperCase() + ckGap(d).slice(1)}`;
      s.className = Math.abs(d) < 0.5 ? '' : 'warn-text';
    });
    const t = $('#ckTotal');
    if (!t) return;
    t.hidden = !ins.length;
    t.className = 'field wide ck-total' + (Math.abs(tot) < 0.5 ? '' : ' off');
    t.innerHTML = Math.abs(tot) < 0.5 ? raw('<span>In total: <b>matches the plan</b></span>')
      : html`<span>In total: <b>${ckGap(tot)}</b></span><small>${tot < 0 ? 'Less than expected: maybe a cost that isn’t in your plan yet, a bill that went up, or a payment that came earlier.' : 'More than expected: maybe a payment that hasn’t gone out yet, or income that isn’t in your plan.'}</small>`;
  }
  function checkinFields(iso) {
    const c = state.c, p = projectedAt(iso);
    const hint = v => p ? `Plan expected ${money(v)}` : 'Outside the current plan';
    return join([
      html`<label class="field wide" for="ck-date"><span>Your balances on the morning of</span>${pickBtnHtml('ck-date', 'ck-date', iso, 'date', {})}<small${iso < todayIso() ? raw(' class="warn-text"') : ''}>${iso < todayIso() ? 'This is before today, so your plan will start in the past and soon ask for a check-in again. Normally you check in with today’s date and the balances you see in your banking app today.' : 'Normally today: enter the balances you see in your banking app now.'}</small></label>`,
      // with your own accounts (0.33): one field per account
      CFG.accounts ? CFG.accounts.map(a => fInputCk('ck-acct-' + a.id, uname(a.name), p ? p.accts[a.id] : a.opening, hint(p && p.accts[a.id]), true, p ? p.accts[a.id] : null)) : [
        fInputCk('ck-cur', 'Current account', p ? p.cur : CFG.openingCurrent, hint(p && p.cur), true, p ? p.cur : null),
        fInputCk('ck-sav', 'Savings', p ? p.sav : CFG.openingSavings, hint(p && p.sav), true, p ? p.sav : null)],
      c.pots.map(pt => fInputCk('ck-pot-' + pt.id, pt.name + ' (budget pot)', p ? p.pots[pt.id] : num(CFG.pots[pt.id]), hint(p && p.pots[pt.id]), true, p ? p.pots[pt.id] : null)),
      html`<div class="field wide ck-total" id="ckTotal" role="status" aria-live="polite" hidden></div>`,
      ckLoans().length ? html`<div class="field wide"><span>Loans still owed</span><small>Check these against your lender’s app; they’re filled in from the plan.</small></div>` : '',
      ckLoans().map(it => fInputCk('ck-loan-' + it.id, it.name, loanBalanceAt(it, iso), 'From the plan', false)),
    ]);
  }
  export function openCheckin() {
    $('#ckFields').innerHTML = checkinFields(todayIso());
    ckDiffs();
    $('#ckError').hidden = true;
    if (typeof ckDlg.showModal === 'function') ckDlg.showModal(); else ckDlg.setAttribute('open', '');
  }
  ckDlg.addEventListener('change', ev => {
    if (ev.target.id !== 'ck-date' || !DATE_RE.test(ev.target.value)) return;
    $('#ckFields').innerHTML = checkinFields(ev.target.value);
    ckDiffs();
  });
  ckDlg.addEventListener('input', ev => { if (ev.target.dataset && ev.target.dataset.exp != null) ckDiffs(); });
  $('#ckCancel').addEventListener('click', () => ckDlg.close());
  $('#ckForm').addEventListener('submit', ev => {
    ev.preventDefault();
    const c = state.c, st = settings();
    const iso = $('#ck-date').value;
    if (!DATE_RE.test(iso)) { const e = $('#ckError'); e.textContent = 'Pick the date of your balances.'; e.hidden = false; return; }
    const actual = st.accounts ? { accts: {}, pots: {}, loans: {} } : { cur: pa($('#ck-cur').value), sav: pa($('#ck-sav').value), pots: {}, loans: {} };
    (st.accounts || []).forEach(a => { const el = $('#ck-acct-' + CSS.escape(String(a.id))); actual.accts[a.id] = el ? pa(el.value) : a.opening; });
    c.pots.forEach(pt => { const el = $('#ck-pot-' + CSS.escape(String(pt.id))); actual.pots[pt.id] = el ? pa(el.value) : 0; });
    ckLoans().forEach(it => { const el = $('#ck-loan-' + CSS.escape(String(it.id))); if (el) actual.loans[it.id] = pa(el.value); });
    // move the plan to the new start: bake in yearly increases, update loan balances and goal progress (see engine.js)
    const next = E.applyCheckin(st, state.items, c, iso, actual);
    const entry = next.entry, p = entry.planned;
    updatePlan({ items: next.items, settingsDoc: next.settings });
    state.sel = null; state.selDay = null;
    ckDlg.close();
    render();
    persistLocal();
    toast(p ? `Checked in. You have ${signed(entry.actualTotal - entry.plannedTotal)} compared with the plan.` : 'Checked in. The plan now starts from your balances.');
  });

