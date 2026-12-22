// UI smoke/flow tests for wave 2b (version creation + version form): loads the new view scripts on top of the tracker.html harness.
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const { bootSignedIn, flush, click, typeInto, setSelect, setChecked, inputs, selects, rowByLabel, modalBtn, modalOpen, viewText, ofClass, chooseTemplate } = H;
const { makeVersionDoc, YOSI, T0 } = require('./helpers/fixtures.js');
const SESSION = require('../js/core/session.js');
const { otherClient } = require('./helpers/otherClient.js');
const TPL = require('../js/model/templates.js');
const E = require('../js/core/elements.js');

const ROOT = path.join(__dirname, '..');
// load order of the wave 2b scripts (to be appended to tracker.html before app.js)
const WAVE_2B = ['js/model/versionEdit.js', 'js/ui/versionOptions.js', 'js/ui/fieldRenderers.js', 'js/ui/fieldRow.js', 'js/ui/versionHeader.js',
  'js/ui/pullDialog.js', 'js/ui/download.js', 'js/ui/versionForm.js', 'js/ui/versionCreate.js'];
const PRODUCT = { id: 'prd_test0001', name: 'גבייה', hidden: false };
const VFILE = 'ver_test.json';

async function boot2b(roles) {
  const app = await bootSignedIn(roles);
  WAVE_2B.forEach((f) => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), app.win, { filename: f }));
  app.ctx = app.VT.ui.app.ctx;
  app.ctx.settings.products.list.push(PRODUCT);
  app.timers = [];
  app.win.setTimeout = (fn, ms) => { app.timers.push({ fn, ms }); return app.timers.length; };
  return app;
}

/** Puts a version document (the shared fixture, tweaked by `edit`) on the fake disk and opens it in the form. */
async function openVersion(app, edit, nav) {
  const doc = makeVersionDoc();
  doc.meta.productId.value = PRODUCT.id;
  if (edit) edit(doc);
  app.mem.put('versions/' + VFILE, JSON.stringify(doc));
  await app.ctx.nav('version', Object.assign({ file: VFILE }, nav || {}));
  await flush();
  return doc;
}

const rowOf = (app, label) => findAll(app.$('view'), (n) => String(n.className).indexOf('field-row') === 0 && textOf(n).indexOf(label) !== -1)[0];
const textIn = (row) => inputs(row).find((n) => n.attrs.type === 'text');

/** Clicks Save; when the note dialog appears (overriding another user's value needs a note, SPEC 5.5) fills it in and confirms. */
async function saveForm(app) {
  click(H.btnNamed(H.savebarOf(app), 'שמירה')); // the page's own bar (the details drawer has its own save button too)
  await flush();
  if (modalOpen(app)) {
    findAll(app.$('modal-root'), (n) => n.tag === 'textarea').forEach((t) => typeInto(t, 'עדכון'));
    click(modalBtn(app, 'שמירה'));
    await flush();
  }
}
const OTHER = { id: 'usr_other001', name: 'משה אחר' };
/** An openVersion edit that puts the given users on the version team: `team` = position -> user ids; the key "me" stands for the signed-in user. */
const withTeam = (app, team, then) => (doc) => {
  doc.team = {};
  Object.keys(team).forEach((pos) => team[pos].forEach((u) => { doc.team[pos + ':' + (u === 'me' ? app.ctx.user.id : u)] = E.newElement({ hidden: false }, YOSI, T0); }));
  if (then) then(doc);
};

test('every field type in the catalog has a value renderer', async () => {
  const app = await boot2b();
  const types = app.VT.fieldTypes.catalog().map((t) => t.id).sort();
  assert.deepStrictEqual([...Object.keys(app.VT.ui.fieldRenderers.RENDERERS)].sort(), [...types]);
});

test('version creation: validates, checks duplicates, writes the file from the template and opens the form', async () => {
  const app = await boot2b();
  await app.ctx.nav('versionNew');
  await flush();
  const view = app.$('view');
  click(byText(view, 'button', 'צור גירסה'));
  await flush();
  assert.match(viewText(app), /יש להזין שם/);
  assert.match(viewText(app), /יש להזין מספר גירסה/);
  assert.strictEqual(Array.from(app.mem.files.keys()).filter((k) => k.startsWith('versions/')).length, 0);

  typeInto(inputs(rowByLabel(view, 'שם הגירסה'))[0], 'גבייה 5');
  typeInto(inputs(rowByLabel(view, 'מספר גירסה'))[0], '5.0.0');
  chooseTemplate(view);
  click(byText(view, 'button', 'צור גירסה'));
  await flush();
  const files = Array.from(app.mem.files.keys()).filter((k) => k.startsWith('versions/'));
  assert.strictEqual(files.length, 1);
  const created = app.mem.peek(files[0]);
  assert.strictEqual(created.meta.name.value, 'גבייה 5');
  assert.strictEqual(created.meta.productId.value, PRODUCT.id);
  assert.strictEqual(created.meta.status.value, 'planning');
  assert.ok(created.stages.length > 0);
  assert.match(viewText(app), /גבייה 5 5\.0\.0/); // now showing the version form
  assert.deepStrictEqual(app.errorToasts(), []);

  await app.ctx.nav('versionNew');
  await flush();
  typeInto(inputs(rowByLabel(app.$('view'), 'שם הגירסה'))[0], 'שוב');
  typeInto(inputs(rowByLabel(app.$('view'), 'מספר גירסה'))[0], '5.0.0');
  chooseTemplate(app.$('view'));
  click(byText(app.$('view'), 'button', 'צור גירסה'));
  await flush();
  assert.match(viewText(app), /כבר קיימת/);
  assert.strictEqual(Array.from(app.mem.files.keys()).filter((k) => k.startsWith('versions/')).length, 1);
});

test('version creation without products explains what to do', async () => {
  const app = await boot2b();
  app.ctx.settings.products.list.length = 0;
  await app.ctx.nav('versionNew');
  await flush();
  assert.match(viewText(app), /אין מערכות/);
});

test('version form: editing marks the row dirty, shows computed state, save writes the value and clears the mark', async () => {
  const app = await boot2b();
  await openVersion(app);
  assert.match(viewText(app), /גבייה 4\.2 4\.2\.0/);
  assert.doesNotMatch(viewText(app), /שדות הושלמו/, 'QA 47: header shows the ring only');
  assert.strictEqual(ofClass(app.$('view'), 'vh-progress')[0].attrs['aria-label'], '0/5 שדות הושלמו');
  const row = () => rowOf(app, 'Branch');
  assert.strictEqual(ofClass(row(), 'field-meta')[0].hidden, true, 'never updated: no footer strip');
  typeInto(textIn(row()), 'release/4.2');
  assert.match(row().className, /dirty/);
  assert.strictEqual(app.VT.ui.router.hasUnsaved(), true);

  await saveForm(app);
  const saved = app.mem.peek('versions/' + VFILE).stages[0].items[1].value;
  assert.strictEqual(saved.data.text, 'release/4.2');
  assert.strictEqual(saved.by.name, 'דנה כהן');
  assert.doesNotMatch(row().className, /dirty/);
  assert.match(textOf(row()), /עודכן על ידי דנה כהן/);
  assert.strictEqual(app.VT.ui.router.hasUnsaved(), false);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('approval: a user on the team in the position of the field approves; one who is not is refused with a message and nothing changes', async () => {
  const app = await boot2b(['QA']);
  await openVersion(app, withTeam(app, { qa: ['me'], dba: ['usr_dba00001'] }));
  const appr = rowOf(app, 'אישור QA');
  click(byText(appr, 'button', 'אשר'));
  assert.match(textOf(rowOf(app, 'אישור QA')), /אושר/);

  const gng = rowOf(app, 'Go/No-Go');
  const dbaRow = findAll(gng, (n) => n.className === 'list-row' && textOf(n).indexOf('DBA') !== -1)[0];
  click(byText(dbaRow, 'button', 'Go'));
  assert.match(textOf(dbaRow), /אינך משובץ לתפקיד שמבצע את השדה/);
  assert.match(textOf(dbaRow), /ממתין/);
  const qaRow = findAll(gng, (n) => n.className === 'list-row' && textOf(n).indexOf('QA') !== -1)[0];
  click(byText(qaRow, 'button', 'Go'));
  assert.strictEqual(findAll(qaRow, (n) => String(n.className).indexOf('badge-ok') !== -1).length, 1);
});

test('rejecting an approval without a comment is refused', async () => {
  const app = await boot2b(['QA']);
  await openVersion(app, withTeam(app, { qa: ['me'] }));
  click(byText(rowOf(app, 'אישור QA'), 'button', 'דחה'));
  assert.match(textOf(rowOf(app, 'אישור QA')), /דחייה דורשת הערה/);
});

test('dependencies: a warn dependency shows a warning, a block dependency locks the stage fields until it is met', async () => {
  const app = await boot2b();
  await openVersion(app, withTeam(app, { qa: ['me'] }, (d) => { d.stages[1].def.dependsOn = [{ stageId: 'stg_aaaaaaaa', mode: 'block' }]; }));
  const smoke = () => rowOf(app, 'Smoke');
  assert.match(textOf(smoke()), /נעול עד להשלמת השלב "פיתוח"/);
  assert.strictEqual(findAll(smoke(), (n) => n.tag === 'fieldset' && n.className === 'field-editor').length, 0, 'locked: shown as data, no editor');
  assert.strictEqual(inputs(smoke()).filter((n) => n.attrs.type !== 'date').length, 0, 'no value input (the due date is planning data of a performer)');

  // complete every counted field of stage 1 (task, text, approval)
  setChecked(inputs(rowOf(app, 'Code Review'))[0], true);
  typeInto(textIn(rowOf(app, 'Branch')), 'main');
  click(byText(rowOf(app, 'אישור QA'), 'button', 'אשר'));
  assert.doesNotMatch(textOf(smoke()), /נעול/);
  assert.strictEqual(findAll(smoke(), (n) => n.tag === 'fieldset' && n.className === 'field-editor').length, 1, 'unlocked: the editor is back');
});

test('release gate: enforce blocks the move to released and lists the missing fields; warn asks for confirmation then saves', async () => {
  const app = await boot2b();
  await openVersion(app, (d) => { d.rules.releaseGate = 'enforce'; });
  H.pickMenu(app.$('view'), 'פעולות נוספות', 'שחרור');
  await flush();
  assert.match(textOf(app.$('modal-root')), /Code Review/);
  click(modalBtn(app, 'סגירה'));
  await flush();
  assert.strictEqual(app.VT.ui.router.hasUnsaved(), false);

  await app.ctx.nav('dashboard');
  await openVersion(app); // gate 'warn'
  H.pickMenu(app.$('view'), 'פעולות נוספות', 'שחרור');
  await flush();
  assert.match(textOf(app.$('modal-root')), /Code Review/);
  click(modalBtn(app, 'המשך בכל זאת'));
  await flush();
  assert.strictEqual(app.VT.ui.router.hasUnsaved(), true, 'the status change is pending until saved');
  await saveForm(app);
  assert.strictEqual(app.mem.peek('versions/' + VFILE).meta.status.value, 'released');
});

test('"not relevant" needs allowNA, takes a reason and completes the field', async () => {
  const app = await boot2b();
  await openVersion(app, (d) => { d.stages[0].items[1].def.allowNA = true; });
  assert.strictEqual(findAll(rowOf(app, 'Code Review'), (n) => n.attrs.role === 'menuitem' && textOf(n).indexOf('לא רלוונטי') !== -1).length, 0);
  const row = () => rowOf(app, 'Branch');
  click(findAll(row(), (n) => n.attrs.role === 'menuitem' && textOf(n).indexOf('לא רלוונטי') !== -1)[0]);
  const reason = inputs(row()).filter((n) => n.attrs.type === 'text')[1];
  assert.strictEqual(ofClass(row(), 'na-row')[0].hidden, false);
  typeInto(reason, 'לא בשימוש');
  await saveForm(app);
  assert.deepStrictEqual(app.mem.peek('versions/' + VFILE).stages[0].items[1].value.na, { reason: 'לא בשימוש' });
  assert.strictEqual(ofClass(app.$('view'), 'vh-progress')[0].attrs['aria-label'], '1/5 שדות הושלמו');
});

test('history popup shows the current and previous contents of a field', async () => {
  const app = await boot2b();
  await openVersion(app, (d) => {
    const v = d.stages[0].items[1].value;
    d.stages[0].items[1].value = E.applyChange(E.applyChange(v, { data: { text: 'ראשון' } }, YOSI, T0, 'פתיחה'), { data: { text: 'שני' } }, YOSI, T0, 'תיקון');
  });
  click(byText(rowOf(app, 'Branch'), 'button', 'היסטוריה'));
  const t = textOf(app.$('modal-root'));
  ['נוכחי', 'שני', 'ראשון', 'תיקון', 'יוסי לוי'].forEach((s) => assert.ok(t.indexOf(s) !== -1, s));
});

test('structure tab edits the version structure and saves it; hidden stages leave the form', async () => {
  const app = await boot2b();
  await openVersion(app);
  click(byText(app.$('view'), 'button', 'מבנה'));
  assert.strictEqual(findAll(app.$('view'), (n) => n.className === 'structure-editor').length, 1);
  click(H.btnNamed(H.stageCard(app, 'שחרור'), 'הסתרת שלב'));
  await flush();
  await saveForm(app);
  assert.strictEqual(app.mem.peek('versions/' + VFILE).stages[1].def.hidden, true);
  click(byText(app.$('view'), 'button', 'טופס'));
  assert.strictEqual(rowOf(app, 'Smoke'), undefined);
  assert.ok(rowOf(app, 'Branch'));
});

test('structure tab: moving a filled field to another stage from its menu keeps its value; the form shows it under the new stage', async () => {
  const app = await boot2b();
  await openVersion(app, (d) => {
    d.stages[0].items[1].value = E.applyChange(d.stages[0].items[1].value, { data: { text: 'release/4.2' }, na: null, dueDate: null }, YOSI, T0);
  });
  click(byText(app.$('view'), 'button', 'מבנה'));
  assert.ok(H.ofClass(app.$('view'), 'b-state').length >= 2, 'outline shows stage state in a version');
  H.pickMenu(H.fieldCard(app, 'Branch'), 'פעולות נוספות', 'העברה לשלב "שחרור"');
  await flush();
  assert.strictEqual(H.fieldLabels(H.stageCard(app, 'שחרור')).pop(), 'Branch');
  click(H.btnNamed(H.savebarOf(app), 'שמירה'));
  await flush();
  if (modalOpen(app)) {
    findAll(app.$('modal-root'), (n) => n.tag === 'textarea').forEach((t) => typeInto(t, 'העברה'));
    click(modalBtn(app, 'שמירה'));
    await flush();
  }
  const disk = app.mem.peek('versions/' + VFILE);
  const moved = disk.stages[1].items.find((i) => i.id === 'itm_text0001');
  assert.ok(moved, 'saved under the new stage');
  assert.strictEqual(moved.value.data.text, 'release/4.2');
  assert.strictEqual(disk.stages[0].items.some((i) => i.id === 'itm_text0001'), false);
  click(byText(app.$('view'), 'button', 'טופס'));
  const releaseStage = findAll(app.$('view'), (n) => n.tag === 'section' && textOf(n).indexOf('Smoke') !== -1)[0];
  assert.ok(textOf(releaseStage).indexOf('Branch') !== -1);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('auto-refresh: untouched fields update from disk, an edited field keeps my value and is marked changed in the background', async () => {
  const app = await boot2b();
  await openVersion(app);
  const p = 'versions/' + VFILE;
  typeInto(textIn(rowOf(app, 'Branch')), 'my-branch');
  const theirs = SESSION.createSession(app.mem.peek(p), { actor: OTHER });
  theirs.patch('item:itm_text0001.value', { data: { text: 'their-branch' } });
  theirs.patch('item:itm_task0001.value', { data: { done: true } });
  const r = await (await otherClient(app.mem, OTHER)).save(p, { base: theirs.base, dirty: theirs.dirty, actor: OTHER });
  assert.strictEqual(r.status, 'saved');

  const tick = app.timers.filter((t) => t.ms === 30000).pop();
  await tick.fn();
  await flush();
  assert.strictEqual(inputs(rowOf(app, 'Code Review'))[0].checked, true);
  assert.match(rowOf(app, 'Code Review').className, /^field-row is-compact$/, 'completed by someone else: nothing of mine to show');
  assert.match(rowOf(app, 'Branch').className, /bg-changed/);
  assert.strictEqual(textIn(rowOf(app, 'Branch')).value, 'my-branch');
  assert.match(textOf(rowOf(app, 'Code Review')), /עודכן על ידי משה אחר/);
  assert.strictEqual(app.timers.filter((t) => t.ms === 30000).length, 2); // the next refresh is scheduled
});

test('pull from template: only the chosen stages/fields are added and saved; existing data is untouched', async () => {
  const app = await boot2b();
  const tpl = TPL.newTemplate({ name: 'מקור' }, YOSI, T0);
  const stg = TPL.newStage({ title: 'שלב חדש', order: 30 }, YOSI, T0);
  const it = TPL.newItem('text', { label: 'שדה חדש', order: 10, access: { performers: ['dev'] } }, YOSI, T0);
  stg.items.push(it);
  tpl.stages.push(stg);
  app.mem.put('templates/' + tpl.id + '.json', JSON.stringify(tpl));
  await openVersion(app, (d) => { d.origin.templateId = tpl.id; });
  click(byText(app.$('view'), 'button', 'משוך שדות חדשים מהתבנית'));
  await flush();
  assert.match(textOf(app.$('modal-root')), /שלב חדש: שלב חדש/);
  click(modalBtn(app, 'הוספת הנבחרים'));
  await flush();
  assert.match(viewText(app), /שדה חדש/);
  await saveForm(app);
  const saved = app.mem.peek('versions/' + VFILE);
  assert.strictEqual(saved.stages.length, 3);
  assert.strictEqual(saved.stages[2].items[0].id, it.id);
  assert.strictEqual(saved.stages[0].items.length, 3);

  click(byText(app.$('view'), 'button', 'משוך שדות חדשים מהתבנית'));
  await flush();
  assert.strictEqual(modalOpen(app), false); // nothing left to pull: a toast says so
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('pull from template: a chosen field without valid performers in the template is not added, and a warning toast names it', async () => {
  const app = await boot2b();
  const tpl = TPL.newTemplate({ name: 'מקור' }, YOSI, T0);
  const stg = TPL.newStage({ title: 'שלב חדש', order: 30 }, YOSI, T0);
  const good = TPL.newItem('text', { label: 'שדה תקין', order: 10, access: { performers: ['dev'] } }, YOSI, T0);
  const bad = TPL.newItem('text', { label: 'שדה בלי מבצעים', order: 20, access: { performers: ['dev'] } }, YOSI, T0);
  bad.access = E.applyChange(bad.access, { performers: [] }, YOSI, T0, '');
  stg.items.push(good, bad);
  tpl.stages.push(stg);
  app.mem.put('templates/' + tpl.id + '.json', JSON.stringify(tpl));
  await openVersion(app, (d) => { d.origin.templateId = tpl.id; });
  click(byText(app.$('view'), 'button', 'משוך שדות חדשים מהתבנית'));
  await flush();
  click(modalBtn(app, 'הוספת הנבחרים'));
  await flush();
  assert.match(viewText(app), /שדה תקין/);
  assert.doesNotMatch(viewText(app), /שדה בלי מבצעים/);
  const warns = findAll(app.$('toast-root'), (n) => String(n.className).indexOf('toast-warn') !== -1).map(textOf).join(' ');
  assert.match(warns, /אין להם מבצעים תקינים.*"שדה בלי מבצעים"/);
});

test('pull from template: a field that would close a dependency cycle is not added, the rest is, and a warning toast names it', async () => {
  const app = await boot2b();
  const tpl = TPL.newTemplate({ name: 'מקור' }, YOSI, T0);
  const stg = TPL.newStage({ title: 'שלב חדש', order: 30 }, YOSI, T0);
  const task = (label, order, deps) => TPL.newItem('text', { label, order, requirement: 'block', dependsOn: deps, access: { performers: ['dev'] } }, YOSI, T0);
  const first = task('שדה ראשון', 10, []);
  const second = task('שדה שני', 20, [{ itemId: first.id, mode: 'block' }]);
  first.def.dependsOn = [{ itemId: second.id, mode: 'block' }];
  stg.items.push(first, second, task('שדה רגיל', 30, []));
  tpl.stages.push(stg);
  app.mem.put('templates/' + tpl.id + '.json', JSON.stringify(tpl));
  await openVersion(app, (d) => { d.origin.templateId = tpl.id; });
  click(byText(app.$('view'), 'button', 'משוך שדות חדשים מהתבנית'));
  await flush();
  click(modalBtn(app, 'הוספת הנבחרים'));
  await flush();
  assert.match(viewText(app), /שדה רגיל/);
  assert.doesNotMatch(viewText(app), /שדה שני/);
  const warns = findAll(app.$('toast-root'), (n) => String(n.className).indexOf('toast-warn') !== -1).map(textOf).join(' ');
  assert.match(warns, /מעגל תלויות.*"שדה שני"/);
});

test('export CSV downloads a BOM-prefixed file and print calls window.print', async () => {
  const app = await boot2b();
  await openVersion(app);
  const got = [];
  app.VT.ui.download.downloadText = (name, text) => got.push({ name, text });
  let printed = 0;
  app.win.print = () => { printed++; };
  click(byText(app.$('view'), 'button', 'ייצוא CSV'));
  click(byText(app.$('view'), 'button', 'הדפסה'));
  await flush();
  assert.strictEqual(got.length, 1);
  assert.strictEqual(got[0].name, 'גבייה_4.2.0.csv');
  assert.strictEqual(got[0].text.charCodeAt(0), 0xFEFF);
  assert.match(got[0].text, /Branch/);
  assert.strictEqual(printed, 1);
});

test('newer-schema versions open read-only; corrupt and missing files show a message; archived opens read-only by full path', async () => {
  const app = await boot2b();
  await openVersion(app, (d) => { d.schemaVersion = 99; });
  assert.match(viewText(app), /לקריאה בלבד/);
  assert.strictEqual(byText(app.$('view'), 'button', 'שמירה'), undefined);
  assert.strictEqual(findAll(rowOf(app, 'Branch'), (n) => n.tag === 'fieldset' && n.className === 'field-editor').length, 0);

  app.mem.put('versions/bad.json', '{not json');
  await app.ctx.nav('version', { file: 'bad.json' });
  await flush();
  assert.match(viewText(app), /פגום/);
  await app.ctx.nav('version', { file: 'nope.json' });
  await flush();
  assert.match(viewText(app), /לא נמצאה/);

  const doc = makeVersionDoc();
  doc.meta.productId.value = PRODUCT.id;
  app.mem.put('archive/2026/ver_old.json', JSON.stringify(doc));
  await app.ctx.nav('version', { file: 'archive/2026/ver_old.json', archived: true });
  await flush();
  assert.match(viewText(app), /גירסה בארכיון/);
  assert.strictEqual(byText(app.$('view'), 'button', 'שמירה'), undefined);
  assert.strictEqual(byText(app.$('view'), 'button', 'משוך שדות חדשים מהתבנית'), undefined);
});

test('an old embed item in a version file renders as an unknown type: a note, no iframe, no "שנה כתובת", and the form still opens', async () => {
  const app = await boot2b();
  await openVersion(app, (d) => {
    d.stages[0].items.push({
      id: 'itm_emb00001', origin: { templateItemId: 'itm_emb00001' },
      def: E.newElement({ type: 'embed', label: 'מסך הקופה', help: '', requirement: 'optional', allowNA: false, dueOffsetDays: null, dependsOn: [], order: 99, config: { url: 'https://embed.example/x', height: 480 }, hidden: false }, YOSI, T0)
    });
  });
  const row = rowOf(app, 'מסך הקופה');
  assert.ok(row, 'the old item still has a row');
  assert.match(textOf(row), /סוג שדה לא מוכר: embed/);
  assert.strictEqual(findAll(app.$('view'), (n) => n.tag === 'iframe').length, 0);
  assert.strictEqual(byText(row, 'button', 'שנה כתובת'), undefined);
  assert.ok(byText(app.$('view'), 'button', 'שמירה'), 'the form is fully built');
});

test('the version details drawer has one target date input per visible stage; typing one is a pending stage-def edit', async () => {
  const app = await H.bootSignedIn();
  app.win.setTimeout = () => 0;
  const doc = makeVersionDoc();
  app.mem.put('versions/ver_stagedate.json', JSON.stringify(doc));
  await app.VT.ui.app.ctx.nav('version', { file: 'ver_stagedate.json' });
  await H.flush();
  const inputs = findAll(app.$('view'), (n) => n.tag === 'input' && n.attrs.type === 'date' && /^תאריך יעד לשלב /.test(n.attrs['aria-label'] || ''));
  assert.strictEqual(inputs.length, doc.stages.length, 'one per visible stage');
  H.setSelect(inputs[0], '2020-01-01'); // a change event with the typed value
  assert.strictEqual(app.VT.ui.router.hasUnsaved(), true, 'the edit is pending in the session as a stage-def change');
});
