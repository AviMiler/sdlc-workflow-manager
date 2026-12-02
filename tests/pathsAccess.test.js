// Tests for the Layer B path kinds: stage:<id>.access, item:<id>.access, manager:<usr> (version file) and owner:<prd>:<usr> (settings file), including session handling of a pending whole add.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const P = require('../js/core/paths.js');
const E = require('../js/core/elements.js');
const M = require('../js/core/merge.js');
const { createSession } = require('../js/core/session.js');
const { makeVersionDoc, DANA, T0, T1 } = require('./helpers/fixtures.js');
const T = require('../js/model/templates.js');

test('parsePath recognises the stage and item access paths', () => {
  assert.deepStrictEqual(P.parsePath('stage:stg_aaaaaaaa.access'), { kind: 'stageAccess', stageId: 'stg_aaaaaaaa', whole: false });
  assert.deepStrictEqual(P.parsePath('item:itm_text0001.access'), { kind: 'itemAccess', itemId: 'itm_text0001', whole: false });
  assert.strictEqual(P.parsePath('stage:stg_aaaaaaaa.def').kind, 'stageDef', 'def still parses');
  assert.strictEqual(P.parsePath('item:itm_text0001.value.entries.qa').kind, 'entry');
});

test('parsePath recognises manager:<usr> and owner:<prd>:<usr> as map-element kinds', () => {
  assert.deepStrictEqual(P.parsePath('manager:usr_dana0001'), { kind: 'manager', map: 'managers', key: 'usr_dana0001', whole: false });
  assert.deepStrictEqual(P.parsePath('owner:prd_a1b2c3d4:usr_dana0001'), { kind: 'owner', map: 'owners', key: 'prd_a1b2c3d4:usr_dana0001', whole: false });
  assert.deepStrictEqual(P.mapSlot('manager:usr_a'), { map: 'managers', key: 'usr_a' });
  assert.deepStrictEqual(P.mapSlot('owner:prd_a:usr_a'), { map: 'owners', key: 'prd_a:usr_a' });
});

test('parsePath rejects malformed access, manager and owner paths and reserved keys', () => {
  assert.throws(() => P.parsePath('stage:stg_a.access.x'));
  assert.throws(() => P.parsePath('item:itm_a.accessx'));
  assert.throws(() => P.parsePath('manager:'));
  assert.throws(() => P.parsePath('manager:Usr'));
  assert.throws(() => P.parsePath('owner:prd_a'));
  assert.throws(() => P.parsePath('owner:__proto__:usr_a'), /Unsafe path key/);
  assert.throws(() => P.parsePath('owner:prd_a:__proto__'), /Unsafe path key/);
  assert.throws(() => P.parsePath('manager:__proto__'), /Unsafe path key/);
  assert.throws(() => P.parsePath('item:__proto__.access'), /Unsafe path key/);
});

test('getAt/setAt read and place the access element of a stage and of a field; a missing container gives undefined / false', () => {
  const doc = makeVersionDoc();
  assert.deepStrictEqual(P.getAt(doc, 'stage:stg_aaaaaaaa.access').responsible, [{ kind: 'position', id: 'dev' }]);
  assert.deepStrictEqual(P.getAt(doc, 'item:itm_appr0001.access').approvers, [{ kind: 'position', id: 'qa' }]);
  const el = E.newElement({ responsible: [] }, DANA, T1);
  assert.strictEqual(P.setAt(doc, 'item:itm_text0001.access', el), true);
  assert.strictEqual(P.findItem(doc, 'itm_text0001').item.access, el);
  assert.strictEqual(P.setAt(doc, 'stage:stg_aaaaaaaa.access', el), true);
  assert.strictEqual(P.findStage(doc, 'stg_aaaaaaaa').access, el);
  assert.strictEqual(P.getAt(doc, 'item:itm_nope0001.access'), undefined);
  assert.strictEqual(P.setAt(doc, 'item:itm_nope0001.access', el), false);
  assert.strictEqual(P.getAt(doc, 'stage:stg_nope0001.access'), undefined);
  assert.strictEqual(P.setAt(doc, 'stage:stg_nope0001.access', el), false);
});

test('getAt/setAt of manager and owner create the map on demand and read only own keys', () => {
  const doc = {};
  const el = E.newElement({ hidden: false }, DANA, T0);
  assert.strictEqual(P.getAt(doc, 'manager:usr_a'), undefined);
  assert.strictEqual(P.setAt(doc, 'manager:usr_a', el), true);
  assert.strictEqual(doc.managers.usr_a, el);
  assert.strictEqual(P.getAt(doc, 'manager:usr_b'), undefined);
  assert.strictEqual(P.setAt(doc, 'owner:prd_a:usr_a', el), true);
  assert.strictEqual(doc.owners['prd_a:usr_a'], el);
});

test('a session edit of an access element is a normal dirty element edit with the saved rev', () => {
  const s = createSession(makeVersionDoc(), { actor: DANA, now: () => T1 });
  s.set('item:itm_text0001.access', { responsible: [{ kind: 'user', id: 'usr_a' }] });
  const d = s.dirty['item:itm_text0001.access'];
  assert.strictEqual(d.baseRev, 1);
  assert.deepStrictEqual(d.newContent, { responsible: [{ kind: 'user', id: 'usr_a' }] });
  assert.deepStrictEqual(s.get('item:itm_text0001.access').responsible, [{ kind: 'user', id: 'usr_a' }]);
});

test('an access edit of a field that is still a pending whole add folds into the add, not a separate dirty entry', () => {
  const s = createSession(makeVersionDoc(), { actor: DANA, now: () => T1 });
  const item = T.newItem('text', { label: 'חדש', order: 99 }, DANA, T1, { id: 'itm_new00001', withValue: true, access: { responsible: [] } });
  s.addItem('stg_aaaaaaaa', item);
  s.set('item:itm_new00001.access', { responsible: [{ kind: 'position', id: 'qa' }] });
  assert.deepStrictEqual(Object.keys(s.dirty), ['item:itm_new00001']);
  assert.deepStrictEqual(s.dirty['item:itm_new00001'].newContent.access.responsible, [{ kind: 'position', id: 'qa' }]);
});

test('an access edit of a stage that is still a pending whole add folds into the add', () => {
  const s = createSession(makeVersionDoc(), { actor: DANA, now: () => T1 });
  const stage = T.newStage({ title: 'חדש', order: 99, access: { responsible: [] } }, DANA, T1, { id: 'stg_new00001' });
  s.addStage(stage);
  s.set('stage:stg_new00001.access', { responsible: [{ kind: 'user', id: 'usr_a' }] });
  assert.deepStrictEqual(Object.keys(s.dirty), ['stage:stg_new00001']);
  assert.deepStrictEqual(s.dirty['stage:stg_new00001'].newContent.access.responsible, [{ kind: 'user', id: 'usr_a' }]);
});

test('discarding a never-saved access edit removes the element from working; a saved one is restored', () => {
  const doc = makeVersionDoc();
  delete P.findItem(doc, 'itm_text0001').item.access;
  const s = createSession(doc, { actor: DANA, now: () => T1 });
  s.set('item:itm_text0001.access', { responsible: [] });
  assert.ok(s.get('item:itm_text0001.access'));
  s.discard('item:itm_text0001.access');
  assert.strictEqual(s.get('item:itm_text0001.access'), undefined);
  s.set('item:itm_appr0001.access', { responsible: [], approvers: [] });
  s.discard('item:itm_appr0001.access');
  assert.deepStrictEqual(s.get('item:itm_appr0001.access').approvers, [{ kind: 'position', id: 'qa' }]);
});

test('merge applies an access edit with rev+1 and history, and adds a manager element to a file that had none', () => {
  const fresh = makeVersionDoc();
  const dirty = {};
  M.markDirty(dirty, fresh, 'item:itm_text0001.access', { responsible: [{ kind: 'user', id: 'usr_a' }] }, '');
  M.markDirty(dirty, fresh, 'manager:usr_dana0001', { hidden: false }, '');
  const m = M.mergeDirty(fresh, dirty, { actor: DANA, now: T1, requireNoteOnOverride: true });
  assert.deepStrictEqual(m.conflicts, []);
  assert.strictEqual(P.getAt(m.merged, 'item:itm_text0001.access').rev, 2);
  assert.strictEqual(P.getAt(m.merged, 'manager:usr_dana0001').rev, 1);
  assert.strictEqual(M.verifyApplied(m.merged, m.applied, DANA).ok, true);
});
