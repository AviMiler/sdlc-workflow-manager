// Tests for js/ui/versionSaveBar.js: the floating bar of the version page and its inline variant (the footer of a side drawer). Both show the pending count and run the host's save / confirmed discard; only the floating one is the Ctrl+S target.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const { boot, flush, click, modalBtn, modalOpen } = H;

const cls = (n, c) => String(n.className).split(' ').indexOf(c) !== -1;
/** A session stand-in with N pending element edits (dirtyCount only reads session.dirty). */
const sessionWith = (n) => ({ dirty: Object.fromEntries(Array.from({ length: n }, (_, i) => ['meta.field' + i, { baseRev: 1, newContent: { value: 'x' } }])) });

async function build(inline, pending) {
  const app = await boot();
  const calls = { save: 0, discard: 0 };
  const session = sessionWith(pending);
  const bar = app.VT.ui.versionSaveBar.create({ session, inline, onSave: () => { calls.save += 1; }, onDiscard: () => { calls.discard += 1; } });
  return { app, bar, calls, session };
}

test('the floating bar is the Ctrl+S target; the inline bar is not (its save button carries no data-shortcut), so Ctrl+S always finds exactly one button', async () => {
  const floating = await build(false, 1);
  const inline = await build(true, 1);
  assert.strictEqual(floating.bar.saveBtn.attrs['data-shortcut'], 'save');
  assert.strictEqual(inline.bar.saveBtn.attrs['data-shortcut'], undefined);
  assert.strictEqual(findAll(inline.bar.el, (n) => n.attrs && n.attrs['data-shortcut'] !== undefined).length, 0, 'no button of the inline bar is a shortcut target');
  assert.ok(cls(inline.bar.el, 'savebar') && cls(inline.bar.el, 'savebar-inline') && cls(inline.bar.el, 'no-print'));
  assert.ok(cls(floating.bar.el, 'savebar') && !cls(floating.bar.el, 'savebar-inline'));
});

test('the count text and visibility follow the pending edits and the host\'s visibility flag; nothing pending hides the bar', async () => {
  const { bar, session } = await build(true, 0);
  bar.update(true);
  assert.strictEqual(bar.el.hidden, true, 'nothing pending');
  Object.assign(session.dirty, sessionWith(1).dirty);
  bar.update(true);
  assert.strictEqual(bar.el.hidden, false);
  assert.strictEqual(textOf(findAll(bar.el, (n) => cls(n, 'savebar-text'))[0]), 'שינוי אחד שלא נשמר');
  Object.assign(session.dirty, sessionWith(3).dirty);
  bar.update(true);
  assert.strictEqual(textOf(findAll(bar.el, (n) => cls(n, 'savebar-text'))[0]), '3 שינויים שלא נשמרו');
  assert.strictEqual(bar.saveBtn.disabled, false);
  bar.update(false);
  assert.strictEqual(bar.el.hidden, true, 'the host hides it (read-only)');
});

test('"שמור" runs the host save; "ביטול" asks first and runs the host discard only after the user confirms (declining discards nothing)', async () => {
  const { app, bar, calls } = await build(true, 2);
  bar.update(true);
  click(bar.saveBtn);
  assert.strictEqual(calls.save, 1);
  click(byText(bar.el, 'button', 'ביטול'));
  await flush();
  assert.ok(modalOpen(app), 'a confirmation opens first');
  assert.strictEqual(calls.discard, 0);
  click(modalBtn(app, 'חזרה'));
  await flush();
  assert.strictEqual(calls.discard, 0, 'declined');
  click(byText(bar.el, 'button', 'ביטול'));
  await flush();
  click(modalBtn(app, 'ביטול השינויים'));
  await flush();
  assert.strictEqual(calls.discard, 1);
});

test('countOf narrows what the bar counts and shows for (the notebook footer ignores edits that are not its own); discardText is the confirmation question', async () => {
  const app = await boot();
  const session = { dirty: Object.assign({ 'meta.name': { baseRev: 1, newContent: {} } }, { 'sidelist:lst_aaaaaaaa': { baseRev: null, newContent: {} } }) };
  const only = (s) => Object.keys(s.dirty).filter((p) => p.indexOf('sidelist:') === 0).length;
  const bar = app.VT.ui.versionSaveBar.create({ session, inline: true, countOf: only, discardText: 'שאלה מותאמת', onSave() {}, onDiscard() {} });
  bar.update(true);
  assert.strictEqual(textOf(findAll(bar.el, (n) => cls(n, 'savebar-text'))[0]), 'שינוי אחד שלא נשמר', 'two pending, one counted');
  delete session.dirty['sidelist:lst_aaaaaaaa'];
  bar.update(true);
  assert.strictEqual(bar.el.hidden, true, 'only a foreign edit is pending: hidden');
  session.dirty['sidelist:lst_aaaaaaaa'] = {};
  click(byText(bar.el, 'button', 'ביטול'));
  await flush();
  assert.match(textOf(app.$('modal-root')), /שאלה מותאמת/);
});

test('the save button is disabled and the bar hidden with nothing pending, and enabled again once an edit appears', async () => {
  const { bar, session } = await build(false, 0);
  bar.update(true);
  assert.strictEqual(bar.saveBtn.disabled, true);
  assert.strictEqual(bar.el.hidden, true);
  assert.strictEqual(textOf(findAll(bar.el, (n) => cls(n, 'savebar-text'))[0]), '0 שינויים שלא נשמרו');
  Object.assign(session.dirty, sessionWith(1).dirty);
  bar.update(true);
  assert.strictEqual(bar.saveBtn.disabled, false);
  assert.strictEqual(bar.el.hidden, false);
  delete session.dirty['meta.field0'];
  bar.update(true);
  assert.strictEqual(bar.saveBtn.disabled, true, 'after a discard / a successful save the bar empties again');
  assert.strictEqual(bar.el.hidden, true);
});

test('Ctrl+S routes to the floating bar\'s save button once (the host save runs once); hidden, empty, or an open dialog means no save', async () => {
  const { app, bar, calls, session } = await build(false, 2);
  app.$('view').appendChild(bar.el);
  const SC = app.VT.ui.shortcuts;
  const ev = { ctrlKey: true, key: 's', code: 'KeyS', preventDefault() {} };
  const toast = { show() {} };
  bar.update(false);
  assert.strictEqual(SC.onKeydown(ev, app.doc, toast), 'nothing', 'hidden by the host (read-only): no save target');
  assert.strictEqual(calls.save, 0);
  bar.update(true);
  assert.strictEqual(SC.onKeydown(ev, app.doc, toast), 'saved');
  assert.strictEqual(calls.save, 1);
  for (const k of Object.keys(session.dirty)) delete session.dirty[k];
  bar.update(true);
  assert.strictEqual(SC.onKeydown(ev, app.doc, toast), 'nothing', 'nothing pending: hidden and disabled');
  assert.strictEqual(calls.save, 1);
  Object.assign(session.dirty, sessionWith(1).dirty);
  bar.update(true);
  click(byText(bar.el, 'button', 'ביטול'));
  await flush();
  assert.strictEqual(SC.onKeydown(ev, app.doc, toast), 'modal', 'the discard confirmation is open: its own buttons decide');
  assert.strictEqual(calls.save, 1);
});

test('an inline bar is never found by Ctrl+S, even when shown with pending edits', async () => {
  const { app, bar, calls } = await build(true, 1);
  app.$('view').appendChild(bar.el);
  bar.update(true);
  assert.strictEqual(app.VT.ui.shortcuts.saveButton(app.doc), null);
  assert.strictEqual(app.VT.ui.shortcuts.onKeydown({ ctrlKey: true, key: 's', code: 'KeyS', preventDefault() {} }, app.doc, { show() {} }), 'nothing');
  assert.strictEqual(calls.save, 0);
});

test('"ביטול" does not run the host save, and "שמירה" does not open the confirmation or discard', async () => {
  const { app, bar, calls } = await build(false, 1);
  bar.update(true);
  click(bar.saveBtn);
  await flush();
  assert.strictEqual(modalOpen(app), false);
  assert.strictEqual(calls.discard, 0);
  click(byText(bar.el, 'button', 'ביטול'));
  await flush();
  click(modalBtn(app, 'ביטול השינויים'));
  await flush();
  assert.strictEqual(calls.save, 1, 'only the one explicit save');
  assert.strictEqual(calls.discard, 1);
});
