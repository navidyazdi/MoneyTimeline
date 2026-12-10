// Money Timeline: HTML that is safe by default.
//   html`<b>${name}</b>` escapes every value it puts in (a name you typed can never become markup), except values that
//   are already safe HTML: what html`` itself made, and raw('…') for markup the app writes itself (icons, constants).
//   An array (a list of rows from .map) goes in item by item, so there is no .join('') to forget.
//   scripts/html-check.mjs checks the page's code: HTML in a template literal needs the html tag, HTML in a quoted
//   string needs raw(), and there is no esc() inside html`` (that would escape twice).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MTHtml = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, ch => ESC[ch]);
  // markup that is already safe; it still works where a string is expected (innerHTML, a plain template, + '…')
  class SafeHtml {
    constructor(s) { this.s = s; }
    toString() { return this.s; }
    get length() { return this.s.length; }
  }
  const isSafe = v => v instanceof SafeHtml;
  // like a plain template, except that null and undefined give nothing (true and false stay 'true' and 'false',
  // so aria-pressed="${on}" works)
  const part = v => v == null ? '' : isSafe(v) ? v.s : Array.isArray(v) ? v.map(part).join('') : esc(v);
  const html = (strings, ...vals) => {
    let out = strings[0];
    for (let i = 0; i < vals.length; i++) out += part(vals[i]) + strings[i + 1];
    return new SafeHtml(out);
  };
  // markup the app writes itself; never use it for anything you typed or imported
  const raw = s => isSafe(s) ? s : new SafeHtml(s == null ? '' : String(s));
  // several pieces of markup in a row (safe ones as they are, text escaped)
  const join = (list, sep) => new SafeHtml((list || []).map(part).join(sep == null ? '' : part(sep)));
  return { html, raw, join, esc, isSafe, SafeHtml };
});
