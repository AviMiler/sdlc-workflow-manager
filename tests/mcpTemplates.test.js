// Templates built by the MCP server open in the page (docs/MCP_PLAN.md §9): every golden file in server/tests/parity/mcp-golden (written by the C# GoldenTemplateTests through create_template) classifies ok, has performers on every value field, valid field configs, gives a version the authorizer's create rules accept, and opens in the process builder without errors.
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
const V = require('../js/model/versions.js');
const RQ = require('../js/model/permissionsRequired.js');
const { DANA, T0 } = require('./helpers/fixtures.js');

const DIR = path.join(__dirname, '..', 'server', 'tests', 'parity', 'mcp-golden');
const goldens = fs.readdirSync(DIR).filter((f) => f.endsWith('.json')).sort().map((f) => ({ name: f, text: fs.readFileSync(path.join(DIR, f), 'utf8') }));

test('mcp golden: the folder holds the golden templates', () => {
  assert.deepStrictEqual(goldens.map((g) => g.name), ['all-types.json', 'sample-release.json']);
});

/** The facts the authorizer gathers for a new version, taken from the TEMPLATE (so the version's structure is compared with it). */
const factsFromTemplate = (tpl) => {
  const t = { stages: {}, items: {}, stageDefs: {}, itemDefs: {} };
  tpl.stages.forEach((st) => { t.stages[st.id] = true; t.stageDefs[st.id] = E.contentOf(st.def); st.items.forEach((i) => { t.items[i.id] = i.access ? { performers: E.contentOf(i.access).performers } : null; t.itemDefs[i.id] = E.contentOf(i.def); }); });
  return { templateExists: true, templatePerformers: t };
};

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

  test('mcp golden ' + g.name + ': a version created from it passes the authorizer create rules', () => {
    const tpl = JSON.parse(g.text);
    const ver = V.createVersionFromTemplate(tpl, { name: 'גירסה', productId: 'prd_aaaa0001', versionNumber: '1.0' }, DANA, T0, { rng: () => 0.5 });
    const res = RQ.requiredForDocument('create', 'versions/prd_aaaa0001__1.0__abcd.json', ver, { actor: DANA, facts: factsFromTemplate(tpl) });
    assert.deepStrictEqual(res.invalid, []);
  });

  test('mcp golden ' + g.name + ': opens in the process builder', async () => {
    const tpl = JSON.parse(g.text);
    const mem = H.createFakeFs();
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
