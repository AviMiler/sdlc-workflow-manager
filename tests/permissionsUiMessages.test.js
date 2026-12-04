// Tests for the UI-side handling of a refused save: saveFlow's forbidden outcome and message, and format.pathLabel for the permission path kinds.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const SF = require('../js/ui/saveFlow.js');
const F = require('../js/ui/format.js');
const { createSession } = require('../js/core/session.js');
const { makeVersionDoc, DANA, T1 } = require('./helpers/fixtures.js');

const forbidden = (extra) => Object.assign({ status: 'forbidden', reason: 'forbidden', error: 'Permission denied', denied: [{ path: 'meta.name', objects: ['version.meta.edit'], reason: 'forbidden' }] }, extra || {});

test('messageFor names the missing permission by its Hebrew catalog label and says the edits stay in the form', () => {
  const msg = SF.messageFor(forbidden());
  assert.ok(msg.indexOf('עריכת פרטי גירסה') !== -1, 'the label of version.meta.edit');
  assert.ok(msg.indexOf('השינויים נשארו בטופס') !== -1);
  assert.ok(msg.indexOf('שחרור גירסה') === -1, 'only the objects that were needed');
});

test('messageFor lists each alternative once when several paths need the same objects', () => {
  const msg = SF.messageFor(forbidden({ denied: [
    { path: 'member:usr_a', objects: ['members.manage', 'permissions.manage'], reason: 'forbidden' },
    { path: 'member:usr_b', objects: ['members.manage', 'permissions.manage'], reason: 'forbidden' }
  ] }));
  assert.strictEqual(msg.split('ניהול חברות').length - 1, 1);
  assert.ok(msg.indexOf('ניהול הרשאות') !== -1);
});

test('messageFor distinguishes a position refusal, a blocked gate, a lockout, a locked permissions file and an unknown path', () => {
  const position = SF.messageFor(forbidden({ denied: [{ path: 'item:itm_x.value', objects: ['@perform'], reason: 'not-listed' }] }));
  assert.ok(position.indexOf('אינך משובץ לתפקיד שמבצע את השדה') !== -1);
  const holder = SF.messageFor(forbidden({ denied: [{ path: 'team:qa:usr_x', objects: ['@holders'], reason: 'forbidden' }] }));
  assert.ok(holder.indexOf('אינו מחזיק בתפקיד או שאינו פעיל') !== -1);
  const unused = SF.messageFor(forbidden({ denied: [{ path: 'team:qa:usr_x', objects: [], reason: 'not-version-position' }] }));
  assert.ok(unused.indexOf('אינו בשימוש בגירסה') !== -1);
  const tierName = SF.messageFor(forbidden({ denied: [{ path: 'team:qa:usr_x', objects: ['@manager'], reason: 'forbidden' }] }));
  assert.ok(tierName.indexOf('מנהל הגירסה') !== -1);
  const gate = SF.messageFor(forbidden({ denied: [{ path: 'meta.status', objects: [], reason: 'gate-blocked' }] }));
  assert.ok(gate.indexOf('שער') !== -1);
  const last = SF.messageFor({ status: 'forbidden', reason: 'lockout', error: 'x', denied: [{ path: 'config/permissions.json', objects: ['permissions.manage'], reason: 'last-holder' }] });
  assert.ok(last.indexOf('האחרון') !== -1);
  const noHolder = SF.messageFor({ status: 'forbidden', reason: 'lockout', error: 'x', denied: [{ path: 'config/permissions.json', objects: ['permissions.manage'], reason: 'enforcement-without-holder' }] });
  assert.ok(noHolder.indexOf('להפעיל') !== -1);
  assert.notStrictEqual(last, noHolder);
  const locked = SF.messageFor({ status: 'forbidden', reason: 'locked', error: 'x', denied: [] });
  assert.ok(locked.indexOf('קובץ ההרשאות') !== -1);
  const unknown = SF.messageFor({ status: 'forbidden', reason: 'unknown-path', error: 'x', denied: [{ path: 'products', objects: [], reason: 'unknown-path' }] });
  assert.ok(unknown.indexOf('אינה מותרת') !== -1);
});

test('runSave on a forbidden result reports it, keeps every edit in the session and returns the verdict details', async () => {
  const session = createSession(makeVersionDoc(), { actor: DANA, now: () => T1 });
  session.set('meta.name', { value: 'שם חדש' });
  const notes = [];
  const store = { save: async () => forbidden() };
  const out = await SF.runSave({ store, path: 'versions/x.json', session, actor: DANA, notify: (k, m) => notes.push([k, m]), dialogs: {} });
  assert.strictEqual(out.status, 'forbidden');
  assert.strictEqual(out.reason, 'forbidden');
  assert.deepStrictEqual(out.denied, forbidden().denied);
  assert.ok(out.message.indexOf('עריכת פרטי גירסה') !== -1);
  assert.strictEqual(notes.length, 1);
  assert.strictEqual(notes[0][0], 'error');
  assert.deepStrictEqual(session.dirtyPaths(), ['meta.name']);
});

test('pathLabel reads the permission path kinds and tells the permissions roles list from the settings one', () => {
  assert.ok(F.pathLabel({}, 'membership:prd_a1b2c3d4:usr_dana0001').indexOf('usr_dana0001') !== -1);
  assert.ok(F.pathLabel({}, 'positionRole:qa').indexOf('qa') !== -1);
  assert.notStrictEqual(F.pathLabel({}, 'enforcement'), undefined);
  assert.notStrictEqual(F.pathLabel({}, 'positions'), undefined);
  assert.strictEqual(F.pathLabel({ enforcement: 'off' }, 'roles'), 'רולים');
  assert.strictEqual(F.pathLabel({ products: {} }, 'roles'), 'תפקידים');
});

test('messageFor names the cause when it is not the user: unreadable settings, a missing template', () => {
  const settings = SF.messageFor(forbidden({ denied: [{ path: 'member:usr_a', objects: ['@manager'], reason: 'forbidden', cause: 'settings-unreadable' }] }));
  assert.ok(settings.indexOf('לא ניתן לקרוא את קובץ ההגדרות') !== -1);
  const tpl = SF.messageFor(forbidden({ denied: [{ path: 'versions/x.json', objects: [], reason: 'forbidden-document', cause: 'template-missing' }] }));
  assert.ok(tpl.indexOf('התבנית לא נמצאה') !== -1);
  const generic = SF.messageFor(forbidden({ denied: [{ path: 'member:usr_a', objects: ['@manager'], reason: 'forbidden' }] }));
  assert.ok(generic.indexOf('לא ניתן לקרוא את קובץ ההגדרות') === -1);
});
