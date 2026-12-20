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
  app.win.innerWidth = 2400; // a wide window: the docked pane may be up to 40% of it (960 = MAX_WIDTH)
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

test('the handle is titled "מחברת צוות" with an icon and carries no counters: no badges, no digits in its name or in the tab labels', async () => {
  const app = await open({ sideLists: { lst_aaaaaaaa: list('א'), lst_bbbbbbbb: list('ב') }, linkedScreens: { scr_aaaaaaaa: scr('קופה') } });
  assert.strictEqual(textOf(ofClass(handle(app), 'sidedrawer-handle-title')[0]).trim(), 'מחברת צוות');
  assert.ok(findAll(handle(app), (n) => cls(n, 'icon')).length === 1, 'icon');
  assert.strictEqual(ofClass(view(app), 'sidedrawer-count').length, 0, 'no count badge');
  assert.strictEqual(handle(app).attrs['aria-label'], 'מחברת צוות');
  assert.doesNotMatch(textOf(handle(app)), /\d/);
  const labels = findAll(drawer(app), (n) => n.attrs.role === 'tab').map((t) => textOf(t).trim());
  assert.deepStrictEqual(labels, ['רשימות', 'מסכים'], 'tab labels without counts');
});

test('nothing the user reads or hears calls the notebook a "מגירה": it is a "חלונית" / "פאנל"', async () => {
  const app = await open();
  const texts = findAll(view(app), (n) => n.nodeType === 1).map((n) => [textOf(n), n.attrs['aria-label'] || '', n.attrs.title || '', n.attrs['aria-description'] || ''].join(' '));
  assert.ok(texts.every((t) => t.indexOf('מגירה') === -1 && t.indexOf('מגירת') === -1));
});

test('opening the notebook docks the page: --sidedrawer-w is set on the root to the pane width, follows a resize, and is removed on close and when the form is left', async () => {
  const app = await open();
  const root = app.doc.documentElement.style;
  assert.strictEqual(root.getPropertyValue('--sidedrawer-w'), '', 'closed: the page has its full width');
  click(handle(app));
  assert.strictEqual(root.getPropertyValue('--sidedrawer-w'), widthPx(app) + 'px');
  assert.strictEqual(root.getPropertyValue('--sidedrawer-open'), '1', 'css adds a second sheet gap only while the pane is open');
  fire(grip(app), 'pointerdown', { clientX: 560 });
  fire(app.doc, 'pointermove', { clientX: 700 });
  assert.strictEqual(root.getPropertyValue('--sidedrawer-w'), '700px', 'a drag moves the page edge too');
  fire(app.doc, 'pointerup', {});
  fire(grip(app), 'keydown', { key: 'ArrowLeft' });
  assert.strictEqual(root.getPropertyValue('--sidedrawer-w'), '676px', 'so do the arrow keys');
  click(handle(app));
  assert.strictEqual(root.getPropertyValue('--sidedrawer-w'), '', 'closed again');
  assert.strictEqual(root.getPropertyValue('--sidedrawer-open'), '');
  click(handle(app));
  assert.ok(root.getPropertyValue('--sidedrawer-w') !== '');
  await app.ctx.nav('dashboard');
  await flush();
  assert.strictEqual(root.getPropertyValue('--sidedrawer-w'), '', 'leaving the version cleans up an open pane');
});

test('a window resize keeps the docked width in sync with the clamped pane', async () => {
  const app = await open();
  app.win.innerWidth = 1600;
  app.win.localStorage.setItem('vt.drawerWidth', '640');
  await app.ctx.nav('version', { file: VFILE });
  await flush();
  click(handle(app));
  const root = app.doc.documentElement.style;
  assert.strictEqual(root.getPropertyValue('--sidedrawer-w'), '640px');
  app.win.innerWidth = 500;
  (app.handlers.resize || []).forEach((fn) => fn());
  assert.strictEqual(root.getPropertyValue('--sidedrawer-w'), widthPx(app) + 'px');
  assert.ok(widthPx(app) < 640);
});

const NOTE_OFF = () => ({ rules: Object.assign({}, makeVersionDoc().rules, { requireNoteOnOverride: false }) });
const footer = (app) => ofClass(drawer(app), 'savebar-inline')[0];
const footerText = (app) => textOf(ofClass(footer(app), 'savebar-text')[0]);
const nameBox = (app) => findAll(H.rowByLabel(view(app), 'שם'), (n) => n.tag === 'input')[0];
const paneBtn = (app, label) => byText(panelOf(app, 'sidelists-panel'), 'button', label);
/** adds a side list through the notebook's own form */
async function addPaneList(app, name) {
  const p = panelOf(app, 'sidelists-panel');
  click(paneBtn(app, '+ הוספת רשימה'));
  click(ofClass(p, 'tp-tile').find((t) => textOf(ofClass(t, 'tp-label')[0]).trim() === 'רשימת טקסט'));
  H.typeInto(findAll(p, (n) => n.tag === 'input' && n.attrs['aria-label'] === 'שם הרשימה')[0], name);
  click(paneBtn(app, 'הוספה'));
  await flush();
}

test('the pane footer shows only the notebook\'s OWN pending items (side lists, rows, screens), counted alone; form edits keep the page\'s single floating save and leave the footer hidden', async () => {
  const app = await open(NOTE_OFF());
  click(handle(app));
  assert.ok(footer(app), 'an inline save bar inside the pane');
  assert.strictEqual(footer(app).hidden, true, 'nothing pending');
  H.typeInto(nameBox(app), 'שם חדש');
  assert.strictEqual(footer(app).hidden, true, 'a form edit is not the notebook\'s: the floating bar is the one save');
  assert.strictEqual(ofClass(view(app), 'savebar').filter((n) => !cls(n, 'savebar-inline')).some((n) => !n.hidden), true);
  await addPaneList(app, 'רשימה');
  assert.strictEqual(footer(app).hidden, false);
  assert.strictEqual(footerText(app), 'שינוי אחד שלא נשמר', 'counts the list only, not the name edit');
  assert.strictEqual(app.session.dirtyPaths().length, 2);
});

test('the footer stays visible on the "מסכים" tab and counts screens too; it survives a rebuild of the form (auto-refresh redraw)', async () => {
  const app = await open(NOTE_OFF());
  app.timers = [];
  app.win.setTimeout = (fn, ms) => { app.timers.push({ fn, ms }); return app.timers.length; };
  await app.ctx.nav('version', { file: VFILE });
  await flush();
  click(handle(app));
  await addPaneList(app, 'רשימה');
  click(tab(app, 'מסכים'));
  assert.strictEqual(footer(app).hidden, false, 'the footer belongs to the pane, not to one tab');
  click(byText(panelOf(app, 'screens-panel'), 'button', '+ הוספת מסך'));
  H.typeInto(findAll(panelOf(app, 'screens-panel'), (n) => n.tag === 'input' && n.attrs['aria-label'] === 'שם המסך')[0], 'קופה');
  H.typeInto(findAll(panelOf(app, 'screens-panel'), (n) => n.tag === 'input' && n.attrs['aria-label'] === 'כתובת המסך')[0], 'https://pos.example');
  click(byText(panelOf(app, 'screens-panel'), 'button', 'שמירה'));
  assert.strictEqual(footerText(app), '2 שינויים שלא נשמרו');
  const disk = app.mem.peek('versions/' + VFILE);
  disk.meta.notes.value = 'שונה על ידי אחר';
  disk.meta.notes.rev = 5;
  app.mem.put('versions/' + VFILE, JSON.stringify(disk));
  await app.timers.filter((t) => t.ms === 30000).pop().fn();
  await flush();
  assert.strictEqual(app.session.base.meta.notes.value, 'שונה על ידי אחר', 'the form was redrawn from the new file');
  assert.strictEqual(footer(app).hidden, false);
  assert.strictEqual(footerText(app), '2 שינויים שלא נשמרו', 'my pending notebook edits are still there');
});

test('footer "שמור" runs the page\'s session save (everything pending is written) and the footer hides afterwards', async () => {
  const app = await open(NOTE_OFF());
  click(handle(app));
  H.typeInto(nameBox(app), 'נשמר מהחלונית');
  await addPaneList(app, 'רשימה');
  click(byText(footer(app), 'button', 'שמירה'));
  await flush();
  const saved = app.mem.peek('versions/' + VFILE);
  assert.strictEqual(saved.meta.name.value, 'נשמר מהחלונית');
  assert.strictEqual(Object.keys(saved.sideLists).length, 1);
  assert.deepStrictEqual(app.errorToasts(), []);
  assert.strictEqual(footer(app).hidden, true, 'nothing pending after the save');
});

test('footer "ביטול" (after confirming) drops only the notebook\'s pending items; the form\'s pending edit stays', async () => {
  const app = await open(NOTE_OFF());
  click(handle(app));
  H.typeInto(nameBox(app), 'נשאר');
  await addPaneList(app, 'רשימה');
  click(byText(footer(app), 'button', 'ביטול'));
  await flush();
  click(H.modalBtn(app, 'ביטול השינויים'));
  await flush();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(app.session.dirtyPaths())), ['meta.name']);
  assert.strictEqual(footer(app).hidden, true);
  assert.strictEqual(ofClass(panelOf(app, 'sidelists-panel'), 'sidelist-card').length, 0, 'the list is gone from the pane');
});

test('footer save error path: a failed write keeps every edit pending, shows the error, and leaves the footer visible to retry', async () => {
  const app = await open(NOTE_OFF());
  click(handle(app));
  await addPaneList(app, 'רשימה');
  app.mem.hooks.failWrite = () => true;
  click(byText(footer(app), 'button', 'שמירה'));
  await flush();
  assert.ok(app.errorToasts().length >= 1, 'the failure is shown, never silent');
  assert.strictEqual(footer(app).hidden, false);
  assert.strictEqual(footerText(app), 'שינוי אחד שלא נשמר');
  assert.strictEqual(app.session.dirtyPaths().length, 1);
  app.mem.hooks.failWrite = null;
  click(byText(footer(app), 'button', 'שמירה'));
  await flush();
  assert.strictEqual(footer(app).hidden, true, 'the retry saved it');
});

test('Ctrl+S still finds the floating bar\'s save button: nothing inside the pane carries data-shortcut', async () => {
  const app = await open();
  H.typeInto(findAll(H.rowByLabel(view(app), 'שם'), (n) => n.tag === 'input')[0], 'x');
  assert.strictEqual(findAll(drawer(app), (n) => n.attrs && n.attrs['data-shortcut'] !== undefined).length, 0);
  const found = app.VT.ui.shortcuts.saveButton(app.doc);
  assert.ok(found && found.attrs['data-shortcut'] === 'save');
  assert.ok(!drawer(app).contains(found), 'the target is the floating bar');
  assert.strictEqual(found.parent.hidden, false);
});

test('a read-only version has no save footer in the pane', async () => {
  const app = await open(null, { readOnly: true });
  assert.strictEqual(ofClass(view(app), 'savebar-inline').length, 0);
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
  assert.ok(cls(tab(app, 'רשימות'), 'is-active'), 'with no component the notebook opens on the side lists');
  click(tab(app, 'מסכים'));
  click(tab(app, 'רשימות'));
  assert.ok(cls(tab(app, 'רשימות'), 'is-active'));
  click(tab(app, 'מסכים'));
  assert.ok(cls(tab(app, 'מסכים'), 'is-active') && !cls(tab(app, 'רשימות'), 'is-active'));
});

test('empty states explain and offer a primary "הוסף" button that opens the add form', async () => {
  const app = await open();
  click(handle(app));
  const sl = panelOf(app, 'sidelists-panel');
  assert.match(textOf(sl), /אין רשימות צד/);
  const add = byText(sl, 'button', '+ הוספת רשימה');
  assert.ok(add && cls(add, 'btn-primary'));
  click(add);
  assert.ok(ofClass(sl, 'sidelists-form').length === 1, 'the add form opened');
  click(tab(app, 'מסכים'));
  const sc = panelOf(app, 'screens-panel');
  assert.match(textOf(sc), /אין מסכים מקושרים/);
  click(byText(sc, 'button', 'הוספה'));
  assert.ok(ofClass(sc, 'screens-form').length === 1);
});

test('read-only users see the empty-state explanation but no "הוסף" button', async () => {
  const app = await open(null, { readOnly: true });
  click(handle(app));
  assert.match(textOf(panelOf(app, 'sidelists-panel')), /אין רשימות צד/);
  assert.match(textOf(panelOf(app, 'screens-panel')), /אין מסכים מקושרים/);
  assert.strictEqual(byText(drawer(app), 'button', 'הוספה'), undefined);
  assert.strictEqual(byText(drawer(app), 'button', '+ הוספת רשימה'), undefined);
});

test('a chosen screen opens inside the drawer with "חזרה לרשימה"; going back returns to the list and drops the frame; full screen and new window are prominent', async () => {
  const app = await open({ linkedScreens: { scr_aaaaaaaa: scr('קופה') } });
  click(handle(app));
  click(tab(app, 'מסכים'));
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
  assert.ok(cls(newWin, 'btn') && /פתיחה בחלון חדש/.test(textOf(newWin)));
  click(byText(sc, 'button', 'חזרה לרשימה'));
  assert.strictEqual(listView.hidden, false);
  assert.strictEqual(viewerView.hidden, true);
  assert.strictEqual(findAll(sc, (n) => n.tag === 'iframe').length, 0);
});

test('row actions stay in the DOM and focusable (revealed by hover and focus-within in CSS, never display:none)', async () => {
  const app = await open({ linkedScreens: { scr_aaaaaaaa: scr('קופה') } });
  click(handle(app));
  click(tab(app, 'מסכים'));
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

test('clampWidth keeps the width between the minimum and the smaller of the maximum and 40% of the window (90% under 1500px, where the pane overlays)', async () => {
  const SD = (await bootSignedIn()).VT.ui.sideDrawer; // the real module, with its exported limits
  assert.strictEqual(SD.clampWidth(10, 1600), SD.MIN_WIDTH);
  assert.strictEqual(SD.clampWidth(5000, 3000), SD.MAX_WIDTH);
  assert.strictEqual(SD.clampWidth(700, 2000), 700);
  assert.strictEqual(SD.clampWidth(700, 1600), 640, 'docked: 40% of the window, so the page keeps its room');
  assert.strictEqual(SD.clampWidth(900, 800), 720, '90% of a narrow window');
  assert.strictEqual(SD.clampWidth(900, 1100), 900, 'between 900 and 1500 the pane overlays too: up to 90% of the window');
  assert.strictEqual(SD.clampWidth(900, 1500), 600, 'from 1500 up it docks, so 40%');
  assert.strictEqual(SD.clampWidth(NaN, 2400), SD.DEFAULT_WIDTH);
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
  app.win.innerWidth = 2400;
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
