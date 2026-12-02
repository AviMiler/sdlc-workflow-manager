// UI tests for the "אחריות וחברים" tab (managers, members, join requests, who-fills-what with chips and the picker), the settings owners card, the creation picks and the template builder lists.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const W = require('./helpers/permWorld.js');
const { el } = require('./helpers/permFixtures.js');

const { bootAs, flush, click, typeInto, setSelect, selects, inputs, rowByLabel, tab, modalBtn, viewText, checkboxOf, setChecked } = H;
const LEAD = 'usr_lead0001';
const SYS = 'usr_sys00001';
const NONE = 'usr_none0001';
const hashFor = (file) => '#/version?file=' + encodeURIComponent(file);
const pos = (id, extra) => Object.assign({ kind: 'position', id }, extra || {});
const usr = (id) => ({ kind: 'user', id });
const doc = (app, w) => app.mem.peek('versions/' + w.files.a1);
const itemOf = (d, label) => d.stages.reduce((f, s) => f || s.items.find((i) => i.def.label === label), null);

async function openTab(userId, w, file) {
  Object.keys(w.versions).forEach((f) => { w.versions[f].rules.requireNoteOnOverride = false; }); // editing lists authored by the creator would ask for an override note
  const app = await bootAs(userId, { world: w, hash: hashFor(file || w.files.a1) });
  click(byText(app.$('view'), 'button', 'אחריות וחברים'));
  await flush();
  return app;
}
const saveBtn = (app) => byText(app.$('view'), 'button', 'שמור');
const rowFor = (app, label) => findAll(app.$('view'), (n) => n.tag === 'tr' && textOf(n).indexOf(label) !== -1)[0];
const pick = async (app, selectIndex, value) => { setSelect(selects(app.$('modal-root'))[selectIndex], value); click(modalBtn(app, 'הוספה')); await flush(); };

test('the tab shows managers (the owner tagged read-only), members with how they joined, and the who-fills table with the empty-list texts', async () => {
  const w = W.world();
  const app = await openTab(LEAD, w);
  const text = viewText(app);
  assert.ok(text.indexOf('אחראי מערכת') !== -1, 'the system owner is tagged');
  assert.ok(text.indexOf('יוצר הגירסה') !== -1 && text.indexOf('הוספה ידנית') !== -1);
  assert.ok(text.indexOf('כל חברי הגירסה') !== -1, 'an open field says so');
  assert.ok(byText(app.$('view'), 'button', 'הוספת חבר'), 'a manager edits');
});

test('a decision field with an empty approvers list says so, exactly: "לא הוגדרו מאשרים" (nobody approves)', async () => {
  const w = W.world();
  itemOf(w.docs.a1, 'אישור QA').access = el({ responsible: [], approvers: [] });
  const app = await openTab(LEAD, w);
  assert.ok(textOf(rowFor(app, 'אישור QA')).indexOf('לא הוגדרו מאשרים') !== -1);
  assert.strictEqual(textOf(rowFor(app, 'אישור CAB')).indexOf('לא הוגדרו מאשרים'), -1, 'a field with approvers does not say it');
});

test('a damaged list shows a visible warning in the tab and on the field, the field is closed, and the manager resets it', async () => {
  const w = W.world();
  itemOf(w.docs.a1, 'Branch').access = Object.assign(el({}), { responsible: 'dev' });
  const app = await openTab(LEAD, w);
  assert.ok(textOf(rowFor(app, 'Branch')).indexOf('רשימה פגומה') !== -1);
  click(byText(rowFor(app, 'Branch'), 'button', 'איפוס הרשימה'));
  click(saveBtn(app));
  await flush();
  assert.deepStrictEqual(itemOf(doc(app, w), 'Branch').access.responsible, []);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('a damaged list closes the field in the form with a visible warning', async () => {
  const w = W.world();
  itemOf(w.docs.a1, 'Branch').access = Object.assign(el({}), { responsible: 'dev' });
  const app = await bootAs(LEAD, { world: w, hash: hashFor(w.files.a1) });
  assert.ok(viewText(app).indexOf('רשימות האחראים של השדה פגומות') !== -1);
  const row = findAll(app.$('view'), (n) => /(^| )field-row( |$)/.test(n.className) && textOf(n).indexOf('Branch') !== -1)[0];
  assert.ok(findAll(row, (n) => n.tag === 'fieldset' && n.className === 'field-editor')[0].disabled);
});

test('the settings owners card survives a null owner entry and warns about it', async () => {
  const w = W.world();
  const app = await bootAs('usr_boss0001', { world: w });
  const settings = app.mem.peek('config/settings.json');
  settings.owners['prd_a1b2c3d4:usr_bad00001'] = null;
  app.mem.put('config/settings.json', JSON.stringify(settings));
  const again = await bootAs('usr_boss0001', { fakeFs: app.mem });
  click(tab(again, 'הגדרות'));
  await flush();
  assert.deepStrictEqual(again.errorToasts(), []);
  assert.ok(textOf(W.cardOf(again, 'אחראי מערכת')).indexOf('ערכי אחראי מערכת פגומים דולגו') !== -1);
});

test('a plain member sees the tab read-only: no add / remove controls', async () => {
  const app = await openTab(SYS, W.world());
  assert.ok(viewText(app).indexOf('מי אחראי על מה') !== -1);
  assert.strictEqual(byText(app.$('view'), 'button', 'הוספת חבר'), undefined);
  assert.strictEqual(byText(app.$('view'), 'button', 'הוספת מנהל'), undefined);
  assert.strictEqual(byText(app.$('view'), 'button', '+ הוספה'), undefined);
});

test('a version without any manager or system owner shows the banner', async () => {
  const w = W.world();
  w.docs.b1.managers = {};
  const app = await openTab('usr_boss0001', w, w.files.b1);
  assert.ok(viewText(app).indexOf('לגירסה זו אין מנהל') !== -1);
});

test('the manager adds a member and a manager through the picker; saving writes both with the history', async () => {
  const w = W.world();
  const app = await openTab(LEAD, w);
  click(byText(app.$('view'), 'button', 'הוספת חבר'));
  await pick(app, 0, NONE);
  click(byText(app.$('view'), 'button', 'הוספת מנהל'));
  await pick(app, 0, SYS);
  click(saveBtn(app));
  await flush();
  const saved = doc(app, w);
  assert.strictEqual(saved.members[NONE].via, 'manual');
  assert.strictEqual(saved.managers[SYS].hidden, false);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('removing a member hides the element (never deletes it)', async () => {
  const w = W.world();
  const app = await openTab(LEAD, w);
  const row = findAll(app.$('view'), (n) => n.className === 'access-row' && textOf(n).indexOf('משתמש מערכת') !== -1)[0];
  click(byText(row, 'button', 'הסרה'));
  click(saveBtn(app));
  await flush();
  assert.deepStrictEqual(app.errorToasts(), []);
  assert.strictEqual(doc(app, w).members[SYS].hidden, true);
});

test('picking a user for a field adds the list row and makes them a member via field, visibly; picking a position adds no member', async () => {
  const w = W.world();
  const app = await openTab(LEAD, w);
  const row = rowFor(app, 'קישור Epic / Jira');
  click(byText(row, 'button', '+ הוספה'));
  await pick(app, 0, NONE);
  assert.ok(textOf(app.$('toast-root')).indexOf('נוסף לגירסה כחבר') !== -1);
  click(byText(rowFor(app, 'קישור Epic / Jira'), 'button', '+ הוספה'));
  await pick(app, 1, 'qa');
  click(saveBtn(app));
  await flush();
  const saved = doc(app, w);
  assert.deepStrictEqual(itemOf(saved, 'קישור Epic / Jira').access.responsible, [usr(NONE), pos('qa')]);
  assert.strictEqual(saved.members[NONE].via, 'field');
  assert.strictEqual(Object.keys(saved.members).indexOf('qa'), -1);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('a restricted list offers only its positions and their holders; nobody holding the position gives the hint', async () => {
  const w = W.world();
  const app = await openTab(LEAD, w);
  click(byText(rowFor(app, 'Branch'), 'button', '+ הוספה'));
  const modal = textOf(app.$('modal-root'));
  assert.ok(modal.indexOf('אין משתמשים בתפקיד זה') !== -1, 'nobody in the world holds dev');
  assert.ok(modal.indexOf('אין תפקידים זמינים') !== -1, 'the only allowed position (dev) is already in the list');
  assert.strictEqual(findAll(app.$('modal-root'), (n) => n.tag === 'option').filter((o) => o.value === 'qa').length, 0, 'a position outside the restriction is not offered');
});

test('a suggested row shows "הוצע"; confirming rewrites the list without the mark', async () => {
  const w = W.world();
  itemOf(w.docs.a1, 'קישור Epic / Jira').access = el({ responsible: [pos('qa', { suggested: true })] });
  const app = await openTab(LEAD, w);
  const row = rowFor(app, 'קישור Epic / Jira');
  assert.ok(textOf(row).indexOf('הוצע') !== -1);
  click(byText(row, 'button', 'אישור ההצעה'));
  click(saveBtn(app));
  await flush();
  assert.deepStrictEqual(itemOf(doc(app, w), 'קישור Epic / Jira').access.responsible, [pos('qa')]);
});

test('"החל על כל שדות השלב" copies the stage list into its fields and reports rows a restricted field could not take', async () => {
  const w = W.world();
  w.docs.a1.stages[1].access = el({ responsible: [pos('dev'), usr(NONE)] });
  itemOf(w.docs.a1, 'Code Freeze').access = el({ responsible: [] });
  const app = await openTab(LEAD, w);
  const stageRow = findAll(app.$('view'), (n) => n.tag === 'tr' && /access-stage-row/.test(n.className) && textOf(n).indexOf('פיתוח') !== -1)[0];
  click(byText(stageRow, 'button', 'החל על כל שדות השלב'));
  assert.ok(textOf(app.$('toast-root')).indexOf('חלק מהאחראים לא הועתקו לשדות המוגבלים לתפקיד') !== -1, 'the user holds no dev position');
  click(saveBtn(app));
  await flush();
  const saved = doc(app, w);
  assert.deepStrictEqual(itemOf(saved, 'Branch').access.responsible, [pos('dev')], 'the restricted field takes the position only');
  assert.deepStrictEqual(itemOf(saved, 'Code Freeze').access.responsible.map((e) => e.id), ['dev', NONE], 'an unrestricted field takes the whole list');
  assert.deepStrictEqual(itemOf(saved, 'Branch').access.restrict, { responsible: ['dev'] });
});

test('pending join requests of this version are listed for the manager with approve and reject', async () => {
  const w = W.world();
  Object.keys(w.versions).forEach((f) => { w.versions[f].rules.requireNoteOnOverride = false; });
  const asNone = await bootAs(NONE, { world: w });
  assert.strictEqual(await asNone.VT.ui.accessRequest.submitRequest(asNone.VT.ui.app.ctx, { scopeType: 'version', scopeId: w.docs.a1.id, productId: W.PRD_A, file: w.files.a1, message: 'אפשר?' }), true);
  const lead = await bootAs(LEAD, { fakeFs: asNone.mem, hash: hashFor(w.files.a1) });
  click(byText(lead.$('view'), 'button', 'אחריות וחברים'));
  await flush();
  assert.ok(viewText(lead).indexOf('בקשות הצטרפות') !== -1 && viewText(lead).indexOf('אפשר?') !== -1);
  const reqRow = findAll(lead.$('view'), (n) => n.className === 'access-row' && textOf(n).indexOf('אפשר?') !== -1)[0];
  click(byText(reqRow, 'button', 'אישור'));
  await flush();
  await flush();
  assert.strictEqual(lead.mem.peek('versions/' + w.files.a1).members[NONE].via, 'approved');
});

test('settings: a system owner is added and removed in the "אחראי מערכת" card and saved as owner elements', async () => {
  const w = W.world();
  const app = await bootAs('usr_boss0001', { world: w });
  click(tab(app, 'הגדרות'));
  await flush();
  const card = W.cardOf(app, 'אחראי מערכת');
  const row = findAll(card, (n) => n.tag === 'tr' && textOf(n).indexOf('חיוב') !== -1)[0];
  setSelect(selects(row)[0], SYS);
  click(byText(row, 'button', 'הוספת אחראי'));
  const lead = findAll(W.cardOf(app, 'אחראי מערכת'), (n) => n.tag === 'tr' && textOf(n).indexOf('גבייה') !== -1)[0];
  click(byText(lead, 'button', 'הסרה'));
  click(byText(app.$('view'), 'button', 'שמור'));
  await flush();
  const owners = app.mem.peek('config/settings.json').owners;
  assert.strictEqual(owners[W.PRD_B + ':' + SYS].hidden, false);
  assert.strictEqual(owners[W.PRD_A + ':' + LEAD].hidden, true, 'removed owners are hidden, not deleted');
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('creating a version: the template positions list their holders; the picked user becomes a member via field and joins the lists', async () => {
  const w = W.world({ extraUsers: { usr_qa000001: { name: 'בודק', positions: ['qa'] } } });
  const app = await bootAs(LEAD, { world: w });
  await app.VT.ui.app.ctx.nav('versionNew');
  await flush();
  const view = app.$('view');
  setSelect(selects(rowByLabel(view, 'תבנית'))[0], 'tpl_default_regular');
  assert.ok(textOf(view).indexOf('בחירת אנשים לפי תפקידי התבנית') !== -1);
  assert.ok(textOf(view).indexOf('אין משתמשים בתפקיד זה') !== -1, 'a position nobody holds says so');
  typeInto(inputs(rowByLabel(view, 'שם הגירסה'))[0], 'עם בחירה');
  typeInto(inputs(rowByLabel(view, 'מספר גירסה'))[0], '9.1.0');
  setChecked(checkboxOf(view, 'בודק'), true);
  click(byText(view, 'button', 'צור גירסה'));
  await flush();
  const file = Array.from(app.mem.files.keys()).find((k) => k.startsWith('versions/') && app.mem.peek(k).meta.versionNumber.value === '9.1.0');
  const created = app.mem.peek(file);
  assert.strictEqual(created.members.usr_qa000001.via, 'field');
  assert.strictEqual(created.members[LEAD].via, 'creator');
  assert.ok(itemOf(created, 'אישור QA').access.responsible.some((e) => e.kind === 'user' && e.id === 'usr_qa000001'));
  assert.deepStrictEqual(itemOf(created, 'אישור QA').access.restrict, { responsible: ['qa'], approvers: ['qa'] });
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('template builder: the fill and approve position lists are edited with checkboxes and saved as access elements; empty means open / nobody', async () => {
  const w = W.world({ enforcement: 'off' });
  const app = await bootAs('usr_boss0001', { world: w });
  await H.openTemplate(app, 'שחרור רגיל');
  click(H.fieldCard(app, 'אישור QA'));
  await flush();
  const insp = H.inspectorOf(app);
  assert.ok(textOf(insp).indexOf('תפקידים ממלאים') !== -1 && textOf(insp).indexOf('תפקידים מאשרים') !== -1);
  assert.ok(textOf(insp).indexOf('ריק: כל חברי הגירסה') !== -1 && textOf(insp).indexOf('ריק: אין מאשרים') !== -1);
  setChecked(checkboxOf(rowByLabel(insp, 'תפקידים מאשרים'), 'DBA'), true);
  click(H.btnNamed(H.inspectorOf(app), 'החל'));
  click(byText(H.savebarOf(app), 'button', 'שמור'));
  await flush();
  const path = H.tplPathByName(app, 'שחרור רגיל');
  const saved = itemOf(app.mem.peek(path), 'אישור QA');
  assert.deepStrictEqual(saved.access.approvers.map((e) => e.id), ['qa', 'dba']);
  assert.deepStrictEqual(saved.access.responsible.map((e) => e.id), ['qa']);
  assert.strictEqual('ownerRole' in saved.def, false);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('my tasks lists a field by name, by position or through the approvers, never for an empty list', async () => {
  const w = W.world({ enforcement: 'off' });
  itemOf(w.docs.a1, 'Branch').access = el({ responsible: [usr(NONE)] });
  const app = await bootAs(NONE, { world: w });
  click(tab(app, 'המשימות שלי'));
  await flush();
  assert.ok(viewText(app).indexOf('Branch') !== -1);
  assert.ok(viewText(app).indexOf('נבחרתי בשמי') !== -1);
  assert.strictEqual(viewText(app).indexOf('קישור Epic / Jira'), -1, 'an open field (empty list) is nobody\'s task');
});

test('damaged lists are summarized at the top of the table: how many and which fields', async () => {
  const w = W.world();
  itemOf(w.docs.a1, 'Branch').access = Object.assign(el({}), { responsible: 'dev' });
  itemOf(w.docs.a1, 'Code Freeze').access = null;
  const app = await openTab(LEAD, w);
  const banner = findAll(app.$('view'), (n) => /(^| )access-damaged( |$)/.test(n.className))[0];
  assert.ok(banner, 'a summary banner');
  assert.ok(textOf(banner).indexOf('2') !== -1 && textOf(banner).indexOf('Branch') !== -1 && textOf(banner).indexOf('Code Freeze') !== -1);
  const clean = await openTab(LEAD, W.world());
  assert.strictEqual(findAll(clean.$('view'), (n) => /(^| )access-damaged( |$)/.test(n.className)).length, 0);
});
