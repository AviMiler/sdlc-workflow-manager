// Tests for js/core/elements.js: element metadata, change application, 10-entry history, equality.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const E = require('../js/core/elements.js');
const { DANA, YOSI, T0, T1 } = require('./helpers/fixtures.js');

test('newElement starts at rev 1 with by/at/note/history and the content', () => {
  const el = E.newElement({ value: 'x' }, DANA, T0, 'hi');
  assert.deepStrictEqual(el, { rev: 1, by: DANA, at: T0, note: 'hi', history: [], value: 'x' });
});

test('newElement defaults note to empty string', () => {
  assert.strictEqual(E.newElement({ value: 1 }, DANA, T0).note, '');
});

test('contentOf drops metadata keys and entries', () => {
  const el = Object.assign(E.newElement({ data: { done: true }, na: null }, DANA, T0), { entries: { a: {} } });
  assert.deepStrictEqual(E.contentOf(el), { data: { done: true }, na: null });
});

test('applyChange bumps rev, stamps by/at/note and pushes previous content to history', () => {
  const el = E.newElement({ value: 'a' }, DANA, T0, 'first');
  const next = E.applyChange(el, { value: 'b' }, YOSI, T1, 'why');
  assert.strictEqual(next.rev, 2);
  assert.deepStrictEqual(next.by, YOSI);
  assert.strictEqual(next.at, T1);
  assert.strictEqual(next.note, 'why');
  assert.strictEqual(next.value, 'b');
  assert.deepStrictEqual(next.history, [{ rev: 1, value: { value: 'a' }, by: DANA, at: T0, note: 'first' }]);
});

test('applyChange does not mutate the input element', () => {
  const el = E.newElement({ value: 'a' }, DANA, T0);
  const snapshot = JSON.stringify(el);
  E.applyChange(el, { value: 'b' }, YOSI, T1, '');
  assert.strictEqual(JSON.stringify(el), snapshot);
});

test('history keeps only the 10 most recent entries, newest first', () => {
  let el = E.newElement({ value: 0 }, DANA, T0);
  for (let i = 1; i <= 12; i++) el = E.applyChange(el, { value: i }, DANA, T1, '');
  assert.strictEqual(el.rev, 13);
  assert.strictEqual(el.history.length, 10);
  assert.strictEqual(el.history[0].rev, 12);
  assert.strictEqual(el.history[9].rev, 3);
});

test('applyChange preserves entries of a value element', () => {
  const el = E.newElement({ data: {}, na: null }, DANA, T0);
  el.entries = { qa: E.newElement({ data: { vote: 'go' } }, DANA, T0) };
  const next = E.applyChange(el, { data: { x: 1 }, na: null }, YOSI, T1, '');
  assert.strictEqual(next.entries.qa.data.vote, 'go');
  assert.deepStrictEqual(next.history[0].value, { data: {}, na: null });
});

test('contentEquals ignores key order and compares deeply', () => {
  assert.strictEqual(E.contentEquals({ a: 1, b: { c: [1, 2] } }, { b: { c: [1, 2] }, a: 1 }), true);
  assert.strictEqual(E.contentEquals({ a: 1 }, { a: 2 }), false);
  assert.strictEqual(E.contentEquals({ a: [1, 2] }, { a: [2, 1] }), false);
});

test('deepClone returns an independent copy', () => {
  const a = { x: { y: [1] } };
  const b = E.deepClone(a);
  b.x.y.push(2);
  assert.deepStrictEqual(a, { x: { y: [1] } });
});

test('isEmptyValueContent treats empty data and no NA as empty', () => {
  assert.strictEqual(E.isEmptyValueContent({ data: {}, na: null }), true);
  assert.strictEqual(E.isEmptyValueContent({ data: { done: false }, na: null }), false);
  assert.strictEqual(E.isEmptyValueContent({ data: {}, na: { reason: 'x' } }), false);
});

test('isEmptyValueContent counts a "no content" mark as content (a field marked noContent is not blank)', () => {
  assert.strictEqual(E.isEmptyValueContent({ data: {}, na: null, noContent: { reason: 'אין פריטים' } }), false);
  assert.strictEqual(E.isEmptyValueContent({ data: {}, na: null, noContent: null }), true);
});
