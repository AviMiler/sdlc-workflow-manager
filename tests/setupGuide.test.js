// Tests for the setup guide (js/model/setupSteps.js, js/ui/setupGuide.js) and the Ctrl+S save shortcut (js/ui/shortcuts.js).
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText, fire } = require('./helpers/fakeDom.js');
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
  assert.match(textOf(card), /1 מתוך 6 חובה · 1 רשות/);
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
  ['versionSaveBar.js', 'settings.js', 'structureEditor.js', 'permissionsAdmin.js'].forEach((f) => {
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
  const hiddenParts = findAll(app.$('view'), (n) => n.hidden === true && /dash-list|dash-toolbar-slot/.test(findAll(n, () => true).map((x) => x.className).join(' ')));
  assert.strictEqual(hiddenParts.length, 0, 'the toolbar and the list stay visible');
});

test('first-run dashboard hides the empty timeline, toolbar and list while the guide shows', async () => {
  const app = await bootClean();
  for (const cls of ['dash-timeline', 'dash-toolbar-slot', 'dash-list']) {
    let hidden = false;
    for (let n = findAll(app.$('view'), (x) => new RegExp('\\b' + cls + '\\b').test(x.className))[0]; n; n = n.parent) if (n.hidden) hidden = true;
    assert.strictEqual(hidden, true, cls);
  }
});

// ---------- guided tour (js/ui/tour.js, js/ui/setupTours.js) ----------
const tourRoot = (app) => app.$('tour-root');
const tourTitle = (app) => { const t = findAll(tourRoot(app), (n) => n.tag === 'h4')[0]; return t ? textOf(t).trim() : null; };
const tourBtn = (app, text) => findAll(tourRoot(app), (n) => n.tag === 'button' && textOf(n).trim().indexOf(text) === 0)[0];
const tick = async (app) => { await app.VT.ui.tour.tick(); await flush(); };

test('tour: a fresh folder greets once with a welcome bubble; starting it opens settings on the product name field', async () => {
  const app = await bootClean();
  assert.strictEqual(tourTitle(app), 'ברוכים הבאים למעקב גירסאות');
  click(tourBtn(app, 'התחלת ההדרכה'));
  await flush();
  assert.strictEqual(app.store.get('vt.setup.welcomed'), '1');
  assert.strictEqual(tourTitle(app), 'שם המערכת');
  assert.match(app.win.location.hash, /^#\/settings/);
  assert.ok(app.VT.ui.tour.findTarget('product-name'), 'the spotlighted field exists');
  app.VT.ui.tour.stop('closed');
  await app.VT.ui.app.ctx.nav('dashboard');
  await flush();
  assert.strictEqual(app.VT.ui.tour.isActive(), false, 'no second welcome');
});

test('tour: the products part advances by itself (type, add, Ctrl+S) and ends with a bubble that chains to roles', async () => {
  const app = await bootClean();
  click(tourBtn(app, 'התחלת ההדרכה'));
  await flush();
  typeInto(app.VT.ui.tour.findTarget('product-name'), 'שכר');
  await tick(app);
  assert.strictEqual(tourTitle(app), 'שם המערכת', 'still typing: the bubble stays');
  app.VT.ui.tour.findTarget('product-name').blur();
  await tick(app);
  assert.strictEqual(tourTitle(app), 'הוספה לרשימה');
  click(app.VT.ui.tour.findTarget('product-add'));
  await flush();
  await tick(app);
  assert.strictEqual(tourTitle(app), 'שמירה');
  assert.strictEqual(app.VT.ui.tour.findTarget('save').getAttribute('data-shortcut'), 'save');
  keydown(app, { ctrlKey: true, key: 's', code: 'KeyS' });
  await flush();
  await tick(app);
  assert.strictEqual(tourTitle(app), 'הוספת מערכות: הושלם');
  click(tourBtn(app, 'המשך: הגדרת תפקידים'));
  await flush();
  assert.strictEqual(tourTitle(app), 'שם התפקיד');
});

/** What Chrome does on a click of "+ הוספה": the focused field blurs (still holding the text), then the button's click runs. */
async function clickAdd(app, field, button) {
  field.blur();
  fire(field, 'blur');
  click(button);
  await flush();
}

test('tour: typing a name and clicking "+ הוספה" directly advances the name step (products and roles), though the field is emptied', async () => {
  const app = await bootClean();
  click(tourBtn(app, 'התחלת ההדרכה'));
  await flush();
  for (const [name, addBtn, title, next] of [['product-name', 'product-add', 'שם המערכת', 'המשך: הגדרת תפקידים'], ['role-name', 'role-add', 'שם התפקיד', null]]) {
    await tick(app);
    assert.strictEqual(tourTitle(app), title);
    const field = app.VT.ui.tour.findTarget(name);
    field.focus();
    typeInto(field, 'שכר');
    fire(field, 'blur'); // the window lost focus: the field stays the active element
    await tick(app);
    assert.strictEqual(tourTitle(app), title, 'still typing: the bubble stays');
    await clickAdd(app, field, app.VT.ui.tour.findTarget(addBtn));
    await tick(app);
    await tick(app);
    assert.strictEqual(tourTitle(app), 'שמירה', 'not stuck on the name step');
    if (!next) break;
    keydown(app, { ctrlKey: true, key: 's', code: 'KeyS' });
    await flush();
    await tick(app);
    click(tourBtn(app, next));
    await flush();
  }
});

test('tour: skipping every step never claims completion: "לא הושלם", back to the guide or retry', async () => {
  const app = await bootClean();
  const ST = app.VT.ui.setupTours;
  const ctx = app.VT.ui.app.ctx;
  app.VT.ui.tour.stop('closed');
  const skipAll = async () => {
    for (let i = 0; i < 20; i++) {
      const b = tourBtn(app, 'דלג') || tourBtn(app, 'הבא');
      if (!b) return;
      click(b);
      await flush();
    }
  };
  for (const [id, title] of [['products', 'הוספת מערכות'], ['roles', 'הגדרת תפקידים'], ['people', 'שיוך אנשים לתפקידים'], ['template', 'בניית תבנית תהליך'], ['permissions', 'ניהול הרשאות'], ['version', 'יצירת הגירסה הראשונה']]) {
    await ST.startPart(ctx, id);
    await flush();
    await skipAll();
    assert.strictEqual(tourTitle(app), title + ': לא הושלם', id);
    assert.ok(tourBtn(app, 'חזרה למדריך') && tourBtn(app, 'ניסיון נוסף'), id);
    assert.doesNotMatch(textOf(tourRoot(app)), /השלב הבא/, id);
  }
  await ST.startPart(ctx, 'products');
  await flush();
  await skipAll();
  click(tourBtn(app, 'ניסיון נוסף'));
  await flush();
  assert.strictEqual(tourTitle(app), 'שם המערכת');
  app.VT.ui.tour.stop('closed');
});

test('tour: the save steps name the button as it is labelled ("שמירה")', async () => {
  const app = await bootClean();
  for (const id of ['products', 'roles', 'template']) {
    const save = app.VT.ui.setupTours.stepsFor(app.VT.ui.app.ctx, id).find((s) => s.target === 'save');
    assert.match(save.text, /לחצו "שמירה"/, id);
    assert.doesNotMatch(save.text, /"שמור"/, id);
  }
});

test('tour: Escape ends it; it hides while a dialog is open; "הקודם" and "דלג" move between steps', async () => {
  const app = await bootClean();
  const T = app.VT.ui.tour;
  const ctx = app.VT.ui.app.ctx;
  let ended = null;
  await T.start(ctx, [{ title: 'א', text: '' }, { title: 'ב', text: '', done: () => false }, { title: 'ג', text: '' }], { onEnd: (how) => { ended = how; } });
  await flush();
  assert.strictEqual(tourTitle(app), 'א');
  click(tourBtn(app, 'הבא'));
  await flush();
  assert.strictEqual(tourTitle(app), 'ב');
  assert.match(textOf(tourRoot(app)), /ממתין לפעולה שלכם/);
  click(tourBtn(app, 'הקודם'));
  await flush();
  assert.strictEqual(tourTitle(app), 'א');
  await T.next();
  click(tourBtn(app, 'דלג'));
  await flush();
  assert.strictEqual(tourTitle(app), 'ג');
  app.$('modal-root').appendChild(app.doc.createElement('div'));
  await tick(app);
  assert.strictEqual(tourRoot(app).hidden, true, 'hidden under a dialog');
  app.$('modal-root').children.length = 0;
  await tick(app);
  assert.strictEqual(tourRoot(app).hidden, false);
  (app.doc.listeners.keydown || []).slice().forEach((fn) => fn({ key: 'Escape', preventDefault() {} }));
  assert.strictEqual(T.isActive(), false);
  assert.strictEqual(ended, 'closed');
  assert.strictEqual(tourRoot(app).children.length, 0);
});

test('tour: a step is checked before its view is enforced (an action that opens another screen still completes the step)', async () => {
  const app = await bootClean();
  const T = app.VT.ui.tour;
  const ctx = app.VT.ui.app.ctx;
  let hits = 0;
  await T.start(ctx, [{ title: 'א', text: '', view: 'settings', done: () => { hits += 1; return hits > 1; } }, { title: 'סוף', text: '' }]);
  await flush();
  assert.match(app.win.location.hash, /^#\/settings/);
  await ctx.nav('archive');
  await tick(app);
  assert.strictEqual(tourTitle(app), 'סוף');
  assert.match(app.win.location.hash, /^#\/archive/, 'not dragged back to settings');
  T.stop('closed');
});

test('tour: the performers step counts a chosen position or "all members", never the "not relevant" switch', async () => {
  const app = await bootClean();
  const h = app.VT.dom.h;
  const P = app.VT.ui.setupTours.performersChosen;
  const block = (allOn, posOn, naOn) => h('div', null,
    h('input', { type: 'checkbox', role: 'switch', checked: allOn }), h('input', { type: 'checkbox', checked: posOn }), h('input', { type: 'checkbox', role: 'switch', checked: naOn }));
  assert.strictEqual(P(block(false, false, true)), false);
  assert.strictEqual(P(block(false, true, false)), true);
  assert.strictEqual(P(block(true, false, false)), true);
  assert.strictEqual(P(null), false);
});

test('tour: every setup step with a screen has spotlight steps whose targets exist in the code', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const src = fs.readdirSync(path.join(__dirname, '..', 'js', 'ui')).map((f) => fs.readFileSync(path.join(__dirname, '..', 'js', 'ui', f), 'utf8')).join('\n');
  const tours = fs.readFileSync(path.join(__dirname, '..', 'js', 'ui', 'setupTours.js'), 'utf8');
  const targets = Array.from(tours.matchAll(/target: '([\w-]+)'/g)).map((m) => m[1]).filter((t) => t !== 'save');
  assert.ok(targets.length >= 15);
  targets.forEach((t) => assert.ok(src.indexOf("'data-tour': '" + t + "'") !== -1 || src.indexOf("? null : '" + t + "'") !== -1, 'no element tagged ' + t));
});

test('tour: a typing step ("typed") waits while the field is focused, and advances on blur or Enter with a value; empty never advances', () => {
  const win = { document: null };
  const app = require('./helpers/uiHarness.js');
  return app.boot().then((a) => {
    const typed = a.VT.ui.setupTours.typed;
    const el = () => a.doc.createElement('input');
    const f = el();
    assert.strictEqual(typed(null), false);
    assert.strictEqual(typed(f), false, 'empty');
    f.focus(); f.value = 'ש';
    assert.strictEqual(typed(f), false, 'one character while focused keeps the step');
    f.value = 'שכר';
    assert.strictEqual(typed(f), false, 'still focused');
    f.blur();
    assert.strictEqual(typed(f), true, 'blur with a value advances');
    const g = el();
    g.focus(); g.value = 'x';
    typed(g);
    (g.listeners.keydown || []).forEach((fn) => fn({ key: 'a' }));
    assert.strictEqual(typed(g), false, 'other keys do not count');
    (g.listeners.keydown || []).forEach((fn) => fn({ key: 'Enter' }));
    assert.strictEqual(typed(g), true, 'Enter with a value advances while focused');
    const e = el();
    e.focus(); typed(e);
    (e.listeners.keydown || []).forEach((fn) => fn({ key: 'Enter' }));
    e.blur();
    assert.strictEqual(typed(e), false, 'empty after blur/Enter does not advance');
    void win;
  });
});

test('setup guide (QA 53): buttons only on the open step; done steps show "הושלם" + "פתיחה"; future steps have no button', async () => {
  const app = await bootClean();
  const card = setupCard(app);
  const lis = findAll(card, (n) => n.tag === 'li' && /setup-step\b/.test(n.className));
  const btns = (li) => findAll(li, (n) => n.tag === 'button').map((b) => textOf(b).trim());
  assert.deepStrictEqual(btns(lis[0]), [], 'folder step: done, no action to open');
  assert.match(textOf(lis[0]), /הושלם/);
  assert.deepStrictEqual(btns(lis[1]), ['הדרכה צעד אחר צעד', 'להגדרות: מערכות'], 'open step');
  lis.slice(2).forEach((li) => assert.deepStrictEqual(btns(li), [], 'future step has no button'));
  assert.strictEqual(findAll(card, (n) => /setup-blocked/.test(n.className)).length, 0, 'no warning row');
  assert.strictEqual(S.computeSteps(facts()).optionalTotal, 1);
  // a done step with an action gets only the 'פתיחה' link
  const s = SET.defaultSettings(ACTOR, NOW);
  s.products.list = [{ id: 'prd_a1b2c3d4', name: 'גבייה' }];
  const ctx = app.VT.ui.app.ctx;
  const el = app.VT.ui.setupGuide.card(ctx, S.computeSteps(facts({ settings: s })));
  const done = findAll(el, (n) => n.tag === 'li' && /setup-step\b/.test(n.className))[1];
  assert.deepStrictEqual(btns(done), ['פתיחה']);
  assert.match(textOf(done), /הושלם/);
});
