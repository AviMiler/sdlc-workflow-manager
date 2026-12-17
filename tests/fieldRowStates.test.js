// Tests of js/ui/fieldRow.js states: a field that is locked and then opens again keeps the value typed before the lock, and the "לא רלוונטי" switch is never offered on a slotted field (go/no-go, approval of kind "all").
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const E = require('../js/core/elements.js');
const { makeVersionDoc, item, DANA, T0 } = require('./helpers/fixtures.js');

const VFILE = 'ver_rowstates.json';
const withValue = (it, value) => { it.value = E.newElement(Object.assign({ data: {}, na: null }, value), DANA, T0); return it; };

async function open(items) {
  const app = await H.bootSignedIn();
  app.win.setTimeout = () => 0;
  const doc = makeVersionDoc();
  doc.stages[0].items = items;
  app.mem.put('versions/' + VFILE, JSON.stringify(doc));
  await app.VT.ui.app.ctx.nav('version', { file: VFILE });
  await H.flush();
  return app;
}
const rowOf = (app, label) => findAll(app.$('view'), (n) => /(^| )field-row( |$)/.test(n.className) && textOf(n).indexOf(label) !== -1 && n.tag === 'div')[0];
const textInput = (row) => H.inputs(row).find((n) => n.attrs.type === 'text');
const checkbox = (row) => H.inputs(row).find((n) => n.attrs.type === 'checkbox');
const naSwitch = (row) => findAll(row, (n) => n.tag === 'label' && textOf(n).trim() === 'לא רלוונטי');

test('a field locked by a dependency and opened again shows the value the user had typed before it locked', async () => {
  const app = await open([
    withValue(item('itm_task0001', 'task', 'משימה ראשונה'), { data: { done: true } }),
    withValue(item('itm_text0001', 'text', 'שדה תלוי', { dependsOn: [{ itemId: 'itm_task0001', mode: 'block' }] }), {})
  ]);
  assert.ok(textInput(rowOf(app, 'שדה תלוי')), 'open: the dependency is done');
  H.typeInto(textInput(rowOf(app, 'שדה תלוי')), 'הערה שהוקלדה');
  H.setChecked(checkbox(rowOf(app, 'משימה ראשונה')), false);
  assert.strictEqual(textInput(rowOf(app, 'שדה תלוי')), undefined, 'locked: plain data, no input');
  assert.match(textOf(rowOf(app, 'שדה תלוי')), /הערה שהוקלדה/, 'the typed value is still shown');
  H.setChecked(checkbox(rowOf(app, 'משימה ראשונה')), true);
  const again = textInput(rowOf(app, 'שדה תלוי'));
  assert.ok(again, 'open again');
  assert.strictEqual(again.value, 'הערה שהוקלדה', 'the editor shows what was typed');
  assert.strictEqual(app.VT.ui.router.hasUnsaved(), true, 'and it is still an unsaved edit');
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('the "לא רלוונטי" switch is offered on a plain field but never on a slotted one (go/no-go, approval of kind "all")', async () => {
  const app = await open([
    item('itm_text0001', 'text', 'שדה רגיל', { allowNA: true }),
    item('itm_appr0001', 'approval', 'אישור יחיד', { allowNA: true, performers: ['qa'] }),
    item('itm_gng00001', 'gonogo', 'החלטה', { allowNA: true, performers: ['qa', 'dev'] }),
    item('itm_appr0002', 'approval', 'אישור לכל התפקידים', { allowNA: true, performers: ['qa', 'dev'], config: { approvalMode: 'all' } })
  ]);
  assert.strictEqual(naSwitch(rowOf(app, 'שדה רגיל')).length, 1, 'plain field');
  assert.strictEqual(naSwitch(rowOf(app, 'אישור יחיד')).length, 1, 'approval of kind "any" is not slotted');
  assert.strictEqual(naSwitch(rowOf(app, 'החלטה')).length, 0, 'go/no-go');
  assert.strictEqual(naSwitch(rowOf(app, 'אישור לכל התפקידים')).length, 0, 'approval of kind "all"');
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('"לא רלוונטי" on: the cue says the task counts only once a reason is typed, and it goes away with the reason; no reason keeps its fixed slot while hidden', async () => {
  const app = await open([item('itm_text0001', 'text', 'שדה רגיל', { allowNA: true })]);
  const row = rowOf(app, 'שדה רגיל');
  const cue = () => findAll(row, (n) => /(^| )na-cue( |$)/.test(n.className))[0];
  assert.ok(cue().hidden, 'off: no cue');
  H.setChecked(checkbox(row), true);
  assert.strictEqual(cue().hidden, false, 'on, no reason: the cue is shown');
  assert.match(textOf(cue()), /רק אחרי שתוזן סיבה/);
  H.typeInto(findAll(row, (n) => n.tag === 'input' && n.attrs['aria-label'] === 'סיבת "לא רלוונטי"')[0], 'אין צורך');
  assert.strictEqual(cue().hidden, true, 'a reason typed: the cue is gone');
  assert.deepStrictEqual(app.errorToasts(), []);
});
