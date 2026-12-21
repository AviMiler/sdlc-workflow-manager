// Tests for js/model/config.js: classified loading of settings/users, read through the real API over a data folder as the server leaves it at start-up.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const C = require('../js/model/config.js');
const { createDataFolder, bootstrapConfig } = require('./helpers/dataFolder.js');
const { createServerStore } = require('./helpers/serverFetch.js');

/** A fresh data folder with the config files the server creates at start-up, and a store over the API. */
const setup = async () => { const fs = createDataFolder(); bootstrapConfig(fs); return { fs, store: await createServerStore(fs) }; };

test('loadConfig returns both documents when healthy', async () => {
  const { store } = await setup();
  const cfg = await C.loadConfig(store);
  assert.strictEqual(cfg.settings.state, 'ok');
  assert.strictEqual(cfg.users.state, 'ok');
  assert.deepStrictEqual(cfg.fatal, []);
  assert.strictEqual(cfg.readOnly, false);
});

test('loadConfig marks a corrupt config file fatal (never overwritten)', async () => {
  const { fs, store } = await setup();
  fs.put('config/settings.json', '{broken');
  const cfg = await C.loadConfig(store);
  assert.strictEqual(cfg.fatal.length, 1);
  assert.match(cfg.fatal[0], /settings\.json/);
});

test('loadConfig treats a newer-schema config file as read-only, not fatal', async () => {
  const { fs, store } = await setup();
  fs.put('config/users.json', JSON.stringify({ schemaVersion: 3, users: {} }));
  const cfg = await C.loadConfig(store);
  assert.deepStrictEqual(cfg.fatal, []);
  assert.strictEqual(cfg.readOnly, true);
  assert.strictEqual(cfg.users.state, 'newer');
});

test('loadConfig treats a config file with the wrong shape as fatal', async () => {
  const { fs, store } = await setup();
  fs.put('config/users.json', JSON.stringify({ schemaVersion: 1, users: [] }));
  const cfg = await C.loadConfig(store);
  assert.strictEqual(cfg.fatal.length, 1);
  assert.match(cfg.fatal[0], /users\.json/);
});
