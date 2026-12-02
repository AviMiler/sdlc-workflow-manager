// Tests for js/model/dashboard.js: filtering/sorting, row alerts, "my tasks", CSV rows, filter persistence, archive candidates, corrupt-entry handling.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const D = require('../js/model/dashboard.js');
const V = require('../js/model/versions.js');
const CSV = require('../js/model/csv.js');
const E = require('../js/core/elements.js');
const { DANA, YOSI, T1, item, makeVersionDoc, makeOwnedVersionDoc } = require('./helpers/fixtures.js');

const NOW = new Date(2026, 11, 20, 12, 0, 0); // local noon, 2026-12-20
const ctx = {
  productName: (id) => ({ prd_a1b2c3d4: 'מערכת גבייה', prd_b2: 'פורטל' }[id] || id),
  userName: (id) => ({ [DANA.id]: DANA.name, [YOSI.id]: YOSI.name }[id] || id)
};

function setMeta(doc, key, value) {
  doc.meta[key] = E.applyChange(doc.meta[key], { value }, DANA, T1, '');
}
function setValue(doc, itemId, content) {
  doc.stages.forEach((s) => s.items.forEach((i) => {
    if (i.id === itemId) i.value = E.applyChange(i.value, Object.assign({ data: {}, na: null, dueDate: null, assignee: null }, content), DANA, T1, '');
  }));
}
function setDef(target, patch) {
  target.def = E.applyChange(target.def, Object.assign({}, E.contentOf(target.def), patch), DANA, T1, '');
}
function findItem(doc, id) {
  for (const s of doc.stages) for (const i of s.items) if (i.id === id) return i;
  return null;
}
function mk(meta) {
  const d = makeOwnedVersionDoc();
  Object.keys(meta || {}).forEach((k) => setMeta(d, k, meta[k]));
  return d;
}
const summarize = (doc) => V.summarize(doc, ctx, NOW);
const rowOf = (doc, extra) => Object.assign(summarize(doc), extra || {});

// ---------- filterRows ----------

const R = [
  { id: 'a', productId: 'p1', productName: 'גבייה', name: 'גבייה 4.2', versionNumber: '4.2.0', versionType: 'minor', status: 'development', plannedRelease: '2026-12-20', notes: 'דחוף', assigneeIds: ['u2'] },
  { id: 'b', productId: 'p2', productName: 'פורטל', name: 'Portal 1.0', versionNumber: '1.0.0', versionType: 'major', status: 'testing', plannedRelease: '2027-01-10', notes: '', assigneeIds: ['u1', 'u2'] },
  { id: 'c', productId: 'p1', productName: 'גבייה', name: 'גבייה 4.3', versionNumber: '4.3.0', versionType: 'hotfix', status: 'planning', plannedRelease: '', notes: 'Hotfix for BILLING', assigneeIds: [] }
];
const ids = (rows) => rows.map((r) => r.id).join('');

test('filterRows: empty filters and empty list return everything / nothing', () => {
  assert.strictEqual(ids(D.filterRows(R, D.defaultFilters(), NOW)), 'abc');
  assert.strictEqual(ids(D.filterRows(R, {}, NOW)), 'abc');
  assert.strictEqual(ids(D.filterRows(R, null, NOW)), 'abc');
  assert.deepStrictEqual(D.filterRows([], { product: 'p1' }, NOW), []);
});

test('filterRows: product, status and type are exact matches and combine with AND', () => {
  assert.strictEqual(ids(D.filterRows(R, { product: 'p1' }, NOW)), 'ac');
  assert.strictEqual(ids(D.filterRows(R, { status: 'testing' }, NOW)), 'b');
  assert.strictEqual(ids(D.filterRows(R, { type: 'hotfix' }, NOW)), 'c');
  assert.strictEqual(ids(D.filterRows(R, { product: 'p1', status: 'planning' }, NOW)), 'c');
  assert.strictEqual(ids(D.filterRows(R, { product: 'p2', status: 'planning' }, NOW)), '');
});

test('filterRows: product falls back to the product name when the row has no productId', () => {
  const rows = [{ id: 'x', productName: 'פורטל' }, { id: 'y', productName: 'גבייה' }];
  assert.strictEqual(ids(D.filterRows(rows, { product: 'פורטל' }, NOW)), 'x');
});

test('filterRows: assignee matches rows that list the user among their field assignees', () => {
  assert.strictEqual(ids(D.filterRows(R, { assignee: 'u2' }, NOW)), 'ab');
  assert.strictEqual(ids(D.filterRows(R, { assignee: 'u1' }, NOW)), 'b');
  assert.strictEqual(ids(D.filterRows(R, { assignee: 'nobody' }, NOW)), '');
  assert.strictEqual(ids(D.filterRows([{ id: 'z' }], { assignee: 'u1' }, NOW)), '', 'row without assigneeIds never matches');
});

test('filterRows: planned-date range is inclusive, open-ended on either side, and excludes rows without a date', () => {
  assert.strictEqual(ids(D.filterRows(R, { from: '2026-12-20' }, NOW)), 'ab');
  assert.strictEqual(ids(D.filterRows(R, { to: '2026-12-20' }, NOW)), 'a');
  assert.strictEqual(ids(D.filterRows(R, { from: '2026-12-21', to: '2027-01-09' }, NOW)), '');
  assert.strictEqual(ids(D.filterRows(R, { from: '2026-12-20', to: '2027-01-10' }, NOW)), 'ab');
});

test('filterRows: free text is case-insensitive across name, number, product and notes; every word must match', () => {
  assert.strictEqual(ids(D.filterRows(R, { text: 'portal' }, NOW)), 'b');
  assert.strictEqual(ids(D.filterRows(R, { text: 'billing' }, NOW)), 'c');
  assert.strictEqual(ids(D.filterRows(R, { text: '4.3' }, NOW)), 'c');
  assert.strictEqual(ids(D.filterRows(R, { text: 'דחוף' }, NOW)), 'a');
  assert.strictEqual(ids(D.filterRows(R, { text: 'גבייה דחוף' }, NOW)), 'a');
  assert.strictEqual(ids(D.filterRows(R, { text: '   ' }, NOW)), 'abc');
  assert.strictEqual(ids(D.filterRows(R, { text: 'zzz' }, NOW)), '');
});

test('filterRows: does not mutate the input list and works on real summarize rows', () => {
  const copy = JSON.stringify(R);
  D.filterRows(R, { product: 'p1' }, NOW);
  assert.strictEqual(JSON.stringify(R), copy);
  const rows = [rowOf(mk({ status: 'testing' })), rowOf(mk({ status: 'planning', name: 'אחר' }))];
  assert.strictEqual(D.filterRows(rows, { status: 'planning' }, NOW).length, 1);
  assert.strictEqual(D.filterRows(rows, { text: 'אחר' }, NOW).length, 1);
});

// ---------- sortRows ----------

test('sortRows: ascending/descending by string and number keys, input untouched', () => {
  const rows = [{ id: 1, n: 'b', p: 50 }, { id: 2, n: 'a', p: 100 }, { id: 3, n: 'c', p: 0 }];
  assert.deepStrictEqual(D.sortRows(rows, 'n', 'asc').map((r) => r.id), [2, 1, 3]);
  assert.deepStrictEqual(D.sortRows(rows, 'n', 'desc').map((r) => r.id), [3, 1, 2]);
  assert.deepStrictEqual(D.sortRows(rows, 'p', 'asc').map((r) => r.id), [3, 1, 2]);
  assert.deepStrictEqual(D.sortRows(rows, 'p', 'desc').map((r) => r.id), [2, 1, 3]);
  assert.deepStrictEqual(rows.map((r) => r.id), [1, 2, 3]);
});

test('sortRows: stable for equal keys in both directions, empty values always last, numeric-aware strings', () => {
  const rows = [{ id: 1, k: 'x' }, { id: 2, k: '' }, { id: 3, k: 'x' }, { id: 4, k: 'a' }, { id: 5 }];
  assert.deepStrictEqual(D.sortRows(rows, 'k', 'asc').map((r) => r.id), [4, 1, 3, 2, 5]);
  assert.deepStrictEqual(D.sortRows(rows, 'k', 'desc').map((r) => r.id), [1, 3, 4, 2, 5]);
  const v = [{ id: 1, v: '4.10.0' }, { id: 2, v: '4.2.0' }];
  assert.deepStrictEqual(D.sortRows(v, 'v', 'asc').map((r) => r.id), [2, 1]);
  assert.deepStrictEqual(D.sortRows([], 'k', 'asc'), []);
});

// ---------- alerts ----------

test('alerts: a clean version has none', () => {
  assert.deepStrictEqual(D.alerts(mk(), NOW), []);
});

test('alerts: blocked field, rejected approval, overdue field and past target date are separate kinds', () => {
  const d = mk({ plannedRelease: '2026-12-19' });
  setValue(d, 'itm_appr0001', { data: { decision: 'rejected', comment: 'x' } });
  setValue(d, 'itm_task0001', { dueDate: '2026-12-19' });
  const kinds = D.alerts(d, NOW).map((a) => a.kind).sort();
  assert.deepStrictEqual(kinds, ['overdue', 'pastDue', 'rejected']);
  const rejected = D.alerts(d, NOW).find((a) => a.kind === 'rejected');
  assert.deepStrictEqual([rejected.itemId, rejected.stageId, rejected.label], ['itm_appr0001', 'stg_aaaaaaaa', 'אישור QA']);
});

test('alerts: a status field set to blocked is kind "blocked" (not "rejected")', () => {
  const d = mk();
  d.stages[0].items.push(item('itm_stat0001', 'status', 'סטטוס עבודה', { requirement: 'warn' }));
  setValue(d, 'itm_stat0001', { data: { status: 'blocked' } });
  const a = D.alerts(d, NOW);
  assert.deepStrictEqual(a.map((x) => x.kind), ['blocked']);
  assert.strictEqual(a[0].itemId, 'itm_stat0001');
});

test('alerts: overdue boundary - due today is not overdue, due yesterday is; a completed field is never overdue', () => {
  const d = mk();
  setValue(d, 'itm_task0001', { dueDate: '2026-12-20' });
  assert.deepStrictEqual(D.alerts(d, NOW), []);
  setValue(d, 'itm_task0001', { dueDate: '2026-12-19' });
  assert.deepStrictEqual(D.alerts(d, NOW).map((a) => a.kind), ['overdue']);
  setValue(d, 'itm_task0001', { dueDate: '2026-12-19', data: { done: true } });
  assert.deepStrictEqual(D.alerts(d, NOW), []);
});

test('alerts: past target date only while active; planned today is not past', () => {
  assert.deepStrictEqual(D.alerts(mk({ plannedRelease: '2026-12-20' }), NOW), []);
  assert.deepStrictEqual(D.alerts(mk({ plannedRelease: '2026-12-19' }), NOW).map((a) => a.kind), ['pastDue']);
  assert.deepStrictEqual(D.alerts(mk({ plannedRelease: '2026-12-19', status: 'released' }), NOW), []);
  assert.deepStrictEqual(D.alerts(mk({ plannedRelease: '' }), NOW), []);
});

test('alerts: hidden stages and hidden fields raise nothing', () => {
  const d = mk();
  setValue(d, 'itm_appr0001', { data: { decision: 'rejected' } });
  setDef(findItem(d, 'itm_appr0001'), { hidden: true });
  assert.deepStrictEqual(D.alerts(d, NOW), []);
  const d2 = mk();
  setValue(d2, 'itm_task0001', { dueDate: '2026-01-01' });
  setDef(d2.stages[0], { hidden: true });
  assert.deepStrictEqual(D.alerts(d2, NOW), []);
});

test('alerts: also accepts a summarize row (blockedItems/overdueItems/pastDue)', () => {
  const d = mk({ plannedRelease: '2026-12-19' });
  setValue(d, 'itm_task0001', { dueDate: '2026-12-01' });
  setValue(d, 'itm_appr0001', { data: { decision: 'rejected' } });
  const kinds = D.alerts(summarize(d), NOW).map((a) => a.kind).sort();
  assert.deepStrictEqual(kinds, ['blocked', 'overdue', 'pastDue']);
});

// ---------- myTasks ----------

const DEV = { id: 'usr_dev00001', name: 'מפתח', roles: ['dev'] };
const taskIds = (list) => list.map((t) => t.itemId).sort();

test('myTasks: open fields whose owner role matches one of my roles, with the documented shape', () => {
  const d = mk({ name: 'גבייה 4.2' });
  setValue(d, 'itm_task0001', { dueDate: '2026-12-19' });
  const t = D.myTasks([d], DEV, NOW);
  assert.deepStrictEqual(taskIds(t), ['itm_chk00001', 'itm_task0001', 'itm_text0001']);
  const task = t.find((x) => x.itemId === 'itm_task0001');
  assert.deepStrictEqual(
    [task.versionId, task.versionName, task.stageName, task.label, task.dueDate, task.overdue, task.blocked],
    ['ver_test0001', 'גבייה 4.2', 'פיתוח', 'Code Review', '2026-12-19', true, false]
  );
  assert.strictEqual(t.find((x) => x.itemId === 'itm_text0001').dueDate, null);
});

test('myTasks: a decision field is mine through its approvers list (approval row, go/no-go slot), not only through the responsible list', () => {
  const qa = D.myTasks([mk()], { id: 'u', positions: ['qa'] }, NOW);
  assert.deepStrictEqual(taskIds(qa), ['itm_appr0001', 'itm_gng00001']);
  assert.deepStrictEqual(taskIds(D.myTasks([mk()], { id: 'u', positions: ['dba'] }, NOW)), ['itm_gng00001']);
  assert.deepStrictEqual(taskIds(D.myTasks([mk()], { id: 'u', positions: ['release_manager'] }, NOW)), ['itm_gng00001'], 'the go/no-go field lists release_manager as an approver (the fixture mirrors a template built before that role was dropped)');
});

test('myTasks: a named user (responsible or approvers) gets the task with reason "named"; a held position gives "role"; an empty responsible list is nobody', () => {
  const d = mk();
  findItem(d, 'itm_text0001').access = E.newElement({ responsible: [{ kind: 'user', id: YOSI.id }] }, DANA, T1);
  findItem(d, 'itm_task0001').access = E.newElement({ responsible: [] }, DANA, T1);
  const t = D.myTasks([d], { id: YOSI.id, positions: [] }, NOW);
  assert.deepStrictEqual(t.map((x) => [x.itemId, x.reason]), [['itm_text0001', 'named']]);
  findItem(d, 'itm_appr0001').access = E.newElement({ responsible: [], approvers: [{ kind: 'user', id: YOSI.id }] }, DANA, T1);
  assert.deepStrictEqual(D.myTasks([d], { id: YOSI.id, positions: [] }, NOW).map((x) => [x.itemId, x.reason]), [['itm_text0001', 'named'], ['itm_appr0001', 'named']]);
  assert.deepStrictEqual(taskIds(D.myTasks([d], { id: 'u', positions: ['dev'] }, NOW)).indexOf('itm_task0001'), -1, 'an emptied list gives the position nothing');
});

test('myTasks: a go/no-go slot I already voted is no longer my task, while another open slot of mine keeps it', () => {
  const d = mk();
  const g = findItem(d, 'itm_gng00001');
  g.value.entries = { qa: E.newElement({ vote: 'go', comment: '' }, DANA, T1) };
  g.value.entries.qa = Object.assign(g.value.entries.qa, { data: { vote: 'go', comment: '' } });
  assert.strictEqual(D.myTasks([d], { id: 'u', positions: ['qa'] }, NOW).some((x) => x.itemId === 'itm_gng00001'), false);
  assert.strictEqual(D.myTasks([d], { id: 'u', positions: ['qa', 'dba'] }, NOW).some((x) => x.itemId === 'itm_gng00001'), true);
});

test('myTasks: role mismatch and a user without roles get nothing', () => {
  assert.deepStrictEqual(D.myTasks([mk()], { id: 'u', roles: ['docs'] }, NOW), []);
  assert.deepStrictEqual(D.myTasks([mk()], { id: 'u', roles: [] }, NOW), []);
  assert.deepStrictEqual(D.myTasks([mk()], { id: 'u' }, NOW), []);
  assert.deepStrictEqual(D.myTasks([mk()], null, NOW), []);
});

test('myTasks: being the assignee is enough even without the role; assignee is reported', () => {
  const d = mk();
  setValue(d, 'itm_appr0001', { assignee: YOSI.id });
  const t = D.myTasks([d], { id: YOSI.id, roles: ['docs'] }, NOW);
  assert.deepStrictEqual(taskIds(t), ['itm_appr0001']);
  assert.strictEqual(t[0].assignee, YOSI.id);
  assert.strictEqual(t[0].reason, 'assignee');
  assert.strictEqual(D.myTasks([d], DEV, NOW).find((x) => x.itemId === 'itm_text0001').reason, 'role');
});

test('myTasks: completed fields (including "not relevant" with a reason) are skipped', () => {
  const d = mk();
  setValue(d, 'itm_task0001', { data: { done: true } });
  setDef(findItem(d, 'itm_text0001'), { allowNA: true });
  setValue(d, 'itm_text0001', { na: { reason: 'לא רלוונטי' } });
  assert.deepStrictEqual(taskIds(D.myTasks([d], DEV, NOW)), ['itm_chk00001']);
});

test('myTasks: hidden stages, hidden fields and display-only fields are skipped', () => {
  const d = mk();
  setDef(findItem(d, 'itm_task0001'), { hidden: true });
  d.stages[0].items.push(item('itm_head0001', 'heading', 'כותרת', { ownerRole: 'dev' }));
  assert.deepStrictEqual(taskIds(D.myTasks([d], DEV, NOW)), ['itm_chk00001', 'itm_text0001']);
  const d2 = mk();
  setDef(d2.stages[1], { hidden: true });
  assert.deepStrictEqual(taskIds(D.myTasks([d2], DEV, NOW)), ['itm_task0001', 'itm_text0001']);
});

test('myTasks: only active versions - released and cancelled are skipped, on_hold stays', () => {
  const docs = [mk({ status: 'released' }), mk({ status: 'cancelled' })];
  assert.deepStrictEqual(D.myTasks(docs, DEV, NOW), []);
  assert.strictEqual(D.myTasks([mk({ status: 'on_hold' })], DEV, NOW).length, 3);
});

test('myTasks: blocked flag, overdue boundary, empty list, several versions', () => {
  const d = mk();
  d.stages[0].items.push(item('itm_stat0001', 'status', 'סטטוס', { ownerRole: 'dev' }));
  setValue(d, 'itm_stat0001', { data: { status: 'blocked' }, dueDate: '2026-12-20' });
  const t = D.myTasks([d], DEV, NOW).find((x) => x.itemId === 'itm_stat0001');
  assert.deepStrictEqual([t.blocked, t.overdue], [true, false]);
  assert.deepStrictEqual(D.myTasks([], DEV, NOW), []);
  const d2 = mk({ name: 'שנייה' });
  d2.id = 'ver_test0002';
  assert.strictEqual(D.myTasks([d, d2], DEV, NOW).filter((x) => x.versionId === 'ver_test0002').length, 3);
});

test('myTasks: malformed documents are ignored instead of throwing', () => {
  assert.deepStrictEqual(D.myTasks([null, {}, { meta: {} }, { meta: { status: { value: 'planning' } } }], DEV, NOW), []);
});

// ---------- dashboardCsvRows ----------

test('dashboardCsvRows: feeds csv.dashboardCsv with exactly the filtered rows, extra row fields ignored', () => {
  const d = mk({ plannedRelease: '2026-12-19' });
  setValue(d, 'itm_task0001', { dueDate: '2026-12-01' });
  const row = rowOf(d, { productId: 'prd_a1b2c3d4', notes: 'סודי', doc: d });
  const rows = D.dashboardCsvRows([row]);
  assert.deepStrictEqual(Object.keys(rows[0]).sort(), ['alerts', 'name', 'plannedRelease', 'productName', 'progressPercent', 'status', 'versionNumber', 'versionType']);
  const text = CSV.dashboardCsv(rows);
  const lines = text.slice(1).split('\r\n');
  assert.strictEqual(lines.length, 2);
  assert.strictEqual(lines[1], 'מערכת גבייה,גבייה 4.2,4.2.0,minor,development,2026-12-19,0,שדה באיחור; תאריך יעד עבר');
  assert.ok(text.indexOf('סודי') === -1);
});

test('dashboardCsvRows: missing fields become safe defaults; empty input gives a header-only CSV', () => {
  const rows = D.dashboardCsvRows([{ name: 'x' }]);
  assert.deepStrictEqual([rows[0].alerts, rows[0].progressPercent, rows[0].productName], [[], 0, '']);
  assert.strictEqual(CSV.dashboardCsv(D.dashboardCsvRows([])).slice(1).split('\r\n').length, 1);
});

// ---------- filter persistence ----------

test('defaultFilters: every key present and empty', () => {
  assert.deepStrictEqual(D.defaultFilters(), { product: '', status: '', type: '', assignee: '', from: '', to: '', text: '', kpi: '', scope: '' });
});

test('serializeFilters/parseFilters: round trip', () => {
  const f = Object.assign(D.defaultFilters(), { product: 'p1', status: 'testing', from: '2026-12-01', text: 'גבייה "x"' });
  assert.deepStrictEqual(D.parseFilters(D.serializeFilters(f)), f);
});

test('parseFilters: garbage, wrong types, unknown keys and bad dates fall back to defaults', () => {
  const def = D.defaultFilters();
  ['', null, undefined, 'not json', '{', '[]', '"str"', '42', 'null', 'true', '{"product":5}', '{"__proto__":{"x":1}}'].forEach((g) => {
    assert.deepStrictEqual(D.parseFilters(g), def, String(g));
  });
  const p = D.parseFilters('{"product":"p1","evil":"x","from":"yesterday","to":"2026-12-31","status":["a"],"text":"  hi  "}');
  assert.deepStrictEqual(p, Object.assign({}, def, { product: 'p1', to: '2026-12-31', text: 'hi' }));
  assert.strictEqual(Object.prototype.hasOwnProperty.call(p, 'evil'), false);
  assert.strictEqual(D.parseFilters(JSON.stringify({ text: 'x'.repeat(5000) })).text.length, 200);
});

test('serializeFilters: tolerates missing or junk input', () => {
  assert.deepStrictEqual(D.parseFilters(D.serializeFilters(null)), D.defaultFilters());
  assert.deepStrictEqual(D.parseFilters(D.serializeFilters({ product: 3, text: 'a' })), Object.assign(D.defaultFilters(), { text: 'a' }));
});

// ---------- entries: warnings, rows, archive candidates ----------

const okEntry = (doc, file) => ({ file: file || 'f.json', state: 'ok', doc });
const OLD = new Date(2027, 2, 1, 12, 0, 0); // well past 30 days after the status change (2026-11-30)

test('splitEntries: corrupt, newer, unreadable and malformed entries become warnings and never reach docs', () => {
  const bad = makeVersionDoc();
  delete bad.meta;
  const weird = { schemaVersion: 99, totally: 'different' };
  const entries = [
    okEntry(mk(), 'good.json'),
    { file: 'c.json', state: 'corrupt', error: 'Unexpected token' },
    { file: 'n.json', state: 'newer', doc: weird },
    { file: 'u.json', state: 'unreadable', error: 'EBUSY' },
    okEntry(bad, 'bad.json'),
    { file: 'nodoc.json', state: 'ok' },
    null
  ];
  const { docs, warnings } = D.splitEntries(entries);
  assert.deepStrictEqual(docs.map((x) => x.file), ['good.json']);
  assert.deepStrictEqual(warnings.map((w) => [w.file, w.kind]), [['c.json', 'corrupt'], ['n.json', 'newer'], ['u.json', 'unreadable'], ['bad.json', 'invalid'], ['nodoc.json', 'invalid']]);
  assert.strictEqual(warnings[0].error, 'Unexpected token');
});

test('splitEntries: a document with a broken stage or item shape is invalid, not a crash', () => {
  const a = makeVersionDoc(); a.stages[0].items[0].def = null;
  const b = makeVersionDoc(); b.stages = 'x';
  const c = makeVersionDoc(); c.meta.status = {};
  const { docs, warnings } = D.splitEntries([okEntry(a, 'a'), okEntry(b, 'b'), okEntry(c, 'c')]);
  assert.strictEqual(docs.length, 0);
  assert.deepStrictEqual(warnings.map((w) => w.kind), ['invalid', 'invalid', 'invalid']);
});

test('splitEntries: empty list', () => {
  assert.deepStrictEqual(D.splitEntries([]), { docs: [], warnings: [] });
  assert.deepStrictEqual(D.splitEntries(undefined), { docs: [], warnings: [] });
});

test('buildDashboard: one enriched row per good document, warnings for the rest, summarize never sees bad input', () => {
  const d = mk({ notes: 'חשוב', plannedRelease: '2026-12-19' });
  setValue(d, 'itm_task0001', { assignee: YOSI.id });
  setValue(d, 'itm_appr0001', { data: { decision: 'rejected' } });
  const { rows, docs, warnings } = D.buildDashboard([okEntry(d, 'x.json'), { file: 'c.json', state: 'corrupt', error: 'e' }, { file: 'n.json', state: 'newer', doc: {} }], ctx, NOW);
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(docs.length, 1);
  assert.strictEqual(warnings.length, 2);
  const r = rows[0];
  assert.deepStrictEqual([r.file, r.productId, r.notes, r.assigneeIds, r.productName, r.isMine], ['x.json', 'prd_a1b2c3d4', 'חשוב', [YOSI.id], 'מערכת גבייה', true]);
  assert.deepStrictEqual(r.alertList.map((a) => a.kind).sort(), ['pastDue', 'rejected']);
  assert.strictEqual(D.filterRows(rows, { assignee: YOSI.id }, NOW).length, 1);
  assert.strictEqual(D.filterRows(rows, { text: 'חשוב' }, NOW).length, 1);
});

test('buildDashboard: a throwing ctx lookup degrades to a warning for that file only', () => {
  const boom = { productName: () => { throw new Error('boom'); }, userName: () => '' };
  const { rows, warnings } = D.buildDashboard([okEntry(mk(), 'x.json')], boom, NOW);
  assert.strictEqual(rows.length, 0);
  assert.deepStrictEqual(warnings.map((w) => [w.file, w.kind]), [['x.json', 'invalid']]);
});

test('archiveCandidates: only ok entries that are released/cancelled and older than the limit', () => {
  const rel = mk({ status: 'released' }); // status.at = T1 (2026-11-30)
  const active = mk({ status: 'testing' });
  const bad = makeVersionDoc(); delete bad.meta.status;
  const entries = [
    okEntry(rel, 'rel.json'), okEntry(active, 'act.json'), okEntry(bad, 'bad.json'),
    { file: 'c.json', state: 'corrupt', error: 'e' }, { file: 'n.json', state: 'newer', doc: rel }
  ];
  assert.deepStrictEqual(D.archiveCandidates(entries, OLD, 30).map((e) => e.file), ['rel.json']);
  assert.deepStrictEqual(D.archiveCandidates(entries, NOW, 30), [], 'only 20 days old');
  assert.deepStrictEqual(D.archiveCandidates([], OLD, 30), []);
});

test('archiveCandidates: agrees with archive.isArchiveEligible at the 30-day boundary', () => {
  const A = require('../js/model/archive.js');
  const rel = mk({ status: 'released' });
  const e = [okEntry(rel, 'r.json')];
  [29, 30, 31].forEach((n) => {
    const now = new Date(Date.parse(rel.meta.status.at) + n * 86400000);
    assert.strictEqual(D.archiveCandidates(e, now, 30).length === 1, A.isArchiveEligible(rel, now, 30), String(n));
  });
});

// ---------- scale ----------

test('50 versions: build, filter, sort, tasks and CSV run quickly and keep warnings separate', () => {
  const entries = [];
  for (let i = 0; i < 50; i++) {
    const d = mk({ name: 'v' + i, versionNumber: '1.' + i + '.0', status: i % 5 === 0 ? 'testing' : 'development', plannedRelease: i % 2 ? '2026-12-01' : '2027-02-01' });
    d.id = 'ver_scale' + String(i).padStart(3, '0');
    entries.push(okEntry(d, 'f' + i + '.json'));
  }
  entries.push({ file: 'c.json', state: 'corrupt', error: 'e' });
  const t0 = Date.now();
  const { rows, docs, warnings } = D.buildDashboard(entries, ctx, NOW);
  assert.strictEqual(rows.length, 50);
  assert.strictEqual(warnings.length, 1);
  assert.strictEqual(D.filterRows(rows, { status: 'testing' }, NOW).length, 10);
  assert.strictEqual(D.filterRows(rows, { text: 'v1' }, NOW).length, 11);
  assert.strictEqual(D.sortRows(rows, 'versionNumber', 'desc')[0].versionNumber, '1.49.0');
  assert.strictEqual(D.myTasks(docs, DEV, NOW).length, 150);
  assert.strictEqual(CSV.dashboardCsv(D.dashboardCsvRows(rows)).split('\r\n').length, 51);
  assert.ok(Date.now() - t0 < 2000, 'took ' + (Date.now() - t0) + 'ms');
});
