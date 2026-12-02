// Tests for js/model/versionAccess.js (pure): system owners, version managers, and the access tiers (manager, owner, holders, fill, approve, vote) that the authorizer and the UI both ask.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const VA = require('../js/model/versionAccess.js');
const PERM = require('../js/model/permissions.js');
const { el, makePerms, makeUsers, PRD, PRD2 } = require('./helpers/permFixtures.js');

const pos = (id) => ({ kind: 'position', id });
const usr = (id) => ({ kind: 'user', id });

const perms = makePerms({
  roles: { worker: ['version.fill'], reader: ['template.view'], boss: ['scope.all', 'version.fill'], bossNoFill: ['scope.all'] },
  positionRoles: { dev: ['worker'], qa: ['worker'], viewer: ['reader'], chief: ['boss'], chiefB: ['bossNoFill'] }
});
const usersDoc = makeUsers({
  usr_dev00001: { positions: ['dev'] }, usr_qa000001: { positions: ['qa'] }, usr_view0001: { positions: ['viewer'] }, usr_chief001: { positions: ['chief'] },
  usr_chiefb01: { positions: ['chiefB'] }, usr_gone0001: { positions: ['dev'], status: 'pending' }, usr_hid00001: { positions: ['dev'], hidden: true },
  usr_multi001: { positions: ['dev', 'qa'] }
});
const settings = { schemaVersion: 2, owners: { [PRD + ':usr_view0001']: el({ hidden: false }), [PRD + ':usr_dev00001']: el({ hidden: true }), [PRD2 + ':usr_qa000001']: el({ hidden: false }) } };
const ctx = { perms, enforcement: 'on', settings, usersDoc };
const U = (id) => PERM.userRecord(usersDoc, id);
const scope = (over) => Object.assign({ productId: PRD, versionId: 'ver_test0001', memberIds: ['usr_dev00001', 'usr_qa000001'], managerIds: ['usr_qa000001'] }, over || {});
const allow = (id, a, c) => VA.tierAllows(U(id), a, c || ctx);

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
  ['manager', 'owner', 'fill', 'approve', 'vote', 'holders'].forEach((tier) => {
    assert.strictEqual(allow('usr_view0001', { tier, scope: scope(), productId: PRD, list: [], key: 'qa', userIds: [], positions: [] }, Object.assign({}, ctx, { enforcement: 'off' })), true, tier + ' off');
    assert.strictEqual(allow('usr_chief001', { tier, scope: scope(), productId: PRD, list: [pos('dev')], key: 'dev', userIds: [], positions: [] }, Object.assign({}, ctx, { enforcement: 'locked' })), false, tier + ' locked');
  });
});

test('a missing, hidden or not-active user is refused every tier even when listed', () => {
  const a = { tier: 'manager', scope: scope({ managerIds: ['usr_gone0001', 'usr_hid00001'] }) };
  assert.strictEqual(allow('usr_gone0001', a), false);
  assert.strictEqual(allow('usr_hid00001', a), false);
  assert.strictEqual(VA.tierAllows(null, a, ctx), false);
  assert.strictEqual(allow('usr_gone0001', { tier: 'fill', scope: scope(), list: [usr('usr_gone0001')] }), false);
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

test('manager tier with no managers and no owners: only scope.all (the "no manager" banner case)', () => {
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

test('holders tier: every named user holds at least one of the positions (it asks about the listed users, not the actor)', () => {
  const holders = (userIds, positions) => allow('usr_view0001', { tier: 'holders', userIds, positions });
  assert.strictEqual(holders(['usr_dev00001', 'usr_qa000001'], ['dev', 'qa']), true);
  assert.strictEqual(holders(['usr_dev00001', 'usr_qa000001'], ['dev']), false);
  assert.strictEqual(holders(['usr_multi001'], ['qa']), true);
  assert.strictEqual(holders([], ['dev']), true, 'nobody to check');
  assert.strictEqual(holders(['usr_nobody001'], ['dev']), false, 'an unknown user holds nothing');
  assert.strictEqual(holders(['usr_dev00001'], []), false);
});

test('fill tier, empty list: any member of the version or a scope.all holder who has version.fill; not a non-member', () => {
  const a = { tier: 'fill', scope: scope(), list: [] };
  assert.strictEqual(allow('usr_dev00001', a), true, 'member');
  assert.strictEqual(allow('usr_chief001', a), true, 'scope.all');
  assert.strictEqual(allow('usr_multi001', a), false, 'not a member');
  assert.strictEqual(allow('usr_view0001', a), false, 'no version.fill');
});

test('fill tier, with a list: only the named or position holders, and still needs version.fill; membership and scope.all are not enough', () => {
  const list = [pos('qa'), usr('usr_dev00001')];
  const a = { tier: 'fill', scope: scope(), list };
  assert.strictEqual(allow('usr_qa000001', a), true, 'holds a listed position');
  assert.strictEqual(allow('usr_dev00001', a), true, 'named');
  assert.strictEqual(allow('usr_multi001', a), true, 'holds qa, even without being a member');
  assert.strictEqual(allow('usr_chief001', a), false, 'scope.all skips membership, never lists');
  assert.strictEqual(allow('usr_view0001', { tier: 'fill', scope: scope(), list: [usr('usr_view0001')] }), false, 'listed but without version.fill');
});

test('approve tier: only the approvers list; manager, member and scope.all who are not on it are refused; an empty list is nobody (D3)', () => {
  const a = { tier: 'approve', scope: scope(), list: [pos('qa')] };
  assert.strictEqual(allow('usr_qa000001', a), true);
  assert.strictEqual(allow('usr_dev00001', a), false, 'member without the position');
  assert.strictEqual(allow('usr_chief001', a), false, 'scope.all');
  assert.strictEqual(allow('usr_view0001', a), false, 'owner (a manager) not on the list');
  assert.strictEqual(allow('usr_qa000001', { tier: 'approve', scope: scope(), list: [] }), false);
  assert.strictEqual(allow('usr_view0001', { tier: 'approve', scope: scope(), list: [usr('usr_view0001')] }), false, 'listed but without version.fill');
});

test('vote tier: a position slot needs the position in the list and held; a u- slot is only its own user, and only when listed', () => {
  const list = [pos('qa'), usr('usr_dev00001')];
  const vote = (id, key, l) => allow(id, { tier: 'vote', scope: scope(), list: l || list, key });
  assert.strictEqual(vote('usr_qa000001', 'qa'), true);
  assert.strictEqual(vote('usr_dev00001', 'qa'), false, 'someone else slot');
  assert.strictEqual(vote('usr_multi001', 'dev'), false, 'the position is not in the list');
  assert.strictEqual(vote('usr_dev00001', 'u-usr_dev00001'), true, 'own named slot');
  assert.strictEqual(vote('usr_qa000001', 'u-usr_dev00001'), false, "another user's named slot");
  assert.strictEqual(vote('usr_dev00001', 'u-usr_dev00001', [pos('qa')]), false, 'the named row is gone');
  assert.strictEqual(vote('usr_chief001', 'qa'), false, 'scope.all holds no position');
  assert.strictEqual(vote('usr_qa000001', 'u-qa'), false, 'a position id is never a user slot');
});

test('canFill / canApprove / canVote read the lists of the item (missing access = empty lists)', () => {
  const item = { id: 'itm_a', def: { type: 'gonogo' }, access: { rev: 1, responsible: [pos('dev')], approvers: [pos('qa')] } };
  assert.strictEqual(VA.canFill(U('usr_dev00001'), item, scope(), ctx), true);
  assert.strictEqual(VA.canFill(U('usr_qa000001'), item, scope(), ctx), false);
  assert.strictEqual(VA.canApprove(U('usr_qa000001'), item, scope(), ctx), true);
  assert.strictEqual(VA.canVote(U('usr_qa000001'), item, 'qa', scope(), ctx), true);
  assert.strictEqual(VA.canVote(U('usr_qa000001'), item, 'dev', scope(), ctx), false);
  const bare = { id: 'itm_b', def: { type: 'text' } };
  assert.strictEqual(VA.canFill(U('usr_dev00001'), bare, scope(), ctx), true, 'no list: any member');
  assert.strictEqual(VA.canFill(U('usr_multi001'), bare, scope(), ctx), false, 'no list: not a member');
});

test('isManager / isOwner are the manager and owner tiers', () => {
  assert.strictEqual(VA.isManager(U('usr_qa000001'), scope(), ctx), true);
  assert.strictEqual(VA.isManager(U('usr_dev00001'), scope(), ctx), false);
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

test('isMine: a member or a manager of the version (hidden rows do not count)', () => {
  const doc = { members: { usr_a: el({ via: 'manual', hidden: false }), usr_b: el({ via: 'manual', hidden: true }) }, managers: { usr_c: el({ hidden: false }), usr_d: el({ hidden: true }) } };
  assert.deepStrictEqual(['usr_a', 'usr_b', 'usr_c', 'usr_d', 'usr_e'].map((id) => VA.isMine({ id }, doc)), [true, false, true, false, false]);
  assert.strictEqual(VA.isMine(null, doc), false);
  assert.strictEqual(VA.isMine({ id: 'usr_a' }, {}), false);
});

test('an unknown tier is refused', () => {
  assert.strictEqual(allow('usr_chief001', { tier: 'bogus', scope: scope() }), false);
});

test('isMine also counts a user named in, or holding a position of, any visible stage or field list (responsible or approvers) - design 3.4 / 4.3', () => {
  const node = (def, lists) => Object.assign({ def }, lists ? { access: el(lists) } : {});
  const doc = {
    members: {}, managers: {},
    stages: [{ id: 'stg_a', def: { hidden: false }, access: el({ responsible: [pos('dev')] }), items: [
      node({ type: 'text', hidden: false }, { responsible: [usr('usr_named001')] }),
      node({ type: 'approval', hidden: false }, { responsible: [], approvers: [pos('qa')] }),
      node({ type: 'text', hidden: true }, { responsible: [pos('support')] })
    ] }]
  };
  const me = (id, positions) => ({ id, positions });
  assert.strictEqual(VA.isMine(me('usr_x', ['dev']), doc), true, 'a stage list position');
  assert.strictEqual(VA.isMine(me('usr_named001', []), doc), true, 'named in a field list');
  assert.strictEqual(VA.isMine(me('usr_x', ['qa']), doc), true, 'an approvers position');
  assert.strictEqual(VA.isMine(me('usr_x', ['support']), doc), false, 'a hidden field does not count');
  assert.strictEqual(VA.isMine(me('usr_x', ['other']), doc), false);
  assert.strictEqual(VA.isMine(me('usr_x', []), { members: {}, managers: {}, stages: [{ id: 's', def: { hidden: true }, access: el({ responsible: [pos('dev')] }), items: [] }] }), false, 'a hidden stage');
  assert.strictEqual(VA.isMine({ id: 'usr_x', roles: ['dev'] }, doc), true, 'a legacy user record with roles');
});

test('a damaged list closes fill, approve and vote for everyone (even where an empty list would admit the member); enforcement off still allows', () => {
  const damaged = Object.assign(el({}), { responsible: 'qa' });
  const item = { id: 'itm_a', def: { type: 'gonogo' }, access: damaged };
  assert.strictEqual(VA.canFill(U('usr_dev00001'), item, scope(), ctx), false);
  assert.strictEqual(VA.canFill(U('usr_chief001'), item, scope(), ctx), false);
  assert.strictEqual(VA.canApprove(U('usr_qa000001'), item, scope(), ctx), false);
  assert.strictEqual(VA.canVote(U('usr_qa000001'), item, 'qa', scope(), ctx), false);
  assert.strictEqual(VA.canFill(U('usr_dev00001'), item, scope(), Object.assign({}, ctx, { enforcement: 'off' })), true);
});

test('approvers of a field retyped away from approval / go-no-go are ignored: nobody approves or votes it', () => {
  const stale = { id: 'itm_a', def: { type: 'text' }, access: { rev: 1, responsible: [], approvers: [pos('qa')] } };
  assert.strictEqual(VA.canApprove(U('usr_qa000001'), stale, scope(), ctx), false);
  assert.strictEqual(VA.canVote(U('usr_qa000001'), stale, 'qa', scope(), ctx), false);
});

test('malformed owner and manager entries are skipped (never crash) and reported', () => {
  const bad = { owners: { [PRD + ':usr_a']: null, [PRD + ':usr_b']: el({ hidden: false }), [PRD + ':usr_c']: 'x' } };
  assert.deepStrictEqual(VA.ownersOf(bad, PRD), ['usr_b']);
  assert.deepStrictEqual(VA.malformedOwners(bad).sort(), [PRD + ':usr_a', PRD + ':usr_c']);
  const doc = { managers: { usr_a: null, usr_b: el({ hidden: false }) } };
  assert.deepStrictEqual(VA.managersOf(doc), ['usr_b']);
  assert.deepStrictEqual(VA.malformedManagers(doc), ['usr_a']);
});
