// Builds the single-file app from src (see scripts/assemble.mjs for how the page is put together):
//   dist/money-timeline.html        the stand-alone page (an empty plan; the data block is added when you save)
//   dist/money-timeline-demo.html   the same page with the demo family's plan inside, for showing it to someone
//   dist/artifact.html              the online version (the hosted page), storing the plan in its database; built only
//                                   when its storage adapter src/hosts/artifact-host.js is there (it isn't in the public repository)
// Usage: node scripts/build.mjs
import { readFileSync, writeFileSync, renameSync, unlinkSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { assemble, read } from './assemble.mjs';
import { checkAll as htmlProblems } from './html-check.mjs';
import { loadOrderProblems } from './loadorder.mjs';
import { conflictMarkers } from './conflicts.mjs';
// every built file is written under a temporary name and then put in place, so a test (or a server) reading it while
// another build runs never sees a half-written or empty file (found when two tests built at once, 2026-12-11)
let putN = 0;
// (Windows refuses the swap for a moment while someone reads the file: then it tries again, for up to 5 seconds)
const pause = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const put = (file, data) => {
  const tmp = file + '.' + process.pid + '-' + (putN++) + '.tmp';
  writeFileSync(tmp, data);
  for (let i = 0; ; i++) {
    try { renameSync(tmp, file); return; }
    catch (e) { if (!['EPERM', 'EBUSY', 'EACCES'].includes(e.code) || i >= 250) { try { unlinkSync(tmp); } catch (x) { /* gone */ } throw e; } pause(20); }
  }
};

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// HTML only through html`…` or raw() (src/html.js), and nothing used while loading before it has loaded
{
  const h = htmlProblems(root);
  if (h.length) throw new Error(`HTML built unsafely (node scripts/html-check.mjs shows all ${h.length}):\n` + h.slice(0, 5).map(p => `  ${p.file}:${p.line} [${p.rule}] ${p.text}`).join('\n'));
  const m = conflictMarkers(root);
  if (m.length) throw new Error('merge conflicts left (resolve them first):\n  ' + m.join('\n  '));
  const l = loadOrderProblems(root);
  if (l.length) throw new Error('used while the page loads before it has loaded:\n  ' + l.join('\n  '));
}
const require = createRequire(import.meta.url);
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const out = assemble(root);
const m = out.match(/version: '([\d.]+)'/);
if (!m || m[1] !== pkg.version) throw new Error(`APP.version in src/app/info.js (${m && m[1]}) differs from package.json (${pkg.version})`);

mkdirSync(join(root, 'dist'), { recursive: true });
put(join(root, 'dist/money-timeline.html'), out);
console.log(`built dist/money-timeline.html (${pkg.version}, ${out.length.toLocaleString('en-US')} bytes)`);

// The demo page: the same app with the demo plan stored in it (its dates start in the month it is built)
const demo = Object.assign(require(join(root, 'src/demo.js')).plan(new Date()), { appVersion: pkg.version, fileId: 'f-demo' + Date.now().toString(36), savedAt: new Date().toISOString() });
const block = '<script type="application/json" id="mt-data">' + JSON.stringify(demo).replace(/</g, '\\u003c') + '</script>\n';
put(join(root, 'dist/money-timeline-demo.html'), out.replace(/\s*$/, '\n') + block);
console.log(`built dist/money-timeline-demo.html (${demo.items.length} demo items)`);

// The online version: the hosting page supplies the document head, and the plan is kept in its database.
// Its storage adapter is private (not in the public repository): without it, this page isn't built.
const hostFile = join(root, 'src/hosts/artifact-host.js');
const host = existsSync(hostFile) ? read(hostFile) : '';
const art = host && out
  .replace(/^<!doctype html>\s*<html[^>]*>\s*<meta charset="utf-8">\s*<meta name="viewport"[^>]*>\s*/i, '')
  .replace('<script>', () => '<script id="mt-host">\n' + host.trim() + '\n</script>\n<script>');
if (art && art.startsWith('<!doctype')) throw new Error('could not strip the document head for the online build');
if (art) put(join(root, 'dist/artifact.html'), art);

// The demo library, served next to the page (the Docker app, the online page); see demos/README.md
const lib = JSON.parse(readFileSync(join(root, 'demos/library.json'), 'utf8'));
if (lib.format !== 1 || !Array.isArray(lib.questions) || !Array.isArray(lib.blocks)) throw new Error('demos/library.json: expected format 1 with questions and blocks');
mkdirSync(join(root, 'dist/demos'), { recursive: true });
put(join(root, 'dist/demos/library.json'), JSON.stringify(lib));
console.log(`built dist/demos/library.json (${lib.blocks.length} blocks)`);
console.log(art ? `built dist/artifact.html (${art.length.toLocaleString('en-US')} bytes)` : 'skipped dist/artifact.html (no src/hosts/artifact-host.js)');

// The phone app: the iPhone web app (any static host, e.g. Cloudflare Pages) and the Android app (Capacitor's web folder).
// The same page with the phone's storage (src/hosts/phone-host.js), the manifest, the icons and a service worker; the plan stays on the phone.
{
  const dir = join(root, 'dist/pwa');
  mkdirSync(dir, { recursive: true });
  // Google Drive backup on the web needs the web client's id (public: it is in the page anyway); without one it is left out
  const gid = String(process.env.GOOGLE_WEB_CLIENT_ID || '').trim();
  if (gid && !/^[\w.-]+\.apps\.googleusercontent\.com$/.test(gid)) throw new Error('GOOGLE_WEB_CLIENT_ID is not a Google client id');
  const phoneHost = read(join(root, 'src/hosts/phone-host.js')).replace('__GOOGLE_WEB_CLIENT_ID__', gid);
  const head = [
    '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">',
    '<meta name="theme-color" content="#f4f5f7" media="(prefers-color-scheme: light)">',
    '<meta name="theme-color" content="#0b0d11" media="(prefers-color-scheme: dark)">',
    '<meta name="apple-mobile-web-app-capable" content="yes">',
    '<meta name="mobile-web-app-capable" content="yes">',
    '<meta name="apple-mobile-web-app-status-bar-style" content="default">',
    '<meta name="apple-mobile-web-app-title" content="Money">',
    '<meta name="format-detection" content="telephone=no">',
    '<link rel="manifest" href="manifest.webmanifest">',
    '<link rel="icon" href="icon.svg" type="image/svg+xml">',
    '<link rel="apple-touch-icon" href="apple-touch-icon.png">',
  ].join('\n');
  const vp = /<meta name="viewport"[^>]*>/i;
  if (!vp.test(out)) throw new Error('no viewport meta to replace for the phone app');
  const page = out.replace(vp, () => head).replace('<script>', () => '<script id="mt-host">\n' + phoneHost.trim() + '\n</script>\n<script>');
  put(join(dir, 'index.html'), page);
  put(join(dir, 'sw.js'), readFileSync(join(root, 'src/pwa/sw.js'), 'utf8').replace('__VERSION__', pkg.version));
  put(join(dir, 'icon.svg'), readFileSync(join(root, 'server/icon.svg')));
  for (const f of ['manifest.webmanifest', '_headers', 'privacy.html', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png']) put(join(dir, f), readFileSync(join(root, 'src/pwa', f)));
  mkdirSync(join(dir, 'demos'), { recursive: true });
  put(join(dir, 'demos/library.json'), JSON.stringify(lib));
  console.log(`built dist/pwa (the phone app, ${page.length.toLocaleString('en-US')} bytes)`);
}
