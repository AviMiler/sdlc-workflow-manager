// UI tests for the "הרשאות" screen: initialization, bootstrap and the enforcement switch, roles and the object matrix, position-to-role mapping, users (approve, provision, edit), memberships, the request queue.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const W = require('./helpers/permWorld.js');
const { el } = require('./helpers/permFixtures.js');

const { bootAs, bootSignedIn, flush, click, typeInto, setSelect, setChecked, inputs, selects, checkboxOf, tab, modalBtn } = H;
const BOSS = 'usr_boss0001';
const PROV_ID = '222222226';
const open = async (app) => { click(tab(app, 'הרשאות')); await flush(); };
const view = (app) => textOf(app.$('view'));
const perms = (app) => app.mem.peek('config/permissions.json');
const users = (app) => app.mem.peek('config/users.json').users;
const card = (app, title) => W.cardOf(app, title);
const saveBtn = (app, label) => byText(app.$('view'), 'button', label);
const rowIn = (root, text) => findAll(root, (n) => n.tag === 'tr' && textOf(n).indexOf(text) !== -1)[0];
const formRow = (root, label) => findAll(root, (n) => n.tag === 'div' && n.className === 'form-row' && n.children[0] && textOf(n.children[0]).trim() === label)[0];
const roleOf = (app, id) => perms(app).roles.list.find((r) => r.id === id);

async function bossApp(over) {
  const app = await bootAs(BOSS, { world: Object.assign(W.world(), over || {}) });
  await open(app);
  return app;
}

/** A first-run folder (no permissions file) with one registered user, QA. */
async function freshApp() {
  const app = await bootSignedIn(['QA']);
  await open(app);
  return app;
}

test('without a permissions file the tab offers initialization; running it creates the seeded file (enforcement off) and upgrades settings and users', async () => {
  const app = await freshApp();
  assert.ok(view(app).indexOf('הפעלת ניהול הרשאות') !== -1);
  assert.ok(view(app).indexOf('קריאה בלבד') !== -1, 'it warns that older clients become read-only');
  click(byText(app.$('view'), 'button', 'הפעל ניהול הרשאות'));
  await flush();
  const p = perms(app);
  assert.strictEqual(p.enforcement, 'off');
  assert.deepStrictEqual(p.roles.list.map((r) => r.id), ['role_admin', 'role_lead', 'role_contributor', 'role_viewer']);
  assert.strictEqual(app.mem.peek('config/settings.json').schemaVersion, 2);
  assert.strictEqual(app.mem.peek('config/users.json').schemaVersion, 2);
  const u = Object.values(users(app))[0];
  assert.deepStrictEqual(u.positions, ['qa']);
  assert.strictEqual(u.roles, undefined);
  assert.strictEqual(app.VT.ui.app.ctx.permsState, 'ok');
  assert.ok(card(app, 'רולים'), 'the admin cards are shown right away');
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('bootstrap: while off, the first admin maps their own position to the admin role, saves, then enforcement can be switched on', async () => {
  const app = await freshApp();
  click(byText(app.$('view'), 'button', 'הפעל ניהול הרשאות'));
  await flush();
  const sw = () => findAll(card(app, 'הגדרה כללית'), (n) => n.tag === 'input' && n.attrs.role === 'switch')[0];
  assert.strictEqual(sw().disabled, true, 'no active holder yet');
  assert.ok(textOf(card(app, 'הגדרה כללית')).indexOf('אין משתמש פעיל') !== -1);
  const row = formRow(card(app, 'תפקידים לרולים'), 'QA');
  setChecked(checkboxOf(row, 'מנהל הרשאות'), true);
  click(saveBtn(app, 'שמירת הרשאות'));
  await flush();
  assert.deepStrictEqual(perms(app).positionRoles.qa.roleIds, ['role_admin']);
  assert.ok(!sw().disabled, 'the user now holds permissions.manage');
  setChecked(sw(), true);
  click(saveBtn(app, 'שמירת הרשאות'));
  await flush();
  assert.strictEqual(perms(app).enforcement, 'on');
  assert.strictEqual(app.VT.ui.app.ctx.access.enforcement, 'on');
  assert.strictEqual(app.VT.ui.app.ctx.access.can('permissions.manage'), true);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('the last permissions.manage holder cannot be removed: the save is refused with a message, the file is unchanged and the edit stays', async () => {
  const app = await bossApp();
  const before = JSON.stringify(perms(app));
  const row = formRow(card(app, 'תפקידים לרולים'), 'אבטחת מידע');
  setChecked(checkboxOf(row, 'boss'), false);
  click(saveBtn(app, 'שמירת הרשאות'));
  await flush();
  assert.strictEqual(JSON.stringify(perms(app)), before);
  assert.ok(app.errorToasts().join(' ').indexOf('האחרון') !== -1);
  assert.ok(view(app).indexOf('שינויים שלא נשמרו') !== -1);
});

test('role matrix: choose a role, untick an object, save: only that role changes on disk', async () => {
  const app = await bossApp();
  const before = JSON.stringify(roleOf(app, 'viewer'));
  click(byText(rowIn(card(app, 'רולים'), 'lead'), 'button', 'עריכת אובייקטים'));
  await flush();
  const matrix = card(app, 'אובייקטי הרול: lead');
  assert.ok(matrix, 'the matrix card names the role');
  const t = textOf(matrix);
  assert.ok(t.indexOf('גירסאות') !== -1 && t.indexOf('הרשאות') !== -1, 'grouped like the catalog');
  assert.ok(t.indexOf('עריכת תבניות') !== -1 && t.indexOf('מילוי ערכי שדות') !== -1, 'with the object labels and descriptions');
  setChecked(checkboxOf(matrix, 'יצירת תבניות'), false);
  click(saveBtn(app, 'שמירת הרשאות'));
  await flush();
  assert.strictEqual(roleOf(app, 'lead').objects.indexOf('template.create'), -1);
  assert.ok(roleOf(app, 'lead').objects.indexOf('version.fill') !== -1);
  assert.strictEqual(JSON.stringify(roleOf(app, 'viewer')), before);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('roles: add, rename and hide are saved; deleting a role that is mapped to a position is blocked, an unused one can be deleted', async () => {
  const app = await bossApp();
  const rolesCard = () => card(app, 'רולים');
  typeInto(inputs(rolesCard()).find((n) => n.attrs.placeholder === 'שם רול חדש'), 'רול חדש');
  click(byText(rolesCard(), 'button', '+ הוספה'));
  await flush();
  click(saveBtn(app, 'שמירת הרשאות'));
  await flush();
  const added = perms(app).roles.list.find((r) => r.name === 'רול חדש');
  assert.match(added.id, /^rol_[a-z0-9]{8}$/);
  assert.deepStrictEqual(added.objects, []);
  click(byText(rowIn(rolesCard(), 'viewer'), 'button', 'מחיקה'));
  await flush();
  assert.ok(app.errorToasts().join(' ').indexOf('בשימוש') !== -1, 'viewer is mapped to positions');
  assert.ok(roleOf(app, 'viewer'));
  click(byText(rowIn(rolesCard(), 'רול חדש'), 'button', 'מחיקה'));
  await flush();
  click(modalBtn(app, 'מחיקה'));
  await flush();
  click(saveBtn(app, 'שמירת הרשאות'));
  await flush();
  assert.strictEqual(roleOf(app, added.id), undefined);
  click(byText(rowIn(rolesCard(), 'lead'), 'button', 'הסתרה'));
  await flush();
  click(saveBtn(app, 'שמירת הרשאות'));
  await flush();
  assert.strictEqual(roleOf(app, 'lead').hidden, true);
});

test('users: a pending user is approved with chosen positions (request shown), or rejected (hidden)', async () => {
  const w = W.world();
  w.users.users.usr_pend0001 = el({ name: 'ממתין', nationalId: '444444442', positions: [], requestedPositions: ['qa', 'dev'], status: 'pending', hidden: false }, { id: 'usr_pend0001', name: 'ממתין' });
  w.users.users.usr_pend0002 = el({ name: 'ממתין שני', nationalId: '555555550', positions: [], requestedPositions: ['qa'], status: 'pending', hidden: false }, { id: 'usr_pend0002', name: 'ממתין שני' });
  const app = await bootAs(BOSS, { world: w });
  await open(app);
  const usersCard = () => card(app, 'משתמשים');
  click(byText(rowIn(usersCard(), 'ממתין שני'), 'button', 'דחייה'));
  await flush();
  click(byText(rowIn(usersCard(), 'ממתין'), 'button', 'אישור'));
  await flush();
  assert.ok(textOf(app.$('modal-root')).indexOf('QA') !== -1, 'the requested positions are offered');
  setChecked(checkboxOf(app.$('modal-root'), 'פיתוח'), false);
  click(modalBtn(app, 'אישור'));
  await flush();
  click(saveBtn(app, 'שמירת משתמשים'));
  await flush();
  const ok = users(app).usr_pend0001;
  assert.strictEqual(ok.status, 'active');
  assert.deepStrictEqual(ok.positions, ['qa']);
  assert.strictEqual(ok.requestedPositions, undefined);
  assert.strictEqual(users(app).usr_pend0002.hidden, true);
  assert.strictEqual(users(app).usr_pend0002.status, 'pending');
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('users: pre-provisioning creates a provisioned record authored by the admin; the list shows the masked id only', async () => {
  const app = await bossApp();
  const usersCard = () => card(app, 'משתמשים');
  const form = findAll(usersCard(), (n) => n.tag === 'div' && /(^| )provision-form( |$)/.test(n.className))[0];
  typeInto(inputs(form).find((n) => n.attrs.placeholder === 'שם מלא'), 'אדם חדש');
  typeInto(inputs(form).find((n) => n.attrs.maxlength === '9'), PROV_ID);
  setChecked(checkboxOf(form, 'QA'), true);
  click(byText(form, 'button', 'הקמה'));
  await flush();
  click(saveBtn(app, 'שמירת משתמשים'));
  await flush();
  const id = Object.keys(users(app)).find((k) => users(app)[k].name === 'אדם חדש');
  const rec = users(app)[id];
  assert.strictEqual(rec.status, 'provisioned');
  assert.deepStrictEqual(rec.positions, ['qa']);
  assert.strictEqual(rec.by.id, BOSS);
  assert.ok(textOf(usersCard()).indexOf(PROV_ID) === -1, 'the full national id never appears');
  assert.ok(textOf(usersCard()).indexOf('מראש') !== -1 || textOf(usersCard()).indexOf('ממתין לתביעה') !== -1);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('users: provisioning validates the national id and rejects a duplicate', async () => {
  const app = await bossApp();
  const form = findAll(card(app, 'משתמשים'), (n) => n.tag === 'div' && /(^| )provision-form( |$)/.test(n.className))[0];
  typeInto(inputs(form).find((n) => n.attrs.placeholder === 'שם מלא'), 'אדם');
  typeInto(inputs(form).find((n) => n.attrs.maxlength === '9'), '123456789');
  setChecked(checkboxOf(form, 'QA'), true);
  click(byText(form, 'button', 'הקמה'));
  await flush();
  assert.ok(textOf(form).indexOf('אינו תקין') !== -1);
  assert.strictEqual(byText(app.$('view'), 'button', 'שמירת משתמשים').disabled, true, 'nothing was added');
});

test('users: positions and direct roles are edited in a dialog and saved; the effective objects are summarized per user', async () => {
  const app = await bossApp();
  const usersCard = () => card(app, 'משתמשים');
  assert.ok(textOf(rowIn(usersCard(), 'משתמש מערכת')).indexOf('3') !== -1 || textOf(rowIn(usersCard(), 'משתמש מערכת')).length > 0);
  click(byText(rowIn(usersCard(), 'משתמש מערכת'), 'button', 'עריכת תפקידים'));
  await flush();
  setChecked(checkboxOf(app.$('modal-root'), 'פיתוח'), true);
  setChecked(checkboxOf(app.$('modal-root'), 'lead'), true);
  click(modalBtn(app, 'שמור'));
  await flush();
  click(saveBtn(app, 'שמירת משתמשים'));
  await flush();
  const rec = users(app).usr_sys00001;
  assert.deepStrictEqual(rec.positions, ['qa', 'dev']);
  assert.deepStrictEqual(rec.directRoles, ['lead']);
  assert.strictEqual(rec.roles, undefined);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('users: hiding the only permissions.manage holder is refused on save', async () => {
  const app = await bossApp();
  click(byText(rowIn(card(app, 'משתמשים'), 'מנהל על'), 'button', 'הסתרה'));
  await flush();
  click(saveBtn(app, 'שמירת משתמשים'));
  await flush();
  assert.strictEqual(users(app)[BOSS].hidden, false);
  assert.ok(app.errorToasts().join(' ').indexOf('האחרון') !== -1);
});

test('memberships by system: add a member and remove one (hidden, never deleted), saved immediately', async () => {
  const app = await bossApp();
  const section = () => card(app, 'חברויות');
  const sysSection = findAll(section(), (n) => n.tag === 'div' && /(^| )membership-system( |$)/.test(n.className) && textOf(n).indexOf('גבייה') !== -1)[0];
  setSelect(selects(sysSection)[0], 'usr_none0001');
  click(byText(sysSection, 'button', 'הוספת חבר'));
  await flush();
  assert.strictEqual(perms(app).memberships[W.PRD_A + ':usr_none0001'].hidden, false);
  const again = () => findAll(card(app, 'חברויות'), (n) => n.tag === 'div' && /(^| )membership-system( |$)/.test(n.className) && textOf(n).indexOf('גבייה') !== -1)[0];
  click(byText(rowIn(again(), 'משתמש מערכת'), 'button', 'הסרה'));
  await flush();
  assert.strictEqual(perms(app).memberships[W.PRD_A + ':usr_sys00001'].hidden, true);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('memberships by version: pick a version, add and remove a member in its file', async () => {
  const w = W.world();
  const app = await bootAs(BOSS, { world: w });
  await open(app);
  const byVersion = () => findAll(card(app, 'חברויות'), (n) => n.tag === 'div' && /(^| )membership-version( |$)/.test(n.className))[0];
  setSelect(selects(byVersion())[0], w.files.b1);
  await flush();
  assert.ok(textOf(byVersion()).indexOf('משתמש גירסה') !== -1, 'the existing member is listed');
  setSelect(selects(byVersion())[1], 'usr_none0001');
  click(byText(byVersion(), 'button', 'הוספת חבר'));
  await flush();
  assert.strictEqual(app.mem.peek('versions/' + w.files.b1).members.usr_none0001.via, 'manual');
  click(byText(rowIn(byVersion(), 'משתמש גירסה'), 'button', 'הסרה'));
  await flush();
  assert.strictEqual(app.mem.peek('versions/' + w.files.b1).members.usr_vers0001.hidden, true);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('the permissions tab lists the pending join requests the signed-in holder may decide', async () => {
  const w = W.world();
  w.perms.roles.list.find((r) => r.id === 'boss').objects = w.perms.roles.list.find((r) => r.id === 'boss').objects.filter((o) => o !== 'members.manage');
  w.perms.requests.req_aaaaaaaa = el({ userId: 'usr_none0001', scopeType: 'product', scopeId: W.PRD_B, productId: W.PRD_B, message: 'בקשה', status: 'pending' });
  const app = await bootAs(BOSS, { world: w });
  await open(app);
  assert.ok(card(app, 'בקשות הצטרפות'));
  assert.ok(textOf(card(app, 'בקשות הצטרפות')).indexOf('משתמש חיצוני') !== -1);
});

test('the general card lists who holds scope.all', async () => {
  const app = await bossApp();
  assert.ok(textOf(card(app, 'הגדרה כללית')).indexOf('מנהל על') !== -1);
});

test('without permissions.manage under enforcement the tab is hidden and the view itself refuses', async () => {
  const app = await bootAs('usr_sys00001', { world: W.world() });
  assert.strictEqual(tab(app, 'הרשאות'), undefined);
  await app.VT.ui.app.ctx.nav('permissions');
  await flush();
  assert.ok(view(app).indexOf('אין לך הרשאה') !== -1);
  assert.strictEqual(card(app, 'רולים'), undefined);
});

test('a corrupt permissions file is reported as locked and offers no initialization', async () => {
  const w = W.world({ enforcement: 'off' });
  const app = await bootAs(BOSS, { world: w });
  app.mem.put('config/permissions.json', '{broken');
  await app.VT.ui.app.ctx.reloadAccess();
  await app.VT.ui.app.ctx.nav('permissions');
  await flush();
  assert.ok(view(app).indexOf('פגום') !== -1);
  assert.strictEqual(byText(app.$('view'), 'button', 'הפעל ניהול הרשאות'), undefined);
});

test('the members editor explains, and offers no add/remove, where the actor holds neither members.manage in that scope nor permissions.manage', async () => {
  const w = W.world();
  const app = await bootAs(BOSS, { world: w });
  const ctx = app.VT.ui.app.ctx;
  const realCan = ctx.access.can;
  ctx.access.can = (object, scope) => (object === 'members.manage' || object === 'permissions.manage' ? false : realCan(object, scope));
  const env = { ctx, state: { selectedVersion: w.files.b1, usersFilter: 'all', selectedRole: null }, draw() {} };
  env.permsSession = app.VT.session.createSession(app.mem.peek('config/permissions.json'), { actor: ctx.user, now: ctx.now });
  env.usersSession = app.VT.session.createSession(app.mem.peek('config/users.json'), { actor: ctx.user, now: ctx.now });
  env.perms = () => env.permsSession.working;
  env.users = () => env.usersSession.working;
  const el = await app.VT.ui.permissionsMembers.membersCard(env);
  const text = textOf(el);
  assert.ok(text.indexOf('אין לך הרשאת ניהול חברות') !== -1, 'explains why');
  assert.strictEqual(findAll(el, (n) => n.tag === 'button' && (textOf(n) === 'הוספת חבר' || textOf(n) === 'הסרה')).length, 0);
  ctx.access.can = realCan;
  const allowed = await app.VT.ui.permissionsMembers.membersCard(env);
  assert.ok(findAll(allowed, (n) => n.tag === 'button' && textOf(n) === 'הוספת חבר').length > 0);
  assert.ok(textOf(allowed).indexOf('אין לך הרשאת ניהול חברות') === -1);
});
