// QA 2026-12-14 layout batch (items 8, 19, 20, 21, 28, 32, 37): the logic that was touched (main list column, stage-strip reveal, header notebook button) and CSS guards for the rest.
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('./helpers/harness.js');
const { findAll } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const { makeVersionDoc } = require('./helpers/fixtures.js');

const css = (f) => fs.readFileSync(path.join(__dirname, '..', 'css', f), 'utf8');
const bare = (f) => css(f).replace(/\/\*[\s\S]*?\*\//g, '');

function lum(hex) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const ratio = (a, b) => { const x = lum(a); const y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const tokenValues = (name) => [...css('app.css').matchAll(new RegExp('--' + name + ':\\s*(#[0-9a-fA-F]{6})', 'g'))].map((m) => m[1]);

async function openVersion() {
  const app = await H.bootSignedIn();
  app.win.setTimeout = () => 0;
  app.mem.put('versions/ver_qa.json', JSON.stringify(makeVersionDoc()));
  await app.VT.ui.app.ctx.nav('version', { file: 'ver_qa.json' });
  await H.flush();
  return app;
}

test('mainColumnKey (QA 37): the type\'s main column, else the first text column, else none', async () => {
  const LW = (await H.bootSignedIn()).VT.ui.listWidget;
  assert.strictEqual(LW.mainColumnKey([{ key: 'a', kind: 'date' }, { key: 'b', kind: 'text', main: true }, { key: 'c', kind: 'text' }]), 'b');
  assert.strictEqual(LW.mainColumnKey([{ key: 'a', kind: 'number' }, { key: 'b', kind: 'text' }, { key: 'c', kind: 'text' }]), 'b', 'list_table columns have no main flag');
  assert.strictEqual(LW.mainColumnKey([{ key: 'a', kind: 'date' }]), null);
  assert.strictEqual(LW.mainColumnKey([]), null);
});

test('stage strip (QA 21): picking a stage scrolls the strip to it, only when the strip really scrolls', async () => {
  const app = await openVersion();
  const steps = findAll(app.$('view'), (n) => n.tag === 'button' && /\bpipe-step\b/.test(n.className));
  assert.ok(steps.length >= 2);
  const list = steps[0].parent.parent;
  const calls = [];
  steps.forEach((s, i) => { s.scrollIntoView = (o) => calls.push([i, o]); });
  list.scrollWidth = 100; list.clientWidth = 100; // fits: nothing to do
  steps[1].click(); await H.flush();
  assert.strictEqual(calls.length, 0);
  list.scrollWidth = 900;
  steps[0].click(); await H.flush();
  assert.strictEqual(JSON.stringify(calls), JSON.stringify([[0, { inline: 'center', block: 'nearest' }]])); // the options object comes from the app's realm
});

test('header notebook button (QA 21): present with a name, opens the notebook, and is hidden by css above 1000px', async () => {
  const app = await openVersion();
  const btn = findAll(app.$('view'), (n) => n.tag === 'button' && /\bvh-notebook-btn\b/.test(n.className))[0];
  assert.ok(btn, 'button in the header actions');
  assert.strictEqual(btn.attrs['aria-label'], 'מחברת צוות');
  const handle = findAll(app.$('view'), (n) => n.tag === 'button' && /\bsidedrawer-handle\b/.test(n.className))[0];
  assert.ok(!/is-open/.test(handle.className));
  btn.click(); await H.flush();
  assert.match(handle.className, /is-open/, 'the notebook opened');
  const v = bare('version.css');
  assert.match(v, /\.vh-notebook-btn\s*\{\s*display:\s*none;?\s*\}/);
  assert.match(v, /@media \(max-width: 999px\)\s*\{[^}]*\.sidedrawer-handle\s*\{\s*display:\s*none;?\s*\}[^}]*\.vh-notebook-btn\s*\{\s*display:\s*inline-flex/);
});

test('docking breakpoint (QA 19) is 1500px in the script, the sheet margin, the save bar and the overlay rule', async () => {
  const js = fs.readFileSync(path.join(__dirname, '..', 'js', 'ui', 'sideDrawer.js'), 'utf8');
  assert.match(js, /NARROW_BELOW = 1500;/);
  assert.match(bare('shell.css'), /@media \(max-width: 1499px\) \{ \.sheet-host \{ margin-left/);
  assert.match(bare('app.css'), /@media \(min-width: 1500px\) \{ \.savebar \{ left: calc/);
  assert.match(bare('version.css'), /@media \(max-width: 1499px\)/);
  assert.doesNotMatch(bare('shell.css') + bare('app.css') + bare('version.css'), /1199px|min-width: 1200px/);
});

test('sheet room under a shown save bar (QA 20): padding-bottom rule for one bar and for stacked permissions bars', () => {
  const s = bare('shell.css');
  assert.match(s, /\.sheet-host:has\(\.savebar:not\(\[hidden\]\):not\(\.savebar-inline\)\)\s*\{\s*padding-bottom:\s*var\(--savebar-room\)/);
  assert.match(s, /--savebar-room:\s*calc\(54px \+ var\(--sp-5\)/);
  assert.match(s, /~ \.savebar:not\(\[hidden\]\) ~ \.savebar:not\(\[hidden\]\)\)\s*\{\s*padding-bottom:\s*calc\(var\(--savebar-room\) \+ 124px\)/);
});

test('list table (QA 8, 37): scrolls inside its field, sticky actions column, wide main column', () => {
  const f = bare('fields.css');
  assert.match(f, /\.lw-screen > \.table-wrap\s*\{\s*overflow-x:\s*auto/);
  assert.match(f, /\.lw-table td\.lw-actions, \.lw-table th\.lw-actions\s*\{\s*position:\s*sticky;\s*inset-inline-end:\s*0/);
  assert.match(f, /\.lw-table td\.lw-main, \.lw-table th\.lw-main\s*\{\s*width:\s*60%/);
});

test('menu (QA 28) is as wide as its longest item', () => {
  const a = bare('app.css');
  assert.match(a, /\.menu, \.user-menu\s*\{[^}]*width:\s*max-content/);
  assert.match(a, /\.menu-item\s*\{[^}]*white-space:\s*nowrap/);
});

test('--c-faint (QA 32) reaches 4.5:1 on the sheet in the light and both dark themes', () => {
  const [light, darkAuto, darkForced] = tokenValues('c-faint');
  const surfaces = tokenValues('c-surface');
  assert.ok(light && darkAuto && darkForced && surfaces.length >= 3);
  assert.ok(ratio(light, surfaces[0]) >= 4.5, 'light: ' + ratio(light, surfaces[0]).toFixed(2));
  assert.ok(ratio(darkAuto, surfaces[1]) >= 4.5, 'dark (auto): ' + ratio(darkAuto, surfaces[1]).toFixed(2));
  assert.ok(ratio(darkForced, surfaces[2]) >= 4.5, 'dark (forced): ' + ratio(darkForced, surfaces[2]).toFixed(2));
});
