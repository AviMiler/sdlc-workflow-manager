// Tests for js/core/paths.js: dirty-path grammar, element lookup and placement inside documents.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const P = require('../js/core/paths.js');
const { makeVersionDoc } = require('./helpers/fixtures.js');

test('parsePath recognises every version path kind', () => {
  assert.deepStrictEqual(P.parsePath('meta.status'), { kind: 'meta', field: 'status', whole: false });
  assert.deepStrictEqual(P.parsePath('rules'), { kind: 'rules', whole: false });
  assert.deepStrictEqual(P.parsePath('stage:stg_aaaaaaaa.def'), { kind: 'stageDef', stageId: 'stg_aaaaaaaa', whole: false });
  assert.deepStrictEqual(P.parsePath('stage:stg_aaaaaaaa'), { kind: 'stage', stageId: 'stg_aaaaaaaa', whole: true });
  assert.deepStrictEqual(P.parsePath('item:itm_task0001.def'), { kind: 'itemDef', itemId: 'itm_task0001', whole: false });
  assert.deepStrictEqual(P.parsePath('item:itm_task0001'), { kind: 'item', itemId: 'itm_task0001', whole: true });
  assert.deepStrictEqual(P.parsePath('item:itm_task0001.value'), { kind: 'itemValue', itemId: 'itm_task0001', whole: false });
  assert.deepStrictEqual(P.parsePath('item:itm_gng00001.value.entries.qa'), { kind: 'entry', itemId: 'itm_gng00001', key: 'qa', whole: false });
});

test('parsePath recognises template, settings and users paths', () => {
  assert.strictEqual(P.parsePath('def').kind, 'templateDef');
  assert.strictEqual(P.parsePath('products').kind, 'list');
  assert.strictEqual(P.parsePath('roles').kind, 'list');
  assert.strictEqual(P.parsePath('archiveAfterDays').kind, 'scalar');
  assert.strictEqual(P.parsePath('refreshSeconds').kind, 'scalar');
  assert.deepStrictEqual(P.parsePath('user:usr_dana0001'), { kind: 'user', userId: 'usr_dana0001', whole: true });
});

test('parsePath throws on garbage', () => {
  assert.throws(() => P.parsePath('nonsense'));
  assert.throws(() => P.parsePath('item:itm_x.bogus'));
});

test('getAt finds each element kind in a version doc', () => {
  const doc = makeVersionDoc();
  assert.strictEqual(P.getAt(doc, 'meta.status').value, 'development');
  assert.strictEqual(P.getAt(doc, 'rules').releaseGate, 'warn');
  assert.strictEqual(P.getAt(doc, 'stage:stg_aaaaaaaa.def').title, 'פיתוח');
  assert.strictEqual(P.getAt(doc, 'item:itm_task0001.def').label, 'Code Review');
  assert.strictEqual(P.getAt(doc, 'item:itm_task0001.value').rev, 1);
  assert.strictEqual(P.getAt(doc, 'item:itm_gng00001.value.entries.qa'), undefined);
  assert.strictEqual(P.getAt(doc, 'item:itm_missing.def'), undefined);
});

test('getAt for whole paths returns the stage or item object', () => {
  const doc = makeVersionDoc();
  assert.strictEqual(P.getAt(doc, 'stage:stg_bbbbbbbb').id, 'stg_bbbbbbbb');
  assert.strictEqual(P.getAt(doc, 'item:itm_chk00001').id, 'itm_chk00001');
});

test('setAt replaces an existing element and creates entries on demand', () => {
  const doc = makeVersionDoc();
  P.setAt(doc, 'meta.status', { rev: 9 });
  assert.strictEqual(doc.meta.status.rev, 9);
  P.setAt(doc, 'item:itm_gng00001.value.entries.qa', { rev: 1, data: { vote: 'go' } });
  assert.strictEqual(doc.stages[1].items[0].value.entries.qa.data.vote, 'go');
});

test('addWhole appends a stage, an item under a parent stage, and a user', () => {
  const doc = makeVersionDoc();
  assert.strictEqual(P.addWhole(doc, 'stage:stg_cccccccc', { id: 'stg_cccccccc', def: {}, items: [] }), true);
  assert.strictEqual(doc.stages.length, 3);
  assert.strictEqual(P.addWhole(doc, 'item:itm_new00001', { id: 'itm_new00001', def: {} }, 'stg_cccccccc'), true);
  assert.strictEqual(doc.stages[2].items[0].id, 'itm_new00001');
  assert.strictEqual(P.addWhole(doc, 'item:itm_new00002', { id: 'itm_new00002' }, 'stg_missing'), false);
  const users = { users: {} };
  assert.strictEqual(P.addWhole(users, 'user:usr_a0000001', { rev: 1 }), true);
  assert.strictEqual(users.users.usr_a0000001.rev, 1);
});

test('findItem and findStage locate by id', () => {
  const doc = makeVersionDoc();
  const f = P.findItem(doc, 'itm_chk00001');
  assert.strictEqual(f.stage.id, 'stg_bbbbbbbb');
  assert.strictEqual(f.item.id, 'itm_chk00001');
  assert.strictEqual(P.findStage(doc, 'stg_aaaaaaaa').id, 'stg_aaaaaaaa');
  assert.strictEqual(P.findItem(doc, 'nope'), null);
});

test('setAt for an item def naming another stage in def.stageId moves the item, value included, into that stage', () => {
  const doc = makeVersionDoc();
  const value = doc.stages[0].items[1].value;
  const def = Object.assign({}, doc.stages[0].items[1].def, { stageId: 'stg_bbbbbbbb' });
  assert.strictEqual(P.setAt(doc, 'item:itm_text0001.def', def), true);
  assert.deepStrictEqual(doc.stages[0].items.map((i) => i.id), ['itm_task0001', 'itm_appr0001']);
  assert.deepStrictEqual(doc.stages[1].items.map((i) => i.id), ['itm_gng00001', 'itm_chk00001', 'itm_text0001']);
  assert.strictEqual(doc.stages[1].items[2].value, value);
  assert.strictEqual(doc.stages[1].items[2].def.stageId, 'stg_bbbbbbbb');
});

test('setAt for an item def keeps the item where it is when stageId is absent, is its own stage, or names a stage that does not exist', () => {
  const doc = makeVersionDoc();
  const ids = () => doc.stages.map((s) => s.items.map((i) => i.id).join(','));
  const before = ids();
  const def = doc.stages[0].items[0].def;
  P.setAt(doc, 'item:itm_task0001.def', Object.assign({}, def));
  P.setAt(doc, 'item:itm_task0001.def', Object.assign({}, def, { stageId: 'stg_aaaaaaaa' }));
  assert.strictEqual(P.setAt(doc, 'item:itm_task0001.def', Object.assign({}, def, { stageId: 'stg_gone0000' })), true);
  assert.deepStrictEqual(ids(), before);
});

test('addWhole places a new item in the stage named by its def.stageId when that stage exists, else under the given parent', () => {
  const doc = makeVersionDoc();
  assert.strictEqual(P.addWhole(doc, 'item:itm_new00001', { id: 'itm_new00001', def: { stageId: 'stg_bbbbbbbb' } }, 'stg_aaaaaaaa'), true);
  assert.strictEqual(doc.stages[1].items[2].id, 'itm_new00001');
  assert.strictEqual(P.addWhole(doc, 'item:itm_new00002', { id: 'itm_new00002', def: { stageId: 'stg_gone0000' } }, 'stg_aaaaaaaa'), true);
  assert.strictEqual(doc.stages[0].items[3].id, 'itm_new00002');
});

test('ensureItemValue creates the value element of an item that has none, once, and reports unknown items', () => {
  const doc = makeVersionDoc();
  delete doc.stages[0].items[1].value;
  assert.strictEqual(P.getAt(doc, 'item:itm_text0001.value'), undefined);
  assert.strictEqual(P.setAt(doc, 'item:itm_text0001.value.entries.row_aaaaaaaa', { rev: 1 }), false);
  const el = { rev: 1, data: {}, na: null };
  assert.strictEqual(P.ensureItemValue(doc, 'itm_text0001', el), true);
  assert.strictEqual(P.getAt(doc, 'item:itm_text0001.value'), el);
  const other = { rev: 9, data: { text: 'keep' } };
  assert.strictEqual(P.ensureItemValue(doc, 'itm_text0001', other), true);
  assert.strictEqual(P.getAt(doc, 'item:itm_text0001.value'), el, 'an existing value is never replaced');
  assert.strictEqual(P.ensureItemValue(doc, 'itm_nothere0', el), false);
});

test('an entry can be set once ensureItemValue created the value element', () => {
  const doc = makeVersionDoc();
  delete doc.stages[0].items[1].value;
  P.ensureItemValue(doc, 'itm_text0001', { rev: 1, data: {}, na: null });
  assert.strictEqual(P.setAt(doc, 'item:itm_text0001.value.entries.row_aaaaaaaa', { rev: 1 }), true);
  assert.deepStrictEqual(P.getAt(doc, 'item:itm_text0001.value.entries.row_aaaaaaaa'), { rev: 1 });
});

test('parsePath recognises a linked-screen path as a non-whole element', () => {
  assert.deepStrictEqual(P.parsePath('screen:scr_aaaaaaaa'), { kind: 'screen', screenId: 'scr_aaaaaaaa', whole: false });
  assert.throws(() => P.parsePath('screen:abc'));
  assert.throws(() => P.parsePath('screen:scr_a.def'));
});

test('getAt of a screen is undefined without a container and ignores prototype keys', () => {
  const doc = makeVersionDoc();
  assert.strictEqual(P.getAt(doc, 'screen:scr_aaaaaaaa'), undefined);
  doc.linkedScreens = {};
  assert.strictEqual(P.getAt(doc, 'screen:scr_aaaaaaaa'), undefined);
  doc.linkedScreens.scr_aaaaaaaa = { rev: 1 };
  assert.deepStrictEqual(P.getAt(doc, 'screen:scr_aaaaaaaa'), { rev: 1 });
  assert.strictEqual(P.getAt(doc, 'screen:scr_bbbbbbbb'), undefined);
});

test('setAt of a screen creates the linkedScreens container', () => {
  const doc = makeVersionDoc();
  assert.strictEqual(doc.linkedScreens, undefined);
  assert.strictEqual(P.setAt(doc, 'screen:scr_aaaaaaaa', { rev: 1 }), true);
  assert.deepStrictEqual(doc.linkedScreens, { scr_aaaaaaaa: { rev: 1 } });
  doc.linkedScreens = 'junk';
  assert.strictEqual(P.setAt(doc, 'screen:scr_bbbbbbbb', { rev: 1 }), true);
  assert.deepStrictEqual(doc.linkedScreens, { scr_bbbbbbbb: { rev: 1 } });
});

test('addWhole refuses a screen path (screens are never whole adds)', () => {
  assert.strictEqual(P.addWhole(makeVersionDoc(), 'screen:scr_aaaaaaaa', { rev: 1 }), false);
});

test('reserved object keys in any path segment throw instead of reaching Object.prototype', () => {
  ['meta.__proto__', 'meta.constructor', 'item:itm_a.value.entries.__proto__', 'user:__proto__', 'stage:prototype', 'item:constructor.def',
    'screen:__proto__'].forEach((p) => {
    assert.throws(() => P.parsePath(p), /Unsafe path key|Unknown path/, p);
  });
  assert.throws(() => P.parsePath('meta.__proto__'), /Unsafe path key/);
  assert.throws(() => P.parsePath('item:itm_a.value.entries.constructor'), /Unsafe path key/);
});

test('a screen id must be scr_ plus exactly 8 base36 characters, like every generated id', () => {
  assert.throws(() => P.parsePath('screen:scr_short'));
  assert.throws(() => P.parsePath('screen:scr_toolongid1'));
  assert.strictEqual(P.parsePath('screen:scr_abcd1234').screenId, 'scr_abcd1234');
});
