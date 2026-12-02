// UI tests for open viewing (Layer B): dashboard (rows, KPIs, count, CSV), my tasks and the archive show every version to every user; acting (restoring) is still decided per version by the authorizer.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const W = require('./helpers/permWorld.js');
const E = require('../js/core/elements.js');
const { DANA, el } = require('./helpers/permFixtures.js');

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

const scopeSelect = (app) => findAll(app.$('view'), (n) => n.tag === 'label' && /filter-pill/.test(n.className) && textOf(n).indexOf('הצגה') !== -1)[0].children[1];
const showAll = async (app) => { H.setSelect(scopeSelect(app), 'all'); await flush(); };

test('dashboard: with permissions enforced it starts on "mine" (the versions the user is a member or manager of); "all" shows every version, and the count and KPIs follow the scope', async () => {
  const app = await boot('usr_sys00001');
  assert.strictEqual(scopeSelect(app).value, 'mine');
  assert.deepStrictEqual(W.rowTexts(app).length, 1);
  assert.ok(has(W.rowTexts(app), '4.0.0'));
  assert.ok(textOf(app.$('view')).indexOf('מוצגות 1 מתוך 1') !== -1);
  assert.strictEqual(kpiValue(app, 'פעילות'), '1');
  await showAll(app);
  const texts = W.rowTexts(app);
  assert.strictEqual(texts.length, 3);
  assert.ok(has(texts, '4.0.0') && has(texts, '4.1.0') && has(texts, '2.0.0'));
  assert.ok(textOf(app.$('view')).indexOf('מוצגות 3 מתוך 3') !== -1);
  assert.strictEqual(kpiValue(app, 'פעילות'), '3');
});

test('dashboard: "mine" is by membership only (a member of one version, no membership, scope.all alone); "all" opens every version to everyone', async () => {
  // the boss holds the position 'security', which the version lists name, so those versions are his too (design 3.4)
  for (const [id, mine] of [['usr_vers0001', 1], ['usr_none0001', 0], ['usr_boss0001', 3]]) {
    const app = await boot(id);
    assert.strictEqual(W.rows(app).length, mine, id + ' mine');
    await showAll(app);
    assert.strictEqual(W.rows(app).length, 3, id + ' all');
  }
});

test('dashboard: a text search ignores the "mine" scope and finds every version', async () => {
  const app = await boot('usr_none0001');
  assert.strictEqual(W.rows(app).length, 0);
  H.typeInto(findAll(app.$('view'), (n) => n.tag === 'input' && n.attrs.placeholder && n.attrs.placeholder.indexOf('סינון לפי שם') !== -1)[0], 'שם');
  await flush();
  assert.strictEqual(W.rows(app).length, 3);
});

test('dashboard: with enforcement off everyone sees everything', async () => {
  const app = await boot('usr_none0001', { enforcement: 'off' });
  assert.strictEqual(W.rows(app).length, 3);
});

test('dashboard: a version created later shows up under "all" for everybody', async () => {
  const app = await boot('usr_none0001');
  const later = W.makeVersion(W.PRD_A, '4.2.0', {});
  app.mem.put('versions/' + later.file, JSON.stringify(later.doc));
  await open(app, 'ארכיון');
  await open(app, 'דשבורד');
  await showAll(app);
  assert.strictEqual(W.rows(app).length, 4);
  assert.ok(has(W.rowTexts(app), '4.2.0'));
});

test('dashboard: unreadable files are warned about to everyone (there is no hidden part of the list any more)', async () => {
  const w = W.world();
  const mk = async (id) => { const app = await bootAs(id, { world: w, fakeFs: H.createFakeFs() }); app.mem.put('versions/broken.json', '{oops'); app.VT.ui.app.ctx.now = () => W.NOW; await open(app, 'דשבורד'); return app; };
  for (const id of ['usr_sys00001', 'usr_boss0001']) assert.ok(textOf((await mk(id)).$('view')).indexOf('broken.json') !== -1, id);
});

test('dashboard CSV: export is open to everyone and covers every shown version, even for a user who holds no object at all', async () => {
  const w = W.world();
  const exportAs = async (id) => {
    const app = await bootAs(id, { world: w, fakeFs: H.createFakeFs() });
    app.VT.ui.app.ctx.now = () => W.NOW;
    await open(app, 'דשבורד');
    await showAll(app);
    const saved = [];
    app.VT.ui.dashboard.downloadText = (text) => saved.push(text);
    const button = byText(app.$('view'), 'button', 'ייצוא CSV');
    if (button) click(button);
    return { saved, button: !!button };
  };
  for (const id of ['usr_sys00001', 'usr_none0001']) {
    const r = await exportAs(id);
    assert.strictEqual(r.button, true, id);
    assert.ok(r.saved[0].indexOf('4.0.0') !== -1 && r.saved[0].indexOf('4.1.0') !== -1 && r.saved[0].indexOf('2.0.0') !== -1, id);
  }
});

test('dashboard: the archive sweep still archives versions the user cannot act on', async () => {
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

test('my tasks: a user sees the fields they are listed on in every version (the list is not filtered by membership)', async () => {
  const w = W.world();
  [w.docs.a1, w.docs.b1].forEach((d) => { d.stages[1].items[0].access = el({ responsible: [{ kind: 'position', id: 'tester' }] }); });
  const sys = await bootAs('usr_sys00001', { world: w });
  sys.VT.ui.app.ctx.now = () => W.NOW;
  await open(sys, 'המשימות שלי');
  const heads = findAll(sys.$('view'), (n) => n.tag === 'h3').map((n) => textOf(n));
  assert.ok(heads.some((t) => t.indexOf('4.0.0') !== -1) && heads.some((t) => t.indexOf('2.0.0') !== -1));
});

function archivedWorld() {
  const w = W.world();
  const mk = (product, number, members) => {
    const v = W.makeVersion(product, number, members, { status: 'released' });
    v.doc.meta.status = E.newElement({ value: 'released' }, DANA, '2026-11-30T00:00:00.000Z');
    return v;
  };
  const a = mk(W.PRD_A, '3.0.0', { usr_sys00001: 'manual' });
  const b = mk(W.PRD_B, '1.5.0', {});
  w.archive = { ['2026/' + a.file]: a.doc, ['2026/' + b.file]: b.doc };
  w.files.archivedA = a.file;
  w.files.archivedB = b.file;
  return w;
}
const archiveRow = (app, version) => findAll(app.$('view'), (n) => n.tag === 'tr').find((r) => textOf(r).indexOf(version) !== -1 && byText(r, 'button', 'שחזר לפעילות'));

test('archive: lists every archived version for everyone; restoring works only where the user is a member holding version.archive', async () => {
  const w = archivedWorld();
  const app = await bootAs('usr_sys00001', { world: w });
  app.VT.ui.app.ctx.now = () => W.NOW;
  await open(app, 'ארכיון');
  const text = textOf(app.$('view'));
  assert.ok(text.indexOf('3.0.0') !== -1 && text.indexOf('1.5.0') !== -1, 'viewing is open');
  click(byText(archiveRow(app, '1.5.0'), 'button', 'שחזר לפעילות'));
  await flush();
  assert.strictEqual(await app.mem.exists('versions/' + w.files.archivedB), false, 'sys is no member of 1.5.0: the restore is refused');
  assert.ok(app.errorToasts().length > 0);
  click(byText(archiveRow(app, '3.0.0'), 'button', 'שחזר לפעילות'));
  await flush();
  await flush();
  assert.strictEqual(await app.mem.exists('archive/2026/' + w.files.archivedA), false, 'a member holding version.archive restores');
  assert.strictEqual(await app.mem.exists('versions/' + w.files.archivedA), true);
});

test('archive: the tab is always offered; without version.archive even a member cannot restore', async () => {
  const w = archivedWorld();
  w.perms.roles.list.find((r) => r.id === 'viewer').objects = ['template.view'];
  const app = await bootAs('usr_sys00001', { world: w });
  assert.ok(tab(app, 'ארכיון'), 'the tab is offered');
  await app.VT.ui.app.ctx.nav('archive');
  await flush();
  assert.ok(textOf(app.$('view')).indexOf('3.0.0') !== -1, 'the list is open');
  click(byText(archiveRow(app, '3.0.0'), 'button', 'שחזר לפעילות'));
  await flush();
  assert.strictEqual(await app.mem.exists('versions/' + w.files.archivedA), false);
  assert.ok(app.errorToasts().length > 0);
});

test('the access helper allows everything when ctx.access is absent and asks ctx.access when present', () => {
  const A = require('../js/ui/access.js');
  const doc = W.makeVersion(W.PRD_A, '9.9.9', {}).doc;
  assert.strictEqual(A.can({}, 'permissions.manage', null), true);
  assert.strictEqual(A.ownsAny({}), true);
  assert.strictEqual(A.isOwner({}, W.PRD_A), true);
  assert.strictEqual(A.onlyIf({}, 'version.fill', null, 'node'), 'node');
  const ctx = { access: { can: (o) => o === 'yes', canAnywhere: (o) => o === 'yes', ownsAny: () => false, isOwner: (p) => p === W.PRD_A } };
  assert.strictEqual(A.can(ctx, 'no', null), false);
  assert.strictEqual(A.canAnywhere(ctx, 'yes'), true);
  assert.strictEqual(A.ownsAny(ctx), false);
  assert.strictEqual(A.isOwner(ctx, W.PRD_A), true);
  assert.strictEqual(A.isOwner(ctx, W.PRD_B), false);
  assert.strictEqual(A.onlyIf(ctx, 'no', null, 'node'), null);
  assert.strictEqual(A.onlyIf(ctx, 'yes', null, 'node'), 'node');
  assert.deepStrictEqual(A.versionScope(doc), { productId: W.PRD_A, versionId: doc.id, memberIds: [], managerIds: [DANA.id] });
});
