// Tests for js/model/sideLists.js and its consumers (CSV, print, "my tasks", computed state): the version's `sideLists` map of informational lists ("רשימות צד").
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const SL = require('../js/model/sideLists.js');
const L = require('../js/model/listTypes.js');
const CSV = require('../js/model/csv.js');
const CMP = require('../js/model/compute.js');
const R = require('../js/model/rules.js');
const D = require('../js/model/dashboard.js');
const E = require('../js/core/elements.js');
const { makeVersionDoc, DANA, YOSI, T0, T1 } = require('./helpers/fixtures.js');

const el = (content, actor, at) => E.newElement(content, actor || DANA, at || T0);
const rowEl = (data, over, actor, at) => el(Object.assign({ hidden: false, order: 10, data }, over || {}), actor, at);
const listEl = (type, name, rows, over, actor, at) => Object.assign(el(Object.assign({ name, type, config: {}, hidden: false, order: 10 }, over || {}), actor, at), { entries: rows || {} });
const ctx = { userName: (id) => ({ [DANA.id]: 'דנה כהן', [YOSI.id]: 'יוסי לוי' }[id] || id), roleName: (id) => id };
const withLists = (lists) => Object.assign(makeVersionDoc(), { sideLists: lists });

// ---------- model ----------

test('list: sorted by order then creation time then id; hidden lists only on request; damaged entries (non-object, null, array, bad key, unknown type) are skipped and counted', () => {
  const doc = withLists({
    lst_cccccccc: listEl('list_text', 'ג', {}, { order: 30 }),
    lst_aaaaaaaa: listEl('list_text', 'א', {}, { order: 10 }, DANA, T1),
    lst_bbbbbbbb: listEl('list_kv', 'ב', {}, { order: 10 }, DANA, T0),
    lst_hidden01: listEl('list_text', 'מוסתרת', {}, { order: 20, hidden: true }),
    lst_nullnull: null,
    lst_arrarray: [],
    lst_strstrst: 'x',
    bad_key: listEl('list_text', 'x'),
    lst_badtype1: listEl('list_zzz', 'x')
  });
  assert.deepStrictEqual(SL.list(doc).map((s) => s.name), ['ב', 'א', 'ג']);
  assert.deepStrictEqual(SL.list(doc, { includeHidden: true }).map((s) => s.name), ['ב', 'א', 'מוסתרת', 'ג']);
  assert.strictEqual(SL.skippedCount(doc), 5);
  assert.strictEqual(SL.visibleCount(doc), 3);
});

test('list / skippedCount tolerate a missing or non-object sideLists map', () => {
  [makeVersionDoc(), Object.assign(makeVersionDoc(), { sideLists: [] }), Object.assign(makeVersionDoc(), { sideLists: 'x' }), Object.assign(makeVersionDoc(), { sideLists: null })].forEach((doc) => {
    assert.deepStrictEqual(SL.list(doc), []);
    assert.strictEqual(SL.skippedCount(doc), 0);
    assert.strictEqual(SL.nextOrder(doc), 10);
  });
});

test('nextOrder is the highest order (hidden lists included) + 10', () => {
  const doc = withLists({ lst_aaaaaaaa: listEl('list_text', 'א', {}, { order: 30 }), lst_bbbbbbbb: listEl('list_text', 'ב', {}, { order: 70, hidden: true }) });
  assert.strictEqual(SL.nextOrder(doc), 80);
});

test('newList: a lst_ id, trimmed name, order after the last, table columns cleaned (blank option dropped), other types get an empty config', () => {
  const doc = withLists({ lst_aaaaaaaa: listEl('list_text', 'א', {}, { order: 30 }) });
  const plain = SL.newList(doc, { name: '  סיכונים  ', type: 'list_risks' });
  assert.match(plain.id, /^lst_[a-z0-9]{8}$/);
  assert.deepStrictEqual(plain.content, { name: 'סיכונים', type: 'list_risks', config: {}, hidden: false, order: 40 });
  const cols = [{ id: 'col_aaaaaaaa', label: ' שם ', kind: 'text' }, { id: 'col_bbbbbbbb', label: 'סטטוס', kind: 'select', options: [{ id: 'opt_aaaaaaaa', label: 'פתוח' }, { id: 'opt_bbbbbbbb', label: '  ' }] }];
  const table = SL.newList(doc, { name: 'טבלה', type: 'list_table', config: { columns: cols, minRows: 9, allowNoContent: true } });
  assert.deepStrictEqual(table.content.config, { columns: [{ id: 'col_aaaaaaaa', label: 'שם', kind: 'text' }, { id: 'col_bbbbbbbb', label: 'סטטוס', kind: 'select', options: [{ id: 'opt_aaaaaaaa', label: 'פתוח' }] }] },
    'minRows and allowNoContent are not part of a side list');
  assert.deepStrictEqual(SL.newList(doc, { name: 'x', type: 'list_text', config: { columns: cols } }).content.config, {}, 'columns belong to tables only');
});

test('validate: a name is required, the type must be one of the eight, a table needs a named visible column', () => {
  const ok = { name: 'x', type: 'list_text', config: {} };
  assert.deepStrictEqual(SL.validate(ok), []);
  assert.strictEqual(SL.validate(Object.assign({}, ok, { name: '   ' })).length, 1);
  assert.strictEqual(SL.validate(Object.assign({}, ok, { type: 'text' })).length, 1, 'a field type that is not a list');
  assert.strictEqual(SL.validate(Object.assign({}, ok, { type: undefined })).length, 1);
  assert.strictEqual(SL.validate({ name: 'x', type: 'list_table', config: { columns: [] } }).length, 1, 'a table without columns');
  assert.strictEqual(SL.validate({ name: 'x', type: 'list_table', config: { columns: [{ id: 'col_aaaaaaaa', label: '', kind: 'text' }] } }).length, 1, 'a column without a name');
  assert.deepStrictEqual(SL.validate({ name: 'x', type: 'list_table', config: { columns: [{ id: 'col_aaaaaaaa', label: 'ש', kind: 'text' }] } }), []);
});

test('contentOf returns exactly name, type, config, hidden and order (no rows, no metadata)', () => {
  const content = SL.contentOf(listEl('list_text', 'א', { row_aaaaaaaa: rowEl({ text: 'x' }) }, { order: 30 }));
  assert.deepStrictEqual(content, { name: 'א', type: 'list_text', config: {}, hidden: false, order: 30 });
});

test('asItem presents a side list as a field item so the list-field engine (rows, columns, text) can be reused', () => {
  const doc = withLists({ lst_aaaaaaaa: listEl('list_checklist', 'בדיקות', { row_aaaaaaaa: rowEl({ label: 'כניסה', checked: true }), row_bbbbbbbb: rowEl({ label: 'יציאה', checked: false }, { order: 20 }) }) });
  const item = SL.asItem(SL.list(doc)[0]);
  assert.strictEqual(item.def.type, 'list_checklist');
  assert.strictEqual(item.def.label, 'בדיקות');
  assert.deepStrictEqual(L.rowProgress(item), { closed: 1, total: 2 });
});

test('asItem tolerates a list whose entries are damaged (a non-object entry is ignored, non-object entries map reads as none)', () => {
  const doc = withLists({ lst_aaaaaaaa: Object.assign(listEl('list_text', 'א'), { entries: { row_aaaaaaaa: null, row_bbbbbbbb: rowEl({ text: 'ok' }) } }), lst_bbbbbbbb: Object.assign(listEl('list_text', 'ב'), { entries: 'junk' }) });
  const [a, b] = SL.list(doc).map(SL.asItem);
  assert.deepStrictEqual(L.countedRows(a).map((r) => r.data.text), ['ok']);
  assert.deepStrictEqual(L.countedRows(b), []);
});

// ---------- CSV ----------

test('CSV: one row per visible side list after every stage, stage column "רשימות צד", the list name as field, its type label, rows through the existing per-type formatter, no "הושלם"', () => {
  const doc = withLists({
    lst_aaaaaaaa: listEl('list_tasks', 'משימות', {
      row_aaaaaaaa: rowEl({ title: 'לבדוק', assignee: DANA.id, dueDate: '2026-12-10', status: 'done' }),
      row_bbbbbbbb: rowEl({ title: 'לשחרר', assignee: null, dueDate: null, status: 'open' }, { order: 20 }, YOSI, T1)
    }),
    lst_bbbbbbbb: listEl('list_text', 'הערות', { row_aaaaaaaa: rowEl({ text: 'שורה א' }), row_bbbbbbbb: rowEl({ text: 'שורה ב' }, { order: 20 }) }, { order: 20 }),
    lst_hidden01: listEl('list_text', 'מוסתרת', { row_aaaaaaaa: rowEl({ text: 'סוד' }) }, { order: 30, hidden: true })
  });
  const rows = CSV.versionRows(doc, ctx);
  const side = rows.filter((r) => r[0] === 'רשימות צד');
  assert.strictEqual(rows.indexOf(side[0]), rows.length - 2, 'after the stages');
  assert.deepStrictEqual(side.map((r) => r.slice(1, 4)), [
    ['משימות', 'רשימת משימות', '[x] לבדוק (דנה כהן, 2026-12-10)\n[ ] לשחרר'],
    ['הערות', 'רשימת טקסט', 'שורה א\nשורה ב']
  ]);
  assert.strictEqual(side[0][4], '(1/2)', 'a status type shows closed/total, never "הושלם"');
  assert.strictEqual(side[1][4], '', 'a type without a status shows nothing');
  assert.strictEqual(side[0][5], 'יוסי לוי', 'updated by: the latest edit of the list or its rows');
  assert.strictEqual(side[0][6], T1);
  assert.ok(!JSON.stringify(rows).includes('סוד'), 'a hidden list is not exported');
});

test('CSV: hidden rows and rows without main content are not exported; a list with nothing to export still gets its row', () => {
  const doc = withLists({ lst_aaaaaaaa: listEl('list_text', 'הערות', { row_aaaaaaaa: rowEl({ text: 'גלוי' }), row_bbbbbbbb: rowEl({ text: 'מוסתר' }, { hidden: true, order: 20 }), row_cccccccc: rowEl({ text: '  ' }, { order: 30 }) }), lst_bbbbbbbb: listEl('list_kv', 'ריקה', {}, { order: 20 }) });
  const side = CSV.versionRows(doc, ctx).filter((r) => r[0] === 'רשימות צד');
  assert.strictEqual(side[0][3], 'גלוי');
  assert.deepStrictEqual(side[1].slice(1, 4), ['ריקה', 'מפתח וערך', '']);
});

test('CSV: no side lists means exactly the rows there were before; a damaged entry never throws', () => {
  const plain = CSV.versionRows(makeVersionDoc(), ctx);
  assert.deepStrictEqual(CSV.versionRows(withLists({}), ctx), plain);
  assert.deepStrictEqual(CSV.versionRows(withLists({ lst_nullnull: null, bad: 5 }), ctx), plain);
});

test('CSV: a formula-looking list name or value is neutralised by the existing cell guard', () => {
  const doc = withLists({ lst_aaaaaaaa: listEl('list_text', '=HYPERLINK("x")', { row_aaaaaaaa: rowEl({ text: '=1+1' }) }) });
  const csv = CSV.versionCsv(doc, ctx);
  assert.ok(csv.includes("'=HYPERLINK"));
  assert.ok(csv.includes("'=1+1"));
});

// ---------- print ----------

test('printSections: each visible list as name, type label and the clean table of its counted rows; hidden lists and hidden rows left out', () => {
  const doc = withLists({
    lst_aaaaaaaa: listEl('list_kv', 'הגדרות', { row_aaaaaaaa: rowEl({ key: 'a', value: '1' }), row_bbbbbbbb: rowEl({ key: 'b', value: '2' }, { hidden: true, order: 20 }) }),
    lst_hidden01: listEl('list_kv', 'חבוי', { row_aaaaaaaa: rowEl({ key: 'x', value: 'y' }) }, { order: 20, hidden: true })
  });
  assert.deepStrictEqual(SL.printSections(doc, ctx), [{ id: 'lst_aaaaaaaa', name: 'הגדרות', typeLabel: 'מפתח וערך', headers: ['מפתח', 'ערך'], rows: [['a', '1']] }]);
  assert.deepStrictEqual(SL.printSections(makeVersionDoc(), ctx), [], 'nothing to print when there are none');
});

// ---------- my tasks ----------

test('my tasks: an open row of a side list_tasks assigned to me appears (active versions only), a done row, another assignee, a hidden row and a hidden list do not', () => {
  const doc = withLists({
    lst_aaaaaaaa: listEl('list_tasks', 'משימות צד', {
      row_aaaaaaaa: rowEl({ title: 'פתוחה', assignee: YOSI.id, dueDate: '2026-12-01', status: 'open' }),
      row_bbbbbbbb: rowEl({ title: 'בוצעה', assignee: YOSI.id, status: 'done' }, { order: 20 }),
      row_cccccccc: rowEl({ title: 'של דנה', assignee: DANA.id, status: 'open' }, { order: 30 }),
      row_dddddddd: rowEl({ title: 'מוסתרת', assignee: YOSI.id, status: 'open' }, { order: 40, hidden: true })
    }),
    lst_hidden01: listEl('list_tasks', 'חבויה', { row_aaaaaaaa: rowEl({ title: 'x', assignee: YOSI.id, status: 'open' }) }, { order: 20, hidden: true }),
    lst_bbbbbbbb: listEl('list_text', 'טקסט', { row_aaaaaaaa: rowEl({ text: 'y' }) }, { order: 30 })
  });
  const mine = D.myTasks([doc], YOSI, '2026-12-05T00:00:00Z').filter((t) => t.kind === 'row');
  assert.strictEqual(mine.length, 1);
  assert.deepStrictEqual({ rowTitle: mine[0].rowTitle, label: mine[0].label, stageName: mine[0].stageName, itemId: mine[0].itemId, dueDate: mine[0].dueDate, overdue: mine[0].overdue, assignee: mine[0].assignee, blocked: mine[0].blocked, sideList: mine[0].sideList },
    { rowTitle: 'פתוחה', label: 'משימות צד', stageName: 'רשימות צד', itemId: 'lst_aaaaaaaa', dueDate: '2026-12-01', overdue: true, assignee: YOSI.id, blocked: false, sideList: true });
  const released = Object.assign({}, doc, { meta: Object.assign({}, doc.meta, { status: el({ value: 'released' }) }) });
  assert.deepStrictEqual(D.myTasks([released], YOSI, '2026-12-05T00:00:00Z').filter((t) => t.kind === 'row'), [], 'an inactive version has no tasks');
});

test('my tasks: side-list rows come after the version\'s field entries and before the staffing entries', () => {
  const doc = withLists({ lst_aaaaaaaa: listEl('list_tasks', 'משימות צד', { row_aaaaaaaa: rowEl({ title: 'ט', assignee: YOSI.id, status: 'open' }) }) });
  doc.team = { ['dev:' + YOSI.id]: el({ hidden: false }) };
  const kinds = D.myTasks([doc], YOSI, '2026-12-05T00:00:00Z').map((t) => t.kind);
  assert.ok(kinds.indexOf('row') > kinds.lastIndexOf('field'), kinds.join());
  assert.ok(kinds.indexOf('row') < kinds.indexOf('staff') || kinds.indexOf('staff') === -1, kinds.join());
});

// ---------- informational only ----------

test('side lists never reach progress, stage state, blocked/overdue, the release gate or the dashboard summary, even a high open risk', () => {
  const plain = makeVersionDoc();
  const risky = withLists({
    lst_aaaaaaaa: listEl('list_risks', 'סיכונים', { row_aaaaaaaa: rowEl({ description: 'קריטי', severity: 'high', owner: null, status: 'open' }) }),
    lst_bbbbbbbb: listEl('list_tasks', 'משימות', { row_aaaaaaaa: rowEl({ title: 'מאחרת', assignee: DANA.id, dueDate: '2020-01-01', status: 'open' }) }, { order: 20 })
  });
  assert.deepStrictEqual(CMP.versionState(risky, '2026-12-05T00:00:00Z'), CMP.versionState(plain, '2026-12-05T00:00:00Z'));
  assert.deepStrictEqual(R.checkStatusChange(risky, 'released'), R.checkStatusChange(plain, 'released'));
  assert.deepStrictEqual(risky.stages.map((s) => CMP.stageState(s)), plain.stages.map((s) => CMP.stageState(s)));
  const dash = (doc) => D.buildDashboard([{ file: 'v.json', state: 'ok', doc }], { productName: () => 'מ', userName: (id) => id }, '2026-12-05T00:00:00Z').rows[0];
  const pick = (r) => [r.progressPercent, r.alerts, r.alertList, r.blockedItems, r.overdueStages, r.stageStates, r.assigneeIds];
  assert.deepStrictEqual(pick(dash(risky)), pick(dash(plain)));
});

test('side-list content is not found by the dashboard keyword search or the assignee filter', () => {
  const risky = withLists({ lst_aaaaaaaa: listEl('list_tasks', 'משימות סודיות', { row_aaaaaaaa: rowEl({ title: 'ייחודי-למטרה', assignee: DANA.id, status: 'open' }) }) });
  const rows = D.buildDashboard([{ file: 'v.json', state: 'ok', doc: risky }], { productName: () => 'מ', userName: (id) => id }, '2026-12-05T00:00:00Z').rows;
  assert.strictEqual(D.filterRows(rows, { text: 'ייחודי-למטרה' }, '2026-12-05').length, 0);
  assert.strictEqual(D.filterRows(rows, { text: 'משימות סודיות' }, '2026-12-05').length, 0);
  assert.strictEqual(D.filterRows(rows, { assignee: DANA.id }, '2026-12-05').length, 0);
  assert.strictEqual(D.filterRows(rows, { text: 'גבייה' }, '2026-12-05').length, 1, 'control: the search itself works on the version name');
});

// ---------- labels in conflict and error messages ----------

const FMT = require('../js/ui/format.js');
const VE = require('../js/model/versionEdit.js');

test('pathLabel names a side list and a row of it (by the list name and the row title); an unknown list falls back to its id', () => {
  const doc = withLists({ lst_aaaaaaaa: listEl('list_tasks', 'סיכונים', { row_aaaaaaaa: rowEl({ title: 'לבדוק', assignee: null, status: 'open' }) }) });
  assert.strictEqual(FMT.pathLabel(doc, 'sidelist:lst_aaaaaaaa'), 'רשימת צד: סיכונים');
  assert.strictEqual(FMT.pathLabel(doc, 'sidelist:lst_aaaaaaaa.entries.row_aaaaaaaa'), 'רשימת צד: סיכונים (שורה: לבדוק)');
  assert.strictEqual(FMT.pathLabel(doc, 'sidelist:lst_aaaaaaaa.entries.row_zzzzzzzz'), 'רשימת צד: סיכונים (שורה: row_zzzzzzzz)');
  assert.strictEqual(FMT.pathLabel(doc, 'sidelist:lst_unknown1'), 'רשימת צד: lst_unknown1');
});

test('describeContent shows a side-list element without its bookkeeping (order, hidden flag as "הוסתר"), like a linked screen', () => {
  const text = FMT.describeContent({ name: 'סיכונים', type: 'list_text', config: {}, hidden: true, order: 10 });
  assert.match(text, /שם: סיכונים/);
  assert.match(text, /הוסתר/);
  assert.doesNotMatch(text, /סדר/);
  assert.doesNotMatch(text, /הגדרות/, 'an empty config is not a line');
});

test('isSideListDirty: true for the list element or any row of it, false for another list and for plain edits', () => {
  const session = { dirty: { 'sidelist:lst_aaaaaaaa.entries.row_aaaaaaaa': {}, 'meta.notes': {}, 'sidelist:lst_bbbbbbbb': {} } };
  assert.strictEqual(VE.isSideListDirty(session, 'lst_aaaaaaaa'), true, 'a row of it');
  assert.strictEqual(VE.isSideListDirty(session, 'lst_bbbbbbbb'), true, 'the list itself');
  assert.strictEqual(VE.isSideListDirty(session, 'lst_cccccccc'), false);
  assert.strictEqual(VE.isSideListDirty({ dirty: { 'meta.notes': {} } }, 'lst_aaaaaaaa'), false);
});
