// Tests for js/model/identity.js: resolving the signed-in user from users.json, registration/role-edit error texts, role toggling.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const I = require('../js/model/identity.js');
const U = require('../js/model/users.js');

const NOW = '2026-11-30T09:00:00.000Z';
const usersDoc = () => {
  const dana = U.buildUser({ name: 'דנה כהן', nationalId: '123456782', roles: ['qa'] }, NOW);
  const gone = U.buildUser({ name: 'משה', nationalId: '000000018', roles: ['dev'] }, NOW);
  gone.element.hidden = true;
  return { doc: { schemaVersion: 1, users: { [dana.id]: dana.element, [gone.id]: gone.element } }, dana: dana.id, gone: gone.id };
};

test('currentUser returns id, name and roles but never the national id', () => {
  const { doc, dana } = usersDoc();
  const u = I.currentUser(doc, dana);
  assert.deepStrictEqual(u, { id: dana, name: 'דנה כהן', roles: ['qa'] });
  assert.strictEqual(JSON.stringify(u).indexOf('123456782'), -1);
});

test('currentUser is null for an unknown id, a missing id and a hidden user', () => {
  const { doc, gone } = usersDoc();
  assert.strictEqual(I.currentUser(doc, 'usr_nobody00'), null);
  assert.strictEqual(I.currentUser(doc, null), null);
  assert.strictEqual(I.currentUser(doc, gone), null);
});

test('currentUser returns a copy: editing its roles does not change the document', () => {
  const { doc, dana } = usersDoc();
  I.currentUser(doc, dana).roles.push('dev');
  assert.deepStrictEqual(doc.users[dana].roles, ['qa']);
});

test('every error code validateRegistration can return has a Hebrew message', () => {
  const { doc } = usersDoc();
  const codes = new Set();
  [{ name: '', nationalId: '1', roles: [] }, { name: 'x', nationalId: '123456782', roles: ['zzz'] }].forEach((input) => {
    U.validateRegistration(doc, input, ['qa']).errors.forEach((c) => codes.add(c));
  });
  assert.deepStrictEqual(Array.from(codes).sort(), ['duplicate', 'name', 'nationalId', 'roleUnknown', 'roles']);
  codes.forEach((c) => assert.ok(I.errorText(c) && I.errorText(c) !== c, c));
});

test('validateRolesEdit rejects an empty selection and roles that are not in settings', () => {
  assert.deepStrictEqual(I.validateRolesEdit(['qa'], ['qa', 'dev']), []);
  assert.deepStrictEqual(I.validateRolesEdit([], ['qa']), ['roles']);
  assert.deepStrictEqual(I.validateRolesEdit(['qa', 'zzz'], ['qa']), ['roleUnknown']);
});

test('toggleRole adds or removes one role without mutating the input and without duplicates', () => {
  const before = ['qa'];
  assert.deepStrictEqual(I.toggleRole(before, 'dev', true), ['qa', 'dev']);
  assert.deepStrictEqual(I.toggleRole(['qa', 'dev'], 'qa', false), ['dev']);
  assert.deepStrictEqual(I.toggleRole(['qa'], 'qa', true), ['qa']);
  assert.deepStrictEqual(before, ['qa']);
});
