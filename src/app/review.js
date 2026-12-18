  import { $, DATE_LOCALE, E, EVERY, NOW_I, dFull, dLabel, dateOf, fmtDate, html, mKey, mLong, onAction, raw, uname } from './core.js';
  import { ICON } from './info.js';
  import { catIcon, catLabel, money, settings, signed, state } from './state.js';
  import { goalsReal } from './accounts.js';
  import { selectMonth, setTab, toast } from './actions.js';
  /* ---------- month in review: how a month that ended went (asked 2026-12-17, like a monthly recap) ----------
     Once a calendar month is over, Overview shows a card "November in review" until you dismiss it (remembered per
     month). The full review opens in a window: one answer, the numbers against your plan and the month before, the
     categories, what changed and a look at the month after. With bank transactions for that month it compares them
     with the plan; without them it says it is your plan only. The numbers come from engine.js (reviewMonth). */
  const RV_SEEN_KEY = 'money-timeline-review-dismissed';
  const rvSeen = () => { try { const a = JSON.parse(localStorage.getItem(RV_SEEN_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } };
  const RV = { mi: null };
  // a month's name without the year: November (in the page's language)
  const rvMonthName = mi => new Intl.DateTimeFormat(DATE_LOCALE, { month: 'long' }).format(dateOf(mi));
  const ymOf = mi => mKey(mi);
  // the months you can look back at, or null (not with example numbers, an empty plan or before your plan began)
  export function reviewRangeNow() {
    const st = settings();
    if (!state.items.length || st.example || state.items.some(it => it.example)) return null;
    const firstAt = state.log && state.log.length ? state.log[0].at : '';
    return E.reviewRange(st, { txns: state.txns, firstAt, nowMi: NOW_I });
  }
  const canReview = (mi, rr) => { rr = rr === undefined ? reviewRangeNow() : rr; return !!rr && mi >= rr.first && mi <= rr.last; };
  function reviewOf(mi) {
    return E.reviewMonth(settings(), state.items, mi, { txns: state.txns, rules: state.rules, c: state.c });
  }

  /* the card on Overview, the button on Month by month and in the month's header */
  export function renderReview(c) {
    const rr = reviewRangeNow();
    const btn = $('#monthsReviewBtn');
    if (btn) { btn.hidden = !rr; if (rr) btn.dataset.m = String(rr.last); }
    const tour = $('.tour-card .tour-rv'); if (tour) tour.hidden = !rr;   // About: the tour of the window, once there is a month
    const card = $('#reviewCard');
    if (!card) return;
    const mi = NOW_I - 1;
    if (!c || !canReview(mi, rr) || rvSeen().includes(ymOf(mi))) { card.hidden = true; card.innerHTML = ''; return; }
    const r = reviewOf(mi), b = r.bank;
    const inn = b ? b.inn : r.plan.inn, out = b ? b.out : r.plan.out, kept = inn - out;
    card.hidden = false;
    card.className = 'card rv-card ' + r.verdict.tone;
    card.innerHTML = html`<span class="rv-badge" aria-hidden="true">${RV_ICON}</span>
      <div class="rv-card-main">
        <span class="eyebrow">${b ? 'Your month, with your bank' : 'Your month, from your plan'}</span>
        <h2>${rvMonthName(mi)} in review</h2>
        <p>${verdictLine(r)}</p>
        <div class="rv-mini"><span>In <b>${money(inn)}</b></span><span>Out <b>${money(out)}</b></span><span>Kept <b class="${kept < -0.5 ? 'neg' : ''}">${signed(kept)}</b></span></div>
      </div>
      <div class="rv-card-act"><button type="button" class="btn small primary" data-action="review-open" data-m="${mi}">See the review</button></div>
      <button type="button" class="rv-x" data-action="review-dismiss" data-m="${mi}" aria-label="Dismiss" title="Dismiss">×</button>`;
  }
  const RV_ICON = raw('<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="15.5" rx="2.2"/><path d="M3.5 10h17M8 3v4M16 3v4"/><path d="M9 15.2l2 2 4-4.2"/></svg>');
  onAction('review-dismiss', btn => {
    const k = ymOf(+btn.dataset.m), list = rvSeen().filter(x => x !== k).concat(k).slice(-60);
    try { localStorage.setItem(RV_SEEN_KEY, JSON.stringify(list)); } catch (e) { /* storage blocked: it comes back next time */ }
    const card = $('#reviewCard');
    if (card) { card.classList.add('dismissing'); setTimeout(() => renderReview(state.c), 180); }
  });

  /* the one-line answer (English here; the page's translator puts it in your language, values and all) */
  function verdictLine(r) {
    const v = r.verdict, b = r.bank, m = money(v.amount);
    const kept = b ? (b.kept >= -0.5 ? html` <span>You kept ${money(b.kept)}.</span>` : html` <span>${money(-b.kept)} more went out than came in.</span>`) : '';
    const say = (head, text) => html`<b>${head}</b> <span>${text}</span>${kept}`;
    switch (v.key) {
      case 'over': return say('More spending than planned.', `You spent ${m} more than your plan.`);
      case 'under': return say('Less spending than planned.', `You spent ${m} less than your plan.`);
      case 'onplan': return say('Right on plan.', `Your spending was within ${m} of your plan.`);
      case 'bank-only': return say('Your bank only.', 'Your plan had nothing in this month to compare with.');
      case 'plan-kept': return say('Your plan only.', `No bank transactions for this month, so this is what your plan expected: ${m} more in than out.`);
      case 'plan-short': return say('Your plan only.', `No bank transactions for this month, so this is what your plan expected: ${m} more out than in.`);
      default: return say('Nothing planned.', 'Your plan had nothing in this month.');
    }
  }

  /* the window */
  document.body.insertAdjacentHTML('beforeend', String(html`<dialog id="reviewDlg" class="rv-dlg" aria-labelledby="rvTitle">
    <div class="dlg-form">
      <div class="rv-head">
        <div><span class="eyebrow">Month in review</span><h3 id="rvTitle"></h3><p class="sub" id="rvSub"></p></div>
        <div class="rv-nav" role="group" aria-label="Other months">
          <button type="button" class="icon-btn" data-action="review-step" data-d="-1" aria-label="The month before" title="The month before"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>
          <button type="button" class="icon-btn" data-action="review-step" data-d="1" aria-label="The month after" title="The month after"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></button>
        </div>
      </div>
      <div class="rv-body" id="rvBody"></div>
      <div class="dlg-actions"><button type="button" class="btn ghost rv-tour" data-action="tour" data-tour-id="review">Show me around</button><button type="button" class="btn" data-action="review-close">Close</button></div>
    </div>
  </dialog>`));
  const rvDlg = $('#reviewDlg');
  export function openReview(mi) {
    const rr = reviewRangeNow();
    if (!rr) { toast('There is no month to look back at yet.'); return; }
    RV.mi = Math.max(rr.first, Math.min(rr.last, mi == null || !Number.isFinite(+mi) ? rr.last : +mi));
    drawReview(rr);
    if (!rvDlg.open) { if (typeof rvDlg.showModal === 'function') rvDlg.showModal(); else rvDlg.setAttribute('open', ''); }
    rvDlg.scrollTop = 0;
  }
  onAction('review-open', btn => openReview(btn.dataset.m != null ? +btn.dataset.m : null));
  onAction('review-close', () => rvDlg.close());
  onAction('review-step', btn => { const rr = reviewRangeNow(); if (!rr) return; RV.mi = Math.max(rr.first, Math.min(rr.last, RV.mi + +btn.dataset.d)); drawReview(rr); });
  onAction('review-bank', () => { rvDlg.close(); setTab('actuals'); });
  onAction('review-month', btn => { rvDlg.close(); setTab('overview'); state.selDay = null; selectMonth(+btn.dataset.i); });
  rvDlg.addEventListener('click', ev => {   // a click on the backdrop, outside the window
    if (ev.target !== ev.currentTarget) return;
    const r = rvDlg.getBoundingClientRect();
    if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) rvDlg.close();
  });

  // against the month before: "↑ €120 more than in October", "Same as in October"
  function vsLine(now, before, mi, upIsGood) {
    if (before == null) return '';
    const d = now - before, name = rvMonthName(mi);
    if (Math.abs(d) < 0.5) return html`<span class="kpi-sub rv-vs">Same as in ${name}</span>`;
    const good = upIsGood ? d > 0 : d < 0;
    return html`<span class="kpi-sub rv-vs ${good ? 'pos' : 'neg'}"><i aria-hidden="true">${d > 0 ? '↑' : '↓'}</i> <span>${d > 0 ? `${money(d)} more than in ${name}` : `${money(-d)} less than in ${name}`}</span></span>`;
  }
  const planLine = v => html`<span class="kpi-sub">Plan: ${money(v)}</span>`;
  const kpi = (label, value, cls, lines) => html`<div class="kpi rv-kpi"><span class="kpi-label">${label}</span><span class="kpi-value ${cls || ''}">${value}</span>${lines}</div>`;
  // a category with its icon and its bar against the biggest one; with the bank, the plan is a mark on the bar
  function catRow(x, max, bank) {
    const v = bank ? x.actual : x.planned, w = max > 0 ? Math.max(1, Math.min(100, (Math.max(0, v) / max) * 100)) : 0;
    const pm = bank && x.planned > 0.5 && max > 0 ? Math.min(100, (x.planned / max) * 100) : null;
    const note = bank && x.name !== 'Not categorized' ? (Math.abs(x.diff) < 0.5 ? raw('<small>As planned</small>') : html`<small class="${x.diff > 0 ? 'neg' : 'pos'}">Plan: ${money(x.planned)}</small>`) : '';
    return html`<li class="rv-cat"><span class="rv-cn">${catLabel(x.name)}</span><span class="rv-bar" aria-hidden="true"><i style="width:${w.toFixed(1)}%"></i>${pm != null ? html`<em style="inset-inline-start:${pm.toFixed(1)}%"></em>` : ''}</span><span class="rv-ca"><b>${money(v)}</b>${note}</span></li>`;
  }
  // just the icon of a category, before a name you typed
  const icoOf = cat => { const i = cat ? catIcon(cat) : ''; return i ? html`<span class="cat-ico" aria-hidden="true">${i}</span>` : ''; };
  const diffItem = x => html`<li><span class="rv-cn">${catLabel(x.name)}</span><span class="rv-ca"><b class="${x.diff > 0 ? 'neg' : 'pos'}">${signed(x.diff)}</b><small>${money(x.actual)} of ${money(x.planned)} planned</small></span></li>`;

  function drawReview(rr) {
    const mi = RV.mi, r = reviewOf(mi), b = r.bank, c = state.c;
    $('#rvTitle').textContent = mLong(mi) + ' in review';
    $('#rvSub').textContent = b ? (b.count === 1 ? 'Your plan and 1 bank transaction' : `Your plan and ${b.count} bank transactions`) : 'Your plan only: no bank transactions for this month';
    $('#reviewDlg [data-action="review-step"][data-d="-1"]').disabled = mi <= rr.first;
    $('#reviewDlg [data-action="review-step"][data-d="1"]').disabled = mi >= rr.last;
    // the numbers: what really happened with the bank, else what the plan had; against the plan and the month before
    const inn = b ? b.inn : r.plan.inn, out = b ? b.out : r.plan.out, kept = inn - out;
    const before = k => b ? (b.prev ? b.prev[k] : null) : (r.prev ? r.prev[k] : null);
    const tiles = [
      kpi('Money in', money(inn), '', html`${b ? planLine(b.planIn) : ''}${vsLine(inn, before('inn'), mi - 1, true)}`),
      kpi('Money out', money(out), '', html`${b ? planLine(b.planOut) : ''}${vsLine(out, before('out'), mi - 1, false)}`),
      kpi('Kept (in minus out)', signed(kept), kept < -0.5 ? 'neg' : 'pos', html`${b ? planLine(b.planKept) : ''}${vsLine(kept, before('kept'), mi - 1, true)}${r.plan.aside > 0.5 ? html`<span class="kpi-sub">${money(r.plan.aside)} of it set aside in your plan</span>` : ''}`),
    ];
    const ck = r.checkin, ckDate = ck ? fmtDate(ck.date) : '';
    if (r.known && r.plan.end != null) tiles.push(kpi('Balance at the end of the month', money(r.plan.end), r.plan.end < 0 ? 'neg' : '', html`<span class="kpi-sub">Planned</span>${ck ? html`<span class="kpi-sub">You checked in on ${ckDate}: ${money(ck.actual)}</span>` : ''}`));
    else if (ck) tiles.push(kpi('Your real balance', money(ck.actual), ck.actual < 0 ? 'neg' : '', html`<span class="kpi-sub">On ${ckDate}, from your check-in</span>${ck.planned != null ? planLine(ck.planned) : ''}`));
    else tiles.push(kpi('Set aside', money(r.plan.aside), '', raw('<span class="kpi-sub">Savings, goals and budget pots</span>')));

    // categories: the biggest six
    const shown = r.cats.slice(0, 6), max = Math.max(0, ...shown.map(x => Math.max(b ? x.actual : 0, x.planned)));
    const unc = b && b.uncategorized ? html`<p class="rv-note"><span>${b.uncategorized === 1 ? '1 transaction has no category yet.' : `${b.uncategorized} transactions have no category yet.`}</span> <button type="button" class="btn small ghost" data-action="review-bank">Sort them on the Bank page</button></p>` : '';
    const catsHtml = shown.length ? html`<section class="rv-sec"><h4>${b ? 'Where your money went' : 'Where your plan had the money go'}</h4><ul class="rv-cats">${shown.map(x => catRow(x, max, !!b))}</ul>${unc}</section>` : '';
    const overUnder = b && (r.over.length || r.under.length) ? html`<section class="rv-sec"><h4>Against your plan</h4><div class="rv-two">
      ${r.over.length ? html`<div><h5>More than planned</h5><ul class="rv-list">${r.over.map(diffItem)}</ul></div>` : ''}
      ${r.under.length ? html`<div><h5>Less than planned</h5><ul class="rv-list">${r.under.map(diffItem)}</ul></div>` : ''}
    </div></section>` : '';

    // what changed
    const changed = [];
    r.prices.forEach(p => changed.push(html`<li>${uname(p.name)} <span>${p.dir === 'in' ? `now pays ${money(p.to)} instead of ${money(p.from)}` : `now costs ${money(p.to)} instead of ${money(p.from)}`}</span></li>`));
    if (ck && ck.planned != null) {
      const d = ck.actual - ck.planned;
      changed.push(html`<li>${Math.abs(d) < 0.5 ? `Your check-in on ${ckDate} matched your plan.` : d > 0 ? `Your check-in on ${ckDate}: ${money(d)} more than your plan expected.` : `Your check-in on ${ckDate}: ${money(-d)} less than your plan expected.`}</li>`);
    }
    // goals that follow an account: what is really in it for them at the end of the month (from the bank)
    const real = c ? goalsReal(c) : {};
    state.items.filter(it => real[it.id] && real[it.id].bank).forEach(it => {
      const now = real[it.id].at(mi), before = real[it.id].at(mi - 1);
      if (now == null) return;
      const d = before == null ? null : now - before, nm = uname(it.name, 'Untitled');
      changed.push(html`<li>${nm} <span>${d == null || Math.abs(d) < 0.5 ? `has ${money(now)} in its account` : d > 0 ? `has ${money(now)} in its account, ${money(d)} more than a month before` : `has ${money(now)} in its account, ${money(-d)} less than a month before`}</span></li>`);
    });
    if (r.debtDown != null && r.debtDown > 0.5) changed.push(html`<li>You paid off ${money(r.debtDown)} of debt.</li>`);
    if (r.netChange != null && Math.abs(r.netChange) >= 0.5) changed.push(html`<li>${r.netChange > 0 ? `Your net worth went up by ${money(r.netChange)}.` : `Your net worth went down by ${money(-r.netChange)}.`}</li>`);
    const changedHtml = changed.length ? html`<section class="rv-sec"><h4>What changed</h4><ul class="rv-list rv-plain">${changed}</ul></section>` : '';

    // the month after
    const n = r.next;
    let nextHtml = '';
    if (n) {
      const ni = c ? n.mi - c.S : -1, inPlan = !!c && ni >= 0 && ni < c.H;
      const once = n.once.map(x => html`<li><span class="rv-cn">${icoOf(x.category)}<span class="rv-nm">${uname(x.name, 'Untitled')}</span>${x.day ? html`<small>${dLabel(n.mi, x.day)}</small>` : ''}</span><span class="rv-ca"><b class="${x.dir === 'in' ? 'pos' : ''}">${x.dir === 'in' ? '+' : '−'}${money(x.amount)}</b></span></li>`);
      const bills = n.bills.map(x => html`<li><span class="rv-cn">${icoOf(x.category)}<span class="rv-nm">${uname(x.name, 'Untitled')}</span><small>${x.every ? EVERY[x.every] : 'Some months of the year'}</small></span><span class="rv-ca"><b>−${money(x.amount)}</b></span></li>`);
      nextHtml = html`<section class="rv-sec rv-next"><h4>What’s next: ${mLong(n.mi)}</h4>
        <p class="rv-next-sum"><span><span>In</span> <b>${money(n.inn)}</b></span><span><span>Out</span> <b>${money(n.out)}</b></span>${n.end != null ? html`<span><span>Balance at the end</span> <b class="${n.end < 0 ? 'neg' : ''}">${money(n.end)}</b></span>` : ''}</p>
        ${once.length ? html`<h5>Big one-time items</h5><ul class="rv-list">${once}</ul>` : ''}
        ${bills.length ? html`<h5>Bills that don’t come every month</h5><ul class="rv-list">${bills}</ul>` : ''}
        ${!once.length && !bills.length ? raw('<p class="rv-note">No one-time items or bills that skip months.</p>') : ''}
        ${inPlan ? html`<button type="button" class="btn small" data-action="review-month" data-i="${ni}">Show ${mLong(n.mi)}</button>` : ''}
      </section>`;
    }

    // what this review is based on
    const notes = [];
    if (!b) notes.push(raw('<p class="rv-note"><span>No bank transactions for this month. Import a statement on the Bank page to compare your plan with what really happened.</span> <button type="button" class="btn small ghost" data-action="review-bank">Go to Bank</button></p>'));
    if (!r.known && c) notes.push(html`<p class="rv-note">Your plan now starts on ${dFull(c.S, c.sd > 1 ? c.sd : 1)}, so this month uses your plan’s items as they are today; its balances aren’t known.</p>`);
    if (r.from) notes.push(html`<p class="rv-note">Your plan started on ${dFull(mi, r.from)}, so this counts from that day.</p>`);

    $('#rvBody').innerHTML = html`<div class="rv-verdict ${r.verdict.tone}">${ICON[r.verdict.tone] || ''}<p>${verdictLine(r)}</p></div>
      <div class="rv-kpis">${tiles}</div>
      ${catsHtml}${overUnder}${changedHtml}${nextHtml}${notes}`;
  }
