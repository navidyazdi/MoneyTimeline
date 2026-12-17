// Puts the page together from its source files: src/app.html with everything it loads written into it.
//   <link rel="stylesheet" href="app.css">     -> <style> with src/app.css
//   <link rel="stylesheet" href="fonts/inter.css"> -> <style> with the font, its files as data: URLs (nothing loaded from elsewhere)
//   <script src="app/….js"></script> (a run)   -> one <script> with every part, in that order, inside one function
//                                                 (the parts share its variables, as one script)
//   <script id="mt-source-only">…</script>     -> left out (it only tells you the source can't run by itself)
//   <script src="engine.js"></script> and the other shared scripts -> inlined as they are
// Used by scripts/build.mjs and scripts/release-notes.mjs.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export const SHARED = ['i18n.js', 'lang-nl.js', 'lang-fa.js', 'html.js', 'ui.js', 'engine.js', 'query.js', 'vault.js', 'cloud.js', 'demo.js'];
export const read = f => readFileSync(f, 'utf8').replace(/\r\n/g, '\n');   // the same page from a Windows checkout
// a part as plain function-body code again: without its import lines and export words (see scripts/modules.mjs)
export const stripModuleLines = code => code
  .replace(/^ {2}import \{[^}]*\} from '\.\/[\w.-]+';\n/gm, '')
  .replace(/^( {2})export (?=(?:async\s+)?function\b|const\b|let\b|var\b|class\b)/gm, '$1');
const readPart = (root, f) => stripModuleLines(read(join(root, 'src/app', f)));

// the app/*.js files in the order src/app.html lists them; every file in src/app must be listed once
export function appParts(root) {
  const html = read(join(root, 'src/app.html'));
  const listed = [...html.matchAll(/<script src="app\/([\w.-]+\.js)"><\/script>/g)].map(m => m[1]);
  const files = readdirSync(join(root, 'src/app')).filter(f => f.endsWith('.js'));
  const twice = listed.filter((f, i) => listed.indexOf(f) !== i);
  if (twice.length) throw new Error(`src/app.html lists ${twice.join(', ')} more than once`);
  const unlisted = files.filter(f => !listed.includes(f)), missing = listed.filter(f => !files.includes(f));
  if (unlisted.length) throw new Error(`src/app/${unlisted[0]} is not in src/app.html: add <script src="app/${unlisted[0]}"></script> where it belongs`);
  if (missing.length) throw new Error(`src/app.html loads app/${missing[0]}, which doesn't exist`);
  return listed;
}

// The parts share one function, so a name declared in two of them silently replaces the other (a function) or
// breaks the page (a const). Returns [[name, [files]]] for every name declared at the top of more than one part.
export function clashes(root, parts) {
  const seen = {};
  for (const f of parts) {
    const s = readPart(root, f), names = new Set();
    for (const m of s.matchAll(/^ {2}(?:async )?(?:function\*?|const|let|var|class) ([A-Za-z_$][\w$]*)/gm)) names.add(m[1]);
    for (const m of s.matchAll(/^ {2}(?:const|let|var) \{([^}]*)\} =/gm)) m[1].split(',').forEach(x => { const n = x.split(':').pop().trim(); if (n) names.add(n); });
    names.forEach(n => (seen[n] = seen[n] || []).push(f));
  }
  return Object.entries(seen).filter(([, fs]) => fs.length > 1);
}

export function assemble(root) {
  let out = read(join(root, 'src/app.html'));
  const noClose = (code, name, tag) => { if (new RegExp('</' + tag, 'i').test(code)) throw new Error(`${name} must not contain a closing ${tag} tag`); return code; };

  const link = '<link rel="stylesheet" href="app.css">\n';
  if (out.split(link).length !== 2) throw new Error('src/app.html must load app.css once with ' + link.trim());
  out = out.replace(link, () => '<style>\n' + noClose(read(join(root, 'src/app.css')), 'src/app.css', 'style') + '</style>\n');

  const fontLink = '<link rel="stylesheet" href="fonts/inter.css">\n';
  if (out.split(fontLink).length > 2) throw new Error('src/app.html must load the font only once with ' + fontLink.trim());
  if (out.includes(fontLink)) {
    const fontCss = read(join(root, 'src/fonts/inter.css')).replace(/url\(([\w.-]+\.woff2)\)/g, (m, f) => 'url(data:font/woff2;base64,' + readFileSync(join(root, 'src/fonts', f)).toString('base64') + ')');
    out = out.replace(fontLink, () => '<style>\n' + noClose(fontCss, 'src/fonts/inter.css', 'style') + '</style>\n');
  }

  const parts = appParts(root);
  const twice = clashes(root, parts);
  if (twice.length) throw new Error('These names are declared in more than one part of src/app, so one would replace the other: ' + twice.map(([n, fs]) => `${n} (${fs.join(', ')})`).join('; '));
  let first = out.indexOf('<script src="app/');
  const note = out.lastIndexOf('<!--', first);   // the note above the tags goes too
  if (note >= 0 && out.indexOf('-->\n', note) + 4 === first) first = note;
  const so = out.indexOf('<script id="mt-source-only">');
  const soEnd = so < 0 ? -1 : out.indexOf('</script>\n', so) + '</script>\n'.length;
  if (first < 0 || so < first || soEnd < so) throw new Error('src/app.html: the app/*.js tags must come together, followed by <script id="mt-source-only">');
  const run = out.slice(first, so);
  if (run.replace(/^<!--[\s\S]*?-->\n/, '').replace(/<script src="app\/[\w.-]+\.js"><\/script>\n/g, '') !== '') throw new Error('src/app.html: only app/*.js tags may sit between the first one and mt-source-only');
  const code = parts.map(f => noClose(readPart(root, f), 'src/app/' + f, 'script')).join('');
  out = out.slice(0, first) + '<script>\n(function () {\n' + code + '})();\n</script>\n' + out.slice(soEnd);

  for (const name of SHARED) {
    const tag = `<script src="${name}"></script>`;
    if (!out.includes(tag)) throw new Error(`src/app.html must load ${name} with ${tag}`);
    const c = noClose(read(join(root, 'src', name)), 'src/' + name, 'script');
    out = out.replace(tag, () => '<script>\n' + c.trim() + '\n</script>');
  }
  if (/<script src=|<link rel="stylesheet" href="(?!https:)/.test(out)) throw new Error('src/app.html loads a file the build does not know');
  return out;
}
