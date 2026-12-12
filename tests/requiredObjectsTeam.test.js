// Tests for the version-team part of js/model/permissionsRequired.js: performers of fields (item:<id>.access), whole adds that carry performers, the team (team:<pos>:<usr>), owners in settings, template performers, legacy keys.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const RQ = require('../js/model/permissionsRequired.js');
const E = require('../js/core/elements.js');
const TEAM = require('../js/core/team.js');
const { item } = require('./helpers/fixtures.js');
const { el, makeVersion, PRD, DANA, T0 } = require('./helpers/permFixtures.js');

const d = (content, baseRev) => ({ baseRev: baseRev === undefined ? 1 : baseRev, newContent: content, note: '' });
const added = (content) => d(content, null);
const VFILE = 'versions/' + PRD + '__4.2.0__ab12.json';
const V = { productId: PRD, versionId: 'ver_test0001', memberIds: [DANA.id], managerIds: [] };
const fresh = () => makeVersion(['dev:' + DANA.id, 'qa:' + DANA.id, 'dba:' + DANA.id]);
const run = (dirty, doc, file, actor) => RQ.requiredObjects(dirty, doc || fresh(), { file: file || VFILE, actor: actor || DANA });
const one = (res, path) => res.requirements.filter((r) => r.path === path);
function only(res, path) {
  const r = one(res, path);
  assert.strictEqual(r.length, 1, 'requirements for ' + path + ': ' + JSON.stringify(res));
  return r[0];
}

test('performers of a field (item:<id>.access): exactly {performers} valid for the field type and kind; a version needs version.structure.edit, never the manager tier', () => {
  const res = run({ 'item:itm_task0001.access': d({ performers: ['qa', 'dba'] }), 'item:itm_text0001.access': d({ performers: 'all' }) });
  assert.deepStrictEqual(res.invalid, []);
  assert.deepStrictEqual(only(res, 'item:itm_task0001.access').anyOf, [{ object: 'version.structure.edit', scope: V }]);
  assert.deepStrictEqual(only(res, 'item:itm_text0001.access').anyOf, [{ object: 'version.structure.edit', scope: V }]);
  const bad = (content, itemId) => run({ ['item:' + (itemId || 'itm_task0001') + '.access']: d(content) }).invalid.length;
  assert.strictEqual(bad({ performers: [] }), 1, 'an empty list');
  assert.strictEqual(bad({ performers: ['qa', 'qa'] }), 1, 'a duplicate');
  assert.strictEqual(bad({ performers: ['Bad Id'] }), 1, 'a malformed position id');
  assert.strictEqual(bad({ performers: 'some' }), 1);
  assert.strictEqual(bad({ performers: ['qa'], responsible: [] }), 1, 'an extra key (the old lists)');
  assert.strictEqual(bad({}), 1);
  assert.strictEqual(bad({ performers: 'all' }, 'itm_gng00001'), 1, '"all" on a go/no-go');
  assert.strictEqual(bad({ performers: 'all' }, 'itm_appr0001'), 0, '"all" on an approval of kind "any"');
  assert.strictEqual(bad({ performers: ['qa'] }, 'itm_nothere1'), 1, 'a field that does not exist');
  const doc = fresh();
  doc.stages[0].items.push(item('itm_head0001', 'heading', 'כותרת'));
  assert.strictEqual(run({ 'item:itm_head0001.access': d({ performers: ['qa'] }) }, doc).invalid.length, 1, 'a display-only field has none');
});

test('performers are validated against the type and kind this save leaves: "all" with an approval made "all" in the same save is invalid, and so is the def alone while the stored performers are "all"', () => {
  const doc = fresh();
  doc.stages[0].items[2].access = el({ performers: 'all' });
  const def = E.contentOf(doc.stages[0].items[2].def);
  const toAll = Object.assign({}, def, { config: Object.assign({}, def.config, { approvalMode: 'all' }) });
  assert.strictEqual(run({ 'item:itm_appr0001.def': d(toAll) }, doc).invalid.length, 1, 'the def alone leaves "all" performers on a counted-per-position approval');
  assert.deepStrictEqual(run({ 'item:itm_appr0001.def': d(toAll), 'item:itm_appr0001.access': d({ performers: ['qa', 'dba'] }) }, doc).invalid, [], 'fixing both in one save is fine');
  assert.strictEqual(run({ 'item:itm_appr0001.access': d({ performers: 'all' }), 'item:itm_appr0001.def': d(toAll) }, fresh()).invalid.length >= 1, true, 'performers "all" written together with the kind "all"');
  const toGonogo = Object.assign({}, E.contentOf(doc.stages[0].items[0].def), { type: 'gonogo', config: { rule: 'all' } });
  const allTask = fresh();
  allTask.stages[0].items[0].access = el({ performers: 'all' });
  assert.strictEqual(run({ 'item:itm_task0001.def': d(toGonogo) }, allTask).invalid.length, 1, 'retyping a field for "all" members into a go/no-go');
  assert.deepStrictEqual(run({ 'item:itm_task0001.def': d(toGonogo) }, fresh()).invalid, [], 'with a position list it is fine');
});

test('a whole add carries valid performers: a stage carries none; a value field carries its own; a display-only field carries none', () => {
  const field = (type, extra) => Object.assign({ def: { type, label: 'x' } }, extra || {});
  const withPerformers = (performers) => ({ access: el({ performers }) });
  const bad = (path, content) => run({ [path]: added(content) }).invalid.length;
  assert.strictEqual(bad('item:itm_new00001', field('text')), 1, 'a value field without performers');
  assert.strictEqual(bad('item:itm_new00001', field('text', withPerformers(['dev']))), 0);
  assert.strictEqual(bad('item:itm_new00001', field('text', withPerformers('all'))), 0);
  assert.strictEqual(bad('item:itm_new00001', field('text', withPerformers([]))), 1);
  assert.strictEqual(bad('item:itm_new00001', field('text', { access: 5 })), 1);
  assert.strictEqual(bad('item:itm_new00001', field('gonogo', withPerformers('all'))), 1, '"all" on a go/no-go');
  assert.strictEqual(bad('item:itm_new00001', field('approval', { def: { type: 'approval', label: 'x', config: { approvalMode: 'all' } }, access: el({ performers: 'all' }) })), 1, '"all" on an approval of kind "all"');
  assert.strictEqual(bad('item:itm_new00001', field('heading')), 0, 'a display-only field with none');
  assert.strictEqual(bad('item:itm_new00001', field('heading', withPerformers(['dev']))), 1, 'a display-only field with performers');
  assert.strictEqual(bad('stage:stg_new00001', { def: { title: 'x' }, items: [], access: el({ performers: ['dev'] }) }), 1, 'a stage has no list of its own');
  assert.strictEqual(bad('stage:stg_new00001', { def: { title: 'x' }, items: [] }), 0);
  assert.strictEqual(bad('item:itm_new00001', Object.assign(field('approval', withPerformers(['qa'])), { def: { type: 'approval', label: 'x', config: { role: 'qa' } } })), 1, 'the old role key does not come back');
});

test('a whole add with a value filled in (the session folds a fill of a pending add into it) also needs the perform tier on the add\'s own performers, and the slot tier for its entries', () => {
  const entries = { qa: E.newElement({ data: { vote: 'go', comment: '' } }, DANA, T0) };
  const value = Object.assign(E.newElement({ data: {}, na: null, dueDate: null }, DANA, T0), { entries });
  const gng = { def: { type: 'gonogo', label: 'x', config: { rule: 'all' } }, access: el({ performers: ['qa', 'dba'] }), value };
  const res = run({ 'item:itm_new00001': added(gng) });
  assert.deepStrictEqual(res.invalid, []);
  assert.deepStrictEqual(res.requirements.filter((r) => r.path === 'item:itm_new00001').map((r) => r.anyOf[0].tier || r.anyOf[0].object), ['version.structure.edit', 'perform', 'slot']);
  const stray = run({ 'item:itm_new00001': added(Object.assign({}, gng, { value: Object.assign({}, value, { entries: { dev: entries.qa } }) })) });
  assert.strictEqual(stray.invalid.length, 1, 'an entry of a position the new field does not list');
  const empty = run({ 'item:itm_new00001': added({ def: { type: 'text', label: 'x' }, access: el({ performers: ['dev'] }), value: E.newElement({ data: {}, na: null, dueDate: null }, DANA, T0) }) });
  assert.deepStrictEqual(empty.requirements.filter((r) => r.path === 'item:itm_new00001').map((r) => r.anyOf[0].object), ['version.structure.edit'], 'an empty value needs nothing more');
});

test('a go/no-go or an "all" approval value cannot carry a not-relevant mark or a "no content" mark (a one-position write must not bypass the other positions); other fields and a plain dueDate are unaffected', () => {
  const doc = fresh();
  const itemOf = (d2, id) => d2.stages.reduce((acc, st) => acc.concat(st.items), []).find((i) => i.id === id);
  const bad = (id, content) => run({ ['item:' + id + '.value']: d(content) }, doc).invalid.map((x) => x.reason);
  const na = { data: {}, na: { reason: 'לא רלוונטי' }, dueDate: null };
  assert.deepStrictEqual(bad('itm_gng00001', na), ['forbidden-content'], 'go/no-go');
  assert.deepStrictEqual(bad('itm_gng00001', { data: {}, na: null, noContent: { reason: 'x' }, dueDate: null }), ['forbidden-content'], 'no content');
  itemOf(doc, 'itm_appr0001').def.config = { approvalMode: 'all' };
  itemOf(doc, 'itm_appr0001').access.performers = ['qa', 'dba'];
  assert.deepStrictEqual(bad('itm_appr0001', na), ['forbidden-content'], 'approval of kind "all"');
  assert.deepStrictEqual(bad('itm_text0001', na), [], 'a plain field keeps its NA');
  itemOf(doc, 'itm_appr0001').def.config = {};
  assert.deepStrictEqual(bad('itm_appr0001', na), [], 'a plain approval keeps its NA');
  itemOf(doc, 'itm_appr0001').def.config = { approvalMode: 'all' };
  assert.deepStrictEqual(bad('itm_gng00001', { data: {}, na: null, dueDate: '2026-12-31' }), [], 'a due date alone is fine');
  const withNa = { def: { type: 'gonogo', label: 'x', config: { rule: 'all' } }, access: el({ performers: ['qa', 'dba'] }), value: Object.assign(E.newElement({ data: {}, na: { reason: 'x' }, dueDate: null }, DANA, T0), {}) };
  assert.strictEqual(run({ 'item:itm_new00001': added(withNa) }).invalid.length, 1, 'a new go/no-go cannot be added already marked not relevant');
});

test('the planning exception covers the due date only: a value write that changes just dueDate also accepts the version manager; any other change (data, na, a new assignee key) needs the performer tier alone', () => {
  const doc = fresh();
  const textItem = doc.stages[0].items.find((i) => i.id === 'itm_text0001');
  const tiersOf = (content) => only(run({ 'item:itm_text0001.value': d(content) }, doc), 'item:itm_text0001.value').anyOf.map((a) => a.tier);
  const stored = E.contentOf(textItem.value);
  assert.deepStrictEqual(tiersOf(Object.assign({}, stored, { dueDate: '2026-12-31' })), ['perform', 'manager'], 'only the due date changed');
  assert.deepStrictEqual(tiersOf(Object.assign({}, stored, { dueDate: '2026-12-31', data: { text: 'x' } })), ['perform'], 'data changed too');
  assert.deepStrictEqual(tiersOf(Object.assign({}, stored, { dueDate: '2026-12-31', na: { reason: 'x' } })), ['perform'], 'na changed too');
  assert.deepStrictEqual(tiersOf(Object.assign({}, stored, { assignee: 'usr_other001' })), ['perform'], 'the manager can no longer set an assignee: the key is not planning data');
  textItem.value = el({ data: {}, na: null, dueDate: null, assignee: 'usr_stale0001' });
  assert.deepStrictEqual(tiersOf({ data: {}, na: null, dueDate: '2026-12-31', assignee: 'usr_stale0001' }), ['perform', 'manager'], 'a stored legacy assignee that stays as it is does not block a due-date change');
});

test('a stage has no access list in any file: stage:<id>.access is invalid', () => {
  assert.strictEqual(run({ 'stage:stg_aaaaaaaa.access': d({ performers: ['dev'] }) }).invalid.length, 1);
  assert.strictEqual(RQ.requiredObjects({ 'stage:stg_aaaaaaaa.access': d({ performers: ['dev'] }) }, { stages: [] }, { file: 'templates/tpl_a.json', actor: DANA }).invalid.length, 1);
});

test('a team element (team:<position>:<user>): exactly {hidden}; the manager tier, plus a holders requirement when the entry becomes visible', () => {
  const res = run({ 'team:dev:usr_yosi0001': added({ hidden: false }) });
  assert.deepStrictEqual(res.invalid, []);
  assert.deepStrictEqual(one(res, 'team:dev:usr_yosi0001').map((r) => r.anyOf), [
    [{ tier: 'manager', scope: V }],
    [{ tier: 'holders', userIds: ['usr_yosi0001'], positions: ['dev'] }]
  ]);
  const removal = run({ ['team:dev:' + DANA.id]: d({ hidden: true }) });
  assert.deepStrictEqual(one(removal, 'team:dev:' + DANA.id).map((r) => r.anyOf), [[{ tier: 'manager', scope: V }]], 'removing needs no holder');
  const back = fresh();
  back.team['dev:usr_yosi0001'] = el({ hidden: true });
  assert.strictEqual(one(run({ 'team:dev:usr_yosi0001': d({ hidden: false }) }, back), 'team:dev:usr_yosi0001').length, 2, 'bringing a removed person back needs the holder check again');
  const same = run({ ['team:dev:' + DANA.id]: d({ hidden: false }) });
  assert.strictEqual(one(same, 'team:dev:' + DANA.id).length, 1, 'an entry that is already visible is not "new"');
  ['bad', { hidden: 'no' }, { hidden: false, via: 'x' }, {}].forEach((c, i) => {
    const r = run({ 'team:dev:usr_yosi0001': added(i === 0 ? 5 : c) });
    assert.strictEqual(r.invalid.length, 1, JSON.stringify(c));
    assert.strictEqual(r.requirements.length, 0);
  });
});

test('a team element must name a position the version uses after this save: a position no field has is refused, a field added in the same save makes it valid', () => {
  const unused = run({ 'team:cab:usr_yosi0001': added({ hidden: false }) });
  assert.deepStrictEqual(unused.invalid, [{ path: 'team:cab:usr_yosi0001', reason: 'not-version-position' }]);
  const withField = run({
    'item:itm_new00001': Object.assign(added({ def: { type: 'text', label: 'x' }, access: el({ performers: ['cab'] }) }), { parent: 'stg_aaaaaaaa' }),
    'team:cab:usr_yosi0001': added({ hidden: false })
  });
  assert.deepStrictEqual(withField.invalid, []);
  const hiddenField = fresh();
  hiddenField.stages[0].items.push(item('itm_cab00001', 'text', 'x', { performers: ['cab'], hidden: true }));
  assert.strictEqual(run({ 'team:cab:usr_yosi0001': added({ hidden: false }) }, hiddenField).invalid.length, 1, 'a hidden field does not make its position used');
  assert.deepStrictEqual(run({ 'team:cab:usr_yosi0001': added({ hidden: true }) }).invalid, [], 'hiding an entry never needs the position');
  assert.strictEqual(run({ 'team:cab:usr_yosi0001': added({ hidden: false }), 'team:dev:bad user': added({ hidden: false }) }).invalid.length, 2, 'an unparsable key is unknown');
});

test('there are no version members any more: member:<user> is not a path of a version file', () => {
  const res = run({ 'member:usr_yosi0001': added({ via: 'manual', hidden: false }) });
  assert.deepStrictEqual(res.requirements, []);
  assert.strictEqual(res.invalid.length, 1);
  assert.strictEqual(res.invalid[0].reason, 'unknown-path');
});

test('an element of the old model is refused: restrict / responsible / approvers keys, suggested marks, per-user slots', () => {
  assert.strictEqual(run({ 'item:itm_text0001.access': d({ responsible: [{ kind: 'position', id: 'qa' }] }) }).invalid[0].reason, 'forbidden-content');
  assert.strictEqual(run({ 'item:itm_text0001.access': d({ performers: ['qa'], restrict: { responsible: ['qa'] } }) }).invalid[0].reason, 'forbidden-content');
  const asEntries = run({ 'item:itm_text0001.access': d({ performers: ['qa'], entries: {} }) });
  assert.strictEqual(asEntries.invalid.length, 1, 'carrying entries');
});

test('a legacy-keyed approval or go/no-go (def.config.role / roles) is refused in an add and in a def edit, unless the stored key stays untouched', () => {
  const access = { access: el({ performers: ['qa'] }) };
  const legacy = Object.assign({ id: 'itm_new00001', def: { type: 'approval', label: 'a', config: { role: 'qa' } } }, access);
  assert.strictEqual(run({ 'item:itm_new00001': added(legacy) }).invalid[0].reason, 'forbidden-content');
  const gng = Object.assign({ id: 'itm_new00002', def: { type: 'gonogo', label: 'g', config: { roles: ['qa'] } } }, { access: el({ performers: ['qa', 'dba'] }) });
  assert.strictEqual(run({ 'item:itm_new00002': added(gng) }).invalid[0].reason, 'forbidden-content');
  const doc = fresh();
  const def = (type, config) => ({ type, label: 'x', help: '', requirement: 'warn', allowNA: false, dueOffsetDays: null, dependsOn: [], order: 20, config, hidden: false });
  assert.strictEqual(run({ 'item:itm_text0001.def': d(def('approval', { role: 'qa' })) }, doc).invalid[0].reason, 'forbidden-content', 'retype to approval with a role');
  assert.deepStrictEqual(run({ 'item:itm_text0001.def': d(def('person', { role: 'qa' })) }, doc).invalid, [], 'a person field restricted to a role is not a decision field');
  const stored = E.contentOf(doc.stages[0].items[2].def);
  assert.deepStrictEqual(run({ 'item:itm_appr0001.def': d(Object.assign({}, stored, { label: 'שונה' })) }, doc).invalid, [], 'a plain def edit');
  assert.strictEqual(run({ 'item:itm_appr0001.def': d(Object.assign({}, stored, { config: Object.assign({}, stored.config, { role: 'dba' }) })) }, doc).invalid[0].reason, 'forbidden-content', 'introducing the key');
});

test('template performers: a performers edit, a field add and a field def edit are held to the template rules, and need template.edit only', () => {
  const tpl = { schemaVersion: 3, id: 'tpl_a', rev: 1, def: {}, rules: {}, stages: [{ id: 'stg_aaaaaaaa', def: {}, items: [item('itm_text0001', 'text', 'x'), item('itm_head0001', 'heading', 'h'), item('itm_gng00001', 'gonogo', 'g')] }] };
  const t = (dirty) => RQ.requiredObjects(dirty, tpl, { file: 'templates/tpl_a.json', actor: DANA });
  const ok = t({ 'item:itm_text0001.access': d({ performers: ['dev', 'qa'] }) });
  assert.deepStrictEqual(ok.requirements.map((r) => r.anyOf), [[{ object: 'template.edit', scope: null }]]);
  assert.deepStrictEqual(ok.invalid, []);
  assert.deepStrictEqual(t({ 'item:itm_text0001.access': d({ performers: 'all' }) }).invalid, []);
  assert.strictEqual(t({ 'item:itm_gng00001.access': d({ performers: 'all' }) }).invalid.length, 1, '"all" on a go/no-go');
  assert.strictEqual(t({ 'item:itm_head0001.access': d({ performers: ['qa'] }) }).invalid.length, 1, 'a heading has none');
  assert.strictEqual(t({ 'item:itm_text0001.access': d({ responsible: [] }) }).invalid.length, 1, 'the old lists');
  assert.strictEqual(t({ 'item:itm_new00001': added({ id: 'itm_new00001', def: { type: 'text', label: 'x' } }) }).invalid.length, 1, 'a field add without performers');
  assert.deepStrictEqual(t({ 'item:itm_new00001': added({ id: 'itm_new00001', def: { type: 'text', label: 'x' }, access: el({ performers: ['dev'] }) }) }).invalid, []);
  assert.strictEqual(t({ 'stage:stg_aaaaaaaa.access': d({ performers: ['dev'] }) }).invalid.length, 1, 'no stage-level list');
  assert.strictEqual(t({ 'team:dev:usr_a1a1a1a1': added({ hidden: false }) }).invalid[0].reason, 'unknown-path', 'a template has no team');
});

test('owners in settings need products.manage and exactly {hidden:boolean}; version-file paths do not belong in other files', () => {
  const ctx = { file: 'config/settings.json', actor: DANA };
  const ok = RQ.requiredObjects({ ['owner:' + PRD + ':usr_a']: d({ hidden: false }, null) }, {}, ctx);
  assert.deepStrictEqual(ok.requirements, [{ path: 'owner:' + PRD + ':usr_a', anyOf: [{ object: 'products.manage', scope: null }] }]);
  assert.deepStrictEqual(ok.invalid, []);
  ['x', { hidden: 'no' }, { hidden: false, via: 'x' }, {}].forEach((c) => assert.strictEqual(RQ.requiredObjects({ ['owner:' + PRD + ':usr_a']: d(c) }, {}, ctx).invalid.length, 1, JSON.stringify(c)));
  ['manager:usr_a', 'team:dev:usr_a1a1a1a1'].forEach((p) => assert.strictEqual(RQ.requiredObjects({ [p]: d({ hidden: false }) }, {}, ctx).invalid[0].reason, 'unknown-path', p + ' in settings'));
  assert.strictEqual(run({ ['owner:' + PRD + ':usr_a']: d({ hidden: false }) }).invalid[0].reason, 'unknown-path', 'in a version file');
  assert.strictEqual(RQ.requiredObjects({ 'team:dev:usr_a1a1a1a1': d({ hidden: false }) }, {}, { file: 'config/users.json', actor: DANA }).invalid[0].reason, 'unknown-path');
});

test('a damaged stored performers element locks the field: the perform tier carries a damaged spec, which nobody satisfies', () => {
  const doc = fresh();
  doc.stages[0].items[0].access = el({ performers: 'garbage' });
  const res = run({ 'item:itm_task0001.value': d({ data: { done: true } }) }, doc);
  assert.deepStrictEqual(only(res, 'item:itm_task0001.value').anyOf[0].spec, { mode: 'none', positions: [], damaged: true });
  const repair = run({ 'item:itm_task0001.access': d({ performers: ['dev'] }) }, doc);
  assert.deepStrictEqual(repair.invalid, [], 'a damaged element can be repaired (version.structure.edit)');
  assert.deepStrictEqual(TEAM.performersSpec(doc.stages[0].items[0]).damaged, true);
});
