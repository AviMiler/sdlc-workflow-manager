// Table-driven UI enforcement tests (PERMISSIONS_DESIGN §5, blueprint 5.1): each control is hidden or disabled for a user whose only role lacks its object, and present with it; a bypassed UI is still refused by the store.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const W = require('./helpers/permWorld.js');
const { item } = require('./helpers/fixtures.js');

const { bootAs, flush, click, typeInto, setSelect, inputs, selects, rowByLabel, tab, modalBtn } = H;
const ONE = 'usr_one00001';
const BASE = ['version.view', 'template.view'];

/** Boots as a user whose only role holds exactly `objects` (member of system A). opts: positions, hash, mutate(world), extraMemberships, enforcement. */
async function as(objects, opts) {
  const o = opts || {};
  const w = W.world({ enforcement: o.enforcement, extraRoles: { one: objects }, extraUsers: { [ONE]: { name: 'יחיד', positions: o.positions || [], directRoles: ['one'] } }, extraMemberships: [W.PRD_A + ':' + ONE].concat(o.extraMemberships || []) });
  if (o.mutate) o.mutate(w);
  const app = await bootAs(ONE, { world: w, hash: o.hash });
  app.w = w;
  return app;
}
const openA1 = (objects, opts) => as(objects, Object.assign({}, opts, { hash: '#/version?file=' + encodeURIComponent(W.world().files.a1) }));
const tabs = (app) => findAll(app.$('topbar'), (n) => n.tag === 'button' && /\btab\b/.test(n.className)).map(textOf);
const on = (n) => !!n && !n.disabled;
const buttonText = (app, label) => byText(app.$('view'), 'button', label);
const fieldRow = (app, label) => findAll(app.$('view'), (n) => /(^| )field-row( |$)/.test(n.className) && textOf(n).indexOf(label) !== -1)[0];
const editorOf = (row) => findAll(row, (n) => n.tag === 'fieldset' && n.className === 'field-editor')[0];
const itemByLabel = (doc, label) => { for (const st of doc.stages) for (const i of st.items) if (i.def.label === label) return i; return null; };
const optionsOf = (sel) => findAll(sel, (n) => n.tag === 'option').map((o) => o.value);

// ---- topbar tabs -------------------------------------------------------------------------------------------------------------
const TAB_ROWS = [
  ['תבניות', ['template.view'], []], ['ארכיון', ['version.archive'], []], ['הגדרות', ['products.manage'], []], ['הגדרות', ['settings.manage'], []], ['הרשאות', ['permissions.manage'], []]
];
test('tabs: each tab appears only for the object that opens it; dashboard and my tasks are always there', async () => {
  const bare = await as(['version.view']);
  assert.deepStrictEqual(tabs(bare), ['דשבורד', 'המשימות שלי']);
  for (const [label, objects] of TAB_ROWS) {
    const app = await as(['version.view'].concat(objects));
    assert.ok(tabs(app).indexOf(label) !== -1, label + ' with ' + objects.join());
  }
});

// ---- dashboard ---------------------------------------------------------------------------------------------------------------
test('dashboard: "new version" and CSV export need version.create / version.export; the empty-state action needs version.create', async () => {
  const none = await as(BASE);
  assert.ok(!buttonText(none, 'גירסה חדשה'));
  assert.ok(!buttonText(none, 'ייצוא CSV'));
  const full = await as(BASE.concat(['version.create', 'version.export']));
  assert.ok(buttonText(full, 'גירסה חדשה') && buttonText(full, 'ייצוא CSV'));
  const emptyNo = await as(BASE, { mutate: (w) => { w.versions = {}; } });
  assert.ok(!buttonText(emptyNo, 'יצירת גירסה חדשה'));
  const emptyYes = await as(BASE.concat(['version.create']), { mutate: (w) => { w.versions = {}; } });
  assert.ok(buttonText(emptyYes, 'יצירת גירסה חדשה'));
});

// ---- new version -------------------------------------------------------------------------------------------------------------
test('new version: the system picker lists only systems where the user may create; none -> a banner', async () => {
  const some = await as(BASE.concat(['version.create']));
  await some.VT.ui.app.ctx.nav('versionNew');
  await flush();
  assert.deepStrictEqual(optionsOf(selects(rowByLabel(some.$('view'), 'מערכת'))[0]), [W.PRD_A], 'system B is not offered');
  const off = await as(BASE.concat(['version.create']), { enforcement: 'off' });
  await off.VT.ui.app.ctx.nav('versionNew');
  await flush();
  assert.deepStrictEqual(optionsOf(selects(rowByLabel(off.$('view'), 'מערכת'))[0]), [W.PRD_A, W.PRD_B], 'with enforcement off every system is offered');
  const none = await as(BASE);
  await none.VT.ui.app.ctx.nav('versionNew');
  await flush();
  assert.ok(textOf(none.$('view')).indexOf('אין לך הרשאה ליצור גירסה באף מערכת') !== -1);
  assert.ok(!buttonText(none, 'צור גירסה'));
});

// ---- version header ----------------------------------------------------------------------------------------------------------
test('version header: the detail inputs are disabled without version.meta.edit', async () => {
  const no = await openA1(['version.view']);
  const name = () => inputs(rowByLabel(no.$('view'), 'שם'))[0];
  assert.ok(name().disabled);
  assert.ok(selects(rowByLabel(no.$('view'), 'סוג'))[0].disabled);
  const yes = await openA1(['version.view', 'version.meta.edit']);
  assert.ok(on(inputs(rowByLabel(yes.$('view'), 'שם'))[0]));
});

test('status select: disabled without status.set/release; "released" is offered only with version.release', async () => {
  const sel = (app) => selects(rowByLabel(app.$('view'), 'סטטוס'))[0];
  const none = await openA1(['version.view']);
  assert.ok(sel(none).disabled);
  const set = await openA1(['version.view', 'version.status.set']);
  assert.ok(on(sel(set)));
  assert.ok(optionsOf(sel(set)).indexOf('released') === -1 && optionsOf(sel(set)).indexOf('testing') !== -1);
  const rel = await openA1(['version.view', 'version.release']);
  assert.ok(on(sel(rel)));
  assert.ok(optionsOf(sel(rel)).indexOf('released') !== -1);
  assert.ok(optionsOf(sel(rel)).indexOf('testing') === -1, 'release alone does not allow other status changes');
});

test('release gate: without version.gate.override a warning gate is a blocking message; with it the confirmation is offered', async () => {
  const warn = (w) => { w.docs.a1.rules.releaseGate = 'warn'; };
  const blocked = await openA1(['version.view', 'version.release'], { mutate: warn });
  setSelect(selects(rowByLabel(blocked.$('view'), 'סטטוס'))[0], 'released');
  await flush();
  assert.ok(textOf(blocked.$('modal-root')).indexOf('לא ניתן לעבור') !== -1);
  assert.ok(textOf(blocked.$('modal-root')).indexOf('עקיפת שער') !== -1);
  click(modalBtn(blocked, 'סגור'));
  await flush();
  assert.strictEqual(blocked.VT.ui.router.hasUnsaved(), false, 'nothing was changed');
  const allowed = await openA1(['version.view', 'version.release', 'version.gate.override'], { mutate: warn });
  setSelect(selects(rowByLabel(allowed.$('view'), 'סטטוס'))[0], 'released');
  await flush();
  assert.ok(textOf(allowed.$('modal-root')).indexOf('שדות שלא הושלמו') !== -1);
  assert.ok(modalBtn(allowed, 'המשך בכל זאת'));
});

// ---- fields ------------------------------------------------------------------------------------------------------------------
test('field rows: the value editors and the due/assignee details are disabled without version.fill', async () => {
  const no = await openA1(['version.view']);
  assert.ok(editorOf(fieldRow(no, 'Branch')).disabled);
  assert.ok(findAll(fieldRow(no, 'Branch'), (n) => n.tag === 'fieldset' && /field-details/.test(n.className))[0].disabled);
  const yes = await openA1(['version.view', 'version.fill']);
  assert.ok(on(editorOf(fieldRow(yes, 'Branch'))));
});

test('approval and go/no-go buttons need version.fill AND the field position when permissions are enforced', async () => {
  const noPos = await openA1(['version.view', 'version.fill']);
  assert.ok(byText(fieldRow(noPos, 'אישור QA'), 'button', 'אשר').disabled, 'filling is not enough: the position qa is missing');
  const withPos = await openA1(['version.view', 'version.fill'], { positions: ['qa'] });
  assert.ok(on(byText(fieldRow(withPos, 'אישור QA'), 'button', 'אשר')));
  assert.ok(byText(fieldRow(withPos, 'אישור CAB'), 'button', 'אשר').disabled, 'but only that position');
  const gonogo = findAll(fieldRow(withPos, 'החלטת Go/No-Go'), (n) => n.tag === 'button' && textOf(n) === 'Go');
  assert.ok(gonogo.some((b) => !b.disabled) && gonogo.some((b) => b.disabled));
  const noFill = await openA1(['version.view'], { positions: ['qa'] });
  assert.ok(byText(fieldRow(noFill, 'אישור QA'), 'button', 'אשר').disabled);
});

test('with enforcement off the approval buttons stay enabled and are refused on click, as before', async () => {
  const app = await openA1(['version.view'], { enforcement: 'off' });
  const btn = byText(fieldRow(app, 'אישור CAB'), 'button', 'אשר');
  assert.ok(on(btn));
  click(btn);
  assert.ok(textOf(fieldRow(app, 'אישור CAB')).indexOf('אין לך את התפקיד הנדרש') !== -1);
});

// ---- embed, screens, structure, rules, pull ----------------------------------------------------------------------------------
const withEmbed = (w) => { w.docs.a1.stages[0].items.push(item('itm_embd0001', 'embed', 'לוח בקרה', { config: { url: 'https://example.com/board' } })); };

test('embed "שנה כתובת" and the linked-screens panel editing need version.screens.edit', async () => {
  const no = await openA1(['version.view'], { mutate: withEmbed });
  assert.strictEqual(byText(fieldRow(no, 'לוח בקרה'), 'button', 'שנה כתובת'), undefined);
  click(byText(no.$('view'), 'button', 'מסכים מקושרים (0)'));
  assert.ok(findAll(no.$('view'), (n) => n.tag === 'button' && textOf(n) === '+ הוספת מסך').every((b) => b.hidden));
  const yes = await openA1(['version.view', 'version.screens.edit'], { mutate: withEmbed });
  assert.ok(byText(fieldRow(yes, 'לוח בקרה'), 'button', 'שנה כתובת'));
  click(byText(yes.$('view'), 'button', 'מסכים מקושרים (0)'));
  assert.ok(findAll(yes.$('view'), (n) => n.tag === 'button' && textOf(n) === '+ הוספת מסך').some((b) => !b.hidden));
});

test('structure tab: read-only without version.structure.edit; rules editor follows version.rules.edit on its own; pull needs structure.edit', async () => {
  const openStructure = async (objects) => { const app = await openA1(objects); click(byText(app.$('view'), 'button', 'מבנה')); await flush(); return app; };
  const rulesSelect = (app) => selects(rowByLabel(app.$('view'), 'שער שחרור (מעבר לסטטוס released)'))[0];
  const none = await openStructure(['version.view']);
  assert.ok(textOf(none.$('view')).indexOf('לקריאה בלבד') !== -1);
  assert.ok(!buttonText(none, '+ שלב'));
  assert.ok(rulesSelect(none).disabled);
  assert.ok(!buttonText(none, 'משוך שדות חדשים מהתבנית'));
  const structure = await openStructure(['version.view', 'version.structure.edit']);
  assert.ok(buttonText(structure, '+ שלב'));
  assert.ok(rulesSelect(structure).disabled, 'structure.edit does not include the rules');
  assert.ok(buttonText(structure, 'משוך שדות חדשים מהתבנית'));
  const rules = await openStructure(['version.view', 'version.rules.edit']);
  assert.ok(!buttonText(rules, '+ שלב'), 'builder stays read-only');
  assert.ok(on(rulesSelect(rules)));
});

test('print and CSV of a version need version.export', async () => {
  const no = await openA1(['version.view']);
  assert.ok(!buttonText(no, 'הדפסה'));
  assert.ok(!buttonText(no, 'ייצוא CSV'));
  const yes = await openA1(['version.view', 'version.export']);
  assert.ok(buttonText(yes, 'הדפסה') && buttonText(yes, 'ייצוא CSV'));
});

// ---- templates ---------------------------------------------------------------------------------------------------------------
const menuTrigger = (app) => findAll(app.$('view'), (n) => n.tag === 'button' && (n.attrs['aria-label'] === 'פעולות נוספות' || n.attrs.title === 'פעולות נוספות'))[0];
const openTemplates = async (objects) => { const app = await as(objects); click(tab(app, 'תבניות')); await flush(); return app; };

test('templates: new card needs template.create; the card menu offers clone (create) and rename/hide (edit) accordingly', async () => {
  const view = await openTemplates(['template.view']);
  assert.ok(!buttonText(view, '+ תבנית חדשה'));
  assert.strictEqual(menuTrigger(view), undefined);
  const create = await openTemplates(['template.view', 'template.create']);
  assert.ok(buttonText(create, '+ תבנית חדשה'));
  click(menuTrigger(create));
  assert.ok(H.menuItem(create.$('view'), 'שכפול') && !H.menuItem(create.$('view'), 'שינוי שם') && !H.menuItem(create.$('view'), 'הסתרה'));
  const edit = await openTemplates(['template.view', 'template.edit']);
  assert.ok(!buttonText(edit, '+ תבנית חדשה'));
  click(menuTrigger(edit));
  assert.ok(!H.menuItem(edit.$('view'), 'שכפול') && H.menuItem(edit.$('view'), 'שינוי שם') && H.menuItem(edit.$('view'), 'הסתרה'));
});

test('template builder is read-only without template.edit, and the route is refused without template.view', async () => {
  const hash = '#/templates?templateId=tpl_default_regular';
  const ro = await as(['template.view'], { hash });
  assert.ok(textOf(ro.$('view')).indexOf('לקריאה בלבד') !== -1);
  assert.ok(!buttonText(ro, '+ שלב'));
  const rw = await as(['template.view', 'template.edit'], { hash });
  assert.ok(buttonText(rw, '+ שלב'));
  const denied = await as(['version.view'], { hash });
  assert.ok(textOf(denied.$('view')).indexOf('אין לך הרשאה לצפות בתבניות') !== -1);
  assert.ok(!buttonText(denied, '+ שלב'));
});

// ---- settings ----------------------------------------------------------------------------------------------------------------
test('settings: the systems card follows products.manage; the positions card and parameters follow settings.manage', async () => {
  const open = async (objects) => { const app = await as(['version.view'].concat(objects)); click(tab(app, 'הגדרות')); await flush(); return app; };
  const addButtons = (app, title) => findAll(W.cardOf(app, title), (n) => n.tag === 'button' && textOf(n) === '+ הוספה');
  const products = await open(['products.manage']);
  assert.strictEqual(addButtons(products, 'מערכות').length, 1);
  assert.strictEqual(addButtons(products, 'תפקידים').length, 0);
  assert.ok(findAll(products.$('view'), (n) => n.tag === 'input' && n.attrs.type === 'number').every((n) => n.disabled));
  const settings = await open(['settings.manage']);
  assert.strictEqual(addButtons(settings, 'מערכות').length, 0);
  assert.strictEqual(addButtons(settings, 'תפקידים').length, 1);
  assert.ok(findAll(settings.$('view'), (n) => n.tag === 'input' && n.attrs.type === 'number').every((n) => !n.disabled));
});

// ---- user menu ---------------------------------------------------------------------------------------------------------------
test('"my positions" is read-only under enforcement unless the user holds permissions.manage', async () => {
  const openMenu = async (app) => { click(findAll(app.$('topbar'), (n) => n.tag === 'button' && /user-btn/.test(n.className))[0]); click(byText(app.$('topbar'), 'button', 'התפקידים שלי')); await flush(); };
  const plain = await as(BASE);
  await openMenu(plain);
  assert.strictEqual(modalBtn(plain, 'שמור'), undefined);
  assert.ok(findAll(plain.$('modal-root'), (n) => n.tag === 'input' && n.attrs.type === 'checkbox').every((n) => n.disabled));
  const admin = await as(BASE.concat(['permissions.manage']));
  await openMenu(admin);
  assert.ok(modalBtn(admin, 'שמור'));
});

// ---- bypass ------------------------------------------------------------------------------------------------------------------
test('a stale or bypassed UI is still refused: a save without the object shows the refusal and keeps the edit', async () => {
  const app = await openA1(['version.view', 'version.fill']);
  const row = fieldRow(app, 'Branch');
  const perms = app.mem.peek('config/permissions.json');
  perms.roles.list.find((r) => r.id === 'one').objects = ['version.view'];
  app.mem.put('config/permissions.json', JSON.stringify(perms));
  typeInto(inputs(editorOf(row))[0], 'main');
  click(buttonText(app, 'שמור'));
  await flush();
  const text = app.errorToasts().join(' ');
  assert.ok(text.indexOf('מילוי שדות') !== -1, 'the message names the missing permission');
  assert.ok(app.VT.ui.router.hasUnsaved(), 'the edit is still in the form');
  assert.strictEqual(itemByLabel(app.mem.peek('versions/' + W.world().files.a1), 'Branch').value.data.text, undefined);
});

test('with enforcement on, what the form really sends (text, task tick, due date) is accepted by the authorizer', async () => {
  const app = await openA1(['version.view', 'version.fill']);
  typeInto(inputs(editorOf(fieldRow(app, 'Branch')))[0], 'main');
  const tick = inputs(editorOf(fieldRow(app, 'Code Review הושלם')))[0];
  tick.checked = true;
  require('./helpers/fakeDom.js').fire(tick, 'change');
  click(buttonText(app, 'שמור'));
  await flush();
  assert.deepStrictEqual(app.errorToasts(), []);
  const doc = app.mem.peek('versions/' + W.world().files.a1);
  assert.strictEqual(itemByLabel(doc, 'Branch').value.data.text, 'main');
  assert.strictEqual(itemByLabel(doc, 'Code Review הושלם').value.data.done, true);
});
