// Tests for modal keyboard behaviour (QA 34, 54): Enter submits from a single-line field, auto-focus, Tab focus trap, focus returns to the opener, aria-labelledby; plus Ctrl+S after the button wording change (QA 55).
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');

const key = (app, init) => {
  const ev = Object.assign({ key: '', code: '', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, target: app.doc.activeElement, preventDefault() { ev.prevented = true; } }, init);
  (app.doc.listeners.keydown || []).slice().forEach((fn) => fn(ev));
  return ev;
};
const dialogOf = (app) => findAll(app.$('modal-root'), (n) => n.attrs && n.attrs.role === 'dialog')[0];

test('modal: Enter in a single-line field presses the primary button; the first field is focused on open', async () => {
  const app = await H.boot();
  const p = app.VT.ui.modal.prompt('שם', 'שם הרשימה', { initial: '' });
  const input = findAll(app.$('modal-root'), (n) => n.tag === 'input')[0];
  assert.strictEqual(app.doc.activeElement, input, 'first field focused');
  H.typeInto(input, 'דוגמה');
  key(app, { key: 'Enter', target: input });
  assert.strictEqual(await p, 'דוגמה');
  assert.strictEqual(H.modalOpen(app), false);
});

test('modal: Enter in a textarea or on a button does not submit; Enter with an invalid value keeps the dialog open with its error', async () => {
  const app = await H.boot();
  const p = app.VT.ui.modal.prompt('הערה', 'טקסט', { multiline: true });
  const area = findAll(app.$('modal-root'), (n) => n.tag === 'textarea')[0];
  H.typeInto(area, 'x');
  key(app, { key: 'Enter', target: area });
  assert.strictEqual(H.modalOpen(app), true);
  H.click(H.modalBtn(app, 'ביטול'));
  assert.strictEqual(await p, null);
  const q = app.VT.ui.modal.prompt('שם', 'שם');
  const input = findAll(app.$('modal-root'), (n) => n.tag === 'input')[0];
  key(app, { key: 'Enter', target: input });
  assert.strictEqual(H.modalOpen(app), true);
  assert.match(textOf(app.$('modal-root')), /יש למלא ערך/);
  H.click(H.modalBtn(app, 'ביטול'));
  await q;
});

test('modal: Tab / Shift+Tab stay inside the dialog, and closing returns focus to the opener', async () => {
  const app = await H.boot();
  const opener = app.doc.createElement('button');
  opener.focus();
  const p = app.VT.ui.modal.prompt('שם', 'שם');
  const focusables = findAll(dialogOf(app), (n) => ['input', 'button'].indexOf(n.tag) !== -1);
  const last = focusables[focusables.length - 1];
  last.focus();
  assert.strictEqual(key(app, { key: 'Tab' }).prevented, true);
  assert.strictEqual(app.doc.activeElement, focusables[0], 'Tab on the last control wraps to the first');
  assert.strictEqual(key(app, { key: 'Tab', shiftKey: true }).prevented, true);
  assert.strictEqual(app.doc.activeElement, last, 'Shift+Tab on the first control wraps to the last');
  app.doc.focused = opener; // focus escaped (e.g. clicked outside): Tab pulls it back in
  key(app, { key: 'Tab' });
  assert.strictEqual(app.doc.activeElement, focusables[0]);
  key(app, { key: 'Tab', target: focusables[0] }); // a middle step is left to the browser
  H.click(H.modalBtn(app, 'ביטול'));
  assert.strictEqual(await p, null);
  assert.strictEqual(app.doc.activeElement, opener);
});

test('modal: the dialog is labelled by its title', async () => {
  const app = await H.boot();
  const p = app.VT.ui.modal.confirm('כותרת בדיקה', 'הודעה');
  const d = dialogOf(app);
  const title = findAll(d, (n) => n.attrs && n.attrs.id === d.attrs['aria-labelledby'])[0];
  assert.ok(title, 'aria-labelledby points at an element in the dialog');
  assert.strictEqual(textOf(title), 'כותרת בדיקה');
  H.click(H.modalBtn(app, 'ביטול'));
  await p;
});

test('enterSubmits: Enter in a line input runs the action, a textarea does not', async () => {
  const app = await H.boot();
  const form = app.doc.createElement('div');
  const input = app.doc.createElement('input');
  const area = app.doc.createElement('textarea');
  form.appendChild(input); form.appendChild(area);
  let n = 0;
  app.VT.ui.modal.enterSubmits(form, () => { n++; });
  const fire = (target, k) => (form.listeners.keydown || []).forEach((fn) => fn({ key: k, target, preventDefault() {} }));
  fire(area, 'Enter'); fire(input, 'a'); assert.strictEqual(n, 0);
  fire(input, 'Enter'); assert.strictEqual(n, 1);
});

test('Ctrl+S still finds the save button after the wording change ("שמירה")', async () => {
  const app = await H.boot();
  const bar = app.VT.ui.versionSaveBar.create({ session: { dirty: {}, base: {}, working: {} }, onSave() {}, onDiscard() {} });
  const save = findAll(bar.el || bar, (n) => n.tag === 'button' && textOf(n).trim() === 'שמירה')[0];
  assert.ok(save, 'the save button reads שמירה');
  assert.strictEqual(save.attrs['data-shortcut'], 'save');
});
