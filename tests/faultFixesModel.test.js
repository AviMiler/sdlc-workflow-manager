// Regression tests for reported faults in the model and core: session.accept, mixed dependency cycles, duplicate search, stage completion, system rename, progress rounding, on-hold lateness, unstaffed-by-inactive, CSV values, hidden checklist entries.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const S = require('../js/core/session.js');
const E = require('../js/core/elements.js');
const P = require('../js/core/paths.js');
const C = require('../js/model/compute.js');
const D = require('../js/model/dashboard.js');
const DV = require('../js/model/dashboardViews.js');
const V = require('../js/model/versions.js');
const VE = require('../js/model/versionEdit.js');
const SET = require('../js/model/settings.js');
const ST = require('../js/model/structure.js');
const T = require('../js/model/templates.js');
const FT = require('../js/model/fieldTypes.js');
const U = require('../js/model/users.js');
const F = require('../js/ui/format.js');
const { DANA, YOSI, T0, T2, item, stage, makeVersionDoc } = require('./helpers/fixtures.js');

const open = (doc) => S.createSession(doc, { actor: YOSI, now: () => T2 });
const copy = (x) => JSON.parse(JSON.stringify(x));
/** What storage would hold after writing a session's pending edits: working, with each written element one rev up. */
function savedOf(session) {
  const saved = copy(session.working);
  Object.keys(session.dirty).forEach((path) => {
    if (session.dirty[path].deleted) return;
    const el = P.getAt(saved, path);
    if (el && el.def) el.def.rev += 1; else if (el && typeof el.rev === 'number') el.rev += 1;
  });
  return saved;
}
/** Starts a save: what was sent and what the file will hold. */
const sendOff = (s) => ({ sent: copy(s.dirty), saved: savedOf(s) });

// ---------- 1. session.accept ----------
test('accept: a value set back to the loaded one while the save was in flight stays in the form and is pending over the saved doc', () => {
  const s = open(makeVersionDoc());
  s.set('meta.name', { value: 'שם חדש' });
  const save = sendOff(s);
  s.set('meta.name', { value: 'גבייה 4.2' });
  assert.strictEqual(s.isDirty(), false, 'before the save resolves it equals the loaded doc');
  s.accept(save.saved, save.sent);
  assert.strictEqual(s.working.meta.name.value, 'גבייה 4.2');
  assert.deepStrictEqual(s.dirtyPaths(), ['meta.name']);
  assert.strictEqual(s.dirty['meta.name'].baseRev, save.saved.meta.name.rev);
});

test('accept: a discarded new list row, screen or team-like element that the save wrote comes back as hidden; accept() without sent still drops everything', () => {
  const s = open(makeVersionDoc());
  s.set('item:itm_chk00001.value.entries.ent_login001', { data: { checked: true }, hidden: false });
  const save = sendOff(s);
  s.discard('item:itm_chk00001.value.entries.ent_login001');
  s.accept(save.saved, save.sent);
  assert.strictEqual(P.getAt(s.working, 'item:itm_chk00001.value.entries.ent_login001').hidden, true);
  assert.ok(s.isDirty());
  s.accept(s.base);
  assert.strictEqual(s.isDirty(), false);
});

test('accept: another user\'s value kept by the save is not overwritten by a withdrawn edit', () => {
  const s = open(makeVersionDoc());
  s.set('meta.name', { value: 'שלי' });
  const save = sendOff(s);
  s.set('meta.name', { value: 'גבייה 4.2' });
  save.saved.meta.name.value = 'של מישהו אחר';
  s.accept(save.saved, save.sent);
  assert.strictEqual(s.working.meta.name.value, 'של מישהו אחר');
  assert.strictEqual(s.isDirty(), false);
});

test('accept: a whole stage and field added, saved, and removed meanwhile stay removed (template)', () => {
  const tpl = T.newTemplate({ name: 'בדיקה' }, DANA, T0, { id: 'tpl_test0001' });
  const s = open(tpl);
  s.addStage(T.newStage({ title: 'חדש', order: 10 }, DANA, T0, { id: 'stg_aaaaaaaa' }));
  s.addItem('stg_aaaaaaaa', T.newItem('task', { label: 'משימה', order: 10 }, DANA, T0, { id: 'itm_one00001' }));
  const save = sendOff(s);
  s.remove('item:itm_one00001');
  s.remove('stage:stg_aaaaaaaa');
  s.accept(save.saved, save.sent);
  assert.deepStrictEqual(s.working.stages, []);
  assert.deepStrictEqual(s.dirtyPaths().sort(), ['item:itm_one00001', 'stage:stg_aaaaaaaa']);
});

test('accept: late performers and list rows of a field whose add was just saved are carried', () => {
  const s = open(makeVersionDoc());
  s.addItem('stg_bbbbbbbb', item('itm_new00001', 'checklist', 'חדשה', { config: { entries: [{ id: 'ent_a', label: 'א' }] } }));
  const save = sendOff(s);
  s.set('item:itm_new00001.access', { performers: ['qa'] });
  s.set('item:itm_new00001.value.entries.ent_a', { data: { checked: true }, hidden: false });
  s.accept(save.saved, save.sent);
  assert.deepStrictEqual(P.getAt(s.working, 'item:itm_new00001.access').performers, ['qa']);
  assert.strictEqual(P.getAt(s.working, 'item:itm_new00001.value.entries.ent_a').data.checked, true);
  assert.ok(s.dirty['item:itm_new00001.access'] && s.dirty['item:itm_new00001.value.entries.ent_a']);
});

test('accept: a template deletion discarded while its save was in flight brings the stage, its field and the dependency on it back as pending edits', () => {
  const tpl = T.newTemplate({ name: 'בדיקה' }, DANA, T0, { id: 'tpl_test0001' });
  const a = T.newStage({ title: 'א', order: 10 }, DANA, T0, { id: 'stg_aaaaaaaa' });
  a.items.push(T.newItem('task', { label: 'משימה', order: 10 }, DANA, T0, { id: 'itm_one00001' }));
  tpl.stages.push(a, T.newStage({ title: 'ב', order: 20, dependsOn: [{ stageId: 'stg_aaaaaaaa', mode: 'warn' }] }, DANA, T0, { id: 'stg_bbbbbbbb' }));
  const s = open(tpl);
  ST.deleteStage(s, 'stg_aaaaaaaa');
  const sent = copy(s.dirty);
  const saved = savedOf(s);
  s.accept(s.base); // "discard" while the save is in flight
  s.accept(saved, sent);
  const back = P.getAt(s.working, 'stage:stg_aaaaaaaa');
  assert.ok(back && P.findItem(s.working, 'itm_one00001'));
  assert.deepStrictEqual(P.getAt(s.working, 'stage:stg_bbbbbbbb').def.dependsOn, [{ stageId: 'stg_aaaaaaaa', mode: 'warn' }]);
  assert.deepStrictEqual(s.dirtyPaths().sort(), ['item:itm_one00001', 'stage:stg_aaaaaaaa', 'stage:stg_bbbbbbbb.def']);
});

// ---------- 4. mixed stage/field dependency cycles ----------
function mixedTemplate() {
  const tpl = T.newTemplate({ name: 'בדיקה' }, DANA, T0, { id: 'tpl_test0001' });
  const a = T.newStage({ title: 'א', order: 10 }, DANA, T0, { id: 'stg_aaaaaaaa' });
  const b = T.newStage({ title: 'ב', order: 20 }, DANA, T0, { id: 'stg_bbbbbbbb' });
  a.items.push(T.newItem('task', { label: 'בא', order: 10 }, DANA, T0, { id: 'itm_one00001' }));
  b.items.push(T.newItem('task', { label: 'בב', order: 10 }, DANA, T0, { id: 'itm_two00001' }));
  tpl.stages.push(a, b);
  return tpl;
}

test('dependency candidates: a stage may not depend on a stage holding a field that waits for one of its own fields', () => {
  const tpl = mixedTemplate();
  tpl.stages[1].items[0].def.dependsOn = [{ itemId: 'itm_one00001', mode: 'block' }];
  assert.deepStrictEqual(ST.stageCandidates(tpl, 'stg_aaaaaaaa').map((x) => x.id), []);
});

test('dependency candidates: a field may not depend on a field whose stage waits for its stage', () => {
  const tpl = mixedTemplate();
  tpl.stages[0].def.dependsOn = [{ stageId: 'stg_bbbbbbbb', mode: 'block' }];
  assert.deepStrictEqual(ST.itemCandidates(tpl, 'itm_two00001').map((x) => x.id), []);
  assert.deepStrictEqual(ST.itemCandidates(tpl, 'itm_new00001', 'stg_bbbbbbbb').map((x) => x.id), ['itm_two00001'], 'a field not added yet is judged by the stage it goes into');
});

// ---------- 6. findDuplicate ----------
test('findDuplicate skips a readable file that lacks the product or number', () => {
  const good = makeVersionDoc();
  const entries = [{ file: 'a.json', state: 'ok', doc: { meta: {} } }, { file: 'b.json', state: 'ok', doc: {} }, { file: 'c.json', state: 'ok', doc: good }];
  assert.strictEqual(V.findDuplicate(entries, 'prd_a1b2c3d4', '4.2.0'), 'c.json');
});

// ---------- 7. completed stage ----------
const doneTask = (id) => item(id, 'task', id, { requirement: 'block' });
const finish = (doc, id) => { P.findItem(doc, id).item.value.data = { done: true }; return doc; };

test('completedStage: next follows def.order and a stage without counted fields does not block "all done"', () => {
  const doc = makeVersionDoc();
  doc.stages = [
    stage('stg_cccccccc', 'אחרון', [doneTask('itm_c0000001')], { order: 30 }),
    stage('stg_aaaaaaaa', 'ראשון', [doneTask('itm_a0000001')], { order: 10 }),
    stage('stg_bbbbbbbb', 'אמצעי', [doneTask('itm_b0000001')], { order: 20 })
  ];
  const first = VE.completedStage(doc, finish(copy(doc), 'itm_a0000001'));
  assert.strictEqual(first.next.id, 'stg_bbbbbbbb');
  doc.stages = [stage('stg_aaaaaaaa', 'ראשון', [doneTask('itm_a0000001')], { order: 10 }), stage('stg_bbbbbbbb', 'בלי שדות', [], { order: 20 })];
  assert.strictEqual(VE.completedStage(doc, finish(copy(doc), 'itm_a0000001')).allDone, true);
});

// ---------- 8. rename system ----------
test('renameProduct refuses the name of another system (trimmed, ignoring case) and accepts its own', () => {
  const settings = SET.defaultSettings(DANA, T0);
  settings.products.list = [{ id: 'prd_a1b2c3d4', name: 'Billing', hidden: false }, { id: 'prd_bbbbbbbb', name: 'Core', hidden: false }];
  assert.strictEqual(SET.renameProduct(settings, 'prd_bbbbbbbb', ' billing ').error, 'duplicate');
  assert.strictEqual(SET.renameProduct(settings, 'prd_bbbbbbbb', 'CORE').ok, true);
});

// ---------- 9. progress rounding ----------
test('progress is 100% only when every counted field is done', () => {
  const items = [];
  for (let i = 0; i < 200; i++) { const it = item('itm_' + String(i).padStart(8, '0'), 'task', 't', { requirement: 'warn' }); if (i < 199) it.value.data = { done: true }; items.push(it); }
  const st = stage('stg_aaaaaaaa', 'א', items);
  assert.strictEqual(C.stageProgress(st).percent, 99);
  items[199].value.data = { done: true };
  assert.strictEqual(C.stageProgress(st).percent, 100);
});

// ---------- 10. CSV status ----------
test('the dashboard CSV exports the Hebrew status', () => {
  assert.deepStrictEqual(D.dashboardCsvRows([{ status: 'development' }, { status: 'on_hold' }, { status: 'released' }]).map((r) => r.status), ['פעיל', 'מושהה', 'שוחרר']);
});

// ---------- 11. hidden checklist entries ----------
test('a hidden checklist entry is neither exported nor counted as filled', () => {
  const it = item('itm_chk00001', 'checklist', 'S', { config: { entries: [{ id: 'ent_a', label: 'גלוי' }, { id: 'ent_b', label: 'מוסתר', hidden: true }] } });
  it.value.entries = { ent_b: E.newElement({ data: { checked: true } }, DANA, T0) };
  assert.strictEqual(FT.isFilled(it), false);
  assert.strictEqual(FT.csvValue(it, { roleName: (x) => x, userName: (x) => x }).indexOf('מוסתר'), -1);
});

// ---------- 14. on hold ----------
const lateDoc = (status) => {
  const doc = makeVersionDoc();
  doc.meta.status.value = status;
  doc.meta.plannedRelease.value = '2026-01-01';
  doc.stages[0].def.targetDate = '2026-01-01';
  return doc;
};
const ctxOf = (more) => Object.assign({ productName: () => 'מ', userName: (x) => x }, more || {});
const NOW = '2026-12-01T10:00:00.000Z';

test('an on-hold version is active but never late: no health, alerts, attention or overdue task', () => {
  const late = D.buildDashboard([{ file: 'a.json', state: 'ok', doc: lateDoc('development') }], ctxOf(), NOW).rows[0];
  assert.ok(late.alerts.length > 0 && DV.needsAttention(late, NOW));
  const held = D.buildDashboard([{ file: 'a.json', state: 'ok', doc: lateDoc('on_hold') }], ctxOf(), NOW).rows[0];
  assert.deepStrictEqual(held.alerts.filter((a) => a !== 'שדה חסום'), []);
  assert.strictEqual(DV.needsAttention(held, NOW), false);
  assert.strictEqual(DV.healthOf(held, NOW) === 'late', false);
  assert.strictEqual(C.isActiveStatus(held.status), true);
  // a field task of the late stage: overdue on a running version, not on a held one
  const mine = (status) => { const d = lateDoc(status); d.team = { ['dev:' + DANA.id]: E.newElement({ hidden: false }, DANA, T0) }; return D.myTasks([d], DANA, NOW, {}); };
  assert.ok(mine('development').some((t) => t.overdue));
  assert.ok(mine('on_hold').length > 0 && mine('on_hold').every((t) => !t.overdue), JSON.stringify(mine('on_hold')));
});

test('the passed planned date of an on-hold version is not worded as late', () => {
  assert.strictEqual(F.versionDueText('on_hold', '2026-01-01', '2026-12-01'), '');
  assert.ok(F.versionDueText('development', '2026-01-01', '2026-12-01').length > 0);
});

// ---------- 15. unstaffed by hidden / inactive users ----------
test('a position held only by hidden or inactive users is unstaffed on the dashboard and in the manager\'s tasks; without user data nothing changes', () => {
  const doc = makeVersionDoc();
  doc.team = { 'dev:usr_gone0001': E.newElement({ hidden: false }, DANA, T0), 'qa:usr_wait0001': E.newElement({ hidden: false }, DANA, T0), 'dba:usr_nobody01': E.newElement({ hidden: false }, DANA, T0) };
  doc.managers = { [DANA.id]: E.newElement({ hidden: false }, DANA, T0) };
  const usersDoc = { users: { usr_gone0001: { hidden: true }, usr_wait0001: { status: 'pending' } } };
  const active = U.activeCheck(usersDoc);
  const row = (isActiveUser) => D.buildDashboard([{ file: 'a.json', state: 'ok', doc }], ctxOf({ isActiveUser }), NOW).rows[0];
  assert.strictEqual(row(undefined).unstaffed, 0);
  assert.strictEqual(row(U.activeCheck(null)).unstaffed, 0);
  assert.strictEqual(row(active).unstaffed, 2); // an id that is not in users.json at all is not judged
  const staff = D.myTasks([doc], DANA, NOW, { isActiveUser: active });
  assert.deepStrictEqual(staff.map((t) => t.positionId), ['dev', 'qa']);
  assert.ok(doc.team['dev:usr_gone0001'], 'the assignment is not removed');
});
