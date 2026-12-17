// Tests of "העתקת תוכנית מגירסה אחרת" (SPEC 5.13): the model (matching by component, section and column id; statuses reset; new ids; order continuing; append / replace; damaged and missing parts) and the dialog over the real app (any version incl. archive, damaged files skipped, preview, append / replace, unsaved-changes footer and save, the lock, the empty-plan hint, the source never written).
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const { bootSignedIn, flush, click, ofClass, btnNamed, menuItem, modalBtn, modalOpen, typeInto } = H;
const { makeVersionDoc, DANA, T0 } = require('./helpers/fixtures.js');
const E = require('../js/core/elements.js');
const S = require('../js/core/session.js');
const CL = require('../js/model/componentLibrary.js');
const PL = require('../js/model/componentPlan.js');
const PCC = require('../js/model/componentPlanCopy.js');

const PRODUCT = { id: 'prd_test0001', name: 'גבייה', hidden: false };
const PRODUCT2 = { id: 'prd_other001', name: 'חיוב', hidden: false };
const VFILE = 'ver_test.json';
const CMP = 'cmp_plan0001';
const SEC_A = 'sec_aaaaaaaa';
const SEC_B = 'sec_bbbbbbbb';
const SEC_X = 'sec_xxxxxxxx';
const COL = 'col_text0001';
const COL_GONE = 'col_gone0001';
const STS_NO = 'sts_notdone1';
const STS_OK = 'sts_done0001';
const ENV_T = 'env_test0001';
const GHOST = 'usr_ghost0001';
const el = (c) => E.newElement(c, DANA, T0);
const seq = () => { let i = 0; return () => ((i++ * 0.137 + 0.01) % 1); };
const rec = (sectionId, order, over) => el(Object.assign({ sectionId, cells: {}, responsible: null, status: {}, order, hidden: false }, over || {}));

const planFile = () => ({
  schemaVersion: 1, id: CMP, rev: 1, def: el({ kind: 'plan', name: 'תוכנית עלייה', description: '', hidden: false }),
  sections: { [SEC_A]: el({ label: 'הכנות', order: 10, hidden: false, columns: [{ id: COL, label: 'פעולה', kind: 'text' }] }), [SEC_B]: el({ label: 'פריסה', order: 20, hidden: false, columns: [] }) },
  statuses: el({ list: [{ id: STS_NO, label: 'לא בוצע', done: false, hidden: false }, { id: STS_OK, label: 'בוצע', done: true, hidden: false }] })
});
const envFile = () => ({ schemaVersion: 1, id: 'environments', rev: 1, environments: { [ENV_T]: el({ label: 'בדיקות', order: 10, hidden: false }) } });
const lib = () => CL.fromEntries([{ file: CMP + '.json', state: 'ok', doc: planFile() }, { file: 'environments.json', state: 'ok', doc: envFile() }]);
const def = () => lib().components[CMP].def;
const doc = (records) => ({ componentData: { [CMP]: { records: records || {} } } });

// ---------- model ----------

test('plan copy: matches sections and columns by id, resets statuses, keeps order per section, new ids; skips what the plan does not define and says so', () => {
  const src = doc({
    rec_aaaaaaa1: rec(SEC_A, 30, { cells: { [COL]: 'שני', [COL_GONE]: 'x' }, responsible: 'usr_known001', status: { [ENV_T]: STS_OK } }),
    rec_aaaaaaa2: rec(SEC_A, 10, { cells: { [COL]: 'ראשון' }, responsible: GHOST }),
    rec_aaaaaaa3: rec(SEC_B, 10),
    rec_aaaaaaa4: rec(SEC_X, 10),
    rec_aaaaaaa5: rec(SEC_A, 5, { hidden: true }),
    bad: { nonsense: true }
  });
  const target = doc({ rec_bbbbbbb1: rec(SEC_A, 70), rec_bbbbbbb2: rec(SEC_A, 90, { hidden: true }) });
  const c = PCC.plan(src, target, CMP, def(), (id) => id === 'usr_known001', seq());
  assert.deepStrictEqual(c.preview, { total: 3, sections: [{ id: SEC_A, label: 'הכנות', count: 2 }, { id: SEC_B, label: 'פריסה', count: 1 }], skippedRecords: 1, skippedCells: 1, clearedPeople: 1, damaged: 1, removedInSource: 1 });
  const a = c.adds.filter((x) => x.content.sectionId === SEC_A);
  assert.deepStrictEqual(a.map((x) => x.content.cells), [{ [COL]: 'ראשון' }, { [COL]: 'שני' }], 'source order kept; the unknown column is dropped');
  assert.deepStrictEqual(a.map((x) => x.content.order), [100, 110], 'continues after the highest order in the section, hidden records included');
  assert.deepStrictEqual(a.map((x) => x.content.responsible), [null, 'usr_known001']);
  assert.ok(c.adds.every((x) => /^rec_/.test(x.id) && Object.keys(x.content.status).length === 0 && x.content.hidden === false));
  assert.strictEqual(new Set(c.adds.map((x) => x.id)).size, 3);
  assert.deepStrictEqual(c.adds.find((x) => x.content.sectionId === SEC_B).content.order, 10);
});

test('plan copy: a source without the component, with a hidden section in the plan, or with nothing readable copies nothing; the source is never changed', () => {
  assert.strictEqual(PCC.sourceCount({ componentData: { cmp_other001: { records: { rec_aaaaaaa1: rec(SEC_A, 1) } } } }, CMP), 0);
  assert.strictEqual(PCC.sourceCount(null, CMP), 0);
  assert.strictEqual(PCC.sourceCount({ componentData: 'x' }, CMP), 0);
  const d = def();
  d.sections.find((s) => s.id === SEC_B).hidden = true;
  const src = doc({ rec_aaaaaaa1: rec(SEC_B, 10) });
  const before = JSON.stringify(src);
  const c = PCC.plan(src, doc(), CMP, d, () => true);
  assert.deepStrictEqual([c.preview.total, c.preview.skippedRecords], [0, 1]);
  assert.strictEqual(JSON.stringify(src), before);
});

test('plan copy: apply adds the records; "replace" hides the saved ones, drops the unsaved ones, and nothing is deleted', () => {
  const base = { id: 'ver_x', componentData: { [CMP]: { records: { rec_bbbbbbb1: rec(SEC_A, 10), rec_bbbbbbb3: rec(SEC_B, 10, { hidden: true }) } } } };
  const s = S.createSession(base, { actor: DANA, now: () => T0 });
  s.set(PL.PATH(CMP, 'rec_bbbbbbb2'), { sectionId: SEC_A, cells: {}, responsible: null, status: {}, order: 20, hidden: false });
  const c = PCC.plan(doc({ rec_aaaaaaa1: rec(SEC_A, 10) }), s.working, CMP, def(), () => true, seq());
  const r = PCC.apply(s, CMP, c, 'replace');
  assert.deepStrictEqual(r, { added: 1, hidden: 2 });
  const live = PL.records(s.working, CMP);
  assert.strictEqual(live.length, 1);
  const all = PL.records(s.working, CMP, { includeHidden: true }).map((x) => x.id);
  assert.ok(all.includes('rec_bbbbbbb1') && all.includes('rec_bbbbbbb3') && !all.includes('rec_bbbbbbb2'));
  assert.strictEqual(s.working.componentData[CMP].records.rec_bbbbbbb1.hidden, true);
  assert.strictEqual(PL.numbers(live)[live[0].id], 1);
  const s2 = S.createSession(base, { actor: DANA, now: () => T0 });
  assert.deepStrictEqual(PCC.apply(s2, CMP, PCC.plan(doc({ rec_aaaaaaa1: rec(SEC_A, 10) }), s2.working, CMP, def(), () => true, seq()), 'append'), { added: 1, hidden: 0 });
  assert.strictEqual(PL.records(s2.working, CMP).length, 2);
});

// ---------- UI ----------

async function open(o) {
  const x = o || {};
  const app = await bootSignedIn();
  app.ctx = app.VT.ui.app.ctx;
  app.doc.body = app.doc.createElement('body');
  app.ctx.settings.products.list.push(PRODUCT, PRODUCT2);
  const track = app.ctx.trackSession;
  app.ctx.trackSession = (s) => { app.session = s; return track(s); };
  app.mem.put('components/' + CMP + '.json', JSON.stringify(planFile()));
  app.mem.put('components/environments.json', JSON.stringify(envFile()));
  const make = (id, name, product, records, status) => {
    const d = makeVersionDoc();
    d.id = id; d.meta.name = el({ value: name }); d.meta.productId.value = product;
    if (status) d.meta.status = el({ value: status });
    d.components = { [CMP]: el({ order: 10, hidden: false }) };
    d.componentData = { [CMP]: { records } };
    d.rules = el(Object.assign(E.contentOf(d.rules), { requireNoteOnOverride: false }));
    return d;
  };
  const mine = make('ver_mine00001', 'הגירסה שלי', PRODUCT.id, x.records || {}, x.status);
  mine.meta.name = el({ value: 'הגירסה שלי' });
  app.mem.put('versions/' + VFILE, JSON.stringify(mine));
  const uid = app.ctx.user.id;
  const srcRecs = {
    rec_aaaaaaa1: rec(SEC_A, 20, { cells: { [COL]: 'שני', [COL_GONE]: 'x' }, responsible: uid, status: { [ENV_T]: STS_OK } }),
    rec_aaaaaaa2: rec(SEC_A, 10, { cells: { [COL]: 'ראשון' }, responsible: GHOST }),
    rec_aaaaaaa3: rec(SEC_B, 10), rec_aaaaaaa4: rec(SEC_X, 10)
  };
  app.mem.put('versions/ver_prev.json', JSON.stringify(make('ver_prev00001', 'גירסה קודמת', PRODUCT.id, srcRecs, 'released')));
  app.mem.put('versions/ver_noplan.json', JSON.stringify(make('ver_noplan001', 'בלי תוכנית', PRODUCT.id, {})));
  app.mem.put('versions/ver_broken.json', '{ not json');
  app.mem.put('archive/2025/ver_old.json', JSON.stringify(make('ver_old000001', 'גירסה ישנה', PRODUCT2.id, { rec_ccccccc1: rec(SEC_B, 10, { cells: {} }) }, 'released')));
  if (x.mutate) x.mutate(app);
  await app.ctx.nav('version', { file: VFILE });
  await flush();
  return app;
}
const view = (app) => app.$('view');
const drawer = (app) => ofClass(view(app), 'sidedrawer')[0];
const tabNamed = (app, label) => findAll(drawer(app), (n) => n.tag === 'button' && n.attrs.role === 'tab').find((t) => textOf(t).trim() === label);
const openDrawer = (app) => { if (drawer(app).hidden) click(ofClass(view(app), 'sidedrawer-handle')[0]); const t = tabNamed(app, 'תוכנית עלייה'); if (t) click(t); }; // the notebook opens on "סיכום": these tests work in the plan tab
const plan = (app) => ofClass(drawer(app), 'plan-panel').find((p) => !p.parent || !p.parent.hidden);
const modalText = (app) => textOf(app.$('modal-root'));
const modalRows = (app) => ofClass(app.$('modal-root'), 'pcd-row');
const rowText = (app, name) => modalRows(app).find((r) => textOf(r).indexOf(name) !== -1);
const startCopy = async (app) => { openDrawer(app); click(btnNamed(plan(app), 'פעולות נוספות')); click(menuItem(plan(app), 'העתקת תוכנית מגירסה אחרת…')); await flush(); };
const pickAndPreview = async (app, name) => { click(rowText(app, name)); click(modalBtn(app, 'המשך')); await flush(); };
const diskMine = (app) => app.mem.peek('versions/' + VFILE);

test('copy dialog: lists every other version (live and archived) with system and state, a plan first, damaged files skipped with a note, this version not offered', async () => {
  const app = await open();
  await startCopy(app);
  assert.ok(modalOpen(app));
  const names = modalRows(app).map((r) => textOf(ofClass(r, 'pcd-row-main')[0]));
  assert.strictEqual(names.length, 3);
  assert.ok(names[0].indexOf('גירסה קודמת') !== -1 && names[0].indexOf('גבייה') !== -1 && names[0].indexOf('שוחרר') !== -1, 'the same system with a plan comes first');
  assert.ok(names[1].indexOf('גירסה ישנה') !== -1 && names[1].indexOf('חיוב') !== -1 && names[1].indexOf('בארכיון') !== -1, 'another system, from the archive');
  assert.strictEqual(rowText(app, 'בלי תוכנית').disabled, true);
  assert.strictEqual(rowText(app, 'הגירסה שלי'), undefined);
  assert.ok(modalText(app).indexOf('ver_broken.json') !== -1);
  typeInto(findAll(app.$('modal-root'), (n) => n.tag === 'input')[0], 'ישנה');
  assert.deepStrictEqual(modalRows(app).length, 1);
  click(modalBtn(app, 'המשך'));
  assert.ok(modalText(app).indexOf('יש לבחור גירסה') !== -1, 'continue needs a choice');
});

test('copy: preview with counts and notes, copy into an empty plan; it waits in the notebook footer, saves, resets statuses, and never touches the source', async () => {
  const app = await open();
  const srcBefore = JSON.stringify(app.mem.peek('versions/ver_prev.json'));
  openDrawer(app);
  assert.ok(textOf(plan(app)).indexOf('התוכנית ריקה') !== -1, 'an empty plan offers the copy');
  click(byText(plan(app), 'button', 'העתקה מגירסה אחרת'));
  await flush();
  await pickAndPreview(app, 'גירסה קודמת');
  const t = modalText(app);
  assert.ok(t.indexOf('יועתקו 3 רשומות') !== -1 && t.indexOf('הכנות') !== -1 && t.indexOf('פריסה') !== -1);
  assert.ok(t.indexOf('1 רשומות בחלקים שאינם מוגדרים') !== -1 && t.indexOf('1 תאים בעמודות שאינן מוגדרות') !== -1 && t.indexOf('1 רשומות עם אחראי שאינו משתמש רשום') !== -1);
  assert.strictEqual(ofClass(app.$('modal-root'), 'pcd-mode').length, 0, 'no question when the plan is empty');
  click(modalBtn(app, 'העתקה'));
  await flush();
  assert.strictEqual(modalOpen(app), false);
  assert.strictEqual(app.session.dirtyPaths().length, 3);
  assert.ok(textOf(ofClass(drawer(app), 'savebar-inline')[0]).indexOf('3 שינויים') !== -1);
  assert.strictEqual(ofClass(plan(app), 'plan-callout').filter((n) => !n.hidden && textOf(n).indexOf('התוכנית ריקה') !== -1).length, 0);
  click(btnNamed(ofClass(drawer(app), 'savebar-inline')[0], 'שמירה'));
  await flush();
  const recs = Object.values(diskMine(app).componentData[CMP].records).map((r) => E.contentOf(r));
  const a = recs.filter((r) => r.sectionId === SEC_A).sort((x, y) => x.order - y.order);
  assert.deepStrictEqual(a.map((r) => r.cells), [{ [COL]: 'ראשון' }, { [COL]: 'שני' }]);
  assert.deepStrictEqual(a.map((r) => r.responsible), [null, app.ctx.user.id], 'an unregistered responsible is cleared, a registered one kept');
  assert.ok(recs.every((r) => Object.keys(r.status).length === 0 && !r.hidden), 'statuses reset to the default');
  assert.strictEqual(JSON.stringify(app.mem.peek('versions/ver_prev.json')), srcBefore, 'the source file is untouched');
});

test('copy into a plan that has records: the dialog asks "הוספה" or "החלפה"; each does what it says, nothing is deleted', async () => {
  const mk = () => ({ rec_bbbbbbb1: rec(SEC_A, 10, { cells: { [COL]: 'קיים' } }) });
  const app = await open({ records: mk() });
  await startCopy(app);
  await pickAndPreview(app, 'גירסה קודמת');
  assert.ok(modalText(app).indexOf('בתוכנית כבר יש 1 רשומות') !== -1);
  click(modalBtn(app, 'העתקה'));
  await flush();
  const live = PL.records(app.session.working, CMP);
  assert.deepStrictEqual(live.filter((r) => r.sectionId === SEC_A).map((r) => r.cells[COL]), ['קיים', 'ראשון', 'שני'], 'append: numbering continues after the existing record');

  const app2 = await open({ records: mk() });
  await startCopy(app2);
  await pickAndPreview(app2, 'גירסה קודמת');
  click(findAll(app2.$('modal-root'), (n) => n.attrs.role === 'radio' && textOf(n).trim() === 'החלפה')[0]);
  assert.ok(modalText(app2).indexOf('שום דבר לא נמחק') !== -1);
  click(modalBtn(app2, 'העתקה'));
  await flush();
  assert.deepStrictEqual(PL.records(app2.session.working, CMP, { sectionId: SEC_A }).map((r) => r.cells[COL]), ['ראשון', 'שני']);
  assert.strictEqual(PL.records(app2.session.working, CMP).length, 3, 'the old record is hidden, the three copied ones are shown');
  assert.strictEqual(app2.session.working.componentData[CMP].records.rec_bbbbbbb1.hidden, true);
  click(btnNamed(ofClass(drawer(app2), 'savebar-inline')[0], 'שמירה'));
  await flush();
  assert.strictEqual(diskMine(app2).componentData[CMP].records.rec_bbbbbbb1.hidden, true, 'saved as removed, still on disk');
  assert.strictEqual(Object.keys(diskMine(app2).componentData[CMP].records).length, 4);
});

test('copy: "חזרה" returns to the list; a version whose records match nothing cannot be copied; cancelling changes nothing', async () => {
  const app = await open({ mutate: (a) => { const d = a.mem.peek('versions/ver_noplan.json'); d.componentData[CMP].records = { rec_ddddddd1: rec(SEC_X, 10) }; a.mem.put('versions/ver_noplan.json', JSON.stringify(d)); } });
  await startCopy(app);
  await pickAndPreview(app, 'בלי תוכנית');
  assert.ok(modalText(app).indexOf('אין בגירסה הזו רשומות שמתאימות') !== -1);
  click(modalBtn(app, 'העתקה'));
  assert.ok(modalText(app).indexOf('אין מה להעתיק') !== -1);
  click(modalBtn(app, 'חזרה'));
  await flush();
  assert.ok(modalRows(app).length === 3);
  click(modalBtn(app, 'ביטול'));
  await flush();
  assert.strictEqual(modalOpen(app), false);
  assert.strictEqual(app.session.dirtyPaths().length, 0);
});

test('copy is not offered on a released version (the plan is locked); the reason is shown', async () => {
  const app = await open({ status: 'released' });
  openDrawer(app);
  click(btnNamed(plan(app), 'פעולות נוספות'));
  assert.strictEqual(menuItem(plan(app), 'העתקת תוכנית מגירסה אחרת…'), undefined);
  assert.strictEqual(byText(plan(app), 'button', 'העתקה מגירסה אחרת'), undefined);
  assert.ok(textOf(plan(app)).indexOf('נעולה לעריכה') !== -1, 'the reason is shown');
});
