// Process builder UI tests (SPEC §5.3) over the fake-DOM harness: outline/canvas/inspector layout, type palette, inspector apply/cancel, menu and drag & drop moves, duplicate/hide, preview mode and the save bar.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, fire, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const { bootSignedIn, flush, click, typeInto, setSelect, setChecked, inputs, selects, rowByLabel, modalOpen, tplPathByName, openTemplate } = H;

const TPL = 'חירום';
const { hasClass: has, ofClass, btnNamed: btn, titleIn: titleOf, stageCard, fieldCard, fieldLabels, inspectorOf: inspector, savebarOf: savebar, menuItem } = H;
const errors = (root) => findAll(root, (n) => has(n, 'form-error') && !n.hidden).map(textOf).join(' ');
const diskStage = (app, title) => app.mem.peek(tplPathByName(app, TPL)).stages.find((s) => s.def.title === title);
const diskItem = (app, label) => {
  for (const s of app.mem.peek(tplPathByName(app, TPL)).stages) for (const i of s.items) if (i.def.label === label) return { stage: s, item: i };
  return null;
};
const fakeDrag = () => ({ dataTransfer: { setData() {}, getData: () => '', effectAllowed: '', dropEffect: '' }, clientY: 0 });

/** Gives the field being edited to every team member (a new value field needs performers before "הוספה"). */
const everyone = (app) => setChecked(H.switchNamed(inspector(app), 'כל חברי הגירסה'), true);

async function openBuilder() {
  const app = await bootSignedIn();
  await openTemplate(app, TPL);
  return app;
}
async function save(app) {
  click(btn(savebar(app), 'שמירה'));
  await flush();
}

test('builder layout: the outline numbers the stages with title and field count; cards show type tile, chips and a disabled preview; no selection shows process settings', async () => {
  const app = await openBuilder();
  const outline = ofClass(app.$('view'), 'b-outline-item').map((n) => textOf(n));
  assert.strictEqual(outline.length, 3);
  assert.match(outline[0], /1/);
  assert.match(outline[0], /אירוע ותיקון/);
  assert.match(outline[0], /3 שדות/);
  assert.match(outline[2], /4 שדות/);
  const card = fieldCard(app, 'מה תוקן');
  assert.ok(card, 'field card');
  assert.strictEqual(ofClass(card, 'icon-ft-textarea').length, 1);
  assert.ok(ofClass(card, 'chip').some((c) => /חובה|רשות/.test(textOf(c))), 'requirement chip');
  const preview = ofClass(card, 'b-field-preview')[0];
  const area = findAll(preview, (n) => n.tag === 'textarea')[0];
  assert.strictEqual(area.disabled, true);
  assert.match(textOf(inspector(app)), /הגדרות תהליך/);
  assert.match(textOf(inspector(app)), /שער שחרור/);
  assert.strictEqual(savebar(app).hidden, true);
});

test('add field: the palette searches the catalog, a picked type opens the inspector in add mode, validation shows inline, "הוספה" adds and save writes it', async () => {
  const app = await openBuilder();
  click(btn(stageCard(app, 'התקנה'), '+ הוספת שדה'));
  await flush();
  const palette = ofClass(app.$('modal-root'), 'type-palette')[0];
  assert.strictEqual(ofClass(palette, 'tp-tile').length, 25);
  assert.strictEqual(ofClass(palette, 'tp-label').some((n) => textOf(n).trim() === 'מסך מוטמע'), false, 'no embed type to add');
  typeInto(findAll(palette, (n) => n.tag === 'input')[0], 'אישור');
  const labels = ofClass(palette, 'tp-label').map((n) => textOf(n).trim());
  assert.ok(labels.indexOf('אישור') !== -1);
  assert.strictEqual(labels.indexOf('משימה'), -1);
  click(ofClass(palette, 'tp-tile').find((t) => titleOf(t, 'tp-label') === 'אישור'));
  await flush();
  assert.strictEqual(modalOpen(app), false);

  const insp = inspector(app);
  assert.match(textOf(insp), /שדה חדש/);
  assert.strictEqual(ofClass(insp, 'b-inspector-preview').length, 1);
  click(btn(insp, 'הוספה'));
  assert.match(errors(insp), /יש להזין שם לשדה/);
  typeInto(inputs(rowByLabel(insp, 'שם השדה'))[0], 'אישור NOC');
  click(btn(inspector(app), 'הוספה'));
  assert.match(errors(inspector(app)), /יש לבחור מי מבצע את השדה/, 'a value field needs performers');
  setChecked(H.checkboxOf(inspector(app), 'QA'), true);
  click(btn(inspector(app), 'הוספה'));
  await flush();
  assert.deepStrictEqual(fieldLabels(stageCard(app, 'התקנה')), ['מועד התקנה', 'NOC עודכן', 'Smoke', 'אישור NOC']);
  assert.ok(has(fieldCard(app, 'אישור NOC'), 'is-selected'));
  assert.strictEqual(savebar(app).hidden, false);
  assert.match(textOf(savebar(app)), /שינויים שלא נשמרו: 1/);

  await save(app);
  const saved = diskItem(app, 'אישור NOC');
  assert.strictEqual(saved.stage.def.title, 'התקנה');
  assert.strictEqual(saved.item.def.type, 'approval');
  assert.strictEqual(saved.item.def.config.requireCommentOnReject, true);
  assert.strictEqual('role' in saved.item.def.config, false, 'who approves is the performers of the field (its access element), not the config');
  assert.deepStrictEqual(saved.item.access.performers, ['qa']);
  assert.strictEqual(savebar(app).hidden, true);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('field inspector: edits of an existing field reach the session at once (no "החל" button); the save bar and Ctrl+S see them; "ביטול" restores the field as opened', async () => {
  const app = await openBuilder();
  click(fieldCard(app, 'NOC עודכן'));
  let insp = inspector(app);
  assert.strictEqual(btn(insp, 'החל'), undefined, 'no apply button for an existing field');
  assert.strictEqual(savebar(app).hidden, true);
  click(btn(rowByLabel(insp, 'דרישה'), 'רשות'));
  setChecked(H.switchNamed(insp, 'מותר לסמן "לא רלוונטי" (עם סיבה)'), true);
  assert.strictEqual(savebar(app).hidden, false, 'the save bar shows without any apply');
  assert.strictEqual(app.VT.ui.router.hasUnsaved(), true, 'the leave-guard sees it');
  assert.strictEqual(inspector(app), insp, 'the inspector is not rebuilt while editing (focus stays)');
  await save(app);
  assert.strictEqual(diskItem(app, 'NOC עודכן').item.def.requirement, 'optional');
  assert.strictEqual(diskItem(app, 'NOC עודכן').item.def.allowNA, true);

  // "ביטול" puts the field back to how it was when the inspector opened
  click(fieldCard(app, 'NOC עודכן'));
  insp = inspector(app);
  typeInto(inputs(rowByLabel(insp, 'שם השדה'))[0], 'שם חדש');
  assert.ok(fieldCard(app, 'שם חדש'), 'the canvas follows the edit');
  assert.strictEqual(app.VT.ui.router.hasUnsaved(), true);
  click(btn(insp, 'ביטול'));
  await flush();
  assert.ok(fieldCard(app, 'NOC עודכן'));
  assert.strictEqual(fieldCard(app, 'שם חדש'), undefined);
  assert.strictEqual(app.VT.ui.router.hasUnsaved(), false);
  assert.match(textOf(inspector(app)), /הגדרות תהליך/);
});

test('field inspector: an invalid intermediate value (empty name) keeps the last valid one in the session and shows the message; switching fields does not ask', async () => {
  const app = await openBuilder();
  click(fieldCard(app, 'NOC עודכן'));
  const nameInput = () => inputs(rowByLabel(inspector(app), 'שם השדה'))[0];
  typeInto(nameInput(), 'שם ראשון');
  typeInto(nameInput(), '');
  assert.match(errors(inspector(app)), /./, 'the validation message shows');
  assert.ok(fieldCard(app, 'שם ראשון'), 'the session keeps the last valid name');
  typeInto(nameInput(), 'שם שני');
  assert.strictEqual(errors(inspector(app)), '');
  assert.ok(fieldCard(app, 'שם שני'));
  click(fieldCard(app, 'Smoke'));
  await flush();
  assert.strictEqual(app.$('modal-root').children.length, 0, 'applied edits need no confirmation to switch');
  assert.strictEqual(inputs(rowByLabel(inspector(app), 'שם השדה'))[0].value, 'Smoke');
  assert.ok(fieldCard(app, 'שם שני'));
  await save(app);
  assert.ok(diskItem(app, 'שם שני'));
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('menu path: move a field up, then to another stage; the save keeps it there with def.stageId', async () => {
  const app = await openBuilder();
  click(btn(fieldCard(app, 'Smoke'), 'פעולות נוספות'));
  click(menuItem(fieldCard(app, 'Smoke'), 'הזז למעלה'));
  await flush();
  assert.deepStrictEqual(fieldLabels(stageCard(app, 'התקנה')), ['מועד התקנה', 'Smoke', 'NOC עודכן']);
  click(btn(fieldCard(app, 'Smoke'), 'פעולות נוספות'));
  click(menuItem(fieldCard(app, 'Smoke'), 'העברה לשלב "בדיעבד (תוך 48 שעות)"'));
  await flush();
  assert.deepStrictEqual(fieldLabels(stageCard(app, 'התקנה')), ['מועד התקנה', 'NOC עודכן']);
  assert.strictEqual(fieldLabels(stageCard(app, 'בדיעבד (תוך 48 שעות)')).pop(), 'Smoke');
  await save(app);
  const moved = diskItem(app, 'Smoke');
  assert.strictEqual(moved.stage.def.title, 'בדיעבד (תוך 48 שעות)');
  assert.strictEqual(moved.item.def.stageId, moved.stage.id);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('field card actions: duplicate adds a copy right after it; hide removes it from view until "הצג מוסתרים", where it can be restored', async () => {
  const app = await openBuilder();
  click(btn(fieldCard(app, 'מה תוקן'), 'שכפול'));
  await flush();
  assert.deepStrictEqual(fieldLabels(stageCard(app, 'אירוע ותיקון')), ['קישור לאירוע', 'מה תוקן', 'מה תוקן (עותק)', 'מי אישר טלפונית']);
  click(btn(fieldCard(app, 'מה תוקן'), 'הסתרה'));
  await flush();
  assert.strictEqual(fieldCard(app, 'מה תוקן'), undefined);
  setChecked(findAll(app.$('view'), (n) => n.tag === 'input' && n.attrs.role === 'switch' && textOf(n.parent).indexOf('הצג מוסתרים') !== -1)[0], true);
  await flush();
  const hidden = fieldCard(app, 'מה תוקן');
  assert.ok(ofClass(hidden, 'chip').some((c) => textOf(c) === 'מוסתר'));
  click(btn(hidden, 'שחזור'));
  await flush();
  await save(app);
  assert.strictEqual(diskItem(app, 'מה תוקן').item.def.hidden, false);
  const copy = diskItem(app, 'מה תוקן (עותק)').item;
  assert.notStrictEqual(copy.id, diskItem(app, 'מה תוקן').item.id);
  assert.strictEqual(copy.def.rev, 1);
});

test('drag and drop: a field dropped on another stage lands at its end; a stage dropped in the outline is reordered', async () => {
  const app = await openBuilder();
  fire(fieldCard(app, 'מה תוקן'), 'dragstart', fakeDrag());
  const body = ofClass(stageCard(app, 'התקנה'), 'b-stage-body')[0];
  fire(body, 'dragover', fakeDrag());
  assert.strictEqual(ofClass(body, 'b-drop-indicator').length, 1, 'drop indicator shown');
  fire(body, 'drop', fakeDrag());
  await flush();
  assert.deepStrictEqual(fieldLabels(stageCard(app, 'התקנה')), ['מועד התקנה', 'NOC עודכן', 'Smoke', 'מה תוקן']);
  assert.strictEqual(ofClass(app.$('view'), 'b-drop-indicator').length, 0);

  const first = ofClass(app.$('view'), 'b-outline-item')[0];
  fire(first, 'dragstart', fakeDrag());
  const list = ofClass(app.$('view'), 'b-outline-list')[0];
  fire(list, 'dragover', fakeDrag());
  fire(list, 'drop', fakeDrag());
  await flush();
  assert.deepStrictEqual(ofClass(app.$('view'), 'b-stage').map((s) => titleOf(s, 'b-stage-title')), ['התקנה', 'בדיעבד (תוך 48 שעות)', 'אירוע ותיקון']);
  await save(app);
  assert.strictEqual(diskItem(app, 'מה תוקן').stage.def.title, 'התקנה');
  assert.ok(diskStage(app, 'אירוע ותיקון').def.order > diskStage(app, 'בדיעבד (תוך 48 שעות)').def.order);
});

test('stages: "+ שלב" opens the stage inspector in add mode with a required title; "שכפול שלב" copies the stage with its fields', async () => {
  const app = await openBuilder();
  click(btn(app.$('view'), '+ שלב'));
  await flush();
  let insp = inspector(app);
  assert.match(textOf(insp), /שלב חדש/);
  click(btn(insp, 'הוספה'));
  assert.match(errors(insp), /יש להזין שם לשלב/);
  typeInto(inputs(rowByLabel(insp, 'שם השלב'))[0], 'אימות');
  click(btn(insp, 'הוספה'));
  await flush();
  assert.strictEqual(ofClass(app.$('view'), 'b-outline-item').length, 4, 'four stages');
  assert.ok(stageCard(app, 'אימות'));
  insp = inspector(app);
  assert.strictEqual(inputs(rowByLabel(insp, 'שם השלב'))[0].value, 'אימות');

  click(btn(stageCard(app, 'התקנה'), 'שכפול שלב'));
  await flush();
  assert.deepStrictEqual(fieldLabels(stageCard(app, 'התקנה (עותק)')), ['מועד התקנה', 'NOC עודכן', 'Smoke']);
  await save(app);
  assert.strictEqual(diskStage(app, 'התקנה (עותק)').items.length, 3);
  assert.ok(diskStage(app, 'אימות'));
});

test('preview mode shows the process as a filler sees it (live editors, no builder controls) and nothing becomes unsaved', async () => {
  const app = await openBuilder();
  click(btn(app.$('view'), 'תצוגה מקדימה'));
  await flush();
  const prev = ofClass(app.$('view'), 'b-preview-process')[0];
  assert.ok(prev, 'preview shown');
  assert.strictEqual(ofClass(app.$('view'), 'b-canvas').length, 0);
  assert.strictEqual(btn(app.$('view'), '+ הוספת שדה'), undefined);
  assert.match(textOf(prev), /מה תוקן/);
  const area = findAll(prev, (n) => n.tag === 'textarea')[0];
  assert.notStrictEqual(area.disabled, true, 'live editor');
  typeInto(area, 'ניסיון');
  assert.strictEqual(app.VT.ui.router.hasUnsaved(), false);
  click(btn(app.$('view'), 'עריכה'));
  await flush();
  assert.ok(stageCard(app, 'התקנה'));
});

test('save bar: "ביטול" asks, then discards every unsaved change', async () => {
  const app = await openBuilder();
  click(btn(fieldCard(app, 'Smoke'), 'הסתרה'));
  await flush();
  assert.match(textOf(savebar(app)), /שינויים שלא נשמרו: 1/);
  click(btn(savebar(app), 'ביטול'));
  await flush();
  click(btn(app.$('modal-root'), 'ביטול השינויים'));
  await flush();
  assert.ok(fieldCard(app, 'Smoke'));
  assert.strictEqual(savebar(app).hidden, true);
  assert.strictEqual(app.VT.ui.router.hasUnsaved(), false);
});

test('drop position: a slot among the shown cards maps to the index among all siblings, hidden ones included', async () => {
  const app = await bootSignedIn();
  const K = app.VT.ui.builderKit;
  assert.strictEqual(K.slotToIndex(['a', 'h', 'b', 'c'], ['a', 'b', 'c'], 1, 'c'), 2);
  assert.strictEqual(K.slotToIndex(['a', 'h', 'b', 'c'], ['a', 'b', 'c'], 0, 'c'), 0);
  assert.strictEqual(K.slotToIndex(['a', 'b'], ['a', 'b'], 2, 'x'), 2);
  assert.strictEqual(K.slotToIndex(['a', 'b', 'c'], ['a', 'b', 'c'], 3, 'a'), 2);
});

/** Another user changes a field's definition on disk while the builder is open. */
async function otherEditsField(app, label, partial) {
  const S = require('../js/core/session.js');
  const STO = require('../js/core/storage.js');
  const p = tplPathByName(app, TPL);
  const theirs = S.createSession(app.mem.peek(p), { actor: { id: 'usr_other001', name: 'משה אחר' } });
  theirs.patch('item:' + diskItem(app, label).item.id + '.def', partial, 'שינוי של משה');
  assert.strictEqual((await STO.createStorage(app.mem).save(p, { base: theirs.base, dirty: theirs.dirty, actor: { id: 'usr_other001', name: 'משה אחר' } })).status, 'saved');
}

test('after a save brings in another user\'s change to the selected field, a clean draft is reloaded; a dirty one keeps my text and warns, with "טען מחדש"', async () => {
  const app = await openBuilder();
  click(fieldCard(app, 'NOC עודכן'));
  await otherEditsField(app, 'NOC עודכן', { help: 'עזרה של משה' });
  click(btn(fieldCard(app, 'Smoke'), 'הסתרה'));
  await save(app);
  assert.strictEqual(findAll(rowByLabel(inspector(app), 'הסבר'), (n) => n.tag === 'textarea')[0].value, 'עזרה של משה');

  typeInto(inputs(rowByLabel(inspector(app), 'שם השדה'))[0], ''); // an invalid edit is the only draft that is not in the session
  await otherEditsField(app, 'NOC עודכן', { help: 'עזרה שנייה' });
  click(btn(fieldCard(app, 'מה תוקן'), 'הסתרה'));
  await save(app);
  assert.strictEqual(inputs(rowByLabel(inspector(app), 'שם השדה'))[0].value, '');
  assert.match(textOf(inspector(app)), /השדה עודכן בינתיים על ידי אחר/);
  click(btn(inspector(app), 'טען מחדש'));
  assert.strictEqual(inputs(rowByLabel(inspector(app), 'שם השדה'))[0].value, 'NOC עודכן');
  assert.strictEqual(findAll(rowByLabel(inspector(app), 'הסבר'), (n) => n.tag === 'textarea')[0].value, 'עזרה שנייה');
  assert.doesNotMatch(textOf(inspector(app)), /השדה עודכן בינתיים/);
});

test('hiding the selected field clears the selection back to the process settings', async () => {
  const app = await openBuilder();
  click(fieldCard(app, 'Smoke'));
  click(btn(fieldCard(app, 'Smoke'), 'הסתרה'));
  await flush();
  assert.match(textOf(inspector(app)), /הגדרות תהליך/);
});

test('duplicating another field while the inspector holds an unapplied (invalid) edit asks first; "המשך עריכה" keeps the draft', async () => {
  const app = await openBuilder();
  click(fieldCard(app, 'NOC עודכן'));
  typeInto(inputs(rowByLabel(inspector(app), 'שם השדה'))[0], '');
  click(btn(fieldCard(app, 'Smoke'), 'שכפול'));
  await flush();
  assert.match(textOf(app.$('modal-root')), /שינויים שלא הוחלו/);
  click(btn(app.$('modal-root'), 'המשך עריכה'));
  await flush();
  assert.strictEqual(inputs(rowByLabel(inspector(app), 'שם השדה'))[0].value, '');
});

test('a new field keeps "הוספה" and an unadded draft asks before switching; the stage inspector auto-applies too', async () => {
  const app = await openBuilder();
  click(btn(stageCard(app, 'התקנה'), '+ הוספת שדה'));
  await flush();
  H.pickType(app, 'טקסט');
  await flush();
  assert.ok(btn(inspector(app), 'הוספה'));
  typeInto(inputs(rowByLabel(inspector(app), 'שם השדה'))[0], 'טיוטה');
  assert.strictEqual(app.VT.ui.router.hasUnsaved(), false, 'a new field is not in the session before "הוספה"');
  click(btn(inspector(app), 'ביטול'));
  await flush();
  click(btn(stageCard(app, 'התקנה'), 'עריכת שלב'));
  await flush();
  const insp = inspector(app);
  assert.strictEqual(btn(insp, 'החל'), undefined);
  typeInto(inputs(rowByLabel(insp, 'שם השלב'))[0], 'התקנה חדשה');
  assert.ok(stageCard(app, 'התקנה חדשה'));
  assert.strictEqual(savebar(app).hidden, false);
  typeInto(inputs(rowByLabel(inspector(app), 'שם השלב'))[0], '   ');
  assert.match(errors(inspector(app)), /שם לשלב/);
  assert.ok(stageCard(app, 'התקנה חדשה'), 'the empty title is not written');
  click(btn(inspector(app), 'ביטול'));
  await flush();
  assert.ok(stageCard(app, 'התקנה'));
  assert.strictEqual(app.VT.ui.router.hasUnsaved(), false);
});

// ---------- dynamic list types ----------
const palette = (app) => ofClass(app.$('modal-root'), 'type-palette')[0];

test('palette groups the eight list types under "רשימות"; a list_table is added with columns from the "הגדרות סוג" tab, validated, and saved with col_ ids', async () => {
  const app = await openBuilder();
  click(btn(stageCard(app, 'התקנה'), '+ הוספת שדה'));
  await flush();
  assert.ok(ofClass(palette(app), 'tp-group-title').some((n) => textOf(n).trim() === 'רשימות'));
  assert.strictEqual(ofClass(palette(app), 'ft-group-lists').length, 8);
  click(ofClass(palette(app), 'tp-tile').find((t) => titleOf(t, 'tp-label') === 'טבלה דינמית'));
  await flush();

  const insp = inspector(app);
  typeInto(inputs(rowByLabel(insp, 'שם השדה'))[0], 'שירותים מושפעים');
  everyone(app);
  click(btn(insp, 'הוספה'));
  assert.match(errors(insp), /בטבלה חייבת להיות לפחות עמודה אחת/);
  click(byText(insp, 'button', 'הגדרות סוג'));
  click(byText(insp, 'button', '+ עמודה'));
  click(btn(inspector(app), 'הוספה'));
  assert.match(errors(inspector(app)), /לכל עמודה חייב להיות שם/, 'a column with no name is not accepted');
  const colName = findAll(inspector(app), (n) => n.tag === 'input' && n.attrs['aria-label'] === 'שם העמודה')[0];
  typeInto(colName, 'שירות');
  click(btn(inspector(app), 'הוספה'));
  await flush();
  assert.deepStrictEqual(fieldLabels(stageCard(app, 'התקנה')).slice(-1), ['שירותים מושפעים']);
  await save(app);
  const cfg = diskItem(app, 'שירותים מושפעים').item.def.config;
  assert.strictEqual(cfg.minRows, 1);
  assert.strictEqual(cfg.allowNoContent, false);
  assert.strictEqual(cfg.columns.length, 1);
  assert.match(cfg.columns[0].id, /^col_[a-z0-9]{8}$/);
  assert.strictEqual(cfg.columns[0].label, 'שירות');
  assert.strictEqual(diskItem(app, 'שירותים מושפעים').item.value, undefined, 'a template field carries no rows');
});

test('once a list_table is saved, its column kind is locked and removing the column hides it', async () => {
  const app = await openBuilder();
  click(btn(stageCard(app, 'התקנה'), '+ הוספת שדה'));
  await flush();
  click(ofClass(palette(app), 'tp-tile').find((t) => titleOf(t, 'tp-label') === 'טבלה דינמית'));
  await flush();
  typeInto(inputs(rowByLabel(inspector(app), 'שם השדה'))[0], 'טבלה');
  everyone(app);
  click(byText(inspector(app), 'button', 'הגדרות סוג'));
  click(byText(inspector(app), 'button', '+ עמודה'));
  typeInto(findAll(inspector(app), (n) => n.tag === 'input' && n.attrs['aria-label'] === 'שם העמודה')[0], 'שירות');
  click(byText(inspector(app), 'button', '+ עמודה'));
  typeInto(findAll(inspector(app), (n) => n.tag === 'input' && n.attrs['aria-label'] === 'שם העמודה')[1], 'כמות');
  click(btn(inspector(app), 'הוספה'));
  await flush();
  await save(app);
  click(fieldCard(app, 'טבלה'));
  await flush();
  click(byText(inspector(app), 'button', 'הגדרות סוג'));
  const rows = ofClass(inspector(app), 'col-row');
  assert.strictEqual(rows.length, 2);
  assert.strictEqual(findAll(rows[0], (n) => n.tag === 'select')[0].disabled, true);
  click(byText(rows[1], 'button', 'הסרה'));
  assert.strictEqual(ofClass(inspector(app), 'col-row')[1].className.indexOf('is-hidden') !== -1, true);
  await flush();
  await save(app);
  const cols = diskItem(app, 'טבלה').item.def.config.columns;
  assert.strictEqual(cols.length, 2, 'the removed column is kept, hidden');
  assert.strictEqual(cols[1].hidden, true);
});

test('the field preview renders the real list editor for each of the eight types (no "no preview" fallback)', async () => {
  const app = await openBuilder();
  const PV = app.VT.ui.builderPreview;
  const cols = [{ id: 'col_aaaaaaaa', label: 'שירות', kind: 'text', hidden: false }];
  app.VT.listTypes.LIST_TYPES.forEach((type) => {
    const config = Object.assign(app.VT.listTypes.defaultConfig(type), type === 'list_table' ? { columns: cols } : {});
    const el = PV.fieldPreview({ type, label: 'x', config }, app.ctx || app.VT.ui.app.ctx, { live: true });
    assert.strictEqual(ofClass(el, 'list-widget').length, 1, type);
    assert.doesNotMatch(textOf(el), /אין תצוגה מקדימה/, type);
  });
});

test('in a live preview a list row can be added and edited, and nothing becomes unsaved', async () => {
  const app = await openBuilder();
  const el = app.VT.ui.builderPreview.fieldPreview({ type: 'list_kv', label: 'x', config: app.VT.listTypes.defaultConfig('list_kv') }, app.VT.ui.app.ctx, { live: true });
  click(byText(el, 'button', '+ הוספת שורה'));
  assert.strictEqual(ofClass(el, 'lw-row').length, 1);
  typeInto(inputs(ofClass(el, 'lw-row')[0])[0], 'DB');
  assert.match(textOf(ofClass(el, 'lw-count')[0]), /שורה אחת/);
  assert.strictEqual(savebar(app).hidden, true);
});
