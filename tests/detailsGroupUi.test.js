// UI tests of the "פרטי גירסה" group: the fixed card in the template builder and the version structure tab (lazy creation on the first field, no selection/actions/moves), the group at the top of the version form without number and outside the stage count of the pipeline, and the team tab.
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
  H.setChecked(H.switchNamed(inspector(app), 'כל חברי הגירסה'), true);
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

test('builder: while a new field is being added to the group its outline row is highlighted (is-selected, aria-current) like a stage row, and not otherwise', async () => {
  const app = await openBuilder();
  const row = () => ofClass(app.$('view'), 'b-outline-item').find((n) => has(n, 'b-outline-details'));
  assert.ok(!has(row(), 'is-selected'));
  click(btn(detailsCard(app), '+ הוספת שדה'));
  await flush();
  pickType(app, 'טקסט');
  await flush();
  assert.ok(has(row(), 'is-selected'), 'highlighted');
  assert.strictEqual(ofClass(row(), 'b-outline-btn')[0].attrs['aria-current'], 'true');
  const others = ofClass(app.$('view'), 'b-outline-item').filter((n) => !has(n, 'b-outline-details'));
  assert.ok(others.every((n) => !has(n, 'is-selected')), 'no other row is highlighted');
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
    labels.forEach((l) => ST.addField(s, DET, 'text', { label: l, requirement: 'block', access: { performers: 'all' } }, { id: 'usr_boss0001', name: 'x' }, '2026-12-03T10:00:00.000Z'));
    Object.keys(w.docs.a1).forEach((k) => delete w.docs.a1[k]);
    Object.assign(w.docs.a1, E.deepClone(s.working));
  }
  return w;
}
const openVersion = (w) => bootAs(A1(), { world: w, hash: hashFor(w.files.a1) });
const formCards = (app) => ofClass(app.$('view'), 'stage');

const pipeSteps = (app) => ofClass(app.$('view'), 'pipe-step');

test('version form: the group is the first panel and the first pipeline step, with no number and not counted; the stages are numbered from 1', async () => {
  const w = worldWithDetails(['מספר פנייה', 'הערת פתיחה']);
  const regular = w.docs.a1.stages.filter((s) => s.def.kind !== 'details');
  const app = await openVersion(w);
  const cards = formCards(app);
  assert.strictEqual(cards.length, regular.length + 1);
  assert.ok(has(cards[0], 'stage-details'));
  assert.strictEqual(textOf(findAll(cards[0], (n) => n.tag === 'h2')[0]), TITLE);
  assert.strictEqual(ofClass(cards[0], 'stage-num').length, 0);
  assert.strictEqual(textOf(ofClass(cards[1], 'stage-num')[0]), '1', 'ordinary stages are numbered from 1');
  assert.match(textOf(ofClass(cards[1], 'stage-kicker')[0]), new RegExp('מתוך ' + regular.length + '$'));
  assert.strictEqual(pipeSteps(app).length, regular.length + 1, 'the pipeline has a step for the group, first');
  assert.match(textOf(pipeSteps(app)[0]), new RegExp('^' + TITLE));
  assert.ok(has(pipeSteps(app)[0].parent, 'is-details'));
  assert.match(textOf(ofClass(app.$('view'), 'pipe-cap')[0]), new RegExp('^0 מתוך ' + regular.length + ' שלבים'), 'the group is not counted among the stages');
  assert.ok(findAll(cards[0], (n) => n.tag === 'input' || n.tag === 'textarea').length >= 2, 'its fields are editable like any other');
  assert.match(textOf(ofClass(cards[0], 'stage-prog')[0]), /0 מתוך 2/);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('version form: with no fields in the group it is not shown, and the stages are numbered as before', async () => {
  const w = worldWithDetails(null);
  const app = await openVersion(w);
  assert.strictEqual(formCards(app).filter((c) => has(c, 'stage-details')).length, 0);
  assert.strictEqual(textOf(ofClass(formCards(app)[0], 'stage-num')[0]), '1');
  assert.strictEqual(pipeSteps(app).length, formCards(app).length);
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

test('team tab: the group is not a stage row; a position named only by one of its fields still gets a row in the team table, and "all members" fields add none', async () => {
  const w = worldWithDetails(['מספר פנייה', 'מזהה לקוח']);
  const det = w.docs.a1.stages.find((s) => s.def.kind === 'details');
  det.items[1].access.performers = ['docs'];
  const app = await openVersion(w);
  click(byText(app.$('view'), 'button', 'צוות'));
  await flush();
  const teamRows = findAll(app.$('view'), (n) => has(n, 'team-row')).map((r) => r.dataset.position);
  assert.ok(teamRows.indexOf('docs') !== -1, 'docs is a position of the version through the group field');
  assert.strictEqual(findAll(app.$('view'), (n) => textOf(n).indexOf(TITLE) !== -1 && has(n, 'team-row')).length, 0, 'the group is not a row');
});
