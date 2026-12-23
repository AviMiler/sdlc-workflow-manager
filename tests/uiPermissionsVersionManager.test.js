// UI tests for the "מנהל גירסה" tab of the permissions screen (SPEC 5.2ב): the seven-object checklist reflects settings.versionManagerGrants, saves it through its own save bar, is read-only without permissions.manage, stays out of the URL, and the version form gates on the same can().
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const W = require('./helpers/permWorld.js');
const { el } = require('./helpers/permFixtures.js');

const { bootAs, flush, click, setChecked, inputs, checkboxOf, tab, rowByLabel } = H;
const BOSS = 'usr_boss0001';
const ONE = 'usr_one00001';
const ALL_LABELS = ['עריכת פרטי גירסה', 'עריכת מבנה גירסה', 'עריכת כללי אכיפה בגירסה', 'מסכים מקושרים', 'שינוי סטטוס', 'שחרור גירסה', 'עקיפת שער שחרור'];
const settingsOf = (app) => app.mem.peek('config/settings.json');
const goTab = async (app, id) => { click(W.permTab(app, id)); await flush(); };
const panel = (app) => W.cardOf(app, 'מנהל גירסה');
const boxes = (app) => inputs(panel(app)).filter((n) => n.attrs.type === 'checkbox');
const saveBtn = (app) => byText(app.$('view'), 'button', 'שמירת מנהל גירסה');

async function bossApp(grants) {
  const app = await bootAs(BOSS, { world: Object.assign(W.world(), grants ? { versionManagerGrants: grants } : {}) });
  click(tab(app, 'הרשאות'));
  await flush();
  await goTab(app, 'manager');
  return app;
}

test('the permissions screen has a "מנהל גירסה" tab; it opens a card with an explanation and exactly the seven grantable objects, unchecked by default', async () => {
  const app = await bossApp();
  assert.ok(W.permTab(app, 'manager'));
  assert.strictEqual(textOf(W.permTab(app, 'manager')).trim(), 'מנהל גירסה');
  const t = textOf(panel(app));
  assert.ok(t.indexOf('גלובלית') !== -1 || t.indexOf('גלובלי') !== -1, 'the explanation says the setting is global');
  assert.strictEqual(boxes(app).length, 7);
  ALL_LABELS.forEach((label) => assert.ok(checkboxOf(panel(app), label), label));
  assert.ok(t.indexOf('שלבים ושדות בטאב "מבנה"') !== -1, 'the catalog description is shown');
  boxes(app).forEach((b) => assert.strictEqual(!!b.checked, false));
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('the checkboxes reflect the stored setting; garbage and non-allowed ids in it are not shown as checked', async () => {
  const app = await bossApp(['version.release', 'permissions.manage', 'version.status.set', 'nonsense']);
  const checked = ALL_LABELS.filter((l) => checkboxOf(panel(app), l).checked);
  assert.deepStrictEqual(checked, ['שינוי סטטוס', 'שחרור גירסה']);
});

test('ticking objects and saving with the tab\'s own save bar writes settings.versionManagerGrants (allowed ids, catalog order) as an element with a rev and history', async () => {
  const app = await bossApp();
  assert.strictEqual(saveBtn(app).disabled, true, 'nothing to save yet');
  setChecked(checkboxOf(panel(app), 'שחרור גירסה'), true);
  await flush();
  setChecked(checkboxOf(panel(app), 'עריכת פרטי גירסה'), true);
  await flush();
  assert.ok(!saveBtn(app).disabled, 'enabled once something changed');
  assert.strictEqual(settingsOf(app).versionManagerGrants, undefined, 'nothing is written before saving');
  click(saveBtn(app));
  await flush();
  const first = settingsOf(app).versionManagerGrants;
  assert.deepStrictEqual(first.list, ['version.meta.edit', 'version.release']);
  assert.strictEqual(first.by.id, BOSS);
  assert.strictEqual(JSON.stringify(app.VT.ui.app.ctx.settings.versionManagerGrants.list), '["version.meta.edit","version.release"]', 'the app context holds the new settings');
  setChecked(checkboxOf(panel(app), 'שחרור גירסה'), false);
  await flush();
  click(saveBtn(app));
  await flush();
  const second = settingsOf(app).versionManagerGrants;
  assert.deepStrictEqual(second.list, ['version.meta.edit']);
  assert.strictEqual(second.rev, 2);
  assert.deepStrictEqual(second.history[0].value.list, ['version.meta.edit', 'version.release'], 'recorded in history');
  assert.deepStrictEqual(app.errorToasts(), []);
  assert.strictEqual(settingsOf(app).archiveAfterDays, 30, 'other settings untouched');
});

test('saving over a stored list with garbage drops the garbage; "select all" and "clear all" work; discard restores the stored list', async () => {
  const app = await bossApp(['version.release', 'scope.all']);
  const bulk = () => byText(panel(app), 'button', 'בחירת הכול');
  click(bulk());
  await flush();
  assert.strictEqual(boxes(app).filter((b) => b.checked).length, 7);
  click(byText(panel(app), 'button', 'ניקוי הכול'));
  await flush();
  assert.strictEqual(boxes(app).filter((b) => b.checked).length, 0);
  click(byText(app.$('view'), 'button', 'ביטול שינויי מנהל גירסה'));
  await flush();
  assert.deepStrictEqual(ALL_LABELS.filter((l) => checkboxOf(panel(app), l).checked), ['שחרור גירסה'], 'back to the stored list');
  setChecked(checkboxOf(panel(app), 'מסכים מקושרים'), true);
  await flush();
  click(saveBtn(app));
  await flush();
  assert.deepStrictEqual(settingsOf(app).versionManagerGrants.list, ['version.screens.edit', 'version.release']);
});

test('the tab is in the URL: switching to it replaces the history entry (no push) and writes ?tab=manager', async () => {
  const app = await bossApp();
  assert.strictEqual(app.win.location.hash, '#/permissions?tab=manager');
  assert.strictEqual(app.win.history.calls.filter((c) => c[0] === 'push').length, 1, 'only the navigation to the screen itself');
  assert.ok(app.win.history.calls.some((c) => c[0] === 'replace' && c.join(' ').indexOf('tab=manager') !== -1));
});

test('without permissions.manage (or without a writable settings file) the tab is plain data: granted objects as text, no checkboxes, no save', async () => {
  const app = await bossApp(['version.release', 'version.rules.edit']);
  const VM = app.VT.ui.permissionsVersionManager;
  const settings = settingsOf(app);
  const env = (access, session) => ({ ctx: { access, readOnly: false, settings }, settingsSession: session, nodes: {} });
  const refuse = { can: () => false };
  const view = VM.managerPanel(env(refuse, { working: settings }));
  assert.strictEqual(inputs(view).length, 0, 'no controls');
  assert.ok(findAll(view, (n) => n.tag === 'button').length === 0);
  const t = textOf(view);
  assert.ok(t.indexOf('שחרור גירסה') !== -1 && t.indexOf('עריכת כללי אכיפה בגירסה') !== -1, 'the granted ones are listed');
  assert.ok(t.indexOf('שינוי סטטוס') === -1, 'the others are not');
  const none = VM.managerPanel(env(refuse, { working: { versionManagerGrants: { list: [] } } }));
  assert.ok(textOf(none).indexOf('לא הוענקו') !== -1);
  const unreadable = VM.managerPanel(env({ can: () => true }, null));
  assert.strictEqual(inputs(unreadable).length, 0, 'the settings file could not be read for editing');
  assert.ok(textOf(unreadable).indexOf('לקריאה בלבד') !== -1);
});

// ---- the version form asks the same can() --------------------------------------------------------------------------------------
async function openA1As(userId, grants, managerOfA1) {
  const w = W.world({ extraRoles: { one: ['version.archive'] }, extraUsers: { [userId]: { name: 'יחיד', positions: [], directRoles: ['one'] } } });
  w.docs.a1.team['dev:' + userId] = el({ hidden: false });
  if (managerOfA1) w.docs.a1.managers[userId] = el({ hidden: false });
  if (grants) w.versionManagerGrants = grants;
  return bootAs(userId, { world: w, hash: '#/version?file=' + encodeURIComponent(w.files.a1) });
}
const optionsOf = (sel) => findAll(sel, (n) => n.tag === 'option').map((o) => o.value);

test('version form: a granted manager of the version gets the controls (name input, status select with released, pull button); a team member who is not a manager, and a manager without grants, do not', async () => {
  const pull = (app) => byText(app.$('view'), 'button', 'משוך שדות חדשים מהתבנית');
  const name = (app) => inputs(rowByLabel(app.$('view'), 'שם'))[0];
  const status = (app) => { click(H.btnNamed(app.$('view'), 'פעולות נוספות')); const labels = findAll(app.$('view'), (n) => n.attrs.role === 'menuitem').map((n) => textOf(n).trim()); return { disabled: labels.indexOf('השהיה') === -1 && labels.indexOf('שחרור') === -1, labels }; };
  const none = await openA1As(ONE, null, true);
  assert.ok(name(none).disabled && status(none).disabled && pull(none), 'manager without grants: only the pull from the template');
  const member = await openA1As(ONE, ['version.meta.edit', 'version.status.set', 'version.release', 'version.structure.edit'], false);
  assert.ok(name(member).disabled && status(member).disabled && !pull(member), 'a team member is not a manager');
  const granted = await openA1As(ONE, ['version.meta.edit', 'version.status.set', 'version.release', 'version.structure.edit'], true);
  assert.ok(!name(granted).disabled, 'meta.edit granted');
  assert.ok(!status(granted).disabled && status(granted).labels.indexOf('שחרור') !== -1, 'status.set and release granted');
  assert.ok(pull(granted), 'structure.edit granted');
  const partial = await openA1As(ONE, ['version.meta.edit'], true);
  assert.ok(!name(partial).disabled && status(partial).disabled && pull(partial), 'only what is granted, plus the pull');
});
