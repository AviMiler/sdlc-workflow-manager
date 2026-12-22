// Regression tests for the faults of the manual test run of 2026-12-22: dialog keyboard in a DOM without the stub's `tag`, structure deletions on the version page, the MCP screen by address, routes before a user is chosen, edits of deleted items, own-name edit, accessible names, late screens, the rail after adding a system, the header's unstaffed count.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const W = require('./helpers/permWorld.js');
const SF = require('../js/ui/saveFlow.js');
const S = require('../js/core/session.js');
const { DANA, T2, item, makeVersionDoc } = require('./helpers/fixtures.js');

const { boot, bootAs, bootSignedIn, flush, goHash, click, typeInto, inputs, tab, modalBtn, viewText } = H;
const VFILE = 'ver_fault.json';
const VPATH = 'versions/' + VFILE;

const key = (app, init) => {
  const ev = Object.assign({ key: '', code: '', ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, target: app.doc.activeElement, preventDefault() { ev.prevented = true; } }, init);
  (app.doc.listeners.keydown || []).slice().forEach((fn) => fn(ev));
  return ev;
};

/** Makes the stub behave like a browser where it matters here: elements have `tagName` and no `tag`, and above #modal-root sits a document whose `hidden` (a background browser tab) is not the element attribute. */
function realDom(app) {
  const create = app.doc.createElement;
  app.doc.createElement = (name) => { const n = create(name); delete n.tag; return n; };
  app.$('modal-root').parentNode = { nodeType: 9, hidden: true };
}
const tagged = (root, ...names) => findAll(root, (n) => n.nodeType === 1 && names.indexOf(n.tagName.toLowerCase()) !== -1);

test('H1: with real DOM nodes a dialog takes the focus, keeps Tab inside and Enter runs the primary action', async () => {
  const app = await boot();
  realDom(app);
  const p = app.VT.ui.modal.prompt('שם', 'שם הרשימה');
  const input = tagged(app.$('modal-root'), 'input')[0];
  assert.strictEqual(app.doc.activeElement, input, 'the field is focused on open');
  const all = tagged(app.$('modal-root'), 'input', 'button');
  all[all.length - 1].focus();
  assert.strictEqual(key(app, { key: 'Tab' }).prevented, true);
  assert.strictEqual(app.doc.activeElement, input, 'Tab wraps to the first control');
  key(app, { key: 'Tab', shiftKey: true });
  assert.strictEqual(app.doc.activeElement, all[all.length - 1], 'Shift+Tab wraps to the last');
  typeInto(input, 'רשימה');
  key(app, { key: 'Enter', target: input });
  assert.strictEqual(await p, 'רשימה');
});

test('H1: a dialog without fields focuses its primary button; a destructive one starts on "ביטול"', async () => {
  const app = await boot();
  realDom(app);
  for (const [opts, label] of [[{ okLabel: 'המשך' }, 'המשך'], [{ okLabel: 'מחיקה', danger: true }, 'ביטול']]) {
    const p = app.VT.ui.modal.confirm('אישור', 'להמשיך?', opts);
    assert.strictEqual(textOf(app.doc.activeElement), label);
    click(tagged(app.$('modal-root'), 'button').find((b) => textOf(b) === 'ביטול'));
    await p;
  }
});

/** A signed-in user on the version page of the fixture version (stored as `mutate` left it). */
async function onVersion(mutate, params) {
  const app = await bootSignedIn();
  const doc = makeVersionDoc();
  if (mutate) mutate(doc);
  app.mem.put(VPATH, JSON.stringify(doc));
  await app.VT.ui.app.ctx.nav('version', Object.assign({ file: VFILE }, params));
  await flush();
  return app;
}
const formArea = (app) => H.ofClass(app.$('view'), 'stage-list')[0];
const pipe = (app) => H.ofClass(app.$('view'), 'pipe')[0];

test('H5: deleting a field and then a stage in "מבנה" shows no error and the form and pipeline follow at once', async () => {
  const app = await onVersion(null, { tab: 'structure' });
  H.pickMenu(H.fieldCard(app, 'Branch'), 'פעולות נוספות', 'מחיקה');
  click(modalBtn(app, 'מחיקה'));
  await flush();
  assert.deepStrictEqual(app.errorToasts(), []);
  assert.strictEqual(textOf(formArea(app)).indexOf('Branch'), -1, 'the deleted field left the form');
  H.pickMenu(H.stageCard(app, 'שחרור'), 'פעולות שלב', 'מחיקה');
  click(modalBtn(app, 'מחיקה'));
  await flush();
  assert.deepStrictEqual(app.errorToasts(), []);
  assert.strictEqual(textOf(formArea(app)).indexOf('Go/No-Go'), -1);
  assert.strictEqual(H.ofClass(pipe(app), 'pipe-step').length, 1);
  assert.match(textOf(H.savebarOf(app)), /שינויים שלא נשמרו|שינוי אחד/);
});

test('M1: the MCP screen reached by its address is refused to a user without mcp.manage', async () => {
  const app = await bootAs('usr_sys00001', { world: W.world() });
  await goHash(app, '#/mcp');
  assert.match(viewText(app), /אין לך הרשאה לנהל את כלי ה־AI/);
  assert.strictEqual(findAll(app.$('view'), (n) => n.tag === 'tr').length, 0);
});

test('M2: before a user is chosen (first start and "החלף משתמש") a changed address opens nothing', async () => {
  const app = await boot();
  assert.match(viewText(app), /מי אתם/);
  await goHash(app, '#/settings');
  assert.match(viewText(app), /מי אתם/);
  assert.strictEqual(app.$('topbar').children.length, 0);

  const again = await bootSignedIn();
  again.VT.ui.app.ctx.switchUser();
  await flush();
  await goHash(again, '#/settings');
  assert.match(viewText(again), /מי אתם/);
  assert.strictEqual(again.$('topbar').children.length, 0);
});

test('M3: saving an edit of a field someone else deleted asks about it by name; cancel keeps it, agreeing saves the rest', async () => {
  const app = await onVersion();
  const store = app.VT.ui.app.ctx.store;
  const me = app.VT.ui.app.ctx.user;
  const session = S.createSession(app.mem.peek(VPATH), { actor: me, now: () => T2 });
  session.patch('item:itm_text0001.value', { data: { text: 'mine' } });
  session.patch('item:itm_task0001.value', { data: { done: true } });
  const disk = app.mem.peek(VPATH);
  disk.stages[0].items = disk.stages[0].items.filter((i) => i.id !== 'itm_text0001');
  app.mem.put(VPATH, JSON.stringify(disk));
  const asked = [];
  const notes = [];
  let answer = false;
  const dialogs = { confirmDropDeleted: async (labels, othersLeft) => { asked.push({ labels, othersLeft }); return answer; } };
  const run = () => SF.runSave({ store, path: VPATH, session, actor: me, dialogs, notify: (kind, message) => notes.push({ kind, message }) });
  assert.strictEqual((await run()).status, 'cancelled');
  assert.strictEqual(Object.keys(session.dirty).length, 2, 'nothing is given up without agreement');
  answer = true;
  assert.strictEqual((await run()).status, 'saved');
  assert.strictEqual(session.isDirty(), false);
  assert.deepStrictEqual(asked[0].othersLeft, true);
  assert.match(asked[0].labels.join(), /Branch/);
  assert.doesNotMatch(asked.concat(notes).map((x) => JSON.stringify(x)).join(), /itm_|item:/);
  const saved = app.mem.peek(VPATH);
  assert.strictEqual(saved.stages[0].items.length, 2, 'the deleted field did not come back');
  assert.strictEqual(saved.stages[0].items[0].value.data.done, true);
});

test('M3: on the version page the dialog offers to give the edit up, and the save is no longer stuck', async () => {
  const app = await onVersion();
  const row = findAll(app.$('view'), (n) => n.tag === 'div' && /(^| )field-row( |$)/.test(n.className)).find((n) => textOf(n).indexOf('Branch') !== -1);
  typeInto(inputs(row)[0], 'mine');
  const disk = app.mem.peek(VPATH);
  disk.stages[0].items = disk.stages[0].items.filter((i) => i.id !== 'itm_text0001');
  app.mem.put(VPATH, JSON.stringify(disk));
  click(byText(H.savebarOf(app), 'button', 'שמירה'));
  await flush();
  assert.doesNotMatch(textOf(app.$('modal-root')), /itm_|item:/);
  click(modalBtn(app, 'ויתור על השינויים'));
  await flush();
  assert.strictEqual(app.VT.ui.router.hasUnsaved(), false);
  assert.strictEqual(textOf(formArea(app)).indexOf('Branch'), -1);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('a technical save error is shown in Hebrew, the server\'s own message is kept, and one dropped change is worded in the singular', async () => {
  const failed = (error) => SF.messageFor({ status: 'failed', error });
  assert.match(failed('The server did not answer (save): fetch failed'), /השמירה נכשלה: השרת לא ענה\n/);
  assert.match(failed('Unexpected answer from the server (save): HTTP 500'), /תשובה לא צפויה מהשרת/);
  assert.match(SF.messageFor({ status: 'corrupt', error: 'JSON parse failed: Unexpected token' }), /תוכן הקובץ אינו JSON תקין/);
  assert.match(failed('Verification failed: another write replaced x'), /שמירה אחרת דרסה/);
  assert.match(failed('Write failed: disk full'), /כתיבת הקובץ נכשלה\n/);
  assert.match(failed('Something nobody listed'), /אירעה שגיאה טכנית/);
  const notes = [];
  const store = { save: async () => ({ status: 'saved', doc: {}, applied: [], dropped: ['meta.name'] }) };
  await SF.runSave({ store, path: VPATH, session: { dirty: {}, accept() {} }, actor: DANA, dialogs: {}, notify: (kind, message) => notes.push(message) });
  assert.match(notes[0], /^שינוי אחד שלך לא נשמר, כי/);
});

test('M4: under enforcement a user changes their own name (positions stay read-only); an empty name is refused', async () => {
  const app = await bootAs('usr_sys00001', { world: W.world() });
  const done = app.VT.ui.app.ctx.editRoles();
  await flush();
  const name = findAll(app.$('modal-root'), (n) => n.tag === 'input' && n.attrs.type === 'text')[0];
  typeInto(name, '  ');
  click(modalBtn(app, 'שמירה'));
  assert.match(textOf(app.$('modal-root')), /יש להזין שם מלא/);
  typeInto(name, 'שם חדש');
  click(modalBtn(app, 'שמירה'));
  await done;
  await flush();
  const rec = app.mem.peek('config/users.json').users.usr_sys00001;
  assert.strictEqual(rec.name, 'שם חדש');
  assert.deepStrictEqual(rec.positions, ['tester']);
  assert.match(textOf(app.$('topbar')), /שם חדש/);
  assert.deepStrictEqual(app.errorToasts(), []);
});

/** @returns {Object[]} fields under `root` that a screen reader would find no name for */
function unnamed(root) {
  const fors = findAll(root, (n) => n.tag === 'label' && n.attrs.for).map((n) => n.attrs.for);
  const inLabel = (n) => { for (let p = n.parent; p; p = p.parent) if (p.tag === 'label') return true; return false; };
  return findAll(root, (n) => ['input', 'select', 'textarea'].indexOf(n.tag) !== -1 && !n.attrs['aria-label'] && !n.attrs['aria-labelledby'] && !n.attrs.placeholder && !inLabel(n) && fors.indexOf(n.attrs.id) === -1);
}

test('F4.8: fields of the version form, its list rows, the details drawer and the registration card have accessible names', async () => {
  const fresh = await boot();
  assert.deepStrictEqual(unnamed(fresh.$('view')), [], 'registration');
  const app = await onVersion((doc) => {
    const list = item('itm_list0001', 'list_tasks', 'משימות', {});
    list.value.entries = { row_aaaaaaaa: { rev: 1, by: DANA, at: T2, note: '', history: [], hidden: false, order: 10, data: { seq: 1, step: 'א', performer: null, plannedTime: null, actualTime: null, done: false, rollback: '' } } };
    doc.stages[0].items.push(item('itm_num00001', 'number', 'כמות', {}), item('itm_date0001', 'date', 'מועד', {}), item('itm_long0001', 'longtext', 'תיאור', {}), list);
  });
  assert.ok(inputs(formArea(app)).length > 5);
  // (the builder's disabled previews in "מבנה" are not form fields)
  [formArea(app), H.ofClass(app.$('view'), 'vh-drawer-wrap')[0]].forEach((part) => assert.deepStrictEqual(unnamed(part).map((n) => n.tag + ' ' + n.attrs.type), []));
});

test('a screen still loading when the user moves on does not paint over the next one', async () => {
  const app = await bootSignedIn();
  app.mem.put(VPATH, JSON.stringify(makeVersionDoc()));
  const store = app.VT.ui.app.ctx.store;
  const read = store.readJson.bind(store);
  let release;
  const held = new Promise((r) => { release = r; });
  store.readJson = async (path) => { if (path === VPATH) await held; return read(path); };
  const slow = app.VT.ui.app.ctx.nav('version', { file: VFILE });
  await flush();
  await app.VT.ui.app.ctx.nav('archive');
  release();
  await slow;
  await flush();
  assert.match(viewText(app), /ארכיון/);
  assert.strictEqual(H.ofClass(app.$('view'), 'vh-title').length, 0);
});

test('the rail lists a new system as soon as the settings are saved', async () => {
  const app = await bootSignedIn();
  click(tab(app, 'הגדרות'));
  await flush();
  typeInto(inputs(app.$('view')).find((n) => n.attrs.placeholder === 'שם מערכת חדשה'), 'מערכת גבייה');
  click(byText(app.$('view'), 'button', '+ הוספה'));
  await flush();
  click(byText(app.$('view'), 'button', 'שמירה'));
  await flush();
  assert.match(textOf(app.$('topbar')), /מערכת גבייה/);
});

test('the version header says how many positions are unstaffed (SPEC 5.2ב)', async () => {
  const app = await onVersion();
  assert.match(textOf(H.ofClass(app.$('view'), 'vh')[0]), /3 תפקידים לא משובצים/);
  const one = await onVersion((doc) => { ['dev', 'qa'].forEach((p) => { doc.team[p + ':' + DANA.id] = { rev: 1, by: DANA, at: T2, note: '', history: [], hidden: false }; }); });
  assert.match(textOf(H.ofClass(one.$('view'), 'vh')[0]), /תפקיד אחד לא משובץ/);
});

test('server errors reach the screen in Hebrew; the page keeps its own exception texts; builder previews have names', async () => {
  const app = await bootSignedIn();
  const T = app.VT.ui.toast;
  const fromServer = (message) => Object.assign(new Error(message), { fromServer: true });
  assert.strictEqual(T.messageOf(fromServer('Permission denied: a.json (needs x)')), 'אין לך הרשאה לבצע את הפעולה');
  assert.strictEqual(T.messageOf(fromServer("'path' is required")), 'אירעה שגיאה טכנית');
  assert.strictEqual(T.messageOf(new Error('Write failed: x')), 'כתיבת הקובץ נכשלה');
  assert.strictEqual(T.messageOf(new Error('boom')), 'boom');
  assert.strictEqual(app.VT.format.fileError('missing'), 'הקובץ לא נמצא');
  const def = { type: 'text', label: 'שדה בדיקה', config: {} };
  const preview = app.VT.ui.builderPreview.fieldPreview(def, app.VT.ui.app.ctx);
  const fields = findAll(preview, (n) => n.tag === 'input');
  assert.ok(fields.length > 0);
  fields.forEach((n) => assert.strictEqual(n.attrs['aria-label'], 'שדה בדיקה'));
});
