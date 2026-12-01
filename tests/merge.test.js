// Tests for js/core/merge.js: dirty marking, element-level merge, conflicts, resolutions, override notes, verification.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const M = require('../js/core/merge.js');
const E = require('../js/core/elements.js');
const P = require('../js/core/paths.js');
const { DANA, YOSI, T0, T1, T2, makeVersionDoc, item } = require('./helpers/fixtures.js');

const ctx = (extra) => Object.assign({ actor: YOSI, now: T2, requireNoteOnOverride: true, resolutions: {} }, extra);

test('merge applies a dirty element whose baseRev matches fresh', () => {
  const fresh = makeVersionDoc();
  const dirty = { 'item:itm_task0001.value': { baseRev: 1, newContent: { data: { done: true }, na: null, dueDate: null, assignee: null }, note: 'ok' } };
  const r = M.mergeDirty(fresh, dirty, ctx());
  const el = P.getAt(r.merged, 'item:itm_task0001.value');
  assert.strictEqual(el.rev, 2);
  assert.strictEqual(el.by.id, YOSI.id);
  assert.strictEqual(el.at, T2);
  assert.strictEqual(el.note, 'ok');
  assert.strictEqual(el.data.done, true);
  assert.strictEqual(el.history.length, 1);
  assert.deepStrictEqual(r.conflicts, []);
  assert.deepStrictEqual(r.applied.map((a) => a.path), ['item:itm_task0001.value']);
});

test('merge never mutates the fresh document it was given', () => {
  const fresh = makeVersionDoc();
  const snapshot = JSON.stringify(fresh);
  M.mergeDirty(fresh, { 'meta.status': { baseRev: 1, newContent: { value: 'testing' }, note: '' } }, ctx({ actor: DANA }));
  assert.strictEqual(JSON.stringify(fresh), snapshot);
});

test('merge reports a conflict with mine/theirs/who/when/why when rev differs', () => {
  const fresh = makeVersionDoc();
  fresh.meta.status = E.applyChange(fresh.meta.status, { value: 'testing' }, DANA, T1, 'QA started');
  const dirty = { 'meta.status': { baseRev: 1, newContent: { value: 'ready' }, note: '' } };
  const r = M.mergeDirty(fresh, dirty, ctx());
  assert.strictEqual(r.conflicts.length, 1);
  const c = r.conflicts[0];
  assert.strictEqual(c.path, 'meta.status');
  assert.deepStrictEqual(c.mine, { value: 'ready' });
  assert.deepStrictEqual(c.theirs, { value: 'testing' });
  assert.strictEqual(c.theirRev, 2);
  assert.deepStrictEqual(c.by, DANA);
  assert.strictEqual(c.at, T1);
  assert.strictEqual(c.note, 'QA started');
  assert.strictEqual(r.applied.length, 0);
  assert.strictEqual(P.getAt(r.merged, 'meta.status').value, 'testing');
});

test('merge adds a brand new entry element that does not exist in fresh', () => {
  const fresh = makeVersionDoc();
  const dirty = { 'item:itm_gng00001.value.entries.qa': { baseRev: null, newContent: { data: { vote: 'go', comment: '' } }, note: '' } };
  const r = M.mergeDirty(fresh, dirty, ctx());
  const el = P.getAt(r.merged, 'item:itm_gng00001.value.entries.qa');
  assert.strictEqual(el.rev, 1);
  assert.strictEqual(el.by.id, YOSI.id);
  assert.strictEqual(el.data.vote, 'go');
});

test('merge adds a whole new stage and a whole new item under a parent', () => {
  const fresh = makeVersionDoc();
  const stage = { id: 'stg_new00001', def: E.newElement({ title: 'חדש', order: 30, hidden: false }, YOSI, T2), items: [] };
  const newItem = item('itm_new00001', 'task', 'חדש', {}, YOSI, T2);
  const dirty = {
    'stage:stg_new00001': { baseRev: null, newContent: stage },
    'item:itm_new00001': { baseRev: null, newContent: newItem, parent: 'stg_new00001' }
  };
  const r = M.mergeDirty(fresh, dirty, ctx());
  assert.strictEqual(r.merged.stages.length, 3);
  assert.strictEqual(P.findItem(r.merged, 'itm_new00001').stage.id, 'stg_new00001');
  assert.strictEqual(r.applied.length, 2);
});

test('an item whose parent stage vanished from fresh is reported as orphan conflict', () => {
  const fresh = makeVersionDoc();
  const dirty = { 'item:itm_new00001': { baseRev: null, newContent: item('itm_new00001', 'task', 'x'), parent: 'stg_gone0000' } };
  const r = M.mergeDirty(fresh, dirty, ctx());
  assert.strictEqual(r.conflicts.length, 1);
  assert.strictEqual(r.conflicts[0].orphan, true);
});

test('resolution mine applies over the current rev and keeps theirs in history', () => {
  const fresh = makeVersionDoc();
  fresh.meta.status = E.applyChange(fresh.meta.status, { value: 'testing' }, DANA, T1, 'QA started');
  const dirty = { 'meta.status': { baseRev: 1, newContent: { value: 'ready' }, note: '' } };
  const r = M.mergeDirty(fresh, dirty, ctx({ resolutions: { 'meta.status': { choice: 'mine', rev: 2, note: 'QA done' } } }));
  const el = P.getAt(r.merged, 'meta.status');
  assert.strictEqual(el.rev, 3);
  assert.strictEqual(el.value, 'ready');
  assert.strictEqual(el.note, 'QA done');
  assert.strictEqual(el.history[0].value.value, 'testing');
  assert.deepStrictEqual(r.conflicts, []);
});

test('resolution mine without a note asks for one when requireNoteOnOverride', () => {
  const fresh = makeVersionDoc();
  fresh.meta.status = E.applyChange(fresh.meta.status, { value: 'testing' }, DANA, T1, '');
  const dirty = { 'meta.status': { baseRev: 1, newContent: { value: 'ready' }, note: '' } };
  const r = M.mergeDirty(fresh, dirty, ctx({ resolutions: { 'meta.status': { choice: 'mine', rev: 2 } } }));
  assert.deepStrictEqual(r.needsNote, ['meta.status']);
  assert.strictEqual(r.applied.length, 0);
});

test('resolution mine needs no note when requireNoteOnOverride is off', () => {
  const fresh = makeVersionDoc();
  fresh.meta.status = E.applyChange(fresh.meta.status, { value: 'testing' }, DANA, T1, '');
  const dirty = { 'meta.status': { baseRev: 1, newContent: { value: 'ready' }, note: '' } };
  const r = M.mergeDirty(fresh, dirty, ctx({ requireNoteOnOverride: false, resolutions: { 'meta.status': { choice: 'mine', rev: 2 } } }));
  assert.deepStrictEqual(r.needsNote, []);
  assert.strictEqual(r.applied.length, 1);
});

test('a resolution made against an older rev is stale and the conflict is raised again', () => {
  const fresh = makeVersionDoc();
  fresh.meta.status = E.applyChange(fresh.meta.status, { value: 'testing' }, DANA, T1, '');
  fresh.meta.status = E.applyChange(fresh.meta.status, { value: 'ready' }, DANA, T2, '');
  const dirty = { 'meta.status': { baseRev: 1, newContent: { value: 'cancelled' }, note: '' } };
  const r = M.mergeDirty(fresh, dirty, ctx({ resolutions: { 'meta.status': { choice: 'mine', rev: 2, note: 'x' } } }));
  assert.strictEqual(r.conflicts.length, 1);
  assert.strictEqual(r.conflicts[0].theirRev, 3);
});

test('resolution theirs drops my change; edit reports the path for the form', () => {
  const fresh = makeVersionDoc();
  fresh.meta.status = E.applyChange(fresh.meta.status, { value: 'testing' }, DANA, T1, '');
  fresh.meta.notes = E.applyChange(fresh.meta.notes, { value: 'n' }, DANA, T1, '');
  const dirty = {
    'meta.status': { baseRev: 1, newContent: { value: 'ready' }, note: '' },
    'meta.notes': { baseRev: 1, newContent: { value: 'mine' }, note: '' }
  };
  const r = M.mergeDirty(fresh, dirty, ctx({ resolutions: { 'meta.status': { choice: 'theirs', rev: 2 }, 'meta.notes': { choice: 'edit', rev: 2 } } }));
  assert.deepStrictEqual(r.dropped, ['meta.status']);
  assert.deepStrictEqual(r.editPaths, ['meta.notes']);
  assert.strictEqual(r.applied.length, 0);
});

test('overriding a value set by someone else needs a note even without a conflict', () => {
  const fresh = makeVersionDoc();
  const dirty = { 'meta.name': { baseRev: 1, newContent: { value: 'שם חדש' }, note: '' } };
  const r = M.mergeDirty(fresh, dirty, ctx());
  assert.deepStrictEqual(r.needsNote, ['meta.name']);
  assert.strictEqual(r.applied.length, 0);
  const ok = M.mergeDirty(fresh, { 'meta.name': { baseRev: 1, newContent: { value: 'שם חדש' }, note: 'תיקון' } }, ctx());
  assert.deepStrictEqual(ok.needsNote, []);
  assert.strictEqual(ok.applied.length, 1);
});

test('editing my own value or an untouched empty value needs no note', () => {
  const fresh = makeVersionDoc();
  const own = M.mergeDirty(fresh, { 'meta.name': { baseRev: 1, newContent: { value: 'x' }, note: '' } }, ctx({ actor: DANA }));
  assert.deepStrictEqual(own.needsNote, []);
  const empty = M.mergeDirty(fresh, { 'item:itm_task0001.value': { baseRev: 1, newContent: { data: { done: true }, na: null }, note: '' } }, ctx());
  assert.deepStrictEqual(empty.needsNote, []);
});

test('an element already applied by me (retry after a lost read) is not a conflict', () => {
  const fresh = makeVersionDoc();
  fresh.meta.status = E.applyChange(fresh.meta.status, { value: 'testing' }, YOSI, T1, '');
  const dirty = { 'meta.status': { baseRev: 1, newContent: { value: 'testing' }, note: '' } };
  const r = M.mergeDirty(fresh, dirty, ctx());
  assert.deepStrictEqual(r.conflicts, []);
  assert.deepStrictEqual(r.alreadyApplied, ['meta.status']);
  assert.strictEqual(P.getAt(r.merged, 'meta.status').rev, 2);
});

test('applying to a template-style doc with a numeric root rev bumps it once', () => {
  const fresh = { schemaVersion: 1, id: 'tpl_x', rev: 7, def: E.newElement({ name: 'a' }, DANA, T0), stages: [] };
  const r = M.mergeDirty(fresh, { def: { baseRev: 1, newContent: { name: 'b' }, note: '' } }, ctx({ actor: DANA }));
  assert.strictEqual(r.merged.rev, 8);
  const none = M.mergeDirty(fresh, {}, ctx());
  assert.strictEqual(none.merged.rev, 7);
});

test('plain scalar settings paths are applied last-writer-wins', () => {
  const fresh = { schemaVersion: 1, archiveAfterDays: 30, refreshSeconds: 30 };
  const r = M.mergeDirty(fresh, { archiveAfterDays: { baseRev: null, newContent: 45, note: '' } }, ctx());
  assert.strictEqual(r.merged.archiveAfterDays, 45);
  assert.strictEqual(r.applied.length, 1);
});

test('hiding a stage keeps its items and their values', () => {
  const fresh = makeVersionDoc();
  const def = P.getAt(fresh, 'stage:stg_aaaaaaaa.def');
  const r = M.mergeDirty(fresh, { 'stage:stg_aaaaaaaa.def': { baseRev: 1, newContent: Object.assign(E.contentOf(def), { hidden: true }), note: 'hide' } }, ctx({ actor: DANA }));
  const stage = P.findStage(r.merged, 'stg_aaaaaaaa');
  assert.strictEqual(stage.def.hidden, true);
  assert.strictEqual(stage.items.length, 3);
  assert.ok(stage.items[0].value);
});

test('verifyApplied checks rev and by.id for elements, presence for whole adds', () => {
  const fresh = makeVersionDoc();
  const dirty = {
    'meta.status': { baseRev: 1, newContent: { value: 'testing' }, note: '' },
    'stage:stg_new00001': { baseRev: null, newContent: { id: 'stg_new00001', def: E.newElement({ title: 'x' }, YOSI, T2), items: [] } }
  };
  const r = M.mergeDirty(fresh, dirty, ctx({ actor: DANA }));
  assert.strictEqual(M.verifyApplied(r.merged, r.applied, DANA).ok, true);
  const tampered = E.deepClone(r.merged);
  tampered.meta.status = E.applyChange(tampered.meta.status, { value: 'x' }, YOSI, T2, '');
  const bad = M.verifyApplied(tampered, r.applied, DANA);
  assert.strictEqual(bad.ok, false);
  assert.deepStrictEqual(bad.missing, ['meta.status']);
  const gone = E.deepClone(r.merged);
  gone.stages.pop();
  assert.deepStrictEqual(M.verifyApplied(gone, r.applied, DANA).missing, ['stage:stg_new00001']);
});

test('markDirty records the first baseRev and keeps it across edits', () => {
  const dirty = {};
  const base = makeVersionDoc();
  M.markDirty(dirty, base, 'meta.status', { value: 'a' }, 'n1');
  M.markDirty(dirty, base, 'meta.status', { value: 'b' }, 'n2');
  assert.strictEqual(dirty['meta.status'].baseRev, 1);
  assert.deepStrictEqual(dirty['meta.status'].newContent, { value: 'b' });
  assert.strictEqual(dirty['meta.status'].note, 'n2');
});

test('markDirty removes the entry when content returns to the base value', () => {
  const dirty = {};
  const base = makeVersionDoc();
  M.markDirty(dirty, base, 'meta.status', { value: 'a' }, '');
  M.markDirty(dirty, base, 'meta.status', { value: 'development' }, '');
  assert.deepStrictEqual(dirty, {});
});

test('markDirty for a path absent in base records baseRev null', () => {
  const dirty = {};
  M.markDirty(dirty, makeVersionDoc(), 'item:itm_gng00001.value.entries.qa', { data: { vote: 'go' } }, '');
  assert.strictEqual(dirty['item:itm_gng00001.value.entries.qa'].baseRev, null);
});

test('a user edit (baseRev set) is a normal element edit, a user add (baseRev null) adds the whole element', () => {
  const fresh = { schemaVersion: 1, users: { usr_a0000001: E.newElement({ name: 'א', roles: ['qa'], hidden: false }, DANA, T0) } };
  const edit = M.mergeDirty(fresh, { 'user:usr_a0000001': { baseRev: 1, newContent: { name: 'א', roles: ['qa', 'dev'], hidden: false }, note: '' } }, ctx({ actor: DANA }));
  assert.strictEqual(edit.merged.users.usr_a0000001.rev, 2);
  assert.deepStrictEqual(edit.merged.users.usr_a0000001.roles, ['qa', 'dev']);
  const add = M.mergeDirty(fresh, { 'user:usr_b0000001': { baseRev: null, newContent: E.newElement({ name: 'ב', roles: [], hidden: false }, YOSI, T2), note: '' } }, ctx());
  assert.strictEqual(add.merged.users.usr_b0000001.name, 'ב');
  assert.strictEqual(add.merged.users.usr_b0000001.rev, 1);
});

test('merging a def edit that names another stage moves the item there with the value someone else saved meanwhile', () => {
  const fresh = makeVersionDoc();
  fresh.stages[0].items[1].value = E.applyChange(fresh.stages[0].items[1].value, { data: { text: 'release/4.2' }, na: null, dueDate: null, assignee: null }, DANA, T1);
  const def = Object.assign(E.contentOf(fresh.stages[0].items[1].def), { stageId: 'stg_bbbbbbbb', order: 30 });
  const r = M.mergeDirty(fresh, { 'item:itm_text0001.def': { baseRev: 1, newContent: def, note: 'העברה לשלב השחרור' } }, ctx());
  assert.deepStrictEqual(r.conflicts, []);
  const found = P.findItem(r.merged, 'itm_text0001');
  assert.strictEqual(found.stage.id, 'stg_bbbbbbbb');
  assert.strictEqual(found.item.def.rev, 2);
  assert.strictEqual(found.item.value.data.text, 'release/4.2');
  assert.strictEqual(found.item.value.by.id, DANA.id);
  assert.strictEqual(P.findStage(r.merged, 'stg_aaaaaaaa').items.some((i) => i.id === 'itm_text0001'), false);
});

// ---------- dynamic list rows (SPEC 5.3א, acceptance 10) ----------
const rowContent = (text, order) => ({ hidden: false, order: order || 10, data: { text } });
const VALUE_REV = (doc) => P.getAt(doc, 'item:itm_text0001.value').rev;

test('two clients adding different rows from the same base both apply with no conflict, and item.value keeps its rev', () => {
  const base = makeVersionDoc();
  const rowA = 'item:itm_text0001.value.entries.row_aaaaaaaa';
  const rowB = 'item:itm_text0001.value.entries.row_bbbbbbbb';
  const dA = {}; const dB = {};
  M.markDirty(dA, base, rowA, rowContent('א'), '');
  M.markDirty(dB, base, rowB, rowContent('ב', 20), '');
  const first = M.mergeDirty(base, dA, ctx({ actor: DANA }));
  const second = M.mergeDirty(first.merged, dB, ctx());
  assert.deepStrictEqual(first.conflicts, []);
  assert.deepStrictEqual(second.conflicts, []);
  assert.strictEqual(P.getAt(second.merged, rowA).data.text, 'א');
  assert.strictEqual(P.getAt(second.merged, rowB).data.text, 'ב');
  assert.strictEqual(P.getAt(second.merged, rowB).by.id, YOSI.id);
  assert.strictEqual(VALUE_REV(second.merged), VALUE_REV(base));
});

test('the same row edited by two clients conflicts on that row only; a sibling row added meanwhile is untouched', () => {
  const base = makeVersionDoc();
  const row = 'item:itm_text0001.value.entries.row_aaaaaaaa';
  const seeded = M.mergeDirty(base, { [row]: { baseRev: null, newContent: rowContent('v1'), note: '' } }, ctx({ actor: DANA })).merged;
  const mine = {};
  M.markDirty(mine, seeded, row, rowContent('אני'), '');
  const theirs = M.mergeDirty(seeded, { [row]: { baseRev: 1, newContent: rowContent('הם'), note: '' }, 'item:itm_text0001.value.entries.row_cccccccc': { baseRev: null, newContent: rowContent('ג', 30), note: '' } }, ctx({ actor: DANA })).merged;
  const r = M.mergeDirty(theirs, mine, ctx());
  assert.deepStrictEqual(r.conflicts.map((c) => c.path), [row]);
  assert.strictEqual(P.getAt(r.merged, 'item:itm_text0001.value.entries.row_cccccccc').data.text, 'ג');
});

test('a row added where the fresh item has no value element creates the value (implicit, not listed as applied) and the row', () => {
  const fresh = makeVersionDoc();
  delete fresh.stages[0].items[1].value;
  const row = 'item:itm_text0001.value.entries.row_aaaaaaaa';
  const r = M.mergeDirty(fresh, { [row]: { baseRev: null, newContent: rowContent('א'), note: '' } }, ctx());
  assert.deepStrictEqual(r.conflicts, []);
  const value = P.getAt(r.merged, 'item:itm_text0001.value');
  assert.strictEqual(value.rev, 1);
  assert.deepStrictEqual(value.data, {});
  assert.strictEqual(value.na, null);
  assert.strictEqual(P.getAt(r.merged, row).data.text, 'א');
  assert.deepStrictEqual(r.applied.map((a) => a.path), [row]);
});

test('hiding a row someone else wrote needs a note when requireNoteOnOverride is on, and applies with one', () => {
  const base = makeVersionDoc();
  const row = 'item:itm_text0001.value.entries.row_aaaaaaaa';
  const seeded = M.mergeDirty(base, { [row]: { baseRev: null, newContent: rowContent('של דנה'), note: '' } }, ctx({ actor: DANA })).merged;
  const hide = { [row]: { baseRev: 1, newContent: Object.assign(rowContent('של דנה'), { hidden: true }), note: '' } };
  const blocked = M.mergeDirty(seeded, hide, ctx());
  assert.deepStrictEqual(blocked.needsNote, [row]);
  assert.strictEqual(P.getAt(blocked.merged, row).hidden, false);
  hide[row].note = 'כפילות';
  const ok = M.mergeDirty(seeded, hide, ctx());
  assert.deepStrictEqual(ok.needsNote, []);
  assert.strictEqual(P.getAt(ok.merged, row).hidden, true);
  assert.strictEqual(P.getAt(ok.merged, row).rev, 2);
});

const scrDirty = (path, name, baseRev) => ({ [path]: { baseRev: baseRev === undefined ? null : baseRev, newContent: { hidden: false, order: 10, name, url: 'https://a.b/' + name }, note: '' } });

test('two clients adding different linked screens from the same base never conflict', () => {
  const fresh = makeVersionDoc();
  const first = M.mergeDirty(fresh, scrDirty('screen:scr_aaaaaaaa', 'one'), ctx({ actor: DANA }));
  assert.deepStrictEqual(first.conflicts, []);
  const second = M.mergeDirty(first.merged, scrDirty('screen:scr_bbbbbbbb', 'two'), ctx({ actor: YOSI }));
  assert.deepStrictEqual(second.conflicts, []);
  assert.strictEqual(P.getAt(second.merged, 'screen:scr_aaaaaaaa').rev, 1);
  assert.strictEqual(P.getAt(second.merged, 'screen:scr_bbbbbbbb').rev, 1);
  assert.strictEqual(M.verifyApplied(second.merged, second.applied, YOSI).ok, true);
});

test('a fresh document without linkedScreens gets the container on the first add', () => {
  const fresh = makeVersionDoc();
  assert.strictEqual(fresh.linkedScreens, undefined);
  const r = M.mergeDirty(fresh, scrDirty('screen:scr_aaaaaaaa', 'one'), ctx());
  assert.deepStrictEqual(Object.keys(r.merged.linkedScreens), ['scr_aaaaaaaa']);
});

test('the same linked screen edited by two clients conflicts exactly once, on that path', () => {
  const fresh = makeVersionDoc();
  P.setAt(fresh, 'screen:scr_aaaaaaaa', E.newElement({ hidden: false, order: 10, name: 'one', url: 'https://a.b/one' }, DANA, T1));
  const theirs = M.mergeDirty(fresh, scrDirty('screen:scr_aaaaaaaa', 'theirs', 1), ctx({ actor: DANA }));
  const r = M.mergeDirty(theirs.merged, scrDirty('screen:scr_aaaaaaaa', 'mine', 1), ctx({ actor: YOSI }));
  assert.deepStrictEqual(r.conflicts.map((c) => c.path), ['screen:scr_aaaaaaaa']);
});

test('hiding someone else\'s linked screen asks for an override note when notes are required', () => {
  const fresh = makeVersionDoc();
  P.setAt(fresh, 'screen:scr_aaaaaaaa', E.newElement({ hidden: false, order: 10, name: 'one', url: 'https://a.b/one' }, DANA, T1));
  const hide = { 'screen:scr_aaaaaaaa': { baseRev: 1, newContent: { hidden: true, order: 10, name: 'one', url: 'https://a.b/one' }, note: '' } };
  const r = M.mergeDirty(fresh, hide, ctx({ actor: YOSI }));
  assert.deepStrictEqual(r.needsNote, ['screen:scr_aaaaaaaa']);
  const ok = M.mergeDirty(fresh, hide, ctx({ actor: YOSI, requireNoteOnOverride: false }));
  assert.strictEqual(P.getAt(ok.merged, 'screen:scr_aaaaaaaa').hidden, true);
});
