// A version filled by the MCP server's stage-3 tools opens in the page (docs/MCP_STAGE3_PLAN.md §5): the golden file server/tests/parity/mcp-golden/versions/sample-filled-version.json (written by the C# GoldenFilledVersionTests, with sample-filled-states.json holding get_field's state of every field) classifies ok, and the page's own functions (isItemComplete / isItemBlocked / isItemFilled / hasValidNA / isCounted) give the same state for every field; the version progress counts what the tools completed.
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('./helpers/harness.js');
const SCHEMA = require('../js/core/schema.js');
const C = require('../js/model/compute.js');
const F = require('../js/model/fieldTypes.js');

const DIR = path.join(__dirname, '..', 'server', 'tests', 'parity', 'mcp-golden', 'versions');
const text = fs.readFileSync(path.join(DIR, 'sample-filled-version.json'), 'utf8');
const states = JSON.parse(fs.readFileSync(path.join(DIR, 'sample-filled-states.json'), 'utf8'));

const items = (doc) => doc.stages.reduce((all, st) => all.concat(st.items), []);

test('mcp filled version: schema ok', () => {
  const res = SCHEMA.classify(text, SCHEMA.maxVersionFor('versions/x.json'));
  assert.strictEqual(res.state, 'ok', res.error);
});

test('mcp filled version: the page computes the state get_field reported, for every field', () => {
  const doc = JSON.parse(text);
  const checked = [];
  items(doc).filter((i) => !i.def.hidden && !F.isDisplayOnly(i.def.type)).forEach((item) => {
    const want = states[item.id];
    assert.ok(want, 'no state for ' + item.id);
    const got = { complete: C.isItemComplete(item), blocked: C.isItemBlocked(item), filled: C.isItemFilled(item), counted: C.isCounted(item), notRelevant: C.hasValidNA(item) };
    assert.deepStrictEqual(got, want, item.def.label + ' (' + item.def.type + ')');
    checked.push(item.id);
  });
  assert.ok(checked.length >= 20);
});

test('mcp filled version: the tools completed and blocked what the page says', () => {
  const doc = JSON.parse(text);
  const byLabel = (label) => items(doc).find((i) => i.def.label === label);
  assert.strictEqual(C.isItemComplete(byLabel('קוד')), true);
  assert.strictEqual(C.isItemComplete(byLabel('כמות')), false); // 99 is above the maximum: saved, not complete
  assert.strictEqual(C.hasValidNA(byLabel('לא תמיד רלוונטי')), true);
  assert.strictEqual(C.hasValidNoContent(byLabel('הגדרות')), true);
  assert.strictEqual(C.isItemBlocked(byLabel('החלטה')), true); // a no_go vote
  assert.strictEqual(C.isItemComplete(byLabel('אישור QA')), true);
  const p = C.versionProgress(doc);
  assert.ok(p.done > 0 && p.done < p.total, JSON.stringify(p));
});
