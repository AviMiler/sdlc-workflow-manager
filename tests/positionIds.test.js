// Ids of new positions (SET.newPositionId): a slug for a plain Latin name, a generated id otherwise, unique against every position, valid as a position id.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const SET = require('../js/model/settings.js');
const TEAM = require('../js/core/team.js');

const doc = (list) => ({ positions: { list } });
const EMPTY = doc([]);

test('a plain Latin name gives its slug', () => {
  assert.strictEqual(SET.newPositionId(EMPTY, 'Team Lead'), 'team_lead');
  assert.strictEqual(SET.newPositionId(EMPTY, '  QA / Dev (L2) '), 'qa_dev_l2');
  assert.strictEqual(SET.newPositionId(EMPTY, 'DBA'), 'dba');
});

test('a taken slug gets the next free number, hidden positions and ids still held by users counted', () => {
  const s = doc([{ id: 'qa', name: 'QA' }, { id: 'qa_2', name: 'QA', hidden: true }]);
  assert.strictEqual(SET.newPositionId(s, 'QA'), 'qa_3');
  assert.strictEqual(SET.newPositionId(s, 'Dev', ['dev']), 'dev_2');
});

test('a Hebrew, mixed, digit-first, symbol-only or reserved name gives a generated id', () => {
  ['ראש צוות', 'בודק QA', '2nd line', '!!!', 'Constructor', 'prototype'].forEach((name) => {
    assert.match(SET.newPositionId(EMPTY, name), /^pos_[a-z0-9]{8}$/, name);
  });
});

test('a generated id that is taken is drawn again', () => {
  const draws = [0, 0, 0, 0, 0, 0, 0, 0];
  const id = SET.newPositionId(doc([{ id: 'pos_00000000', name: 'x' }]), 'צוות', [], () => (draws.length ? draws.shift() : 0.5));
  assert.strictEqual(id, 'pos_iiiiiiii');
});

test('every id is accepted by the position id rule and by addRole, and a long name is cut', () => {
  ['Team Lead', 'ראש צוות', 'a'.repeat(39) + ' b', 'x'.repeat(200)].forEach((name) => {
    const id = SET.newPositionId(EMPTY, name);
    assert.ok(TEAM.isPositionId(id), id);
    assert.ok(id.length <= 40 && !id.endsWith('_'), id);
    assert.strictEqual(SET.addRole(EMPTY, id, name).ok, true);
  });
});
