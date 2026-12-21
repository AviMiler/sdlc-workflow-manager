// Tests for structure files at schemaVersion 3 (versions, archived versions, templates): ok at 3 and newer above it as the real API classifies them, v3 documents written through it; plus the version shape checks.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const S = require('../js/core/schema.js');
const { createDataFolder, bootstrapConfig } = require('./helpers/dataFolder.js');
const { otherClient } = require('./helpers/otherClient.js');
const { makeVersionDoc, DANA } = require('./helpers/fixtures.js');

const VPATH = 'versions/ver_test0001.json';
const old = (v) => Object.assign(makeVersionDoc(), { schemaVersion: v });

test('readJson: a v3 file is ok, a v4 file is newer, and a settings file at v2 stays ok', async () => {
  const fs = createDataFolder();
  fs.put(VPATH, JSON.stringify(old(3)));
  fs.put('versions/b.json', JSON.stringify(old(4)));
  fs.put('config/settings.json', JSON.stringify({ schemaVersion: 2, products: {}, positions: {} }));
  bootstrapConfig(fs);
  const store = await otherClient(fs, DANA);
  assert.strictEqual((await store.readJson(VPATH)).state, 'ok');
  assert.strictEqual((await store.readJson('versions/b.json')).state, 'newer');
  assert.strictEqual((await store.readJson('config/settings.json')).state, 'ok');
});

test('writeVerified and createDocument accept a v3 document', async () => {
  const fs = createDataFolder();
  bootstrapConfig(fs);
  const store = await otherClient(fs, DANA);
  assert.deepStrictEqual(await store.writeVerified('versions/new.json', makeVersionDoc()), { ok: true });
  assert.strictEqual((await store.createDocument('versions/new2.json', makeVersionDoc())).status, 'created');
});

test('validateShape of a version: managers must be an object when present', () => {
  const v = makeVersionDoc();
  assert.deepStrictEqual(S.validateShape('version', Object.assign({}, v, { managers: {} })), { ok: true, errors: [] });
  assert.ok(S.validateShape('version', Object.assign({}, v, { managers: [] })).errors.some((e) => /managers/.test(e)));
  assert.ok(S.validateShape('settings', { products: {}, roles: {}, owners: [] }).errors.some((e) => /owners/.test(e)));
  assert.strictEqual(S.validateShape('settings', { products: {}, roles: {}, owners: {} }).ok, true);
});
