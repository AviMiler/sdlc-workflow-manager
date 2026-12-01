// Tests for js/model/permissions.js (pure core): catalog, seed, effective objects, can(), visibility, lockout invariants, admin content builders, access helper.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const PERM = require('../js/model/permissions.js');
const SCH = require('../js/core/schema.js');
const E = require('../js/core/elements.js');
const { el, makePerms, makeUsers, makeVersion, PRD, PRD2, DANA, YOSI, T0 } = require('./helpers/permFixtures.js');
const { makeVersionDoc } = require('./helpers/fixtures.js');

const ALL_IDS = [
  'version.view', 'version.create', 'version.meta.edit', 'version.status.set', 'version.release', 'version.gate.override', 'version.structure.edit',
  'version.rules.edit', 'version.screens.edit', 'version.fill', 'version.export', 'version.archive', 'template.view', 'template.create', 'template.edit',
  'products.manage', 'settings.manage', 'permissions.manage', 'members.manage', 'scope.all'
];
const user = (usersDoc, id) => PERM.userRecord(usersDoc, id);

test('the catalog has exactly the 20 design objects in design order with their scopes', () => {
  assert.deepStrictEqual(PERM.CATALOG.map((o) => o.id), ALL_IDS);
  assert.deepStrictEqual(PERM.OBJECT_IDS, ALL_IDS);
  const scopes = {};
  PERM.CATALOG.forEach((o) => { scopes[o.id] = o.scope; });
  assert.deepStrictEqual(scopes, {
    'version.view': 'V', 'version.create': 'P', 'version.meta.edit': 'V', 'version.status.set': 'V', 'version.release': 'V', 'version.gate.override': 'V',
    'version.structure.edit': 'V', 'version.rules.edit': 'V', 'version.screens.edit': 'V', 'version.fill': 'V', 'version.export': 'V', 'version.archive': 'V',
    'template.view': 'G', 'template.create': 'G', 'template.edit': 'G', 'products.manage': 'G', 'settings.manage': 'G', 'permissions.manage': 'G',
    'members.manage': 'PV', 'scope.all': 'G'
  });
});

test('every catalog entry has a group, a Hebrew label and a description; CATALOG_BY_ID and GROUPS agree', () => {
  PERM.CATALOG.forEach((o) => {
    assert.ok(o.group && o.label && o.description, o.id);
    assert.strictEqual(PERM.CATALOG_BY_ID[o.id], o);
    assert.ok(PERM.GROUPS.indexOf(o.group) !== -1, o.id + ' group is listed');
  });
  assert.deepStrictEqual(PERM.GROUPS, ['גירסאות', 'ארכיון', 'תבניות', 'הגדרות', 'הרשאות']);
});

test('seedPermissions: enforcement off, the four seed roles (admin has all 20), assigned to nobody, valid shape', () => {
  const doc = PERM.seedPermissions(DANA, T0);
  assert.strictEqual(doc.schemaVersion, 1);
  assert.strictEqual(doc.enforcement, 'off');
  assert.deepStrictEqual(doc.roles.list.map((r) => r.id), ['role_admin', 'role_lead', 'role_contributor', 'role_viewer']);
  assert.strictEqual(doc.roles.list[0].name, 'מנהל הרשאות');
  assert.deepStrictEqual(doc.roles.list[0].objects, ALL_IDS);
  assert.deepStrictEqual(doc.positionRoles, {});
  assert.deepStrictEqual(doc.memberships, {});
  assert.deepStrictEqual(doc.requests, {});
  assert.strictEqual(doc.roles.rev, 1);
  assert.strictEqual(doc.roles.by.id, DANA.id);
  assert.deepStrictEqual(SCH.validateShape('permissions', doc), { ok: true, errors: [] });
  const lead = doc.roles.list[1].objects;
  assert.ok(lead.indexOf('permissions.manage') === -1 && lead.indexOf('scope.all') === -1, 'lead cannot manage permissions or bypass membership');
  assert.ok(lead.indexOf('members.manage') !== -1 && lead.indexOf('version.fill') !== -1);
  assert.deepStrictEqual(doc.roles.list[3].objects.filter((o) => o !== 'template.view'), ['version.view']);
  doc.roles.list.forEach((r) => r.objects.forEach((o) => assert.ok(PERM.CATALOG_BY_ID[o], o)));
});

test('enforcementOf: missing -> off; ok follows the file; corrupt, unreadable and newer files lock', () => {
  assert.strictEqual(PERM.enforcementOf(null, 'missing'), 'off');
  assert.strictEqual(PERM.enforcementOf(makePerms({ enforcement: 'off' }), 'ok'), 'off');
  assert.strictEqual(PERM.enforcementOf(makePerms({ enforcement: 'on' }), 'ok'), 'on');
  ['corrupt', 'unreadable', 'newer'].forEach((s) => assert.strictEqual(PERM.enforcementOf(null, s), 'locked', s));
});

test('userRecord returns the raw record with its id, or null', () => {
  const users = makeUsers({ usr_a: { name: 'א' } });
  assert.strictEqual(user(users, 'usr_a').id, 'usr_a');
  assert.strictEqual(user(users, 'usr_a').name, 'א');
  assert.strictEqual(user(users, 'usr_zzz'), null);
  assert.strictEqual(user(users, undefined), null);
  assert.strictEqual(user(null, 'usr_a'), null);
});

test('effectiveObjects: union of the roles of all the user positions plus direct roles', () => {
  const perms = makePerms({ roles: { r1: ['version.view', 'version.fill'], r2: ['version.export'], r3: ['template.view'] }, positionRoles: { qa: ['r1'], dev: ['r2'] } });
  const users = makeUsers({ usr_a: { positions: ['qa', 'dev'], directRoles: ['r3'] } });
  assert.deepStrictEqual(PERM.effectiveObjects(user(users, 'usr_a'), perms).sort(), ['template.view', 'version.export', 'version.fill', 'version.view']);
});

test('effectiveObjects reads the legacy roles key as positions', () => {
  const perms = makePerms({ roles: { r1: ['version.view'] }, positionRoles: { qa: ['r1'] } });
  assert.deepStrictEqual(PERM.effectiveObjects({ id: 'usr_a', roles: ['qa'] }, perms), ['version.view']);
});

test('effectiveObjects ignores hidden roles, unknown role ids, unmapped positions and objects missing from the catalog', () => {
  const perms = makePerms({ roles: { r1: ['version.view', 'bogus.object'], rh: ['permissions.manage'] }, hiddenRoles: ['rh'], positionRoles: { qa: ['r1', 'rh', 'r_gone'] } });
  const users = makeUsers({ usr_a: { positions: ['qa', 'nopos'], directRoles: ['rh'] } });
  assert.deepStrictEqual(PERM.effectiveObjects(user(users, 'usr_a'), perms), ['version.view']);
});

test('effectiveObjects is empty for pending, provisioned, hidden and missing users; a missing status counts as active', () => {
  const perms = makePerms({ roles: { r1: ['version.view'] }, positionRoles: { qa: ['r1'] } });
  const users = makeUsers({
    usr_pend: { positions: ['qa'], status: 'pending' }, usr_prov: { positions: ['qa'], status: 'provisioned' },
    usr_hide: { positions: ['qa'], hidden: true }, usr_none: { positions: ['qa'] }, usr_weird: { positions: ['qa'], status: 'weird' }
  });
  assert.deepStrictEqual(PERM.effectiveObjects(user(users, 'usr_pend'), perms), []);
  assert.deepStrictEqual(PERM.effectiveObjects(user(users, 'usr_prov'), perms), []);
  assert.deepStrictEqual(PERM.effectiveObjects(user(users, 'usr_hide'), perms), []);
  assert.deepStrictEqual(PERM.effectiveObjects(user(users, 'usr_weird'), perms), [], 'an unknown status fails closed');
  assert.deepStrictEqual(PERM.effectiveObjects(user(users, 'usr_none'), perms), ['version.view']);
  assert.deepStrictEqual(PERM.effectiveObjects(null, perms), []);
  assert.deepStrictEqual(PERM.effectiveObjects(user(users, 'usr_none'), null), []);
});

// --- can() -------------------------------------------------------------------------------------------------------------------
const world = () => {
  const perms = makePerms({
    roles: { r_all: ['version.view', 'version.fill', 'version.create', 'members.manage', 'template.view'], r_scope: ['scope.all', 'version.view', 'version.create', 'version.fill'] },
    positionRoles: { qa: ['r_all'], boss: ['r_scope'] },
    memberships: [PRD + ':usr_member', PRD + ':usr_boss']
  });
  perms.memberships[PRD + ':usr_gone'] = el({ hidden: true });
  const users = makeUsers({
    usr_member: { positions: ['qa'] }, usr_vonly: { positions: ['qa'] }, usr_none: { positions: ['qa'] }, usr_boss: { positions: ['boss'] },
    usr_scopeall: { directRoles: ['r_scope'] }, usr_norole: { positions: [] }, usr_gone: { positions: ['qa'] }, usr_pend: { positions: ['qa'], status: 'pending' }
  });
  return { perms, users, ctx: { perms } };
};
const VSCOPE = { productId: PRD, versionId: 'ver_test0001', memberIds: ['usr_vonly'] };

test('can: enforcement off allows everything, even for an unknown user', () => {
  const { perms, users } = world();
  assert.strictEqual(PERM.can(null, 'permissions.manage', null, { perms, enforcement: 'off' }), true);
  assert.strictEqual(PERM.can(user(users, 'usr_norole'), 'version.fill', VSCOPE, { perms, enforcement: 'off' }), true);
});

test('can: enforcement defaults to the permissions document (off doc allows, on doc checks)', () => {
  const { users } = world();
  const off = makePerms({ enforcement: 'off' });
  assert.strictEqual(PERM.can(user(users, 'usr_norole'), 'version.fill', VSCOPE, { perms: off }), true);
  assert.strictEqual(PERM.can(user(users, 'usr_norole'), 'version.fill', VSCOPE, { perms: makePerms({ enforcement: 'on' }) }), false);
  assert.strictEqual(PERM.can(user(users, 'usr_norole'), 'version.fill', VSCOPE, { perms: null }), true, 'no permissions file = off');
});

test('can: a locked state denies everything', () => {
  const { perms, users } = world();
  assert.strictEqual(PERM.can(user(users, 'usr_boss'), 'template.view', null, { perms, enforcement: 'locked' }), false);
});

test('can: unknown, hidden-roleless and not-active users are denied; an object outside the user objects is denied even for a member', () => {
  const { users, ctx } = world();
  assert.strictEqual(PERM.can(null, 'version.view', VSCOPE, ctx), false);
  assert.strictEqual(PERM.can(user(users, 'usr_pend'), 'version.view', VSCOPE, ctx), false);
  assert.strictEqual(PERM.can(user(users, 'usr_member'), 'version.release', VSCOPE, ctx), false, 'member but object not in any role');
  assert.strictEqual(PERM.can(user(users, 'usr_member'), 'not.in.catalog', VSCOPE, ctx), false);
});

test('can: a global object needs no membership', () => {
  const { users, ctx } = world();
  assert.strictEqual(PERM.can(user(users, 'usr_none'), 'template.view', null, ctx), true);
  assert.strictEqual(PERM.can(user(users, 'usr_none'), 'template.view', VSCOPE, ctx), true);
});

test('can: a version-scoped object works for product members (inheritance), including a version created later', () => {
  const { users, ctx } = world();
  assert.strictEqual(PERM.can(user(users, 'usr_member'), 'version.fill', VSCOPE, ctx), true);
  const later = { productId: PRD, versionId: 'ver_later001', memberIds: [] };
  assert.strictEqual(PERM.can(user(users, 'usr_member'), 'version.fill', later, ctx), true);
});

test('can: a version-only member acts in that version but gets nothing at product level or in a sibling version', () => {
  const { users, ctx } = world();
  assert.strictEqual(PERM.can(user(users, 'usr_vonly'), 'version.fill', VSCOPE, ctx), true);
  assert.strictEqual(PERM.can(user(users, 'usr_vonly'), 'version.fill', { productId: PRD, versionId: 'ver_sib00001', memberIds: ['usr_other'] }, ctx), false);
  assert.strictEqual(PERM.can(user(users, 'usr_vonly'), 'members.manage', { productId: PRD }, ctx), false);
  assert.strictEqual(PERM.can(user(users, 'usr_vonly'), 'version.create', { productId: PRD }, ctx), false);
});

test('can: a non-member (or one whose membership is hidden) is denied; the object without membership is blocked unless scope.all', () => {
  const { users, ctx } = world();
  assert.strictEqual(PERM.can(user(users, 'usr_none'), 'version.view', VSCOPE, ctx), false);
  assert.strictEqual(PERM.can(user(users, 'usr_gone'), 'version.view', VSCOPE, ctx), false, 'hidden membership does not count');
  assert.strictEqual(PERM.can(user(users, 'usr_member'), 'version.view', { productId: PRD2, versionId: 'ver_x', memberIds: [] }, ctx), false, 'member of another system');
  assert.strictEqual(PERM.can(user(users, 'usr_scopeall'), 'version.fill', { productId: PRD2, versionId: 'ver_x', memberIds: [] }, ctx), true);
});

test('can: scope.all bypasses membership for version and system objects but not for objects the user lacks', () => {
  const { users, ctx } = world();
  assert.strictEqual(PERM.can(user(users, 'usr_scopeall'), 'version.create', { productId: PRD2 }, ctx), true);
  assert.strictEqual(PERM.can(user(users, 'usr_scopeall'), 'version.release', VSCOPE, ctx), false);
});

test('can: a system-scoped object (version.create, members.manage at a system) needs membership of that system', () => {
  const { users, ctx } = world();
  assert.strictEqual(PERM.can(user(users, 'usr_member'), 'version.create', { productId: PRD }, ctx), true);
  assert.strictEqual(PERM.can(user(users, 'usr_member'), 'version.create', { productId: PRD2 }, ctx), false);
  assert.strictEqual(PERM.can(user(users, 'usr_member'), 'version.create', {}, ctx), false, 'no system named');
  assert.strictEqual(PERM.can(user(users, 'usr_vonly'), 'version.create', { productId: PRD2, versionId: 'ver_x', memberIds: ['usr_vonly'] }, ctx), false, 'a system object is never unlocked by version membership');
  assert.strictEqual(PERM.can(user(users, 'usr_member'), 'members.manage', { productId: PRD }, ctx), true);
  assert.strictEqual(PERM.can(user(users, 'usr_member'), 'members.manage', VSCOPE, ctx), true, 'a system member manages members of its versions');
  assert.strictEqual(PERM.can(user(users, 'usr_vonly'), 'members.manage', VSCOPE, ctx), true, 'a version member holding the object manages members of that version only');
  assert.strictEqual(PERM.can(user(users, 'usr_none'), 'members.manage', VSCOPE, ctx), false, 'holds the object but is no member');
});

test('can with no scope ("anywhere"): system objects need some visible membership, version objects pass (rows are filtered later)', () => {
  const { users, ctx } = world();
  assert.strictEqual(PERM.can(user(users, 'usr_member'), 'version.create', null, ctx), true);
  assert.strictEqual(PERM.can(user(users, 'usr_none'), 'version.create', null, ctx), false);
  assert.strictEqual(PERM.can(user(users, 'usr_gone'), 'version.create', null, ctx), false, 'only a hidden membership');
  assert.strictEqual(PERM.can(user(users, 'usr_none'), 'version.view', null, ctx), true);
  assert.strictEqual(PERM.can(user(users, 'usr_none'), 'version.release', null, ctx), false, 'still needs the object');
});

test('scopeOfVersion gives product, version id and the non-hidden member ids', () => {
  const doc = makeVersion({ usr_a: 'creator', usr_b: 'manual' });
  doc.members.usr_b.hidden = true;
  assert.deepStrictEqual(PERM.scopeOfVersion(doc), { productId: PRD, versionId: 'ver_test0001', memberIds: ['usr_a'] });
  assert.deepStrictEqual(PERM.scopeOfVersion(makeVersionDoc()).memberIds, [], 'a version without members');
});

test('isProductMember: a visible membership element, never a hidden or inherited-from-another-system one', () => {
  const { perms } = world();
  assert.strictEqual(PERM.isProductMember(perms, PRD, 'usr_member'), true);
  assert.strictEqual(PERM.isProductMember(perms, PRD, 'usr_gone'), false);
  assert.strictEqual(PERM.isProductMember(perms, PRD2, 'usr_member'), false);
  assert.strictEqual(PERM.isProductMember(null, PRD, 'usr_member'), false);
});

test('visibleVersions: enforcement off returns everything; on keeps member versions only (product membership inherits, version membership is local)', () => {
  const { perms, users } = world();
  const mine = makeVersion({}, PRD); mine.id = 'ver_mine0001';
  const sibling = makeVersion({ usr_other: 'manual' }, PRD); sibling.id = 'ver_sibl0001';
  const other = makeVersion({}, PRD2); other.id = 'ver_othr0001';
  const list = [mine, sibling, other];
  assert.deepStrictEqual(PERM.visibleVersions(user(users, 'usr_member'), list, { perms }).map((d) => d.id), ['ver_mine0001', 'ver_sibl0001']);
  assert.strictEqual(PERM.visibleVersions(user(users, 'usr_member'), list, { perms: makePerms({ enforcement: 'off' }) }).length, 3);
  sibling.members.usr_vonly = el({ via: 'manual', hidden: false });
  assert.deepStrictEqual(PERM.visibleVersions(user(users, 'usr_vonly'), list, { perms }).map((d) => d.id), ['ver_sibl0001']);
  assert.deepStrictEqual(PERM.visibleVersions(user(users, 'usr_none'), list, { perms }), []);
});

test('visibleVersions accepts loadDir entries, drops non-ok ones unless scope.all, and honours another object', () => {
  const { perms, users } = world();
  const doc = makeVersion({}, PRD);
  const entries = [{ file: 'a.json', state: 'ok', doc }, { file: 'b.json', state: 'corrupt' }, { file: 'c.json', state: 'newer', doc }];
  assert.deepStrictEqual(PERM.visibleVersions(user(users, 'usr_member'), entries, { perms }).map((e) => e.file), ['a.json']);
  assert.deepStrictEqual(PERM.visibleVersions(user(users, 'usr_scopeall'), entries, { perms }).map((e) => e.file), ['a.json', 'b.json', 'c.json']);
  assert.deepStrictEqual(PERM.visibleVersions(user(users, 'usr_member'), entries, { perms }, 'version.release'), [], 'member lacks version.release');
});

test('activeHolders: active, visible users whose effective objects include the object', () => {
  const perms = makePerms({ roles: { admin: ['permissions.manage'], other: ['version.view'] }, positionRoles: { boss: ['admin'], qa: ['other'] } });
  const users = makeUsers({
    usr_a: { positions: ['boss'] }, usr_b: { directRoles: ['admin'] }, usr_c: { positions: ['qa'] },
    usr_d: { positions: ['boss'], status: 'pending' }, usr_e: { positions: ['boss'], hidden: true }
  });
  assert.deepStrictEqual(PERM.activeHolders(perms, users).sort(), ['usr_a', 'usr_b']);
  assert.deepStrictEqual(PERM.activeHolders(perms, users, 'version.view'), ['usr_c']);
  assert.deepStrictEqual(PERM.activeHolders(null, users), []);
});

test('checkInvariants: removing the last permissions.manage holder is refused, also while enforcement is off', () => {
  const holder = makePerms({ enforcement: 'off', roles: { admin: ['permissions.manage'] }, positionRoles: { boss: ['admin'] } });
  const stripped = makePerms({ enforcement: 'off', roles: { admin: ['version.view'] }, positionRoles: { boss: ['admin'] } });
  const users = makeUsers({ usr_a: { positions: ['boss'] } });
  assert.deepStrictEqual(PERM.checkInvariants({ permsBefore: holder, permsAfter: stripped, usersBefore: users, usersAfter: users }), { ok: false, reason: 'last-holder' });
  const hidden = makeUsers({ usr_a: { positions: ['boss'], hidden: true } });
  assert.deepStrictEqual(PERM.checkInvariants({ permsBefore: holder, permsAfter: holder, usersBefore: users, usersAfter: hidden }), { ok: false, reason: 'last-holder' }, 'hiding the last holder user');
});

test('checkInvariants: a second holder makes removing the first fine; bootstrap with no holders stays fine while off', () => {
  const two = makePerms({ roles: { admin: ['permissions.manage'] }, positionRoles: { boss: ['admin'], deputy: ['admin'] } });
  const one = makePerms({ roles: { admin: ['permissions.manage'] }, positionRoles: { deputy: ['admin'] } });
  const users = makeUsers({ usr_a: { positions: ['boss'] }, usr_b: { positions: ['deputy'] } });
  assert.deepStrictEqual(PERM.checkInvariants({ permsBefore: two, permsAfter: one, usersBefore: users, usersAfter: users }), { ok: true });
  const none = makePerms({ enforcement: 'off', roles: { admin: ['permissions.manage'] } });
  assert.deepStrictEqual(PERM.checkInvariants({ permsBefore: none, permsAfter: none, usersBefore: users, usersAfter: users }), { ok: true });
});

test('checkInvariants: turning enforcement on without an active holder is refused', () => {
  const off = makePerms({ enforcement: 'off', roles: { admin: ['permissions.manage'] } });
  const on = makePerms({ enforcement: 'on', roles: { admin: ['permissions.manage'] } });
  const users = makeUsers({ usr_a: { positions: [] } });
  assert.deepStrictEqual(PERM.checkInvariants({ permsBefore: off, permsAfter: on, usersBefore: users, usersAfter: users }), { ok: false, reason: 'enforcement-without-holder' });
  const granted = makeUsers({ usr_a: { directRoles: ['admin'] } });
  assert.deepStrictEqual(PERM.checkInvariants({ permsBefore: off, permsAfter: on, usersBefore: granted, usersAfter: granted }), { ok: true });
});

test('createAccess answers can/canAnywhere/visible for the signed-in user and allows everything when enforcement is off or the file is missing', () => {
  const { perms, users } = world();
  const acc = PERM.createAccess({ perms, permsState: 'ok', usersDoc: users, userId: 'usr_member' });
  assert.strictEqual(acc.enforcement, 'on');
  assert.strictEqual(acc.can('version.fill', VSCOPE), true);
  assert.strictEqual(acc.can('version.release', VSCOPE), false);
  assert.strictEqual(acc.canAnywhere('version.create'), true);
  assert.deepStrictEqual(acc.objects.sort(), ['members.manage', 'template.view', 'version.create', 'version.fill', 'version.view']);
  const d1 = makeVersion({}, PRD2);
  assert.strictEqual(acc.visible([makeVersion({}, PRD), d1], 'version.view').length, 1);
  const off = PERM.createAccess({ perms: null, permsState: 'missing', usersDoc: users, userId: 'usr_none' });
  assert.strictEqual(off.enforcement, 'off');
  assert.strictEqual(off.can('permissions.manage'), true);
  assert.strictEqual(off.visible([d1], 'version.view').length, 1);
  const locked = PERM.createAccess({ perms: null, permsState: 'corrupt', usersDoc: users, userId: 'usr_member' });
  assert.strictEqual(locked.enforcement, 'locked');
  assert.strictEqual(locked.can('template.view'), false);
});
