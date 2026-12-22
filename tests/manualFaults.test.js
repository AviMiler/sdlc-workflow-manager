// Regression tests for the faults of the 2026-12-22 manual test round (docs/MANUAL_TEST_RESULTS_2026-12-22.md): H2, M6, M7, B3.12, D1.2, internal ids and English on screen, the setup guide, singular wording and "לצמיתות".
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const W = require('./helpers/permWorld.js');
const FC = require('../js/model/fieldConfig.js');
const F = require('../js/ui/format.js');

const { bootAs, bootSignedIn, flush, click, typeInto, inputs, tab, openTemplate, tplPathByName, ofClass, btnNamed, fieldCard, inspectorOf, savebarOf, modalBtn } = H;
const BOSS = 'usr_boss0001';
const TPL = 'חירום';
const OPTIONS = [{ id: 'opt_aaaaaaaa', label: 'אדום' }, { id: 'opt_bbbbbbbb', label: 'ירוק' }];

/** Opens the template builder after `mutate` changed the stored template. */
async function openBuilder(mutate) {
  const app = await bootSignedIn();
  const path = tplPathByName(app, TPL);
  const doc = app.mem.peek(path);
  mutate(doc);
  app.mem.put(path, JSON.stringify(doc));
  await openTemplate(app, TPL);
  return app;
}
/** Turns the template's first field into another type. */
function retype(doc, type, config, access) {
  const item = doc.stages[0].items[0];
  Object.assign(item.def, { type, config, label: 'שדה נבדק' });
  if (access) item.access.performers = access;
}
const storedField = (app) => app.mem.peek(tplPathByName(app, TPL)).stages[0].items[0];

test('H2: deleting a saved option for good reaches the session, shows the save bar and is written on save', async () => {
  const app = await openBuilder((doc) => retype(doc, 'select', { options: OPTIONS, doneOptions: [] }));
  click(fieldCard(app, 'שדה נבדק'));
  click(btnNamed(inspectorOf(app), 'מחיקה לצמיתות: אדום'));
  await flush();
  click(modalBtn(app, 'מחיקה'));
  await flush();
  assert.ok(!savebarOf(app).hidden, 'there is something to save');
  click(btnNamed(savebarOf(app), 'שמירה'));
  await flush();
  assert.deepStrictEqual(storedField(app).def.config.options.map((o) => o.id), ['opt_bbbbbbbb']);
});

test('M6: the builder previews of go/no-go and of an approval of all roles draw a slot per role', async () => {
  for (const [type, config] of [['gonogo', { rule: 'all' }], ['approval', { approvalMode: 'all' }]]) {
    const app = await openBuilder((doc) => retype(doc, type, config, ['qa', 'dba']));
    const card = () => textOf(fieldCard(app, 'שדה נבדק'));
    assert.ok(!/לא הוגדרו תפקידים/.test(card()), card());
    assert.match(card(), /QA[\s\S]*DBA/);
    click(byText(app.$('view'), 'button', 'תצוגה מקדימה'));
    await flush();
    const preview = textOf(ofClass(app.$('view'), 'b-preview-process')[0]);
    assert.ok(!/לא הוגדרו תפקידים/.test(preview), preview);
  }
});

test('M7: the stage filter is filled once the versions load, also when the dashboard is the first screen', async () => {
  const app = await bootAs(BOSS, { world: W.world() });
  await flush();
  const stage = () => findAll(app.$('view'), (n) => n.tag === 'label' && textOf(n).indexOf('שלב') === 0)[0];
  assert.ok(findAll(stage(), (n) => n.tag === 'option').length > 1, textOf(stage()));
});

test('D1.2: a view with nothing in it shows no number', async () => {
  const app = await bootSignedIn();
  const numbers = ofClass(app.$('view'), 'seg-n').map(textOf);
  assert.ok(numbers.indexOf('0') === -1, numbers.join(','));
});

test('B3.12: a minimum of choices above the number of visible options blocks saving the field', () => {
  assert.deepStrictEqual(FC.validate('multiselect', { options: OPTIONS, min: 3 }), ['מינימום הבחירות גדול ממספר האפשרויות']);
  assert.deepStrictEqual(FC.validate('multiselect', { options: [OPTIONS[0], Object.assign({ hidden: true }, OPTIONS[1])], min: 2 }), ['מינימום הבחירות גדול ממספר האפשרויות']);
  assert.deepStrictEqual(FC.validate('multiselect', { options: OPTIONS, min: 2 }), []);
});

test('wording helpers: never "1 X", and a file read error is Hebrew', () => {
  assert.strictEqual(F.countText(1, 'משתמש אחד', 'משתמשים'), 'משתמש אחד');
  assert.strictEqual(F.countText(2, 'משתמש אחד', 'משתמשים'), '2 משתמשים');
  assert.strictEqual(F.fileError('JSON parse failed: Unexpected token'), 'תוכן הקובץ אינו JSON תקין');
  assert.strictEqual(F.fileError('File is not a JSON object'), 'תוכן הקובץ אינו תקין');
  assert.strictEqual(F.fileError('השרת לא ענה.'), 'השרת לא ענה.');
});

test('D1.15: the dashboard warning about a broken version file is Hebrew', async () => {
  const app = await bootSignedIn();
  app.mem.put('versions/broken.json', '{ not json');
  await app.VT.ui.app.ctx.nav('dashboard');
  await flush();
  const warning = textOf(ofClass(app.$('view'), 'banner-error')[0]);
  assert.match(warning, /broken\.json - תוכן הקובץ אינו JSON תקין/);
});

test('roles tab and permissions screen: no role id on screen, and counts of one are worded', async () => {
  const app = await bootAs(BOSS, { world: W.world() });
  click(tab(app, 'הרשאות'));
  await flush();
  click(W.permTab(app, 'roles'));
  await flush();
  const text = textOf(app.$('view'));
  assert.ok(!/role_/.test(text), text);
  assert.ok(!/(^|[^0-9])1 (תפקידים|משתמשים|אובייקטים)/.test(text), text);
  assert.match(text, /אחד/);
});

test('settings delete confirmations say "לצמיתות" and name no internal id', async () => {
  const app = await bootSignedIn();
  app.mem.put('config/settings.json', JSON.stringify(Object.assign(app.mem.peek('config/settings.json'), { tags: { rev: 1, list: [{ id: 'tag_aaaaaaaa', name: 'דחוף' }] } })));
  app.VT.ui.app.ctx.setSettings(app.mem.peek('config/settings.json'));
  click(tab(app, 'הגדרות'));
  await flush();
  const rowOf = (name) => findAll(app.$('view'), (n) => n.tag === 'tr' && findAll(n, (c) => c.tag === 'td' && textOf(c).trim() === name).length > 0)[0];
  click(byText(rowOf('דחוף'), 'button', 'מחיקה'));
  await flush();
  assert.match(textOf(app.$('modal-root')), /למחוק לצמיתות את התגית "דחוף"/);
  click(modalBtn(app, 'ביטול'));
  await flush();
  typeInto(inputs(app.$('view')).find((n) => n.attrs.placeholder === 'שם תפקיד חדש'), 'Legal');
  click(byText(findAll(app.$('view'), (n) => n.tag === 'div' && String(n.className).indexOf('list-row') !== -1).pop(), 'button', '+ הוספה'));
  await flush();
  click(byText(rowOf('Legal'), 'button', 'מחיקה'));
  await flush();
  const dialog = textOf(app.$('modal-root'));
  assert.match(dialog, /למחוק לצמיתות את התפקיד "Legal"/);
  assert.ok(!/pos_/.test(dialog), dialog);
});

test('a risk rule of a stage that is gone shows no stage id', async () => {
  const app = await openBuilder((doc) => { doc.riskRule = { rev: 1, by: doc.def.by, at: doc.def.at, note: '', history: [], blocked: true, soonRules: [{ stage: 'stg_gone0001', days: 3 }] }; });
  const text = textOf(app.$('view'));
  assert.match(text, /שלב שאינו קיים/);
  assert.ok(!/stg_/.test(text), text);
});

async function cleanApp() {
  const app = await H.boot({ clean: true });
  const view = app.$('view');
  typeInto(inputs(view).find((n) => n.attrs.type === 'text'), 'דנה כהן');
  typeInto(inputs(view).find((n) => n.attrs.maxlength === '9'), '123456782');
  click(byText(view, 'button', 'הרשמה והמשך'));
  await flush();
  return app;
}

test('A4.5: the optional permissions step has its buttons once the required steps before it are done', async () => {
  const app = await cleanApp();
  const facts = await app.VT.ui.setupGuide.loadFacts(app.VT.ui.app.ctx);
  const model = app.VT.setupSteps.computeSteps(facts);
  const buttonsOf = (m) => findAll(app.VT.ui.setupGuide.card(app.VT.ui.app.ctx, m), (n) => n.tag === 'li')[5];
  assert.strictEqual(byText(buttonsOf(model), 'button', 'הדרכה צעד אחר צעד'), undefined, 'not reached yet');
  model.steps.slice(0, 5).forEach((s) => { s.done = true; });
  model.currentId = 'version';
  assert.ok(byText(buttonsOf(model), 'button', 'הדרכה צעד אחר צעד'));
});

test('A4.6: "הקודם" stays on the earlier step although its action is already done, and "הבא" moves on', async () => {
  const app = await cleanApp();
  const T = app.VT.ui.tour;
  const title = () => textOf(findAll(app.$('tour-root'), (n) => n.tag === 'h4')[0]);
  const button = (text) => findAll(app.$('tour-root'), (n) => n.tag === 'button' && textOf(n).trim() === text)[0];
  await T.start(app.VT.ui.app.ctx, [{ title: 'א', text: '', done: () => true }, { title: 'ב', text: '', done: () => false }]);
  await flush();
  assert.strictEqual(title(), 'ב');
  click(button('הקודם'));
  await flush();
  await T.tick();
  assert.strictEqual(title(), 'א');
  click(button('הבא'));
  await flush();
  assert.strictEqual(title(), 'ב');
  T.stop('closed');
});
