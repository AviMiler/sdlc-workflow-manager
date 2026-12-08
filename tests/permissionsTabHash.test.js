// Tests that the permissions screen's tab lives in the URL hash (SPEC: the current screen and its params): switching replaces the history entry, a load restores the tab, an invalid value falls back to the first tab; plus the users table scrolls sideways in a narrow window.
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('./helpers/harness.js');
const H = require('./helpers/uiHarness.js');
const W = require('./helpers/permWorld.js');

const { bootAs, flush, click, tab } = H;
const BOSS = 'usr_boss0001';
const isActive = (app, id) => String(W.permTab(app, id).className).split(' ').indexOf('is-active') !== -1;

test('switching tabs writes ?tab=<id> by replacing the history entry; the first tab leaves the hash clean', async () => {
  const app = await bootAs(BOSS, { world: W.world() });
  click(tab(app, 'הרשאות'));
  await flush();
  assert.strictEqual(app.win.location.hash, '#/permissions');
  const pushes = () => app.win.history.calls.filter((c) => c[0] === 'push').length;
  const before = pushes();
  click(W.permTab(app, 'users'));
  await flush();
  assert.strictEqual(app.win.location.hash, '#/permissions?tab=users');
  click(W.permTab(app, 'roles'));
  await flush();
  assert.strictEqual(app.win.location.hash, '#/permissions?tab=roles');
  click(W.permTab(app, 'overview'));
  await flush();
  assert.strictEqual(app.win.location.hash, '#/permissions');
  assert.strictEqual(pushes(), before, 'no history entry was added by a tab switch');
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('a load with ?tab=<id> (F5) opens that tab; an unknown value falls back to the first tab', async () => {
  const restored = await bootAs(BOSS, { world: W.world(), hash: '#/permissions?tab=positions' });
  assert.ok(isActive(restored, 'positions'), 'restored');
  assert.ok(!isActive(restored, 'overview'));
  const bad = await bootAs(BOSS, { world: W.world(), hash: '#/permissions?tab=nonsense' });
  assert.ok(isActive(bad, 'overview'), 'invalid value: the default tab');
  assert.deepStrictEqual(restored.errorToasts().concat(bad.errorToasts()), []);
});

test('the users table wrapper scrolls horizontally in a narrow window (css/permissions.css)', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'css', 'permissions.css'), 'utf8');
  assert.match(css, /@media \(max-width: \d+px\) \{ \.table-wrap\.perm-table-wrap \{ overflow-x: auto; \} \}/);
});
