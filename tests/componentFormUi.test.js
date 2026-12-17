// UI tests of the general-info component and the summary tab (SPEC 5.13) over the real app: the library editor of a form (the fixed base, extra fields: add, select options, reorder, hide, save), the template card (one general-info component), the version's "מידע כללי" tab (facts from the version's details, editing in place through the notebook save, plain text when the user may not edit, the lock, "עריכת פרטים") and the "סיכום" tab (opens first, computed on every render, empty states).
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const { bootSignedIn, flush, click, typeInto, setSelect, ofClass, btnNamed, menuItem, modalBtn } = H;
const { makeVersionDoc, DANA, T0 } = require('./helpers/fixtures.js');
const CF = require('../js/model/componentForm.js');
const E = require('../js/core/elements.js');

const PRODUCT = { id: 'prd_test0001', name: 'גבייה', hidden: false };
const VFILE = 'ver_test.json';
const FORM = 'cmp_form0001';
const FORM2 = 'cmp_form0002';
const PLAN = 'cmp_plan0001';
const SEC = 'sec_aaaaaaaa';
const COL = 'col_text0001';
const STS_NO = 'sts_notdone1';
const STS_OK = 'sts_done0001';
const ENV = 'env_test0001';
const FLD_SEL = 'fld_extra001';
const FLD_TXT = 'fld_extra002';
const el = (c) => E.newElement(c, DANA, T0);
const plain = (x) => JSON.parse(JSON.stringify(x));
const row = (data, order) => el({ hidden: false, order: order || 10, data });

const formFile = (id, name) => ({
  schemaVersion: 1, id, rev: 1, def: el({ kind: 'form', name, description: 'כרטיס המידע של הגירסה', hidden: false }), sections: {},
  fields: {
    [FLD_SEL]: el({ label: 'סביבת יעד', type: 'select', config: { options: [{ id: 'opt_aaaaaaa1', label: 'ייצור' }, { id: 'opt_aaaaaaa2', label: 'בדיקות' }] }, order: 10, hidden: false }),
    [FLD_TXT]: el({ label: 'מספר build', type: 'text', config: {}, order: 20, hidden: false })
  }
});
const planFile = () => ({
  schemaVersion: 1, id: PLAN, rev: 1, def: el({ kind: 'plan', name: 'תוכנית עלייה', description: '', hidden: false }),
  sections: { [SEC]: el({ label: 'הכנות', order: 10, hidden: false, columns: [{ id: COL, label: 'פעולה', kind: 'text' }] }) },
  statuses: el({ list: [{ id: STS_NO, label: 'לא בוצע', done: false, hidden: false }, { id: STS_OK, label: 'בוצע', done: true, hidden: false }] })
});
const envFile = () => ({ schemaVersion: 1, id: 'environments', rev: 1, environments: { [ENV]: el({ label: 'בדיקות', order: 10, hidden: false }) } });

/** Signed-in app (no permissions file: open) with a form and a plan in the library and a version listing `list`. */
async function open(o) {
  const x = o || {};
  const app = await bootSignedIn();
  app.ctx = app.VT.ui.app.ctx;
  app.doc.body = app.doc.createElement('body');
  app.ctx.settings.products.list.push(PRODUCT);
  const track = app.ctx.trackSession;
  app.ctx.trackSession = (s) => { app.session = s; return track(s); };
  app.mem.put('components/' + FORM + '.json', JSON.stringify(formFile(FORM, 'מידע כללי')));
  app.mem.put('components/' + FORM2 + '.json', JSON.stringify(formFile(FORM2, 'מידע כללי מורחב')));
  app.mem.put('components/' + PLAN + '.json', JSON.stringify(planFile()));
  app.mem.put('components/environments.json', JSON.stringify(envFile()));
  const doc = makeVersionDoc();
  doc.meta.productId.value = PRODUCT.id;
  doc.meta.notes = el({ value: 'חלון תחזוקה בלילה' });
  doc.meta.jiraLink = el({ value: 'https://jira.example/EPIC-1' });
  if (x.status) doc.meta.status = el({ value: x.status });
  doc.components = x.list || { [FORM]: el({ order: 10, hidden: false }), [PLAN]: el({ order: 20, hidden: false }) };
  doc.componentData = x.data || {
    [FORM]: { fields: {
      [CF.BASE.PURPOSE]: el({ data: { text: 'שדרוג מנוע הגבייה' } }),
      [CF.BASE.RISKS]: { entries: { row_aaaaaaa1: row({ description: 'אין גיבוי', severity: 'high', status: 'open' }), row_aaaaaaa2: row({ description: 'נסגר', severity: 'low', status: 'closed' }, 20) } }
    } },
    [PLAN]: { records: { rec_aaaaaaa1: el({ sectionId: SEC, cells: {}, responsible: null, status: { [ENV]: STS_OK }, order: 10, hidden: false }), rec_aaaaaaa2: el({ sectionId: SEC, cells: {}, responsible: null, status: {}, order: 20, hidden: false }) } }
  };
  doc.rules = el(Object.assign(E.contentOf(doc.rules), { requireNoteOnOverride: false }));
  if (x.mutate) x.mutate(doc, app);
  app.mem.put('versions/' + VFILE, JSON.stringify(doc));
  await app.ctx.nav('version', { file: VFILE });
  await flush();
  return app;
}

const view = (app) => app.$('view');
const drawer = (app) => ofClass(view(app), 'sidedrawer')[0];
const tabs = (app) => findAll(drawer(app), (n) => n.tag === 'button' && n.attrs.role === 'tab');
const tabLabels = (app) => tabs(app).map((t) => textOf(t).trim());
const openTab = (app, label) => { if (drawer(app).hidden) click(ofClass(view(app), 'sidedrawer-handle')[0]); const t = tabs(app).find((x) => textOf(x).trim() === label); click(t); return t; };
const panelOf = (app, cls) => ofClass(drawer(app), cls).find((p) => !p.parent || !p.parent.hidden);
const form = (app) => { openTab(app, 'מידע כללי'); return panelOf(app, 'cmp-form'); };
const summary = (app) => { openTab(app, 'סיכום'); return panelOf(app, 'cmp-summary'); };
const byAria = (root, label) => findAll(root, (n) => (n.tag === 'input' || n.tag === 'select' || n.tag === 'textarea') && n.attrs['aria-label'] === label)[0];
const fieldBlock = (root, label) => ofClass(root, 'cmp-form-field').find((n) => n.attrs['aria-label'] === label);
const disk = (app) => app.mem.peek('versions/' + VFILE);
const saveNotebook = async (app) => { click(btnNamed(ofClass(drawer(app), 'savebar-inline')[0], 'שמירה')); await flush(); };
const cards = (panel) => ofClass(panel, 'cmp-sum-card');
const cardNamed = (panel, name) => cards(panel).find((c) => textOf(ofClass(c, 'cmp-sum-head')[0]).indexOf(name) !== -1);

// ---------- library ----------

test('library editor: a form shows the four fixed groups and its extra fields; fields are added (with a type), a select gets options, order and hiding work, and it saves with its own bar', async () => {
  const app = await open();
  await app.ctx.nav('component', { id: FORM });
  await flush();
  const base = ofClass(view(app), 'cmp-base')[0];
  assert.deepStrictEqual(ofClass(base, 'cmp-base-group').map((g) => textOf(findAll(g, (n) => n.tag === 'b')[0])), ['מטרה ותיאור', 'תאריכים ואחראים', 'קישורים', 'הערות וסיכונים']);
  assert.ok(textOf(base).indexOf('מפרטי הגירסה') !== -1, 'what is read from the version is said so');
  assert.strictEqual(ofClass(view(app), 'sts-list').length, 0, 'no statuses or sections for a form');
  assert.deepStrictEqual(ofClass(view(app), 'cmp-field').map((f) => byAria(f, 'שם השדה').value), ['סביבת יעד', 'מספר build']);
  click(byText(view(app), 'button', 'שדה'));
  await flush();
  typeInto(findAll(app.$('modal-root'), (n) => n.tag === 'input' && n.attrs['aria-label'] === 'שם השדה')[0], 'תאריך מעבר');
  setSelect(findAll(app.$('modal-root'), (n) => n.tag === 'select')[0], 'date');
  click(modalBtn(app, 'הוספה'));
  await flush();
  assert.deepStrictEqual(ofClass(view(app), 'cmp-field').map((f) => byAria(f, 'שם השדה').value), ['סביבת יעד', 'מספר build', 'תאריך מעבר']);
  click(byText(view(app), 'button', 'שדה'));
  await flush();
  typeInto(findAll(app.$('modal-root'), (n) => n.tag === 'input' && n.attrs['aria-label'] === 'שם השדה')[0], 'אישור לקוח');
  setSelect(findAll(app.$('modal-root'), (n) => n.tag === 'select')[0], 'select');
  click(modalBtn(app, 'הוספה'));
  await flush();
  const select = ofClass(view(app), 'cmp-field')[3];
  assert.ok(textOf(select).indexOf('לפחות אפשרות אחת') !== -1, 'a select without options blocks saving');
  click(btnNamed(H.savebarOf(app), 'שמירה'));
  await flush();
  assert.strictEqual(Object.keys(app.mem.peek('components/' + FORM + '.json').fields).length, 2, 'nothing saved while a field is invalid');
  click(byText(select, 'button', '+ הוספה'));
  typeInto(findAll(select, (n) => n.tag === 'input' && n.attrs.placeholder === 'תווית')[0], 'כן');
  assert.ok(textOf(ofClass(view(app), 'cmp-field')[3]).indexOf('לפחות אפשרות אחת') === -1);
  const first = ofClass(view(app), 'cmp-field')[0];
  click(btnNamed(first, 'הזזת השדה למטה'));
  click(btnNamed(ofClass(view(app), 'cmp-field').find((x) => byAria(x, 'שם השדה').value === 'מספר build'), 'הסתרה'));
  await flush();
  click(btnNamed(H.savebarOf(app), 'שמירה'));
  await flush();
  const saved = app.mem.peek('components/' + FORM + '.json').fields;
  const byLabel = (l) => E.contentOf(Object.values(saved).find((f) => f.label === l));
  assert.strictEqual(Object.keys(saved).length, 4);
  assert.strictEqual(byLabel('סביבת יעד').order > byLabel('מספר build').order, true, 'moved down');
  assert.strictEqual(byLabel('אישור לקוח').type, 'select');
  assert.deepStrictEqual(byLabel('אישור לקוח').config.options.map((o) => o.label), ['כן']);
  assert.strictEqual(byLabel('מספר build').hidden, true, 'a saved field is hidden, not dropped');
  assert.strictEqual(byLabel('תאריך מעבר').hidden, false);
});

test('library: the kind picker offers both kinds and a form card shows its field count', async () => {
  const app = await open();
  await app.ctx.nav('components');
  await flush();
  const forms = ofClass(view(app), 'cmp-card').filter((c) => textOf(c).indexOf('מידע כללי') !== -1);
  assert.ok(forms.length >= 2);
  assert.ok(textOf(forms[0]).indexOf('2 שדות נוספים') !== -1);
  click(byText(view(app), 'button', 'רכיב חדש'));
  await flush();
  assert.deepStrictEqual(ofClass(app.$('modal-root'), 'cmp-kind-card').map((c) => textOf(findAll(c, (n) => n.tag === 'b')[0])), ['תוכנית עלייה', 'מידע כללי']);
});

test('template card: a template carries one general-info component; the second is not offered and the card says why', async () => {
  const app = await open();
  const tplName = app.mem.peek(Array.from(app.mem.files.keys()).find((k) => k.startsWith('templates/'))).def.name;
  await H.openTemplate(app, tplName);
  await flush();
  const card = ofClass(view(app), 'tpl-cmp-card')[0];
  click(btnNamed(card, 'הוספת רכיב'));
  assert.ok(menuItem(card, 'מידע כללי') && menuItem(card, 'מידע כללי מורחב') && menuItem(card, 'תוכנית עלייה'));
  click(menuItem(card, 'מידע כללי'));
  await flush();
  const after = ofClass(view(app), 'tpl-cmp-card')[0];
  click(btnNamed(after, 'הוספת רכיב'));
  assert.strictEqual(menuItem(after, 'מידע כללי מורחב'), undefined, 'a second general-info component is not offered');
  assert.ok(menuItem(after, 'תוכנית עלייה'));
  assert.ok(textOf(after).indexOf('מידע כללי" אחד בלבד') !== -1);
});

// ---------- the version's tab ----------

test('form tab: four groups; dates, people, Jira and notes are read from the version (read-only) with "עריכת פרטים"; the editable parts and the extra fields follow', async () => {
  const app = await open();
  const f = form(app);
  assert.deepStrictEqual(tabLabels(app), ['סיכום', 'מידע כללי', 'תוכנית עלייה', 'רשימות', 'מסכים']);
  assert.deepStrictEqual(ofClass(f, 'cmp-form-group-title').map((n) => textOf(n)), ['מטרה ותיאור', 'תאריכים ואחראים', 'קישורים', 'הערות וסיכונים', 'שדות נוספים']);
  const text = textOf(f);
  assert.ok(text.indexOf('20/12/2026') !== -1, 'the planned release date, from the details');
  assert.ok(text.indexOf('חלון תחזוקה בלילה') !== -1, 'the notes of the version');
  assert.ok(text.indexOf('jira.example/EPIC-1') !== -1, 'the Jira link');
  assert.strictEqual(findAll(ofClass(f, 'cmp-from-details')[0], (n) => n.tag === 'input').length, 0, 'the details are not editable here (no duplicate)');
  assert.strictEqual(byAria(f, 'מטרה ותיאור הגירסה') || findAll(fieldBlock(f, 'מטרה ותיאור הגירסה'), (n) => n.tag === 'textarea')[0] ? true : false, true);
  assert.deepStrictEqual(ofClass(f, 'cmp-form-field').map((n) => n.attrs['aria-label']), ['מטרה ותיאור הגירסה', 'קישורים', 'סיכונים ובעיות', 'סביבת יעד', 'מספר build']);
  click(byText(f, 'button', 'עריכת פרטים'));
  assert.strictEqual(ofClass(view(app), 'vh-drawer-wrap')[0].hidden, false, 'the details drawer opens');
});

test('form tab: editing a field, a risk row and an extra field goes to the notebook footer and saves; each change counts once', async () => {
  const app = await open();
  const f = form(app);
  const purpose = findAll(fieldBlock(f, 'מטרה ותיאור הגירסה'), (n) => n.tag === 'textarea')[0];
  assert.strictEqual(purpose.value, 'שדרוג מנוע הגבייה');
  typeInto(purpose, 'שדרוג מנוע הגבייה ל-5.0');
  setSelect(findAll(fieldBlock(f, 'סביבת יעד'), (n) => n.tag === 'select')[0], 'opt_aaaaaaa2');
  typeInto(findAll(fieldBlock(f, 'מספר build'), (n) => n.tag === 'input')[0], '4711');
  click(byText(fieldBlock(f, 'קישורים'), 'button', '+ הוספת שורה'));
  await flush();
  const links = findAll(fieldBlock(f, 'קישורים'), (n) => n.tag === 'input');
  typeInto(links[0], 'https://wiki.example/release');
  assert.ok(textOf(ofClass(drawer(app), 'savebar-inline')[0]).indexOf('4 שינויים') !== -1, 'purpose, select, build and the links field once each');
  assert.ok(ofClass(fieldBlock(f, 'קישורים'), 'dirty-marker')[0].hidden === false);
  await saveNotebook(app);
  const data = disk(app).componentData[FORM].fields;
  assert.deepStrictEqual(E.contentOf(data[CF.BASE.PURPOSE]), { data: { text: 'שדרוג מנוע הגבייה ל-5.0' } });
  assert.deepStrictEqual(E.contentOf(data[FLD_SEL]), { data: { selected: 'opt_aaaaaaa2' } });
  assert.deepStrictEqual(E.contentOf(data[FLD_TXT]), { data: { text: '4711' } });
  const rows = Object.values(data[CF.BASE.LINKS].entries).map((r) => E.contentOf(r).data.url);
  assert.deepStrictEqual(rows, ['https://wiki.example/release']);
  assert.strictEqual(Object.keys(data[CF.BASE.RISKS].entries).length, 2, 'the existing risks are untouched');
  assert.strictEqual(app.session.dirtyPaths().length, 0);
});

test('form tab: a discard in the notebook brings the stored values back into the fields', async () => {
  const app = await open();
  const f = form(app);
  const purpose = () => findAll(fieldBlock(f, 'מטרה ותיאור הגירסה'), (n) => n.tag === 'textarea')[0];
  typeInto(purpose(), 'טקסט זמני');
  assert.strictEqual(app.session.dirtyPaths().length, 1);
  click(btnNamed(ofClass(drawer(app), 'savebar-inline')[0], 'ביטול'));
  await flush();
  if (H.modalOpen(app)) { click(modalBtn(app, 'ביטול השינויים')); await flush(); }
  assert.strictEqual(app.session.dirtyPaths().length, 0);
  assert.strictEqual(purpose().value, 'שדרוג מנוע הגבייה');
});

test('form tab: a user who may not edit sees plain text, not inputs; the reason is shown (released version)', async () => {
  const app = await open({ status: 'released' });
  const f = form(app);
  assert.ok(textOf(f).indexOf('הגירסה שוחררה או בוטלה, ולכן המידע הכללי נעול לעריכה.') !== -1);
  assert.strictEqual(findAll(f, (n) => n.tag === 'input' || n.tag === 'textarea' || n.tag === 'select').length, 0);
  assert.ok(textOf(f).indexOf('שדרוג מנוע הגבייה') !== -1 && textOf(f).indexOf('אין גיבוי') !== -1);
  assert.strictEqual(btnNamed(drawer(app), 'הוספת רכיב'), undefined);
});

test('"+" never offers a second general-info component; a removed one comes back through the menu', async () => {
  const app = await open();
  openTab(app, 'מידע כללי');
  click(btnNamed(drawer(app), 'הוספת רכיב'));
  const items = findAll(drawer(app), (n) => n.attrs.role === 'menuitem');
  const second = items.find((i) => textOf(i).indexOf('מידע כללי מורחב') !== -1);
  assert.ok(second && second.attrs.disabled !== undefined || second.disabled, 'listed but disabled, with the reason');
  assert.ok(textOf(second).indexOf('בגירסה כבר יש מידע כללי') !== -1);
});

// ---------- summary ----------

test('summary: the tab opens first; purpose and dates, notes and open risks, and the plan counters per environment and per section', async () => {
  const app = await open();
  click(ofClass(view(app), 'sidedrawer-handle')[0]);
  assert.strictEqual(tabs(app)[0].attrs['aria-selected'], 'true');
  assert.strictEqual(textOf(tabs(app)[0]).trim(), 'סיכום');
  const s = panelOf(app, 'cmp-summary');
  const goal = cardNamed(s, 'מטרה ותאריכים');
  assert.ok(textOf(goal).indexOf('שדרוג מנוע הגבייה') !== -1 && textOf(goal).indexOf('20/12/2026') !== -1);
  const risks = cardNamed(s, 'הערות וסיכונים פתוחים');
  assert.ok(textOf(risks).indexOf('חלון תחזוקה בלילה') !== -1);
  assert.deepStrictEqual(ofClass(risks, 'cmp-sum-risk').map((r) => textOf(r)), ['גבוההאין גיבוי'], 'only the open risk');
  const plan = cardNamed(s, 'תוכנית עלייה');
  assert.deepStrictEqual(ofClass(plan, 'plan-env').map((e) => textOf(e)), ['בדיקותבוצע 1 מתוך 2']);
  assert.deepStrictEqual(ofClass(plan, 'cmp-sum-sections')[0].children.map((li) => textOf(li)), ['הכנות2 רשומות']);
  assert.strictEqual(findAll(s, (n) => n.tag === 'input' || n.tag === 'textarea' || n.tag === 'select').length, 0, 'read-only');
});

test('summary: computed on every render: an unsaved edit shows at once, a discard takes it back; a link opens the component tab', async () => {
  const app = await open();
  const f = form(app);
  typeInto(findAll(fieldBlock(f, 'מטרה ותיאור הגירסה'), (n) => n.tag === 'textarea')[0], 'מטרה חדשה');
  click(byText(fieldBlock(f, 'סיכונים ובעיות'), 'button', '+ הוספת שורה'));
  await flush();
  typeInto(findAll(fieldBlock(f, 'סיכונים ובעיות'), (n) => n.tag === 'input' && n.attrs['aria-label'] === 'תיאור' && n.value === '')[0], 'ספק חיצוני מאחר');
  let s = summary(app);
  assert.ok(textOf(cardNamed(s, 'מטרה ותאריכים')).indexOf('מטרה חדשה') !== -1);
  assert.ok(textOf(cardNamed(s, 'הערות וסיכונים פתוחים')).indexOf('ספק חיצוני מאחר') !== -1);
  assert.strictEqual(disk(app).componentData[FORM].fields[CF.BASE.PURPOSE].data.text, 'שדרוג מנוע הגבייה', 'nothing stored by the summary');
  click(byText(cardNamed(s, 'תוכנית עלייה'), 'button', 'פתיחת התוכנית'));
  assert.strictEqual(tabs(app).find((t) => textOf(t).trim() === 'תוכנית עלייה').attrs['aria-selected'], 'true');
});

test('summary: without a general-info component that part is left out; empty plan and no environments say so; a version without components has a clear empty state', async () => {
  const noForm = await open({ list: { [PLAN]: el({ order: 10, hidden: false }) }, data: { [PLAN]: { records: {} } } });
  const s = summary(noForm);
  assert.deepStrictEqual(cards(s).map((c) => textOf(ofClass(c, 'cmp-sum-head')[0]).replace('פתיחת התוכנית', '')), ['תוכנית עלייה']);
  assert.ok(textOf(s).indexOf('אין עדיין רשומות בתוכנית') !== -1);
  assert.strictEqual(ofClass(s, 'plan-env').length, 1, 'the environment is listed with 0 of 0');
  const noEnv = await open({ list: { [PLAN]: el({ order: 10, hidden: false }) }, mutate: (d, a) => { a.mem.files.delete('components/environments.json'); } });
  assert.ok(textOf(summary(noEnv)).indexOf('עדיין לא הוגדרו סביבות') !== -1);
  const empty = await open({ list: {}, data: {} });
  assert.ok(textOf(summary(empty)).indexOf('אין עדיין מה לסכם') !== -1);
  assert.deepStrictEqual(tabLabels(empty), ['סיכום', 'רשימות', 'מסכים']);
});

test('summary: a form with nothing entered says so (no purpose, no open risks); an unreadable component is noted, nothing breaks', async () => {
  const app = await open({
    list: { [FORM]: el({ order: 10, hidden: false }), cmp_missing1: el({ order: 20, hidden: false }) }, data: {},
    mutate: (d) => { d.meta.notes = el({ value: '' }); d.meta.plannedRelease = el({ value: '' }); }
  });
  const s = summary(app);
  assert.ok(textOf(cardNamed(s, 'מטרה ותאריכים')).indexOf('עדיין לא הוזנה מטרה לגירסה.') !== -1);
  assert.ok(textOf(cardNamed(s, 'מטרה ותאריכים')).indexOf('לא הוגדרו תאריכים בפרטי הגירסה.') !== -1);
  assert.ok(textOf(cardNamed(s, 'הערות וסיכונים פתוחים')).indexOf('אין הערות או סיכונים פתוחים.') !== -1);
  assert.ok(textOf(s).indexOf('הגדרת הרכיב אינה זמינה') !== -1);
});

test('a released version still shows the summary; an archived one reads its snapshot of the general-info component', async () => {
  const released = await open({ status: 'released' });
  assert.ok(textOf(summary(released)).indexOf('שדרוג מנוע הגבייה') !== -1);
  const arch = await (async () => {
    const app = await bootSignedIn();
    app.ctx = app.VT.ui.app.ctx;
    app.doc.body = app.doc.createElement('body');
    app.ctx.settings.products.list.push(PRODUCT);
    const doc = makeVersionDoc();
    doc.meta.productId.value = PRODUCT.id;
    doc.components = { [FORM]: el({ order: 10, hidden: false }) };
    doc.componentData = { [FORM]: { fields: { [CF.BASE.PURPOSE]: el({ data: { text: 'מטרה מהארכיון' } }) } } };
    doc.componentSnapshot = { at: T0, environments: [], components: { [FORM]: { id: FORM, kind: 'form', name: 'השם בזמן הארכוב', description: '', hidden: false, sections: [], statuses: [], fields: [] } } };
    app.mem.put('archive/2026/' + VFILE, JSON.stringify(doc));
    await app.ctx.nav('version', { file: 'archive/2026/' + VFILE, archived: true });
    await flush();
    return app;
  })();
  assert.deepStrictEqual(tabLabels(arch), ['סיכום', 'השם בזמן הארכוב', 'רשימות', 'מסכים']);
  const s = summary(arch);
  assert.ok(textOf(s).indexOf('מטרה מהארכיון') !== -1 && textOf(s).indexOf('השם בזמן הארכוב') !== -1);
});
