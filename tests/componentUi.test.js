// UI tests of the free-form components (SPEC 5.13) over the real app: the notebook tab (field groups edited in place, tables with rows, saving through the notebook, removing and restoring rows, removing the component, the lock, no environments, an unavailable definition, an archived version's snapshot, full screen), the "+" menu and the template suggestion, the library screen ("+ רכיב חדש" with a name only), the builder (blocks, fields, a table with columns, saving, problems that block the save, the live preview) and the template "רכיבים" card.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText, fire } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const { bootSignedIn, flush, click, typeInto, ofClass, btnNamed, menuItem, modalBtn, modalOpen } = H;
const { makeVersionDoc, DANA, T0 } = require('./helpers/fixtures.js');
const E = require('../js/core/elements.js');

const PRODUCT = { id: 'prd_test0001', name: 'גבייה', hidden: false };
const VFILE = 'ver_test.json';
const CMP = 'cmp_form0001';
const CMP2 = 'cmp_form0002';
const BF = 'blk_fld00001';
const BT = 'blk_tbl00001';
const FLD = 'fld_text0001';
const COL = 'col_text0001';
const el = (c) => E.newElement(c, DANA, T0);
const plain = (x) => JSON.parse(JSON.stringify(x));

const componentFile = (id, name) => ({
  schemaVersion: 1, id, rev: 1, def: el({ name, description: 'הצעדים לעלייה', hidden: false }),
  blocks: {
    [BF]: el({ type: 'fields', title: 'פרטים', order: 10, hidden: false, config: { layout: 2, fields: [{ id: FLD, label: 'מספר build', type: 'text' }, { id: 'fld_chk00001', label: 'נבדק', type: 'checkbox' }] } }),
    [BT]: el({ type: 'table', title: 'שלבים', order: 20, hidden: false, config: { columns: [{ id: COL, label: 'פעולה', kind: 'text' }], numbered: true } })
  }
});
const kindsOf = (cells) => { const k = {}; Object.keys(cells || {}).forEach((c) => { k[c] = 'text'; }); return k; };
const row = (order, over) => el(Object.assign({ blockId: BT, cells: {}, order, hidden: false }, over || {}, { kinds: (over && over.kinds) || kindsOf(over && over.cells) }));

/** Signed-in app (no permissions file: open) with the library on disk and a version listing `list` with `records`. */
async function open(o) {
  const x = o || {};
  const app = await bootSignedIn();
  app.ctx = app.VT.ui.app.ctx;
  app.doc.body = app.doc.createElement('body');
  app.ctx.settings.products.list.push(PRODUCT);
  const track = app.ctx.trackSession;
  app.ctx.trackSession = (s) => { app.session = s; return track(s); };
  app.mem.put('components/' + CMP + '.json', JSON.stringify(componentFile(CMP, 'טופס עלייה')));
  app.mem.put('components/' + CMP2 + '.json', JSON.stringify(componentFile(CMP2, 'טופס חזרה')));
  const doc = makeVersionDoc();
  doc.meta.productId.value = PRODUCT.id;
  if (x.status) doc.meta.status = el({ value: x.status });
  doc.components = x.list || { [CMP]: el({ order: 10, hidden: false }) };
  doc.componentData = { [CMP]: { records: x.records || {} } };
  doc.rules = el(Object.assign(E.contentOf(doc.rules), { requireNoteOnOverride: false }));
  if (x.mutate) x.mutate(doc, app);
  app.mem.put((x.archived ? 'archive/2026/' : 'versions/') + VFILE, JSON.stringify(doc));
  await app.ctx.nav('version', x.archived ? { file: 'archive/2026/' + VFILE, archived: true } : { file: VFILE });
  await flush();
  return app;
}

const view = (app) => app.$('view');
const drawer = (app) => ofClass(view(app), 'sidedrawer')[0];
const tabs = (app) => findAll(drawer(app), (n) => n.tag === 'button' && n.attrs.role === 'tab');
const tabLabels = (app) => tabs(app).map((t) => textOf(t).trim());
const tabNamed = (app, label) => tabs(app).find((t) => textOf(t).trim() === label);
const openDrawer = (app) => { if (drawer(app).hidden) click(ofClass(view(app), 'sidedrawer-handle')[0]); const t = tabNamed(app, 'טופס עלייה'); if (t) click(t); };
const tab = (app) => ofClass(drawer(app), 'cmp-tab').find((p) => !p.parent || !p.parent.hidden);
const table = (app) => ofClass(tab(app), 'cmp-block-table')[0];
const rows = (app) => ofClass(table(app), 'cmp-row');
const byLabel = (root, label) => findAll(root, (n) => (n.tag === 'input' || n.tag === 'select' || n.tag === 'textarea') && n.attrs['aria-label'] === label)[0];
const disk = (app) => app.mem.peek('versions/' + VFILE);
const saveNotebook = async (app) => { click(btnNamed(ofClass(drawer(app), 'savebar-inline')[0], 'שמירה')); await flush(); };

test('notebook: a tab per component first (no summary tab), then "רשימות" and "מסכים"; the first component opens by default', async () => {
  const app = await open();
  click(ofClass(view(app), 'sidedrawer-handle')[0]);
  assert.deepStrictEqual(tabLabels(app), ['טופס עלייה', 'רשימות', 'מסכים']);
  assert.ok(btnNamed(drawer(app), 'הוספת רכיב'), 'the "+" of the components');
});

test('tab: the field group in its layout and the table (#, columns, actions; no status columns); editing a field and adding a row go to the notebook save and land on disk', async () => {
  const app = await open({ records: { rec_aaaaaaa1: row(10, { cells: { [COL]: 'גיבוי' } }) } });
  openDrawer(app);
  assert.ok(ofClass(tab(app), 'cmp-cols-2').length, 'the group in two columns');
  assert.deepStrictEqual(ofClass(tab(app), 'cmp-block-title').map((n) => textOf(n)), ['פרטים', 'שלבים']);
  const heads = findAll(table(app), (n) => n.tag === 'th').map((n) => textOf(n).trim());
  assert.deepStrictEqual(heads, ['#', 'פעולה', 'פעולות']);
  assert.strictEqual(findAll(table(app), (n) => n.tag === 'select').length, 0, 'no status cells');
  const text = findAll(ofClass(tab(app), 'cmp-block-fields')[0], (n) => n.tag === 'input' && n.attrs.type !== 'checkbox')[0];
  typeInto(text, '4.2.1');
  click(btnNamed(table(app), 'שורה'));
  await flush();
  assert.strictEqual(rows(app).length, 2);
  typeInto(byLabel(rows(app)[1], 'פעולה (שורה 2)'), 'אימות');
  typeInto(byLabel(rows(app)[0], 'פעולה (שורה 1)'), 'גיבוי מלא');
  assert.ok(textOf(ofClass(drawer(app), 'savebar-inline')[0]).indexOf('3 שינויים') !== -1, 'one count per row and per field');
  await saveNotebook(app);
  const data = disk(app).componentData[CMP];
  assert.deepStrictEqual(plain(E.contentOf(data.fields[FLD])), { data: { text: '4.2.1' }, kind: 'text' });
  assert.strictEqual(data.records.rec_aaaaaaa1.cells[COL], 'גיבוי מלא');
  const newId = Object.keys(data.records).find((k) => k !== 'rec_aaaaaaa1');
  assert.deepStrictEqual(plain(E.contentOf(data.records[newId])), { blockId: BT, cells: { [COL]: 'אימות' }, kinds: { [COL]: 'text' }, order: 20, hidden: false });
});

test('rows: removing a saved row hides it; "הצגת שורות שהוסרו" shows it for restoring; a new row that was never saved just goes away', async () => {
  const app = await open({ records: { rec_aaaaaaa1: row(10, { cells: { [COL]: 'א' } }) } });
  openDrawer(app);
  click(btnNamed(rows(app)[0], 'פעולות לשורה 1'));
  click(menuItem(rows(app)[0], 'הסרת השורה'));
  await flush();
  assert.strictEqual(rows(app).length, 0);
  click(btnNamed(tab(app), 'פעולות נוספות'));
  click(menuItem(tab(app), 'הצגת שורות שהוסרו'));
  await flush();
  assert.strictEqual(rows(app).length, 1);
  assert.ok(rows(app)[0].className.indexOf('is-hidden') !== -1);
  click(btnNamed(table(app), 'שורה'));
  await flush();
  const fresh = rows(app)[0];
  click(btnNamed(fresh, 'פעולות לשורה 1'));
  click(menuItem(fresh, 'הסרת השורה'));
  await flush();
  assert.deepStrictEqual(plain(app.session.dirtyPaths()), ['cmp:' + CMP + '.rec:rec_aaaaaaa1']);
  assert.strictEqual(findAll(tab(app), (n) => n.attrs.draggable === 'true').length, 0, 'no drag handles: rows are not reordered (owner: deferred)');
});

test('"+": the template\'s missing components first; adding opens its tab; the suggestion offers a component new in the template', async () => {
  const app = await open({
    mutate: (doc, a) => {
      const tplPath = Array.from(a.mem.files.keys()).find((k) => k.startsWith('templates/'));
      const tpl = a.mem.peek(tplPath);
      tpl.components = { [CMP2]: el({ order: 10, hidden: false }) };
      a.mem.put(tplPath, JSON.stringify(tpl));
      doc.origin.templateId = tpl.id;
    }
  });
  openDrawer(app);
  const suggest = ofClass(drawer(app), 'nb-suggest')[0];
  assert.ok(textOf(suggest).indexOf('בתבנית של הגירסה נוסף הרכיב "טופס חזרה"') !== -1);
  click(btnNamed(drawer(app), 'הוספת רכיב'));
  click(menuItem(drawer(app), 'טופס חזרה'));
  await flush();
  assert.deepStrictEqual(tabLabels(app), ['טופס עלייה', 'טופס חזרה', 'רשימות', 'מסכים']);
  assert.strictEqual(tabs(app)[1].attrs['aria-selected'], 'true');
});

test('removing a component (tab "⋯", with a confirmation) hides it on the list and keeps its data', async () => {
  const app = await open({ records: { rec_aaaaaaa1: row(10) } });
  openDrawer(app);
  click(btnNamed(tab(app), 'פעולות נוספות'));
  click(menuItem(tab(app), 'הסרת הרכיב מהגירסה'));
  await flush();
  assert.ok(modalOpen(app));
  click(modalBtn(app, 'הסרה'));
  await flush();
  assert.deepStrictEqual(tabLabels(app), ['רשימות', 'מסכים']);
  await saveNotebook(app);
  assert.deepStrictEqual(plain(E.contentOf(disk(app).components[CMP])), { order: 10, hidden: true });
  assert.ok(disk(app).componentData[CMP].records.rec_aaaaaaa1, 'the data stays');
});

test('a released version: read-only with the reason, no "+ שורה", no "+"; an archived version reads its snapshot; full screen toggles', async () => {
  const app = await open({ status: 'released', records: { rec_aaaaaaa1: row(10, { cells: { [COL]: 'גיבוי' } }) } });
  openDrawer(app);
  assert.ok(textOf(tab(app)).indexOf('הגירסה שוחררה או בוטלה, ולכן הרכיב נעול לעריכה.') !== -1);
  assert.ok(ofClass(tab(app), 'cmp-row-add').every((b) => b.hidden));
  assert.strictEqual(btnNamed(drawer(app), 'הוספת רכיב'), undefined);
  assert.strictEqual(findAll(tab(app), (n) => n.tag === 'input' || n.tag === 'select').length, 0);
  const full = byText(tab(app), 'button', 'מסך מלא');
  click(full);
  assert.ok(drawer(app).className.indexOf('is-fullscreen') !== -1);
  const arch = await open({ archived: true, mutate: (doc) => { doc.componentSnapshot = { at: T0, components: { [CMP]: { id: CMP, name: 'השם בזמן הארכוב', description: '', hidden: false, blocks: [] } } }; } });
  openDrawer(arch);
  assert.deepStrictEqual(tabLabels(arch), ['השם בזמן הארכוב', 'רשימות', 'מסכים']);
});

test('a definition that cannot be read keeps its tab with a notice', async () => {
  const gone = await open({ list: { cmp_missing1: el({ order: 10, hidden: false }) } });
  click(ofClass(view(gone), 'sidedrawer-handle')[0]);
  assert.strictEqual(tabLabels(gone)[0], 'רכיב לא זמין');
  assert.ok(textOf(drawer(gone)).indexOf('הגדרת הרכיב אינה זמינה') !== -1);
});

// ---------- library, builder, template card ----------

test('library screen: a card per component with its blocks count; "+ רכיב חדש" asks a name only, creates an empty component and opens the builder', async () => {
  const app = await open();
  await app.ctx.nav('components');
  await flush();
  assert.deepStrictEqual(ofClass(view(app), 'cmp-card-name').map((n) => textOf(n)), ['טופס חזרה', 'טופס עלייה']);
  assert.ok(textOf(ofClass(view(app), 'cmp-card')[0]).indexOf('2 בלוקים · טבלה אחת') !== -1);
  click(byText(view(app), 'button', 'רכיב חדש'));
  await flush();
  assert.strictEqual(findAll(app.$('modal-root'), (n) => n.tag === 'input' && n.attrs.type === 'radio').length, 0, 'no kind to choose');
  typeInto(findAll(app.$('modal-root'), (n) => n.tag === 'input' && n.attrs['aria-label'] === 'שם הרכיב')[0], 'צ׳קליסט עלייה');
  click(modalBtn(app, 'יצירה'));
  await flush();
  const file = Array.from(app.mem.files.keys()).find((k) => k.startsWith('components/cmp_') && app.mem.peek(k).def.name === 'צ׳קליסט עלייה');
  assert.ok(file);
  assert.deepStrictEqual(app.mem.peek(file).blocks, {});
  assert.ok(ofClass(view(app), 'cb-canvas').length, 'the builder opened');
  assert.ok(textOf(view(app)).indexOf('הרכיב עדיין ריק') !== -1);
});

test('builder: adds a field group with a field and a table with a column (no status editor); a nameless column blocks the save; saving writes the blocks', async () => {
  const app = await open();
  const doc = app.VT.componentLibrary.newComponent({ name: 'ריק' }, DANA, T0);
  app.mem.put('components/' + doc.id + '.json', JSON.stringify(doc));
  await app.ctx.nav('component', { id: doc.id });
  await flush();
  click(btnNamed(view(app), 'הוספת בלוק'));
  click(menuItem(view(app), 'קבוצת שדות'));
  await flush();
  click(btnNamed(view(app), 'הוספת שדה'));
  click(menuItem(view(app), 'מספר'));
  await flush();
  const inspector = () => ofClass(view(app), 'cb-inspector')[0];
  assert.ok(ofClass(inspector(), 'b-inspector-preview').length, 'the field inspector shows a live preview');
  typeInto(byLabel(inspector(), 'שם השדה'), 'משך בדקות');
  click(btnNamed(view(app), 'הוספת בלוק'));
  click(menuItem(view(app), 'טבלה'));
  await flush();
  click(byText(inspector(), 'button', '+ עמודה'));
  await flush();
  assert.strictEqual(byText(inspector(), 'button', 'סטטוס'), undefined, 'no status editor');
  click(btnNamed(H.savebarOf(app), 'שמירה'));
  await flush();
  assert.deepStrictEqual(app.mem.peek('components/' + doc.id + '.json').blocks, {}, 'a column without a name blocks the save');
  typeInto(findAll(inspector(), (n) => n.tag === 'input' && n.attrs['aria-label'] === 'שם העמודה')[0], 'פעולה');
  click(btnNamed(H.savebarOf(app), 'שמירה'));
  await flush();
  const blocks = plain(app.VT.componentLibrary.normalize(app.mem.peek('components/' + doc.id + '.json')).blocks);
  assert.deepStrictEqual(blocks.map((b) => b.type), ['fields', 'table']);
  assert.deepStrictEqual(blocks[0].config.fields.map((f) => [f.label, f.type]), [['משך בדקות', 'number']]);
  assert.deepStrictEqual(blocks[1].config.columns.map((c) => [c.label, c.kind]), [['פעולה', 'text']]);
  assert.deepStrictEqual(Object.keys(blocks[1].config).sort(), ['columns', 'numbered']);
});

test('builder: a saved field is hidden, not removed; the preview mode draws the component as a version shows it', async () => {
  const app = await open();
  await app.ctx.nav('component', { id: CMP });
  await flush();
  const card = findAll(view(app), (n) => n.tag === 'article' && (n.attrs['aria-label'] || '').indexOf('מספר build') === 0)[0];
  click(btnNamed(card, 'הסתרה'));
  await flush();
  click(btnNamed(H.savebarOf(app), 'שמירה'));
  await flush();
  const f = app.mem.peek('components/' + CMP + '.json').blocks[BF].config.fields.find((x) => x.id === FLD);
  assert.strictEqual(f.hidden, true);
  click(byText(view(app), 'button', 'תצוגה מקדימה'));
  await flush();
  assert.ok(ofClass(view(app), 'cmp-tab').length, 'the preview is the notebook tab');
  assert.ok(textOf(view(app)).indexOf('תצוגה מקדימה: כך ייראה הרכיב') !== -1);
  assert.strictEqual(ofClass(view(app), 'cb-canvas').length, 0);
});

test('builder: a saved field\'s type and a saved column\'s kind can be changed, with the hint about values already entered; a select that becomes text keeps its options', async () => {
  const app = await open({ mutate: (doc, a) => {
    const file = componentFile(CMP, 'טופס עלייה');
    file.blocks[BF].config.fields.push({ id: 'fld_sel00001', label: 'סביבה', type: 'select', options: [{ id: 'opt_aaaaaaa1', label: 'ייצור' }] });
    a.mem.put('components/' + CMP + '.json', JSON.stringify(file));
  } });
  await app.ctx.nav('component', { id: CMP });
  await flush();
  const inspector = () => ofClass(view(app), 'cb-inspector')[0];
  const card = (label) => findAll(view(app), (n) => n.tag === 'article' && (n.attrs['aria-label'] || '').indexOf(label) === 0)[0];
  click(card('סביבה'));
  await flush();
  const type = byLabel(inspector(), 'סוג השדה');
  assert.ok(type && !type.disabled, 'the type of a saved field is editable');
  assert.ok(textOf(inspector()).indexOf('מוצגים לפי הסוג הקודם עד שעורכים אותם') !== -1, 'the hint');
  H.setSelect(type, 'text');
  await flush();
  click(btnNamed(H.savebarOf(app), 'שמירה'));
  await flush();
  const fields = app.mem.peek('components/' + CMP + '.json').blocks[BF].config.fields;
  const sel = fields.find((x) => x.id === 'fld_sel00001');
  assert.strictEqual(sel.type, 'text');
  assert.deepStrictEqual(plain(sel.options), [{ id: 'opt_aaaaaaa1', label: 'ייצור' }], 'options kept for switching back and for frozen values');
  const tableCard = findAll(view(app), (n) => n.tag === 'section' && n.attrs['aria-label'] === 'טבלה: שלבים')[0];
  click(ofClass(tableCard, 'b-stage-head')[0]);
  await flush();
  const kind = findAll(inspector(), (n) => n.tag === 'select' && !n.disabled)[0];
  assert.ok(kind, 'the kind select of a saved column is editable');
  H.setSelect(kind, 'number');
  await flush();
  click(btnNamed(H.savebarOf(app), 'שמירה'));
  await flush();
  assert.strictEqual(app.mem.peek('components/' + CMP + '.json').blocks[BT].config.columns[0].kind, 'number');
});

test('notebook: a value entered under an older type is shown frozen by that type; "עריכה" opens an empty editor of the new type and the first input replaces it', async () => {
  const app = await open({
    records: { rec_aaaaaaa1: row(10, { cells: { [COL]: 'גיבוי' } }) },
    mutate: (doc, a) => {
      const file = componentFile(CMP, 'טופס עלייה');
      file.blocks[BF].config.fields[0].type = 'number';
      file.blocks[BT].config.columns[0].kind = 'number';
      a.mem.put('components/' + CMP + '.json', JSON.stringify(file));
      doc.componentData[CMP].fields = { [FLD]: el({ data: { text: '4.2.1' }, kind: 'text' }) };
    }
  });
  openDrawer(app);
  const fieldsBlock = () => ofClass(tab(app), 'cmp-block-fields')[0];
  assert.ok(textOf(fieldsBlock()).indexOf('4.2.1') !== -1, 'the old text is shown');
  assert.ok(textOf(fieldsBlock()).indexOf('הוזן כטקסט') !== -1);
  assert.ok(textOf(rows(app)[0]).indexOf('גיבוי') !== -1, 'the old cell is shown');
  assert.strictEqual(byLabel(rows(app)[0], 'פעולה (שורה 1)'), undefined, 'no editor until "עריכה"');
  click(btnNamed(rows(app)[0], 'עריכת פעולה (שורה 1) לפי הסוג החדש'));
  const cell = byLabel(rows(app)[0], 'פעולה (שורה 1)');
  assert.ok(cell, 'an editor of the new kind');
  assert.strictEqual(cell.value, '', 'it starts empty');
  typeInto(cell, '5');
  click(btnNamed(fieldsBlock(), 'עריכת מספר build לפי הסוג החדש'));
  typeInto(findAll(fieldsBlock(), (n) => n.tag === 'input' && n.attrs.type !== 'checkbox')[0], '7');
  await saveNotebook(app);
  const data = disk(app).componentData[CMP];
  assert.deepStrictEqual(plain(E.contentOf(data.records.rec_aaaaaaa1)).kinds, { [COL]: 'number' });
  assert.strictEqual(data.records.rec_aaaaaaa1.cells[COL], 5);
  assert.deepStrictEqual(plain(E.contentOf(data.fields[FLD])), { data: { number: 7 }, kind: 'number' }, 'the old text is replaced');
});

test('template builder: the "רכיבים" card adds a library component to the template session', async () => {
  const app = await open();
  const tplName = app.mem.peek(Array.from(app.mem.files.keys()).find((k) => k.startsWith('templates/'))).def.name;
  await H.openTemplate(app, tplName);
  await flush();
  const card = ofClass(view(app), 'tpl-cmp-card')[0];
  click(btnNamed(card, 'הוספת רכיב'));
  click(menuItem(card, 'טופס עלייה'));
  await flush();
  assert.ok(plain(app.session.dirtyPaths()).indexOf('component:' + CMP) !== -1);
});

const removedButton = (app, root, label) => findAll(ofClass(root, 'removed-list')[0], (n) => n.tag === 'button' && textOf(n) === label)[0];

test('a removed version component is listed under "הוסרו" in the notebook: "שחזור" brings its tab back with the data, "מחיקה" deletes it and the data', async () => {
  const gone = () => open({ list: { [CMP]: el({ order: 10, hidden: true }) }, records: { rec_aaaaaaa1: row(10) } });
  const back = await gone();
  click(ofClass(view(back), 'sidedrawer-handle')[0]);
  click(removedButton(back, drawer(back), 'שחזור'));
  await flush();
  assert.strictEqual(tabLabels(back)[0], 'טופס עלייה');
  await saveNotebook(back);
  assert.strictEqual(disk(back).components[CMP].hidden, false);
  assert.ok(disk(back).componentData[CMP].records.rec_aaaaaaa1);

  const app = await gone();
  click(ofClass(view(app), 'sidedrawer-handle')[0]);
  click(removedButton(app, drawer(app), 'מחיקה'));
  await flush();
  click(modalBtn(app, 'מחיקה'));
  await flush();
  assert.strictEqual(ofClass(drawer(app), 'removed-list').length, 0);
  await saveNotebook(app);
  assert.strictEqual(disk(app).components[CMP], undefined);
  assert.strictEqual(disk(app).componentData[CMP], undefined);
});

test('template builder: a removed component is listed under "הוסרו" with "שחזור" and "מחיקה"', async () => {
  const app = await open({
    mutate: (doc, a) => {
      const tplPath = Array.from(a.mem.files.keys()).find((k) => k.startsWith('templates/'));
      const tpl = a.mem.peek(tplPath);
      tpl.components = { [CMP]: el({ order: 10, hidden: true }), [CMP2]: el({ order: 20, hidden: true }) };
      a.mem.put(tplPath, JSON.stringify(tpl));
    }
  });
  const tplName = app.mem.peek(Array.from(app.mem.files.keys()).find((k) => k.startsWith('templates/'))).def.name;
  await H.openTemplate(app, tplName);
  await flush();
  const card = () => ofClass(view(app), 'tpl-cmp-card')[0];
  assert.strictEqual(ofClass(card(), 'removed-item').length, 2);
  click(removedButton(app, card(), 'שחזור'));
  await flush();
  assert.strictEqual(ofClass(card(), 'tpl-cmp-row').length, 1);
  click(removedButton(app, card(), 'מחיקה'));
  await flush();
  click(modalBtn(app, 'מחיקה'));
  await flush();
  assert.strictEqual(ofClass(card(), 'removed-list').length, 0);
  assert.strictEqual(app.session.dirty['component:' + CMP2].deleted, true);
  assert.strictEqual(plain(app.session.working.components[CMP]).hidden, false);
});
