// Tests for the Layer B part of js/model/permissionsRequired.js: access edits (stage:/item: .access), whole adds that carry lists (the single suggestion rule), restrict immutability, owners in settings, template access.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const RQ = require('../js/model/permissionsRequired.js');
const E = require('../js/core/elements.js');
const { el, makeVersion, PRD, DANA, T0 } = require('./helpers/permFixtures.js');

const d = (content, baseRev) => ({ baseRev: baseRev === undefined ? 1 : baseRev, newContent: content, note: '' });
const added = (content, parent) => Object.assign({ baseRev: null, newContent: content, note: '' }, parent ? { parent } : {});
const VFILE = 'versions/' + PRD + '__4.2.0__ab12.json';
const V = { productId: PRD, versionId: 'ver_test0001', memberIds: [DANA.id], managerIds: [] };
const pos = (id) => ({ kind: 'position', id });
const usr = (id) => ({ kind: 'user', id });
const fresh = () => makeVersion({ [DANA.id]: 'creator' });
const run = (dirty, doc, file) => RQ.requiredObjects(dirty, doc || fresh(), { file: file || VFILE, actor: DANA });
const MANAGER = [{ tier: 'manager', scope: V }];
const only = (res, path) => { const r = res.requirements.filter((x) => x.path === path); assert.strictEqual(r.length, 1, JSON.stringify(res)); return r[0]; };
const newItem = (access, extra) => Object.assign({ id: 'itm_new00001', def: { type: 'text', label: 'x', config: {}, stageId: 'stg_aaaaaaaa' } }, access === undefined ? {} : { access: E.newElement(access, DANA, T0) }, extra || {});
const withRestrict = (restrict, responsible) => { const doc = fresh(); doc.stages[0].items[1].access = el({ responsible: responsible || [], restrict }); return doc; };

test('editing a stage or field list needs the manager tier, and nothing else', () => {
  const res = run({ 'stage:stg_aaaaaaaa.access': d({ responsible: [pos('qa')] }), 'item:itm_text0001.access': d({ responsible: [usr('usr_a')] }) });
  assert.deepStrictEqual(only(res, 'stage:stg_aaaaaaaa.access').anyOf, MANAGER);
  assert.deepStrictEqual(only(res, 'item:itm_text0001.access').anyOf, MANAGER);
  assert.deepStrictEqual(res.invalid, []);
});

test('approvers are accepted only on approval and go/no-go fields, and never on a stage', () => {
  assert.deepStrictEqual(run({ 'item:itm_appr0001.access': d({ responsible: [], approvers: [pos('qa')] }) }).invalid, []);
  assert.deepStrictEqual(run({ 'item:itm_gng00001.access': d({ responsible: [], approvers: [pos('qa')] }) }).invalid, []);
  assert.strictEqual(run({ 'item:itm_text0001.access': d({ responsible: [], approvers: [pos('qa')] }) }).invalid.length, 1);
  assert.strictEqual(run({ 'stage:stg_aaaaaaaa.access': d({ responsible: [], approvers: [pos('qa')] }) }).invalid.length, 1);
});

test('a malformed access content is invalid: wrong kinds, duplicates, unknown keys, non-lists', () => {
  const bad = (content) => run({ 'item:itm_text0001.access': d(content) }).invalid.length;
  assert.strictEqual(bad({ responsible: [{ kind: 'role', id: 'qa' }] }), 1);
  assert.strictEqual(bad({ responsible: [pos('qa'), pos('qa')] }), 1);
  assert.strictEqual(bad({ responsible: [], extra: [] }), 1);
  assert.strictEqual(bad({ responsible: 'qa' }), 1);
  assert.strictEqual(bad({}), 1);
  assert.strictEqual(bad(null), 1);
});

test('an access edit may not carry metadata or entries (they would rewrite who/when/rev)', () => {
  assert.strictEqual(run({ 'item:itm_text0001.access': d({ responsible: [], rev: 9 }) }).invalid[0].reason, 'forbidden-content');
  assert.strictEqual(run({ 'item:itm_text0001.access': d({ responsible: [], by: { id: 'x' } }) }).invalid[0].reason, 'forbidden-content');
});

test('restrict cannot be added, changed or removed by an access edit; leaving it untouched is fine', () => {
  const doc = withRestrict({ responsible: ['qa'] }, [pos('qa')]);
  const edit = (restrict) => run({ 'item:itm_text0001.access': d(Object.assign({ responsible: [pos('qa')] }, restrict === undefined ? {} : { restrict })) }, doc);
  assert.deepStrictEqual(edit({ responsible: ['qa'] }).invalid, [], 'unchanged');
  assert.strictEqual(edit({ responsible: ['qa', 'dev'] }).invalid[0].reason, 'forbidden-content', 'widened');
  assert.strictEqual(edit({ responsible: [] }).invalid[0].reason, 'forbidden-content', 'narrowed');
  assert.strictEqual(edit(undefined).invalid[0].reason, 'forbidden-content', 'dropped');
  assert.strictEqual(run({ 'item:itm_task0001.access': d({ responsible: [], restrict: { responsible: ['qa'] } }) }).invalid[0].reason, 'forbidden-content', 'added to an unrestricted field');
  assert.strictEqual(run({ 'stage:stg_aaaaaaaa.access': d({ responsible: [], restrict: { responsible: ['qa'] } }) }).invalid[0].reason, 'forbidden-content', 'a stage has none');
});

test('a new position row in a restricted list must be one of the restrict positions; a removed or kept row is not "new"', () => {
  const doc = withRestrict({ responsible: ['qa'] }, [pos('qa')]);
  const edit = (rows) => run({ 'item:itm_text0001.access': d({ responsible: rows, restrict: { responsible: ['qa'] } }) }, doc);
  assert.strictEqual(edit([pos('qa'), pos('dev')]).invalid[0].reason, 'position-restricted');
  assert.deepStrictEqual(edit([pos('qa')]).invalid, []);
  assert.deepStrictEqual(edit([]).invalid, [], 'removing is always fine');
  const stale = withRestrict({ responsible: ['qa'] }, [pos('dev')]);
  assert.deepStrictEqual(run({ 'item:itm_text0001.access': d({ responsible: [pos('dev')], restrict: { responsible: ['qa'] } }) }, stale).invalid, [], 'an old out-of-restriction row may stay');
});

test('new user rows in a restricted list also need the holders tier for the restrict positions; a restriction on one list does not touch the other', () => {
  const doc = fresh();
  doc.stages[1].items[0].access = el({ responsible: [], approvers: [pos('qa')], restrict: { approvers: ['qa'] } });
  const res = run({ 'item:itm_gng00001.access': d({ responsible: [usr('usr_a')], approvers: [pos('qa'), usr('usr_b')], restrict: { approvers: ['qa'] } }) }, doc);
  const reqs = res.requirements.filter((r) => r.path === 'item:itm_gng00001.access');
  assert.strictEqual(reqs.length, 2);
  assert.deepStrictEqual(reqs[0].anyOf, MANAGER);
  assert.deepStrictEqual(reqs[1].anyOf, [{ tier: 'holders', userIds: ['usr_b'], positions: ['qa'] }], 'only the restricted list adds a holders check, and only for the new user');
});

test('a whole stage add with an empty list needs only structure.edit; with rows it also needs the manager tier', () => {
  const empty = run({ 'stage:stg_new00001': added({ id: 'stg_new00001', def: { title: 'x' }, access: E.newElement({ responsible: [] }, DANA, T0), items: [] }) });
  assert.deepStrictEqual(empty.requirements.map((r) => r.anyOf[0].object), ['version.structure.edit']);
  const rows = run({ 'stage:stg_new00001': added({ id: 'stg_new00001', def: { title: 'x' }, access: E.newElement({ responsible: [pos('qa')] }, DANA, T0), items: [] }) });
  assert.deepStrictEqual(rows.requirements.map((r) => r.anyOf[0].object || r.anyOf[0].tier), ['version.structure.edit', 'manager']);
  const none = run({ 'stage:stg_new00001': added({ id: 'stg_new00001', def: { title: 'x' }, items: [] }) });
  assert.deepStrictEqual(none.requirements.map((r) => r.anyOf[0].object), ['version.structure.edit']);
});

test('a whole field add: no list, an empty list, or exactly the suggestion of its stage list needs only structure.edit; anything else also needs the manager tier', () => {
  const doc = fresh();
  doc.stages[0].access = el({ responsible: [pos('dev'), usr('usr_a')] });
  const need = (access) => run({ 'item:itm_new00001': added(newItem(access), 'stg_aaaaaaaa') }, doc).requirements.map((r) => r.anyOf[0].object || r.anyOf[0].tier);
  assert.deepStrictEqual(need(undefined), ['version.structure.edit']);
  assert.deepStrictEqual(need({ responsible: [] }), ['version.structure.edit']);
  assert.deepStrictEqual(need({ responsible: [pos('dev', 1), usr('usr_a')].map((e) => Object.assign({}, e, { suggested: true })) }), ['version.structure.edit'], 'the suggestion');
  assert.deepStrictEqual(need({ responsible: [pos('dev'), usr('usr_a')] }), ['version.structure.edit', 'manager'], 'the same rows without the suggested mark is a manager edit');
  assert.deepStrictEqual(need({ responsible: [pos('dev', 1)].map((e) => Object.assign({}, e, { suggested: true })) }), ['version.structure.edit', 'manager'], 'a partial copy is not the suggestion');
  assert.deepStrictEqual(need({ responsible: [pos('qa')] }), ['version.structure.edit', 'manager']);
});

test('a decision field add with an empty approvers key still counts as an empty list; with approvers it needs the manager tier', () => {
  const approval = (access) => run({ 'item:itm_new00001': added(newItem(access, { def: { type: 'approval', label: 'a', config: {}, stageId: 'stg_aaaaaaaa' } }), 'stg_aaaaaaaa') }).requirements.map((r) => r.anyOf[0].object || r.anyOf[0].tier);
  assert.deepStrictEqual(approval({ responsible: [], approvers: [] }), ['version.structure.edit']);
  assert.deepStrictEqual(approval({ responsible: [], approvers: [pos('qa')] }), ['version.structure.edit', 'manager']);
});

test('a whole add can never set restrict, and a malformed or non-object access is invalid', () => {
  assert.strictEqual(run({ 'item:itm_new00001': added(newItem({ responsible: [], restrict: { responsible: ['qa'] } }), 'stg_aaaaaaaa') }).invalid[0].reason, 'forbidden-content');
  assert.strictEqual(run({ 'item:itm_new00001': added(newItem({ responsible: [{ kind: 'x', id: 'y' }] }), 'stg_aaaaaaaa') }).invalid[0].reason, 'forbidden-content');
  assert.strictEqual(run({ 'item:itm_new00001': added(newItem(undefined, { access: 'qa' }), 'stg_aaaaaaaa') }).invalid[0].reason, 'forbidden-content');
  assert.strictEqual(run({ 'item:itm_new00001': added(newItem({ responsible: [], approvers: [pos('qa')] }), 'stg_aaaaaaaa') }).invalid[0].reason, 'forbidden-content', 'approvers on a text field');
});

test('the suggestion is judged against the stage list of a stage added in the same save', () => {
  const stageAdd = added({ id: 'stg_new00001', def: { title: 'x' }, access: E.newElement({ responsible: [pos('qa')] }, DANA, T0), items: [] });
  const item = newItem({ responsible: [Object.assign(pos('qa'), { suggested: true })] }, { def: { type: 'text', label: 'x', config: {}, stageId: 'stg_new00001' } });
  const res = run({ 'stage:stg_new00001': stageAdd, 'item:itm_new00001': added(item, 'stg_new00001') });
  assert.deepStrictEqual(res.requirements.filter((r) => r.path === 'item:itm_new00001').map((r) => r.anyOf[0].object || r.anyOf[0].tier), ['version.structure.edit']);
});

test('a filled-in value folded into a whole add is judged by the add own lists (fill, approve, vote tiers)', () => {
  const approval = newItem({ responsible: [], approvers: [pos('qa')] }, { def: { type: 'approval', label: 'a', config: {}, stageId: 'stg_aaaaaaaa' }, value: { data: { decision: 'approved' }, na: null } });
  const res = run({ 'item:itm_new00001': added(approval, 'stg_aaaaaaaa') });
  const tiers = res.requirements.filter((r) => r.path === 'item:itm_new00001').map((r) => r.anyOf[0].tier || r.anyOf[0].object);
  assert.deepStrictEqual(tiers, ['version.structure.edit', 'manager', 'fill', 'approve']);
  const gng = newItem({ responsible: [], approvers: [pos('qa')] }, { def: { type: 'gonogo', label: 'g', config: {}, stageId: 'stg_aaaaaaaa' }, value: { data: {}, na: null, entries: { dba: { data: { vote: 'go' } } } } });
  assert.strictEqual(run({ 'item:itm_new00001': added(gng, 'stg_aaaaaaaa') }).invalid[0].reason, 'forbidden-content', 'a vote of a slot that is not listed');
  const gngOk = newItem({ responsible: [], approvers: [pos('qa')] }, { def: { type: 'gonogo', label: 'g', config: {}, stageId: 'stg_aaaaaaaa' }, value: { data: {}, na: null, entries: { qa: { data: { vote: 'go' } } } } });
  const okTiers = run({ 'item:itm_new00001': added(gngOk, 'stg_aaaaaaaa') }).requirements.filter((r) => r.path === 'item:itm_new00001').map((r) => r.anyOf[0].tier || r.anyOf[0].object);
  assert.deepStrictEqual(okTiers, ['version.structure.edit', 'manager', 'fill', 'vote']);
});

test('a legacy-keyed approval (def.config.role) is never read as a list: the add is refused outright, and without the key the approvers list is empty (nobody)', () => {
  const legacy = { id: 'itm_new00001', def: { type: 'approval', label: 'a', config: { role: 'qa' }, stageId: 'stg_aaaaaaaa' }, value: { data: { decision: 'approved' }, na: null } };
  assert.strictEqual(run({ 'item:itm_new00001': added(legacy, 'stg_aaaaaaaa') }).invalid[0].reason, 'forbidden-content');
  const gng = { id: 'itm_new00002', def: { type: 'gonogo', label: 'g', config: { roles: ['qa'] }, stageId: 'stg_aaaaaaaa' } };
  assert.strictEqual(run({ 'item:itm_new00002': added(gng, 'stg_aaaaaaaa') }).invalid[0].reason, 'forbidden-content');
  const clean = Object.assign({}, legacy, { def: { type: 'approval', label: 'a', config: {}, stageId: 'stg_aaaaaaaa' } });
  const approve = run({ 'item:itm_new00001': added(clean, 'stg_aaaaaaaa') }).requirements.find((r) => r.anyOf[0].tier === 'approve');
  assert.deepStrictEqual(approve.anyOf[0].list, []);
});

test('an itemDef edit may not introduce or change config.role / config.roles of an approval or go/no-go field (the old keys that were already stored may stay)', () => {
  const doc = fresh();
  const def = (type, config) => ({ type, label: 'x', help: '', requirement: 'warn', allowNA: false, dueOffsetDays: null, dependsOn: [], order: 20, config, hidden: false });
  assert.strictEqual(run({ 'item:itm_text0001.def': d(def('approval', { role: 'qa' })) }, doc).invalid[0].reason, 'forbidden-content', 'retype to approval with a role');
  assert.strictEqual(run({ 'item:itm_text0001.def': d(def('gonogo', { roles: ['qa'] })) }, doc).invalid[0].reason, 'forbidden-content');
  assert.deepStrictEqual(run({ 'item:itm_text0001.def': d(def('approval', {})) }, doc).invalid, [], 'a retype without the keys is a plain structure edit');
  assert.deepStrictEqual(run({ 'item:itm_text0001.def': d(def('person', { role: 'qa' })) }, doc).invalid, [], 'a person field restricted to a role is not a decision field');
  const stored = E.contentOf(doc.stages[0].items[2].def);
  assert.deepStrictEqual(run({ 'item:itm_appr0001.def': d(Object.assign({}, stored, { label: 'שונה' })) }, doc).invalid, [], 'the stored old key stays untouched');
  assert.strictEqual(run({ 'item:itm_appr0001.def': d(Object.assign({}, stored, { config: Object.assign({}, stored.config, { role: 'dba' }) })) }, doc).invalid[0].reason, 'forbidden-content', 'changing it');
});

test('owners in settings need products.manage and exactly {hidden:boolean}', () => {
  const ctx = { file: 'config/settings.json', actor: DANA };
  const ok = RQ.requiredObjects({ ['owner:' + PRD + ':usr_a']: d({ hidden: false }, null) }, {}, ctx);
  assert.deepStrictEqual(ok.requirements, [{ path: 'owner:' + PRD + ':usr_a', anyOf: [{ object: 'products.manage', scope: null }] }]);
  assert.deepStrictEqual(ok.invalid, []);
  ['x', { hidden: 'no' }, { hidden: false, via: 'x' }, {}].forEach((c) => assert.strictEqual(RQ.requiredObjects({ ['owner:' + PRD + ':usr_a']: d(c) }, {}, ctx).invalid.length, 1, JSON.stringify(c)));
  assert.strictEqual(RQ.requiredObjects({ ['manager:usr_a']: d({ hidden: false }) }, {}, ctx).invalid.length, 1, 'a version-file path in settings');
});

test('template access edits need template.edit and position rows only, no suggested mark, no restrict', () => {
  const tpl = { schemaVersion: 2, id: 'tpl_a', rev: 1, def: {}, rules: {}, stages: [{ id: 'stg_aaaaaaaa', def: {}, items: [{ id: 'itm_appr0001', def: { type: 'approval' } }, { id: 'itm_text0001', def: { type: 'text' } }] }] };
  const run2 = (dirty) => RQ.requiredObjects(dirty, tpl, { file: 'templates/tpl_a.json', actor: DANA });
  const ok = run2({ 'stage:stg_aaaaaaaa.access': d({ responsible: [pos('dev')] }), 'item:itm_appr0001.access': d({ responsible: [pos('qa')], approvers: [pos('dba')] }) });
  assert.deepStrictEqual(ok.requirements.map((r) => r.anyOf), [[{ object: 'template.edit', scope: null }], [{ object: 'template.edit', scope: null }]]);
  assert.deepStrictEqual(ok.invalid, []);
  assert.strictEqual(run2({ 'item:itm_text0001.access': d({ responsible: [usr('usr_a')] }) }).invalid.length, 1, 'a user row');
  assert.strictEqual(run2({ 'item:itm_text0001.access': d({ responsible: [Object.assign(pos('qa'), { suggested: true })] }) }).invalid.length, 1);
  assert.strictEqual(run2({ 'item:itm_text0001.access': d({ responsible: [], restrict: { responsible: ['qa'] } }) }).invalid.length, 1);
  assert.strictEqual(run2({ 'item:itm_text0001.access': d({ responsible: [], approvers: [pos('qa')] }) }).invalid.length, 1, 'approvers on a text field');
});

test('a whole template stage or field add that carries access is validated as template access', () => {
  const tpl = { schemaVersion: 2, id: 'tpl_a', rev: 1, def: {}, rules: {}, stages: [] };
  const run2 = (dirty) => RQ.requiredObjects(dirty, tpl, { file: 'templates/tpl_a.json', actor: DANA });
  assert.deepStrictEqual(run2({ 'stage:stg_new00001': added({ id: 'stg_new00001', def: {}, access: E.newElement({ responsible: [pos('qa')] }, DANA, T0), items: [] }) }).invalid, []);
  assert.strictEqual(run2({ 'stage:stg_new00001': added({ id: 'stg_new00001', def: {}, access: E.newElement({ responsible: [usr('usr_a')] }, DANA, T0), items: [] }) }).invalid.length, 1);
  assert.strictEqual(run2({ 'item:itm_new00001': added({ id: 'itm_new00001', def: { type: 'text' }, access: 'x' }, 'stg_aaaaaaaa') }).invalid.length, 1);
});

test('a whole field add is judged against the stage it is added under (entry.parent): a def.stageId that says otherwise is refused', () => {
  const doc = fresh();
  doc.stages[0].access = el({ responsible: [pos('qa')] });
  const sug = { responsible: [Object.assign(pos('qa'), { suggested: true })] };
  assert.deepStrictEqual(run({ 'item:itm_new00001': added(newItem(sug), 'stg_aaaaaaaa') }, doc).requirements.map((r) => r.anyOf[0].object || r.anyOf[0].tier), ['version.structure.edit']);
  const elsewhere = newItem(sug, { def: { type: 'text', label: 'x', config: {}, stageId: 'stg_bbbbbbbb' } });
  assert.strictEqual(run({ 'item:itm_new00001': added(elsewhere, 'stg_aaaaaaaa') }, doc).invalid[0].reason, 'forbidden-content');
});

test('item.access of a display-only field is refused in an edit and in an add; stage and approvers rows may not carry the suggested mark', () => {
  const doc = fresh();
  doc.stages[0].items.push(require('./helpers/fixtures.js').item('itm_head0001', 'heading', 'כותרת', { config: { text: 'x' } }));
  assert.strictEqual(run({ 'item:itm_head0001.access': d({ responsible: [pos('qa')] }) }, doc).invalid[0].reason, 'forbidden-content');
  const heading = newItem({ responsible: [] }, { def: { type: 'heading', label: 'h', config: { text: 'x' }, stageId: 'stg_aaaaaaaa' } });
  assert.strictEqual(run({ 'item:itm_new00001': added(heading, 'stg_aaaaaaaa') }, doc).invalid[0].reason, 'forbidden-content');
  const sug = (id) => Object.assign(pos(id), { suggested: true });
  assert.strictEqual(run({ 'stage:stg_aaaaaaaa.access': d({ responsible: [sug('qa')] }) }).invalid.length, 1);
  assert.strictEqual(run({ 'item:itm_appr0001.access': d({ responsible: [], approvers: [sug('qa')] }) }).invalid.length, 1);
  assert.strictEqual(run({ 'stage:stg_new00001': added({ id: 'stg_new00001', def: { title: 'x' }, access: E.newElement({ responsible: [sug('qa')] }, DANA, T0), items: [] }) }).invalid.length, 1, 'a stage add with a suggested row');
});

test('a gonogo slot outside the approvers list is invalid for ANY change, and any change of a listed slot needs the vote tier', () => {
  const stranger = run({ 'item:itm_gng00001.value.entries.dev': d({ data: { comment: 'x' } }) });
  assert.strictEqual(stranger.invalid[0].reason, 'role-not-configured');
  const comment = run({ 'item:itm_gng00001.value.entries.qa': d({ data: { comment: 'x' } }) });
  assert.strictEqual(comment.requirements[0].anyOf[0].tier, 'vote');
});

test('a decision on an item added in the same save is judged by the add (approve tier), also when the value path is sent separately', () => {
  const add = newItem({ responsible: [], approvers: [pos('qa')] }, { def: { type: 'approval', label: 'a', config: {}, stageId: 'stg_aaaaaaaa' } });
  const res = run({ 'item:itm_new00001': added(add, 'stg_aaaaaaaa'), 'item:itm_new00001.value': added({ data: { decision: 'approved' }, na: null }) });
  const r = res.requirements.find((x) => x.path === 'item:itm_new00001.value');
  assert.strictEqual(r.anyOf[0].tier, 'approve');
  assert.deepStrictEqual(r.anyOf[0].list, [pos('qa')]);
  const gng = newItem({ responsible: [], approvers: [pos('qa')] }, { def: { type: 'gonogo', label: 'g', config: {}, stageId: 'stg_aaaaaaaa' } });
  const v = run({ 'item:itm_new00002': added(gng, 'stg_aaaaaaaa'), 'item:itm_new00002.value.entries.qa': added({ data: { vote: 'go' } }) });
  assert.strictEqual(v.requirements.find((x) => x.path.indexOf('entries') !== -1).anyOf[0].tier, 'vote');
  assert.strictEqual(run({ 'item:itm_new00002': added(gng, 'stg_aaaaaaaa'), 'item:itm_new00002.value.entries.dba': added({ data: { vote: 'go' } }) }).invalid[0].reason, 'role-not-configured');
});

test('a damaged stored access marks the requirement so no list tier can be satisfied', () => {
  const doc = fresh();
  doc.stages[0].items[0].access = Object.assign(el({}), { responsible: 'qa' });
  const r = only(run({ 'item:itm_task0001.value': d({ data: { done: true } }) }, doc), 'item:itm_task0001.value');
  assert.strictEqual(r.anyOf[0].damaged, true);
});

test('owner: only in config/settings.json, manager: and member: only in version files; template access is held to template mode (positions, no suggested, no restrict, no display-only)', () => {
  const tpl = { schemaVersion: 2, id: 'tpl_a', rev: 1, def: {}, rules: {}, stages: [{ id: 'stg_aaaaaaaa', def: {}, items: [{ id: 'itm_head0001', def: { type: 'heading' } }, { id: 'itm_text0001', def: { type: 'text' } }] }] };
  const t = (dirty) => RQ.requiredObjects(dirty, tpl, { file: 'templates/tpl_a.json', actor: DANA });
  assert.strictEqual(t({ ['owner:' + PRD + ':usr_a']: d({ hidden: false }) }).invalid[0].reason, 'unknown-path');
  assert.strictEqual(t({ 'manager:usr_a': d({ hidden: false }) }).invalid[0].reason, 'unknown-path');
  assert.strictEqual(t({ 'member:usr_a': d({ via: 'manual', hidden: false }) }).invalid[0].reason, 'unknown-path');
  assert.strictEqual(run({ ['owner:' + PRD + ':usr_a']: d({ hidden: false }) }).invalid[0].reason, 'unknown-path', 'in a version file');
  assert.strictEqual(RQ.requiredObjects({ 'manager:usr_a': d({ hidden: false }) }, {}, { file: 'config/settings.json', actor: DANA }).invalid[0].reason, 'unknown-path');
  assert.strictEqual(RQ.requiredObjects({ 'member:usr_a': d({ via: 'manual', hidden: false }) }, {}, { file: 'config/settings.json', actor: DANA }).invalid[0].reason, 'unknown-path');
  assert.strictEqual(RQ.requiredObjects({ ['owner:' + PRD + ':usr_a']: d({ hidden: false }) }, {}, { file: 'config/users.json', actor: DANA }).invalid[0].reason, 'unknown-path');
  assert.strictEqual(t({ 'item:itm_text0001.access': d({ responsible: [Object.assign(pos('qa'), { suggested: true })] }) }).invalid.length, 1);
  assert.strictEqual(t({ 'item:itm_text0001.access': d({ responsible: [usr('usr_a')] }) }).invalid.length, 1);
  assert.strictEqual(t({ 'item:itm_text0001.access': d({ responsible: [], restrict: { responsible: ['qa'] } }) }).invalid.length, 1);
  assert.strictEqual(t({ 'item:itm_head0001.access': d({ responsible: [pos('qa')] }) }).invalid.length, 1, 'a heading in a template');
  const def = (config) => ({ type: 'approval', label: 'a', help: '', requirement: 'warn', allowNA: false, dueOffsetDays: null, dependsOn: [], order: 10, config, hidden: false });
  assert.strictEqual(t({ 'item:itm_text0001.def': d(def({ role: 'qa' })) }).invalid[0].reason, 'forbidden-content', 'old keys in a template def');
  assert.strictEqual(t({ 'item:itm_new00001': added({ id: 'itm_new00001', def: def({ roles: ['qa'] }) }, 'stg_aaaaaaaa') }).invalid[0].reason, 'forbidden-content');
});

test('an access element that carries entries (or any foreign key) is refused in an add, also from a non-manager', () => {
  const withEntries = newItem(undefined, { access: Object.assign(E.newElement({ responsible: [] }, DANA, T0), { entries: { x: 1 } }) });
  assert.strictEqual(run({ 'item:itm_new00001': added(withEntries, 'stg_aaaaaaaa') }).invalid[0].reason, 'forbidden-content');
  const stage = { id: 'stg_new00001', def: { title: 'x' }, access: Object.assign(E.newElement({ responsible: [] }, DANA, T0), { entries: {} }), items: [] };
  assert.strictEqual(run({ 'stage:stg_new00001': added(stage) }).invalid[0].reason, 'forbidden-content');
  assert.strictEqual(run({ 'item:itm_text0001.access': d({ responsible: [], entries: {} }) }).invalid[0].reason, 'forbidden-content', 'and in an edit');
});

test('a stored restrict that is malformed may be dropped by the manager (the repair); a well-formed one stays immutable', () => {
  const broken = fresh();
  broken.stages[0].items[1].access = Object.assign(el({ responsible: [] }), { restrict: 'qa' });
  const reset = run({ 'item:itm_text0001.access': d({ responsible: [] }) }, broken);
  assert.deepStrictEqual(reset.invalid, []);
  assert.deepStrictEqual(only(reset, 'item:itm_text0001.access').anyOf, MANAGER);
  assert.strictEqual(run({ 'item:itm_text0001.access': d({ responsible: [], restrict: { responsible: ['qa'] } }) }, broken).invalid[0].reason, 'forbidden-content', 'it may be dropped, not replaced');
  const fine = withRestrict({ responsible: ['qa'] }, [pos('qa')]);
  assert.strictEqual(run({ 'item:itm_text0001.access': d({ responsible: [pos('qa')] }) }, fine).invalid[0].reason, 'forbidden-content', 'a readable restriction cannot be dropped');
});

test('a damaged add (non-list responsible) is invalid, so no folded value can ride on it', () => {
  const bad = newItem(undefined, { access: Object.assign(E.newElement({}, DANA, T0), { responsible: 'qa' }), value: { data: { text: 'x' }, na: null } });
  assert.strictEqual(run({ 'item:itm_new00001': added(bad, 'stg_aaaaaaaa') }).invalid[0].reason, 'forbidden-content');
});
