// A version taken through the MCP server's stage-4 tools opens in the page (docs/MCP_STAGE4_PLAN.md §4): the golden file server/tests/parity/mcp-golden/versions/sample-lifecycle-version.json (written by the C# GoldenLifecycleTests, with sample-lifecycle-gate.json holding get_release_gate's answer on it) classifies ok, reads as released, shows the details, target date and rules the tools wrote, gets the same release gate from the page's own rules.releaseGate, and the page would offer only the way back to active.
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('./helpers/harness.js');
const SCHEMA = require('../js/core/schema.js');
const C = require('../js/model/compute.js');
const R = require('../js/model/rules.js');
const V = require('../js/model/versions.js');
const S = require('../js/core/session.js');
const { DANA, T1 } = require('./helpers/fixtures.js');

const DIR = path.join(__dirname, '..', 'server', 'tests', 'parity', 'mcp-golden', 'versions');
const text = fs.readFileSync(path.join(DIR, 'sample-lifecycle-version.json'), 'utf8');
const gate = JSON.parse(fs.readFileSync(path.join(DIR, 'sample-lifecycle-gate.json'), 'utf8'));

test('mcp lifecycle version: schema ok, released, with the details the tools wrote', () => {
  const res = SCHEMA.classify(text, SCHEMA.maxVersionFor('versions/x.json'));
  assert.strictEqual(res.state, 'ok', res.error);
  const doc = JSON.parse(text);
  assert.strictEqual(C.lifecycleOf(doc.meta.status.value), 'released');
  assert.strictEqual(C.isActiveStatus(doc.meta.status.value), false);
  assert.strictEqual(doc.meta.name.value, 'גבייה 9.0 (שוחררה)');
  assert.strictEqual(doc.meta.plannedRelease.value, '2026-12-24');
  assert.strictEqual(doc.rules.releaseGate, 'enforce');
  assert.strictEqual(C.stageTarget(doc.stages[0]), '2026-12-20');
  assert.deepStrictEqual(doc.meta.status.history.map((h) => h.value.value), ['planning', 'on_hold', 'planning']);
  assert.strictEqual(doc.meta.status.note, 'גרסה מוכנה');
});

test('mcp lifecycle version: the page computes the release gate get_release_gate returned', () => {
  const doc = JSON.parse(text);
  const pageGate = R.releaseGate(doc);
  assert.strictEqual(pageGate.mode, gate.mode);
  assert.strictEqual(pageGate.allowed, gate.allowed);
  assert.strictEqual(pageGate.needsConfirm, gate.needsConfirm);
  const shape = (e) => ({ stageId: e.stageId, stage: e.stageTitle, fieldId: e.itemId, label: e.label, requirement: e.requirement });
  const toolShape = (e) => ({ stageId: e.stageId, stage: e.stage, fieldId: e.fieldId, label: e.label, requirement: e.requirement });
  assert.deepStrictEqual(pageGate.blockers.map(shape), gate.blockers.map(toolShape));
  assert.deepStrictEqual(pageGate.warnings.map(shape), gate.warnings.map(toolShape));
  assert.ok(gate.warnings.length > 5, 'the release went over warnings');
});

test('mcp lifecycle version: the page offers only the way back to active, and takes it', () => {
  const doc = JSON.parse(text);
  assert.deepStrictEqual(C.lifecycleMoves(doc.meta.status.value).map((m) => m.id), ['reactivate']);
  const session = S.createSession(doc, { actor: DANA, now: () => T1 });
  assert.strictEqual(V.changeStatus(session, C.ACTIVE_VALUE).ok, true);
  assert.strictEqual(C.lifecycleOf(session.working.meta.status.value), 'active');
});
