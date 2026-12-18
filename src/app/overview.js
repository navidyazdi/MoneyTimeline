  import { $, E, EVERY, NOW_DAY, NOW_I, SHORT_M, balanceAt, compute, dFull, dLabel, dShort, dYear, dateOf, daysIn, fmtStamp, fromNow, html, isoOf, join, mLong, mMid, mShort, occurrences, onAction, ordinal, portion, raw, rowHeat, todayIso, uname } from './core.js';
  import { EV_TYPES, ICON, chip, impBadge } from './info.js';
  import { helpBtn } from './help-texts.js';
  import { compact, dec1, exact, money, normSettings, pct, refreshCfg, runningFor, signed, splain, state, xa } from './state.js';
  import { CHECKIN_LATER_KEY, VAULT, planName, planOf, updateSync } from './storage.js';
  import { renderBalanceChart, renderDebtChart, renderFlowChart } from './charts.js';
  import { renderLedger } from './months.js';
  import { applyPlanColor, renderChanges, renderCompare, renderEditor, renderPlanBar, renderScenarios, renderSettings } from './editor.js';
  import { acctName } from './accounts.js';
  import { editAttr } from './focus.js';
  import { flash } from './search.js';
  import { renderCountdown, renderGoalsCard, renderHeatmap, renderHistory, renderPayoffs, renderPeople, slideIn } from './widgets.js';
  import { renderNetWorth } from './networth.js';
  import { openDayChart } from './daychart.js';
  import { renderReview, reviewRangeNow } from './review.js';
  import { renderActuals } from './bank.js';
  import { setPick } from './picker.js';
  import { rangeText, renderAgendaCard, renderAgendaTab } from './agenda.js';
  import { selectMonth, toast } from './actions.js';
  import { renderBannerCard, renderNoteCount, renderUserBanners } from './notes.js';
  import { renderBookmarks } from './bookmarks.js';
  import { focusableNumbers } from './explain.js';
  import { renderDashboards } from './dashboards.js';
  import { renderCashflow } from './cashflow.js';
  import { updateBanners } from './updates.js';
  import { renderRecurring, renderWhatIf } from './whatif.js';
  import { renderBills } from './bills.js';
  import { renderBudgets } from './budgets.js';
  import { applyDashboard, dashCollapse, prefs } from './prefs.js';
  import { lockConf } from './vault-ui.js';
  import { renderBackupReminder } from './phone-backup.js';
  /* ---------- render ---------- */
  export function render() {
    updateSync();
    if (state.mode === 'loading') return;
    applyPlanColor();
    const st = refreshCfg();
    const c = compute(st, state.items);
    state.c = c;
    const other = state.compareWith ? planOf(state.compareWith) : null;
    state.c2 = other ? compute(normSettings(other.settings), other.items) : null;
    if (state.sel == null) state.sel = (NOW_I >= c.S && NOW_I < c.S + c.H) ? NOW_I - c.S : 0;
    state.sel = Math.max(0, Math.min(c.H - 1, state.sel));
    if (state.selDay) state.selDay = Math.min(state.selDay, daysIn(c.S + state.sel));
    const selKey = state.sel * 100 + (state.selDay || 0), prevSel = state.lastSel;
    state.lastSel = selKey;
    if (state.sel === 0 && state.selDay && state.selDay < c.sd) state.selDay = c.sd;

    // your name is in the sidebar's title on a big screen; on smaller ones it stays here (CSS: .meta-owner)
    $('#planMeta').innerHTML = html`${prefs.userName ? html`<span class="meta-owner" translate="no">${MTI18n.t('{}’s plan ·').replace('{}', prefs.userName)} </span>` : ''}${`${dFull(c.S, c.sd > 1 ? c.sd : 0)} to ${mMid(c.S + c.H - 1)} \u00b7 ${c.H} months \u00b7 ${st.currency}`}${state.active !== 'main' ? html`<span translate="no"> \u00b7 ${MTI18n.t('scenario:')} ${planName(state.active)}</span>` : ''}`;
    $('#loadingCard').hidden = true;
    const empty = state.items.length === 0 && !st.openingCurrent && !st.openingSavings;
    $('#welcomeCard').hidden = !empty;
    $('#overviewBody').hidden = empty;
    renderPlanBar();
    renderBanners(st, c);
    renderUserBanners();
    renderNoteCount();
    renderBannerCard();
    renderReview(empty ? null : c);   // the month that ended, in review (review.js)
    renderBackupReminder();   // the phone app: keep a copy of your plan (phone-backup.js)
    if (!empty) {
      renderVerdict(c);
      renderWhatIf(c);
      renderNetWorth(c);
      renderViewBar(c);
      renderSnapshot(c);
      renderBudgets(c);
      renderKpis(st, c);
      renderCompare(c, state.c2);
      renderMonthCard(c);
      renderEvents(c);
      renderAgendaCard(c);
      renderGoalsCard(c);
      renderPayoffs(c);
      renderCountdown();
      if (prevSel != null && prevSel !== selKey && state.tab === 'overview') ['#snap', '#monthCard', '#agendaOv'].forEach(s => slideIn($(s), selKey > prevSel ? 1 : -1));
      renderHeatmap(c);
      renderHistory(c);
      renderYears(c);
      renderCats(c);
      if (state.tab === 'overview') renderCharts(c);
    }
    renderLedger(c);
    renderSettings(st);
    renderEditor(c);
    renderScenarios();
    renderChanges();
    renderPeople();
    renderAgendaTab(c);
    renderActuals(c);
    renderRecurring();
    if (state.tab === 'dashboards') renderDashboards();
    if (state.tab === 'flow') renderCashflow();
    if (state.tab === 'bills') renderBills();
    applyDashboard(true);
    focusableNumbers();
  }

  export let lastChartWidth = 0;   // the width the charts were drawn at: a resize to another width draws them again (shell.js)
  export function renderCharts(c) {
    lastChartWidth = $('#overviewBody').clientWidth;
    renderBalanceChart(c);
    renderFlowChart(c);
    renderDebtChart(c);
  }

  // the answer to "am I on track?", at the top of the overview, with a button to the month it is about
  // (review, 2026-11-05: the overview had many numbers but no single answer)
  // "2.4 months", "2 weeks", "5 days" (engine.js: cushionWords)
  function cushionText(months) {
    const w = E.cushionWords(months);
    if (!w) return '—';
    const n = w.unit.startsWith('month') ? dec1(w.n) : String(w.n);
    return n + ' ' + w.unit;   // in English: the page's translation turns it into Dutch ({} months, {} days…)
  }
  // the Lowest point card: the amount and day, and a small chart of the days around it, faded where there is more
  // a small chart of days (c.days[from..to]): a dot on day k, faded on the sides where the plan has more days
  function sparkSvg(c, from, to, k) {
    const pts = c.days.slice(from, to + 1), W = 220, H = 52, pad = 4;
    let lo = Math.min(...pts.map(p => p.v)), hi = Math.max(...pts.map(p => p.v));
    if (hi - lo < 1) { hi += 1; lo -= 1; }
    const x = j => pad + (W - 2 * pad) * (pts.length > 1 ? j / (pts.length - 1) : 0.5), y = v => pad + (H - 2 * pad) * (1 - (v - lo) / (hi - lo));
    const line = pts.map((p, j) => (j ? 'L' : 'M') + x(j).toFixed(1) + ',' + y(p.v).toFixed(1)).join('');
    const kk = k - from, zero = lo < 0 && hi > 0 ? y(0) : null, left = from > 0, right = to < c.days.length - 1;
    const mask = left && right ? 'both' : left ? 'left' : right ? 'right' : 'none';
    return html`<svg class="low-spark fade-${mask}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
        ${zero != null ? html`<line x1="0" x2="${W}" y1="${zero.toFixed(1)}" y2="${zero.toFixed(1)}" class="low-zero"/>` : ''}
        <path d="${line}" class="low-line"/>
        ${kk >= 0 && kk < pts.length ? html`<line x1="${x(kk).toFixed(1)}" x2="${x(kk).toFixed(1)}" y1="0" y2="${H}" class="low-mark"/><circle cx="${x(kk).toFixed(1)}" cy="${y(pts[kk].v).toFixed(1)}" r="3.5" class="low-dot ${pts[kk].v < 0 ? 'neg' : ''}"/>` : ''}
      </svg>`;
  }
  // the Lowest point card: the amount and day, the days around it; a click opens them all, day by day, in a window
  function lowCard(c, low, loChip) {
    return html`<div class="kpi kpi-low" role="button" tabindex="0" data-action="day-chart" data-from="${low.from}" data-to="${low.to}" data-k="${low.k}" title="${MTI18n.t('See it day by day')}">
        <span class="kpi-label">Lowest point</span>
        <span class="kpi-value ${low.low.v < 0 ? 'neg' : ''}">${money(low.low.v)}</span>
        <span class="kpi-sub">on ${dFull(low.low.mi, low.low.d)}</span>
        ${sparkSvg(c, low.from, low.to, low.k)}
        ${loChip}
      </div>`;
  }
  // the next days from today in the month's first card: 1, 2 or 4 weeks (remembered in this browser)
  const NEXT_KEY = 'money-timeline-next-days';
  const nextDays = () => { try { const n = +localStorage.getItem(NEXT_KEY); return [7, 14, 28].includes(n) ? n : 14; } catch (e) { return 14; } };
  // From the day you look at (found 2026-11-10: with a day in Sep 2027 chosen, it still showed the weeks from today);
  // a whole month: from today when it is this month, else from its first day in the plan.
  function nextDaysBlock(c, i, d) {
    if (!c.days) c.days = E.dailyTotals(c);   // the first card is drawn before the Lowest point card works them out
    if (!c.days.length) return '';
    const today = c.days.findIndex(p => p.mi === NOW_I && p.d === NOW_DAY);
    const start = d ? c.days.findIndex(p => p.i === i && p.d === d) : (today >= 0 && c.S + i === NOW_I) ? today : c.days.findIndex(p => p.i === i);
    if (start < 0) return '';
    const fromToday = start === today;
    const n = nextDays(), to = Math.min(c.days.length - 1, start + n - 1);
    const label = n === 7 ? 'Next week' : n === 14 ? 'Next 2 weeks' : 'Next 4 weeks';
    const s = c.days[start];
    return html`<div class="next-days">
        <div class="next-head"><span class="kpi-sub">${fromToday ? label : `${label} from ${dYear(s.mi, s.d)}`}</span><span class="seg seg-xs" role="group" aria-label="How far ahead">${[[7, '1w'], [14, '2w'], [28, '4w']].map(([d, t]) => html`<button type="button" class="${d === n ? 'on' : ''}" aria-pressed="${d === n}" data-action="next-days" data-n="${d}" title="${d === 7 ? 'One week' : d === 14 ? 'Two weeks' : 'Four weeks'}">${t}</button>`)}</span></div>
        <button type="button" class="next-spark" data-action="day-chart" data-from="${start}" data-to="${to}" data-k="${start}" title="${MTI18n.t('See it day by day')}" aria-label="${fromToday ? MTI18n.t('Your money in the coming days: see it day by day') : MTI18n.t('Your money in the days after it: see it day by day')}">${sparkSvg(c, start, to, start)}</button>
      </div>`;
  }
  const DAY_PREV = raw('<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3.5 5.5 8 10 12.5"/></svg>'), DAY_NEXT = raw('<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5"/></svg>');
  onAction('day-step', btn => {
    const c = state.c;
    if (!c) return;
    const step = +btn.dataset.d, mi = c.S + state.sel, dim = daysIn(mi);
    let i = state.sel, d = (state.selDay ? Math.min(state.selDay, dim) : dim) + step;
    if (d < 1) { i--; if (i < 0) return; d = daysIn(c.S + i); }
    else if (d > dim) { i++; if (i >= c.H) return; d = 1; }
    if (i === 0 && c.sd > 1 && d < c.sd) return;   // before the plan starts
    state.selDay = d;
    selectMonth(i);
    // the card is drawn again: give the focus back to the same arrow without scrolling (found 2026-11-08: the
    // flow chart took the focus, the page scrolled to it and this card went under the header)
    const again = $(`#snap .day-nav[data-d="${step}"]`);
    if (again && !again.disabled) again.focus({ preventScroll: true });
  });
  onAction('next-days', btn => { try { localStorage.setItem(NEXT_KEY, btn.dataset.n); } catch (e) { /* this time only */ } render(); });
  onAction('day-chart', btn => openDayChart({ from: +btn.dataset.from, to: +btn.dataset.to, focus: +btn.dataset.k }));
  document.addEventListener('keydown', ev => { if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.matches && ev.target.matches('.kpi-low')) { ev.preventDefault(); ev.target.click(); } });
  /* ---------- messages you can dismiss: hidden until the message changes (kept in this browser) ---------- */
  const DISMISS_KEY = 'money-timeline-dismissed';
  const dismissedList = () => { try { const a = JSON.parse(localStorage.getItem(DISMISS_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } };
  const isDismissed = k => dismissedList().includes(k);
  // a short fingerprint of a message's text: a changed message is a new one
  const fingerprint = t => { let h = 5381; for (const ch of String(t).replace(/\s+/g, ' ').trim()) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0; return h.toString(36); };
  // every .banner in el gets a ×, unless it is a danger (a weak password stays until it is changed); dismissed ones go
  export function dismissable(el) {
    if (!el) return;
    for (const b of [...el.children].filter(x => x.classList.contains('banner') && !x.classList.contains('danger'))) {
      const key = b.dataset.dk || (b.id || 'banner') + ':' + fingerprint(b.textContent);
      if (isDismissed(key)) { b.remove(); continue; }
      if (b.querySelector(':scope > .banner-x')) continue;
      b.classList.add('has-x');
      b.insertAdjacentHTML('beforeend', String(html`<button type="button" class="banner-x" data-action="banner-dismiss" data-key="${key}" aria-label="Dismiss" title="Dismiss">×</button>`));
    }
  }
  // the Debt remaining card's link: to the chart at the bottom, unfolded (or say where it is when it is hidden)
  onAction('debt-chart', () => {
    const w = $('.widget[data-w="debtchart"]');
    if (!w || w.hidden) { toast('The Debt remaining chart is hidden. Show it under Customize the overview, at the bottom of the page.'); return; }
    if (w.classList.contains('collapsed')) dashCollapse('debtchart');
    w.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
    flash(w);
  });
  onAction('banner-dismiss', btn => {
    const list = dismissedList().filter(k => k !== btn.dataset.key).concat(btn.dataset.key).slice(-300);
    try { localStorage.setItem(DISMISS_KEY, JSON.stringify(list)); } catch (e) { /* storage blocked: it comes back next time */ }
    const b = btn.closest('.banner, .verdict');
    if (b) { b.classList.add('dismissing'); setTimeout(() => render(), 180); } else render();
  });
  function renderVerdict(c) {
    const v = E.verdict(c), month = mLong(c.S + v.i), buf = money(c.buffer), m = money(v.amount);
    const text = {
      negative: html`<b>Not on track.</b> Your money goes below zero in ${month} (${m}).`,
      overdrawn: html`<b>Watch out.</b> Your current account goes below zero in ${month} (${m}); your savings still cover it, so move money in time.`,
      buffer: html`<b>Watch out.</b> Your money goes below your ${buf} safety buffer in ${month} (${m})${v.count > 1 ? `, and in ${v.count} months in all` : ''}.`,
      growing: html`<b>On track.</b> Your money ${c.buffer > 0 ? `stays above your ${buf} safety buffer` : 'never goes below zero'} and grows to ${m} by ${month}.`,
      shrinking: html`<b>On track, but going down.</b> Your money ${c.buffer > 0 ? `stays above your ${buf} safety buffer` : 'never goes below zero'}, and ends at ${m} in ${month} (${money(Math.abs(v.change))} less than now).`,
    }[v.key];
    const icon = ICON[v.tone] || '';
    const key = 'verdict:' + v.key + (v.tone === 'good' ? '' : ':' + (c.S + v.i));
    $('#verdict').hidden = isDismissed(key);
    $('#verdict').className = 'verdict ' + v.tone;
    $('#verdict').innerHTML = html`${icon}<p>${text}</p>${v.tone === 'good' ? '' : html`<button type="button" class="btn small" data-action="verdict-go" data-i="${v.i}">Show ${month}</button>`}<button type="button" class="banner-x" data-action="banner-dismiss" data-key="${key}" aria-label="Dismiss" title="Dismiss">×</button>`;
  }
  export function renderBanners(st, c) {
    const out = [];
    if (state.draftOffer) {
      const at = state.draftOffer.draftAt ? new Date(state.draftOffer.draftAt) : null;
      out.push(html`<div class="banner warn"><p><b>You have changes that weren\u2019t saved into the file</b>${at ? ` (from ${fmtStamp(at)})` : ''}. They were kept in this browser.</p><div class="actions"><button class="btn small primary" data-action="draft-restore">Restore them</button><button class="btn small" data-action="draft-discard">Discard</button></div></div>`);
    }
    const hasExample = st.example || state.items.some(i => i.example);
    // the welcome: the tour on the first visit and the example numbers share one banner, on Overview only
    if (hasExample) {
      const fresh = !prefs.tourOffered;
      out.push(html`<div class="banner ov-only" id="demoBanner"><p>${fresh ? raw('<b>New here? These are example numbers.</b> Take the short tour, change them to yours in Income & costs, or clear them and start fresh.') : raw('<b>These are example numbers.</b> Change them to yours in Income & costs, or clear them and start fresh.')}</p><div class="actions"><button class="btn small primary" data-action="tour" data-tour-id="data">${fresh ? 'Take the tour' : 'Take a tour'}</button><button class="btn small" data-action="tab" data-tab="plan">Income & costs</button><button class="btn small" data-action="clear-examples" id="clearExBtn">Clear examples</button>${fresh ? raw('<button class="btn small ghost" data-action="tour-later">No thanks</button>') : ''}</div></div>`);
    }
    // ask for a check-in when the plan start is over a week old, unless you checked in recently or said "later"
    const later = (() => { try { return localStorage.getItem(CHECKIN_LATER_KEY) || ''; } catch (e) { return ''; } })();
    if (prefs.checkinReminder && E.checkinDue(st, state.items.length > 0, todayIso(), Date.now(), later, hasExample)) {
      out.push(html`<div class="banner warn"><p><b>Time for a check-in.</b> Your plan starts on ${dFull(c.S, c.sd > 1 ? c.sd : 1)}. Enter what you have today, so the projection starts from real numbers again.</p><div class="actions"><button class="btn small primary" data-action="checkin">Check in</button><button class="btn small ghost" data-action="checkin-later">Remind me in a week</button></div></div>`);
    }
    // a weak password: a strong red warning on every page, until it is changed
    if (VAULT.on && VAULT.weak) out.unshift(html`<div class="banner danger" id="weakBanner" role="alert">${ICON.crit}<p><b>Your password is weak.</b> Your plan is encrypted, but someone who gets a copy of your file or a backup could guess the password and read everything. Choose a stronger one.</p><div class="actions"><button class="btn small danger" data-action="go-password">Change the password</button></div></div>`);
    // the lock of 0.8 to 0.11 only hid the page: offer real encryption
    if (!VAULT.on && lockConf()) out.push(html`<div class="banner warn" id="encryptBanner"><p><b>Your plan isn’t encrypted.</b> Your password hides the page, but anyone with the file can read your numbers. Encrypt it with a password.</p><div class="actions"><button class="btn small primary" data-action="go-encrypt">Encrypt my plan</button></div></div>`);
    // the first visit: offer the tour, once
    if (!prefs.tourOffered && !hasExample) out.unshift(raw('<div class="banner tour-banner ov-only" id="tourBanner"><p><b>New here?</b> A short tour in three parts shows where to start and what everything does.</p><div class="ag-actions"><button class="btn small primary" data-action="tour" data-tour-id="data">Take the tour</button><button class="btn small ghost" data-action="tour-later">No thanks</button></div></div>'));
    out.push(...updateBanners());   // a new version, and the question whether to look for one (updates.js)
    $('#banners').innerHTML = join(out);
    dismissable($('#banners'));
  }
  /* ---------- view bar ---------- */
  function renderViewBar(c) {
    const mi = c.S + state.sel, dim = daysIn(mi);
    const last = c.S + c.H - 1;
    const pick = $('#vbPick');
    pick.dataset.min = isoOf(Math.floor(c.S / 12), c.S % 12, 1);
    pick.dataset.max = isoOf(Math.floor(last / 12), last % 12, daysIn(last));
    setPick(pick, isoOf(Math.floor(mi / 12), mi % 12, state.selDay ? Math.min(state.selDay, dim) : 0));
    pick.querySelector('.pv').textContent = state.selDay ? dFull(mi, Math.min(state.selDay, dim)) : mLong(mi);
    const prev = $('#vbPrev'), next = $('#vbNext');
    prev.disabled = state.sel <= 0;
    next.disabled = state.sel >= c.H - 1;
    prev.textContent = state.sel > 0 ? '\u2039 ' + mShort(mi - 1) : '\u2039';
    next.textContent = state.sel < c.H - 1 ? mShort(mi + 1) + ' \u203a' : '\u203a';
    $('#vbToday').hidden = !(NOW_I >= c.S && NOW_I < c.S + c.H);
    renderBookmarks();
  }
  /* ---------- snapshot of the selected month or date ---------- */
  // with several accounts (0.33): each one's balance, a current account below zero in red
  function acctList(c, i, at) {
    if (!c.multiAcct) return '';
    return html`<span class="kpi-sub acct-list">${join(c.accts.map(a => { const v = at ? at[a.id] : c.acctBal[a.id][i]; return html`<span class="acct-item">${uname(a.name)} <b class="${a.type === 'current' && v < -0.5 ? 'neg' : ''}"${raw(xa({ what: 'acct', id: a.id, i, day: state.selDay || undefined }))}>${money(v)}</b></span>`; }), ' · ')}</span>`;
  }
  export function sumOf(arr, from, to) { let s = 0; for (let i = from; i < to; i++) s += arr[i]; return s; }
  // a month that ended and that the month in review covers (review.js)
  const canLookBack = mi => { if (mi >= NOW_I) return false; const rr = reviewRangeNow(); return !!rr && mi >= rr.first; };
  function renderSnapshot(c) {
    const i = state.sel, mi = c.S + i, dim = daysIn(mi);
    const d = state.selDay ? Math.min(state.selDay, dim) : 0;
    const run = runningFor(c, i);
    const evs = run.rows;
    const at = d ? balanceAt(run, d) : { cur: c.current[i], sav: c.savings[i], pot: c.potTotal[i], total: c.total[i] };
    const openT = run.startCur + run.startSav + run.startPot;
    const delta = at.total - openT;
    const span = c.catSpan;
    const regAvg = (sumOf(c.T.costs, 0, span) + sumOf(c.T.budget, 0, span) + sumOf(c.T.loans, 0, span) + sumOf(c.T.debts, 0, span)) / span;
    const cushion = regAvg > 0 ? at.total / regAvg : null;
    const avgLeft = sumOf(c.leftover, 0, span) / span;
    const dl = d ? dLabel(mi, d) : '';
    // how far it is from today, next to the label: "10 months from now", "3 weeks ago", "Today" (asked 2026-11-10)
    const when = fromNow(todayIso(), d ? isoOf(Math.floor(mi / 12), mi % 12, d) : isoOf(Math.floor(mi / 12), mi % 12));

    let status = '';
    if (at.total < 0) status = chip('crit', 'Below zero');
    else if (c.buffer > 0 && at.total < c.buffer) status = chip('warn', `${money(c.buffer - at.total)} short of your buffer`);
    else if (c.buffer > 0) status = chip('good', `${money(at.total - c.buffer)} above your buffer`);

    const inSoFar = evs.filter(e => e.group === 'income' || e.group === 'extra').reduce((a, e) => a + e.amt * portion(e, d, run), 0);
    const outEvs = evs.filter(e => ['costs', 'loans', 'debts', 'spend'].includes(e.group));
    const outSoFar = outEvs.reduce((a, e) => a + e.amt * portion(e, d, run), 0);
    const biggest = outEvs.slice().sort((a, b) => b.amt - a.amt)[0];
    const impOut = outEvs.filter(e => e.item.important).reduce((a, e) => a + e.amt, 0);
    const prevDebt = i === 0 ? c.debtNow : c.debt[i - 1];
    const paidDebt = prevDebt - c.debt[i];
    // loans you left out of debt totals (a mortgage, say) still show, so €0 next to a big loan doesn't look wrong
    // (review, 2026-11-03)
    const notCounted = (c.debtExcluded || []).map(it => { const s = c.info[it.id] || {}, b = s.bal ? s.bal[i] : 0; return b > 0.5 ? html`${uname(it.name)} ${compact(b)}` : ''; }).filter(Boolean);
    const diff = c.leftover[i] - avgLeft;
    let vsAvg = '';
    if (c.H > 1 && Math.abs(diff) >= 1) vsAvg = chip(diff > 0 ? 'good' : 'warn', `${money(Math.abs(diff))} ${diff > 0 ? 'above' : 'below'} your average`);

    $('#snapHead').innerHTML = html`<h2 id="snapTitle">${d ? dFull(mi, d) : mLong(mi)}</h2><p class="sub">Month ${i + 1} of ${c.H} in your plan${i === 0 && c.sd > 1 ? `, counted from ${dLabel(mi, c.sd)}` : ''}${d ? `. Balances are as of ${dl}; money in and out cover the whole month. Items without a day are spread evenly across the month.` : '.'}</p>${canLookBack(mi) ? html`<button type="button" class="btn small ghost snap-review" data-action="review-open" data-m="${mi}">Review this month</button>` : ''}`;
    $('#snap').innerHTML = html`
      <div class="kpi lead has-day-nav">
        <button type="button" class="day-nav prev" data-action="day-step" data-d="-1" aria-label="${MTI18n.t('The day before')}" title="${MTI18n.t('The day before')}"${c.S + i === c.S && (d || dim) <= (c.sd || 1) ? raw(' disabled') : ''}>${DAY_PREV}</button>
        <button type="button" class="day-nav next" data-action="day-step" data-d="1" aria-label="${MTI18n.t('The day after')}" title="${MTI18n.t('The day after')}"${i === c.H - 1 && (d || dim) >= dim ? raw(' disabled') : ''}>${DAY_NEXT}</button>
        <span class="kpi-label">${d ? `Balance on ${dFull(mi, d)}` : `Balance at the end of ${mLong(mi)}`}${when ? html`<span class="when-rel ${when.dir > 0 ? 'ahead' : when.dir < 0 ? 'past' : 'now'}">${when.text}</span>` : ''}${helpBtn(d ? 'daily' : 'total')}</span>
        <span class="kpi-value ${at.total < 0 ? 'neg' : ''}"${raw(xa({ what: 'total', i, day: d || undefined }))}>${money(at.total)}</span>
        <span class="delta ${delta >= 0 ? 'up' : 'down'}">${delta >= 0 ? '↑' : '↓'} ${money(Math.abs(delta))} since the start of the month</span>
        <span class="kpi-sub">Current account <b${raw(xa({ what: 'cur', i, day: d || undefined }))}>${money(at.cur)}</b> · ${Math.abs(at.sav) < 0.5 ? 'No savings' : html`Savings <b${raw(xa({ what: 'sav', i, day: d || undefined }))}>${money(at.sav)}</b>`}${c.pots.length ? html` · Budget pots <b${raw(xa({ what: 'pots', i, day: d || undefined }))}>${money(at.pot)}</b>` : ''}</span>
        ${acctList(c, i, d ? at.accts : null)}
        ${status}
        ${cushion != null ? html`<span class="kpi-sub">About <b>${cushionText(cushion)}</b> of regular costs</span>` : ''}
        ${nextDaysBlock(c, i, d)}
      </div>
      <div class="kpi inout">
        <span class="kpi-label">Money in and out</span>
        <div class="io-row"><span>In</span><b${raw(xa({ what: 'in', i }))}>${money(c.totalIn[i])}</b></div>
        <span class="kpi-sub">${c.T.extra[i] > 0 ? `Income ${money(c.T.income[i])}, one-time ${money(c.T.extra[i])}` : 'Regular income'}${d ? html` \u00b7 <b>${money(inSoFar)}</b> in by ${dl}` : ''}</span>
        <div class="io-row"><span>Out</span><b${raw(xa({ what: 'out', i }))}>\u2212${money(c.totalOut[i])}</b></div>
        <span class="kpi-sub">${biggest ? `Largest: ${biggest.name} ${money(biggest.amt)}` : 'Nothing going out'}${d ? html` \u00b7 <b>${money(outSoFar)}</b> paid by ${dl}` : ''}${impOut > 0 ? html` \u00b7 <span class="is-imp"><b>${money(impOut)}</b> important</span>` : ''}</span>
        <div class="io-row io-total"><span>In minus out${helpBtn('remaining')}</span><b class="${c.totalIn[i] - c.totalOut[i] < -0.5 ? 'neg' : 'pos'}"${raw(xa({ what: 'net', i }))}>${signed(c.totalIn[i] - c.totalOut[i])}</b></div>
      </div>
      <div class="kpi"><span class="kpi-label">Set aside${helpBtn('setaside')}</span><span class="kpi-value"${raw(xa({ what: 'aside', i }))}>${money(c.setAside[i])}</span><span class="kpi-sub">Savings ${d ? 'on ' + dl : 'at month end'}: <b>${money(at.sav)}</b>${c.T.budget[i] > 0 ? html`<br><b>${money(c.T.budget[i])}</b> into budget pots` : ''}</span></div>
      <div class="kpi"><span class="kpi-label">Left over this month${helpBtn('leftover')}</span><span class="kpi-value ${c.leftover[i] < -0.5 ? 'neg' : ''}"${raw(xa({ what: 'left', i }))}>${signed(c.leftover[i])}</span><span class="kpi-sub">Current account at month end: <b class="${c.current[i] < 0 ? 'neg' : ''}">${money(c.current[i])}</b></span>${vsAvg}</div>
      <div class="kpi"><span class="kpi-label">Debt remaining${helpBtn('debt')}</span><span class="kpi-value"${raw(xa({ what: 'debt', i }))}>${money(c.debt[i])}</span><span class="kpi-sub">${paidDebt > 0.5 ? html`Paid off this month: <b>${money(paidDebt)}</b>` : c.debt[i] > 0.5 ? 'No payments toward debt this month' : 'No debt'}</span>${notCounted.length ? html`<span class="kpi-sub">Not counted: ${join(notCounted, ', ')}</span>` : ''}${c.debt[i] > 0.5 || notCounted.length ? html`<button type="button" class="btn small kpi-btn" data-action="debt-chart">To the chart</button>` : ''}</div>`;
  }

  /* ---------- whole-plan numbers ---------- */
  function renderKpis(st, c) {
    const span = c.catSpan;
    const avg = a => sumOf(a, 0, span) / span;
    const avgIn = avg(c.totalIn), avgOut = avg(c.totalOut);
    const regular = (sumOf(c.T.costs, 0, span) + sumOf(c.T.budget, 0, span) + sumOf(c.T.loans, 0, span) + sumOf(c.T.debts, 0, span)) / span;
    const avgSaved = avg(c.setAside), avgLeft = avg(c.leftover);
    const end = c.total[c.H - 1], delta = end - c.openTotal;
    // the lowest point, day by day: a dip before payday counts too (month-end balances miss it)
    if (!c.days) c.days = E.dailyTotals(c);
    const low = E.lowestDay(c.days, 10, 10);
    const loV = low ? low.low.v : c.total[c.lo];
    let loChip = '';
    if (loV < 0) loChip = chip('crit', 'Below zero');
    else if (c.buffer > 0 && loV < c.buffer) loChip = chip('warn', 'Below your safety buffer');
    else if (c.buffer > 0) loChip = chip('good', 'Always above buffer');
    const runway = regular > 0 ? c.openTotal / regular : null;
    let runChip = '';
    if (runway != null) runChip = runway >= 3 ? chip('good', '3+ months') : runway >= 1 ? chip('warn', 'Under 3 months') : chip('crit', 'Under 1 month');
    const debtSub = [];
    if (c.debtNow > 0.5) {
      debtSub.push(c.debtFree != null ? html`Debt-free by <b>${mMid(c.debtFree)}</b>` : `${c.debtOpen} ${c.debtOpen === 1 ? 'item has' : 'items have'} no payoff date`);
      if (c.interestToGo > 0.5) debtSub.push(html`<br><b>${money(c.interestToGo)}</b> interest still to pay`);
    } else debtSub.push('No loans or debts');
    if (c.debtExcluded.length) debtSub.push(html`<br>Not counted: ${c.debtExcluded.map(it => it.name).join(', ')}`);
    const span12 = span === 12 ? 'next 12 months' : `next ${span} months`;
    const saveRate = avgIn > 0 ? (avgIn - avgOut) / avgIn : NaN;

    $('#planHead').innerHTML = html`<h2 id="planTitle">Whole plan</h2><p class="sub">${c.sd > 1 ? dFull(c.S, c.sd) : mMid(c.S)} to ${mMid(c.S + c.H - 1)}, ${c.H} months</p>`;
    $('#kpis').innerHTML = html`
      <div class="kpi hero">
        <div style="display:grid;gap:8px">
          <span class="kpi-label">Total balance at the end of ${mLong(c.S + c.H - 1)}</span>
          <span class="kpi-value ${end < 0 ? 'neg' : ''}">${money(end)}</span>
          <span class="delta ${delta >= 0 ? 'up' : 'down'}">${delta >= 0 ? '↑' : '↓'} ${money(Math.abs(delta))} ${delta >= 0 ? 'more' : 'less'} than at the start (${money(c.openTotal)})</span>
        </div>
        <div class="hero-foot">
          <div class="hero-split">
            <span><i class="ln" style="background:var(--s2)"></i>Current account ${money(c.current[c.H - 1])}</span>
            <span><i class="ln" style="background:var(--s3)"></i>${Math.abs(c.savings[c.H - 1]) < 0.5 ? 'No savings' : `Savings ${money(c.savings[c.H - 1])}`}</span>
            ${c.pots.length ? html`<span><i class="ln" style="background:var(--s4)"></i>Budget pots ${money(c.potTotal[c.H - 1])}</span>` : ''}
          </div>
        </div>
      </div>
      <div class="kpi"><span class="kpi-label">Income per month</span><span class="kpi-value">${money(avgIn)}</span><span class="kpi-sub">Average, ${span12}, including one-time income</span></div>
      <div class="kpi"><span class="kpi-label">Spending per month</span><span class="kpi-value">${money(avgOut)}</span><span class="kpi-sub"><b>${pct(avgIn > 0 ? avgOut / avgIn : NaN)}</b> of income, including loans and one-time spending</span></div>
      <div class="kpi"><span class="kpi-label">Saving per month</span><span class="kpi-value ${avgIn - avgOut < 0 ? 'neg' : ''}">${money(avgIn - avgOut)}</span><span class="kpi-sub"><b>${money(avgSaved)}</b> set aside, <b>${splain(avgLeft)}</b> left in your account · ${pct(saveRate)} of income</span></div>
      ${low ? lowCard(c, low, loChip) : html`<div class="kpi"><span class="kpi-label">Lowest point</span><span class="kpi-value ${loV < 0 ? 'neg' : ''}">${money(loV)}</span>${loChip}</div>`}
      <div class="kpi"><span class="kpi-label">Safety cushion at the start${helpBtn('cushion')}</span><span class="kpi-value">${runway == null ? '—' : cushionText(runway)}</span><span class="kpi-sub">Your money ÷ regular monthly costs</span>${runChip}</div>
      <div class="kpi"><span class="kpi-label">Debt at the start</span><span class="kpi-value">${money(c.debtNow)}</span><span class="kpi-sub">${debtSub}</span></div>`;
  }

  /* ---------- month detail ---------- */
  // off until you switch it on (0.25.1: a new name, so it starts off again for everyone); only in the By day view
  const MC_HEAT_KEY = 'money-timeline-mc-heatmap';
  const mcHeat = () => { try { return localStorage.getItem(MC_HEAT_KEY) === '1'; } catch (e) { return false; } };
  onAction('mc-heat', () => {
    try { localStorage.setItem(MC_HEAT_KEY, mcHeat() ? '0' : '1'); } catch (e) { /* storage blocked: it stays off */ }
    renderMonthCard(state.c);
  });
  // money rhythm: "You earn the most around the 24th of the month and spend the most around the 1st" (engine.js)
  function rhythmLine(c, i) {
    const r = E.moneyRhythm(c, i, 12);
    if (r.inDay == null && r.outDay == null) return '';
    const inn = r.inDay != null ? html`You earn the most around the <b>${ordinal(r.inDay)}</b> of the month` : '';
    const out = r.outDay != null ? html`${inn ? ' and spend' : 'You spend'} the most around the <b>${ordinal(r.outDay)}</b>` : '';
    return html`<p class="mc-rhythm"><span class="mc-rhythm-t">${MTI18n.t('Money rhythm')}</span><span>${inn}${out}.</span></p>`;
  }
  export function renderMonthCard(c) {
    const i = state.sel, mi = c.S + i;
    const run = runningFor(c, i);
    const evs = run.rows;
    // heatmap (the small button in the card): a soft tint by amount, red for money out, green for money in (4 or more)
    const byDay = state.mcView === 'day', heatOn = byDay && mcHeat();
    const heatMap = new Map();
    if (heatOn) {
      const isIn = e => e.group === 'income' || e.group === 'extra';
      const lv = rowHeat(evs.map(e => ({ amount: e.full, dir: isIn(e) ? 'in' : 'out' })));
      evs.forEach((e, k) => { if (lv[k] > 0) heatMap.set(e, { dir: isIn(e) ? 'in' : 'out', pct: 3 + lv[k] * 19 }); });
    }
    const heatAttr = e => { const h = heatMap.get(e); return h ? raw(` data-heat="${h.dir}" style="--heat:${h.pct.toFixed(1)}%"`) : ''; };
    const pick = gs => evs.filter(e => gs.includes(e.group)).sort((a, b) => b.amt - a.amt);
    // rows show the whole amount of the month; in a first month that starts mid-month a note says what is still to come
    const sum = es => es.reduce((a, e) => a + e.full, 0);
    const cut = e => e.full - e.amt > 0.005;
    // only everyday costs that are spread over the month get a per-day amount; other items without a day say when they count
    const perDay = e => exact(e.amt / (run.dim - run.d0)) + ' a day';
    const signedAmt = v => (v < 0 ? '\u2212' : '+') + money(Math.abs(v)).replace('\u2212', '');
    // Day by day: items without a date that count on the same day form one group, with a "No date" label on top
    // and a line on the left, so they stand apart from the payments that have a real date
    const dayRow = e => html`<div class="dl-row"${heatAttr(e)}${editAttr(e.item)}><span class="d">${dLabel(mi, e.day)}</span><span class="n">${nm(e)}</span><span class="a${e.cur > 0 ? ' pos' : ''}"${raw(xa({ what: 'item', i, id: e.item.id, group: e.group }))}>${signedAmt(e.cur)}</span><span class="b ${e.curAfter < 0 ? 'neg' : ''}"${raw(xa({ what: 'cur', i, day: e.day }))}>${money(e.curAfter)}</span></div>`;
    // the current month: a line between the days before today and today onward
    const isNow = mi === NOW_I;
    const todayLine = html`<div class="dl-today" role="separator"><span>Today, ${dLabel(mi, NOW_DAY)}</span></div>`;
    const dayRows = list => {
      // a date with more than one item: the date once on the left, a vertical line, and its items to the right
      const dayHtml = [];
      let k = 0, lineDone = !isNow;
      while (k < list.length) {
        if (!lineDone && list[k].day >= NOW_DAY) { dayHtml.push(todayLine); lineDone = true; }
        const grp = [list[k++]];
        while (k < list.length && list[k].day === grp[0].day && !!list[k].nodate === !!grp[0].nodate) grp.push(list[k++]);
        if (grp.length === 1 && !grp[0].nodate) { dayHtml.push(dayRow(grp[0])); continue; }
        dayHtml.push(html`<div class="dl-day${grp[0].nodate ? ' nodate' : ''}"><div class="dl-day-date">${grp[0].nodate ? raw('<span class="tag nodate">No date</span>') : dLabel(mi, grp[0].day)}</div><div class="dl-day-items">${grp.map(dayRow)}</div></div>`);
      }
      if (!lineDone) dayHtml.push(todayLine);
      return dayHtml;
    };
    // items without a date get a small "No date" label instead of a day
    const lbl = e => [e.note, e.nodate ? '' : e.day ? dLabel(mi, e.day) : perDay(e), cut(e) ? `${money(e.amt)} still to come from ${dLabel(mi, c.sd)}` : ''].filter(Boolean).join(' \u00b7 ');
    const nm = e => html`${e.item.important ? impBadge() : ''}<span class="${e.item.important ? 'is-imp' : ''}">${uname(e.name)}</span>`;
    // every amount with + or −: money coming in is green, money going out isn't colored
    const inGroup = e => e.group === 'income' || e.group === 'extra';
    const pm = e => inGroup(e) ? html`<span class="pos">+${money(e.full)}</span>` : `−${money(e.full)}`;
    const pastRow = e => isNow && !e.nodate && e.day > 0 && e.day < NOW_DAY;
    const rowHtml = e => html`<div class="mc-row${e.item.important ? ' imp-row' : ''}${pastRow(e) ? ' mc-past' : ''}"${pastRow(e) ? raw(' title="Already past"') : ''}${heatAttr(e)}${editAttr(e.item)}><span class="nm">${nm(e)}${e.nodate ? raw('<span class="tag nodate">No date</span>') : ''}${lbl(e) ? html`<small>${lbl(e)}</small>` : ''}</span><span class="amt"${raw(xa({ what: 'item', i, id: e.item.id, group: e.group }))}>${pm(e)}</span></div>`;
    const group = (title, es) => es.length ? html`<div class="mc-group"><h3>${title}</h3>${es.map(rowHtml)}</div>` : '';
    const ins = pick(['income', 'extra']), costs = pick(['costs']), loans = pick(['loans', 'debts']), spend = pick(['spend']), saved = pick(['saved', 'budget']), moves = pick(['move']);
    const costsHtml = costs.length ? html`<div class="mc-group"><h3>Regular costs</h3><details><summary><span class="nm">${costs.length} ${costs.length === 1 ? 'item' : 'items'}</span><span class="amt">−${money(sum(costs))}</span></summary>${costs.map(rowHtml)}</details></div>` : '';
    const tot = c.total[i], cur = c.current[i];
    // each account under its total when there is more than one of the kind (0.33)
    const mcAccts = type => { const of = (c.accts || []).filter(a => a.type === type); return of.length > 1 ? of.map(a => { const v = c.acctBal[a.id][i]; return html`<div class="mc-bal sub"><span>${uname(a.name)}</span><b class="${type === 'current' && v < -0.5 ? 'neg' : ''}"${raw(xa({ what: 'acct', id: a.id, i }))}>${money(v)}</b></div>`; }) : ''; };
    let status = '';
    if (tot < 0) status = chip('crit', 'Total below zero');
    else if (c.buffer > 0 && tot < c.buffer) status = chip('warn', `Below your ${money(c.buffer)} buffer`);
    else if (cur < 0) status = chip('warn', 'Current account below zero, move money from savings');
    else if (c.multiAcct && c.accts.some(a => a.type === 'current' && c.acctBal[a.id][i] < -0.5)) status = chip('warn', `${c.accts.filter(a => a.type === 'current' && c.acctBal[a.id][i] < -0.5).map(a => a.name).join(', ')} below zero`);
    else if (c.buffer > 0) status = chip('good', 'Above your safety buffer');

    const first = isoOf(Math.floor(mi / 12), mi % 12, 1), lastD = isoOf(Math.floor(mi / 12), mi % 12, daysIn(mi));
    const evOcc = occurrences(state.items, first, lastD);
    const agendaHtml = evOcc.length ? html`<div class="mc-group"><h3>Agenda</h3>${evOcc.map(o => { const t = EV_TYPES[o.item.type] || EV_TYPES.other; return html`<div class="mc-row"${editAttr(o.item)}><span class="nm"><i class="dot" style="background:${t.color}"></i>${uname(o.item.name)}${o.item.tentative ? raw('<small>possible</small>') : ''}</span><span class="amt">${rangeText(o.start, o.end)}</span></div>`; })}</div>` : '';

    let days = '';
    if (run.rows.length) {
      let low = { v: run.startCur, label: 'the start of the month' };
      run.dated.forEach(e => { if (e.curAfter < low.v) low = { v: e.curAfter, label: dLabel(mi, e.day) }; });
      if (c.current[i] < low.v) low = { v: c.current[i], label: 'the end of the month' };
      const undRows = run.und.filter(e => e.cur !== 0);
      days = html`<div class="mc-days"><p class="mc-days-head">Your current account, day by day</p>
        <div class="lowest"><span>Lowest: <b class="${low.v < 0 ? 'neg' : ''}">${money(low.v)}</b> on ${low.label}</span>${low.v < 0 ? chip('crit', 'Below zero') : ''}</div>
        <div class="dl-row start"><span class="d"></span><span class="n">Start of month</span><span class="a"></span><span class="b">${money(run.startCur)}</span></div>
        ${dayRows(run.dated.filter(e => e.cur !== 0))}
        ${undRows.length ? html`<div class="dl-row"><span class="d">Every day</span><span class="n">${undRows.length} everyday ${undRows.length === 1 ? 'cost' : 'costs'} spread over the month, ${signedAmt(run.undCur / (run.dim - run.d0))} a day</span><span class="a">${signedAmt(run.undCur)}</span><span class="b ${c.current[i] < 0 ? 'neg' : ''}">${money(c.current[i])}</span></div>` : ''}
        <p class="dl-note">Everyday costs like groceries are spread evenly over the ${run.dim - run.d0} days ${run.d0 ? 'left in' : 'of'} this month, so every balance above already includes the days before it. Other items without a date count ${c.late ? 'on the last day' : 'on the 1st (money out) or the last day (money in)'}. Items that only touch savings are left out. ${helpBtn('daily')}</p>
      </div>`;
    }

    $('#monthCard').innerHTML = html`
      <div class="mc-head">
        <button class="nav-btn" data-action="month-prev" ${i <= 0 ? 'disabled' : ''}>\u2039 ${i > 0 ? mShort(mi - 1) : ''}</button>
        <div class="mc-title"><span class="eyebrow">Month details</span><h2>${mLong(mi)}</h2></div>
        <button class="nav-btn" data-action="month-next" ${i >= c.H - 1 ? 'disabled' : ''}>${i < c.H - 1 ? mShort(mi + 1) : ''} \u203a</button>
      </div>
      <dl class="mc-sum">
        <div><dt>Money in</dt><dd class="pos"${raw(xa({ what: 'in', i }))}>+${money(c.totalIn[i])}</dd></div>
        <div><dt>Money out</dt><dd${raw(xa({ what: 'out', i }))}>−${money(c.totalOut[i])}</dd></div>
        <div><dt>Set aside</dt><dd${raw(xa({ what: 'aside', i }))}>−${money(c.setAside[i])}</dd></div>
        <div><dt>Left over this month</dt><dd class="${c.leftover[i] < -0.5 ? 'neg' : ''}"${raw(xa({ what: 'left', i }))}>${signed(c.leftover[i])}</dd></div>
      </dl>
      ${rhythmLine(c, i)}
      <!-- one section, two views: what kind of money it is, or what happens day by day -->
      <div class="mc-tools"><div class="mc-view seg" role="radiogroup" aria-label="Show the month by type or by day">${[['type', 'By type'], ['day', 'By day']].map(([k, t]) => html`<label><input type="radio" name="mcView" value="${k}"${(state.mcView || 'type') === k ? ' checked' : ''}><span>${t}</span></label>`)}</div>${byDay ? html`<button type="button" class="mc-heat-btn" data-action="mc-heat" aria-pressed="${heatOn}" title="Heatmap: colour the rows by amount" aria-label="Heatmap: colour the rows by amount"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5" fill="currentColor" fill-opacity=".35"/></svg></button>` : ''}</div>
      ${state.mcView === 'day' ? (days || raw('<p class="muted" style="margin:0">Nothing scheduled this month.</p>')) : html`<div class="mc-lists">
        ${group('Money in', ins)}
        ${costsHtml}
        ${group('Loans & debts', loans)}
        ${group('One-time spending', spend)}
        ${group('Set aside', saved)}
        ${moves.length ? html`<div class="mc-group"><h3>Between your accounts</h3>${moves.map(e => html`<div class="mc-row"${editAttr(e.item)}><span class="nm">${nm(e)}<small translate="no">${acctName(e.from)} → ${acctName(e.to)}</small></span><span class="amt"${raw(xa({ what: 'item', i, id: e.item.id, group: e.group }))}>${money(e.full)}</span></div>`)}</div>` : ''}
        ${agendaHtml}
        ${evs.length || evOcc.length ? '' : raw('<p class="muted" style="margin:0">Nothing scheduled this month.</p>')}
      </div>`}
      <div class="mc-foot">
        ${i === 0 && c.sd > 1 ? html`<p class="dl-note" style="margin:0">This month counts from ${dLabel(mi, c.sd)}, when your starting balances were taken. Each item shows its whole amount; the totals and balances count only what is still to come.</p>` : ''}
        <div class="mc-bal"><span>Current account, end of month</span><b class="${cur < 0 ? 'neg' : ''}"${raw(xa({ what: 'cur', i }))}>${money(cur)}</b></div>
        ${mcAccts('current')}
        <div class="mc-bal"><span>Savings, end of month</span><b${raw(xa({ what: 'sav', i }))}>${money(c.savings[i])}</b></div>
        ${mcAccts('savings')}
        ${c.pots.map(pt => html`<div class="mc-bal"><span>${pt.name} (budget pot)</span><b class="${c.potBal[pt.id][i] < -0.5 ? 'neg' : ''}"${raw(xa({ what: 'pot', id: pt.id, i }))}>${money(c.potBal[pt.id][i])}</b></div>`)}
        <div class="mc-bal total"><span>Total</span><b class="${tot < 0 ? 'neg' : ''}"${raw(xa({ what: 'total', i }))}>${money(tot)}</b></div>
        ${status}
      </div>`;
  }
  /* ---------- events ---------- */
  function eventView(e) {
    const it = e.item || {};
    const n = it.important ? html`${impBadge()}<span class="is-imp">${uname(it.name)}</span>` : uname(it.name);
    switch (e.type) {
      case 'in': return { title: n, kind: it.account === 'savings' ? 'One-time income, into savings' : 'One-time income', color: 'var(--s2)', amt: '+' + money(e.amount) };
      case 'out': return { title: n, kind: (it.category ? it.category + ', ' : '') + (it.account === 'savings' ? 'paid from savings' : 'one-time spending'), color: 'var(--s5)', amt: '−' + money(e.amount) };
      case 'start':
        if (it.kind === 'income') return { title: html`${n} starts`, kind: 'Income, ' + (EVERY[it.every] || 'Monthly').toLowerCase(), color: 'var(--s1)', amt: '+' + money(e.amount) };
        if (it.kind === 'saving') return { title: html`${n} starts`, kind: 'Savings transfer', color: 'var(--s6)', amt: money(e.amount) };
        if (it.kind === 'loan') return { title: html`${n}: first payment`, kind: 'Loan', color: 'var(--s4)', amt: '−' + money(e.amount) + '/mo' };
        return { title: html`${n} starts`, kind: (it.category ? it.category + ', ' : '') + (EVERY[it.every] || 'Monthly').toLowerCase(), color: 'var(--s3)', amt: '−' + money(e.amount) };
      case 'end':
        if (it.kind === 'income') return { title: html`${n}: last month`, kind: 'Income stops after this', color: 'var(--s1)', amt: '' };
        if (it.kind === 'saving') return { title: html`${n}: last transfer`, kind: 'Savings transfer stops', color: 'var(--s6)', amt: '' };
        return { title: html`${n}: last payment`, kind: `Frees about ${money(e.amount)} a month after this`, color: 'var(--s3)', amt: '' };
      case 'payoff': return { title: html`${n} paid off`, kind: `Last payment, frees ${money(e.amount)} a month`, color: 'var(--s4)', amt: '', chip: chip('good', 'Paid off') };
      case 'repay': return { title: n, kind: 'Debt, paid back in one go', color: 'var(--s4)', amt: '−' + money(e.amount) };
      case 'repay-start': return { title: n, kind: `Debt, first of ${e.parts} monthly payments`, color: 'var(--s4)', amt: '−' + money(e.amount) + '/mo' };
      case 'goal': return { title: html`${n} reached`, kind: 'Savings goal', color: 'var(--s6)', amt: money(e.amount), chip: chip('good', 'Goal reached') };
      case 'potneg': return { title: html`${n} runs out`, kind: 'Budget pot goes below zero: more is planned from it than you put in', amt: money(e.amount), chip: chip('warn', 'Pot empty') };
      case 'neg': return { title: 'Total balance goes below zero', kind: '', amt: money(e.amount), chip: chip('crit', 'Shortfall') };
      case 'below': return { title: 'Balance drops below your safety buffer', kind: '', amt: money(e.amount), chip: chip('warn', 'Below buffer') };
      case 'curneg': return { title: 'Current account goes below zero', kind: 'Move money over from savings before this month', amt: money(e.amount), chip: chip('warn', 'Top up') };
      case 'acctneg': return { title: html`${uname(e.acct.name)} goes below zero`, kind: 'Move money over to this account before this month', amt: money(e.amount), chip: chip('warn', 'Top up') };
    }
    return { title: n, kind: '', amt: '' };
  }
  export function renderEvents(c) {
    const evs = c.events.filter(e => e.mi >= c.S);
    const limit = state.showAllEvents ? evs.length : 10;
    // a timeline: a line down the left with a dot per event
    $('#events').innerHTML = evs.length ? join(evs.slice(0, limit).map(e => {
      const v = eventView(e);
      return html`<li class="ev${v.chip && /crit|warn/.test(v.chip) ? ' ev-alert' : ''}${e.type === 'neg' ? ' ev-short' : ''}" style="--dot:${v.color || 'var(--accent)'}"${e.item ? editAttr(e.item) : ''}><span class="ev-month">${dShort(e.mi, e.day)}</span><span class="ev-main"><span class="ev-title">${v.title}</span><span class="ev-kind">${v.color ? html`<i class="dot" style="background:${v.color}"></i>` : ''}${v.kind}${v.chip || ''}</span></span><span class="ev-amt${String(v.amt).startsWith('+') ? ' pos' : ''}">${v.amt}</span></li>`;
    })) : raw('<li class="ev"><span></span><span class="muted">Nothing special in this period. Add one-time items or end dates to see them here.</span><span></span></li>');
    $('#eventsMore').innerHTML = evs.length > 10 ? html`<button class="btn small ghost" data-action="events-all">${state.showAllEvents ? 'Show fewer' : `Show all ${evs.length}`}</button>` : '';
  }

  /* ---------- year by year ---------- */
  function renderYears(c) {
    const card = $('#yearsCard');
    card.hidden = c.years.length < 2;
    if (card.hidden) return;
    const selYear = Math.floor((c.S + state.sel) / 12);
    const range = Y => Y.months === 12 ? '' : html`<span class="note">${SHORT_M.format(dateOf(Y.firstMi))}–${SHORT_M.format(dateOf(Y.lastMi))}</span>`;
    const head = html`<thead><tr><th>Year</th><th class="num">Income</th><th class="num">Spending</th><th class="num">Set aside</th><th class="num">Left over</th><th class="num">End balance</th><th class="num">Debt left</th></tr></thead>`;
    // each number carries its column's name: on a phone every year is a card of its own (review, 2026-11-03)
    const td = (label, cls, v) => html`<td class="num${cls ? ' ' + cls : ''}" data-tip="${label}">${v}</td>`;
    const body = c.years.map(Y => html`<tr><td class="nm ${Y.year === selYear ? 'cur' : ''}">${Y.year}${range(Y)}</td>${td('Income', '', money(Y.inn))}${td('Spending', '', money(Y.out))}${td('Set aside', '', money(Y.saved))}${td('Left over', Y.left < -0.5 ? 'neg' : '', signed(Y.left))}${td('End balance', Y.end < 0 ? 'neg' : '', money(Y.end))}${td('Debt left', '', money(Y.debt))}</tr>`);
    $('#yearsTable').innerHTML = html`${head}<tbody>${body}</tbody>`;
  }

  /* ---------- categories ---------- */
  function renderCats(c) {
    const span = c.catSpan;
    const list = Array.from(c.cats.entries()).map(([k, v]) => [k, v / span]).sort((a, b) => b[1] - a[1]);
    const avgIn = sumOf(c.totalIn, 0, span) / span;
    $('#catSub').textContent = `Average per month over the next ${span} months, one-time spending included. Savings transfers are left out.`;
    if (!list.length) { $('#cats').innerHTML = raw('<div class="chart-empty" style="grid-column:1/-1">No spending in your plan yet.</div>'); return; }
    const max = list[0][1];
    $('#cats').innerHTML = join(list.map(([k, v]) => html`<div class="cat" data-action="cat-detail" data-cat="${k}" title="Click for the details"><span class="nm"><button type="button" class="cat-link" data-action="cat-detail" data-cat="${k}">${k}</button></span><span class="bar-track" title="${k}: ${money(v)} a month"><span class="bar-fill" style="display:block;width:${Math.max(1, (v / max) * 100).toFixed(1)}%"></span></span><span class="amt">${money(v)}<small>${avgIn > 0 ? pct(v / avgIn) : ''}</small></span></div>`));
  }

