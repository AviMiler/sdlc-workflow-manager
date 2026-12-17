// Tests for the dynamic list types wired into the model: registry (fieldTypes), computed state (compute), config schema (fieldConfig), CSV, dashboard (My Tasks, assignees) and labels (format).
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const F = require('../js/model/fieldTypes.js');
const C = require('../js/model/compute.js');
const FC = require('../js/model/fieldConfig.js');
const L = require('../js/model/listTypes.js');
const CSV = require('../js/model/csv.js');
const D = require('../js/model/dashboard.js');
const FMT = require('../js/ui/format.js');
const E = require('../js/core/elements.js');
const P = require('../js/core/paths.js');
const { DANA, YOSI, T0, makeVersionDoc, item } = require('./helpers/fixtures.js');

const NOW = new Date(2026, 11, 20, 12, 0, 0); // local noon, 2026-12-20
const ctx = { userName: (id) => ({ [DANA.id]: DANA.name, [YOSI.id]: YOSI.name }[id] || id), roleName: (id) => id };
const rowEl = (data, over) => E.newElement(Object.assign({ hidden: false, order: 10, data }, over || {}), DANA, T0);

/** A version doc with one list field `itm_list0001` in the first stage holding `rows`. */
function docWith(type, rows, cfg, value, over) {
  const doc = makeVersionDoc();
  const it = item('itm_list0001', type, 'רשימה', Object.assign({ config: Object.assign(L.defaultConfig(type), cfg || {}) }, over || {}));
  it.value = Object.assign(it.value, { entries: rows || {} }, value || {});
  doc.stages[0].items.push(it);
  return doc;
}
const listOf = (doc) => P.findItem(doc, 'itm_list0001').item;

const COLS = [{ id: 'col_aaaaaaaa', label: 'שירות', kind: 'text', hidden: false }, { id: 'col_bbbbbbbb', label: 'כמות', kind: 'number', hidden: false }];
const task = (title, assignee, status, dueDate, over) => rowEl({ title, assignee, dueDate: dueDate || null, status }, over);

// ---------- registry ----------

test('the catalog lists 25 types; the eight list types sit in the "lists" group with distinct one-line Hebrew descriptions', () => {
  const cat = F.catalog();
  assert.strictEqual(cat.length, 25);
  const lists = cat.filter((t) => t.group === 'lists');
  assert.deepStrictEqual(lists.map((t) => t.id), L.LIST_TYPES);
  lists.forEach((t) => assert.match(t.description, /[א-ת]/, t.id));
  assert.strictEqual(new Set(cat.map((t) => t.description)).size, 25);
  L.LIST_TYPES.forEach((t) => { assert.strictEqual(F.isKnown(t), true); assert.strictEqual(F.hasEntries(t), true); assert.strictEqual(F.isDisplayOnly(t), false); });
});

test('defaultConfig of a list type is a fresh minRows/allowNoContent config', () => {
  assert.deepStrictEqual(F.defaultConfig('list_kv'), { minRows: 1, allowNoContent: false });
  F.defaultConfig('list_table').columns.push(1);
  assert.deepStrictEqual(F.defaultConfig('list_table').columns, []);
});

test('isComplete / isBlocked / isFilled for list fields follow the counted rows', () => {
  const kv = listOf(docWith('list_kv', { row_aaaaaaaa: rowEl({ key: 'DB', value: '' }) }));
  assert.deepStrictEqual([F.isComplete(kv), F.isBlocked(kv), F.isFilled(kv)], [true, false, true]);
  const risk = listOf(docWith('list_risks', { row_aaaaaaaa: rowEl({ description: 'עומס', severity: 'high', owner: null, status: 'open' }) }));
  assert.deepStrictEqual([F.isComplete(risk), F.isBlocked(risk), F.isFilled(risk)], [false, true, true]);
  const empty = listOf(docWith('list_text', {}));
  assert.deepStrictEqual([F.isComplete(empty), F.isBlocked(empty), F.isFilled(empty)], [false, false, false]);
});

test('csvValue of a list field is the counted rows one per line; rowProgress is exposed for status types only', () => {
  const doc = docWith('list_checklist', { row_aaaaaaaa: rowEl({ label: 'א', checked: true }), row_bbbbbbbb: rowEl({ label: 'ב', checked: false }, { order: 20 }) });
  assert.strictEqual(F.csvValue(listOf(doc), ctx), '[x] א\n[ ] ב');
  assert.deepStrictEqual(F.rowProgress(listOf(doc)), { closed: 1, total: 2 });
  assert.strictEqual(F.rowProgress(listOf(docWith('list_kv', {}))), null);
  assert.strictEqual(F.rowProgress(item('itm_t', 'task', 'x')), null);
  assert.strictEqual(F.isList('list_tasks'), true);
  assert.strictEqual(F.isList('task'), false);
});

// ---------- compute ----------

test('a valid "no content" mark completes and fills the field; without allowNoContent, or with a blank reason, it does nothing', () => {
  const ok = listOf(docWith('list_text', {}, { allowNoContent: true }, { noContent: { reason: 'אין צורך' } }));
  assert.deepStrictEqual([C.isItemComplete(ok), C.isItemFilled(ok)], [true, true]);
  const notAllowed = listOf(docWith('list_text', {}, { allowNoContent: false }, { noContent: { reason: 'אין צורך' } }));
  assert.strictEqual(C.isItemComplete(notAllowed), false);
  const blank = listOf(docWith('list_text', {}, { allowNoContent: true }, { noContent: { reason: ' ' } }));
  assert.strictEqual(C.isItemComplete(blank), false);
  const stale = listOf(docWith('list_text', { row_aaaaaaaa: rowEl({ text: 'נוסף במקביל' }) }, { allowNoContent: true }, { noContent: { reason: 'אין' } }));
  assert.strictEqual(C.isItemComplete(stale), true, 'complete by its row, not by the stale mark');
  assert.strictEqual(C.hasValidNoContent(stale), false);
});

test('a counted open high-risk row makes the field and its stage blocked; closing it clears both; "not relevant" still clears blocked', () => {
  const rows = { row_aaaaaaaa: rowEl({ description: 'עומס', severity: 'high', owner: null, status: 'open' }) };
  const doc = docWith('list_risks', rows);
  assert.strictEqual(C.isItemBlocked(listOf(doc)), true);
  assert.strictEqual(C.stageState(doc.stages[0]), 'blocked');
  assert.deepStrictEqual(C.versionState(doc, NOW).blockedItems.map((b) => b.itemId), ['itm_list0001']);
  const closed = docWith('list_risks', { row_aaaaaaaa: rowEl({ description: 'עומס', severity: 'high', owner: null, status: 'closed' }) });
  assert.strictEqual(C.isItemBlocked(listOf(closed)), false);
  const na = docWith('list_risks', rows, {}, { na: { reason: 'לא חל' } }, { allowNA: true });
  assert.strictEqual(C.isItemBlocked(listOf(na)), false);
});

test('a list field is late with its stage: the stage target date passed and the list not complete', () => {
  const doc = docWith('list_text', {}, {});
  doc.stages[0].def = E.applyChange(doc.stages[0].def, Object.assign(E.contentOf(doc.stages[0].def), { targetDate: '2026-12-01' }), { id: 'usr_dana0001', name: 'דנה' }, '2026-12-01T00:00:00.000Z', '');
  assert.strictEqual(C.isStageOverdue(doc.stages[0], NOW), true);
});

// ---------- config schema ----------

test('list types have editor controls for minRows and allowNoContent (the table also for its columns, first)', () => {
  assert.deepStrictEqual(FC.schemaFor('list_text').map((c) => [c.key, c.kind]), [['minRows', 'number'], ['allowNoContent', 'bool']]);
  assert.strictEqual(FC.schemaFor('list_text')[0].int, true);
  assert.strictEqual(FC.schemaFor('list_text')[0].min, 1);
  assert.deepStrictEqual(FC.schemaFor('list_table').map((c) => [c.key, c.kind]), [['columns', 'columns'], ['minRows', 'number'], ['allowNoContent', 'bool']]);
});

test('clean and validate delegate to the list rules (a blank-named column is reported, a table needs a column, minRows >= 1)', () => {
  const cfg = { minRows: 1, allowNoContent: false, columns: [{ id: 'col_aaaaaaaa', label: ' ', kind: 'text', hidden: false }] };
  assert.strictEqual(FC.clean('list_table', cfg).columns.length, 1);
  assert.deepStrictEqual(FC.validate('list_table', FC.clean('list_table', cfg)), ['לכל עמודה חייב להיות שם']);
  assert.deepStrictEqual(FC.validate('list_table', FC.clean('list_table', Object.assign({}, cfg, { columns: [] }))), ['בטבלה חייבת להיות לפחות עמודה אחת']);
  assert.strictEqual(FC.validate('list_table', Object.assign({}, cfg, { columns: COLS })).length, 0);
  assert.strictEqual(FC.validate('list_kv', { minRows: 0, allowNoContent: false }).length, 1);
  assert.strictEqual(FC.validate('list_kv', { minRows: 2, allowNoContent: true }).length, 0);
});

// ---------- CSV ----------

test('versionRows: a list field is one row with one text line per counted row inside the value cell, hidden rows left out, and (closed/total) in the status', () => {
  const rows = {
    row_aaaaaaaa: rowEl({ label: 'גיבוי', checked: true }), row_bbbbbbbb: rowEl({ label: 'לוגים', checked: false }, { order: 20 }),
    row_cccccccc: rowEl({ label: 'סמוי', checked: true }, { order: 30, hidden: true })
  };
  const r = CSV.versionRows(docWith('list_checklist', rows), ctx).find((x) => x[1] === 'רשימה');
  assert.strictEqual(r[2], 'צ׳קליסט דינמי');
  assert.strictEqual(r[3], '[x] גיבוי\n[ ] לוגים');
  assert.strictEqual(r[4], 'בתהליך (1/2)');
  const csv = CSV.versionCsv(docWith('list_checklist', rows), ctx);
  assert.ok(csv.indexOf('"[x] גיבוי\n[ ] לוגים"') !== -1, 'multi-line cell is quoted');
});

test('a completed status list shows "הושלם (n/n)"; a list without row status has no ratio', () => {
  const done = CSV.versionRows(docWith('list_tasks', { row_aaaaaaaa: task('א', null, 'done') }), ctx).find((x) => x[1] === 'רשימה');
  assert.strictEqual(done[4], 'הושלם (1/1)');
  const kv = CSV.versionRows(docWith('list_kv', { row_aaaaaaaa: rowEl({ key: 'k', value: 'v' }) }), ctx).find((x) => x[1] === 'רשימה');
  assert.strictEqual(kv[4], 'הושלם');
  assert.strictEqual(kv[3], 'k: v');
});

test('a valid noContent mark is exported as "אין תוכן: <reason>" and a stale one next to rows is not', () => {
  const none = CSV.versionRows(docWith('list_text', {}, { allowNoContent: true }, { noContent: { reason: 'אין תלויות' } }), ctx).find((x) => x[1] === 'רשימה');
  assert.strictEqual(none[3], 'אין תוכן: אין תלויות');
  assert.strictEqual(none[4], 'הושלם');
  const stale = CSV.versionRows(docWith('list_text', { row_aaaaaaaa: rowEl({ text: 'שורה' }) }, { allowNoContent: true }, { noContent: { reason: 'אין' } }), ctx).find((x) => x[1] === 'רשימה');
  assert.strictEqual(stale[3], 'שורה');
});

test('lastEdit of a list field reflects the newest row edit', () => {
  const late = E.newElement({ hidden: false, order: 10, data: { text: 'x' } }, YOSI, '2026-12-02T08:00:00.000Z');
  const r = CSV.versionRows(docWith('list_text', { row_aaaaaaaa: late }), ctx).find((x) => x[1] === 'רשימה');
  assert.strictEqual(r[5], YOSI.name);
});

// ---------- dashboard ----------

const YOSI_USER = { id: YOSI.id, name: YOSI.name, roles: ['docs'] };
/** A list_tasks field performed by "ops" (override with over.performers); ops is staffed by usr_ops00001 and docs by YOSI. */
const tasksDoc = (rows, over, value) => {
  const doc = docWith('list_tasks', rows, {}, value, Object.assign({ performers: ['ops'] }, over || {}));
  doc.team = { ['ops:usr_ops00001']: E.newElement({ hidden: false }, DANA, T0), ['docs:' + YOSI.id]: E.newElement({ hidden: false }, DANA, T0) };
  return doc;
};
const rowTasks = (docs, user) => D.myTasks(docs, user, NOW).filter((t) => t.kind === 'row');

test('myTasks: an open list_tasks row appears for its assignee as its own entry with the row title and due date; others do not see it', () => {
  const doc = tasksDoc({ row_aaaaaaaa: task('לעדכן DNS', YOSI.id, 'open', '2026-12-25'), row_bbbbbbbb: task('של דנה', DANA.id, 'open') });
  const mine = rowTasks([doc], YOSI_USER);
  assert.strictEqual(mine.length, 1);
  assert.deepStrictEqual(
    [mine[0].itemId, mine[0].rowId, mine[0].rowTitle, mine[0].label, mine[0].dueDate, mine[0].overdue, mine[0].blocked, mine[0].reason, mine[0].versionId, mine[0].stageName],
    ['itm_list0001', 'row_aaaaaaaa', 'לעדכן DNS', 'רשימה', '2026-12-25', false, false, 'assignee', 'ver_test0001', 'פיתוח']
  );
  assert.strictEqual(rowTasks([doc], { id: 'usr_nobody01', roles: [] }).length, 0);
});

test('myTasks: a row disappears when done, hidden or empty; the whole field when "not relevant"; and for an inactive version or a hidden field', () => {
  const rows = (over) => ({ row_aaaaaaaa: task('משימה', YOSI.id, 'open', null, over) });
  assert.strictEqual(rowTasks([tasksDoc(rows())], YOSI_USER).length, 1);
  assert.strictEqual(rowTasks([tasksDoc({ row_aaaaaaaa: task('משימה', YOSI.id, 'done') })], YOSI_USER).length, 0);
  assert.strictEqual(rowTasks([tasksDoc(rows({ hidden: true }))], YOSI_USER).length, 0);
  assert.strictEqual(rowTasks([tasksDoc({ row_aaaaaaaa: task('', YOSI.id, 'open') })], YOSI_USER).length, 0);
  assert.strictEqual(rowTasks([tasksDoc(rows(), { allowNA: true }, { na: { reason: 'לא חל' } })], YOSI_USER).length, 0);
  const released = tasksDoc(rows());
  released.meta.status = E.applyChange(released.meta.status, { value: 'released' }, DANA, T0, '');
  assert.strictEqual(rowTasks([released], YOSI_USER).length, 0);
  assert.strictEqual(rowTasks([tasksDoc(rows(), { hidden: true })], YOSI_USER).length, 0);
});

test('myTasks: a row is overdue by its own due date; the field still shows by the team rule as before', () => {
  const doc = tasksDoc({ row_aaaaaaaa: task('באיחור', YOSI.id, 'open', '2026-12-01') });
  assert.strictEqual(rowTasks([doc], YOSI_USER)[0].overdue, true);
  const byRole = D.myTasks([doc], { id: 'usr_ops00001' }, NOW);
  assert.deepStrictEqual(byRole.map((t) => [t.kind, t.itemId]).filter((x) => x[1] === 'itm_list0001'), [['field', 'itm_list0001']]);
});

test('existing field entries carry kind "field"; row entries come before the field entry of the same list', () => {
  const doc = tasksDoc({ row_aaaaaaaa: task('משימה', YOSI.id, 'open') }, { performers: ['docs'] });
  const mine = D.myTasks([doc], YOSI_USER, NOW).filter((t) => t.itemId === 'itm_list0001');
  assert.deepStrictEqual(mine.map((t) => t.kind), ['row', 'field']);
  assert.ok(D.myTasks([makeVersionDoc()], { id: 'u', roles: ['dev'] }, NOW).every((t) => t.kind === 'field'));
});

test('assigneeIds of a version row hold the team members of the field positions, then the assignees of counted list_tasks rows', () => {
  const doc = tasksDoc({ row_aaaaaaaa: task('א', YOSI.id, 'open'), row_bbbbbbbb: task('ב', DANA.id, 'open', null, { hidden: true }), row_cccccccc: task('', 'usr_empty001', 'open') });
  const built = D.buildDashboard([{ file: 'f.json', state: 'ok', doc }], { productName: (i) => i, userName: (i) => i }, NOW);
  assert.deepStrictEqual(built.rows[0].assigneeIds, ['usr_ops00001', YOSI.id], 'the ops holder (field performers), then the counted row assignee; the hidden and the untitled rows add nobody');
});

// ---------- format ----------

test('describeContent of a row: shows its data, a removed row as "הסרה", a no-content mark, and skips order', () => {
  assert.strictEqual(FMT.describeContent({ hidden: false, order: 10, data: { title: 'לעדכן', status: 'open' } }), 'כותרת: לעדכן\nסטטוס: open');
  assert.match(FMT.describeContent({ hidden: true, order: 10, data: { title: 'לעדכן' } }), /הוסרה/);
  assert.strictEqual(FMT.describeContent({ data: {}, na: null, noContent: { reason: 'אין צורך' } }), 'אין תוכן: אין צורך');
});

test('pathLabel of a list row names the row by its content; a row id the doc does not know keeps the old format', () => {
  const doc = docWith('list_tasks', { row_aaaaaaaa: task('לעדכן DNS', null, 'open') });
  assert.strictEqual(FMT.pathLabel(doc, 'item:itm_list0001.value.entries.row_aaaaaaaa'), 'פיתוח › רשימה (שורה: לעדכן DNS)');
  assert.strictEqual(FMT.pathLabel(doc, 'item:itm_list0001.value.entries.row_zzzzzzzz'), 'פיתוח › רשימה (ערך: row_zzzzzzzz)');
  assert.strictEqual(FMT.pathLabel(makeVersionDoc(), 'item:itm_gng00001.value.entries.qa'), 'שחרור › Go/No-Go (ערך: qa)');
});

test('dashboard search: words in counted rows of a list field find the version (with assignee names); hidden or empty rows and hidden fields do not', () => {
  const doc = docWith('list_tasks', {
    row_aaaaaaaa: task('לעדכן DNS', YOSI.id, 'open'),
    row_bbbbbbbb: task('שורה מוסתרת', null, 'open', null, { hidden: true })
  });
  const ctx = { productName: (i) => i, userName: (id) => (id === YOSI.id ? YOSI.name : id) };
  const rows = D.buildDashboard([{ file: 'f.json', state: 'ok', doc }], ctx, NOW).rows;
  const found = (text) => D.filterRows(rows, { text }, NOW).length;
  assert.strictEqual(found('dns'), 1, 'row title, case-insensitive');
  assert.strictEqual(found(YOSI.name.split(' ')[0]), 1, 'assignee shown by name');
  assert.strictEqual(found('dns ' + rows[0].name), 1, 'words may come from the row and the version name');
  assert.strictEqual(found('מוסתרת'), 0, 'hidden row');
  listOf(doc).def = E.applyChange(listOf(doc).def, Object.assign({}, E.contentOf(listOf(doc).def), { hidden: true }), DANA, T0, '');
  const hiddenRows = D.buildDashboard([{ file: 'f.json', state: 'ok', doc }], ctx, NOW).rows;
  assert.strictEqual(D.filterRows(hiddenRows, { text: 'dns' }, NOW).length, 0, 'hidden field');
});
