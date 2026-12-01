// Tests for js/model/listTypes.js: row schema per dynamic list type, counted/closed/blocked rules, ordering, text/CSV/print output, My Tasks rows, config cleaning.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const L = require('../js/model/listTypes.js');
const E = require('../js/core/elements.js');
const { DANA, T0, T1 } = require('./helpers/fixtures.js');

const NAMES = { usr_dana0001: 'דנה כהן', usr_yosi0001: 'יוסי לוי' };
const ctx = { userName: (id) => NAMES[id] || id };

/** A row element as stored under value.entries. */
const rowEl = (data, over) => E.newElement(Object.assign({ hidden: false, order: 10, data }, over || {}), DANA, T0);
/** An item of `type` whose rows are given as {rowId: element}. */
const listItem = (type, rows, cfg, value) => ({
  id: 'itm_list0001',
  def: { type, label: 'L', config: Object.assign(L.defaultConfig(type), cfg || {}) },
  value: Object.assign({ data: {}, na: null, noContent: null, entries: rows || {} }, value || {})
});
const COLS = [
  { id: 'col_aaaaaaaa', label: 'שירות', kind: 'text', hidden: false },
  { id: 'col_bbbbbbbb', label: 'כמות', kind: 'number', hidden: false },
  { id: 'col_cccccccc', label: 'סביבה', kind: 'select', hidden: false, options: [{ id: 'opt_prod0001', label: 'ייצור' }, { id: 'opt_test0001', label: 'בדיקות', hidden: true }] },
  { id: 'col_dddddddd', label: 'אחראי', kind: 'person', hidden: false },
  { id: 'col_eeeeeeee', label: 'ישן', kind: 'text', hidden: true }
];

test('eight list types exist; four have a row status; defaults hold exactly minRows and allowNoContent (plus columns for the table)', () => {
  assert.deepStrictEqual(L.LIST_TYPES, ['list_table', 'list_checklist', 'list_links', 'list_text', 'list_tasks', 'list_runbook', 'list_kv', 'list_risks']);
  assert.deepStrictEqual(L.LIST_TYPES.filter(L.hasStatus), ['list_checklist', 'list_tasks', 'list_runbook', 'list_risks']);
  assert.strictEqual(L.isList('list_kv'), true);
  assert.strictEqual(L.isList('checklist'), false);
  assert.deepStrictEqual(L.defaultConfig('list_text'), { minRows: 1, allowNoContent: false });
  assert.deepStrictEqual(L.defaultConfig('list_table'), { minRows: 1, allowNoContent: false, columns: [] });
});

test('a row without main content is not counted even if other cells are filled; hidden rows are not counted', () => {
  const item = listItem('list_checklist', {
    row_aaaaaaaa: rowEl({ label: 'בדיקת גיבוי', checked: false }),
    row_bbbbbbbb: rowEl({ label: '   ', checked: true }),
    row_cccccccc: rowEl({ label: 'מוסתר', checked: false }, { hidden: true })
  });
  assert.deepStrictEqual(L.countedRows(item).map((r) => r.id), ['row_aaaaaaaa']);
});

test('main content per type: kv needs a key (value alone does not count), links need a url, table needs one non-empty visible cell', () => {
  assert.strictEqual(L.hasMain('list_kv', {}, { key: '', value: 'x' }), false);
  assert.strictEqual(L.hasMain('list_kv', {}, { key: 'k', value: '' }), true);
  assert.strictEqual(L.hasMain('list_links', {}, { url: '', label: 'תיאור' }), false);
  assert.strictEqual(L.hasMain('list_links', {}, { url: 'https://x', label: '' }), true);
  assert.strictEqual(L.hasMain('list_text', {}, { text: '' }), false);
  assert.strictEqual(L.hasMain('list_tasks', {}, { title: 'משימה', assignee: null }), true);
  assert.strictEqual(L.hasMain('list_runbook', {}, { seq: 1, step: '' }), false);
  assert.strictEqual(L.hasMain('list_risks', {}, { description: ' ', severity: 'high', status: 'open' }), false);
  const cfg = { columns: COLS };
  assert.strictEqual(L.hasMain('list_table', cfg, { cells: {} }), false);
  assert.strictEqual(L.hasMain('list_table', cfg, { cells: { col_aaaaaaaa: '  ' } }), false);
  assert.strictEqual(L.hasMain('list_table', cfg, { cells: { col_bbbbbbbb: 0 } }), true, 'zero is a value');
  assert.strictEqual(L.hasMain('list_table', cfg, { cells: { col_eeeeeeee: 'במסתור' } }), false, 'a hidden column cell is ignored');
});

test('complete needs minRows counted rows, and for status types every counted row closed; empty rows never block completion', () => {
  const open = { label: 'א', checked: false };
  const done = { label: 'ב', checked: true };
  assert.strictEqual(L.complete(listItem('list_checklist', {})), false);
  assert.strictEqual(L.complete(listItem('list_checklist', { row_aaaaaaaa: rowEl(done) })), true);
  assert.strictEqual(L.complete(listItem('list_checklist', { row_aaaaaaaa: rowEl(done), row_bbbbbbbb: rowEl(open) })), false);
  assert.strictEqual(L.complete(listItem('list_checklist', { row_aaaaaaaa: rowEl(done), row_bbbbbbbb: rowEl({ label: '', checked: false }) })), true);
  assert.strictEqual(L.complete(listItem('list_checklist', { row_aaaaaaaa: rowEl(done), row_bbbbbbbb: rowEl(open, { hidden: true }) })), true);
  assert.strictEqual(L.complete(listItem('list_kv', { row_aaaaaaaa: rowEl({ key: 'k', value: '' }) })), true, 'no status: counted row is enough');
  const two = { row_aaaaaaaa: rowEl({ text: 'א' }), row_bbbbbbbb: rowEl({ text: 'ב' }) };
  assert.strictEqual(L.complete(listItem('list_text', two, { minRows: 3 })), false);
  assert.strictEqual(L.complete(listItem('list_text', two, { minRows: 2 })), true);
});

test('closed means: checklist checked, task done, runbook done, risk closed', () => {
  assert.strictEqual(L.isClosed('list_checklist', { checked: true }), true);
  assert.strictEqual(L.isClosed('list_tasks', { status: 'in_progress' }), false);
  assert.strictEqual(L.isClosed('list_tasks', { status: 'done' }), true);
  assert.strictEqual(L.isClosed('list_runbook', { done: true }), true);
  assert.strictEqual(L.isClosed('list_risks', { status: 'open' }), false);
  assert.strictEqual(L.isClosed('list_risks', { status: 'closed' }), true);
  assert.strictEqual(L.isClosed('list_kv', {}), false);
});

test('list_risks is blocked only by a counted row that is open AND high; low/medium open rows block completion but not the field', () => {
  const risk = (severity, status, over, desc) => rowEl({ description: desc === undefined ? 'סיכון' : desc, severity, owner: null, status }, over);
  assert.strictEqual(L.blocked(listItem('list_risks', { row_aaaaaaaa: risk('high', 'open') })), true);
  assert.strictEqual(L.blocked(listItem('list_risks', { row_aaaaaaaa: risk('high', 'closed') })), false);
  assert.strictEqual(L.blocked(listItem('list_risks', { row_aaaaaaaa: risk('high', 'open', { hidden: true }) })), false);
  assert.strictEqual(L.blocked(listItem('list_risks', { row_aaaaaaaa: risk('high', 'open', {}, '') })), false, 'an empty row is not counted');
  const medium = listItem('list_risks', { row_aaaaaaaa: risk('medium', 'open'), row_bbbbbbbb: risk('low', 'open') });
  assert.strictEqual(L.blocked(medium), false);
  assert.strictEqual(L.complete(medium), false);
  assert.strictEqual(L.blocked(listItem('list_tasks', { row_aaaaaaaa: rowEl({ title: 'x', status: 'open' }) })), false);
});

test('noContentValid needs allowNoContent, a non-blank reason and zero counted rows; a stale mark after a parallel add is ignored', () => {
  const mark = { noContent: { reason: 'אין תלויות' } };
  assert.strictEqual(L.noContentValid(listItem('list_text', {}, { allowNoContent: true }, mark)), true);
  assert.strictEqual(L.noContentValid(listItem('list_text', {}, { allowNoContent: false }, mark)), false);
  assert.strictEqual(L.noContentValid(listItem('list_text', {}, { allowNoContent: true }, { noContent: { reason: '  ' } })), false);
  assert.strictEqual(L.noContentValid(listItem('list_text', {}, { allowNoContent: true })), false);
  const stale = listItem('list_text', { row_aaaaaaaa: rowEl({ text: 'נוסף במקביל' }) }, { allowNoContent: true }, mark);
  assert.strictEqual(L.noContentValid(stale), false);
  const hiddenOnly = listItem('list_text', { row_aaaaaaaa: rowEl({ text: 'x' }, { hidden: true }) }, { allowNoContent: true }, mark);
  assert.strictEqual(L.noContentValid(hiddenOnly), true);
});

test('filled is true once any row is counted', () => {
  assert.strictEqual(L.filled(listItem('list_kv', {})), false);
  assert.strictEqual(L.filled(listItem('list_kv', { row_aaaaaaaa: rowEl({ key: '', value: 'x' }) })), false);
  assert.strictEqual(L.filled(listItem('list_kv', { row_aaaaaaaa: rowEl({ key: 'k', value: '' }) })), true);
});

test('rows sort by order, then at, then id; a runbook sorts by seq first', () => {
  const at = (data, order, when) => { const e = rowEl(data, { order }); e.at = when; return e; };
  const entries = {
    row_cccccccc: at({ text: 'c' }, 10, T1),
    row_bbbbbbbb: at({ text: 'b' }, 10, T0),
    row_aaaaaaaa: at({ text: 'a' }, 10, T0),
    row_dddddddd: at({ text: 'd' }, 5, T1)
  };
  assert.deepStrictEqual(L.rowsOf(entries, 'list_text').map((r) => r.id), ['row_dddddddd', 'row_aaaaaaaa', 'row_bbbbbbbb', 'row_cccccccc']);
  const rb = {
    row_aaaaaaaa: at({ seq: 3, step: 'ג' }, 10, T0),
    row_bbbbbbbb: at({ seq: 1, step: 'א' }, 30, T0),
    row_cccccccc: at({ seq: 2, step: 'ב' }, 20, T0)
  };
  assert.deepStrictEqual(L.rowsOf(rb, 'list_runbook').map((r) => r.id), ['row_bbbbbbbb', 'row_cccccccc', 'row_aaaaaaaa']);
});

test('rowsOf leaves out hidden rows unless includeHidden is set', () => {
  const entries = { row_aaaaaaaa: rowEl({ text: 'a' }), row_bbbbbbbb: rowEl({ text: 'b' }, { hidden: true }) };
  assert.deepStrictEqual(L.rowsOf(entries, 'list_text').map((r) => r.id), ['row_aaaaaaaa']);
  assert.deepStrictEqual(L.rowsOf(entries, 'list_text', { includeHidden: true }).map((r) => r.id), ['row_aaaaaaaa', 'row_bbbbbbbb']);
});

test('nextOrder is max+10 counting hidden rows, 10 for the first row; newRow gives a row_ id, rev-less content and blank data per type', () => {
  assert.strictEqual(L.nextOrder({}), 10);
  assert.strictEqual(L.nextOrder({ row_aaaaaaaa: rowEl({}, { order: 40 }), row_bbbbbbbb: rowEl({}, { order: 70, hidden: true }) }), 80);
  const r = L.newRow('list_tasks', {}, {});
  assert.match(r.id, /^row_[a-z0-9]{8}$/);
  assert.deepStrictEqual(r.content, { hidden: false, order: 10, data: { title: '', assignee: null, dueDate: null, status: 'open' } });
  assert.deepStrictEqual(L.newRow('list_risks', {}, {}).content.data, { description: '', severity: 'medium', owner: null, status: 'open' });
  assert.deepStrictEqual(L.newRow('list_checklist', {}, {}).content.data, { label: '', checked: false });
  assert.deepStrictEqual(L.newRow('list_table', { columns: COLS }, {}).content.data, { cells: {} });
});

test('a new runbook row gets seq = highest seq + 1 (hidden rows included)', () => {
  const entries = { row_aaaaaaaa: rowEl({ seq: 4, step: 'x' }), row_bbbbbbbb: rowEl({ seq: 7, step: 'y' }, { hidden: true }) };
  const c = L.newRow('list_runbook', {}, entries).content;
  assert.strictEqual(c.data.seq, 8);
  assert.deepStrictEqual(c.data, { seq: 8, step: '', performer: null, plannedTime: null, actualTime: null, done: false, rollback: '' });
  assert.strictEqual(L.newRow('list_runbook', {}, {}).content.data.seq, 1);
});

test('editRow changes one key and leaves the rest; ticking runbook done fills an empty actualTime only', () => {
  const data = { seq: 1, step: 'פריסה', performer: null, plannedTime: null, actualTime: null, done: false, rollback: '' };
  const done = L.editRow('list_runbook', {}, data, 'done', true, '2026-12-01T10:30');
  assert.strictEqual(done.done, true);
  assert.strictEqual(done.actualTime, '2026-12-01T10:30');
  assert.strictEqual(done.step, 'פריסה');
  assert.strictEqual(data.done, false, 'input untouched');
  const kept = L.editRow('list_runbook', {}, Object.assign({}, data, { actualTime: '2026-12-01T09:00' }), 'done', true, '2026-12-01T10:30');
  assert.strictEqual(kept.actualTime, '2026-12-01T09:00');
  const unticked = L.editRow('list_runbook', {}, done, 'done', false, '2026-12-01T11:00');
  assert.strictEqual(unticked.actualTime, '2026-12-01T10:30', 'unticking keeps the recorded time');
});

test('editRow on a table writes into cells by column id and drops a cell that became empty', () => {
  const a = L.editRow('list_table', { columns: COLS }, { cells: { col_aaaaaaaa: 'x' } }, 'col_bbbbbbbb', 5, '');
  assert.deepStrictEqual(a, { cells: { col_aaaaaaaa: 'x', col_bbbbbbbb: 5 } });
  assert.deepStrictEqual(L.editRow('list_table', { columns: COLS }, a, 'col_aaaaaaaa', '', ''), { cells: { col_bbbbbbbb: 5 } });
});

test('columnsFor: table columns come from config (hidden ones only on request) with get/set; fixed types list their fields with the main one marked', () => {
  const vis = L.columnsFor('list_table', { columns: COLS });
  assert.deepStrictEqual(vis.map((c) => c.label), ['שירות', 'כמות', 'סביבה', 'אחראי']);
  assert.deepStrictEqual(vis.map((c) => c.kind), ['text', 'number', 'select', 'person']);
  assert.strictEqual(L.columnsFor('list_table', { columns: COLS }, { includeHidden: true }).length, 5);
  assert.strictEqual(vis[1].get({ cells: { col_bbbbbbbb: 3 } }), 3);
  assert.deepStrictEqual(vis[0].set({ cells: {} }, 'x'), { cells: { col_aaaaaaaa: 'x' } });
  const risks = L.columnsFor('list_risks', {});
  assert.deepStrictEqual(risks.map((c) => c.key), ['description', 'severity', 'owner', 'status']);
  assert.deepStrictEqual(risks.filter((c) => c.main).map((c) => c.key), ['description']);
  assert.deepStrictEqual(risks[1].options.map((o) => o.id), ['low', 'medium', 'high']);
  assert.deepStrictEqual(L.columnsFor('list_links', {}).map((c) => c.kind), ['url', 'text']);
});

test('rowText gives the CSV line of every type, person ids shown as names', () => {
  const t = (type, data, cfg) => L.rowText(type, cfg || {}, data, ctx);
  assert.strictEqual(t('list_table', { cells: { col_aaaaaaaa: 'billing', col_bbbbbbbb: 3, col_cccccccc: 'opt_prod0001', col_dddddddd: 'usr_dana0001', col_eeeeeeee: 'סמוי' } }, { columns: COLS }),
    'שירות=billing; כמות=3; סביבה=ייצור; אחראי=דנה כהן');
  assert.strictEqual(t('list_checklist', { label: 'גיבוי', checked: true }), '[x] גיבוי');
  assert.strictEqual(t('list_checklist', { label: 'גיבוי', checked: false }), '[ ] גיבוי');
  assert.strictEqual(t('list_links', { url: 'https://jira/X-1', label: 'טיקט' }), 'טיקט — https://jira/X-1');
  assert.strictEqual(t('list_links', { url: 'M:\\docs', label: '' }), 'M:\\docs');
  assert.strictEqual(t('list_text', { text: 'שורה' }), 'שורה');
  assert.strictEqual(t('list_tasks', { title: 'לעדכן', assignee: 'usr_yosi0001', dueDate: '2026-12-05', status: 'open' }), '[ ] לעדכן (יוסי לוי, 2026-12-05)');
  assert.strictEqual(t('list_tasks', { title: 'לעדכן', assignee: null, dueDate: null, status: 'done' }), '[x] לעדכן');
  assert.strictEqual(t('list_tasks', { title: 'לעדכן', assignee: null, dueDate: null, status: 'in_progress' }), '[ב] לעדכן');
  assert.strictEqual(t('list_runbook', { seq: 2, step: 'פריסה', performer: 'usr_dana0001', plannedTime: '2026-12-01T10:00', actualTime: '2026-12-01T10:20', done: true, rollback: 'חזרה לגרסה קודמת' }),
    '2. פריסה (דנה כהן, 2026-12-01 10:00→2026-12-01 10:20) [x] rollback: חזרה לגרסה קודמת');
  assert.strictEqual(t('list_runbook', { seq: 1, step: 'הכנה', performer: null, plannedTime: null, actualTime: null, done: false, rollback: '' }), '1. הכנה [ ]');
  assert.strictEqual(t('list_kv', { key: 'DB', value: 'prod-1' }), 'DB: prod-1');
  assert.strictEqual(t('list_risks', { description: 'עומס', severity: 'high', owner: 'usr_dana0001', status: 'open' }), '[פתוח] גבוהה — עומס (דנה כהן)');
  assert.strictEqual(t('list_risks', { description: 'עומס', severity: 'low', owner: null, status: 'closed' }), '[סגור] נמוכה — עומס');
});

test('csvValue joins only counted rows, one per line, in row order', () => {
  const item = listItem('list_text', {
    row_bbbbbbbb: rowEl({ text: 'שניה' }, { order: 20 }),
    row_aaaaaaaa: rowEl({ text: 'ראשונה' }, { order: 10 }),
    row_cccccccc: rowEl({ text: 'מוסתרת' }, { order: 5, hidden: true }),
    row_dddddddd: rowEl({ text: '' }, { order: 1 })
  });
  assert.strictEqual(L.csvValue(item, ctx), 'ראשונה\nשניה');
  assert.strictEqual(L.csvValue(listItem('list_text', {}), ctx), '');
});

test('rowProgress is closed/total over counted rows for status types and null for the others', () => {
  const item = listItem('list_checklist', {
    row_aaaaaaaa: rowEl({ label: 'א', checked: true }), row_bbbbbbbb: rowEl({ label: 'ב', checked: false }),
    row_cccccccc: rowEl({ label: 'ג', checked: true }, { hidden: true }), row_dddddddd: rowEl({ label: '', checked: true })
  });
  assert.deepStrictEqual(L.rowProgress(item), { closed: 1, total: 2 });
  assert.strictEqual(L.rowProgress(listItem('list_kv', {})), null);
  assert.deepStrictEqual(L.rowProgress(listItem('list_checklist', {})), { closed: 0, total: 0 });
});

test('printTable: headers and one row of text per counted row; done flags print as check boxes; a valid noContent is reported', () => {
  const item = listItem('list_checklist', {
    row_aaaaaaaa: rowEl({ label: 'גיבוי', checked: true }), row_bbbbbbbb: rowEl({ label: 'לוגים', checked: false }), row_cccccccc: rowEl({ label: 'סמוי', checked: true }, { hidden: true })
  });
  assert.deepStrictEqual(L.printTable(item, ctx), { headers: ['בוצע', 'פריט'], rows: [['☑', 'גיבוי'], ['☐', 'לוגים']], noContent: null });
  const tbl = listItem('list_table', { row_aaaaaaaa: rowEl({ cells: { col_aaaaaaaa: 'billing', col_dddddddd: 'usr_yosi0001' } }) }, { columns: COLS });
  assert.deepStrictEqual(L.printTable(tbl, ctx), { headers: ['שירות', 'כמות', 'סביבה', 'אחראי'], rows: [['billing', '', '', 'יוסי לוי']], noContent: null });
  const none = listItem('list_text', {}, { allowNoContent: true }, { noContent: { reason: 'אין צורך' } });
  assert.deepStrictEqual(L.printTable(none, ctx), { headers: ['טקסט'], rows: [], noContent: 'אין צורך' });
});

test('rowTitle names a row for history and My Tasks: main content (first filled cell for a table), shortened, even for a hidden row', () => {
  const item = listItem('list_tasks', { row_aaaaaaaa: rowEl({ title: 'לעדכן DNS', status: 'open' }, { hidden: true }), row_bbbbbbbb: rowEl({ title: 'ש'.repeat(60), status: 'open' }) });
  assert.strictEqual(L.rowTitle(item, 'row_aaaaaaaa', ctx), 'לעדכן DNS');
  assert.strictEqual(L.rowTitle(item, 'row_bbbbbbbb', ctx), 'ש'.repeat(40) + '…');
  assert.strictEqual(L.rowTitle(item, 'row_zzzzzzzz', ctx), 'row_zzzzzzzz');
  const tbl = listItem('list_table', { row_aaaaaaaa: rowEl({ cells: { col_bbbbbbbb: 7, col_dddddddd: 'usr_dana0001' } }) }, { columns: COLS });
  assert.strictEqual(L.rowTitle(tbl, 'row_aaaaaaaa', ctx), '7');
});

test('openTasksFor lists counted, not-done rows of list_tasks assigned to the user, with their own due date', () => {
  const t = (title, assignee, status, over, dueDate) => rowEl({ title, assignee, dueDate: dueDate || null, status }, over);
  const item = listItem('list_tasks', {
    row_aaaaaaaa: t('פתוחה', 'usr_yosi0001', 'open', {}, '2026-12-05'),
    row_bbbbbbbb: t('סגורה', 'usr_yosi0001', 'done'),
    row_cccccccc: t('של דנה', 'usr_dana0001', 'open'),
    row_dddddddd: t('מוסתרת', 'usr_yosi0001', 'open', { hidden: true }),
    row_eeeeeeee: t('', 'usr_yosi0001', 'open'),
    row_ffffffff: t('בתהליך', 'usr_yosi0001', 'in_progress', { order: 20 })
  });
  assert.deepStrictEqual(L.openTasksFor(item, 'usr_yosi0001', ctx), [
    { rowId: 'row_aaaaaaaa', title: 'פתוחה', dueDate: '2026-12-05' },
    { rowId: 'row_ffffffff', title: 'בתהליך', dueDate: null }
  ]);
  assert.deepStrictEqual(L.openTasksFor(listItem('list_text', { row_aaaaaaaa: rowEl({ text: 'x' }) }), 'usr_yosi0001', ctx), []);
});

test('cleanConfig trims column labels, keeps a blank-named column (validate reports it), drops blank options, keeps hidden marks and ids, and does not mutate its input', () => {
  const cfg = {
    minRows: 2, allowNoContent: 1,
    columns: [
      { id: 'col_aaaaaaaa', label: ' שירות ', kind: 'text', hidden: false },
      { id: 'col_bbbbbbbb', label: '  ', kind: 'text', hidden: false },
      { id: 'col_cccccccc', label: 'סביבה', kind: 'select', hidden: true, options: [{ id: 'opt_a', label: ' ייצור ' }, { id: 'opt_b', label: '' }, { id: 'opt_c', label: 'ישן', hidden: true }] }
    ]
  };
  const snapshot = JSON.stringify(cfg);
  const out = L.cleanConfig('list_table', cfg);
  assert.strictEqual(JSON.stringify(cfg), snapshot);
  assert.strictEqual(out.allowNoContent, true);
  assert.strictEqual(out.minRows, 2);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(out.columns)), [
    { id: 'col_aaaaaaaa', label: 'שירות', kind: 'text' },
    { id: 'col_bbbbbbbb', label: '', kind: 'text' },
    { id: 'col_cccccccc', label: 'סביבה', kind: 'select', hidden: true, options: [{ id: 'opt_a', label: 'ייצור' }, { id: 'opt_c', label: 'ישן', hidden: true }] }
  ]);
  assert.deepStrictEqual(L.cleanConfig('list_text', { minRows: 1, allowNoContent: false }), { minRows: 1, allowNoContent: false });
});

test('validateConfig: minRows must be a whole number >= 1; a table needs a visible, named column and select columns need a visible option', () => {
  assert.deepStrictEqual(L.validateConfig('list_kv', { minRows: 1, allowNoContent: false }), []);
  assert.strictEqual(L.validateConfig('list_kv', { minRows: 0, allowNoContent: false }).length, 1);
  assert.strictEqual(L.validateConfig('list_kv', { minRows: 1.5, allowNoContent: false }).length, 1);
  assert.strictEqual(L.validateConfig('list_kv', { minRows: null, allowNoContent: false }).length, 1);
  const ok = { minRows: 1, allowNoContent: false, columns: [{ id: 'col_aaaaaaaa', label: 'שירות', kind: 'text' }] };
  assert.deepStrictEqual(L.validateConfig('list_table', ok), []);
  assert.strictEqual(L.validateConfig('list_table', Object.assign({}, ok, { columns: [] })).length, 1);
  assert.strictEqual(L.validateConfig('list_table', Object.assign({}, ok, { columns: [{ id: 'col_aaaaaaaa', label: 'ישן', kind: 'text', hidden: true }] })).length, 1);
  assert.strictEqual(L.validateConfig('list_table', Object.assign({}, ok, { columns: [{ id: 'col_aaaaaaaa', label: ' ', kind: 'text' }] })).length, 1);
  assert.strictEqual(L.validateConfig('list_table', Object.assign({}, ok, { columns: [{ id: 'col_aaaaaaaa', label: 'ס', kind: 'select', options: [] }] })).length, 1);
  assert.strictEqual(L.validateConfig('list_table', Object.assign({}, ok, { columns: [{ id: 'col_aaaaaaaa', label: 'ס', kind: 'select', options: [{ id: 'o', label: 'x', hidden: true }] }] })).length, 1);
  assert.strictEqual(L.validateConfig('list_table', Object.assign({}, ok, { columns: [{ id: 'col_aaaaaaaa', label: 'ס', kind: 'select', options: [{ id: 'o', label: 'x' }] }] })).length, 0);
  assert.strictEqual(L.validateConfig('list_table', Object.assign({}, ok, { columns: [{ id: 'col_aaaaaaaa', label: 'ס', kind: 'mystery' }] })).length, 1);
  L.validateConfig('list_kv', { minRows: 0 }).forEach((m) => assert.match(m, /[֐-׿]/));
});

test('newColumn makes a col_ id; only select columns carry an options list', () => {
  const t = L.newColumn('text');
  assert.match(t.id, /^col_[a-z0-9]{8}$/);
  assert.deepStrictEqual({ label: t.label, kind: t.kind, hidden: t.hidden, options: t.options }, { label: '', kind: 'text', hidden: false, options: undefined });
  assert.deepStrictEqual(L.newColumn('select').options, []);
});

test('localNow formats a local "YYYY-MM-DDTHH:mm" value for datetime inputs', () => {
  assert.strictEqual(L.localNow(new Date(2026, 11, 1, 9, 5)), '2026-12-01T09:05');
});

test('rowText of a labelled link without a url never prints the word "undefined"', () => {
  assert.strictEqual(L.rowText('list_links', {}, { label: 'טיקט' }, ctx), 'טיקט — ');
});
