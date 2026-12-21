// A version whose team notebook was written through the MCP server's stage-5 tools opens in the page (docs/MCP_STAGE5_PLAN.md §4): the golden file server/tests/parity/mcp-golden/versions/sample-notebook-version.json (written by the C# GoldenNotebookTests, with sample-notebook-view.json holding get_side_lists for the writer and for another member and get_linked_screens on it) classifies ok; the page's own side-list and screen functions read the same lists, rows and screens in the same order for each user (a personal list only for its owner); every stored list, row and screen passes the storage authorizer's content checks; and the page's printout and "my tasks" leave out what they must.
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('./helpers/harness.js');
const SCHEMA = require('../js/core/schema.js');
const SL = require('../js/model/sideLists.js');
const LS = require('../js/model/linkedScreens.js');
const L = require('../js/model/listTypes.js');
const RQ = require('../js/model/permissionsRequired.js');

const DIR = path.join(__dirname, '..', 'server', 'tests', 'parity', 'mcp-golden', 'versions');
const text = fs.readFileSync(path.join(DIR, 'sample-notebook-version.json'), 'utf8');
const view = JSON.parse(fs.readFileSync(path.join(DIR, 'sample-notebook-view.json'), 'utf8'));
const FILE = 'versions/prd_aaaa0001__9.0__5xx1.json';
const ELI = 'usr_eli00001';
const DANA = 'usr_dana0001';
const load = () => JSON.parse(text);
const ids = (rows) => rows.map((x) => x.id);

test('mcp notebook version: schema ok and nothing in the notebook is damaged', () => {
  const res = SCHEMA.classify(text, SCHEMA.maxVersionFor('versions/x.json'));
  assert.strictEqual(res.state, 'ok', res.error);
  assert.strictEqual(SL.skippedCount(res.doc), 0);
  assert.strictEqual(LS.skippedCount(res.doc), 0);
  assert.strictEqual(view.forEli.skipped, 0);
  assert.strictEqual(view.screens.skipped, 0);
});

test('mcp notebook version: the page lists the same side lists, in the same order, as get_side_lists, for the writer and for another member', () => {
  const doc = load();
  const forEli = SL.list(doc, { includeHidden: true, viewer: ELI });
  assert.deepStrictEqual(ids(forEli), view.forEli.lists.map((l) => l.id));
  assert.deepStrictEqual(forEli.map((s) => s.name), view.forEli.lists.map((l) => l.name));
  assert.deepStrictEqual(forEli.map((s) => (s.owner ? 'personal' : 'shared')), view.forEli.lists.map((l) => l.scope));
  assert.deepStrictEqual(forEli.map((s) => s.hidden), view.forEli.lists.map((l) => l.hidden));
  const forDana = SL.list(doc, { includeHidden: true, viewer: DANA });
  assert.deepStrictEqual(ids(forDana), view.forDana.lists.map((l) => l.id));
  assert.ok(forDana.every((s) => !s.owner), 'another member never gets a personal list');
  assert.strictEqual(forEli.filter((s) => s.owner).length, 2);
  assert.strictEqual(view.forDana.hiddenLists, 1);
});

test('mcp notebook version: the rows the tool calls counted are the page\'s counted rows, hidden rows only on request, in the same order', () => {
  const doc = load();
  view.forEli.lists.forEach((l) => {
    const sl = SL.list(doc, { includeHidden: true, viewer: ELI }).find((s) => s.id === l.id);
    const item = SL.asItem(sl);
    const counted = L.countedRows(item);
    assert.deepStrictEqual(ids(counted), l.rows.filter((r) => r.counted).map((r) => r.rowId), l.name);
    assert.strictEqual(l.counted, counted.length);
    assert.deepStrictEqual(ids(L.rowsOf(item.value.entries, sl.type, { includeHidden: true })), l.rows.map((r) => r.rowId), l.name + ' (all rows)');
    l.rows.forEach((r) => assert.strictEqual(r.hidden, sl.el.entries[r.rowId].hidden === true));
    assert.strictEqual(sl.el.rev, l.rev);
  });
  const tasks = view.forEli.lists.find((l) => l.name === 'משימות צוות');
  assert.strictEqual(tasks.rows.length, 3);
  assert.strictEqual(tasks.rows.filter((r) => r.hidden).length, 1);
});

test('mcp notebook version: the table kept the left-out select column hidden, its saved cell still points at it, and the page accepts the config', () => {
  const doc = load();
  const sl = SL.list(doc, { includeHidden: true, viewer: ELI }).find((s) => s.name === 'סביבות');
  assert.deepStrictEqual(sl.config.columns.map((c) => !!c.hidden), [false, true]);
  assert.strictEqual(sl.config.columns[0].label, 'שם הסביבה');
  assert.deepStrictEqual(L.validateConfig('list_table', { minRows: 1, columns: sl.config.columns }), []);
  const row = Object.values(sl.el.entries)[0];
  assert.ok(row.data.cells[sl.config.columns[1].id], 'the cell of the hidden column is kept');
  assert.deepStrictEqual(SL.validate({ name: sl.name, type: sl.type, config: sl.config }), []);
});

test('mcp notebook version: every stored list, row and screen passes the authorizer\'s content checks', () => {
  const doc = load();
  const dirty = {};
  Object.keys(doc.sideLists).forEach((id) => {
    dirty['sidelist:' + id] = { baseRev: doc.sideLists[id].rev, newContent: SL.contentOf(doc.sideLists[id]), note: '' };
    Object.keys(doc.sideLists[id].entries || {}).forEach((r) => { dirty['sidelist:' + id + '.entries.' + r] = { baseRev: doc.sideLists[id].entries[r].rev, newContent: L.rowContent(doc.sideLists[id].entries[r]), note: '' }; });
  });
  Object.keys(doc.linkedScreens).forEach((id) => { dirty['screen:' + id] = { baseRev: doc.linkedScreens[id].rev, newContent: LS.contentOf(doc.linkedScreens[id]), note: '' }; });
  assert.ok(Object.keys(dirty).length >= 12, 'the golden notebook is not trivial');
  const res = RQ.requiredObjects(dirty, doc, { file: FILE, actor: { id: ELI, name: 'אלי' } });
  assert.deepStrictEqual(res.invalid, []);
  assert.ok(Object.keys(doc.sideLists).filter((id) => doc.sideLists[id].owner).every((id) => doc.sideLists[id].owner === ELI), 'a personal list is owned by the user who wrote it');
});

test('mcp notebook version: linked screens match get_linked_screens, and the printout and "my tasks" leave out what they must', () => {
  const doc = load();
  const screens = LS.list(doc, { includeHidden: true });
  assert.deepStrictEqual(ids(screens), view.screens.screens.map((s) => s.id));
  assert.deepStrictEqual(screens.map((s) => s.url), view.screens.screens.map((s) => s.url));
  assert.deepStrictEqual(screens.map((s) => s.hidden), view.screens.screens.map((s) => s.hidden));
  assert.deepStrictEqual(LS.printList(doc).map((s) => s.name), ['ג\'ירה'], 'a hidden screen is not printed');
  screens.forEach((s) => assert.deepStrictEqual(LS.validate({ name: s.name, url: s.url }), []));
  const printed = SL.printSections(doc, { userName: (id) => id }).map((s) => s.name);
  assert.deepStrictEqual(printed, ['משימות צוות', 'סביבות'], 'only shared, visible lists are printed');
  const danaTasks = SL.openTasksFor(doc, DANA, { userName: (id) => id });
  assert.deepStrictEqual(danaTasks.map((t) => t.listName), ['משימות צוות'], 'the task in Eli\'s personal list never reaches Dana');
  assert.strictEqual(danaTasks[0].dueDate, '2026-12-24');
});
