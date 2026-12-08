// Tests for js/ui/sideListsPanel.js + its wiring in versionHeader / versionForm / myTasks / saveFlow: the "רשימות צד" side panel (type picker, add, fill, rename, hide / restore, columns, read-only, print, CSV), over the real version form.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText, fire } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const W = require('./helpers/permWorld.js');
const { bootSignedIn, bootAs, flush, click, typeInto } = H;
const { makeVersionDoc, DANA, T0 } = require('./helpers/fixtures.js');
const E = require('../js/core/elements.js');

const PRODUCT = { id: 'prd_test0001', name: 'גבייה', hidden: false };
const VFILE = 'ver_test.json';
const plain = (x) => JSON.parse(JSON.stringify(x));
const cls = (n, c) => String(n.className).split(' ').indexOf(c) !== -1;
const ofClass = (root, c) => findAll(root, (n) => n.nodeType === 1 && cls(n, c));
const rowEl = (data, over) => E.newElement(Object.assign({ hidden: false, order: 10, data }, over || {}), DANA, T0);
const listEl = (type, name, rows, over) => Object.assign(E.newElement(Object.assign({ name, type, config: {}, hidden: false, order: 10 }, over || {}), DANA, T0), { entries: rows || {} });

/** Signed-in app (no permissions file: open) with a version holding `lists`; app.session is the open form's session. */
async function open(lists, opts) {
  const app = await bootSignedIn();
  app.ctx = app.VT.ui.app.ctx;
  app.ctx.settings.products.list.push(PRODUCT);
  if (opts && opts.readOnly) app.ctx.readOnly = true;
  const track = app.ctx.trackSession;
  app.ctx.trackSession = (s) => { app.session = s; return track(s); };
  const doc = makeVersionDoc();
  doc.meta.productId.value = PRODUCT.id;
  if (lists) doc.sideLists = lists;
  if (opts && opts.mutate) opts.mutate(doc);
  app.mem.put('versions/' + VFILE, JSON.stringify(doc));
  await app.ctx.nav('version', { file: VFILE });
  await flush();
  return app;
}

const view = (app) => app.$('view');
const panel = (app) => ofClass(view(app), 'sidelists-panel')[0];
const screensPanel = (app) => ofClass(view(app), 'screens-panel')[0];
const handle = (app) => ofClass(view(app), 'sidedrawer-handle')[0];
const drawer = (app) => ofClass(view(app), 'sidedrawer')[0];
const tabBtn = (app, label) => findAll(view(app), (n) => n.tag === 'button' && n.attrs.role === 'tab' && textOf(n).trim().indexOf(label) === 0)[0];
/** opens the drawer (if closed) on the side lists tab */
const openPanel = (app) => { if (drawer(app).hidden) click(handle(app)); click(tabBtn(app, 'רשימות צד')); };
const cards = (app) => ofClass(panel(app), 'sidelist-card');
const cardName = (card) => textOf(ofClass(card, 'sidelist-name')[0]).trim();
const btn = (root, label) => byText(root, 'button', label);
const dirty = (app) => plain(app.session.dirtyPaths()).sort();
const field = (root, label) => findAll(root, (n) => (n.tag === 'input' || n.tag === 'select') && n.attrs['aria-label'] === label)[0];
const tile = (app, label) => ofClass(panel(app), 'tp-tile').find((t) => textOf(ofClass(t, 'tp-label')[0]).trim() === label);
const widgetRows = (card) => ofClass(card, 'lw-row');
const save = async (app) => { click(btn(view(app), 'שמור')); await flush(); };
const disk = (app) => app.mem.peek('versions/' + VFILE);

async function addList(app, typeLabel, name) {
  click(btn(panel(app), '+ הוספת רשימה'));
  click(tile(app, typeLabel));
  typeInto(field(panel(app), 'שם הרשימה'), name);
  click(btn(panel(app), 'הוספה'));
  await flush();
}

// ---------- header and panel ----------

test('the drawer handle shows both counts, toggles the drawer (aria-expanded / aria-controls), and the side lists are its first tab', async () => {
  const app = await open({ lst_aaaaaaaa: listEl('list_text', 'א'), lst_bbbbbbbb: listEl('list_text', 'ב', {}, { hidden: true }) });
  assert.strictEqual(handle(app).attrs['aria-label'], 'רשימות ומסכים: רשימות צד (1) · מסכים מקושרים (0)');
  assert.strictEqual(handle(app).attrs['aria-controls'], drawer(app).attrs.id);
  assert.strictEqual(handle(app).attrs['aria-expanded'], 'false');
  assert.strictEqual(drawer(app).hidden, true);
  click(handle(app));
  assert.strictEqual(drawer(app).hidden, false);
  assert.strictEqual(handle(app).attrs['aria-expanded'], 'true');
  const tabs = findAll(drawer(app), (n) => n.tag === 'button' && n.attrs.role === 'tab');
  assert.deepStrictEqual(tabs.map((t) => textOf(t).trim()), ['רשימות צד (1)', 'מסכים מקושרים (0)'], 'side lists first');
  click(tabBtn(app, 'רשימות צד'));
  assert.strictEqual(tabBtn(app, 'רשימות צד').attrs['aria-selected'], 'true');
  assert.strictEqual(panel(app).parent.hidden, false);
  assert.strictEqual(screensPanel(app).parent.hidden, true, 'the screens tab is not shown');
  click(handle(app));
  assert.strictEqual(drawer(app).hidden, true, 'the handle toggles');
  assert.strictEqual(handle(app).attrs['aria-expanded'], 'false');
});

test('the drawer closes with its own button (focus returns to the handle) and with Escape; Escape does nothing while closed', async () => {
  const app = await open();
  fire(app.doc, 'keydown', { key: 'Escape' });
  assert.strictEqual(drawer(app).hidden, true);
  click(handle(app));
  click(btn(drawer(app), 'סגירה'));
  assert.strictEqual(drawer(app).hidden, true);
  assert.strictEqual(handle(app).attrs['aria-expanded'], 'false');
  assert.strictEqual(app.doc.focused, handle(app));
  click(handle(app));
  assert.strictEqual(drawer(app).hidden, false);
  fire(app.doc, 'keydown', { key: 'Escape' });
  assert.strictEqual(drawer(app).hidden, true);
  assert.strictEqual(handle(app).attrs['aria-expanded'], 'false');
});

test('the last active tab is remembered, also across a rebuild of the form; the handle lives in the version view only and is a no-print element', async () => {
  const app = await open();
  click(handle(app));
  click(tabBtn(app, 'מסכים מקושרים'));
  assert.strictEqual(screensPanel(app).parent.hidden, false);
  assert.strictEqual(panel(app).parent.hidden, true);
  await app.ctx.nav('version', { file: VFILE }); // the form is rebuilt
  await flush();
  assert.strictEqual(drawer(app).hidden, true, 'a rebuilt form starts closed');
  click(handle(app));
  assert.strictEqual(tabBtn(app, 'מסכים מקושרים').attrs['aria-selected'], 'true', 'the screens tab is still the active one');
  click(tabBtn(app, 'רשימות צד'));
  assert.strictEqual(panel(app).parent.hidden, false);
  assert.ok(cls(handle(app), 'no-print') && cls(drawer(app), 'no-print'), 'hidden in print');
  assert.strictEqual(ofClass(view(app), 'wi-header')[0] && findAll(ofClass(view(app), 'wi-header')[0], (n) => n.tag === 'button' && /^(רשימות צד|מסכים מקושרים) \(\d+\)$/.test(textOf(n).trim())).length, 0, 'no header buttons any more');
});

test('with no lists the panel says so; the header counts zero', async () => {
  const app = await open();
  assert.strictEqual(handle(app).attrs['aria-label'], 'רשימות ומסכים: רשימות צד (0) · מסכים מקושרים (0)');
  openPanel(app);
  assert.match(textOf(panel(app)), /אין רשימות צד/);
  assert.strictEqual(cards(app).length, 0);
});

// ---------- add ----------

test('the add form offers exactly the eight list types with their palette label and description, not the other field types', async () => {
  const app = await open();
  openPanel(app);
  click(btn(panel(app), '+ הוספת רשימה'));
  const labels = ofClass(panel(app), 'tp-tile').map((t) => textOf(ofClass(t, 'tp-label')[0]).trim());
  assert.deepStrictEqual(labels, ['טבלה דינמית', 'צ׳קליסט דינמי', 'רשימת קישורים', 'רשימת טקסט', 'רשימת משימות', 'שלבי פריסה', 'מפתח וערך', 'סיכונים ובעיות']);
  assert.match(textOf(tile(app, 'רשימת משימות')), /משימות עם אחראי ותאריך/, 'the description of the builder palette');
  assert.ok(ofClass(tile(app, 'רשימת משימות'), 'icon-ft-list_tasks').length === 1, 'the palette icon');
});

test('adding a list writes one sidelist:lst_* element (name, type, empty config, order 10), shows its card, updates the header count, and saving puts it on disk with the signed-in user as author', async () => {
  const app = await open();
  openPanel(app);
  await addList(app, 'רשימת טקסט', '  הערות צד  ');
  assert.deepStrictEqual(dirty(app).length, 1);
  const path = dirty(app)[0];
  assert.match(path, /^sidelist:lst_[a-z0-9]{8}$/);
  assert.deepStrictEqual(plain(E.contentOf(app.session.get(path))), { name: 'הערות צד', type: 'list_text', config: {}, hidden: false, order: 10 });
  assert.strictEqual(cards(app).length, 1);
  assert.strictEqual(cardName(cards(app)[0]), 'הערות צד');
  assert.match(textOf(cards(app)[0]), /רשימת טקסט/);
  assert.strictEqual(handle(app).attrs['aria-label'], 'רשימות ומסכים: רשימות צד (1) · מסכים מקושרים (0)');
  assert.strictEqual(btn(panel(app), 'הוספה'), undefined, 'the form closed');
  await save(app);
  const id = path.split(':')[1];
  assert.strictEqual(disk(app).sideLists[id].name, 'הערות צד');
  assert.strictEqual(disk(app).sideLists[id].rev, 1);
  assert.strictEqual(disk(app).sideLists[id].by.name, 'דנה כהן');
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('a second list is placed after the first (order +10)', async () => {
  const app = await open({ lst_aaaaaaaa: listEl('list_text', 'ראשונה', {}, { order: 30 }) });
  openPanel(app);
  await addList(app, 'מפתח וערך', 'שנייה');
  const added = dirty(app)[0];
  assert.strictEqual(app.session.get(added).order, 40);
  assert.deepStrictEqual(cards(app).map(cardName), ['ראשונה', 'שנייה']);
});

test('an invalid add (no name, no type) shows the problem and marks nothing dirty', async () => {
  const app = await open();
  openPanel(app);
  click(btn(panel(app), '+ הוספת רשימה'));
  click(btn(panel(app), 'הוספה'));
  assert.match(textOf(ofClass(panel(app), 'form-error')[0]), /יש להזין שם לרשימה/);
  assert.match(textOf(ofClass(panel(app), 'form-error')[0]), /יש לבחור סוג רשימה/);
  click(tile(app, 'רשימת טקסט'));
  typeInto(field(panel(app), 'שם הרשימה'), '   ');
  click(btn(panel(app), 'הוספה'));
  assert.match(textOf(ofClass(panel(app), 'form-error')[0]), /יש להזין שם לרשימה/);
  assert.deepStrictEqual(dirty(app), []);
  assert.strictEqual(cards(app).length, 0);
  click(btn(panel(app), 'ביטול'));
  assert.ok(btn(panel(app), '+ הוספת רשימה'), 'cancelling closes the form');
});

test('a table list asks for its columns with the builder column editor: it needs a named column; the saved config holds the columns and nothing of minRows / allowNoContent', async () => {
  const app = await open();
  openPanel(app);
  click(btn(panel(app), '+ הוספת רשימה'));
  click(tile(app, 'טבלה דינמית'));
  typeInto(field(panel(app), 'שם הרשימה'), 'בדיקות');
  assert.ok(ofClass(panel(app), 'columns-editor').length === 1, 'the builder column editor');
  assert.strictEqual(byText(panel(app), 'label', 'מספר שורות מינימלי'), undefined, 'no minRows control');
  click(btn(panel(app), 'הוספה'));
  assert.match(textOf(ofClass(panel(app), 'form-error')[0]), /לפחות עמודה אחת/);
  assert.deepStrictEqual(dirty(app), []);
  click(btn(panel(app), '+ עמודה'));
  click(btn(panel(app), 'הוספה'));
  assert.match(textOf(ofClass(panel(app), 'form-error')[0]), /לכל עמודה חייב להיות שם/);
  typeInto(field(panel(app), 'שם העמודה'), 'שם בדיקה');
  click(btn(panel(app), 'הוספה'));
  await flush();
  const cfg = app.session.get(dirty(app)[0]).config;
  assert.deepStrictEqual(Object.keys(cfg), ['columns']);
  assert.deepStrictEqual(plain(cfg.columns.map((c) => [c.label, c.kind, /^col_[a-z0-9]{8}$/.test(c.id)])), [['שם בדיקה', 'text', true]]);
  const card = cards(app)[0];
  assert.deepStrictEqual(findAll(card, (n) => n.tag === 'th').map((n) => textOf(n).trim()).filter(Boolean), ['שם בדיקה', 'שם בדיקה']); // screen header + the widget's own print header
});

// ---------- fill ----------

test('a list is filled with the list-field widget: "+ הוספת שורה" adds a row element under the list, typing edits it, and saving writes both', async () => {
  const app = await open();
  openPanel(app);
  await addList(app, 'רשימת משימות', 'מטלות');
  const card = () => cards(app)[0];
  click(btn(card(), '+ הוספת שורה'));
  await flush();
  assert.strictEqual(widgetRows(card()).length, 1);
  const listPath = dirty(app).find((p) => p.indexOf('.entries.') === -1);
  const rowPath = dirty(app).find((p) => p.indexOf('.entries.') !== -1);
  assert.match(rowPath, new RegExp('^' + listPath + '\\.entries\\.row_[a-z0-9]{8}$'));
  const title = findAll(widgetRows(card())[0], (n) => n.tag === 'input' && n.attrs['aria-label'] === 'משימה')[0];
  typeInto(title, 'לבדוק לוגים');
  assert.strictEqual(app.session.get(rowPath).data.title, 'לבדוק לוגים');
  assert.strictEqual(app.session.dirty[rowPath].baseRev, null);
  await save(app);
  const id = listPath.split(':')[1];
  const rows = Object.keys(disk(app).sideLists[id].entries);
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(disk(app).sideLists[id].entries[rows[0]].data.title, 'לבדוק לוגים');
  assert.strictEqual(disk(app).sideLists[id].entries[rows[0]].by.id, app.ctx.user.id);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('typing in a cell does not rebuild the widget (the same input node stays, so focus survives the form-wide refresh)', async () => {
  const app = await open({ lst_aaaaaaaa: listEl('list_text', 'הערות', { row_aaaaaaaa: rowEl({ text: 'א' }) }) });
  openPanel(app);
  const input = () => findAll(cards(app)[0], (n) => n.tag === 'input' && n.attrs['aria-label'] === 'טקסט')[0];
  const first = input();
  typeInto(first, 'אב');
  typeInto(first, 'אבג');
  assert.strictEqual(input(), first);
  assert.strictEqual(app.session.get('sidelist:lst_aaaaaaaa.entries.row_aaaaaaaa').data.text, 'אבג');
  assert.deepStrictEqual(dirty(app), ['sidelist:lst_aaaaaaaa.entries.row_aaaaaaaa']);
});

test('removing a never-saved row drops it from the pending edits; removing a saved row hides it (never deletes) and "שחזור" brings it back', async () => {
  const app = await open({ lst_aaaaaaaa: listEl('list_text', 'הערות', { row_aaaaaaaa: rowEl({ text: 'שמורה' }) }) });
  openPanel(app);
  click(btn(cards(app)[0], '+ הוספת שורה'));
  await flush();
  assert.strictEqual(widgetRows(cards(app)[0]).length, 2);
  const fresh = dirty(app).find((p) => p !== 'sidelist:lst_aaaaaaaa.entries.row_aaaaaaaa');
  click(btn(widgetRows(cards(app)[0])[1], 'הסרה'));
  assert.deepStrictEqual(dirty(app), [], 'the new row was only pending');
  assert.strictEqual(app.session.get(fresh), undefined);
  click(btn(widgetRows(cards(app)[0])[0], 'הסרה'));
  assert.strictEqual(app.session.get('sidelist:lst_aaaaaaaa.entries.row_aaaaaaaa').hidden, true);
  assert.deepStrictEqual(dirty(app), ['sidelist:lst_aaaaaaaa.entries.row_aaaaaaaa']);
  click(btn(cards(app)[0], 'שורה אחת מוסתרת'));
  click(btn(widgetRows(cards(app)[0])[0], 'שחזור'));
  assert.deepStrictEqual(dirty(app), [], 'back to the saved content');
});

// ---------- rename, hide, restore ----------

test('renaming rewrites the list element only (the rows are untouched); a blank name is refused', async () => {
  const app = await open({ lst_aaaaaaaa: listEl('list_text', 'ישן', { row_aaaaaaaa: rowEl({ text: 'שורה' }) }) });
  openPanel(app);
  click(btn(cards(app)[0], 'שינוי שם'));
  typeInto(field(panel(app), 'שם הרשימה'), '  ');
  click(btn(panel(app), 'שמירה'));
  assert.match(textOf(ofClass(panel(app), 'form-error')[0]), /יש להזין שם לרשימה/);
  assert.deepStrictEqual(dirty(app), []);
  typeInto(field(panel(app), 'שם הרשימה'), 'חדש');
  click(btn(panel(app), 'שמירה'));
  assert.deepStrictEqual(dirty(app), ['sidelist:lst_aaaaaaaa']);
  assert.deepStrictEqual(plain(E.contentOf(app.session.get('sidelist:lst_aaaaaaaa'))), { name: 'חדש', type: 'list_text', config: {}, hidden: false, order: 10 });
  assert.strictEqual(cardName(cards(app)[0]), 'חדש');
  assert.strictEqual(widgetRows(cards(app)[0]).length, 1, 'the rows are still there');
  assert.strictEqual(app.session.dirty['sidelist:lst_aaaaaaaa'].baseRev, 1);
});

test('hiding a saved list sets hidden (never deletes), drops it from the header count; "הצג מוסתרות" lists it and "שחזור" restores it to the saved state', async () => {
  const app = await open({ lst_aaaaaaaa: listEl('list_text', 'הערות', { row_aaaaaaaa: rowEl({ text: 'שורה' }) }) });
  openPanel(app);
  click(btn(cards(app)[0], 'הסתרה'));
  assert.strictEqual(app.session.get('sidelist:lst_aaaaaaaa').hidden, true);
  assert.deepStrictEqual(dirty(app), ['sidelist:lst_aaaaaaaa']);
  assert.strictEqual(cards(app).length, 0);
  assert.strictEqual(handle(app).attrs['aria-label'], 'רשימות ומסכים: רשימות צד (0) · מסכים מקושרים (0)');
  click(btn(panel(app), 'הצג מוסתרות (1)'));
  assert.strictEqual(cards(app).length, 1);
  assert.match(textOf(cards(app)[0]), /מוסתרת/);
  click(btn(cards(app)[0], 'שחזור'));
  assert.deepStrictEqual(dirty(app), []);
  assert.strictEqual(cards(app).length, 1);
  assert.strictEqual(widgetRows(cards(app)[0]).length, 1, 'the rows survived the hide and restore');
});

test('hiding a list that was never saved just drops it together with the rows added to it', async () => {
  const app = await open();
  openPanel(app);
  await addList(app, 'רשימת טקסט', 'זמנית');
  click(btn(cards(app)[0], '+ הוספת שורה'));
  await flush();
  assert.strictEqual(dirty(app).length, 2);
  click(btn(cards(app)[0], 'הסתרה'));
  assert.deepStrictEqual(dirty(app), []);
  assert.strictEqual(cards(app).length, 0);
  assert.deepStrictEqual(Object.keys(app.session.working.sideLists || {}), []);
});

// ---------- columns ----------

test('"עריכת עמודות" (tables only) edits the columns: add and rename are written on the list element; a saved column is hidden, never dropped, and its kind cannot be changed', async () => {
  const cols = [{ id: 'col_aaaaaaaa', label: 'שם', kind: 'text' }];
  const app = await open({ lst_aaaaaaaa: listEl('list_table', 'טבלה', { row_aaaaaaaa: rowEl({ cells: { col_aaaaaaaa: 'ערך' } }) }, { config: { columns: cols } }), lst_bbbbbbbb: listEl('list_text', 'טקסט', {}, { order: 20 }) });
  openPanel(app);
  assert.strictEqual(btn(cards(app)[1], 'עריכת עמודות'), undefined, 'not offered for other types');
  click(btn(cards(app)[0], 'עריכת עמודות'));
  const kindSelect = findAll(panel(app), (n) => n.tag === 'select')[0];
  assert.strictEqual(kindSelect.disabled, true, 'the kind of a saved column is locked');
  typeInto(field(panel(app), 'שם העמודה'), 'שם חדש');
  click(btn(panel(app), '+ עמודה'));
  const names = findAll(panel(app), (n) => n.tag === 'input' && n.attrs['aria-label'] === 'שם העמודה');
  typeInto(names[1], 'תאריך');
  click(btn(panel(app), 'הסרה')); // the first "הסרה" belongs to the saved column: it is hidden, not dropped
  click(btn(panel(app), 'שמירה'));
  await flush();
  assert.deepStrictEqual(dirty(app), ['sidelist:lst_aaaaaaaa']);
  const saved = app.session.get('sidelist:lst_aaaaaaaa').config.columns;
  assert.deepStrictEqual(plain(saved.map((c) => [c.id, c.label, c.kind, c.hidden === true])), [['col_aaaaaaaa', 'שם חדש', 'text', true], [saved[1].id, 'תאריך', 'text', false]]);
  assert.strictEqual(app.session.get('sidelist:lst_aaaaaaaa').entries.row_aaaaaaaa.data.cells.col_aaaaaaaa, 'ערך', 'the cell data stays');
});

// ---------- read-only ----------

test('a read-only form (archived / newer file) shows the lists but offers no add, rename, hide or columns, and the widget is disabled', async () => {
  const app = await open({ lst_aaaaaaaa: listEl('list_table', 'טבלה', {}, { config: { columns: [{ id: 'col_aaaaaaaa', label: 'שם', kind: 'text' }] } }) }, { readOnly: true });
  openPanel(app);
  assert.strictEqual(cards(app).length, 1);
  ['+ הוספת רשימה', 'שינוי שם', 'עריכת עמודות', 'הסתרה'].forEach((l) => assert.strictEqual(btn(panel(app), l), undefined, l));
  assert.ok(findAll(cards(app)[0], (n) => n.tag === 'fieldset').every((f) => f.disabled === true));
});

test('a read-only side list is plain data: its rows are text (a "—" when empty), with no input, select, textarea or button in the card', async () => {
  const cols = [{ id: 'col_aaaaaaaa', label: 'שם', kind: 'text' }];
  const app = await open({
    lst_aaaaaaaa: listEl('list_table', 'טבלה', { row_aaaaaaaa: rowEl({ cells: { col_aaaaaaaa: 'ערך ראשון' } }) }, { config: { columns: cols } }),
    lst_bbbbbbbb: listEl('list_text', 'הערות', {}, { order: 20 })
  }, { readOnly: true });
  openPanel(app);
  assert.strictEqual(cards(app).length, 2);
  cards(app).forEach((c) => assert.deepStrictEqual(findAll(c, (n) => ['input', 'select', 'textarea', 'button'].indexOf(n.tag) !== -1), [], 'no control in ' + cardName(c)));
  assert.match(textOf(cards(app)[0]), /ערך ראשון/);
  assert.match(textOf(ofClass(cards(app)[1], 'sidelist-body')[0]), /—/);
  assert.deepStrictEqual(app.errorToasts(), []);
});

const NONE = 'usr_none0001';
const SYS = 'usr_sys00001';
const LEAD = 'usr_lead0001';
const hashFor = (file) => '#/version?file=' + encodeURIComponent(file);
const sideWorld = () => {
  const w = W.world({});
  Object.keys(w.versions).forEach((f) => { w.versions[f].rules.requireNoteOnOverride = false; });
  w.docs.a1.sideLists = { lst_aaaaaaaa: listEl('list_text', 'הערות', { row_aaaaaaaa: rowEl({ text: 'שורה' }) }) };
  return w;
};

test('with permissions on, a user who is not on the team and not a manager sees the lists read-only with "אינך משובץ בגירסה זו"; a team member and a manager can edit', async () => {
  const w = sideWorld();
  const outsider = await bootAs(NONE, { world: w, hash: hashFor(w.files.a1) });
  openPanel(outsider);
  assert.strictEqual(cards(outsider).length, 1, 'viewing is open');
  assert.match(textOf(panel(outsider)), /אינך משובץ בגירסה זו/);
  assert.strictEqual(btn(panel(outsider), '+ הוספת רשימה'), undefined);
  assert.strictEqual(btn(panel(outsider), 'שינוי שם'), undefined);
  assert.ok(findAll(cards(outsider)[0], (n) => n.tag === 'fieldset').every((f) => f.disabled === true));
  assert.match(textOf(cards(outsider)[0]), /שורה/, 'the row is shown as text');
  assert.deepStrictEqual(findAll(cards(outsider)[0], (n) => ['input', 'select', 'textarea', 'button'].indexOf(n.tag) !== -1), [], 'plain data, no controls');
  for (const who of [SYS, LEAD]) {
    const app = await bootAs(who, { world: w, fakeFs: H.createFakeFs(), hash: hashFor(w.files.a1) });
    openPanel(app);
    assert.ok(btn(panel(app), '+ הוספת רשימה'), who + ' can add');
    assert.doesNotMatch(textOf(panel(app)), /אינך משובץ/, who);
    assert.ok(findAll(cards(app)[0], (n) => n.tag === 'fieldset').every((f) => f.disabled === false), who);
  }
});

test('a team member saves a side list under enforcement; the stored element carries the member as author', async () => {
  const w = sideWorld();
  const app = await bootAs(SYS, { world: w, hash: hashFor(w.files.a1) });
  openPanel(app);
  await addList(app, 'מפתח וערך', 'הגדרות');
  await save(app);
  assert.deepStrictEqual(app.errorToasts(), []);
  const stored = app.mem.peek('versions/' + w.files.a1).sideLists;
  const id = Object.keys(stored).find((k) => k !== 'lst_aaaaaaaa');
  assert.strictEqual(stored[id].by.id, SYS);
  assert.strictEqual(stored[id].type, 'list_kv');
});

test('the refusal message for the side-list tier names who may do it', () => {
  const SF = require('../js/ui/saveFlow.js');
  const msg = SF.messageFor({ status: 'forbidden', reason: 'forbidden', denied: [{ path: 'sidelist:lst_aaaaaaaa', objects: ['@member-or-manager'], reason: 'forbidden' }] });
  assert.match(msg, /חבר בצוות הגירסה או מנהל הגירסה/);
  assert.match(msg, /השינויים נשארו בטופס/);
});

// ---------- damaged data ----------

test('damaged entries do not stop the form from opening; the panel warns how many were skipped and the header counts only the usable lists', async () => {
  const app = await open({ lst_aaaaaaaa: listEl('list_text', 'תקינה'), lst_nullnull: null, bad_key: listEl('list_text', 'x'), lst_arrarray: [], lst_badtype1: listEl('list_zzz', 'x') });
  assert.strictEqual(handle(app).attrs['aria-label'], 'רשימות ומסכים: רשימות צד (1) · מסכים מקושרים (0)');
  openPanel(app);
  assert.strictEqual(cards(app).length, 1);
  assert.match(textOf(ofClass(panel(app), 'sidelists-warning')[0]), /4 רשימות צד פגומות דולגו/);
  assert.strictEqual(ofClass(panel(app), 'sidelists-warning')[0].hidden, false);
  await addList(app, 'רשימת טקסט', 'חדשה');
  await save(app);
  assert.strictEqual(disk(app).sideLists.lst_nullnull, null, 'the damaged entry was not overwritten');
});

test('a damaged row inside a list (null / non-object) and a non-object entries map do not break the card', async () => {
  const app = await open({ lst_aaaaaaaa: Object.assign(listEl('list_text', 'א'), { entries: { row_aaaaaaaa: null, row_bbbbbbbb: rowEl({ text: 'תקינה' }) } }), lst_bbbbbbbb: Object.assign(listEl('list_text', 'ב', {}, { order: 20 }), { entries: 'junk' }) });
  openPanel(app);
  assert.deepStrictEqual(cards(app).map((c) => widgetRows(c).length), [1, 0]);
  assert.strictEqual(ofClass(panel(app), 'sidelists-warning')[0].hidden, true);
});

test('an edited list row is marked "לא נשמר"; when someone else saves the same row meanwhile the auto-refresh marks it "השתנה ברקע"', async () => {
  const app = await open({ lst_aaaaaaaa: listEl('list_text', 'הערות', { row_aaaaaaaa: rowEl({ text: 'א' }) }) });
  app.timers = [];
  app.win.setTimeout = (fn, ms) => { app.timers.push({ fn, ms }); return app.timers.length; };
  await app.ctx.nav('version', { file: VFILE }); // re-open so the form schedules its refresh on the recording timer
  await flush();
  openPanel(app);
  assert.strictEqual(ofClass(cards(app)[0], 'dirty-marker').length, 0);
  typeInto(findAll(cards(app)[0], (n) => n.tag === 'input' && n.attrs['aria-label'] === 'טקסט')[0], 'שלי');
  assert.match(textOf(cards(app)[0]), /לא נשמר/);
  const stored = disk(app);
  stored.sideLists.lst_aaaaaaaa.entries.row_aaaaaaaa = E.applyChange(stored.sideLists.lst_aaaaaaaa.entries.row_aaaaaaaa, { hidden: false, order: 10, data: { text: 'של אחר' } }, { id: 'usr_other001', name: 'אחר' }, '2026-12-01T10:00:00.000Z', '');
  app.mem.put('versions/' + VFILE, JSON.stringify(stored));
  await app.timers.filter((t) => t.ms === 30000).pop().fn();
  await flush();
  openPanel(app);
  assert.match(textOf(cards(app)[0]), /השתנה ברקע/);
  assert.strictEqual(app.session.get('sidelist:lst_aaaaaaaa.entries.row_aaaaaaaa').data.text, 'שלי', 'my pending edit is kept');
});

// ---------- print ----------

test('the print section comes after the stages and before the linked-screens list, shows each visible list as a table of its counted rows, and leaves hidden lists and rows out', async () => {
  const app = await open({
    lst_aaaaaaaa: listEl('list_kv', 'הגדרות', { row_aaaaaaaa: rowEl({ key: 'timeout', value: '30' }), row_bbbbbbbb: rowEl({ key: 'סוד', value: 'x' }, { hidden: true, order: 20 }) }),
    lst_bbbbbbbb: listEl('list_text', 'חבויה', { row_aaaaaaaa: rowEl({ text: 'חבוי' }) }, { order: 20, hidden: true })
  }, { mutate: (d) => { d.linkedScreens = { scr_aaaaaaaa: E.newElement({ hidden: false, order: 10, name: 'קופה', url: 'https://pos.example' }, DANA, T0) }; } });
  const area = ofClass(view(app), 'stage-list')[0];
  const kids = area.children.map((c) => String(c.className));
  const sideIdx = kids.findIndex((c) => c.indexOf('sidelists-print') !== -1);
  const screensIdx = kids.findIndex((c) => c.indexOf('screens-print') !== -1);
  assert.ok(sideIdx > 0 && screensIdx > sideIdx, kids.join(' | '));
  assert.ok(kids.slice(0, sideIdx).every((c) => c.indexOf('stage') !== -1), 'after every stage');
  const section = ofClass(view(app), 'sidelists-print')[0];
  assert.ok(cls(section, 'print-block'), 'hidden on screen, shown in print');
  const text = textOf(section);
  assert.match(text, /רשימות צד/);
  assert.match(text, /הגדרות/);
  assert.match(text, /timeout/);
  assert.match(text, /30/);
  assert.doesNotMatch(text, /סוד/);
  assert.doesNotMatch(text, /חבויה|חבוי/);
});

test('the print section is empty (prints nothing) when there are no visible lists, and follows a hide', async () => {
  const app = await open({ lst_aaaaaaaa: listEl('list_text', 'הערות', { row_aaaaaaaa: rowEl({ text: 'ש' }) }) });
  const section = () => ofClass(view(app), 'sidelists-print')[0];
  assert.match(textOf(section()), /הערות/);
  openPanel(app);
  click(btn(cards(app)[0], 'הסתרה'));
  assert.strictEqual(section().children.length, 0);
  const none = await open();
  assert.strictEqual(ofClass(view(none), 'sidelists-print')[0].children.length, 0);
});

// ---------- CSV ----------

test('the CSV export carries one row per visible side list after the stages, from the working copy (unsaved changes included)', async () => {
  const app = await open({ lst_aaaaaaaa: listEl('list_text', 'הערות', { row_aaaaaaaa: rowEl({ text: 'שורה א' }) }) });
  openPanel(app);
  typeInto(findAll(cards(app)[0], (n) => n.tag === 'input' && n.attrs['aria-label'] === 'טקסט')[0], 'שורה ב');
  const got = [];
  app.VT.ui.download.downloadText = (name, text) => got.push({ name, text });
  click(byText(view(app), 'button', 'ייצוא CSV'));
  await flush();
  const lines = got[0].text.split('\r\n');
  assert.match(lines[lines.length - 1], /^רשימות צד,הערות,רשימת טקסט,שורה ב,/);
});

// ---------- my tasks ----------

test('"המשימות שלי" lists an open row of a side tasks list assigned to me, labelled with the list name and "רשימות צד"', async () => {
  const w = W.world({});
  w.docs.a1.sideLists = { lst_aaaaaaaa: listEl('list_tasks', 'משימות צד', { row_aaaaaaaa: rowEl({ title: 'לסגור חוזה', assignee: NONE, dueDate: null, status: 'open' }) }) };
  const app = await bootAs(NONE, { world: w, hash: '#/myTasks' });
  await flush();
  const text = textOf(view(app));
  assert.match(text, /רשימות צד/);
  assert.match(text, /משימות צד › לסגור חוזה/);
  assert.match(text, /משימה ברשימה/);
});
