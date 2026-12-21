// Tests for the "clean DB on a new folder" behaviour: no default roles or templates, role-free registration while no active role exists, permissions set-up for a role-less first user.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const PF = require('../js/model/permissionsFile.js');
const PERM = require('../js/model/permissions.js');
const SET = require('../js/model/settings.js');
const U = require('../js/model/users.js');
const I = require('../js/model/identity.js');
const DEF = require('../js/model/defaults.js');
const { createDataFolder } = require('./helpers/dataFolder.js');
const { createServerStore } = require('./helpers/serverFetch.js');
const { byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');

const NOW = '2026-12-03T10:00:00.000Z';
const NID = '123456782';
const reg = (roles) => ({ name: 'דנה', nationalId: NID, roles });

test('defaultSettings starts with no roles, and hidden-only roles leave no active role', () => {
  const d = SET.defaultSettings(DEF.SYSTEM_ACTOR, NOW);
  assert.deepStrictEqual(d.roles.list, []);
  assert.deepStrictEqual(SET.DEFAULT_ROLES, []);
  d.roles.list = [{ id: 'qa', name: 'QA', hidden: true }];
  assert.deepStrictEqual(SET.activeRoles(d), []);
});

test('validateRegistration: no role required when no role is offered; required (and checked) when some are', () => {
  const doc = { users: {} };
  assert.deepStrictEqual(U.validateRegistration(doc, reg([]), []), { ok: true, errors: [] });
  assert.deepStrictEqual(U.validateRegistration(doc, reg([]), ['qa']).errors, ['roles']);
  assert.deepStrictEqual(U.validateRegistration(doc, reg([]), undefined).errors, ['roles'], 'validRoleIds omitted: unchanged');
  assert.deepStrictEqual(U.validateRegistration(doc, reg(['zzz']), []).errors, ['roleUnknown'], 'a non-empty selection is still checked');
  assert.deepStrictEqual(U.validateRegistration(doc, reg(['qa']), ['qa']).errors, []);
});

test('validateRegistration: hidden-only roles count as none (the caller passes the active ids)', () => {
  const s = SET.defaultSettings(DEF.SYSTEM_ACTOR, NOW);
  s.roles.list = [{ id: 'qa', name: 'QA', hidden: true }];
  const active = SET.activeRoles(s).map((r) => r.id);
  assert.strictEqual(U.validateRegistration({ users: {} }, reg([]), active).ok, true);
  assert.deepStrictEqual(U.validateRegistration({ users: {} }, reg(['qa']), active).errors, ['roleUnknown']);
});

test('validateRolesEdit: an empty selection is fine when no role is active; unknown ids are still refused; a held hidden role stays valid', () => {
  assert.deepStrictEqual(I.validateRolesEdit([], []), []);
  assert.deepStrictEqual(I.validateRolesEdit([], ['qa']), ['roles']);
  assert.deepStrictEqual(I.validateRolesEdit(['zzz'], []), ['roleUnknown']);
  assert.deepStrictEqual(I.validateRolesEdit([], ['qa'], []), [], 'only hidden roles exist: none required');
  assert.deepStrictEqual(I.validateRolesEdit(['qa'], ['qa'], []), [], 'keeping a hidden role is accepted');
  assert.deepStrictEqual(I.validateRolesEdit([], ['qa', 'dev'], ['dev']), ['roles']);
});

test('permissions set-up works for a first user who registered with no role: the admin role is granted directly', async () => {
  const fs = createDataFolder();
  fs.put('config/settings.json', JSON.stringify(SET.defaultSettings(DEF.SYSTEM_ACTOR, NOW)));
  const built = U.buildUser(reg([]), NOW);
  assert.deepStrictEqual(built.element.roles, []);
  fs.put('config/users.json', JSON.stringify({ schemaVersion: 1, users: { [built.id]: built.element } }));
  const actor = { id: built.id, name: 'דנה' };
  const store = await createServerStore(fs, actor.id); // through the real API and its authorizer
  const r = await PF.initialize(store, actor, NOW);
  assert.deepStrictEqual(r, { permissions: 'created', settings: 'migrated', users: 'migrated' });
  const perms = fs.peek('config/permissions.json');
  const usersDoc = fs.peek('config/users.json');
  assert.deepStrictEqual(usersDoc.users[built.id].positions, []);
  assert.deepStrictEqual(PERM.activeHolders(perms, usersDoc), [], 'nobody manages permissions yet');
  usersDoc.users[built.id].directRoles = ['role_admin'];
  assert.deepStrictEqual(PERM.activeHolders(perms, usersDoc), [built.id]);
  assert.ok(PERM.effectiveObjects(PERM.userRecord(usersDoc, built.id), perms).indexOf('permissions.manage') !== -1);
});

test('a fresh folder start-up creates no templates and no roles, and registration needs no role', async () => {
  const app = await H.boot({ clean: true });
  const files = Array.from(app.mem.files.keys());
  assert.deepStrictEqual(files.filter((k) => k.startsWith('templates/')), [], 'no templates installed');
  assert.deepStrictEqual(app.mem.peek('config/settings.json').roles.list, []);
  assert.deepStrictEqual(app.errorToasts(), []);
  const view = app.$('view');
  assert.ok(H.viewText(app).indexOf('עדיין לא הוגדרו תפקידים') !== -1, 'the form explains that there are no roles');
  H.typeInto(H.inputs(view).find((n) => n.attrs.type === 'text'), 'דנה כהן');
  H.typeInto(H.inputs(view).find((n) => n.attrs.maxlength === '9'), NID);
  H.click(byText(view, 'button', 'הרשמה והמשך'));
  await H.flush();
  const users = Object.values(app.mem.peek('config/users.json').users);
  assert.strictEqual(users.length, 1);
  assert.deepStrictEqual(users[0].roles, []);
  assert.deepStrictEqual(Array.from(app.mem.files.keys()).filter((k) => k.startsWith('templates/')), []);
});
