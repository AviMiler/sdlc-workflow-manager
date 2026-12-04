// Tests for js/model/permissionsAdmin.js: content builders for roles, position-role mapping and memberships.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const ADM = require('../js/model/permissionsAdmin.js');
const { el, makePerms, makeUsers, makeVersion, PRD, PRD2, YOSI } = require('./helpers/permFixtures.js');
const { makeVersionDoc } = require('./helpers/fixtures.js');

test('addRole appends a rol_ role with no objects, rejects empty and duplicate names', () => {
  const perms = makePerms({ roles: { r1: ['version.meta.edit'] } });
  const r = ADM.addRole(perms, ' ראש צוות חדש ', () => 0.5);
  assert.strictEqual(r.ok, true);
  assert.match(r.id, /^rol_[a-z0-9]{8}$/);
  assert.deepStrictEqual(r.content.list[1], { id: r.id, name: 'ראש צוות חדש', objects: [], hidden: false });
  assert.strictEqual(r.content.list.length, 2);
  assert.strictEqual(perms.roles.list.length, 1, 'input untouched');
  assert.strictEqual(ADM.addRole(perms, '  ').error, 'name');
  assert.strictEqual(ADM.addRole(makePerms({ roles: { r1: [] } }), 'r1').error, 'duplicate', 'a duplicate name is refused (case-insensitive)');
});

test('renameRole, setRoleHidden and setRoleObjects edit one role and keep the others', () => {
  const perms = makePerms({ roles: { r1: ['version.release', 'old.gone.object'], r2: ['template.view'] } });
  assert.strictEqual(ADM.renameRole(perms, 'r1', ' חדש ').content.list[0].name, 'חדש');
  assert.strictEqual(ADM.renameRole(perms, 'r1', ' ').error, 'name');
  assert.strictEqual(ADM.renameRole(perms, 'zzz', 'x').error, 'unknown');
  assert.strictEqual(ADM.setRoleHidden(perms, 'r2', true).content.list[1].hidden, true);
  const set = ADM.setRoleObjects(perms, 'r1', ['version.meta.edit', 'version.meta.edit', 'version.release']);
  assert.deepStrictEqual(set.content.list[0].objects, ['version.meta.edit', 'version.release', 'old.gone.object'], 'deduplicated; ids no longer in the catalog are kept in the data');
  assert.deepStrictEqual(set.content.list[1].objects, ['template.view']);
  assert.strictEqual(ADM.setRoleObjects(perms, 'zzz', []).error, 'unknown');
});

test('roleUsage counts positions mapped to the role and visible users holding it directly', () => {
  const perms = makePerms({ roles: { r1: [], r2: [] }, positionRoles: { qa: ['r1'], dev: ['r1', 'r2'] } });
  const users = makeUsers({ usr_a: { directRoles: ['r1'] }, usr_b: { directRoles: ['r1'], hidden: true }, usr_c: { directRoles: ['r2'] } });
  assert.deepStrictEqual(ADM.roleUsage('r1', perms, users), { positions: 2, users: 1 });
  assert.deepStrictEqual(ADM.roleUsage('r2', perms, users), { positions: 1, users: 1 });
});

test('deleteRole removes an unused role and is blocked, with the usage, while in use', () => {
  const perms = makePerms({ roles: { r1: [], r2: [] } });
  assert.deepStrictEqual(ADM.deleteRole(perms, 'r1', { positions: 0, users: 0 }).content.list.map((r) => r.id), ['r2']);
  assert.strictEqual(ADM.deleteRole(perms, 'r1', { positions: 1, users: 0 }).error, 'in_use');
  assert.strictEqual(ADM.deleteRole(perms, 'zzz', {}).error, 'unknown');
});

test('positionRolesContent and membershipKey build the element contents', () => {
  assert.deepStrictEqual(ADM.positionRolesContent(['r1', 'r1', 'r2']), { roleIds: ['r1', 'r2'] });
  assert.strictEqual(ADM.membershipKey(PRD, 'usr_a'), PRD + ':usr_a');
  assert.strictEqual(ADM.memberContent, undefined, 'a version has a team now, not members');
  assert.strictEqual(ADM.decideRequestContent, undefined, 'join requests are gone');
});
