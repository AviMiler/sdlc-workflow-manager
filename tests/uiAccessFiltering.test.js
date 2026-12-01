// UI tests for permission-based visibility: dashboard (rows, KPIs, count, CSV), my tasks and the archive show only what the signed-in user may see.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const W = require('./helpers/permWorld.js');
const E = require('../js/core/elements.js');
const { el, DANA } = require('./helpers/permFixtures.js');

const { bootAs, flush, click, tab } = H;
const open = async (app, label) => { click(tab(app, label)); await flush(); };

async function boot(userId, over) {
  const w = W.world(over);
  const app = await bootAs(userId, { world: w });
  app.VT.ui.app.ctx.now = () => W.NOW;
  app.w = w;
  await open(app, 'דשבורד');
  return app;
}
const kpiValue = (app, label) => textOf(findAll(app.$('view'), (n) => n.tag === 'button' && String(n.className).indexOf('kpi ') !== -1 && textOf(n).indexOf(label) !== -1)[0]).replace(label, '').replace(/[^0-9]/g, '');
const has = (texts, s) => texts.some((t) => t.indexOf(s) !== -1);

test('dashboard: a system member sees the versions of that system only, and the count and KPIs are over what is visible', async () => {
  const app = await boot('usr_sys00001');
  const texts = W.rowTexts(app);
  assert.strictEqual(texts.length, 2);
  assert.ok(has(texts, '4.0.0') && has(texts, '4.1.0') && !has(texts, '2.0.0'));
  assert.ok(textOf(app.$('view')).indexOf('מוצגות 2 מתוך 2') !== -1, 'the "of Y" total is over visible rows, it does not leak the hidden version');
  assert.strictEqual(kpiValue(app, 'פעילות'), '2');
});

test('dashboard: a member of one version only sees that version and none of its siblings', async () => {
  const app = await boot('usr_vers0001');
  const texts = W.rowTexts(app);
  assert.strictEqual(texts.length, 1);
  assert.ok(has(texts, '2.0.0'));
});

test('dashboard: a user without any membership sees an empty list, a scope.all holder sees everything', async () => {
  const none = await boot('usr_none0001');
  assert.strictEqual(W.rows(none).length, 0);
  assert.strictEqual(kpiValue(none, 'פעילות'), '0');
  const boss = await boot('usr_boss0001');
  assert.strictEqual(W.rows(boss).length, 3);
});

test('dashboard: with enforcement off everyone sees everything', async () => {
  const app = await boot('usr_none0001', { enforcement: 'off' });
  assert.strictEqual(W.rows(app).length, 3);
});

test('dashboard: a system member also sees a version created in that system after the membership was granted', async () => {
  const app = await boot('usr_sys00001');
  const later = W.makeVersion(W.PRD_A, '4.2.0', {});
  app.mem.put('versions/' + later.file, JSON.stringify(later.doc));
  await open(app, 'ארכיון');
  await open(app, 'דשבורד');
  assert.strictEqual(W.rows(app).length, 3);
  assert.ok(has(W.rowTexts(app), '4.2.0'));
});

test('dashboard: unreadable files are warned about only to a user who sees everything', async () => {
  const w = W.world();
  const mk = async (id) => { const app = await bootAs(id, { world: w, fakeFs: H.createFakeFs() }); app.mem.put('versions/broken.json', '{oops'); app.VT.ui.app.ctx.now = () => W.NOW; await open(app, 'דשבורד'); return app; };
  const member = await mk('usr_sys00001');
  assert.ok(textOf(member.$('view')).indexOf('broken.json') === -1);
  const boss = await mk('usr_boss0001');
  assert.ok(textOf(boss.$('view')).indexOf('broken.json') !== -1);
});

test('dashboard CSV contains only the versions the user may export', async () => {
  const w = W.world({ extraRoles: { viewonly: ['version.view', 'template.view'] }, extraUsers: { usr_vo000001: { name: 'צופה בלבד', positions: [], directRoles: ['viewonly'] } }, extraMemberships: [W.PRD_A + ':usr_vo000001'] });
  const exportAs = async (id) => {
    const app = await bootAs(id, { world: w, fakeFs: H.createFakeFs() });
    app.VT.ui.app.ctx.now = () => W.NOW;
    await open(app, 'דשבורד');
    const saved = [];
    app.VT.ui.dashboard.downloadText = (text) => saved.push(text);
    const button = byText(app.$('view'), 'button', 'ייצוא CSV');
    if (button) click(button);
    return { saved, rows: W.rows(app).length, button: !!button };
  };
  const full = await exportAs('usr_sys00001');
  assert.ok(full.saved[0].indexOf('4.0.0') !== -1 && full.saved[0].indexOf('4.1.0') !== -1 && full.saved[0].indexOf('2.0.0') === -1);
  const limited = await exportAs('usr_vo000001');
  assert.strictEqual(limited.rows, 2, 'they can still see the rows');
  assert.strictEqual(limited.button, false, 'but the export button is not offered without version.export');
  assert.strictEqual(limited.saved.length, 0);
});

test('dashboard: the archive sweep still archives versions the user cannot see', async () => {
  const w = W.world();
  const old = W.makeVersion(W.PRD_B, '1.0.0', {}, { status: 'released' });
  old.doc.meta.status = E.newElement({ value: 'released' }, DANA, '2026-01-01T00:00:00.000Z');
  w.versions[old.file] = old.doc;
  const app = await bootAs('usr_sys00001', { world: w });
  app.VT.ui.app.ctx.now = () => W.NOW;
  await open(app, 'דשבורד');
  await flush();
  assert.strictEqual(await app.mem.exists('versions/' + old.file), false);
  assert.strictEqual(await app.mem.exists('archive/2026/' + old.file), true);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('my tasks: only versions the user may see appear', async () => {
  const sys = await boot('usr_sys00001');
  await open(sys, 'המשימות שלי');
  const heads = (app) => findAll(app.$('view'), (n) => n.tag === 'h3').map((n) => textOf(n));
  assert.ok(heads(sys).some((t) => t.indexOf('4.0.0') !== -1) && !heads(sys).some((t) => t.indexOf('2.0.0') !== -1));
  const vers = await boot('usr_vers0001');
  await open(vers, 'המשימות שלי');
  assert.ok(heads(vers).some((t) => t.indexOf('2.0.0') !== -1) && !heads(vers).some((t) => t.indexOf('4.0.0') !== -1));
});

function archivedWorld() {
  const w = W.world();
  const mk = (product, number, members) => {
    const v = W.makeVersion(product, number, members, { status: 'released' });
    v.doc.meta.status = E.newElement({ value: 'released' }, DANA, '2026-11-30T00:00:00.000Z');
    return v;
  };
  const a = mk(W.PRD_A, '3.0.0', {});
  const b = mk(W.PRD_B, '1.5.0', {});
  w.archive = { ['2026/' + a.file]: a.doc, ['2026/' + b.file]: b.doc };
  return w;
}

test('archive: lists only archived versions the user may see (version.archive in scope) and the restore button works for them', async () => {
  const app = await bootAs('usr_sys00001', { world: archivedWorld() });
  app.VT.ui.app.ctx.now = () => W.NOW;
  await open(app, 'ארכיון');
  const text = textOf(app.$('view'));
  assert.ok(text.indexOf('3.0.0') !== -1 && text.indexOf('1.5.0') === -1);
  assert.ok(byText(app.$('view'), 'button', 'שחזר לפעילות'));
});

test('archive: a user without version.archive sees nothing even as a system member', async () => {
  const w = archivedWorld();
  w.perms.roles.list.find((r) => r.id === 'viewer').objects = ['version.view', 'template.view'];
  const app = await bootAs('usr_sys00001', { world: w });
  assert.strictEqual(tab(app, 'ארכיון'), undefined, 'the tab is not offered');
  await app.VT.ui.app.ctx.nav('archive');
  await flush();
  assert.ok(textOf(app.$('view')).indexOf('3.0.0') === -1, 'and the list itself is filtered too');
});

test('the access helper allows everything when ctx.access is absent and filters through it when present', () => {
  const A = require('../js/ui/access.js');
  const doc = W.makeVersion(W.PRD_A, '9.9.9', {}).doc;
  assert.strictEqual(A.can({}, 'permissions.manage', null), true);
  assert.deepStrictEqual(A.filterVersions({}, [doc], 'version.view'), [doc]);
  assert.strictEqual(A.onlyIf({}, 'version.fill', null, 'node'), 'node');
  const calls = [];
  const ctx = { access: { can: (o, s) => { calls.push([o, s]); return o === 'yes'; }, canAnywhere: (o) => o === 'yes', visible: (l, o) => l.filter(() => o === 'yes') } };
  assert.strictEqual(A.can(ctx, 'no', null), false);
  assert.strictEqual(A.canAnywhere(ctx, 'yes'), true);
  assert.strictEqual(A.onlyIf(ctx, 'no', null, 'node'), null);
  assert.strictEqual(A.onlyIf(ctx, 'yes', null, 'node'), 'node');
  assert.deepStrictEqual(A.filterVersions(ctx, [doc], 'no'), []);
  assert.deepStrictEqual(A.versionScope(doc), { productId: W.PRD_A, versionId: doc.id, memberIds: [] });
  void el;
});
