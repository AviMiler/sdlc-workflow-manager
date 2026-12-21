// A version whose component was written through the MCP server's version component tools opens in the page (docs/MCP_STAGE6B_PLAN.md §4, free-form builder round 2): the golden files in server/tests/parity/mcp-golden/version-components (written by the C# GoldenVersionComponentTests, with the library files they read) are read with the page's own model code (versionComponents, componentData, componentBlocks) and must agree with what get_version_components / get_version_component returned, and every stored element must pass the authorizer's content checks.
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('./helpers/harness.js');
const SCHEMA = require('../js/core/schema.js');
const CL = require('../js/model/componentLibrary.js');
const VC = require('../js/model/versionComponents.js');
const CD = require('../js/model/componentData.js');
const B = require('../js/model/componentBlocks.js');
const RQ = require('../js/model/permissionsRequired.js');

const DIR = path.join(__dirname, '..', 'server', 'tests', 'parity', 'mcp-golden', 'version-components');
const read = (f) => fs.readFileSync(path.join(DIR, f), 'utf8');
const text = read('sample-version.json');
const view = JSON.parse(read('sample-view.json'));
const cmpFile = JSON.parse(read('library-component.json'));
const FILE = 'versions/prd_aaaa0001__9.0__5xx1.json';
const ELI = { id: 'usr_eli00001', name: 'אלי' };
const load = () => JSON.parse(text);
const lib = CL.fromEntries([{ file: cmpFile.id + '.json', state: 'ok', doc: cmpFile }]);
const ids = (xs) => xs.map((x) => x.id);
const CMP = cmpFile.id;
const tab = view.component.component;

test('mcp version components: the files are valid and nothing in the component is damaged', () => {
  [[text, 'versions/x.json'], [read('library-component.json'), 'components/' + CMP + '.json']].forEach(([t, p]) => {
    const res = SCHEMA.classify(t, SCHEMA.maxVersionFor(p));
    assert.strictEqual(res.state, 'ok', p + ': ' + res.error);
  });
  assert.strictEqual(CD.skippedCount(load(), CMP), 0);
  assert.strictEqual(tab.skippedRows, 0);
});

test('mcp version components: the page lists the same components, in the same order, as get_version_components', () => {
  const doc = load();
  assert.deepStrictEqual(ids(VC.entries(doc, { includeHidden: true })), ids(view.components.components));
  assert.deepStrictEqual(ids(VC.tabs(doc, lib)), [CMP]);
  assert.deepStrictEqual(VC.addable(doc, lib, []).map((a) => a.id), view.components.addable.map((a) => a.id));
  view.components.components.forEach((c) => assert.strictEqual(c.rev, doc.components[c.id].rev));
  assert.strictEqual(VC.isLocked(doc), view.components.locked);
});

test('mcp version components: the blocks, field values, row numbers, order and revs are the page\'s', () => {
  const doc = load();
  const def = lib.components[CMP].def;
  assert.deepStrictEqual(ids(tab.blocks), ids(CL.visibleBlocks(def)));
  assert.strictEqual(tab.environments, undefined);
  CL.visibleBlocks(def).forEach((b, i) => {
    const vb = tab.blocks[i];
    if (b.type === 'fields') {
      assert.deepStrictEqual(ids(vb.fields), ids(B.visibleFields(b)));
      vb.fields.forEach((f) => {
        const field = B.visibleFields(b).find((x) => x.id === f.id);
        assert.deepStrictEqual(f.value ? f.value.data : {}, CD.valueOf(doc, CMP, f.id), f.id);
        if (f.value) assert.strictEqual(f.value.rev, doc.componentData[CMP].fields[f.id].rev);
        if (f.value) assert.strictEqual(f.value.kind, CD.valueKindOf(doc, CMP, f.id), f.id);
        if (f.value) assert.strictEqual(f.value.frozen, CD.frozenFieldKind(doc, CMP, field), f.id + ' frozen');
        if (f.value && f.value.frozen) assert.deepStrictEqual(CD.frozenItem(doc, CMP, field).value.data, f.value.data, 'the page shows the frozen value by its old type');
      });
      return;
    }
    const all = CD.rows(doc, CMP, b.id, { includeHidden: true });
    assert.deepStrictEqual(ids(all), ids(vb.rows), b.id + ' (order, removed ones included)');
    assert.strictEqual(vb.hasStatus, undefined);
    const numbers = CD.numbers(all);
    vb.rows.forEach((r) => {
      assert.strictEqual(r.number, r.hidden ? null : numbers[r.id], r.id);
      assert.strictEqual(r.rev, doc.componentData[CMP].records[r.id].rev, r.id);
      assert.strictEqual(r.status, undefined, r.id);
      const row = all.find((x) => x.id === r.id);
      assert.deepStrictEqual(r.kinds, row.kinds, r.id + ' kinds');
      const frozen = {};
      B.visibleColumns(b).forEach((c) => { const k = CD.frozenCellKind(row, c); if (k) frozen[c.id] = k; });
      assert.deepStrictEqual(r.frozen, frozen, r.id + ' frozen cells');
    });
    assert.strictEqual(vb.visibleRows, CD.rows(doc, CMP, b.id).length);
  });
  assert.ok(tab.blocks.some((b) => (b.rows || []).some((r) => r.hidden)), 'a removed row is in the golden tab');
  assert.ok(tab.blocks.some((b) => (b.rows || []).some((r) => Object.values(r.cells).includes(true))), 'a bool cell is in the golden tab');
  assert.ok(tab.blocks.some((b) => (b.rows || []).some((r) => Object.keys(r.frozen).length)), 'a frozen cell (its column changed kind) is in the golden tab');
  assert.ok(tab.blocks.some((b) => (b.fields || []).some((f) => f.value && f.value.frozen)), 'a frozen field value (its field changed type) is in the golden tab');
});

test('mcp version components: every stored list entry, row and value passes the authorizer\'s content checks', () => {
  const doc = load();
  const dirty = {};
  Object.keys(doc.components).forEach((id) => { dirty['component:' + id] = { baseRev: doc.components[id].rev, newContent: { order: doc.components[id].order, hidden: doc.components[id].hidden }, note: '' }; });
  Object.keys(doc.componentData[CMP].records).forEach((r) => { dirty['cmp:' + CMP + '.rec:' + r] = { baseRev: doc.componentData[CMP].records[r].rev, newContent: CD.contentOf(doc.componentData[CMP].records[r]), note: '' }; });
  const fields = doc.componentData[CMP].fields;
  Object.keys(fields).forEach((f) => { dirty['cmp:' + CMP + '.field:' + f] = { baseRev: fields[f].rev, newContent: { data: fields[f].data, kind: fields[f].kind }, note: '' }; });
  assert.ok(Object.keys(dirty).length >= 10, 'the golden component is not trivial');
  const res = RQ.requiredObjects(dirty, doc, { file: FILE, actor: ELI });
  assert.deepStrictEqual(res.invalid, []);
});
