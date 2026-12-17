// Tests for the general-info ("form") component and the summary model (SPEC 5.13): the kind and its library file (extra fields, copy, snapshot), the field paths and session discard, parallel row adds, a stored value as a field item, the details read from a version, open risks, extra field checks, the single general-info rule of a version, the summary computed from the version, and the notebook's change counting and path labels.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const K = require('../js/model/componentKinds.js');
const CL = require('../js/model/componentLibrary.js');
const CF = require('../js/model/componentForm.js');
const CS = require('../js/model/componentSummary.js');
const VC = require('../js/model/versionComponents.js');
const VE = require('../js/model/versionEdit.js');
const VA = require('../js/model/versionAccess.js');
const F = require('../js/ui/format.js');
const P = require('../js/core/paths.js');
const S = require('../js/core/session.js');
const M = require('../js/core/merge.js');
const E = require('../js/core/elements.js');
const { DANA, YOSI, T0, makeVersionDoc } = require('./helpers/fixtures.js');

const el = (c) => E.newElement(c, DANA, T0);
const seq = () => { let i = 0; return () => ((i++ * 0.137) % 1); };
const FORM = 'cmp_form0001';
const FORM2 = 'cmp_form0002';
const PLAN = 'cmp_plan0001';
const SEC = 'sec_aaaaaaaa';
const STS_NO = 'sts_notdone1';
const STS_OK = 'sts_done0001';
const ENV = 'env_test0001';
const FLD = 'fld_extra001';
const SELECT = { id: FLD, label: 'סביבת יעד', type: 'select', config: { options: [{ id: 'opt_aaaaaaa1', label: 'ייצור' }] } };

const formDoc = (id, over) => Object.assign({
  schemaVersion: 1, id, rev: 1, def: el({ kind: 'form', name: 'מידע כללי', description: '', hidden: false }), sections: {},
  fields: { [FLD]: el({ label: 'סביבת יעד', type: 'select', config: SELECT.config, order: 10, hidden: false }), fld_extra002: el({ label: 'מספר build', type: 'text', config: {}, order: 20, hidden: true }) }
}, over || {});
const planDoc = () => ({
  schemaVersion: 1, id: PLAN, rev: 1, def: el({ kind: 'plan', name: 'תוכנית עלייה', description: '', hidden: false }),
  sections: { [SEC]: el({ label: 'הכנות', order: 10, hidden: false, columns: [] }) },
  statuses: el({ list: [{ id: STS_NO, label: 'לא בוצע', done: false, hidden: false }, { id: STS_OK, label: 'בוצע', done: true, hidden: false }] })
});
const lib = () => CL.fromEntries([
  { file: FORM + '.json', state: 'ok', doc: formDoc(FORM) }, { file: FORM2 + '.json', state: 'ok', doc: formDoc(FORM2) }, { file: PLAN + '.json', state: 'ok', doc: planDoc() },
  { file: 'environments.json', state: 'ok', doc: { schemaVersion: 1, id: 'environments', rev: 1, environments: { [ENV]: el({ label: 'בדיקות', order: 10, hidden: false }) } } }
]);
const rec = (order, over) => el(Object.assign({ sectionId: SEC, cells: {}, responsible: null, status: {}, order, hidden: false }, over || {}));
const row = (data, order) => el({ hidden: false, order: order || 10, data });

/** A version with a form and a plan, a purpose, two risks (one closed), a link and a build field. */
function version() {
  const doc = makeVersionDoc();
  doc.meta.notes = el({ value: 'לשים לב לחלון התחזוקה' });
  doc.meta.jiraLink = el({ value: 'https://jira.example/EPIC-1' });
  doc.stages[0].def = el(Object.assign(E.contentOf(doc.stages[0].def), { targetDate: '2026-12-10' }));
  doc.team = { 'dev:usr_dana0001': el({ hidden: false }) };
  doc.components = { [FORM]: el({ order: 10, hidden: false }), [PLAN]: el({ order: 20, hidden: false }) };
  doc.componentData = {
    [FORM]: { fields: {
      [CF.BASE.PURPOSE]: el({ data: { text: 'שדרוג מנוע הגבייה' } }),
      [CF.BASE.RISKS]: { entries: { row_aaaaaaa1: row({ description: 'אין גיבוי', severity: 'high', owner: DANA.id, status: 'open' }), row_aaaaaaa2: row({ description: 'נסגר', severity: 'low', status: 'closed' }, 20), row_aaaaaaa3: row({ description: '', severity: 'low', status: 'open' }, 30) } },
      [CF.BASE.LINKS]: { entries: { row_bbbbbbb1: row({ url: 'https://wiki.example/x', label: 'ויקי' }) } },
      [FLD]: el({ data: { selected: 'opt_aaaaaaa1' } })
    } },
    [PLAN]: { records: { rec_aaaaaaa1: rec(10, { status: { [ENV]: STS_OK } }), rec_aaaaaaa2: rec(20), rec_aaaaaaa3: rec(30, { hidden: true }) } }
  };
  return doc;
}

test('kind: "מידע כללי" is a known kind with an icon; a form file starts with no extra fields and reads them sorted with hidden ones included', () => {
  assert.strictEqual(K.isKnown('form'), true);
  assert.strictEqual(K.labelOf('form'), 'מידע כללי');
  assert.strictEqual(K.iconOf('form'), 'info');
  assert.strictEqual(K.iconOf('nope'), 'components');
  const fresh = CL.newComponent({ kind: 'form', name: 'כללי' }, DANA, T0, seq());
  assert.deepStrictEqual(fresh.fields, {});
  assert.strictEqual(CL.newComponent({ kind: 'plan', name: 'ת' }, DANA, T0, seq()).fields, undefined, 'a plan has no fields map');
  const def = CL.normalize(formDoc(FORM));
  assert.deepStrictEqual(def.fields.map((f) => [f.id, f.type, f.hidden]), [[FLD, 'select', false], ['fld_extra002', 'text', true]]);
  assert.deepStrictEqual(CL.normalize(planDoc()).fields, []);
  const n = CL.newField(formDoc(FORM), ' שדה ', 'text', {}, seq());
  assert.deepStrictEqual(n.content, { label: 'שדה', type: 'text', config: {}, order: 30, hidden: false });
});

test('library: a copy of a form keeps its extra fields under new ids; a snapshot of a form (and an old one without fields) is accepted', () => {
  const copy = CL.cloneComponent(formDoc(FORM), DANA, T0, seq());
  assert.strictEqual(copy.def.name, 'מידע כללי (עותק)');
  assert.deepStrictEqual(Object.keys(copy.fields).length, 2);
  assert.strictEqual(Object.keys(copy.fields).includes(FLD), false);
  assert.deepStrictEqual(CL.normalize(copy).fields.map((f) => f.label), ['סביבת יעד', 'מספר build']);
  const l = lib();
  const snap = CL.snapshotOf([FORM, PLAN], l, T0);
  assert.deepStrictEqual(snap.components[FORM].fields.map((f) => f.id), [FLD, 'fld_extra002']);
  const old = { at: T0, environments: [], components: { [PLAN]: { id: PLAN, kind: 'plan', name: 'ישן', description: '', hidden: false, sections: [], statuses: [] } } };
  assert.strictEqual(CL.withSnapshot(old, CL.fromEntries([])).components[PLAN].state, 'ok', 'a snapshot written before fields existed');
  assert.strictEqual(CL.withSnapshot(snap, CL.fromEntries([])).components[FORM].def.fields.length, 2);
});

test('paths: a field value and a list row parse, read, write and are dropped by a discard; field: is a map element of the component file', () => {
  assert.deepStrictEqual(P.parsePath('cmp:cmp_form0001.field:fld_basepurp'), { kind: 'cmpField', componentId: FORM, fieldId: 'fld_basepurp', whole: false });
  assert.deepStrictEqual(P.parsePath('cmp:cmp_form0001.field:fld_baselnks.entries.row_aaaaaaa1'), { kind: 'cmpFieldEntry', componentId: FORM, fieldId: 'fld_baselnks', key: 'row_aaaaaaa1', whole: false });
  assert.deepStrictEqual(P.mapSlot('field:fld_extra001'), { map: 'fields', key: FLD });
  for (const bad of ['cmp:cmp_form0001.field:nope', 'cmp:cmp_form0001.field:fld_basepurp.entries.x', 'field:x']) assert.throws(() => P.parsePath(bad), /Unknown path/);
  const doc = { componentData: {} };
  assert.strictEqual(P.getAt(doc, 'cmp:cmp_form0001.field:fld_basepurp'), undefined);
  P.setAt(doc, 'cmp:cmp_form0001.field:fld_basepurp', { data: { text: 'א' } });
  P.setAt(doc, 'cmp:cmp_form0001.field:fld_baselnks.entries.row_aaaaaaa1', { data: {} });
  assert.deepStrictEqual(doc, { componentData: { [FORM]: { fields: { fld_basepurp: { data: { text: 'א' } }, fld_baselnks: { entries: { row_aaaaaaa1: { data: {} } } } } } } });
  const s = S.createSession({ id: 'ver_x', meta: {}, components: { [FORM]: el({ order: 10, hidden: false }) } }, { actor: DANA, now: () => T0 });
  s.set(CF.PATH(FORM, CF.BASE.PURPOSE), { data: { text: 'ב' } });
  s.set(CF.ENTRY_PATH(FORM, CF.BASE.LINKS, 'row_aaaaaaa1'), { hidden: false, order: 10, data: { url: 'u' } });
  assert.deepStrictEqual(s.dirtyPaths().sort(), [CF.PATH(FORM, CF.BASE.PURPOSE), CF.ENTRY_PATH(FORM, CF.BASE.LINKS, 'row_aaaaaaa1')].sort());
  assert.strictEqual(VE.notebookDirtyCount(s), 2);
  s.discard(CF.PATH(FORM, CF.BASE.PURPOSE));
  s.discard(CF.ENTRY_PATH(FORM, CF.BASE.LINKS, 'row_aaaaaaa1'));
  assert.strictEqual(s.dirtyPaths().length, 0);
  assert.strictEqual(P.getAt(s.working, CF.PATH(FORM, CF.BASE.PURPOSE)), undefined);
  assert.deepStrictEqual(s.working.componentData[FORM].fields[CF.BASE.LINKS].entries, {});
});

test('rows of one list field count as one change in the notebook and the page; the paths of another field count apart', () => {
  const s = S.createSession(version(), { actor: DANA, now: () => T0 });
  ['row_ccccccc1', 'row_ccccccc2', 'row_ccccccc3'].forEach((r) => s.set(CF.ENTRY_PATH(FORM, CF.BASE.LINKS, r), { hidden: false, order: 50, data: { url: r } }));
  assert.strictEqual(VE.notebookDirtyCount(s), 1);
  assert.strictEqual(VE.dirtyCount(s), 1);
  s.set(CF.PATH(FORM, FLD), { data: { selected: 'x' } });
  assert.strictEqual(VE.notebookDirtyCount(s), 2);
  assert.strictEqual(VE.isComponentDirty(s, FORM), true);
});

test('merge: two users adding rows to the same list field, or setting different fields, never conflict; the same field edited twice does', () => {
  const base = version();
  const mine = {}; const theirs = {};
  const a = CF.ENTRY_PATH(FORM, CF.BASE.LINKS, 'row_ccccccc1');
  const b = CF.ENTRY_PATH(FORM, CF.BASE.LINKS, 'row_ddddddd1');
  M.markDirty(mine, base, a, { hidden: false, order: 60, data: { url: 'a' } }, '');
  M.markDirty(theirs, base, b, { hidden: false, order: 70, data: { url: 'b' } }, '');
  const ctx = (actor) => ({ actor, now: T0, requireNoteOnOverride: false });
  const first = M.mergeDirty(base, theirs, ctx(YOSI));
  const second = M.mergeDirty(first.merged, mine, ctx(DANA));
  assert.strictEqual(second.conflicts.length, 0);
  assert.deepStrictEqual(Object.keys(second.merged.componentData[FORM].fields[CF.BASE.LINKS].entries).sort(), ['row_bbbbbbb1', 'row_ccccccc1', 'row_ddddddd1']);
  const purpose = {}; const other = {};
  M.markDirty(purpose, base, CF.PATH(FORM, CF.BASE.PURPOSE), { data: { text: 'שלי' } }, '');
  M.markDirty(other, base, CF.PATH(FORM, CF.BASE.PURPOSE), { data: { text: 'שלו' } }, '');
  const step = M.mergeDirty(base, other, ctx(YOSI));
  assert.strictEqual(M.mergeDirty(step.merged, purpose, ctx(DANA)).conflicts.length, 1, 'a changed field is a conflict (element rev)');
});

test('a stored value is a field item: scalar data, list rows; missing values read empty', () => {
  const doc = version();
  const purpose = CF.itemOf(doc, FORM, CF.BASE_FIELDS[0]);
  assert.deepStrictEqual(purpose.def, { type: 'textarea', label: 'מטרה ותיאור הגירסה', config: { rows: 3 } });
  assert.strictEqual(purpose.value.data.text, 'שדרוג מנוע הגבייה');
  assert.deepStrictEqual(Object.keys(CF.itemOf(doc, FORM, CF.BASE_FIELDS[1]).value.entries), ['row_bbbbbbb1']);
  assert.deepStrictEqual(CF.itemOf(doc, 'cmp_nothing01', SELECT).value, { data: {}, entries: {} });
  assert.strictEqual(CF.itemOf(doc, FORM, SELECT).value.data.selected, 'opt_aaaaaaa1');
  assert.deepStrictEqual(CF.visibleExtras(CL.normalize(formDoc(FORM))).map((f) => f.id), [FLD]);
});

test('details: only what the version already has (release date, Jira, notes, stage targets, managers, team)', () => {
  const doc = version();
  doc.managers = { usr_yosi0001: el({ hidden: false }) };
  const d = CF.detailsOf(doc, ['usr_owner001'], VA.managersOf);
  assert.strictEqual(d.plannedRelease, '2026-12-20');
  assert.strictEqual(d.jira, 'https://jira.example/EPIC-1');
  assert.strictEqual(d.notes, 'לשים לב לחלון התחזוקה');
  assert.deepStrictEqual(d.stages, [{ id: 'stg_aaaaaaaa', title: 'פיתוח', date: '2026-12-10' }]);
  assert.deepStrictEqual(d.managers, ['usr_owner001', 'usr_yosi0001']);
  assert.deepStrictEqual(d.team, [{ position: 'dev', users: ['usr_dana0001'] }]);
  const bare = makeVersionDoc();
  bare.meta.plannedRelease = el({ value: 'bad' });
  assert.deepStrictEqual(CF.detailsOf(bare, [], VA.managersOf).stages, []);
  assert.strictEqual(CF.detailsOf(bare, [], VA.managersOf).plannedRelease, '');
});

test('open items: the purpose and the open risks (visible, with a description, not closed)', () => {
  const o = CF.openItems(version(), FORM);
  assert.strictEqual(o.purpose, 'שדרוג מנוע הגבייה');
  assert.deepStrictEqual(o.risks, [{ id: 'row_aaaaaaa1', text: 'אין גיבוי', severity: 'high', owner: DANA.id }]);
  assert.deepStrictEqual(CF.openItems(makeVersionDoc(), FORM), { purpose: '', risks: [] });
});

test('extra field checks: a name, an allowed type, and a select with at least one visible option', () => {
  assert.deepStrictEqual(CF.fieldProblems({ label: 'x', type: 'text', config: {} }), []);
  assert.deepStrictEqual(CF.fieldProblems({ label: ' ', type: 'text', config: {} }), ['לשדה חייב להיות שם']);
  assert.deepStrictEqual(CF.fieldProblems({ label: 'x', type: 'approval', config: {} }), ['סוג שדה לא נתמך']);
  assert.deepStrictEqual(CF.fieldProblems({ label: 'x', type: 'select', config: { options: [{ id: 'opt_aaaaaaa1', label: 'א', hidden: true }] } }), ['בשדה בחירה יש להגדיר לפחות אפשרות אחת']);
  assert.deepStrictEqual(CF.defaultConfig('select'), { options: [] });
  assert.deepStrictEqual(CF.EXTRA_TYPES, ['text', 'textarea', 'date', 'person', 'link', 'select', 'list_links', 'list_risks']);
  assert.strictEqual(CF.typeLabel('list_risks'), 'סיכונים ובעיות');
  assert.strictEqual(CF.isBaseId(CF.BASE.RISKS), true);
  assert.strictEqual(CF.isBaseId(FLD), false);
});

test('one general-info component per version: the "+" and the template suggestion never offer a second', () => {
  const doc = version();
  assert.strictEqual(VC.hasForm(doc, lib()), true);
  assert.strictEqual(VC.suggestion(doc, lib(), [FORM2], []), null, 'a second form is not suggested');
  doc.components[FORM] = el({ order: 10, hidden: true });
  assert.strictEqual(VC.hasForm(doc, lib()), false, 'a removed one does not count');
  assert.deepStrictEqual(VC.suggestion(doc, lib(), [FORM2], []), { id: FORM2, name: 'מידע כללי' });
  assert.strictEqual(VC.hasForm({ components: {} }, lib()), false);
});

test('summary: purpose, dates, notes and open risks of the form; plan counters per environment and per section; computed from the version, nothing stored', () => {
  const doc = version();
  const before = JSON.stringify(doc);
  const s = CS.summarize(doc, lib(), [], VA.managersOf);
  assert.strictEqual(JSON.stringify(doc), before, 'read-only');
  assert.deepStrictEqual(s.form, {
    cmpId: FORM, name: 'מידע כללי', purpose: 'שדרוג מנוע הגבייה', plannedRelease: '2026-12-20', stages: [{ id: 'stg_aaaaaaaa', title: 'פיתוח', date: '2026-12-10' }],
    notes: 'לשים לב לחלון התחזוקה', risks: [{ id: 'row_aaaaaaa1', text: 'אין גיבוי', severity: 'high', owner: DANA.id }]
  });
  assert.deepStrictEqual(s.plans, [{ id: PLAN, name: 'תוכנית עלייה', total: 2, envs: [{ id: ENV, label: 'בדיקות', done: 1, total: 2 }], sections: [{ id: SEC, label: 'הכנות', count: 2 }] }]);
  assert.deepStrictEqual(s.unavailable, []);
});

test('summary: no general-info component leaves that part out; an unreadable component is listed; a version with none has nothing', () => {
  const doc = version();
  delete doc.components[FORM];
  const s = CS.summarize(doc, lib(), [], VA.managersOf);
  assert.strictEqual(s.form, null);
  assert.strictEqual(s.plans.length, 1);
  doc.components.cmp_missing1 = el({ order: 30, hidden: false });
  assert.deepStrictEqual(CS.summarize(doc, lib(), [], VA.managersOf).unavailable, [{ id: 'cmp_missing1', name: 'רכיב לא זמין' }]);
  assert.deepStrictEqual(CS.summarize(makeVersionDoc(), lib(), [], VA.managersOf), { form: null, plans: [], unavailable: [] });
  const ro = CL.fromEntries([{ file: FORM + '.json', state: 'ok', doc: formDoc(FORM, { def: el({ kind: 'form', name: 'כללי', description: '', hidden: true }) }) }]);
  assert.strictEqual(CS.summarize(version(), ro, [], VA.managersOf).form, null, 'a component hidden in the library has no tab and no summary');
});

test('path labels name the component and the field', () => {
  assert.strictEqual(F.pathLabel({}, CF.PATH(FORM, CF.BASE.PURPOSE)), 'רכיב: מטרה ותיאור הגירסה');
  assert.strictEqual(F.pathLabel({}, CF.ENTRY_PATH(FORM, CF.BASE.RISKS, 'row_aaaaaaa1')), 'רכיב: סיכונים ובעיות (שורה)');
  assert.strictEqual(F.pathLabel(formDoc(FORM), 'field:' + FLD), 'שדה: סביבת יעד');
});
