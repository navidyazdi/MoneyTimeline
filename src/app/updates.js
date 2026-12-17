  import { $, $$, E, fmtStamp, html, onAction, raw } from './core.js';
  import { APP } from './info.js';
  import { settings, state } from './state.js';
  import { HOST } from './storage.js';
  import { renderBanners } from './overview.js';
  import { ask, toast } from './actions.js';
  import { markdownHtml } from './charts-mtql.js';
  import { applyPrefs, prefs, savePrefs } from './prefs.js';
  /* ---------- new versions: once a day, ask GitHub which version is the newest (only after you said yes) ---------- */
  // Only that question goes out: no plan data, no name, no cookies. The online page skips it: it is updated for you.
  const RELEASES_API = 'https://api.github.com/repos/navidyazdi/MoneyTimeline/releases/latest';
  const RELEASES_PAGE = 'https://github.com/navidyazdi/MoneyTimeline/releases/latest';
  const UPD_KEY = 'money-timeline-update';   // { checkedAt, latest: { version, page, download, notes, date }, error, skip, laterUntil }
  const UPD_EVERY = 20 * 3600e3;
  const updState = () => { try { return JSON.parse(localStorage.getItem(UPD_KEY) || '{}') || {}; } catch (e) { return {}; } };
  const updSave = s => { try { localStorage.setItem(UPD_KEY, JSON.stringify(s)); } catch (e) { /* storage unavailable */ } };
  const onlinePage = () => !!(HOST && (HOST.name === 'this page' || HOST.phone));   // the online page and the phone app are updated for you
  let updBusy = false;
  async function checkForUpdate(manual) {
    if (onlinePage() || updBusy) return;
    updBusy = true;
    const s = updState();
    try {
      const ctl = typeof AbortController === 'function' ? new AbortController() : null;
      const t = ctl && setTimeout(() => ctl.abort(), 10000);
      const r = await fetch(RELEASES_API, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctl ? ctl.signal : undefined });
      if (t) clearTimeout(t);
      if (r.status === 404) throw new Error('notpublic');
      if (!r.ok) throw new Error('http');
      const rel = E.releaseFrom(await r.json());
      if (!rel) throw new Error('bad');
      s.latest = rel; s.error = '';
    } catch (e) { s.error = e && e.message === 'notpublic' ? 'notpublic' : 'offline'; }
    s.checkedAt = Date.now();
    updSave(s);
    updBusy = false;
    renderUpdateCard();
    if (state.c) renderBanners(settings(), state.c);
    if (manual) toast(MTI18n.t(s.error === 'notpublic' ? 'GitHub doesn’t show the releases yet: the project isn’t public.' : s.error ? 'Couldn’t reach GitHub. Try again later.' : updateWaiting() ? 'There is a new version.' : 'You have the newest version.'));
  }
  // a check is due once a day, while you said yes
  export function maybeCheckUpdate() {
    if (onlinePage() || prefs.updateCheck !== true) return;
    const s = updState();
    if (!s.checkedAt || Date.now() - s.checkedAt > UPD_EVERY) checkForUpdate(false);
  }
  setInterval(maybeCheckUpdate, 3600e3);   // a tab left open checks too
  // the newer version to tell you about, if any (not one you skipped, not while you said "not now")
  function updateWaiting() {
    const s = updState(), l = s.latest;
    if (!l || !E.versionNewer(l.version, APP.version)) return null;
    if (s.skip === l.version || (s.laterUntil && Date.now() < s.laterUntil)) return null;
    return l;
  }
  // the banners: the question (once, on the overview), and a new version (on every page)
  export function updateBanners() {
    if (onlinePage()) return [];
    const out = [];
    if (prefs.updateCheck === undefined && prefs.tourOffered) out.push(html`<div class="banner ov-only" id="updAskBanner"><p><b>Hear about new versions?</b> Money Timeline can ask GitHub once a day which version is the newest. Only that question is sent: nothing about you or your plan.</p><div class="actions"><button class="btn small primary" data-action="upd-yes">Yes, check daily</button><button class="btn small ghost" data-action="upd-no">No</button></div></div>`);
    const l = prefs.updateCheck === true && updateWaiting();
    if (l) out.push(html`<div class="banner good" id="updBanner"><p><b>Money Timeline ${l.version} is out.</b> You have ${APP.version}.</p><div class="actions"><button class="btn small primary" data-action="upd-how">How to update</button><button class="btn small" data-action="upd-notes">What’s new</button><button class="btn small ghost" data-action="upd-later">Not now</button><button class="btn small ghost" data-action="upd-skip">Skip this version</button></div></div>`);
    return out;
  }
  // how to update: it depends on how you use the app
  function updateHowHtml(l) {
    const dl = l.download || l.page || RELEASES_PAGE;
    const link = html`<a href="${dl}" target="_blank" rel="noopener noreferrer">${'Download Money Timeline {}'.replace('{}', l.version)}</a>`;
    if (HOST && HOST.name === 'the server') return html`<p>${'You use the app on this computer (Docker). In the folder with the app:'}</p><pre class="db-q" translate="no">git pull\ndocker compose up -d --build app</pre><p>${'Your plan stays in its database. Reload this page when it is done.'}</p>`;
    return html`<ol class="upd-steps"><li>${link}.</li><li>${'Open the new file in your browser.'}</li><li>${'In Income & costs, under Backup, choose Restore from backup and pick the file you use now: your plan comes along.'}</li></ol><p class="sub">${'Your plan stays in the file you use now until you do this, so nothing is lost. To be safe, download a backup first.'}</p>`;
  }
  // Settings: the switch, a Check now button and what the last check said
  export function renderUpdateCard() {
    const box = $('#updateStatus');
    if (!box) return;
    const card = $('#updateCard');
    if (onlinePage()) { box.textContent = HOST.phone ? 'The phone app never asks GitHub or anyone else for updates. The web app updates itself; for the Android app, install the newest APK over this one (your plan stays).' : 'This online page is updated for you: there is nothing to check.'; $$('#updateCard input, #updateCard button').forEach(b => { b.disabled = true; }); return; }
    const s = updState(), when = s.checkedAt ? fmtStamp(new Date(s.checkedAt)) : '';
    let text = prefs.updateCheck === true ? 'Not checked yet.' : 'Off: Money Timeline doesn’t ask GitHub anything.';
    if (s.checkedAt) {
      if (s.error === 'notpublic') text = 'Checked {}: GitHub doesn’t show the releases yet, because the project isn’t public.'.replace('{}', when);
      else if (s.error) text = 'Checked {}: GitHub couldn’t be reached.'.replace('{}', when);
      else if (s.latest && E.versionNewer(s.latest.version, APP.version)) text = 'Checked {}: version {} is out. You have {}.'.replace('{}', when).replace('{}', s.latest.version).replace('{}', APP.version);
      else text = 'Checked {}: you have the newest version ({}).'.replace('{}', when).replace('{}', APP.version);
    }
    box.textContent = text;
    if (card) card.classList.toggle('has-update', !!(s.latest && E.versionNewer(s.latest.version, APP.version)));
  }
  onAction('upd-yes', () => { prefs.updateCheck = true; savePrefs(); applyPrefs(); if (state.c) renderBanners(settings(), state.c); });   // applyPrefs checks
  onAction('upd-no', () => { prefs.updateCheck = false; savePrefs(); applyPrefs(); if (state.c) renderBanners(settings(), state.c); toast('You can switch it on in Settings, under New versions.'); });
  onAction('update-check', () => { checkForUpdate(true); });
  onAction('upd-later', () => { const s = updState(); s.laterUntil = Date.now() + 7 * 864e5; updSave(s); if (state.c) renderBanners(settings(), state.c); });
  onAction('upd-skip', () => { const s = updState(), l = s.latest; if (l) { s.skip = l.version; updSave(s); } if (state.c) renderBanners(settings(), state.c); });
  onAction('upd-notes', () => {
    const l = updState().latest;
    if (l) ask({ title: 'What’s new in {}'.replace('{}', l.version), body: html`${raw(markdownHtml(l.notes || ''))}${l.page ? html`<p><a href="${l.page}" target="_blank" rel="noopener noreferrer">${'The release on GitHub'}</a></p>` : ''}`, ok: 'Close', cancel: false });
  });
  onAction('upd-how', () => { const l = updState().latest; if (l) ask({ title: 'Update to {}'.replace('{}', l.version), body: updateHowHtml(l), ok: 'Close', cancel: false }); });
