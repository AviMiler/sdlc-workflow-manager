// Regression tests for three authorizer bypasses found in verification: votes smuggled inside a whole value, prefilled or replaced whole items/stages, and restores with tampered content. All go straight to the store with enforcement on.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { createStorage } = require('../js/core/storage.js');
const AUTH = require('../js/model/authorize.js');
const ARC = require('../js/model/archive.js');
const ST = require('../js/model/structure.js');
const S = require('../js/core/session.js');
const E = require('../js/core/elements.js');
const { createFakeFs } = require('./helpers/fakeFs.js');
const { el, makePerms, makeUsers, makeVersion, PRD, PRD2 } = require('./helpers/permFixtures.js');

const NOW = '2026-12-01T10:00:00.000Z';
const a = (id) => ({ id, name: id });
const FILLER = a('usr_filler01');
const BUILDER = a('usr_build001');
const BOTH = a('usr_both0001');
const BOTHQA = a('usr_bothqa01');
const ARCH = a('usr_arch0001');
const ARCHST = a('usr_archst01');
const MAKER = a('usr_maker001');
const BOSS = a('usr_boss0001');
const D = require('../js/model/defaults.js');
const OUT = a('usr_out00001');
const DBA = a('usr_dba00001');
const VF = 'versions/' + PRD + '__4.2.0__ab12.json';
const AF = 'archive/2026/' + VF.split('/')[1];
const EMPTY = { data: {}, na: null, dueDate: null, assignee: null };

function world() {
  const fs = createFakeFs();
  fs.put('config/permissions.json', JSON.stringify(makePerms({
    roles: { both: ['version.view', 'version.structure.edit'], build: ['version.view', 'version.structure.edit'], arch: ['version.view', 'version.archive'], archst: ['version.view', 'version.archive', 'version.status.set'], maker: ['version.view', 'version.create'], boss: ['permissions.manage'] },
    positionRoles: { archst: ['archst'], maker: ['maker'], boss: ['boss'], both: ['both'], arch: ['arch'], bld: ['build'] },
    memberships: [PRD + ':' + BOTH.id, PRD + ':' + BOTHQA.id, PRD + ':' + FILLER.id, PRD + ':' + BUILDER.id, PRD + ':' + ARCH.id, PRD + ':' + ARCHST.id, PRD2 + ':' + MAKER.id]
  })));
  fs.put('config/users.json', JSON.stringify(makeUsers({ [BOTH.id]: { positions: ['both'] }, [BOTHQA.id]: { positions: ['both', 'qa'] }, [FILLER.id]: { positions: ['dev'] }, [BUILDER.id]: { positions: ['bld'] }, [ARCH.id]: { positions: ['arch'] }, [ARCHST.id]: { positions: ['archst'] }, [MAKER.id]: { positions: ['maker'] }, [BOSS.id]: { positions: ['boss'] }, [OUT.id]: { positions: [] }, [DBA.id]: { positions: ['dba'] } })));
  // the team: everybody at dev except BOTHQA, who is at qa; dba and the go/no-go's other position are unstaffed
  const v = makeVersion(['dev:' + BOTH.id, 'qa:' + BOTHQA.id, 'dev:' + FILLER.id, 'dev:' + BUILDER.id, 'dev:' + ARCH.id, 'dev:' + ARCHST.id]);
  v.managers = { [BOTHQA.id]: el({ hidden: false }) };
  fs.put(VF, JSON.stringify(v));
  return { fs, v, store: createStorage(fs, { now: () => NOW, authorizer: AUTH.createAuthorizer() }) };
}
const onDisk = (fs, p) => JSON.parse(fs.files.get(p).text);
const approvalItem = (fs) => onDisk(fs, VF).stages[0].items.find((i) => i.id === 'itm_appr0001');

// ---- 1: values smuggled inside a whole item value ------------------------------------------------------------------------------
test('a go/no-go vote cannot be smuggled through the whole value element: entries inside an item value save are refused', async () => {
  const { fs, store, v } = world();
  const gv = v.stages[1].items[0].value;
  const smuggled = Object.assign({}, EMPTY, { entries: { qa: el({ data: { vote: 'go' } }), dba: el({ data: { vote: 'go' } }) } });
  const r = await store.save(VF, { actor: FILLER, dirty: { 'item:itm_gng00001.value': { baseRev: gv.rev, newContent: smuggled } } });
  assert.strictEqual(r.status, 'forbidden');
  assert.deepStrictEqual(onDisk(fs, VF).stages[1].items[0].value.entries, undefined, 'no vote landed');
});

test('forging authorship: metadata keys (rev, by, at, note, history) inside any element content are refused', async () => {
  const { fs, store, v } = world();
  for (const key of ['rev', 'by', 'at', 'note', 'history']) {
    const forged = Object.assign({ data: { text: 'x' }, na: null, dueDate: null, assignee: null }, { [key]: key === 'by' ? { id: 'usr_x', name: 'x' } : 7 });
    const r = await store.save(VF, { actor: FILLER, dirty: { 'item:itm_text0001.value': { baseRev: v.stages[0].items[1].value.rev, newContent: forged } } });
    assert.strictEqual(r.status, 'forbidden', key);
  }
  assert.strictEqual(onDisk(fs, VF).stages[0].items[1].value.rev, 1);
});

test('the legitimate paths still work: a plain value save, and a vote through its own entry path by the position holder', async () => {
  const { store, v } = world();
  const text = await store.save(VF, { actor: FILLER, dirty: { 'item:itm_text0001.value': { baseRev: v.stages[0].items[1].value.rev, newContent: { data: { text: 'ok' }, na: null, dueDate: null, assignee: null }, note: 'x' } } });
  assert.strictEqual(text.status, 'saved');
  const wrong = await store.save(VF, { actor: FILLER, dirty: { 'item:itm_gng00001.value.entries.qa': { baseRev: null, newContent: { data: { vote: 'go' } } } } });
  assert.strictEqual(wrong.status, 'forbidden', 'FILLER is not assigned to qa');
});

// ---- 2: whole item / stage paths -----------------------------------------------------------------------------------------------
test('a structure-only user cannot add an item with a pre-filled approval, nor a stage that already carries items', async () => {
  const { fs, store } = world();
  const item = { id: 'itm_zzzz0001', origin: { templateItemId: null }, def: el({ type: 'approval', label: 'x', help: '', requirement: 'block', allowNA: false, dueOffsetDays: null, dependsOn: [], order: 99, config: { role: 'qa' }, hidden: false }), value: el({ data: { decision: 'approved' }, na: null, dueDate: null, assignee: null }) };
  const r = await store.save(VF, { actor: BUILDER, dirty: { 'item:itm_zzzz0001': { baseRev: null, newContent: item, parent: 'stg_aaaaaaaa' } } });
  assert.strictEqual(r.status, 'forbidden');
  assert.strictEqual(onDisk(fs, VF).stages[0].items.some((i) => i.id === 'itm_zzzz0001'), false);
  const withEntries = Object.assign({}, item, { value: el(EMPTY) });
  withEntries.value.entries = { qa: el({ data: { vote: 'go' } }) };
  assert.strictEqual((await store.save(VF, { actor: BUILDER, dirty: { 'item:itm_zzzz0002': { baseRev: null, newContent: Object.assign({}, withEntries, { id: 'itm_zzzz0002' }), parent: 'stg_aaaaaaaa' } } })).status, 'forbidden');
  const stage = { id: 'stg_zzzz0001', origin: {}, def: el({ title: 's', order: 99, description: '', dependsOn: [], hidden: false }), items: [item] };
  assert.strictEqual((await store.save(VF, { actor: BUILDER, dirty: { 'stage:stg_zzzz0001': { baseRev: null, newContent: stage } } })).status, 'forbidden');
});

test('an existing item cannot be replaced through its whole path (baseRev omitted or numeric): the real decision stays', async () => {
  const { fs, store, v } = world();
  const forged = E.deepClone(v.stages[0].items[2]);
  forged.value = el({ data: { decision: 'approved' }, na: null, dueDate: null, assignee: null });
  for (const baseRev of [undefined, 1]) {
    const r = await store.save(VF, { actor: BUILDER, dirty: { 'item:itm_appr0001': { baseRev, newContent: forged } } });
    assert.strictEqual(r.status, 'forbidden', String(baseRev));
  }
  assert.deepStrictEqual(approvalItem(fs).value.data, {}, 'nothing was overwritten');
  const stageForged = E.deepClone(v.stages[0]);
  assert.strictEqual((await store.save(VF, { actor: BUILDER, dirty: { 'stage:stg_aaaaaaaa': { baseRev: undefined, newContent: stageForged } } })).status, 'forbidden');
});

test('adding a field and filling it in the same session (the value folds into the pending add) saves for a structure editor assigned to a position of the field; assigned to none, it is refused', async () => {
  const { fs, store, v } = world();
  const build = (who, performers, label) => {
    const session = S.createSession(v, { actor: who, now: () => NOW });
    const id = ST.addField(session, 'stg_aaaaaaaa', 'text', { label, requirement: 'warn', access: { performers } }, who, NOW);
    session.set('item:' + id + '.value', { data: { text: 'ערך' }, na: null, dueDate: null, assignee: null });
    assert.ok(session.dirty['item:' + id].newContent.value.data.text, 'the fill was folded into the whole add');
    return { session, id };
  };
  const ok = build(BOTH, ['dev'], 'חדש');
  const r = await store.save(VF, { base: ok.session.base, dirty: ok.session.dirty, actor: BOTH, requireNoteOnOverride: false });
  assert.strictEqual(r.status, 'saved', JSON.stringify(r.denied));
  assert.strictEqual(onDisk(fs, VF).stages[0].items.find((i) => i.id === ok.id).value.data.text, 'ערך');
  const other = build(BUILDER, ['qa'], 'עוד');
  const denied = await store.save(VF, { base: other.session.base, dirty: other.session.dirty, actor: BUILDER, requireNoteOnOverride: false });
  assert.strictEqual(denied.status, 'forbidden', 'structure.edit alone may not fill a qa field');
  assert.ok(denied.denied.some((d) => d.objects.indexOf('@perform') !== -1 && d.reason === 'not-listed'));
  const nobody = build(BOTH, ['cab'], 'ללא');
  assert.strictEqual((await store.save(VF, { base: nobody.session.base, dirty: nobody.session.dirty, actor: BOTH, requireNoteOnOverride: false })).status, 'forbidden', 'a position nobody holds: locked');
});

test('a folded approval decision is judged by the performers of the add: assigned to the position it saves, not assigned or unstaffed it is refused', async () => {
  const { store, v } = world();
  const build = (who, performers) => {
    const session = S.createSession(v, { actor: who, now: () => NOW });
    const id = ST.addField(session, 'stg_aaaaaaaa', 'approval', { label: 'אישור חדש', requirement: 'warn', access: { performers } }, who, NOW);
    session.set('item:' + id + '.value', { data: { decision: 'approved', comment: '' }, na: null, dueDate: null, assignee: null });
    return session;
  };
  const s1 = build(BOTH, ['qa']);
  const refused = await store.save(VF, { base: s1.base, dirty: s1.dirty, actor: BOTH, requireNoteOnOverride: false });
  assert.strictEqual(refused.status, 'forbidden');
  assert.deepStrictEqual(refused.denied.map((d) => d.objects), [['@perform']], 'BOTH is not assigned to qa');
  const s0 = build(BOTH, ['cab']);
  const nobody = await store.save(VF, { base: s0.base, dirty: s0.dirty, actor: BOTH, requireNoteOnOverride: false });
  assert.strictEqual(nobody.status, 'forbidden', 'nobody is assigned to cab');
  assert.ok(nobody.denied.every((d) => d.reason === 'not-listed'));
  const s2 = build(BOTHQA, ['qa']);
  const ok = await store.save(VF, { base: s2.base, dirty: s2.dirty, actor: BOTHQA, requireNoteOnOverride: false });
  assert.strictEqual(ok.status, 'saved', JSON.stringify(ok.denied));
});

test('replacing an existing item by an EMPTY copy through its whole path is refused as well: the recorded decision survives', async () => {
  const { fs, store, v } = world();
  const d = onDisk(fs, VF);
  d.stages[0].items[2].value = el({ data: { decision: 'approved', comment: '' }, na: null, dueDate: null, assignee: null });
  fs.put(VF, JSON.stringify(d));
  const wipe = E.deepClone(d.stages[0].items[2]);
  wipe.value = el(EMPTY);
  const r = await store.save(VF, { actor: BUILDER, dirty: { 'item:itm_appr0001': { baseRev: undefined, newContent: wipe } } });
  assert.strictEqual(r.status, 'forbidden');
  assert.strictEqual(approvalItem(fs).value.data.decision, 'approved');
  void v;
});

test('what the builder really sends still saves: add a field, duplicate a field, duplicate a stage (empty values)', async () => {
  const { fs, store, v } = world();
  const session = S.createSession(v, { actor: BUILDER, now: () => NOW });
  ST.addField(session, 'stg_aaaaaaaa', 'approval', { label: 'חדש', requirement: 'warn', access: { performers: ['qa'] } }, BUILDER, NOW);
  ST.duplicateField(session, 'itm_text0001', BUILDER, NOW);
  ST.duplicateStage(session, 'stg_bbbbbbbb', BUILDER, NOW);
  ST.addStage(session, { title: 'שלב חדש' }, BUILDER, NOW);
  const r = await store.save(VF, { base: session.base, dirty: session.dirty, actor: BUILDER, requireNoteOnOverride: false });
  assert.strictEqual(r.status, 'saved', JSON.stringify(r.denied));
  assert.ok(onDisk(fs, VF).stages.length >= 4);
});

// ---- 3: restore ------------------------------------------------------------------------------------------------------------------
function archived() {
  const { fs, store, v } = world();
  const arc = E.deepClone(v);
  arc.meta.status = el({ value: 'released' });
  fs.put(AF, JSON.stringify(arc));
  fs.files.delete(VF);
  return { fs, store, arc };
}

test('a restore with tampered content (other system, an extra team member) is refused', async () => {
  const { fs, store, arc } = archived();
  const tampered = E.deepClone(arc);
  tampered.meta.status = el({ value: 'development' });
  tampered.meta.productId = el({ value: PRD2 });
  tampered.team['dev:' + OUT.id] = el({ hidden: false });
  const w = await store.writeVerified(VF, tampered, { actor: ARCH });
  assert.strictEqual(w.ok, false);
  assert.strictEqual(w.status, 'forbidden');
  assert.strictEqual(fs.files.has(VF), false);
  const stagesTampered = E.deepClone(arc);
  stagesTampered.stages = [];
  assert.strictEqual((await store.writeVerified(VF, stagesTampered, { actor: ARCH })).status, 'forbidden');
});

test('a restore may not overwrite a live version file that already exists', async () => {
  const { fs, store, arc } = archived();
  const live = E.deepClone(arc);
  live.meta.name = el({ value: 'live edits' });
  fs.put(VF, JSON.stringify(live));
  const hacked = E.deepClone(arc);
  hacked.meta.status = el({ value: 'development' });
  const w = await store.writeVerified(VF, hacked, { actor: ARCH });
  assert.strictEqual(w.status, 'forbidden', 'even a document identical to the archived copy (but for the status) may not replace the live file');
  assert.strictEqual(onDisk(fs, VF).meta.name.value, 'live edits');
});

test('a genuine restore still works, with and without a new status (only meta.status differs from the archived copy)', async () => {
  const withStatus = archived();
  const r1 = await ARC.restoreVersion(withStatus.store, AF, { now: NOW, days: 30, actor: ARCHST, status: 'development' });
  assert.strictEqual(r1.status, 'restored');
  assert.strictEqual(onDisk(withStatus.fs, VF).meta.status.value, 'development');
  const plain = archived();
  const old = onDisk(plain.fs, AF);
  old.meta.status = E.newElement({ value: 'released' }, a('usr_x'), '2026-01-01T00:00:00.000Z');
  plain.fs.put(AF, JSON.stringify(old));
  assert.strictEqual((await ARC.restoreVersion(plain.store, AF, { now: NOW, days: 30, actor: ARCHST, status: 'testing' })).status, 'restored');
});

// ---- security review round ------------------------------------------------------------------------------------------------------
test('1. an archived version of another system cannot be deleted through a forged live twin', async () => {
  const { fs, store, arc } = archived();
  const twin = E.deepClone(arc);
  twin.meta.productId = el({ value: PRD2 });
  twin.meta.status = el({ value: 'development' });
  twin.origin.createdBy = MAKER;
  twin.team = {};
  const made = await store.createDocument(VF, twin, { actor: MAKER });
  assert.strictEqual(made.status, 'forbidden', 'a live file may not take the name of an archived one');
  fs.put(VF, JSON.stringify(twin));
  await assert.rejects(() => store.remove(AF, { actor: MAKER }), (e) => e.name === 'ForbiddenError');
  assert.strictEqual(fs.files.has(AF), true, 'the archived copy survives');
});

test('2. creating a template needs template.create, even one identical to a built-in default (no default-template exemption)', async () => {
  const { store } = world();
  const genuine = D.buildDefaultTemplates(NOW)[0];
  const forged = E.deepClone(genuine.doc);
  forged.stages[0].items[0].def.label = 'forged';
  assert.strictEqual((await store.createDocument(genuine.path, forged, { actor: OUT })).status, 'forbidden');
  assert.strictEqual((await store.createDocument('templates/other.json', genuine.doc, { actor: OUT })).status, 'forbidden');
  assert.strictEqual((await store.createDocument(genuine.path, genuine.doc, { actor: OUT })).status, 'forbidden', 'an exact default at its own path is no longer exempt');
});

test('3. a restore cannot set an arbitrary status: it needs version.status.set, or version.release for released', async () => {
  const { fs, store, arc } = archived();
  arc.meta.status = el({ value: 'cancelled' });
  fs.put(AF, JSON.stringify(arc));
  const opts = (who, status) => ({ now: NOW, days: 30, actor: who, status });
  assert.strictEqual((await ARC.restoreVersion(store, AF, opts(ARCH, 'released'))).status, 'error', 'archive-only user, released');
  assert.strictEqual((await ARC.restoreVersion(store, AF, opts(ARCH, 'development'))).status, 'error', 'archive-only user, any status');
  assert.strictEqual(fs.files.has(VF), false);
  assert.strictEqual((await ARC.restoreVersion(store, AF, opts(ARCHST, 'released'))).status, 'error', 'status.set does not allow released');
  assert.strictEqual((await ARC.restoreVersion(store, AF, opts(ARCHST, 'development'))).status, 'restored');
});

test('4. a def change to approval together with a decision cannot skip the position check', async () => {
  const { fs, store, v } = world();
  const textItem = v.stages[0].items[1];
  const def = Object.assign(E.contentOf(textItem.def), { type: 'approval', config: { requireCommentOnReject: false } });
  const dirty = {
    ['item:' + textItem.id + '.def']: { baseRev: textItem.def.rev, newContent: def, note: 'x' },
    ['item:' + textItem.id + '.value']: { baseRev: textItem.value.rev, newContent: { data: { decision: 'approved', comment: '' }, na: null, dueDate: null, assignee: null }, note: 'x' }
  };
  const r = await store.save(VF, { actor: BOTH, dirty, requireNoteOnOverride: false });
  assert.strictEqual(r.status, 'forbidden');
  assert.ok(r.denied.some((d) => d.reason === 'forbidden-content'), 'retype + decision in one save is refused outright');
  assert.strictEqual(onDisk(fs, VF).stages[0].items[1].def.type, 'text');
});

test('5. config files cannot be (re)created while permissions are enforced, except by a permissions.manage holder', async () => {
  const { fs, store } = world();
  fs.files.delete('config/settings.json');
  assert.strictEqual((await store.createDocument('config/settings.json', { schemaVersion: 2 }, { actor: OUT })).status, 'forbidden');
  assert.strictEqual((await store.createDocument('config/settings.json', { schemaVersion: 2 })).status, 'forbidden');
  assert.strictEqual((await store.createDocument('config/settings.json', { schemaVersion: 2 }, { actor: BOSS })).status, 'created');
});

test('6. retyping a decision field and deciding in the same save is refused in both directions (gonogo -> approval, approval -> gonogo)', async () => {
  const { fs, store, v } = world();
  const gng = v.stages[1].items[0];
  const appr = v.stages[0].items[2];
  const retype = (item, type, config) => ({ baseRev: item.def.rev, newContent: Object.assign(E.contentOf(item.def), { type, config }), note: 'x' });
  const asApproval = await store.save(VF, { actor: BOTH, requireNoteOnOverride: false, dirty: {
    ['item:' + gng.id + '.def']: retype(gng, 'approval', { requireCommentOnReject: false }),
    ['item:' + gng.id + '.value']: { baseRev: gng.value.rev, newContent: { data: { decision: 'approved', comment: '' }, na: null, dueDate: null, assignee: null }, note: 'x' }
  } });
  assert.strictEqual(asApproval.status, 'forbidden', 'gonogo -> approval');
  const asGonogo = await store.save(VF, { actor: BOTH, requireNoteOnOverride: false, dirty: {
    ['item:' + appr.id + '.def']: retype(appr, 'gonogo', { rule: 'all' }),
    ['item:' + appr.id + '.value.entries.dba']: { baseRev: null, newContent: { data: { vote: 'go', comment: '' } }, note: 'x' }
  } });
  assert.strictEqual(asGonogo.status, 'forbidden', 'approval -> gonogo');
  const disk = onDisk(fs, VF);
  assert.strictEqual(disk.stages[1].items[0].def.type, 'gonogo');
  assert.strictEqual(disk.stages[0].items[2].def.type, 'approval');
});

// ---- the version team ------------------------------------------------------------------------------------------------------------
const mkdirty = (base, edits) => { const d = {}; Object.keys(edits).forEach((p) => { d[p] = Object.assign({ baseRev: null, note: '' }, edits[p]); }); void base; return d; };

test('7. the team cannot be changed by a plain team member or a structure editor; a manager adds only active holders of a position the version uses', async () => {
  const { fs, store } = world();
  const dirty = (path, hidden) => ({ [path]: { baseRev: null, newContent: { hidden }, note: '' } });
  assert.strictEqual((await store.save(VF, { actor: FILLER, dirty: dirty('team:dev:' + OUT.id, false) })).status, 'forbidden', 'a plain team member');
  assert.strictEqual((await store.save(VF, { actor: BOTH, dirty: dirty('team:dev:' + OUT.id, false) })).status, 'forbidden', 'a structure editor who is not a manager');
  assert.strictEqual((await store.save(VF, { actor: BOTHQA, dirty: dirty('team:dev:' + OUT.id, false) })).status, 'forbidden', 'a manager, but OUT holds no position');
  assert.strictEqual((await store.save(VF, { actor: BOTHQA, dirty: dirty('team:cab:' + FILLER.id, false) })).reason, 'forbidden', 'cab is used by no field');
  assert.strictEqual(onDisk(fs, VF).team['dev:' + OUT.id], undefined);
  assert.strictEqual((await store.save(VF, { actor: BOTHQA, requireNoteOnOverride: false, dirty: { ['team:dev:' + FILLER.id]: { baseRev: 1, newContent: { hidden: true }, note: 'הוחלף' } } })).status, 'saved', 'removing a person');
});

test('8. a slot is written only by someone assigned to that position; an entry for a position the field does not list is refused for everyone', async () => {
  const { store, fs } = world();
  const vote = (key) => ({ ['item:itm_gng00001.value.entries.' + key]: { baseRev: null, newContent: { data: { vote: 'go', comment: '' } }, note: '' } });
  assert.strictEqual((await store.save(VF, { actor: FILLER, dirty: vote('qa') })).status, 'forbidden', 'not assigned to qa');
  assert.strictEqual((await store.save(VF, { actor: BOTHQA, dirty: vote('dba') })).status, 'forbidden', 'assigned to qa, not dba');
  const stranger = await store.save(VF, { actor: BOTHQA, dirty: vote('dev') });
  assert.strictEqual(stranger.denied[0].reason, 'role-not-configured');
  assert.strictEqual(await onDisk(fs, VF).stages[1].items[0].value.entries, undefined);
  assert.strictEqual((await store.save(VF, { actor: BOTHQA, dirty: vote('qa') })).status, 'saved');
});

test('9. a new version carries no members list and no stage access, a team only of holders, and exactly the template performers', async () => {
  const { store, fs } = world();
  const tpl = D.buildDefaultTemplates(NOW)[0].doc;
  fs.put('templates/' + tpl.id + '.json', JSON.stringify(tpl));
  const V = require('../js/model/versions.js');
  const make = (picks) => V.createVersionFromTemplate(tpl, { name: 'x', versionNumber: '1.0', productId: PRD2 }, MAKER, NOW, { picks });
  const ok = make({});
  assert.strictEqual((await store.createDocument('versions/ok.json', ok, { actor: MAKER })).status, 'forbidden', 'MAKER owns nothing in PRD2 here (no owners element)');
  fs.put('config/settings.json', JSON.stringify({ schemaVersion: 2, products: el({ list: [] }), positions: el({ list: [] }), roles: el({ list: [] }), archiveAfterDays: 30, refreshSeconds: 30, owners: { [PRD2 + ':' + MAKER.id]: el({ hidden: false }) } }));
  assert.strictEqual((await store.createDocument('versions/ok.json', ok, { actor: MAKER })).status, 'created');
  const bad = (mutate, file) => { const d = make({}); mutate(d); return store.createDocument('versions/' + file + '.json', d, { actor: MAKER }); };
  assert.strictEqual((await bad((d) => { d.members = { [MAKER.id]: el({ via: 'creator', hidden: false }) }; }, 'm')).status, 'forbidden', 'members');
  assert.strictEqual((await bad((d) => { d.stages[0].access = el({ performers: ['dev'] }); }, 's')).status, 'forbidden', 'stage access');
  assert.strictEqual((await bad((d) => { d.stages[0].items[0].access = el({ performers: ['cab'] }); }, 'p')).status, 'forbidden', 'performers that are not the template\'s');
  assert.strictEqual((await bad((d) => { d.team['dev:' + OUT.id] = el({ hidden: false }); }, 't')).status, 'forbidden', 'a team member who does not hold the position');
  assert.strictEqual((await bad((d) => { d.stages.reduce((f, st) => f || st.items.find((i) => i.def.type === 'gonogo'), null).access = el({ performers: 'all' }); }, 'g')).status, 'forbidden', '"all" on a go/no-go');
});

test('10. a damaged performers element that is "all" on a go/no-go (written by hand) closes the field for everyone, structure editors included', async () => {
  const { store, fs } = world();
  const d = onDisk(fs, VF);
  d.stages[1].items[0].access = el({ performers: 'all' });
  fs.put(VF, JSON.stringify(d));
  const vote = { 'item:itm_gng00001.value.entries.qa': { baseRev: null, newContent: { data: { vote: 'go', comment: '' } }, note: '' } };
  assert.strictEqual((await store.save(VF, { actor: BOTHQA, dirty: vote })).status, 'forbidden');
  assert.strictEqual((await store.save(VF, { actor: FILLER, dirty: vote })).status, 'forbidden');
  void mkdirty;
});
