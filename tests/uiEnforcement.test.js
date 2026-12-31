// Table-driven UI enforcement tests (PERMISSIONS_DESIGN §5, Layer B): each control is hidden or disabled for a user whose only role lacks its object, or who is not on the version team in a position that performs the field (design 4.3, 4.4), and present with it; a bypassed UI is still refused by the store.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const W = require('./helpers/permWorld.js');
const { item } = require('./helpers/fixtures.js');
const { el } = require('./helpers/permFixtures.js');
const TEAM = require('../js/core/team.js');

const { bootAs, flush, click, typeInto, setSelect, inputs, selects, rowByLabel, tab, modalBtn } = H;
const ONE = 'usr_one00001';
const BASE = ['template.view'];
const NEUTRAL = 'version.archive'; // an object that opens no control on the version screen (filler where a role needs at least one object)

/**
 * Boots as a user whose only role holds exactly `objects`, on the team of version A1 (and member of system A). Every value field of A1 except the approval and go/no-go ones is performed by "all members",
 * and every position the version uses has a filler holder, so only the objects and the user's team positions decide.
 * opts: teamPositions (the positions the user is assigned to, default ['dev']), unstaffed (positions left without any holder), hash, mutate(world), extraMemberships, enforcement, owner (the user owns system A), notMember (not on the team).
 */
async function as(objects, opts) {
  const o = opts || {};
  const w = W.world({ enforcement: o.enforcement, extraRoles: { one: objects }, extraUsers: { [ONE]: { name: 'יחיד', positions: o.positions || [], directRoles: ['one'] } }, extraMemberships: [W.PRD_A + ':' + ONE].concat(o.extraMemberships || []), extraOwners: o.owner ? [W.PRD_A + ':' + ONE] : [] });
  w.docs.a1.stages.forEach((s) => s.items.forEach((i) => { if (i.access && ['approval', 'gonogo'].indexOf(i.def.type) === -1) i.access = el({ performers: 'all' }); }));
  if (o.mutate) o.mutate(w);
  const team = w.docs.a1.team;
  TEAM.positionsOfDoc(w.docs.a1).filter((p) => (o.unstaffed || []).indexOf(p) === -1).forEach((p) => { team[p + ':usr_fill0001'] = el({ hidden: false }); });
  if (!o.notMember) (o.teamPositions || ['dev']).forEach((p) => { team[p + ':' + ONE] = el({ hidden: false }); });
  const app = await bootAs(ONE, { world: w, hash: o.hash });
  app.w = w;
  return app;
}
const openA1 = (objects, opts) => as(objects, Object.assign({}, opts, { hash: '#/version?file=' + encodeURIComponent(W.world().files.a1) }));
const tabs = (app) => findAll(app.$('topbar'), (n) => n.tag === 'button' && /\btab\b/.test(n.className)).map(textOf);
const on = (n) => !!n && !n.disabled;
const buttonText = (app, label) => byText(app.$('view'), 'button', label);
const fieldRow = (app, label) => findAll(app.$('view'), (n) => /(^| )field-row( |$)/.test(n.className) && textOf(n).indexOf(label) !== -1)[0];
/** the field's value shows no editor: no fieldset, no input / select / button inside it (the due date is a separate part of the row) */
const readOnlyData = (row) => { const slot = row && findAll(row, (n) => n.className === 'field-value')[0]; return !!slot && !findAll(slot, (n) => ['fieldset', 'input', 'select', 'button'].indexOf(n.tag) !== -1).length; };
const editorOf = (row) => findAll(row, (n) => n.tag === 'fieldset' && n.className === 'field-editor')[0];
const itemByLabel = (doc, label) => { for (const st of doc.stages) for (const i of st.items) if (i.def.label === label) return i; return null; };
const optionsOf = (sel) => findAll(sel, (n) => n.tag === 'option').map((o) => o.value);

// ---- topbar tabs -------------------------------------------------------------------------------------------------------------
const TAB_ROWS = [
  ['תבניות', ['template.view'], []], ['הגדרות', ['products.manage'], []], ['הגדרות', ['settings.manage'], []], ['הרשאות', ['permissions.manage'], []], ['MCP', ['mcp.manage'], []]
];
test('tabs: each tab appears only for the object that opens it; dashboard, my tasks, the component library, the archive (open viewing) and AI approvals are always there', async () => {
  const bare = await as([NEUTRAL]);
  assert.deepStrictEqual(tabs(bare), ['שחרורים', 'מצב המערכות', 'המשימות שלי', 'ספריית רכיבים', 'ארכיון', 'אישורי AI'], 'the component library is open for reading; everyone has their own AI approvals');
  for (const [label, objects] of TAB_ROWS) {
    const app = await as([NEUTRAL].concat(objects));
    assert.ok(tabs(app).indexOf(label) !== -1, label + ' with ' + objects.join());
  }
});

// ---- dashboard ---------------------------------------------------------------------------------------------------------------
test('dashboard: "new version" and its empty-state action appear for a system owner only; CSV export is open to everyone', async () => {
  const none = await as(BASE);
  assert.ok(!buttonText(none, 'גירסה חדשה'));
  assert.ok(buttonText(none, 'ייצוא'), 'export needs no object');
  const owner = await as(BASE, { owner: true });
  assert.ok(buttonText(owner, 'גירסה חדשה') && buttonText(owner, 'ייצוא'));
  const emptyNo = await as(BASE, { mutate: (w) => { w.versions = {}; } });
  assert.ok(!buttonText(emptyNo, 'יצירת גירסה חדשה'));
  const emptyYes = await as(BASE, { owner: true, mutate: (w) => { w.versions = {}; } });
  assert.ok(buttonText(emptyYes, 'יצירת גירסה חדשה'));
});

// ---- new version -------------------------------------------------------------------------------------------------------------
test('new version: the system picker lists only the systems the user owns; none -> a banner', async () => {
  const some = await as(BASE, { owner: true });
  await some.VT.ui.app.ctx.nav('versionNew');
  await flush();
  assert.deepStrictEqual(optionsOf(selects(rowByLabel(some.$('view'), 'מערכת'))[0]), [W.PRD_A], 'system B is not offered');
  const off = await as(BASE, { enforcement: 'off' });
  await off.VT.ui.app.ctx.nav('versionNew');
  await flush();
  assert.deepStrictEqual(optionsOf(selects(rowByLabel(off.$('view'), 'מערכת'))[0]), [W.PRD_A, W.PRD_B], 'with enforcement off every system is offered');
  const none = await as(BASE);
  await none.VT.ui.app.ctx.nav('versionNew');
  await flush();
  assert.ok(textOf(none.$('view')).indexOf('אינך אחראי של אף מערכת') !== -1);
  assert.ok(!buttonText(none, 'צור גירסה'));
});

// ---- version header ----------------------------------------------------------------------------------------------------------
test('version header: the detail inputs are disabled without version.meta.edit, and for a non-member even with it', async () => {
  const notMember = await openA1(['version.meta.edit'], { notMember: true });
  assert.ok(inputs(rowByLabel(notMember.$('view'), 'שם'))[0].disabled, 'a non-member only reads');
  const no = await openA1([NEUTRAL]);
  const name = () => inputs(rowByLabel(no.$('view'), 'שם'))[0];
  assert.ok(name().disabled);
  assert.ok(rowByLabel(no.$('view'), 'תגיות'), 'the tags row is shown');
  const yes = await openA1([NEUTRAL, 'version.meta.edit']);
  assert.ok(on(inputs(rowByLabel(yes.$('view'), 'שם'))[0]));
});

const lifecycleItems = (app) => { click(H.btnNamed(app.$('view'), 'פעולות נוספות')); return findAll(app.$('view'), (n) => n.attrs.role === 'menuitem').map((n) => textOf(n).trim()).filter((t) => ['שחרור', 'השהיה', 'חידוש', 'ביטול גירסה'].indexOf(t) !== -1); };

test('lifecycle actions in the "⋯" menu: none without status.set/release; "release" is offered only with version.release; hold and cancel need version.status.set', async () => {
  const none = await openA1([NEUTRAL]);
  assert.deepStrictEqual(lifecycleItems(none), []);
  const set = await openA1([NEUTRAL, 'version.status.set']);
  assert.deepStrictEqual(lifecycleItems(set), ['השהיה', 'ביטול גירסה']);
  const rel = await openA1([NEUTRAL, 'version.release']);
  assert.deepStrictEqual(lifecycleItems(rel), ['שחרור'], 'release alone does not allow other status changes');
  assert.strictEqual(findAll(none.$('view'), (n) => n.tag === 'select' && findAll(n, (o) => o.tag === 'option' && o.value === 'testing').length > 0).length, 0, 'there is no manual status select any more');
});

test('release gate: without version.gate.override a warning gate is a blocking message; with it the confirmation is offered', async () => {
  const warn = (w) => { w.docs.a1.rules.releaseGate = 'warn'; };
  const blocked = await openA1([NEUTRAL, 'version.release'], { mutate: warn });
  H.pickMenu(blocked.$('view'), 'פעולות נוספות', 'שחרור');
  await flush();
  assert.ok(textOf(blocked.$('modal-root')).indexOf('לא ניתן לעבור') !== -1);
  assert.ok(textOf(blocked.$('modal-root')).indexOf('עקיפת שער') !== -1);
  click(modalBtn(blocked, 'סגירה'));
  await flush();
  assert.strictEqual(blocked.VT.ui.router.hasUnsaved(), false, 'nothing was changed');
  const allowed = await openA1([NEUTRAL, 'version.release', 'version.gate.override'], { mutate: warn });
  H.pickMenu(allowed.$('view'), 'פעולות נוספות', 'שחרור');
  await flush();
  assert.ok(textOf(allowed.$('modal-root')).indexOf('שדות שלא הושלמו') !== -1);
  assert.ok(modalBtn(allowed, 'המשך בכל זאת'));
});

// ---- fields ------------------------------------------------------------------------------------------------------------------
test('field rows: the value editors and the due date are disabled for a user who is not on the version team; no object is needed to fill a field', async () => {
  const notMember = await openA1([NEUTRAL], { notMember: true });
  assert.ok(readOnlyData(fieldRow(notMember, 'Branch')), 'an "all members" field needs a place on the team');
  const no = await openA1(['template.view']);
  assert.ok(on(editorOf(fieldRow(no, 'Branch'))), 'there is no version.fill any more: the team decides');
  assert.ok(findAll(fieldRow(no, 'Branch'), (n) => n.className === 'field-planning-ro')[0], 'the responsible people line, as text, for an editor');
  assert.ok(!findAll(fieldRow(notMember, 'Branch'), (n) => n.tag === 'fieldset' || n.tag === 'input' || n.tag === 'select').length, 'a non-editor sees no controls, the due date and the responsible people included');
});

test('a field performed by positions is editable only for a user on the team in one of them; an unstaffed position locks the field for everyone and says so', async () => {
  const performedBy = (positions) => (w) => { w.docs.a1.stages[1].items.find((i) => i.def.label === 'Branch').access = el({ performers: positions }); };
  const plain = await openA1([NEUTRAL], { mutate: performedBy(['qa']) });
  assert.ok(readOnlyData(fieldRow(plain, 'Branch')), 'on the team, but in dev');
  assert.ok(on(editorOf(fieldRow(plain, 'Code Review הושלם'))), 'a field of the user\'s own position stays editable');
  const holder = await openA1([NEUTRAL], { mutate: performedBy(['qa']), teamPositions: ['qa'] });
  assert.ok(on(editorOf(fieldRow(holder, 'Branch'))));
  const either = await openA1([NEUTRAL], { mutate: performedBy(['qa', 'dba']), teamPositions: ['dba'] });
  assert.ok(on(editorOf(fieldRow(either, 'Branch'))), 'any one of the positions');
  const unstaffed = await openA1([NEUTRAL], { mutate: performedBy(['qa']), teamPositions: ['dev', 'qa'], unstaffed: ['qa'] });
  assert.ok(on(editorOf(fieldRow(unstaffed, 'Branch'))), 'the user themself holds qa here, so qa is staffed');
  const nobody = await openA1([NEUTRAL, 'members.manage', 'scope.all'], { mutate: performedBy(['qa']), unstaffed: ['qa'] });
  assert.ok(readOnlyData(fieldRow(nobody, 'Branch')), 'no bypass for scope.all or a manager');
  assert.match(textOf(fieldRow(nobody, 'Branch')), /ממתין לשיבוץ: QA/);
  assert.ok(String(fieldRow(nobody, 'Branch').className).indexOf('is-waiting') !== -1);
});

test('a field without valid performers is closed to everyone and shows a banner pointing to the structure tab', async () => {
  const app = await openA1([NEUTRAL], { mutate: (w) => { delete w.docs.a1.stages[1].items.find((i) => i.def.label === 'Branch').access; } });
  assert.ok(readOnlyData(fieldRow(app, 'Branch')));
  assert.match(textOf(fieldRow(app, 'Branch')), /אין מבצעים תקינים/);
});

test('approval of kind "any": the buttons are enabled for a user on the team in the field\'s position only (not for another position, not without a place on the team)', async () => {
  const noPos = await openA1([NEUTRAL]);
  assert.strictEqual(byText(fieldRow(noPos, 'אישור QA'), 'button', 'אשר'), undefined, 'on the team in dev, not qa');
  const withPos = await openA1([NEUTRAL], { teamPositions: ['qa'] });
  assert.ok(on(byText(fieldRow(withPos, 'אישור QA'), 'button', 'אשר')));
  assert.strictEqual(byText(fieldRow(withPos, 'אישור CAB'), 'button', 'אשר'), undefined, 'but only that position');
  assert.match(textOf(fieldRow(withPos, 'אישור QA')), /נדרש אישור של אחד מ: QA/);
  const outsider = await openA1([NEUTRAL], { notMember: true });
  assert.strictEqual(byText(fieldRow(outsider, 'אישור QA'), 'button', 'אשר'), undefined);
  const unstaffed = await openA1([NEUTRAL], { teamPositions: ['dev'], unstaffed: ['qa'] });
  assert.strictEqual(byText(fieldRow(unstaffed, 'אישור QA'), 'button', 'אשר'), undefined);
  assert.match(textOf(fieldRow(unstaffed, 'אישור QA')), /ממתין לשיבוץ: QA/);
});

test('approval of kind "all" and go/no-go: a row per position, enabled only for the positions the user is assigned to', async () => {
  const kindAll = (w) => {
    const i = w.docs.a1.stages[2].items.find((x) => x.def.label === 'אישור QA');
    i.def.config = Object.assign({}, i.def.config, { approvalMode: 'all' });
    i.access = el({ performers: ['qa', 'dba'] });
  };
  const app = await openA1([NEUTRAL], { teamPositions: ['qa'], mutate: kindAll });
  const slot = (key) => findAll(fieldRow(app, 'אישור QA'), (n) => n.className === 'list-row approval-slot' && n.dataset.position === key)[0];
  assert.ok(on(byText(slot('qa'), 'button', 'אשר')));
  assert.strictEqual(byText(slot('dba'), 'button', 'אשר'), undefined);
  assert.match(textOf(fieldRow(app, 'אישור QA')), /נדרש אישור של כל התפקידים: QA, DBA/);
  const gonogo = findAll(fieldRow(app, 'החלטת Go/No-Go'), (n) => n.tag === 'button' && textOf(n) === 'Go');
    assert.strictEqual(gonogo.length, 1, 'only the qa vote is open to a user assigned to qa; the other positions show text');
});

test('with enforcement off the approval buttons stay enabled and are refused on click, as before', async () => {
  const app = await openA1(['template.view'], { enforcement: 'off' });
  const btn = byText(fieldRow(app, 'אישור CAB'), 'button', 'אשר');
  assert.ok(on(btn));
  click(btn);
  assert.ok(textOf(fieldRow(app, 'אישור CAB')).indexOf('אינך משובץ לתפקיד שמבצע את השדה') !== -1);
});

// ---- screens, structure, rules, pull ----------------------------------------------------------------------------------------

test('the linked-screens panel editing needs version.screens.edit', async () => {
  const no = await openA1([NEUTRAL]);
  click(byText(no.$('view'), 'button', 'מסכים'));
  assert.ok(findAll(no.$('view'), (n) => n.tag === 'button' && textOf(n) === '+ הוספת מסך').every((b) => b.hidden));
  const yes = await openA1([NEUTRAL, 'version.screens.edit']);
  click(byText(yes.$('view'), 'button', 'מסכים'));
  assert.ok(findAll(yes.$('view'), (n) => n.tag === 'button' && textOf(n) === '+ הוספת מסך').some((b) => !b.hidden));
});

test('structure tab: read-only without version.structure.edit; rules editor follows version.rules.edit on its own; pull needs structure.edit', async () => {
  const openStructure = async (objects) => { const app = await openA1(objects); click(byText(app.$('view'), 'button', 'מבנה')); await flush(); return app; };
  const rulesSelect = (app) => selects(rowByLabel(app.$('view'), 'שער שחרור (מעבר לסטטוס שוחרר)'))[0];
  const none = await openStructure([NEUTRAL]);
  assert.ok(textOf(none.$('view')).indexOf('לקריאה בלבד') !== -1);
  assert.ok(!buttonText(none, '+ שלב'));
  assert.ok(rulesSelect(none).disabled);
  assert.ok(!buttonText(none, 'משוך שדות חדשים מהתבנית'));
  const structure = await openStructure([NEUTRAL, 'version.structure.edit']);
  assert.ok(buttonText(structure, '+ שלב'));
  assert.ok(rulesSelect(structure).disabled, 'structure.edit does not include the rules');
  assert.ok(buttonText(structure, 'משוך שדות חדשים מהתבנית'));
  const rules = await openStructure([NEUTRAL, 'version.rules.edit']);
  assert.ok(!buttonText(rules, '+ שלב'), 'builder stays read-only');
  assert.ok(on(rulesSelect(rules)));
});

test('print and CSV of a version are open to everyone, member or not', async () => {
  for (const opts of [{}, { notMember: true }]) {
    const app = await openA1(['template.view'], opts);
    assert.ok(buttonText(app, 'הדפסה') && buttonText(app, 'ייצוא CSV'), JSON.stringify(opts));
  }
});

// ---- templates ---------------------------------------------------------------------------------------------------------------
const menuTrigger = (app) => findAll(app.$('view'), (n) => n.tag === 'button' && (n.attrs['aria-label'] === 'פעולות נוספות' || n.attrs.title === 'פעולות נוספות'))[0];
const openTemplates = async (objects) => { const app = await as(objects); click(tab(app, 'תבניות')); await flush(); return app; };

test('templates: new card needs template.create; the card menu offers clone (create) and rename/hide (edit) accordingly', async () => {
  const view = await openTemplates(['template.view']);
  assert.ok(!buttonText(view, 'תבנית חדשה'));
  assert.strictEqual(menuTrigger(view), undefined);
  const create = await openTemplates(['template.view', 'template.create']);
  assert.ok(buttonText(create, 'תבנית חדשה'));
  click(menuTrigger(create));
  assert.ok(H.menuItem(create.$('view'), 'שכפול') && !H.menuItem(create.$('view'), 'שינוי שם') && !H.menuItem(create.$('view'), 'הסתרה'));
  const edit = await openTemplates(['template.view', 'template.edit']);
  assert.ok(!buttonText(edit, 'תבנית חדשה'));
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
  const denied = await as([NEUTRAL], { hash });
  assert.ok(textOf(denied.$('view')).indexOf('אין לך הרשאה לצפות בתבניות') !== -1);
  assert.ok(!buttonText(denied, '+ שלב'));
});

// ---- settings ----------------------------------------------------------------------------------------------------------------
test('settings: the systems card follows products.manage; the positions card and parameters follow settings.manage', async () => {
  const open = async (objects) => { const app = await as([NEUTRAL].concat(objects)); click(tab(app, 'הגדרות')); await flush(); return app; };
  const addButtons = (app, title) => findAll(W.cardOf(app, title), (n) => n.tag === 'button' && textOf(n) === '+ הוספה');
  const products = await open(['products.manage']);
  assert.strictEqual(addButtons(products, 'מערכות').length, 1);
  assert.strictEqual(addButtons(products, 'תפקידים').length, 0);
  const numbers = (app, title) => findAll(W.cardOf(app, title), (n) => n.tag === 'input' && n.attrs.type === 'number');
  assert.ok(numbers(products, 'פרמטרים').every((n) => n.disabled));
  assert.strictEqual(numbers(products, 'מערכות').length, 0, 'no risk rule in the systems card (it is per template, under template.edit)');
  const settings = await open(['settings.manage']);
  assert.strictEqual(addButtons(settings, 'מערכות').length, 0);
  assert.strictEqual(addButtons(settings, 'תפקידים').length, 1);
  assert.ok(numbers(settings, 'פרמטרים').every((n) => !n.disabled));
});

// ---- user menu ---------------------------------------------------------------------------------------------------------------
test('"my positions" is read-only under enforcement unless the user holds permissions.manage', async () => {
  const openMenu = async (app) => { click(findAll(app.$('topbar'), (n) => n.tag === 'button' && /user-btn/.test(n.className))[0]); click(byText(app.$('topbar'), 'button', 'התפקידים שלי')); await flush(); };
  const plain = await as(BASE);
  await openMenu(plain);
  assert.ok(modalBtn(plain, 'שמירה'), 'the own name stays editable');
  assert.ok(findAll(plain.$('modal-root'), (n) => n.tag === 'input' && n.attrs.type === 'checkbox').every((n) => n.disabled));
  const admin = await as(BASE.concat(['permissions.manage']));
  await openMenu(admin);
  assert.ok(modalBtn(admin, 'שמירה'));
});

// ---- bypass ------------------------------------------------------------------------------------------------------------------
test('a stale or bypassed UI is still refused: a save by a user removed from the team in the meantime shows the refusal and keeps the edit', async () => {
  const app = await openA1([NEUTRAL]);
  const row = fieldRow(app, 'Branch');
  const file = 'versions/' + W.world().files.a1;
  const disk = app.mem.peek(file);
  disk.team['dev:' + ONE].hidden = true; // another manager removed the user after the form was opened
  app.mem.put(file, JSON.stringify(disk));
  typeInto(inputs(editorOf(row))[0], 'main');
  click(buttonText(app, 'שמירה'));
  await flush();
  const text = app.errorToasts().join(' ');
  assert.ok(text.indexOf('אינך משובץ לתפקיד שמבצע את השדה') !== -1, text);
  assert.ok(app.VT.ui.router.hasUnsaved(), 'the edit is still in the form');
  assert.strictEqual(itemByLabel(app.mem.peek(file), 'Branch').value.data.text, undefined);
});

test('with enforcement on, what the form really sends (text, task tick, due date) is accepted by the authorizer', async () => {
  const app = await openA1([NEUTRAL]);
  typeInto(inputs(editorOf(fieldRow(app, 'Branch')))[0], 'main');
  const tick = inputs(editorOf(fieldRow(app, 'Code Review הושלם')))[0];
  tick.checked = true;
  require('./helpers/fakeDom.js').fire(tick, 'change');
  click(buttonText(app, 'שמירה'));
  await flush();
  assert.deepStrictEqual(app.errorToasts(), []);
  const doc = app.mem.peek('versions/' + W.world().files.a1);
  assert.strictEqual(itemByLabel(doc, 'Branch').value.data.text, 'main');
  assert.strictEqual(itemByLabel(doc, 'Code Review הושלם').value.data.done, true);
});
