// A settings file changed through the MCP server's stage-7 tools opens in the page (docs/MCP_STAGE7_PLAN.md §4): the golden file server/tests/parity/mcp-golden/settings/sample-settings.json (written by the C# GoldenSettingsTests, with sample-settings-view.json holding get_settings on it) classifies ok; the page's own settings functions read the same systems, owners, tags, positions and parameters as the tool listed; every list entry and owner element has the shape the page and the authorizer expect; and the settings screen shows them.
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('./helpers/harness.js');
const { findAll, textOf } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const W = require('./helpers/permWorld.js');
const SCHEMA = require('../js/core/schema.js');
const SET = require('../js/model/settings.js');
const VA = require('../js/model/versionAccess.js');
const IDS = require('../js/core/ids.js');
const E = require('../js/core/elements.js');

const DIR = path.join(__dirname, '..', 'server', 'tests', 'parity', 'mcp-golden', 'settings');
const text = fs.readFileSync(path.join(DIR, 'sample-settings.json'), 'utf8');
const view = JSON.parse(fs.readFileSync(path.join(DIR, 'sample-settings-view.json'), 'utf8'));
const load = () => JSON.parse(text);
const ids = (rows) => rows.map((x) => x.id);

test('mcp settings: schema ok, and every list keeps the shape the page reads', () => {
  const res = SCHEMA.classify(text, SCHEMA.maxVersionFor('config/settings.json'));
  assert.strictEqual(res.state, 'ok', res.error);
  const doc = load();
  doc.products.list.forEach((p) => {
    assert.ok(IDS.isId(p.id, 'prd'), p.id);
    assert.strictEqual(typeof p.name, 'string');
    assert.strictEqual(typeof p.hidden, 'boolean');
    assert.deepStrictEqual(Object.keys(p), ['id', 'name', 'hidden']);
  });
  doc.tags.list.forEach((t) => { assert.ok(IDS.isId(t.id, 'tag'), t.id); assert.deepStrictEqual(Object.keys(t), ['id', 'name']); });
  SET.positionsOf(doc).list.forEach((r) => assert.ok(/^[a-z][a-z0-9_]*$/.test(r.id) && typeof r.name === 'string', r.id));
  Object.keys(doc.owners).forEach((k) => {
    assert.ok(/^prd_[a-z0-9]{8}:usr_[a-z0-9]+$/.test(k), k);
    assert.deepStrictEqual(Object.keys(E.contentOf(doc.owners[k])), ['hidden'], k);
    assert.strictEqual(typeof doc.owners[k].hidden, 'boolean');
  });
  assert.strictEqual(doc.roles && !doc.positions, true, 'an old file keeps writing the `roles` key');
});

test('mcp settings: the page lists the same systems, tags and positions, in the same order, as get_settings', () => {
  const doc = load();
  assert.deepStrictEqual(ids(doc.products.list), ids(view.systems));
  assert.deepStrictEqual(doc.products.list.map((p) => p.name), view.systems.map((s) => s.name));
  assert.deepStrictEqual(doc.products.list.map((p) => p.hidden), view.systems.map((s) => s.hidden));
  assert.deepStrictEqual(SET.activeProducts(doc).map((p) => p.name), view.systems.filter((s) => !s.hidden).map((s) => s.name));
  assert.deepStrictEqual(SET.tagsOf(doc), view.tags);
  assert.deepStrictEqual(SET.positionsOf(doc).list.map((r) => ({ id: r.id, name: r.name, hidden: !!r.hidden })), view.positions);
  assert.deepStrictEqual(SET.activeRoles(doc).map((r) => r.id), view.positions.filter((p) => !p.hidden).map((p) => p.id));
  assert.strictEqual(SET.productName(doc, view.systems[2].id), 'סליקה');
  assert.strictEqual(SET.productTone(doc, view.systems[1].id), 2);
});

test('mcp settings: owners, parameters and revs read the same through the page model', () => {
  const doc = load();
  view.systems.forEach((s) => assert.deepStrictEqual(VA.ownersOf(doc, s.id).sort(), s.owners.slice().sort(), s.name));
  assert.deepStrictEqual(VA.ownersOf(doc, view.systems[0].id).sort(), ['usr_dana0001', 'usr_eli00001']);
  assert.strictEqual(doc.owners[view.systems[1].id + ':usr_eli00001'].hidden, true, 'a removed owner is hidden, never deleted');
  assert.strictEqual(SET.getArchiveAfterDays(doc), view.effective.archiveAfterDays);
  assert.strictEqual(SET.getRefreshSeconds(doc), view.effective.refreshSeconds);
  assert.strictEqual(doc.archiveAfterDays, 60);
  assert.deepStrictEqual(SET.validateParams({ archiveAfterDays: doc.archiveAfterDays, refreshSeconds: doc.refreshSeconds }), []);
  assert.strictEqual(doc.products.rev, view.revs.systems);
  assert.strictEqual(doc.tags.rev, view.revs.tags);
  assert.strictEqual(SET.positionsOf(doc).rev, view.revs.positions);
});

test('mcp settings: the page model accepts every state the tools left (rename, delete, delete of a used position stays blocked)', () => {
  const doc = load();
  assert.strictEqual(SET.renameProduct(doc, view.systems[0].id, 'חדש').ok, true);
  assert.strictEqual(SET.addProduct(doc, 'חיוב').error, 'duplicate');
  assert.strictEqual(SET.addTag(doc, 'q1 2027').error, 'duplicate');
  const hidden = view.positions.find((p) => p.name === 'מוביל צוות');
  assert.match(hidden.id, /^pos_[a-z0-9]{8}$/);
  assert.strictEqual(SET.addRole(doc, 'pos_new00000', hidden.name).error, 'duplicate');
  assert.strictEqual(SET.addRole(doc, 'pos_new00000', 'מנהל שחרור').ok, true, 'the name of a deleted position is free');
  assert.strictEqual(SET.deleteRole(doc, 'qa', { users: 1, templates: 0, versions: 0 }).error, 'in_use');
  assert.strictEqual(SET.deleteRole(doc, hidden.id).ok, true);
});

test('mcp settings: the settings screen shows what the tools wrote', async () => {
  const w = W.world();
  const mem = H.createDataFolder();
  mem.put('config/settings.json', text);
  const app = await H.bootAs('usr_boss0001', { fakeFs: mem, world: { users: w.users }, hash: '#/settings' });
  await H.flush();
  const screen = textOf(app.$('view'));
  view.systems.forEach((s) => assert.ok(screen.indexOf(s.name) !== -1, 'system ' + s.name));
  view.tags.forEach((t) => assert.ok(screen.indexOf(t.name) !== -1, 'tag ' + t.name));
  view.positions.forEach((p) => assert.ok(screen.indexOf(p.name) !== -1, 'position ' + p.name));
  const numbers = findAll(app.$('view'), (n) => n.tag === 'input' && n.attrs.type === 'number').map((n) => String(n.value));
  assert.deepStrictEqual(numbers.sort(), ['15', '60']);
});
