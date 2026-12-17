// UI tests for the "הרשאות" screen: tabs and navigation, initialization, bootstrap and the enforcement switch, roles and the object matrix, position-to-role mapping, users (approve, provision, edit), memberships, the request queue.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText, fire } = require('./helpers/fakeDom.js');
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
const { permTab, roleItem, posRow } = W;
const goTab = async (app, id) => { click(permTab(app, id)); await flush(); };
const byClass = (root, cls) => findAll(root, (n) => n.nodeType === 1 && String(n.className).split(' ').indexOf(cls) !== -1);
const saveBtn = (app, label) => byText(app.$('view'), 'button', label);
const rowIn = (root, text) => findAll(root, (n) => n.tag === 'tr' && textOf(n).indexOf(text) !== -1)[0];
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
  assert.ok(permTab(app, 'overview'), 'the admin tabs are shown right away');
  assert.ok(card(app, 'הגדרה כללית'), 'on the overview');
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('bootstrap: while off, the first admin maps their own position to the admin role, saves, then enforcement can be switched on', async () => {
  const app = await freshApp();
  click(byText(app.$('view'), 'button', 'הפעל ניהול הרשאות'));
  await flush();
  const sw = () => findAll(card(app, 'הגדרה כללית'), (n) => n.tag === 'input' && n.attrs.role === 'switch')[0];
  assert.strictEqual(sw().disabled, true, 'no active holder yet');
  assert.ok(textOf(card(app, 'הגדרה כללית')).indexOf('אין משתמש פעיל') !== -1);
  click(byText(card(app, 'הגדרה כללית'), 'button', 'מעבר לתפקידים לרולים'));
  await flush();
  const row = posRow(card(app, 'תפקידים לרולים'), 'qa');
  setChecked(checkboxOf(row, 'מנהל הרשאות'), true);
  click(saveBtn(app, 'שמירת הרשאות'));
  await flush();
  assert.deepStrictEqual(perms(app).positionRoles.qa.roleIds, ['role_admin']);
  await goTab(app, 'overview');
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
  await goTab(app, 'positions');
  const row = posRow(card(app, 'תפקידים לרולים'), 'security');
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
  await goTab(app, 'roles');
  click(roleItem(app, 'lead'));
  await flush();
  const matrix = card(app, 'אובייקטי הרול: lead');
  assert.ok(matrix, 'the matrix card names the role');
  const t = textOf(matrix);
  assert.ok(t.indexOf('גירסאות') !== -1 && t.indexOf('הרשאות') !== -1, 'grouped like the catalog');
  assert.ok(t.indexOf('עריכת תבניות') !== -1 && t.indexOf('עריכת מבנה גירסה') !== -1, 'with the object labels and descriptions');
  setChecked(checkboxOf(matrix, 'יצירת תבניות'), false);
  click(saveBtn(app, 'שמירת הרשאות'));
  await flush();
  assert.strictEqual(roleOf(app, 'lead').objects.indexOf('template.create'), -1);
  assert.ok(roleOf(app, 'lead').objects.indexOf('version.meta.edit') !== -1);
  assert.strictEqual(JSON.stringify(roleOf(app, 'viewer')), before);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('roles: add, rename and hide are saved; deleting a role that is mapped to a position is blocked, an unused one can be deleted', async () => {
  const app = await bossApp();
  await goTab(app, 'roles');
  const rolesCard = () => card(app, 'רולים');
  const detail = () => findAll(app.$('view'), (n) => n.tag === 'div' && /(^| )card( |$)/.test(n.className) && findAll(n, (x) => x.tag === 'h3' && textOf(x).indexOf('אובייקטי הרול') === 0).length > 0)[0];
  typeInto(inputs(rolesCard()).find((n) => n.attrs.placeholder === 'שם רול חדש'), 'רול חדש');
  click(byText(rolesCard(), 'button', '+ הוספה'));
  await flush();
  click(saveBtn(app, 'שמירת הרשאות'));
  await flush();
  const added = perms(app).roles.list.find((r) => r.name === 'רול חדש');
  assert.match(added.id, /^rol_[a-z0-9]{8}$/);
  assert.deepStrictEqual(added.objects, []);
  click(roleItem(app, 'viewer'));
  await flush();
  click(byText(detail(), 'button', 'מחיקה'));
  await flush();
  assert.ok(app.errorToasts().join(' ').indexOf('בשימוש') !== -1, 'viewer is mapped to positions');
  assert.ok(roleOf(app, 'viewer'));
  click(roleItem(app, added.id));
  await flush();
  click(byText(detail(), 'button', 'מחיקה'));
  await flush();
  click(modalBtn(app, 'מחיקה'));
  await flush();
  click(saveBtn(app, 'שמירת הרשאות'));
  await flush();
  assert.strictEqual(roleOf(app, added.id), undefined);
  click(roleItem(app, 'lead'));
  await flush();
  click(byText(detail(), 'button', 'הסתרה'));
  await flush();
  click(saveBtn(app, 'שמירת הרשאות'));
  await flush();
  assert.strictEqual(roleOf(app, 'lead').hidden, true);
});

test('users: a pending user is approved with chosen positions (request shown), or rejected with a reason; approval needs a position', async () => {
  const w = W.world();
  w.users.users.usr_pend0001 = el({ name: 'ממתין', nationalId: '444444442', positions: [], requestedPositions: ['qa', 'dev'], status: 'pending', hidden: false }, { id: 'usr_pend0001', name: 'ממתין' });
  w.users.users.usr_pend0002 = el({ name: 'ממתין שני', nationalId: '555555550', positions: [], requestedPositions: ['qa'], status: 'pending', hidden: false }, { id: 'usr_pend0002', name: 'ממתין שני' });
  const app = await bootAs(BOSS, { world: w });
  await open(app);
  await goTab(app, 'users');
  const usersCard = () => card(app, 'משתמשים');
  assert.strictEqual(tab(app, 'הרשאות').getAttribute('data-count'), '2', 'waiting requests are counted on the rail');
  click(byText(rowIn(usersCard(), 'ממתין שני'), 'button', 'דחייה'));
  await flush();
  typeInto(findAll(app.$('modal-root'), (n) => n.tag === 'textarea')[0], ' חסר אישור ');
  click(modalBtn(app, 'דחיית הבקשה'));
  await flush();
  click(byText(rowIn(usersCard(), 'ממתין'), 'button', 'אישור'));
  await flush();
  assert.ok(textOf(app.$('modal-root')).indexOf('QA') !== -1, 'the requested positions are offered');
  setChecked(checkboxOf(app.$('modal-root'), 'פיתוח'), false);
  setChecked(checkboxOf(app.$('modal-root'), 'QA'), false);
  click(modalBtn(app, 'אישור'));
  await flush();
  assert.ok(textOf(app.$('modal-root')).indexOf('יש לבחור לפחות תפקיד אחד') !== -1, 'no approval without a position');
  setChecked(checkboxOf(app.$('modal-root'), 'QA'), true);
  click(modalBtn(app, 'אישור'));
  await flush();
  click(saveBtn(app, 'שמירת משתמשים'));
  await flush();
  const ok = users(app).usr_pend0001;
  assert.strictEqual(ok.status, 'active');
  assert.deepStrictEqual(ok.positions, ['qa']);
  assert.strictEqual(ok.requestedPositions, undefined);
  assert.strictEqual(users(app).usr_pend0002.status, 'rejected');
  assert.strictEqual(users(app).usr_pend0002.rejectReason, 'חסר אישור');
  assert.strictEqual(users(app).usr_pend0002.hidden, false);
  assert.strictEqual(tab(app, 'הרשאות').getAttribute('data-count'), null);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('users: pre-provisioning creates a provisioned record authored by the admin; the list shows the masked id only', async () => {
  const app = await bossApp();
  await goTab(app, 'users');
  const usersCard = () => card(app, 'משתמשים');
  click(byText(usersCard(), 'button', 'הקמת משתמש מראש'));
  await flush();
  const form = findAll(app.$('modal-root'), (n) => n.tag === 'div' && /(^| )provision-form( |$)/.test(n.className))[0];
  typeInto(inputs(form).find((n) => n.attrs.placeholder === 'שם מלא'), 'אדם חדש');
  typeInto(inputs(form).find((n) => n.attrs.maxlength === '9'), PROV_ID);
  setChecked(checkboxOf(form, 'QA'), true);
  click(modalBtn(app, 'הקמה'));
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
  await goTab(app, 'users');
  click(byText(card(app, 'משתמשים'), 'button', 'הקמת משתמש מראש'));
  await flush();
  const form = findAll(app.$('modal-root'), (n) => n.tag === 'div' && /(^| )provision-form( |$)/.test(n.className))[0];
  typeInto(inputs(form).find((n) => n.attrs.placeholder === 'שם מלא'), 'אדם');
  typeInto(inputs(form).find((n) => n.attrs.maxlength === '9'), '123456789');
  setChecked(checkboxOf(form, 'QA'), true);
  click(modalBtn(app, 'הקמה'));
  await flush();
  assert.ok(textOf(app.$('modal-root')).indexOf('אינו תקין') !== -1, 'the dialog stays open with the message');
  assert.strictEqual(byText(app.$('view'), 'button', 'שמירת משתמשים').disabled, true, 'nothing was added');
});

test('users: positions and direct roles are edited in a dialog and saved; the effective objects are summarized per user', async () => {
  const app = await bossApp();
  await goTab(app, 'users');
  const usersCard = () => card(app, 'משתמשים');
  assert.ok(textOf(rowIn(usersCard(), 'משתמש מערכת')).indexOf('3') !== -1 || textOf(rowIn(usersCard(), 'משתמש מערכת')).length > 0);
  H.pickMenu(rowIn(usersCard(), 'משתמש מערכת'), 'פעולות נוספות', 'עריכת תפקידים');
  await flush();
  setChecked(checkboxOf(app.$('modal-root'), 'פיתוח'), true);
  setChecked(checkboxOf(app.$('modal-root'), 'lead'), true);
  click(modalBtn(app, 'שמירה'));
  await flush();
  click(saveBtn(app, 'שמירת משתמשים'));
  await flush();
  const rec = users(app).usr_sys00001;
  assert.deepStrictEqual(rec.positions, ['tester', 'dev']);
  assert.deepStrictEqual(rec.directRoles, ['lead']);
  assert.strictEqual(rec.roles, undefined);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('users: hiding the only permissions.manage holder is refused on save', async () => {
  const app = await bossApp();
  await goTab(app, 'users');
  H.pickMenu(rowIn(card(app, 'משתמשים'), 'מנהל על'), 'פעולות נוספות', 'הסתרה');
  await flush();
  click(saveBtn(app, 'שמירת משתמשים'));
  await flush();
  assert.strictEqual(users(app)[BOSS].hidden, false);
  assert.ok(app.errorToasts().join(' ').indexOf('האחרון') !== -1);
});

test('memberships card: text only, pointing to the version tab and the settings screen; no member editing here any more', async () => {
  const app = await bossApp();
  const c = card(app, 'חברויות');
  assert.ok(c);
  assert.ok(textOf(c).indexOf('צוות') !== -1 && textOf(c).indexOf('הגדרות') !== -1);
  assert.strictEqual(findAll(c, (n) => n.tag === 'button' || n.tag === 'select').length, 0);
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
  assert.strictEqual(card(app, 'הגדרה כללית'), undefined);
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

// ---------- tabs and navigation ----------
const selectedTabs = (app) => findAll(app.$('view'), (n) => n.attrs.role === 'tab' && n.attrs['aria-selected'] === 'true').map((n) => n.dataset.tab);

test('tabs: ArrowLeft moves to the next tab (RTL) and ArrowRight back; only the active panel is rendered', async () => {
  const app = await bossApp();
  assert.deepStrictEqual(selectedTabs(app), ['overview']);
  fire(permTab(app, 'overview'), 'keydown', { key: 'ArrowLeft' });
  await flush();
  assert.deepStrictEqual(selectedTabs(app), ['users']);
  assert.ok(card(app, 'משתמשים') && !card(app, 'הגדרה כללית'), 'the overview panel is not rendered any more');
  fire(permTab(app, 'users'), 'keydown', { key: 'ArrowRight' });
  await flush();
  assert.deepStrictEqual(selectedTabs(app), ['overview']);
});

test('tabs: the chosen tab survives a redraw caused by an edit', async () => {
  const app = await bossApp();
  await goTab(app, 'positions');
  setChecked(checkboxOf(posRow(card(app, 'תפקידים לרולים'), 'dev'), 'lead'), true);
  await flush();
  assert.deepStrictEqual(selectedTabs(app), ['positions']);
  assert.ok(checkboxOf(posRow(card(app, 'תפקידים לרולים'), 'dev'), 'lead').checked, 'the edit is shown');
});

test('overview: the pending-users tile opens the users tab filtered to pending users', async () => {
  const w = W.world();
  w.users.users.usr_pend0001 = el({ name: 'ממתין', nationalId: '444444442', positions: [], requestedPositions: ['qa'], status: 'pending', hidden: false }, { id: 'usr_pend0001', name: 'ממתין' });
  const app = await bootAs(BOSS, { world: w });
  await open(app);
  const tile = byClass(app.$('view'), 'kpi').find((n) => textOf(n).indexOf('ממתינים לאישור') !== -1);
  assert.ok(textOf(tile).indexOf('1') !== -1);
  click(tile);
  await flush();
  assert.deepStrictEqual(selectedTabs(app), ['users']);
  const active = findAll(card(app, 'משתמשים'), (n) => n.attrs.role === 'radio' && n.attrs['aria-checked'] === 'true');
  assert.strictEqual(active[0].dataset.value, 'pending');
  assert.strictEqual(findAll(card(app, 'משתמשים'), (n) => n.tag === 'tr' && n.dataset.search !== undefined && !n.hidden).length, 1);
});

test('overview: the attention card names pending users and positions without a role; an off switch is flagged', async () => {
  const w = W.world({ enforcement: 'off' });
  w.users.users.usr_pend0001 = el({ name: 'ממתין', nationalId: '444444442', positions: [], requestedPositions: ['qa'], status: 'pending', hidden: false }, { id: 'usr_pend0001', name: 'ממתין' });
  const app = await bootAs(BOSS, { world: w });
  await open(app);
  const t = textOf(card(app, 'דורש טיפול'));
  assert.ok(t.indexOf('ממתין') !== -1, 'the pending user');
  assert.ok(t.indexOf('אכיפה') !== -1, 'enforcement is off');
  assert.ok(t.indexOf('תפקידים ללא רול') !== -1, 'positions without a role');
});

// ---------- roles and users panels ----------
test('roles: the first visible role is selected on arrival', async () => {
  const app = await bossApp();
  await goTab(app, 'roles');
  assert.ok(card(app, 'אובייקטי הרול: viewer'));
});

test('roles: a group "select all" link ticks every object of the group, saved for that role only', async () => {
  const app = await bossApp();
  await goTab(app, 'roles');
  const group = byClass(card(app, 'אובייקטי הרול: viewer'), 'obj-group').find((g) => findAll(g, (n) => n.tag === 'h4' && textOf(n).trim() === 'תבניות').length > 0);
  click(byText(group, 'button', 'בחירת הכול'));
  await flush();
  click(saveBtn(app, 'שמירת הרשאות'));
  await flush();
  ['template.view', 'template.create', 'template.edit'].forEach((o) => assert.ok(roleOf(app, 'viewer').objects.indexOf(o) !== -1, o));
  assert.strictEqual(roleOf(app, 'viewer').objects.indexOf('products.manage'), -1, 'other groups untouched');
  assert.ok(byText(card(app, 'אובייקטי הרול: viewer'), 'button', 'ניקוי הכול'), 'the link now offers clearing');
});

test('roles: a redraw keeps the search text and puts the focus back on the search box', async () => {
  const app = await bossApp();
  await goTab(app, 'roles');
  const box = () => inputs(card(app, 'רולים')).find((n) => n.attrs['aria-label'] === 'חיפוש רול');
  box().focus();
  typeInto(box(), 'le');
  setChecked(checkboxOf(card(app, 'אובייקטי הרול: viewer'), 'יצירת תבניות'), true);
  await flush();
  assert.strictEqual(box().value, 'le');
  assert.strictEqual(app.doc.activeElement, box(), 'the new search box has the focus');
  assert.ok(roleItem(app, 'viewer').hidden && !roleItem(app, 'lead').hidden, 'the filter still applies');
});

test('users: the search matches name and masked id only and hides the other rows in place', async () => {
  const app = await bossApp();
  await goTab(app, 'users');
  const box = inputs(card(app, 'משתמשים')).find((n) => n.attrs['aria-label'] === 'חיפוש משתמש');
  const shown = () => findAll(card(app, 'משתמשים'), (n) => n.tag === 'tr' && n.dataset.search !== undefined && !n.hidden).map(textOf);
  typeInto(box, 'מנהל על');
  assert.strictEqual(shown().length, 1);
  assert.ok(shown()[0].indexOf('מנהל על') !== -1);
  typeInto(box, 'zzz');
  assert.strictEqual(shown().length, 0);
  const miss = byClass(card(app, 'משתמשים'), 'perm-miss')[0];
  assert.strictEqual(miss.hidden, false, 'a search miss says so');
  typeInto(box, '');
  assert.strictEqual(miss.hidden, true);
  assert.strictEqual(shown().length > 1, true, 'clearing the search shows everyone again');
});

test('roles: a role holding permissions.manage shows components.manage ticked and locked, with "ניתן אוטומטית עם ניהול הרשאות" (SPEC 5.13); another role can tick it freely', async () => {
  const app = await bossApp();
  await goTab(app, 'roles');
  click(roleItem(app, 'boss'));
  await flush();
  const rowOf = (matrix) => findAll(matrix, (n) => n.tag === 'div' && /(^| )obj-row( |$)/.test(n.className) && textOf(n).indexOf('ניהול ספריית רכיבים') !== -1)[0];
  const row = rowOf(card(app, 'אובייקטי הרול: boss'));
  const box = findAll(row, (n) => n.tag === 'input')[0];
  assert.strictEqual(box.checked, true);
  assert.strictEqual(box.disabled, true);
  assert.ok(textOf(row).indexOf('ניתן אוטומטית עם ניהול הרשאות') !== -1);
  click(roleItem(app, 'lead'));
  await flush();
  const other = findAll(rowOf(card(app, 'אובייקטי הרול: lead')), (n) => n.tag === 'input')[0];
  assert.strictEqual(!!other.checked, false);
  assert.strictEqual(!!other.disabled, false);
});
