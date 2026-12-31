// Tests of the who/when line of a decision card: an unsaved approval / vote never shows the by/at of the element's previous write.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const E = require('../js/core/elements.js');
const { makeVersionDoc, item, T0 } = require('./helpers/fixtures.js');

const VFILE = 'ver_stamps.json';
const OTHER = { id: 'usr_other001', name: 'משה כותב' };
const withValue = (it, value, entries) => {
  it.value = E.newElement(Object.assign({ data: {}, na: null }, value), OTHER, T0);
  if (entries) it.value.entries = entries;
  return it;
};

async function open(items) {
  const app = await H.bootSignedIn();
  app.win.setTimeout = () => 0;
  const doc = makeVersionDoc();
  doc.stages[0].items = items;
  doc.team['qa:' + app.VT.ui.app.ctx.user.id] = E.newElement({ hidden: false }, OTHER, T0);
  app.mem.put('versions/' + VFILE, JSON.stringify(doc));
  await app.VT.ui.app.ctx.nav('version', { file: VFILE });
  await H.flush();
  return app;
}
const rowOf = (app, label) => findAll(app.$('view'), (n) => /(^| )field-row( |$)/.test(n.className) && textOf(n).indexOf(label) !== -1 && n.tag === 'div')[0];
const byLines = (el) => findAll(el, (n) => /(^| )decision-by( |$)/.test(n.className)).map((n) => textOf(n));
const slot = (app, key) => findAll(app.$('view'), (n) => n.dataset && n.dataset.position === key)[0];
const saveAll = async (app) => { H.click(byText(H.savebarOf(app), 'button', 'שמירה')); await H.flush(); };

test('approval "any": an unsaved decision has no who/when line (not the previous writer\'s); after saving it shows the approver', async () => {
  const app = await open([withValue(item('itm_appr0001', 'approval', 'אישור יחיד', { performers: ['qa'] }), {})]);
  H.click(byText(rowOf(app, 'אישור יחיד'), 'button', 'אשר'));
  assert.match(textOf(rowOf(app, 'אישור יחיד')), /✓ אושר/);
  assert.deepStrictEqual(byLines(rowOf(app, 'אישור יחיד')), []);
  await saveAll(app);
  const lines = byLines(app.$('view'));
  assert.strictEqual(lines.length, 1);
  assert.match(lines[0], /דנה/);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('go/no-go and "all" approval: a new vote on a slot last written by another user has no line; a saved slot keeps its line', async () => {
  const slotOf = (data) => E.newElement({ data }, OTHER, T0);
  const app = await open([
    withValue(item('itm_gng00001', 'gonogo', 'החלטה', { performers: ['qa', 'dev'] }), {}, { qa: slotOf({ vote: 'pending', comment: '' }), dev: slotOf({ vote: 'go', comment: '' }) })
  ]);
  H.click(byText(slot(app, 'qa'), 'button', 'Go'));
  assert.match(textOf(slot(app, 'qa')), /✓ Go/);
  assert.deepStrictEqual(byLines(slot(app, 'qa')), [], 'unsaved vote');
  assert.match(byLines(slot(app, 'dev'))[0], /משה כותב/, 'the untouched saved slot keeps who/when');
  assert.deepStrictEqual(app.errorToasts(), []);
});
