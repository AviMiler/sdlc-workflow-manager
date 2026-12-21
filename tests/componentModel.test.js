// Unit tests of the free-form component model (SPEC 5.13): blocks and their problems (componentBlocks), the library's read form, new / cloned components and blocks, the index and the archive snapshot (componentLibrary), a version's rows and field values (componentData), and the version list (versionComponents).
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const CB = require('../js/model/componentBlocks.js');
const CL = require('../js/model/componentLibrary.js');
const CD = require('../js/model/componentData.js');
const VC = require('../js/model/versionComponents.js');
const E = require('../js/core/elements.js');

const DANA = { id: 'usr_dana0001', name: 'דנה' };
const T0 = '2026-12-20T09:00:00.000Z';
const seq = () => { let i = 0; return () => ((i++ * 0.137) % 1); };
const el = (c) => E.newElement(c, DANA, T0);

function componentDoc() {
  const doc = CL.newComponent({ name: 'טופס עלייה', description: 'ד' }, DANA, T0, seq());
  doc.blocks.blk_tbl00001 = el({ type: 'table', title: 'שלבים', order: 20, hidden: false, config: { columns: [{ id: 'col_text0001', label: 'פעולה', kind: 'text' }, { id: 'col_bool0001', label: 'נבדק', kind: 'bool', hidden: true }], numbered: true, statuses: [{ id: 'sts_todo0001', label: 'לא בוצע', hidden: true }, { id: 'sts_done0001', label: 'בוצע' }] } });
  doc.blocks.blk_fld00001 = el({ type: 'fields', title: '', order: 10, hidden: false, config: { layout: 2, fields: [{ id: 'fld_text0001', label: 'build', type: 'text' }, { id: 'fld_chk00001', label: 'נבדק', type: 'checkbox', hidden: true }] } });
  doc.blocks.blk_old00001 = el({ type: 'heading', title: 'x', order: 5, hidden: false, config: {} });
  return doc;
}

test('a new component is empty (no kind, no blocks); a new block is empty and goes last; unknown block types are left out of the read form', () => {
  const doc = CL.newComponent({ name: '  טופס ', description: 'ד' }, DANA, T0, seq());
  assert.deepStrictEqual(Object.keys(doc).sort(), ['blocks', 'def', 'id', 'rev', 'schemaVersion']);
  assert.deepStrictEqual(E.contentOf(doc.def), { name: 'טופס', description: 'ד', hidden: false });
  assert.deepStrictEqual(doc.blocks, {});
  const full = componentDoc();
  const n = CL.newBlock(full, 'fields', seq());
  assert.ok(/^blk_[a-z0-9]{8}$/.test(n.id));
  assert.deepStrictEqual(n.content, { type: 'fields', title: '', order: 30, hidden: false, config: { layout: 1, fields: [] } });
  assert.deepStrictEqual(CB.newBlockContent('table', 10).config, { columns: [], numbered: false, statuses: [] });
  assert.throws(() => CB.newBlockContent('heading', 10), /Unknown block type/);
  const def = CL.normalize(full);
  assert.deepStrictEqual(def.blocks.map((b) => b.id), ['blk_fld00001', 'blk_tbl00001'], 'by order; the unknown "heading" block is left out');
  assert.deepStrictEqual(Object.keys(def).sort(), ['blocks', 'description', 'hidden', 'id', 'name']);
});

test('cloning keeps the blocks (new block ids, same parts) under "(עותק)"; the index marks damaged and newer files', () => {
  const src = componentDoc();
  const copy = CL.cloneComponent(src, DANA, T0);
  assert.notStrictEqual(copy.id, src.id);
  assert.strictEqual(copy.def.name, 'טופס עלייה (עותק)');
  const a = CL.normalize(copy).blocks;
  const b = CL.normalize(src).blocks;
  assert.deepStrictEqual(a.map((x) => x.config), b.map((x) => x.config));
  assert.ok(a.every((x) => b.every((y) => y.id !== x.id)));
  const lib = CL.fromEntries([
    { file: src.id + '.json', state: 'ok', doc: src },
    { file: 'cmp_bad00001.json', state: 'ok', doc: { id: 'cmp_other001', def: {} } },
    { file: 'cmp_new00001.json', state: 'newer', doc: { def: { name: 'חדש' } } }
  ]);
  assert.strictEqual(lib.components[src.id].state, 'ok');
  assert.strictEqual(lib.components.cmp_bad00001.state, 'damaged');
  assert.deepStrictEqual(lib.components.cmp_new00001, { state: 'newer', name: 'חדש' });
});

test('block problems: names of visible fields, columns and statuses; a select needs a visible option; hidden parts are not checked', () => {
  assert.deepStrictEqual(CB.blockProblems({ type: 'fields', config: { fields: [{ id: 'fld_a', label: ' ', type: 'text' }, { id: 'fld_b', label: 'ב', type: 'select', options: [{ id: 'opt_a', label: 'x', hidden: true }] }, { id: 'fld_c', label: '', type: 'text', hidden: true }] } }),
    ['לכל שדה חייב להיות שם', 'בשדה הבחירה "ב" יש להגדיר לפחות אפשרות אחת']);
  assert.deepStrictEqual(CB.blockProblems({ type: 'table', config: { columns: [{ id: 'col_a', label: '', kind: 'text' }, { id: 'col_b', label: 'ב', kind: 'select', options: [] }], statuses: [{ id: 'sts_a', label: '' }] } }),
    ['לכל עמודה חייב להיות שם', 'בעמודת הבחירה "ב" יש להגדיר לפחות אפשרות אחת', 'לכל סטטוס חייב להיות שם']);
  assert.deepStrictEqual(CB.blockProblems({ type: 'table', config: { columns: [], numbered: false, statuses: [] } }), []);
  const f = CB.newField('textarea', 'הערות', seq());
  assert.deepStrictEqual(Object.assign({}, f, { id: 'x' }), { id: 'x', label: 'הערות', type: 'textarea', wide: true });
  assert.deepStrictEqual(CB.newField('select', 'ב', seq()).options, []);
});

test('a field as a field item: the checkbox edits through the "task" type, a select carries its options, the rest use their own type', () => {
  assert.strictEqual(CB.fieldItem({ id: 'fld_a', label: 'נבדק', type: 'checkbox' }, { done: true }).def.type, 'task');
  const sel = CB.fieldItem({ id: 'fld_b', label: 'ב', type: 'select', options: [{ id: 'opt_a', label: 'א' }] }, {});
  assert.deepStrictEqual(sel.def.config.options, [{ id: 'opt_a', label: 'א' }]);
  assert.strictEqual(CB.fieldItem({ id: 'fld_c', label: 'מ', type: 'number' }, { value: 3 }).value.data.value, 3);
  assert.deepStrictEqual(CB.FIELD_TYPES.map((t) => t.id), ['text', 'textarea', 'number', 'date', 'person', 'select', 'link', 'checkbox']);
  assert.ok(CB.COLUMN_KINDS.some((k) => k.id === 'bool'));
});

test('rows of a table: in order, per table, numbered without hidden ones; a new row goes last; a status falls back to the first visible one', () => {
  const doc = { componentData: { cmp_a: { records: {
    rec_aaaaaaa1: el({ blockId: 'blk_tbl00001', cells: {}, status: {}, order: 20, hidden: false }),
    rec_aaaaaaa2: el({ blockId: 'blk_tbl00001', cells: {}, status: { env_a: 'sts_todo0001' }, order: 10, hidden: false }),
    rec_aaaaaaa3: el({ blockId: 'blk_tbl00001', cells: {}, status: {}, order: 15, hidden: true }),
    rec_aaaaaaa4: el({ blockId: 'blk_other001', cells: {}, status: {}, order: 1, hidden: false }),
    rec_broken01: { blockId: 'nope' }
  }, fields: { fld_text0001: el({ data: { text: '1.2' } }) } } } };
  assert.deepStrictEqual(CD.rows(doc, 'cmp_a', 'blk_tbl00001').map((r) => r.id), ['rec_aaaaaaa2', 'rec_aaaaaaa1']);
  const all = CD.rows(doc, 'cmp_a', 'blk_tbl00001', { includeHidden: true });
  assert.deepStrictEqual(CD.numbers(all), { rec_aaaaaaa2: 1, rec_aaaaaaa1: 2 });
  assert.strictEqual(CD.skippedCount(doc, 'cmp_a'), 1);
  assert.deepStrictEqual(CD.newRow(doc, 'cmp_a', 'blk_tbl00001', seq()).content, { blockId: 'blk_tbl00001', cells: {}, status: {}, order: 30, hidden: false });
  const table = CL.normalize(componentDoc()).blocks.find((b) => b.type === 'table');
  assert.strictEqual(CD.statusOf(table, all[0], 'env_a'), 'sts_todo0001', 'a stored (even hidden) status is kept');
  assert.strictEqual(CD.statusOf(table, all[1], 'env_a'), 'sts_done0001', 'else the first visible status');
  assert.strictEqual(CD.statusLabel(table, 'sts_done0001'), 'בוצע');
  assert.strictEqual(CD.statusOf({ config: { statuses: [] } }, all[1], 'env_a'), null);
  assert.deepStrictEqual(CD.valueOf(doc, 'cmp_a', 'fld_text0001'), { text: '1.2' });
  assert.deepStrictEqual(CD.valueOf(doc, 'cmp_a', 'fld_none0001'), {});
  assert.strictEqual(CD.ROW_PATH('cmp_a', 'rec_b'), 'cmp:cmp_a.rec:rec_b');
  assert.strictEqual(CD.FIELD_PATH('cmp_a', 'fld_b'), 'cmp:cmp_a.field:fld_b');
});

test('the version list: tabs, what "+" offers (the template first) and the suggestion; no component is special any more', () => {
  const a = componentDoc();
  const b = CL.cloneComponent(a, DANA, T0);
  const lib = CL.fromEntries([{ file: a.id + '.json', state: 'ok', doc: a }, { file: b.id + '.json', state: 'ok', doc: b }]);
  const version = { components: { [a.id]: el({ order: 10, hidden: false }) } };
  assert.deepStrictEqual(VC.tabs(version, lib).map((t) => [t.id, t.state]), [[a.id, 'ok']]);
  assert.deepStrictEqual(VC.addable(version, lib, [b.id]).map((x) => [x.id, x.fromTemplate]), [[b.id, true]]);
  assert.deepStrictEqual(VC.suggestion(version, lib, [a.id, b.id]), { id: b.id, name: b.def.name });
  assert.strictEqual(VC.hasForm, undefined);
});

test('the archive snapshot keeps the definitions with their blocks and is read back first', () => {
  const a = componentDoc();
  const lib = CL.fromEntries([{ file: a.id + '.json', state: 'ok', doc: a }, { file: CL.ENV_FILE, state: 'ok', doc: { environments: { env_test0001: { label: 'בדיקות', order: 10 } } } }]);
  const snap = CL.snapshotOf([a.id], lib, T0);
  assert.deepStrictEqual(Object.keys(snap.components), [a.id]);
  assert.strictEqual(snap.components[a.id].blocks.length, 2);
  const shown = CL.withSnapshot(snap, { components: {}, environments: [] });
  assert.strictEqual(shown.snapshot, true);
  assert.strictEqual(shown.components[a.id].state, 'ok');
  assert.deepStrictEqual(shown.environments.map((e) => e.id), ['env_test0001']);
  assert.strictEqual(CL.withSnapshot({ components: { [a.id]: { name: 'x' } }, environments: [] }, { components: {}, environments: [] }).components[a.id], undefined, 'a snapshot entry without blocks is not used');
});
