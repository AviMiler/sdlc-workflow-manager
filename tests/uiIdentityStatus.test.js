// UI tests for identity under permissions: pending registration and the waiting screen, pre-provisioned users and the national-id claim, positions edits on schema-2 files.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const W = require('./helpers/permWorld.js');
const { makeUsers, makePerms } = require('./helpers/permFixtures.js');

const { boot, bootAs, flush, click, typeInto, setChecked, inputs, checkboxOf } = H;
const PROV_ID = '222222226';
const NEW_ID = '111111118';

function world(over) {
  const w = W.world(over);
  w.users = makeUsers(Object.assign({
    usr_sys00001: { name: 'משתמש מערכת', nationalId: '333333334', positions: ['qa'] },
    usr_prov0001: { name: 'מראש', nationalId: PROV_ID, positions: ['qa'], status: 'provisioned' },
    usr_pend0001: { name: 'ממתין', nationalId: '444444442', positions: [], requestedPositions: ['qa'], status: 'pending' },
    usr_boss0001: { name: 'מנהל על', nationalId: '555555550', positions: ['security'] }
  }, over && over.users || {}));
  return w;
}
const bootFresh = async (w) => boot({ fakeFs: H.seedWorld(H.createDataFolder(), w) });
const cardByTitle = (app, title) => findAll(app.$('view'), (n) => n.tag === 'div' && /(^| )card( |$)/.test(n.className) && findAll(n, (h) => h.tag === 'h3' && textOf(h).trim() === title).length > 0)[0];
const usersOnDisk = (app) => app.mem.peek('config/users.json').users;
const idOf = (app, name) => Object.keys(usersOnDisk(app)).find((k) => usersOnDisk(app)[k].name === name);

async function register(app, name, nationalId, positionLabel) {
  const card = cardByTitle(app, 'רישום בפעם הראשונה');
  typeInto(inputs(card).find((n) => n.attrs.type === 'text'), name);
  typeInto(inputs(card).find((n) => n.attrs.maxlength === '9'), nationalId);
  setChecked(checkboxOf(card, positionLabel), true);
  click(byText(card, 'button', 'הרשמה והמשך'));
  await flush();
}

test('registering while permissions are enforced stores a pending user with no positions and shows the waiting screen with no navigation', async () => {
  const app = await bootFresh(world());
  await register(app, 'דנה חדשה', NEW_ID, 'QA');
  const id = idOf(app, 'דנה חדשה');
  const rec = usersOnDisk(app)[id];
  assert.strictEqual(rec.status, 'pending');
  assert.deepStrictEqual(rec.positions, []);
  assert.deepStrictEqual(rec.requestedPositions, ['qa']);
  assert.strictEqual(rec.roles, undefined);
  assert.ok(textOf(app.$('view')).indexOf('ההרשמה ממתינה לאישור') !== -1);
  assert.ok(textOf(app.$('view')).indexOf('QA') !== -1, 'the requested positions are shown');
  assert.strictEqual(findAll(app.$('topbar'), (n) => n.tag === 'button').length, 0, 'no tabs while waiting');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(app.VT.ui.app.ctx.access.objects)), []);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('the waiting screen checks again: still pending says so, after approval it opens the dashboard', async () => {
  const w = world();
  const app = await bootAs('usr_pend0001', { world: w });
  assert.ok(textOf(app.$('view')).indexOf('ההרשמה ממתינה לאישור') !== -1);
  click(byText(app.$('view'), 'button', 'בדיקה מחדש'));
  await flush();
  assert.ok(textOf(app.$('view')).indexOf('ההרשמה ממתינה לאישור') !== -1);
  const users = app.mem.peek('config/users.json');
  users.users.usr_pend0001.status = 'active';
  users.users.usr_pend0001.positions = ['qa'];
  delete users.users.usr_pend0001.requestedPositions;
  app.mem.put('config/users.json', JSON.stringify(users));
  const perms = app.mem.peek('config/permissions.json');
  perms.memberships[W.PRD_A + ':usr_pend0001'] = { rev: 1, by: { id: 'x', name: 'x' }, at: W.NOW, note: '', history: [], hidden: false };
  app.mem.put('config/permissions.json', JSON.stringify(perms));
  click(byText(app.$('view'), 'button', 'בדיקה מחדש'));
  await flush();
  assert.ok(byText(app.$('topbar'), 'button', 'שחרורים'), 'the tabs are back');
  assert.ok(textOf(app.$('view')).indexOf('הרשמה ממתינה') === -1);
});

test('a pending user stays on the waiting screen when the address bar changes, and the rail stays empty', async () => {
  const app = await bootAs('usr_pend0001', { world: world() });
  await H.goHash(app, '#/dashboard');
  assert.ok(textOf(app.$('view')).indexOf('ההרשמה ממתינה לאישור') !== -1);
  assert.strictEqual(findAll(app.$('topbar'), (n) => n.tag === 'button').length, 0);
});

test('a rejected user sees the reason and can send the request again, which returns them to the waiting screen', async () => {
  const w = world({ users: { usr_rej00001: { name: 'נדחה', nationalId: '666666664', positions: [], requestedPositions: ['qa'], status: 'rejected', rejectReason: 'פרטים שגויים' } } });
  const app = await bootAs('usr_rej00001', { world: w });
  assert.ok(textOf(app.$('view')).indexOf('הבקשה נדחתה') !== -1);
  assert.ok(textOf(app.$('view')).indexOf('פרטים שגויים') !== -1);
  click(byText(app.$('view'), 'button', 'שליחת הבקשה מחדש'));
  await flush();
  const rec = usersOnDisk(app).usr_rej00001;
  assert.strictEqual(rec.status, 'pending');
  assert.strictEqual(rec.rejectReason, undefined);
  assert.deepStrictEqual(rec.requestedPositions, ['qa']);
  assert.ok(textOf(app.$('view')).indexOf('ההרשמה ממתינה לאישור') !== -1);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('a pending user under enforcement off is not held up (everything is allowed while permissions are off)', async () => {
  const w = world({ enforcement: 'off' });
  const app = await bootAs('usr_pend0001', { world: w });
  assert.ok(textOf(app.$('view')).indexOf('ההרשמה ממתינה לאישור') === -1);
});

test('registering with permissions initialized but enforcement off creates an active user in the new schema (positions, status active)', async () => {
  const app = await bootFresh(world({ enforcement: 'off' }));
  await register(app, 'דנה חדשה', NEW_ID, 'QA');
  const rec = usersOnDisk(app)[idOf(app, 'דנה חדשה')];
  assert.strictEqual(rec.status, 'active');
  assert.deepStrictEqual(rec.positions, ['qa']);
  assert.strictEqual(rec.roles, undefined);
});

test('the "who are you" list does not offer pre-provisioned users', async () => {
  const app = await bootFresh(world());
  const pick = cardByTitle(app, 'כבר רשומים? בחרו את עצמכם');
  const options = H.openCombo(pick).map(textOf).join('|');
  assert.ok(options.indexOf('משתמש מערכת') !== -1);
  assert.ok(options.indexOf('מראש') === -1);
});

test('claiming a pre-provisioned record with the matching national id activates it and signs the person in', async () => {
  const app = await bootFresh(world());
  const card = cardByTitle(app, 'כניסה עם תעודת זהות');
  assert.ok(card);
  typeInto(inputs(card).find((n) => n.attrs.maxlength === '9'), PROV_ID);
  click(byText(card, 'button', 'כניסה'));
  await flush();
  const rec = usersOnDisk(app).usr_prov0001;
  assert.strictEqual(rec.status, 'active');
  assert.deepStrictEqual(rec.positions, ['qa']);
  assert.strictEqual(rec.by.id, 'usr_prov0001', 'the claim is recorded as the person\'s own change');
  assert.strictEqual(app.store.get('vt.userId'), 'usr_prov0001');
  assert.strictEqual(app.VT.ui.app.ctx.user.id, 'usr_prov0001');
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('a wrong, malformed or already-claimed national id is refused and changes nothing', async () => {
  const app = await bootFresh(world());
  const before = JSON.stringify(usersOnDisk(app));
  for (const bad of ['999999990', '12345', '333333334']) {
    const card = cardByTitle(app, 'כניסה עם תעודת זהות');
    typeInto(inputs(card).find((n) => n.attrs.maxlength === '9'), bad);
    click(byText(card, 'button', 'כניסה'));
    await flush();
    assert.ok(/אינו תקין|לא נמצאה/.test(textOf(cardByTitle(app, 'כניסה עם תעודת זהות'))), bad);
  }
  assert.strictEqual(JSON.stringify(usersOnDisk(app)), before);
  assert.strictEqual(app.store.get('vt.userId'), undefined);
});

test('without any pre-provisioned record the claim card is not shown', async () => {
  const w = world();
  delete w.users.users.usr_prov0001;
  const app = await bootFresh(w);
  assert.strictEqual(cardByTitle(app, 'כניסה עם תעודת זהות'), undefined);
});

test('editing my positions on a schema-2 file writes positions (no legacy roles key)', async () => {
  const app = await bootAs('usr_sys00001', { world: world({ enforcement: 'off' }) });
  const done = app.VT.ui.app.ctx.editRoles();
  await flush();
  setChecked(checkboxOf(app.$('modal-root'), 'פיתוח'), true);
  click(byText(app.$('modal-root'), 'button', 'שמירה'));
  await done;
  await flush();
  const rec = usersOnDisk(app).usr_sys00001;
  assert.deepStrictEqual(rec.positions, ['qa', 'dev']);
  assert.strictEqual(rec.roles, undefined);
  assert.deepStrictEqual(app.errorToasts(), []);
});
