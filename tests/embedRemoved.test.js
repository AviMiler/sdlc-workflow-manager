// The `embed` field type was removed (SPEC 5.3, owner decision 2026-12-07): not in the catalog, and an old `embed` item in a version file is an unknown type that never crashes compute, CSV or the team model.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const F = require('../js/model/fieldTypes.js');
const FC = require('../js/model/fieldConfig.js');
const C = require('../js/model/compute.js');
const CSV = require('../js/model/csv.js');
const TEAM = require('../js/core/team.js');
const E = require('../js/core/elements.js');
const P = require('../js/core/paths.js');
const { DANA, T1, makeVersionDoc } = require('./helpers/fixtures.js');

const ctx = { userName: (id) => id, roleName: (id) => id };

/** An `embed` item as an old file would hold it: a def only (no `access`, no `value`), blocking requirement. */
const oldEmbedItem = (type) => ({
  id: 'itm_emb00001', origin: { templateItemId: 'itm_emb00001' },
  def: E.newElement({ type, label: 'מסך הקופה', help: '', requirement: 'block', allowNA: false, dueOffsetDays: null, dependsOn: [], order: 99, config: { url: 'https://embed.example/x', height: 480 }, hidden: false }, DANA, T1)
});
const withItem = (type) => { const doc = makeVersionDoc(); P.findStage(doc, 'stg_aaaaaaaa').items.push(oldEmbedItem(type)); return doc; };

test('the catalog has 25 types and no embed; embed is unknown and has no editor controls', () => {
  const ids = F.catalog().map((t) => t.id);
  assert.strictEqual(ids.length, 25);
  assert.strictEqual(ids.indexOf('embed'), -1);
  assert.strictEqual(F.isKnown('embed'), false);
  assert.strictEqual(F.isDisplayOnly('embed'), false);
  assert.deepStrictEqual(FC.schemaFor('embed'), []);
  assert.deepStrictEqual(FC.validate('embed', { url: 'javascript:alert(1)' }), [], 'no embed validator left: the type is unknown');
  assert.strictEqual(F.validateDef({ type: 'embed' }).ok, false);
});

test('heading and info are the only display-only types (field type list and team model)', () => {
  assert.deepStrictEqual(F.catalog().filter((t) => F.isDisplayOnly(t.id)).map((t) => t.id).sort(), ['heading', 'info']);
  assert.deepStrictEqual(TEAM.DISPLAY_ONLY, ['heading', 'info']);
});

test('an old embed item is treated like any other unknown type in compute: never complete, never blocked, same progress as an unknown type', () => {
  const embedDoc = withItem('embed');
  const found = P.findItem(embedDoc, 'itm_emb00001').item;
  assert.strictEqual(C.isItemComplete(found), false);
  assert.strictEqual(C.isItemBlocked(found), false);
  assert.strictEqual(C.isItemFilled(found), false);
  const mysteryDoc = withItem('mystery');
  assert.deepStrictEqual(C.versionProgress(embedDoc), C.versionProgress(mysteryDoc));
  assert.strictEqual(C.stageState(P.findStage(embedDoc, 'stg_aaaaaaaa')), C.stageState(P.findStage(mysteryDoc, 'stg_aaaaaaaa')));
});

test('an old embed item does not crash the CSV: it is a row with the raw type, an empty value and no url', () => {
  const rows = CSV.versionRows(withItem('embed'), ctx);
  const row = rows.find((r) => r[1] === 'מסך הקופה');
  assert.deepStrictEqual(row.slice(0, 5), ['פיתוח', 'מסך הקופה', 'embed', '', 'לא התחיל']);
  assert.strictEqual(CSV.versionCsv(withItem('embed'), ctx).indexOf('embed.example'), -1);
});

test('an old embed item without access is a damaged field in the team model (closed for everyone), like any unknown value type', () => {
  const found = P.findItem(withItem('embed'), 'itm_emb00001').item;
  assert.deepStrictEqual(TEAM.performersSpec(found), { mode: 'none', positions: [], damaged: true });
  assert.deepStrictEqual(TEAM.validatePerformers({ performers: 'all' }, { type: 'embed' }), []);
});
