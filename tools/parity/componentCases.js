// Component library parity fixture generator (docs/MCP_STAGE6A_PLAN.md §4): runs componentLibrary.js (normalize, environmentsOf, nextOrder, newComponent, cloneComponent, newSection, newField, newStatus, newEnvironment, newEnvironmentsDoc, templateUseCount) and componentForm.js (fieldProblems, defaultConfig, typeLabel, isBaseId) over fixed documents and inputs, with a recorded random source where ids are drawn, and writes input + JS result to server/tests/parity/components.json. Usage: TZ=Asia/Jerusalem node tools/parity/componentCases.js
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(ROOT, 'server', 'tests', 'parity', 'components.json');
const CL = require(path.join(ROOT, 'js/model/componentLibrary.js'));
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
const COLS = [col('col_name0001', 'שם', 'text'), col('col_pick0001', 'שלב', 'select', { options: [{ id: 'opt_aaaa0001', label: 'א' }, { id: 'opt_aaaa0002', label: 'ב', hidden: true }] }), col('col_old00001', 'ישנה', 'date', { hidden: true })];
const sts = (id, label, done, hidden) => ({ id, label, done, hidden });

/** Component files and library documents in every state. */
function docs() {
  const plan = {
    schemaVersion: 1, id: 'cmp_plan0001', rev: 1, def: el({ kind: 'plan', name: 'תוכנית עלייה', description: 'תיאור', hidden: false }),
    sections: {
      sec_aaaa0001: el({ label: 'הכנות', order: 10, hidden: false, columns: COLS }, T0),
      sec_aaaa0002: el({ label: 'מוסתר', order: 20, hidden: true, columns: [] }, T0),
      sec_aaaa0003: el({ label: 'אותו סדר, מאוחר', order: 10, hidden: false, columns: [col('col_x0000001', 'x', 'text'), 'junk', 7] }, T1),
      sec_aaaa0004: el({ label: 'בלי סדר', hidden: false }, T0),
      sec_bad00001: 'junk', sec_bad00002: [1], bad_key: el({ label: 'x', order: 1 })
    },
    statuses: el({ list: [sts('sts_aaaa0001', 'לא בוצע', false, false), sts('sts_aaaa0002', 'בוצע', true, false), sts('sts_aaaa0003', 'ישן', true, true), { id: 'bad', label: 'x' }, 'junk', { id: 'sts_aaaa0004', label: 7, done: 'yes', hidden: 1 }] })
  };
  const form = {
    schemaVersion: 1, id: 'cmp_form0001', rev: 3, def: el({ kind: 'form', name: 'מידע כללי', description: '', hidden: true }),
    sections: {},
    fields: {
      fld_aaaa0001: el({ label: 'מספר build', type: 'text', config: {}, order: 10, hidden: false }, T0),
      fld_aaaa0002: el({ label: 'שלב', type: 'select', config: { options: [{ id: 'opt_aaaa0001', label: 'א' }, { id: 'opt_aaaa0002', label: 'ב', hidden: true }] }, order: 20, hidden: false }, T0),
      fld_aaaa0003: el({ label: 'מוסתר', type: 'date', config: {}, order: 10, hidden: true }, T1),
      fld_aaaa0004: el({ label: 'בלי תצורה', type: 'link', order: 5 }, T0),
      fld_bad00001: null, fld_bad00002: 'x', bad_key: el({ label: 'x' })
    }
  };
  return {
    plan, form,
    planNoStatuses: { schemaVersion: 1, id: 'cmp_nost0001', def: el({ kind: 'plan', name: 'ללא סטטוסים' }), sections: {} },
    kindOnly: { id: 'cmp_kind0001', def: el({ kind: 'form' }) },
    unknownKind: { id: 'cmp_unkn0001', def: el({ kind: 'tfs', name: 'TFS', description: 7 }), sections: {} },
    noDef: { schemaVersion: 1, id: 'cmp_nodef001', sections: {} },
    defNotObject: { id: 'cmp_defx0001', def: 'x' },
    idNotString: { id: 5, def: el({ kind: 'plan', name: 'x' }) },
    notObject: [1, 2],
    statusesNotList: { id: 'cmp_stnl0001', def: el({ kind: 'plan', name: 'x' }), statuses: el({ list: 'x' }) },
    sectionsNotMap: { id: 'cmp_snm00001', def: el({ kind: 'plan', name: 'x' }), sections: [1], fields: 'x' },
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

const NEW_PROPS = [
  { kind: 'plan', name: '  תוכנית  ', description: 'תיאור' }, { kind: 'plan', name: 'בלי תיאור' }, { kind: 'form', name: 'טופס', description: '' }, { kind: 'form', name: '' },
  { kind: 'plan' }, { kind: 'tfs', name: 'x' }, { kind: 'Plan', name: 'x' }, { name: 'בלי סוג' }, { kind: 'plan', name: null, description: null }
];

const templateEntries = () => [
  { state: 'ok', doc: { id: 'tpl_a', def: el({ name: 'א', hidden: false }), components: { cmp_plan0001: el({ order: 10, hidden: false }), cmp_form0001: el({ order: 20, hidden: true }) } } },
  { state: 'ok', doc: { id: 'tpl_b', def: el({ name: 'ב', hidden: true }), components: { cmp_plan0001: el({ order: 10, hidden: false }) } } },
  { state: 'ok', doc: { id: 'tpl_c', def: el({ name: 'ג' }), components: { cmp_plan0001: el({ order: 10 }) } } },
  { state: 'corrupt', doc: { id: 'tpl_d', def: el({ name: 'ד' }), components: { cmp_plan0001: el({ order: 10, hidden: false }) } } },
  { state: 'ok', doc: { id: 'tpl_e', def: el({ name: 'ה' }), components: [1] } },
  { state: 'ok', doc: { id: 'tpl_f' } }, { state: 'ok' }, null
];

function readCases(documents) {
  const out = [];
  Object.keys(documents).forEach((name) => {
    if (name.startsWith('envs')) out.push(Object.assign({ fn: 'environmentsOf', docName: name }, capture(() => CL.environmentsOf(clone(documents[name])))));
    else out.push(Object.assign({ fn: 'normalize', docName: name }, capture(() => CL.normalize(clone(documents[name])))));
  });
  out.push(Object.assign({ fn: 'environmentsOf', docName: 'plan' }, capture(() => CL.environmentsOf(clone(documents.plan)))));
  [null, undefined, 'x', 7, [], {}, { a: { order: 5 }, b: { order: 'x' }, c: null, d: { order: 12 } }, [{ order: 3 }, { order: 40 }, 'x', null], { z: { order: -5 } }].forEach((items, i) => out.push(Object.assign({ fn: 'nextOrder', input: items === undefined ? { undefinedInput: true } : items, index: i }, capture(() => CL.nextOrder(clone(items))))));
  return out;
}

function newCases(documents) {
  const out = [];
  let seed = 1;
  NEW_PROPS.forEach((props) => out.push(Object.assign({ fn: 'newComponent', input: props }, seeded(seed++, (rng) => CL.newComponent(clone(props), DANA, T0, rng)))));
  ['plan', 'form', 'planNoStatuses', 'unknownKind', 'kindOnly', 'noDef', 'statusesNotList'].forEach((docName) => out.push(Object.assign({ fn: 'cloneComponent', docName }, seeded(seed++, (rng) => CL.cloneComponent(clone(documents[docName]), DANA, T1, rng)))));
  ['plan', 'form', 'sectionsNotMap'].forEach((docName) => ['  חלק  ', '', undefined, 'חלק'].forEach((label) => out.push(Object.assign({ fn: 'newSection', docName, label: label === undefined ? { undefinedInput: true } : label }, seeded(seed++, (rng) => CL.newSection(clone(documents[docName]), label, rng))))));
  [['form', ' שדה ', 'text', {}], ['form', 'בחירה', 'select', { options: [] }], ['form', 'ברירת מחדל', 'date', undefined], ['plan', 'x', 'link', {}], ['kindOnly', '', 'person', {}]].forEach(([docName, label, type, config]) => {
    out.push(Object.assign({ fn: 'newField', docName, label, type, config: config === undefined ? { undefinedInput: true } : config }, seeded(seed++, (rng) => CL.newField(clone(documents[docName]), label, type, clone(config), rng))));
  });
  [[' סטטוס ', true], ['', false], ['x', 'yes'], [undefined, undefined]].forEach(([label, done]) => out.push(Object.assign({ fn: 'newStatus', label: label === undefined ? { undefinedInput: true } : label, done: done === undefined ? { undefinedInput: true } : done }, seeded(seed++, (rng) => CL.newStatus(label, done, rng)))));
  ['envs', 'envsEmpty', 'envsNotMap', 'envsNone', null].forEach((docName) => [' סביבה ', ''].forEach((label) => out.push(Object.assign({ fn: 'newEnvironment', docName: docName === null ? { nullDoc: true } : docName, label }, seeded(seed++, (rng) => CL.newEnvironment(docName === null ? null : clone(documents[docName]), label, rng))))));
  out.push(Object.assign({ fn: 'newEnvironmentsDoc' }, capture(() => CL.newEnvironmentsDoc())));
  return out;
}

function otherCases() {
  const out = [];
  ['cmp_plan0001', 'cmp_form0001', 'cmp_none0001', ''].forEach((componentId) => out.push(Object.assign({ fn: 'templateUseCount', componentId }, capture(() => CL.templateUseCount(clone(templateEntries()), componentId)))));
  out.push(Object.assign({ fn: 'templateUseCount', componentId: 'cmp_plan0001', noEntries: true }, capture(() => CL.templateUseCount(null, 'cmp_plan0001'))));
  const fields = [
    { label: 'שם', type: 'text', config: {} }, { label: '  ', type: 'text', config: {} }, { type: 'text' }, { label: 'x', type: 'approval', config: {} }, { label: 'x', type: 'nope' }, { label: 'x' },
    { label: 'x', type: 'select', config: {} }, { label: 'x', type: 'select' }, { label: 'x', type: 'select', config: { options: [] } },
    { label: 'x', type: 'select', config: { options: [{ id: 'opt_a0000001', label: 'א' }] } }, { label: 'x', type: 'select', config: { options: [{ id: 'opt_a0000001', label: 'א', hidden: true }] } },
    { label: 'x', type: 'select', config: { options: [{ id: 'opt_a0000001', label: '  ' }] } }, { label: 7, type: 'list_links', config: {} }, { label: 'x', type: 'list_risks', config: {} },
    { label: 'x', type: 'textarea' }, { label: 'x', type: 'date' }, { label: 'x', type: 'person' }, { label: 'x', type: 'link' }, { label: 'x', type: 'gonogo' }
  ];
  fields.forEach((content) => out.push(Object.assign({ fn: 'fieldProblems', content }, capture(() => CF.fieldProblems(clone(content))))));
  CF.EXTRA_TYPES.concat(['approval', 'nope', 'list_table']).forEach((type) => {
    out.push(Object.assign({ fn: 'defaultConfig', type }, capture(() => CF.defaultConfig(type))));
    out.push(Object.assign({ fn: 'typeLabel', type }, capture(() => CF.typeLabel(type))));
  });
  ['fld_basepurp', 'fld_baselnks', 'fld_baserisk', 'fld_aaaa0001', ''].forEach((id) => out.push(Object.assign({ fn: 'isBaseId', id }, capture(() => CF.isBaseId(id)))));
  out.push(Object.assign({ fn: 'constants' }, capture(() => ({ EXTRA_TYPES: CF.EXTRA_TYPES, BASE: CF.BASE, GROUPS: CF.GROUPS, DEFAULT_STATUSES: CL.DEFAULT_STATUSES }))));
  return out;
}

function main() {
  const documents = docs();
  const cases = [].concat(readCases(documents), newCases(documents), otherCases());
  const head = '{"generatedBy":' + JSON.stringify('tools/parity/componentCases.js (do not edit; re-run (TZ=Asia/Jerusalem) after any change to componentLibrary.js, componentForm.js, componentKinds.js or elements.js)') + ',\n"docs":' + JSON.stringify(documents);
  fs.writeFileSync(OUT, head + ',\n"cases":[\n' + cases.map((c) => JSON.stringify(c)).join(',\n') + '\n]}\n');
  console.log('components.json: ' + cases.length + ' cases');
}

main();
