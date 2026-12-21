// Tests that the running app wires permissions in: the server's authorizer behind ctx.store (real test API), and ctx.perms / ctx.permsState / ctx.access / ctx.reloadAccess.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { boot, createDataFolder } = require('./helpers/uiHarness.js');
const { el, makePerms, makeUsers } = require('./helpers/permFixtures.js');
const E = require('../js/core/elements.js');

/** Values built inside the app's vm context have another realm's prototypes; compare them as plain JSON. */
const plain = (x) => JSON.parse(JSON.stringify(x));

const ME = 'usr_editor01';
const SEED_USERS = () => makeUsers({ [ME]: { name: 'עורך', positions: ['ed'] }, usr_admin001: { name: 'מנהל', positions: ['chief'] } });
const SEED_PERMS = (over) => makePerms(Object.assign({
  roles: { editor: ['version.meta.edit', 'template.view'], boss: ['permissions.manage', 'scope.all'] }, positionRoles: { ed: ['editor'], chief: ['boss'] }
}, over || {}));

async function bootWith(files) {
  const mem = createDataFolder();
  // first-run files cannot be created while permissions are enforced, so the folder already has its settings
  if (!files['config/settings.json']) mem.put('config/settings.json', JSON.stringify(require('../js/model/settings.js').defaultSettings({ id: 'system', name: 'מערכת' }, '2026-11-30T09:00:00.000Z')));
  Object.keys(files).forEach((p) => mem.put(p, JSON.stringify(files[p])));
  return boot({ fakeFs: mem, storage: { 'vt.userId': ME } });
}

test('without a permissions file the app is wide open: access is off and ctx.perms is empty', async () => {
  const app = await bootWith({ 'config/users.json': SEED_USERS() });
  const ctx = app.VT.ui.app.ctx;
  assert.strictEqual(ctx.permsState, 'missing');
  assert.strictEqual(ctx.perms, null);
  assert.strictEqual(ctx.access.enforcement, 'off');
  assert.strictEqual(ctx.access.can('permissions.manage'), true);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('with enforcement on, ctx.access reflects the signed-in user and the store refuses what that user may not do', async () => {
  const app = await bootWith({ 'config/users.json': SEED_USERS(), 'config/permissions.json': SEED_PERMS() });
  const ctx = app.VT.ui.app.ctx;
  assert.strictEqual(ctx.permsState, 'ok');
  assert.strictEqual(ctx.access.enforcement, 'on');
  assert.deepStrictEqual(plain(ctx.access.objects), ['version.meta.edit', 'template.view']);
  assert.strictEqual(ctx.access.can('settings.manage'), false);
  const before = app.mem.writeCount;
  const r = await ctx.store.save('config/settings.json', { base: {}, dirty: { archiveAfterDays: { baseRev: null, newContent: 7, note: '' } }, actor: ctx.user });
  assert.strictEqual(r.status, 'forbidden');
  assert.deepStrictEqual(plain(r.denied), [{ path: 'archiveAfterDays', objects: ['settings.manage'], reason: 'forbidden' }]);
  assert.strictEqual(app.mem.writeCount, before, 'nothing was written');
  assert.strictEqual(app.mem.peek('config/settings.json').archiveAfterDays, 30);
});

test('a permission-holding user can save the same thing through the same store', async () => {
  const perms = SEED_PERMS({ roles: { editor: ['version.meta.edit', 'settings.manage'], boss: ['permissions.manage'] } });
  const app = await bootWith({ 'config/users.json': SEED_USERS(), 'config/permissions.json': perms });
  const ctx = app.VT.ui.app.ctx;
  const r = await ctx.store.save('config/settings.json', { base: {}, dirty: { archiveAfterDays: { baseRev: null, newContent: 7, note: '' } }, actor: ctx.user });
  assert.strictEqual(r.status, 'saved');
  assert.strictEqual(app.mem.peek('config/settings.json').archiveAfterDays, 7);
});

test('reloadAccess picks up a changed permissions file; a corrupt one locks access without stopping the app', async () => {
  const app = await bootWith({ 'config/users.json': SEED_USERS(), 'config/permissions.json': SEED_PERMS() });
  const ctx = app.VT.ui.app.ctx;
  const perms = SEED_PERMS();
  perms.enforcement = 'off';
  app.mem.put('config/permissions.json', JSON.stringify(perms));
  await ctx.reloadAccess();
  assert.strictEqual(ctx.access.enforcement, 'off');
  app.mem.put('config/permissions.json', '{broken');
  await ctx.reloadAccess();
  assert.strictEqual(ctx.permsState, 'corrupt');
  assert.strictEqual(ctx.perms, null);
  assert.strictEqual(ctx.access.enforcement, 'locked');
  assert.strictEqual(ctx.access.can('template.view'), false);
});

test('reloadConfig also refreshes access, and setUser rebuilds it for the new user', async () => {
  const app = await bootWith({ 'config/users.json': SEED_USERS(), 'config/permissions.json': SEED_PERMS() });
  const ctx = app.VT.ui.app.ctx;
  const users = SEED_USERS();
  users.users[ME] = el(Object.assign(E.contentOf(users.users[ME]), { positions: ['chief'] }), { id: ME, name: 'עורך' });
  app.mem.put('config/users.json', JSON.stringify(users));
  await ctx.reloadConfig();
  assert.deepStrictEqual(plain(ctx.access.objects), ['components.manage', 'permissions.manage', 'mcp.manage', 'scope.all'], 'components.manage and mcp.manage come with permissions.manage');
  ctx.setUser({ id: 'usr_admin001', name: 'מנהל', roles: ['chief'] });
  assert.strictEqual(ctx.access.user.id, 'usr_admin001');
  assert.strictEqual(ctx.access.can('permissions.manage'), true);
});
