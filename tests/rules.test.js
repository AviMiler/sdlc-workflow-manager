// Tests for js/model/rules.js: enforcement rules, release gate, status-change check, stage/field dependencies.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const R = require('../js/model/rules.js');
const E = require('../js/core/elements.js');
const P = require('../js/core/paths.js');
const { DANA, T0, makeVersionDoc } = require('./helpers/fixtures.js');

function setValue(doc, itemId, content) {
  const f = P.findItem(doc, itemId);
  f.item.value = E.newElement(Object.assign({ data: {}, na: null, dueDate: null, assignee: null }, content), DANA, T0);
}
function setDef(doc, itemId, patch) {
  const f = P.findItem(doc, itemId);
  f.item.def = E.applyChange(f.item.def, Object.assign(E.contentOf(f.item.def), patch), DANA, T0, '');
}
function setRules(doc, patch) {
  doc.rules = E.applyChange(doc.rules, Object.assign(E.contentOf(doc.rules), patch), DANA, T0, '');
}
function setStageDef(doc, stageId, patch) {
  const s = P.findStage(doc, stageId);
  s.def = E.applyChange(s.def, Object.assign(E.contentOf(s.def), patch), DANA, T0, '');
}
const ids = (list) => list.map((x) => x.itemId).sort();

test('defaults: gate warn and note-on-override true', () => {
  assert.deepStrictEqual(R.DEFAULT_RULES, { releaseGate: 'warn', requireNoteOnOverride: true });
});

test('validateRules accepts defaults and rejects unknown gate values', () => {
  assert.strictEqual(R.validateRules(R.DEFAULT_RULES).ok, true);
  assert.strictEqual(R.validateRules({ releaseGate: 'strict', requireNoteOnOverride: true }).ok, false);
  assert.strictEqual(R.validateRules({ releaseGate: 'off', requireNoteOnOverride: 'yes' }).ok, false);
});

test('gate enforce: incomplete block fields block, incomplete warn fields only warn', () => {
  const doc = makeVersionDoc();
  setRules(doc, { releaseGate: 'enforce' });
  const g = R.releaseGate(doc);
  assert.strictEqual(g.allowed, false);
  assert.deepStrictEqual(ids(g.blockers), ['itm_appr0001', 'itm_gng00001', 'itm_task0001']);
  assert.deepStrictEqual(ids(g.warnings), ['itm_chk00001', 'itm_text0001']);
  assert.strictEqual(g.blockers[0].label.length > 0, true);
});

test('gate enforce passes (with warnings) once all block fields are complete', () => {
  const doc = makeVersionDoc();
  setRules(doc, { releaseGate: 'enforce' });
  setValue(doc, 'itm_task0001', { data: { done: true } });
  setValue(doc, 'itm_appr0001', { data: { decision: 'approved' } });
  const f = P.findItem(doc, 'itm_gng00001').item;
  f.value = Object.assign(f.value, { entries: { qa: E.newElement({ data: { vote: 'go' } }, DANA, T0), dba: E.newElement({ data: { vote: 'go' } }, DANA, T0) } });
  const g = R.releaseGate(doc);
  assert.strictEqual(g.allowed, true);
  assert.deepStrictEqual(g.blockers, []);
  assert.deepStrictEqual(ids(g.warnings), ['itm_chk00001', 'itm_text0001']);
  assert.strictEqual(g.needsConfirm, true);
});

test('gate warn: never blocks, lists every incomplete block/warn field as a warning', () => {
  const doc = makeVersionDoc();
  const g = R.releaseGate(doc);
  assert.strictEqual(g.mode, 'warn');
  assert.strictEqual(g.allowed, true);
  assert.deepStrictEqual(g.blockers, []);
  assert.strictEqual(g.warnings.length, 5);
  assert.strictEqual(g.needsConfirm, true);
});

test('gate off: nothing is reported', () => {
  const doc = makeVersionDoc();
  setRules(doc, { releaseGate: 'off' });
  const g = R.releaseGate(doc);
  assert.deepStrictEqual({ allowed: g.allowed, blockers: g.blockers, warnings: g.warnings, needsConfirm: g.needsConfirm }, { allowed: true, blockers: [], warnings: [], needsConfirm: false });
});

test('gate ignores optional fields, hidden fields and hidden stages', () => {
  const doc = makeVersionDoc();
  setRules(doc, { releaseGate: 'enforce' });
  setDef(doc, 'itm_task0001', { requirement: 'optional' });
  setDef(doc, 'itm_appr0001', { hidden: true });
  setStageDef(doc, 'stg_bbbbbbbb', { hidden: true });
  const g = R.releaseGate(doc);
  assert.strictEqual(g.allowed, true);
  assert.deepStrictEqual(ids(g.warnings), ['itm_text0001']);
});

test('gate counts NA-with-reason as complete', () => {
  const doc = makeVersionDoc();
  setRules(doc, { releaseGate: 'enforce' });
  setDef(doc, 'itm_task0001', { allowNA: true });
  setValue(doc, 'itm_task0001', { na: { reason: 'לא נדרש' } });
  assert.ok(!ids(R.releaseGate(doc).blockers).includes('itm_task0001'));
});

test('changing a field requirement changes the gate result', () => {
  const doc = makeVersionDoc();
  setRules(doc, { releaseGate: 'enforce' });
  assert.ok(ids(R.releaseGate(doc).blockers).includes('itm_task0001'));
  setDef(doc, 'itm_task0001', { requirement: 'warn' });
  assert.ok(!ids(R.releaseGate(doc).blockers).includes('itm_task0001'));
  assert.ok(ids(R.releaseGate(doc).warnings).includes('itm_task0001'));
  setDef(doc, 'itm_task0001', { requirement: 'optional' });
  assert.ok(!ids(R.releaseGate(doc).warnings).includes('itm_task0001'));
});

test('checkStatusChange only gates the move to released', () => {
  const doc = makeVersionDoc();
  setRules(doc, { releaseGate: 'enforce' });
  assert.strictEqual(R.checkStatusChange(doc, 'testing').allowed, true);
  assert.strictEqual(R.checkStatusChange(doc, 'testing').needsConfirm, false);
  assert.strictEqual(R.checkStatusChange(doc, 'cancelled').allowed, true);
  const r = R.checkStatusChange(doc, 'released');
  assert.strictEqual(r.allowed, false);
  assert.ok(r.blockers.length > 0);
});

test('stage dependency warn: unmet is a warning and does not lock', () => {
  const doc = makeVersionDoc();
  const d = R.stageDependencies(doc, 'stg_bbbbbbbb');
  assert.strictEqual(d.locked, false);
  assert.deepStrictEqual(d.warnings.map((w) => w.stageId), ['stg_aaaaaaaa']);
  assert.deepStrictEqual(d.blocks, []);
});

test('stage dependency block: unmet locks editing until the earlier stage is done', () => {
  const doc = makeVersionDoc();
  setStageDef(doc, 'stg_bbbbbbbb', { dependsOn: [{ stageId: 'stg_aaaaaaaa', mode: 'block' }] });
  assert.strictEqual(R.stageDependencies(doc, 'stg_bbbbbbbb').locked, true);
  setValue(doc, 'itm_task0001', { data: { done: true } });
  setValue(doc, 'itm_text0001', { data: { text: 'x' } });
  setValue(doc, 'itm_appr0001', { data: { decision: 'approved' } });
  assert.strictEqual(R.stageDependencies(doc, 'stg_bbbbbbbb').locked, false);
});

test('a dependency on a hidden stage or a stage with no required fields counts as met', () => {
  const doc = makeVersionDoc();
  setStageDef(doc, 'stg_bbbbbbbb', { dependsOn: [{ stageId: 'stg_aaaaaaaa', mode: 'block' }] });
  setStageDef(doc, 'stg_aaaaaaaa', { hidden: true });
  assert.strictEqual(R.stageDependencies(doc, 'stg_bbbbbbbb').locked, false);
  setStageDef(doc, 'stg_aaaaaaaa', { hidden: false });
  ['itm_task0001', 'itm_text0001', 'itm_appr0001'].forEach((id) => setDef(doc, id, { requirement: 'optional' }));
  assert.strictEqual(R.stageDependencies(doc, 'stg_bbbbbbbb').locked, false);
});

test('field dependency block: locks the field until the other field is complete', () => {
  const doc = makeVersionDoc();
  setDef(doc, 'itm_text0001', { dependsOn: [{ itemId: 'itm_task0001', mode: 'block' }] });
  assert.strictEqual(R.itemEditState(doc, 'itm_text0001').locked, true);
  setValue(doc, 'itm_task0001', { data: { done: true } });
  assert.strictEqual(R.itemEditState(doc, 'itm_text0001').locked, false);
});

test('field dependency warn: warns without locking', () => {
  const doc = makeVersionDoc();
  setDef(doc, 'itm_text0001', { dependsOn: [{ itemId: 'itm_task0001', mode: 'warn' }] });
  const s = R.itemEditState(doc, 'itm_text0001');
  assert.strictEqual(s.locked, false);
  assert.deepStrictEqual(s.warnings.map((w) => w.itemId), ['itm_task0001']);
});

test('item edit state inherits a block lock from its stage', () => {
  const doc = makeVersionDoc();
  setStageDef(doc, 'stg_bbbbbbbb', { dependsOn: [{ stageId: 'stg_aaaaaaaa', mode: 'block' }] });
  const s = R.itemEditState(doc, 'itm_chk00001');
  assert.strictEqual(s.locked, true);
  assert.strictEqual(s.blocks[0].stageId, 'stg_aaaaaaaa');
});
