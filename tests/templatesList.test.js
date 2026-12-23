// Templates list (js/ui/templateBuilder.js): the selected template's structure under the cards, the stage track, and the active-versions count taken from the versions cache.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const DEF = require('../js/model/defaults.js');
const V = require('../js/model/versions.js');
const { DANA, T0, T1 } = require('./helpers/fixtures.js');

const PRD = 'prd_a1b2c3d4';
const structure = (app) => H.ofClass(app.$('view'), 'tpl-structure')[0];

function addVersion(app, number, status) {
  const tpl = DEF.buildDefaultTemplates(T0).find((t) => t.doc.id === 'tpl_default_regular').doc;
  const doc = V.createVersionFromTemplate(tpl, { name: 'גרסה ' + number, versionNumber: number, productId: PRD, plannedRelease: '2026-12-20', status }, DANA, T1);
  app.mem.put('versions/' + V.versionFileName(PRD, number), JSON.stringify(doc));
}

test('templates: the first template is selected and its structure (stages and fields) shows under the cards; picking another card switches it', async () => {
  const app = await H.bootSignedIn();
  H.click(H.tab(app, 'תבניות'));
  await H.flush();
  const selected = () => H.ofClass(app.$('view'), 'tpl-card').filter((n) => / is-selected( |$)/.test(' ' + n.className + ' '));
  assert.strictEqual(selected().length, 1, 'exactly one selected card');
  const first = textOf(structure(app));
  assert.match(first, /^מבנה: /);
  assert.ok(findAll(structure(app), (n) => n.className === 'tpl-stage').length >= 1, 'a block per stage');
  const other = H.templateCard(app, 'חירום');
  H.click(findAll(other, (n) => n.tag === 'button' && /(^| )tpl-pick( |$)/.test(n.className))[0]);
  await H.flush();
  assert.match(textOf(structure(app)), /^מבנה: חירום/);
  assert.strictEqual(findAll(structure(app), (n) => n.className === 'tpl-stage').length, 3, 'the emergency template has three stages');
});

test('templates: a card counts the ACTIVE versions made from it (released ones are left out)', async () => {
  const app = await H.bootSignedIn();
  addVersion(app, '1.0.0', 'development');
  addVersion(app, '1.1.0', 'planning');
  addVersion(app, '0.9.0', 'released');
  H.click(H.tab(app, 'תבניות'));
  await H.flush();
  await H.flush();
  assert.match(textOf(H.templateCard(app, 'שחרור רגיל')), /גירסאות פעילות2/);
  assert.match(textOf(H.templateCard(app, 'חירום')), /גירסאות פעילות0/);
});

test('templates: every card has a stage track with one bar per stage', async () => {
  const app = await H.bootSignedIn();
  H.click(H.tab(app, 'תבניות'));
  await H.flush();
  const track = H.ofClass(H.templateCard(app, 'חירום'), 'tpl-track')[0];
  assert.strictEqual(findAll(track, (n) => n.tag === 'i').length, 3);
});

test('templates: leaving the tab before the versions count is read does not paint the templates over the new screen', async () => {
  const app = await H.bootSignedIn();
  let release;
  const gate = new Promise((res) => { release = res; });
  app.VT.ui.dashboard.loadEntries = async () => { await gate; return []; };
  H.click(H.tab(app, 'תבניות'));
  await H.flush();
  assert.ok(H.templateCard(app, 'חירום'), 'the templates screen is up while the count is pending');
  H.click(H.tab(app, 'ארכיון'));
  await H.flush();
  const before = textOf(app.$('view'));
  assert.ok(!H.templateCard(app, 'חירום'), 'the archive screen replaced the templates');
  release();
  await H.flush();
  await H.flush();
  assert.ok(!H.templateCard(app, 'חירום'), 'the late count must not remount the templates');
  assert.strictEqual(textOf(app.$('view')), before);
});

test('templates: a click anywhere on a card selects it, not only a click on its name', async () => {
  const app = await H.bootSignedIn();
  H.click(H.tab(app, 'תבניות'));
  await H.flush();
  H.click(H.templateCard(app, 'חירום'));
  await H.flush();
  assert.match(textOf(structure(app)), /^מבנה: חירום/);
  assert.match(H.templateCard(app, 'חירום').className, / is-selected( |$)/);
});
