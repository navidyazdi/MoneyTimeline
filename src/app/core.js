  import { prefs } from './prefs.js';
  'use strict';
  // src/app.html on its own can't run: the build puts engine.js, vault.js, cloud.js and demo.js into it.
  // Say so, instead of "Loading your plan…" forever (bug found 2026-11-01)
  if (!window.MTHtml || !window.MTUi || !window.MTEngine || !window.MTQuery || !window.MTVault || !window.MTCloud || !window.MTDemo) {
    const c = document.getElementById('loadingCard');
    document.documentElement.classList.remove('locked');
    if (c) { c.className = 'card broken'; c.innerHTML = '<h2>This file can’t run on its own</h2><p class="sub">This is the source of Money Timeline: it needs <code>engine.js</code>, <code>vault.js</code>, <code>cloud.js</code> and <code>demo.js</code> next to it. To use the app, open your own page file (for example <code>money-timeline-local.html</code>), or build the single file with <code>node scripts/build.mjs</code> and open <code>dist/money-timeline.html</code>.</p>'; } // html-check-ignore: runs before html/raw exist
    return;
  }
  // The page as it was loaded, before anything changes it: used for "Download this page with your plan"
  // (without a server's or the online page's loading script: the copy saves into itself again; bug found 2026-10-21)
  export const PAGE_SNAPSHOT = (() => { try { return '<!doctype html>\n' + document.documentElement.outerHTML.replace(/^<html([^>]*?)\s+data-theme="[^"]*"/, '<html$1').replace(/^<html([^>]*?)\s+class="[^"]*"/, '<html$1').replace(/<script id="mt-host">[\s\S]*?<\/script>\s*/, ''); } catch (e) { return ''; } })(); // html-check-ignore

  // all calculations live in engine.js (window.MTEngine), shared with the tests
  export const E = window.MTEngine;
  // the query language behind dashboards (query.js, window.MTQuery)
  export const MQ = window.MTQuery;
  export const { MONTH_RE, DATE_RE, num, okMonth, mIdx, mKey, idxOr, daysIn, dayOf, pad2, isoOf, isLeap, utcDays, addDays,
    LOCALES, HORIZONS, EVERY, growthFactor, amountAt, yearAmountsOf, payMonthsOf, dayIn, recurAmounts, extraAt, LOAN_MODES,
    loanSchedule, debtSchedule, goalSchedule, occurrences, onceIsPast, isTask, occDone, attention, heatLevels, compute, effectOf, portion, balanceAt, DEFAULT_CATS } = E;

  /* ---------- basics ---------- */
  export let DATE_LOCALE = 'en-US';
  export const $ = (s, r) => (r || document).querySelector(s);
  export const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  // every data-action button: a part says what its action does (onAction), actions.js runs it on a click
  const ACTIONS = new Map();
  export function onAction(names, fn) { [].concat(names).forEach(n => { if (ACTIONS.has(n)) throw new Error(`data-action "${n}" is handled twice`); ACTIONS.set(n, fn); }); }
  export const actionFor = name => ACTIONS.get(name);
  // HTML that is safe by default (src/html.js): html`…` escapes what goes in; raw('…') only for the app's own markup.
  // scripts/html-check.mjs makes sure every piece of HTML in src/app is built this way.
  export const { html, raw, join, esc } = window.MTHtml;
  // the screen's logic that needs no browser (src/ui.js, unit-tested)
  export const { balanceLines, hasEachAccount, niceDomain, flowLayout, sankeyLayout, fitText, tourPlacement, tourScrollsToStart, possessive, activeSection, addMenuSplit, clockUnits, changedDigits, matchesSearch, filterSelectOptions, nextEnabledIndex, typeAheadIndex, zoomWindow, panWindow, windowAround, rowHeat, splitAmounts, isAmountText, howOften, fromNow } = window.MTUi;
  // a name you typed, as it is: the Dutch page doesn't translate it (found in a review, 2026-11-05: an item called
  // "Savings" showed as "Spaarrekening"); fb is the app's own word when there is no name
  export const uname = (s, fb) => s ? html`<span translate="no">${s}</span>` : html`${fb || ''}`;
  // today; moves on at midnight while the page stays open (found in a review, 2026-11-05: it stayed the day the page
  // was opened, so reminders, the agenda and the Today button were a day behind the next morning)
  export let NOW = new Date();
  export let NOW_I = NOW.getFullYear() * 12 + NOW.getMonth();
  export let NOW_DAY = NOW.getDate();
  export function refreshToday() {
    const d = new Date();
    if (d.getDate() === NOW.getDate() && d.getMonth() === NOW.getMonth() && d.getFullYear() === NOW.getFullYear()) return false;
    NOW = d; NOW_I = d.getFullYear() * 12 + d.getMonth(); NOW_DAY = d.getDate();
    return true;
  }
  // month names follow the language; the order is always day, month, year. Dutch short months lose their dot (3 nov ’26).
  const noDot = f => ({ format: d => f.format(d).replace(/\.(?=\s|$)/, '') });
  export let SHORT_M, LONG_M, MID_M;
  export function setDateLocale(loc) {
    DATE_LOCALE = loc;
    SHORT_M = noDot(new Intl.DateTimeFormat(loc, { month: 'short' }));
    LONG_M = new Intl.DateTimeFormat(loc, { month: 'long', year: 'numeric' });
    MID_M = noDot(new Intl.DateTimeFormat(loc, { month: 'short', year: 'numeric' }));
  }
  setDateLocale(DATE_LOCALE);
  export const dateOf = i => new Date(Math.floor(i / 12), i % 12, 15);
  export const yy = i => String(Math.floor(i / 12)).slice(-2);
  // the year after a short date: ’26; in a right-to-left language the full year (an apostrophe there lands on the wrong side)
  const yMark = mi => document.documentElement.dir === 'rtl' ? ' ' + Math.floor(mi / 12) : ' ’' + yy(mi);
  export const mShort = i => SHORT_M.format(dateOf(i)) + yMark(i);
  export const mLong = i => LONG_M.format(dateOf(i));
  export const mMid = i => MID_M.format(dateOf(i));
  export const ordinal = n => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
  // dates follow the format chosen in Settings: Oct 21 (month first), 21 Oct (day first) or 2026-10-21
  // one date order in this app: day, month, year (21 Oct 2026 or 21/10/2026), never month first
  export const dateFmt = () => { try { return prefs && prefs.dateFormat === 'num' ? 'num' : 'dmy'; } catch (e) { return 'dmy'; } };
  export const dLabel = (mi, day) => { const d = Math.min(day, daysIn(mi)); return dateFmt() === 'num' ? pad2(d) + '/' + pad2((mi % 12) + 1) : d + ' ' + SHORT_M.format(dateOf(mi)); };
  export const dFull = (mi, day) => !day ? mLong(mi) : dLabel(mi, day) + (dateFmt() === 'num' ? '/' : ' ') + Math.floor(mi / 12);
  export const dShort = (mi, day) => !day ? mShort(mi) : dateFmt() === 'num' ? dFull(mi, day) : dLabel(mi, day) + yMark(mi);
  // a day with the year only when it isn't this year: 23 Sep, or 23 Sep ’28 (23/09/28) (asked 2026-11-10: the day chart left the year out)
  export const dYear = (mi, day) => Math.floor(mi / 12) === Math.floor(NOW_I / 12) ? dLabel(mi, day) : dLabel(mi, day) + (dateFmt() === 'num' ? '/' + yy(mi) : yMark(mi));
  export const todayIso = () => isoOf(NOW.getFullYear(), NOW.getMonth(), NOW.getDate());
  export const fmtDate = iso => { const mi = mIdx(iso.slice(0, 7)); return dateFmt() === 'num' ? dFull(mi, +iso.slice(8, 10)) : dLabel(mi, +iso.slice(8, 10)) + yMark(mi); };
  export const fmtStamp = ms => { const d = new Date(ms); return fmtDate(isoOf(d.getFullYear(), d.getMonth(), d.getDate())) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()); };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  export const uid =() => 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

