// Integration tests (real authorizer in storage, enforcement on) for the Layer B surfaces: system owners in settings, version managers, field lists, restrict, members via field, and the single suggestion rule.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { createStorage } = require('../js/core/storage.js');
const AUTH = require('../js/model/authorize.js');
const ST = require('../js/model/structure.js');
const S = require('../js/core/session.js');
const M = require('../js/core/merge.js');
const AL = require('../js/core/accessLists.js');
const { createFakeFs } = require('./helpers/fakeFs.js');
const { el, makePerms, makeUsers, makeVersion, PRD } = require('./helpers/permFixtures.js');
const { item: fixtureItem, makeV1VersionDoc } = require('./helpers/fixtures.js');

const NOW = '2026-12-01T10:00:00.000Z';
const a = (id) => ({ id, name: id });
const LEAD = a('usr_lead0001'); // holds products.manage (settings)
const MGR = a('usr_mgr00001'); // listed manager of the version, has version.fill
const MEMBER = a('usr_member01'); // plain member with version.fill
const QA = a('usr_qa000001'); // holds position qa, member
const DEV = a('usr_dev00001'); // holds position dev, not a member
const OWNER = a('usr_owner001'); // owner of PRD
const STRUCT = a('usr_struct01'); // member with structure.edit
const CHIEF = a('usr_chief001'); // scope.all
const VF = 'versions/' + PRD + '__4.2.0__ab12.json';
const pos = (id) => ({ kind: 'position', id });
const usr = (id) => ({ kind: 'user', id });

function world(over) {
  const x = over || {};
  const fs = createFakeFs();
  fs.put('config/permissions.json', JSON.stringify(makePerms({
    roles: { lead: ['products.manage'], worker: ['version.fill'], builder: ['version.fill', 'version.structure.edit'], boss: ['scope.all', 'version.fill'] },
    positionRoles: { lead: ['lead'], w: ['worker'], qa: ['worker'], dev: ['worker'], bld: ['builder'], chief: ['boss'] }
  })));
  fs.put('config/users.json', JSON.stringify(makeUsers({
    [LEAD.id]: { positions: ['lead'] }, [MGR.id]: { positions: ['w'] }, [MEMBER.id]: { positions: ['w'] }, [QA.id]: { positions: ['qa'] }, [DEV.id]: { positions: ['dev'] },
    [OWNER.id]: { positions: ['w'] }, [STRUCT.id]: { positions: ['bld'] }, [CHIEF.id]: { positions: ['chief'] }, usr_picked001: { positions: ['qa'] }, usr_plain0001: { positions: ['w'] }
  })));
  fs.put('config/settings.json', JSON.stringify({ schemaVersion: 2, products: el({ list: [] }), positions: el({ list: [] }), roles: el({ list: [] }), archiveAfterDays: 30, refreshSeconds: 30, owners: { [PRD + ':' + OWNER.id]: el({ hidden: false }) } }));
  const v = x.version || makeVersion({ [MGR.id]: 'manual', [MEMBER.id]: 'manual', [QA.id]: 'manual', [STRUCT.id]: 'manual' });
  if (!x.version) v.managers = { [MGR.id]: el({ hidden: false }) };
  fs.put(VF, JSON.stringify(v));
  return { fs, v, store: createStorage(fs, { now: () => NOW, authorizer: AUTH.createAuthorizer() }) };
}
const save = (w, who, edits) => {
  const dirty = {};
  Object.keys(edits).forEach((p) => M.markDirty(dirty, w.v, p, edits[p], ''));
  return w.store.save(VF, { base: w.v, dirty, actor: who, requireNoteOnOverride: false });
};
const disk = (w, p) => JSON.parse(w.fs.files.get(p).text);

test('settings owners: products.manage adds and hides an owner element; anyone else is refused; the content shape is exact', async () => {
  const w = world();
  const settings = disk(w, 'config/settings.json');
  const edit = (who, content) => {
    const dirty = {};
    M.markDirty(dirty, settings, 'owner:' + PRD + ':usr_new00001', content, '');
    return w.store.save('config/settings.json', { base: settings, dirty, actor: who });
  };
  assert.strictEqual((await edit(MEMBER, { hidden: false })).status, 'forbidden');
  assert.strictEqual((await edit(LEAD, { hidden: 'no' })).status, 'forbidden', 'malformed');
  assert.strictEqual((await edit(LEAD, { hidden: false })).status, 'saved');
  assert.strictEqual(disk(w, 'config/settings.json').owners[PRD + ':usr_new00001'].hidden, false);
});

test('a system owner is a manager of every version of the system: edits lists and members, without being listed', async () => {
  const w = world();
  assert.strictEqual((await save(w, OWNER, { 'item:itm_text0001.access': { responsible: [pos('qa')] } })).status, 'saved');
  assert.strictEqual((await save(w, OWNER, { 'member:usr_plain0001': { via: 'manual', hidden: false } })).status, 'saved');
  assert.strictEqual((await save(w, MEMBER, { 'item:itm_task0001.access': { responsible: [pos('qa')] } })).status, 'forbidden', 'a plain member is no manager');
});

test('the manager tier is not a layer A object: a manager cannot edit structure, and a structure editor cannot edit lists', async () => {
  const w = world();
  assert.strictEqual((await save(w, MGR, { 'item:itm_text0001.def': { type: 'text', label: 'שונה', help: '', requirement: 'warn', allowNA: false, dueOffsetDays: null, dependsOn: [], order: 20, config: {}, hidden: false } })).status, 'forbidden');
  assert.strictEqual((await save(w, STRUCT, { 'item:itm_text0001.access': { responsible: [pos('qa')] } })).status, 'forbidden');
});

test('a listed field: only the listed fill it; the manager is not enough, and a save that empties the list cannot unlock the same save', async () => {
  const w = world();
  await save(w, MGR, { 'item:itm_task0001.access': { responsible: [pos('qa')] } });
  w.v = disk(w, VF);
  const done = { data: { done: true }, na: null, dueDate: null, assignee: null };
  assert.strictEqual((await save(w, MEMBER, { 'item:itm_task0001.value': done })).status, 'forbidden', 'a member who is not listed');
  assert.strictEqual((await save(w, MGR, { 'item:itm_task0001.value': done })).status, 'forbidden', 'the manager is not on the list');
  assert.strictEqual((await save(w, MEMBER, { 'item:itm_task0001.access': { responsible: [] }, 'item:itm_task0001.value': done })).status, 'forbidden', 'the stored list decides');
  assert.strictEqual((await save(w, QA, { 'item:itm_task0001.value': done })).status, 'saved', 'holder of the listed position');
});

test('a position holder who is not a member fills a field that lists their position (and a non-member is refused on an open field)', async () => {
  const w = world();
  await save(w, MGR, { 'item:itm_task0001.access': { responsible: [pos('dev')] } });
  w.v = disk(w, VF);
  const done = { data: { done: true }, na: null, dueDate: null, assignee: null };
  assert.strictEqual((await save(w, DEV, { 'item:itm_task0001.value': done })).status, 'saved');
  assert.strictEqual((await save(w, DEV, { 'item:itm_text0001.value': { data: { text: 'x' }, na: null, dueDate: null, assignee: null } })).status, 'forbidden', 'an open field needs membership');
});

test('approval: only the approvers list decides; with the list emptied by a manager nobody can, and the manager is not on the list by being manager', async () => {
  const w = world();
  const approve = { data: { decision: 'approved', comment: '' }, na: null, dueDate: null, assignee: null };
  assert.strictEqual((await save(w, MEMBER, { 'item:itm_appr0001.value': approve })).status, 'forbidden', 'member without the position');
  assert.strictEqual((await save(w, QA, { 'item:itm_appr0001.value': approve })).status, 'saved', 'the migrated approvers row is the position qa');
  const w2 = world();
  await save(w2, MGR, { 'item:itm_appr0001.access': { responsible: [], approvers: [] } });
  w2.v = disk(w2, VF);
  assert.strictEqual((await save(w2, QA, { 'item:itm_appr0001.value': approve })).status, 'forbidden', 'D3: empty approvers = nobody');
  assert.strictEqual((await save(w2, MGR, { 'item:itm_appr0001.value': approve })).status, 'forbidden');
});

test('go/no-go: a named user votes their own u- slot only; a slot outside the list is refused', async () => {
  const w = world();
  await save(w, MGR, { 'item:itm_gng00001.access': { responsible: [], approvers: [pos('qa'), usr(MEMBER.id)] } });
  w.v = disk(w, VF);
  const go = { data: { vote: 'go', comment: '' } };
  assert.strictEqual((await save(w, MEMBER, { ['item:itm_gng00001.value.entries.u-' + MEMBER.id]: go })).status, 'saved', 'own named slot');
  w.v = disk(w, VF);
  assert.strictEqual((await save(w, QA, { ['item:itm_gng00001.value.entries.u-' + MEMBER.id]: { data: { vote: 'no_go', comment: '' } } })).status, 'forbidden', "another user's slot");
  assert.strictEqual((await save(w, QA, { 'item:itm_gng00001.value.entries.dba': go })).status, 'forbidden', 'dba is not listed any more');
  assert.strictEqual((await save(w, QA, { 'item:itm_gng00001.value.entries.qa': go })).status, 'saved');
});

test('restrict is immutable and enforced: a restricted list takes only the restricting positions and their holders; unrestricted lists are free', async () => {
  const v = makeVersion({ [MGR.id]: 'manual', [QA.id]: 'manual' });
  v.managers = { [MGR.id]: el({ hidden: false }) };
  v.stages[0].items[1].access = el({ responsible: [], restrict: { responsible: ['qa'] } });
  const w = world({ version: v });
  assert.strictEqual((await save(w, MGR, { 'item:itm_text0001.access': { responsible: [pos('dev')], restrict: { responsible: ['qa'] } } })).status, 'forbidden', 'a position outside the restriction');
  assert.strictEqual((await save(w, MGR, { 'item:itm_text0001.access': { responsible: [usr(DEV.id)], restrict: { responsible: ['qa'] } } })).status, 'forbidden', 'a user who does not hold qa');
  assert.strictEqual((await save(w, MGR, { 'item:itm_text0001.access': { responsible: [pos('qa'), usr('usr_picked001')], restrict: { responsible: ['qa'] } } })).status, 'saved', 'qa and a holder of qa');
  w.v = disk(w, VF);
  assert.strictEqual((await save(w, MGR, { 'item:itm_text0001.access': { responsible: [pos('qa')] } })).status, 'forbidden', 'dropping the restriction');
  assert.strictEqual((await save(w, MGR, { 'item:itm_text0001.access': { responsible: [pos('qa')], restrict: { responsible: ['qa', 'dev'] } } })).status, 'forbidden', 'widening it');
  assert.strictEqual((await save(w, MGR, { 'item:itm_task0001.access': { responsible: [pos('dev')] } })).status, 'saved', 'a field without a restriction takes anyone');
});

test('a member "via field" is accepted only together with a list row naming them; without it even a manager cannot attach that label', async () => {
  const w = world();
  assert.strictEqual((await save(w, MGR, { 'member:usr_plain0001': { via: 'field', hidden: false } })).status, 'forbidden');
  const r = await save(w, MGR, { 'member:usr_plain0001': { via: 'field', hidden: false }, 'item:itm_text0001.access': { responsible: [usr('usr_plain0001')] } });
  assert.strictEqual(r.status, 'saved');
  assert.strictEqual(disk(w, VF).members.usr_plain0001.via, 'field');
});

test('a structure editor adds a field with its stage list as the "suggested" copy without being a manager; a different list needs the manager', async () => {
  const w = world();
  const stage = disk(w, VF).stages[0];
  w.v = disk(w, VF);
  await save(w, MGR, { 'stage:stg_aaaaaaaa.access': { responsible: [pos('qa'), usr(QA.id)] } });
  w.v = disk(w, VF);
  const suggestion = AL.suggestResponsible(AL.accessOf(w.v.stages[0]));
  const add = (who, access) => {
    const session = S.createSession(w.v, { actor: who, now: () => NOW });
    ST.addField(session, 'stg_aaaaaaaa', 'text', { label: 'חדש', access }, who, NOW);
    return w.store.save(VF, { base: session.base, dirty: session.dirty, actor: who, requireNoteOnOverride: false });
  };
  assert.deepStrictEqual(stage.items.length, 3);
  assert.strictEqual((await add(STRUCT, suggestion)).status, 'saved');
  assert.strictEqual((await add(STRUCT, { responsible: [pos('qa'), usr(QA.id)] })).status, 'forbidden', 'the same rows without the suggested mark are a manager edit');
  assert.strictEqual((await add(STRUCT, { responsible: [usr(DEV.id)] })).status, 'forbidden');
  assert.strictEqual((await add(STRUCT, { responsible: [] })).status, 'saved');
});

test('no automatic changes: saving a stage change or a user position change never touches an existing list', async () => {
  const w = world();
  await save(w, MGR, { 'item:itm_task0001.access': { responsible: [pos('qa')] } });
  w.v = disk(w, VF);
  const before = JSON.stringify(w.v.stages[0].items[0].access);
  const r = await save(w, STRUCT, { 'stage:stg_aaaaaaaa.def': { title: 'פיתוח 2', order: 10, description: '', dependsOn: [], hidden: false } });
  assert.strictEqual(r.status, 'saved');
  assert.strictEqual(JSON.stringify(disk(w, VF).stages[0].items[0].access), before);
});

test('settings written by a newer app version (read-only state) give no owners: an owner there is not trusted', async () => {
  const w = world({ version: makeVersion({}) });
  const settings = disk(w, 'config/settings.json');
  settings.schemaVersion = 3;
  w.fs.put('config/settings.json', JSON.stringify(settings));
  assert.strictEqual((await save(w, OWNER, { 'item:itm_text0001.access': { responsible: [pos('qa')] } })).status, 'forbidden');
});

// ---- members written by a manager: when a "via field" label needs a list row, and which labels a new member may carry --------------------
const memberVia = (w, id) => disk(w, VF).members[id];

test('a manager removes a member who joined via field (hidden:true, via unchanged) without any list row in the save', async () => {
  const w = world();
  assert.strictEqual((await save(w, MGR, { 'member:usr_plain0001': { via: 'field', hidden: false }, 'item:itm_text0001.access': { responsible: [usr('usr_plain0001')] } })).status, 'saved');
  w.v = disk(w, VF);
  assert.strictEqual((await save(w, MGR, { 'member:usr_plain0001': { via: 'field', hidden: true } })).status, 'saved');
  assert.strictEqual(memberVia(w, 'usr_plain0001').hidden, true, 'hidden, never deleted');
  assert.strictEqual(memberVia(w, 'usr_plain0001').via, 'field');
});

test('re-adding a hidden member as "via field" needs a list row naming them in the same save; with the row it works', async () => {
  const w = world();
  await save(w, MGR, { 'member:usr_plain0001': { via: 'field', hidden: false }, 'item:itm_text0001.access': { responsible: [usr('usr_plain0001')] } });
  w.v = disk(w, VF);
  await save(w, MGR, { 'member:usr_plain0001': { via: 'field', hidden: true } });
  w.v = disk(w, VF);
  assert.strictEqual((await save(w, MGR, { 'member:usr_plain0001': { via: 'field', hidden: false } })).status, 'forbidden', 'no list row');
  assert.strictEqual((await save(w, MGR, { 'member:usr_plain0001': { via: 'field', hidden: false }, 'item:itm_task0001.access': { responsible: [usr('usr_plain0001')] } })).status, 'saved');
  assert.strictEqual(memberVia(w, 'usr_plain0001').hidden, false);
});

test('an existing member may be edited without a new list row when the "field" label does not change (e.g. a comment-only re-save keeps it visible)', async () => {
  const w = world();
  await save(w, MGR, { 'member:usr_plain0001': { via: 'field', hidden: false }, 'item:itm_text0001.access': { responsible: [usr('usr_plain0001')] } });
  w.v = disk(w, VF);
  assert.strictEqual((await save(w, MGR, { 'member:usr_plain0001': { via: 'manual', hidden: false } })).status, 'saved', 'the label may only change to a manual one');
});

test('a new member may only carry manual, field or approved: "creator" and "releaseManager" are refused on a new or re-activated element', async () => {
  const w = world();
  for (const via of ['creator', 'releaseManager']) {
    assert.strictEqual((await save(w, MGR, { 'member:usr_plain0001': { via, hidden: false } })).status, 'forbidden', via);
  }
  assert.strictEqual((await save(w, MGR, { 'member:usr_plain0001': { via: 'approved', hidden: false } })).status, 'saved', 'approved is how accessRequest.decide writes it (in its own save)');
});

test('legacy members keep their label: a releaseManager or creator member can be hidden by a manager, but not re-activated with that label', async () => {
  const v = makeVersion({ [MGR.id]: 'manual', usr_plain0001: 'releaseManager', [MEMBER.id]: 'creator' });
  v.managers = { [MGR.id]: el({ hidden: false }) };
  const w = world({ version: v });
  assert.strictEqual((await save(w, MGR, { 'member:usr_plain0001': { via: 'releaseManager', hidden: true } })).status, 'saved');
  assert.strictEqual((await save(w, MGR, { ['member:' + MEMBER.id]: { via: 'creator', hidden: true } })).status, 'saved');
  w.v = disk(w, VF);
  assert.strictEqual((await save(w, MGR, { 'member:usr_plain0001': { via: 'releaseManager', hidden: false } })).status, 'forbidden');
});

// ---- fix round 2: legacy keys, unfolded decisions on new fields, damaged lists, display-only fields, manager/member self-service ------------------------------------
const approve = { data: { decision: 'approved', comment: '' }, na: null, dueDate: null, assignee: null };
const addSession = (w, who) => S.createSession(w.v, { actor: who, now: () => NOW });
const saveSession = (w, who, session) => w.store.save(VF, { base: session.base, dirty: session.dirty, actor: who, requireNoteOnOverride: false });
const withHeading = () => { const v = makeVersion({ [MGR.id]: 'manual', [MEMBER.id]: 'manual', [QA.id]: 'manual', [STRUCT.id]: 'manual' }); v.managers = { [MGR.id]: el({ hidden: false }) }; v.stages[0].items.push(fixtureItem('itm_head0001', 'heading', 'כותרת', { config: { text: 'x' } })); return v; };

test('B1: a structure editor cannot give a new approval or go/no-go field approvers through the old config keys (def.config.role / roles); the add is refused', async () => {
  const w = world();
  for (const [type, config] of [['approval', { role: 'qa' }], ['gonogo', { roles: ['qa'] }]]) {
    const s = addSession(w, STRUCT);
    ST.addField(s, 'stg_aaaaaaaa', type, { label: 'חדש ' + type, config }, STRUCT, NOW);
    assert.strictEqual((await saveSession(w, STRUCT, s)).status, 'forbidden', type);
  }
  const clean = addSession(w, STRUCT);
  const id = ST.addField(clean, 'stg_aaaaaaaa', 'approval', { label: 'נקי' }, STRUCT, NOW);
  assert.strictEqual((await saveSession(w, STRUCT, clean)).status, 'saved', 'without the keys it is a normal structure edit');
  w.v = disk(w, VF);
  assert.strictEqual((await save(w, QA, { ['item:' + id + '.value']: approve })).status, 'forbidden', 'and nobody can approve it: its approvers list is empty');
});

test('B1: retyping a heading to an approval with config.role is refused; retyping it without the key gives an approval nobody can decide', async () => {
  const w = world({ version: withHeading() });
  const def = (config) => ({ type: 'approval', label: 'כותרת', help: '', requirement: 'warn', allowNA: false, dueOffsetDays: null, dependsOn: [], order: 99, config, hidden: false });
  assert.strictEqual((await save(w, STRUCT, { 'item:itm_head0001.def': def({ role: 'qa' }) })).status, 'forbidden');
  assert.strictEqual((await save(w, STRUCT, { 'item:itm_head0001.def': def({ requireCommentOnReject: true }) })).status, 'saved');
  w.v = disk(w, VF);
  assert.strictEqual((await save(w, QA, { 'item:itm_head0001.value': approve })).status, 'forbidden', 'no approvers, no approval (D3)');
});

test('B2: a decision or a vote on a field added in the same save, sent as its own value path, is judged by the add approvers, not by a plain fill', async () => {
  const w = world();
  const field = (type, id) => ({ id, def: { type, label: 'חדש', help: '', requirement: 'warn', allowNA: false, dueOffsetDays: null, dependsOn: [], order: 99, config: {}, hidden: false, stageId: 'stg_aaaaaaaa' } });
  const addRaw = (who, dirty) => w.store.save(VF, { base: w.v, dirty, actor: who, requireNoteOnOverride: false });
  const e = (content, parent) => Object.assign({ baseRev: null, newContent: content, note: '' }, parent ? { parent } : {});
  const approval = await addRaw(STRUCT, { 'item:itm_new00001': e(field('approval', 'itm_new00001'), 'stg_aaaaaaaa'), 'item:itm_new00001.value': e(approve) });
  assert.strictEqual(approval.status, 'forbidden', 'STRUCT holds fill and structure.edit, but is not an approver of the new field');
  const gonogo = await addRaw(STRUCT, { 'item:itm_new00002': e(field('gonogo', 'itm_new00002'), 'stg_aaaaaaaa'), 'item:itm_new00002.value.entries.qa': e({ data: { vote: 'go', comment: '' } }) });
  assert.strictEqual(gonogo.status, 'forbidden');
  const plain = await addRaw(STRUCT, { 'item:itm_new00003': e(field('text', 'itm_new00003'), 'stg_aaaaaaaa'), 'item:itm_new00003.value': e({ data: { text: 'x' }, na: null, dueDate: null, assignee: null }) });
  assert.strictEqual(plain.status, 'saved', 'a plain fill of a new field still works');
});

test('B3: a stored access element with a non-list responsible does not open the field: nobody fills it (scope.all included), the manager repairs it, then it works', async () => {
  const v = makeVersion({ [MGR.id]: 'manual', [MEMBER.id]: 'manual', [QA.id]: 'manual' });
  v.managers = { [MGR.id]: el({ hidden: false }) };
  v.stages[0].items[1].access = Object.assign(el({}), { responsible: 'qa' });
  const w = world({ version: v });
  const text = { data: { text: 'x' }, na: null, dueDate: null, assignee: null };
  assert.strictEqual((await save(w, MEMBER, { 'item:itm_text0001.value': text })).status, 'forbidden', 'damaged lists close the field');
  assert.strictEqual((await save(w, CHIEF, { 'item:itm_text0001.value': text })).status, 'forbidden', 'scope.all skips membership, never lists');
  assert.strictEqual((await save(w, MGR, { 'item:itm_text0001.access': { responsible: [] } })).status, 'saved', 'a manager can write valid lists');
  w.v = disk(w, VF);
  assert.strictEqual((await save(w, MEMBER, { 'item:itm_text0001.value': text })).status, 'saved');
});

test('B3: a damaged approvers list closes the approval; nothing reads it as everyone', async () => {
  const v = makeVersion({ [MGR.id]: 'manual', [QA.id]: 'manual' });
  v.managers = { [MGR.id]: el({ hidden: false }) };
  v.stages[0].items[2].access = Object.assign(el({}), { responsible: [], approvers: 'qa' });
  const w = world({ version: v });
  assert.strictEqual((await save(w, QA, { 'item:itm_appr0001.value': approve })).status, 'forbidden');
});

test('a plain member cannot make themself a manager, and a hidden member cannot unhide themself', async () => {
  const w = world();
  assert.strictEqual((await save(w, MEMBER, { ['manager:' + MEMBER.id]: { hidden: false } })).status, 'forbidden');
  await save(w, MGR, { ['member:' + MEMBER.id]: { via: 'manual', hidden: true } });
  w.v = disk(w, VF);
  assert.strictEqual((await save(w, MEMBER, { ['member:' + MEMBER.id]: { via: 'manual', hidden: false } })).status, 'forbidden');
  assert.strictEqual((await save(w, MGR, { ['member:' + MEMBER.id]: { via: 'manual', hidden: false } })).status, 'saved', 'the manager can');
});

test('a go/no-go with an emptied approvers list: no vote is accepted from anybody, scope.all included; a slot outside the list is refused for any change; a slot comment is a vote-tier change', async () => {
  const v = makeVersion({ [MGR.id]: 'manual', [QA.id]: 'manual' });
  v.managers = { [MGR.id]: el({ hidden: false }) };
  v.stages[1].items[0].access = el({ responsible: [], approvers: [] });
  const w2 = world({ version: v });
  const go = { data: { vote: 'go', comment: '' } };
  for (const who of [QA, CHIEF, MGR]) assert.strictEqual((await save(w2, who, { 'item:itm_gng00001.value.entries.qa': go })).status, 'forbidden', who.id);
  const w3 = world();
  assert.strictEqual((await save(w3, QA, { 'item:itm_gng00001.value.entries.qa': go })).status, 'saved');
  w3.v = disk(w3, VF);
  assert.strictEqual((await save(w3, QA, { 'item:itm_gng00001.value.entries.qa': { data: { vote: 'go', comment: 'שונה' } } })).status, 'saved', 'its own slot comment: the vote tier');
  assert.strictEqual((await save(w3, MEMBER, { 'item:itm_gng00001.value.entries.qa': { data: { vote: 'go', comment: 'זר' } } })).status, 'forbidden', 'a comment on a slot is not a plain fill');
  assert.strictEqual((await save(w3, QA, { 'item:itm_gng00001.value.entries.xx': { data: { comment: 'x' } } })).status, 'forbidden', 'a slot outside the approvers list, any change');
});

test('display-only fields cannot carry lists: item:<id>.access on a heading is refused, and so is an add that brings one', async () => {
  const w = world({ version: withHeading() });
  assert.strictEqual((await save(w, MGR, { 'item:itm_head0001.access': { responsible: [pos('qa')] } })).status, 'forbidden');
  const s = addSession(w, STRUCT);
  const id = ST.addField(s, 'stg_aaaaaaaa', 'heading', { label: 'כותרת חדשה', config: { text: 'x' } }, STRUCT, NOW);
  s.dirty['item:' + id].newContent.access = el({ responsible: [pos('qa')] });
  assert.strictEqual((await saveSession(w, STRUCT, s)).status, 'forbidden');
});

test('5a: a manager hiding the system owner member entry does not stop the owner: the owner is a manager through the system', async () => {
  const v = makeVersion({ [MGR.id]: 'manual', [OWNER.id]: 'manual' });
  v.managers = { [MGR.id]: el({ hidden: false }) };
  const w = world({ version: v });
  assert.strictEqual((await save(w, MGR, { ['member:' + OWNER.id]: { via: 'manual', hidden: true } })).status, 'saved');
  w.v = disk(w, VF);
  assert.strictEqual((await save(w, OWNER, { 'item:itm_text0001.access': { responsible: [pos('qa')] } })).status, 'saved');
});

test('v1 go/no-go file: a holder of the old role votes its slot, a non-holder is refused (the upgrade mapped config.roles to approvers)', async () => {
  const v1 = makeV1VersionDoc();
  v1.members = { [QA.id]: el({ via: 'manual', hidden: false }), [MEMBER.id]: el({ via: 'manual', hidden: false }) };
  const w = world({ version: v1 });
  const go = { data: { vote: 'go', comment: '' } };
  assert.strictEqual((await save(w, MEMBER, { 'item:itm_gng00001.value.entries.qa': go })).status, 'forbidden');
  assert.strictEqual((await save(w, QA, { 'item:itm_gng00001.value.entries.qa': go })).status, 'saved');
});

test('suggested marks are refused on stage rows and on approvers rows; allowed on a field responsible row', async () => {
  const w = world();
  const sug = (id) => Object.assign(pos(id), { suggested: true });
  assert.strictEqual((await save(w, MGR, { 'stage:stg_aaaaaaaa.access': { responsible: [sug('qa')] } })).status, 'forbidden');
  assert.strictEqual((await save(w, MGR, { 'item:itm_appr0001.access': { responsible: [], approvers: [sug('qa')] } })).status, 'forbidden');
  assert.strictEqual((await save(w, MGR, { 'item:itm_text0001.access': { responsible: [sug('qa')] } })).status, 'saved');
});

test('round 3: a structure editor cannot plant a damaged list (an access element with entries) in an add; the add is refused', async () => {
  const w = world();
  const s = addSession(w, STRUCT);
  const id = ST.addField(s, 'stg_aaaaaaaa', 'text', { label: 'מורעל' }, STRUCT, NOW);
  s.dirty['item:' + id].newContent.access = Object.assign(el({ responsible: [] }), { entries: {} });
  assert.strictEqual((await saveSession(w, STRUCT, s)).status, 'forbidden');
});

test('round 3: a stored null access closes the field; the manager can repair it and a malformed stored restrict can be dropped by the repair', async () => {
  const v = makeVersion({ [MGR.id]: 'manual', [MEMBER.id]: 'manual' });
  v.managers = { [MGR.id]: el({ hidden: false }) };
  v.stages[0].items[1].access = null;
  v.stages[0].items[0].access = Object.assign(el({ responsible: [] }), { restrict: 'qa' });
  const w = world({ version: v });
  const text = { data: { text: 'x' }, na: null, dueDate: null, assignee: null };
  assert.strictEqual((await save(w, MEMBER, { 'item:itm_text0001.value': text })).status, 'forbidden', 'null is damage, not "no element"');
  assert.strictEqual((await save(w, MGR, { 'item:itm_text0001.access': { responsible: [] } })).status, 'saved');
  assert.strictEqual((await save(w, MGR, { 'item:itm_task0001.access': { responsible: [] } })).status, 'saved', 'the broken restrict is dropped by the repair');
  w.v = disk(w, VF);
  assert.strictEqual((await save(w, MEMBER, { 'item:itm_text0001.value': text })).status, 'saved');
  assert.strictEqual(disk(w, VF).stages[0].items[0].access.restrict, undefined);
});
