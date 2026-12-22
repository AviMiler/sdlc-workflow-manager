// Edits that would introduce a dependency deadlock (field move, optional to required, unhide, duplicate) are refused in the model and in the process builder; a file that already has a cycle stays editable and fixable.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, fire, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const S = require('../js/core/session.js');
const T = require('../js/model/templates.js');
const ST = require('../js/model/structure.js');
const DC = require('../js/model/dependencyCycles.js');
const V = require('../js/model/versions.js');

const { bootSignedIn, flush, click, inputs, rowByLabel, tplPathByName, openTemplate, hasClass: has, ofClass, btnNamed: btn, stageCard, fieldCard, fieldLabels, inspectorOf: inspector, pickMenu } = H;
const DANA = { id: 'usr_dana0001', name: 'דנה' };
const T0 = '2026-11-30T09:00:00.000Z';
const onOne = [{ itemId: 'itm_one00001', mode: 'block' }];

/** Stage א depends on stage ב; stage ג holds a field waiting for א's field: bringing such a wait into ב closes a mixed cycle. */
function waiting(two) {
  const tpl = T.newTemplate({ name: 'בדיקה' }, DANA, T0, { id: 'tpl_test0001' });
  const stage = (id, title, order, items, props) => {
    const s = T.newStage(Object.assign({ title, order }, props), DANA, T0, { id });
    items.forEach(([itemId, label, extra], k) => s.items.push(T.newItem('task', Object.assign({ label, order: (k + 1) * 10, requirement: 'block' }, extra), DANA, T0, { id: itemId })));
    return s;
  };
  tpl.stages.push(
    stage('stg_aaaaaaaa', 'א', 10, [['itm_one00001', 'אחד']], { dependsOn: [{ stageId: 'stg_bbbbbbbb', mode: 'block' }] }),
    stage('stg_bbbbbbbb', 'ב', 20, [['itm_two00001', 'שתיים', two], ['itm_opt00001', 'רשות', { requirement: 'optional', dependsOn: onOne }], ['itm_hid00001', 'מוסתר', { hidden: true, dependsOn: onOne }]]),
    stage('stg_cccccccc', 'ג', 30, [['itm_three001', 'שלוש', { dependsOn: onOne }], ['itm_four0001', 'ארבע']]));
  return tpl;
}
const cyclic = () => waiting({ dependsOn: [{ itemId: 'itm_one00001', mode: 'warn' }] });
const refusal = (doc, edit) => DC.refusal(S.createSession(doc, { actor: DANA }), edit);
const move = (id, stageId) => (s) => ST.moveFieldToStage(s, id, stageId, 0);
const patch = (id, partial) => (s) => ST.patchDef(s, 'item', id, partial);

test('deadlock guard: moving a field, making it required, unhiding and duplicating are refused when they close a mixed cycle, and name the fields', () => {
  assert.match(refusal(waiting(), move('itm_three001', 'stg_bbbbbbbb')), /מעגל תלויות.*"ב › שלוש"/);
  assert.match(refusal(waiting(), patch('itm_opt00001', { requirement: 'warn' })), /"ב › רשות"/);
  assert.match(refusal(waiting(), (s) => ST.setHidden(s, 'item', 'itm_hid00001', false)), /"ב › מוסתר"/);
  assert.match(refusal(waiting(), (s) => ST.duplicateField(s, 'itm_hid00001', DANA, T0)), /\(עותק\)/);
  const hiddenStage = waiting({ dependsOn: onOne });
  hiddenStage.stages[1].def.hidden = true;
  assert.match(refusal(hiddenStage, (s) => ST.setHidden(s, 'stage', 'stg_bbbbbbbb', false)), /מעגל תלויות/);
});

test('deadlock guard: edits that close no cycle pass (an unrelated field moved in, an optional field kept optional, a stage duplicated, the waiting stage hidden first)', () => {
  assert.strictEqual(refusal(waiting(), move('itm_four0001', 'stg_bbbbbbbb')), null);
  assert.strictEqual(refusal(waiting(), patch('itm_opt00001', { label: 'x' })), null);
  assert.strictEqual(refusal(waiting(), (s) => ST.duplicateStage(s, 'stg_bbbbbbbb', DANA, T0)), null);
  assert.strictEqual(refusal(waiting(), (s) => { ST.setHidden(s, 'stage', 'stg_aaaaaaaa', true); patch('itm_opt00001', { requirement: 'block' })(s); }), null);
});

test('deadlock guard: a file that already has a cycle allows unrelated edits, additions to it and fixes, and refuses only what spreads it', () => {
  assert.strictEqual(refusal(cyclic(), patch('itm_one00001', { label: 'x' })), null);
  assert.strictEqual(refusal(cyclic(), (s) => ST.addField(s, 'stg_bbbbbbbb', 'task', { label: 'חדש' }, DANA, T0)), null);
  assert.strictEqual(refusal(cyclic(), patch('itm_opt00001', { requirement: 'block' })), null, 'it was already waiting on the cycle');
  assert.strictEqual(refusal(cyclic(), move('itm_two00001', 'stg_cccccccc')), null, 'the fix');
  assert.match(refusal(cyclic(), move('itm_four0001', 'stg_aaaaaaaa')), /"א › ארבע"/);
  assert.match(refusal(cyclic(), patch('itm_three001', { dependsOn: [{ itemId: 'itm_three001', mode: 'block' }] })), /"ג › שלוש"/, 'a second cycle');
});

// ---------- pull from template ----------
/** A version of a two-stage template in which stage א was then made to wait for stage ב, and the template after it grew fields in ב (and one more stage). */
function grown() {
  const task = (id, label, extra) => T.newItem('task', Object.assign({ label, requirement: 'block', access: { performers: ['qa'] } }, extra), DANA, T0, { id });
  const tpl = T.newTemplate({ name: 'בדיקה' }, DANA, T0, { id: 'tpl_test0001' });
  const a = T.newStage({ title: 'א', order: 10 }, DANA, T0, { id: 'stg_aaaaaaaa' });
  const b = T.newStage({ title: 'ב', order: 20 }, DANA, T0, { id: 'stg_bbbbbbbb' });
  a.items.push(task('itm_one00001', 'אחד', { order: 10 }));
  b.items.push(task('itm_two00001', 'שתיים', { order: 10 }));
  tpl.stages.push(a, b);
  const version = V.createVersionFromTemplate(tpl, { name: 'ג', versionNumber: '1', productId: 'prd_test0001' }, DANA, T0);
  version.stages[0].def.dependsOn = [{ stageId: 'stg_bbbbbbbb', mode: 'block' }];
  const next = JSON.parse(JSON.stringify(tpl));
  const onOne = [{ itemId: 'itm_one00001', mode: 'block' }];
  next.stages[1].items.push(task('itm_loop0001', 'סוגר מעגל', { order: 20, dependsOn: onOne }), task('itm_after001', 'אחרי', { order: 30, dependsOn: [{ itemId: 'itm_loop0001', mode: 'block' }] }),
    task('itm_free0001', 'רשות', { order: 40, requirement: 'optional', dependsOn: onOne }));
  const c = T.newStage({ title: 'ג', order: 30 }, DANA, T0, { id: 'stg_cccccccc' });
  c.items.push(task('itm_new00001', 'בשלב חדש', { order: 10, dependsOn: onOne }));
  next.stages.push(c);
  return { version, next };
}
const PULL_ALL = { stageIds: ['stg_cccccccc'], itemIds: ['itm_loop0001', 'itm_after001', 'itm_free0001', 'itm_new00001'] };

test('pull: a field that would close a mixed cycle is skipped with reason dependency-cycle, the rest is added and no cycle remains', () => {
  const { version, next } = grown();
  const session = S.createSession(version, { actor: DANA });
  const res = V.applyPull(session, next, PULL_ALL, DANA, T0);
  assert.deepStrictEqual(res.skipped, [{ id: 'itm_loop0001', reason: 'dependency-cycle' }]);
  assert.deepStrictEqual(res.addedStages, ['stg_cccccccc']);
  assert.deepStrictEqual(res.addedItems, ['itm_new00001', 'itm_after001', 'itm_free0001']);
  assert.strictEqual(session.dirty['item:itm_loop0001'], undefined);
  assert.deepStrictEqual(DC.newDeadlock(version, session.working), []);
});

test('pull: a file that already has a cycle still takes new fields', () => {
  const { version, next } = grown();
  const b = version.stages[1];
  b.items[0].def.dependsOn = [{ itemId: 'itm_one00001', mode: 'block' }];
  const res = V.applyPull(S.createSession(version, { actor: DANA }), next, { itemIds: ['itm_loop0001'] }, DANA, T0);
  assert.deepStrictEqual(res.addedItems, ['itm_loop0001']);
});

// ---------- the process builder ----------
const TPL = 'חירום';
const [FIRST, SECOND, THIRD] = ['אירוע ותיקון', 'התקנה', 'בדיעבד (תוך 48 שעות)'];
const disk = (app) => app.mem.peek(tplPathByName(app, TPL));
const fakeDrag = () => ({ dataTransfer: { setData() {}, getData: () => '', effectAllowed: '', dropEffect: '' }, clientY: 0 });

/** The first stage waits for the second; a field of the third waits for the first stage's field; the second holds an optional field and a hidden one that wait for it too. */
function setup(doc) {
  const [a, b, c] = doc.stages;
  doc.stages.forEach((s) => { s.def.dependsOn = []; });
  a.def.dependsOn = [{ stageId: b.id, mode: 'block' }];
  doc.stages.forEach((s) => s.items.forEach((i) => { i.def.requirement = 'warn'; i.def.dependsOn = []; }));
  const wait = [{ itemId: a.items[0].id, mode: 'block' }];
  c.items[0].def.dependsOn = wait;
  Object.assign(b.items[1].def, { requirement: 'optional', dependsOn: wait });
  Object.assign(b.items[2].def, { hidden: true, dependsOn: wait });
}

async function openBuilder() {
  const app = await bootSignedIn();
  const path = tplPathByName(app, TPL);
  const doc = app.mem.peek(path);
  setup(doc);
  app.mem.put(path, JSON.stringify(doc));
  await openTemplate(app, TPL);
  return app;
}
const labelOf = (app, stage, k) => disk(app).stages[stage].items[k].def.label;
const refused = (app) => app.errorToasts().filter((t) => /מעגל תלויות/.test(t));
const unchanged = (app) => assert.ok(ofClass(app.$('view'), 'savebar').filter((n) => !has(n, 'savebar-inline')).every((n) => n.hidden), 'nothing became dirty');

test('builder: a move that would close a cycle is refused from the field menu, by dragging onto a stage and onto the outline', async () => {
  const app = await openBuilder();
  const name = labelOf(app, 2, 0);
  const before = fieldLabels(stageCard(app, THIRD));
  pickMenu(fieldCard(app, name), 'פעולות נוספות', 'העברה לשלב "' + SECOND + '"');
  await flush();
  assert.strictEqual(refused(app).length, 1, app.errorToasts().join('|'));
  assert.ok(refused(app)[0].indexOf(name) !== -1, 'names the field');

  fire(fieldCard(app, name), 'dragstart', fakeDrag());
  const body = ofClass(stageCard(app, SECOND), 'b-stage-body')[0];
  fire(body, 'dragover', fakeDrag());
  fire(body, 'drop', fakeDrag());
  await flush();
  fire(fieldCard(app, name), 'dragstart', fakeDrag());
  const row = ofClass(app.$('view'), 'b-outline-item')[1];
  fire(row, 'dragover', fakeDrag());
  fire(row, 'drop', fakeDrag());
  await flush();
  assert.strictEqual(refused(app).length, 3);
  assert.deepStrictEqual(fieldLabels(stageCard(app, THIRD)), before);
  unchanged(app);
});

test('builder: unhiding a field that would close a cycle is refused', async () => {
  const app = await openBuilder();
  const name = labelOf(app, 1, 2);
  H.setChecked(H.switchNamed(app.$('view'), 'הצג מוסתרים'), true);
  await flush();
  click(btn(fieldCard(app, name), 'שחזור'));
  await flush();
  assert.strictEqual(refused(app).length, 1, app.errorToasts().join('|'));
  unchanged(app);
});

test('builder: changing an optional field to required in the inspector is refused inline and not applied', async () => {
  const app = await openBuilder();
  const name = labelOf(app, 1, 1);
  click(fieldCard(app, name));
  click(byText(rowByLabel(inspector(app), 'דרישה'), 'button', 'חובה עם אזהרה'));
  await flush();
  const errors = findAll(inspector(app), (n) => has(n, 'form-error') && !n.hidden).map(textOf).join(' ');
  assert.match(errors, /מעגל תלויות/);
  unchanged(app);
});

test('builder: a new field is offered a dependency by the requirement chosen for it, and adding it as required is then refused', async () => {
  const app = await openBuilder();
  const waiter = labelOf(app, 0, 0);
  click(btn(stageCard(app, SECOND), '+ הוספת שדה'));
  await flush();
  H.pickType(app, 'משימה');
  await flush();
  const offered = () => findAll(ofClass(inspector(app), 'deps-editor')[0], (n) => n.tag === 'label').map((n) => textOf(n).trim());
  assert.ok(offered().indexOf(FIRST + ' › ' + waiter) === -1, 'a counted new field: the stage would wait for itself');
  click(byText(rowByLabel(inspector(app), 'דרישה'), 'button', 'רשות'));
  assert.ok(offered().indexOf(FIRST + ' › ' + waiter) !== -1, offered().join('|'));
  H.typeInto(inputs(rowByLabel(inspector(app), 'שם השדה'))[0], 'חדש');
  H.setChecked(findAll(findAll(ofClass(inspector(app), 'deps-editor')[0], (n) => n.tag === 'label' && textOf(n).trim() === FIRST + ' › ' + waiter)[0], (n) => n.tag === 'input')[0], true);
  click(byText(rowByLabel(inspector(app), 'דרישה'), 'button', 'חובה עם אזהרה'));
  click(btn(inspector(app), 'הוספה'));
  await flush();
  assert.match(findAll(inspector(app), (n) => has(n, 'form-error') && !n.hidden).map(textOf).join(' '), /מעגל תלויות/);
  assert.strictEqual(fieldCard(app, 'חדש'), undefined);
  unchanged(app);
});
