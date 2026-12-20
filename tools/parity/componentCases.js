// Component library parity fixture generator (free-form builder round 2): runs componentLibrary.js (normalize, environmentsOf, nextOrder, newComponent, cloneComponent, newBlock, newEnvironment, newEnvironmentsDoc, templateUseCount) and componentBlocks.js (type checks and labels, newBlockContent, newField, newStatus, visible fields / columns / statuses, hasStatus, blockProblems, fieldItem, the type lists) over fixed documents and inputs, with a recorded random source where ids are drawn, and writes input + JS result to server/tests/parity/components.json. Usage: TZ=Asia/Jerusalem node tools/parity/componentCases.js
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(ROOT, 'server', 'tests', 'parity', 'components.json');
const CL = require(path.join(ROOT, 'js/model/componentLibrary.js'));
const B = require(path.join(ROOT, 'js/model/componentBlocks.js'));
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
const fld = (id, label, type, extra) => Object.assign({ id, label, type, wide: type === 'textarea' }, extra || {});
const OPTS = [{ id: 'opt_aaaa0001', label: 'א' }, { id: 'opt_aaaa0002', label: 'ב', hidden: true }];

/** Component files and environments documents in every state. */
function docs() {
  const full = {
    schemaVersion: 1, id: 'cmp_full0001', rev: 4, def: el({ name: 'תוכנית עלייה', description: 'תיאור', hidden: false }),
    blocks: {
      blk_aaaa0001: el({ type: 'fields', title: 'פרטים', order: 10, hidden: false, config: { layout: 2, fields: [fld('fld_aaaa0001', 'מספר build', 'text'), fld('fld_aaaa0002', 'שלב', 'select', { options: OPTS }), fld('fld_aaaa0003', 'ישן', 'date', { hidden: true }), fld('fld_aaaa0004', 'הערות', 'textarea')] } }, T0),
      blk_aaaa0002: el({ type: 'table', title: 'שלבים', order: 20, hidden: false, config: { columns: [col('col_name0001', 'שם', 'text'), col('col_pick0001', 'שלב', 'select', { options: OPTS }), col('col_old00001', 'ישנה', 'date', { hidden: true }), col('col_done0001', 'בוצע', 'bool')], numbered: true, statuses: [{ id: 'sts_aaaa0001', label: 'לא בוצע' }, { id: 'sts_aaaa0002', label: 'בוצע' }, { id: 'sts_aaaa0003', label: 'ישן', hidden: true }] } }, T0),
      blk_aaaa0003: el({ type: 'table', title: 'אותו סדר, מאוחר', order: 10, hidden: true, config: { columns: [], numbered: false, statuses: [] } }, T1),
      blk_aaaa0004: el({ type: 'fields', title: 'בלי סדר ובלי תצורה' }, T0),
      blk_aaaa0005: el({ type: 'heading', title: 'סוג לא מוכר', order: 5 }, T0),
      blk_bad00001: 'junk', blk_bad00002: [1], bad_key: el({ type: 'fields', title: 'x', order: 1, config: {} })
    }
  };
  return {
    full,
    empty: { schemaVersion: 1, id: 'cmp_empt0001', rev: 1, def: el({ name: 'ריק', description: '', hidden: true }), blocks: {} },
    noBlocks: { schemaVersion: 1, id: 'cmp_nobl0001', def: el({ name: 'בלי בלוקים' }) },
    oddDef: { id: 'cmp_oddd0001', def: el({ name: 7, description: 7, hidden: 'yes' }), blocks: { blk_aaaa0001: el({ type: 'table', title: 5, order: 'x', hidden: 1, config: 'x' }) } },
    noDef: { schemaVersion: 1, id: 'cmp_nodef001', blocks: {} },
    defNotObject: { id: 'cmp_defx0001', def: 'x' },
    idNotString: { id: 5, def: el({ name: 'x' }) },
    notObject: [1, 2],
    blocksNotMap: { id: 'cmp_bnm00001', def: el({ name: 'x' }), blocks: [1] },
    envs: {
      schemaVersion: 1, id: 'environments', rev: 2, environments: {
        env_aaaa0001: el({ label: 'בדיקות', order: 20, hidden: false }, T0), env_aaaa0002: el({ label: 'ייצור', order: 30, hidden: false }, T0),
        env_aaaa0003: el({ label: 'פיתוח', order: 10, hidden: false }, T0), env_aaaa0004: el({ label: 'ישנה', order: 40, hidden: true }, T0),
        env_aaaa0005: el({ label: 'אותו סדר', order: 20, hidden: false }, T1), env_aaaa0006: el({ label: 'בלי סדר' }, T0), env_bad00001: 'junk', env_bad00002: [], bad_key: el({ label: 'x', order: 1 })
      }
    },
    envsEmpty: { schemaVersion: 1, id: 'environments', rev: 1, environments: {} },
    envsNotMap: { environments: [1] },
    envsNone: {}
  };
}

const NEW_PROPS = [{ name: '  רכיב  ', description: 'תיאור' }, { name: 'בלי תיאור' }, { name: '', description: '' }, {}, { name: null, description: null }];

const templateEntries = () => [
  { state: 'ok', doc: { id: 'tpl_a', def: el({ name: 'א', hidden: false }), components: { cmp_full0001: el({ order: 10, hidden: false }), cmp_empt0001: el({ order: 20, hidden: true }) } } },
  { state: 'ok', doc: { id: 'tpl_b', def: el({ name: 'ב', hidden: true }), components: { cmp_full0001: el({ order: 10, hidden: false }) } } },
  { state: 'ok', doc: { id: 'tpl_c', def: el({ name: 'ג' }), components: { cmp_full0001: el({ order: 10 }) } } },
  { state: 'corrupt', doc: { id: 'tpl_d', def: el({ name: 'ד' }), components: { cmp_full0001: el({ order: 10, hidden: false }) } } },
  { state: 'ok', doc: { id: 'tpl_e', def: el({ name: 'ה' }), components: [1] } },
  { state: 'ok', doc: { id: 'tpl_f' } }, { state: 'ok' }, null
];

function readCases(documents) {
  const out = [];
  Object.keys(documents).forEach((name) => {
    if (name.startsWith('envs')) out.push(Object.assign({ fn: 'environmentsOf', docName: name }, capture(() => CL.environmentsOf(clone(documents[name])))));
    else out.push(Object.assign({ fn: 'normalize', docName: name }, capture(() => CL.normalize(clone(documents[name])))));
  });
  out.push(Object.assign({ fn: 'environmentsOf', docName: 'full' }, capture(() => CL.environmentsOf(clone(documents.full)))));
  [null, undefined, 'x', 7, [], {}, { a: { order: 5 }, b: { order: 'x' }, c: null, d: { order: 12 } }, [{ order: 3 }, { order: 40 }, 'x', null], { z: { order: -5 } }].forEach((items, i) => out.push(Object.assign({ fn: 'nextOrder', input: items === undefined ? { undefinedInput: true } : items, index: i }, capture(() => CL.nextOrder(clone(items))))));
  return out;
}

function newCases(documents) {
  const out = [];
  let seed = 1;
  NEW_PROPS.forEach((props) => out.push(Object.assign({ fn: 'newComponent', input: props }, seeded(seed++, (rng) => CL.newComponent(clone(props), DANA, T0, rng)))));
  ['full', 'empty', 'noBlocks', 'oddDef', 'noDef', 'blocksNotMap'].forEach((docName) => out.push(Object.assign({ fn: 'cloneComponent', docName }, seeded(seed++, (rng) => CL.cloneComponent(clone(documents[docName]), DANA, T1, rng)))));
  ['full', 'empty', 'noBlocks', 'blocksNotMap'].forEach((docName) => ['fields', 'table', 'heading', ''].forEach((type) => out.push(Object.assign({ fn: 'newBlock', docName, type }, seeded(seed++, (rng) => CL.newBlock(clone(documents[docName]), type, rng))))));
  B.FIELD_TYPES.map((t) => t.id).concat(['nope']).forEach((type) => [' שדה ', ''].forEach((label) => out.push(Object.assign({ fn: 'newField', type, label }, seeded(seed++, (rng) => B.newField(type, label, rng))))));
  [' סטטוס ', '', undefined].forEach((label) => out.push(Object.assign({ fn: 'newStatus', label: label === undefined ? { undefinedInput: true } : label }, seeded(seed++, (rng) => B.newStatus(label, rng)))));
  ['envs', 'envsEmpty', 'envsNotMap', 'envsNone', null].forEach((docName) => [' סביבה ', ''].forEach((label) => out.push(Object.assign({ fn: 'newEnvironment', docName: docName === null ? { nullDoc: true } : docName, label }, seeded(seed++, (rng) => CL.newEnvironment(docName === null ? null : clone(documents[docName]), label, rng))))));
  out.push(Object.assign({ fn: 'newEnvironmentsDoc' }, capture(() => CL.newEnvironmentsDoc())));
  return out;
}

/** Blocks as the builder holds them while editing (the input of blockProblems and the visible-part helpers). */
const BLOCKS = [
  { type: 'fields', config: { layout: 1, fields: [] } },
  { type: 'fields', config: { fields: [fld('fld_a0000001', 'שם', 'text'), fld('fld_a0000002', '  ', 'text'), fld('fld_a0000003', '', 'date', { hidden: true })] } },
  { type: 'fields', config: { fields: [fld('fld_a0000001', 'בחירה', 'select', { options: [] }), fld('fld_a0000002', ' בחירה ב ', 'select', { options: [{ id: 'opt_a0000001', label: 'א', hidden: true }] }), fld('fld_a0000003', 'ג', 'select', { options: [{ id: 'opt_a0000001', label: '  ' }] }), fld('fld_a0000004', 'ד', 'select'), fld('fld_a0000005', 'ה', 'select', { options: OPTS })] } },
  { type: 'fields', config: { fields: [{ id: 'fld_a0000001', type: 'text' }, { id: 'fld_a0000002', label: 7, type: 'text' }, fld('fld_a0000003', '', 'text'), fld('fld_a0000004', '', 'link')] } },
  { type: 'table', config: { columns: [], numbered: false, statuses: [] } },
  { type: 'table', config: { columns: [col('col_a0000001', 'שם', 'text'), col('col_a0000002', '', 'number'), col('col_a0000003', 'שלב', 'select', { options: [] }), col('col_a0000004', 'ב', 'select', { options: OPTS }), col('col_a0000005', '', 'bool', { hidden: true })], statuses: [{ id: 'sts_a0000001', label: 'א' }, { id: 'sts_a0000002', label: ' ' }] } },
  { type: 'table', config: { columns: [col('col_a0000001', 'שם', 'text')], statuses: [{ id: 'sts_a0000001', label: '', hidden: true }] } },
  { type: 'table', config: { statuses: [{ id: 'sts_a0000001', label: 'א', hidden: true }, { id: 'sts_a0000002', label: 'ב' }] } },
  { type: 'table' },
  { type: 'heading', config: {} },
  { config: {} }
];

function blockCases() {
  const out = [];
  BLOCKS.forEach((block, index) => {
    out.push(Object.assign({ fn: 'blockProblems', block, index }, capture(() => B.blockProblems(clone(block)))));
    out.push(Object.assign({ fn: 'visibleFields', block, index }, capture(() => B.visibleFields(clone(block)))));
    out.push(Object.assign({ fn: 'visibleColumns', block, index }, capture(() => B.visibleColumns(clone(block)))));
    out.push(Object.assign({ fn: 'visibleStatuses', block, index }, capture(() => B.visibleStatuses(clone(block)))));
    out.push(Object.assign({ fn: 'hasStatus', block, index }, capture(() => B.hasStatus(clone(block)))));
  });
  ['fields', 'table', 'heading', '', 'Fields'].forEach((type) => {
    out.push(Object.assign({ fn: 'isBlockType', type }, capture(() => B.isBlockType(type))));
    out.push(Object.assign({ fn: 'blockLabel', type }, capture(() => B.blockLabel(type))));
    [10, 35.5].forEach((order) => out.push(Object.assign({ fn: 'newBlockContent', type, order }, capture(() => B.newBlockContent(type, order)))));
  });
  B.FIELD_TYPES.map((t) => t.id).concat(['nope', '', 'list_links']).forEach((type) => {
    out.push(Object.assign({ fn: 'isFieldType', type }, capture(() => B.isFieldType(type))));
    out.push(Object.assign({ fn: 'fieldLabel', type }, capture(() => B.fieldLabel(type))));
  });
  B.COLUMN_KINDS.map((t) => t.id).concat(['nope', '', 'url']).forEach((kind) => out.push(Object.assign({ fn: 'columnLabel', kind }, capture(() => B.columnLabel(kind)))));
  const items = [
    [fld('fld_a0000001', 'שם', 'text'), { text: 'x' }], [fld('fld_a0000002', 'ארוך', 'textarea'), {}], [fld('fld_a0000003', 'מספר', 'number'), { number: 4 }],
    [fld('fld_a0000004', 'תאריך', 'date'), null], [fld('fld_a0000005', 'משתמש', 'person'), { userId: 'usr_a' }], [fld('fld_a0000006', 'בחירה', 'select', { options: OPTS }), { selected: 'opt_aaaa0001' }],
    [fld('fld_a0000007', 'בחירה בלי אפשרויות', 'select'), {}], [fld('fld_a0000008', 'קישור', 'link'), { url: 'https://a.example', label: 'א' }], [fld('fld_a0000009', 'סימון', 'checkbox'), { done: true }],
    [fld('fld_a0000010', 'לא מוכר', 'nope'), {}]
  ];
  items.forEach(([field, data]) => out.push(Object.assign({ fn: 'fieldItem', field, data }, capture(() => B.fieldItem(clone(field), clone(data))))));
  out.push(Object.assign({ fn: 'constants' }, capture(() => ({ BLOCK_TYPES: B.BLOCK_TYPES.map((t) => ({ id: t.id, label: t.label })), FIELD_TYPES: B.FIELD_TYPES, COLUMN_KINDS: B.COLUMN_KINDS, LAYOUTS: B.LAYOUTS }))));
  return out;
}

function otherCases() {
  const out = [];
  ['cmp_full0001', 'cmp_empt0001', 'cmp_none0001', ''].forEach((componentId) => out.push(Object.assign({ fn: 'templateUseCount', componentId }, capture(() => CL.templateUseCount(clone(templateEntries()), componentId)))));
  out.push(Object.assign({ fn: 'templateUseCount', componentId: 'cmp_full0001', noEntries: true }, capture(() => CL.templateUseCount(null, 'cmp_full0001'))));
  return out;
}

function main() {
  const documents = docs();
  const cases = [].concat(readCases(documents), newCases(documents), blockCases(), otherCases());
  const head = '{"generatedBy":' + JSON.stringify('tools/parity/componentCases.js (do not edit; re-run (TZ=Asia/Jerusalem) after any change to componentLibrary.js, componentBlocks.js or elements.js)') + ',\n"docs":' + JSON.stringify(documents);
  fs.writeFileSync(OUT, head + ',\n"cases":[\n' + cases.map((c) => JSON.stringify(c)).join(',\n') + '\n]}\n');
  console.log('components.json: ' + cases.length + ' cases');
}

main();
