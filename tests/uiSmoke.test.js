// UI smoke tests: loads the script list of tracker.html in a vm over a fake DOM and drives the real app (boot, register, templates, structure edit, save, settings, leave guard).
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, fire, byText } = require('./helpers/fakeDom.js');

const H = require('./helpers/uiHarness.js');
const { boot, flush, click, typeInto, setSelect, setChecked, inputs, rowByLabel, checkboxOf, tab, modalOpen, modalBtn, viewText } = H;
const { createFakeFs } = H;

test('without the File System Access API the pick screen explains that Chrome is required and nothing else starts', async () => {
  const app = await boot({ supportsPicker: false });
  assert.strictEqual(app.$('pick-screen').hidden, false);
  assert.match(textOf(app.$('pick-error')) || app.$('pick-error').textContent, /Chrome/);
  assert.strictEqual(app.$('pick-error').hidden, false);
});

test('a corrupt settings.json stops start-up with a visible message and is never overwritten', async () => {
  const mem = createFakeFs();
  mem.put('config/settings.json', '{broken');
  const app = await boot({ fakeFs: mem });
  assert.match(viewText(app), /לא ניתן להפעיל את הכלי/);
  assert.match(viewText(app), /settings\.json/);
  assert.strictEqual(mem.files.get('config/settings.json').text, '{broken');
  assert.strictEqual(app.$('topbar').children.length, 0);
});

test('first run creates config and default templates, registers the user, and shows the seven tabs with placeholder views', async () => {
  const app = await boot();
  assert.deepStrictEqual(Array.from(app.mem.files.keys()).filter((k) => k.startsWith('templates/')).length, 3);
  assert.ok(app.mem.files.has('config/settings.json') && app.mem.files.has('config/users.json'));
  assert.match(viewText(app), /רישום בפעם הראשונה/);

  const view = app.$('view');
  typeInto(inputs(view).find((n) => n.attrs.type === 'text'), 'דנה כהן');
  typeInto(inputs(view).find((n) => n.attrs.maxlength === '9'), '123456782');
  setChecked(checkboxOf(view, 'QA'), true);
  click(byText(view, 'button', 'הרשמה והמשך'));
  await flush();

  const users = app.mem.peek('config/users.json').users;
  const id = Object.keys(users)[0];
  assert.strictEqual(users[id].name, 'דנה כהן');
  assert.deepStrictEqual(users[id].roles, ['qa']);
  assert.strictEqual(app.store.get('vt.userId'), id);
  assert.deepStrictEqual(app.errorToasts(), []);
  const tabs = findAll(app.$('topbar'), (n) => n.tag === 'button' && /\btab\b/.test(n.className));
  assert.deepStrictEqual(tabs.map(textOf), ['שחרורים', 'המשימות שלי', 'תבניות', 'ספריית רכיבים', 'ארכיון', 'הגדרות', 'הרשאות'], 'the permissions tab is offered while permissions are not set up (that is where they are initialized)');
  assert.match(viewText(app), /שחרורים/);
  assert.strictEqual(app.VT.ui.router.getView('dashboard') !== null, true);
});

test('registration shows validation messages for a bad national id and keeps the form', async () => {
  const app = await boot();
  const view = app.$('view');
  typeInto(inputs(view).find((n) => n.attrs.type === 'text'), 'דנה');
  typeInto(inputs(view).find((n) => n.attrs.maxlength === '9'), '123456789');
  click(byText(view, 'button', 'הרשמה והמשך'));
  await flush();
  assert.match(viewText(app), /תעודת הזהות אינו תקין/);
  assert.match(viewText(app), /לפחות תפקיד אחד/);
  assert.deepStrictEqual(app.mem.peek('config/users.json').users, {});
});

test('a returning user (id in localStorage) goes straight to the dashboard; the national id never appears in the page', async () => {
  const first = await boot();
  const view = first.$('view');
  typeInto(inputs(view).find((n) => n.attrs.type === 'text'), 'יוסי לוי');
  typeInto(inputs(view).find((n) => n.attrs.maxlength === '9'), '123456782');
  setChecked(checkboxOf(view, 'פיתוח'), true);
  click(byText(view, 'button', 'הרשמה והמשך'));
  await flush();
  const id = first.store.get('vt.userId');

  const again = await boot({ fakeFs: first.mem, storage: { 'vt.userId': id } });
  assert.match(viewText(again), /שחרורים/);
  assert.match(textOf(again.$('topbar')), /יוסי לוי/);
  assert.strictEqual(textOf(again.$('topbar')).indexOf('123456782'), -1);
  assert.strictEqual(viewText(again).indexOf('123456782'), -1);
});

test('template editing end to end: add stage and field in the builder, inline validation keeps the inspector open, save writes the file, leave guard asks before dropping edits', async () => {
  const app = await boot();
  const view = app.$('view');
  typeInto(inputs(view).find((n) => n.attrs.type === 'text'), 'דנה כהן');
  typeInto(inputs(view).find((n) => n.attrs.maxlength === '9'), '123456782');
  setChecked(checkboxOf(view, 'QA'), true);
  click(byText(view, 'button', 'הרשמה והמשך'));
  await flush();

  click(tab(app, 'תבניות'));
  await flush();
  assert.match(viewText(app), /שחרור רגיל/);
  click(byText(H.templateCard(app, 'שחרור רגיל'), 'button', 'פתיחה בבונה'));
  await flush();
  assert.match(viewText(app), /עריכת תבנית: שחרור רגיל/);
  const tplPath = Array.from(app.mem.files.keys()).find((k) => k.startsWith('templates/') && app.mem.peek(k).def.name === 'שחרור רגיל');
  const revBefore = app.mem.peek(tplPath).rev;
  const insp = () => H.inspectorOf(app);
  const errorText = () => findAll(insp(), (n) => H.hasClass(n, 'form-error') && !n.hidden).map(textOf).join(' ');

  click(H.btnNamed(view, '+ שלב'));
  await flush();
  click(H.btnNamed(insp(), 'הוספה'));
  assert.match(errorText(), /יש להזין שם לשלב/);
  typeInto(inputs(rowByLabel(insp(), 'שם השלב'))[0], 'שלב בדיקה');
  click(H.btnNamed(insp(), 'הוספה'));
  await flush();
  assert.ok(H.stageCard(app, 'שלב בדיקה'));
  assert.match(viewText(app), /שינויים שלא נשמרו/);
  assert.strictEqual(app.VT.ui.router.hasUnsaved(), true);
  const evt = { prevented: false, preventDefault() { this.prevented = true; } };
  app.handlers.beforeunload.forEach((fn) => fn(evt));
  assert.strictEqual(evt.prevented, true);

  click(H.btnNamed(H.stageCard(app, 'שלב בדיקה'), '+ הוספת שדה'));
  await flush();
  H.pickType(app, 'אישור');
  await flush();
  click(H.btnNamed(insp(), 'הוספה'));
  assert.match(errorText(), /יש להזין שם לשדה/);
  typeInto(inputs(rowByLabel(insp(), 'שם השדה'))[0], 'אישור QA');
  click(H.btnNamed(insp(), 'הוספה'));
  assert.match(errorText(), /יש לבחור מי מבצע את השדה/);
  setChecked(H.checkboxOf(insp(), 'QA'), true);
  click(H.btnNamed(insp(), 'הוספה'));
  await flush();
  assert.ok(H.fieldCard(app, 'אישור QA'));

  click(H.btnNamed(H.savebarOf(app), 'שמירה'));
  await flush();
  const saved = app.mem.peek(tplPath);
  assert.strictEqual(saved.rev, revBefore + 1);
  const newStage = saved.stages.find((s) => s.def.title === 'שלב בדיקה');
  assert.strictEqual(newStage.items[0].def.label, 'אישור QA');
  assert.strictEqual(newStage.items[0].def.type, 'approval');
  assert.strictEqual(newStage.items[0].def.type, 'approval');
  assert.strictEqual(app.VT.ui.router.hasUnsaved(), false);
  assert.deepStrictEqual(app.errorToasts(), []);

  click(H.btnNamed(H.stageCard(app, 'שלב בדיקה'), 'הסתרת שלב'));
  await flush();
  assert.strictEqual(app.VT.ui.router.hasUnsaved(), true);
  click(tab(app, 'הגדרות'));
  await flush();
  assert.strictEqual(modalOpen(app), true);
  click(modalBtn(app, 'ביטול'));
  await flush();
  assert.match(viewText(app), /עריכת תבנית/);
  click(tab(app, 'הגדרות'));
  await flush();
  click(modalBtn(app, 'עזיבה ללא שמירה'));
  await flush();
  assert.match(viewText(app), /ארכוב גירסאות/);
  assert.strictEqual(app.VT.ui.router.hasUnsaved(), false);
  assert.strictEqual(app.mem.peek(tplPath).stages.find((s) => s.def.title === 'שלב בדיקה').def.hidden, false, 'the abandoned hide was not saved');
});

test('settings: add a product and change the archive days, save; an invalid value is refused; then edit my roles', async () => {
  const app = await boot();
  let view = app.$('view');
  typeInto(inputs(view).find((n) => n.attrs.type === 'text'), 'דנה כהן');
  typeInto(inputs(view).find((n) => n.attrs.maxlength === '9'), '123456782');
  setChecked(checkboxOf(view, 'QA'), true);
  click(byText(view, 'button', 'הרשמה והמשך'));
  await flush();

  click(tab(app, 'הגדרות'));
  await flush();
  view = app.$('view');
  typeInto(inputs(view).find((n) => n.attrs.placeholder === 'שם מערכת חדשה'), 'מערכת גבייה');
  click(byText(view, 'button', '+ הוספה'));
  await flush();
  assert.match(viewText(app), /מערכת גבייה/);

  const days = inputs(rowByLabel(view, 'ארכוב גירסאות released/cancelled אחרי (ימים)'))[0];
  days.value = '0';
  fire(days, 'input');
  assert.match(viewText(app), /לפחות 1/);
  days.value = '45';
  fire(days, 'input');

  click(byText(view, 'button', 'שמירה'));
  await flush();
  const settings = app.mem.peek('config/settings.json');
  assert.deepStrictEqual(settings.products.list.map((p) => p.name), ['מערכת גבייה']);
  assert.strictEqual(settings.archiveAfterDays, 45);
  assert.deepStrictEqual(app.errorToasts(), []);

  click(byText(app.$('topbar'), 'button', 'התפקידים שלי'));
  await flush();
  assert.match(textOf(app.$('modal-root')), /ת״ז \*{6}782/);
  setChecked(checkboxOf(app.$('modal-root'), 'DBA'), true);
  click(modalBtn(app, 'שמירה'));
  await flush();
  const users = app.mem.peek('config/users.json').users;
  assert.deepStrictEqual(users[Object.keys(users)[0]].roles.sort(), ['dba', 'qa']);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('settings: roles are a table; a role in use cannot be deleted, a free one is deleted after confirmation and saved', async () => {
  const app = await boot();
  let view = app.$('view');
  typeInto(inputs(view).find((n) => n.attrs.type === 'text'), 'דנה כהן');
  typeInto(inputs(view).find((n) => n.attrs.maxlength === '9'), '123456782');
  setChecked(checkboxOf(view, 'QA'), true);
  click(byText(view, 'button', 'הרשמה והמשך'));
  await flush();

  click(tab(app, 'הגדרות'));
  await flush();
  view = app.$('view');
  const rowOf = (id) => findAll(app.$('view'), (n) => n.tag === 'tr' && findAll(n, (c) => c.tag === 'code' && textOf(c) === id).length > 0)[0];
  assert.deepStrictEqual(findAll(view, (n) => n.tag === 'th').map(textOf).slice(0, 4), ['שם', 'מזהה', 'סטטוס', 'פעולות']);

  click(byText(rowOf('qa'), 'button', 'מחיקה'));
  await flush();
  assert.strictEqual(app.errorToasts().length, 0, 'QA 52: the error is a line in the card, not a toast');
  assert.match(textOf(app.$('view')), /הסתרה/);
  assert.ok(rowOf('qa'), 'the role in use is still listed');

  typeInto(inputs(view).find((n) => n.attrs.placeholder === 'מזהה (למשל team_lead)'), 'legal');
  typeInto(inputs(view).find((n) => n.attrs.placeholder === 'שם תפקיד'), 'משפטי');
  click(byText(findAll(view, (n) => n.tag === 'div' && String(n.className).indexOf('list-row') !== -1).pop(), 'button', '+ הוספה'));
  await flush();
  click(byText(rowOf('legal'), 'button', 'מחיקה'));
  await flush();
  assert.match(textOf(app.$('modal-root')), /סופית/);
  click(modalBtn(app, 'מחיקה'));
  await flush();
  assert.strictEqual(rowOf('legal'), undefined);
  click(byText(app.$('view'), 'button', 'שמירה'));
  await flush();
  const ids = app.mem.peek('config/settings.json').roles.list.map((r) => r.id);
  assert.strictEqual(ids.includes('legal'), false);
  assert.strictEqual(ids.includes('qa'), true);
  assert.strictEqual(app.errorToasts().length, 0, 'a successful save closes the earlier error toast (QA 27)');
});
