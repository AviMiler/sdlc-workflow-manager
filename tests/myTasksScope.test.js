// QA 40: "המשימות שלי" scope (current stage by default / all open) and system filter, saved in localStorage; the rail counter follows the saved scope.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const W = require('./helpers/permWorld.js');

const BOSS = 'usr_boss0001';
const KEY = 'vt.myTasksPrefs';
const segBtn = (app, label) => findAll(app.$('view'), (n) => n.tag === 'button' && n.attrs.role === 'radio' && textOf(n).trim() === label)[0];

async function open(storage) {
  const app = await H.bootAs(BOSS, { world: W.world(), hash: '#/myTasks', storage });
  await H.flush();
  return app;
}

test('prefs: default is the current stage with no system; garbage in localStorage falls back to it', async () => {
  const app = await open();
  const D = app.VT.ui.dashboard;
  assert.deepStrictEqual(JSON.parse(JSON.stringify(D.loadTaskPrefs())), { scope: 'current', product: '' });
  app.store.set(KEY, 'not json');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(D.loadTaskPrefs())), { scope: 'current', product: '' });
  D.saveTaskPrefs({ scope: 'all', product: 'prd_x' });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(D.loadTaskPrefs())), { scope: 'all', product: 'prd_x' });
  D.saveTaskPrefs({ scope: 'bogus', product: 5 });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(D.loadTaskPrefs())), { scope: 'current', product: '' });
});

test('the screen offers "בשלב הנוכחי" (active by default) and "כל הפתוחות"; the choice is saved and a system filter is offered', async () => {
  const app = await open();
  assert.ok(/is-active/.test(segBtn(app, 'בשלב הנוכחי').className), 'current stage is the default');
  click(segBtn(app, 'כל הפתוחות'));
  assert.deepStrictEqual(JSON.parse(app.store.get(KEY)), { scope: 'all', product: '' });
  assert.ok(/is-active/.test(segBtn(app, 'כל הפתוחות').className));
  const sel = findAll(app.$('view'), (n) => n.tag === 'select')[0];
  assert.ok(sel && findAll(sel, (o) => o.tag === 'option').length >= 2, 'all systems + the systems');
  H.setSelect(sel, W.PRD_A);
  assert.strictEqual(JSON.parse(app.store.get(KEY)).product, W.PRD_A);
});

function click(n) { H.click(n); }
