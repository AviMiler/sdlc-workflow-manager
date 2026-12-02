// Tests for js/model/permissionsAdmin.js: content builders for roles, memberships, requests and the request routing (who may approve what).
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const ADM = require('../js/model/permissionsAdmin.js');
const { el, makePerms, makeUsers, makeVersion, PRD, PRD2, YOSI } = require('./helpers/permFixtures.js');
const { makeVersionDoc } = require('./helpers/fixtures.js');

test('addRole appends a rol_ role with no objects, rejects empty and duplicate names', () => {
  const perms = makePerms({ roles: { r1: ['version.fill'] } });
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
  const set = ADM.setRoleObjects(perms, 'r1', ['version.fill', 'version.fill', 'version.release']);
  assert.deepStrictEqual(set.content.list[0].objects, ['version.fill', 'version.release', 'old.gone.object'], 'deduplicated; ids no longer in the catalog are kept in the data');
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

test('positionRolesContent, membershipKey, memberContent and decideRequestContent build the element contents', () => {
  assert.deepStrictEqual(ADM.positionRolesContent(['r1', 'r1', 'r2']), { roleIds: ['r1', 'r2'] });
  assert.strictEqual(ADM.membershipKey(PRD, 'usr_a'), PRD + ':usr_a');
  assert.deepStrictEqual(ADM.memberContent('manual'), { via: 'manual', hidden: false });
  assert.deepStrictEqual(ADM.memberContent('field'), { via: 'field', hidden: false });
  const req = el({ userId: 'usr_a', scopeType: 'product', scopeId: PRD, message: 'x', status: 'pending' });
  assert.deepStrictEqual(ADM.decideRequestContent(req, 'approved'), { userId: 'usr_a', scopeType: 'product', scopeId: PRD, message: 'x', status: 'approved' });
  assert.throws(() => ADM.decideRequestContent(req, 'pending'));
});

test('newRequest builds a pending request authored by the requester, with message, productId and file for a version request', () => {
  const r = ADM.newRequest({ scopeType: 'version', scopeId: 'ver_test0001', productId: PRD, file: PRD + '__4.2.0__ab12.json', message: 'צריך גישה' }, YOSI, () => 0.5);
  assert.match(r.id, /^req_[a-z0-9]{8}$/);
  assert.deepStrictEqual(r.content, { userId: YOSI.id, scopeType: 'version', scopeId: 'ver_test0001', productId: PRD, file: PRD + '__4.2.0__ab12.json', message: 'צריך גישה', status: 'pending' });
  const p = ADM.newRequest({ scopeType: 'product', scopeId: PRD, message: '' }, YOSI, () => 0.5);
  assert.deepStrictEqual(p.content, { userId: YOSI.id, scopeType: 'product', scopeId: PRD, productId: PRD, message: '', status: 'pending' });
});

test('approversFor: members.manage holders in scope; when there are none, permissions.manage holders', () => {
  const perms = makePerms({
    roles: { lead: ['members.manage', 'version.fill'], admin: ['permissions.manage'] }, positionRoles: { rm: ['lead'], boss: ['admin'] },
    memberships: [PRD + ':usr_lead']
  });
  const users = makeUsers({ usr_lead: { positions: ['rm'] }, usr_outside: { positions: ['rm'] }, usr_admin: { positions: ['boss'] } });
  const productReq = { userId: 'usr_x', scopeType: 'product', scopeId: PRD };
  assert.deepStrictEqual(ADM.approversFor(productReq, perms, users, null), ['usr_lead']);
  assert.deepStrictEqual(ADM.approversFor({ userId: 'usr_x', scopeType: 'product', scopeId: PRD2 }, perms, users, null), ['usr_admin'], 'nobody manages members there');
  const doc = makeVersion({ usr_outside: 'manual' }, PRD);
  const versionReq = { userId: 'usr_x', scopeType: 'version', scopeId: 'ver_test0001', productId: PRD, file: 'f.json' };
  assert.deepStrictEqual(ADM.approversFor(versionReq, perms, users, doc), ['usr_outside'], 'a version member holding members.manage; the system member is not a member of this version');
  assert.deepStrictEqual(ADM.approversFor(versionReq, perms, users, null), ['usr_admin'], 'a version that cannot be read: permissions.manage holders');
});

test('approversFor: the version managers and the system owners decide a version request even without members.manage; a system request goes to its owners too', () => {
  const perms = makePerms({ roles: { admin: ['permissions.manage'], worker: ['version.fill'] }, positionRoles: { boss: ['admin'], w: ['worker'] } });
  const users = makeUsers({ usr_admin: { positions: ['boss'] }, usr_mgr: { positions: ['w'] }, usr_owner: { positions: ['w'] }, usr_plain: { positions: ['w'] }, usr_gone: { positions: ['w'], status: 'pending' } });
  const doc = makeVersion({ usr_plain: 'manual' }, PRD);
  doc.managers = { usr_mgr: el({ hidden: false }), usr_gone: el({ hidden: false }) };
  const settings = { owners: { [PRD + ':usr_owner']: el({ hidden: false }), [PRD2 + ':usr_plain']: el({ hidden: false }) } };
  const versionReq = { userId: 'usr_x', scopeType: 'version', scopeId: 'ver_test0001', productId: PRD, file: 'f.json' };
  assert.deepStrictEqual(ADM.approversFor(versionReq, perms, users, doc, settings).sort(), ['usr_mgr', 'usr_owner'], 'not the plain member, not the owner of another system, not an inactive manager');
  assert.deepStrictEqual(ADM.approversFor({ userId: 'usr_x', scopeType: 'product', scopeId: PRD }, perms, users, null, settings), ['usr_owner']);
  assert.deepStrictEqual(ADM.approversFor(versionReq, perms, users, doc), ['usr_mgr'], 'without settings there are no owners, but the listed manager still decides');
  assert.deepStrictEqual(ADM.approversFor({ userId: 'usr_x', scopeType: 'product', scopeId: PRD }, perms, users, null), ['usr_admin'], 'a system without owners or members.manage holders: the fallback');
});

test('pendingRequestsFor lists the pending requests the user may decide, with ids, resolving versions through the index', () => {
  const perms = makePerms({
    roles: { lead: ['members.manage'], admin: ['permissions.manage'] }, positionRoles: { rm: ['lead'], boss: ['admin'] }, memberships: [PRD + ':usr_lead'],
    requests: {
      req_aaaaaaaa: el({ userId: 'usr_x', scopeType: 'product', scopeId: PRD, productId: PRD, message: '', status: 'pending' }),
      req_bbbbbbbb: el({ userId: 'usr_x', scopeType: 'version', scopeId: 'ver_one00001', productId: PRD, file: 'one.json', message: '', status: 'pending' }),
      req_cccccccc: el({ userId: 'usr_x', scopeType: 'product', scopeId: PRD, productId: PRD, message: '', status: 'approved' }),
      req_dddddddd: el({ userId: 'usr_x', scopeType: 'product', scopeId: PRD2, productId: PRD2, message: '', status: 'pending' })
    }
  });
  const users = makeUsers({ usr_lead: { positions: ['rm'] }, usr_admin: { positions: ['boss'] }, usr_x: { positions: [] } });
  const index = { ver_one00001: { file: 'one.json', productId: PRD, memberIds: ['usr_lead'], managerIds: [] } };
  assert.deepStrictEqual(ADM.pendingRequestsFor('usr_lead', perms, users, index).map((r) => r.id).sort(), ['req_aaaaaaaa', 'req_bbbbbbbb']);
  const withMgr = { ver_one00001: { file: 'one.json', productId: PRD, memberIds: [], managerIds: ['usr_x'] } };
  assert.deepStrictEqual(ADM.pendingRequestsFor('usr_x', perms, users, withMgr).map((r) => r.id), ['req_bbbbbbbb'], 'the version manager decides its own version request');
  const owned = { owners: { [PRD + ':usr_x']: el({ hidden: false }) } };
  assert.deepStrictEqual(ADM.pendingRequestsFor('usr_x', perms, users, index, owned).map((r) => r.id).sort(), ['req_aaaaaaaa', 'req_bbbbbbbb'], 'a system owner decides its system and version requests');
  assert.deepStrictEqual(ADM.pendingRequestsFor('usr_admin', perms, users, index).map((r) => r.id), ['req_dddddddd']);
  assert.deepStrictEqual(ADM.pendingRequestsFor('usr_x', perms, users, index), []);
  assert.strictEqual(ADM.pendingRequestsFor('usr_lead', perms, users, index)[0].message, '');
  assert.deepStrictEqual(ADM.pendingRequestsFor('usr_admin', perms, users, {}).map((r) => r.id).sort(), ['req_bbbbbbbb', 'req_dddddddd'], 'a version missing from the index goes to permissions.manage holders');
});

