// A version built by the MCP server's create_version opens in the page (docs/MCP_STAGE2_PLAN.md §4): the golden file server/tests/parity/mcp-golden/versions/sample-release-version.json (written by the C# GoldenVersionTests) classifies ok, passes the authorizer's create rules against its template, is the same document the page's own createVersionFromTemplate builds from the same inputs (apart from the random version id), and gives the same dashboard row and the same team / unstaffed positions.
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('./helpers/harness.js');
const SCHEMA = require('../js/core/schema.js');
const TEAM = require('../js/core/team.js');
const E = require('../js/core/elements.js');
const V = require('../js/model/versions.js');
const DASH = require('../js/model/dashboard.js');
const TPL = require('../js/model/templates.js');
const RQ = require('../js/model/permissionsRequired.js');
const { DANA, T0 } = require('./helpers/fixtures.js');

const DIR = path.join(__dirname, '..', 'server', 'tests', 'parity', 'mcp-golden');
const versionText = fs.readFileSync(path.join(DIR, 'versions', 'sample-release-version.json'), 'utf8');
const tpl = JSON.parse(fs.readFileSync(path.join(DIR, 'sample-release.json'), 'utf8'));
const file = 'prd_aaaa0001__4.2.0__ab12.json';

const factsFromTemplate = (t) => {
  const f = { stages: {}, items: {}, stageDefs: {}, itemDefs: {} };
  t.stages.forEach((st) => { f.stages[st.id] = true; f.stageDefs[st.id] = E.contentOf(st.def); st.items.forEach((i) => { f.items[i.id] = i.access ? { performers: E.contentOf(i.access).performers } : null; f.itemDefs[i.id] = E.contentOf(i.def); }); });
  return { templateExists: true, templatePerformers: f };
};

/** What the new-version screen builds from the same inputs as the golden create_version call. */
const pageVersion = () => V.createVersionFromTemplate(JSON.parse(JSON.stringify(tpl)),
  { name: 'גבייה 4.2', versionNumber: '4.2.0', productId: 'prd_aaaa0001', tags: [], plannedRelease: '2026-12-24', jiraLink: 'https://jira.example/EPIC-1', notes: 'נוצרה דרך שרת ה-MCP' }, DANA, T0, { picks: { qa: ['usr_dana0001'] } });

test('mcp golden version: schema ok, team and managers as the page makes them', () => {
  const res = SCHEMA.classify(versionText, SCHEMA.maxVersionFor('versions/x.json'));
  assert.strictEqual(res.state, 'ok', res.error);
  assert.deepStrictEqual(Object.keys(res.doc.team), ['qa:usr_dana0001']);
  assert.deepStrictEqual(Object.keys(res.doc.managers), [DANA.id]);
  assert.deepStrictEqual(TEAM.unstaffedPositions(res.doc), ['dev']);
  assert.deepStrictEqual(TEAM.itemsWithoutPerformers(res.doc), []);
});

test('mcp golden version: the authorizer\'s create rules accept it against its template', () => {
  const doc = JSON.parse(versionText);
  const res = RQ.requiredForDocument('create', 'versions/' + file, doc, { actor: DANA, facts: factsFromTemplate(tpl) });
  assert.deepStrictEqual(res.invalid, []);
});

test('mcp golden version: equal to the page\'s createVersionFromTemplate apart from the random version id', () => {
  const golden = JSON.parse(versionText);
  const page = pageVersion();
  assert.match(golden.id, /^ver_[a-z0-9]{8}$/);
  page.id = golden.id;
  assert.deepStrictEqual(golden, page);
});

test('mcp golden version: the dashboard row is the same as the page version\'s', () => {
  const golden = JSON.parse(versionText);
  const page = pageVersion();
  const rule = TPL.riskRuleOf(tpl);
  const ctx = { productName: () => 'גבייה', userName: (id) => id, tagName: () => '', riskRule: () => rule };
  const now = '2026-12-20T10:00:00.000Z';
  const row = (doc) => DASH.buildDashboard([{ file, state: 'ok', doc }], ctx, now).rows[0];
  const a = row(golden);
  const b = row(page);
  assert.deepStrictEqual(Object.assign({}, a, { id: null }), Object.assign({}, b, { id: null }));
  assert.strictEqual(a.unstaffed, 1);
});
