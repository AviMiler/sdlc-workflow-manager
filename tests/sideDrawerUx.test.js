// Tests for the side drawer UX (SPEC 5.3ב/5.3ג, 2026-12-07): handle badges and active state, header (version name + close), segmented tabs, empty states (add button only when allowed), back to the list from an opened linked screen, row actions reachable by keyboard, and the clamped, remembered resize. Presentation only: no data is written.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText, fire } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const { bootSignedIn, flush, click } = H;
const { makeVersionDoc, DANA, T0 } = require('./helpers/fixtures.js');
const E = require('../js/core/elements.js');

const PRODUCT = { id: 'prd_test0001', name: 'גבייה', hidden: false };
const VFILE = 'ver_test.json';
const cls = (n, c) => String(n.className).split(' ').indexOf(c) !== -1;
const ofClass = (root, c) => findAll(root, (n) => n.nodeType === 1 && cls(n, c));
const scr = (name) => E.newElement({ hidden: false, order: 10, name, url: 'https://a.b/' + encodeURIComponent(name) }, DANA, T0);
const list = (name) => Object.assign(E.newElement({ name, type: 'list_text', config: {}, hidden: false, order: 10 }, DANA, T0), { entries: {} });

async function open(extra, opts) {
  const app = await bootSignedIn();
  app.ctx = app.VT.ui.app.ctx;
  app.ctx.settings.products.list.push(PRODUCT);
  if (opts && opts.readOnly) app.ctx.readOnly = true;
  const track = app.ctx.trackSession;
  app.ctx.trackSession = (s) => { app.session = s; return track(s); };
  const doc = makeVersionDoc();
  doc.meta.productId.value = PRODUCT.id;
  Object.assign(doc, extra || {});
  app.mem.put('versions/' + VFILE, JSON.stringify(doc));
  await app.ctx.nav('version', { file: VFILE });
  await flush();
  return app;
}

const view = (app) => app.$('view');
const handle = (app) => ofClass(view(app), 'sidedrawer-handle')[0];
const drawer = (app) => ofClass(view(app), 'sidedrawer')[0];
const grip = (app) => ofClass(drawer(app), 'sidedrawer-grip')[0];
const panelOf = (app, c) => ofClass(view(app), c)[0];
const tab = (app, label) => findAll(drawer(app), (n) => n.attrs.role === 'tab' && textOf(n).trim().indexOf(label) === 0)[0];
const SD = { MIN_WIDTH: 360, MAX_WIDTH: 960, DEFAULT_WIDTH: 560 }; // the drawer's documented limits
const widthPx = (app) => parseInt(drawer(app).style.width, 10);

test('the handle shows a count badge per tab (visible lists and linked screens only), an icon and the title', async () => {
  const app = await open({ sideLists: { lst_aaaaaaaa: list('א'), lst_bbbbbbbb: list('ב') }, linkedScreens: { scr_aaaaaaaa: scr('קופה') } });
  const badges = ofClass(handle(app), 'sidedrawer-count');
  assert.deepStrictEqual(badges.map((b) => [b.dataset.tab, textOf(b)]), [['sidelists', '2'], ['screens', '1']]);
  assert.ok(findAll(handle(app), (n) => cls(n, 'icon')).length === 1, 'icon');
  assert.ok(textOf(ofClass(handle(app), 'sidedrawer-handle-title')[0]).length > 0, 'title');
  assert.match(handle(app).attrs['aria-label'], /רשימות צד \(2\) · מסכים מקושרים \(1\)/, 'screen readers get the counts');
});

test('the handle has a clear active state while the drawer is open and sits at the drawer edge', async () => {
  const app = await open();
  assert.ok(!cls(handle(app), 'is-open'));
  assert.strictEqual(handle(app).style.left, '');
  click(handle(app));
  assert.ok(cls(handle(app), 'is-open'));
  assert.strictEqual(handle(app).attrs['aria-expanded'], 'true');
  assert.strictEqual(handle(app).style.left, widthPx(app) + 'px');
  click(handle(app));
  assert.ok(!cls(handle(app), 'is-open'));
  assert.strictEqual(handle(app).style.left, '');
});

test('the header shows the version name and a close button; the tabs are a segmented control', async () => {
  const app = await open();
  click(handle(app));
  const name = app.session.working.meta.name.value;
  const ver = app.session.working.meta.versionNumber.value;
  assert.ok(name, 'fixture has a version name');
  assert.strictEqual(textOf(ofClass(drawer(app), 'sidedrawer-title')[0]).trim(), [name, ver].filter(Boolean).join(' '));
  assert.ok(byText(drawer(app), 'button', 'סגירה'));
  const tabs = ofClass(drawer(app), 'sidedrawer-tabs')[0];
  assert.ok(cls(tabs, 'seg') && tabs.attrs.role === 'tablist');
  assert.ok(findAll(tabs, (n) => n.attrs.role === 'tab').every((t) => cls(t, 'seg-btn')));
  assert.ok(cls(tab(app, 'רשימות צד'), 'is-active'));
  click(tab(app, 'מסכים מקושרים'));
  assert.ok(cls(tab(app, 'מסכים מקושרים'), 'is-active') && !cls(tab(app, 'רשימות צד'), 'is-active'));
});

test('empty states explain and offer a primary "הוסף" button that opens the add form', async () => {
  const app = await open();
  click(handle(app));
  const sl = panelOf(app, 'sidelists-panel');
  assert.match(textOf(sl), /אין רשימות צד/);
  const add = byText(sl, 'button', 'הוסף');
  assert.ok(add && cls(add, 'btn-primary'));
  click(add);
  assert.ok(ofClass(sl, 'sidelists-form').length === 1, 'the add form opened');
  click(tab(app, 'מסכים מקושרים'));
  const sc = panelOf(app, 'screens-panel');
  assert.match(textOf(sc), /אין מסכים מקושרים/);
  click(byText(sc, 'button', 'הוסף'));
  assert.ok(ofClass(sc, 'screens-form').length === 1);
});

test('read-only users see the empty-state explanation but no "הוסף" button', async () => {
  const app = await open(null, { readOnly: true });
  click(handle(app));
  assert.match(textOf(panelOf(app, 'sidelists-panel')), /אין רשימות צד/);
  assert.match(textOf(panelOf(app, 'screens-panel')), /אין מסכים מקושרים/);
  assert.strictEqual(byText(drawer(app), 'button', 'הוסף'), undefined);
});

test('a chosen screen opens inside the drawer with "חזרה לרשימה"; going back returns to the list and drops the frame; full screen and new window are prominent', async () => {
  const app = await open({ linkedScreens: { scr_aaaaaaaa: scr('קופה') } });
  click(handle(app));
  click(tab(app, 'מסכים מקושרים'));
  const sc = panelOf(app, 'screens-panel');
  const listView = ofClass(sc, 'screens-list-view')[0];
  const viewerView = ofClass(sc, 'screens-viewer-view')[0];
  assert.strictEqual(listView.hidden, false);
  assert.strictEqual(viewerView.hidden, true);
  click(byText(ofClass(sc, 'screens-row')[0], 'button', 'קופה'));
  assert.strictEqual(listView.hidden, true);
  assert.strictEqual(viewerView.hidden, false);
  assert.strictEqual(findAll(sc, (n) => n.tag === 'iframe').length, 1);
  assert.ok(cls(byText(sc, 'button', 'מסך מלא'), 'btn-primary'), 'full screen is a primary button');
  const newWin = findAll(sc, (n) => cls(n, 'embed-open'))[0];
  assert.ok(cls(newWin, 'btn') && /פתח בחלון חדש/.test(textOf(newWin)));
  click(byText(sc, 'button', 'חזרה לרשימה'));
  assert.strictEqual(listView.hidden, false);
  assert.strictEqual(viewerView.hidden, true);
  assert.strictEqual(findAll(sc, (n) => n.tag === 'iframe').length, 0);
});

test('row actions stay in the DOM and focusable (revealed by hover and focus-within in CSS, never display:none)', async () => {
  const app = await open({ linkedScreens: { scr_aaaaaaaa: scr('קופה') } });
  click(handle(app));
  click(tab(app, 'מסכים מקושרים'));
  const row = ofClass(panelOf(app, 'screens-panel'), 'screens-row')[0];
  const actions = ofClass(row, 'screens-actions')[0];
  assert.ok(cls(actions, 'row-hover-actions'));
  assert.ok(byText(actions, 'button', 'עריכה') && byText(actions, 'button', 'הסתרה'));
  assert.ok(!actions.hidden);
  const css = require('node:fs').readFileSync(require('node:path').join(__dirname, '../css/version.css'), 'utf8');
  assert.match(css, /\.screens-row:focus-within \.row-hover-actions/);
  assert.match(css, /\.screens-row:hover \.row-hover-actions/);
  assert.doesNotMatch(css.slice(css.indexOf('.row-hover-actions,')), /^[^}]*display:\s*none/);
});

test('clampWidth keeps the width between the minimum and the smaller of the maximum and 90% of the window', async () => {
  const SD = (await bootSignedIn()).VT.ui.sideDrawer; // the real module, with its exported limits
  assert.strictEqual(SD.clampWidth(10, 1600), SD.MIN_WIDTH);
  assert.strictEqual(SD.clampWidth(5000, 3000), SD.MAX_WIDTH);
  assert.strictEqual(SD.clampWidth(700, 1600), 700);
  assert.strictEqual(SD.clampWidth(900, 800), 720, '90% of a narrow window');
  assert.strictEqual(SD.clampWidth(NaN, 1600), SD.DEFAULT_WIDTH);
  assert.strictEqual(SD.clampWidth(500, 300), 270, 'a very narrow window wins over the minimum');
});

test('dragging the grip resizes within the clamp and remembers the width; the next drawer starts with it', async () => {
  const app = await open();
  click(handle(app));
  fire(grip(app), 'pointerdown', { clientX: 560 });
  fire(app.doc, 'pointermove', { clientX: 700 });
  assert.strictEqual(widthPx(app), 700);
  assert.strictEqual(handle(app).style.left, '700px', 'the open handle follows the edge');
  fire(app.doc, 'pointermove', { clientX: 5000 });
  assert.strictEqual(widthPx(app), SD.MAX_WIDTH);
  fire(app.doc, 'pointermove', { clientX: 20 });
  assert.strictEqual(widthPx(app), SD.MIN_WIDTH);
  fire(app.doc, 'pointermove', { clientX: 640 });
  fire(app.doc, 'pointerup', {});
  assert.strictEqual(app.win.localStorage.getItem('vt.drawerWidth'), '640');
  fire(app.doc, 'pointermove', { clientX: 900 });
  assert.strictEqual(widthPx(app), 640, 'the drag ended: the pointer listeners are gone');
  await app.ctx.nav('version', { file: VFILE }); // rebuilt form
  await flush();
  assert.strictEqual(widthPx(app), 640);
});

test('the grip is a keyboard-operable separator: arrow keys resize in clamped steps', async () => {
  const app = await open();
  click(handle(app));
  assert.strictEqual(grip(app).attrs.role, 'separator');
  const start = widthPx(app);
  fire(grip(app), 'keydown', { key: 'ArrowRight' });
  assert.strictEqual(widthPx(app), start + 24);
  for (let i = 0; i < 60; i++) fire(grip(app), 'keydown', { key: 'ArrowLeft' });
  assert.strictEqual(widthPx(app), SD.MIN_WIDTH);
  assert.strictEqual(app.win.localStorage.getItem('vt.drawerWidth'), String(SD.MIN_WIDTH));
});

test('a stored width outside the clamp is corrected when the drawer is built', async () => {
  const app = await bootSignedIn();
  app.win.localStorage.setItem('vt.drawerWidth', '99999');
  app.ctx = app.VT.ui.app.ctx;
  app.ctx.settings.products.list.push(PRODUCT);
  const doc = makeVersionDoc();
  doc.meta.productId.value = PRODUCT.id;
  app.mem.put('versions/' + VFILE, JSON.stringify(doc));
  await app.ctx.nav('version', { file: VFILE });
  await flush();
  assert.strictEqual(widthPx(app), SD.MAX_WIDTH);
});

test('a window resize re-clamps the drawer width without changing the remembered width; widening restores it', async () => {
  const app = await bootSignedIn();
  app.win.innerWidth = 1600;
  app.win.localStorage.setItem('vt.drawerWidth', '640');
  app.ctx = app.VT.ui.app.ctx;
  app.ctx.settings.products.list.push(PRODUCT);
  const doc = makeVersionDoc();
  doc.meta.productId.value = PRODUCT.id;
  app.mem.put('versions/' + VFILE, JSON.stringify(doc));
  await app.ctx.nav('version', { file: VFILE });
  await flush();
  assert.strictEqual(widthPx(app), 640);
  const resize = () => (app.handlers.resize || []).forEach((fn) => fn());
  app.win.innerWidth = 500;
  resize();
  assert.strictEqual(widthPx(app), app.VT.ui.sideDrawer.clampWidth(640, 500));
  assert.ok(widthPx(app) < 640);
  assert.strictEqual(app.win.localStorage.getItem('vt.drawerWidth'), '640');
  app.win.innerWidth = 1600;
  resize();
  assert.strictEqual(widthPx(app), 640);
});
