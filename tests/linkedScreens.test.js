// Tests for js/model/linkedScreens.js: the per-version "מסכים מקושרים" list (ordering, hidden, new screens, validation, print list).
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const LS = require('../js/model/linkedScreens.js');
const E = require('../js/core/elements.js');
const { DANA, T0, T1 } = require('./helpers/fixtures.js');

const el = (name, order, hidden, at) => E.newElement({ hidden: !!hidden, order, name, url: 'https://a.b/' + name }, DANA, at || T0);
const docWith = (map) => ({ linkedScreens: map });

test('PATH builds the dirty path of a screen', () => {
  assert.strictEqual(LS.PATH('scr_aaaaaaaa'), 'screen:scr_aaaaaaaa');
});

test('list sorts by order, then creation time, then id; hidden screens only on request', () => {
  const doc = docWith({
    scr_cccccccc: el('c', 20, false, T0), scr_bbbbbbbb: el('b', 20, false, T0), scr_aaaaaaaa: el('a', 10, false, T0),
    scr_dddddddd: el('d', 20, false, T1), scr_hhhhhhhh: el('h', 5, true, T0)
  });
  assert.deepStrictEqual(LS.list(doc).map((s) => s.id), ['scr_aaaaaaaa', 'scr_bbbbbbbb', 'scr_cccccccc', 'scr_dddddddd']);
  assert.deepStrictEqual(LS.list(doc, { includeHidden: true }).map((s) => s.id), ['scr_hhhhhhhh', 'scr_aaaaaaaa', 'scr_bbbbbbbb', 'scr_cccccccc', 'scr_dddddddd']);
  const first = LS.list(doc)[0];
  assert.deepStrictEqual([first.name, first.url, first.hidden, first.order], ['a', 'https://a.b/a', false, 10]);
});

test('list and counts survive a document with no linkedScreens container', () => {
  assert.deepStrictEqual(LS.list({}), []);
  assert.strictEqual(LS.visibleCount({}), 0);
  assert.strictEqual(LS.nextOrder({}), 10);
});

test('visibleCount ignores hidden screens, nextOrder counts them', () => {
  const doc = docWith({ scr_aaaaaaaa: el('a', 10), scr_bbbbbbbb: el('b', 40, true) });
  assert.strictEqual(LS.visibleCount(doc), 1);
  assert.strictEqual(LS.nextOrder(doc), 50);
});

test('newScreen gives a scr_ id, trimmed name and url, and the next order', () => {
  const doc = docWith({ scr_aaaaaaaa: el('a', 10) });
  const s = LS.newScreen(doc, { name: '  קופה  ', url: ' https://a.b/x ' });
  assert.match(s.id, /^scr_[a-z0-9]{8}$/);
  assert.deepStrictEqual(s.content, { hidden: false, order: 20, name: 'קופה', url: 'https://a.b/x' });
});

test('contentOf keeps only hidden, order, name and url', () => {
  assert.deepStrictEqual(LS.contentOf(el('a', 10)), { hidden: false, order: 10, name: 'a', url: 'https://a.b/a' });
});

test('validate asks for a name and a web url', () => {
  assert.deepStrictEqual(LS.validate({ name: 'x', url: 'https://a.b' }), []);
  assert.deepStrictEqual(LS.validate({ name: '  ', url: 'https://a.b' }), ['יש להזין שם למסך']);
  assert.deepStrictEqual(LS.validate({ name: 'x', url: '' }), ['כתובת חייבת להתחיל ב-http:// או https://']);
  assert.strictEqual(LS.validate({ name: 'x', url: 'javascript:alert(1)' }).length, 1);
  assert.strictEqual(LS.validate({ name: 'x', url: 'file:///C:/x' }).length, 1);
  assert.strictEqual(LS.validate({ name: '', url: 'ftp://x' }).length, 2);
});

test('printList is the visible screens as name and url, in order', () => {
  const doc = docWith({ scr_aaaaaaaa: el('a', 20), scr_bbbbbbbb: el('b', 10), scr_cccccccc: el('c', 5, true) });
  assert.deepStrictEqual(LS.printList(doc), [{ name: 'b', url: 'https://a.b/b' }, { name: 'a', url: 'https://a.b/a' }]);
});

test('hand-edited entries (null, non-objects, arrays) and keys that are not screen ids are skipped, never thrown on', () => {
  const doc = docWith({
    scr_aaaaaaaa: el('good', 10), scr_nullnull: null, scr_strstrst: 'text', scr_numnumnu: 5, scr_arrarray: [1], bad_key: el('x', 20), scr_short: el('y', 30), __proto__x: el('z', 40)
  });
  assert.deepStrictEqual(LS.list(doc).map((s) => s.id), ['scr_aaaaaaaa']);
  assert.deepStrictEqual(LS.list(doc, { includeHidden: true }).map((s) => s.id), ['scr_aaaaaaaa']);
  assert.strictEqual(LS.visibleCount(doc), 1);
  assert.strictEqual(LS.nextOrder(doc), 20);
  assert.deepStrictEqual(LS.printList(doc), [{ name: 'good', url: 'https://a.b/good' }]);
});

test('skippedCount counts the damaged entries so the panel can warn about them', () => {
  assert.strictEqual(LS.skippedCount(docWith({ scr_aaaaaaaa: el('good', 10) })), 0);
  assert.strictEqual(LS.skippedCount(docWith({ scr_aaaaaaaa: el('good', 10), scr_nullnull: null, bad_key: el('x', 20), scr_arrarray: [] })), 3);
  assert.strictEqual(LS.skippedCount({}), 0);
  assert.strictEqual(LS.skippedCount({ linkedScreens: 'junk' }), 0);
});
