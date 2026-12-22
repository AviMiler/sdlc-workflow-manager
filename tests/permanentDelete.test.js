// Tests for permanent deletion of every kind of item: session.remove and the merge (stale stamp, no resurrection, value cleanup), and through the real API the "still in use" block, the stale-file refusal and who may delete.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const S = require('../js/core/session.js');
const P = require('../js/core/paths.js');
const E = require('../js/core/elements.js');
const M = require('../js/core/merge.js');
const D = require('../js/core/deletion.js');
const PERM = require('../js/model/permissions.js');
const { newWorld, otherClient } = require('./helpers/otherClient.js');
const { DANA, YOSI, T0, T2, makeVersionDoc } = require('./helpers/fixtures.js');

const VER = 'versions/p__4.2__abcd.json';
const TPL = 'templates/tpl_test0001.json';
const CMP = 'components/cmp_aaaaaaaa.json';
const SETTINGS = 'config/settings.json';
const USERS = 'config/users.json';
const el = (content) => E.newElement(content, DANA, T0);
const open = (doc, actor) => S.createSession(doc, { actor: actor || YOSI, now: () => T2 });
const merge = (doc, dirty, extra) => M.mergeDirty(doc, dirty, Object.assign({ actor: YOSI, now: T2, requireNoteOnOverride: false }, extra || {}));
const save = (store, path, s) => store.save(path, { base: s.base, dirty: s.dirty, actor: YOSI, requireNoteOnOverride: false });

/** A version with one of each removable thing: a side list with a row, a screen, a team entry, a manager, a component with a table row, and a checklist mark. */
function fullVersion() {
  const doc = makeVersionDoc();
  doc.sideLists = { lst_aaaaaaaa: Object.assign(el({ name: 'טבלה', type: 'list_table', hidden: false, order: 10, config: { columns: [{ id: 'col_aaaaaaaa', label: 'א', kind: 'text' }, { id: 'col_bbbbbbbb', label: 'ב', kind: 'text' }] } }),
    { entries: { row_aaaaaaaa: el({ hidden: false, order: 10, data: { cells: { col_aaaaaaaa: 'x', col_bbbbbbbb: 'y' } } }) } }) };
  doc.linkedScreens = { scr_aaaaaaaa: el({ name: 'מסך', url: 'https://example.org', hidden: false, order: 10 }) };
  doc.team = { 'dev:usr_dev00001': el({ hidden: false }) };
  doc.managers = { [YOSI.id]: el({ hidden: false }) };
  doc.components = { cmp_aaaaaaaa: el({ order: 10, hidden: false }) };
  doc.componentData = { cmp_aaaaaaaa: { records: { rec_aaaaaaaa: el({ blockId: 'blk_aaaaaaaa', cells: { col_cccccccc: 'ערך' }, kinds: { col_cccccccc: 'text' }, order: 10, hidden: false }) } } };
  P.findItem(doc, 'itm_chk00001').item.value.entries = { ent_login001: el({ data: { checked: true } }), ent_logs0001: el({ data: { checked: true } }) };
  return doc;
}

const KINDS = ['item:itm_text0001', 'sidelist:lst_aaaaaaaa.entries.row_aaaaaaaa', 'sidelist:lst_aaaaaaaa', 'screen:scr_aaaaaaaa', 'team:dev:usr_dev00001', 'manager:' + YOSI.id,
  'component:cmp_aaaaaaaa', 'cmp:cmp_aaaaaaaa.rec:rec_aaaaaaaa', 'item:itm_chk00001.value.entries.ent_logs0001'];

test('every removable element of a version is deleted for good by session.remove + merge', () => {
  KINDS.forEach((path) => {
    const doc = fullVersion();
    const s = open(doc);
    s.remove(path);
    assert.strictEqual(P.getAt(s.working, path), undefined, path);
    const m = merge(doc, s.dirty);
    assert.deepStrictEqual(m.conflicts, [], path);
    assert.strictEqual(P.getAt(m.merged, path), undefined, path);
  });
});

test('a deleted version component takes its data along', () => {
  const doc = fullVersion();
  const s = open(doc);
  s.set('cmp:cmp_aaaaaaaa.rec:rec_aaaaaaaa', Object.assign(E.contentOf(doc.componentData.cmp_aaaaaaaa.records.rec_aaaaaaaa), { order: 20 }));
  s.remove('component:cmp_aaaaaaaa');
  assert.deepStrictEqual(Object.keys(s.dirty), ['component:cmp_aaaaaaaa']);
  assert.deepStrictEqual(merge(doc, s.dirty).merged.componentData, {});
});

test('a stale delete conflicts on a change anywhere inside; "mine" with the shown stamp deletes', () => {
  const doc = fullVersion();
  const s = open(doc);
  s.remove('sidelist:lst_aaaaaaaa');
  const other = open(doc, DANA);
  other.patch('sidelist:lst_aaaaaaaa.entries.row_aaaaaaaa', { order: 50 });
  const theirs = merge(doc, other.dirty, { actor: DANA }).merged;
  const r = merge(theirs, s.dirty);
  assert.strictEqual(r.conflicts.length, 1);
  assert.ok(P.getAt(r.merged, 'sidelist:lst_aaaaaaaa'));
  const again = merge(theirs, s.dirty, { resolutions: { 'sidelist:lst_aaaaaaaa': { choice: 'mine', rev: r.conflicts[0].theirRev } } });
  assert.strictEqual(P.getAt(again.merged, 'sidelist:lst_aaaaaaaa'), undefined);
});

test('an edit of something deleted meanwhile is an orphan conflict and never brings it back; rebase does not either', () => {
  const edits = [
    ['screen:scr_aaaaaaaa', 'screen:scr_aaaaaaaa', { name: 'אחר' }],
    ['team:dev:usr_dev00001', 'team:dev:usr_dev00001', { hidden: true }],
    ['sidelist:lst_aaaaaaaa', 'sidelist:lst_aaaaaaaa.entries.row_aaaaaaaa', { order: 30 }],
    ['component:cmp_aaaaaaaa', 'cmp:cmp_aaaaaaaa.rec:rec_aaaaaaaa', { order: 30 }]
  ];
  edits.forEach(([gone, path, change]) => {
    const doc = fullVersion();
    const mine = open(doc);
    mine.patch(path, change);
    const other = open(doc, DANA);
    other.remove(gone);
    const fresh = merge(doc, other.dirty, { actor: DANA }).merged;
    const r = merge(fresh, mine.dirty);
    assert.strictEqual(r.conflicts.length, 1, path);
    assert.strictEqual(r.conflicts[0].orphan, true, path);
    assert.strictEqual(P.getAt(r.merged, path), undefined, path);
    mine.rebase(fresh);
    assert.strictEqual(P.getAt(mine.working, path), undefined, path);
  });
});

test('dropping a column or a checklist entry cleans the cells and marks that pointed at it, keeping the rest', () => {
  const doc = fullVersion();
  const s = open(doc);
  s.patch('sidelist:lst_aaaaaaaa', { config: { columns: [{ id: 'col_aaaaaaaa', label: 'א', kind: 'text' }] } });
  s.patch('item:itm_chk00001.def', { config: { entries: [{ id: 'ent_login001', label: 'כניסה' }] } });
  const m = merge(doc, s.dirty);
  assert.deepStrictEqual(m.merged.sideLists.lst_aaaaaaaa.entries.row_aaaaaaaa.data.cells, { col_aaaaaaaa: 'x' });
  assert.deepStrictEqual(Object.keys(P.findItem(m.merged, 'itm_chk00001').item.value.entries), ['ent_login001']);
});

/** A data folder with a template, a version made from it, a component the version lists and holds a row of, and the system the version belongs to. */
async function world() {
  const { fs, store } = await newWorld(YOSI, DANA);
  fs.put(VER, JSON.stringify(fullVersion()));
  fs.put(TPL, JSON.stringify({ schemaVersion: 3, id: 'tpl_test0001', rev: 1, def: el({ name: 'תבנית', description: '', hidden: false }), rules: el({ releaseGate: 'warn', requireNoteOnOverride: true }), stages: [] }));
  fs.put(CMP, JSON.stringify({ schemaVersion: 1, id: 'cmp_aaaaaaaa', rev: 1, def: el({ name: 'רכיב', description: '', hidden: false }),
    blocks: { blk_aaaaaaaa: el({ type: 'table', title: 'ט', order: 10, hidden: false, config: { columns: [{ id: 'col_cccccccc', label: 'ג', kind: 'text' }, { id: 'col_dddddddd', label: 'ד', kind: 'text' }], numbered: false } }) } }));
  const settings = fs.peek(SETTINGS);
  settings.products = el({ list: [{ id: 'prd_a1b2c3d4', name: 'גבייה', hidden: false }, { id: 'prd_free0001', name: 'פנויה', hidden: false }] });
  settings.owners = { ['prd_free0001:' + DANA.id]: el({ hidden: false }) };
  fs.put(SETTINGS, JSON.stringify(settings));
  return { fs, store };
}
const stampOf = (fs, path) => D.docStamp(fs.peek(path));
const blocked = (r, label) => { assert.strictEqual(r.status, 'forbidden', label); assert.strictEqual(r.reason, 'in-use', label); assert.ok(r.denied[0].objects.some((p) => /גבייה 4\.2|בעלים/.test(p)), label + ': ' + r.denied[0].objects); };

test('a template and a component in use are refused with the places; free of use they are deleted', async () => {
  const { fs, store } = await world();
  blocked(await store.checkDelete(TPL, stampOf(fs, TPL), YOSI), 'template');
  blocked(await store.deleteDocument(CMP, stampOf(fs, CMP), YOSI), 'component');
  assert.ok(fs.peek(CMP));
  assert.strictEqual((await store.deleteDocument(VER, stampOf(fs, VER), YOSI)).status, 'deleted');
  assert.strictEqual(await fs.exists(VER), false);
  assert.strictEqual((await store.deleteDocument(TPL, stampOf(fs, TPL), YOSI)).status, 'deleted');
  assert.strictEqual((await store.deleteDocument(CMP, stampOf(fs, CMP), YOSI)).status, 'deleted');
  assert.strictEqual((await store.deleteDocument(CMP, 'x', YOSI)).status, 'missing');
});

test('a file changed since it was read is not deleted', async () => {
  const { fs, store } = await world();
  const seen = stampOf(fs, VER);
  const s = open(fs.peek(VER));
  s.patch('meta.notes', { value: 'שינוי' });
  assert.strictEqual((await save(store, VER, s)).status, 'saved');
  assert.strictEqual((await store.deleteDocument(VER, seen, YOSI)).status, 'conflict');
  assert.ok(await fs.exists(VER));
});

test('a system, a component part and a user that are in use are refused; unused ones are deleted', async () => {
  const { fs, store } = await world();
  const set = open(fs.peek(SETTINGS));
  set.patch('products', { list: [fs.peek(SETTINGS).products.list[1]] });
  blocked(await save(store, SETTINGS, set), 'system');

  const free = open(fs.peek(SETTINGS));
  free.patch('products', { list: [fs.peek(SETTINGS).products.list[0]] });
  free.remove('owner:prd_free0001:' + DANA.id);
  assert.strictEqual((await save(store, SETTINGS, free)).status, 'saved');
  assert.deepStrictEqual(fs.peek(SETTINGS).owners, {});

  const block = open(fs.peek(CMP));
  block.remove('block:blk_aaaaaaaa');
  blocked(await save(store, CMP, block), 'block');
  const column = open(fs.peek(CMP));
  const content = E.contentOf(column.working.blocks.blk_aaaaaaaa);
  column.set('block:blk_aaaaaaaa', Object.assign(content, { config: { numbered: false, columns: [content.config.columns[1]] } }));
  blocked(await save(store, CMP, column), 'column with data');
  const spare = open(fs.peek(CMP));
  const c2 = E.contentOf(spare.working.blocks.blk_aaaaaaaa);
  spare.set('block:blk_aaaaaaaa', Object.assign(c2, { config: { numbered: false, columns: [c2.config.columns[0]] } }));
  assert.strictEqual((await save(store, CMP, spare)).status, 'saved');

  await otherClient(fs, { id: 'usr_dev00001', name: 'מפתח' });
  const users = open(fs.peek(USERS));
  users.remove('user:usr_dev00001');
  blocked(await save(store, USERS, users), 'user on a team');
  const v = open(fs.peek(VER));
  v.remove('team:dev:usr_dev00001');
  assert.strictEqual((await save(store, VER, v)).status, 'saved');
  const users2 = open(fs.peek(USERS));
  users2.remove('user:usr_dev00001');
  assert.strictEqual((await save(store, USERS, users2)).status, 'saved');
  assert.strictEqual(fs.peek(USERS).users.usr_dev00001, undefined);
});

test('with enforcement on, only a manager of the version may delete it', async () => {
  const { fs, store } = await world();
  const perms = PERM.seedPermissions(DANA, T0);
  perms.enforcement = 'on';
  fs.put('config/permissions.json', JSON.stringify(perms));
  const dana = await otherClient(fs, DANA);
  const denied = await dana.deleteDocument(VER, stampOf(fs, VER), DANA);
  assert.strictEqual(denied.status, 'forbidden');
  assert.deepStrictEqual(denied.denied[0].objects, ['@manager']);
  assert.strictEqual((await store.deleteDocument(VER, stampOf(fs, VER), YOSI)).status, 'deleted');
});
