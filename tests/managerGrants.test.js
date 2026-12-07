// Tests for js/model/managerGrants.js and its effect in PERM.can / createAccess (SPEC 5.2ב, VERSION_ACCESS_DESIGN 11): what a version manager holds on the versions they manage, beyond the plain team rights.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const MG = require('../js/model/managerGrants.js');
const PERM = require('../js/model/permissions.js');
const VA = require('../js/model/versionAccess.js');
const TEAM = require('../js/core/team.js');
const { el, makePerms, makeUsers, PRD } = require('./helpers/permFixtures.js');

const ALLOWED = ['version.meta.edit', 'version.structure.edit', 'version.rules.edit', 'version.screens.edit', 'version.status.set', 'version.release', 'version.gate.override'];
const grants = (list) => ({ schemaVersion: 2, versionManagerGrants: el({ list }) });

// roles: nobody holds a version object; "boss" holds scope.all and "all" holds every allowed object (to prove those users are unchanged)
const perms = makePerms({
  roles: { worker: ['template.view'], boss: ['scope.all'], holder: ['version.meta.edit', 'version.structure.edit'] },
  positionRoles: { dev: ['worker'], chief: ['boss'], holder: ['holder'] }
});
const usersDoc = makeUsers({
  usr_mgr00001: { positions: ['dev'] }, usr_other001: { positions: ['dev'] }, usr_chief001: { positions: ['chief'] }, usr_hold0001: { positions: ['dev', 'holder'] },
  usr_pend0001: { positions: ['dev'], status: 'pending' }, usr_hid00001: { positions: ['dev'], hidden: true }
});
const U = (id) => PERM.userRecord(usersDoc, id);
const V = { productId: PRD, versionId: 'ver_vvvvvvv1', memberIds: ['usr_mgr00001', 'usr_hold0001', 'usr_pend0001', 'usr_hid00001'], managerIds: ['usr_mgr00001', 'usr_hold0001', 'usr_pend0001', 'usr_hid00001'] };
const W = { productId: PRD, versionId: 'ver_wwwwwww1', memberIds: ['usr_other001'], managerIds: ['usr_other001'] };
const ctxWith = (settings, over) => Object.assign({ perms, enforcement: 'on', settings }, over || {});
const can = (id, object, scope, settings, over) => PERM.can(U(id), object, scope, ctxWith(settings, over));

test('grantsOf: only the {list} element the writer emits; unknown ids, other catalog objects and garbage are ignored; anything else (a bare array, a missing or non-array value) is none', () => {
  assert.deepStrictEqual(MG.grantsOf(grants(['version.release', 'version.meta.edit'])), ['version.meta.edit', 'version.release'], 'in allowed-list order');
  assert.deepStrictEqual(MG.grantsOf({ versionManagerGrants: ['version.release'] }), [], 'a bare array is not the written shape');
  assert.deepStrictEqual(MG.grantsOf(grants(['version.release', 'version.release'])), ['version.release'], 'no duplicates');
  assert.deepStrictEqual(MG.grantsOf(grants(['permissions.manage', 'scope.all', 'template.edit', 'version.archive', 'members.manage', 'version.nope', 7, null, {}, 'VERSION.RELEASE'])), []);
  assert.deepStrictEqual(MG.grantsOf(grants(['scope.all', 'version.status.set'])), ['version.status.set'], 'the allowed entry survives garbage next to it');
  [undefined, null, 'version.release', 5, true, {}, { list: 'version.release' }, { list: {} }, el({ list: null }), ['version.release', 'version.meta.edit']].forEach((bad) => {
    assert.deepStrictEqual(MG.grantsOf({ versionManagerGrants: bad }), [], JSON.stringify(bad));
  });
  assert.deepStrictEqual(MG.grantsOf(null), []);
  assert.deepStrictEqual(MG.grantsOf({}), []);
});

test('the allowed list is exactly the seven version objects, all in the catalog', () => {
  assert.deepStrictEqual(MG.ALLOWED.slice().sort(), ALLOWED.slice().sort());
  ALLOWED.forEach((id) => assert.ok(PERM.CATALOG_BY_ID[id], id));
});

test('validate: only allowed ids as an array of unique strings', () => {
  assert.deepStrictEqual(MG.validate(['version.release', 'version.meta.edit']), { ok: true, invalid: [] });
  assert.deepStrictEqual(MG.validate([]), { ok: true, invalid: [] });
  assert.deepStrictEqual(MG.validate(['version.release', 'permissions.manage', 3]), { ok: false, invalid: ['permissions.manage', 3] });
  assert.strictEqual(MG.validate('version.release').ok, false);
  assert.strictEqual(MG.validate(undefined).ok, false);
  assert.strictEqual(MG.validate(['version.release', 'version.release']).ok, false, 'duplicates are refused');
});

test('a manager of version V holds a granted object on V only', () => {
  const s = grants(['version.structure.edit', 'version.release']);
  assert.strictEqual(can('usr_mgr00001', 'version.structure.edit', V, s), true);
  assert.strictEqual(can('usr_mgr00001', 'version.release', V, s), true);
  assert.strictEqual(can('usr_mgr00001', 'version.meta.edit', V, s), false, 'not granted');
  assert.strictEqual(can('usr_mgr00001', 'version.structure.edit', W, s), false, 'another version');
  assert.strictEqual(can('usr_mgr00001', 'version.structure.edit', { productId: PRD }, s), false, 'a system scope is not a version');
  assert.strictEqual(can('usr_mgr00001', 'version.structure.edit', null, s), false, 'no scope: no grant');
  assert.strictEqual(can('usr_mgr00001', 'template.edit', V, grants(['template.edit'])), false, 'template objects are never granted');
});

test('hostile manager keys (__proto__, constructor) in the managers map give no grant to anyone', () => {
  const doc = JSON.parse('{"id":"ver_vvvvvvv1","meta":{"productId":{"value":"' + PRD + '"}},"stages":[],"managers":{"__proto__":{"hidden":false},"constructor":{"hidden":false}}}');
  const scope = PERM.scopeOfVersion(doc);
  const s = grants(ALLOWED);
  ['usr_mgr00001', 'usr_other001', 'usr_hold0001', 'usr_chief001'].forEach((id) => assert.strictEqual(PERM.can(U(id), 'version.meta.edit', scope, ctxWith(s)), false, id));
  assert.deepStrictEqual(MG.grantsOf(JSON.parse('{"versionManagerGrants":{"__proto__":{"list":["version.release"]}}}')), [], 'a hostile key inside the setting is no list');
});

test('a user who is not a manager of V gets nothing from the grants, even on the team', () => {
  const s = grants(ALLOWED);
  const teamOnly = Object.assign({}, V, { managerIds: [] });
  assert.strictEqual(can('usr_mgr00001', 'version.structure.edit', teamOnly, s), false);
  assert.strictEqual(can('usr_other001', 'version.structure.edit', V, s), false);
});

test('an empty, missing or garbage setting changes nothing (today\'s behaviour)', () => {
  [grants([]), { schemaVersion: 2 }, null, grants(['permissions.manage']), { versionManagerGrants: 'all' }, { versionManagerGrants: el({ list: 'all' }) }].forEach((s) => {
    assert.strictEqual(can('usr_mgr00001', 'version.meta.edit', V, s), false, JSON.stringify(s));
  });
});

test('a not-active or hidden manager gets nothing', () => {
  const s = grants(ALLOWED);
  assert.strictEqual(can('usr_pend0001', 'version.meta.edit', V, s), false, 'pending');
  assert.strictEqual(can('usr_hid00001', 'version.meta.edit', V, s), false, 'hidden');
  assert.strictEqual(PERM.can(null, 'version.meta.edit', V, ctxWith(s)), false, 'unknown');
});

test('enforcement: off still allows everything, locked still refuses everything', () => {
  assert.strictEqual(can('usr_other001', 'version.release', V, grants([]), { enforcement: 'off' }), true);
  assert.strictEqual(can('usr_mgr00001', 'version.release', V, grants(['version.release']), { enforcement: 'locked' }), false);
});

test('a user who already holds the object through a role is unchanged: still needs to be a member of the version', () => {
  assert.strictEqual(can('usr_hold0001', 'version.meta.edit', V, grants([])), true, 'role + member');
  assert.strictEqual(can('usr_hold0001', 'version.meta.edit', W, grants(['version.meta.edit'])), false, 'role, not a member of W: the grant does not widen it');
});

test('scope.all holders are unaffected by the grants', () => {
  assert.strictEqual(can('usr_chief001', 'version.meta.edit', V, grants([])), false, 'scope.all alone holds no version object');
  assert.strictEqual(PERM.effectiveObjects(U('usr_chief001'), perms).indexOf('version.meta.edit'), -1);
});

test('createAccess().can applies the grants (the UI asks the same can) and takes the settings from src', () => {
  const src = (settings, userId) => ({ perms, permsState: 'ok', usersDoc, userId, settings });
  const access = PERM.createAccess(src(grants(['version.status.set']), 'usr_mgr00001'));
  assert.strictEqual(access.can('version.status.set', V), true);
  assert.strictEqual(access.can('version.status.set', W), false);
  assert.strictEqual(access.can('version.release', V), false);
  assert.strictEqual(access.canAnywhere('version.status.set'), false, 'a version grant is not an "anywhere" right');
  assert.strictEqual(PERM.createAccess(src(grants([]), 'usr_mgr00001')).can('version.status.set', V), false);
  assert.strictEqual(PERM.createAccess(src(undefined, 'usr_mgr00001')).can('version.status.set', V), false, 'no settings');
});

// --- what the grants never touch: performers, approvals, votes ------------------------------------------------------------------
const meta = { rev: 1, by: { id: 'usr_x', name: 'x' }, at: '2026-12-04T09:00:00.000Z', note: '', history: [] };
const field = (id, type, performers) => ({ id, def: { type, label: id, hidden: false, config: {} }, access: Object.assign({}, meta, { performers }) });
const teamOf = (...keys) => { const t = {}; keys.forEach((k) => { t[k] = Object.assign({}, meta, { hidden: false }); }); return t; };
const doc = { id: 'ver_vvvvvvv1', meta: { productId: el({ value: PRD }) }, managers: { usr_mgr00001: el({ hidden: false }) }, team: teamOf('dev:usr_other001'), stages: [] };
const vctx = { perms, enforcement: 'on', settings: grants(ALLOWED), usersDoc };

test('a manager with every grant still cannot fill an unstaffed field, nor a field of a position they are not on, nor vote, nor approve', () => {
  const mgr = U('usr_mgr00001');
  const unstaffed = field('itm_a', 'text', ['qa']);
  const forDev = field('itm_b', 'text', ['dev']);
  const gng = field('itm_c', 'gonogo', ['qa', 'dev']);
  const approval = field('itm_d', 'approval', ['dev']);
  assert.strictEqual(VA.canPerform(mgr, unstaffed, doc, vctx), false, 'unstaffed position');
  assert.strictEqual(VA.canPerform(mgr, forDev, doc, vctx), false, 'on no position');
  assert.strictEqual(VA.canActForSlot(mgr, gng, 'dev', doc, vctx), false, 'vote slot');
  assert.strictEqual(VA.canActForSlot(mgr, approval, 'dev', doc, vctx), false, 'approval slot');
  assert.strictEqual(VA.canPerform(U('usr_other001'), forDev, doc, vctx), true, 'the assigned person still can (the tier itself is intact)');
  assert.deepStrictEqual(TEAM.teamIndex(doc).members, ['usr_other001']);
});

test('the grants do not make a manager of V a manager of W, nor change who may manage the team', () => {
  const sW = PERM.scopeOfVersion(Object.assign({}, doc, { id: 'ver_wwwwwww1', managers: {} }));
  assert.strictEqual(VA.isManager(U('usr_mgr00001'), sW, vctx), false);
  assert.strictEqual(VA.isManager(U('usr_mgr00001'), PERM.scopeOfVersion(doc), vctx), true);
  assert.strictEqual(VA.isManager(U('usr_other001'), PERM.scopeOfVersion(doc), vctx), false, 'a team member is not a manager');
});
