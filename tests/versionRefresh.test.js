// Tests of the version form's auto-refresh (js/ui/versionForm.js refreshOnce): a refresh that redraws keeps the side drawer and its linked-screen iframes (no reload), and a re-read that is not "ok" is reported once per state change and cleared by a good read.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const { bootSignedIn, flush, click } = H;
const { makeVersionDoc, DANA, T0 } = require('./helpers/fixtures.js');
const E = require('../js/core/elements.js');

const PRODUCT = { id: 'prd_test0001', name: 'גבייה', hidden: false };
const VFILE = 'ver_test.json';
const cls = (n, c) => String(n.className).split(' ').indexOf(c) !== -1;
const ofClass = (root, c) => findAll(root, (n) => n.nodeType === 1 && cls(n, c));

async function open() {
  const app = await bootSignedIn();
  const ctx = app.VT.ui.app.ctx;
  ctx.settings.products.list.push(PRODUCT);
  app.timers = [];
  app.win.setTimeout = (fn, ms) => { app.timers.push({ fn, ms }); return app.timers.length; };
  const track = ctx.trackSession;
  ctx.trackSession = (s) => { app.session = s; return track(s); };
  const doc = makeVersionDoc();
  doc.meta.productId.value = PRODUCT.id;
  doc.linkedScreens = { scr_aaaaaaaa: E.newElement({ hidden: false, order: 10, name: 'קופה', url: 'https://a.b/pos' }, DANA, T0) };
  app.mem.put('versions/' + VFILE, JSON.stringify(doc));
  await ctx.nav('version', { file: VFILE });
  await flush();
  return app;
}
const refresh = async (app) => { await app.timers.filter((t) => t.ms === 30000).pop().fn(); await flush(); };
const changeOnDisk = (app, note) => {
  const disk = app.mem.peek('versions/' + VFILE);
  disk.meta.notes.value = note;
  disk.meta.notes.rev = (disk.meta.notes.rev || 0) + 5;
  app.mem.put('versions/' + VFILE, JSON.stringify(disk));
};
const banner = (app) => ofClass(app.$('view'), 'version-read-problem')[0];
const shownText = (app) => (banner(app).hidden ? '' : textOf(banner(app)));

test('a refresh that rebases and redraws keeps the linked-screen iframe (same node, still attached), so what the user navigated to is not lost', async () => {
  const app = await open();
  click(ofClass(app.$('view'), 'sidedrawer-handle')[0]);
  click(findAll(app.$('view'), (n) => n.tag === 'button' && n.attrs.role === 'tab' && /^מסכים מקושרים/.test(textOf(n).trim()))[0]);
  click(byText(ofClass(app.$('view'), 'screens-row')[0], 'button', 'קופה'));
  const frame = findAll(app.$('view'), (n) => n.tag === 'iframe')[0];
  assert.ok(frame, 'the screen is shown');
  const drawer = ofClass(app.$('view'), 'sidedrawer-root')[0];
  changeOnDisk(app, 'שונה על ידי אחר');
  await refresh(app);
  assert.strictEqual(app.session.base.meta.notes.value, 'שונה על ידי אחר', 'the refresh really rebased and redrew');
  assert.strictEqual(ofClass(app.$('view'), 'sidedrawer-root')[0], drawer, 'the drawer is the same element');
  assert.strictEqual(findAll(app.$('view'), (n) => n.tag === 'iframe')[0], frame, 'the iframe node is the same');
  assert.ok(app.$('view').contains(frame), 'and it is still in the page');
  assert.strictEqual(ofClass(app.$('view'), 'sidedrawer-handle').length, 1);
});

test('a re-read that is not ok is reported once per state change (not every interval), keeps the edits, and a good read clears it', async () => {
  const app = await open();
  assert.strictEqual(shownText(app), '', 'nothing shown while the file reads fine');
  const edit = app.session;
  edit.set('meta.notes', Object.assign(edit.get('meta.notes'), { value: 'הערה שלי' }));
  const original = JSON.stringify(app.mem.peek('versions/' + VFILE));
  app.mem.put('versions/' + VFILE, '{ not json');
  await refresh(app);
  const first = shownText(app);
  assert.match(first, /פגום/);
  const node = banner(app);
  await refresh(app);
  assert.strictEqual(banner(app), node, 'the same line, not re-created');
  assert.strictEqual(shownText(app), first, 'still one message');
  app.mem.files.delete('versions/' + VFILE);
  await refresh(app);
  assert.match(shownText(app), /לא נמצא/, 'a different state gives a different message');
  assert.strictEqual(app.session.working.meta.notes.value, 'הערה שלי', 'the user edit is untouched');
  app.mem.put('versions/' + VFILE, original);
  await refresh(app);
  assert.strictEqual(shownText(app), '', 'cleared once the file reads fine again');
  assert.deepStrictEqual(app.errorToasts(), []);
});
