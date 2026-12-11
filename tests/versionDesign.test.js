// Tests for the redesigned version form: stage pipeline (js/ui/stageStepper.js), header progress ring and key meta (versionHeader.js), "not relevant" switch (fieldRow.js).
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
const steps = (app) => findAll(app.$('view'), (n) => n.tag === 'button' && /\bpipe-step\b/.test(n.className));
const stageCards = (app) => findAll(app.$('view'), (n) => n.tag === 'section' && /^stage\b/.test(n.className));
const rowOf = (app, label) => findAll(app.$('view'), (n) => String(n.className).indexOf('field-row') === 0 && textOf(n).indexOf(label) !== -1)[0];
const stepState = (step) => /\bst-(\w+)\b/.exec(step.parent.className)[1];

test('pipeline: one step per visible stage, in order, with its progress, colored by the stage state; the first stage is the current one', async () => {
  const app = await openVersion((doc) => {
    doc.stages.push({ id: 'stg_hidden01', origin: {}, def: E.newElement({ title: 'מוסתר', order: 30, ownerRole: null, description: '', dependsOn: [], hidden: true }, DANA, T0), items: [] });
  });
  assert.deepStrictEqual(steps(app).map((s) => textOf(s)), ['פיתוח0 מתוך 3', 'שחרור0 מתוך 2']);
  steps(app).forEach((s) => assert.strictEqual(stepState(s), 'not_started'));
  assert.deepStrictEqual(steps(app).map((s) => /\bis-current\b/.test(s.className)), [true, false]);
  assert.strictEqual(steps(app)[0].attrs['aria-current'], 'step');
});

test('pipeline: editing a field moves its step to "in progress" without rebuilding the form', async () => {
  const app = await openVersion();
  const input = H.inputs(rowOf(app, 'Branch')).find((n) => n.attrs.type === 'text');
  H.typeInto(input, 'release/4.2');
  assert.strictEqual(stepState(steps(app)[0]), 'in_progress');
  assert.strictEqual(stepState(steps(app)[1]), 'not_started');
  assert.ok(app.$('view').contains(input), 'the edited input is still in the page');
});

test('pipeline: clicking a step shows that stage and hides the others without a redraw, and writes the stage to the hash', async () => {
  const app = await openVersion();
  const [first, second] = stageCards(app);
  assert.deepStrictEqual([!!first.hidden, !!second.hidden], [false, true], 'only the current stage is visible');
  const scrolled = [];
  second.scrollIntoView = (o) => scrolled.push(o);
  H.click(steps(app)[1]);
  assert.deepStrictEqual([!!first.hidden, !!second.hidden], [true, false]);
  assert.strictEqual(stageCards(app)[1], second, 'the same node: nothing was rebuilt');
  assert.strictEqual(scrolled.length, 1);
  assert.strictEqual(steps(app)[1].attrs['aria-label'], 'שלב 2: שחרור (לא התחיל)');
  assert.match(app.win.location.hash, /stage=stg_bbbbbbbb/);
});

test('header: a progress ring shows the version progress and the key facts name the planned date and how far it is', async () => {
  const app = await openVersion();
  const ring = findAll(app.$('view'), (n) => n.attrs.role === 'progressbar')[0];
  assert.strictEqual(ring.attrs['aria-valuenow'], '0');
  const meta = findAll(app.$('view'), (n) => n.className === 'vh-meta')[0];
  assert.match(textOf(meta), /20\/12\/2026/);
  assert.match(textOf(meta), /בעוד \d+ (ימים|שבועות)|מחר|היום|איחור/);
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
