// A component library written through the MCP server's stage-6a tools opens in the page (docs/MCP_STAGE6A_PLAN.md §4): the golden files in server/tests/parity/mcp-golden/components (written by the C# GoldenComponentTests, with sample-view.json holding get_component_definition and list_environments on them) classify ok; the page's own model (componentLibrary.normalize / environmentsOf) reads the same parts in the same order; the files pass the storage authorizer's whole-document and per-path content checks as a components.manage save; and a saved status / column / option is never dropped.
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('./helpers/harness.js');
const SCHEMA = require('../js/core/schema.js');
const CL = require('../js/model/componentLibrary.js');
const RQ = require('../js/model/permissionsRequired.js');

const DIR = path.join(__dirname, '..', 'server', 'tests', 'parity', 'mcp-golden', 'components');
const read = (f) => fs.readFileSync(path.join(DIR, f), 'utf8');
const view = JSON.parse(read('sample-view.json'));
const plan = JSON.parse(read('sample-plan.json'));
const form = JSON.parse(read('sample-form.json'));
const envs = JSON.parse(read('environments.json'));
const ACTOR = { id: 'usr_dana0001', name: 'דנה כהן' };
const ids = (xs) => xs.map((x) => x.id);

test('mcp components: every golden file classifies ok', () => {
  ['sample-plan.json', 'sample-form.json', 'environments.json'].forEach((f) => {
    const res = SCHEMA.classify(read(f), SCHEMA.maxVersionFor('components/' + (f === 'environments.json' ? f : JSON.parse(read(f)).id + '.json')));
    assert.strictEqual(res.state, 'ok', f + ': ' + res.error);
  });
});

test('mcp components: the page reads the plan with the same statuses, sections and columns as get_component_definition', () => {
  const d = CL.normalize(plan);
  assert.strictEqual(d.kind, 'plan');
  assert.strictEqual(d.name, view.plan.name);
  assert.deepStrictEqual(ids(d.statuses), ids(view.plan.statuses));
  assert.deepStrictEqual(d.statuses.map((s) => s.hidden), view.plan.statuses.map((s) => s.hidden));
  assert.deepStrictEqual(ids(d.sections), ids(view.plan.sections));
  assert.deepStrictEqual(d.sections.map((s) => s.hidden), view.plan.sections.map((s) => s.hidden));
  d.sections.forEach((s, i) => assert.deepStrictEqual(ids(s.columns), ids(view.plan.sections[i].columns), s.label));
  assert.ok(d.statuses.some((s) => s.hidden), 'a saved status was kept hidden, not dropped');
  assert.ok(d.sections.some((s) => s.columns.some((c) => c.hidden && c.kind === 'select')), 'a saved column was kept hidden, not dropped');
});

test('mcp components: the page reads the form fields in the same order, with the kept-hidden option', () => {
  const d = CL.normalize(form);
  assert.strictEqual(d.kind, 'form');
  assert.deepStrictEqual(ids(d.fields), ids(view.form.fields));
  assert.deepStrictEqual(d.fields.map((f) => f.hidden), view.form.fields.map((f) => f.hidden));
  assert.ok(d.fields.some((f) => f.type === 'select' && (f.config.options || []).some((o) => o.hidden)));
});

test('mcp components: the page reads the environments in the same order', () => {
  const e = CL.environmentsOf(envs);
  assert.deepStrictEqual(ids(e), ids(view.environments.environments));
  assert.deepStrictEqual(e.map((x) => x.hidden), view.environments.environments.map((x) => x.hidden));
  assert.ok(e.some((x) => x.hidden));
});

test('mcp components: the whole documents pass the creation check, and every stored part passes its content check as a components.manage save', () => {
  [['components/' + plan.id + '.json', plan], ['components/' + form.id + '.json', form], ['components/environments.json', envs]].forEach(([file, doc]) => {
    const res = RQ.requiredForDocument('create', file, doc, { actor: ACTOR });
    assert.deepStrictEqual(res.invalid, [], file);
    assert.ok(res.requirements.some((r) => r.anyOf.some((a) => a.object === 'components.manage')), file);
  });
  const dirty = { def: { baseRev: 1, newContent: { kind: plan.def.kind, name: plan.def.name, description: plan.def.description, hidden: false }, note: '' } };
  Object.keys(plan.sections).forEach((s) => { const { rev, by, at, note, history, ...c } = plan.sections[s]; dirty['section:' + s] = { baseRev: rev, newContent: c, note: '' }; });
  dirty.statuses = { baseRev: plan.statuses.rev, newContent: { list: plan.statuses.list }, note: '' };
  const r = RQ.requiredObjects(dirty, plan, { file: 'components/' + plan.id + '.json', actor: ACTOR });
  assert.deepStrictEqual(r.invalid, []);
  const fd = {};
  Object.keys(form.fields).forEach((f) => { const { rev, by, at, note, history, ...c } = form.fields[f]; fd['field:' + f] = { baseRev: rev, newContent: c, note: '' }; });
  const r2 = RQ.requiredObjects(fd, form, { file: 'components/' + form.id + '.json', actor: ACTOR });
  assert.deepStrictEqual(r2.invalid, []);
  const ed = {};
  Object.keys(envs.environments).forEach((e) => { const { rev, by, at, note, history, ...c } = envs.environments[e]; ed['env:' + e] = { baseRev: rev, newContent: c, note: '' }; });
  assert.deepStrictEqual(RQ.requiredObjects(ed, envs, { file: 'components/environments.json', actor: ACTOR }).invalid, []);
});
