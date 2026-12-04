// Tests for structure files at schemaVersion 3 (versions, archived versions, templates): ok at 3, newer above it, read-back verified on write; plus the version shape checks.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const S = require('../js/core/schema.js');
const { createStorage } = require('../js/core/storage.js');
const { createFakeFs } = require('./helpers/fakeFs.js');
const { makeVersionDoc, T0 } = require('./helpers/fixtures.js');

const VPATH = 'versions/ver_test0001.json';
const old = (v) => Object.assign(makeVersionDoc(), { schemaVersion: v });

test('readJson: a v3 file is ok, a v4 file is newer, and a settings file at v2 stays ok', async () => {
  const fs = createFakeFs();
  fs.put(VPATH, JSON.stringify(old(3)));
  fs.put('versions/b.json', JSON.stringify(old(4)));
  fs.put('config/settings.json', JSON.stringify({ schemaVersion: 2, products: {}, positions: {} }));
  const store = createStorage(fs);
  assert.strictEqual((await store.readJson(VPATH)).state, 'ok');
  assert.strictEqual((await store.readJson('versions/b.json')).state, 'newer');
  assert.strictEqual((await store.readJson('config/settings.json')).state, 'ok');
});

test('writeVerified and createDocument accept a v3 document (the read-back is compared with what was written)', async () => {
  const fs = createFakeFs();
  const store = createStorage(fs);
  assert.deepStrictEqual(await store.writeVerified('versions/new.json', makeVersionDoc()), { ok: true });
  assert.strictEqual((await store.createDocument('versions/new2.json', makeVersionDoc())).status, 'created');
});

test('writeVerified still detects content that differs on disk', async () => {
  const fs = createFakeFs();
  fs.hooks.afterWrite = async (p) => { fs.put(p, JSON.stringify(Object.assign(makeVersionDoc(), { id: 'ver_other' }))); };
  const w = await createStorage(fs).writeVerified('versions/new.json', makeVersionDoc());
  assert.strictEqual(w.ok, false);
});

test('validateShape of a version: managers must be an object when present', () => {
  const v = makeVersionDoc();
  assert.deepStrictEqual(S.validateShape('version', Object.assign({}, v, { managers: {} })), { ok: true, errors: [] });
  assert.ok(S.validateShape('version', Object.assign({}, v, { managers: [] })).errors.some((e) => /managers/.test(e)));
  assert.ok(S.validateShape('settings', { products: {}, roles: {}, owners: [] }).errors.some((e) => /owners/.test(e)));
  assert.strictEqual(S.validateShape('settings', { products: {}, roles: {}, owners: {} }).ok, true);
});
