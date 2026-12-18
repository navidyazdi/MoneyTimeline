  import { $, html, raw } from './core.js';
  import { HOST } from './storage.js';
  /* ---------- install as an app: only in the Docker app (the server adds the manifest, the icon and the service worker) ---------- */
  // The same page is also a downloaded file and the online page, where none of this must happen, so it is all done from here.
  const onServer = !!(HOST && HOST.name === 'the server');
  // the phone web app (src/hosts/phone-host.js) brings its own manifest and service worker; only the Install card is needed here
  const installable = onServer || !!(HOST && HOST.installable);
  let installEvent = null;
  // an iPhone or iPad (an iPad says it is a Mac, but has a touch screen): Safari never offers to install by itself
  export const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  // opened from the Home Screen (or installed on a computer): nothing to install
  const standalone = () => navigator.standalone === true || !!(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
  const iosSteps = () => installable && IOS && !standalone();
  function showInstall() {
    const card = $('#installCard');
    if (card) {
      card.hidden = !installEvent && !iosSteps();
      const btn = $('#installBtn'), steps = $('#installIos');
      if (btn) btn.hidden = !installEvent;
      if (steps) steps.hidden = !iosSteps();
    }
    renderInstallBar();
  }
  /* ---------- the web app in a browser: a banner that says how to install it (0.42) ----------
     At the bottom of the page: Install (Android, Chrome and Edge offer it) or, on an iPhone or iPad, the two taps in
     Safari's Share menu. The app on the Home Screen keeps its own copy of the plan, apart from the browser's, so the
     banner says to install it before you start. Not now hides it for two weeks; Settings keeps the steps. */
  const BAR_LATER = 'money-timeline-install-later';
  const SHARE_ICON = raw('<svg class="ib-share" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7.5 7.5 12 3l4.5 4.5"/><path d="M8 10.5H6.5A1.5 1.5 0 0 0 5 12v7.5A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V12a1.5 1.5 0 0 0-1.5-1.5H16"/></svg>');
  const ADD_ICON = raw('<svg class="ib-share" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8.5v7M8.5 12h7"/></svg>');
  const laterUntil = () => { try { return Date.parse(localStorage.getItem(BAR_LATER) || '') || 0; } catch (e) { return 0; } };
  function renderInstallBar() {
    const bar = $('#installBar');
    if (!bar) return;
    const show = !!(HOST && HOST.installable) && !standalone() && (iosSteps() || !!installEvent) && Date.now() >= laterUntil();
    bar.hidden = !show;
    if (!show) { bar.innerHTML = ''; return; }
    bar.innerHTML = iosSteps() ? html`
      <div class="ib-text"><b>Put Money Timeline on your Home Screen</b>
        <ol class="ib-steps"><li>${SHARE_ICON} <span>Tap Share in Safari’s toolbar</span></li><li>${ADD_ICON} <span>Choose Add to Home Screen</span></li></ol>
        <small>Do this before you start: the app on your Home Screen keeps its own copy of your plan.</small></div>
      <div class="ib-act"><button type="button" class="btn small ghost" data-ib="later">Not now</button></div>`
      : html`
      <div class="ib-text"><b>Install Money Timeline</b><small>It opens like an app, also without a connection. Your plan stays on this device.</small></div>
      <div class="ib-act"><button type="button" class="btn small primary" data-ib="install">Install</button><button type="button" class="btn small ghost" data-ib="later">Not now</button></div>`;
  }
  if (onServer) {
    const link = document.createElement('link');
    link.rel = 'manifest'; link.href = '/manifest.webmanifest';
    document.head.appendChild(link);
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => { /* not installable here: fine */ });
  }
  if (installable) {
    window.addEventListener('beforeinstallprompt', ev => { ev.preventDefault(); installEvent = ev; showInstall(); });
    window.addEventListener('appinstalled', () => { installEvent = null; showInstall(); });
    const install = () => {
      const e = installEvent;
      installEvent = null; showInstall();   // the browser offers it once per event
      e.prompt();
    };
    document.addEventListener('click', ev => {
      const b = ev.target.closest('#installBtn, [data-ib]');
      if (!b) return;
      if (b.dataset.ib === 'later') { try { localStorage.setItem(BAR_LATER, new Date(Date.now() + 14 * 864e5).toISOString()); } catch (e) { /* shown again next time */ } renderInstallBar(); return; }
      if (installEvent) install();
    });
    showInstall();
  }
