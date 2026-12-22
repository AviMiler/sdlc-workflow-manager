// Tests for permanent deletion of template stages/fields: structure.deleteField/deleteStage, session.remove, the merge and the save through the real API of a deletion entry (rev check, theirs wins), and a version field. The authorizer rules (template.edit) are the server's (C# tests).
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const ST = require('../js/model/structure.js');
const T = require('../js/model/templates.js');
const S = require('../js/core/session.js');
const P = require('../js/core/paths.js');
const E = require('../js/core/elements.js');
const M = require('../js/core/merge.js');
const { newWorld } = require('./helpers/otherClient.js');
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

/** A data folder holding the template; the store acts as YOSI. */
async function setup() {
  const { fs, store } = await newWorld(YOSI);
  fs.put(FILE, JSON.stringify(makeTemplate()));
  return { fs, store, s: open(fs.peek(FILE)) };
}
const save = (store, s, extra) => store.save(FILE, Object.assign({ base: s.base, dirty: s.dirty, actor: YOSI }, extra));

test('deleteField removes the field and the dependencies on it (a normal def edit), and saves: gone from disk', async () => {
  const { fs, store, s } = await setup();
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
  const { fs, store, s } = await setup();
  ST.deleteStage(s, 'stg_aaaaaaaa');
  assert.deepStrictEqual(P.getAt(s.working, 'stage:stg_bbbbbbbb.def').dependsOn, []);
  assert.deepStrictEqual(P.getAt(s.working, 'item:itm_three001.def').dependsOn, []);
  const r = await save(store, s);
  assert.strictEqual(r.status, 'saved');
  const disk = fs.peek(FILE);
  assert.deepStrictEqual(disk.stages.map((x) => x.id), ['stg_bbbbbbbb']);
  assert.strictEqual(P.findItem(disk, 'itm_one00001'), null);
});

test('deleteStage removes its soon rules from the risk rule in the same session, keeps blocked and the other rules', async () => {
  const { fs, store, s } = await setup();
  s.set('riskRule', { blocked: false, soonRules: [{ stage: 'last', days: 7 }, { stage: 'stg_aaaaaaaa', days: 3 }, { stage: 'stg_bbbbbbbb', days: 1 }] });
  assert.strictEqual((await save(store, s)).status, 'saved');
  const s2 = open(fs.peek(FILE));
  ST.deleteStage(s2, 'stg_aaaaaaaa');
  assert.deepStrictEqual(E.contentOf(P.getAt(s2.working, 'riskRule')), { blocked: false, soonRules: [{ stage: 'last', days: 7 }, { stage: 'stg_bbbbbbbb', days: 1 }] });
  assert.strictEqual((await save(store, s2)).status, 'saved');
  assert.deepStrictEqual(E.contentOf(fs.peek(FILE).riskRule).soonRules.map((r) => r.stage), ['last', 'stg_bbbbbbbb']);
  const s3 = open(fs.peek(FILE));
  ST.deleteStage(s3, 'stg_bbbbbbbb');
  assert.deepStrictEqual(E.contentOf(P.getAt(s3.working, 'riskRule')).soonRules, [{ stage: 'last', days: 7 }]);
  assert.strictEqual(s3.dirty.riskRule.baseRev, fs.peek(FILE).riskRule.rev);
});

test('deleteStage leaves a template without a risk rule alone', async () => {
  const { s } = await setup();
  ST.deleteStage(s, 'stg_aaaaaaaa');
  assert.strictEqual('riskRule' in s.working, false);
  assert.strictEqual(s.dirty.riskRule, undefined);
});

test('deleting something never saved just drops the pending add', async () => {
  const { s } = await setup();
  const id = ST.addField(s, 'stg_bbbbbbbb', 'text', { label: 'חדש' }, YOSI, T2);
  ST.deleteField(s, id);
  assert.strictEqual(s.isDirty(), false);
  assert.throws(() => ST.deleteStage(s, 'stg_nope0000'), /Unknown stage/);
});

test('a field someone changed meanwhile is a conflict; "theirs" keeps it, "mine" deletes it', async () => {
  const { fs, store, s } = await setup();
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
  const { fs, store, s } = await setup();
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

test('a version field is deleted like a template one, with its value; meta is not deletable', async () => {
  const doc = makeVersionDoc();
  const s = open(doc);
  ST.deleteField(s, 'itm_text0001');
  assert.strictEqual(P.findItem(s.working, 'itm_text0001'), null);
  const m = M.mergeDirty(doc, s.dirty, { actor: YOSI, now: T2, requireNoteOnOverride: false });
  assert.strictEqual(P.findItem(m.merged, 'itm_text0001'), null);
  assert.throws(() => s.remove('meta.name'), /cannot be deleted/);
  assert.throws(() => M.mergeDirty(doc, { 'meta.name': { baseRev: 1, deleted: true, newContent: null } }, { actor: YOSI, now: T2, requireNoteOnOverride: false }), /cannot be deleted/);
});
