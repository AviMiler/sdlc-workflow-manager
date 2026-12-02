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
const VF = 'versions/' + PRD + '__4.2.0__ab12.json';
const AF = 'archive/2026/' + VF.split('/')[1];
const EMPTY = { data: {}, na: null, dueDate: null, assignee: null };

function world() {
  const fs = createFakeFs();
  fs.put('config/permissions.json', JSON.stringify(makePerms({
    roles: { both: ['version.view', 'version.fill', 'version.structure.edit'], fill: ['version.view', 'version.fill'], build: ['version.view', 'version.structure.edit'], arch: ['version.view', 'version.archive'], archst: ['version.view', 'version.archive', 'version.status.set'], maker: ['version.view', 'version.create'], boss: ['permissions.manage'] },
    positionRoles: { archst: ['archst'], maker: ['maker'], boss: ['boss'], both: ['both'], dev: ['fill'], arch: ['arch'], bld: ['build'] },
    memberships: [PRD + ':' + BOTH.id, PRD + ':' + BOTHQA.id, PRD + ':' + FILLER.id, PRD + ':' + BUILDER.id, PRD + ':' + ARCH.id, PRD + ':' + ARCHST.id, PRD2 + ':' + MAKER.id]
  })));
  fs.put('config/users.json', JSON.stringify(makeUsers({ [BOTH.id]: { positions: ['both'] }, [BOTHQA.id]: { positions: ['both', 'qa'] }, [FILLER.id]: { positions: ['dev'] }, [BUILDER.id]: { positions: ['bld'] }, [ARCH.id]: { positions: ['arch'] }, [ARCHST.id]: { positions: ['archst'] }, [MAKER.id]: { positions: ['maker'] }, [BOSS.id]: { positions: ['boss'] }, [OUT.id]: { positions: [] } })));
  const v = makeVersion({ [BOTH.id]: 'manual', [BOTHQA.id]: 'manual', [FILLER.id]: 'manual', [BUILDER.id]: 'manual', [ARCH.id]: 'manual', [ARCHST.id]: 'manual' });
  v.managers = { [BOTHQA.id]: el({ hidden: false }) };
  v.stages[0].access = el({ responsible: [] }); // no stage list, so a new field has no suggestion to be listed by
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
  assert.strictEqual(wrong.status, 'forbidden', 'FILLER lacks position qa');
});

// ---- 2: whole item / stage paths -----------------------------------------------------------------------------------------------
test('a structure-only user cannot add an item with a pre-filled approval, nor a stage that already carries items', async () => {
  const { fs, store } = world();
  const item = { id: 'itm_zzzz0001', origin: { templateItemId: null }, def: el({ type: 'approval', label: 'x', help: '', requirement: 'block', allowNA: false, ownerRole: 'qa', dueOffsetDays: null, dependsOn: [], order: 99, config: { role: 'qa' }, hidden: false }), value: el({ data: { decision: 'approved' }, na: null, dueDate: null, assignee: null }) };
  const r = await store.save(VF, { actor: BUILDER, dirty: { 'item:itm_zzzz0001': { baseRev: null, newContent: item, parent: 'stg_aaaaaaaa' } } });
  assert.strictEqual(r.status, 'forbidden');
  assert.strictEqual(onDisk(fs, VF).stages[0].items.some((i) => i.id === 'itm_zzzz0001'), false);
  const withEntries = Object.assign({}, item, { value: el(EMPTY) });
  withEntries.value.entries = { qa: el({ data: { vote: 'go' } }) };
  assert.strictEqual((await store.save(VF, { actor: BUILDER, dirty: { 'item:itm_zzzz0002': { baseRev: null, newContent: Object.assign({}, withEntries, { id: 'itm_zzzz0002' }), parent: 'stg_aaaaaaaa' } } })).status, 'forbidden');
  const stage = { id: 'stg_zzzz0001', origin: {}, def: el({ title: 's', order: 99, ownerRole: null, description: '', dependsOn: [], hidden: false }), items: [item] };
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

test('adding a field and filling it in the same session (the value folds into the pending add) saves for a user with structure.edit + fill', async () => {
  const { fs, store, v } = world();
  const session = S.createSession(v, { actor: BOTH, now: () => NOW });
  const id = ST.addField(session, 'stg_aaaaaaaa', 'text', { label: 'חדש', requirement: 'warn' }, BOTH, NOW);
  session.set('item:' + id + '.value', { data: { text: 'ערך' }, na: null, dueDate: null, assignee: null });
  assert.ok(session.dirty['item:' + id].newContent.value.data.text, 'the fill was folded into the whole add');
  const r = await store.save(VF, { base: session.base, dirty: session.dirty, actor: BOTH, requireNoteOnOverride: false });
  assert.strictEqual(r.status, 'saved', JSON.stringify(r.denied));
  assert.strictEqual(onDisk(fs, VF).stages[0].items.find((i) => i.id === id).value.data.text, 'ערך');
  const only = S.createSession(v, { actor: BUILDER, now: () => NOW });
  const id2 = ST.addField(only, 'stg_aaaaaaaa', 'text', { label: 'עוד', requirement: 'warn' }, BUILDER, NOW);
  only.set('item:' + id2 + '.value', { data: { text: 'x' }, na: null, dueDate: null, assignee: null });
  const denied = await store.save(VF, { base: only.base, dirty: only.dirty, actor: BUILDER, requireNoteOnOverride: false });
  assert.strictEqual(denied.status, 'forbidden', 'structure.edit alone may not fill');
  assert.ok(denied.denied.some((d) => d.objects.indexOf('@fill') !== -1 && d.reason === 'not-listed'));
});

test('a folded approval decision needs the approvers list of the add: a non-manager cannot list approvers, a manager who is listed can add and decide', async () => {
  const { store, v } = world();
  const build = (who, approvers) => {
    const session = S.createSession(v, { actor: who, now: () => NOW });
    const id = ST.addField(session, 'stg_aaaaaaaa', 'approval', { label: 'אישור חדש', requirement: 'warn', access: { responsible: [], approvers } }, who, NOW);
    session.set('item:' + id + '.value', { data: { decision: 'approved', comment: '' }, na: null, dueDate: null, assignee: null });
    return session;
  };
  const qaRow = [{ kind: 'position', id: 'qa' }];
  const s1 = build(BOTH, qaRow);
  const refused = await store.save(VF, { base: s1.base, dirty: s1.dirty, actor: BOTH, requireNoteOnOverride: false });
  assert.strictEqual(refused.status, 'forbidden');
  assert.deepStrictEqual(refused.denied.map((d) => d.objects).sort(), [['@approve'], ['@manager']], 'listing approvers needs the manager tier, and BOTH is not on the list');
  const s0 = build(BOTH, []);
  const nobody = await store.save(VF, { base: s0.base, dirty: s0.dirty, actor: BOTH, requireNoteOnOverride: false });
  assert.strictEqual(nobody.status, 'forbidden', 'no approvers: nobody can decide (D3)');
  assert.ok(nobody.denied.every((d) => d.reason === 'not-listed'));
  const s2 = build(BOTHQA, qaRow);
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
  ST.addField(session, 'stg_aaaaaaaa', 'approval', { label: 'חדש', requirement: 'warn' }, BUILDER, NOW);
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

test('a restore with tampered content (other system, an extra member) is refused', async () => {
  const { fs, store, arc } = archived();
  const tampered = E.deepClone(arc);
  tampered.meta.status = el({ value: 'development' });
  tampered.meta.productId = el({ value: PRD2 });
  tampered.members = { [OUT.id]: el({ via: 'manual', hidden: false }) };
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
  twin.members = {};
  const made = await store.createDocument(VF, twin, { actor: MAKER });
  assert.strictEqual(made.status, 'forbidden', 'a live file may not take the name of an archived one');
  fs.put(VF, JSON.stringify(twin));
  await assert.rejects(() => store.remove(AF, { actor: MAKER }), (e) => e.name === 'ForbiddenError');
  assert.strictEqual(fs.files.has(AF), true, 'the archived copy survives');
});

test('2. a forged default template (wrong path, tampered content) is refused; the genuine install still works', async () => {
  const { store } = world();
  const genuine = D.buildDefaultTemplates(NOW)[0];
  const forged = E.deepClone(genuine.doc);
  forged.stages[0].items[0].def.label = 'forged';
  assert.strictEqual((await store.createDocument(genuine.path, forged, { actor: OUT })).status, 'forbidden');
  assert.strictEqual((await store.createDocument('templates/other.json', genuine.doc, { actor: OUT })).status, 'forbidden');
  assert.strictEqual((await store.createDocument(genuine.path, genuine.doc)).status, 'created');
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
  const def = Object.assign(E.contentOf(textItem.def), { type: 'approval', config: { role: 'qa', requireCommentOnReject: false } });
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
    ['item:' + gng.id + '.def']: retype(gng, 'approval', { role: 'dba', requireCommentOnReject: false }),
    ['item:' + gng.id + '.value']: { baseRev: gng.value.rev, newContent: { data: { decision: 'approved', comment: '' }, na: null, dueDate: null, assignee: null }, note: 'x' }
  } });
  assert.strictEqual(asApproval.status, 'forbidden', 'gonogo -> approval');
  const asGonogo = await store.save(VF, { actor: BOTH, requireNoteOnOverride: false, dirty: {
    ['item:' + appr.id + '.def']: retype(appr, 'gonogo', { roles: ['qa', 'dba'], rule: 'all' }),
    ['item:' + appr.id + '.value.entries.dba']: { baseRev: null, newContent: { data: { vote: 'go', comment: '' } }, note: 'x' }
  } });
  assert.strictEqual(asGonogo.status, 'forbidden', 'approval -> gonogo');
  const disk = onDisk(fs, VF);
  assert.strictEqual(disk.stages[1].items[0].def.type, 'gonogo');
  assert.strictEqual(disk.stages[0].items[2].def.type, 'approval');
});
