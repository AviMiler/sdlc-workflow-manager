// Version component parity fixture generator (free-form builder round 2): runs the library index (componentLibrary.fromEntries / definitions), the version's component list (versionComponents entries / nextOrder / isLocked / tabs / addable / suggestion / idsOf) and a component's data in a version (componentData rows / skippedCount / numbers / newRow / statusOf / statusLabel / valueOf / fieldItem) over fixed documents and writes input + JS result to server/tests/parity/version-components.json. Usage: TZ=Asia/Jerusalem node tools/parity/versionComponentCases.js
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(ROOT, 'server', 'tests', 'parity', 'version-components.json');
const CL = require(path.join(ROOT, 'js/model/componentLibrary.js'));
const VC = require(path.join(ROOT, 'js/model/versionComponents.js'));
const CD = require(path.join(ROOT, 'js/model/componentData.js'));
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

/** Runs fn(rng) with a recorded deterministic random source; the values drawn are kept so the C# run replays them. */
function seeded(seed, fn) {
  let a = seed >>> 0;
  const used = [];
  const rng = () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    const v = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    used.push(v);
    return v;
  };
  return Object.assign(capture(() => fn(rng)), { rand: used });
}

const el = (content, at) => E.newElement(content, DANA, at || T0);
const col = (id, label, kind, extra) => Object.assign({ id, label, kind }, extra || {});
const fld = (id, label, type, extra) => Object.assign({ id, label, type, wide: false }, extra || {});

// ---------- the library ----------

const STATUSES = [{ id: 'sts_todo0001', label: 'לא בוצע' }, { id: 'sts_done0001', label: 'בוצע' }, { id: 'sts_old00001', label: 'ישן', hidden: true }];
const BLOCKS = {
  blk_flds0001: el({ type: 'fields', title: 'פרטים', order: 10, hidden: false, config: { layout: 2, fields: [fld('fld_text0001', 'הערה', 'text'), fld('fld_pick0001', 'סביבה', 'select', { options: [{ id: 'opt_xtra0001', label: 'ייצור' }] }), fld('fld_chk00001', 'סומן', 'checkbox'), fld('fld_old00001', 'ישן', 'date', { hidden: true })] } }, T0),
  blk_tabl0001: el({ type: 'table', title: 'שלבים', order: 20, hidden: false, config: { columns: [col('col_name0001', 'שם', 'text'), col('col_qty00001', 'כמות', 'number'), col('col_old00001', 'ישנה', 'date', { hidden: true })], numbered: true, statuses: STATUSES } }, T0),
  blk_tabl0002: el({ type: 'table', title: 'בלי סטטוסים', order: 30, hidden: false, config: { columns: [col('col_name0001', 'שם', 'text'), col('col_done0001', 'בוצע', 'bool')], numbered: false, statuses: [] } }, T0),
  blk_tabl0003: el({ type: 'table', title: 'מוסתרת', order: 40, hidden: true, config: { columns: [], numbered: false, statuses: STATUSES } }, T0),
  blk_bad00001: 'junk'
};

const compFile = (id, name, hidden, blocks) => ({ schemaVersion: 1, id, rev: 1, def: el({ name, description: '', hidden }), blocks: blocks || {} });

const ENV_DOC = { schemaVersion: 1, id: 'environments', rev: 1, environments: {
  env_dev00001: el({ label: 'פיתוח', order: 10, hidden: false }, T0), env_qa000001: el({ label: 'בדיקות', order: 20, hidden: false }, T0),
  env_prod0001: el({ label: 'ייצור', order: 30, hidden: true }, T0), bad_key: el({ label: 'x', order: 1, hidden: false }) } };

const LIBS = {
  mixed: [
    { file: 'cmp_main0001.json', state: 'ok', doc: compFile('cmp_main0001', 'עלייה', false, BLOCKS) },
    { file: 'cmp_hide0001.json', state: 'ok', doc: compFile('cmp_hide0001', 'מוסתר בספרייה', true, BLOCKS) },
    { file: 'cmp_empt0001.json', state: 'ok', doc: compFile('cmp_empt0001', 'ללא בלוקים', false) },
    { file: 'cmp_info0001.json', state: 'ok', doc: compFile('cmp_info0001', 'מידע כללי', false, { blk_flds0001: BLOCKS.blk_flds0001 }) },
    { file: 'cmp_bad00001.json', state: 'corrupt' },
    { file: 'cmp_new00001.json', state: 'newer', doc: { def: { name: 'חדש' } } },
    { file: 'cmp_new00002.json', state: 'newer' },
    { file: 'cmp_idm00001.json', state: 'ok', doc: compFile('cmp_other001', 'שם אחר', false) },
    { file: 'cmp_nod00001.json', state: 'ok', doc: { schemaVersion: 1, id: 'cmp_nod00001', rev: 1 } },
    { file: 'cmp_old00001.json', state: 'ok', doc: Object.assign(compFile('cmp_old00001', 'מבנה ישן', false), { def: el({ kind: 'plan', name: 'מבנה ישן', description: '', hidden: false }), sections: {} }) },
    { file: 'environments.json', state: 'ok', doc: ENV_DOC },
    { file: 'cmp_short.json', state: 'ok', doc: compFile('cmp_short', 'x', false) },
    { file: 'notes.txt', state: 'ok', doc: {} }
  ],
  noEnv: [{ file: 'cmp_main0001.json', state: 'ok', doc: compFile('cmp_main0001', 'עלייה', false, BLOCKS) }, { file: 'environments.json', state: 'corrupt' }],
  empty: []
};

// ---------- version documents ----------

const rec = (blockId, cells, status, order, hidden, at) => el({ blockId, cells, status, order, hidden }, at || T0);

function versionDocs() {
  const records = {
    rec_aaaa0001: rec('blk_tabl0001', { col_name0001: 'שרת א', col_qty00001: 2 }, { env_dev00001: 'sts_done0001' }, 10, false),
    rec_aaaa0002: rec('blk_tabl0001', { col_name0001: 'שרת ב' }, { env_dev00001: 'sts_todo0001', env_qa000001: 'sts_done0001' }, 20, false),
    rec_aaaa0003: rec('blk_tabl0001', { col_name0001: 'מוסתרת' }, {}, 30, true),
    rec_aaaa0004: rec('blk_tabl0001', { col_name0001: 'אותו סדר, מאוחר' }, { env_dev00001: 'sts_old00001' }, 20, false, T1),
    rec_aaaa0005: rec('blk_tabl0002', { col_name0001: 'בלי סטטוס', col_done0001: true }, { env_dev00001: 'sts_done0001' }, 10, false),
    rec_aaaa0006: rec('blk_tabl0001', { col_unknown1: 'x' }, { env_dev00001: 'sts_gone0001', env_prod0001: 'sts_done0001' }, 5, false),
    rec_aaaa0007: rec('blk_tabl0003', { col_name0001: 'בטבלה מוסתרת' }, {}, 10, false),
    rec_aaaa0008: rec('blk_zzzz0009', { col_name0001: 'בטבלה שאינה בהגדרה' }, {}, 10, false),
    rec_aaaa0009: rec('blk_tabl0001', { col_name0001: 'אחרונה' }, 'junk', 'x', 'yes'),
    rec_bad00001: 'junk',
    rec_bad00002: el({ cells: {}, order: 1 }),
    rec_bad00003: el({ blockId: 'nope', cells: {}, order: 1 }),
    bad_key: rec('blk_tabl0001', {}, {}, 1, false)
  };
  const comps = {
    cmp_info0001: el({ order: 10, hidden: false }, T0),
    cmp_main0001: el({ order: 20, hidden: false }, T0),
    cmp_hide0001: el({ order: 30, hidden: false }, T0),
    cmp_gone0001: el({ order: 40, hidden: false }, T0),
    cmp_bad00001: el({ order: 50, hidden: false }, T0),
    cmp_new00001: el({ order: 60, hidden: false }, T0),
    cmp_empt0001: el({ order: 70, hidden: true }, T0),
    cmp_old00001: el({ order: 20, hidden: false }, T1),
    cmp_junk0001: 'junk',
    cmp_noord001: el({ hidden: false }, T0),
    bad_key: el({ order: 1, hidden: false })
  };
  const data = {
    cmp_main0001: {
      records,
      fields: { fld_text0001: el({ data: { text: 'הערה' } }, T0), fld_pick0001: el({ data: { selected: 'opt_xtra0001' } }, T0), fld_chk00001: el({ data: 'x' }), fld_old00001: 'junk' }
    }
  };
  return {
    v1: { meta: { status: el({ value: 'active' }) }, components: comps, componentData: data },
    v1released: { meta: { status: el({ value: 'released' }) }, components: { cmp_main0001: el({ order: 10, hidden: false }) }, componentData: data },
    v1cancelled: { meta: { status: el({ value: 'cancelled' }) }, components: {}, componentData: {} },
    empty: {},
    emptyMaps: { components: {}, componentData: {} },
    notObjects: { components: [1], componentData: 'x' },
    noRecords: { components: { cmp_main0001: el({ order: 10, hidden: false }) }, componentData: { cmp_main0001: { records: {}, fields: {} } } },
    tpl: { def: el({ name: 'תבנית' }), components: { cmp_main0001: el({ order: 20, hidden: false }), cmp_info0001: el({ order: 10, hidden: false }), cmp_hide0001: el({ order: 30, hidden: false }), cmp_empt0001: el({ order: 40, hidden: true }) } }
  };
}

const DOCS = versionDocs();
const libOf = (name) => CL.fromEntries(clone(LIBS[name]));

// ---------- cases ----------

const tag = (fn, props, result) => Object.assign({ fn }, props, result);
const sum = (r) => ({ id: r.id, blockId: r.blockId, cells: r.cells, status: r.status, order: r.order, hidden: r.hidden });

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
  const templateSets = [[], ['cmp_main0001', 'cmp_info0001'], ['cmp_hide0001', 'cmp_gone0001', 'cmp_info0001', 'cmp_main0001'], ['cmp_old00001', 'cmp_empt0001'], ['cmp_new00001', 'cmp_main0001']];
  Object.keys(DOCS).forEach((docName) => {
    [false, true].forEach((includeHidden) => out.push(tag('versionComponents.entries', { docName, includeHidden }, capture(() => VC.entries(clone(DOCS[docName]), { includeHidden }).map((x) => ({ id: x.id, order: x.order, hidden: x.hidden }))))));
    out.push(tag('versionComponents.nextOrder', { docName }, capture(() => VC.nextOrder(clone(DOCS[docName])))));
    out.push(tag('versionComponents.idsOf', { docName }, capture(() => VC.idsOf(clone(DOCS[docName])))));
    out.push(tag('versionComponents.isLocked', { docName }, capture(() => VC.isLocked(clone(DOCS[docName])))));
    Object.keys(LIBS).forEach((libName) => {
      out.push(tag('versionComponents.tabs', { docName, libName }, capture(() => VC.tabs(clone(DOCS[docName]), libOf(libName)).map((t) => (t.state === 'ok' ? { id: t.id, state: t.state, def: t.def } : { id: t.id, state: t.state, why: t.why, name: t.name })))));
      templateSets.forEach((templateIds) => {
        out.push(tag('versionComponents.addable', { docName, libName, templateIds }, capture(() => VC.addable(clone(DOCS[docName]), libOf(libName), templateIds))));
        out.push(tag('versionComponents.suggestion', { docName, libName, templateIds, dismissed: [] }, capture(() => VC.suggestion(clone(DOCS[docName]), libOf(libName), templateIds, []))));
        out.push(tag('versionComponents.suggestion', { docName, libName, templateIds, dismissed: ['cmp_main0001', 'cmp_info0001'] }, capture(() => VC.suggestion(clone(DOCS[docName]), libOf(libName), templateIds, ['cmp_main0001', 'cmp_info0001']))));
      });
    });
  });
  return out;
}

function dataCases() {
  const out = [];
  const cmpId = 'cmp_main0001';
  const def = () => libOf('mixed').components[cmpId].def;
  const blockOf = (id) => def().blocks.find((b) => b.id === id);
  const tables = ['blk_tabl0001', 'blk_tabl0002', 'blk_tabl0003', 'blk_zzzz0009'];
  ['v1', 'noRecords', 'empty', 'notObjects', 'emptyMaps'].forEach((docName) => {
    out.push(tag('componentData.skippedCount', { docName, cmpId }, capture(() => CD.skippedCount(clone(DOCS[docName]), cmpId))));
    [false, true].forEach((includeHidden) => tables.forEach((blockId) => {
      out.push(tag('componentData.rows', { docName, cmpId, blockId, includeHidden }, capture(() => CD.rows(clone(DOCS[docName]), cmpId, blockId, { includeHidden }).map(sum))));
      out.push(tag('componentData.numbers', { docName, cmpId, blockId, includeHidden }, capture(() => CD.numbers(CD.rows(clone(DOCS[docName]), cmpId, blockId, { includeHidden })))));
    }));
    ['fld_text0001', 'fld_pick0001', 'fld_chk00001', 'fld_old00001', 'fld_none0001'].forEach((fieldId) => out.push(tag('componentData.valueOf', { docName, cmpId, fieldId }, capture(() => CD.valueOf(clone(DOCS[docName]), cmpId, fieldId)))));
    def().blocks.filter((b) => b.type === 'fields').forEach((b) => b.config.fields.forEach((field) => out.push(tag('componentData.fieldItem', { docName, cmpId, field }, capture(() => CD.fieldItem(clone(DOCS[docName]), cmpId, clone(field)))))));
  });
  const all = (blockId) => CD.rows(clone(DOCS.v1), cmpId, blockId, { includeHidden: true });
  ['blk_tabl0001', 'blk_tabl0002'].forEach((blockId) => all(blockId).forEach((r) => ['env_dev00001', 'env_qa000001', 'env_prod0001', 'env_nope0001'].forEach((envId) => {
    ['blk_tabl0001', 'blk_tabl0002', 'blk_tabl0003'].forEach((statusBlock) => out.push(tag('componentData.statusOf', { docName: 'v1', cmpId, blockId, recId: r.id, envId, statusBlock }, capture(() => CD.statusOf(blockOf(statusBlock), all(blockId).find((x) => x.id === r.id), envId)))));
  })));
  ['sts_todo0001', 'sts_done0001', 'sts_old00001', 'sts_nope0001', null].forEach((statusId) => ['blk_tabl0001', 'blk_tabl0002'].forEach((statusBlock) => out.push(tag('componentData.statusLabel', { statusBlock, statusId }, capture(() => CD.statusLabel(blockOf(statusBlock), statusId))))));
  let seed = 7;
  ['v1', 'empty', 'noRecords'].forEach((docName) => tables.forEach((blockId) => out.push(tag('componentData.newRow', { docName, cmpId, blockId }, seeded(seed++, (rng) => CD.newRow(clone(DOCS[docName]), cmpId, blockId, rng))))));
  return out;
}

function main() {
  const docs = {};
  Object.keys(DOCS).forEach((k) => { docs[k] = DOCS[k]; });
  Object.keys(LIBS).forEach((k) => { docs['lib:' + k] = { entries: LIBS[k] }; });
  const cases = [].concat(libraryCases(), listCases(), dataCases());
  const head = '{"generatedBy":' + JSON.stringify('tools/parity/versionComponentCases.js (do not edit; re-run (TZ=Asia/Jerusalem) after any change to versionComponents.js, componentData.js, componentBlocks.js or componentLibrary.fromEntries / definitions)') + ',\n"docs":' + JSON.stringify(docs);
  fs.writeFileSync(OUT, head + ',\n"cases":[\n' + cases.map((c) => JSON.stringify(c)).join(',\n') + '\n]}\n');
  console.log('version-components.json: ' + cases.length + ' cases');
}

main();
