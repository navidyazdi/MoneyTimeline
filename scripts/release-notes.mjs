// The text for a GitHub release: the version from package.json and its CHANGELOG entry from src/app/info.js.
// Used by .github/workflows/release.yml.
// Usage: node scripts/release-notes.mjs            prints the notes (markdown)
//        node scripts/release-notes.mjs --version  prints only the version, e.g. 0.12.0
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// every [version, date, text] in the CHANGELOG list (src/app/info.js)
export function changelog(html) {
  const start = html.indexOf('const CHANGELOG = [');
  const end = start < 0 ? -1 : html.indexOf('\n  ];', start);
  if (start < 0 || end < 0) throw new Error('No CHANGELOG list found in src/app/info.js');
  const list = new Function('return ' + html.slice(html.indexOf('[', start), end + 4))();
  if (!Array.isArray(list) || !list.every(e => Array.isArray(e) && typeof e[0] === 'string' && typeof e[2] === 'string')) throw new Error('The CHANGELOG list in src/app/info.js has an unexpected shape');
  return list;
}

// dates are always day first: 2026-11-01 -> 1 Nov 2026
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const dayFirst = iso => { const [y, m, d] = String(iso).split('-').map(Number); return y && m && d ? `${d} ${MONTHS[m - 1]} ${y}` : String(iso); };

// the web app's own address (the custom domain in Settings, Pages)
const WEB_APPS = { 'navidyazdi/moneytimeline': 'https://money.navidyazdi.com/' };

export function releaseNotes(html, version, repo) {
  const entry = changelog(html).find(e => e[0] === version);
  if (!entry) throw new Error(`src/app/info.js has no CHANGELOG entry for ${version}`);
  const link = repo ? `https://github.com/${repo}/releases/latest/download/money-timeline.html` : '';
  // the web app (GitHub Pages, the workflow's pages job): our own address, or https://owner.github.io/repo/ for a copy
  const [owner, name] = String(repo || '').split('/');
  const pages = WEB_APPS[String(repo || '').toLowerCase()] || (owner && name ? `https://${owner.toLowerCase()}.github.io/${name}/` : '');
  return [
    `**Money Timeline ${version}**, released ${dayFirst(entry[1])}.`,
    '',
    entry[2],
    '',
    '### Downloads',
    '- `money-timeline.html`: the app as one file, with an empty plan. Open it in Edge or Chrome, then click the save icon at the top and pick the same file, so every change is saved into it.',
    '- `money-timeline-demo.html`: the same app with a made-up demo family, to look around.',
    '- `money-timeline.apk`: the Android app. Open it on your phone and allow installing it when Android asks.',
    ...(pages ? [`- iPhone: open ${pages} in Safari, tap Share, then Add to Home Screen.`] : []),
    '',
    'To keep your own plan: open the new file, go to Income & costs → Backup → Restore from backup and choose your current page file (or a backup .json).' +
      (link ? `\n\nThe newest version is always at ${link}` : ''),
  ].join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
  if (process.argv.includes('--version')) console.log(version);
  else console.log(releaseNotes(readFileSync(join(root, 'src/app/info.js'), 'utf8'), version, process.env.GITHUB_REPOSITORY || ''));
}
