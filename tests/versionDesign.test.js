// Tests for the redesigned version form: stage stepper (js/ui/stageStepper.js), header progress ring and key meta (versionHeader.js), "not relevant" switch (fieldRow.js).
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const E = require('../js/core/elements.js');
const { makeVersionDoc, DANA, T0 } = require('./helpers/fixtures.js');

const VFILE = 'ver_design.json';

/** Signs in, writes the fixture version (tweaked by `edit`), opens it in the form. */
async function openVersion(edit) {
  const app = await H.bootSignedIn();
  app.win.setTimeout = () => 0;
  const doc = makeVersionDoc();
  if (edit) edit(doc);
  app.mem.put('versions/' + VFILE, JSON.stringify(doc));
  await app.VT.ui.app.ctx.nav('version', { file: VFILE });
  await H.flush();
  return app;
}
const steps = (app) => findAll(app.$('view'), (n) => n.tag === 'button' && /\bstep\b/.test(n.className));
const stageCards = (app) => findAll(app.$('view'), (n) => n.tag === 'section' && /^stage\b/.test(n.className));
const rowOf = (app, label) => findAll(app.$('view'), (n) => String(n.className).indexOf('field-row') === 0 && textOf(n).indexOf(label) !== -1)[0];

test('stepper: one step per visible stage, in order, numbered and colored by the stage state', async () => {
  const app = await openVersion((doc) => {
    doc.stages.push({ id: 'stg_hidden01', origin: {}, def: E.newElement({ title: 'מוסתר', order: 30, ownerRole: null, description: '', dependsOn: [], hidden: true }, DANA, T0), items: [] });
  });
  assert.deepStrictEqual(steps(app).map((s) => textOf(s)), ['1פיתוח', '2שחרור']);
  steps(app).forEach((s) => assert.match(s.className, /\bst-not_started\b/));
});

test('stepper: editing a field moves its step to "in progress" without rebuilding the form', async () => {
  const app = await openVersion();
  const input = H.inputs(rowOf(app, 'Branch')).find((n) => n.attrs.type === 'text');
  H.typeInto(input, 'release/4.2');
  assert.match(steps(app)[0].className, /\bst-in_progress\b/);
  assert.match(steps(app)[1].className, /\bst-not_started\b/);
  assert.ok(app.$('view').contains(input), 'the edited input is still in the page');
});

test('stepper: clicking a step expands that stage if collapsed and scrolls it into view', async () => {
  const app = await openVersion();
  const card = stageCards(app)[1];
  const scrolled = [];
  card.scrollIntoView = (o) => scrolled.push(o);
  H.click(findAll(card, (n) => /stage-toggle/.test(n.className))[0]);
  assert.match(card.className, /is-collapsed/);
  H.click(steps(app)[1]);
  assert.doesNotMatch(card.className, /is-collapsed/);
  assert.strictEqual(scrolled.length, 1);
  assert.strictEqual(steps(app)[1].attrs['aria-label'], 'מעבר לשלב 2: שחרור (לא התחיל)');
});

test('header: a progress ring shows the version progress and the key meta line names the planned date', async () => {
  const app = await openVersion();
  const ring = findAll(app.$('view'), (n) => n.attrs.role === 'progressbar')[0];
  assert.strictEqual(ring.attrs['aria-valuenow'], '0');
  const meta = findAll(app.$('view'), (n) => n.className === 'wi-meta')[0];
  assert.match(textOf(meta), /20\/12\/2026/);
  assert.match(textOf(meta), /Minor/);
});

test('field row: "not relevant" is a switch that shows the reason box', async () => {
  const app = await openVersion((doc) => { doc.stages[0].items[1].def = E.newElement(Object.assign(E.contentOf(doc.stages[0].items[1].def), { allowNA: true }), DANA, T0); });
  const row = rowOf(app, 'Branch');
  const sw = findAll(row, (n) => n.tag === 'input' && n.attrs.role === 'switch')[0];
  const reason = H.inputs(row).find((n) => n.attrs.placeholder === 'סיבה (חובה)');
  assert.strictEqual(reason.hidden, true);
  H.setChecked(sw, true);
  assert.strictEqual(reason.hidden, false);
});
