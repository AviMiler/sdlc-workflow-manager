// CSS lint (SPEC 5.10): no raw colors outside the token definitions in css/app.css, no raw border-radius / font-size / spacing literals where a token exists.
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('./helpers/harness.js');

const DIR = path.join(__dirname, '..', 'css');
const FILES = fs.readdirSync(DIR).filter((f) => f.endsWith('.css'));
const COLOR = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;
const TOKEN_DEF = /^\s*--[\w-]+\s*:/; // a custom-property definition (tokens, icon data URIs)
const DOCUMENTED_EXCEPTIONS = []; // "<file>:<trimmed line>" entries, each with a reason; empty on purpose
const lines = (f) => fs.readFileSync(path.join(DIR, f), 'utf8').split('\n').map((text, i) => ({ f, n: i + 1, text }));
const noComment = (s) => s.replace(/\/\*.*?\*\//g, '');

test('css files use raw colors only inside custom-property (token) definitions', () => {
  const bad = [];
  FILES.forEach((f) => lines(f).forEach((l) => {
    const t = noComment(l.text);
    if (!COLOR.test(t.replace(/url\("data:[^)]*\)/g, ''))) return;
    if (TOKEN_DEF.test(t) && f === 'app.css') return;
    if (DOCUMENTED_EXCEPTIONS.indexOf(f + ':' + l.text.trim()) !== -1) return;
    bad.push(f + ':' + l.n + ' ' + l.text.trim());
  }));
  assert.deepStrictEqual(bad, []);
});

test('no raw pixel radius, and no raw font-size px (tokens: --radius*, --fs-*), outside app.css token definitions and print.css', () => {
  const bad = [];
  FILES.filter((f) => f !== 'print.css').forEach((f) => lines(f).forEach((l) => {
    const t = noComment(l.text);
    if (TOKEN_DEF.test(t)) return;
    if (/border-radius:\s*[1-9]\d*px|(^|[\s;{])font-size:\s*\d+px/.test(t)) bad.push(f + ':' + l.n + ' ' + l.text.trim());
  }));
  assert.deepStrictEqual(bad, []);
});

test('padding / margin / gap use spacing tokens for every on-grid value (4 8 12 16 20 24 32 40 and the half steps 2 6 10 14)', () => {
  const bad = [];
  FILES.filter((f) => f !== 'print.css').forEach((f) => lines(f).forEach((l) => {
    const t = noComment(l.text);
    if (TOKEN_DEF.test(t)) return;
    const re = /(?:^|[\s;{])(?:padding|margin|gap|row-gap|column-gap)[a-z-]*\s*:\s*([^;}]*)/g;
    let m;
    while ((m = re.exec(t))) if (/(^|\s)(2|4|6|8|10|12|14|16|20|24|32|40)px(?=\s|$)/.test(m[1])) bad.push(f + ':' + l.n + ' ' + l.text.trim());
  }));
  assert.deepStrictEqual(bad, []);
});

// ---------- print.css (every stage prints, chrome does not) ----------
/** @returns {{sel:string[], body:string}[]} the rules inside print.css's @media print block (comments stripped) */
function printRules() {
  const text = fs.readFileSync(path.join(DIR, 'print.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const at = text.indexOf('@media print');
  assert.ok(at !== -1, 'print.css has an @media print block');
  const rules = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  re.lastIndex = text.indexOf('{', at) + 1;
  while ((m = re.exec(text))) rules.push({ sel: m[1].split(',').map((s) => s.trim().replace(/\s+/g, ' ')), body: m[2].replace(/\s+/g, ' ') });
  return rules;
}

test('print.css: a rule for .stage[hidden] forces display:block !important, so hidden stages still print', () => {
  const rule = printRules().find((r) => r.sel.includes('.stage[hidden]'));
  assert.ok(rule, 'a print rule lists .stage[hidden]');
  assert.match(rule.body, /(^|;|\s)display:\s*block\s*!important/);
});

test('print.css: the on-screen chrome is display:none !important (every class is emitted by the JS or tracker.html)', () => {
  const hiding = printRules().filter((r) => /(^|;|\s)display:\s*none\s*!important/.test(r.body)).flatMap((r) => r.sel);
  ['.rail', '.pipe', '.stage-pager', '.vh-drawer-wrap', '.drawer-scrim', '.palette-scrim', '.team-host', '.structure-host', '.savebar', '.vh-actions']
    .forEach((c) => assert.ok(hiding.includes(c), c + ' is hidden in print'));
});

// ---------- the docked team notebook (--sidedrawer-w, .savebar-inline) ----------
const cssText = (f) => fs.readFileSync(path.join(DIR, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

test('print: the notebook (handle, pane and its inline save footer) is hidden and the docked sheet margin is reset, so the printout never reserves room for the pane', () => {
  const rules = printRules();
  const hiding = rules.filter((r) => /display:\s*none\s*!important/.test(r.body)).flatMap((r) => r.sel);
  ['.sidedrawer-root', '.sidedrawer', '.sidedrawer-handle', '.savebar'].forEach((c) => assert.ok(hiding.includes(c), c + ' is hidden in print (.savebar-inline is a .savebar)'));
  const sheet = rules.find((r) => r.sel.includes('.sheet-host'));
  assert.match(sheet.body, /(^|;|\s)margin:\s*0\s*;/, 'print.css (loaded after shell.css) resets the margin the docking adds');
  assert.ok(fs.readFileSync(path.join(__dirname, '..', 'tracker.html'), 'utf8').indexOf('css/print.css') > fs.readFileSync(path.join(__dirname, '..', 'tracker.html'), 'utf8').indexOf('css/shell.css'));
});

test('docking is a wide-window rule: the sheet margin-left that uses --sidedrawer-w comes before the narrow-screen margin shorthand (which wins under 1200px, so the pane overlays)', () => {
  const shell = cssText('shell.css');
  const dock = shell.indexOf('--sidedrawer-w');
  const overlay = shell.indexOf('@media (max-width: 1199px) { .sheet-host { margin-left: var(--sheet-gap); } }');
  const narrow = shell.indexOf('@media (max-width: 900px)');
  const narrowSheet = shell.indexOf('.sheet-host { margin:', narrow);
  assert.ok(dock !== -1 && overlay > dock && narrowSheet > narrow, 'docking margin first, then the overlay reset (under 1200px) and the rail-strip reset (under 900px)');
  assert.match(cssText('version.css'), /@media \(max-width: 1199px\)\s*\{[^}]*\.sidedrawer\s*\{[^}]*z-index:\s*75/, 'narrow: the pane overlays above the floating save bar (z-index 70)');
});

test('the inline save footer is in the flow and light (not the floating graphite pill), and the pane is a card aligned with the sheet gap', () => {
  const v = cssText('version.css');
  assert.match(v, /\.savebar\.savebar-inline\s*\{[^}]*position:\s*static[^}]*border-top:/);
  assert.match(v, /\.sidedrawer\s*\{[^}]*top:\s*var\(--sheet-gap\)[^}]*bottom:\s*var\(--sheet-gap\)[^}]*left:\s*var\(--sheet-gap\)[^}]*border-radius:\s*var\(--radius-xl\)/);
});

// ---------- narrow containers: nothing may overflow when the sheet or the notebook pane is narrow ----------

test('link widget: the url text and the compact actions sit on ONE line (no wrap), the text shrinks with an ellipsis, the actions never shrink', () => {
  const f = cssText('fields.css');
  assert.match(f, /\.link-widget\s*\{[^}]*display:\s*flex[^}]*min-width:\s*0/);
  assert.doesNotMatch(f, /\.link-view\s*\{[^}]*flex-wrap:\s*wrap/, 'the view pane (url + העתק + שינוי) does not wrap');
  assert.match(f, /\.link-text\s*\{[^}]*min-width:\s*0[^}]*text-overflow:\s*ellipsis[^}]*white-space:\s*nowrap/);
  assert.match(f, /\.link-copy,\s*\.link-change\s*\{[^}]*flex:\s*none[^}]*white-space:\s*nowrap/);
  assert.match(f, /\.lw-add[^{]*\{[^}]*white-space:\s*nowrap/, '"הוספת שורה" keeps its size');
});

test('team, structure and version layouts react to the container they are in (a docked notebook narrows the sheet, not the window)', () => {
  const v = cssText('version.css');
  const b = cssText('builder.css');
  const shell = cssText('shell.css');
  assert.match(shell, /\.sheet-host\s*\{[^}]*container:\s*sheet\s*\/\s*inline-size/);
  assert.match(v, /@container sheet \(max-width: 900px\)\s*\{\s*\.vbody\s*\{\s*grid-template-columns:\s*minmax\(0, 1fr\)/);
  assert.match(v, /\.team-roles\s*\{[^}]*container-type:\s*inline-size/);
  assert.match(v, /@container \(max-width: 640px\)\s*\{\s*\.team-head\s*\{[^}]*\}\s*\.team-row\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\)/);
  assert.match(v, /\.team-user\s*\{[^}]*max-width:\s*100%[^}]*min-width:\s*0/);
  assert.match(v, /\.team-user-name\s*\{[^}]*text-overflow:\s*ellipsis/);
  assert.match(b, /\.structure-editor\s*\{[^}]*container-type:\s*inline-size/);
  assert.match(b, /@container \(max-width: 1000px\)\s*\{[^}]*\.builder\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\) minmax\(300px, 340px\)/);
  assert.match(b, /@container \(max-width: 760px\)/);
  assert.doesNotMatch(b, /@media \((?:min|max)-width: (?:1180|1181|760)px\)/, 'the builder breakpoints are container based now');
});

// ---------- one screen tall: the page never scrolls, the sheet does ----------
const rule = (css, sel) => { const m = css.match(new RegExp('(?:^|\\})\\s*' + sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}')); return m ? m[1] : ''; };

test('the page does not scroll: body is one screen tall with overflow hidden and .sheet-host scrolls inside (vh with a dvh override)', () => {
  const shell = cssText('shell.css');
  assert.match(rule(shell, 'body'), /height:\s*100vh;\s*height:\s*100dvh;\s*overflow:\s*hidden/);
  const sheet = rule(shell, '.sheet-host');
  assert.match(sheet, /height:\s*var\(--sheet-h\)/);
  assert.match(sheet, /overflow:\s*auto/);
  assert.match(sheet, /overscroll-behavior:\s*contain/);
  assert.doesNotMatch(sheet, /min-height/);
  assert.match(shell, /:root\s*\{\s*--sheet-h:\s*calc\(100vh - 2 \* var\(--sheet-gap\)\)/);
  assert.match(shell, /@supports \(height: 100dvh\)\s*\{\s*:root\s*\{\s*--sheet-h:\s*calc\(100dvh - 2 \* var\(--sheet-gap\)\)/);
  assert.match(shell, /body:has\(#topbar:empty\) \.sheet-host\s*\{[^}]*height:\s*100vh;\s*height:\s*100dvh/, 'sign-in screen: full-height sheet, no chrome');
  assert.match(rule(shell, '.pick-screen'), /height:\s*100vh;\s*height:\s*100dvh;\s*overflow-y:\s*auto/, 'the folder screen scrolls inside itself');
});

test('narrow screens: body is a flex column, the rail keeps its size and the sheet takes the rest (flex:1) and scrolls itself', () => {
  const shell = cssText('shell.css');
  const narrow = shell.slice(shell.indexOf('@media (max-width: 900px)'));
  assert.match(narrow, /body\s*\{[^}]*display:\s*flex;\s*flex-direction:\s*column/);
  assert.match(narrow, /\.rail\s*\{[^}]*flex:\s*none/);
  assert.match(narrow, /\.sheet-host \{ margin:[^}]*min-height:\s*0;[^}]*height:\s*auto;[^}]*flex:\s*1 1 0/);
});

test('print overrides the one-screen layout with !important so the whole content prints un-clipped', () => {
  const rules = printRules();
  const page = rules.find((r) => r.sel.includes('html') && /overflow:\s*visible\s*!important/.test(r.body));
  assert.ok(page && page.sel.includes('body'), 'html, body are un-clipped in print');
  assert.match(page.body, /height:\s*auto\s*!important/);
  assert.match(page.body, /display:\s*block\s*!important/);
  const sheet = rules.find((r) => r.sel.includes('.sheet-host'));
  ['height:\\s*auto', 'max-height:\\s*none', 'overflow:\\s*visible', 'flex:\\s*none'].forEach((p) => assert.match(sheet.body, new RegExp(p + '\\s*!important')));
});

test('heights that used to follow the window now follow the sheet (--sheet-h); the type palette modal lives outside the sheet and keeps the window height', () => {
  assert.doesNotMatch(cssText('permissions.css'), /100vh/);
  const b = cssText('builder.css');
  assert.match(b, /\.b-outline, \.b-inspector\s*\{[^}]*max-height:\s*calc\(var\(--sheet-h\) - var\(--sp-8\)\)/);
  assert.match(b, /\.builder\s*\{\s*height:\s*calc\(var\(--sheet-h\) - var\(--builder-chrome\)\)/);
  assert.match(cssText('permissions.css'), /\.perm-roles-list\s*\{[^}]*max-height:\s*calc\(var\(--sheet-h\)/);
  assert.match(b, /\.type-palette\s*\{[^}]*100vh/);
});

test('QA 6: read-only list tables wrap long text (scoped to .ro-table); the dashboard grid cells stay nowrap', () => {
  const v = cssText('version.css');
  const m = v.match(/table\.data\.ro-table th, table\.data\.ro-table td\s*\{([^}]*)\}/);
  assert.ok(m, 'a rule scoped to the read-only list table');
  assert.match(m[1], /white-space:\s*normal/);
  assert.match(m[1], /overflow-wrap:\s*anywhere/);
  assert.match(cssText('grid.css'), /table\.data th, table\.data td\s*\{[^}]*white-space:\s*nowrap/);
});
