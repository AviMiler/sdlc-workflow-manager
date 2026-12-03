// Tests for permanent deletion of template stages/fields: structure.deleteField/deleteStage, session.remove, the merge/save of a deletion entry (rev check, theirs wins, verify), and the authorizer rules (template.edit only, never in a version).
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const ST = require('../js/model/structure.js');
const T = require('../js/model/templates.js');
const S = require('../js/core/session.js');
const P = require('../js/core/paths.js');
const M = require('../js/core/merge.js');
const RQ = require('../js/model/permissionsRequired.js');
const { createStorage } = require('../js/core/storage.js');
const { createFakeFs } = require('./helpers/fakeFs.js');
const { DANA, YOSI, T0, T2, makeVersionDoc } = require('./helpers/fixtures.js');

const FILE = 'templates/tpl_test0001.json';
const open = (doc) => S.createSession(doc, { actor: YOSI, now: () => T2 });

/** Template: stage A (fields one, two), stage B (field three); B depends on stage A, three depends on one and two. */
function makeTemplate() {
  const tpl = T.newTemplate({ name: 'בדיקה' }, DANA, T0, { id: 'tpl_test0001' });
  const a = T.newStage({ title: 'שלב א', order: 10 }, DANA, T0, { id: 'stg_aaaaaaaa' });
  const b = T.newStage({ title: 'שלב ב', order: 20, dependsOn: [{ stageId: 'stg_aaaaaaaa', mode: 'block' }] }, DANA, T0, { id: 'stg_bbbbbbbb' });
  a.items.push(T.newItem('task', { label: 'משימה 1', order: 10 }, DANA, T0, { id: 'itm_one00001' }));
  a.items.push(T.newItem('text', { label: 'משימה 2', order: 20 }, DANA, T0, { id: 'itm_two00001' }));
  b.items.push(T.newItem('date', { label: 'תאריך', order: 10, dependsOn: [{ itemId: 'itm_one00001', mode: 'block' }, { itemId: 'itm_two00001', mode: 'warn' }] }, DANA, T0, { id: 'itm_three001' }));
  tpl.stages.push(a, b);
  return tpl;
}

function setup() {
  const fs = createFakeFs();
  fs.put(FILE, JSON.stringify(makeTemplate()));
  return { fs, store: createStorage(fs), s: open(fs.peek(FILE)) };
}
const save = (store, s, extra) => store.save(FILE, Object.assign({ base: s.base, dirty: s.dirty, actor: YOSI }, extra));

test('deleteField removes the field and the dependencies on it (a normal def edit), and saves: gone from disk', async () => {
  const { fs, store, s } = setup();
  ST.deleteField(s, 'itm_one00001');
  assert.strictEqual(P.findItem(s.working, 'itm_one00001'), null);
  assert.deepStrictEqual(P.getAt(s.working, 'item:itm_three001.def').dependsOn, [{ itemId: 'itm_two00001', mode: 'warn' }]);
  assert.strictEqual(s.dirty['item:itm_one00001'].deleted, true);
  assert.strictEqual(s.dirty['item:itm_three001.def'].baseRev, 1);
  const r = await save(store, s);
  assert.strictEqual(r.status, 'saved');
  const disk = fs.peek(FILE);
  assert.strictEqual(P.findItem(disk, 'itm_one00001'), null);
  assert.strictEqual(P.getAt(disk, 'item:itm_three001.def').rev, 2);
  assert.ok(P.findItem(disk, 'itm_two00001'));
});

test('deleteStage deletes its fields too and strips dependencies on the stage and its fields', async () => {
  const { fs, store, s } = setup();
  ST.deleteStage(s, 'stg_aaaaaaaa');
  assert.deepStrictEqual(P.getAt(s.working, 'stage:stg_bbbbbbbb.def').dependsOn, []);
  assert.deepStrictEqual(P.getAt(s.working, 'item:itm_three001.def').dependsOn, []);
  const r = await save(store, s);
  assert.strictEqual(r.status, 'saved');
  const disk = fs.peek(FILE);
  assert.deepStrictEqual(disk.stages.map((x) => x.id), ['stg_bbbbbbbb']);
  assert.strictEqual(P.findItem(disk, 'itm_one00001'), null);
});

test('deleting something never saved just drops the pending add; deleting the details stage is refused', () => {
  const { s } = setup();
  const id = ST.addField(s, 'stg_bbbbbbbb', 'text', { label: 'חדש' }, YOSI, T2);
  ST.deleteField(s, id);
  assert.strictEqual(s.isDirty(), false);
  assert.throws(() => ST.deleteStage(s, 'stg_nope0000'), /Unknown stage/);
  const d = open(makeTemplate());
  ST.addField(d, 'stg_vdetails', 'text', { label: 'פרט' }, YOSI, T2);
  assert.throws(() => ST.deleteStage(d, 'stg_vdetails'), /./);
});

test('a field someone changed meanwhile is a conflict; "theirs" keeps it, "mine" deletes it', async () => {
  const { fs, store, s } = setup();
  ST.deleteField(s, 'itm_two00001');
  const other = open(fs.peek(FILE));
  ST.patchDef(other, 'item', 'itm_two00001', { label: 'שונה' });
  assert.strictEqual((await save(store, other)).status, 'saved');
  const r = await save(store, s);
  assert.strictEqual(r.status, 'conflicts');
  assert.strictEqual(r.conflicts[0].path, 'item:itm_two00001');
  assert.strictEqual(r.conflicts[0].mine, null);
  const keep = await save(store, s, { resolutions: { 'item:itm_two00001': { choice: 'theirs', rev: r.conflicts[0].theirRev } } });
  assert.deepStrictEqual(keep.dropped, ['item:itm_two00001']);
  assert.ok(P.findItem(fs.peek(FILE), 'itm_two00001'));
  const gone = await save(store, s, { resolutions: { 'item:itm_two00001': { choice: 'mine', rev: r.conflicts[0].theirRev } } });
  assert.strictEqual(gone.status, 'saved');
  assert.strictEqual(P.findItem(fs.peek(FILE), 'itm_two00001'), null);
});

test('deleting a stage that gained a field meanwhile is a conflict; an already-deleted element merges as already applied', async () => {
  const { fs, store, s } = setup();
  ST.deleteStage(s, 'stg_bbbbbbbb');
  const other = open(fs.peek(FILE));
  ST.addField(other, 'stg_bbbbbbbb', 'text', { label: 'חדש של אחר' }, YOSI, T2);
  await save(store, other);
  const r = await save(store, s);
  assert.strictEqual(r.status, 'conflicts');
  assert.strictEqual(r.conflicts[0].path, 'stage:stg_bbbbbbbb');
  const m = M.mergeDirty({ stages: [] }, { 'item:itm_gone0001': { baseRev: 1, deleted: true, newContent: null } }, { actor: YOSI, now: T2, requireNoteOnOverride: false });
  assert.deepStrictEqual(m.applied, [{ path: 'item:itm_gone0001', deleted: true, already: true }]);
});

test('a version document never accepts a deletion (session, merge, storage)', async () => {
  const doc = makeVersionDoc();
  const s = open(doc);
  assert.throws(() => s.remove('item:itm_text0001'), /hide/);
  assert.throws(() => ST.deleteField(s, 'itm_text0001'), /./);
  assert.throws(() => M.mergeDirty(doc, { 'item:itm_text0001': { baseRev: 1, deleted: true, newContent: null } }, { actor: YOSI, now: T2, requireNoteOnOverride: false }), /Deletion is only allowed/);
});

test('authorizer: a template deletion needs template.edit; in a version file, on a non-structure path or without a base rev it is invalid', () => {
  const del = (baseRev) => ({ baseRev, deleted: true, newContent: null, note: '' });
  const ok = RQ.requiredObjects({ 'item:itm_one00001': del(1), 'stage:stg_aaaaaaaa': del(1) }, makeTemplate(), { file: FILE });
  assert.deepStrictEqual(ok.requirements.map((r) => r.anyOf[0].object), ['template.edit', 'template.edit']);
  assert.strictEqual(ok.invalid.length, 0);
  const inVersion = RQ.requiredObjects({ 'item:itm_text0001': del(1) }, makeVersionDoc(), { file: 'versions/p__1__ab12.json' });
  assert.strictEqual(inVersion.invalid.length, 1);
  assert.strictEqual(inVersion.requirements.length, 0);
  assert.strictEqual(RQ.requiredObjects({ 'item:itm_one00001': del(null) }, makeTemplate(), { file: FILE }).invalid.length, 1);
  assert.strictEqual(RQ.requiredObjects({ 'item:itm_one00001.def': del(1) }, makeTemplate(), { file: FILE }).invalid.length, 1);
  assert.strictEqual(RQ.requiredObjects({ 'stage:stg_aaaaaaaa': del(1) }, {}, { file: 'config/settings.json' }).invalid.length, 1);
});
