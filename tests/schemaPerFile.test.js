// Tests for js/core/schema.js per-file schema ceilings, the settings/users v1->v2 upgrade, and the shape checks (permissions, team, positions).
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const S = require('../js/core/schema.js');
const E = require('../js/core/elements.js');
const { makeVersionDoc, DANA, T0 } = require('./helpers/fixtures.js');

const el = (content) => E.newElement(content, DANA, T0);

function settingsV1() {
  return { schemaVersion: 1, products: el({ list: [{ id: 'prd_a', name: 'A', hidden: false }] }), roles: el({ list: [{ id: 'qa', name: 'QA' }] }), archiveAfterDays: 30, refreshSeconds: 30 };
}
function usersV1() {
  return { schemaVersion: 1, users: { usr_dana0001: el({ name: 'דנה', nationalId: '123456782', roles: ['qa', 'dev'], hidden: false }) } };
}

test('maxVersionFor is 2 for settings and users, 3 for versions, archived versions and templates, 1 for permissions', () => {
  assert.strictEqual(S.maxVersionFor('config/settings.json'), 2);
  assert.strictEqual(S.maxVersionFor('config/users.json'), 2);
  assert.strictEqual(S.maxVersionFor('config/permissions.json'), 1);
  assert.strictEqual(S.maxVersionFor('versions/x.json'), 3);
  assert.strictEqual(S.maxVersionFor('archive/2026/x.json'), 3);
  assert.strictEqual(S.maxVersionFor('templates/tpl_a.json'), 3);
  assert.strictEqual(S.maxVersionFor('other/x.json'), 1);
});

test('classify honours the ceiling it is given: v2 is ok for users, newer for a file with the default ceiling; v3 is newer for users', () => {
  const v2 = JSON.stringify({ schemaVersion: 2, users: {} });
  assert.strictEqual(S.classify(v2, 2).state, 'ok');
  assert.strictEqual(S.classify(v2).state, 'newer');
  assert.strictEqual(S.classify(JSON.stringify({ schemaVersion: 3, users: {} }), 2).state, 'newer');
});

test('classify: at the ceiling it is ok, above it newer (its document is handed back to be shown read-only), a lower version is not treated specially, a non-numeric version is corrupt', () => {
  const at = (v) => JSON.stringify({ schemaVersion: v, stages: [] });
  assert.strictEqual(S.classify(at(3), 3).state, 'ok');
  assert.strictEqual(S.classify(at(4), 3).state, 'newer');
  assert.deepStrictEqual(S.classify(at(4), 3).doc, { schemaVersion: 4, stages: [] });
  assert.strictEqual(S.classify(at(2), 3).state, 'ok');
  assert.strictEqual(S.minVersionFor, undefined, 'there is no floor any more');
  assert.strictEqual(S.classify('{"schemaVersion":"2"}', 3).state, 'corrupt');
  assert.strictEqual(S.classify('not json', 3).state, 'corrupt');
});

test('upgrade settings v1 -> v2 adds positions as a copy of roles and keeps the legacy roles mirror untouched', () => {
  const v1 = settingsV1();
  const up = S.upgrade('config/settings.json', v1);
  assert.strictEqual(up.schemaVersion, 2);
  assert.deepStrictEqual(up.positions, v1.roles);
  assert.deepStrictEqual(up.roles, v1.roles);
  assert.notStrictEqual(up.positions, up.roles, 'positions is its own copy');
  assert.strictEqual(v1.schemaVersion, 1, 'the input is not mutated');
  assert.strictEqual(up.products.rev, 1);
});

test('upgrade users v1 -> v2 renames each user roles to positions without touching rev', () => {
  const v1 = usersV1();
  const up = S.upgrade('config/users.json', v1);
  assert.strictEqual(up.schemaVersion, 2);
  assert.deepStrictEqual(up.users.usr_dana0001.positions, ['qa', 'dev']);
  assert.strictEqual('roles' in up.users.usr_dana0001, false);
  assert.strictEqual(up.users.usr_dana0001.rev, 1);
  assert.strictEqual(up.users.usr_dana0001.nationalId, '123456782');
  assert.deepStrictEqual(v1.users.usr_dana0001.roles, ['qa', 'dev'], 'the input is not mutated');
});

test('upgrade is idempotent: a v2 file and a file of another kind return null', () => {
  const once = S.upgrade('config/users.json', usersV1());
  assert.strictEqual(S.upgrade('config/users.json', once), null);
  assert.strictEqual(S.upgrade('config/settings.json', S.upgrade('config/settings.json', settingsV1())), null);
  assert.strictEqual(S.upgrade('versions/x.json', makeVersionDoc()), null);
});

test('upgrade of a user without roles gives empty positions', () => {
  const doc = { schemaVersion: 1, users: { usr_a: el({ name: 'x', hidden: false }) } };
  assert.deepStrictEqual(S.upgrade('config/users.json', doc).users.usr_a.positions, []);
});

test('validateShape settings accepts positions or the legacy roles key, and rejects neither', () => {
  assert.strictEqual(S.validateShape('settings', { schemaVersion: 2, products: {}, positions: {}, roles: {} }).ok, true);
  assert.strictEqual(S.validateShape('settings', { schemaVersion: 2, products: {}, positions: {} }).ok, true);
  assert.strictEqual(S.validateShape('settings', { schemaVersion: 1, products: {}, roles: {} }).ok, true);
  assert.strictEqual(S.validateShape('settings', { schemaVersion: 2, products: {} }).ok, false);
  assert.strictEqual(S.validateShape('settings', { schemaVersion: 2, products: {}, positions: [] }).ok, false);
});

test('validateShape permissions checks enforcement and the object-typed parts', () => {
  const ok = { schemaVersion: 1, enforcement: 'off', roles: { list: [] }, positionRoles: {}, memberships: {}, requests: {} };
  assert.strictEqual(S.validateShape('permissions', ok).ok, true);
  assert.strictEqual(S.validateShape('permissions', { schemaVersion: 1, enforcement: 'on', roles: { list: [] } }).ok, true);
  assert.strictEqual(S.validateShape('permissions', Object.assign({}, ok, { enforcement: 'maybe' })).ok, false);
  assert.strictEqual(S.validateShape('permissions', Object.assign({}, ok, { roles: { list: 'x' } })).ok, false);
  assert.strictEqual(S.validateShape('permissions', Object.assign({}, ok, { roles: undefined })).ok, false);
  assert.strictEqual(S.validateShape('permissions', Object.assign({}, ok, { memberships: [] })).ok, false);
  assert.strictEqual(S.validateShape('permissions', Object.assign({}, ok, { requests: 5 })).ok, true, 'requests are no longer part of the shape');
  assert.strictEqual(S.validateShape('permissions', Object.assign({}, ok, { positionRoles: [] })).ok, false);
});

test('validateShape version accepts team absent or as an object only; a members list is no longer part of the shape', () => {
  const doc = makeVersionDoc();
  assert.strictEqual(S.validateShape('version', doc).ok, true);
  delete doc.team;
  assert.strictEqual(S.validateShape('version', doc).ok, true);
  doc.team = {};
  assert.strictEqual(S.validateShape('version', doc).ok, true);
  doc.team = [];
  assert.deepStrictEqual(S.validateShape('version', doc), { ok: false, errors: ['team must be an object'] });
  doc.team = {};
  doc.members = [];
  assert.strictEqual(S.validateShape('version', doc).ok, true, 'members is ignored (nothing reads it)');
});
