// A version whose components were written through the MCP server's stage-6b tools opens in the page (docs/MCP_STAGE6B_PLAN.md §4): the golden files in server/tests/parity/mcp-golden/version-components (written by the C# GoldenVersionComponentTests, with the library files they read) are read with the page's own model code and must agree with what get_version_components / get_version_plan / get_version_form returned, and every stored element must pass the authorizer's content checks.
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('./helpers/harness.js');
const SCHEMA = require('../js/core/schema.js');
const CL = require('../js/model/componentLibrary.js');
const VC = require('../js/model/versionComponents.js');
const PL = require('../js/model/componentPlan.js');
const CF = require('../js/model/componentForm.js');
const L = require('../js/model/listTypes.js');
const RQ = require('../js/model/permissionsRequired.js');

const DIR = path.join(__dirname, '..', 'server', 'tests', 'parity', 'mcp-golden', 'version-components');
const read = (f) => fs.readFileSync(path.join(DIR, f), 'utf8');
const text = read('sample-version.json');
const view = JSON.parse(read('sample-view.json'));
const planFile = JSON.parse(read('library-plan.json'));
const formFile = JSON.parse(read('library-form.json'));
const envFile = JSON.parse(read('environments.json'));
const FILE = 'versions/prd_aaaa0001__9.0__5xx1.json';
const ELI = { id: 'usr_eli00001', name: 'אלי' };
const load = () => JSON.parse(text);
const lib = CL.fromEntries([
  { file: planFile.id + '.json', state: 'ok', doc: planFile }, { file: formFile.id + '.json', state: 'ok', doc: formFile }, { file: 'environments.json', state: 'ok', doc: envFile }
]);
const ids = (xs) => xs.map((x) => x.id);
const PLAN = planFile.id;
const FORM = formFile.id;

test('mcp version components: the files are valid and nothing in the components is damaged', () => {
  [[text, 'versions/x.json'], [read('library-plan.json'), 'components/' + PLAN + '.json'], [read('library-form.json'), 'components/' + FORM + '.json'], [read('environments.json'), 'components/environments.json']].forEach(([t, p]) => {
    const res = SCHEMA.classify(t, SCHEMA.maxVersionFor(p));
    assert.strictEqual(res.state, 'ok', p + ': ' + res.error);
  });
  assert.strictEqual(PL.skippedCount(load(), PLAN), 0);
  assert.strictEqual(view.plan.plan.skippedRecords, 0);
});

test('mcp version components: the page lists the same components, in the same order, as get_version_components', () => {
  const doc = load();
  assert.deepStrictEqual(ids(VC.entries(doc, { includeHidden: true })), ids(view.components.components));
  assert.deepStrictEqual(ids(VC.tabs(doc, lib)), [PLAN, FORM]);
  assert.strictEqual(VC.hasForm(doc, lib), view.components.hasForm);
  assert.deepStrictEqual(VC.addable(doc, lib, []).map((a) => a.id), view.components.addable.map((a) => a.id));
  view.components.components.forEach((c) => assert.strictEqual(c.rev, doc.components[c.id].rev));
  assert.strictEqual(VC.isLocked(doc), view.components.locked);
});

test('mcp version components: the plan numbers, order, progress and revs are the page\'s', () => {
  const doc = load();
  const def = lib.components[PLAN].def;
  const envs = CL.visibleEnvironments(lib.environments);
  view.plan.plan.sections.forEach((s) => {
    const all = PL.records(doc, PLAN, { includeHidden: true, sectionId: s.id });
    assert.deepStrictEqual(ids(all), ids(s.records), s.label + ' (order, removed ones included)');
    const numbers = PL.numbers(all);
    s.records.forEach((r) => {
      assert.strictEqual(r.number, r.hidden ? null : numbers[r.id], r.id);
      assert.strictEqual(r.rev, doc.componentData[PLAN].records[r.id].rev, r.id);
      envs.forEach((e) => {
        const st = PL.statusOf(def, all.find((x) => x.id === r.id), e.id);
        assert.strictEqual(r.status[e.id].id, st, r.id + '/' + e.id);
        assert.strictEqual(r.status[e.id].done, PL.isDone(def, st));
      });
    });
    assert.strictEqual(s.visibleRecords, PL.records(doc, PLAN, { sectionId: s.id }).length);
  });
  assert.deepStrictEqual(view.plan.plan.progress.map((p) => [p.id, p.done, p.total]), PL.progress(doc, PLAN, def, envs).map((p) => [p.id, p.done, p.total]));
  view.plan.plan.progress.forEach((p) => assert.strictEqual(p.text, PL.progressText(p)));
  assert.deepStrictEqual(Object.keys(view.plan.plan.recordRevs).sort(), ids(PL.records(doc, PLAN)).sort());
  assert.ok(view.plan.plan.sections.some((s) => s.records.some((r) => r.hidden)), 'a removed record is in the golden plan');
});

test('mcp version components: the general-info values are the form panel\'s items, hidden rows included', () => {
  const doc = load();
  const def = lib.components[FORM].def;
  const fields = CF.BASE_FIELDS.concat(CF.visibleExtras(def));
  assert.deepStrictEqual(view.form.form.fields.map((f) => f.id), ids(fields));
  view.form.form.fields.forEach((f, i) => {
    const item = CF.itemOf(doc, FORM, fields[i]);
    if (L.isList(f.type)) {
      assert.deepStrictEqual(f.rows.map((r) => r.id || r.rowId).sort(), Object.keys(item.value.entries).sort(), f.id);
      assert.strictEqual(f.counted, L.countedRows(item).length, f.id + ' counted');
    } else {
      assert.deepStrictEqual(f.value ? f.value.data : {}, item.value.data, f.id);
      if (f.value) assert.strictEqual(f.value.rev, CF.holderOf(doc, FORM, f.id).rev);
    }
  });
});

test('mcp version components: every stored list entry, record, value and row passes the authorizer\'s content checks', () => {
  const doc = load();
  const dirty = {};
  Object.keys(doc.components).forEach((id) => { dirty['component:' + id] = { baseRev: doc.components[id].rev, newContent: { order: doc.components[id].order, hidden: doc.components[id].hidden }, note: '' }; });
  Object.keys(doc.componentData[PLAN].records).forEach((r) => { dirty['cmp:' + PLAN + '.rec:' + r] = { baseRev: doc.componentData[PLAN].records[r].rev, newContent: PL.contentOf(doc.componentData[PLAN].records[r]), note: '' }; });
  const fields = doc.componentData[FORM].fields;
  Object.keys(fields).forEach((f) => {
    if (fields[f].data) dirty['cmp:' + FORM + '.field:' + f] = { baseRev: fields[f].rev, newContent: { data: fields[f].data }, note: '' };
    Object.keys(fields[f].entries || {}).forEach((r) => { dirty['cmp:' + FORM + '.field:' + f + '.entries.' + r] = { baseRev: fields[f].entries[r].rev, newContent: L.rowContent(fields[f].entries[r]), note: '' }; });
  });
  assert.ok(Object.keys(dirty).length >= 12, 'the golden components are not trivial');
  const res = RQ.requiredObjects(dirty, doc, { file: FILE, actor: ELI });
  assert.deepStrictEqual(res.invalid, []);
});
