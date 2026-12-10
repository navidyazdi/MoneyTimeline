  import { $ } from './core.js';
  import { HOST } from './storage.js';
  /* ---------- install as an app: only in the Docker app (the server adds the manifest, the icon and the service worker) ---------- */
  // The same page is also a downloaded file and the online page, where none of this must happen, so it is all done from here.
  const onServer = !!(HOST && HOST.name === 'the server');
  // the phone web app (src/hosts/phone-host.js) brings its own manifest and service worker; only the Install card is needed here
  const installable = onServer || !!(HOST && HOST.installable);
  let installEvent = null;
  function showInstall() {
    const card = $('#installCard');
    if (card) card.hidden = !installEvent;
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
    document.addEventListener('click', ev => {
      if (!ev.target.closest('#installBtn') || !installEvent) return;
      const e = installEvent;
      installEvent = null; showInstall();   // the browser offers it once per event
      e.prompt();
    });
  }
