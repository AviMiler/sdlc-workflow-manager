// Tests for the side-list ("רשימות צד") plumbing of js/core: the lst_ id prefix, the sidelist: path kinds, merge of parallel list/row adds, and the editing session (add, discard, rebase).
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const IDS = require('../js/core/ids.js');
const P = require('../js/core/paths.js');
const M = require('../js/core/merge.js');
const E = require('../js/core/elements.js');
const { createSession } = require('../js/core/session.js');
const { makeVersionDoc, DANA, YOSI, T0, T1, T2 } = require('./helpers/fixtures.js');

const LST = 'lst_aaaaaaaa';
const ROW = 'row_bbbbbbbb';
const LP = 'sidelist:' + LST;
const RP = LP + '.entries.' + ROW;
const listContent = (name) => ({ name: name || 'סיכונים', type: 'list_text', config: {}, hidden: false, order: 10 });
const rowContent = (text) => ({ hidden: false, order: 10, data: { text: text || 'x' } });
const docWithList = () => {
  const doc = makeVersionDoc();
  doc.sideLists = { [LST]: Object.assign(E.newElement(listContent(), DANA, T0), { entries: { [ROW]: E.newElement(rowContent('קיים'), DANA, T0) } }) };
  return doc;
};
const ctx = (actor) => ({ actor: actor || YOSI, now: T2, requireNoteOnOverride: false });

test('ids: lst_ + 8 base36 is a valid id of its own prefix (a lst_ id is never read as another kind)', () => {
  assert.match(IDS.newId('lst'), /^lst_[a-z0-9]{8}$/);
  assert.strictEqual(IDS.isId('lst_abc12345', 'lst'), true);
  assert.strictEqual(IDS.isId('lst_abc12345', 'scr'), false);
});

test('parsePath: sidelist:<lst_id> is a list element and sidelist:<lst_id>.entries.<row_id> a row of it; neither is a whole add', () => {
  assert.deepStrictEqual(P.parsePath(LP), { kind: 'sideList', listId: LST, whole: false });
  assert.deepStrictEqual(P.parsePath(RP), { kind: 'sideEntry', listId: LST, key: ROW, whole: false });
});

test('parsePath refuses malformed side-list paths and every reserved key (a path can never address a prototype property)', () => {
  const bad = [
    'sidelist:lst_AAAAAAAA', 'sidelist:lst_aaaaaaa', 'sidelist:lst_aaaaaaaaa', 'sidelist:scr_aaaaaaaa', 'sidelist:', 'sidelist:__proto__', 'sidelist:constructor', 'sidelist:prototype',
    LP + '.entries', LP + '.entries.', LP + '.entries.__proto__', LP + '.entries.constructor', LP + '.entries.prototype', LP + '.entries.row_bbbbbbb', LP + '.entries.row_bbbbbbbbb',
    LP + '.entries.itm_bbbbbbbb', LP + '.entries.' + ROW + '.data', LP + '.def', LP + '.value'
  ];
  bad.forEach((p) => assert.throws(() => P.parsePath(p), /Unknown path|Unsafe path key/, p));
});

test('getAt / setAt: a list lives in doc.sideLists (created on first add, never clobbering the others) and a row in its list entries; a row of a missing list is not placed', () => {
  const doc = makeVersionDoc();
  assert.strictEqual(P.getAt(doc, LP), undefined);
  assert.strictEqual(P.getAt(doc, RP), undefined);
  const el = E.newElement(listContent(), DANA, T0);
  assert.strictEqual(P.setAt(doc, LP, el), true);
  assert.strictEqual(P.getAt(doc, LP), el);
  const other = E.newElement(listContent('אחר'), DANA, T0);
  P.setAt(doc, 'sidelist:lst_cccccccc', other);
  assert.strictEqual(P.getAt(doc, LP), el, 'a second list does not replace the first');
  const row = E.newElement(rowContent(), DANA, T0);
  assert.strictEqual(P.setAt(doc, RP, row), true);
  assert.strictEqual(P.getAt(doc, RP), row);
  assert.strictEqual(P.setAt(doc, 'sidelist:lst_dddddddd.entries.' + ROW, row), false, 'no such list: the row is not invented a home');
  assert.strictEqual(doc.sideLists.lst_dddddddd, undefined);
  assert.strictEqual(P.getAt({ sideLists: [] }, LP), undefined, 'a non-object map holds nothing');
  assert.strictEqual(P.getAt({ sideLists: { [LST]: { entries: [] } } }, RP), undefined, 'non-object entries hold nothing');
});

test('mapSlot: a list is a map slot of sideLists, a row is not (it lives inside its list)', () => {
  assert.deepStrictEqual(P.mapSlot(LP), { map: 'sideLists', key: LST });
  assert.strictEqual(P.mapSlot(RP), null);
});

test('merge: two clients adding rows to the same list at once both land, neither conflicts (rows are their own elements)', () => {
  const fresh = docWithList();
  const mine = { [RP.replace(ROW, 'row_mine0001')]: { baseRev: null, newContent: rowContent('שלי'), note: '' } };
  const theirs = M.mergeDirty(fresh, { [RP.replace(ROW, 'row_their001')]: { baseRev: null, newContent: rowContent('שלהם'), note: '' } }, ctx(DANA));
  const both = M.mergeDirty(theirs.merged, mine, ctx(YOSI));
  assert.deepStrictEqual(both.conflicts, []);
  assert.deepStrictEqual(Object.keys(both.merged.sideLists[LST].entries).sort(), [ROW, 'row_mine0001', 'row_their001']);
  assert.strictEqual(both.merged.sideLists[LST].entries.row_mine0001.by.id, YOSI.id);
});

test('merge: two clients adding different lists at once both land', () => {
  const fresh = makeVersionDoc();
  const a = M.mergeDirty(fresh, { 'sidelist:lst_aaaaaaaa': { baseRev: null, newContent: listContent('א'), note: '' } }, ctx(DANA));
  const b = M.mergeDirty(a.merged, { 'sidelist:lst_bbbbbbbb': { baseRev: null, newContent: listContent('ב'), note: '' } }, ctx(YOSI));
  assert.deepStrictEqual(b.conflicts, []);
  assert.deepStrictEqual(Object.keys(b.merged.sideLists).sort(), ['lst_aaaaaaaa', 'lst_bbbbbbbb']);
  assert.strictEqual(b.merged.sideLists.lst_aaaaaaaa.rev, 1);
});

test('merge: a new list and its first rows in one save are applied list-first whatever the dirty key order, and an edit of the list keeps its rows', () => {
  const fresh = makeVersionDoc();
  const dirty = { [RP]: { baseRev: null, newContent: rowContent('ראשון'), note: '' }, [LP]: { baseRev: null, newContent: listContent(), note: '' } };
  const r = M.mergeDirty(fresh, dirty, ctx(DANA));
  assert.deepStrictEqual(r.conflicts, []);
  assert.strictEqual(r.merged.sideLists[LST].entries[ROW].data.text, 'ראשון');
  const renamed = M.mergeDirty(docWithList(), { [LP]: { baseRev: 1, newContent: Object.assign(listContent(), { name: 'שם חדש' }), note: '' } }, ctx(YOSI));
  assert.strictEqual(renamed.merged.sideLists[LST].name, 'שם חדש');
  assert.strictEqual(renamed.merged.sideLists[LST].rev, 2);
  assert.strictEqual(renamed.merged.sideLists[LST].entries[ROW].data.text, 'קיים', 'the rows survive a rename');
});

test('merge: a row whose list does not exist (and is not added in this save) is an orphan conflict, never placed', () => {
  const r = M.mergeDirty(makeVersionDoc(), { [RP]: { baseRev: null, newContent: rowContent(), note: '' } }, ctx(DANA));
  assert.strictEqual(r.conflicts.length, 1);
  assert.strictEqual(r.conflicts[0].orphan, true);
  assert.strictEqual(r.merged.sideLists, undefined);
});

test('merge: editing a row someone else changed since you loaded it conflicts (the row is judged on its own rev)', () => {
  const fresh = docWithList();
  fresh.sideLists[LST].entries[ROW] = E.applyChange(fresh.sideLists[LST].entries[ROW], rowContent('שלהם'), DANA, T1, '');
  const r = M.mergeDirty(fresh, { [RP]: { baseRev: 1, newContent: rowContent('שלי'), note: '' } }, ctx(YOSI));
  assert.strictEqual(r.conflicts.length, 1);
  assert.strictEqual(r.conflicts[0].path, RP);
  assert.strictEqual(r.conflicts[0].theirRev, 2);
});

test('merge: editing a row never touches the list rev, and editing the list never conflicts because of a row edit', () => {
  const fresh = docWithList();
  fresh.sideLists[LST].entries[ROW] = E.applyChange(fresh.sideLists[LST].entries[ROW], rowContent('שלהם'), DANA, T1, '');
  const r = M.mergeDirty(fresh, { [LP]: { baseRev: 1, newContent: Object.assign(listContent(), { hidden: true }), note: '' } }, ctx(YOSI));
  assert.deepStrictEqual(r.conflicts, []);
  assert.strictEqual(r.merged.sideLists[LST].hidden, true);
  assert.strictEqual(r.merged.sideLists[LST].entries[ROW].data.text, 'שלהם');
});

test('merge: overwriting a row someone else filled asks for an override note exactly like a list-field row does (when the rule is on)', () => {
  const fresh = docWithList();
  const r = M.mergeDirty(fresh, { [RP]: { baseRev: 1, newContent: rowContent('שינוי'), note: '' } }, Object.assign(ctx(YOSI), { requireNoteOnOverride: true }));
  assert.deepStrictEqual(r.needsNote, [RP]);
});

test('verifyApplied finds a saved list and row by their paths', () => {
  const doc = docWithList();
  const ok = M.verifyApplied(doc, [{ path: LP, rev: 1 }, { path: RP, rev: 1 }], DANA);
  assert.deepStrictEqual(ok, { ok: true, missing: [] });
  assert.deepStrictEqual(M.verifyApplied(makeVersionDoc(), [{ path: RP, rev: 1 }], DANA).missing, [RP]);
});

// ---------- session ----------

const open = (doc) => createSession(doc || makeVersionDoc(), { actor: YOSI, now: () => T2 });

test('session: adding a list then a row writes both into working and marks both paths dirty with baseRev null', () => {
  const s = open();
  s.set(LP, listContent());
  s.set(RP, rowContent());
  assert.strictEqual(P.getAt(s.working, LP).name, 'סיכונים');
  assert.strictEqual(P.getAt(s.working, RP).data.text, 'x');
  assert.deepStrictEqual(s.dirtyPaths().sort(), [LP, RP].sort());
  assert.strictEqual(s.dirty[LP].baseRev, null);
  assert.strictEqual(s.dirty[RP].baseRev, null);
  assert.strictEqual(P.getAt(s.base, LP), undefined);
});

test('session: renaming a saved list keeps its rows in working and records the list rev as baseRev', () => {
  const s = open(docWithList());
  s.set(LP, Object.assign(listContent(), { name: 'חדש' }));
  assert.strictEqual(s.working.sideLists[LST].name, 'חדש');
  assert.strictEqual(s.working.sideLists[LST].entries[ROW].data.text, 'קיים');
  assert.strictEqual(s.dirty[LP].baseRev, 1);
  assert.deepStrictEqual(s.dirtyPaths(), [LP]);
});

test('session.discard: a never-saved row is removed from its list and from dirty; a saved row is restored', () => {
  const s = open(docWithList());
  s.set('sidelist:' + LST + '.entries.row_newnew01', rowContent('חדש'));
  s.set(RP, rowContent('ערוך'));
  s.discard('sidelist:' + LST + '.entries.row_newnew01');
  assert.strictEqual(s.working.sideLists[LST].entries.row_newnew01, undefined);
  assert.deepStrictEqual(s.dirtyPaths(), [RP]);
  s.discard(RP);
  assert.strictEqual(s.working.sideLists[LST].entries[ROW].data.text, 'קיים');
  assert.deepStrictEqual(s.dirtyPaths(), []);
});

test('session.discard: dropping a never-saved list also drops the pending rows added to it', () => {
  const s = open();
  s.set(LP, listContent());
  s.set(RP, rowContent());
  s.discard(LP);
  assert.deepStrictEqual(s.dirtyPaths(), []);
  assert.strictEqual(s.working.sideLists[LST], undefined);
});

test('session.rebase keeps a pending new list and its row on a newer file, the list placed before its row even when the row key was dirtied first', () => {
  const s = open();
  s.set(LP, listContent());
  s.set(RP, rowContent('שורה'));
  const entries = Object.entries(s.dirty).reverse(); // the row key first: rebase must not depend on insertion order
  s.dirty = Object.fromEntries(entries);
  const fresh = makeVersionDoc();
  fresh.meta.notes = E.applyChange(fresh.meta.notes, { value: 'אחר' }, DANA, T1, '');
  s.rebase(fresh);
  assert.strictEqual(P.getAt(s.working, RP).data.text, 'שורה');
  assert.strictEqual(P.getAt(s.working, LP).name, 'סיכונים');
  assert.deepStrictEqual(s.dirtyPaths().sort(), [LP, RP].sort());
});
