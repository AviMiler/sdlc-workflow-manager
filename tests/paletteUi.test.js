// Quick-jump palette (js/ui/palette.js + Ctrl/Cmd+K in js/ui/shortcuts.js): opening and toggling on any layout, not over dialogs or the tour, filtering by name/number/system, arrow/Enter/Esc, allowed screens only.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, fire } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const W = require('./helpers/permWorld.js');

const LEAD = 'usr_lead0001'; // owner of system A, manager of A1
const BOSS = 'usr_boss0001'; // permissions.manage, settings, templates, scope.all
const NONE = 'usr_none0001'; // no role at all

const hasCls = (n, c) => (' ' + (n.className || '') + ' ').indexOf(' ' + c + ' ') !== -1;
const palette = (app) => H.ofClass(app.$('modal-root'), 'palette')[0];
const items = (app) => H.ofClass(app.$('modal-root'), 'palette-item');
const itemTexts = (app) => items(app).map((n) => textOf(n).trim());
const input = (app) => H.ofClass(app.$('modal-root'), 'palette-input')[0];
const activeText = (app) => items(app).filter((n) => hasCls(n, 'is-active')).map((n) => textOf(n).trim());
/** Sends a keydown to the document listeners (as the browser does) and reports whether preventDefault was called. */
function press(app, init) {
  let prevented = false;
  (app.doc.listeners.keydown || []).forEach((fn) => fn(Object.assign({ key: '', code: '', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, preventDefault() { prevented = true; } }, init)));
  return prevented;
}
const ctrlK = (app, extra) => press(app, Object.assign({ key: 'k', code: 'KeyK', ctrlKey: true }, extra));
async function boot(user, hash) {
  const w = W.world();
  const app = await H.bootAs(user, { world: w, hash: hash || '#/dashboard' });
  await H.flush();
  app.w = w;
  return app;
}

test('Ctrl+K opens the palette in the dialog layer, focuses its input and stops the browser default', async () => {
  const app = await boot(BOSS);
  assert.strictEqual(palette(app), undefined);
  assert.strictEqual(ctrlK(app), true);
  assert.ok(palette(app), 'palette is open');
  assert.strictEqual(palette(app).attrs.role, 'dialog');
  assert.strictEqual(app.doc.activeElement, input(app));
});

test('Ctrl+K again closes the palette, and focus goes back to where it was', async () => {
  const app = await boot(BOSS);
  const trigger = H.ofClass(app.$('topbar'), 'rail-find')[0];
  trigger.focus();
  ctrlK(app);
  ctrlK(app);
  assert.strictEqual(app.$('modal-root').children.length, 0);
  assert.strictEqual(app.doc.activeElement, trigger);
});

test('on a Hebrew keyboard layout (key "ל", code KeyK) and with Cmd instead of Ctrl, the palette opens', async () => {
  const app = await boot(BOSS);
  press(app, { key: 'ל', code: 'KeyK', ctrlKey: true });
  assert.ok(palette(app));
  press(app, { key: 'ל', code: 'KeyK', ctrlKey: true });
  assert.strictEqual(palette(app), undefined);
  press(app, { key: 'k', code: 'KeyK', metaKey: true });
  assert.ok(palette(app));
});

test('K with Shift or Alt, or without Ctrl/Cmd, is not the palette shortcut', async () => {
  const app = await boot(BOSS);
  assert.strictEqual(ctrlK(app, { shiftKey: true }), false);
  assert.strictEqual(ctrlK(app, { altKey: true }), false);
  assert.strictEqual(press(app, { key: 'k', code: 'KeyK' }), false);
  assert.strictEqual(palette(app), undefined);
});

test('the palette does not open over another dialog', async () => {
  const app = await boot(BOSS);
  app.VT.ui.modal.open({ title: 'דיאלוג', body: 'x', buttons: [{ label: 'סגירה', value: 1 }] });
  assert.strictEqual(ctrlK(app), true, 'the browser default is still stopped');
  assert.strictEqual(palette(app), undefined);
  assert.strictEqual(app.$('modal-root').children.length, 1);
});

test('the palette does not open while a guided tour runs', async () => {
  const app = await boot(BOSS);
  await app.VT.ui.tour.start(app.VT.ui.app.ctx, [{ title: 'שלב', text: 'טקסט' }]);
  assert.strictEqual(app.VT.ui.tour.isActive(), true);
  ctrlK(app);
  assert.strictEqual(palette(app), undefined);
  app.VT.ui.tour.stop('closed');
});

test('the palette does not open before anyone is signed in', async () => {
  const app = await H.boot();
  assert.strictEqual(app.$('topbar').children.length, 0);
  ctrlK(app);
  assert.strictEqual(app.$('modal-root').children.length, 0);
});

test('the screen list holds only screens this user may open (plus setup guide), and the new-version screen only for system owners', async () => {
  const none = await boot(NONE);
  ctrlK(none);
  assert.deepStrictEqual(itemTexts(none).filter((t) => /מסך$/.test(t)), ['שחרוריםמסך', 'מצב המערכותמסך', 'המשימות שלימסך', 'תבניותמסך', 'ספריית רכיביםמסך', 'ארכיוןמסך', 'אישורי AIמסך', 'מדריך הקמהמסך']);
  const lead = await boot(LEAD);
  ctrlK(lead);
  assert.ok(itemTexts(lead).indexOf('גירסה חדשהמסך') !== -1, 'owner sees "גירסה חדשה"');
  assert.ok(itemTexts(none).indexOf('גירסה חדשהמסך') === -1, 'a user who owns no system does not see "גירסה חדשה"');
  assert.ok(itemTexts(none).indexOf('הרשאותמסך') === -1, 'nor "הרשאות"');
  const boss = await boot(BOSS);
  ctrlK(boss);
  assert.ok(itemTexts(boss).indexOf('הרשאותמסך') !== -1, 'permissions manager sees "הרשאות"');
  assert.ok(itemTexts(boss).indexOf('MCPמסך') !== -1 && itemTexts(none).indexOf('MCPמסך') === -1, 'only mcp.manage holders see "MCP"');
});

test('empty query: screens first, then every version by planned release with its system as the sub line', async () => {
  const app = await boot(BOSS);
  ctrlK(app);
  const versions = itemTexts(app).filter((t) => !/(מסך|מערכת)$/.test(t));
  assert.deepStrictEqual(versions, ['שם 4.0.0 4.0.0גבייה', 'שם 4.1.0 4.1.0גבייה', 'שם 2.0.0 2.0.0חיוב']);
});

test('typing filters by name, number and system; every word must match', async () => {
  const app = await boot(BOSS);
  ctrlK(app);
  H.typeInto(input(app), 'חיוב');
  assert.deepStrictEqual(itemTexts(app), ['חיובמערכת', 'שם 2.0.0 2.0.0חיוב']);
  H.typeInto(input(app), '4.1');
  assert.deepStrictEqual(itemTexts(app), ['שם 4.1.0 4.1.0גבייה']);
  H.typeInto(input(app), 'גבייה 2.0');
  assert.deepStrictEqual(itemTexts(app), []);
  assert.match(textOf(palette(app)), /לא נמצא/);
});

test('arrow keys move the highlight (stopping at the ends) and Enter opens the highlighted version', async () => {
  const app = await boot(BOSS);
  ctrlK(app);
  H.typeInto(input(app), '4.');
  assert.deepStrictEqual(activeText(app), ['שם 4.0.0 4.0.0גבייה']);
  fire(input(app), 'keydown', { key: 'ArrowDown' });
  assert.deepStrictEqual(activeText(app), ['שם 4.1.0 4.1.0גבייה']);
  fire(input(app), 'keydown', { key: 'ArrowDown' });
  assert.deepStrictEqual(activeText(app), ['שם 4.1.0 4.1.0גבייה'], 'no wrap past the last item');
  fire(input(app), 'keydown', { key: 'ArrowUp' });
  fire(input(app), 'keydown', { key: 'ArrowDown' });
  fire(input(app), 'keydown', { key: 'Enter' });
  await H.flush();
  assert.strictEqual(app.win.location.hash, '#/version?file=' + encodeURIComponent(app.w.files.a2));
  assert.strictEqual(app.$('modal-root').children.length, 0, 'the palette closes');
});

test('Enter on a screen opens that screen', async () => {
  const app = await boot(BOSS);
  ctrlK(app);
  H.typeInto(input(app), 'ארכיון');
  fire(input(app), 'keydown', { key: 'Enter' });
  await H.flush();
  assert.strictEqual(app.win.location.hash, '#/archive');
});

test('clicking a result opens it', async () => {
  const app = await boot(BOSS);
  ctrlK(app);
  H.typeInto(input(app), '2.0.0');
  H.click(items(app)[0]);
  await H.flush();
  assert.strictEqual(app.win.location.hash, '#/version?file=' + encodeURIComponent(app.w.files.b1));
});

test('Escape and a click on the dimmed background close the palette without navigating', async () => {
  const app = await boot(BOSS, '#/archive');
  ctrlK(app);
  press(app, { key: 'Escape' });
  assert.strictEqual(app.$('modal-root').children.length, 0);
  ctrlK(app);
  fire(H.ofClass(app.$('modal-root'), 'palette-scrim')[0], 'click', { target: H.ofClass(app.$('modal-root'), 'palette-scrim')[0] });
  assert.strictEqual(app.$('modal-root').children.length, 0);
  assert.strictEqual(app.win.location.hash, '#/archive');
});

test('the palette lists versions when the screen shown never loaded them (start on another screen)', async () => {
  const app = await boot(BOSS, '#/archive');
  ctrlK(app);
  assert.strictEqual(itemTexts(app).filter((t) => !/(מסך|מערכת)$/.test(t)).length, 3);
});

test('with an empty version cache the palette loads the versions itself and redraws', async () => {
  const app = await boot(BOSS, '#/archive');
  const ctx = app.VT.ui.app.ctx;
  ctx.store = Object.assign({}, ctx.store); // a new store object = a new folder session: the shared cache starts empty
  ctrlK(app);
  assert.strictEqual(itemTexts(app).filter((t) => !/(מסך|מערכת)$/.test(t)).length, 0, 'nothing cached yet');
  await H.flush();
  assert.strictEqual(itemTexts(app).filter((t) => !/(מסך|מערכת)$/.test(t)).length, 3);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('systems appear in the palette (settings order, after the screens) and typing a system name lists it before its versions', async () => {
  const app = await boot(BOSS);
  ctrlK(app);
  const sys = itemTexts(app).filter((t) => /מערכת$/.test(t));
  assert.ok(sys.indexOf('גבייהמערכת') !== -1 && sys.indexOf('חיובמערכת') !== -1, sys.join('|'));
  H.typeInto(input(app), 'חיוב');
  assert.deepStrictEqual(itemTexts(app), ['חיובמערכת', 'שם 2.0.0 2.0.0חיוב']);
});

test('Enter on a system opens the dashboard filtered to that system (same saved filter as the rail button)', async () => {
  const app = await boot(BOSS, '#/archive');
  ctrlK(app);
  H.typeInto(input(app), 'חיוב');
  fire(input(app), 'keydown', { key: 'Enter' });
  await H.flush();
  assert.strictEqual(app.win.location.hash, '#/dashboard');
  assert.strictEqual(app.$('modal-root').children.length, 0);
  const prod = app.VT.settings.activeProducts(app.VT.ui.app.ctx.settings).filter((p) => p.name === 'חיוב')[0];
  assert.strictEqual(app.VT.ui.dashboardFilters.loadFilters().product, prod.id);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('no results: the empty state shows, and Enter does nothing (palette stays open, no navigation)', async () => {
  const app = await boot(BOSS, '#/archive');
  ctrlK(app);
  H.typeInto(input(app), 'zzzzqq');
  assert.deepStrictEqual(itemTexts(app), []);
  assert.match(textOf(palette(app)), /לא נמצא/);
  fire(input(app), 'keydown', { key: 'Enter' });
  await H.flush();
  assert.ok(palette(app), 'still open');
  assert.strictEqual(app.win.location.hash, '#/archive');
});
