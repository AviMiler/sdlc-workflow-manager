// Tests for js/ui/screensPanel.js + its wiring in versionHeader / versionForm: the "מסכים מקושרים" side panel (add / edit / hide / restore / view / print), over the real version form.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const { bootSignedIn, flush, click, typeInto, modalOpen, modalBtn } = H;
const { makeVersionDoc, DANA, T0 } = require('./helpers/fixtures.js');
const E = require('../js/core/elements.js');

const PRODUCT = { id: 'prd_test0001', name: 'גבייה', hidden: false };
const VFILE = 'ver_test.json';
const SANDBOX = 'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox';
const plain = (x) => JSON.parse(JSON.stringify(x));
const cls = (n, c) => String(n.className).split(' ').indexOf(c) !== -1;
const ofClass = (root, c) => findAll(root, (n) => n.nodeType === 1 && cls(n, c));
const scr = (name, over) => E.newElement(Object.assign({ hidden: false, order: 10, name, url: 'https://a.b/' + encodeURIComponent(name) }, over || {}), DANA, T0);

/** Signed-in app with a version (screens given as {id: element}); app.session is the open form's session. */
async function open(screens, opts) {
  const app = await bootSignedIn();
  app.ctx = app.VT.ui.app.ctx;
  app.ctx.settings.products.list.push(PRODUCT);
  if (opts && opts.readOnly) app.ctx.readOnly = true;
  app.timers = [];
  app.win.setTimeout = (fn, ms) => { app.timers.push({ fn, ms }); return app.timers.length; };
  const track = app.ctx.trackSession;
  app.ctx.trackSession = (s) => { app.session = s; return track(s); };
  const doc = makeVersionDoc();
  doc.meta.productId.value = PRODUCT.id;
  if (screens) doc.linkedScreens = screens;
  app.mem.put('versions/' + VFILE, JSON.stringify(doc));
  await app.ctx.nav('version', { file: VFILE });
  await flush();
  return app;
}

const panel = (app) => ofClass(app.$('view'), 'screens-panel')[0];
const handle = (app) => ofClass(app.$('view'), 'sidedrawer-handle')[0];
const drawer = (app) => ofClass(app.$('view'), 'sidedrawer')[0];
const screensTab = (app) => findAll(app.$('view'), (n) => n.tag === 'button' && n.attrs.role === 'tab' && /^מסכים מקושרים \(\d+\)$/.test(textOf(n).trim()))[0];
/** opens the drawer (if closed) on the linked screens tab (the second tab of the one side drawer) */
const openScreens = (app) => { if (drawer(app).hidden) click(handle(app)); click(screensTab(app)); };
const shown = (app) => !drawer(app).hidden && panel(app).parent.hidden === false;
const rows = (app) => ofClass(panel(app), 'screens-row');
const input = (app, label) => findAll(panel(app), (n) => n.tag === 'input' && n.attrs['aria-label'] === label)[0];
const btn = (root, label) => byText(root, 'button', label);
const dirty = (app) => plain(app.session.dirtyPaths());
const iframes = (app) => findAll(panel(app), (n) => n.tag === 'iframe');

async function addScreen(app, name, url) {
  click(btn(panel(app), '+ הוספת מסך'));
  typeInto(input(app, 'שם המסך'), name);
  typeInto(input(app, 'כתובת המסך'), url);
  click(btn(panel(app), 'שמירה'));
  await flush();
}

test('the linked screens are the second tab of the side drawer: the handle and the tab show the number of visible screens', async () => {
  const app = await open({ scr_aaaaaaaa: scr('קופה'), scr_bbbbbbbb: scr('מחסן', { hidden: true }) });
  assert.strictEqual(handle(app).attrs['aria-label'], 'רשימות ומסכים: רשימות צד (0) · מסכים מקושרים (1)');
  assert.strictEqual(textOf(screensTab(app)).trim(), 'מסכים מקושרים (1)');
  assert.strictEqual(shown(app), false);
  openScreens(app);
  assert.strictEqual(shown(app), true);
  assert.strictEqual(handle(app).attrs['aria-expanded'], 'true');
  click(handle(app));
  assert.strictEqual(shown(app), false);
});

test('an invalid add shows the problems and marks nothing dirty; javascript: and file: are refused', async () => {
  const app = await open();
  openScreens(app);
  for (const bad of ['javascript:alert(1)', 'file:///C:/x', '']) {
    await addScreen(app, 'קופה', bad);
    assert.deepStrictEqual(dirty(app), [], bad);
    assert.match(textOf(panel(app)), /כתובת חייבת להתחיל ב-http/);
  }
  assert.strictEqual(rows(app).length, 0);
});

test('a valid add creates a screen:scr_* element, shows it, and saving writes it to disk', async () => {
  const app = await open();
  openScreens(app);
  await addScreen(app, 'קופה', 'https://pos.example/app');
  assert.strictEqual(dirty(app).length, 1);
  assert.match(dirty(app)[0], /^screen:scr_[a-z0-9]{8}$/);
  assert.strictEqual(rows(app).length, 1);
  assert.match(textOf(rows(app)[0]), /קופה/);
  assert.strictEqual(textOf(screensTab(app)).trim(), 'מסכים מקושרים (1)');
  click(byText(app.$('view'), 'button', 'שמור'));
  await flush();
  const disk = app.mem.peek('versions/' + VFILE).linkedScreens;
  const id = Object.keys(disk)[0];
  assert.strictEqual(disk[id].name, 'קופה');
  assert.strictEqual(disk[id].url, 'https://pos.example/app');
  assert.strictEqual(disk[id].rev, 1);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('selecting a screen shows it in a sandboxed iframe inside the panel', async () => {
  const app = await open({ scr_aaaaaaaa: scr('קופה', { url: 'https://pos.example/app' }) });
  openScreens(app);
  assert.strictEqual(iframes(app).length, 0);
  click(btn(rows(app)[0], 'קופה'));
  assert.strictEqual(iframes(app).length, 1);
  assert.strictEqual(iframes(app)[0].attrs.sandbox, SANDBOX);
  assert.strictEqual(iframes(app)[0].attrs.src, 'https://pos.example/app');
  assert.ok(btn(panel(app), 'מסך מלא'));
});

test('editing a screen rewrites name and url on the same element and keeps its place', async () => {
  const app = await open({ scr_aaaaaaaa: scr('קופה') });
  openScreens(app);
  click(btn(rows(app)[0], 'עריכה'));
  assert.strictEqual(input(app, 'שם המסך').value, 'קופה');
  typeInto(input(app, 'שם המסך'), 'קופה חדשה');
  typeInto(input(app, 'כתובת המסך'), 'https://new.example/x');
  click(btn(panel(app), 'שמירה'));
  await flush();
  assert.deepStrictEqual(dirty(app), ['screen:scr_aaaaaaaa']);
  assert.deepStrictEqual(plain(E.contentOf(app.session.get('screen:scr_aaaaaaaa'))), { hidden: false, order: 10, name: 'קופה חדשה', url: 'https://new.example/x' });
  assert.match(textOf(rows(app)[0]), /קופה חדשה/);
});

test('hiding a saved screen sets hidden (never deletes); "הצג מוסתרים" lists it and "שחזור" brings it back', async () => {
  const app = await open({ scr_aaaaaaaa: scr('קופה') });
  openScreens(app);
  click(btn(rows(app)[0], 'הסתרה'));
  assert.strictEqual(app.session.get('screen:scr_aaaaaaaa').hidden, true);
  assert.deepStrictEqual(dirty(app), ['screen:scr_aaaaaaaa']);
  assert.strictEqual(rows(app).length, 0);
  assert.strictEqual(textOf(screensTab(app)).trim(), 'מסכים מקושרים (0)');
  click(btn(panel(app), 'הצג מוסתרים (1)'));
  assert.strictEqual(rows(app).length, 1);
  click(btn(rows(app)[0], 'שחזור'));
  assert.strictEqual(app.session.get('screen:scr_aaaaaaaa').hidden, false);
  assert.deepStrictEqual(dirty(app), [], 'restored to the saved content: nothing pending');
});

test('hiding a screen that was never saved just drops it', async () => {
  const app = await open();
  openScreens(app);
  await addScreen(app, 'זמני', 'https://tmp.example');
  click(btn(rows(app)[0], 'הסתרה'));
  assert.deepStrictEqual(dirty(app), []);
  assert.strictEqual(rows(app).length, 0);
  assert.deepStrictEqual(Object.keys(app.session.working.linkedScreens || {}), []);
});

test('a read-only version can view screens but has no add, edit or hide controls', async () => {
  const app = await open({ scr_aaaaaaaa: scr('קופה') }, { readOnly: true });
  openScreens(app);
  assert.strictEqual(btn(panel(app), '+ הוספת מסך'), undefined);
  assert.strictEqual(btn(rows(app)[0], 'עריכה'), undefined);
  assert.strictEqual(btn(rows(app)[0], 'הסתרה'), undefined);
  click(btn(rows(app)[0], 'קופה'));
  assert.strictEqual(iframes(app).length, 1);
});

test('the print section lists visible screens only, and is empty when there are none', async () => {
  const app = await open({ scr_aaaaaaaa: scr('קופה', { url: 'https://pos.example/app' }), scr_bbbbbbbb: scr('מחסן', { hidden: true, order: 20 }) });
  const section = () => ofClass(app.$('view'), 'screens-print')[0];
  assert.match(textOf(section()), /מסכים מקושרים/);
  assert.deepStrictEqual(ofClass(section(), 'screens-print-item').map((n) => textOf(n).trim()), ['קופה — https://pos.example/app']);
  assert.ok(cls(section(), 'print-block'));
  openScreens(app);
  click(btn(rows(app)[0], 'הסתרה'));
  assert.strictEqual(section().children.length, 0, 'nothing to print: the section is empty');
});

test('an open full-screen frame blocks the auto-refresh from rebuilding the form; once it is closed the refresh goes through', async () => {
  const app = await open({ scr_aaaaaaaa: scr('קופה') });
  openScreens(app);
  click(btn(rows(app)[0], 'קופה'));
  click(btn(panel(app), 'מסך מלא'));
  assert.strictEqual(app.VT.ui.embedFrame.isActive(), true);
  const first = panel(app);
  const disk = app.mem.peek('versions/' + VFILE);
  disk.meta.notes.value = 'שונה על ידי אחר';
  disk.meta.notes.rev = 5;
  app.mem.put('versions/' + VFILE, JSON.stringify(disk));
  await app.timers.filter((t) => t.ms === 30000).pop().fn();
  await flush();
  assert.strictEqual(panel(app), first, 'no rebuild while a screen is full-screen');
  app.VT.ui.embedFrame.closeAll();
  assert.strictEqual(app.VT.ui.embedFrame.isActive(), false);
  await app.timers.filter((t) => t.ms === 30000).pop().fn();
  await flush();
  assert.strictEqual(panel(app), first, 'the drawer is kept across the refresh (its iframes must not reload)');
  assert.strictEqual(app.session.base.meta.notes.value, 'שונה על ידי אחר', 'the refresh went through once the screen was closed');
});

test('closing the drawer with its own button updates the handle (aria-expanded)', async () => {
  const app = await open({ scr_aaaaaaaa: scr('קופה') });
  openScreens(app);
  assert.strictEqual(handle(app).attrs['aria-expanded'], 'true');
  click(btn(drawer(app), 'סגירה'));
  assert.strictEqual(shown(app), false);
  assert.strictEqual(handle(app).attrs['aria-expanded'], 'false');
});

test('a damaged linkedScreens entry does not stop the form from opening; the panel warns how many were skipped', async () => {
  const app = await open({ scr_aaaaaaaa: scr('קופה'), scr_nullnull: null, bad_key: scr('x'), scr_arrarray: [] });
  assert.strictEqual(textOf(screensTab(app)).trim(), 'מסכים מקושרים (1)');
  openScreens(app);
  assert.strictEqual(rows(app).length, 1);
  assert.match(textOf(ofClass(panel(app), 'screens-warning')[0]), /3 מסכים מקושרים פגומים דולגו/);
  assert.strictEqual(ofClass(panel(app), 'screens-warning')[0].hidden, false);
});

test('no warning is shown when every entry is sound', async () => {
  const app = await open({ scr_aaaaaaaa: scr('קופה') });
  openScreens(app);
  assert.strictEqual(ofClass(panel(app), 'screens-warning')[0].hidden, true);
});

test('an unrelated update keeps the same iframe node; editing the selected screen url swaps it', async () => {
  const app = await open({ scr_aaaaaaaa: scr('קופה', { url: 'https://pos.example/app' }) });
  openScreens(app);
  click(btn(rows(app)[0], 'קופה'));
  const first = iframes(app)[0];
  const nameBox = findAll(H.rowByLabel(app.$('view'), 'שם'), (n) => n.tag === 'input')[0]; // the name field of the details drawer
  typeInto(nameBox, 'שם אחר'); // goes through updateAll -> panel.update()
  assert.deepStrictEqual(plain(app.session.dirtyPaths()), ['meta.name']);
  assert.strictEqual(iframes(app)[0], first, 'the page is not reloaded by an unrelated edit');
  click(btn(rows(app)[0], 'עריכה'));
  typeInto(input(app, 'כתובת המסך'), 'https://other.example/x');
  click(btn(panel(app), 'שמירה'));
  await flush();
  assert.notStrictEqual(iframes(app)[0], first);
  assert.strictEqual(iframes(app)[0].attrs.src, 'https://other.example/x');
});

test('rebuilding the form (save) closes an open overlay: no key listener left, auto-refresh allowed again', async () => {
  const app = await open({ scr_aaaaaaaa: scr('קופה') });
  const keys = () => (app.doc.listeners.keydown || []).length;
  openScreens(app);
  await addScreen(app, 'חדש', 'https://new.example/a');
  const baseline = keys();
  click(btn(rows(app)[0], 'קופה'));
  click(btn(panel(app), 'מסך מלא'));
  assert.strictEqual(app.VT.ui.embedFrame.isActive(), true);
  assert.strictEqual(keys(), baseline + 1);
  click(byText(app.$('view'), 'button', 'שמור'));
  await flush();
  assert.strictEqual(app.VT.ui.embedFrame.isActive(), false);
  assert.strictEqual(keys(), baseline, 'the overlay listener is gone (the rebuilt drawer has its single listener again)');
});

test('leaving the version view closes an open overlay too', async () => {
  const app = await open({ scr_aaaaaaaa: scr('קופה') });
  const keys = () => (app.doc.listeners.keydown || []).length;
  const baseline = keys(); // includes the side drawer's own Escape listener
  openScreens(app);
  click(btn(rows(app)[0], 'קופה'));
  click(btn(panel(app), 'מסך מלא'));
  assert.strictEqual(keys(), baseline + 1);
  await app.ctx.nav('dashboard');
  await flush();
  assert.strictEqual(app.VT.ui.embedFrame.isActive(), false);
  assert.strictEqual(keys(), baseline - 1, 'the overlay listener and the drawer listener are both removed');
});
