// UI pass (SPEC 5.10 "שיפור UI כללי"): every main screen has at most ONE primary button in its page header / action row (the commit action lives in the save bar), tabs and card actions are never primary.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const W = require('./helpers/permWorld.js');

const LEAD = 'usr_lead0001'; // owner of system A, manager of A1
const BOSS = 'usr_boss0001'; // permissions.manage, settings, templates
const cls = (n, c) => (' ' + (n.className || '') + ' ').indexOf(' ' + c + ' ') !== -1;
const primaries = (root) => findAll(root, (n) => n.tag === 'button' && cls(n, 'btn-primary'));

const SCREENS = [
  ['dashboard', LEAD, () => '#/dashboard', 1],
  ['versionNew', LEAD, () => '#/versionNew', 1],
  ['version', LEAD, (w) => '#/version?file=' + encodeURIComponent(w.files.a1), 1],
  ['myTasks', LEAD, () => '#/myTasks', 1],
  ['templates', BOSS, () => '#/templates', 1],
  ['archive', BOSS, () => '#/archive', 1],
  ['settings', BOSS, () => '#/settings', 1],
  ['permissions', BOSS, () => '#/permissions', 1]
];

for (const [name, user, hash, max] of SCREENS) {
  test('screen header of "' + name + '" has at most ' + max + ' primary button', async () => {
    const w = W.world();
    const app = await H.bootAs(user, { world: w, hash: hash(w) });
    await H.flush();
    const headers = findAll(app.$('view'), (n) => cls(n, 'view-header'));
    assert.ok(headers.length >= 1, 'a view-header exists');
    headers.forEach((hd) => assert.ok(primaries(hd).length <= max, name + ' header primaries: ' + primaries(hd).length));
  });
}

test('the version form pivot tabs are never primary buttons, and the dashboard shows one primary in total (empty state included)', async () => {
  const w = W.world();
  const app = await H.bootAs(LEAD, { world: w, hash: '#/version?file=' + encodeURIComponent(w.files.a1) });
  await H.flush();
  const tabs = findAll(app.$('view'), (n) => n.tag === 'button' && cls(n, 'tab-btn'));
  assert.strictEqual(tabs.length, 3);
  assert.strictEqual(tabs.filter((t) => cls(t, 'btn-primary')).length, 0);
  assert.strictEqual(tabs.filter((t) => cls(t, 'is-active')).length, 1);
  const dash = await H.bootAs(LEAD, { world: { users: w.users, perms: w.perms, versions: {}, products: w.products, settingsV2: true, owners: w.owners }, hash: '#/dashboard' });
  await H.flush();
  assert.strictEqual(primaries(dash.$('view')).length, 1, 'empty dashboard: header action only');
});
