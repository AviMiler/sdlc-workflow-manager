// Tests for js/ui/theme.js (light / dark / system choice in localStorage "vt.theme", applied as data-theme on <html>) and its switch in the user menu.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');

const themeAttr = (app) => app.doc.documentElement.attrs['data-theme'];
const throwingStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };

test('theme: the stored choice is applied to <html> at start-up', async () => {
  const app = await H.boot({ storage: { 'vt.theme': 'dark' } });
  assert.strictEqual(themeAttr(app), 'dark');
  assert.strictEqual(app.VT.ui.theme.get(), 'dark');
});

test('theme: nothing stored, or garbage stored, means "system"', async () => {
  assert.strictEqual(themeAttr(await H.boot()), 'system');
  const app = await H.boot({ storage: { 'vt.theme': '<script>' } });
  assert.strictEqual(themeAttr(app), 'system');
  assert.strictEqual(app.VT.ui.theme.get(), 'system');
});

test('theme: set() stores and applies a valid mode and refuses an unknown one', async () => {
  const app = await H.boot();
  assert.strictEqual(app.VT.ui.theme.set('light'), true);
  assert.strictEqual(app.store.get('vt.theme'), 'light');
  assert.strictEqual(themeAttr(app), 'light');
  assert.strictEqual(app.VT.ui.theme.set('pink'), false);
  assert.strictEqual(app.store.get('vt.theme'), 'light');
  assert.strictEqual(themeAttr(app), 'light');
});

test('theme: a blocked localStorage falls back to "system" on read and still applies the choice on set', async () => {
  const app = await H.boot();
  app.win.localStorage = throwingStorage;
  assert.strictEqual(app.VT.ui.theme.get(), 'system');
  assert.strictEqual(app.VT.ui.theme.set('dark'), true);
  assert.strictEqual(themeAttr(app), 'dark');
});

test('user menu: the theme switch shows the current mode and changing it applies and stores the new one', async () => {
  const app = await H.bootSignedIn();
  const top = app.$('topbar');
  const radios = () => findAll(top, (n) => n.attrs.role === 'radio');
  assert.deepStrictEqual(radios().map(textOf), ['בהיר', 'כהה', 'אוטומטי']);
  assert.strictEqual(radios()[2].attrs['aria-checked'], 'true');
  H.click(radios()[1]);
  assert.strictEqual(themeAttr(app), 'dark');
  assert.strictEqual(app.store.get('vt.theme'), 'dark');
});
