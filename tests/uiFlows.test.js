// UI flow tests (conflict and note dialogs, field editing in the process builder with list configs and dependencies, template card actions) over the fake-DOM harness.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const { bootSignedIn, flush, click, typeInto, setSelect, setChecked, inputs, selects, rowByLabel, checkboxOf, tab, modalOpen, modalBtn, viewText, tplPathByName, openTemplate } = H;
const S_MAIN = require('../js/core/session.js');
const { otherClient } = require('./helpers/otherClient.js');

const OTHER = { id: 'usr_other001', name: 'משה אחר' };

/** Another browser changes the template's details name on disk while the editor still shows the old state. */
async function otherRenames(app, p, name, note) {
  const theirs = S_MAIN.createSession(app.mem.peek(p), { actor: OTHER });
  theirs.patch('def', { name }, note);
  const r = await (await otherClient(app.mem, OTHER)).save(p, { base: theirs.base, dirty: theirs.dirty, actor: OTHER });
  assert.strictEqual(r.status, 'saved');
}
const radio = (app, value) => findAll(app.$('modal-root'), (n) => n.tag === 'input' && n.value === value)[0];

test('conflict dialog shows who/what/why; choosing mine with a note saves over theirs and keeps theirs in history', async () => {
  const app = await bootSignedIn();
  await openTemplate(app, 'שחרור רגיל');
  const p = tplPathByName(app, 'שחרור רגיל');
  typeInto(inputs(rowByLabel(app.$('view'), 'שם התבנית'))[0], 'שם מקומי');
  await otherRenames(app, p, 'שם של משה', 'שיניתי קודם');

  click(byText(app.$('view'), 'button', 'שמירה'));
  await flush();
  const text = textOf(app.$('modal-root'));
  ['התנגשות שמירה', 'הגדרות תבנית', 'משה אחר', 'שם של משה', 'שם מקומי', 'שיניתי קודם'].forEach((s) => assert.ok(text.indexOf(s) !== -1, s));

  click(modalBtn(app, 'המשך'));
  assert.match(textOf(app.$('modal-root')), /יש לבחור פעולה לכל התנגשות/);
  radio(app, 'mine').checked = true;
  typeInto(findAll(app.$('modal-root'), (n) => n.tag === 'textarea')[0], 'השם שלי מדויק יותר');
  click(modalBtn(app, 'המשך'));
  await flush();

  const disk = app.mem.peek(p);
  assert.strictEqual(disk.def.name, 'שם מקומי');
  assert.strictEqual(disk.def.note, 'השם שלי מדויק יותר');
  assert.strictEqual(disk.def.history[0].value.name, 'שם של משה');
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('note prompt: lists each path, refuses empty notes, returns one note per path, and null on cancel', async () => {
  const app = await bootSignedIn();
  const info = { session: { working: { meta: {}, stages: [] } } };
  const pending = app.VT.ui.conflictDialog.askNote(['meta.status', 'meta.notes'], info);
  assert.match(textOf(app.$('modal-root')), /פרט גירסה: סטטוס/);
  assert.match(textOf(app.$('modal-root')), /פרט גירסה: הערות/);
  click(modalBtn(app, 'שמירה'));
  assert.match(textOf(app.$('modal-root')), /יש למלא הערה לכל ערך/);
  const areas = findAll(app.$('modal-root'), (n) => n.tag === 'textarea');
  typeInto(areas[0], 'סיבה א');
  typeInto(areas[1], 'סיבה ב');
  click(modalBtn(app, 'שמירה'));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(await pending)), { 'meta.status': 'סיבה א', 'meta.notes': 'סיבה ב' });

  const cancelled = app.VT.ui.conflictDialog.askNote(['meta.status'], info);
  click(modalBtn(app, 'ביטול'));
  assert.strictEqual(await cancelled, null);
});

test('conflict dialog: cancelling keeps my edit in the form; choosing theirs keeps their value and clears my edit', async () => {
  const app = await bootSignedIn();
  await openTemplate(app, 'שחרור רגיל');
  const p = tplPathByName(app, 'שחרור רגיל');
  typeInto(inputs(rowByLabel(app.$('view'), 'שם התבנית'))[0], 'שם מקומי');
  await otherRenames(app, p, 'שם של משה');

  click(byText(app.$('view'), 'button', 'שמירה'));
  await flush();
  click(modalBtn(app, 'ביטול (לא לשמור עכשיו)'));
  await flush();
  assert.strictEqual(app.mem.peek(p).def.name, 'שם של משה');
  assert.strictEqual(app.VT.ui.router.hasUnsaved(), true);

  click(byText(app.$('view'), 'button', 'שמירה'));
  await flush();
  radio(app, 'theirs').checked = true;
  click(modalBtn(app, 'המשך'));
  await flush();
  assert.strictEqual(app.mem.peek(p).def.name, 'שם של משה');
  assert.strictEqual(app.VT.ui.router.hasUnsaved(), false);
  assert.strictEqual(inputs(rowByLabel(app.$('view'), 'שם התבנית'))[0].value, 'שם של משה');
});

test('conflict dialog: choosing edit reloads their value into the form without writing', async () => {
  const app = await bootSignedIn();
  await openTemplate(app, 'שחרור רגיל');
  const p = tplPathByName(app, 'שחרור רגיל');
  typeInto(inputs(rowByLabel(app.$('view'), 'שם התבנית'))[0], 'שם מקומי');
  await otherRenames(app, p, 'שם של משה');
  const writes = app.mem.writeCount;
  click(byText(app.$('view'), 'button', 'שמירה'));
  await flush();
  radio(app, 'edit').checked = true;
  click(modalBtn(app, 'המשך'));
  await flush();
  assert.strictEqual(app.mem.writeCount, writes);
  assert.strictEqual(inputs(rowByLabel(app.$('view'), 'שם התבנית'))[0].value, 'שם של משה');
  assert.strictEqual(app.VT.ui.router.hasUnsaved(), false);
});

test('field editing: change requirement of an existing field, add a select field with options, a done option and a dependency, reorder it, save', async () => {
  const app = await bootSignedIn();
  await openTemplate(app, 'חירום');
  const p = tplPathByName(app, 'חירום');
  const before = app.mem.peek(p);
  const firstStage = before.stages.slice().sort((a, b) => a.def.order - b.def.order)[0];
  const firstItem = firstStage.items.slice().sort((a, b) => a.def.order - b.def.order)[0];

  click(H.fieldCard(app, firstItem.def.label));
  click(H.btnNamed(rowByLabel(H.inspectorOf(app), 'דרישה'), 'רשות'));
  await flush();

  click(H.btnNamed(H.stageCard(app, firstStage.def.title), '+ הוספת שדה'));
  await flush();
  H.pickType(app, 'בחירה');
  await flush();
  const insp = H.inspectorOf(app);
  typeInto(inputs(rowByLabel(insp, 'שם השדה'))[0], 'סביבה');
  const optionsRow = () => rowByLabel(H.inspectorOf(app), 'אפשרויות');
  click(byText(optionsRow(), 'button', '+ הוספה'));
  click(byText(optionsRow(), 'button', '+ הוספה'));
  typeInto(inputs(optionsRow())[0], 'TEST');
  typeInto(inputs(optionsRow())[1], 'PROD');
  const doneRow = () => rowByLabel(H.inspectorOf(app), 'אפשרויות שנחשבות "הושלם" (ריק = כל בחירה)');
  assert.match(textOf(doneRow()), /PROD/);
  setChecked(checkboxOf(doneRow(), 'PROD'), true);
  setChecked(inputs(findAll(insp, (n) => n.tag === 'details')[0])[0], true);
  setChecked(H.switchNamed(insp, 'כל חברי הגירסה'), true); // a value field needs performers
  click(H.btnNamed(insp, 'הוספה'));
  await flush();
  assert.match(textOf(H.inspectorOf(app)), /סביבה/);

  H.pickMenu(H.fieldCard(app, 'סביבה'), 'פעולות נוספות', 'הזז למעלה');
  await flush();
  click(H.btnNamed(H.savebarOf(app), 'שמירה'));
  await flush();

  const st = app.mem.peek(p).stages.find((s) => s.id === firstStage.id);
  assert.strictEqual(st.items.find((i) => i.id === firstItem.id).def.requirement, 'optional');
  const added = st.items.find((i) => i.def.label === 'סביבה');
  assert.strictEqual(added.def.type, 'select');
  assert.deepStrictEqual(added.def.config.options.map((o) => o.label), ['TEST', 'PROD']);
  assert.deepStrictEqual(added.def.config.doneOptions, [added.def.config.options[1].id]);
  assert.strictEqual(added.def.dependsOn.length, 1);
  assert.strictEqual(added.def.dependsOn[0].mode, 'warn');
  const ordered = st.items.slice().sort((a, b) => a.def.order - b.def.order).map((i) => i.def.label);
  assert.strictEqual(ordered.indexOf('סביבה'), st.items.length - 2, 'moved up one place from the end');
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('hiding a field and restoring it from the "show hidden" view keeps the field in the file (nothing is deleted)', async () => {
  const app = await bootSignedIn();
  await openTemplate(app, 'חירום');
  const view = app.$('view');
  const p = tplPathByName(app, 'חירום');
  const stage = app.mem.peek(p).stages.slice().sort((a, b) => a.def.order - b.def.order)[0];
  const item = stage.items.slice().sort((a, b) => a.def.order - b.def.order)[0];
  const save = async () => { click(H.btnNamed(H.savebarOf(app), 'שמירה')); await flush(); };

  click(H.btnNamed(H.fieldCard(app, item.def.label), 'הסתרה'));
  await flush();
  assert.strictEqual(H.fieldCard(app, item.def.label), undefined);
  await save();
  const hidden = app.mem.peek(p).stages.find((s) => s.id === stage.id).items.find((i) => i.id === item.id);
  assert.strictEqual(hidden.def.hidden, true);

  setChecked(H.switchNamed(view, 'הצג מוסתרים'), true);
  await flush();
  click(H.btnNamed(H.fieldCard(app, item.def.label), 'שחזור'));
  await flush();
  await save();
  assert.strictEqual(app.mem.peek(p).stages.find((s) => s.id === stage.id).items.find((i) => i.id === item.id).def.hidden, false);
});

test('template list: new template opens its editor, clone adds a copy, rename and hide are saved, hidden templates leave the list until shown', async () => {
  const app = await bootSignedIn();
  click(tab(app, 'תבניות'));
  await flush();

  click(byText(app.$('view'), 'button', '+ תבנית חדשה'));
  await flush();
  typeInto(inputs(app.$('modal-root'))[0], 'תבנית ניסיון');
  click(modalBtn(app, 'אישור'));
  await flush();
  assert.match(viewText(app), /עריכת תבנית: תבנית ניסיון/);
  assert.ok(tplPathByName(app, 'תבנית ניסיון'));

  click(tab(app, 'תבניות'));
  await flush();
  const card = (name) => H.templateCard(app, name);
  assert.match(textOf(card('חירום')), /שלבים3/);
  assert.match(textOf(card('חירום')), /שדות10/);
  H.pickMenu(card('תבנית ניסיון'), 'פעולות נוספות', 'שכפול');
  await flush();
  assert.ok(tplPathByName(app, 'תבנית ניסיון (עותק)'));

  H.pickMenu(card('תבנית ניסיון (עותק)'), 'פעולות נוספות', 'שינוי שם');
  await flush();
  typeInto(inputs(app.$('modal-root'))[0], 'שם חדש');
  click(modalBtn(app, 'אישור'));
  await flush();
  assert.ok(tplPathByName(app, 'שם חדש'));

  H.pickMenu(card('שם חדש'), 'פעולות נוספות', 'הסתרה');
  await flush();
  assert.strictEqual(app.mem.peek(tplPathByName(app, 'שם חדש')).def.hidden, true);
  assert.strictEqual(viewText(app).indexOf('שם חדש'), -1);
  setChecked(H.switchNamed(app.$('view'), 'הצג מוסתרות'), true);
  await flush();
  assert.match(viewText(app), /שם חדש/);
  assert.match(textOf(card('שם חדש')), /מוסתרת/);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('a corrupt template file is reported in the list and left untouched, the other templates still load', async () => {
  const app = await bootSignedIn();
  app.mem.put('templates/broken.json', '{"schemaVersion":1,');
  click(tab(app, 'שחרורים'));
  click(tab(app, 'תבניות'));
  await flush();
  assert.match(viewText(app), /broken\.json/);
  assert.match(viewText(app), /שחרור רגיל/);
  assert.strictEqual(app.mem.files.get('templates/broken.json').text, '{"schemaVersion":1,');
});

test('a failing save shows an error toast and keeps the edit dirty', async () => {
  const app = await bootSignedIn();
  await openTemplate(app, 'שחרור רגיל');
  typeInto(inputs(rowByLabel(app.$('view'), 'שם התבנית'))[0], 'שם אחר');
  app.mem.hooks.failWrite = () => true;
  click(byText(app.$('view'), 'button', 'שמירה'));
  await flush();
  assert.strictEqual(app.errorToasts().length, 1);
  assert.match(app.errorToasts()[0], /simulated write failure/);
  assert.strictEqual(app.VT.ui.router.hasUnsaved(), true);
});

test('registerView contract: a later registration replaces the placeholder, gets (container, ctx, params), and its cleanup runs when leaving', async () => {
  const app = await bootSignedIn();
  const calls = [];
  app.VT.ui.registerView('dashboard', (container, ctx, params) => {
    calls.push({ keys: Object.keys(ctx).sort(), user: ctx.user.name, params, hasStore: typeof ctx.store.readJson, roles: ctx.settings.roles.list.length });
    app.VT.dom.mount(container, app.VT.dom.h('p', null, 'דשבורד אמיתי'));
    return () => calls.push('cleanup');
  });
  await app.VT.ui.app.ctx.nav('dashboard', { filter: 'x' });
  assert.match(viewText(app), /דשבורד אמיתי/);
  assert.strictEqual(viewText(app).indexOf('בבנייה'), -1);
  assert.strictEqual(calls[0].user, 'דנה כהן');
  assert.deepStrictEqual(calls[0].params, { filter: 'x' });
  assert.strictEqual(calls[0].hasStore, 'function');
  assert.strictEqual(calls[0].roles, 8);
  ['nav', 'save', 'trackSession', 'untrackSession', 'now', 'reloadConfig', 'setSettings', 'setUsersDoc', 'setUser', 'toast'].forEach((k) => assert.ok(calls[0].keys.indexOf(k) !== -1, 'ctx.' + k));
  click(tab(app, 'ארכיון'));
  await flush();
  assert.strictEqual(calls[1], 'cleanup');
});

test('a view that throws while rendering shows a visible error in the view and as a toast; the app stays usable', async () => {
  const app = await bootSignedIn();
  app.VT.ui.registerView('archive', () => { throw new Error('boom in view'); });
  click(tab(app, 'ארכיון'));
  await flush();
  assert.match(viewText(app), /boom in view/);
  assert.match(app.errorToasts().join(' '), /boom in view/);
  click(tab(app, 'הגדרות'));
  await flush();
  assert.match(viewText(app), /ארכוב גירסאות/);
});

test('switch user: the identity screen lists existing users with masked ids, picking one returns to the dashboard as that user', async () => {
  const app = await bootSignedIn();
  const before = app.store.get('vt.userId');
  click(byText(app.$('topbar'), 'button', 'החלף משתמש'));
  await flush();
  assert.strictEqual(app.store.has('vt.userId'), false);
  H.openCombo(app.$('view'));
  assert.match(viewText(app), /ת״ז \*{6}782/);
  assert.strictEqual(viewText(app).indexOf('123456782'), -1);
  click(byText(app.$('view'), 'button', 'המשך'));
  await flush();
  assert.strictEqual(app.store.get('vt.userId'), before);
  assert.match(textOf(app.$('topbar')), /דנה כהן/);
  assert.match(viewText(app), /שחרורים/);
});

test('switching user or folder with unsaved edits is refused with a visible warning', async () => {
  const app = await bootSignedIn();
  await openTemplate(app, 'שחרור רגיל');
  typeInto(inputs(rowByLabel(app.$('view'), 'שם התבנית'))[0], 'שם אחר');
  click(byText(app.$('topbar'), 'button', 'החלף משתמש'));
  await flush();
  assert.match(textOf(app.$('toast-root')), /שינויים שלא נשמרו/);
  assert.ok(app.store.has('vt.userId'));
  assert.match(viewText(app), /עריכת תבנית/);
});

test('conflict dialog: the heading has no nested parentheses and values show the form labels', async () => {
  const app = await bootSignedIn();
  const doc = { meta: {}, stages: [] };
  const at = new Date(Date.now() - 5000).toISOString();
  const pending = app.VT.ui.conflictDialog.resolveConflicts([
    { path: 'meta.status', mine: { value: 'released' }, theirs: { value: 'on_hold' }, by: { name: 'אבי' }, at },
    { path: 'meta.notes', mine: { value: 'א' }, theirs: { value: 'ב' }, at }
  ], { session: { working: doc } });
  const text = textOf(app.$('modal-root'));
  assert.match(text, /הערך הנוכחי, של אבי, הרגע \(\d\d\/\d\d\/\d{4} \d\d:\d\d\)/);
  assert.match(text, /הערך הנוכחי, של משתמש לא ידוע, הרגע/);
  assert.ok(!/\(של /.test(text));
  assert.match(text, /מושהה/);
  assert.match(text, /שוחרר/);
  click(modalBtn(app, 'ביטול (לא לשמור עכשיו)'));
  await pending;
});
