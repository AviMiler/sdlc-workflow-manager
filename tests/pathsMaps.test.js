// Tests for the map path kinds (team:, membership:, positionRole:; member: and request: are gone), the list/scalar names, and session handling of them.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const P = require('../js/core/paths.js');
const IDS = require('../js/core/ids.js');
const M = require('../js/core/merge.js');
const E = require('../js/core/elements.js');
const { createSession } = require('../js/core/session.js');
const { makeVersionDoc, DANA, YOSI, T0, T1 } = require('./helpers/fixtures.js');

test('parsePath recognises the permission map kinds with their map name and key', () => {
  assert.deepStrictEqual(P.parsePath('membership:prd_a1b2c3d4:usr_dana0001'), { kind: 'membership', map: 'memberships', key: 'prd_a1b2c3d4:usr_dana0001', whole: false });
  assert.deepStrictEqual(P.parsePath('positionRole:release_manager'), { kind: 'positionRole', map: 'positionRoles', key: 'release_manager', whole: false });
  assert.throws(() => P.parsePath('member:usr_dana0001'), /Unknown path/, 'member paths are gone');
  assert.throws(() => P.parsePath('request:req_ab12cd34'), /Unknown path/, 'request paths are gone');
});

test('parsePath knows the positions list and the enforcement scalar', () => {
  assert.deepStrictEqual(P.parsePath('positions'), { kind: 'list', name: 'positions', whole: false });
  assert.deepStrictEqual(P.parsePath('enforcement'), { kind: 'scalar', name: 'enforcement', whole: false });
});

test('parsePath rejects malformed map paths', () => {
  assert.throws(() => P.parsePath('membership:prd_a1b2c3d4'));
  assert.throws(() => P.parsePath('positionRole:Release'));
});

test('parsePath rejects a reserved key in either half of a membership key and in every map kind', () => {
  assert.throws(() => P.parsePath('membership:__proto__:usr_a'), /Unsafe path key/);
  assert.throws(() => P.parsePath('membership:prd_a:__proto__'), /Unsafe path key/);
  assert.throws(() => P.parsePath('membership:constructor:usr_a'), /Unsafe path key/);
  assert.throws(() => P.parsePath('positionRole:constructor'), /Unsafe path key/);
});

test('setAt creates the map on demand and getAt reads only own keys', () => {
  const doc = {};
  const el = E.newElement({ via: 'manual', hidden: false }, DANA, T0);
  assert.strictEqual(P.setAt(doc, 'membership:prd_a:usr_b', el), true);
  assert.strictEqual(P.getAt(doc, 'membership:prd_a:usr_b'), el);
  assert.strictEqual(P.getAt({ memberships: [] }, 'membership:prd_a:usr_b'), undefined, 'a non-object map holds nothing');
});

test('mapSlot names the map and key of every map kind including linked screens, null otherwise', () => {
  assert.deepStrictEqual(P.mapSlot('screen:scr_aaaaaaaa'), { map: 'linkedScreens', key: 'scr_aaaaaaaa' });
  assert.deepStrictEqual(P.mapSlot('membership:prd_a:usr_x'), { map: 'memberships', key: 'prd_a:usr_x' });
  assert.strictEqual(P.mapSlot('meta.status'), null);
});

test('ids: the role prefix exists', () => {
  assert.match(IDS.newId('rol'), /^rol_[a-z0-9]{8}$/);
});

test('session.discard keeps working for linked screens (the original map kind)', () => {
  const s = createSession(makeVersionDoc(), { actor: DANA, now: () => T1 });
  s.set('screen:scr_aaaaaaaa', { name: 'x', url: 'https://example.com', order: 10, hidden: false });
  s.discard('screen:scr_aaaaaaaa');
  assert.strictEqual(s.working.linkedScreens.scr_aaaaaaaa, undefined);
});

test('session.set on enforcement behaves like the other scalar paths', () => {
  const doc = { schemaVersion: 1, enforcement: 'off' };
  const s = createSession(doc, { actor: DANA, now: () => T1 });
  s.set('enforcement', 'on');
  assert.strictEqual(s.working.enforcement, 'on');
  assert.strictEqual(s.dirty.enforcement.newContent, 'on');
});

test('parsePath recognises team:<position>:<user> as a map element of the version file', () => {
  assert.deepStrictEqual(P.parsePath('team:qa:usr_dana0001'), { kind: 'team', map: 'team', key: 'qa:usr_dana0001', whole: false });
  assert.deepStrictEqual(P.mapSlot('team:release_manager:usr_x'), { map: 'team', key: 'release_manager:usr_x' });
});

test('parsePath rejects malformed team paths and a reserved key in either half', () => {
  ['team:qa', 'team:usr_a', 'team:QA:usr_a', 'team:qa:', 'team::usr_a', 'team:qa:usr:a', 'team:qa:Usr'].forEach((p) => assert.throws(() => P.parsePath(p), /Unknown path/, p));
  assert.throws(() => P.parsePath('team:constructor:usr_a'), /Unsafe path key/);
  assert.throws(() => P.parsePath('team:qa:__proto__'), /Unsafe path key/);
  assert.throws(() => P.parsePath('team:prototype:usr_a'), /Unsafe path key/);
  assert.throws(() => P.parsePath('team:__proto__:usr_a'), /Unknown path/, 'not even a position id');
});

test('setAt creates the team on first write, getAt reads only own keys, and a team that is not an object is replaced by the first write', () => {
  const doc = {};
  const el = E.newElement({ hidden: false }, DANA, T0);
  assert.strictEqual(P.getAt(doc, 'team:qa:usr_a'), undefined);
  assert.strictEqual(P.setAt(doc, 'team:qa:usr_a', el), true);
  assert.strictEqual(doc.team['qa:usr_a'], el);
  assert.strictEqual(P.getAt(doc, 'team:qa:usr_a'), el);
  assert.strictEqual(P.getAt(doc, 'team:dev:usr_a'), undefined);
  assert.strictEqual(P.getAt({ team: [] }, 'team:qa:usr_a'), undefined, 'a non-object team holds nothing');
  const damaged = { team: 'x' };
  P.setAt(damaged, 'team:qa:usr_a', el);
  assert.deepStrictEqual(Object.keys(damaged.team), ['qa:usr_a']);
});

test('two clients assigning different people to the same position merge without conflict; the same pair conflicts', () => {
  const fresh = makeVersionDoc();
  const dirtyA = {}; M.markDirty(dirtyA, fresh, 'team:qa:usr_dana0001', { hidden: false }, '');
  const dirtyB = {}; M.markDirty(dirtyB, fresh, 'team:qa:usr_yosi0001', { hidden: false }, '');
  const a = M.mergeDirty(fresh, dirtyA, { actor: DANA, now: T1, requireNoteOnOverride: true });
  const b = M.mergeDirty(a.merged, dirtyB, { actor: YOSI, now: T1, requireNoteOnOverride: true });
  assert.deepStrictEqual(b.conflicts, []);
  assert.deepStrictEqual(Object.keys(b.merged.team).sort(), ['qa:usr_dana0001', 'qa:usr_yosi0001']);
  const same = {}; M.markDirty(same, fresh, 'team:qa:usr_dana0001', { hidden: true }, '');
  const c = M.mergeDirty(a.merged, same, { actor: YOSI, now: T1, requireNoteOnOverride: true });
  assert.strictEqual(c.conflicts.length, 1);
  assert.strictEqual(c.conflicts[0].path, 'team:qa:usr_dana0001');
});

test('removing a person from the team hides the element (nothing is deleted) and the change is recorded with by/at (criterion 16)', () => {
  const fresh = makeVersionDoc();
  fresh.team = { 'qa:usr_yosi0001': E.newElement({ hidden: false }, DANA, T0) };
  const dirty = {}; M.markDirty(dirty, fresh, 'team:qa:usr_yosi0001', { hidden: true }, 'הוחלף');
  const m = M.mergeDirty(fresh, dirty, { actor: YOSI, now: T1, requireNoteOnOverride: true });
  const el = m.merged.team['qa:usr_yosi0001'];
  assert.deepStrictEqual([el.hidden, el.rev, el.by, el.at], [true, 2, YOSI, T1]);
  assert.strictEqual(el.history.length, 1, 'the previous state is in the history');
});

test('session.set on a new team entry shows it in working; discard removes an entry that was never saved', () => {
  const s = createSession(makeVersionDoc(), { actor: DANA, now: () => T1 });
  s.set('team:qa:usr_yosi0001', { hidden: false });
  assert.strictEqual(s.working.team['qa:usr_yosi0001'].hidden, false);
  assert.deepStrictEqual(s.dirtyPaths(), ['team:qa:usr_yosi0001']);
  s.discard('team:qa:usr_yosi0001');
  assert.strictEqual(s.working.team['qa:usr_yosi0001'], undefined);
  assert.deepStrictEqual(s.dirtyPaths(), []);
});
