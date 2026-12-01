// Tests for the dual-key (positions | legacy roles) reading, user status and the new user builders in js/model/users.js, settings.js and identity.js.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const U = require('../js/model/users.js');
const SET = require('../js/model/settings.js');
const I = require('../js/model/identity.js');
const E = require('../js/core/elements.js');
const { DANA, YOSI, T0 } = require('./helpers/fixtures.js');

const el = (content) => E.newElement(content, DANA, T0);
const rng = () => 0.5;

function settingsOf(key) {
  const s = { schemaVersion: 1, products: el({ list: [] }), archiveAfterDays: 30, refreshSeconds: 30 };
  s[key] = el({ list: [{ id: 'qa', name: 'QA' }, { id: 'dev', name: 'פיתוח' }, { id: 'old', name: 'ישן', hidden: true }] });
  return s;
}

test('positionsOf reads positions first, then the legacy roles, else empty', () => {
  assert.deepStrictEqual(U.positionsOf({ positions: ['qa'], roles: ['dev'] }), ['qa']);
  assert.deepStrictEqual(U.positionsOf({ roles: ['dev'] }), ['dev']);
  assert.deepStrictEqual(U.positionsOf({ name: 'x' }), []);
  assert.deepStrictEqual(U.positionsOf(null), []);
});

test('statusOf defaults a missing status to active and passes the three real statuses through', () => {
  assert.strictEqual(U.statusOf({ name: 'x' }), 'active');
  assert.strictEqual(U.statusOf({ status: 'pending' }), 'pending');
  assert.strictEqual(U.statusOf({ status: 'provisioned' }), 'provisioned');
  assert.strictEqual(U.statusOf({ status: 'active' }), 'active');
  assert.strictEqual(U.statusOf({ status: 'weird' }), 'pending', 'an unknown status fails closed');
});

test('buildUser without options writes exactly today\'s shape (roles, no status)', () => {
  const { element } = U.buildUser({ name: ' דנה ', nationalId: '123456782', roles: ['qa'] }, T0, rng);
  assert.deepStrictEqual(E.contentOf(element), { name: 'דנה', nationalId: '123456782', roles: ['qa'], hidden: false });
});

test('buildUser with schema 2 writes positions and status active', () => {
  const { element } = U.buildUser({ name: 'דנה', nationalId: '123456782', roles: ['qa'] }, T0, rng, { schema: 2 });
  assert.deepStrictEqual(E.contentOf(element), { name: 'דנה', nationalId: '123456782', positions: ['qa'], status: 'active', hidden: false });
});

test('buildUser pending keeps the chosen positions only as a request and grants none', () => {
  const { id, element } = U.buildUser({ name: 'דנה', nationalId: '123456782', roles: ['qa', 'dev'] }, T0, rng, { schema: 2, pending: true });
  assert.deepStrictEqual(E.contentOf(element), { name: 'דנה', nationalId: '123456782', positions: [], requestedPositions: ['qa', 'dev'], status: 'pending', hidden: false });
  assert.strictEqual(element.by.id, id, 'the registrant is the author, as today');
});

test('buildProvisionedUser is authored by the admin, status provisioned, with the given positions', () => {
  const { id, element } = U.buildProvisionedUser({ name: 'יוסי', nationalId: '123456782', positions: ['qa'] }, DANA, T0, rng);
  assert.match(id, /^usr_[a-z0-9]{8}$/);
  assert.deepStrictEqual(E.contentOf(element), { name: 'יוסי', nationalId: '123456782', positions: ['qa'], status: 'provisioned', hidden: false });
  assert.strictEqual(element.by.id, DANA.id);
});

test('findClaimable returns only a visible provisioned record with that national id', () => {
  const doc = { users: {
    usr_prov0001: el({ name: 'א', nationalId: '123456782', positions: [], status: 'provisioned', hidden: false }),
    usr_hide0001: el({ name: 'ב', nationalId: '111111118', positions: [], status: 'provisioned', hidden: true }),
    usr_actv0001: el({ name: 'ג', nationalId: '222222226', positions: [], status: 'active', hidden: false }),
    usr_pend0001: el({ name: 'ד', nationalId: '333333334', positions: [], status: 'pending', hidden: false })
  } };
  assert.strictEqual(U.findClaimable(doc, '123456782'), 'usr_prov0001');
  assert.strictEqual(U.findClaimable(doc, '111111118'), null, 'hidden');
  assert.strictEqual(U.findClaimable(doc, '222222226'), null, 'already active');
  assert.strictEqual(U.findClaimable(doc, '333333334'), null, 'pending is not claimable');
  assert.strictEqual(U.findClaimable(doc, '999999999'), null);
});

test('claimContent changes only the status to active', () => {
  const e = el({ name: 'א', nationalId: '123456782', positions: ['qa'], status: 'provisioned', hidden: false });
  assert.deepStrictEqual(U.claimContent(e), { name: 'א', nationalId: '123456782', positions: ['qa'], status: 'active', hidden: false });
});

test('approveContent activates a pending user with the approved positions and drops the request and any legacy roles', () => {
  const e = el({ name: 'א', nationalId: '123456782', positions: [], requestedPositions: ['qa', 'dev'], status: 'pending', hidden: false });
  assert.deepStrictEqual(U.approveContent(e, ['qa']), { name: 'א', nationalId: '123456782', positions: ['qa'], status: 'active', hidden: false });
});

test('positionsContent sets positions and deletes the legacy roles key', () => {
  const e = el({ name: 'א', roles: ['dev'], hidden: false });
  const c = U.positionsContent(e, ['qa']);
  assert.deepStrictEqual(c, { name: 'א', positions: ['qa'], hidden: false });
  assert.strictEqual('roles' in c, false);
});

test('listUsers shows positions under the roles key, exposes status and can exclude statuses', () => {
  const doc = { users: {
    usr_a: el({ name: 'א', nationalId: '123456782', positions: ['qa'], status: 'active', hidden: false }),
    usr_b: el({ name: 'ב', nationalId: '111111118', roles: ['dev'], hidden: false }),
    usr_c: el({ name: 'ג', nationalId: '222222226', positions: [], status: 'provisioned', hidden: false })
  } };
  const all = U.listUsers(doc);
  assert.deepStrictEqual(all.map((u) => [u.id, u.roles, u.status]), [['usr_a', ['qa'], 'active'], ['usr_b', ['dev'], 'active'], ['usr_c', [], 'provisioned']]);
  assert.deepStrictEqual(U.listUsers(doc, { excludeStatus: ['provisioned'] }).map((u) => u.id), ['usr_a', 'usr_b']);
  assert.ok(all.every((u) => u.maskedId.indexOf('123456') === -1), 'the full id is still never exposed');
});

test('settings position helpers read positions or roles and name the key to write', () => {
  const v1 = settingsOf('roles');
  const v2 = Object.assign(settingsOf('positions'), { schemaVersion: 2, roles: el({ list: [{ id: 'frozen', name: 'קפוא' }] }) });
  assert.strictEqual(SET.positionsOf(v1).list[0].id, 'qa');
  assert.strictEqual(SET.positionsPath(v1), 'roles');
  assert.strictEqual(SET.positionsOf(v2).list[0].id, 'qa', 'v2 reads positions, not the frozen mirror');
  assert.strictEqual(SET.positionsPath(v2), 'positions');
});

test('addRole, renameRole, setRoleHidden, deleteRole, activeRoles and roleName work on a positions-only settings document', () => {
  const s = settingsOf('positions');
  assert.deepStrictEqual(SET.activeRoles(s).map((r) => r.id), ['qa', 'dev']);
  assert.strictEqual(SET.roleName(s, 'dev'), 'פיתוח');
  assert.strictEqual(SET.roleName(s, 'zzz'), 'zzz');
  assert.strictEqual(SET.addRole(s, 'noc', 'NOC').content.list.length, 4);
  assert.strictEqual(SET.addRole(s, 'qa', 'x').error, 'duplicate');
  assert.strictEqual(SET.renameRole(s, 'qa', 'בדיקות').content.list[0].name, 'בדיקות');
  assert.strictEqual(SET.setRoleHidden(s, 'dev', true).content.list[1].hidden, true);
  assert.deepStrictEqual(SET.deleteRole(s, 'qa').content.list.map((r) => r.id), ['dev', 'old']);
  assert.strictEqual(SET.deleteRole(s, 'qa', { users: 1 }).error, 'in_use');
});

test('roleUsage counts users holding the position under either key, ignoring hidden users', () => {
  const usersDoc = { users: {
    usr_a: el({ name: 'א', positions: ['qa'], hidden: false }),
    usr_b: el({ name: 'ב', roles: ['qa'], hidden: false }),
    usr_c: el({ name: 'ג', positions: ['qa'], hidden: true }),
    usr_d: el({ name: 'ד', positions: ['dev'], hidden: false })
  } };
  assert.strictEqual(SET.roleUsage('qa', { usersDoc }).users, 2);
});

test('currentUser returns positions under roles for either key, hides provisioned records, keeps pending ones', () => {
  const doc = { users: {
    usr_new: el({ name: 'חדש', positions: ['qa'], status: 'active', hidden: false }),
    usr_old: el({ name: 'ישן', roles: ['dev'], hidden: false }),
    usr_prov: el({ name: 'מראש', positions: ['qa'], status: 'provisioned', hidden: false }),
    usr_pend: el({ name: 'ממתין', positions: [], requestedPositions: ['qa'], status: 'pending', hidden: false })
  } };
  assert.deepStrictEqual(I.currentUser(doc, 'usr_new'), { id: 'usr_new', name: 'חדש', roles: ['qa'] });
  assert.deepStrictEqual(I.currentUser(doc, 'usr_old'), { id: 'usr_old', name: 'ישן', roles: ['dev'] });
  assert.strictEqual(I.currentUser(doc, 'usr_prov'), null);
  assert.deepStrictEqual(I.currentUser(doc, 'usr_pend'), { id: 'usr_pend', name: 'ממתין', roles: [] });
  assert.strictEqual(I.currentUser(doc, YOSI.id), null);
});
