// Positions: a new id is always random (SET.newPositionId), unique against every position and the ids users still hold; two positions cannot share a name (addRole / renameRole).
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const SET = require('../js/model/settings.js');
const TEAM = require('../js/core/team.js');

const doc = (list) => ({ positions: { list } });
const EMPTY = doc([]);
/** A random source that gives the listed draws first, then 0.5. */
const draws = (...first) => () => (first.length ? first.shift() : 0.5);
const zeros = () => draws(0, 0, 0, 0, 0, 0, 0, 0);

test('every new id is random "pos_" + 8, valid as a position id, so a re-created position does not get its old id', () => {
  const first = SET.newPositionId(EMPTY);
  assert.match(first, /^pos_[a-z0-9]{8}$/);
  assert.ok(TEAM.isPositionId(first), first);
  assert.notStrictEqual(SET.newPositionId(EMPTY), first);
});

test('an id that a position (hidden too) has, or that a user still holds, is drawn again', () => {
  assert.strictEqual(SET.newPositionId(doc([{ id: 'pos_00000000', name: 'x', hidden: true }]), [], zeros()), 'pos_iiiiiiii');
  assert.strictEqual(SET.newPositionId(EMPTY, ['pos_00000000'], zeros()), 'pos_iiiiiiii');
});

const S = doc([{ id: 'qa', name: 'QA' }, { id: 'ops', name: 'תפעול', hidden: true }]);

test('addRole refuses the name of another position: case and outer spaces ignored, hidden ones counted', () => {
  ['QA', ' qa ', 'תפעול'].forEach((name) => assert.deepStrictEqual(SET.addRole(S, 'pos_new00000', name), { ok: false, error: 'duplicate' }, name));
  assert.strictEqual(SET.addRole(S, 'pos_new00000', 'QA 2').ok, true);
});

test('renameRole refuses another position\'s name and allows its own name in a new case', () => {
  assert.deepStrictEqual(SET.renameRole(S, 'qa', ' תפעול '), { ok: false, error: 'duplicate' });
  assert.deepStrictEqual(SET.renameRole(S, 'ops', 'qa'), { ok: false, error: 'duplicate' });
  assert.strictEqual(SET.renameRole(S, 'qa', 'qa').content.list[0].name, 'qa');
  assert.deepStrictEqual(SET.renameRole(S, 'nope', 'QA'), { ok: false, error: 'unknown' });
});
