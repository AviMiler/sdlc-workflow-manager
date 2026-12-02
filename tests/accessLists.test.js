// Tests for js/core/accessLists.js (pure): entry/list validation, the v1 -> v2 legacy mapping (owner decision D2), vote keys (D1/D3), matching, the single suggestion rule, apply-stage-to-fields.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const AL = require('../js/core/accessLists.js');

const pos = (id, extra) => Object.assign({ kind: 'position', id }, extra || {});
const usr = (id, extra) => Object.assign({ kind: 'user', id }, extra || {});
const item = (type, content, def) => ({ id: 'itm_a', def: Object.assign({ type }, def || {}), access: Object.assign({ rev: 1 }, content) });

test('FIELD_PERMS lists fill for responsible and approve for approval/gonogo only', () => {
  assert.deepStrictEqual(AL.FIELD_PERMS, [{ key: 'fill', list: 'responsible' }, { key: 'approve', list: 'approvers', types: ['approval', 'gonogo'] }]);
});

test('carriesAccess is false only for display-only fields', () => {
  assert.deepStrictEqual(['text', 'approval', 'list_table', 'heading', 'info', 'embed'].map((type) => AL.carriesAccess({ def: { type } })), [true, true, true, false, false, false]);
  assert.strictEqual(AL.carriesAccess(null), false);
});

test('isValidEntry accepts a user or position row and rejects other kinds, bad ids, extra keys and a false suggested mark', () => {
  assert.strictEqual(AL.isValidEntry(usr('usr_dana0001')), true);
  assert.strictEqual(AL.isValidEntry(pos('qa', { suggested: true })), true);
  assert.strictEqual(AL.isValidEntry({ kind: 'group', id: 'qa' }), false);
  assert.strictEqual(AL.isValidEntry(pos('QA')), false, 'position ids are lower-case slugs');
  assert.strictEqual(AL.isValidEntry(pos('1qa')), false);
  assert.strictEqual(AL.isValidEntry(usr('u-x')), false, "no '-' in a user id (it would collide with the u- vote key)");
  assert.strictEqual(AL.isValidEntry(pos('qa', { rev: 3 })), false);
  assert.strictEqual(AL.isValidEntry(pos('qa', { suggested: false })), false);
  assert.strictEqual(AL.isValidEntry(null), false);
  assert.strictEqual(AL.isValidEntry('qa'), false);
});

test('validateLists accepts a clean stage/field content and rejects wrong shapes', () => {
  assert.deepStrictEqual(AL.validateLists({ responsible: [] }, {}), []);
  assert.deepStrictEqual(AL.validateLists({ responsible: [pos('qa'), usr('usr_a')], approvers: [pos('dba')] }, { allowApprovers: true }), []);
  assert.ok(AL.validateLists(null, {}).length > 0);
  assert.ok(AL.validateLists({}, {}).length > 0, 'responsible is required');
  assert.ok(AL.validateLists({ responsible: 'qa' }, {}).length > 0);
  assert.ok(AL.validateLists({ responsible: [pos('qa'), pos('qa')] }, {}).length > 0, 'duplicate rows');
  assert.ok(AL.validateLists({ responsible: [{ kind: 'user' }] }, {}).length > 0);
  assert.ok(AL.validateLists({ responsible: [], approvers: [] }, {}).length > 0, 'approvers only where allowed');
  assert.ok(AL.validateLists({ responsible: [], other: 1 }, {}).length > 0, 'unknown keys');
  assert.ok(AL.validateLists({ responsible: [], approvers: 'x' }, { allowApprovers: true }).length > 0);
});

test('validateLists checks restrict: lists of position ids per list name only', () => {
  assert.deepStrictEqual(AL.validateLists({ responsible: [], restrict: { responsible: ['qa'] } }, {}), []);
  assert.ok(AL.validateLists({ responsible: [], restrict: { responsible: [usr('x')] } }, {}).length > 0);
  assert.ok(AL.validateLists({ responsible: [], restrict: { foo: ['qa'] } }, {}).length > 0);
  assert.ok(AL.validateLists({ responsible: [], restrict: { responsible: ['Q A'] } }, {}).length > 0);
  assert.ok(AL.validateLists({ responsible: [], restrict: [] }, {}).length > 0);
});

test('validateLists in template mode allows position rows only, no suggested mark and no restrict', () => {
  assert.deepStrictEqual(AL.validateLists({ responsible: [pos('qa')] }, { templateMode: true }), []);
  assert.ok(AL.validateLists({ responsible: [usr('usr_a')] }, { templateMode: true }).length > 0);
  assert.ok(AL.validateLists({ responsible: [pos('qa', { suggested: true })] }, { templateMode: true }).length > 0);
  assert.ok(AL.validateLists({ responsible: [], restrict: { responsible: ['qa'] } }, { templateMode: true }).length > 0);
});

test('legacyAccess of a version stage maps ownerRole to one position row; no ownerRole -> empty', () => {
  assert.deepStrictEqual(AL.legacyAccess({ def: { ownerRole: 'dev' }, items: [] }, { isStage: true }), { responsible: [pos('dev')] });
  assert.deepStrictEqual(AL.legacyAccess({ def: { ownerRole: null }, items: [] }, { isStage: true }), { responsible: [] });
});

test('legacyAccess of a version field keeps fill open (D2): responsible empty even with an ownerRole', () => {
  assert.deepStrictEqual(AL.legacyAccess({ def: { type: 'text', ownerRole: 'qa' } }, {}), { responsible: [] });
});

test('legacyAccess of a template field maps ownerRole to a position row (D2: templates migrate fully)', () => {
  assert.deepStrictEqual(AL.legacyAccess({ def: { type: 'text', ownerRole: 'qa' } }, { isTemplate: true }), { responsible: [pos('qa')] });
});

test('legacyAccess maps approval config.role and gonogo config.roles to approvers (version and template alike)', () => {
  assert.deepStrictEqual(AL.legacyAccess({ def: { type: 'approval', config: { role: 'qa' } } }, {}), { responsible: [], approvers: [pos('qa')] });
  assert.deepStrictEqual(AL.legacyAccess({ def: { type: 'gonogo', config: { roles: ['qa', 'dba'] } } }, {}), { responsible: [], approvers: [pos('qa'), pos('dba')] });
  assert.deepStrictEqual(AL.legacyAccess({ def: { type: 'approval', ownerRole: 'qa', config: { role: 'dba' } } }, { isTemplate: true }), { responsible: [pos('qa')], approvers: [pos('dba')] });
  assert.deepStrictEqual(AL.legacyAccess({ def: { type: 'approval', config: { role: null } } }, {}), { responsible: [], approvers: [] }, 'an approval with no role stays decidable by nobody');
  assert.deepStrictEqual(AL.legacyAccess({ def: { type: 'gonogo', config: {} } }, {}), { responsible: [], approvers: [] });
});

test('legacyAccess ignores a malformed ownerRole / config instead of throwing', () => {
  assert.deepStrictEqual(AL.legacyAccess({ def: { type: 'gonogo', ownerRole: 5, config: { roles: 'qa' } } }, { isTemplate: true }), { responsible: [], approvers: [] });
  assert.deepStrictEqual(AL.legacyAccess({ def: { type: 'approval', config: { role: 'Bad Role' } } }, {}), { responsible: [], approvers: [] });
});

test('accessOf reads the access element content with empty defaults; display and plain fields have no approvers', () => {
  assert.deepStrictEqual(AL.accessOf(item('text', { responsible: [usr('usr_a')] })), { responsible: [usr('usr_a')], approvers: [], restrict: {}, damaged: false });
  assert.deepStrictEqual(AL.accessOf(item('gonogo', { responsible: [], approvers: [pos('qa')], restrict: { approvers: ['qa'] } })), { responsible: [], approvers: [pos('qa')], restrict: { approvers: ['qa'] }, damaged: false });
  assert.deepStrictEqual(AL.accessOf({ id: 'x', def: { type: 'text' } }), { responsible: [], approvers: [], restrict: {}, damaged: false }, 'missing access = empty lists (no legacy ownerRole)');
});

test('accessOf never reads the legacy keys: a node without an access element has EMPTY lists even if its def says ownerRole / config.role (the mapping runs only inside the schema upgrade)', () => {
  assert.deepStrictEqual(AL.accessOf({ id: 'x', def: { type: 'approval', config: { role: 'qa' } } }).approvers, []);
  assert.deepStrictEqual(AL.accessOf({ id: 'x', def: { type: 'gonogo', config: { roles: ['qa'] } } }).approvers, []);
  assert.deepStrictEqual(AL.accessOf({ id: 's', def: { ownerRole: 'dev' }, items: [] }).responsible, []);
  assert.strictEqual(AL.accessOf({ id: 'x', def: { type: 'approval', config: { role: 'qa' } } }).damaged, false);
});

test('accessOf marks a damaged access element (non-list lists, bad rows, a non-object element) and returns empty lists for it; a fine or missing element is not damaged', () => {
  const dam = (access) => AL.accessOf({ id: 'x', def: { type: 'gonogo' }, access });
  assert.strictEqual(dam({ rev: 1, responsible: 'qa' }).damaged, true);
  assert.deepStrictEqual(dam({ rev: 1, responsible: 'qa' }).responsible, []);
  assert.strictEqual(dam({ rev: 1, responsible: [], approvers: 'qa' }).damaged, true);
  assert.strictEqual(dam({ rev: 1, responsible: [{ kind: 'group', id: 'x' }] }).damaged, true);
  assert.strictEqual(dam({ rev: 1 }).damaged, true, 'responsible missing');
  assert.strictEqual(dam('qa').damaged, true);
  assert.strictEqual(dam([]).damaged, true);
  assert.strictEqual(dam({ rev: 1, responsible: [], restrict: [] }).damaged, true);
  assert.strictEqual(dam({ rev: 1, responsible: [pos('qa', { suggested: true })], approvers: [pos('qa')], restrict: { approvers: ['qa'] } }).damaged, false);
  assert.strictEqual(AL.accessOf({ id: 'x', def: { type: 'text' } }).damaged, false);
});

test('approvers only exist on approval and go/no-go fields: a field retyped away from them has no approvers and no vote slots, whatever the element still stores', () => {
  const stale = (type) => ({ id: 'x', def: { type }, access: { rev: 1, responsible: [], approvers: [pos('qa')] } });
  assert.deepStrictEqual(AL.accessOf(stale('text')).approvers, []);
  assert.deepStrictEqual(AL.voteKeys(stale('text')), []);
  assert.deepStrictEqual(AL.voteKeys(stale('gonogo')), ['qa']);
  assert.deepStrictEqual(AL.accessOf(stale('approval')).approvers, [pos('qa')]);
  assert.strictEqual(AL.accessOf(stale('text')).damaged, false, 'a stale approvers list is ignored, not damage');
});

test('validateLists: the suggested mark is allowed only on the responsible rows of a field (not on stage rows, not on approvers)', () => {
  const sug = (id) => pos(id, { suggested: true });
  assert.deepStrictEqual(AL.validateLists({ responsible: [sug('qa')] }, {}), []);
  assert.ok(AL.validateLists({ responsible: [sug('qa')] }, { isStage: true }).length > 0);
  assert.ok(AL.validateLists({ responsible: [], approvers: [sug('qa')] }, { allowApprovers: true }).length > 0);
});

test('voteKey/parseVoteKey: a position keeps its id, a user is prefixed u-', () => {
  assert.strictEqual(AL.voteKey(pos('qa')), 'qa');
  assert.strictEqual(AL.voteKey(usr('usr_dana0001')), 'u-usr_dana0001');
  assert.deepStrictEqual(AL.parseVoteKey('qa'), pos('qa'));
  assert.deepStrictEqual(AL.parseVoteKey('u-usr_dana0001'), usr('usr_dana0001'));
});

test('voteKeys: one key per approvers row; empty approvers gives no keys (D3: nobody approves)', () => {
  assert.deepStrictEqual(AL.voteKeys(item('gonogo', { responsible: [], approvers: [pos('qa'), usr('usr_a')] })), ['qa', 'u-usr_a']);
  assert.deepStrictEqual(AL.voteKeys(item('gonogo', { responsible: [], approvers: [] })), []);
  assert.deepStrictEqual(AL.voteKeys(item('gonogo', { responsible: [pos('dev')] })), [], 'the responsible list never makes a vote slot');
});

test('isVoteKeyFor: only keys that come from the approvers list', () => {
  assert.strictEqual(AL.isVoteKeyFor([pos('qa'), usr('usr_a')], 'qa'), true);
  assert.strictEqual(AL.isVoteKeyFor([pos('qa'), usr('usr_a')], 'u-usr_a'), true);
  assert.strictEqual(AL.isVoteKeyFor([pos('qa')], 'dba'), false);
  assert.strictEqual(AL.isVoteKeyFor([pos('qa')], 'u-qa'), false, 'a position id never matches a user slot');
  assert.strictEqual(AL.isVoteKeyFor([], 'qa'), false);
});

test('matches: by user id or by a held position; an empty list matches nobody', () => {
  const me = { id: 'usr_a', positions: ['qa', 'dev'] };
  assert.strictEqual(AL.matches(me, [usr('usr_a')]), true);
  assert.strictEqual(AL.matches(me, [usr('usr_b')]), false);
  assert.strictEqual(AL.matches(me, [pos('dev')]), true);
  assert.strictEqual(AL.matches(me, [pos('dba'), usr('usr_b')]), false);
  assert.strictEqual(AL.matches(me, []), false);
  assert.strictEqual(AL.matches(null, [pos('qa')]), false);
  assert.strictEqual(AL.matches({ id: 'usr_a' }, [pos('qa')]), false, 'a user without positions');
});

test('suggestResponsible copies the stage list as rows marked suggested', () => {
  assert.deepStrictEqual(AL.suggestResponsible({ responsible: [pos('dev'), usr('usr_a')] }), { responsible: [pos('dev', { suggested: true }), usr('usr_a', { suggested: true })] });
  assert.deepStrictEqual(AL.suggestResponsible({ responsible: [] }), { responsible: [] });
  assert.deepStrictEqual(AL.suggestResponsible({ responsible: [pos('dev', { suggested: true })] }), { responsible: [pos('dev', { suggested: true })] });
});

test('isSuggestionOf: the content is exactly the suggestion of that stage list and nothing else', () => {
  const stage = { responsible: [pos('dev'), usr('usr_a')] };
  assert.strictEqual(AL.isSuggestionOf(AL.suggestResponsible(stage), stage), true);
  assert.strictEqual(AL.isSuggestionOf({ responsible: [pos('dev', { suggested: true })] }, stage), false, 'a missing row');
  assert.strictEqual(AL.isSuggestionOf({ responsible: [pos('dev'), usr('usr_a')] }, stage), false, 'rows without the suggested mark are a manager edit');
  assert.strictEqual(AL.isSuggestionOf({ responsible: [pos('dev', { suggested: true }), usr('usr_a', { suggested: true }), pos('qa', { suggested: true })] }, stage), false, 'an extra row');
  assert.strictEqual(AL.isSuggestionOf({ responsible: [pos('dev', { suggested: true }), usr('usr_a', { suggested: true })], approvers: [pos('qa')] }, stage), false, 'approvers are never part of the suggestion');
  assert.strictEqual(AL.isSuggestionOf({ responsible: [pos('dev', { suggested: true }), usr('usr_a', { suggested: true })], restrict: { responsible: ['dev'] } }, stage), false);
  assert.strictEqual(AL.isSuggestionOf({ responsible: [] }, { responsible: [] }), true, 'an empty stage list suggests nothing');
});

test('applyStageToItems copies the stage rows (no suggested mark) to each visible non-display field and keeps approvers and restrict', () => {
  const stage = {
    id: 'stg_a', access: { responsible: [pos('dev'), usr('usr_a')] },
    items: [
      item('text', { responsible: [pos('qa')] }),
      Object.assign(item('gonogo', { responsible: [], approvers: [pos('qa')] }), { id: 'itm_g' }),
      Object.assign(item('heading', {}), { id: 'itm_h' }),
      Object.assign(item('text', { responsible: [] }, { hidden: true }), { id: 'itm_hid' })
    ]
  };
  stage.items[0].id = 'itm_t';
  const out = AL.applyStageToItems(stage);
  assert.deepStrictEqual(out.map((o) => o.itemId), ['itm_t', 'itm_g'], 'display-only and hidden fields are left alone');
  assert.deepStrictEqual(out[0].content, { responsible: [pos('dev'), usr('usr_a')] });
  assert.deepStrictEqual(out[1].content, { responsible: [pos('dev'), usr('usr_a')], approvers: [pos('qa')] });
  assert.deepStrictEqual(out[0].skipped, []);
});

test('applyStageToItems honours a field restrict: positions outside it are skipped; a user row needs a held restrict position', () => {
  const stage = {
    id: 'stg_a', access: { responsible: [pos('dev'), pos('qa'), usr('usr_a'), usr('usr_b')] },
    items: [Object.assign(item('text', { responsible: [], restrict: { responsible: ['qa'] } }), { id: 'itm_r' })]
  };
  const out = AL.applyStageToItems(stage, { positionsOfUser: (id) => (id === 'usr_a' ? ['qa'] : ['dev']) });
  assert.deepStrictEqual(out[0].content, { responsible: [pos('qa'), usr('usr_a')], restrict: { responsible: ['qa'] } });
  assert.deepStrictEqual(out[0].skipped, [pos('dev'), usr('usr_b')]);
  const noUsers = AL.applyStageToItems(stage);
  assert.deepStrictEqual(noUsers[0].skipped, [pos('dev'), usr('usr_a'), usr('usr_b')], 'without user data a user row cannot be shown to hold the position');
});

test('only undefined means "no access element": null and any non-object are damaged', () => {
  const dam = (access) => AL.accessOf({ id: 'x', def: { type: 'text' }, access }).damaged;
  assert.strictEqual(dam(undefined), false);
  [null, 0, false, '', 'qa', 7].forEach((v) => assert.strictEqual(dam(v), true, String(v)));
  assert.deepStrictEqual(AL.accessOf({ id: 'x', def: { type: 'text' }, access: null }).responsible, []);
});

test('an access element carrying entries (or any other foreign key) is damaged; accessContent keeps entries so every validator sees them', () => {
  assert.strictEqual(AL.accessOf({ id: 'x', def: { type: 'text' }, access: { rev: 1, responsible: [], entries: {} } }).damaged, true);
  assert.deepStrictEqual(AL.accessContent({ rev: 1, by: {}, at: '', note: '', history: [], responsible: [], entries: { a: 1 } }), { responsible: [], entries: { a: 1 } });
});

test('stage elements are validated as stages (a suggested row is damage), and a position row outside a well-formed restrict is damage', () => {
  assert.strictEqual(AL.accessOf({ id: 's', def: {}, items: [], access: { rev: 1, responsible: [pos('qa', { suggested: true })] } }).damaged, true);
  assert.strictEqual(AL.accessOf({ id: 'x', def: { type: 'text' }, access: { rev: 1, responsible: [pos('qa', { suggested: true })] } }).damaged, false, 'on a field it is fine');
  const field = (rows) => AL.accessOf({ id: 'x', def: { type: 'text' }, access: { rev: 1, responsible: rows, restrict: { responsible: ['qa'] } } }).damaged;
  assert.strictEqual(field([pos('qa'), usr('usr_a')]), false);
  assert.strictEqual(field([pos('dev')]), true);
  assert.strictEqual(AL.isValidRestrict({ responsible: ['qa'] }), true);
  assert.strictEqual(AL.isValidRestrict({ responsible: 'qa' }), false);
  assert.strictEqual(AL.isValidRestrict([]), false);
});
