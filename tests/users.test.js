// Tests for js/model/users.js: national-id validation/masking, registration checks, user elements, role edits.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const U = require('../js/model/users.js');
const S = require('../js/core/session.js');
const ids = require('../js/core/ids.js');

const NOW = '2026-11-30T10:00:00.000Z';
const ROLES = ['dev', 'qa', 'dba'];

test('national id: 123456782 is valid (check digit 2)', () => {
  assert.strictEqual(U.validateNationalId('123456782'), true);
});

test('national id: wrong check digit, wrong length and non-digits are invalid', () => {
  assert.strictEqual(U.validateNationalId('123456781'), false);
  assert.strictEqual(U.validateNationalId('12345678'), false);
  assert.strictEqual(U.validateNationalId('1234567820'), false);
  assert.strictEqual(U.validateNationalId('12345678a'), false);
  assert.strictEqual(U.validateNationalId(''), false);
  assert.strictEqual(U.validateNationalId(null), false);
});

test('national id: digit-sum weighting works for ids that need it (000000018, 111111118)', () => {
  assert.strictEqual(U.validateNationalId('000000018'), true);
  assert.strictEqual(U.validateNationalId('111111118'), true);
  assert.strictEqual(U.validateNationalId('111111119'), false);
});

test('maskNationalId shows only the last 3 digits', () => {
  assert.strictEqual(U.maskNationalId('123456782'), '******782');
  assert.strictEqual(U.maskNationalId(''), '');
});

test('validateRegistration accepts a good registration', () => {
  const r = U.validateRegistration({ users: {} }, { name: 'דנה כהן', nationalId: '123456782', roles: ['qa'] }, ROLES);
  assert.deepStrictEqual(r, { ok: true, errors: [] });
});

test('validateRegistration reports empty name, bad id, no roles, unknown role', () => {
  const r = U.validateRegistration({ users: {} }, { name: '  ', nationalId: '123', roles: [] }, ROLES);
  assert.deepStrictEqual(r.errors.sort(), ['name', 'nationalId', 'roles'].sort());
  assert.deepStrictEqual(U.validateRegistration({ users: {} }, { name: 'x', nationalId: '123456782', roles: ['zzz'] }, ROLES).errors, ['roleUnknown']);
});

test('validateRegistration rejects a duplicate national id', () => {
  const u = U.buildUser({ name: 'דנה', nationalId: '123456782', roles: ['qa'] }, NOW);
  const doc = { users: { [u.id]: u.element } };
  assert.deepStrictEqual(U.validateRegistration(doc, { name: 'אחר', nationalId: '123456782', roles: ['dev'] }, ROLES).errors, ['duplicate']);
});

test('buildUser makes a usr_ id and an element authored by the user themself', () => {
  const u = U.buildUser({ name: ' דנה כהן ', nationalId: '123456782', roles: ['qa', 'dev'] }, NOW);
  assert.match(u.id, /^usr_[a-z0-9]{8}$/);
  assert.strictEqual(u.element.rev, 1);
  assert.strictEqual(u.element.name, 'דנה כהן');
  assert.strictEqual(u.element.nationalId, '123456782');
  assert.deepStrictEqual(u.element.roles, ['qa', 'dev']);
  assert.strictEqual(u.element.hidden, false);
  assert.deepStrictEqual(u.element.by, { id: u.id, name: 'דנה כהן' });
});

test('listUsers hides hidden users by default, sorts by name, masks ids, never exposes the full id', () => {
  const a = U.buildUser({ name: 'ב', nationalId: '123456782', roles: ['qa'] }, NOW);
  const b = U.buildUser({ name: 'א', nationalId: '000000018', roles: ['dev'] }, NOW);
  const c = U.buildUser({ name: 'ג', nationalId: '111111118', roles: ['dev'] }, NOW);
  c.element.hidden = true;
  const doc = { users: { [a.id]: a.element, [b.id]: b.element, [c.id]: c.element } };
  const list = U.listUsers(doc);
  assert.deepStrictEqual(list.map((x) => x.name), ['א', 'ב']);
  assert.strictEqual(list[1].maskedId, '******782');
  assert.strictEqual(list[1].nationalId, undefined);
  assert.strictEqual(U.listUsers(doc, { includeHidden: true }).length, 3);
});

test('findByNationalId returns the matching user id or null', () => {
  const a = U.buildUser({ name: 'ב', nationalId: '123456782', roles: ['qa'] }, NOW);
  const doc = { users: { [a.id]: a.element } };
  assert.strictEqual(U.findByNationalId(doc, '123456782'), a.id);
  assert.strictEqual(U.findByNationalId(doc, '000000018'), null);
});

test('userRef keeps only id and name; hasRole checks membership', () => {
  assert.deepStrictEqual(U.userRef({ id: 'usr_a', name: 'x', nationalId: '1', roles: ['qa'] }), { id: 'usr_a', name: 'x' });
  assert.strictEqual(U.hasRole({ roles: ['qa'] }, 'qa'), true);
  assert.strictEqual(U.hasRole({ roles: ['qa'] }, 'dev'), false);
  assert.strictEqual(U.hasRole(null, 'dev'), false);
});

test('rolesContent builds new element content for a role edit that keeps other fields', () => {
  const u = U.buildUser({ name: 'דנה', nationalId: '123456782', roles: ['qa'] }, NOW);
  const content = U.rolesContent(u.element, ['qa', 'dba']);
  assert.deepStrictEqual(content, { name: 'דנה', nationalId: '123456782', roles: ['qa', 'dba'], hidden: false });
});

test('a session can register a user as a whole element and edit roles afterwards', () => {
  const doc = { schemaVersion: 1, users: {} };
  const s = S.createSession(doc, { actor: { id: 'usr_x', name: 'x' }, now: () => NOW });
  const u = U.buildUser({ name: 'דנה', nationalId: '123456782', roles: ['qa'] }, NOW);
  s.addUser(u.id, u.element);
  assert.strictEqual(s.working.users[u.id].name, 'דנה');
  assert.strictEqual(s.dirty['user:' + u.id].baseRev, null);
  s.accept(s.working);
  s.set('user:' + u.id, U.rolesContent(s.get('user:' + u.id), ['qa', 'dba']), 'role change');
  assert.deepStrictEqual(s.get('user:' + u.id).roles, ['qa', 'dba']);
  assert.strictEqual(s.dirty['user:' + u.id].baseRev, 1);
  assert.ok(ids.isId(u.id, 'usr'));
});
