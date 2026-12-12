// Integration tests (real authorizer in storage, enforcement on) for the version-team surfaces: system owners in settings, version managers, the team, performers of fields, slots, repair of damaged performers, no bypass.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { createStorage } = require('../js/core/storage.js');
const AUTH = require('../js/model/authorize.js');
const ST = require('../js/model/structure.js');
const S = require('../js/core/session.js');
const M = require('../js/core/merge.js');
const E = require('../js/core/elements.js');
const { createFakeFs } = require('./helpers/fakeFs.js');
const { el, makePerms, makeUsers, makeVersion, PRD } = require('./helpers/permFixtures.js');
const { item: fixtureItem } = require('./helpers/fixtures.js');

const NOW = '2026-12-01T10:00:00.000Z';
const a = (id) => ({ id, name: id });
const LEAD = a('usr_lead0001'); // holds products.manage (settings)
const MGR = a('usr_mgr00001'); // listed manager of the version, holds dev, on the team at dev
const MEMBER = a('usr_member01'); // holds dev, on the team at dev
const QA = a('usr_qa000001'); // holds qa, on the team at qa
const DBA = a('usr_dba00001'); // holds dba; on the team in some tests
const OWNER = a('usr_owner001'); // owner of PRD, not on the team
const STRUCT = a('usr_struct01'); // holds structure.edit (and dev), on the team at dev
const CHIEF = a('usr_chief001'); // scope.all, not on the team
const VF = 'versions/' + PRD + '__4.2.0__ab12.json';
const DEFAULT_TEAM = ['dev:' + MGR.id, 'dev:' + MEMBER.id, 'qa:' + QA.id, 'dev:' + STRUCT.id];
const TASK_VALUE = { data: { done: true }, na: null, dueDate: null };
const DECIDE = { data: { decision: 'approved', comment: '' }, na: null, dueDate: null };

function world(over) {
  const x = over || {};
  const fs = createFakeFs();
  fs.put('config/permissions.json', JSON.stringify(makePerms({
    roles: { lead: ['products.manage'], builder: ['version.structure.edit'], boss: ['scope.all'] },
    positionRoles: { lead: ['lead'], bld: ['builder'], chief: ['boss'] }
  })));
  fs.put('config/users.json', JSON.stringify(makeUsers({
    [LEAD.id]: { positions: ['lead'] }, [MGR.id]: { positions: ['dev'] }, [MEMBER.id]: { positions: ['dev'] }, [QA.id]: { positions: ['qa'] }, [DBA.id]: { positions: ['dba'] },
    [OWNER.id]: { positions: ['dev'] }, [STRUCT.id]: { positions: ['bld', 'dev'] }, [CHIEF.id]: { positions: ['chief'] }, usr_plain0001: { positions: ['dev'] },
    usr_pend00001: { positions: ['dev'], status: 'pending' }
  })));
  fs.put('config/settings.json', JSON.stringify({ schemaVersion: 2, products: el({ list: [] }), positions: el({ list: [] }), roles: el({ list: [] }), archiveAfterDays: 30, refreshSeconds: 30, owners: { [PRD + ':' + OWNER.id]: el({ hidden: false }) } }));
  const v = x.version || makeVersion(x.team || DEFAULT_TEAM);
  if (!x.version) v.managers = { [MGR.id]: el({ hidden: false }) };
  if (x.mutate) x.mutate(v);
  fs.put(VF, JSON.stringify(v));
  return { fs, v, store: createStorage(fs, { now: () => NOW, authorizer: AUTH.createAuthorizer() }) };
}
const disk = (w, p) => JSON.parse(w.fs.files.get(p).text);
/** Saves `edits` (path -> content) as `who` against the version as it is on disk now. */
const save = (w, who, edits, base) => {
  const b = base || disk(w, VF);
  const dirty = {};
  Object.keys(edits).forEach((p) => M.markDirty(dirty, b, p, edits[p], ''));
  return w.store.save(VF, { base: b, dirty, actor: who, requireNoteOnOverride: false });
};
const status = async (p) => (await p).status;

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

test('settings: a system risk rule is saved with products.manage only, and an invalid rule is refused even with it', async () => {
  const w = world();
  const settings = disk(w, 'config/settings.json');
  const list = (riskRule) => ({ list: [{ id: PRD, name: 'גבייה', hidden: false, riskRule }] });
  const edit = (who, content) => {
    const dirty = {};
    M.markDirty(dirty, settings, 'products', content, '');
    return w.store.save('config/settings.json', { base: settings, dirty, actor: who });
  };
  const rule = { blocked: false, soon: true, soonDays: 14 };
  assert.strictEqual((await edit(MEMBER, list(rule))).status, 'forbidden', 'no products.manage');
  assert.strictEqual((await edit(OWNER, list(rule))).status, 'forbidden', 'a system owner is not a products manager');
  assert.strictEqual((await edit(LEAD, list({ blocked: false, soon: true, soonDays: 61 }))).status, 'forbidden', 'days out of range');
  assert.strictEqual((await edit(LEAD, list({ blocked: 'no', soon: true, soonDays: 7 }))).status, 'forbidden', 'a flag that is not boolean');
  assert.strictEqual((await edit(LEAD, list({ blocked: true, soon: true, soonDays: 7, extra: 1 }))).status, 'forbidden', 'an unknown key');
  assert.deepStrictEqual(disk(w, 'config/settings.json').products.list, [], 'nothing was written by the refused saves');
  assert.strictEqual((await edit(LEAD, list(rule))).status, 'saved');
  assert.deepStrictEqual(disk(w, 'config/settings.json').products.list[0].riskRule, rule);
});

test('settings: a corrupt riskRule already on disk does not block later products saves: the model drops it, and the save passes the authorizer', async () => {
  const w = world();
  const raw = disk(w, 'config/settings.json');
  raw.products = el({ list: [{ id: PRD, name: 'גבייה', hidden: false, riskRule: { blocked: true } }, { id: 'prd_other001', name: 'חיוב', hidden: false }] });
  w.fs.put('config/settings.json', JSON.stringify(raw));
  const base = disk(w, 'config/settings.json');
  const SET = require('../js/model/settings.js');
  const dirty = {};
  M.markDirty(dirty, base, 'products', SET.renameProduct(base, 'prd_other001', 'חיוב 2').content, '');
  assert.strictEqual((await w.store.save('config/settings.json', { base, dirty, actor: LEAD })).status, 'saved');
  assert.strictEqual('riskRule' in disk(w, 'config/settings.json').products.list[0], false, 'the corrupt rule is gone');
  assert.strictEqual(disk(w, 'config/settings.json').products.list[1].name, 'חיוב 2');
});

test('a system owner manages the team of every version of the system without being listed; but being owner, manager or scope.all never lets anybody fill a field', async () => {
  const w = world();
  assert.strictEqual(await status(save(w, OWNER, { 'team:dev:usr_plain0001': { hidden: false } })), 'saved');
  assert.strictEqual(await status(save(w, OWNER, { 'item:itm_task0001.value': TASK_VALUE })), 'forbidden', 'the owner is not on the team');
  assert.strictEqual(await status(save(w, CHIEF, { 'item:itm_task0001.value': TASK_VALUE })), 'forbidden', 'scope.all does not perform');
  assert.strictEqual(await status(save(w, CHIEF, { 'team:dev:usr_plain0001': { hidden: true } })), 'saved', 'scope.all manages the team');
  assert.strictEqual(await status(save(w, MEMBER, { 'item:itm_task0001.value': TASK_VALUE })), 'saved', 'a team member of the field position');
});

test('the manager tier is not a layer A object: a manager cannot change performers, and a structure editor cannot change the team', async () => {
  const w = world();
  assert.strictEqual(await status(save(w, MGR, { 'item:itm_text0001.access': { performers: ['qa'] } })), 'forbidden', 'a manager without version.structure.edit');
  assert.strictEqual(await status(save(w, STRUCT, { 'item:itm_text0001.access': { performers: ['qa'] } })), 'saved');
  assert.strictEqual(await status(save(w, STRUCT, { 'team:dev:usr_plain0001': { hidden: false } })), 'forbidden', 'a structure editor who is not a manager');
  assert.strictEqual(await status(save(w, STRUCT, { 'stage:stg_aaaaaaaa.access': { performers: ['qa'] } })), 'forbidden', 'a stage has no list');
});

test('a field is performed only by the team members of its positions; assigning and replacing a person moves every field of the position at once', async () => {
  const w = world();
  assert.strictEqual(await status(save(w, MEMBER, { 'item:itm_task0001.value': TASK_VALUE })), 'saved');
  assert.strictEqual(await status(save(w, QA, { 'item:itm_text0001.value': { data: { text: 'x' }, na: null, dueDate: null } })), 'forbidden', 'qa does not perform a dev field');
  const plain = a('usr_plain0001');
  assert.strictEqual(await status(save(w, plain, { 'item:itm_text0001.value': { data: { text: 'x' }, na: null, dueDate: null } })), 'forbidden', 'not assigned yet');
  assert.strictEqual(await status(save(w, OWNER, { ['team:dev:' + MEMBER.id]: { hidden: true }, 'team:dev:usr_plain0001': { hidden: false } })), 'saved', 'replacing the person');
  assert.strictEqual(await status(save(w, plain, { 'item:itm_text0001.value': { data: { text: 'x' }, na: null, dueDate: null } })), 'saved');
  assert.strictEqual(await status(save(w, MEMBER, { 'item:itm_text0001.value': { data: { text: 'y' }, na: null, dueDate: null } })), 'forbidden', 'the replaced person lost it');
});

test('an unstaffed position locks its fields for everyone: owner, manager and scope.all included', async () => {
  const w = world({ team: ['qa:' + QA.id] });
  for (const who of [OWNER, CHIEF, MGR, QA, MEMBER]) assert.strictEqual(await status(save(w, who, { 'item:itm_task0001.value': TASK_VALUE })), 'forbidden', who.id);
  assert.strictEqual(await status(save(w, OWNER, { ['team:dev:' + MEMBER.id]: { hidden: false } })), 'saved', 'staffing it unlocks');
});

test('approval of kind "any": one assigned person of the approving position decides; others cannot', async () => {
  const w = world();
  assert.strictEqual(await status(save(w, MEMBER, { 'item:itm_appr0001.value': DECIDE })), 'forbidden');
  assert.strictEqual(await status(save(w, QA, { 'item:itm_appr0001.value': DECIDE })), 'saved');
});

test('go/no-go and approval of kind "all": a slot is written only by someone assigned to that very position; a position the field does not list has no slot', async () => {
  const w = world({ team: DEFAULT_TEAM.concat(['dba:' + DBA.id]) });
  const vote = (key) => ({ ['item:itm_gng00001.value.entries.' + key]: { data: { vote: 'go', comment: '' } } });
  assert.strictEqual(await status(save(w, QA, vote('dba'))), 'forbidden', 'qa cannot vote the dba slot');
  assert.strictEqual(await status(save(w, QA, vote('qa'))), 'saved');
  assert.strictEqual(await status(save(w, DBA, vote('dba'))), 'saved');
  const refused = await save(w, QA, vote('dev'));
  assert.strictEqual(refused.status, 'forbidden');
  assert.strictEqual(refused.denied[0].reason, 'role-not-configured');
  const all = world({
    team: DEFAULT_TEAM.concat(['dba:' + DBA.id]),
    mutate: (v) => {
      const it = v.stages[0].items[2];
      it.def = E.applyChange(it.def, Object.assign({}, E.contentOf(it.def), { config: { requireCommentOnReject: true, approvalMode: 'all' } }), a('usr_x'), NOW, '');
      it.access = el({ performers: ['qa', 'dba'] });
    }
  });
  const decide = (key) => ({ ['item:itm_appr0001.value.entries.' + key]: { data: { decision: 'approved', comment: '' } } });
  assert.strictEqual(await status(save(all, DBA, decide('qa'))), 'forbidden');
  assert.strictEqual(await status(save(all, DBA, decide('dba'))), 'saved');
  assert.strictEqual(await status(save(all, QA, decide('qa'))), 'saved');
});

test('team: adding a person needs the manager tier and an active holder of the position; the position must be used by a visible field; a plain member cannot add anybody or become a manager', async () => {
  const w = world();
  assert.strictEqual(await status(save(w, MGR, { 'team:dev:usr_plain0001': { hidden: false } })), 'saved');
  const nonHolder = await save(w, MGR, { ['team:dev:' + QA.id]: { hidden: false } });
  assert.strictEqual(nonHolder.status, 'forbidden', 'QA holds qa, not dev');
  assert.ok(nonHolder.denied.some((x) => x.objects.indexOf('@holders') !== -1));
  assert.strictEqual(await status(save(w, MGR, { 'team:dev:usr_pend00001': { hidden: false } })), 'forbidden', 'a pending user');
  const unused = await save(w, MGR, { 'team:cab:usr_plain0001': { hidden: false } });
  assert.strictEqual(unused.denied[0].reason, 'not-version-position');
  assert.strictEqual(await status(save(w, MEMBER, { 'team:dev:usr_plain0001': { hidden: true } })), 'forbidden', 'a plain team member');
  assert.strictEqual(await status(save(w, MEMBER, { ['manager:' + MEMBER.id]: { hidden: false } })), 'forbidden', 'a plain member cannot make themself a manager');
  assert.strictEqual(await status(save(w, MGR, { ['manager:' + MEMBER.id]: { hidden: false } })), 'saved');
  assert.throws(() => save(w, MGR, { 'member:usr_plain0001': { via: 'manual', hidden: false } }), /Unknown path/, 'no members any more');
});

test('adding yourself to the team and filling a field of that position in one save is refused: the team is read from the stored file', async () => {
  const w = world();
  const r = await save(w, OWNER, { ['team:dev:' + OWNER.id]: { hidden: false }, 'item:itm_task0001.value': TASK_VALUE });
  assert.strictEqual(r.status, 'forbidden');
  assert.ok(r.denied.some((x) => x.reason === 'not-listed'));
});

test('a damaged performers element closes the field for everyone (manager and scope.all included); a structure editor repairs it, then it works', async () => {
  const w = world({ mutate: (v) => { v.stages[0].items[0].access = el({ performers: 'garbage' }); } });
  for (const who of [MEMBER, MGR, CHIEF, OWNER]) assert.strictEqual(await status(save(w, who, { 'item:itm_task0001.value': TASK_VALUE })), 'forbidden', who.id);
  assert.strictEqual(await status(save(w, STRUCT, { 'item:itm_task0001.access': { performers: ['dev'] } })), 'saved');
  assert.strictEqual(await status(save(w, MEMBER, { 'item:itm_task0001.value': TASK_VALUE })), 'saved');
});

test('a structure editor adds a field only with valid performers; an add without them, with "all" on a go/no-go, or a display-only field with some is refused', async () => {
  const w = world({ mutate: (v) => { v.stages[0].items.push(fixtureItem('itm_head0001', 'heading', 'כותרת')); } });
  const add = (type, props) => {
    const base = disk(w, VF);
    const s = S.createSession(base, { actor: STRUCT, now: () => NOW });
    ST.addField(s, 'stg_aaaaaaaa', type, props, STRUCT, NOW);
    return w.store.save(VF, { base: s.base, dirty: s.dirty, actor: STRUCT });
  };
  assert.strictEqual((await add('text', { label: 'חדש', access: { performers: ['dev'] } })).status, 'saved');
  assert.strictEqual((await add('text', { label: 'בלי' })).status, 'forbidden', 'no performers');
  assert.strictEqual((await add('gonogo', { label: 'g', access: { performers: 'all' } })).status, 'forbidden', '"all" on a go/no-go');
  assert.strictEqual((await add('heading', { label: 'h', access: { performers: ['dev'] } })).status, 'saved', 'ST.addField drops the access of a display-only field');
  assert.strictEqual(await status(save(w, STRUCT, { 'item:itm_head0001.access': { performers: ['dev'] } })), 'forbidden', 'a heading has no performers');
});

test('two clients: "all" performers on an approval and switching it to kind "all" cannot both land; the second is refused on the stored performers', async () => {
  const w = world();
  const stale = disk(w, VF);
  assert.strictEqual(await status(save(w, STRUCT, { 'item:itm_appr0001.access': { performers: 'all' } })), 'saved');
  const def = E.contentOf(stale.stages[0].items[2].def);
  const toAll = Object.assign({}, def, { config: Object.assign({}, def.config, { approvalMode: 'all' }) });
  assert.strictEqual(await status(save(w, STRUCT, { 'item:itm_appr0001.def': toAll }, stale)), 'forbidden');
});

test('changing the approval kind and deciding in one save is refused', async () => {
  const w = world();
  const def = E.contentOf(w.v.stages[0].items[2].def);
  const toAll = Object.assign({}, def, { config: Object.assign({}, def.config, { approvalMode: 'all' }) });
  assert.strictEqual(await status(save(w, STRUCT, { 'item:itm_appr0001.def': toAll, 'item:itm_appr0001.value': DECIDE })), 'forbidden');
});

test('settings written by a newer app version (read-only state) give no owners: an owner there is not trusted', async () => {
  const w = world();
  const settings = disk(w, 'config/settings.json');
  settings.schemaVersion = 3;
  w.fs.put('config/settings.json', JSON.stringify(settings));
  assert.strictEqual(await status(save(w, OWNER, { 'team:dev:usr_plain0001': { hidden: false } })), 'forbidden');
  assert.strictEqual(await status(save(w, MGR, { 'team:dev:usr_plain0001': { hidden: false } })), 'saved', 'a listed manager still works');
});

test('a manager may be hidden by a manager; a hidden manager loses the manager tier', async () => {
  const w = world();
  assert.strictEqual(await status(save(w, MGR, { ['manager:' + MEMBER.id]: { hidden: false } })), 'saved');
  assert.strictEqual(await status(save(w, MEMBER, { 'team:dev:usr_plain0001': { hidden: false } })), 'saved', 'now a manager');
  assert.strictEqual(await status(save(w, MGR, { ['manager:' + MEMBER.id]: { hidden: true } })), 'saved');
  assert.strictEqual(await status(save(w, MEMBER, { 'team:dev:usr_plain0001': { hidden: true } })), 'forbidden', 'no longer a manager');
});

test('a damaged team map ([], "x", null) closes every field; the manager repairs it by assigning someone, and that person can then save a value', async () => {
  for (const bad of [[], 'x', null]) {
    const label = JSON.stringify(bad);
    const w = world({ mutate: (v) => { v.team = bad; } });
    assert.strictEqual(await status(save(w, QA, { 'item:itm_appr0001.value': DECIDE })), 'forbidden', 'nobody is on a damaged team: ' + label);
    assert.strictEqual(await status(save(w, MGR, { 'item:itm_text0001.value': { data: { text: 'x' }, na: null, dueDate: null } })), 'forbidden', 'the manager is no bypass: ' + label);
    assert.strictEqual(await status(save(w, MGR, { ['team:qa:' + QA.id]: { hidden: false } })), 'saved', 'the manager repairs the map: ' + label);
    assert.deepStrictEqual(Object.keys(disk(w, VF).team), ['qa:' + QA.id], label);
    assert.strictEqual(await status(save(w, QA, { 'item:itm_appr0001.value': DECIDE })), 'saved', 'the assigned person fills: ' + label);
  }
});
