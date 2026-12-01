// Tests for js/core/ids.js: prefixed random ids.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const ids = require('../js/core/ids.js');

test('newId makes prefix_ plus 8 base36 chars', () => {
  assert.match(ids.newId('stg'), /^stg_[a-z0-9]{8}$/);
  assert.match(ids.newId('opt'), /^opt_[a-z0-9]{8}$/);
});

test('newId uses the injected rng deterministically', () => {
  let n = 0;
  const rng = () => ((n++ * 0.137) % 1);
  const a = ids.newId('itm', rng);
  n = 0;
  assert.strictEqual(ids.newId('itm', rng), a);
});

test('newId never repeats across 5000 draws', () => {
  const seen = new Set();
  for (let i = 0; i < 5000; i++) seen.add(ids.newId('usr'));
  assert.strictEqual(seen.size, 5000);
});

test('newId rejects an unknown prefix', () => {
  assert.throws(() => ids.newId('zzz'));
});

test('isId checks shape and optional prefix', () => {
  assert.strictEqual(ids.isId('stg_abc12345'), true);
  assert.strictEqual(ids.isId('stg_abc12345', 'stg'), true);
  assert.strictEqual(ids.isId('stg_abc12345', 'itm'), false);
  assert.strictEqual(ids.isId('stg_ABC'), false);
  assert.strictEqual(ids.isId(null), false);
});

test('rand4 is 4 base36 chars', () => {
  assert.match(ids.rand4(), /^[a-z0-9]{4}$/);
});

test('row_ and col_ ids exist for dynamic list rows and table columns', () => {
  assert.match(ids.newId('row'), /^row_[a-z0-9]{8}$/);
  assert.match(ids.newId('col'), /^col_[a-z0-9]{8}$/);
  assert.strictEqual(ids.isId('row_abc12345', 'row'), true);
});

test('newId supports the scr prefix for linked screens', () => {
  assert.match(ids.newId('scr'), /^scr_[a-z0-9]{8}$/);
  assert.strictEqual(ids.isId('scr_abcd1234', 'scr'), true);
});
