// Tests for compute.stageForNow / versionHealth / healthOfDoc: the dashboard's current stage and health (on time, at risk, late, on hold, neutral when released/cancelled).
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const C = require('../js/model/compute.js');
const E = require('../js/core/elements.js');
const { DANA, T0, T1, item, stage, makeVersionDoc } = require('./helpers/fixtures.js');

const NOW = new Date(2026, 11, 10, 12, 0, 0); // local noon, 2026-12-10

const done = (it) => { it.value = E.applyChange(it.value, { data: { done: true }, na: null, dueDate: null, assignee: null }, DANA, T1, ''); };
const setMeta = (doc, key, value) => { doc.meta[key] = E.applyChange(doc.meta[key], { value }, DANA, T1, ''); };
const hide = (target) => { target.def = E.applyChange(target.def, Object.assign({}, E.contentOf(target.def), { hidden: true }), DANA, T1, ''); };
/** A version with the given stages [id, title, items]; planned far away and status "development" so health is "ok" unless a test says otherwise. */
function mk(stages, meta) {
  const doc = makeVersionDoc();
  doc.stages = stages.map(([id, title, items], i) => stage(id, title, items, { order: 10 * (i + 1) }));
  setMeta(doc, 'plannedRelease', '2027-03-01');
  Object.keys(meta || {}).forEach((k) => setMeta(doc, k, meta[k]));
  return doc;
}
const task = (id, req) => item(id, 'task', id, { requirement: req || 'block' });
const base = { status: 'development', plannedRelease: '2027-03-01', pastDue: false, blockedCount: 0, overdueCount: 0 };
const health = (over) => C.versionHealth(Object.assign({}, base, over), NOW);

// ---------- stageForNow ----------

test('stageForNow picks the first stage that is not done and counts it among the visible ones', () => {
  const a = task('itm_a0000001');
  const doc = mk([['stg_aaaaaaaa', 'פיתוח', [a]], ['stg_bbbbbbbb', 'בדיקות', [task('itm_b0000001')]], ['stg_cccccccc', 'שחרור', [task('itm_c0000001')]]]);
  done(a);
  assert.deepStrictEqual(C.stageForNow(doc), { id: 'stg_bbbbbbbb', title: 'בדיקות', index: 2, total: 3, allDone: false });
});

test('stageForNow is the first stage when nothing is done, and the last one when everything is', () => {
  const a = task('itm_a0000001');
  const b = task('itm_b0000001');
  const doc = mk([['stg_aaaaaaaa', 'פיתוח', [a]], ['stg_bbbbbbbb', 'שחרור', [b]]]);
  assert.strictEqual(C.stageForNow(doc).id, 'stg_aaaaaaaa');
  done(a);
  done(b);
  assert.deepStrictEqual(C.stageForNow(doc), { id: 'stg_bbbbbbbb', title: 'שחרור', index: 2, total: 2, allDone: true });
});

test('stageForNow skips hidden stages and does not count them', () => {
  const doc = mk([['stg_aaaaaaaa', 'פיתוח', [task('itm_a0000001')]], ['stg_bbbbbbbb', 'בדיקות', [task('itm_b0000001')]]]);
  hide(doc.stages[0]);
  assert.deepStrictEqual(C.stageForNow(doc), { id: 'stg_bbbbbbbb', title: 'בדיקות', index: 1, total: 1, allDone: false });
});

test('stageForNow treats a stage with only optional fields, or none, as passed', () => {
  const doc = mk([['stg_aaaaaaaa', 'פיתוח', [task('itm_a0000001', 'optional')]], ['stg_bbbbbbbb', 'ריק', []], ['stg_cccccccc', 'שחרור', [task('itm_c0000001')]]]);
  assert.strictEqual(C.stageForNow(doc).id, 'stg_cccccccc');
  assert.strictEqual(C.stageForNow(doc).index, 3);
});

test('stageForNow: when only optional-only stages remain after the done ones, the last stage is current and all are done', () => {
  const a = task('itm_a0000001');
  const doc = mk([['stg_aaaaaaaa', 'פיתוח', [a]], ['stg_bbbbbbbb', 'תיעוד', [task('itm_b0000001', 'optional')]]]);
  done(a);
  assert.deepStrictEqual(C.stageForNow(doc), { id: 'stg_bbbbbbbb', title: 'תיעוד', index: 2, total: 2, allDone: true });
});

test('stageForNow ignores the details group and returns null without visible stages', () => {
  const doc = mk([['stg_aaaaaaaa', 'פיתוח', [task('itm_a0000001')]]]);
  doc.stages.unshift(stage('stg_vdetails', 'פרטי גירסה', [task('itm_d0000001')], { kind: 'details', order: 1 }));
  assert.deepStrictEqual(C.stageForNow(doc), { id: 'stg_aaaaaaaa', title: 'פיתוח', index: 1, total: 1, allDone: false });
  hide(doc.stages[1]);
  assert.strictEqual(C.stageForNow(doc), null);
  assert.strictEqual(C.stageForNow({ stages: [] }), null);
});

// ---------- versionHealth ----------

test('health is ok for an active version with nothing wrong and a far date', () => {
  assert.strictEqual(health({}), 'ok');
});

test('health is late for a past planned date or an overdue field', () => {
  assert.strictEqual(health({ pastDue: true }), 'late');
  assert.strictEqual(health({ overdueCount: 1 }), 'late');
});

test('health is risk for a blocked field (also a rejected approval or no-go, which count as blocked)', () => {
  assert.strictEqual(health({ blockedCount: 2 }), 'risk');
});

test('late beats risk', () => {
  assert.strictEqual(health({ pastDue: true, blockedCount: 1 }), 'late');
});

test('release within 7 days is risk unless the version is ready; the edges are today and today+7', () => {
  assert.strictEqual(health({ plannedRelease: '2026-12-10' }), 'risk');
  assert.strictEqual(health({ plannedRelease: '2026-12-17' }), 'risk');
  assert.strictEqual(health({ plannedRelease: '2026-12-18' }), 'ok');
  assert.strictEqual(health({ plannedRelease: '2026-12-09', pastDue: true }), 'late');
  assert.strictEqual(health({ plannedRelease: '2026-12-12', status: 'ready' }), 'ok');
  assert.strictEqual(health({ plannedRelease: '2026-12-12', status: 'ready', blockedCount: 1 }), 'risk');
});

test('on hold beats late and risk', () => {
  assert.strictEqual(health({ status: 'on_hold', pastDue: true, blockedCount: 1, overdueCount: 3 }), 'on_hold');
});

test('released and cancelled versions are neutral whatever else holds', () => {
  assert.strictEqual(health({ status: 'released', pastDue: true, blockedCount: 1 }), 'released');
  assert.strictEqual(health({ status: 'cancelled', overdueCount: 1 }), 'cancelled');
});

test('a missing or malformed planned date never makes a version at risk by date', () => {
  assert.strictEqual(health({ plannedRelease: '' }), 'ok');
  assert.strictEqual(health({ plannedRelease: 'soon' }), 'ok');
});

// ---------- healthOfDoc ----------

test('healthOfDoc reads the version state: an overdue field of the details group makes it late', () => {
  const doc = mk([['stg_aaaaaaaa', 'פיתוח', [task('itm_a0000001')]]]);
  assert.strictEqual(C.healthOfDoc(doc, NOW), 'ok');
  const d = item('itm_d0000001', 'task', 'פרט', { requirement: 'block' });
  d.value = E.applyChange(d.value, { data: {}, na: null, dueDate: '2026-12-01', assignee: null }, DANA, T1, '');
  doc.stages.unshift(stage('stg_vdetails', 'פרטי גירסה', [d], { kind: 'details', order: 1 }));
  assert.strictEqual(C.healthOfDoc(doc, NOW), 'late');
});

test('healthOfDoc: a blocked field is risk, a past planned date is late, on hold is on_hold', () => {
  const blocked = item('itm_s0000001', 'status', 'מצב', { requirement: 'block' });
  blocked.value = E.applyChange(blocked.value, { data: { status: 'blocked' }, na: null, dueDate: null, assignee: null }, DANA, T1, '');
  const doc = mk([['stg_aaaaaaaa', 'פיתוח', [blocked]]]);
  assert.strictEqual(C.healthOfDoc(doc, NOW), 'risk');
  setMeta(doc, 'plannedRelease', '2026-12-01');
  assert.strictEqual(C.healthOfDoc(doc, NOW), 'late');
  setMeta(doc, 'status', 'on_hold');
  assert.strictEqual(C.healthOfDoc(doc, NOW), 'on_hold');
  setMeta(doc, 'status', 'released');
  assert.strictEqual(C.healthOfDoc(doc, NOW), 'released');
});

// ---------- versions.summarize ----------

test('summarize carries health, the current stage and the distinct visible team users', () => {
  const V = require('../js/model/versions.js');
  const doc = mk([['stg_aaaaaaaa', 'פיתוח', [task('itm_a0000001')]], ['stg_bbbbbbbb', 'בדיקות', [item('itm_b0000001', 'task', 'ב', { requirement: 'block', performers: ['dba'] })]]]);
  const mkTeam = (key, hidden) => { doc.team[key] = E.newElement({ hidden: !!hidden }, DANA, T0); };
  mkTeam('dev:usr_aaaaaaaa');
  mkTeam('qa:usr_aaaaaaaa');
  mkTeam('qa:usr_bbbbbbbb');
  mkTeam('dba:usr_cccccccc', true);
  mkTeam('qa:usr_bbbbbbbb');
  const row = V.summarize(doc, { productName: (id) => id, userName: (id) => id }, NOW);
  assert.strictEqual(row.health, 'ok');
  assert.deepStrictEqual(row.currentStage, { id: 'stg_aaaaaaaa', title: 'פיתוח', index: 1, total: 2, allDone: false });
  assert.deepStrictEqual(row.teamUserIds, ['usr_aaaaaaaa', 'usr_bbbbbbbb']);
  assert.deepStrictEqual(row.unstaffedPositions, ['dba']);
  assert.strictEqual(row.unstaffed, 1);
  setMeta(doc, 'status', 'on_hold');
  assert.strictEqual(V.summarize(doc, { productName: (id) => id, userName: (id) => id }, NOW).health, 'on_hold');
});
