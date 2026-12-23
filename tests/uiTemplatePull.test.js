// The version page's template-pull chip and the pull-only right of a version manager / system owner (SPEC 5.2ב, 5.4), saved through the real server authorizer.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const W = require('./helpers/permWorld.js');
const { el } = require('./helpers/permFixtures.js');
const TPL = require('../js/model/templates.js');

const { bootAs, flush, click, modalBtn } = H;
const ONE = 'usr_one00001';
const BOSS = { id: 'usr_boss0001', name: 'מנהל על' };
const NOW = '2026-12-01T10:00:00.000Z';

/** Opens A1 as a user holding only template.view, with a template that gained one new stage of two fields. role: 'manager' | 'owner' | 'member'. */
async function open(role, over) {
  const w = W.world({ extraRoles: { one: ['template.view'] }, extraUsers: { [ONE]: { name: 'יחיד', positions: [], directRoles: ['one'] } } });
  const doc = w.docs.a1;
  doc.team['dev:' + ONE] = el({ hidden: false });
  if (role === 'manager') doc.managers[ONE] = el({ hidden: false });
  if (role === 'owner') w.owners = w.owners.concat([doc.meta.productId.value + ':' + ONE]);
  Object.assign(doc.meta.status, (over && over.status) ? { value: over.status } : {});
  const tpl = TPL.newTemplate({ name: 'מקור' }, BOSS, NOW);
  const stg = TPL.newStage({ title: 'שלב חדש', order: 900 }, BOSS, NOW);
  stg.items.push(TPL.newItem('text', { label: 'שדה חדש', order: 10, access: { performers: ['dev'] } }, BOSS, NOW),
    TPL.newItem('text', { label: 'שדה נוסף', order: 20, access: { performers: ['dev'] } }, BOSS, NOW));
  tpl.stages.push(stg);
  // only the new stage is missing: the version's own stages come from nowhere in this template
  doc.origin.templateId = tpl.id;
  const mem = H.createDataFolder();
  mem.put('templates/' + tpl.id + '.json', JSON.stringify(tpl));
  const app = await bootAs(ONE, { world: w, fakeFs: mem, hash: '#/version?file=' + encodeURIComponent(w.files.a1) });
  await flush();
  return { app, file: w.files.a1, stg, stages: doc.stages.length };
}

const chips = (app) => findAll(app.$('view'), (n) => n.tag === 'button' && String(n.className).split(' ').indexOf('pull-chip') !== -1);
const chip = (app) => chips(app)[0];
const shown = (app) => !!chip(app) && !chip(app).hidden;
const menuPull = (app) => byText(app.$('view'), 'button', 'משוך שדות חדשים מהתבנית');

for (const role of ['manager', 'owner']) {
  test('pull-only: a ' + role + ' with only template.view sees the chip, pulls from it and saves; the chip goes away once saved', async () => {
    const { app, file, stg, stages } = await open(role);
    assert.ok(shown(app));
    const sentence = 'התבנית השתנתה: נוספו שלב אחד ו־2 שדות שאינם בגירסה.';
    assert.strictEqual(textOf(chip(app)).trim(), 'עדכון בתבנית · 3');
    assert.strictEqual(chip(app).attrs['aria-label'], sentence);
    assert.strictEqual(chip(app).title, sentence);
    assert.strictEqual(findAll(app.$('view'), (n) => String(n.className).indexOf('vh-title-row') !== -1 && findAll(n, (c) => c === chip(app)).length === 1).length, 1, 'in the title row');
    assert.ok(menuPull(app));
    click(chip(app));
    await flush();
    click(modalBtn(app, 'הוספת הנבחרים'));
    await flush();
    assert.ok(shown(app), 'still there until saved');
    assert.strictEqual(chip(app).disabled, true);
    click(byText(app.$('view'), 'button', 'שמירה'));
    await flush();
    assert.deepStrictEqual(app.errorToasts(), []);
    const saved = app.mem.peek('versions/' + file);
    assert.strictEqual(saved.stages.length, stages + 1);
    assert.strictEqual(saved.stages[stages].items.length, 2);
    assert.strictEqual(saved.stages[stages].id, stg.id);
    assert.ok(!shown(app), 'nothing left to pull');
  });
}

test('pull-only: a team member who is not a manager gets neither the chip nor the menu item', async () => {
  const { app } = await open('member');
  assert.ok(!shown(app));
  assert.ok(!menuPull(app));
});

test('released and cancelled versions show no chip', async () => {
  for (const status of ['released', 'cancelled']) {
    const { app } = await open('manager', { status });
    assert.ok(!shown(app), status);
    assert.ok(menuPull(app), 'the pull itself stays in the menu');
  }
});
