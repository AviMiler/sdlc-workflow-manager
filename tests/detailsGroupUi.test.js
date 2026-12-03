// UI tests of the "פרטי גירסה" group: the fixed card in the template builder and the version structure tab (lazy creation on the first field, no selection/actions/moves), the group at the top of the version form without number, state pill or stepper step, and the access tab.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, fire, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const W = require('./helpers/permWorld.js');
const S = require('../js/core/session.js');
const E = require('../js/core/elements.js');
const ST = require('../js/model/structure.js');
const IDS = require('../js/core/ids.js');

const { bootSignedIn, bootAs, flush, click, typeInto, inputs, rowByLabel, openTemplate, hasClass: has, ofClass, btnNamed: btn, titleIn: titleOf, stageCard, fieldCard, fieldLabels, inspectorOf: inspector, savebarOf: savebar, pickType, tplPathByName } = H;

const TPL = 'חירום';
const DET = IDS.DETAILS_STAGE_ID;
const TITLE = 'פרטי גירסה';
const fakeDrag = () => ({ dataTransfer: { setData() {}, getData: () => '', effectAllowed: '', dropEffect: '' }, clientY: 0 });
const detailsCard = (app) => stageCard(app, TITLE);
const diskTpl = (app) => app.mem.peek(tplPathByName(app, TPL));

async function openBuilder() {
  const app = await bootSignedIn();
  await openTemplate(app, TPL);
  return app;
}

/** Adds a text field through the details card's "+ הוספת שדה", the palette and the inspector. */
async function addDetailsField(app, label) {
  click(btn(detailsCard(app), '+ הוספת שדה'));
  await flush();
  pickType(app, 'טקסט');
  await flush();
  typeInto(inputs(rowByLabel(inspector(app), 'שם השדה'))[0], label);
  click(btn(inspector(app), 'הוספה'));
  await flush();
}

// ---------- template builder ----------

test('builder: the details group is the first card, fixed (no number, no actions), with "+ הוספת שדה" and an outline row that only scrolls', async () => {
  const app = await openBuilder();
  const cards = ofClass(app.$('view'), 'b-stage');
  assert.strictEqual(titleOf(cards[0], 'b-stage-title'), TITLE);
  assert.ok(has(cards[0], 'b-stage-details'));
  assert.strictEqual(ofClass(cards[0], 'b-num').length, 0, 'no number');
  assert.strictEqual(ofClass(cards[0], 'b-card-actions').length, 0, 'no duplicate / hide / move');
  assert.ok(btn(cards[0], '+ הוספת שדה'));
  assert.strictEqual(ofClass(cards[1], 'b-num')[0] && textOf(ofClass(cards[1], 'b-num')[0]), '1', 'the first ordinary stage is still number 1');
  const row = ofClass(app.$('view'), 'b-outline-item')[0];
  assert.ok(has(row, 'b-outline-details'));
  assert.match(textOf(row), /פרטי גירסה/);
  assert.strictEqual(row.attrs.draggable == null || row.attrs.draggable === false, true, 'not draggable');
  click(ofClass(detailsCard(app), 'b-stage-head')[0]);
  assert.match(textOf(inspector(app)), /הגדרות תהליך/, 'clicking its head selects nothing');
  assert.strictEqual(savebar(app).hidden, true, 'nothing was created by looking');
});

test('builder: the first field added to the group creates it (fixed id, kind) on save; a second field reuses it', async () => {
  const app = await openBuilder();
  await addDetailsField(app, 'מספר פנייה');
  assert.deepStrictEqual(fieldLabels(detailsCard(app)), ['מספר פנייה']);
  assert.ok(has(fieldCard(app, 'מספר פנייה'), 'is-selected'));
  assert.match(textOf(savebar(app)), /שינויים שלא נשמרו: 2/, 'the group and its field');
  await addDetailsField(app, 'מזהה לקוח');
  click(btn(savebar(app), 'שמור'));
  await flush();
  const tpl = diskTpl(app);
  const stage = tpl.stages.find((s) => s.id === DET);
  assert.strictEqual(stage.def.kind, 'details');
  assert.strictEqual(stage.def.title, TITLE);
  assert.deepStrictEqual(stage.items.map((i) => i.def.label), ['מספר פנייה', 'מזהה לקוח']);
  assert.strictEqual(tpl.stages.filter((s) => s.def.kind === 'details').length, 1);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('builder: a field cannot be dragged into or out of the group (no drop indicator, nothing moves) and its menu offers no stage moves', async () => {
  const app = await openBuilder();
  await addDetailsField(app, 'מספר פנייה');
  click(btn(savebar(app), 'שמור'));
  await flush();
  // an ordinary field onto the group
  fire(fieldCard(app, 'מה תוקן'), 'dragstart', fakeDrag());
  const body = ofClass(detailsCard(app), 'b-stage-body')[0];
  fire(body, 'dragover', fakeDrag());
  assert.strictEqual(ofClass(body, 'b-drop-indicator').length, 0, 'not a drop target');
  fire(body, 'drop', fakeDrag());
  await flush();
  assert.deepStrictEqual(fieldLabels(detailsCard(app)), ['מספר פנייה']);
  assert.ok(fieldLabels(stageCard(app, 'אירוע ותיקון')).indexOf('מה תוקן') !== -1);
  // the group's field onto an ordinary stage
  fire(fieldCard(app, 'מספר פנייה'), 'dragstart', fakeDrag());
  const other = ofClass(stageCard(app, 'התקנה'), 'b-stage-body')[0];
  fire(other, 'dragover', fakeDrag());
  assert.strictEqual(ofClass(other, 'b-drop-indicator').length, 0);
  fire(other, 'drop', fakeDrag());
  await flush();
  assert.deepStrictEqual(fieldLabels(detailsCard(app)), ['מספר פנייה']);
  // menus
  const own = fieldCard(app, 'מספר פנייה');
  click(btn(own, 'פעולות נוספות'));
  assert.ok(findAll(own, (n) => n.attrs.role === 'menuitem').every((n) => textOf(n).indexOf('העברה לשלב') === -1), 'no move-to-stage in the group');
  const regular = fieldCard(app, 'מה תוקן');
  click(btn(regular, 'פעולות נוספות'));
  const targets = findAll(regular, (n) => n.attrs.role === 'menuitem').map((n) => textOf(n).trim()).filter((t) => t.indexOf('העברה לשלב') === 0);
  assert.ok(targets.length > 0 && targets.every((t) => t.indexOf(TITLE) === -1), 'the group is not a move target');
});

test('builder: preview mode shows the group first without a number; the stage numbers are unchanged', async () => {
  const app = await openBuilder();
  await addDetailsField(app, 'מספר פנייה');
  click(btn(app.$('view'), 'תצוגה מקדימה'));
  await flush();
  const stages = ofClass(app.$('view'), 'b-pv-stage');
  assert.strictEqual(textOf(findAll(stages[0], (n) => n.tag === 'h3')[0]), TITLE);
  assert.strictEqual(ofClass(stages[0], 'b-num').length, 0);
  assert.strictEqual(textOf(ofClass(stages[1], 'b-num')[0]), '1');
});

// ---------- version form ----------

const A1 = () => 'usr_boss0001';
const hashFor = (file) => '#/version?file=' + encodeURIComponent(file);

/** A world (enforcement off) whose version a1 has a details group with the given field labels. */
function worldWithDetails(labels) {
  const w = W.world({ enforcement: 'off' });
  Object.keys(w.versions).forEach((f) => { w.versions[f].rules.requireNoteOnOverride = false; });
  if (labels && labels.length) {
    const s = S.createSession(w.docs.a1, { actor: { id: 'usr_boss0001', name: 'x' }, now: () => '2026-12-03T10:00:00.000Z' });
    labels.forEach((l) => ST.addField(s, DET, 'text', { label: l, requirement: 'block' }, { id: 'usr_boss0001', name: 'x' }, '2026-12-03T10:00:00.000Z'));
    Object.keys(w.docs.a1).forEach((k) => delete w.docs.a1[k]);
    Object.assign(w.docs.a1, E.deepClone(s.working));
  }
  return w;
}
const openVersion = (w) => bootAs(A1(), { world: w, hash: hashFor(w.files.a1) });
const formCards = (app) => ofClass(app.$('view'), 'stage');
const steps = (app) => ofClass(app.$('view'), 'step');

test('version form: the group is the first card, collapsible, with no number, no state pill and no stepper step', async () => {
  const w = worldWithDetails(['מספר פנייה', 'הערת פתיחה']);
  const regular = w.docs.a1.stages.filter((s) => s.def.kind !== 'details');
  const app = await openVersion(w);
  const cards = formCards(app);
  assert.strictEqual(cards.length, regular.length + 1);
  assert.ok(has(cards[0], 'stage-details'));
  assert.strictEqual(textOf(findAll(cards[0], (n) => n.tag === 'h3')[0]), TITLE);
  assert.strictEqual(ofClass(cards[0], 'stage-num').length, 0);
  assert.strictEqual(ofClass(cards[0], 'state-pill').length, 0);
  assert.strictEqual(textOf(ofClass(cards[1], 'stage-num')[0]), '1', 'ordinary stages are numbered from 1');
  assert.ok(ofClass(cards[1], 'state-pill').length === 1);
  assert.strictEqual(steps(app).length, regular.length, 'the stepper has no step for the group');
  assert.ok(findAll(cards[0], (n) => n.tag === 'input' || n.tag === 'textarea').length >= 2, 'its fields are editable like any other');
  click(ofClass(cards[0], 'stage-toggle')[0]);
  assert.ok(has(formCards(app)[0], 'is-collapsed'));
  assert.match(textOf(ofClass(cards[0], 'stage-count')[0]), /0\/2/);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('version form: with no fields in the group it is not shown, and the stages are numbered as before', async () => {
  const w = worldWithDetails(null);
  const app = await openVersion(w);
  assert.strictEqual(formCards(app).filter((c) => has(c, 'stage-details')).length, 0);
  assert.strictEqual(textOf(ofClass(formCards(app)[0], 'stage-num')[0]), '1');
});

test('version form: a field added to the group in the structure tab creates it, shows it first in the form, and saves', async () => {
  const w = worldWithDetails(null);
  const app = await openVersion(w);
  click(byText(app.$('view'), 'button', 'מבנה'));
  await flush();
  assert.ok(detailsCard(app), 'the fixed card is offered in the structure tab');
  await addDetailsField(app, 'תקלה מקושרת');
  const saveBar = ofClass(app.$('view'), 'savebar').find((n) => !n.hidden);
  click(btn(saveBar, 'שמור'));
  await flush();
  const disk = app.mem.peek('versions/' + w.files.a1);
  const stage = disk.stages.find((s) => s.id === DET);
  assert.ok(stage, 'the group was saved');
  assert.strictEqual(stage.def.kind, 'details');
  assert.strictEqual(stage.items.length, 1);
  assert.ok(stage.items[0].value, 'the new field has a value element');
  assert.deepStrictEqual(app.errorToasts(), []);
  click(byText(app.$('view'), 'button', 'טופס'));
  await flush();
  assert.ok(has(formCards(app)[0], 'stage-details'));
});

test('access tab: the group is a heading row (no stage-level list, no "החל על כל שדות השלב") with its fields listed under it', async () => {
  const w = worldWithDetails(['מספר פנייה']);
  const app = await openVersion(w);
  click(byText(app.$('view'), 'button', 'אחריות וחברים'));
  await flush();
  const row = findAll(app.$('view'), (n) => n.tag === 'tr' && has(n, 'access-stage-row') && textOf(n).indexOf(TITLE) !== -1)[0];
  assert.ok(row);
  assert.strictEqual(byText(row, 'button', 'החל על כל שדות השלב'), undefined);
  assert.ok(findAll(app.$('view'), (n) => n.tag === 'tr' && textOf(n).indexOf('מספר פנייה') !== -1).length === 1);
});
