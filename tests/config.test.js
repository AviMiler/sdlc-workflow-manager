// Tests for js/model/config.js: first-run creation of folders and config files, and classified loading of settings/users.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const C = require('../js/model/config.js');
const { createStorage } = require('../js/core/storage.js');
const { createFakeFs } = require('./helpers/fakeFs.js');

const NOW = '2026-11-30T09:00:00.000Z';
const setup = () => { const fs = createFakeFs(); return { fs, store: createStorage(fs) }; };

test('ensureConfig creates settings.json (no roles, no products) and an empty users.json on first run', async () => {
  const { fs, store } = setup();
  const r = await C.ensureConfig(store, NOW);
  assert.deepStrictEqual(r, { settings: 'created', users: 'created', errors: [] });
  const s = fs.peek('config/settings.json');
  assert.strictEqual(s.schemaVersion, 1);
  assert.deepStrictEqual(s.products.list, []);
  assert.deepStrictEqual(s.roles.list, []);
  assert.deepStrictEqual(fs.peek('config/users.json'), { schemaVersion: 1, users: {} });
});

test('ensureConfig never touches existing files, including a corrupt settings.json', async () => {
  const { fs, store } = setup();
  fs.put('config/settings.json', '{"schemaVersion":1,');
  fs.put('config/users.json', JSON.stringify({ schemaVersion: 1, users: { usr_a: { name: 'x' } } }));
  const writes = fs.writeCount;
  const r = await C.ensureConfig(store, NOW);
  assert.deepStrictEqual(r, { settings: 'exists', users: 'exists', errors: [] });
  assert.strictEqual(fs.writeCount, writes);
  assert.strictEqual(fs.files.get('config/settings.json').text, '{"schemaVersion":1,');
});

test('ensureConfig reports a failed write as an error entry instead of throwing or hiding it', async () => {
  const { fs, store } = setup();
  fs.hooks.failWrite = (p) => p === 'config/users.json';
  const r = await C.ensureConfig(store, NOW);
  assert.strictEqual(r.settings, 'created');
  assert.strictEqual(r.users, 'failed');
  assert.strictEqual(r.errors.length, 1);
  assert.match(r.errors[0], /users\.json/);
});

test('ensureFolders creates config, templates, versions, archive and components when the fs can mkdir, and is a no-op otherwise', async () => {
  const made = [];
  await C.ensureFolders({ mkdir: async (p) => { made.push(p); } });
  assert.deepStrictEqual(made, ['config', 'templates', 'versions', 'archive', 'components']);
  await C.ensureFolders(createFakeFs());
});

test('loadConfig returns both documents when healthy', async () => {
  const { store } = setup();
  await C.ensureConfig(store, NOW);
  const cfg = await C.loadConfig(store);
  assert.strictEqual(cfg.settings.state, 'ok');
  assert.strictEqual(cfg.users.state, 'ok');
  assert.deepStrictEqual(cfg.fatal, []);
  assert.strictEqual(cfg.readOnly, false);
});

test('loadConfig marks a corrupt config file fatal (never overwritten)', async () => {
  const { fs, store } = setup();
  await C.ensureConfig(store, NOW);
  fs.put('config/settings.json', '{broken');
  const cfg = await C.loadConfig(store);
  assert.strictEqual(cfg.fatal.length, 1);
  assert.match(cfg.fatal[0], /settings\.json/);
});

test('loadConfig treats a newer-schema config file as read-only, not fatal', async () => {
  const { fs, store } = setup();
  await C.ensureConfig(store, NOW);
  fs.put('config/users.json', JSON.stringify({ schemaVersion: 3, users: {} }));
  const cfg = await C.loadConfig(store);
  assert.deepStrictEqual(cfg.fatal, []);
  assert.strictEqual(cfg.readOnly, true);
  assert.strictEqual(cfg.users.state, 'newer');
});

test('loadConfig treats a config file with the wrong shape as fatal', async () => {
  const { fs, store } = setup();
  await C.ensureConfig(store, NOW);
  fs.put('config/users.json', JSON.stringify({ schemaVersion: 1, users: [] }));
  const cfg = await C.loadConfig(store);
  assert.strictEqual(cfg.fatal.length, 1);
  assert.match(cfg.fatal[0], /users\.json/);
});
