// Tests for js/model/versionEdit.js: data merging, update info, history rows, stale dirty paths, new-version validation, decision/dependency texts.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const VE = require('../js/model/versionEdit.js');
const S = require('../js/core/session.js');
const E = require('../js/core/elements.js');
const { DANA, YOSI, T0, T1, T2, makeVersionDoc } = require('./helpers/fixtures.js');

test('mergeData adds and replaces keys and drops keys whose new value is empty', () => {
  assert.deepStrictEqual(VE.mergeData({ text: 'a', url: 'x' }, { text: 'b' }), { text: 'b', url: 'x' });
  assert.deepStrictEqual(VE.mergeData({ text: 'a', url: 'x' }, { text: '', url: null }), {});
  assert.deepStrictEqual(VE.mergeData({ selected: ['a'] }, { selected: [] }), {});
  assert.deepStrictEqual(VE.mergeData({}, { done: false, number: 0 }), { done: false, number: 0 });
});

test('mergeData does not mutate its input', () => {
  const data = { text: 'a' };
  VE.mergeData(data, { text: 'b' });
  assert.deepStrictEqual(data, { text: 'a' });
});

test('updateInfo is null for an untouched value and names the last editor for an edited one', () => {
  const doc = makeVersionDoc();
  const item = doc.stages[0].items[1];
  assert.strictEqual(VE.updateInfo(item), null);
  item.value = E.applyChange(item.value, { data: { text: 'main' } }, YOSI, T1, 'ענף');
  const info = VE.updateInfo(item);
  assert.strictEqual(info.by.name, YOSI.name);
  assert.strictEqual(info.at, T1);
  assert.strictEqual(info.note, 'ענף');
});

test('updateInfo picks the newest of the value and its entries', () => {
  const item = { id: 'itm_x', def: {}, value: E.newElement({ data: {} }, DANA, T0) };
  item.value.entries = { a: E.newElement({ data: { vote: 'go' } }, DANA, T1), b: E.newElement({ data: { vote: 'go' } }, YOSI, T2) };
  assert.strictEqual(VE.updateInfo(item).by.name, YOSI.name);
  assert.strictEqual(VE.updateInfo({ def: { type: 'heading' } }), null);
});

test('historyRows lists the current content first, then the history, at most 11 rows', () => {
  let el = E.newElement({ data: { text: 'v0' } }, DANA, T0);
  for (let i = 1; i <= 14; i++) el = E.applyChange(el, { data: { text: 'v' + i } }, YOSI, T1, 'n' + i);
  const rows = VE.historyRows(el);
  assert.strictEqual(rows.length, 11);
  assert.strictEqual(rows[0].current, true);
  assert.deepStrictEqual(rows[0].content, { data: { text: 'v14' } });
  assert.deepStrictEqual(rows[1].content, { data: { text: 'v13' } });
  assert.strictEqual(rows[1].current, false);
  assert.strictEqual(VE.historyRows(undefined).length, 0);
});

test('staleDirtyPaths reports edited elements that someone else changed since they were loaded, and only those', () => {
  const doc = makeVersionDoc();
  const s = S.createSession(doc, { actor: DANA, now: () => T1 });
  s.patch('item:itm_text0001.value', { data: { text: 'mine' } });
  s.patch('item:itm_task0001.value', { data: { done: true } });
  assert.deepStrictEqual(VE.staleDirtyPaths(s), []);
  const fresh = E.deepClone(doc);
  fresh.stages[0].items[1].value = E.applyChange(fresh.stages[0].items[1].value, { data: { text: 'theirs' } }, YOSI, T2);
  s.rebase(fresh);
  assert.deepStrictEqual(VE.staleDirtyPaths(s), ['item:itm_text0001.value']);
  assert.strictEqual(s.get('item:itm_text0001.value').data.text, 'mine');
});

test('staleDirtyPaths ignores whole adds (no base rev)', () => {
  const doc = makeVersionDoc();
  const s = S.createSession(doc, { actor: DANA, now: () => T1 });
  s.addStage({ id: 'stg_cccccccc', def: E.newElement({ title: 'x', order: 30, dependsOn: [], hidden: false }, DANA, T1), items: [] });
  assert.deepStrictEqual(VE.staleDirtyPaths(s), []);
});

test('isItemDirty matches the value, entries and def of that item only', () => {
  const s = S.createSession(makeVersionDoc(), { actor: DANA, now: () => T1 });
  assert.strictEqual(VE.isItemDirty(s, 'itm_text0001'), false);
  s.patch('item:itm_text0001.value', { data: { text: 'x' } });
  assert.strictEqual(VE.isItemDirty(s, 'itm_text0001'), true);
  assert.strictEqual(VE.isItemDirty(s, 'itm_task0001'), false);
  s.set('item:itm_chk00001.value.entries.ent_login001', { data: { checked: true } });
  assert.strictEqual(VE.isItemDirty(s, 'itm_chk00001'), true);
});

test('validateNewVersion requires name, number, product and template, and a real planned date when given', () => {
  const ok = { name: 'n', versionNumber: '1.0', productId: 'prd_1', templateId: 'tpl_1', plannedRelease: '2026-12-01' };
  assert.deepStrictEqual(VE.validateNewVersion(ok), []);
  assert.deepStrictEqual(VE.validateNewVersion(Object.assign({}, ok, { plannedRelease: '' })), []);
  assert.deepStrictEqual(VE.validateNewVersion({ name: ' ', versionNumber: '', productId: '', templateId: '', plannedRelease: '1/2/26' }),
    ['name', 'versionNumber', 'productId', 'templateId', 'plannedRelease']);
  assert.deepStrictEqual(VE.validateNewVersion(Object.assign({}, ok, { plannedRelease: '2026-13-45' })), ['plannedRelease']);
});

test('decisionError gives a Hebrew message per refusal and names the required role', () => {
  assert.match(VE.decisionError('role', 'DBA'), /DBA/);
  assert.match(VE.decisionError('comment'), /הערה/);
  assert.ok(VE.decisionError('unknown').length > 0);
});

test('dependencyText names the stage or the field a dependency waits for', () => {
  assert.match(VE.dependencyText({ stageId: 's', title: 'פיתוח', mode: 'block' }), /פיתוח/);
  assert.match(VE.dependencyText({ itemId: 'i', label: 'Code Review', mode: 'warn' }), /Code Review/);
});

test('csvFileName builds a safe .csv file name from product and version number', () => {
  assert.strictEqual(VE.csvFileName('גבייה', '4.2/0'), 'גבייה_4.2_0.csv');
});

test('isScreenDirty is true only for a pending change of that linked screen', () => {
  const s = S.createSession(makeVersionDoc(), { actor: YOSI, now: () => T2 });
  assert.strictEqual(VE.isScreenDirty(s, 'scr_aaaaaaaa'), false);
  s.set('screen:scr_aaaaaaaa', { hidden: false, order: 10, name: 'x', url: 'https://a.b' }, '');
  assert.strictEqual(VE.isScreenDirty(s, 'scr_aaaaaaaa'), true);
  assert.strictEqual(VE.isScreenDirty(s, 'scr_bbbbbbbb'), false);
});

test('staleDirtyPaths never flags a pending new linked screen (no base element to compare)', () => {
  const s = S.createSession(makeVersionDoc(), { actor: YOSI, now: () => T2 });
  s.set('screen:scr_aaaaaaaa', { hidden: false, order: 10, name: 'x', url: 'https://a.b' }, '');
  assert.deepStrictEqual(VE.staleDirtyPaths(s), []);
});

// ---------- stage view helpers (F3): resolveStage, stageMarks, dirtyCount, fieldMark ----------

const { item: mkItem, stage: mkStage } = require('./helpers/fixtures.js');

/** makeVersionDoc plus an optional details group and an optional hidden stage. */
function stagedDoc(opts) {
  const doc = makeVersionDoc();
  if (opts && opts.details) doc.stages.push(mkStage('stg_vdetails', 'פרטי גירסה', opts.details === 'hiddenField' ? [mkItem('itm_det00001', 'text', 'פנייה', { hidden: true })] : opts.details === 'empty' ? [] : [mkItem('itm_det00001', 'text', 'פנייה')], { order: 0, kind: 'details' }));
  if (opts && opts.hiddenStage) doc.stages.push(mkStage('stg_hhhhhhhh', 'מוסתר', [], { order: 30, hidden: true }));
  return doc;
}

test('resolveStage returns the requested stage when it is a visible ordinary stage', () => {
  assert.strictEqual(VE.resolveStage(stagedDoc(), 'stg_bbbbbbbb'), 'stg_bbbbbbbb');
});

test('resolveStage falls back to the current stage for a missing, unknown or hidden request', () => {
  const doc = stagedDoc({ hiddenStage: true });
  assert.strictEqual(VE.resolveStage(doc, undefined), 'stg_aaaaaaaa');
  assert.strictEqual(VE.resolveStage(doc, 'stg_zzzzzzzz'), 'stg_aaaaaaaa');
  assert.strictEqual(VE.resolveStage(doc, 'stg_hhhhhhhh'), 'stg_aaaaaaaa');
});

test('resolveStage current stage moves on once every counted field of the first stage is complete', () => {
  const doc = stagedDoc();
  const set = (i, data) => { doc.stages[0].items[i].value = E.applyChange(doc.stages[0].items[i].value, { data }, DANA, T1); };
  set(0, { done: true });
  set(1, { text: 'main' });
  set(2, { decision: 'approved' });
  assert.strictEqual(VE.resolveStage(doc, null), 'stg_bbbbbbbb');
});

test('resolveStage accepts the details group only while it has a visible field', () => {
  assert.strictEqual(VE.resolveStage(stagedDoc({ details: 'fields' }), 'stg_vdetails'), 'stg_vdetails');
  assert.strictEqual(VE.resolveStage(stagedDoc({ details: 'empty' }), 'stg_vdetails'), 'stg_aaaaaaaa');
  assert.strictEqual(VE.resolveStage(stagedDoc({ details: 'hiddenField' }), 'stg_vdetails'), 'stg_aaaaaaaa');
});

test('resolveStage with no ordinary stage shows the details group, and is null when nothing can be shown', () => {
  const onlyDetails = stagedDoc({ details: 'fields' });
  onlyDetails.stages = onlyDetails.stages.filter((s) => s.id === 'stg_vdetails');
  assert.strictEqual(VE.resolveStage(onlyDetails, null), 'stg_vdetails');
  assert.strictEqual(VE.resolveStage({ stages: [] }, null), null);
});

test('stageMarks counts dirty fields per stage, one per field however many of its elements changed', () => {
  const s = S.createSession(stagedDoc(), { actor: DANA, now: () => T1 });
  s.patch('item:itm_text0001.value', { data: { text: 'x' } });
  s.patch('item:itm_task0001.value', { data: { done: true } });
  s.set('item:itm_chk00001.value.entries.ent_login001', { data: { checked: true } });
  s.set('item:itm_chk00001.value.entries.ent_logs0001', { data: { checked: true } });
  assert.deepStrictEqual(VE.stageMarks(s, []), { stg_aaaaaaaa: { dirty: 2, stale: 0 }, stg_bbbbbbbb: { dirty: 1, stale: 0 } });
});

test('stageMarks counts stale paths per stage and files meta edits under "meta"; side lists and screens are ignored', () => {
  const s = S.createSession(stagedDoc(), { actor: DANA, now: () => T1 });
  s.patch('item:itm_text0001.value', { data: { text: 'x' } });
  s.set('meta.name', { value: 'חדש' });
  const marks = VE.stageMarks(s, ['item:itm_text0001.value', 'sidelist:lst_aaaaaaaa', 'screen:scr_aaaaaaaa']);
  assert.deepStrictEqual(marks, { stg_aaaaaaaa: { dirty: 1, stale: 1 }, meta: { dirty: 1, stale: 0 } });
});

test('stageMarks is empty for a clean session', () => {
  assert.deepStrictEqual(VE.stageMarks(S.createSession(stagedDoc(), { actor: DANA, now: () => T1 }), []), {});
});

test('dirtyCount counts each edited element once: field, meta key, team member, side list rows together, screen', () => {
  const s = S.createSession(stagedDoc(), { actor: DANA, now: () => T1 });
  assert.strictEqual(VE.dirtyCount(s), 0);
  s.patch('item:itm_text0001.value', { data: { text: 'x' } });
  s.patch('item:itm_text0001.value', { data: { text: 'xy' } });
  s.set('item:itm_chk00001.value.entries.ent_login001', { data: { checked: true } });
  s.set('item:itm_chk00001.value.entries.ent_logs0001', { data: { checked: true } });
  s.set('meta.name', { value: 'חדש' });
  s.set('meta.notes', { value: 'n' });
  s.set('team:qa:' + YOSI.id, { hidden: false });
  assert.strictEqual(VE.dirtyCount(s), 5);
});

test('notebookDirtyCount counts only side lists (a list with its rows once) and screens; field, meta and team edits are not the notebook\'s', () => {
  const s = S.createSession(stagedDoc(), { actor: DANA, now: () => T1 });
  s.patch('item:itm_text0001.value', { data: { text: 'x' } });
  s.set('meta.name', { value: 'חדש' });
  s.set('team:qa:' + YOSI.id, { hidden: false });
  assert.strictEqual(VE.notebookDirtyCount(s), 0);
  assert.deepStrictEqual(VE.notebookDirtyPaths(s), []);
  s.set('sidelist:lst_aaaaaaaa', { name: 'א', type: 'list_text', config: {}, hidden: false, order: 10 });
  s.set('sidelist:lst_aaaaaaaa.entries.row_aaaaaaaa', { hidden: false, order: 10, data: { text: 'x' } });
  s.set('sidelist:lst_aaaaaaaa.entries.row_bbbbbbbb', { hidden: false, order: 20, data: { text: 'y' } });
  assert.strictEqual(VE.notebookDirtyCount(s), 1, 'a list with its rows counts once');
  s.set('screen:scr_aaaaaaaa', { hidden: false, order: 10, name: 'קופה', url: 'https://a.b' });
  assert.strictEqual(VE.notebookDirtyCount(s), 2);
  assert.strictEqual(VE.dirtyCount(s), 5, 'the whole-page count still includes everything');
});

test('fieldMark: locked wins, then blocked, then done / not-relevant, then in progress, decision and empty', () => {
  const task = (data, extra) => { const it = mkItem('itm_t', 'task', 'x', Object.assign({ requirement: 'block' }, extra)); it.value = E.applyChange(it.value, { data }, DANA, T1); return it; };
  assert.strictEqual(VE.fieldMark(task({ done: true }), { locked: true }), 'locked');
  assert.strictEqual(VE.fieldMark(task({ done: true }), { waiting: ['qa'] }), 'locked');
  assert.strictEqual(VE.fieldMark(task({ done: true }), {}), 'done');
  assert.strictEqual(VE.fieldMark(task({}), {}), 'empty');
  const na = mkItem('itm_n', 'text', 'x', { allowNA: true });
  na.value = E.applyChange(na.value, { na: { reason: 'לא רלוונטי כאן' } }, DANA, T1);
  assert.strictEqual(VE.fieldMark(na, {}), 'na');
  const status = mkItem('itm_s', 'status', 'x', { requirement: 'block' });
  status.value = E.applyChange(status.value, { data: { status: 'blocked' } }, DANA, T1);
  assert.strictEqual(VE.fieldMark(status, {}), 'blocked');
  status.value = E.applyChange(status.value, { data: { status: 'in_progress' } }, DANA, T1);
  assert.strictEqual(VE.fieldMark(status, {}), 'in_progress');
  assert.strictEqual(VE.fieldMark(mkItem('itm_a', 'approval', 'x'), {}), 'decision');
});
