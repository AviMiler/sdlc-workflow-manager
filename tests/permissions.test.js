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
  'version.meta.edit', 'version.status.set', 'version.release', 'version.gate.override', 'version.structure.edit',
  'version.rules.edit', 'version.screens.edit', 'version.fill', 'version.archive', 'template.view', 'template.create', 'template.edit',
  'products.manage', 'settings.manage', 'permissions.manage', 'members.manage', 'scope.all'
];
const user = (usersDoc, id) => PERM.userRecord(usersDoc, id);

test('the catalog has exactly the 17 design objects in design order with their scopes (view, export and create are gone: viewing and exporting are open, creating follows system ownership)', () => {
  assert.deepStrictEqual(PERM.CATALOG.map((o) => o.id), ALL_IDS);
  assert.deepStrictEqual(PERM.OBJECT_IDS, ALL_IDS);
  const scopes = {};
  PERM.CATALOG.forEach((o) => { scopes[o.id] = o.scope; });
  assert.deepStrictEqual(scopes, {
    'version.meta.edit': 'V', 'version.status.set': 'V', 'version.release': 'V', 'version.gate.override': 'V',
    'version.structure.edit': 'V', 'version.rules.edit': 'V', 'version.screens.edit': 'V', 'version.fill': 'V', 'version.archive': 'V',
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

test('seedPermissions: enforcement off, the four seed roles (admin has all 17), assigned to nobody, valid shape', () => {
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
  assert.deepStrictEqual(doc.roles.list[2].objects, ['version.fill', 'template.view'], 'contributor');
  assert.deepStrictEqual(doc.roles.list[3].objects, ['template.view'], 'viewer');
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
  const perms = makePerms({ roles: { r1: ['version.release', 'version.fill'], r2: ['version.archive'], r3: ['template.view'] }, positionRoles: { qa: ['r1'], dev: ['r2'] } });
  const users = makeUsers({ usr_a: { positions: ['qa', 'dev'], directRoles: ['r3'] } });
  assert.deepStrictEqual(PERM.effectiveObjects(user(users, 'usr_a'), perms).sort(), ['version.release', 'version.fill', 'version.archive', 'template.view'].sort());
});

test('effectiveObjects reads the legacy roles key as positions', () => {
  const perms = makePerms({ roles: { r1: ['version.fill'] }, positionRoles: { qa: ['r1'] } });
  assert.deepStrictEqual(PERM.effectiveObjects({ id: 'usr_a', roles: ['qa'] }, perms), ['version.fill']);
});

test('effectiveObjects ignores hidden roles, unknown role ids, unmapped positions and objects missing from the catalog', () => {
  const perms = makePerms({ roles: { r1: ['version.fill', 'bogus.object'], rh: ['permissions.manage'] }, hiddenRoles: ['rh'], positionRoles: { qa: ['r1', 'rh', 'r_gone'] } });
  const users = makeUsers({ usr_a: { positions: ['qa', 'nopos'], directRoles: ['rh'] } });
  assert.deepStrictEqual(PERM.effectiveObjects(user(users, 'usr_a'), perms), ['version.fill']);
});

test('effectiveObjects is empty for pending, provisioned, hidden and missing users; a missing status counts as active', () => {
  const perms = makePerms({ roles: { r1: ['version.fill'] }, positionRoles: { qa: ['r1'] } });
  const users = makeUsers({
    usr_pend: { positions: ['qa'], status: 'pending' }, usr_prov: { positions: ['qa'], status: 'provisioned' },
    usr_hide: { positions: ['qa'], hidden: true }, usr_none: { positions: ['qa'] }, usr_weird: { positions: ['qa'], status: 'weird' }
  });
  assert.deepStrictEqual(PERM.effectiveObjects(user(users, 'usr_pend'), perms), []);
  assert.deepStrictEqual(PERM.effectiveObjects(user(users, 'usr_prov'), perms), []);
  assert.deepStrictEqual(PERM.effectiveObjects(user(users, 'usr_hide'), perms), []);
  assert.deepStrictEqual(PERM.effectiveObjects(user(users, 'usr_weird'), perms), [], 'an unknown status fails closed');
  assert.deepStrictEqual(PERM.effectiveObjects(user(users, 'usr_none'), perms), ['version.fill']);
  assert.deepStrictEqual(PERM.effectiveObjects(null, perms), []);
  assert.deepStrictEqual(PERM.effectiveObjects(user(users, 'usr_none'), null), []);
});

// --- can() -------------------------------------------------------------------------------------------------------------------
const world = () => {
  const perms = makePerms({
    roles: { r_all: ['version.fill', 'version.release', 'members.manage', 'template.view'], r_scope: ['scope.all', 'version.fill', 'version.release'] },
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

test('can: unknown and not-active users are denied; an object outside the user objects is denied even for a version member', () => {
  const { users, ctx } = world();
  assert.strictEqual(PERM.can(null, 'version.fill', VSCOPE, ctx), false);
  assert.strictEqual(PERM.can(user(users, 'usr_pend'), 'version.fill', { productId: PRD, memberIds: ['usr_pend'] }, ctx), false);
  assert.strictEqual(PERM.can(user(users, 'usr_vonly'), 'version.status.set', VSCOPE, ctx), false, 'member but object not in any role');
  assert.strictEqual(PERM.can(user(users, 'usr_vonly'), 'not.in.catalog', VSCOPE, ctx), false);
});

test('can: a global object needs no membership', () => {
  const { users, ctx } = world();
  assert.strictEqual(PERM.can(user(users, 'usr_none'), 'template.view', null, ctx), true);
  assert.strictEqual(PERM.can(user(users, 'usr_none'), 'template.view', VSCOPE, ctx), true);
});

test('can: a version-scoped object needs MEMBERSHIP OF THAT VERSION; system membership no longer inherits into versions', () => {
  const { users, ctx } = world();
  assert.strictEqual(PERM.can(user(users, 'usr_vonly'), 'version.fill', VSCOPE, ctx), true);
  assert.strictEqual(PERM.can(user(users, 'usr_member'), 'version.fill', VSCOPE, ctx), false, 'a system member is not a member of this version');
  assert.strictEqual(PERM.can(user(users, 'usr_member'), 'version.fill', { productId: PRD, versionId: 'ver_later001', memberIds: [] }, ctx), false, 'nor of a version created later');
  assert.strictEqual(PERM.can(user(users, 'usr_vonly'), 'version.fill', { productId: PRD, versionId: 'ver_sib00001', memberIds: ['usr_other'] }, ctx), false, 'a sibling version');
});

test('can: a non-member is denied; a hidden version member is not in memberIds; scope.all passes without membership but not for objects the user lacks', () => {
  const { users, ctx } = world();
  assert.strictEqual(PERM.can(user(users, 'usr_none'), 'version.fill', VSCOPE, ctx), false);
  assert.strictEqual(PERM.can(user(users, 'usr_scopeall'), 'version.fill', { productId: PRD2, versionId: 'ver_x', memberIds: [] }, ctx), true);
  assert.strictEqual(PERM.can(user(users, 'usr_scopeall'), 'version.status.set', VSCOPE, ctx), false, 'scope.all is not every object');
});

test('can: a system-scoped query (no memberIds): a PV object (members.manage) needs system membership, a V object (version.fill) never passes by system membership', () => {
  const { users, ctx } = world();
  assert.strictEqual(PERM.can(user(users, 'usr_member'), 'members.manage', { productId: PRD }, ctx), true);
  assert.strictEqual(PERM.can(user(users, 'usr_member'), 'members.manage', { productId: PRD2 }, ctx), false);
  assert.strictEqual(PERM.can(user(users, 'usr_member'), 'members.manage', {}, ctx), false, 'no system named');
  assert.strictEqual(PERM.can(user(users, 'usr_gone'), 'members.manage', { productId: PRD }, ctx), false, 'a hidden membership does not count');
  assert.strictEqual(PERM.can(user(users, 'usr_member'), 'version.fill', { productId: PRD }, ctx), false, 'a version object is decided per version');
  assert.strictEqual(PERM.can(user(users, 'usr_boss'), 'members.manage', { productId: PRD2 }, ctx), false, 'boss holds scope.all only via r_scope, which has no members.manage');
  assert.strictEqual(PERM.can(user(users, 'usr_scopeall'), 'version.release', { productId: PRD2 }, ctx), true);
});

test('can: members.manage in a version scope needs version membership (the system member who is not in the version is refused)', () => {
  const { users, ctx } = world();
  assert.strictEqual(PERM.can(user(users, 'usr_vonly'), 'members.manage', VSCOPE, ctx), true);
  assert.strictEqual(PERM.can(user(users, 'usr_member'), 'members.manage', VSCOPE, ctx), false);
  assert.strictEqual(PERM.can(user(users, 'usr_none'), 'members.manage', VSCOPE, ctx), false);
});

test('can with no scope ("anywhere"): version objects pass (rows are filtered later), PV objects pass; the user still needs the object', () => {
  const { users, ctx } = world();
  assert.strictEqual(PERM.can(user(users, 'usr_none'), 'version.fill', null, ctx), true);
  assert.strictEqual(PERM.can(user(users, 'usr_none'), 'version.status.set', null, ctx), false, 'still needs the object');
});

test('scopeOfVersion gives product, version id, the non-hidden member ids and the non-hidden manager ids', () => {
  const doc = makeVersion({ usr_a: 'creator', usr_b: 'manual' });
  doc.members.usr_b.hidden = true;
  doc.managers = { usr_a: el({ hidden: false }), usr_c: el({ hidden: true }), usr_d: el({ hidden: false }) };
  assert.deepStrictEqual(PERM.scopeOfVersion(doc), { productId: PRD, versionId: 'ver_test0001', memberIds: ['usr_a'], managerIds: ['usr_a', 'usr_d'] });
  assert.deepStrictEqual(PERM.scopeOfVersion(makeVersionDoc()).memberIds, [], 'a version without members');
  assert.deepStrictEqual(PERM.scopeOfVersion(makeVersionDoc()).managerIds, [], 'or without managers');
});

test('isProductMember: a visible membership element, never a hidden or inherited-from-another-system one', () => {
  const { perms } = world();
  assert.strictEqual(PERM.isProductMember(perms, PRD, 'usr_member'), true);
  assert.strictEqual(PERM.isProductMember(perms, PRD, 'usr_gone'), false);
  assert.strictEqual(PERM.isProductMember(perms, PRD2, 'usr_member'), false);
  assert.strictEqual(PERM.isProductMember(null, PRD, 'usr_member'), false);
});

test('activeHolders: active, visible users whose effective objects include the object', () => {
  const perms = makePerms({ roles: { admin: ['permissions.manage'], other: ['version.fill'] }, positionRoles: { boss: ['admin'], qa: ['other'] } });
  const users = makeUsers({
    usr_a: { positions: ['boss'] }, usr_b: { directRoles: ['admin'] }, usr_c: { positions: ['qa'] },
    usr_d: { positions: ['boss'], status: 'pending' }, usr_e: { positions: ['boss'], hidden: true }
  });
  assert.deepStrictEqual(PERM.activeHolders(perms, users).sort(), ['usr_a', 'usr_b']);
  assert.deepStrictEqual(PERM.activeHolders(perms, users, 'version.fill'), ['usr_c']);
  assert.deepStrictEqual(PERM.activeHolders(null, users), []);
});

test('checkInvariants: removing the last permissions.manage holder is refused, also while enforcement is off', () => {
  const holder = makePerms({ enforcement: 'off', roles: { admin: ['permissions.manage'] }, positionRoles: { boss: ['admin'] } });
  const stripped = makePerms({ enforcement: 'off', roles: { admin: ['version.fill'] }, positionRoles: { boss: ['admin'] } });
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

const settingsWithOwner = (productId, userId) => ({ schemaVersion: 2, owners: { [productId + ':' + userId]: el({ hidden: false }) } });

test('createAccess answers can/canAnywhere for the signed-in user and allows everything when enforcement is off or the file is missing', () => {
  const { perms, users } = world();
  const acc = PERM.createAccess({ perms, permsState: 'ok', usersDoc: users, userId: 'usr_vonly' });
  assert.strictEqual(acc.enforcement, 'on');
  assert.strictEqual(acc.can('version.fill', VSCOPE), true);
  assert.strictEqual(acc.can('version.release', VSCOPE), true);
  assert.strictEqual(acc.can('version.status.set', VSCOPE), false);
  assert.strictEqual(acc.canAnywhere('version.fill'), true);
  assert.deepStrictEqual(acc.objects.sort(), ['members.manage', 'template.view', 'version.fill', 'version.release']);
  const off = PERM.createAccess({ perms: null, permsState: 'missing', usersDoc: users, userId: 'usr_none' });
  assert.strictEqual(off.enforcement, 'off');
  assert.strictEqual(off.can('permissions.manage'), true);
  const locked = PERM.createAccess({ perms: null, permsState: 'corrupt', usersDoc: users, userId: 'usr_member' });
  assert.strictEqual(locked.enforcement, 'locked');
  assert.strictEqual(locked.can('template.view'), false);
});

test('createAccess isManager / isOwner / ownsAny read the version managers and the settings owners', () => {
  const { perms, users } = world();
  const doc = makeVersion({ usr_vonly: 'manual' });
  doc.managers = { usr_vonly: el({ hidden: false }) };
  const make = (userId, settings) => PERM.createAccess({ perms, permsState: 'ok', usersDoc: users, userId, settings });
  assert.strictEqual(make('usr_vonly').isManager(doc), true);
  assert.strictEqual(make('usr_member').isManager(doc), false);
  assert.strictEqual(make('usr_member', settingsWithOwner(PRD, 'usr_member')).isManager(doc), true, 'an owner of the system manages its versions');
  assert.strictEqual(make('usr_member', settingsWithOwner(PRD2, 'usr_member')).isManager(doc), false);
  assert.strictEqual(make('usr_scopeall').isManager(doc), true, 'scope.all');
  assert.strictEqual(make('usr_member', settingsWithOwner(PRD, 'usr_member')).isOwner(PRD), true);
  assert.strictEqual(make('usr_member', settingsWithOwner(PRD, 'usr_member')).isOwner(PRD2), false);
  assert.strictEqual(make('usr_member').isOwner(PRD), false);
  assert.strictEqual(make('usr_member', settingsWithOwner(PRD2, 'usr_member')).ownsAny(), true);
  assert.strictEqual(make('usr_member').ownsAny(), false);
  assert.strictEqual(make('usr_scopeall').ownsAny(), true, 'scope.all opens versions anywhere');
});

test('createAccess isMember / canFill / canApprove / canVote follow the lists of the field', () => {
  const { perms, users } = world();
  const doc = makeVersion({ usr_vonly: 'manual' });
  const item = { id: 'itm_x', def: { type: 'gonogo' }, access: { rev: 1, responsible: [], approvers: [{ kind: 'position', id: 'qa' }] } };
  const make = (userId) => PERM.createAccess({ perms, permsState: 'ok', usersDoc: users, userId });
  const vonly = make('usr_vonly');
  assert.strictEqual(vonly.isMember(doc), true);
  assert.strictEqual(make('usr_member').isMember(doc), false);
  assert.strictEqual(vonly.canFill(doc, item), true);
  assert.strictEqual(make('usr_none').canFill(doc, item), false, 'not a member');
  assert.strictEqual(vonly.canApprove(doc, item), true, 'holds qa and has version.fill');
  assert.strictEqual(vonly.canVote(doc, item, 'qa'), true);
  assert.strictEqual(vonly.canVote(doc, item, 'dba'), false);
});

test('createAccess with enforcement off: every access question is yes and mine() returns everything', () => {
  const { users } = world();
  const acc = PERM.createAccess({ perms: null, permsState: 'missing', usersDoc: users, userId: 'usr_none' });
  const doc = makeVersion({});
  const item = { id: 'itm_x', def: { type: 'approval' }, access: { rev: 1, responsible: [], approvers: [] } };
  assert.deepStrictEqual([acc.isManager(doc), acc.isOwner(PRD), acc.ownsAny(), acc.isMember(doc), acc.canFill(doc, item), acc.canApprove(doc, item), acc.canVote(doc, item, 'qa')], [true, true, true, true, true, true, true]);
  assert.strictEqual(acc.mine([doc, makeVersion({}, PRD2)]).length, 2);
});

test('createAccess.mine keeps the versions the user is a member or manager of; failed entries only for a scope.all holder', () => {
  const { perms, users } = world();
  const mineDoc = makeVersion({ usr_vonly: 'manual' });
  const otherDoc = makeVersion({ usr_other: 'manual' }, PRD2);
  [mineDoc, otherDoc].forEach((d) => { d.stages = []; }); // no lists name anybody, so only membership decides here
  const entries = [{ file: 'a.json', state: 'ok', doc: mineDoc }, { file: 'b.json', state: 'ok', doc: otherDoc }, { file: 'c.json', state: 'corrupt' }];
  const names = (userId) => PERM.createAccess({ perms, permsState: 'ok', usersDoc: users, userId }).mine(entries).map((e) => e.file);
  assert.deepStrictEqual(names('usr_vonly'), ['a.json']);
  assert.deepStrictEqual(names('usr_none'), []);
  assert.deepStrictEqual(names('usr_scopeall'), ['c.json'], 'scope.all sees the unreadable file, but "mine" is still by membership');
  assert.deepStrictEqual(PERM.createAccess({ perms, permsState: 'ok', usersDoc: users, userId: 'usr_vonly' }).mine([mineDoc, otherDoc]), [mineDoc], 'plain documents work too');
});

test('createAccess locked: every access question is no', () => {
  const { users } = world();
  const acc = PERM.createAccess({ perms: null, permsState: 'corrupt', usersDoc: users, userId: 'usr_vonly' });
  const doc = makeVersion({ usr_vonly: 'manual' });
  assert.deepStrictEqual([acc.isManager(doc), acc.isOwner(PRD), acc.ownsAny(), acc.canFill(doc, { id: 'i', def: { type: 'text' } })], [false, false, false, false]);
  assert.deepStrictEqual(acc.mine([doc]), []);
});
