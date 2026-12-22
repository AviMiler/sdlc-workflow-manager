// Settings tables and the rail (UI): a row's actions live in its "⋯" menu, a position is added by name only, the rail's administration group.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const W = require('./helpers/permWorld.js');

const BOSS = 'usr_boss0001';
const NONE = 'usr_none0001';
const hasCls = (n, c) => (' ' + (n.className || '') + ' ').indexOf(' ' + c + ' ') !== -1;
const rows = (app) => findAll(app.$('view'), (n) => n.tag === 'tr' && findAll(n, (c) => hasCls(c, 'menu-trigger')).length > 0);
const rowNamed = (app, name) => rows(app).find((r) => textOf(findAll(r, (c) => hasCls(c, 'settings-name'))[0]).indexOf(name) === 0);
const items = (row) => findAll(row, (n) => hasCls(n, 'menu-item'));
const nameInput = (app) => findAll(app.$('view'), (n) => n.tag === 'input' && n.attrs['data-tour'] === 'role-name')[0];

async function settingsScreen() {
  const app = await H.bootAs(BOSS, { world: W.world(), hash: '#/settings' });
  await H.flush();
  return app;
}

test('a settings row has one "⋯" button and its actions in the menu; delete looks dangerous', async () => {
  const app = await settingsScreen();
  assert.ok(rows(app).length > 0);
  rows(app).forEach((r) => assert.strictEqual(findAll(findAll(r, (n) => hasCls(n, 'settings-actions'))[0], (n) => n.tag === 'button' && !hasCls(n, 'menu-item')).length, 1, 'the "⋯" button is the only one on the row'));
  const system = rowNamed(app, 'גבייה');
  assert.deepStrictEqual(items(system).map((n) => textOf(n).trim()), ['שינוי שם', 'הסתרה', 'מחיקה']);
  assert.ok(hasCls(items(system)[2], 'menu-item-danger'));
  const trigger = findAll(system, (n) => hasCls(n, 'menu-trigger'))[0];
  assert.strictEqual(trigger.attrs['aria-label'], 'פעולות: גבייה');
  const position = findAll(app.$('view'), (n) => n.tag === 'td' && String(n.attrs.title || '').indexOf('מזהה: ') === 0)[0];
  assert.ok(position, 'a position keeps its id as the name tooltip');
  const positionRow = rows(app).find((r) => findAll(r, (n) => n === position).length);
  assert.deepStrictEqual(items(positionRow).map((n) => textOf(n).trim()), ['שינוי שם', 'הסתרה', 'מחיקה']);
  assert.ok(hasCls(items(positionRow)[2], 'menu-item-danger'));
});

test('adding a position asks only for its name and the saved id is generated', async () => {
  const app = await settingsScreen();
  assert.strictEqual(findAll(app.$('view'), (n) => n.tag === 'input' && n.attrs['data-tour'] === 'role-id').length, 0);
  for (const name of ['Team Lead', 'מוביל טכני']) {
    H.typeInto(nameInput(app), name);
    H.click(findAll(app.$('view'), (n) => n.tag === 'button' && n.attrs['data-tour'] === 'role-add')[0]);
    await H.flush();
  }
  H.click(byText(app.$('view'), 'button', 'שמירה'));
  await H.flush();
  const saved = app.mem.peek('config/settings.json');
  const list = (saved.positions || saved.roles).list;
  ['Team Lead', 'מוביל טכני'].forEach((name) => assert.match(list.find((r) => r.name === name).id, /^pos_[a-z0-9]{8}$/, name));
});

test('adding or renaming a position to another position\'s name shows the Hebrew message and changes nothing', async () => {
  const app = await settingsScreen();
  const add = async (name) => {
    H.typeInto(nameInput(app), name);
    H.click(findAll(app.$('view'), (n) => n.tag === 'button' && n.attrs['data-tour'] === 'role-add')[0]);
    await H.flush();
  };
  await add('Legal');
  await add(' legal ');
  assert.match(textOf(app.$('view')), /תפקיד בשם הזה כבר קיים/);
  H.click(byText(app.$('view'), 'button', 'שמירה'));
  await H.flush();
  const saved = app.mem.peek('config/settings.json');
  assert.strictEqual((saved.positions || saved.roles).list.filter((r) => r.name.toLowerCase() === 'legal').length, 1);
});

test('the rail puts settings, permissions and MCP in a "ניהול" group, and shows no heading when the group is empty', async () => {
  const manager = await H.bootAs(BOSS, { world: W.world(), hash: '#/dashboard' });
  await H.flush();
  const group = findAll(manager.$('topbar'), (n) => hasCls(n, 'tabs-admin'))[0];
  assert.deepStrictEqual(findAll(group, (n) => hasCls(n, 'tab')).map((n) => textOf(n).trim()), ['הגדרות', 'הרשאות', 'MCP']);
  assert.ok(findAll(manager.$('topbar'), (n) => hasCls(n, 'rail-group') && textOf(n) === 'ניהול').length);
  const plain = await H.bootAs(NONE, { world: W.world(), hash: '#/dashboard' });
  await H.flush();
  assert.strictEqual(findAll(plain.$('topbar'), (n) => hasCls(n, 'tabs-admin') || textOf(n) === 'ניהול' && hasCls(n, 'rail-group')).length, 0);
});
