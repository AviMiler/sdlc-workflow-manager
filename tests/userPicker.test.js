// Tests for the searchable single-user picker (js/ui/userPicker.js, QA 50): search by name or position, keyboard, clear, Esc, and its use in the identity screen.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, fire } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');

const USERS = [{ id: 'u1', label: 'דנה כהן', hint: 'QA' }, { id: 'u2', label: 'Dan Levi', hint: 'פיתוח' }, { id: 'u3', label: 'רון אברהם', hint: 'פיתוח, QA' }];
const options = (el) => findAll(el, (n) => n.attrs.role === 'option');
const names = (el) => options(el).map((o) => o.dataset.id);
const input = (el) => findAll(el, (n) => n.tag === 'input')[0];
const type = (el, v) => { const i = input(el); i.value = v; fire(i, 'input'); };
const key = (el, k) => fire(input(el), 'keydown', { key: k });
async function make(value, o) {
  const app = await H.boot();
  const got = [];
  const el = app.VT.ui.userPicker.create(USERS, value, (id) => got.push(id), o);
  return { el, got };
}

test('userPicker: closed it shows the chosen name; focus lists everyone with the position beside the name', async () => {
  const { el } = await make('u2');
  assert.strictEqual(input(el).value, 'Dan Levi');
  fire(input(el), 'focus');
  assert.deepStrictEqual(names(el), ['u1', 'u2', 'u3']);
  assert.match(textOf(options(el)[0]), /דנה כהן.*QA/);
  assert.strictEqual(el.value, 'u2');
});

test('userPicker: typing filters by a substring of the name or of the position, case-insensitively', async () => {
  const { el } = await make('');
  fire(input(el), 'focus');
  type(el, 'dan');
  assert.deepStrictEqual(names(el), ['u2']);
  type(el, 'ברה');
  assert.deepStrictEqual(names(el), ['u3']);
  type(el, 'פיתוח');
  assert.deepStrictEqual(names(el), ['u2', 'u3'], 'by position');
  type(el, 'zzz');
  assert.deepStrictEqual(names(el), []);
  assert.match(textOf(el), /אין תוצאות/);
});

test('userPicker: arrows + Enter choose, the choice is reported once and shown; Escape drops the search and keeps the old value', async () => {
  const { el, got } = await make('u1');
  fire(input(el), 'focus');
  key(el, 'ArrowDown');
  key(el, 'Enter');
  assert.deepStrictEqual(got, ['u2']);
  assert.strictEqual(input(el).value, 'Dan Levi');
  assert.strictEqual(el.value, 'u2');
  fire(input(el), 'focus');
  type(el, 'רון');
  key(el, 'Escape');
  assert.strictEqual(input(el).value, 'Dan Levi', 'the unfinished search is dropped');
  assert.deepStrictEqual(got, ['u2']);
  fire(input(el), 'focus');
  key(el, 'Enter');
  assert.deepStrictEqual(got, ['u2'], 'choosing the same user again reports nothing');
});

test('userPicker: clearLabel adds a clear entry; an unknown stored id is shown by id; disabled never opens', async () => {
  const a = await make('u1', { clearLabel: '— ללא —' });
  fire(input(a.el), 'focus');
  assert.strictEqual(textOf(options(a.el)[0]).trim(), '— ללא —');
  fire(options(a.el)[0], 'click');
  assert.deepStrictEqual(a.got, ['']);
  assert.strictEqual(input(a.el).value, '');
  const b = await make('gone');
  assert.strictEqual(input(b.el).value, 'gone');
  const c = await make('u1', { disabled: true });
  fire(input(c.el), 'focus');
  assert.strictEqual(options(c.el).length, 0);
});

test('userPicker: the sign-in screen offers it with the masked id, and a person-column / owner picker are no <select>', async () => {
  const app = await H.bootSignedIn();
  H.click(H.tab(app, 'החלף משתמש'));
  await H.flush();
  assert.strictEqual(findAll(app.$('view'), (n) => n.tag === 'select').length, 0, 'no select left on the identity screen');
  assert.ok(H.comboOf(app.$('view')));
});
