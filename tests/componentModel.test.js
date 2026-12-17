// Tests for the component library model (SPEC 5.13): componentLibrary (files, library index, new parts, snapshot), versionComponents (list, tabs, add / suggestion, copy, lock), componentPlan (records, numbering per section, moves, filters, progress, CSV with merged columns, print), the new paths and the session discard of an unsaved record, and the copies made by version creation and template cloning.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const CL = require('../js/model/componentLibrary.js');
const VC = require('../js/model/versionComponents.js');
const PL = require('../js/model/componentPlan.js');
const P = require('../js/core/paths.js');
const S = require('../js/core/session.js');
const E = require('../js/core/elements.js');
const VER = require('../js/model/versions.js');
const TPL = require('../js/model/templates.js');
const { DANA, T0 } = require('./helpers/fixtures.js');

const el = (c) => E.newElement(c, DANA, T0);
const seq = () => { let i = 0; return () => ((i++ * 0.137) % 1); };
const CMP = 'cmp_plan0001';
const CMP2 = 'cmp_plan0002';
const SEC_A = 'sec_aaaaaaaa';
const SEC_B = 'sec_bbbbbbbb';
const STS_NO = 'sts_notdone1';
const STS_OK = 'sts_done0001';
const ENV_T = 'env_test0001';
const ENV_P = 'env_prod0001';
const COL_T = 'col_text0001';
const COL_P = 'col_pers0001';

/** A plan component file: two sections (A: text + person columns, B: a text column with the same name as A's), two statuses. */
function planDoc(over) {
  return Object.assign({
    schemaVersion: 1, id: CMP, rev: 1,
    def: el({ kind: 'plan', name: 'תוכנית עלייה', description: 'תיאור', hidden: false }),
    sections: {
      [SEC_A]: el({ label: 'הכנות', order: 10, hidden: false, columns: [{ id: COL_T, label: 'פעולה', kind: 'text' }, { id: COL_P, label: 'מאשר', kind: 'person' }] }),
      [SEC_B]: el({ label: 'פריסה', order: 20, hidden: false, columns: [{ id: 'col_text0002', label: 'פעולה', kind: 'text' }] })
    },
    statuses: el({ list: [{ id: STS_NO, label: 'לא בוצע', done: false, hidden: false }, { id: STS_OK, label: 'בוצע', done: true, hidden: false }] })
  }, over || {});
}
const envDoc = () => ({ schemaVersion: 1, id: 'environments', rev: 1, environments: { [ENV_T]: el({ label: 'בדיקות', order: 10, hidden: false }), [ENV_P]: el({ label: 'ייצור', order: 20, hidden: false }) } });
const lib = () => CL.fromEntries([{ file: CMP + '.json', state: 'ok', doc: planDoc() }, { file: 'environments.json', state: 'ok', doc: envDoc() }]);
const rec = (sectionId, order, over) => el(Object.assign({ sectionId, cells: {}, responsible: null, status: {}, order, hidden: false }, over || {}));
const version = (records, list) => ({ meta: { status: el({ value: 'dev' }) }, components: list || { [CMP]: el({ order: 10, hidden: false }) }, componentData: { [CMP]: { records: records || {} } } });

// ---------- library ----------

test('library: component files and the environments file are read; damaged, newer, mismatched and unknown-kind files are listed (never dropped), junk names ignored', () => {
  const l = CL.fromEntries([
    { file: CMP + '.json', state: 'ok', doc: planDoc() },
    { file: 'cmp_broken01.json', state: 'corrupt' },
    { file: 'cmp_newer001.json', state: 'newer', doc: { def: { name: 'חדש' } } },
    { file: 'cmp_wrongid1.json', state: 'ok', doc: planDoc() },
    { file: 'cmp_unknown1.json', state: 'ok', doc: planDoc({ id: 'cmp_unknown1', def: el({ kind: 'tfs', name: 'TFS', description: '', hidden: false }) }) },
    { file: 'notes.json', state: 'ok', doc: {} },
    { file: 'environments.json', state: 'ok', doc: envDoc() }
  ]);
  assert.strictEqual(l.components[CMP].state, 'ok');
  assert.deepStrictEqual(l.components[CMP].def.sections.map((s) => s.id), [SEC_A, SEC_B]);
  assert.strictEqual(l.components.cmp_broken01.state, 'damaged');
  assert.deepStrictEqual(l.components.cmp_newer001, { state: 'newer', name: 'חדש' });
  assert.strictEqual(l.components.cmp_wrongid1.state, 'damaged', 'the id must match the file name');
  assert.deepStrictEqual(l.components.cmp_unknown1, { state: 'unknown-kind', name: 'TFS' });
  assert.strictEqual(l.components.notes, undefined);
  assert.deepStrictEqual(l.environments.map((e) => e.label), ['בדיקות', 'ייצור']);
});

test('a new plan component starts with no sections and the statuses "לא בוצע" (default) and "בוצע" (done); unknown kinds are refused; a clone gets new ids and " (עותק)"', () => {
  const doc = CL.newComponent({ kind: 'plan', name: '  תוכנית  ' }, DANA, T0, seq());
  assert.ok(/^cmp_[a-z0-9]{8}$/.test(doc.id));
  assert.strictEqual(doc.def.name, 'תוכנית');
  assert.deepStrictEqual(doc.sections, {});
  assert.deepStrictEqual(doc.statuses.list.map((s) => [s.label, s.done]), [['לא בוצע', false], ['בוצע', true]]);
  assert.strictEqual(CL.defaultStatus(CL.normalize(doc)), doc.statuses.list[0].id);
  assert.throws(() => CL.newComponent({ kind: 'nope', name: 'x' }, DANA, T0));
  const copy = CL.cloneComponent(planDoc(), DANA, T0, seq());
  assert.notStrictEqual(copy.id, CMP);
  assert.strictEqual(copy.def.name, 'תוכנית עלייה (עותק)');
  assert.deepStrictEqual(Object.keys(copy.sections).map((k) => copy.sections[k].label).sort(), ['הכנות', 'פריסה']);
  assert.ok(Object.keys(copy.sections).every((k) => k !== SEC_A && k !== SEC_B && copy.sections[k].rev === 1));
  assert.deepStrictEqual(copy.statuses.list.map((s) => s.id), [STS_NO, STS_OK]);
});

test('new sections and environments go to the end (highest order + 10); the template use count skips hidden templates and removed entries', () => {
  assert.strictEqual(CL.newSection(planDoc(), ' חלק ').content.order, 30);
  assert.strictEqual(CL.newSection(planDoc(), ' חלק ').content.label, 'חלק');
  assert.strictEqual(CL.newEnvironment(null, 'א').content.order, 10);
  assert.strictEqual(CL.newEnvironment(envDoc(), 'א').content.order, 30);
  const tpl = (hidden, entryHidden) => ({ state: 'ok', doc: { def: { hidden }, components: { [CMP]: el({ order: 10, hidden: entryHidden }) } } });
  assert.strictEqual(CL.templateUseCount([tpl(false, false), tpl(true, false), tpl(false, true), { state: 'corrupt' }], CMP), 1);
});

test('snapshot: keeps the definitions of the listed components and the environments; withSnapshot prefers it, falls back to the live library, and withoutSnapshot strips it', () => {
  assert.strictEqual(CL.snapshotOf([], lib(), T0), null);
  const snap = CL.snapshotOf([CMP, 'cmp_missing1'], lib(), T0);
  assert.deepStrictEqual(Object.keys(snap.components), [CMP]);
  assert.strictEqual(snap.environments.length, 2);
  const changed = CL.fromEntries([{ file: CMP + '.json', state: 'ok', doc: planDoc({ def: el({ kind: 'plan', name: 'שם חדש', description: '', hidden: false }) }) }]);
  const shown = CL.withSnapshot(snap, changed);
  assert.strictEqual(shown.components[CMP].def.name, 'תוכנית עלייה', 'the archived version shows the definition as it was');
  assert.strictEqual(shown.environments.length, 2);
  assert.strictEqual(CL.withSnapshot(undefined, changed), changed);
  const doc = { id: 'v', componentSnapshot: snap };
  assert.deepStrictEqual(CL.withoutSnapshot(doc), { id: 'v' });
  assert.ok(doc.componentSnapshot, 'the original is not changed');
});

// ---------- the version's list ----------

test('version list: tabs in order; a component hidden in the library has no tab, one that cannot be read has an "unavailable" tab; removed entries have none', () => {
  const l = lib();
  const doc = { components: { [CMP]: el({ order: 20, hidden: false }), cmp_gone0001: el({ order: 10, hidden: false }), cmp_removed1: el({ order: 5, hidden: true }) } };
  assert.deepStrictEqual(VC.tabs(doc, l).map((t) => [t.id, t.state]), [['cmp_gone0001', 'unavailable'], [CMP, 'ok']]);
  const hiddenLib = CL.fromEntries([{ file: CMP + '.json', state: 'ok', doc: planDoc({ def: el({ kind: 'plan', name: 'x', description: '', hidden: true }) }) }]);
  assert.deepStrictEqual(VC.tabs({ components: { [CMP]: el({ order: 10, hidden: false }) } }, hiddenLib), []);
});

test('"הוספת רכיב": the template\'s missing components first (in its order), then the rest; a removed component is offered again (data kept) but never suggested', () => {
  const l = CL.fromEntries([
    { file: CMP + '.json', state: 'ok', doc: planDoc() },
    { file: CMP2 + '.json', state: 'ok', doc: planDoc({ id: CMP2, def: el({ kind: 'plan', name: 'אחר', description: '', hidden: false }) }) },
    { file: 'cmp_third001.json', state: 'ok', doc: planDoc({ id: 'cmp_third001', def: el({ kind: 'plan', name: 'א שלישי', description: '', hidden: false }) }) }
  ]);
  const doc = { components: { [CMP]: el({ order: 10, hidden: true }) } };
  assert.deepStrictEqual(VC.addable(doc, l, [CMP2, CMP]).map((x) => [x.id, x.fromTemplate, x.removed]), [[CMP2, true, false], [CMP, true, true], ['cmp_third001', false, false]]);
  assert.deepStrictEqual(VC.suggestion(doc, l, [CMP, CMP2]), { id: CMP2, name: 'אחר' }, 'the removed one is not suggested again');
  assert.strictEqual(VC.suggestion(doc, l, [CMP, CMP2], [CMP2]), null, 'put off for this page session');
});

test('a new version copies the template\'s visible components (same order, new elements by the creator); a template clone copies them too; none = no key', () => {
  const tpl = TPL.newTemplate({ name: 'ת', description: '' }, DANA, T0, { rng: seq() });
  const bare = VER.createVersionFromTemplate(tpl, { name: 'v', versionNumber: '1', productId: 'prd_x' }, DANA, T0);
  assert.strictEqual(bare.components, undefined);
  tpl.components = { [CMP]: el({ order: 20, hidden: false }), [CMP2]: el({ order: 10, hidden: true }) };
  const v = VER.createVersionFromTemplate(tpl, { name: 'v', versionNumber: '1', productId: 'prd_x' }, { id: 'usr_other001', name: 'אחר' }, '2026-12-02T00:00:00.000Z');
  assert.deepStrictEqual(Object.keys(v.components), [CMP]);
  assert.deepStrictEqual(E.contentOf(v.components[CMP]), { order: 20, hidden: false });
  assert.strictEqual(v.components[CMP].by.id, 'usr_other001');
  assert.deepStrictEqual(VC.visibleContent(tpl), { [CMP]: { order: 20, hidden: false } });
  assert.deepStrictEqual(Object.keys(TPL.cloneTemplate(tpl, DANA, T0, seq()).components), [CMP]);
});

test('the lock: released and cancelled versions are locked, on_hold is not', () => {
  const at = (s) => ({ meta: { status: el({ value: s }) } });
  assert.deepStrictEqual(['planning', 'dev', 'on_hold', 'released', 'cancelled'].map((s) => VC.isLocked(at(s))), [false, false, false, true, true]);
});

// ---------- records ----------

test('records: per component and section in execution order; numbering restarts in each section and skips removed records; damaged records are counted, not shown', () => {
  const doc = version({
    rec_aaaaaaa1: rec(SEC_A, 20), rec_aaaaaaa2: rec(SEC_A, 10), rec_aaaaaaa3: rec(SEC_A, 15, { hidden: true }), rec_bbbbbbb1: rec(SEC_B, 5),
    rec_badbadb1: { sectionId: 'nope' }, junk: rec(SEC_A, 1)
  });
  const a = PL.records(doc, CMP, { includeHidden: true, sectionId: SEC_A });
  assert.deepStrictEqual(a.map((r) => r.id), ['rec_aaaaaaa2', 'rec_aaaaaaa3', 'rec_aaaaaaa1']);
  assert.deepStrictEqual(PL.numbers(a), { rec_aaaaaaa2: 1, rec_aaaaaaa1: 2 });
  assert.deepStrictEqual(PL.numbers(PL.records(doc, CMP, { sectionId: SEC_B })), { rec_bbbbbbb1: 1 });
  assert.strictEqual(PL.skippedCount(doc, CMP), 2);
  assert.deepStrictEqual(PL.records({}, CMP), []);
});

test('moving a record writes only its own order: between its new neighbours, before the first, after the last; no move = null', () => {
  const doc = version({ rec_aaaaaaa1: rec(SEC_A, 10), rec_aaaaaaa2: rec(SEC_A, 20), rec_aaaaaaa3: rec(SEC_A, 30) });
  const vis = PL.records(doc, CMP, { sectionId: SEC_A });
  assert.strictEqual(PL.moveOrder(vis, 'rec_aaaaaaa3', 0), 0);
  assert.strictEqual(PL.moveOrder(vis, 'rec_aaaaaaa1', 1), 25);
  assert.strictEqual(PL.moveOrder(vis, 'rec_aaaaaaa1', 2), 40);
  assert.strictEqual(PL.moveOrder(vis, 'rec_aaaaaaa2', 1), null);
  assert.strictEqual(PL.moveOrder(vis, 'rec_nothere1', 0), null);
  const n = PL.newRecord(doc, CMP, SEC_A, seq());
  assert.deepStrictEqual(n.content, { sectionId: SEC_A, cells: {}, responsible: null, status: {}, order: 40, hidden: false });
});

test('status per environment: the stored one while the plan defines it, else the default; filters by responsible ("שלי"), environment and status; progress "done X of Y" per visible environment', () => {
  const def = lib().components[CMP].def;
  const envs = lib().environments;
  const doc = version({
    rec_aaaaaaa1: rec(SEC_A, 10, { responsible: 'usr_me000001', status: { [ENV_T]: STS_OK, [ENV_P]: STS_OK } }),
    rec_aaaaaaa2: rec(SEC_A, 20, { status: { [ENV_T]: STS_OK, [ENV_P]: 'sts_gone0001' } }),
    rec_bbbbbbb1: rec(SEC_B, 10, { responsible: 'usr_other001' }),
    rec_bbbbbbb2: rec(SEC_B, 20, { hidden: true, status: { [ENV_T]: STS_OK } })
  });
  const r = PL.records(doc, CMP);
  assert.strictEqual(PL.statusOf(def, r[1], ENV_P), STS_NO, 'an unknown status reads as the default');
  const ids = (f) => r.filter((x) => PL.matches(def, x, f, envs, 'usr_me000001')).map((x) => x.id);
  assert.deepStrictEqual(ids({ responsible: 'me' }), ['rec_aaaaaaa1']);
  assert.deepStrictEqual(ids({ responsible: 'usr_other001' }), ['rec_bbbbbbb1']);
  assert.deepStrictEqual(ids({ env: ENV_P, status: STS_OK }), ['rec_aaaaaaa1']);
  assert.deepStrictEqual(ids({ status: STS_OK }), ['rec_aaaaaaa1', 'rec_aaaaaaa2'], 'no environment chosen: any environment');
  assert.deepStrictEqual(ids({ status: STS_NO }).sort(), ['rec_aaaaaaa2', 'rec_bbbbbbb1']);
  assert.strictEqual(PL.isFiltering({ responsible: '', env: ENV_T, status: '' }), true);
  assert.strictEqual(PL.isFiltering({ responsible: '', env: '', status: '' }), false);
  assert.deepStrictEqual(PL.progress(doc, CMP, def, envs), [{ id: ENV_T, label: 'בדיקות', total: 3, done: 2 }, { id: ENV_P, label: 'ייצור', total: 3, done: 1 }]);
  const hiddenEnv = envs.map((e) => (e.id === ENV_P ? Object.assign({}, e, { hidden: true }) : e));
  assert.deepStrictEqual(PL.progress(doc, CMP, def, hiddenEnv).map((p) => p.id), [ENV_T]);
});

test('CSV: one table (חלק, מספר, the union of the columns with same-name columns merged, אחראי, a column per environment, עודכן על ידי, מתי); removed records left out, filters never apply', () => {
  const def = lib().components[CMP].def;
  const doc = version({
    rec_aaaaaaa1: rec(SEC_A, 10, { cells: { [COL_T]: 'גיבוי', [COL_P]: 'usr_me000001' }, responsible: 'usr_me000001', status: { [ENV_T]: STS_OK } }),
    rec_bbbbbbb1: rec(SEC_B, 10, { cells: { col_text0002: '=פריסה' } }),
    rec_bbbbbbb2: rec(SEC_B, 20, { hidden: true })
  });
  const rows = PL.tableRows(doc, CMP, def, lib().environments, { userName: (id) => (id === 'usr_me000001' ? 'דנה' : id) });
  assert.deepStrictEqual(rows[0], ['חלק', 'מספר', 'פעולה', 'מאשר', 'אחראי', 'בדיקות', 'ייצור', 'עודכן על ידי', 'מתי']);
  assert.deepStrictEqual(rows.slice(1).map((r) => r.slice(0, 7)), [['הכנות', '1', 'גיבוי', 'דנה', 'דנה', 'בוצע', 'לא בוצע'], ['פריסה', '1', '=פריסה', '', '', 'לא בוצע', 'לא בוצע']]);
  const csv = PL.csvText(doc, CMP, def, lib().environments, { userName: (id) => id });
  assert.ok(csv.charCodeAt(0) === 0xfeff && csv.indexOf("'=פריסה") !== -1, 'BOM, and formulas are guarded');
  const print = PL.printSections(doc, CMP, def, lib().environments, { userName: () => 'דנה' });
  assert.deepStrictEqual(print.map((s) => [s.label, s.rows.length]), [['הכנות', 1], ['פריסה', 1]]);
  assert.deepStrictEqual(print[0].headers, ['#', 'פעולה', 'מאשר', 'אחראי', 'בדיקות', 'ייצור']);
  assert.strictEqual(PL.csvFileName('תוכנית: עלייה', 'גבייה 4.2'), 'תוכנית__עלייה_גבייה_4.2.csv');
});

// ---------- paths and session ----------

test('paths: component, record, section and env paths parse; a first record creates its containers; reserved or malformed ids do not parse', () => {
  assert.deepStrictEqual(P.parsePath('component:' + CMP), { kind: 'component', map: 'components', key: CMP, whole: false });
  assert.deepStrictEqual(P.parsePath('cmp:' + CMP + '.rec:rec_aaaaaaa1'), { kind: 'cmpRecord', componentId: CMP, recordId: 'rec_aaaaaaa1', whole: false });
  assert.strictEqual(P.parsePath('section:' + SEC_A).kind, 'section');
  assert.strictEqual(P.parsePath('env:' + ENV_T).kind, 'env');
  assert.strictEqual(P.parsePath('statuses').kind, 'list');
  assert.throws(() => P.parsePath('cmp:' + CMP + '.rec:__proto__'));
  assert.throws(() => P.parsePath('component:cmp_BAD'));
  const doc = {};
  assert.strictEqual(P.getAt(doc, 'cmp:' + CMP + '.rec:rec_aaaaaaa1'), undefined);
  P.setAt(doc, 'cmp:' + CMP + '.rec:rec_aaaaaaa1', { x: 1 });
  assert.deepStrictEqual(doc, { componentData: { [CMP]: { records: { rec_aaaaaaa1: { x: 1 } } } } });
});

test('session: a record added and discarded before saving leaves no trace; a saved record comes back as saved', () => {
  const base = version({ rec_aaaaaaa1: rec(SEC_A, 10, { cells: { [COL_T]: 'א' } }) });
  const s = S.createSession(base, { actor: DANA, now: () => T0 });
  s.set('cmp:' + CMP + '.rec:rec_new00001', { sectionId: SEC_A, cells: {}, responsible: null, status: {}, order: 20, hidden: false });
  s.set('cmp:' + CMP + '.rec:rec_aaaaaaa1', Object.assign(PL.contentOf(base.componentData[CMP].records.rec_aaaaaaa1), { cells: { [COL_T]: 'ב' } }));
  assert.deepStrictEqual(s.dirtyPaths().sort(), ['cmp:' + CMP + '.rec:rec_aaaaaaa1', 'cmp:' + CMP + '.rec:rec_new00001']);
  s.discard('cmp:' + CMP + '.rec:rec_new00001');
  s.discard('cmp:' + CMP + '.rec:rec_aaaaaaa1');
  assert.deepStrictEqual(Object.keys(s.working.componentData[CMP].records), ['rec_aaaaaaa1']);
  assert.strictEqual(s.working.componentData[CMP].records.rec_aaaaaaa1.cells[COL_T], 'א');
  assert.deepStrictEqual(s.dirtyPaths(), []);
});
