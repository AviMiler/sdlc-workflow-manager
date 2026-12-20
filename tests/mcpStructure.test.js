// A version restructured through the MCP server's stage-4b tools opens in the page (docs/MCP_STAGE4B_PLAN.md §4): the golden file server/tests/parity/mcp-golden/versions/sample-structure-version.json (written by the C# GoldenStructureTests, with sample-structure-view.json holding get_version_structure's answer on it) classifies ok, has performers on every value field and a value element per value field, valid field configs, the same stages and fields in the same order as the tool's view, the same dependency candidates, the saved option kept hidden, and the page's own structure operations run on it.
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('./helpers/harness.js');
const SCHEMA = require('../js/core/schema.js');
const TEAM = require('../js/core/team.js');
const S = require('../js/core/session.js');
const FC = require('../js/model/fieldConfig.js');
const ST = require('../js/model/structure.js');
const { DANA, T1 } = require('./helpers/fixtures.js');

const DIR = path.join(__dirname, '..', 'server', 'tests', 'parity', 'mcp-golden', 'versions');
const text = fs.readFileSync(path.join(DIR, 'sample-structure-version.json'), 'utf8');
const view = JSON.parse(fs.readFileSync(path.join(DIR, 'sample-structure-view.json'), 'utf8'));
const load = () => JSON.parse(text);

test('mcp structure version: schema ok, performers on every field, a value per value field, valid configs', () => {
  const res = SCHEMA.classify(text, SCHEMA.maxVersionFor('versions/x.json'));
  assert.strictEqual(res.state, 'ok', res.error);
  const doc = res.doc;
  assert.deepStrictEqual(TEAM.itemsWithoutPerformers(doc), []);
  doc.stages.forEach((s) => s.items.forEach((i) => {
    assert.deepStrictEqual(FC.validate(i.def.type, FC.clean(i.def.type, i.def.config)), [], i.def.label);
    const display = i.def.type === 'heading' || i.def.type === 'info';
    assert.strictEqual(!!i.value, !display, i.def.label + ': value element ' + (display ? 'on a display field' : 'missing'));
  }));
  assert.deepStrictEqual(view.problems, []);
});

test('mcp structure version: the page reads the same stages and fields, in the same order, as get_version_structure', () => {
  const doc = load();
  const stages = ST.stagesOf(doc);
  assert.deepStrictEqual(stages.map((s) => s.id), view.stages.map((s) => s.id));
  assert.deepStrictEqual(stages.map((s) => s.def.title), view.stages.map((s) => s.title));
  assert.deepStrictEqual(stages.map((s) => !!s.def.hidden), view.stages.map((s) => s.hidden));
  stages.forEach((s, k) => {
    const items = ST.itemsOf(s);
    assert.deepStrictEqual(items.map((i) => i.id), view.stages[k].fields.map((f) => f.id), s.def.title);
    assert.deepStrictEqual(items.map((i) => !!i.def.hidden), view.stages[k].fields.map((f) => f.hidden));
  });
  assert.strictEqual(stages[0].def.title, 'בדיקות קבלה', 'the moved stage comes first');
});

test('mcp structure version: dependency candidates equal the ones the tool offers, and the rules hold', () => {
  const doc = load();
  const first = view.stages[0];
  assert.deepStrictEqual(first.dependsOn.map((d) => d.stageId), [view.stages[1].id]);
  assert.deepStrictEqual(ST.stageCandidates(doc, first.id).map((c) => c.id).sort(), view.stages.slice(1).map((s) => s.id).sort(), 'every other visible stage that does not depend on it');
  assert.deepStrictEqual(ST.stageCandidates(doc, view.stages[1].id).map((c) => c.id), [], 'the main stage cannot depend on the one that depends on it');
  const build = first.fields.find((f) => f.label === 'מספר build');
  assert.deepStrictEqual(build.dependsOn.map((d) => d.itemId), [first.fields[0].id]);
  assert.ok(!ST.itemCandidates(doc, first.fields[0].id).some((c) => c.id === build.id), 'no dependency cycle offered');
});

test('mcp structure version: the removed option is kept hidden, and the page edits the structure on top of it', () => {
  const doc = load();
  const env = doc.stages.find((s) => s.id === view.stages[0].id).items.find((i) => i.def.label === 'סביבה');
  assert.deepStrictEqual(env.def.config.options.map((o) => !!o.hidden), [false, true]);
  const session = S.createSession(doc, { actor: DANA, now: () => T1 });
  const id = ST.addField(session, view.stages[1].id, 'text', { label: 'עוד' }, DANA, T1);
  const stage = session.working.stages.find((s) => s.id === view.stages[1].id);
  assert.ok(ST.itemsOf(stage).some((i) => i.id === id && i.value), 'adding a field works on the restructured version and gives it a value element');
});
