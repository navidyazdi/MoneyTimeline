// The pictures of the README (docs/readme/): the animated chart at the top, drawn from the demo family's plan with the
// app's own engine, and short clips of the app recorded from the demo page (dist/money-timeline-demo.html), each in
// light and dark. Made-up numbers only: the demo plan (src/demo.js), never anyone's real plan.
// Usage: node scripts/build.mjs && node scripts/readme-media.mjs [hero] [clip names…]
// Needs Playwright (with Chromium) and ffmpeg with libwebp; not part of the build or the tests.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'docs/readme');
const E = require(join(ROOT, 'src/engine.js'));
const DEMO = require(join(ROOT, 'src/demo.js'));
mkdirSync(OUT, { recursive: true });

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthShort = mi => MON[mi % 12] + ' ’' + String(Math.floor(mi / 12)).slice(2);
const lastDay = mi => new Date(Math.floor(mi / 12), mi % 12 + 1, 0).getDate();
const dayFirst = mi => `${lastDay(mi)} ${MON[mi % 12]} ${Math.floor(mi / 12)}`;   // dates are day first
const eur = v => '€' + Math.round(v).toLocaleString('en-US');

/* ---------- the chart at the top: how much you'll have, and when ---------- */
function hero() {
  const plan = DEMO.plan(new Date());
  const st = s => Object.assign({}, plan.settings, s || {});
  const a = E.compute(st(), plan.items);
  const sc = plan.scenarios.find(s => /Daycare/.test(s.name)) || plan.scenarios[0];
  const b = E.compute(st(sc.settings), sc.items);
  const n = a.H, S = a.S;
  const W = 900, H = 400, L = 70, R = W - 30, T = 92, B = H - 46;
  const top = Math.ceil(Math.max(...a.total, ...b.total) / 10000) * 10000 + 10000;   // room for the notes above the lines
  const x = i => L + (R - L) * i / (n - 1), y = v => B - (B - T) * v / top;
  const path = vals => vals.map((v, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1)).join(' ');
  const low = b.total.reduce((m, v, i) => (i > 0 && v < b.total[m] ? i : m), 1);
  const at = 12;   // a year from now
  const cycle = 13;   // seconds; everything draws, stays a while, fades and starts again
  const pct = t => (t / cycle * 100).toFixed(2) + '%';
  const show = (name, from, to) => `@keyframes ${name} { 0%, ${pct(from)} { opacity: 0; transform: translateY(6px) } ${pct(from + 0.35)}, ${pct(to)} { opacity: 1; transform: none } ${pct(to + 0.4)}, 100% { opacity: 0; transform: none } }`;
  const draw = (name, from, to) => `@keyframes ${name} { 0%, ${pct(from)} { stroke-dashoffset: 1; opacity: 1 } ${pct(to)}, ${pct(cycle - 0.9)} { stroke-dashoffset: 0; opacity: 1 } ${pct(cycle - 0.4)}, 100% { stroke-dashoffset: 0; opacity: 0 } }`;
  const themes = {
    light: { bg: '#ffffff', ink: '#111827', muted: '#6b7280', grid: '#eceff3', a: '#0e7c66', aFill: 'rgba(14,124,102,.10)', b: '#7c5cd6', buf: '#d97706', card: '#ffffff', line: '#e5e7eb', shadow: 'rgba(17,24,39,.10)' },
    dark: { bg: '#0d1117', ink: '#e6edf3', muted: '#8b949e', grid: '#21262d', a: '#3fc29f', aFill: 'rgba(63,194,159,.13)', b: '#a58cf0', buf: '#f0a63a', card: '#161b22', line: '#30363d', shadow: 'rgba(0,0,0,.4)' },
  };
  const yTicks = []; for (let v = 0; v <= top; v += 10000) yTicks.push(v);
  const xTicks = []; for (let i = 0; i < n; i += 6) xTicks.push(i);
  const tip = (cls, i, lines, side) => {
    const w = 232, h = 22 + lines.length * 21, tx = side === 'left' ? x(i) - w - 14 : x(i) + 14, ty = T + 2;
    return `<g class="${cls}"><line x1="${x(i)}" x2="${x(i)}" y1="${T - 4}" y2="${B}" class="scrub"/>
      <circle cx="${x(i)}" cy="${y(a.total[i])}" r="5" class="dot-a"/><circle cx="${x(i)}" cy="${y(b.total[i])}" r="5" class="dot-b"/>
      <rect x="${tx}" y="${ty}" width="${w}" height="${h}" rx="10" class="tipbox"/>
      ${lines.map((l, k) => `<text x="${tx + 14}" y="${ty + 26 + k * 21}" class="${l[0]}">${l[1]}</text>`).join('')}</g>`;
  };
  for (const [name, c] of Object.entries(themes)) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="A made-up family's balance over the next three years: ${eur(a.total[n - 1])} with their plan, ${eur(b.total[n - 1])} with plan B, by ${dayFirst(S + n - 1)}">
<style>
  text { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, Helvetica, Arial, sans-serif; fill: ${c.ink}; }
  .muted { fill: ${c.muted}; font-size: 12px; } .h { font-size: 19px; font-weight: 700; } .sub { fill: ${c.muted}; font-size: 13.5px; }
  .lg { font-size: 13px; font-weight: 600; } .big-a { fill: ${c.a}; font-size: 15px; font-weight: 700; } .big-b { fill: ${c.b}; font-size: 15px; font-weight: 700; }
  .t1 { font-size: 13px; font-weight: 700; } .ta { fill: ${c.a}; font-size: 13px; font-weight: 600; } .tb { fill: ${c.b}; font-size: 13px; font-weight: 600; }
  .grid { stroke: ${c.grid}; stroke-width: 1; } .buf { stroke: ${c.buf}; stroke-width: 1.5; stroke-dasharray: 5 5; }
  .la, .lb { fill: none; stroke-width: 3.2; stroke-linejoin: round; stroke-linecap: round; stroke-dasharray: 1; }
  .la { stroke: ${c.a}; animation: drawA ${cycle}s ease-in-out infinite; } .lb { stroke: ${c.b}; animation: drawB ${cycle}s ease-in-out infinite; }
  .area { fill: ${c.aFill}; animation: area ${cycle}s ease-out infinite; }
  .dot-a { fill: ${c.bg}; stroke: ${c.a}; stroke-width: 3; } .dot-b { fill: ${c.bg}; stroke: ${c.b}; stroke-width: 3; }
  .scrub { stroke: ${c.muted}; stroke-width: 1; stroke-dasharray: 3 4; }
  .tipbox { fill: ${c.card}; stroke: ${c.line}; filter: drop-shadow(0 6px 14px ${c.shadow}); }
  .ends { animation: ends ${cycle}s ease-out infinite; } .tip1 { animation: tip1 ${cycle}s ease-out infinite; } .tip2 { animation: tip2 ${cycle}s ease-out infinite; }
  ${draw('drawA', 0.3, 2.8)} ${draw('drawB', 1.1, 3.6)}
  @keyframes area { 0%, ${pct(2.4)} { opacity: 0 } ${pct(3.4)}, ${pct(cycle - 0.9)} { opacity: 1 } ${pct(cycle - 0.4)}, 100% { opacity: 0 } }
  ${show('ends', 3.6, cycle - 0.9)} ${show('tip1', 4.4, 7.4)} ${show('tip2', 7.9, cycle - 1.3)}
  @media (prefers-reduced-motion: reduce) { .la, .lb, .area, .ends { animation: none; stroke-dashoffset: 0; } .tip1 { animation: none; opacity: 0; } .tip2 { animation: none; } }
</style>
<rect width="${W}" height="${H}" rx="16" fill="${c.bg}"/>
<text x="${L - 40}" y="36" class="h">How much you’ll have, and when</text>
<text x="${L - 40}" y="58" class="sub">A made-up family’s next three years, with their plan and a plan B side by side</text>
<g transform="translate(${R - 330} 30)"><circle cx="6" cy="0" r="5" fill="${c.a}"/><text x="18" y="4.5" class="lg">Their plan</text>
  <circle cx="112" cy="0" r="5" fill="${c.b}"/><text x="124" y="4.5" class="lg">Plan B: Sanne works 3.5 days</text>
  <line x1="0" x2="14" y1="24" y2="24" class="buf"/><text x="20" y="28" class="muted">Safety buffer ${eur(plan.settings.buffer)}</text></g>
${yTicks.map(v => `<line x1="${L}" x2="${R}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${L - 10}" y="${y(v) + 4}" text-anchor="end" class="muted">${v ? '€' + v / 1000 + 'k' : '€0'}</text>`).join('')}
${xTicks.map(i => `<text x="${x(i)}" y="${B + 24}" text-anchor="middle" class="muted">${monthShort(S + i)}</text>`).join('')}
<line x1="${L}" x2="${R}" y1="${y(plan.settings.buffer)}" y2="${y(plan.settings.buffer)}" class="buf"/>
<path d="${path(a.total)} L ${x(n - 1)} ${B} L ${x(0)} ${B} Z" class="area"/>
<path d="${path(b.total)}" class="lb" pathLength="1"/>
<path d="${path(a.total)}" class="la" pathLength="1"/>
<g class="ends">
  <circle cx="${x(n - 1)}" cy="${y(a.total[n - 1])}" r="5" class="dot-a"/><circle cx="${x(n - 1)}" cy="${y(b.total[n - 1])}" r="5" class="dot-b"/>
  <text x="${x(n - 1) - 12}" y="${y(a.total[n - 1]) - 14}" text-anchor="end" class="big-a">${eur(a.total[n - 1])} on ${dayFirst(S + n - 1)}</text>
  <text x="${x(n - 1) - 12}" y="${y(b.total[n - 1]) - 14}" text-anchor="end" class="big-b">${eur(b.total[n - 1])} with plan B</text>
</g>
${tip('tip1', at, [['t1', `On ${dayFirst(S + at)}`], ['ta', `Their plan: ${eur(a.total[at])}`], ['tb', `Plan B: ${eur(b.total[at])}`]], 'right')}
${tip('tip2', low, [['t1', `Lowest point of plan B`], ['tb', `${eur(b.total[low])} on ${dayFirst(S + low)}`], ['muted', `still above the safety buffer`]], 'left')}
</svg>
`;
    writeFileSync(join(OUT, `hero-${name}.svg`), svg);
  }
  console.log('hero: their plan', eur(a.total[n - 1]), '· plan B', eur(b.total[n - 1]), '· lowest', eur(b.total[low]), dayFirst(S + low));
}

/* ---------- clips of the app ---------- */
const VIEW = { width: 1200, height: 750 };
const DEMO_PAGE = 'file://' + join(ROOT, 'dist/money-timeline-demo.html');
// a cursor you can see (the recording has none), above open windows too (the top layer), and a ring on a click
function cursorScript() {
  const css = `#__cur{position:fixed;inset:auto;left:0;top:0;margin:0;padding:0;border:0;background:transparent;overflow:visible;width:26px;height:26px;pointer-events:none;transform:translate(-200px,-200px);z-index:2147483647}
    #__cur svg{filter:drop-shadow(0 1px 2px rgba(0,0,0,.35))} #__cur i{position:absolute;left:-14px;top:-14px;width:28px;height:28px;border-radius:50%;border:2px solid #0e7c66;opacity:0}
    #__cur i.on{animation:__r .45s ease-out} @keyframes __r{from{opacity:.9;transform:scale(.3)}to{opacity:0;transform:scale(1.4)}}`;
  const make = () => {
    if (document.getElementById('__cur')) return;
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    const c = document.createElement('div'); c.id = '__cur'; c.setAttribute('popover', 'manual');
    c.innerHTML = '<i></i><svg width="22" height="26" viewBox="0 0 22 26"><path d="M2 1.5v19.5l5.2-4.6 3.4 7.6 3.2-1.4-3.3-7.4h7.1z" fill="#fff" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    document.body.appendChild(c);
    const top = () => { try { c.hidePopover(); c.showPopover(); } catch (e) { /* not in the top layer: fine */ } };
    top();
    new MutationObserver(() => setTimeout(top, 0)).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'] });
    addEventListener('mousemove', e => { c.style.transform = `translate(${e.clientX}px,${e.clientY}px)`; }, true);
    addEventListener('mousedown', () => { const r = c.querySelector('i'); r.classList.remove('on'); void r.offsetWidth; r.classList.add('on'); }, true);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', make); else make();
}
// a helper for each clip: move like a person, click, type, wait
function actor(page) {
  let pos = { x: VIEW.width / 2, y: VIEW.height / 2 };
  const to = async (target, o) => {
    const loc = typeof target === 'string' ? page.locator(target).first() : target;
    await loc.scrollIntoViewIfNeeded();
    const bx = await loc.boundingBox();
    const p = { x: bx.x + bx.width * ((o && o.fx) || 0.5), y: bx.y + bx.height * ((o && o.fy) || 0.5) };
    const d = Math.hypot(p.x - pos.x, p.y - pos.y);
    await page.mouse.move(p.x, p.y, { steps: Math.max(8, Math.round(d / 22)) });
    pos = p;
    return loc;
  };
  return {
    page, to,
    wait: ms => page.waitForTimeout(ms),
    click: async (target, o) => { await to(target, o); await page.waitForTimeout(160); await page.mouse.down(); await page.mouse.up(); await page.waitForTimeout((o && o.after) || 650); },
    dbl: async (target, o) => { await to(target, o); await page.waitForTimeout(180); await page.mouse.dblclick(pos.x, pos.y); await page.waitForTimeout((o && o.after) || 800); },
    type: async (target, text, o) => { const l = await to(target, o); await page.mouse.down(); await page.mouse.up(); await l.fill(''); await l.pressSequentially(text, { delay: 70 }); await page.waitForTimeout(350); },
    scroll: async (sel, offset) => { await page.evaluate(([s, off]) => { const el = document.querySelector(s); const y = el.getBoundingClientRect().top + scrollY - (off || 90); window.scrollTo({ top: y, behavior: 'smooth' }); }, [sel, offset]); await page.waitForTimeout(900); },
  };
}
const ffmpeg = (args) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
async function record(name, theme, setup, show) {
  const { chromium } = require('playwright');
  const tmp = join(OUT, '.rec-' + name + '-' + theme); rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp);
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: VIEW, deviceScaleFactor: 1, colorScheme: theme, locale: 'en-US', timezoneId: 'Europe/Amsterdam', recordVideo: { dir: tmp, size: VIEW } });
  await ctx.addInitScript(() => {
    localStorage.setItem('money-timeline-prefs', JSON.stringify({ tourOffered: true, updateCheck: false }));
    localStorage.setItem('money-timeline-fullscreen-tip', String(Date.now() + 864e5));
  });
  await ctx.addInitScript(cursorScript);
  const page = await ctx.newPage();
  const t0 = Date.now();
  page.on('pageerror', e => console.error(name, 'page error:', e.message));
  await page.goto(DEMO_PAGE);
  await page.waitForTimeout(1200);
  // the banners of a demo (example numbers, on track) are for a first look, not for these clips
  await page.addStyleTag({ content: '#banners { display: none !important; }' });
  const a = actor(page);
  await setup(a);
  await page.waitForTimeout(400);
  const from = (Date.now() - t0) / 1000;
  await show(a);
  await page.waitForTimeout(1600);   // the last frame stays a moment
  const to = (Date.now() - t0) / 1000;
  await ctx.close(); await browser.close();
  const webm = readdirSync(tmp).find(f => f.endsWith('.webm'));
  const out = join(OUT, `${name}-${theme}.webp`);
  ffmpeg(['-ss', from.toFixed(2), '-t', (to - from).toFixed(2), '-i', join(tmp, webm), '-vf', 'fps=12,scale=840:-1:flags=lanczos', '-c:v', 'libwebp_anim', '-quality', '62', '-compression_level', '6', '-loop', '0', '-an', out]);
  rmSync(tmp, { recursive: true, force: true });
  console.log(`${name}-${theme}.webp`, Math.round(statSync(out).size / 1024) + ' KB', (to - from).toFixed(1) + ' s');
}
const go = async (a, tab) => { await a.page.evaluate(t => { location.hash = t; }, tab); await a.wait(700); await a.page.evaluate(() => window.scrollTo(0, 0)); };

const CLIPS = {
  // try a change next to your plan: the difference, month by month, and the other plan's line on the chart
  scenarios: [async a => { await go(a, 'overview'); await a.scroll('#compareCard', 230); }, async a => {
    await a.click('#compareCard [role="combobox"]');
    await a.click(a.page.locator('.sel2-opt', { hasText: 'Daycare for both' }).first(), { after: 1300 });
    await a.to('#compareCard', { fx: 0.62, fy: 0.62 }); await a.wait(900);
    await a.scroll('#balChart', 300); await a.to('#balChart', { fx: 0.55, fy: 0.5 }); await a.wait(500);
    await a.to('#balChart', { fx: 0.8, fy: 0.5 }); await a.wait(1200);
  }],
  // every kind of loan, and when each one is paid off
  loan: [async a => { await go(a, 'plan'); await a.scroll('#view-plan .subtab[data-kind="loan"]', 120); await a.page.click('#view-plan .subtab[data-kind="loan"]'); await a.wait(400); }, async a => {
    await a.click(a.page.locator('#view-plan tr', { hasText: 'Kitchen loan' }).locator('[data-action="edit"]').first(), { after: 1100 });
    await a.to('#loanCalc'); await a.wait(1300);
    await a.click('#dlg label:has(input[name="mode"][value="interest"])', { after: 1100 });
    await a.click('#dlg label:has(input[name="mode"][value="balance"])', { after: 700 });
    await a.type('#dlg input[name="payment"], #dlg #f-payment', '450'); await a.wait(300);
    await a.to('#loanCalc'); await a.wait(1600);
  }],
  // how much on one day: pick a date, see the balance on it
  date: [async a => { await go(a, 'overview'); await a.scroll('#snapHead', 236); }, async a => {
    await a.to('#snap .kpi.lead', { fx: 0.3, fy: 0.5 }); await a.wait(700);
    await a.click('#vbPick', { after: 700 });
    await a.click('[data-pk-act="next"]', { after: 380 }); await a.click('[data-pk-act="next"]', { after: 380 }); await a.click('[data-pk-act="next"]', { after: 500 });
    await a.click(a.page.locator('.pk-cell:not(.out)', { hasText: /^14$/ }).first(), { after: 1400 });
    await a.scroll('#snapHead', 236); await a.to('#snap .kpi.lead', { fx: 0.3, fy: 0.5 }); await a.wait(1600);
  }],
  // why you have that much: double-click a number, then follow it down
  why: [async a => { await go(a, 'months'); }, async a => {
    const cell = a.page.locator('#view-months tr', { hasText: 'Total balance' }).locator('[data-x]').nth(4);
    await a.to(cell); await a.wait(500);
    await a.dbl(cell, { after: 1400 });
    await a.click(a.page.locator('#askBody tr[data-xl]').first(), { after: 1500 });
    await a.to('#askBody', { fx: 0.5, fy: 0.7 }); await a.wait(1000);
  }],
  // a month in and out, by type and by day
  month: [async a => { await go(a, 'overview'); await a.scroll('#monthCard', 230); }, async a => {
    await a.to('#monthCard', { fx: 0.5, fy: 0.45 }); await a.wait(1100);
    await a.click('#monthCard .mc-view label:has(input[value="day"])', { after: 1600 });
    await a.page.mouse.wheel(0, 260); await a.wait(1300);
  }],
  // who paid what: money you lent, or paid for someone
  people: [async a => { await go(a, 'people'); await a.scroll('#ppAmt', 260); }, async a => {
    await a.click('label:has(input[name="ppDir"][value="gave"])', { after: 400 });
    await a.click('#ppWho', { after: 500 });
    await a.click(a.page.locator('.sel2-opt', { hasText: 'Lena' }).first(), { after: 400 });
    await a.type('#ppAmt', '85');
    await a.type('#ppNote', 'Concert tickets');
    await a.click('[data-action="people-add-entry"]', { after: 1500 });
  }],
  // your own charts, written as a query
  dashboards: [async a => { await go(a, 'dashboards'); }, async a => {
    await a.click(a.page.locator('[data-action="db-add"]').first(), { after: 900 });
    await a.type('#qbTitle', 'Where the money goes, next 12 months');
    await a.click('#qbFormBody label:has(input[name="qbType"][value="donut"])', { after: 1100 });
    await a.to('#qbQuery'); await a.wait(1300);
    await a.click('#qbSave', { after: 1500 });
  }],
  // a password that encrypts the plan; locked, it shows nothing
  secure: [async a => { await go(a, 'settings'); await a.scroll('#lockCard', 200); }, async a => {
    await a.type('#lk-new', 'maple orbit lantern velvet');
    await a.type('#lk-rep', 'maple orbit lantern velvet');
    await a.click('[data-action="lock-set"]', { after: 1200 });
    await a.click('#rcOk', { after: 500 });
    await a.click('#askYes', { after: 1000 });
    // the demo is a file on disk: the app says it isn't saved into that file yet (OK)
    if (await a.page.isVisible('#askDlg[open] #askYes')) await a.click('#askYes', { after: 600 });
    await a.scroll('#lockCard', 236); await a.to('#lockCard', { fx: 0.4, fy: 0.3 }); await a.wait(1300);
    await a.click('#lockBtn', { after: 1300 });
    await a.type('#unlockPw', 'maple orbit lantern velvet'); await a.wait(1600);
  }],
};

const want = process.argv.slice(2);
if (!want.length || want.includes('hero')) hero();
for (const [name, [setup, show]] of Object.entries(CLIPS)) {
  if (want.length && !want.includes(name) && !want.includes('clips')) continue;
  for (const theme of ['light', 'dark']) await record(name, theme, setup, show);
}
