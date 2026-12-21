// Templates built by the MCP server open in the page (docs/MCP_PLAN.md §9): every golden file in server/tests/parity/mcp-golden (written by the C# GoldenTemplateTests through create_template) classifies ok, has performers on every value field, valid field configs, and opens in the process builder without errors.
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('./helpers/harness.js');
const H = require('./helpers/uiHarness.js');
const SCHEMA = require('../js/core/schema.js');
const TEAM = require('../js/core/team.js');
const E = require('../js/core/elements.js');
const FC = require('../js/model/fieldConfig.js');
const ST = require('../js/model/structure.js');
const R = require('../js/model/rules.js');

const DIR = path.join(__dirname, '..', 'server', 'tests', 'parity', 'mcp-golden');
const goldens = fs.readdirSync(DIR).filter((f) => f.endsWith('.json')).sort().map((f) => ({ name: f, text: fs.readFileSync(path.join(DIR, f), 'utf8') }));

test('mcp golden: the folder holds the golden templates', () => {
  assert.deepStrictEqual(goldens.map((g) => g.name), ['all-types.json', 'sample-release.json']);
});

goldens.forEach((g) => {
  test('mcp golden ' + g.name + ': schema ok, performers everywhere, configs, rules and field definitions valid', () => {
    const res = SCHEMA.classify(g.text, SCHEMA.maxVersionFor('templates/x.json'));
    assert.strictEqual(res.state, 'ok', res.error);
    const doc = res.doc;
    assert.deepStrictEqual(TEAM.itemsWithoutPerformers(doc), []);
    assert.deepStrictEqual(R.validateRules(E.contentOf(doc.rules)).errors, []);
    doc.stages.forEach((s) => s.items.forEach((i) => {
      assert.deepStrictEqual(FC.validate(i.def.type, FC.clean(i.def.type, i.def.config)), [], i.def.label);
      assert.deepStrictEqual(ST.validateItemDef(E.contentOf(i.def)), [], i.def.label);
      assert.deepStrictEqual(FC.clean(i.def.type, i.def.config), i.def.config, 'stored config is already clean: ' + i.def.label);
    }));
  });

  test('mcp golden ' + g.name + ': opens in the process builder', async () => {
    const tpl = JSON.parse(g.text);
    const mem = H.createDataFolder();
    H.seedWorld(mem, { templates: { [tpl.id]: tpl } });
    const app = await H.boot({ fakeFs: mem });
    const view = app.$('view');
    H.typeInto(H.inputs(view).find((n) => n.attrs.type === 'text'), 'דנה כהן');
    H.typeInto(H.inputs(view).find((n) => n.attrs.maxlength === '9'), '123456782');
    H.setChecked(H.checkboxOf(view, 'QA'), true);
    H.click(require('./helpers/fakeDom.js').byText(view, 'button', 'הרשמה והמשך'));
    await H.flush();
    await H.openTemplate(app, tpl.def.name);
    const stages = H.ofClass(app.$('view'), 'b-stage');
    assert.strictEqual(stages.length, tpl.stages.length);
    const fieldCount = tpl.stages.reduce((n, s) => n + s.items.length, 0);
    assert.strictEqual(H.ofClass(app.$('view'), 'b-field').length, fieldCount);
    assert.deepStrictEqual(app.errorToasts(), []);
  });
});
