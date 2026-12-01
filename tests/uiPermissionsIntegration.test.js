// UI tests for the permission-aware write paths: new version (members, authorization), new template, release-manager change adds the member, settings positions on schema 2.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const W = require('./helpers/permWorld.js');

const { bootAs, boot, flush, click, typeInto, setSelect, inputs, selects, rowByLabel, tab, modalBtn, viewText } = H;
const LEAD = 'usr_lead0001';
const NONE = 'usr_none0001';
const EDITOR = 'usr_edit0001';
const listFiles = (app, dir) => Array.from(app.mem.files.keys()).filter((k) => k.startsWith(dir + '/'));

async function createVersion(app, name, number, manager) {
  await app.VT.ui.app.ctx.nav('versionNew');
  await flush();
  const view = app.$('view');
  typeInto(inputs(rowByLabel(view, 'שם הגירסה'))[0], name);
  typeInto(inputs(rowByLabel(view, 'מספר גירסה'))[0], number);
  if (manager) setSelect(selects(rowByLabel(view, 'מנהל שחרור'))[0], manager);
  click(byText(view, 'button', 'צור גירסה'));
  await flush();
}

test('creating a version with permissions set up adds the creator and the chosen release manager as members and authorizes the write', async () => {
  const app = await bootAs(LEAD, { world: W.world() });
  const before = listFiles(app, 'versions').length;
  await createVersion(app, 'חדשה', '7.0.0', 'usr_sys00001');
  const created = listFiles(app, 'versions').filter((f) => app.mem.peek(f).meta.versionNumber.value === '7.0.0');
  assert.strictEqual(created.length, 1);
  assert.strictEqual(listFiles(app, 'versions').length, before + 1);
  const doc = app.mem.peek(created[0]);
  assert.deepStrictEqual(Object.keys(doc.members).sort(), [LEAD, 'usr_sys00001'].sort());
  assert.strictEqual(doc.members[LEAD].via, 'creator');
  assert.strictEqual(doc.members.usr_sys00001.via, 'releaseManager');
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('a user without version.create in any system gets no creation form, only the explanation, and nothing is written', async () => {
  const app = await bootAs(NONE, { world: W.world() });
  const before = listFiles(app, 'versions').length;
  await app.VT.ui.app.ctx.nav('versionNew');
  await flush();
  assert.ok(viewText(app).indexOf('אין לך הרשאה ליצור גירסה באף מערכת') !== -1);
  assert.strictEqual(byText(app.$('view'), 'button', 'צור גירסה'), undefined);
  assert.strictEqual(listFiles(app, 'versions').length, before);
});

test('a version written through the store without version.create is refused even though the UI was bypassed', async () => {
  const app = await bootAs(NONE, { world: W.world() });
  const ctx = app.VT.ui.app.ctx;
  const doc = W.makeVersion(W.PRD_A, '8.0.0', {}).doc;
  doc.origin.createdBy = { id: ctx.user.id, name: ctx.user.name };
  const r = await ctx.store.createDocument('versions/forced.json', doc, { actor: ctx.user });
  assert.strictEqual(r.status, 'forbidden');
  assert.strictEqual(await app.mem.exists('versions/forced.json'), false);
});

test('without a permissions file a new version has no members map (unchanged behaviour)', async () => {
  const w = W.world();
  delete w.perms;
  const app = await bootAs(LEAD, { world: w });
  await createVersion(app, 'ישנה', '6.0.0', '');
  const created = listFiles(app, 'versions').filter((f) => app.mem.peek(f).meta.versionNumber.value === '6.0.0');
  assert.strictEqual(app.mem.peek(created[0]).members, undefined);
});

test('a new template needs template.create: no card for a viewer, created for a lead', async () => {
  const w = W.world();
  const viewer = await bootAs('usr_sys00001', { world: w });
  click(tab(viewer, 'תבניות'));
  await flush();
  assert.strictEqual(byText(viewer.$('view'), 'button', '+ תבנית חדשה'), undefined);
  const lead = await bootAs(LEAD, { world: w, fakeFs: H.createFakeFs() });
  click(tab(lead, 'תבניות'));
  await flush();
  click(byText(lead.$('view'), 'button', '+ תבנית חדשה'));
  await flush();
  typeInto(inputs(lead.$('modal-root'))[0], 'תבנית מותרת');
  click(modalBtn(lead, 'אישור'));
  await flush();
  assert.ok(listFiles(lead, 'templates').some((f) => lead.mem.peek(f).def.name === 'תבנית מותרת'));
  assert.deepStrictEqual(lead.errorToasts(), []);
});

function editorWorld() {
  const w = W.world({ extraRoles: { editor: ['version.view', 'version.meta.edit'] }, extraUsers: { [EDITOR]: { name: 'עורך', positions: [], directRoles: ['editor'] } }, extraMemberships: [W.PRD_A + ':' + EDITOR] });
  Object.keys(w.versions).forEach((f) => { w.versions[f].rules.requireNoteOnOverride = false; });
  return w;
}

test('changing the release manager adds that user as a member in the same save, even for an editor who may not manage members', async () => {
  const w = editorWorld();
  const app = await bootAs(EDITOR, { world: w, hash: '#/version?file=' + encodeURIComponent(w.files.a1) });
  const view = app.$('view');
  setSelect(selects(rowByLabel(view, 'מנהל שחרור'))[0], 'usr_sys00001');
  assert.ok(app.VT.ui.app.ctx, 'the form is open');
  click(byText(app.$('view'), 'button', 'שמור'));
  await flush();
  const doc = app.mem.peek('versions/' + w.files.a1);
  assert.strictEqual(doc.meta.releaseManager.value, 'usr_sys00001');
  assert.strictEqual(doc.members.usr_sys00001.via, 'releaseManager');
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('changing the release manager twice before saving leaves only the last one as an automatic member', async () => {
  const w = editorWorld();
  const app = await bootAs(EDITOR, { world: w, hash: '#/version?file=' + encodeURIComponent(w.files.a1) });
  const sel = selects(rowByLabel(app.$('view'), 'מנהל שחרור'))[0];
  setSelect(sel, 'usr_sys00001');
  setSelect(sel, 'usr_boss0001');
  click(byText(app.$('view'), 'button', 'שמור'));
  await flush();
  const doc = app.mem.peek('versions/' + w.files.a1);
  assert.strictEqual(doc.members.usr_sys00001, undefined);
  assert.strictEqual(doc.members.usr_boss0001.via, 'releaseManager');
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('the settings screen edits the positions list of a schema-2 file (positions key; the legacy roles mirror stays frozen)', async () => {
  const w = W.world({ enforcement: 'off' });
  const app = await bootAs('usr_boss0001', { world: w });
  const frozen = JSON.stringify(app.mem.peek('config/settings.json').roles.list);
  click(tab(app, 'הגדרות'));
  await flush();
  const card = findAll(app.$('view'), (n) => n.tag === 'div' && /(^| )card( |$)/.test(n.className) && findAll(n, (h) => h.tag === 'h3' && textOf(h).trim() === 'תפקידים').length > 0)[0];
  const [idInput, nameInput] = inputs(card).filter((n) => n.attrs.placeholder);
  typeInto(idInput, 'architect');
  typeInto(nameInput, 'ארכיטקט');
  click(byText(card, 'button', '+ הוספה'));
  await flush();
  click(byText(app.$('view'), 'button', 'שמור'));
  await flush();
  const disk = app.mem.peek('config/settings.json');
  assert.ok(disk.positions.list.some((r) => r.id === 'architect'));
  assert.strictEqual(JSON.stringify(disk.roles.list), frozen);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('settings saved after the permission was revoked (stale screen) are refused: the message names the permission and the edit stays', async () => {
  const w = W.world();
  const app = await bootAs('usr_boss0001', { world: w });
  click(tab(app, 'הגדרות'));
  await flush();
  const perms = app.mem.peek('config/permissions.json');
  const boss = perms.roles.list.find((r) => r.id === 'boss');
  boss.objects = boss.objects.filter((o) => o !== 'settings.manage');
  app.mem.put('config/permissions.json', JSON.stringify(perms));
  const days = findAll(app.$('view'), (n) => n.tag === 'input' && n.attrs.type === 'number')[0];
  days.value = '9';
  require('./helpers/fakeDom.js').fire(days, 'change');
  click(byText(app.$('view'), 'button', 'שמור'));
  await flush();
  assert.strictEqual(app.mem.peek('config/settings.json').archiveAfterDays, 30);
  assert.ok(app.errorToasts().join(' ').indexOf('ניהול תפקידים והגדרות') !== -1);
  assert.ok(viewText(app).indexOf('שינויים שלא נשמרו') !== -1, 'still marked as unsaved');
});

void boot;
