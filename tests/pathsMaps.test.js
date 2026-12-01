// Tests for the permissions map path kinds (member:, membership:, positionRole:, request:), the new list/scalar names, and session handling of them.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const P = require('../js/core/paths.js');
const IDS = require('../js/core/ids.js');
const M = require('../js/core/merge.js');
const E = require('../js/core/elements.js');
const { createSession } = require('../js/core/session.js');
const { makeVersionDoc, DANA, YOSI, T0, T1 } = require('./helpers/fixtures.js');

test('parsePath recognises the four permission map kinds with their map name and key', () => {
  assert.deepStrictEqual(P.parsePath('member:usr_dana0001'), { kind: 'member', map: 'members', key: 'usr_dana0001', whole: false });
  assert.deepStrictEqual(P.parsePath('membership:prd_a1b2c3d4:usr_dana0001'), { kind: 'membership', map: 'memberships', key: 'prd_a1b2c3d4:usr_dana0001', whole: false });
  assert.deepStrictEqual(P.parsePath('positionRole:release_manager'), { kind: 'positionRole', map: 'positionRoles', key: 'release_manager', whole: false });
  assert.deepStrictEqual(P.parsePath('request:req_ab12cd34'), { kind: 'request', map: 'requests', key: 'req_ab12cd34', whole: false });
});

test('parsePath knows the positions list and the enforcement scalar', () => {
  assert.deepStrictEqual(P.parsePath('positions'), { kind: 'list', name: 'positions', whole: false });
  assert.deepStrictEqual(P.parsePath('enforcement'), { kind: 'scalar', name: 'enforcement', whole: false });
});

test('parsePath rejects malformed map paths', () => {
  assert.throws(() => P.parsePath('request:ab12cd34'));
  assert.throws(() => P.parsePath('membership:prd_a1b2c3d4'));
  assert.throws(() => P.parsePath('member:'));
  assert.throws(() => P.parsePath('positionRole:Release'));
});

test('parsePath rejects a reserved key in either half of a membership key and in every map kind', () => {
  assert.throws(() => P.parsePath('membership:__proto__:usr_a'), /Unsafe path key/);
  assert.throws(() => P.parsePath('membership:prd_a:__proto__'), /Unsafe path key/);
  assert.throws(() => P.parsePath('membership:constructor:usr_a'), /Unsafe path key/);
  assert.throws(() => P.parsePath('member:__proto__'), /Unsafe path key/);
  assert.throws(() => P.parsePath('positionRole:constructor'), /Unsafe path key/);
});

test('setAt creates the map on demand and getAt reads only own keys', () => {
  const doc = {};
  const el = E.newElement({ via: 'manual', hidden: false }, DANA, T0);
  assert.strictEqual(P.getAt(doc, 'member:usr_dana0001'), undefined);
  assert.strictEqual(P.setAt(doc, 'member:usr_dana0001', el), true);
  assert.strictEqual(P.getAt(doc, 'member:usr_dana0001'), el);
  assert.strictEqual(P.setAt(doc, 'membership:prd_a:usr_b', el), true);
  assert.strictEqual(P.getAt(doc, 'membership:prd_a:usr_b'), el);
  assert.strictEqual(P.getAt({ requests: {} }, 'request:req_ab12cd34'), undefined);
  assert.strictEqual(P.getAt({ members: [] }, 'member:usr_x'), undefined, 'a non-object map holds nothing');
});

test('mapSlot names the map and key of every map kind including linked screens, null otherwise', () => {
  assert.deepStrictEqual(P.mapSlot('screen:scr_aaaaaaaa'), { map: 'linkedScreens', key: 'scr_aaaaaaaa' });
  assert.deepStrictEqual(P.mapSlot('member:usr_x'), { map: 'members', key: 'usr_x' });
  assert.strictEqual(P.mapSlot('meta.status'), null);
});

test('ids: role and request prefixes exist', () => {
  assert.match(IDS.newId('rol'), /^rol_[a-z0-9]{8}$/);
  assert.match(IDS.newId('req'), /^req_[a-z0-9]{8}$/);
});

test('two clients adding different members in parallel both merge without conflict', () => {
  const fresh = makeVersionDoc();
  const dirtyA = {}; M.markDirty(dirtyA, fresh, 'member:usr_dana0001', { via: 'manual', hidden: false }, '');
  const dirtyB = {}; M.markDirty(dirtyB, fresh, 'member:usr_yosi0001', { via: 'manual', hidden: false }, '');
  const a = M.mergeDirty(fresh, dirtyA, { actor: DANA, now: T1, requireNoteOnOverride: true });
  const b = M.mergeDirty(a.merged, dirtyB, { actor: YOSI, now: T1, requireNoteOnOverride: true });
  assert.deepStrictEqual(b.conflicts, []);
  assert.deepStrictEqual(Object.keys(b.merged.members).sort(), ['usr_dana0001', 'usr_yosi0001']);
  assert.strictEqual(b.merged.members.usr_yosi0001.rev, 1);
});

test('two clients adding the same member key conflict (same element)', () => {
  const fresh = makeVersionDoc();
  const dirtyA = {}; M.markDirty(dirtyA, fresh, 'member:usr_dana0001', { via: 'manual', hidden: false }, '');
  const dirtyB = {}; M.markDirty(dirtyB, fresh, 'member:usr_dana0001', { via: 'creator', hidden: false }, '');
  const a = M.mergeDirty(fresh, dirtyA, { actor: DANA, now: T1, requireNoteOnOverride: true });
  const b = M.mergeDirty(a.merged, dirtyB, { actor: YOSI, now: T1, requireNoteOnOverride: true });
  assert.strictEqual(b.conflicts.length, 1);
  assert.strictEqual(b.conflicts[0].path, 'member:usr_dana0001');
});

test('session.set on a new map entry shows it in working; discard removes an entry that was never saved', () => {
  const s = createSession(makeVersionDoc(), { actor: DANA, now: () => T1 });
  s.set('member:usr_yosi0001', { via: 'manual', hidden: false });
  assert.strictEqual(s.working.members.usr_yosi0001.via, 'manual');
  assert.deepStrictEqual(s.dirtyPaths(), ['member:usr_yosi0001']);
  s.discard('member:usr_yosi0001');
  assert.strictEqual(s.working.members.usr_yosi0001, undefined);
  assert.deepStrictEqual(s.dirtyPaths(), []);
});

test('session.discard on an edited saved map entry restores the saved element', () => {
  const doc = makeVersionDoc();
  doc.members = { usr_dana0001: E.newElement({ via: 'creator', hidden: false }, DANA, T0) };
  const s = createSession(doc, { actor: DANA, now: () => T1 });
  s.set('member:usr_dana0001', { via: 'creator', hidden: true });
  assert.strictEqual(s.working.members.usr_dana0001.hidden, true);
  s.discard('member:usr_dana0001');
  assert.strictEqual(s.working.members.usr_dana0001.hidden, false);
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
