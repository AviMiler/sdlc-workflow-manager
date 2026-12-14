// Tests for js/core/session.js: editing session (working copy + dirty map) over a loaded document.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const S = require('../js/core/session.js');
const E = require('../js/core/elements.js');
const P = require('../js/core/paths.js');
const { YOSI, T2, makeVersionDoc, item } = require('./helpers/fixtures.js');

const open = (doc) => S.createSession(doc || makeVersionDoc(), { actor: YOSI, now: () => T2 });

test('set updates the working copy, marks the path dirty and leaves base untouched', () => {
  const s = open();
  s.set('meta.status', { value: 'testing' }, 'moving on');
  assert.strictEqual(P.getAt(s.working, 'meta.status').value, 'testing');
  assert.strictEqual(P.getAt(s.base, 'meta.status').value, 'development');
  assert.strictEqual(s.dirty['meta.status'].baseRev, 1);
  assert.strictEqual(s.dirty['meta.status'].note, 'moving on');
  assert.deepStrictEqual(s.dirtyPaths(), ['meta.status']);
  assert.strictEqual(s.isDirty(), true);
});

test('constructing a session clones the document it is given', () => {
  const doc = makeVersionDoc();
  const s = open(doc);
  s.set('meta.status', { value: 'x' }, '');
  assert.strictEqual(doc.meta.status.value, 'development');
});

test('patch merges into the current content of the element', () => {
  const s = open();
  s.patch('item:itm_task0001.value', { data: { done: true } }, '');
  const v = P.getAt(s.working, 'item:itm_task0001.value');
  assert.deepStrictEqual(v.data, { done: true });
  assert.strictEqual(v.dueDate, null);
});

test('set on a missing entry creates it locally with baseRev null', () => {
  const s = open();
  s.set('item:itm_gng00001.value.entries.qa', { data: { vote: 'go', comment: '' } }, '');
  assert.strictEqual(P.getAt(s.working, 'item:itm_gng00001.value.entries.qa').data.vote, 'go');
  assert.strictEqual(s.dirty['item:itm_gng00001.value.entries.qa'].baseRev, null);
});

test('an entry written before its field has a value creates the value with exactly data, na and dueDate', () => {
  const doc = makeVersionDoc();
  delete doc.stages[1].items[1].value;
  const s = open(doc);
  s.set('item:itm_gng00001.value.entries.qa', { data: { vote: 'go', comment: '' } }, '');
  assert.deepStrictEqual(E.contentOf(P.getAt(s.working, 'item:itm_gng00001.value')), { data: {}, na: null, dueDate: null });
});

test('addStage and addItem add whole elements to working and dirty', () => {
  const s = open();
  const stage = { id: 'stg_new00001', def: E.newElement({ title: 'חדש', order: 30, hidden: false }, YOSI, T2), items: [] };
  s.addStage(stage);
  s.addItem('stg_new00001', item('itm_new00001', 'task', 'x', {}, YOSI, T2));
  assert.strictEqual(P.findItem(s.working, 'itm_new00001').stage.id, 'stg_new00001');
  assert.strictEqual(s.dirty['stage:stg_new00001'].baseRev, null);
  assert.strictEqual(s.dirty['item:itm_new00001'].parent, 'stg_new00001');
  assert.strictEqual(P.findStage(s.base, 'stg_new00001'), null);
});

test('accept replaces base and working with the saved doc and clears dirty', () => {
  const s = open();
  s.set('meta.status', { value: 'testing' }, '');
  const saved = makeVersionDoc();
  saved.meta.status = E.applyChange(saved.meta.status, { value: 'testing' }, YOSI, T2, '');
  s.accept(saved);
  assert.strictEqual(s.isDirty(), false);
  assert.strictEqual(P.getAt(s.working, 'meta.status').rev, 2);
  assert.strictEqual(P.getAt(s.base, 'meta.status').rev, 2);
});

test('rebase re-applies remaining dirty content on a newer doc and drops chosen paths', () => {
  const s = open();
  s.set('meta.status', { value: 'ready' }, '');
  s.set('meta.notes', { value: 'mine' }, '');
  const fresh = makeVersionDoc();
  fresh.meta.status = E.applyChange(fresh.meta.status, { value: 'testing' }, YOSI, T2, '');
  s.rebase(fresh, ['meta.status']);
  assert.strictEqual(P.getAt(s.working, 'meta.status').value, 'testing');
  assert.strictEqual(P.getAt(s.working, 'meta.notes').value, 'mine');
  assert.deepStrictEqual(s.dirtyPaths(), ['meta.notes']);
  assert.strictEqual(s.dirty['meta.notes'].baseRev, 1);
});

test('editing a stage/item that is still pending as a whole add folds into that add, not a separate dirty path', () => {
  const s = open();
  const stage = { id: 'stg_new00001', def: E.newElement({ title: 'חדש', order: 30, hidden: false }, YOSI, T2), items: [] };
  s.addStage(stage);
  s.addItem('stg_new00001', item('itm_new00001', 'task', 'x', {}, YOSI, T2));
  s.set('stage:stg_new00001.def', { title: 'שם אחר', order: 30, hidden: false }, '');
  s.set('item:itm_new00001.value', { data: { done: true }, na: null, dueDate: null }, '');
  assert.deepStrictEqual(s.dirtyPaths().sort(), ['item:itm_new00001', 'stage:stg_new00001']);
  assert.strictEqual(s.dirty['stage:stg_new00001'].newContent.def.title, 'שם אחר');
  assert.deepStrictEqual(s.dirty['stage:stg_new00001'].newContent.items, []);
  assert.strictEqual(s.dirty['item:itm_new00001'].newContent.value.data.done, true);
  assert.strictEqual(s.dirty['item:itm_new00001'].parent, 'stg_new00001');
});

test('addStage with items registers each item as its own whole add under the stage', () => {
  const s = open();
  const stage = { id: 'stg_new00001', def: E.newElement({ title: 'חדש', order: 30, hidden: false }, YOSI, T2), items: [item('itm_new00001', 'task', 'x', {}, YOSI, T2)] };
  s.addStage(stage);
  assert.deepStrictEqual(s.dirtyPaths().sort(), ['item:itm_new00001', 'stage:stg_new00001']);
  assert.deepStrictEqual(s.dirty['stage:stg_new00001'].newContent.items, []);
  assert.strictEqual(P.findItem(s.working, 'itm_new00001').stage.id, 'stg_new00001');
});

test('editing a user that is pending as a whole add updates the add; editing a saved user is a normal element edit', () => {
  const doc = { schemaVersion: 1, users: {} };
  const s = S.createSession(doc, { actor: YOSI, now: () => T2 });
  s.addUser('usr_a0000001', E.newElement({ name: 'א', roles: ['qa'], hidden: false }, YOSI, T2));
  s.set('user:usr_a0000001', { name: 'א', roles: ['qa', 'dev'], hidden: false }, '');
  assert.strictEqual(s.dirty['user:usr_a0000001'].baseRev, null);
  assert.deepStrictEqual(s.dirty['user:usr_a0000001'].newContent.roles, ['qa', 'dev']);
});

test('set on a whole path (stage:/item:) that already exists throws and leaves working and dirty untouched', () => {
  const s = open();
  const before = JSON.stringify(s.working);
  assert.throws(() => s.set('stage:stg_aaaaaaaa', { title: 'x' }, ''), /whole/i);
  assert.throws(() => s.set('item:itm_task0001', { label: 'x' }, ''), /whole/i);
  assert.strictEqual(JSON.stringify(s.working), before);
  assert.deepStrictEqual(s.dirtyPaths(), []);
});

test('set on a whole path that is still a pending add also throws (it would wipe the stage content)', () => {
  const s = open();
  s.addStage({ id: 'stg_new00001', def: E.newElement({ title: 'חדש', order: 30, hidden: false }, YOSI, T2), items: [] });
  assert.throws(() => s.set('stage:stg_new00001', { title: 'x' }, ''), /whole/i);
  assert.strictEqual(P.getAt(s.working, 'stage:stg_new00001.def').title, 'חדש');
});

test('set on an existing user element is still an ordinary content edit (roles change)', () => {
  const s = S.createSession({ schemaVersion: 1, users: { usr_dana0001: E.newElement({ name: 'דנה', nationalId: '123456782', roles: ['qa'], hidden: false }, YOSI, T2) } }, { actor: YOSI, now: () => T2 });
  s.set('user:usr_dana0001', { name: 'דנה', nationalId: '123456782', roles: ['qa', 'dev'], hidden: false }, '');
  assert.deepStrictEqual(P.getAt(s.working, 'user:usr_dana0001').roles, ['qa', 'dev']);
  assert.strictEqual(s.dirty['user:usr_dana0001'].baseRev, 1);
});

// ---------- dynamic list rows ----------
const ROW = 'item:itm_text0001.value.entries.row_aaaaaaaa';

test('set of a row on an item without a value element creates the value locally and marks only the row dirty', () => {
  const doc = makeVersionDoc();
  delete doc.stages[0].items[1].value;
  const s = open(doc);
  s.set(ROW, { hidden: false, order: 10, data: { text: 'x' } }, '');
  assert.strictEqual(P.getAt(s.working, ROW).data.text, 'x');
  assert.strictEqual(P.getAt(s.working, 'item:itm_text0001.value').rev, 1);
  assert.deepStrictEqual(s.dirtyPaths(), [ROW]);
  assert.strictEqual(s.dirty[ROW].baseRev, null);
});

test('discard of an unsaved row removes it from working and dirty without leaving a trace', () => {
  const s = open();
  s.set(ROW, { hidden: false, order: 10, data: { text: 'x' } }, '');
  s.discard(ROW);
  assert.strictEqual(P.getAt(s.working, ROW), undefined);
  assert.deepStrictEqual(s.dirtyPaths(), []);
  assert.strictEqual(s.isDirty(), false);
});

test('discard of an edited saved row restores the saved element and clears its dirty entry', () => {
  const base = makeVersionDoc();
  const saved = E.newElement({ hidden: false, order: 10, data: { text: 'saved' } }, YOSI, T2);
  P.setAt(base, 'item:itm_text0001.value.entries.row_aaaaaaaa', saved);
  const s = open(base);
  s.set(ROW, { hidden: false, order: 10, data: { text: 'edited' } }, '');
  assert.strictEqual(s.dirty[ROW].baseRev, 1);
  s.discard(ROW);
  assert.strictEqual(P.getAt(s.working, ROW).data.text, 'saved');
  assert.deepStrictEqual(s.dirtyPaths(), []);
});

test('an unsaved new row survives rebase onto a newer document', () => {
  const s = open();
  s.set(ROW, { hidden: false, order: 10, data: { text: 'mine' } }, '');
  const fresh = makeVersionDoc();
  P.setAt(fresh, 'item:itm_text0001.value.entries.row_bbbbbbbb', E.newElement({ hidden: false, order: 20, data: { text: 'theirs' } }, YOSI, T2));
  s.rebase(fresh);
  assert.strictEqual(P.getAt(s.working, ROW).data.text, 'mine');
  assert.strictEqual(P.getAt(s.working, 'item:itm_text0001.value.entries.row_bbbbbbbb').data.text, 'theirs');
  assert.deepStrictEqual(s.dirtyPaths(), [ROW]);
});

test('discard of a row on a field that is itself a pending add also removes it from the pending item', () => {
  const s = open();
  s.addItem('stg_aaaaaaaa', item('itm_new00001', 'list_text', 'רשימה', {}, YOSI, T2));
  const row = 'item:itm_new00001.value.entries.row_aaaaaaaa';
  s.set(row, { hidden: false, order: 10, data: { text: 'x' } }, '');
  assert.ok(s.dirty['item:itm_new00001'].newContent.value.entries.row_aaaaaaaa);
  s.discard(row);
  assert.strictEqual(P.getAt(s.working, row), undefined);
  assert.strictEqual(s.dirty['item:itm_new00001'].newContent.value.entries.row_aaaaaaaa, undefined);
});

const SCR = 'screen:scr_aaaaaaaa';
const scrContent = (name) => ({ hidden: false, order: 10, name, url: 'https://a.b/' + name });

test('a new linked screen appears in working with baseRev null and is dirty', () => {
  const s = open();
  s.set(SCR, scrContent('one'), '');
  assert.strictEqual(P.getAt(s.working, SCR).name, 'one');
  assert.strictEqual(P.getAt(s.working, SCR).rev, 1);
  assert.strictEqual(s.dirty[SCR].baseRev, null);
  assert.deepStrictEqual(s.dirtyPaths(), [SCR]);
});

test('editing a saved linked screen back to its saved content clears the dirty entry', () => {
  const base = makeVersionDoc();
  P.setAt(base, SCR, E.newElement(scrContent('one'), YOSI, T2));
  const s = open(base);
  s.set(SCR, scrContent('two'), '');
  assert.strictEqual(s.dirty[SCR].baseRev, 1);
  s.set(SCR, scrContent('one'), '');
  assert.deepStrictEqual(s.dirtyPaths(), []);
});

test('discard of an unsaved screen removes it, discard of an edited saved screen restores it', () => {
  const s = open();
  s.set(SCR, scrContent('one'), '');
  s.discard(SCR);
  assert.strictEqual(P.getAt(s.working, SCR), undefined);
  assert.deepStrictEqual(s.dirtyPaths(), []);
  const base = makeVersionDoc();
  P.setAt(base, SCR, E.newElement(scrContent('saved'), YOSI, T2));
  const s2 = open(base);
  s2.set(SCR, scrContent('edited'), '');
  s2.discard(SCR);
  assert.strictEqual(P.getAt(s2.working, SCR).name, 'saved');
  assert.deepStrictEqual(s2.dirtyPaths(), []);
});

test('an unsaved new screen survives rebase onto a newer document', () => {
  const s = open();
  s.set(SCR, scrContent('mine'), '');
  const fresh = makeVersionDoc();
  P.setAt(fresh, 'screen:scr_bbbbbbbb', E.newElement(scrContent('theirs'), YOSI, T2));
  s.rebase(fresh);
  assert.strictEqual(P.getAt(s.working, SCR).name, 'mine');
  assert.strictEqual(P.getAt(s.working, 'screen:scr_bbbbbbbb').name, 'theirs');
  assert.deepStrictEqual(s.dirtyPaths(), [SCR]);
});

test('accept(saved, sent) keeps an edit made after the snapshot dirty on top of the saved doc', () => {
  const s = open();
  s.set('meta.status', { value: 'testing' }, '');
  const sent = JSON.parse(JSON.stringify(s.dirty));
  s.set('meta.notes', { value: 'late' }, '');
  const saved = makeVersionDoc();
  saved.meta.status = E.applyChange(saved.meta.status, { value: 'testing' }, YOSI, T2, '');
  s.accept(saved, sent);
  assert.deepStrictEqual(s.dirtyPaths(), ['meta.notes']);
  assert.strictEqual(P.getAt(s.working, 'meta.notes').value, 'late');
  assert.strictEqual(P.getAt(s.working, 'meta.status').value, 'testing');
});
