// Tests for js/model/versionAccess.js (pure): system owners, version managers, the access tiers (manager, owner, holders, perform, slot) that the authorizer and the UI both ask, and "my versions".
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const VA = require('../js/model/versionAccess.js');
const PERM = require('../js/model/permissions.js');
const TEAM = require('../js/core/team.js');
const { el, makePerms, makeUsers, PRD, PRD2 } = require('./helpers/permFixtures.js');

const perms = makePerms({
  roles: { worker: ['template.view'], reader: ['template.view'], boss: ['scope.all'] },
  positionRoles: { dev: ['worker'], qa: ['worker'], viewer: ['reader'], chief: ['boss'] }
});
const usersDoc = makeUsers({
  usr_dev00001: { positions: ['dev'] }, usr_qa000001: { positions: ['qa'] }, usr_view0001: { positions: ['viewer'] }, usr_chief001: { positions: ['chief'] },
  usr_gone0001: { positions: ['dev'], status: 'pending' }, usr_hid00001: { positions: ['dev'], hidden: true }, usr_multi001: { positions: ['dev', 'qa'] }
});
const settings = { schemaVersion: 2, owners: { [PRD + ':usr_view0001']: el({ hidden: false }), [PRD + ':usr_dev00001']: el({ hidden: true }), [PRD2 + ':usr_qa000001']: el({ hidden: false }) } };
const ctx = { perms, enforcement: 'on', settings, usersDoc };
const U = (id) => PERM.userRecord(usersDoc, id);
const scope = (over) => Object.assign({ productId: PRD, versionId: 'ver_test0001', memberIds: ['usr_dev00001', 'usr_qa000001'], managerIds: ['usr_qa000001'] }, over || {});
const allow = (id, a, c) => VA.tierAllows(U(id), a, c || ctx);

const meta = { rev: 1, by: { id: 'usr_x', name: 'x' }, at: '2026-12-04T09:00:00.000Z', note: '', history: [] };
const field = (id, type, performers, over) => ({ id, def: Object.assign({ type, label: id, hidden: false, config: {} }, over || {}), access: Object.assign({}, meta, { performers }) });
const teamOf = (...keys) => { const t = {}; keys.forEach((k) => { t[k] = Object.assign({}, meta, { hidden: false }); }); return t; };
/** a version with a team: qa = usr_qa000001 + usr_multi001, dev = usr_dev00001 + usr_multi001 (sec is unstaffed) */
const doc = Object.assign({ id: 'ver_test0001', meta: { productId: el({ value: PRD }) }, managers: {}, stages: [] }, {
  team: teamOf('qa:usr_qa000001', 'dev:usr_dev00001', 'qa:usr_multi001', 'dev:usr_multi001')
});
const idx = TEAM.teamIndex(doc);
const spec = (item) => TEAM.performersSpec(item);
const perform = (item, over) => Object.assign({ tier: 'perform', spec: spec(item), team: idx }, over || {});
const slot = (item, key) => ({ tier: 'slot', spec: spec(item), team: idx, key });

test('ownersOf lists the visible owners of one system; missing owners or settings mean none', () => {
  assert.deepStrictEqual(VA.ownersOf(settings, PRD), ['usr_view0001']);
  assert.deepStrictEqual(VA.ownersOf(settings, PRD2), ['usr_qa000001']);
  assert.deepStrictEqual(VA.ownersOf(settings, 'prd_other001'), []);
  assert.deepStrictEqual(VA.ownersOf({ schemaVersion: 2 }, PRD), []);
  assert.deepStrictEqual(VA.ownersOf(null, PRD), []);
  assert.deepStrictEqual(VA.ownersOf({ owners: [] }, PRD), [], 'a malformed owners value is nobody');
});

test('managersOf lists the non-hidden manager elements of a version', () => {
  assert.deepStrictEqual(VA.managersOf({ managers: { usr_a: el({ hidden: false }), usr_b: el({ hidden: true }) } }), ['usr_a']);
  assert.deepStrictEqual(VA.managersOf({}), []);
  assert.deepStrictEqual(VA.managersOf(null), []);
});

test('enforcement off allows every tier; locked refuses every tier', () => {
  const item = field('a', 'text', ['qa']);
  ['manager', 'owner', 'perform', 'slot', 'holders'].forEach((tier) => {
    const a = Object.assign({ tier, scope: scope(), productId: PRD, key: 'qa', userIds: [], positions: [], spec: spec(item), team: idx });
    assert.strictEqual(allow('usr_view0001', a, Object.assign({}, ctx, { enforcement: 'off' })), true, tier + ' off');
    assert.strictEqual(allow('usr_chief001', a, Object.assign({}, ctx, { enforcement: 'locked' })), false, tier + ' locked');
  });
});

test('a missing, hidden or not-active user is refused every tier even when on the team or listed', () => {
  const a = { tier: 'manager', scope: scope({ managerIds: ['usr_gone0001', 'usr_hid00001'] }) };
  assert.strictEqual(allow('usr_gone0001', a), false);
  assert.strictEqual(allow('usr_hid00001', a), false);
  assert.strictEqual(VA.tierAllows(null, a, ctx), false);
  const teamed = TEAM.teamIndex({ team: teamOf('qa:usr_gone0001') });
  assert.strictEqual(allow('usr_gone0001', { tier: 'perform', spec: { mode: 'positions', positions: ['qa'], damaged: false }, team: teamed }), false, 'pending user on the team');
});

test('manager tier: a listed manager, an owner of that system, or a scope.all holder; a plain member, another system owner and a hidden owner are not', () => {
  const a = { tier: 'manager', scope: scope() };
  assert.strictEqual(allow('usr_qa000001', a), true, 'in managerIds');
  assert.strictEqual(allow('usr_view0001', a), true, 'owner of PRD');
  assert.strictEqual(allow('usr_chief001', a), true, 'scope.all');
  assert.strictEqual(allow('usr_dev00001', a), false, 'a member only; the owner element of this user is hidden');
  assert.strictEqual(allow('usr_qa000001', { tier: 'manager', scope: scope({ managerIds: [], productId: PRD }) }), false, 'owner of another system is not a manager here');
  assert.strictEqual(allow('usr_qa000001', { tier: 'manager', scope: scope({ managerIds: [], productId: PRD2 }) }), true, 'but is in their own');
});

test('manager tier with no managers and no owners: only scope.all', () => {
  const a = { tier: 'manager', scope: scope({ managerIds: [], productId: 'prd_other001' }) };
  assert.strictEqual(allow('usr_dev00001', a), false);
  assert.strictEqual(allow('usr_chief001', a), true);
});

test('owner tier: an owner of that system or scope.all; not a version manager', () => {
  assert.strictEqual(allow('usr_view0001', { tier: 'owner', productId: PRD }), true);
  assert.strictEqual(allow('usr_view0001', { tier: 'owner', productId: PRD2 }), false);
  assert.strictEqual(allow('usr_qa000001', { tier: 'owner', productId: PRD }), false, 'manager of a version, not an owner');
  assert.strictEqual(allow('usr_chief001', { tier: 'owner', productId: PRD }), true);
  assert.strictEqual(allow('usr_dev00001', { tier: 'owner', productId: PRD }), false, 'a hidden owner element does not count');
});

test('holders tier: every named user is active and holds at least one of the positions (it asks about the listed users, not the actor)', () => {
  const holders = (userIds, positions) => allow('usr_view0001', { tier: 'holders', userIds, positions });
  assert.strictEqual(holders(['usr_dev00001', 'usr_qa000001'], ['dev', 'qa']), true);
  assert.strictEqual(holders(['usr_dev00001', 'usr_qa000001'], ['dev']), false);
  assert.strictEqual(holders(['usr_multi001'], ['qa']), true);
  assert.strictEqual(holders([], ['dev']), true, 'nobody to check');
  assert.strictEqual(holders(['usr_nobody001'], ['dev']), false, 'an unknown user holds nothing');
  assert.strictEqual(holders(['usr_dev00001'], []), false);
  assert.strictEqual(holders(['usr_gone0001'], ['dev']), false, 'a pending user holds the position on paper only');
  assert.strictEqual(holders(['usr_hid00001'], ['dev']), false, 'a hidden user is never assigned');
});

test('perform tier: a team member of one of the field positions; membership of another position, scope.all, a manager and an owner are not enough', () => {
  const item = field('a', 'text', ['qa']);
  assert.strictEqual(allow('usr_qa000001', perform(item)), true);
  assert.strictEqual(allow('usr_multi001', perform(item)), true, 'on the team in qa');
  assert.strictEqual(allow('usr_dev00001', perform(item)), false, 'on the team, in dev only');
  assert.strictEqual(allow('usr_chief001', perform(item)), false, 'scope.all does not bypass (design decision 7)');
  assert.strictEqual(allow('usr_view0001', perform(item)), false, 'an owner of the system does not bypass');
  assert.strictEqual(allow('usr_qa000001', perform(item, { scope: scope() })), true);
});

test('perform tier needs no catalog object: the assignment alone decides (version.fill is gone)', () => {
  const bare = makePerms({ roles: {}, positionRoles: {} });
  const item = field('a', 'text', ['qa']);
  assert.strictEqual(VA.tierAllows(U('usr_qa000001'), perform(item), { perms: bare, enforcement: 'on', settings, usersDoc }), true);
});

test('perform tier, "all": any team member in any position, nobody off the team', () => {
  const item = field('a', 'text', 'all');
  assert.strictEqual(allow('usr_dev00001', perform(item)), true);
  assert.strictEqual(allow('usr_qa000001', perform(item)), true);
  assert.strictEqual(allow('usr_view0001', perform(item)), false);
  assert.strictEqual(allow('usr_chief001', perform(item)), false);
});

test('perform tier: an unstaffed position locks the field for everyone, scope.all and managers included', () => {
  const item = field('a', 'text', ['sec']);
  ['usr_qa000001', 'usr_dev00001', 'usr_chief001', 'usr_view0001', 'usr_multi001'].forEach((id) => assert.strictEqual(allow(id, perform(item)), false, id));
});

test('perform tier: a damaged spec closes the field for a team member; enforcement off still allows', () => {
  const item = field('a', 'text', 'garbage');
  assert.strictEqual(spec(item).damaged, true);
  assert.strictEqual(allow('usr_qa000001', perform(item)), false);
  assert.strictEqual(allow('usr_qa000001', perform(item), Object.assign({}, ctx, { enforcement: 'off' })), true);
});

test('slot tier: only a member of that position, for that position; one in both positions acts for each; scope.all and managers do not', () => {
  const item = field('g', 'gonogo', ['qa', 'dev']);
  assert.strictEqual(allow('usr_qa000001', slot(item, 'qa')), true);
  assert.strictEqual(allow('usr_qa000001', slot(item, 'dev')), false, "another position's slot");
  assert.strictEqual(allow('usr_multi001', slot(item, 'qa')), true);
  assert.strictEqual(allow('usr_multi001', slot(item, 'dev')), true);
  assert.strictEqual(allow('usr_chief001', slot(item, 'qa')), false);
  assert.strictEqual(allow('usr_view0001', slot(item, 'qa')), false);
  assert.strictEqual(allow('usr_qa000001', slot(item, 'sec')), false, 'a slot the field does not have');
  assert.strictEqual(allow('usr_qa000001', slot(field('g', 'gonogo', 'all'), 'qa')), false, 'a damaged go/no-go');
});

test('canPerform / canActForSlot read the field and the team of the version', () => {
  const item = field('g', 'gonogo', ['qa']);
  const d = Object.assign({}, doc, { stages: [{ id: 'stg_a', def: { hidden: false }, items: [item] }] });
  assert.strictEqual(VA.canPerform(U('usr_qa000001'), item, d, ctx), true);
  assert.strictEqual(VA.canPerform(U('usr_dev00001'), item, d, ctx), false);
  assert.strictEqual(VA.canActForSlot(U('usr_qa000001'), item, 'qa', d, ctx), true);
  assert.strictEqual(VA.canActForSlot(U('usr_dev00001'), item, 'qa', d, ctx), false);
  const noTeam = Object.assign({}, d, { team: undefined });
  assert.strictEqual(VA.canPerform(U('usr_qa000001'), item, noTeam, ctx), false, 'an empty team performs nothing');
});

test('isManager / isOwner / canManageTeam are the manager and owner tiers', () => {
  assert.strictEqual(VA.isManager(U('usr_qa000001'), scope(), ctx), true);
  assert.strictEqual(VA.isManager(U('usr_dev00001'), scope(), ctx), false);
  assert.strictEqual(VA.canManageTeam(U('usr_qa000001'), scope(), ctx), true, 'a manager changes the team');
  assert.strictEqual(VA.canManageTeam(U('usr_chief001'), scope(), ctx), true, 'scope.all changes the team');
  assert.strictEqual(VA.canManageTeam(U('usr_view0001'), scope(), ctx), true, 'a system owner changes the team');
  assert.strictEqual(VA.canManageTeam(U('usr_dev00001'), scope(), ctx), false, 'a plain team member does not');
  assert.strictEqual(VA.isOwner(U('usr_view0001'), PRD, ctx), true);
  assert.strictEqual(VA.isOwner(U('usr_view0001'), PRD2, ctx), false);
});

test('ownsAny: an owner of some system or a scope.all holder; a hidden owner element, a manager and a plain member are not; off yes, locked no', () => {
  const any = (id, c) => VA.ownsAny(U(id), c || ctx);
  assert.strictEqual(any('usr_view0001'), true);
  assert.strictEqual(any('usr_qa000001'), true, 'owner of the other system');
  assert.strictEqual(any('usr_chief001'), true, 'scope.all');
  assert.strictEqual(any('usr_dev00001'), false, 'a hidden owner element');
  assert.strictEqual(any('usr_multi001'), false);
  assert.strictEqual(any('usr_gone0001'), false, 'not active');
  assert.strictEqual(any('usr_multi001', Object.assign({}, ctx, { enforcement: 'off' })), true);
  assert.strictEqual(any('usr_view0001', Object.assign({}, ctx, { enforcement: 'locked' })), false);
  assert.strictEqual(any('usr_view0001', Object.assign({}, ctx, { settings: null })), false, 'unreadable settings: owners empty, fail closed');
});

test('isMine: a visible team member or a manager of the version (hidden rows and listed-only users do not count)', () => {
  const d = {
    team: { 'qa:usr_a': el({ hidden: false }), 'dev:usr_b': el({ hidden: true }) },
    managers: { usr_c: el({ hidden: false }), usr_d: el({ hidden: true }) },
    stages: [{ id: 'stg_a', def: { hidden: false }, items: [field('f', 'text', ['qa'])] }]
  };
  assert.deepStrictEqual(['usr_a', 'usr_b', 'usr_c', 'usr_d', 'usr_e'].map((id) => VA.isMine({ id }, d)), [true, false, true, false, false]);
  assert.strictEqual(VA.isMine(null, d), false);
  assert.strictEqual(VA.isMine({ id: 'usr_a' }, {}), false);
  assert.strictEqual(VA.isMine({ id: 'usr_x', positions: ['qa'] }, d), false, 'holding the position without being assigned is not enough');
});

test('an unknown tier is refused', () => {
  assert.strictEqual(allow('usr_chief001', { tier: 'bogus', scope: scope() }), false);
  assert.strictEqual(allow('usr_chief001', { tier: 'fill', scope: scope(), list: [] }), false, 'the old fill tier is gone');
});

test('malformed owner and manager entries are skipped (never crash) and reported', () => {
  const bad = { owners: { [PRD + ':usr_a']: null, [PRD + ':usr_b']: el({ hidden: false }), [PRD + ':usr_c']: 'x' } };
  assert.deepStrictEqual(VA.ownersOf(bad, PRD), ['usr_b']);
  assert.deepStrictEqual(VA.malformedOwners(bad).sort(), [PRD + ':usr_a', PRD + ':usr_c']);
  const d = { managers: { usr_a: null, usr_b: el({ hidden: false }) } };
  assert.deepStrictEqual(VA.managersOf(d), ['usr_b']);
  assert.deepStrictEqual(VA.malformedManagers(d), ['usr_a']);
});

test('team leads: "mine" counts system owners and leads; who may be made a lead follows products.manage', () => {
  const s = { owners: { [PRD + ':usr_o']: el({ hidden: false }) }, leads: { [PRD + ':usr_l']: el({ hidden: false }), [PRD + ':usr_gone']: el({ hidden: true }), [PRD2 + ':usr_x']: el({ hidden: false }) } };
  const d = { meta: { productId: { value: PRD } } };
  assert.deepStrictEqual(['usr_o', 'usr_l', 'usr_gone', 'usr_x'].map((id) => VA.isMine({ id }, d, s)), [true, true, false, false]);
  assert.strictEqual(VA.isOwner(U('usr_dev00001'), PRD, { perms, enforcement: 'on', settings: { leads: { [PRD + ':usr_dev00001']: el({ hidden: false }) } }, usersDoc }), false, 'a lead gets no access');
  const p = makePerms({ roles: { m: ['products.manage'] }, positionRoles: { dev: ['m'] } });
  assert.deepStrictEqual(VA.leadCandidates(p, 'ok', usersDoc), ['usr_dev00001', 'usr_multi001']);
  assert.strictEqual(VA.leadCandidates(null, 'missing', usersDoc).indexOf('usr_view0001') !== -1, true, 'no permissions file: every active user');
  assert.strictEqual(VA.leadCandidates(null, 'corrupt', usersDoc), null);
});
