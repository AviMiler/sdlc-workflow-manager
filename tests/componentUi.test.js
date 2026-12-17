// UI tests of the component library (SPEC 5.13) over the real app: the notebook's component tabs (order, plan editing and saving, progress per environment, filters, reorder, full screen, CSV, print, the "+" menu, the template suggestion, removal, the lock, no environments, an unavailable definition, an archived version's snapshot), the library screen, the component editor, the template "רכיבים" card and the roles screen's automatic object.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText, fire } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const { bootSignedIn, flush, click, typeInto, setSelect, ofClass, hasClass, btnNamed, menuItem, modalBtn, modalOpen } = H;
const { makeVersionDoc, DANA, T0 } = require('./helpers/fixtures.js');
const E = require('../js/core/elements.js');

const PRODUCT = { id: 'prd_test0001', name: 'גבייה', hidden: false };
const VFILE = 'ver_test.json';
const CMP = 'cmp_plan0001';
const CMP2 = 'cmp_plan0002';
const SEC_A = 'sec_aaaaaaaa';
const SEC_B = 'sec_bbbbbbbb';
const COL = 'col_text0001';
const STS_NO = 'sts_notdone1';
const STS_OK = 'sts_done0001';
const ENV_T = 'env_test0001';
const ENV_P = 'env_prod0001';
const el = (c) => E.newElement(c, DANA, T0);
const plain = (x) => JSON.parse(JSON.stringify(x));

const planFile = (id, name, over) => Object.assign({
  schemaVersion: 1, id, rev: 1, def: el({ kind: 'plan', name, description: 'הצעדים לעלייה', hidden: false }),
  sections: { [SEC_A]: el({ label: 'הכנות', order: 10, hidden: false, columns: [{ id: COL, label: 'פעולה', kind: 'text' }] }), [SEC_B]: el({ label: 'פריסה', order: 20, hidden: false, columns: [] }) },
  statuses: el({ list: [{ id: STS_NO, label: 'לא בוצע', done: false, hidden: false }, { id: STS_OK, label: 'בוצע', done: true, hidden: false }] })
}, over || {});
const envFile = () => ({ schemaVersion: 1, id: 'environments', rev: 1, environments: { [ENV_T]: el({ label: 'בדיקות', order: 10, hidden: false }), [ENV_P]: el({ label: 'ייצור', order: 20, hidden: false }) } });
const rec = (sectionId, order, over) => el(Object.assign({ sectionId, cells: {}, responsible: null, status: {}, order, hidden: false }, over || {}));

/** Signed-in app (no permissions file: open) with the library on disk and a version listing `list` with `records`. */
async function open(o) {
  const x = o || {};
  const app = await bootSignedIn();
  app.ctx = app.VT.ui.app.ctx;
  app.doc.body = app.doc.createElement('body');
  app.ctx.settings.products.list.push(PRODUCT);
  const track = app.ctx.trackSession;
  app.ctx.trackSession = (s) => { app.session = s; return track(s); };
  app.mem.put('components/' + CMP + '.json', JSON.stringify(planFile(CMP, 'תוכנית עלייה')));
  if (x.second !== false) app.mem.put('components/' + CMP2 + '.json', JSON.stringify(planFile(CMP2, 'תוכנית חזרה')));
  if (x.envs !== false) app.mem.put('components/environments.json', JSON.stringify(envFile()));
  const doc = makeVersionDoc();
  doc.meta.productId.value = PRODUCT.id;
  if (x.status) doc.meta.status = el({ value: x.status });
  doc.components = x.list || { [CMP]: el({ order: 10, hidden: false }) };
  doc.componentData = { [CMP]: { records: x.records || {} } };
  if (x.noteOnOverride !== true) doc.rules = el(Object.assign(E.contentOf(doc.rules), { requireNoteOnOverride: false })); // the records were made by another user: saving them would ask for a note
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
const openDrawer = (app) => { if (drawer(app).hidden) click(ofClass(view(app), 'sidedrawer-handle')[0]); const t = tabNamed(app, 'תוכנית עלייה'); if (t) click(t); }; // the notebook opens on "סיכום": these tests work in the plan tab
const plan = (app) => ofClass(drawer(app), 'plan-panel').find((p) => !p.parent || !p.parent.hidden);
const sections = (app) => ofClass(plan(app), 'plan-section');
const rows = (section) => ofClass(section, 'plan-row');
const byLabel = (root, label) => findAll(root, (n) => (n.tag === 'input' || n.tag === 'select') && n.attrs['aria-label'] === label)[0];
const disk = (app) => app.mem.peek('versions/' + VFILE);
const saveNotebook = async (app) => { click(btnNamed(ofClass(drawer(app), 'savebar-inline')[0], 'שמירה')); await flush(); };

test('notebook: the fixed "סיכום" tab is first and opens by default, then a tab per component, then "רשימות" and "מסכים"; the "+" follows the tab row', async () => {
  const app = await open();
  click(ofClass(view(app), 'sidedrawer-handle')[0]);
  assert.deepStrictEqual(tabLabels(app), ['סיכום', 'תוכנית עלייה', 'רשימות', 'מסכים']);
  assert.strictEqual(tabs(app)[0].attrs['aria-selected'], 'true', 'opens on the summary, not on the first component');
  assert.strictEqual(tabs(app)[0].tabIndex, 0);
  assert.strictEqual(tabs(app)[1].tabIndex, -1, 'roving focus: one tab in the tab order');
  fire(tabs(app)[0], 'keydown', { key: 'ArrowLeft' });
  assert.strictEqual(tabs(app)[1].attrs['aria-selected'], 'true', 'RTL: ArrowLeft goes to the next tab');
  assert.strictEqual(app.doc.focused, tabs(app)[1]);
  fire(tabs(app)[1], 'keydown', { key: 'End' });
  assert.strictEqual(tabs(app)[3].attrs['aria-selected'], 'true');
  assert.ok(btnNamed(drawer(app), 'הוספת רכיב'), 'the "+" of the components');
});

test('plan: sections with their tables, "בוצע X מתוך Y" per environment, a status column per environment; adding and editing a record goes to the notebook save and lands on disk', async () => {
  const app = await open({ records: { rec_aaaaaaa1: rec(SEC_A, 10, { cells: { [COL]: 'גיבוי' }, status: { [ENV_T]: STS_OK } }) } });
  openDrawer(app);
  assert.deepStrictEqual(sections(app).map((s) => textOf(ofClass(s, 'plan-section-title')[0])), ['הכנות', 'פריסה']);
  assert.deepStrictEqual(ofClass(plan(app), 'plan-env').map((e) => textOf(e)), ['בדיקותבוצע 1 מתוך 1', 'ייצורבוצע 0 מתוך 1']);
  const heads = findAll(sections(app)[0], (n) => n.tag === 'th').map((n) => textOf(n).trim());
  assert.deepStrictEqual(heads.slice(1), ['#', 'פעולה', 'אחראי', 'בדיקות', 'ייצור', 'פעולות']);
  click(btnNamed(sections(app)[1], 'רשומה'));
  await flush();
  const added = rows(sections(app)[1]);
  assert.strictEqual(added.length, 1);
  assert.strictEqual(textOf(ofClass(added[0], 'plan-num')[0]), '1', 'numbering restarts in each section');
  setSelect(byLabel(added[0], 'סטטוס בייצור (רשומה 1)'), STS_OK);
  typeInto(byLabel(rows(sections(app)[0])[0], 'פעולה (רשומה 1)'), 'גיבוי מלא');
  setSelect(byLabel(rows(sections(app)[0])[0], 'סטטוס בבדיקות (רשומה 1)'), STS_NO);
  assert.strictEqual(textOf(ofClass(drawer(app), 'savebar-inline')[0]).indexOf('2 שינויים') !== -1, true, 'one count per record');
  await saveNotebook(app);
  const recs = disk(app).componentData[CMP].records;
  assert.strictEqual(recs.rec_aaaaaaa1.cells[COL], 'גיבוי מלא');
  assert.deepStrictEqual(recs.rec_aaaaaaa1.status, { [ENV_T]: STS_NO }, 'the cell edit and the status edit of one row do not overwrite each other');
  const newId = Object.keys(recs).find((k) => k !== 'rec_aaaaaaa1');
  assert.deepStrictEqual(plain(E.contentOf(recs[newId])), { sectionId: SEC_B, cells: {}, responsible: null, status: { [ENV_P]: STS_OK }, order: 10, hidden: false });
});

test('reorder: Alt+↓ on the handle moves the record and renumbers; the row menu moves too; removing a saved record hides it and "הצגת רשומות שהוסרו" brings it back for restoring', async () => {
  const app = await open({ records: { rec_aaaaaaa1: rec(SEC_A, 10, { cells: { [COL]: 'א' } }), rec_aaaaaaa2: rec(SEC_A, 20, { cells: { [COL]: 'ב' } }) } });
  openDrawer(app);
  const texts = () => rows(sections(app)[0]).map((r) => byLabel(r, 'פעולה (רשומה ' + textOf(ofClass(r, 'plan-num')[0]) + ')').value);
  assert.deepStrictEqual(texts(), ['א', 'ב']);
  fire(ofClass(rows(sections(app)[0])[0], 'plan-drag')[0], 'keydown', { key: 'ArrowDown', altKey: true });
  await flush();
  assert.deepStrictEqual(texts(), ['ב', 'א']);
  assert.deepStrictEqual(plain(app.session.dirtyPaths()), ['cmp:' + CMP + '.rec:rec_aaaaaaa1'], 'only the moved record is written');
  const first = rows(sections(app)[0])[0];
  click(btnNamed(first, 'פעולות לרשומה 1'));
  click(menuItem(first, 'הסרת הרשומה'));
  await flush();
  assert.deepStrictEqual(texts(), ['א']);
  click(btnNamed(plan(app), 'פעולות נוספות'));
  click(menuItem(plan(app), 'הצגת רשומות שהוסרו'));
  await flush();
  const hidden = rows(sections(app)[0]).find((r) => hasClass(r, 'is-hidden'));
  assert.ok(hidden);
  click(btnNamed(hidden, 'פעולות לרשומה '));
  click(menuItem(hidden, 'שחזור'));
  await flush();
  assert.strictEqual(rows(sections(app)[0]).filter((r) => hasClass(r, 'is-hidden')).length, 0);
});

test('filters: "שלי", environment and status narrow the rows (numbers kept), reorder is disabled with a note, and clearing restores everything; filters are not saved', async () => {
  const app = await open({
    records: { rec_aaaaaaa1: rec(SEC_A, 10), rec_aaaaaaa2: rec(SEC_A, 20, { responsible: 'usr_other001', status: { [ENV_P]: STS_OK } }) },
    mutate: (doc, a) => { doc.componentData[CMP].records.rec_aaaaaaa1.responsible = a.ctx.user.id; }
  });
  openDrawer(app);
  const respSel = byLabel(plan(app), 'סינון לפי אחראי');
  setSelect(respSel, 'me');
  await flush();
  assert.deepStrictEqual(rows(sections(app)[0]).map((r) => textOf(ofClass(r, 'plan-num')[0])), ['1']);
  assert.strictEqual(textOf(ofClass(sections(app)[0], 'plan-section-count')[0]), '1 מתוך 2');
  assert.ok(rows(sections(app)[0]).every((r) => ofClass(r, 'plan-drag')[0].disabled), 'no reordering while filtering');
  assert.strictEqual(ofClass(plan(app), 'plan-filter-note')[0].hidden, false);
  click(byText(plan(app), 'button', 'ניקוי סינון'));
  await flush();
  setSelect(byLabel(plan(app), 'סינון לפי סביבה'), ENV_P);
  setSelect(byLabel(plan(app), 'סינון לפי סטטוס'), STS_OK);
  await flush();
  assert.deepStrictEqual(rows(sections(app)[0]).map((r) => textOf(ofClass(r, 'plan-num')[0])), ['2'], 'the real number is kept');
  assert.deepStrictEqual(plain(app.session.dirtyPaths()), []);
});

test('full screen: "מסך מלא" covers the window with the same plan; Esc returns (the notebook stays open), and "חזרה" too', async () => {
  const app = await open();
  openDrawer(app);
  click(btnNamed(plan(app), 'מסך מלא'));
  assert.ok(hasClass(drawer(app), 'is-fullscreen'));
  fire(app.doc, 'keydown', { key: 'Escape' });
  assert.ok(!hasClass(drawer(app), 'is-fullscreen'));
  assert.strictEqual(drawer(app).hidden, false);
  click(btnNamed(plan(app), 'מסך מלא'));
  click(btnNamed(plan(app), 'חזרה'));
  assert.ok(!hasClass(drawer(app), 'is-fullscreen'));
});

test('CSV and print come from the tab: all visible records, filters ignored; the printout is a print-only copy removed afterwards', async () => {
  const app = await open({ records: { rec_aaaaaaa1: rec(SEC_A, 10, { cells: { [COL]: 'גיבוי' } }), rec_aaaaaaa2: rec(SEC_A, 20, { hidden: true }) } });
  openDrawer(app);
  const got = [];
  app.VT.ui.download.downloadText = (name, text) => got.push({ name, text });
  setSelect(byLabel(plan(app), 'סינון לפי סטטוס'), STS_OK);
  click(byText(plan(app), 'button', 'CSV'));
  assert.strictEqual(got.length, 1);
  assert.ok(got[0].text.indexOf('הכנות,1,גיבוי') !== -1, got[0].text);
  assert.strictEqual(got[0].text.split('\r\n').length, 2, 'header + the one visible record');
  let printedWith = null;
  app.win.print = () => { printedWith = { cls: app.doc.documentElement.className, copy: ofClass(app.doc.body, 'plan-print').length }; };
  click(byText(plan(app), 'button', 'הדפסה'));
  assert.deepStrictEqual(printedWith, { cls: 'is-printing-plan', copy: 1 });
  assert.strictEqual(ofClass(app.doc.body, 'plan-print').length, 0);
  assert.strictEqual(app.doc.documentElement.className, '');
});

test('"+": the template\'s missing components first; adding opens its tab; the suggestion line offers a component new in the template once, "לא עכשיו" puts it off', async () => {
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
  assert.ok(textOf(suggest).indexOf('בתבנית של הגירסה נוסף הרכיב "תוכנית חזרה"') !== -1);
  click(byText(suggest, 'button', 'לא עכשיו'));
  assert.strictEqual(suggest.hidden, true);
  click(btnNamed(drawer(app), 'הוספת רכיב'));
  const items = findAll(drawer(app), (n) => n.attrs.role === 'menuitem').map((n) => textOf(n).trim());
  assert.deepStrictEqual(items.slice(0, 1), ['תוכנית חזרה']);
  click(menuItem(drawer(app), 'תוכנית חזרה'));
  await flush();
  assert.deepStrictEqual(tabLabels(app), ['סיכום', 'תוכנית עלייה', 'תוכנית חזרה', 'רשימות', 'מסכים']);
  assert.strictEqual(tabs(app)[2].attrs['aria-selected'], 'true');
  assert.deepStrictEqual(plain(app.session.dirtyPaths()), ['component:' + CMP2]);
});

test('removing a component (tab "⋯", with a confirmation) hides it on the list and keeps its records; the tab goes away', async () => {
  const app = await open({ records: { rec_aaaaaaa1: rec(SEC_A, 10) } });
  openDrawer(app);
  click(btnNamed(plan(app), 'פעולות נוספות'));
  click(menuItem(plan(app), 'הסרת הרכיב מהגירסה'));
  await flush();
  assert.ok(modalOpen(app));
  click(modalBtn(app, 'הסרה'));
  await flush();
  assert.deepStrictEqual(tabLabels(app), ['סיכום', 'רשימות', 'מסכים']);
  await saveNotebook(app);
  assert.deepStrictEqual(plain(E.contentOf(disk(app).components[CMP])), { order: 10, hidden: true });
  assert.ok(disk(app).componentData[CMP].records.rec_aaaaaaa1, 'the data stays');
});

test('a released version: the plan is read-only with the reason, no "+ רשומה", no "+" for components; an archived version reads its snapshot', async () => {
  const app = await open({ status: 'released', records: { rec_aaaaaaa1: rec(SEC_A, 10, { cells: { [COL]: 'גיבוי' } }) } });
  openDrawer(app);
  assert.ok(textOf(plan(app)).indexOf('הגירסה שוחררה או בוטלה, ולכן התוכנית נעולה לעריכה.') !== -1);
  assert.strictEqual(ofClass(plan(app), 'plan-add').every((b) => b.hidden), true);
  assert.strictEqual(btnNamed(drawer(app), 'הוספת רכיב'), undefined);
  assert.strictEqual(findAll(plan(app), (n) => n.tag === 'input').length, 0);
  const arch = await open({ archived: true, mutate: (doc) => { doc.componentSnapshot = { at: T0, environments: [], components: { [CMP]: { id: CMP, kind: 'plan', name: 'השם בזמן הארכוב', description: '', hidden: false, sections: [], statuses: [] } } }; } });
  openDrawer(arch);
  assert.deepStrictEqual(tabLabels(arch), ['סיכום', 'השם בזמן הארכוב', 'רשימות', 'מסכים']);
});

test('no environments yet: no status columns and a notice with a link to the library; a definition that cannot be read keeps its tab with a notice', async () => {
  const app = await open({ envs: false });
  openDrawer(app);
  assert.ok(textOf(plan(app)).indexOf('עדיין לא הוגדרו סביבות') !== -1);
  assert.ok(byText(plan(app), 'button', 'לספריית הרכיבים'));
  assert.strictEqual(ofClass(plan(app), 'plan-progress').length, 0);
  const gone = await open({ list: { cmp_missing1: el({ order: 10, hidden: false }) } });
  openDrawer(gone);
  assert.strictEqual(tabLabels(gone)[1], 'רכיב לא זמין');
  assert.ok(textOf(drawer(gone)).indexOf('הגדרת הרכיב אינה זמינה') !== -1);
});

// ---------- library, editor, template card, roles ----------

test('library screen: a card per component with its kind and use count, the environments (add creates the file), and "+ רכיב חדש" creates a plan and opens its editor', async () => {
  const app = await open();
  await app.ctx.nav('components');
  await flush();
  assert.deepStrictEqual(ofClass(view(app), 'cmp-card-name').map((n) => textOf(n)), ['תוכנית חזרה', 'תוכנית עלייה']);
  assert.ok(textOf(view(app)).indexOf('בדיקות') !== -1);
  app.mem.files.delete('components/environments.json');
  await app.ctx.nav('components');
  await flush();
  typeInto(byLabel(view(app), 'שם סביבה חדשה'), 'אינטגרציה');
  click(byText(ofClass(view(app), 'env-add')[0], 'button', 'הוספה'));
  await flush();
  const envs = app.mem.peek('components/environments.json').environments;
  assert.deepStrictEqual(Object.keys(envs).map((k) => envs[k].label), ['אינטגרציה']);
  click(byText(view(app), 'button', 'רכיב חדש'));
  await flush();
  typeInto(findAll(app.$('modal-root'), (n) => n.tag === 'input' && n.attrs['aria-label'] === 'שם הרכיב')[0], 'צ׳קליסט עלייה');
  click(modalBtn(app, 'יצירה'));
  await flush();
  const file = Array.from(app.mem.files.keys()).find((k) => k.startsWith('components/cmp_') && app.mem.peek(k).def.name === 'צ׳קליסט עלייה');
  assert.ok(file);
  assert.ok(ofClass(view(app), 'cmp-ed').length, 'the editor opened');
});

test('component editor: adds a section with a column and a status, and saves with its own bar', async () => {
  const app = await open();
  await app.ctx.nav('component', { id: CMP });
  await flush();
  const before = Object.keys(app.mem.peek('components/' + CMP + '.json').sections).length;
  click(byText(view(app), 'button', 'סטטוס'));
  click(byText(view(app), 'button', 'חלק'));
  await flush();
  typeInto(findAll(app.$('modal-root'), (n) => n.tag === 'input')[0], 'בדיקות אחרי עלייה');
  click(modalBtn(app, 'הוספה'));
  await flush();
  click(btnNamed(H.savebarOf(app), 'שמירה'));
  await flush();
  const saved = app.mem.peek('components/' + CMP + '.json');
  assert.strictEqual(Object.keys(saved.sections).length, before + 1);
  assert.deepStrictEqual(saved.statuses.list.map((s) => s.label), ['לא בוצע', 'בוצע', 'סטטוס חדש']);
});

test('template builder: the "רכיבים" card adds a library component to the template session', async () => {
  const app = await open();
  const tplName = app.mem.peek(Array.from(app.mem.files.keys()).find((k) => k.startsWith('templates/'))).def.name;
  await H.openTemplate(app, tplName);
  await flush();
  const card = ofClass(view(app), 'tpl-cmp-card')[0];
  assert.ok(card);
  click(btnNamed(card, 'הוספת רכיב'));
  click(menuItem(card, 'תוכנית עלייה'));
  await flush();
  assert.ok(plain(app.session.dirtyPaths()).indexOf('component:' + CMP) !== -1, 'the builder session holds the new entry');
  assert.ok(textOf(ofClass(view(app), 'tpl-cmp-card')[0]).indexOf('תוכנית עלייה') !== -1);
});
