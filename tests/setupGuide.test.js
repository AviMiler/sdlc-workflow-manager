// Tests for the setup guide (js/model/setupSteps.js, js/ui/setupGuide.js) and the Ctrl+S save shortcut (js/ui/shortcuts.js).
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const S = require('../js/model/setupSteps.js');
const SET = require('../js/model/settings.js');
const DEF = require('../js/model/defaults.js');
const T = require('../js/model/templates.js');
const { click, flush, typeInto, inputs, tab, viewText } = H;

const NOW = '2026-12-08T10:00:00.000Z';
const ACTOR = DEF.SYSTEM_ACTOR;
const readyTemplate = () => DEF.buildDefaultTemplates(NOW).find((t) => t.doc.id === 'tpl_default_regular').doc;
const facts = (over) => Object.assign({ settings: SET.defaultSettings(ACTOR, NOW), usersDoc: { users: {} }, templates: [], hasVersion: false, permsState: 'missing' }, over);
const byId = (model, id) => model.steps.find((s) => s.id === id);

test('setupSteps: a fresh folder has only the folder step done; the next step is "products"; permissions is optional and not counted', () => {
  const m = S.computeSteps(facts());
  assert.deepStrictEqual(m.steps.map((s) => s.id), ['folder', 'products', 'roles', 'people', 'template', 'permissions', 'version']);
  assert.strictEqual(m.total, 6);
  assert.strictEqual(m.done, 1);
  assert.strictEqual(m.currentId, 'products');
  assert.strictEqual(m.complete, false);
  assert.strictEqual(byId(m, 'permissions').optional, true);
});

test('setupSteps: each step turns done from what the folder holds; hidden products and roles do not count', () => {
  const s = SET.defaultSettings(ACTOR, NOW);
  s.products.list = [{ id: 'prd_a1b2c3d4', name: 'גבייה', hidden: true }];
  s.roles.list = [{ id: 'qa', name: 'QA', hidden: true }];
  let m = S.computeSteps(facts({ settings: s }));
  assert.strictEqual(byId(m, 'products').done, false);
  assert.strictEqual(byId(m, 'roles').done, false);
  s.products.list[0].hidden = false;
  s.roles.list[0].hidden = false;
  const users = { usr_a: { name: 'דנה', roles: ['qa'] }, usr_b: { name: 'משה', roles: ['qa'], status: 'pending' } };
  m = S.computeSteps(facts({ settings: s, usersDoc: { users }, templates: [readyTemplate()], permsState: 'ok' }));
  assert.deepStrictEqual(m.steps.filter((x) => !x.done).map((x) => x.id), ['version']);
  assert.strictEqual(byId(m, 'people').detail, 'משתמש אחד עם תפקיד', 'a pending user is not counted');
  assert.strictEqual(m.currentId, 'version');
  m = S.computeSteps(facts({ settings: s, usersDoc: { users }, templates: [readyTemplate()], hasVersion: true }));
  assert.strictEqual(m.complete, true, 'complete without the optional permissions step');
  assert.strictEqual(m.currentId, null);
});

test('setupSteps: a template counts only with a visible field whose performers are valid, and only when it is not hidden', () => {
  const empty = T.newTemplate({ name: 'ריקה' }, ACTOR, NOW);
  assert.strictEqual(S.templateReady(empty), false);
  assert.strictEqual(S.computeSteps(facts({ templates: [empty] })).steps.find((x) => x.id === 'template').detail, 'יש תבנית, אבל בלי שדות או עם שדה ללא מבצע');
  const ok = readyTemplate();
  assert.ok(S.fieldCount(ok) > 0);
  assert.strictEqual(S.templateReady(ok), true);
  ok.def.hidden = true;
  assert.strictEqual(S.templateReady(ok), false);
  const broken = readyTemplate();
  const stage = broken.stages.find((st) => st.items.some((i) => i.access));
  stage.items.find((i) => i.access).access.performers = { positions: [] };
  assert.strictEqual(S.templateReady(broken), false, 'a field without performers blocks version creation, so the step is not done');
});

/** Boots a truly empty folder and registers (no roles exist, so none is asked for). */
async function bootClean() {
  const app = await H.boot({ clean: true });
  const view = app.$('view');
  typeInto(inputs(view).find((n) => n.attrs.type === 'text'), 'דנה כהן');
  typeInto(inputs(view).find((n) => n.attrs.maxlength === '9'), '123456782');
  click(byText(view, 'button', 'הרשמה והמשך'));
  await flush();
  return app;
}
const setupCard = (app) => findAll(app.$('view'), (n) => n.tag === 'section' && /setup-card/.test(n.className))[0];
const keydown = (app, e) => { const ev = Object.assign({ prevented: false, preventDefault() { this.prevented = true; } }, e); (app.doc.listeners.keydown || []).forEach((fn) => fn(ev)); return ev; };

test('dashboard on a fresh folder shows the setup guide: 1 of 6, the products step is current and opens the settings screen', async () => {
  const app = await bootClean();
  const card = setupCard(app);
  assert.ok(card, 'guide card shown');
  assert.match(textOf(card), /הקמת המערכת/);
  assert.match(textOf(card), /1 מתוך 6/);
  const current = findAll(card, (n) => n.tag === 'li' && /is-current/.test(n.className))[0];
  assert.match(textOf(current), /הוספת מערכות/);
  assert.strictEqual(findAll(app.$('view'), (n) => n.tag === 'button' && /btn-primary/.test(n.className)).length, 1, 'the dashboard keeps a single primary action');
  click(byText(current, 'button', 'להגדרות: מערכות'));
  await flush();
  assert.match(viewText(app), /מערכות/);
  assert.match(app.win.location.hash, /^#\/settings/);
});

test('setup view (#/setup) is reachable from the user menu and from "new version" when something is missing', async () => {
  const app = await bootClean();
  click(byText(app.$('view'), 'button', 'גירסה חדשה'));
  await flush();
  assert.match(viewText(app), /אין מערכות/);
  click(byText(app.$('view'), 'button', 'למדריך ההקמה'));
  await flush();
  assert.strictEqual(app.win.location.hash, '#/setup');
  assert.ok(setupCard(app));
  const item = findAll(app.$('topbar'), (n) => n.attrs.role === 'menuitem' && textOf(n).trim() === 'מדריך הקמה')[0];
  assert.ok(item, 'user menu item');
});

test('the guide disappears from the dashboard once a version exists (seeded folders with versions show no guide)', async () => {
  const app = await H.bootSignedIn();
  assert.ok(setupCard(app), 'fixture folder: products are still missing, so the guide shows');
  const ctx = app.VT.ui.app.ctx;
  const s = app.mem.peek('config/settings.json');
  s.products.list = [{ id: 'prd_a1b2c3d4', name: 'גבייה' }];
  app.mem.put('config/settings.json', JSON.stringify(s));
  await ctx.reloadConfig();
  app.mem.put('versions/prd_a1b2c3d4_1.0.0.json', JSON.stringify({ schemaVersion: 1, id: 'ver_x', broken: true }));
  await ctx.nav('settings');
  await ctx.nav('dashboard');
  await flush();
  assert.strictEqual(setupCard(app), undefined);
});

test('Ctrl+S on the settings screen saves (the browser dialog is prevented); with nothing to save it says so', async () => {
  const app = await H.bootSignedIn();
  click(tab(app, 'הגדרות'));
  await flush();
  let ev = keydown(app, { ctrlKey: true, key: 's', code: 'KeyS' });
  assert.strictEqual(ev.prevented, true);
  await flush();
  assert.match(textOf(app.$('toast-root')), /אין שינויים לשמירה/);
  const view = app.$('view');
  typeInto(inputs(view).find((n) => n.attrs.placeholder === 'שם מערכת חדשה'), 'מערכת גבייה');
  click(byText(view, 'button', '+ הוספה'));
  await flush();
  assert.strictEqual(app.mem.peek('config/settings.json').products.list.length, 0, 'not saved yet');
  ev = keydown(app, { metaKey: true, key: 'ד', code: 'KeyS' }); // Cmd+S, Hebrew layout
  assert.strictEqual(ev.prevented, true);
  await flush();
  assert.deepStrictEqual(app.mem.peek('config/settings.json').products.list.map((p) => p.name), ['מערכת גבייה']);
  assert.strictEqual(app.VT.ui.router.hasUnsaved(), false);
});

test('shortcut: other keys pass through, and while a dialog is open Ctrl+S does nothing but block the browser dialog', async () => {
  const app = await H.bootSignedIn();
  const SC = app.VT.ui.shortcuts;
  assert.strictEqual(SC.isSaveKey({ ctrlKey: true, key: 'a', code: 'KeyA' }), false);
  assert.strictEqual(SC.isSaveKey({ ctrlKey: true, shiftKey: true, key: 'S', code: 'KeyS' }), false);
  assert.strictEqual(SC.isSaveKey({ key: 's', code: 'KeyS' }), false);
  assert.strictEqual(keydown(app, { ctrlKey: true, key: 'a', code: 'KeyA' }).prevented, false);
  app.$('modal-root').appendChild(app.doc.createElement('div'));
  const ev = { ctrlKey: true, key: 's', code: 'KeyS', preventDefault() { this.prevented = true; } };
  assert.strictEqual(SC.onKeydown(ev, app.doc, { show() { throw new Error('no toast expected'); } }), 'modal');
  assert.strictEqual(ev.prevented, true);
});

test('every save bar button carries the shortcut mark (version form, settings, builder, permissions)', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  ['versionForm.js', 'settings.js', 'structureEditor.js', 'permissionsAdmin.js'].forEach((f) => {
    assert.match(fs.readFileSync(path.join(__dirname, '..', 'js', 'ui', f), 'utf8'), /shortcuts\.saveAttrs\(\)/, f);
  });
});

test('a folder already in use (a version exists) never gets the guide on the dashboard, even with a step left open', async () => {
  const app = await H.bootSignedIn(); // fixture folder: no product yet
  app.mem.put('versions/prd_a1b2c3d4_1.0.0.json', JSON.stringify({ schemaVersion: 1, id: 'ver_x', broken: true }));
  await app.VT.ui.app.ctx.nav('settings');
  await app.VT.ui.app.ctx.nav('dashboard');
  await flush();
  assert.strictEqual(setupCard(app), undefined);
  const hiddenParts = findAll(app.$('view'), (n) => n.hidden === true && /table-wrap|kpi-row/.test(findAll(n, () => true).map((x) => x.className).join(' ')));
  assert.strictEqual(hiddenParts.length, 0, 'KPIs and the table stay visible');
});

test('first-run dashboard hides the empty KPIs, filters and table while the guide shows', async () => {
  const app = await bootClean();
  const kpiRow = findAll(app.$('view'), (n) => /kpi-row/.test(n.className))[0];
  let hidden = false;
  for (let n = kpiRow; n; n = n.parent) if (n.hidden) hidden = true;
  assert.strictEqual(hidden, true);
});
