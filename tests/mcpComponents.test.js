// A component library written through the MCP server's component tools opens in the page (docs/MCP_STAGE6A_PLAN.md §4, free-form builder round 2): the golden files in server/tests/parity/mcp-golden/components (written by the C# GoldenComponentTests, with sample-view.json holding get_component_definition / get_component_block_types / list_environments on them) classify ok; the page's own model (componentLibrary.normalize / environmentsOf, componentBlocks.blockProblems) reads the same blocks, fields, columns and statuses in the same order; the files pass the storage authorizer's whole-document and per-path content checks as a components.manage save; and a saved field, option, column or status is never dropped.
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('./helpers/harness.js');
const SCHEMA = require('../js/core/schema.js');
const CL = require('../js/model/componentLibrary.js');
const B = require('../js/model/componentBlocks.js');
const RQ = require('../js/model/permissionsRequired.js');

const DIR = path.join(__dirname, '..', 'server', 'tests', 'parity', 'mcp-golden', 'components');
const read = (f) => fs.readFileSync(path.join(DIR, f), 'utf8');
const view = JSON.parse(read('sample-view.json'));
const cmp = JSON.parse(read('sample-component.json'));
const envs = JSON.parse(read('environments.json'));
const ACTOR = { id: 'usr_dana0001', name: 'דנה כהן' };
const ids = (xs) => xs.map((x) => x.id);
const strip = (el) => { const { rev, by, at, note, history, ...c } = el; return c; };

test('mcp components: every golden file classifies ok', () => {
  [['sample-component.json', 'components/' + cmp.id + '.json'], ['environments.json', 'components/environments.json']].forEach(([f, p]) => {
    const res = SCHEMA.classify(read(f), SCHEMA.maxVersionFor(p));
    assert.strictEqual(res.state, 'ok', f + ': ' + res.error);
  });
});

test('mcp components: the page reads the blocks with the same fields, columns and statuses as get_component_definition', () => {
  const d = CL.normalize(cmp);
  const v = view.component;
  assert.strictEqual(d.name, v.name);
  assert.strictEqual(d.description, v.description);
  assert.deepStrictEqual(ids(d.blocks), ids(v.blocks));
  assert.deepStrictEqual(d.blocks.map((b) => b.hidden), v.blocks.map((b) => b.hidden));
  assert.deepStrictEqual(d.blocks.map((b) => b.type), v.blocks.map((b) => b.type));
  d.blocks.forEach((b, i) => {
    const vb = v.blocks[i];
    assert.deepStrictEqual(B.blockProblems(b), [], b.id);
    if (b.type === 'fields') {
      assert.strictEqual(b.config.layout, vb.layout);
      assert.deepStrictEqual(ids(b.config.fields), ids(vb.fields), b.id);
      assert.deepStrictEqual(b.config.fields.map((f) => !!f.hidden), vb.fields.map((f) => f.hidden), b.id);
      assert.deepStrictEqual(ids(B.visibleFields(b)), ids(vb.fields.filter((f) => !f.hidden)));
    } else {
      assert.strictEqual(!!b.config.numbered, vb.numbered);
      assert.deepStrictEqual(ids(b.config.columns), ids(vb.columns), b.id);
      assert.deepStrictEqual(ids(b.config.statuses), ids(vb.statuses), b.id);
      assert.strictEqual(B.hasStatus(b), vb.statuses.some((s) => !s.hidden));
      if (B.hasStatus(b)) assert.strictEqual(B.visibleStatuses(b)[0].id, vb.statuses.find((s) => s.isDefault).id);
    }
  });
  const all = d.blocks;
  assert.ok(all.some((b) => b.type === 'fields' && b.config.fields.some((f) => f.hidden)), 'a saved field was kept hidden, not dropped');
  assert.ok(all.some((b) => b.type === 'fields' && b.config.fields.some((f) => f.type === 'select' && f.options.some((o) => o.hidden))), 'a saved option was kept hidden');
  assert.ok(all.some((b) => b.type === 'table' && b.config.columns.some((c) => c.hidden && c.kind === 'select')), 'a saved column was kept hidden');
  assert.ok(all.some((b) => b.type === 'table' && b.config.statuses.some((s) => s.hidden)), 'a saved status was kept hidden');
  assert.ok(all.some((b) => b.hidden), 'a hidden block');
  assert.deepStrictEqual(view.blockTypes.blockTypes.map((t) => t.id), B.BLOCK_TYPES.map((t) => t.id));
  assert.deepStrictEqual(view.blockTypes.fieldTypes.map((t) => t.id), B.FIELD_TYPES.map((t) => t.id));
  assert.deepStrictEqual(view.blockTypes.columnKinds.map((t) => t.id), B.COLUMN_KINDS.map((t) => t.id));
});

test('mcp components: the page reads the environments in the same order', () => {
  const e = CL.environmentsOf(envs);
  assert.deepStrictEqual(ids(e), ids(view.environments.environments));
  assert.deepStrictEqual(e.map((x) => x.hidden), view.environments.environments.map((x) => x.hidden));
  assert.ok(e.some((x) => x.hidden));
});

test('mcp components: the whole documents pass the creation check, and every stored part passes its content check as a components.manage save', () => {
  [['components/' + cmp.id + '.json', cmp], ['components/environments.json', envs]].forEach(([file, doc]) => {
    const res = RQ.requiredForDocument('create', file, doc, { actor: ACTOR });
    assert.deepStrictEqual(res.invalid, [], file);
    assert.ok(res.requirements.some((r) => r.anyOf.some((a) => a.object === 'components.manage')), file);
  });
  const dirty = { def: { baseRev: cmp.def.rev, newContent: strip(cmp.def), note: '' } };
  Object.keys(cmp.blocks).forEach((b) => { dirty['block:' + b] = { baseRev: cmp.blocks[b].rev, newContent: strip(cmp.blocks[b]), note: '' }; });
  assert.deepStrictEqual(RQ.requiredObjects(dirty, cmp, { file: 'components/' + cmp.id + '.json', actor: ACTOR }).invalid, []);
  const ed = {};
  Object.keys(envs.environments).forEach((e) => { ed['env:' + e] = { baseRev: envs.environments[e].rev, newContent: strip(envs.environments[e]), note: '' }; });
  assert.deepStrictEqual(RQ.requiredObjects(ed, envs, { file: 'components/environments.json', actor: ACTOR }).invalid, []);
});
