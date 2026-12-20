// Version component parity fixture generator (docs/MCP_STAGE6B_PLAN.md §5): runs the library index (componentLibrary.fromEntries / definitions), the version's component list (versionComponents entries / nextOrder / tabs / hasForm / addable / suggestion / idsOf), the plan records (componentPlan records / skippedCount / numbers / newRecord / moveOrder / statusOf / isDone / statusLabel / matches / progress / sectionCounts / columnsOf), copying a plan (componentPlanCopy sourceCount / plan) and the general-info values (componentForm holderOf / itemOf / visibleExtras) over fixed documents and writes input + JS result to server/tests/parity/version-components.json. Usage: TZ=Asia/Jerusalem node tools/parity/versionComponentCases.js
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(ROOT, 'server', 'tests', 'parity', 'version-components.json');
const CL = require(path.join(ROOT, 'js/model/componentLibrary.js'));
const VC = require(path.join(ROOT, 'js/model/versionComponents.js'));
const PL = require(path.join(ROOT, 'js/model/componentPlan.js'));
const PC = require(path.join(ROOT, 'js/model/componentPlanCopy.js'));
const CF = require(path.join(ROOT, 'js/model/componentForm.js'));
const E = require(path.join(ROOT, 'js/core/elements.js'));
const { DANA, T0, T1 } = require(path.join(ROOT, 'tests/helpers/fixtures.js'));

if (new Date('2026-12-19T22:30:00.000Z').getDate() !== 20) throw new Error('Run with TZ=Asia/Jerusalem (the C# tests run in that zone)');

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

function capture(fn) {
  try {
    return { value: clone(fn()) };
  } catch (e) {
    return { throws: { name: e.name, message: e.message } };
  }
}

/** Runs fn with Math.random replaced by a recorded deterministic source (newRecord / plan draw their ids from it). */
function seeded(seed, fn) {
  let a = seed >>> 0;
  const used = [];
  const real = Math.random;
  Math.random = () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    const v = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    used.push(v);
    return v;
  };
  try {
    return Object.assign(capture(fn), { rand: used });
  } finally {
    Math.random = real;
  }
}

const el = (content, at) => E.newElement(content, DANA, at || T0);
const col = (id, label, kind, extra) => Object.assign({ id, label, kind }, extra || {});

// ---------- the library ----------

function planFile(id, name, hidden, sections) {
  return {
    schemaVersion: 1, id, rev: 1, def: el({ kind: 'plan', name, description: '', hidden }),
    sections,
    statuses: el({ list: [{ id: 'sts_todo0001', label: 'לא בוצע', done: false, hidden: false }, { id: 'sts_done0001', label: 'בוצע', done: true, hidden: false }, { id: 'sts_old00001', label: 'ישן', done: true, hidden: true }] })
  };
}

const SECTIONS = {
  sec_aaaa0001: el({ label: 'הכנה', order: 10, hidden: false, columns: [col('col_name0001', 'שם', 'text'), col('col_qty00001', 'כמות', 'number'), col('col_old00001', 'ישנה', 'date', { hidden: true })] }, T0),
  sec_aaaa0002: el({ label: 'פריסה', order: 20, hidden: false, columns: [col('col_name0001', 'שם', 'text'), col('col_link0001', 'קישור', 'link'), col('col_pick0001', 'שלב', 'select', { options: [{ id: 'opt_aaaa0001', label: 'א' }] })] }, T0),
  sec_aaaa0003: el({ label: 'מוסתר', order: 30, hidden: true, columns: [col('col_name0001', 'שם', 'text')] }, T0),
  sec_bad00001: 'junk'
};

function formFile(id, name) {
  return {
    schemaVersion: 1, id, rev: 1, def: el({ kind: 'form', name, description: '', hidden: false }), sections: {},
    fields: {
      fld_xtra0001: el({ label: 'סביבה', type: 'select', config: { options: [{ id: 'opt_xtra0001', label: 'ייצור' }] }, order: 10, hidden: false }, T0),
      fld_xtra0002: el({ label: 'הערה', type: 'text', config: {}, order: 20, hidden: false }, T0),
      fld_xtra0003: el({ label: 'מוסתר', type: 'text', config: {}, order: 30, hidden: true }, T0),
      fld_xtra0004: el({ label: 'רשימה', type: 'list_links', config: {}, order: 15, hidden: false }, T0),
      bad_key: el({ label: 'x', type: 'text', config: {}, order: 1, hidden: false })
    }
  };
}

const ENV_DOC = { schemaVersion: 1, id: 'environments', rev: 1, environments: {
  env_dev00001: el({ label: 'פיתוח', order: 10, hidden: false }, T0), env_qa000001: el({ label: 'בדיקות', order: 20, hidden: false }, T0),
  env_prod0001: el({ label: 'ייצור', order: 30, hidden: true }, T0), bad_key: el({ label: 'x', order: 1, hidden: false }) } };

const LIBS = {
  mixed: [
    { file: 'cmp_plan0001.json', state: 'ok', doc: planFile('cmp_plan0001', 'עלייה', false, SECTIONS) },
    { file: 'cmp_plan0002.json', state: 'ok', doc: planFile('cmp_plan0002', 'מוסתרת בספרייה', true, SECTIONS) },
    { file: 'cmp_plan0003.json', state: 'ok', doc: planFile('cmp_plan0003', 'ללא חלקים', false, {}) },
    { file: 'cmp_form0001.json', state: 'ok', doc: formFile('cmp_form0001', 'מידע כללי') },
    { file: 'cmp_form0002.json', state: 'ok', doc: formFile('cmp_form0002', 'מידע שני') },
    { file: 'cmp_bad00001.json', state: 'corrupt' },
    { file: 'cmp_new00001.json', state: 'newer', doc: { def: { name: 'חדש' } } },
    { file: 'cmp_new00002.json', state: 'newer' },
    { file: 'cmp_idm00001.json', state: 'ok', doc: planFile('cmp_other001', 'שם אחר', false, {}) },
    { file: 'cmp_nod00001.json', state: 'ok', doc: { schemaVersion: 1, id: 'cmp_nod00001', rev: 1 } },
    { file: 'cmp_unk00001.json', state: 'ok', doc: Object.assign(planFile('cmp_unk00001', 'סוג זר', false, {}), { def: el({ kind: 'tfs', name: 'סוג זר', description: '', hidden: false }) }) },
    { file: 'environments.json', state: 'ok', doc: ENV_DOC },
    { file: 'cmp_short.json', state: 'ok', doc: planFile('cmp_short', 'x', false, {}) },
    { file: 'notes.txt', state: 'ok', doc: {} }
  ],
  noEnv: [{ file: 'cmp_plan0001.json', state: 'ok', doc: planFile('cmp_plan0001', 'עלייה', false, SECTIONS) }, { file: 'environments.json', state: 'corrupt' }],
  empty: []
};

// ---------- version documents ----------

const rec = (sectionId, cells, responsible, status, order, hidden, at) => el({ sectionId, cells, responsible, status, order, hidden }, at || T0);

function versionDocs() {
  const records = {
    rec_aaaa0001: rec('sec_aaaa0001', { col_name0001: 'שרת א', col_qty00001: 2 }, 'usr_a', { env_dev00001: 'sts_done0001' }, 10, false),
    rec_aaaa0002: rec('sec_aaaa0001', { col_name0001: 'שרת ב' }, 'usr_b', { env_dev00001: 'sts_todo0001', env_qa000001: 'sts_done0001' }, 20, false),
    rec_aaaa0003: rec('sec_aaaa0001', { col_name0001: 'מוסתרת' }, null, {}, 30, true),
    rec_aaaa0004: rec('sec_aaaa0001', { col_name0001: 'אותו סדר, מאוחר' }, '', { env_dev00001: 'sts_old00001' }, 20, false, T1),
    rec_aaaa0005: rec('sec_aaaa0002', { col_name0001: 'פריסה', col_link0001: { url: 'https://a.example', label: 'א' } }, 'usr_a', { env_dev00001: 'sts_gone0001', env_qa000001: 'sts_done0001', env_prod0001: 'sts_done0001' }, 10, false),
    rec_aaaa0006: rec('sec_aaaa0002', { col_pick0001: 'opt_aaaa0001', col_unknown1: 'x' }, 'usr_c', { env_dev00001: 'sts_done0001' }, 5, false),
    rec_aaaa0007: rec('sec_aaaa0003', { col_name0001: 'בחלק מוסתר' }, null, {}, 10, false),
    rec_aaaa0008: rec('sec_zzzz0009', { col_name0001: 'בחלק שאינו בהגדרה' }, null, {}, 10, false),
    rec_aaaa0009: rec('sec_aaaa0001', { col_name0001: 'אחרונה' }, 'usr_a', { env_dev00001: 'sts_done0001', env_qa000001: 'sts_done0001' }, 40, false),
    rec_bad00001: 'junk',
    rec_bad00002: el({ cells: {}, order: 1 }),
    bad_key: rec('sec_aaaa0001', {}, null, {}, 1, false)
  };
  const comps = {
    cmp_form0001: el({ order: 10, hidden: false }, T0),
    cmp_plan0001: el({ order: 20, hidden: false }, T0),
    cmp_plan0002: el({ order: 30, hidden: false }, T0),
    cmp_gone0001: el({ order: 40, hidden: false }, T0),
    cmp_bad00001: el({ order: 50, hidden: false }, T0),
    cmp_new00001: el({ order: 60, hidden: false }, T0),
    cmp_plan0003: el({ order: 70, hidden: true }, T0),
    cmp_form0002: el({ order: 20, hidden: true }, T1),
    cmp_junk0001: 'junk',
    cmp_noord001: el({ hidden: false }, T0),
    bad_key: el({ order: 1, hidden: false })
  };
  const data = {
    cmp_plan0001: { records },
    cmp_form0001: { fields: {
      fld_basepurp: el({ data: { text: 'מטרה' } }, T0),
      fld_baselnks: { entries: { row_aaaa0001: el({ order: 10, data: { url: 'https://x.example', label: 'x' } }, T0) } },
      fld_baserisk: { entries: { row_aaaa0002: el({ order: 10, data: { description: 'סיכון', severity: 'high', status: 'open' } }, T0), row_aaaa0003: el({ order: 20, hidden: true, data: { description: 'ישן' } }, T0) } },
      fld_xtra0001: el({ data: { selected: 'opt_xtra0001' } }, T0),
      fld_xtra0004: { entries: 'junk' },
      fld_xtra0002: 'junk'
    } }
  };
  const emptyPlan = { cmp_plan0001: { records: {} } };
  return {
    v1: { meta: { status: el({ value: 'active' }) }, components: comps, componentData: data },
    v1released: { meta: { status: el({ value: 'released' }) }, components: { cmp_plan0001: el({ order: 10, hidden: false }) }, componentData: data },
    v1cancelled: { meta: { status: el({ value: 'cancelled' }) }, components: {}, componentData: {} },
    empty: {},
    emptyMaps: { components: {}, componentData: {} },
    notObjects: { components: [1], componentData: 'x' },
    noRecords: { components: { cmp_plan0001: el({ order: 10, hidden: false }) }, componentData: emptyPlan },
    onlyForm: { components: { cmp_form0001: el({ order: 10, hidden: false }), cmp_form0002: el({ order: 20, hidden: false }) }, componentData: {} },
    tpl: { def: el({ name: 'תבנית' }), components: { cmp_plan0001: el({ order: 20, hidden: false }), cmp_form0001: el({ order: 10, hidden: false }), cmp_plan0002: el({ order: 30, hidden: false }), cmp_plan0003: el({ order: 40, hidden: true }) } }
  };
}

const DOCS = versionDocs();
const libOf = (name) => CL.fromEntries(clone(LIBS[name]));

// ---------- cases ----------

const tag = (fn, props, result) => Object.assign({ fn }, props, result);
const sum = (r) => ({ id: r.id, sectionId: r.sectionId, cells: r.cells, responsible: r.responsible, status: r.status, order: r.order, hidden: r.hidden });

function libraryCases() {
  const out = [];
  Object.keys(LIBS).forEach((libName) => {
    out.push(tag('libraryIndex.fromEntries', { libName }, capture(() => libOf(libName))));
    [false, true].forEach((includeHidden) => out.push(tag('libraryIndex.definitions', { libName, includeHidden }, capture(() => CL.definitions(libOf(libName), { includeHidden }).map((d) => d.id)))));
  });
  return out;
}

function listCases() {
  const out = [];
  const templateSets = [[], ['cmp_plan0001', 'cmp_form0001'], ['cmp_plan0002', 'cmp_gone0001', 'cmp_form0001', 'cmp_plan0001'], ['cmp_form0002', 'cmp_plan0003'], ['cmp_new00001', 'cmp_plan0001']];
  Object.keys(DOCS).forEach((docName) => {
    [false, true].forEach((includeHidden) => out.push(tag('versionComponents.entries', { docName, includeHidden }, capture(() => VC.entries(clone(DOCS[docName]), { includeHidden }).map((x) => ({ id: x.id, order: x.order, hidden: x.hidden }))))));
    out.push(tag('versionComponents.nextOrder', { docName }, capture(() => VC.nextOrder(clone(DOCS[docName])))));
    out.push(tag('versionComponents.idsOf', { docName }, capture(() => VC.idsOf(clone(DOCS[docName])))));
    Object.keys(LIBS).forEach((libName) => {
      out.push(tag('versionComponents.tabs', { docName, libName }, capture(() => VC.tabs(clone(DOCS[docName]), libOf(libName)).map((t) => (t.state === 'ok' ? { id: t.id, state: t.state, def: t.def } : { id: t.id, state: t.state, why: t.why, name: t.name })))));
      out.push(tag('versionComponents.hasForm', { docName, libName }, capture(() => VC.hasForm(clone(DOCS[docName]), libOf(libName)))));
      templateSets.forEach((templateIds) => {
        out.push(tag('versionComponents.addable', { docName, libName, templateIds }, capture(() => VC.addable(clone(DOCS[docName]), libOf(libName), templateIds))));
        out.push(tag('versionComponents.suggestion', { docName, libName, templateIds, dismissed: [] }, capture(() => VC.suggestion(clone(DOCS[docName]), libOf(libName), templateIds, []))));
        out.push(tag('versionComponents.suggestion', { docName, libName, templateIds, dismissed: ['cmp_plan0001', 'cmp_form0001'] }, capture(() => VC.suggestion(clone(DOCS[docName]), libOf(libName), templateIds, ['cmp_plan0001', 'cmp_form0001']))));
      });
    });
  });
  return out;
}

const ENVS = () => libOf('mixed').environments;

function planCases() {
  const out = [];
  const cmpId = 'cmp_plan0001';
  const def = () => libOf('mixed').components[cmpId].def;
  const sections = ['sec_aaaa0001', 'sec_aaaa0002', 'sec_aaaa0003', 'sec_zzzz0009'];
  ['v1', 'noRecords', 'empty', 'notObjects', 'onlyForm'].forEach((docName) => {
    out.push(tag('componentPlan.skippedCount', { docName, cmpId }, capture(() => PL.skippedCount(clone(DOCS[docName]), cmpId))));
    [false, true].forEach((includeHidden) => {
      out.push(tag('componentPlan.records', { docName, cmpId, includeHidden, sectionId: '' }, capture(() => PL.records(clone(DOCS[docName]), cmpId, { includeHidden }).map(sum))));
      sections.forEach((sectionId) => {
        out.push(tag('componentPlan.records', { docName, cmpId, includeHidden, sectionId }, capture(() => PL.records(clone(DOCS[docName]), cmpId, { includeHidden, sectionId }).map(sum))));
        out.push(tag('componentPlan.numbers', { docName, cmpId, includeHidden, sectionId }, capture(() => PL.numbers(PL.records(clone(DOCS[docName]), cmpId, { includeHidden, sectionId })))));
      });
    });
    out.push(tag('componentPlan.progress', { docName, cmpId }, capture(() => PL.progress(clone(DOCS[docName]), cmpId, def(), ENVS()))));
    out.push(tag('componentPlan.progress', { docName, cmpId, noEnvs: true }, capture(() => PL.progress(clone(DOCS[docName]), cmpId, def(), []))));
    out.push(tag('componentPlan.sectionCounts', { docName, cmpId }, capture(() => PL.sectionCounts(clone(DOCS[docName]), cmpId, def()))));
  });
  // move orders over the visible records of a section
  ['sec_aaaa0001', 'sec_aaaa0002', 'sec_zzzz0009'].forEach((sectionId) => {
    ['rec_aaaa0001', 'rec_aaaa0002', 'rec_aaaa0004', 'rec_aaaa0005', 'rec_aaaa0006', 'rec_aaaa0009', 'rec_nope0001'].forEach((id) => {
      [-5, -1, 0, 1, 2, 3, 4, 99].forEach((index) => out.push(tag('componentPlan.moveOrder', { docName: 'v1', cmpId, sectionId, id, index }, capture(() => { const r = PL.moveOrder(PL.records(clone(DOCS.v1), cmpId, { sectionId }), id, index); return r === undefined ? null : r; }))));
    });
  });
  // statuses, done mark, labels and the filter
  const recs = PL.records(clone(DOCS.v1), cmpId, { includeHidden: true });
  const envIds = ['env_dev00001', 'env_qa000001', 'env_prod0001', 'env_nope0001'];
  recs.forEach((r) => envIds.forEach((envId) => out.push(tag('componentPlan.statusOf', { docName: 'v1', cmpId, recId: r.id, envId }, capture(() => PL.statusOf(def(), PL.records(clone(DOCS.v1), cmpId, { includeHidden: true }).find((x) => x.id === r.id), envId))))));
  ['sts_todo0001', 'sts_done0001', 'sts_old00001', 'sts_nope0001', null].forEach((statusId) => {
    out.push(tag('componentPlan.isDone', { cmpId, statusId }, capture(() => PL.isDone(def(), statusId))));
    out.push(tag('componentPlan.statusLabel', { cmpId, statusId }, capture(() => PL.statusLabel(def(), statusId))));
  });
  const filters = [{}, { responsible: 'me' }, { responsible: 'usr_a' }, { responsible: 'usr_b' }, { status: 'sts_done0001' }, { status: 'sts_todo0001' }, { status: 'sts_todo0001', env: 'env_qa000001' },
    { responsible: 'usr_a', status: 'sts_done0001', env: 'env_dev00001' }, { env: 'env_qa000001' }, { responsible: 'me', status: 'sts_done0001' }, { status: 'sts_nope0001' }];
  [undefined, 'usr_a', 'usr_b', '', 'usr_zzz'].forEach((viewerId) => filters.forEach((f) => out.push(tag('componentPlan.matches', { docName: 'v1', cmpId, filter: f, viewerId: viewerId === undefined ? null : viewerId }, capture(() => PL.records(clone(DOCS.v1), cmpId, { includeHidden: true }).map((r) => PL.matches(def(), r, f, CL.visibleEnvironments(ENVS()), viewerId === null ? undefined : viewerId)))))));
  filters.forEach((f) => out.push(tag('componentPlan.isFiltering', { filter: f }, capture(() => PL.isFiltering(f)))));
  // new records
  let seed = 7;
  ['v1', 'empty', 'noRecords'].forEach((docName) => sections.forEach((sectionId) => out.push(tag('componentPlan.newRecord', { docName, cmpId, sectionId }, seeded(seed++, () => PL.newRecord(clone(DOCS[docName]), cmpId, sectionId))))));
  // columns of each section
  CL.normalize(clone(LIBS.mixed[0].doc)).sections.forEach((s) => out.push(tag('componentPlan.columnsOf', { cmpId, sectionId: s.id }, capture(() => PL.columnsOf(s).map((c) => ({ key: c.key, label: c.label, kind: c.kind, options: c.options || null }))))));
  return out;
}


function copyCases() {
  const out = [];
  const cmpId = 'cmp_plan0001';
  const def = () => libOf('mixed').components[cmpId].def;
  const known = ['usr_a', 'usr_b'];
  let seed = 100;
  [['v1', 'noRecords'], ['v1', 'v1'], ['v1', 'empty'], ['noRecords', 'v1'], ['v1released', 'noRecords'], ['empty', 'v1'], ['notObjects', 'v1']].forEach(([src, target]) => {
    out.push(tag('componentPlanCopy.sourceCount', { srcDocName: src, cmpId }, capture(() => PC.sourceCount(clone(DOCS[src]), cmpId))));
    out.push(tag('componentPlanCopy.plan', { srcDocName: src, targetDocName: target, cmpId, known }, seeded(seed++, () => PC.plan(clone(DOCS[src]), clone(DOCS[target]), cmpId, def(), (u) => known.indexOf(u) !== -1))));
  });
  out.push(tag('componentPlanCopy.sourceCount', { srcDocName: 'v1', cmpId: 'cmp_form0001' }, capture(() => PC.sourceCount(clone(DOCS.v1), 'cmp_form0001'))));
  return out;
}

function formCases() {
  const out = [];
  const defOf = (id) => libOf('mixed').components[id].def;
  ['v1', 'empty', 'notObjects', 'onlyForm'].forEach((docName) => {
    ['cmp_form0001', 'cmp_form0002'].forEach((cmpId) => {
      CF.BASE_FIELDS.concat(CF.visibleExtras(defOf('cmp_form0001'))).forEach((field) => {
        out.push(tag('componentForm.itemOf', { docName, cmpId, field: { id: field.id, type: field.type, label: field.label, config: field.config || {} } }, capture(() => CF.itemOf(clone(DOCS[docName]), cmpId, field))));
        out.push(tag('componentForm.holderOf', { docName, cmpId, fieldId: field.id }, capture(() => { const h = CF.holderOf(clone(DOCS[docName]), cmpId, field.id); return h === undefined ? null : h; })));
      });
    });
  });
  ['cmp_form0001', 'cmp_form0002'].forEach((cmpId) => out.push(tag('componentForm.visibleExtras', { cmpId }, capture(() => CF.visibleExtras(defOf(cmpId)).map((f) => ({ id: f.id, label: f.label, type: f.type, config: f.config, order: f.order, hidden: f.hidden }))))));
  out.push(tag('componentForm.baseFields', {}, capture(() => CF.BASE_FIELDS.map((b) => ({ id: b.id, group: b.group, label: b.label, type: b.type, config: b.config })))));
  return out;
}

function main() {
  const docs = {};
  Object.keys(DOCS).forEach((k) => { docs[k] = DOCS[k]; });
  Object.keys(LIBS).forEach((k) => { docs['lib:' + k] = { entries: LIBS[k] }; });
  const cases = [].concat(libraryCases(), listCases(), planCases(), copyCases(), formCases());
  const head = '{"generatedBy":' + JSON.stringify('tools/parity/versionComponentCases.js (do not edit; re-run (TZ=Asia/Jerusalem) after any change to versionComponents.js, componentPlan.js, componentPlanCopy.js, componentForm.js or componentLibrary.fromEntries / definitions)') + ',\n"docs":' + JSON.stringify(docs);
  fs.writeFileSync(OUT, head + ',\n"cases":[\n' + cases.map((c) => JSON.stringify(c)).join(',\n') + '\n]}\n');
  console.log('version-components.json: ' + cases.length + ' cases');
}

main();
