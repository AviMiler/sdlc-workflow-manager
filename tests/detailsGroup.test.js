// Tests for the fixed "פרטי גירסה" group (stage id stg_vdetails, def.kind 'details'): lazy creation, pinned first, excluded from progress/stepper state/dependencies/moves, included in the gate, alerts, my tasks and CSV, pull-from-template merge, concurrent lazy creation, permissions.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const IDS = require('../js/core/ids.js');
const E = require('../js/core/elements.js');
const P = require('../js/core/paths.js');
const S = require('../js/core/session.js');
const M = require('../js/core/merge.js');
const SC = require('../js/core/schema.js');
const { createStorage } = require('../js/core/storage.js');
const { createFakeFs } = require('./helpers/fakeFs.js');
const T = require('../js/model/templates.js');
const ST = require('../js/model/structure.js');
const C = require('../js/model/compute.js');
const R = require('../js/model/rules.js');
const CSV = require('../js/model/csv.js');
const D = require('../js/model/dashboard.js');
const V = require('../js/model/versions.js');
const RQ = require('../js/model/permissionsRequired.js');
const AUTH = require('../js/model/authorize.js');
const DEF = require('../js/model/defaults.js');
const { el, makePerms, makeUsers } = require('./helpers/permFixtures.js');
const { DANA, YOSI, T0, T2, makeVersionDoc } = require('./helpers/fixtures.js');

const DET = IDS.DETAILS_STAGE_ID;
const open = (doc) => S.createSession(doc, { actor: YOSI, now: () => T2 });
const NOW = '2026-12-03T10:00:00.000Z';

/** Template with two ordinary stages (orders 10, 20). */
function makeTemplate() {
  const tpl = T.newTemplate({ name: 'בדיקה' }, DANA, T0, { id: 'tpl_test0001' });
  const a = T.newStage({ title: 'שלב א', order: 10 }, DANA, T0, { id: 'stg_aaaaaaaa' });
  const b = T.newStage({ title: 'שלב ב', order: 20 }, DANA, T0, { id: 'stg_bbbbbbbb' });
  a.items.push(T.newItem('task', { label: 'משימה 1', order: 10, requirement: 'block', access: { performers: ['dev'] } }, DANA, T0, { id: 'itm_one00001' }));
  b.items.push(T.newItem('date', { label: 'תאריך', order: 10, access: { performers: ['dev'] } }, DANA, T0, { id: 'itm_three001' }));
  tpl.stages.push(a, b);
  return tpl;
}

/** A template that already has a details group with one field. */
function makeTemplateWithDetails() {
  const s = open(makeTemplate());
  ST.addField(s, DET, 'text', { label: 'מספר פנייה', requirement: 'block', access: { performers: ['dev'] } }, DANA, T0);
  const tpl = E.deepClone(s.working);
  return tpl;
}

const byLabel = (doc, label) => doc.stages.reduce((f, s) => f || s.items.find((i) => i.def.label === label), null);

// ---------- ids / structure ----------

test('details: the fixed stage id is a valid stg_ id and isDetailsStage reads def.kind', () => {
  assert.strictEqual(DET, 'stg_vdetails');
  assert.ok(IDS.isId(DET, 'stg'));
  assert.ok(IDS.isDetailsStage({ def: { kind: 'details' } }));
  assert.ok(!IDS.isDetailsStage({ def: { title: 'x' } }));
  assert.ok(!IDS.isDetailsStage(null));
});

test('details: the first field added to it creates the stage lazily (fixed id, kind, title, first), then reuses it', () => {
  const s = open(makeTemplate());
  const first = ST.addField(s, DET, 'text', { label: 'א' }, YOSI, T2);
  const stage = P.findStage(s.working, DET);
  assert.strictEqual(stage.def.kind, 'details');
  assert.strictEqual(stage.def.title, 'פרטי גירסה');
  assert.strictEqual(stage.def.hidden, false);
  assert.deepStrictEqual(stage.def.dependsOn, []);
  assert.ok(stage.def.order < 10, 'order below every ordinary stage');
  assert.strictEqual(s.dirty['stage:' + DET].baseRev, null, 'a pending whole add');
  assert.strictEqual(s.dirty['item:' + first].parent, DET);
  const second = ST.addField(s, DET, 'text', { label: 'ב' }, YOSI, T2);
  assert.strictEqual(s.working.stages.filter((x) => x.def.kind === 'details').length, 1);
  assert.deepStrictEqual(ST.itemsOf(P.findStage(s.working, DET)).map((i) => i.id), [first, second]);
  assert.strictEqual(P.findStage(s.working, DET).access, undefined, 'a stage-level list does not apply');
});

test('details: stagesOf pins it first whatever its order, regularStagesOf leaves it out, detailsStageOf finds it by kind', () => {
  const tpl = makeTemplateWithDetails();
  P.findStage(tpl, DET).def.order = 99;
  assert.deepStrictEqual(ST.stagesOf(tpl).map((x) => x.id), [DET, 'stg_aaaaaaaa', 'stg_bbbbbbbb']);
  assert.deepStrictEqual(ST.regularStagesOf(tpl).map((x) => x.id), ['stg_aaaaaaaa', 'stg_bbbbbbbb']);
  assert.strictEqual(ST.detailsStageOf(tpl).id, DET);
  assert.strictEqual(ST.detailsStageOf(makeTemplate()), null);
});

test('details: a new ordinary stage after the group still gets the next order', () => {
  const s = open(makeTemplate());
  ST.addField(s, DET, 'text', { label: 'א' }, YOSI, T2);
  const id = ST.addStage(s, { title: 'חדש' }, YOSI, T2);
  assert.strictEqual(P.findStage(s.working, id).def.order, 30);
});

test('details: it cannot be hidden, moved, moved to, or duplicated', () => {
  const s = open(makeTemplateWithDetails());
  assert.throws(() => ST.setHidden(s, 'stage', DET, true), /פרטי גירסה/);
  assert.throws(() => ST.move(s, 'stage', DET, 1), /פרטי גירסה/);
  assert.throws(() => ST.moveStageTo(s, DET, 2), /פרטי גירסה/);
  assert.throws(() => ST.duplicateStage(s, DET, YOSI, T2), /פרטי גירסה/);
  assert.strictEqual(s.dirty['stage:' + DET + '.def'], undefined);
});

test('details: moving an ordinary stage never involves it (indexes count ordinary stages only)', () => {
  const s = open(makeTemplateWithDetails());
  assert.strictEqual(ST.moveStageTo(s, 'stg_bbbbbbbb', 0), true);
  assert.deepStrictEqual(ST.stagesOf(s.working).map((x) => x.id), [DET, 'stg_bbbbbbbb', 'stg_aaaaaaaa']);
  assert.strictEqual(ST.move(s, 'stage', 'stg_bbbbbbbb', 1), true);
  assert.deepStrictEqual(ST.regularStagesOf(s.working).map((x) => x.id), ['stg_aaaaaaaa', 'stg_bbbbbbbb']);
  assert.strictEqual(ST.stagesOf(s.working)[0].id, DET);
});

test('details: it is never a stage-dependency candidate', () => {
  const tpl = makeTemplateWithDetails();
  assert.deepStrictEqual(ST.stageCandidates(tpl, 'stg_bbbbbbbb').map((c) => c.id), ['stg_aaaaaaaa']);
});

test('details: a field cannot be moved into or out of it, but can be reordered inside it', () => {
  const s = open(makeTemplateWithDetails());
  const own = ST.addField(s, DET, 'text', { label: 'שני' }, YOSI, T2);
  const first = byLabel(s.working, 'מספר פנייה').id;
  assert.throws(() => ST.moveFieldToStage(s, 'itm_one00001', DET, 0), /פרטי גירסה/);
  assert.throws(() => ST.moveFieldToStage(s, first, 'stg_aaaaaaaa', 0), /פרטי גירסה/);
  assert.strictEqual(ST.canMoveField(s.working, 'itm_one00001', DET), false);
  assert.strictEqual(ST.canMoveField(s.working, first, 'stg_aaaaaaaa'), false);
  assert.strictEqual(ST.canMoveField(s.working, 'itm_one00001', 'stg_bbbbbbbb'), true);
  assert.strictEqual(ST.canMoveField(s.working, first, DET), true);
  assert.strictEqual(ST.moveFieldToStage(s, own, DET, 0), true);
  assert.deepStrictEqual(ST.itemsOf(P.findStage(s.working, DET)).map((i) => i.id), [own, first]);
});

test('details: a copy of one of its fields stays in the group; fields may depend on its fields', () => {
  const s = open(makeTemplateWithDetails());
  const first = byLabel(s.working, 'מספר פנייה').id;
  const copy = ST.duplicateField(s, first, YOSI, T2);
  assert.strictEqual(P.findItem(s.working, copy).stage.id, DET);
  const cands = ST.itemCandidates(s.working, 'itm_one00001').map((c) => c.label);
  assert.ok(cands.indexOf('פרטי גירסה › מספר פנייה') !== -1);
});

test('details: cloning a template keeps the group under its fixed id (a random id would break pull and concurrent creation)', () => {
  const copy = T.cloneTemplate(makeTemplateWithDetails(), DANA, T0);
  const stage = P.findStage(copy, DET);
  assert.ok(stage, 'same fixed id');
  assert.strictEqual(stage.def.kind, 'details');
  assert.strictEqual(copy.stages.filter((x) => x.def.kind === 'details').length, 1);
  assert.notStrictEqual(stage.items[0].id, 'itm_one00001');
});

// ---------- compute / rules ----------

/** A version doc with a details group holding a block field and a warn field, on top of the two ordinary stages. */
function makeVersionWithDetails() {
  const doc = makeVersionDoc();
  const s = open(doc);
  ST.addField(s, DET, 'text', { label: 'מספר פנייה', requirement: 'block' }, YOSI, T2);
  ST.addField(s, DET, 'text', { label: 'הערת פתיחה', requirement: 'warn' }, YOSI, T2);
  return E.deepClone(s.working);
}

test('compute: progress ignores details fields, stageProgress counts them, the stage list leaves the group out', () => {
  const withD = makeVersionWithDetails();
  const without = makeVersionDoc();
  assert.deepStrictEqual(C.versionProgress(withD), C.versionProgress(without));
  const st = C.versionState(withD, '2026-12-03');
  assert.deepStrictEqual(st.stages.map((x) => x.id), without.stages.map((x) => x.id));
  const stage = P.findStage(withD, DET);
  assert.deepStrictEqual(C.stageProgress(stage), { done: 0, total: 2, percent: 0 });
});

test('compute: blocked and overdue details fields still raise alerts and dashboard KPIs', () => {
  const doc = makeVersionWithDetails();
  const f = byLabel(doc, 'מספר פנייה');
  f.value = E.newElement({ data: {}, na: null, dueDate: '2026-12-01', assignee: null }, DANA, T0);
  const st = C.versionState(doc, '2026-12-03');
  assert.ok(st.overdueItems.some((r) => r.itemId === f.id && r.stageId === DET));
  const row = V.summarize(doc, { productName: () => 'p', userName: () => 'u' }, '2026-12-03');
  assert.ok(row.alerts.indexOf('שדה באיחור') !== -1);
  assert.strictEqual(D.matchesKpi(row, 'overdue', '2026-12-03'), true);
  assert.ok(!row.stageStates.some((x) => x.id === DET), 'no stage-state tile for the group');
});

test('rules: the release gate counts details fields by their requirement', () => {
  const doc = makeVersionWithDetails();
  doc.rules = E.newElement({ releaseGate: 'enforce', requireNoteOnOverride: false }, DANA, T0);
  const gate = R.releaseGate(doc);
  assert.ok(gate.blockers.some((b) => b.label === 'מספר פנייה' && b.stageTitle === 'פרטי גירסה'));
  assert.ok(gate.warnings.some((b) => b.label === 'הערת פתיחה'));
});

test('rules: stage dependencies on the group are ignored and the group has none', () => {
  const doc = makeVersionWithDetails();
  P.findStage(doc, 'stg_bbbbbbbb').def.dependsOn = [{ stageId: DET, mode: 'block' }];
  const dep = R.stageDependencies(doc, 'stg_bbbbbbbb');
  assert.strictEqual(dep.locked, false);
  assert.deepStrictEqual(dep.blocks, []);
  P.findStage(doc, DET).def.dependsOn = [{ stageId: 'stg_aaaaaaaa', mode: 'block' }];
  assert.strictEqual(R.stageDependencies(doc, DET).locked, false);
});

// ---------- csv / my tasks ----------

test('csv: details rows come first with the stage name "פרטי גירסה"', () => {
  const doc = makeVersionWithDetails();
  const rows = CSV.versionRows(doc, { userName: (id) => id, roleName: (id) => id });
  assert.strictEqual(rows[0][0], 'פרטי גירסה');
  assert.strictEqual(rows[0][1], 'מספר פנייה');
  assert.strictEqual(rows[1][0], 'פרטי גירסה');
  assert.ok(rows.slice(2).every((r) => r[0] !== 'פרטי גירסה'));
});

test('my tasks: a details field assigned to me is listed under the stage name "פרטי גירסה"', () => {
  const doc = makeVersionWithDetails();
  byLabel(doc, 'מספר פנייה').value = E.newElement({ data: {}, na: null, dueDate: null, assignee: YOSI.id }, DANA, T0);
  const tasks = D.myTasks([doc], { id: YOSI.id, positions: [] }, '2026-12-03');
  const t = tasks.find((x) => x.label === 'מספר פנייה');
  assert.ok(t);
  assert.strictEqual(t.stageName, 'פרטי גירסה');
});

// ---------- versions: copy, pull ----------

test('versions: a new version copies the group with its id, kind and fields, without a stage-level list', () => {
  const tpl = makeTemplateWithDetails();
  const doc = V.createVersionFromTemplate(tpl, { name: 'x', versionNumber: '1', productId: 'prd_a1b2c3d4' }, DANA, T0);
  const stage = P.findStage(doc, DET);
  assert.strictEqual(stage.def.kind, 'details');
  assert.strictEqual(stage.access, undefined);
  assert.strictEqual(stage.items.length, 1);
  assert.ok(stage.items[0].value, 'its field has an empty value element');
});

test('pull: new template fields of the group merge into the version group, never a second details stage', () => {
  const tpl = makeTemplateWithDetails();
  const doc = V.createVersionFromTemplate(tpl, { name: 'x', versionNumber: '1', productId: 'prd_a1b2c3d4' }, DANA, T0);
  const s2 = open(tpl);
  const added = ST.addField(s2, DET, 'text', { label: 'חדש בתבנית', access: { performers: ['dev'] } }, DANA, T0);
  const tpl2 = E.deepClone(s2.working);
  const diff = V.pullDiff(doc, tpl2);
  assert.strictEqual(diff.stages.length, 0);
  assert.deepStrictEqual(diff.items.map((x) => [x.versionStageId, x.item.id]), [[DET, added]]);
  const session = open(doc);
  const res = V.applyPull(session, tpl2, { itemIds: [added] }, YOSI, T2);
  assert.deepStrictEqual(res.addedItems, [added]);
  assert.strictEqual(session.working.stages.filter((x) => x.def.kind === 'details').length, 1);
  assert.strictEqual(P.findItem(session.working, added).stage.id, DET);
});

test('pull: a version created before any details field existed is offered the group as one new stage', () => {
  const doc = makeVersionDoc();
  const tpl = makeTemplateWithDetails();
  tpl.stages = tpl.stages.filter((x) => x.id === DET);
  const diff = V.pullDiff(doc, tpl);
  assert.deepStrictEqual(diff.stages.map((x) => x.stage.id), [DET]);
  const session = open(doc);
  V.applyPull(session, tpl, { stageIds: [DET] }, YOSI, T2);
  assert.strictEqual(session.working.stages.filter((x) => x.def.kind === 'details').length, 1);
  assert.strictEqual(P.findStage(session.working, DET).items.length, 1);
});

test('pull: a version whose own group was created lazily (no origin) matches the template group by kind', () => {
  const doc = makeVersionWithDetails();
  const tpl = makeTemplateWithDetails();
  tpl.stages = tpl.stages.filter((x) => x.id === DET);
  const diff = V.pullDiff(doc, tpl);
  assert.strictEqual(diff.stages.length, 0, 'no second group is offered');
  assert.strictEqual(diff.items.length, 1, 'the template field the version lacks is offered inside the group');
});

// ---------- session / storage: concurrent lazy creation ----------

test('session.rebase: a pending add of the group that the fresh file already has is dropped, not duplicated', () => {
  const doc = makeVersionDoc();
  const mine = open(doc);
  const f1 = ST.addField(mine, DET, 'text', { label: 'שלי' }, YOSI, T2);
  const theirs = open(doc);
  ST.addField(theirs, DET, 'text', { label: 'שלהם' }, DANA, T2);
  mine.rebase(theirs.working);
  assert.strictEqual(mine.working.stages.filter((x) => x.id === DET).length, 1);
  assert.ok(P.findItem(mine.working, f1), 'my field is kept inside the one group');
  assert.strictEqual(P.findItem(mine.working, f1).stage.id, DET);
  assert.strictEqual(mine.dirty['stage:' + DET], undefined);
  assert.ok(mine.dirty['item:' + f1]);
});

test('storage: two clients adding their first details field at once both land in one group', async () => {
  const fs = createFakeFs();
  const store = createStorage(fs, { now: () => NOW });
  const doc = makeVersionDoc();
  fs.put('versions/v.json', JSON.stringify(doc));
  const a = S.createSession(doc, { actor: DANA, now: () => NOW });
  const b = S.createSession(doc, { actor: YOSI, now: () => NOW });
  ST.addField(a, DET, 'text', { label: 'של דנה' }, DANA, NOW);
  ST.addField(b, DET, 'text', { label: 'של יוסי' }, YOSI, NOW);
  assert.strictEqual((await store.save('versions/v.json', { base: a.base, dirty: a.dirty, actor: DANA })).status, 'saved');
  const r = await store.save('versions/v.json', { base: b.base, dirty: b.dirty, actor: YOSI });
  assert.strictEqual(r.status, 'saved');
  const saved = fs.peek('versions/v.json');
  assert.strictEqual(saved.stages.filter((x) => x.id === DET).length, 1);
  assert.deepStrictEqual(P.findStage(saved, DET).items.map((i) => i.def.label).sort(), ['של דנה', 'של יוסי']);
});

// ---------- schema ----------

test('schema: an unknown def.kind passes classify and validateShape', () => {
  const tpl = makeTemplateWithDetails();
  assert.strictEqual(SC.classify(JSON.stringify(tpl), 3, 3).state, 'ok');
  assert.strictEqual(SC.validateShape('template', tpl).ok, true);
  assert.strictEqual(P.findStage(tpl, DET).def.kind, 'details');
});

// ---------- permissions ----------

test('permissions: adding the group and its first field to a version needs version.structure.edit only', () => {
  const doc = makeVersionDoc();
  const s = open(doc);
  ST.addField(s, DET, 'text', { label: 'א', access: { performers: ['dev'] } }, YOSI, T2);
  const res = RQ.requiredObjects(s.dirty, doc, { file: 'versions/v.json', actor: YOSI });
  assert.deepStrictEqual(res.invalid, []);
  const objects = res.requirements.map((r) => r.anyOf.map((a) => a.object || '@' + a.tier).join('|'));
  assert.ok(objects.every((o) => o === 'version.structure.edit'), objects.join(','));
  assert.ok(res.requirements.some((r) => r.path === 'stage:' + DET));
});

test('permissions: adding the group and a field to a template needs template.edit only', () => {
  const tpl = makeTemplate();
  const s = open(tpl);
  ST.addField(s, DET, 'text', { label: 'א', access: { performers: ['dev'] } }, YOSI, T2);
  const res = RQ.requiredObjects(s.dirty, tpl, { file: 'templates/tpl_test0001.json', actor: YOSI });
  assert.deepStrictEqual(res.invalid, []);
  assert.ok(res.requirements.every((r) => r.anyOf.length === 1 && r.anyOf[0].object === 'template.edit'));
});

test('permissions: a new version copied from a template that has the group passes the creation check', () => {
  const tpl = makeTemplateWithDetails();
  const doc = V.createVersionFromTemplate(tpl, { name: 'x', versionNumber: '1', productId: 'prd_aaaaaaaa' }, DANA, T0);
  const performers = { stages: {}, items: {}, stageDefs: {}, itemDefs: {} };
  tpl.stages.forEach((st) => { performers.stages[st.id] = true; performers.stageDefs[st.id] = E.contentOf(st.def); st.items.forEach((i) => { performers.items[i.id] = { performers: E.contentOf(i.access).performers }; performers.itemDefs[i.id] = E.contentOf(i.def); }); });
  const res = RQ.requiredForDocument('create', 'versions/x__1__aaaa.json', doc, { actor: DANA, facts: { templateExists: true, templatePerformers: performers } });
  assert.deepStrictEqual(res.invalid, []);
  assert.ok(res.requirements.some((r) => r.anyOf[0].tier === 'owner'));
});

test('permissions: through the real authorizer a structure editor can add the group to a version and a team member without version.structure.edit cannot', async () => {
  const BUILDER = { id: 'usr_build001', name: 'בונה' };
  const PLAIN = { id: 'usr_plain001', name: 'חבר' };
  const fs = createFakeFs();
  fs.put('config/permissions.json', JSON.stringify(makePerms({
    roles: { worker: ['template.view'], builder: ['template.view', 'version.structure.edit'] },
    positionRoles: { w: ['worker'], bld: ['builder'] }
  })));
  fs.put('config/users.json', JSON.stringify(makeUsers({ [BUILDER.id]: { positions: ['bld'] }, [PLAIN.id]: { positions: ['w'] } })));
  fs.put('config/settings.json', JSON.stringify({ schemaVersion: 2, products: el({ list: [{ id: 'prd_aaaaaaaa', name: 'גבייה', hidden: false }] }), positions: el({ list: [] }), roles: el({ list: [] }), archiveAfterDays: 30, refreshSeconds: 30, owners: {} }));
  const plain = createStorage(fs, { now: () => NOW });
  await DEF.installDefaults(plain, NOW);
  const doc = V.createVersionFromTemplate(DEF.buildDefaultTemplates(NOW)[0].doc, { name: 'x', versionNumber: '1', productId: 'prd_aaaaaaaa' }, BUILDER, NOW);
  doc.id = 'ver_file0001';
  doc.team['dev:' + PLAIN.id] = el({ hidden: false });
  doc.team['dev:' + BUILDER.id] = el({ hidden: false });
  fs.put('versions/ver_file0001.json', JSON.stringify(doc));
  const client = () => createStorage(fs, { now: () => NOW, authorizer: AUTH.createAuthorizer() });
  const attempt = (who) => {
    const base = fs.peek('versions/ver_file0001.json');
    const s = S.createSession(base, { actor: who, now: () => NOW });
    ST.addField(s, DET, 'text', { label: 'פרט', access: { performers: ['dev'] } }, who, NOW);
    return client().save('versions/ver_file0001.json', { base: s.base, dirty: s.dirty, actor: who });
  };
  assert.strictEqual((await attempt(PLAIN)).status, 'forbidden');
  assert.strictEqual((await attempt(BUILDER)).status, 'saved');
  assert.strictEqual(P.findStage(fs.peek('versions/ver_file0001.json'), DET).items.length, 1);
});
