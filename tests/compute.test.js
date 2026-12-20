// Tests for js/model/compute.js: complete/blocked/overdue per field, stage state, version progress and alerts, date helpers.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const C = require('../js/model/compute.js');
const E = require('../js/core/elements.js');
const P = require('../js/core/paths.js');
const { DANA, T0, makeVersionDoc, item } = require('./helpers/fixtures.js');

const NOW = '2026-12-01T12:00:00.000Z';

/** Sets value content of an item in a doc (test-side shortcut). */
function setValue(doc, itemId, content, entries) {
  const f = P.findItem(doc, itemId);
  f.item.value = Object.assign(E.newElement(Object.assign({ data: {}, na: null, dueDate: null }, content), DANA, T0), entries ? { entries } : {});
}
const setTarget = (doc, stageIdx, targetDate) => {
  const s = doc.stages[stageIdx];
  s.def = E.applyChange(s.def, Object.assign(E.contentOf(s.def), { targetDate }), DANA, T0, '');
};
const setDef = (doc, itemId, patch) => {
  const f = P.findItem(doc, itemId);
  f.item.def = E.applyChange(f.item.def, Object.assign(E.contentOf(f.item.def), patch), DANA, T0, '');
};

test('todayStr and addDays do plain calendar arithmetic', () => {
  assert.strictEqual(C.todayStr(new Date(2026, 11, 1, 12, 0, 0)), '2026-12-01');
  assert.strictEqual(C.addDays('2026-12-20', -14), '2026-12-06');
  assert.strictEqual(C.addDays('2026-12-30', 3), '2027-01-02');
  assert.strictEqual(C.addDays('2026-03-01', -1), '2026-02-28');
});

test('item complete follows the type; NA with a reason counts as complete when allowed', () => {
  const doc = makeVersionDoc();
  assert.strictEqual(C.isItemComplete(P.findItem(doc, 'itm_task0001').item), false);
  setValue(doc, 'itm_task0001', { data: { done: true } });
  assert.strictEqual(C.isItemComplete(P.findItem(doc, 'itm_task0001').item), true);
  setValue(doc, 'itm_text0001', { na: { reason: 'אין' } });
  assert.strictEqual(C.isItemComplete(P.findItem(doc, 'itm_text0001').item), false);
  setDef(doc, 'itm_text0001', { allowNA: true });
  assert.strictEqual(C.isItemComplete(P.findItem(doc, 'itm_text0001').item), true);
  setValue(doc, 'itm_text0001', { na: { reason: '  ' } });
  assert.strictEqual(C.isItemComplete(P.findItem(doc, 'itm_text0001').item), false);
});

test('item blocked: blocked status, rejected approval, no_go vote', () => {
  const doc = makeVersionDoc();
  setValue(doc, 'itm_appr0001', { data: { decision: 'rejected' } });
  assert.strictEqual(C.isItemBlocked(P.findItem(doc, 'itm_appr0001').item), true);
  setValue(doc, 'itm_gng00001', {}, { qa: E.newElement({ data: { vote: 'no_go' } }, DANA, T0) });
  assert.strictEqual(C.isItemBlocked(P.findItem(doc, 'itm_gng00001').item), true);
});

test('a not-relevant mark never counts on a decision counted per position (go/no-go, approval of kind "all"): the field stays blocked and incomplete', () => {
  const doc = makeVersionDoc();
  setDef(doc, 'itm_gng00001', { allowNA: true });
  setValue(doc, 'itm_gng00001', { na: { reason: 'לא רלוונטי' } }, { qa: E.newElement({ data: { vote: 'no_go' } }, DANA, T0) });
  const gng = P.findItem(doc, 'itm_gng00001').item;
  assert.strictEqual(C.hasValidNA(gng), false);
  assert.strictEqual(C.isItemBlocked(gng), true, 'the no_go vote still blocks');
  assert.strictEqual(C.isItemComplete(gng), false);
  setDef(doc, 'itm_appr0001', { allowNA: true, config: { approvalMode: 'all', requireCommentOnReject: true } });
  setValue(doc, 'itm_appr0001', { na: { reason: 'לא רלוונטי' } }, { qa: E.newElement({ data: { decision: 'rejected', comment: 'x' } }, DANA, T0) });
  const all = P.findItem(doc, 'itm_appr0001').item;
  assert.strictEqual(C.isItemBlocked(all), true);
  assert.strictEqual(C.isItemComplete(all), false);
  setDef(doc, 'itm_appr0001', { config: { approvalMode: 'any' } });
  assert.strictEqual(C.hasValidNA(P.findItem(doc, 'itm_appr0001').item), true, 'a plain approval still honours NA');
});

test('stage overdue: a past targetDate and the stage is not done; today is not late; a done or hidden stage never is; a malformed date is ignored', () => {
  const doc = makeVersionDoc();
  const st = () => doc.stages[0];
  setTarget(doc, 0, '2026-11-30');
  assert.strictEqual(C.isStageOverdue(st(), NOW), true);
  setTarget(doc, 0, '2026-12-01');
  assert.strictEqual(C.isStageOverdue(st(), NOW), false);
  setTarget(doc, 0, 'soon');
  assert.strictEqual(C.stageTarget(st()), null);
  assert.strictEqual(C.isStageOverdue(st(), NOW), false);
  setTarget(doc, 0, '2026-11-01');
  assert.strictEqual(C.stageTarget(st()), '2026-11-01');
  setDef(doc, 'itm_task0001', { requirement: 'block' });
  setValue(doc, 'itm_task0001', { data: { done: true } });
  doc.stages[0].items.filter((i) => i.id !== 'itm_task0001').forEach((i) => setDef(doc, i.id, { hidden: true }));
  assert.strictEqual(C.stageState(st()), 'done');
  assert.strictEqual(C.isStageOverdue(st(), NOW), false, 'a done stage is not late');
  setTarget(doc, 0, null);
  assert.strictEqual(C.stageTarget(st()), null);
  const old = P.findItem(doc, 'itm_text0001');
  setValue(doc, 'itm_text0001', { dueDate: '2020-01-01' });
  assert.strictEqual(C.versionState(doc, NOW).overdueStages.length, 0, 'an old field dueDate key is ignored');
  assert.ok(old);
});

test('isCounted: visible value items that are block or warn only', () => {
  const doc = makeVersionDoc();
  assert.strictEqual(C.isCounted(P.findItem(doc, 'itm_task0001').item), true);
  setDef(doc, 'itm_task0001', { requirement: 'optional' });
  assert.strictEqual(C.isCounted(P.findItem(doc, 'itm_task0001').item), false);
  setDef(doc, 'itm_task0001', { requirement: 'block', hidden: true });
  assert.strictEqual(C.isCounted(P.findItem(doc, 'itm_task0001').item), false);
  assert.strictEqual(C.isCounted(item('itm_h0000001', 'heading', 'h', { requirement: 'block' })), false);
});

test('stage state: not_started, in_progress, done, blocked, hidden', () => {
  const doc = makeVersionDoc();
  const stage = () => P.findStage(doc, 'stg_aaaaaaaa');
  assert.strictEqual(C.stageState(stage()), 'not_started');
  setValue(doc, 'itm_task0001', { data: { done: true } });
  assert.strictEqual(C.stageState(stage()), 'in_progress');
  setValue(doc, 'itm_text0001', { data: { text: 'main' } });
  setValue(doc, 'itm_appr0001', { data: { decision: 'approved' } });
  assert.strictEqual(C.stageState(stage()), 'done');
  setValue(doc, 'itm_appr0001', { data: { decision: 'rejected' } });
  assert.strictEqual(C.stageState(stage()), 'blocked');
  setDef(doc, 'itm_appr0001', { hidden: true });
  setValue(doc, 'itm_appr0001', { data: { decision: 'rejected' } });
  assert.strictEqual(C.stageState(stage()), 'done');
  const s = stage();
  s.def = E.applyChange(s.def, Object.assign(E.contentOf(s.def), { hidden: true }), DANA, T0, '');
  assert.strictEqual(C.stageState(s), 'hidden');
});

test('a stage without any block/warn field is never done', () => {
  const doc = makeVersionDoc();
  ['itm_task0001', 'itm_text0001', 'itm_appr0001'].forEach((id) => setDef(doc, id, { requirement: 'optional' }));
  setValue(doc, 'itm_task0001', { data: { done: true } });
  assert.strictEqual(C.stageState(P.findStage(doc, 'stg_aaaaaaaa')), 'in_progress');
});

test('optional and hidden fields do not hold back a stage from done', () => {
  const doc = makeVersionDoc();
  setDef(doc, 'itm_text0001', { requirement: 'optional' });
  setValue(doc, 'itm_task0001', { data: { done: true } });
  setValue(doc, 'itm_appr0001', { data: { decision: 'approved' } });
  assert.strictEqual(C.stageState(P.findStage(doc, 'stg_aaaaaaaa')), 'done');
});

test('version progress counts visible block/warn fields of visible stages', () => {
  const doc = makeVersionDoc();
  assert.deepStrictEqual(C.versionProgress(doc), { done: 0, total: 5, percent: 0 });
  setValue(doc, 'itm_task0001', { data: { done: true } });
  setValue(doc, 'itm_text0001', { data: { text: 'x' } });
  assert.deepStrictEqual(C.versionProgress(doc), { done: 2, total: 5, percent: 40 });
});

test('progress ignores optional fields, hidden fields and hidden stages', () => {
  const doc = makeVersionDoc();
  setDef(doc, 'itm_text0001', { requirement: 'optional' });
  setDef(doc, 'itm_appr0001', { hidden: true });
  assert.strictEqual(C.versionProgress(doc).total, 3);
  const s = P.findStage(doc, 'stg_bbbbbbbb');
  s.def = E.applyChange(s.def, Object.assign(E.contentOf(s.def), { hidden: true }), DANA, T0, '');
  assert.deepStrictEqual(C.versionProgress(doc), { done: 0, total: 1, percent: 0 });
});

test('progress of a version with nothing countable is 0 percent', () => {
  const doc = makeVersionDoc();
  doc.stages = [];
  assert.deepStrictEqual(C.versionProgress(doc), { done: 0, total: 0, percent: 0 });
});

test('versionState reports blocked fields, late stages and a passed planned date', () => {
  const doc = makeVersionDoc();
  setValue(doc, 'itm_appr0001', { data: { decision: 'rejected' } });
  setTarget(doc, 0, '2026-11-01');
  const st = C.versionState(doc, NOW);
  assert.deepStrictEqual(st.blockedItems.map((b) => b.itemId), ['itm_appr0001']);
  assert.deepStrictEqual(st.overdueStages.map((b) => b.stageId), ['stg_aaaaaaaa']);
  assert.strictEqual(st.pastDue, false);
  assert.strictEqual(st.hasAlert, true);
  assert.deepStrictEqual(st.stages.map((s) => s.state), ['blocked', 'not_started']);
  doc.meta.plannedRelease = E.applyChange(doc.meta.plannedRelease, { value: '2026-11-30' }, DANA, T0, '');
  assert.strictEqual(C.versionState(doc, NOW).pastDue, true);
  doc.meta.status = E.applyChange(doc.meta.status, { value: 'released' }, DANA, T0, '');
  assert.strictEqual(C.versionState(doc, NOW).pastDue, false);
});

test('versionState of a clean version has no alert', () => {
  const st = C.versionState(makeVersionDoc(), NOW);
  assert.strictEqual(st.hasAlert, false);
  assert.strictEqual(st.progress.percent, 0);
});

test('isActiveStatus: everything except released and cancelled', () => {
  ['planning', 'development', 'testing', 'ready', 'on_hold'].forEach((s) => assert.strictEqual(C.isActiveStatus(s), true, s));
  ['released', 'cancelled'].forEach((s) => assert.strictEqual(C.isActiveStatus(s), false, s));
});

test('visibleStages and stageForNow follow def.order, not stored order (QA 2026-12-14 item 2)', () => {
  const doc = makeVersionDoc();
  const [a, b] = doc.stages.map((s) => s.id);
  assert.deepStrictEqual(C.visibleStages(doc).map((s) => s.id), [a, b]);
  doc.stages.forEach((s) => { s.def = E.applyChange(s.def, Object.assign(E.contentOf(s.def), { order: s.id === a ? 20 : 10 }), DANA, T0, ''); });
  assert.deepStrictEqual(C.visibleStages(doc).map((s) => s.id), [b, a], 'sorted by def.order');
  assert.deepStrictEqual(doc.stages.map((s) => s.id), [a, b], 'stored order untouched');
  const now = C.stageForNow(doc);
  assert.strictEqual(now.id, b, 'the first stage by order is current');
  assert.strictEqual(now.index, 1);
});

test('visibleStages is stable for equal or missing order', () => {
  const doc = { stages: [{ id: 's1', def: { order: 10 } }, { id: 's2', def: {} }, { id: 's3', def: { order: 10 } }, { id: 's4', def: { order: 5 } }] };
  const ids = C.visibleStages(doc).map((s) => s.id);
  assert.ok(ids.indexOf('s4') < ids.indexOf('s1'));
  assert.deepStrictEqual(ids, ['s4', 's1', 's3', 's2'], 'equal keeps stored order, missing last');
});

test('lifecycleMoves: the "⋯" menu moves by stored status (SPEC 5.4), old and unknown values are active', () => {
  const ids = (s) => C.lifecycleMoves(s).map((m) => m.id + '>' + m.to + ':' + m.perm);
  ['planning', 'development', 'testing', 'ready', 'whatever', undefined].forEach((s) => assert.deepStrictEqual(ids(s), ['release>released:release', 'hold>on_hold:status', 'cancel>cancelled:status'], String(s)));
  assert.deepStrictEqual(ids('on_hold'), ['resume>planning:status', 'cancel>cancelled:status']);
  assert.deepStrictEqual(ids('released'), ['reactivate>planning:status']);
  assert.deepStrictEqual(ids('cancelled'), ['reactivate>planning:status']);
});
