// Tests for js/model/dashboard.js: filtering/sorting, row alerts (incl. unstaffed positions), "my tasks" (by team assignment, plus staffing tasks), CSV rows, filter persistence, archive candidates, corrupt-entry handling.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const D = require('../js/model/dashboard.js');
const V = require('../js/model/versions.js');
const CSV = require('../js/model/csv.js');
const E = require('../js/core/elements.js');
const { DANA, YOSI, T1, item, makeVersionDoc } = require('./helpers/fixtures.js');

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
    if (i.id === itemId) i.value = E.applyChange(i.value, Object.assign({ data: {}, na: null }, content), DANA, T1, '');
  }));
}
function setDef(target, patch) {
  target.def = E.applyChange(target.def, Object.assign({}, E.contentOf(target.def), patch), DANA, T1, '');
}
function findItem(doc, id) {
  for (const s of doc.stages) for (const i of s.items) if (i.id === id) return i;
  return null;
}
const FILLER = ['dev:usr_fill0001', 'qa:usr_fill0001', 'dba:usr_fill0001']; // staffs every position so that a test not about the team sees no "unstaffed" alert
/** A fixtures version (performers: dev = task/text/checklist, qa = approval, qa + dba = go/no-go) with the given meta changes and team keys (default: every position staffed by a filler user; "<position>:<user>"). */
function mk(meta, team) {
  const d = makeVersionDoc();
  Object.keys(meta || {}).forEach((k) => setMeta(d, k, meta[k]));
  (team || FILLER).forEach((k) => { d.team[k] = E.newElement({ hidden: false }, DANA, T1); });
  return d;
}
const TEAM3_KEYS = ['dev:usr_a', 'qa:usr_b', 'dba:usr_c'];
const summarize = (doc) => V.summarize(doc, ctx, NOW);
const rowOf = (doc, extra) => Object.assign(summarize(doc), extra || {});

// ---------- filterRows ----------

const R = [
  { id: 'a', productId: 'p1', productName: 'גבייה', name: 'גבייה 4.2', versionNumber: '4.2.0', tagIds: ['t1'], tags: ['דחוף'], status: 'development', plannedRelease: '2026-12-20', notes: 'דחוף', assigneeIds: ['u2'] },
  { id: 'b', productId: 'p2', productName: 'פורטל', name: 'Portal 1.0', versionNumber: '1.0.0', tagIds: ['t1', 't2'], tags: ['דחוף', 'ליבה'], status: 'on_hold', plannedRelease: '2027-01-10', notes: '', assigneeIds: ['u1', 'u2'] },
  { id: 'c', productId: 'p1', productName: 'גבייה', name: 'גבייה 4.3', versionNumber: '4.3.0', tagIds: ['t2'], tags: ['ליבה'], status: 'planning', plannedRelease: '', notes: 'Hotfix for BILLING', assigneeIds: [] }
];
const ids = (rows) => rows.map((r) => r.id).join('');

test('filterRows: empty filters and empty list return everything / nothing', () => {
  assert.strictEqual(ids(D.filterRows(R, D.defaultFilters(), NOW)), 'abc');
  assert.strictEqual(ids(D.filterRows(R, {}, NOW)), 'abc');
  assert.strictEqual(ids(D.filterRows(R, null, NOW)), 'abc');
  assert.deepStrictEqual(D.filterRows([], { product: 'p1' }, NOW), []);
});

test('filterRows: product, status and tag are exact matches and combine with AND', () => {
  assert.strictEqual(ids(D.filterRows(R, { product: 'p1' }, NOW)), 'ac');
  assert.strictEqual(ids(D.filterRows(R, { status: 'on_hold' }, NOW)), 'b');
  assert.strictEqual(ids(D.filterRows(R, { status: 'active' }, NOW)), 'ac');
  assert.strictEqual(ids(D.filterRows(R, { tag: 't2' }, NOW)), 'bc');
  assert.strictEqual(ids(D.filterRows(R, { product: 'p1', status: 'active' }, NOW)), 'ac');
  assert.strictEqual(ids(D.filterRows(R, { product: 'p1', status: 'on_hold' }, NOW)), '');
});

test('filterRows: product falls back to the product name when the row has no productId', () => {
  const rows = [{ id: 'x', productName: 'פורטל' }, { id: 'y', productName: 'גבייה' }];
  assert.strictEqual(ids(D.filterRows(rows, { product: 'פורטל' }, NOW)), 'x');
});

test('filterRows: the person filter matches rows that list the user among their responsible people (assigneeIds)', () => {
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
  const rows = [rowOf(mk({ status: 'on_hold' })), rowOf(mk({ status: 'planning', name: 'אחר' }))];
  assert.strictEqual(D.filterRows(rows, { status: 'active' }, NOW).length, 1);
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

test('alerts: blocked field, rejected approval, late stage and past release date are separate kinds', () => {
  const d = mk({ plannedRelease: '2026-12-19' });
  setValue(d, 'itm_appr0001', { data: { decision: 'rejected', comment: 'x' } });
  setDef(d.stages[0], { targetDate: '2026-12-19' });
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

test('alerts: late stage boundary - target today is not late, yesterday is (named by the stage); a done stage is never late', () => {
  const d = mk();
  setDef(d.stages[0], { targetDate: '2026-12-20' });
  assert.deepStrictEqual(D.alerts(d, NOW), []);
  setDef(d.stages[0], { targetDate: '2026-12-19' });
  const a = D.alerts(d, NOW);
  assert.deepStrictEqual(a.map((x) => x.kind), ['overdue']);
  assert.deepStrictEqual([a[0].stageId, a[0].itemId, a[0].label], ['stg_aaaaaaaa', null, 'פיתוח']);
  d.stages[0].items.forEach((i) => { if (i.id !== 'itm_task0001') setDef(i, { hidden: true }); });
  setValue(d, 'itm_task0001', { data: { done: true } });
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
  setDef(d2.stages[0], { targetDate: '2026-01-01', hidden: true });
  assert.deepStrictEqual(D.alerts(d2, NOW), []);
});

test('alerts: also accepts a summarize row (blockedItems/overdueStages/pastDue)', () => {
  const d = mk({ plannedRelease: '2026-12-19' });
  setDef(d.stages[0], { targetDate: '2026-12-01' });
  setValue(d, 'itm_appr0001', { data: { decision: 'rejected' } });
  const kinds = D.alerts(summarize(d), NOW).map((a) => a.kind).sort();
  assert.deepStrictEqual(kinds, ['blocked', 'overdue', 'pastDue']);
});

test('alerts: the number of positions nobody is assigned to is its own kind; none once everyone is assigned; a summarize row carries the count', () => {
  const d = mk({}, []);
  const un = D.alerts(d, NOW).find((a) => a.kind === 'unstaffed');
  assert.deepStrictEqual(un, { kind: 'unstaffed', count: 3 }, 'dev, qa and dba');
  assert.strictEqual(D.alerts(mk({}, ['dev:usr_a', 'qa:usr_b', 'dba:usr_c']), NOW).some((a) => a.kind === 'unstaffed'), false);
  assert.deepStrictEqual(D.alerts(summarize(mk({}, ['dev:usr_a'])), NOW).find((a) => a.kind === 'unstaffed'), { kind: 'unstaffed', count: 2 });
});

test('alerts: a damaged team raises teamDamaged before unstaffed; a non-object team raises no unstaffed; a healthy team raises neither damage; a summarize row gives the same', () => {
  const kinds = (x) => D.alerts(x, NOW).map((a) => a.kind);
  const whole = mk({}, []);
  whole.team = 'x';
  assert.deepStrictEqual(D.alerts(whole, NOW), [{ kind: 'teamDamaged' }]);
  assert.deepStrictEqual(D.alerts(summarize(whole), NOW), [{ kind: 'teamDamaged' }]);
  const keys = mk({}, []);
  keys.team['bad key'] = E.newElement({ hidden: false }, DANA, T1);
  assert.deepStrictEqual(D.alerts(keys, NOW), [{ kind: 'teamDamaged' }, { kind: 'unstaffed', count: 3 }]);
  assert.deepStrictEqual(D.alerts(summarize(keys), NOW), [{ kind: 'teamDamaged' }, { kind: 'unstaffed', count: 3 }]);
  const nonObj = mk({}, TEAM3_KEYS);
  nonObj.team['dev:usr_zzzz0001'] = 5;
  assert.deepStrictEqual(kinds(nonObj), ['teamDamaged']);
  assert.strictEqual(summarize(mk({})).teamDamaged, false);
  assert.strictEqual(kinds(mk({})).indexOf('teamDamaged'), -1);
  assert.strictEqual(kinds(summarize(mk({}, []))).indexOf('teamDamaged'), -1);
  assert.deepStrictEqual([summarize(whole).teamDamaged, summarize(whole).teamMapDamaged, summarize(keys).teamMapDamaged], [true, true, false]);
});

// ---------- myTasks ----------

const DEV = { id: 'usr_dev00001', name: 'מפתח' };
const QA = { id: 'usr_qa000001', name: 'בודק' };
const DBA = { id: 'usr_dba00001', name: 'דבא' };
const TEAM3 = ['dev:' + DEV.id, 'qa:' + QA.id, 'dba:' + DBA.id];
const taskIds = (list) => list.map((t) => t.itemId).sort();
const fieldTasks = (list) => list.filter((t) => t.kind !== 'staff');
const OLD = new Date(2027, 2, 1, 12, 0, 0); // well past 30 days after the status change (2026-11-30)

test('myTasks: the open fields of the positions I am assigned to, with the documented shape and reason "performer"', () => {
  const d = mk({ name: 'גבייה 4.2' }, TEAM3);
  setDef(d.stages[0], { targetDate: '2026-12-19' });
  const t = fieldTasks(D.myTasks([d], DEV, NOW));
  assert.deepStrictEqual(taskIds(t), ['itm_chk00001', 'itm_task0001', 'itm_text0001']);
  const task = t.find((x) => x.itemId === 'itm_task0001');
  assert.deepStrictEqual(
    [task.kind, task.versionId, task.versionName, task.stageName, task.label, task.dueDate, task.overdue, task.blocked, task.reason],
    ['field', 'ver_test0001', 'גבייה 4.2', 'פיתוח', 'Code Review', '2026-12-19', true, false, 'performer']
  );
  assert.strictEqual(t.find((x) => x.itemId === 'itm_text0001').dueDate, '2026-12-19', 'a field carries the target date of its stage');
  assert.strictEqual(fieldTasks(D.myTasks([mk({}, TEAM3)], DEV, NOW))[0].dueDate, null, 'no stage date = none');
});

test('myTasks: assigning me to a position gives me its fields at once; removing me takes them away (no field edit)', () => {
  const d = mk({}, ['qa:' + QA.id]);
  assert.deepStrictEqual(taskIds(D.myTasks([d], DEV, NOW)), []);
  d.team['dev:' + DEV.id] = E.newElement({ hidden: false }, DANA, T1);
  assert.deepStrictEqual(taskIds(D.myTasks([d], DEV, NOW)), ['itm_chk00001', 'itm_task0001', 'itm_text0001']);
  d.team['dev:' + DEV.id] = E.applyChange(d.team['dev:' + DEV.id], { hidden: true }, DANA, T1, '');
  assert.deepStrictEqual(taskIds(D.myTasks([d], DEV, NOW)), []);
});

test('myTasks: a position held but not assigned gives nothing; a member of another position gets nothing of it; a user outside the team nothing', () => {
  assert.deepStrictEqual(D.myTasks([mk({}, TEAM3)], { id: 'usr_out00001', positions: ['dev', 'qa'] }, NOW), []);
  assert.deepStrictEqual(taskIds(D.myTasks([mk({}, ['qa:' + QA.id])], QA, NOW)), ['itm_appr0001', 'itm_gng00001']);
  assert.deepStrictEqual(D.myTasks([mk({}, TEAM3)], null, NOW), []);
  assert.deepStrictEqual(D.myTasks([mk({}, TEAM3)], {}, NOW), []);
});

test('myTasks: an approval is mine as a performer; a go/no-go is mine through my own position slot (reason "slot")', () => {
  const t = D.myTasks([mk({}, TEAM3)], QA, NOW);
  assert.deepStrictEqual(t.map((x) => [x.itemId, x.reason]).sort(), [['itm_appr0001', 'performer'], ['itm_gng00001', 'slot']]);
  assert.deepStrictEqual(taskIds(D.myTasks([mk({}, TEAM3)], DBA, NOW)), ['itm_gng00001']);
});

test('myTasks: a go/no-go slot I already voted is no longer my task, while another open slot of mine keeps it', () => {
  const d = mk({}, TEAM3.concat(['dba:' + QA.id]));
  const g = findItem(d, 'itm_gng00001');
  g.value.entries = { qa: Object.assign(E.newElement({}, DANA, T1), { data: { vote: 'go', comment: '' } }) };
  assert.strictEqual(D.myTasks([mk({}, TEAM3)], QA, NOW).some((x) => x.itemId === 'itm_gng00001'), true);
  const onlyQa = mk({}, TEAM3);
  findItem(onlyQa, 'itm_gng00001').value.entries = g.value.entries;
  assert.strictEqual(D.myTasks([onlyQa], QA, NOW).some((x) => x.itemId === 'itm_gng00001'), false, 'voted');
  assert.strictEqual(D.myTasks([d], QA, NOW).some((x) => x.itemId === 'itm_gng00001'), true, 'also in dba, still open');
});

test('myTasks: an approval of kind "all" is mine until my position decided; a position that left the field gives nothing', () => {
  const d = mk({}, TEAM3);
  const a = findItem(d, 'itm_appr0001');
  setDef(a, { config: { approvalMode: 'all' } });
  a.access = E.newElement({ performers: ['qa', 'dba'] }, DANA, T1);
  assert.deepStrictEqual(D.myTasks([d], DBA, NOW).filter((x) => x.itemId === 'itm_appr0001').map((x) => x.reason), ['slot']);
  a.value.entries = { dba: Object.assign(E.newElement({}, DANA, T1), { data: { decision: 'approved', comment: '' } }) };
  assert.strictEqual(D.myTasks([d], DBA, NOW).some((x) => x.itemId === 'itm_appr0001'), false, 'dba approved');
  assert.strictEqual(D.myTasks([d], QA, NOW).some((x) => x.itemId === 'itm_appr0001'), true, 'qa still has to');
  assert.strictEqual(D.myTasks([d], DEV, NOW).some((x) => x.itemId === 'itm_appr0001'), false, 'dev is not a position of the field');
});

test('myTasks: a field for "all version members" is a task of every team member, and of nobody off the team', () => {
  const d = mk({}, TEAM3);
  findItem(d, 'itm_text0001').access = E.newElement({ performers: 'all' }, DANA, T1);
  [DEV, QA, DBA].forEach((u) => assert.strictEqual(D.myTasks([d], u, NOW).some((x) => x.itemId === 'itm_text0001'), true, u.id));
  assert.strictEqual(D.myTasks([d], { id: 'usr_out00001' }, NOW).length, 0);
});

test('myTasks: a field whose positions nobody holds is nobody\'s task, and a damaged one neither', () => {
  const d = mk({}, ['qa:' + QA.id]);
  findItem(d, 'itm_text0001').access = E.newElement({ performers: 'garbage' }, DANA, T1);
  assert.deepStrictEqual(taskIds(D.myTasks([d], QA, NOW)), ['itm_appr0001', 'itm_gng00001']);
  assert.deepStrictEqual(taskIds(D.myTasks([d], DEV, NOW)), []);
});

test('myTasks: a field is mine only through the version team: reason is "performer" (or "slot"), and a legacy value.assignee is ignored', () => {
  const d = mk({}, ['qa:' + QA.id]);
  setValue(d, 'itm_appr0001', { assignee: YOSI.id });
  assert.deepStrictEqual(D.myTasks([d], { id: YOSI.id }, NOW), [], 'a named assignee off the team gets nothing');
  const qa = D.myTasks([d], QA, NOW).find((x) => x.itemId === 'itm_appr0001');
  assert.strictEqual(qa.reason, 'performer', 'the team position holder still gets it, whoever the stale key names');
  assert.strictEqual(Object.prototype.hasOwnProperty.call(qa, 'assignee'), false, 'a field entry carries no assignee');
  assert.strictEqual(D.myTasks([mk({}, TEAM3)], DEV, NOW).find((x) => x.itemId === 'itm_text0001').reason, 'performer');
});

test('myTasks: completed fields (including "not relevant" with a reason) are skipped', () => {
  const d = mk({}, TEAM3);
  setValue(d, 'itm_task0001', { data: { done: true } });
  setDef(findItem(d, 'itm_text0001'), { allowNA: true });
  setValue(d, 'itm_text0001', { na: { reason: 'לא רלוונטי' } });
  assert.deepStrictEqual(taskIds(D.myTasks([d], DEV, NOW)), ['itm_chk00001']);
});

test('myTasks: hidden stages, hidden fields and display-only fields are skipped', () => {
  const d = mk({}, TEAM3);
  setDef(findItem(d, 'itm_task0001'), { hidden: true });
  d.stages[0].items.push(item('itm_head0001', 'heading', 'כותרת'));
  assert.deepStrictEqual(taskIds(D.myTasks([d], DEV, NOW)), ['itm_chk00001', 'itm_text0001']);
  const d2 = mk({}, TEAM3);
  setDef(d2.stages[1], { hidden: true });
  assert.deepStrictEqual(taskIds(D.myTasks([d2], DEV, NOW)), ['itm_task0001', 'itm_text0001']);
});

test('myTasks: only active versions - released and cancelled are skipped, on_hold stays', () => {
  const docs = [mk({ status: 'released' }, TEAM3), mk({ status: 'cancelled' }, TEAM3)];
  assert.deepStrictEqual(D.myTasks(docs, DEV, NOW), []);
  assert.strictEqual(D.myTasks([mk({ status: 'on_hold' }, TEAM3)], DEV, NOW).length, 3);
});

test('myTasks: blocked flag, overdue boundary, empty list, several versions', () => {
  const d = mk({}, TEAM3);
  d.stages[0].items.push(item('itm_stat0001', 'status', 'סטטוס'));
  setValue(d, 'itm_stat0001', { data: { status: 'blocked' } });
  setDef(d.stages[0], { targetDate: '2026-12-20' });
  const t = D.myTasks([d], DEV, NOW).find((x) => x.itemId === 'itm_stat0001');
  assert.deepStrictEqual([t.blocked, t.overdue], [true, false]);
  assert.deepStrictEqual(D.myTasks([], DEV, NOW), []);
  const d2 = mk({ name: 'שנייה' }, TEAM3);
  d2.id = 'ver_test0002';
  assert.strictEqual(D.myTasks([d, d2], DEV, NOW).filter((x) => x.versionId === 'ver_test0002').length, 3);
});

test('myTasks: malformed documents are ignored instead of throwing', () => {
  assert.deepStrictEqual(D.myTasks([null, {}, { meta: {} }, { meta: { status: { value: 'planning' } } }], DEV, NOW), []);
});

test('myTasks: a version manager gets one "staff" task per position nobody is assigned to, with how many fields stay locked (a go/no-go waits for each of its unstaffed positions)', () => {
  const d = mk({}, ['qa:' + QA.id]);
  d.managers = { [DANA.id]: E.newElement({ hidden: false }, DANA, T1) };
  const staff = D.myTasks([d], { id: DANA.id }, NOW);
  assert.deepStrictEqual(staff.map((x) => [x.kind, x.versionId, x.positionId, x.lockedCount, x.reason]), [['staff', 'ver_test0001', 'dev', 3, 'staff'], ['staff', 'ver_test0001', 'dba', 1, 'staff']]);
  assert.strictEqual(staff[0].versionName, d.meta.name.value);
});

test('myTasks: a system owner (settings.owners) gets the staff tasks of the versions of that system only; a plain team member, a hidden manager and a hidden owner get none', () => {
  const d = mk({}, ['qa:' + QA.id]);
  d.managers = { [YOSI.id]: E.newElement({ hidden: true }, DANA, T1) };
  const settings = { owners: { ['prd_a1b2c3d4:' + DANA.id]: E.newElement({ hidden: false }, DANA, T1), ['prd_other:' + QA.id]: E.newElement({ hidden: false }, DANA, T1), ['prd_a1b2c3d4:' + DEV.id]: E.newElement({ hidden: true }, DANA, T1) } };
  assert.strictEqual(D.myTasks([d], { id: DANA.id }, NOW, { settings }).filter((x) => x.kind === 'staff').length, 2);
  assert.strictEqual(D.myTasks([d], { id: DANA.id }, NOW).filter((x) => x.kind === 'staff').length, 0, 'no settings: no owners');
  assert.strictEqual(D.myTasks([d], QA, NOW, { settings }).filter((x) => x.kind === 'staff').length, 0, 'owner of another system, only a team member here');
  assert.strictEqual(D.myTasks([d], DEV, NOW, { settings }).filter((x) => x.kind === 'staff').length, 0, 'a hidden owner element');
  assert.strictEqual(D.myTasks([d], { id: YOSI.id }, NOW, { settings }).filter((x) => x.kind === 'staff').length, 0, 'a hidden manager element');
});

test('myTasks: no staff task for a staffed version or a finished one', () => {
  const full = mk({}, TEAM3);
  full.managers = { [DANA.id]: E.newElement({ hidden: false }, DANA, T1) };
  assert.deepStrictEqual(D.myTasks([full], { id: DANA.id }, NOW), []);
  const done = mk({ status: 'released' }, []);
  done.managers = full.managers;
  assert.deepStrictEqual(D.myTasks([done], { id: DANA.id }, NOW), []);
});

// ---------- dashboardCsvRows ----------

test('dashboardCsvRows: feeds csv.dashboardCsv with exactly the filtered rows, extra row fields ignored', () => {
  const d = mk({ plannedRelease: '2026-12-19' });
  setDef(d.stages[0], { targetDate: '2026-12-01' });
  const row = rowOf(d, { productId: 'prd_a1b2c3d4', notes: 'סודי', doc: d });
  const rows = D.dashboardCsvRows([row]);
  assert.deepStrictEqual(Object.keys(rows[0]).sort(), ['alerts', 'name', 'plannedRelease', 'productName', 'progressPercent', 'status', 'tags', 'versionNumber']);
  const text = CSV.dashboardCsv(rows);
  const lines = text.slice(1).split('\r\n');
  assert.strictEqual(lines.length, 2);
  assert.strictEqual(lines[1], 'מערכת גבייה,גבייה 4.2,4.2.0,,development,2026-12-19,0,שלב באיחור; תאריך יעד עבר');
  assert.ok(text.indexOf('סודי') === -1);
});

test('dashboardCsvRows: missing fields become safe defaults; empty input gives a header-only CSV', () => {
  const rows = D.dashboardCsvRows([{ name: 'x' }]);
  assert.deepStrictEqual([rows[0].alerts, rows[0].progressPercent, rows[0].productName], [[], 0, '']);
  assert.strictEqual(CSV.dashboardCsv(D.dashboardCsvRows([])).slice(1).split('\r\n').length, 1);
});

// ---------- filter persistence ----------

test('defaultFilters: every key present and empty', () => {
  assert.deepStrictEqual(D.defaultFilters(), { product: '', status: '', stage: '', tag: '', assignee: '', from: '', to: '', text: '', kpi: '', scope: '', view: '' });
});

test('serializeFilters/parseFilters: round trip', () => {
  const f = Object.assign(D.defaultFilters(), { product: 'p1', status: 'on_hold', from: '2026-12-01', text: 'גבייה "x"' });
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
  const d = mk({ notes: 'חשוב', plannedRelease: '2026-12-19' }, ['dev:' + YOSI.id, 'qa:usr_b', 'dba:usr_c']);
  setValue(d, 'itm_appr0001', { data: { decision: 'rejected' } });
  const { rows, docs, warnings } = D.buildDashboard([okEntry(d, 'x.json'), { file: 'c.json', state: 'corrupt', error: 'e' }, { file: 'n.json', state: 'newer', doc: {} }], ctx, NOW);
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(docs.length, 1);
  assert.strictEqual(warnings.length, 2);
  const r = rows[0];
  assert.deepStrictEqual([r.file, r.productId, r.notes, r.assigneeIds, r.productName, r.isMine], ['x.json', 'prd_a1b2c3d4', 'חשוב', [YOSI.id, 'usr_b', 'usr_c'], 'מערכת גבייה', true]);
  assert.deepStrictEqual(r.alertList.map((a) => a.kind).sort(), ['pastDue', 'rejected']);
  assert.strictEqual(D.filterRows(rows, { assignee: YOSI.id }, NOW).length, 1);
  assert.strictEqual(D.filterRows(rows, { text: 'חשוב' }, NOW).length, 1);
});

test('buildDashboard: assigneeIds are the team members of the positions of the visible fields; a hidden field, an unused position and a legacy value.assignee add nobody', () => {
  const ids = (doc) => D.buildDashboard([okEntry(doc, 'x.json')], ctx, NOW).rows[0].assigneeIds;
  const d = mk({}, ['dev:usr_a', 'qa:usr_b', 'dba:usr_c', 'ops:usr_unused']);
  setValue(d, 'itm_text0001', { assignee: 'usr_stale001' });
  assert.deepStrictEqual(ids(d), ['usr_a', 'usr_b', 'usr_c'], 'every member of dev / qa / dba, not the stale key and not the ops holder');
  ['itm_task0001', 'itm_chk00001', 'itm_text0001'].forEach((id) => setDef(findItem(d, id), { hidden: true }));
  assert.deepStrictEqual(ids(d), ['usr_b', 'usr_c'], 'with every dev field hidden nobody is responsible through dev');
  const all = mk({}, TEAM3);
  ['itm_task0001', 'itm_chk00001'].forEach((id) => setDef(findItem(all, id), { hidden: true }));
  findItem(all, 'itm_text0001').access = E.newElement({ performers: 'all' }, DANA, T1);
  assert.deepStrictEqual(ids(all), [DEV.id, QA.id, DBA.id], '"all version members" lists the whole team');
  assert.deepStrictEqual(ids(mk({}, [])), [], 'an empty team');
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
    const d = mk({ name: 'v' + i, versionNumber: '1.' + i + '.0', status: i % 5 === 0 ? 'on_hold' : 'development', plannedRelease: i % 2 ? '2026-12-01' : '2027-02-01' }, TEAM3);
    d.id = 'ver_scale' + String(i).padStart(3, '0');
    entries.push(okEntry(d, 'f' + i + '.json'));
  }
  entries.push({ file: 'c.json', state: 'corrupt', error: 'e' });
  const t0 = Date.now();
  const { rows, docs, warnings } = D.buildDashboard(entries, ctx, NOW);
  assert.strictEqual(rows.length, 50);
  assert.strictEqual(warnings.length, 1);
  assert.strictEqual(D.filterRows(rows, { status: 'on_hold' }, NOW).length, 10);
  assert.strictEqual(D.filterRows(rows, { text: 'v1' }, NOW).length, 11);
  assert.strictEqual(D.sortRows(rows, 'versionNumber', 'desc')[0].versionNumber, '1.49.0');
  assert.strictEqual(D.myTasks(docs, DEV, NOW).length, 150);
  assert.strictEqual(CSV.dashboardCsv(D.dashboardCsvRows(rows)).split('\r\n').length, 51);
  assert.ok(Date.now() - t0 < 2000, 'took ' + (Date.now() - t0) + 'ms');
});

// ---------- rail counts (side rail: active versions, my open tasks, active versions per system) ----------

test('railCounts counts active versions in total and per system, and my open tasks', () => {
  const rows = [
    { status: 'development', productId: 'prd_a' }, { status: 'testing', productId: 'prd_a' }, { status: 'on_hold', productId: 'prd_b' },
    { status: 'released', productId: 'prd_a' }, { status: 'cancelled', productId: 'prd_b' }
  ];
  assert.deepStrictEqual(D.railCounts(rows, [{}, {}, {}]), { versions: 3, myTasks: 3, byProduct: { prd_a: 2, prd_b: 1 } });
});

test('railCounts of nothing is all zeros, and a system with only finished versions is not listed', () => {
  assert.deepStrictEqual(D.railCounts([], []), { versions: 0, myTasks: 0, byProduct: {} });
  assert.deepStrictEqual(D.railCounts(undefined, undefined), { versions: 0, myTasks: 0, byProduct: {} });
  assert.deepStrictEqual(D.railCounts([{ status: 'released', productId: 'prd_a' }], []).byProduct, {});
});

// ---------- risk rule per template (SPEC §6) ----------

test('buildDashboard gives every row the health under the rule of its own template (origin.templateId, not the system); the blocked alert and the KPI/week windows do not depend on it', () => {
  const withTpl = (d, tpl) => { d.origin = Object.assign({}, d.origin, { templateId: tpl }); return d; };
  const blockedDoc = (productId, planned, tpl) => {
    const d = withTpl(mk({ productId, plannedRelease: planned }), tpl);
    d.stages[0].items.push(item('itm_stat0001', 'status', 'סטטוס עבודה', { requirement: 'warn' }));
    setValue(d, 'itm_stat0001', { data: { status: 'blocked' } });
    return d;
  };
  const rules = { tpl_rulea001: { blocked: false, soonRules: [{ stage: 'last', days: 14 }] }, tpl_ruleb001: { blocked: true, soonRules: [] } };
  const asked = [];
  const rctx = Object.assign({ riskRule: (id) => { asked.push(id); return rules[id]; } }, ctx);
  const entries = [
    { file: 'a.json', state: 'ok', doc: blockedDoc('prd_a1b2c3d4', '2027-03-01', 'tpl_rulea001') },
    { file: 'b.json', state: 'ok', doc: blockedDoc('prd_a1b2c3d4', '2026-12-21', 'tpl_ruleb001') },
    { file: 'c.json', state: 'ok', doc: withTpl(mk({ productId: 'prd_a1b2c3d4', plannedRelease: '2027-01-02' }), 'tpl_rulea001') },
    { file: 'd.json', state: 'ok', doc: withTpl(mk({ productId: 'prd_a1b2c3d4', plannedRelease: '2026-12-21' }), 'tpl_gone0001') }
  ];
  const rows = D.buildDashboard(entries, rctx, NOW).rows;
  assert.deepStrictEqual(rows.map((r) => r.health), ['ok', 'risk', 'risk', 'risk'], 'a: blocked ignored; b: blocked counts; c: 13 days is inside 14; d: unknown template -> hook returns undefined -> default (same system as a-c)');
  assert.deepStrictEqual(asked.slice().sort(), ['tpl_gone0001', 'tpl_rulea001', 'tpl_rulea001', 'tpl_ruleb001']);
  assert.deepStrictEqual(D.buildDashboard(entries, ctx, NOW).rows.map((r) => r.health), ['risk', 'risk', 'ok', 'risk'], 'without ctx.riskRule every template uses the default');
  assert.strictEqual(rows[0].blockedItems.length, 1, 'the blocked field stays in the row');
  assert.deepStrictEqual(rows[0].alertList.map((x) => x.kind), ['blocked'], 'the blocked-field alert is not configurable');
  assert.strictEqual(D.inWeek(rows[2], NOW), false, 'the "this week" window stays 7 days whatever the rule says');
  assert.strictEqual(D.inWeek(rows[1], NOW), true);
  assert.strictEqual(D.needsAttention(rows[0], NOW), false, 'needs attention follows the configured health');
  assert.strictEqual(D.needsAttention(rows[1], NOW), true);
});

test('status filter is the lifecycle: an old planning/development/testing/ready value saved in the filters reads as active; the stage filter matches the current stage title', () => {
  ['planning', 'development', 'testing', 'ready'].forEach((old) => assert.strictEqual(D.parseFilters(JSON.stringify({ status: old })).status, 'active', old));
  assert.strictEqual(D.parseFilters(JSON.stringify({ status: 'on_hold' })).status, 'on_hold');
  const rows = [{ id: 'x', status: 'development', currentStage: { title: 'בדיקות' } }, { id: 'y', status: 'testing', currentStage: { title: 'פיתוח' } }, { id: 'z', status: 'on_hold', currentStage: null }];
  assert.strictEqual(ids(D.filterRows(rows, { status: 'active' }, NOW)), 'xy', 'old values are active');
  assert.strictEqual(ids(D.filterRows(rows, { stage: 'בדיקות' }, NOW)), 'x');
  assert.strictEqual(ids(D.filterRows(rows, { stage: 'פיתוח', status: 'on_hold' }, NOW)), '');
});

// ---------- QA 39 / 40: lifecycle instead of a manual status, my-tasks scope ----------

test('myTasks scope "current": only the current stage plus every overdue entry; "all" (the model default) keeps everything; staff entries stay', () => {
  const d = mk({}, TEAM3);
  assert.deepStrictEqual(taskIds(fieldTasks(D.myTasks([d], DEV, NOW))), ['itm_chk00001', 'itm_task0001', 'itm_text0001']);
  assert.deepStrictEqual(taskIds(fieldTasks(D.myTasks([d], DEV, NOW, { scope: 'all' }))), ['itm_chk00001', 'itm_task0001', 'itm_text0001']);
  assert.deepStrictEqual(taskIds(D.myTasks([d], DEV, NOW, { scope: 'current' })), ['itm_task0001', 'itm_text0001'], 'the checklist is in the next stage');
  setDef(d.stages[1], { targetDate: '2026-12-19' });
  assert.deepStrictEqual(taskIds(D.myTasks([d], DEV, NOW, { scope: 'current' })), ['itm_chk00001', 'itm_task0001', 'itm_text0001'], 'an overdue entry of a later stage is always shown');
  const open = mk({}, ['dev:' + DEV.id]);
  const staff = D.myTasks([open], { id: 'usr_mgr00001' }, NOW, { scope: 'current' });
  assert.ok(Array.isArray(staff));
});

test('myTasks product filter keeps only versions of that system', () => {
  const d = mk({}, TEAM3);
  const other = D.myTasks([d], DEV, NOW, { product: 'prd_none' });
  assert.deepStrictEqual(other, []);
  assert.ok(D.myTasks([d], DEV, NOW, { product: d.meta.productId.value }).length > 0);
});

test('summarize: health "soon" risk ends once the last stage is done (not by a manual "ready" status)', () => {
  const d = mk({ plannedRelease: '2026-12-22' }, TEAM3);
  assert.strictEqual(summarize(d).health, 'risk');
  d.stages.forEach((s) => s.items.forEach((i) => { i.def = E.applyChange(i.def, Object.assign({}, E.contentOf(i.def), { requirement: 'optional' }), DANA, T1, ''); }));
  setMeta(d, 'status', 'ready');
  assert.strictEqual(summarize(d).health, 'ok', 'ready alone has no effect once every stage is passed; old values are plain active');
  const C = require('../js/model/compute.js');
  ['planning', 'development', 'testing', 'ready', 'whatever'].forEach((v) => assert.strictEqual(C.lifecycleOf(v), 'active', v));
  ['on_hold', 'released', 'cancelled'].forEach((v) => assert.strictEqual(C.lifecycleOf(v), v, v));
});

test('summarize: an old "ready" status no longer hides the soon risk while the last stage is open', () => {
  const d = mk({ plannedRelease: '2026-12-22', status: 'ready' }, TEAM3);
  assert.strictEqual(summarize(d).health, 'risk');
});
