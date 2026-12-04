// Tests for js/core/schema.js: schemaVersion handling and file classification (ok / corrupt / newer).
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const S = require('../js/core/schema.js');
const { makeVersionDoc } = require('./helpers/fixtures.js');

test('CURRENT_SCHEMA_VERSION is 1', () => {
  assert.strictEqual(S.CURRENT_SCHEMA_VERSION, 1);
});

test('classify returns ok with the parsed doc for valid JSON inside the understood range (a version file is at 3)', () => {
  const r = S.classify(JSON.stringify(makeVersionDoc()), 3, 3);
  assert.strictEqual(r.state, 'ok');
  assert.strictEqual(r.doc.id, 'ver_test0001');
  assert.strictEqual(S.classify(JSON.stringify(makeVersionDoc())).state, 'newer', 'above the default maximum');
});

test('classify flags unparsable text as corrupt with an error message', () => {
  const r = S.classify('{"schemaVersion":1,');
  assert.strictEqual(r.state, 'corrupt');
  assert.ok(r.error);
});

test('classify flags empty text, arrays, primitives and missing schemaVersion as corrupt', () => {
  assert.strictEqual(S.classify('').state, 'corrupt');
  assert.strictEqual(S.classify('[]').state, 'corrupt');
  assert.strictEqual(S.classify('42').state, 'corrupt');
  assert.strictEqual(S.classify('{"id":"x"}').state, 'corrupt');
  assert.strictEqual(S.classify('{"schemaVersion":"1"}').state, 'corrupt');
});

test('classify marks a newer schemaVersion as newer (read-only) but still returns the doc', () => {
  const r = S.classify(JSON.stringify({ schemaVersion: 2, id: 'ver_x' }));
  assert.strictEqual(r.state, 'newer');
  assert.strictEqual(r.doc.id, 'ver_x');
});

test('validateVersionShape accepts a good version and lists problems for a bad one', () => {
  assert.deepStrictEqual(S.validateShape('version', makeVersionDoc()), { ok: true, errors: [] });
  const bad = makeVersionDoc();
  delete bad.meta;
  bad.stages = 'x';
  const r = S.validateShape('version', bad);
  assert.strictEqual(r.ok, false);
  assert.ok(r.errors.length >= 2);
});

test('validateShape knows template, settings and users kinds', () => {
  assert.strictEqual(S.validateShape('template', { schemaVersion: 1, id: 'tpl_a', rev: 1, def: {}, rules: {}, stages: [] }).ok, true);
  assert.strictEqual(S.validateShape('template', { schemaVersion: 1 }).ok, false);
  assert.strictEqual(S.validateShape('settings', { schemaVersion: 1, products: {}, roles: {} }).ok, true);
  assert.strictEqual(S.validateShape('users', { schemaVersion: 1, users: {} }).ok, true);
  assert.strictEqual(S.validateShape('users', { schemaVersion: 1 }).ok, false);
  assert.throws(() => S.validateShape('bogus', {}));
});

test('validateShape rejects a non-object linkedScreens but accepts it absent or as an object', () => {
  const doc = makeVersionDoc();
  assert.strictEqual(S.validateShape('version', doc).ok, true);
  doc.linkedScreens = {};
  assert.strictEqual(S.validateShape('version', doc).ok, true);
  doc.linkedScreens = [];
  const r = S.validateShape('version', doc);
  assert.strictEqual(r.ok, false);
  assert.deepStrictEqual(r.errors, ['linkedScreens must be an object']);
  doc.linkedScreens = 'x';
  assert.strictEqual(S.validateShape('version', doc).ok, false);
});
