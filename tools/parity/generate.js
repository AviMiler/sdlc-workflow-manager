// Parity fixture generator (docs/SERVER_PLAN.md §6): runs the JS rules (js/core elements/ids/paths/schema/merge/storage, js/model/config ensureConfig) over a fixed scenario set and writes input + expected output to server/tests/parity/*.json for the C# tests. Usage: node tools/parity/generate.js
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(ROOT, 'server', 'tests', 'parity');
const E = require(path.join(ROOT, 'js/core/elements.js'));
const IDS = require(path.join(ROOT, 'js/core/ids.js'));
const P = require(path.join(ROOT, 'js/core/paths.js'));
const S = require(path.join(ROOT, 'js/core/schema.js'));
const M = require(path.join(ROOT, 'js/core/merge.js'));
const { createStorage } = require(path.join(ROOT, 'js/core/storage.js'));
const CONFIG = require(path.join(ROOT, 'js/model/config.js'));
const SET = require(path.join(ROOT, 'js/model/settings.js'));
const D = require(path.join(ROOT, 'js/model/defaults.js'));
const { createFakeFs } = require(path.join(ROOT, 'tests/helpers/fakeFs.js'));
const { DANA, YOSI, T0, T1, T2, item, stage, makeVersionDoc } = require(path.join(ROOT, 'tests/helpers/fixtures.js'));
const AUTH = require(path.join(ROOT, 'js/model/authorize.js'));
const PF = require(path.join(ROOT, 'tests/helpers/permFixtures.js'));
const { permissionCases } = require('./permissionCases.js');
const crypto = require('node:crypto');

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

/** @param {Function} fn @returns {{value?:*}|{throws:{name:string,message:string}}} the result, or what was thrown */
function capture(fn) {
  try {
    return { value: fn() };
  } catch (e) {
    return { throws: { name: e.name, message: e.message } };
  }
}

/** @param {string} name @param {Object[]} cases @param {Object} [docs] named input documents the cases refer to by `docName` */
function write(name, cases, docs) {
  fs.mkdirSync(OUT, { recursive: true });
  // one case per line: compact, yet a changed rule shows up as a changed line in a diff
  const head = '{"generatedBy":' + JSON.stringify('tools/parity/generate.js (do not edit; re-run after any change to the JS rules)') + (docs ? ',\n"docs":' + JSON.stringify(docs) : '');
  const text = head + ',\n"cases":[\n' + cases.map((c) => JSON.stringify(c)).join(',\n') + '\n]}\n';
  fs.writeFileSync(path.join(OUT, name + '.json'), text);
  console.log('wrote ' + path.relative(ROOT, path.join(OUT, name + '.json')) + ' (' + cases.length + ' cases)');
}

// ---------- shared documents ----------

/** A version document with every map/side structure filled in (linked screens, side lists, team, managers, component data). */
function richVersion() {
  const d = makeVersionDoc();
  d.linkedScreens = { scr_aaaa0001: E.newElement({ title: 'מסך', url: 'https://x.test/a' }, DANA, T0) };
  d.sideLists = { lst_aaaa0001: Object.assign(E.newElement({ title: 'רשימה', owner: DANA.id }, DANA, T0), { entries: { row_aaaa0001: E.newElement({ text: 'שורה' }, DANA, T0) } }) };
  d.team = { 'dev:usr_dana0001': E.newElement({ hidden: false }, DANA, T0) };
  d.managers = { usr_dana0001: E.newElement({ hidden: false }, DANA, T0) };
  d.components = { cmp_aaaa0001: E.newElement({ hidden: false }, DANA, T0) };
  d.componentData = {
    cmp_aaaa0001: {
      records: { rec_aaaa0001: E.newElement({ data: { a: 1 } }, DANA, T0) },
      fields: {
        fld_aaaa0001: E.newElement({ data: 'x' }, DANA, T0),
        fld_list0001: { entries: { row_bbbb0001: E.newElement({ data: { c: 'v' } }, DANA, T0) } }
      }
    }
  };
  d.stages[0].items[1].value.entries = { row_cccc0001: E.newElement({ cells: { a: 'b' } }, DANA, T0) };
  return d;
}

/** A template document (no meta: deletions are allowed). */
function templateDoc() {
  return {
    schemaVersion: 3,
    id: 'tpl_test0001',
    rev: 7,
    def: E.newElement({ name: 'תבנית', description: '' }, DANA, T0),
    rules: E.newElement({ releaseGate: 'warn', requireNoteOnOverride: true }, DANA, T0),
    stages: [
      stage('stg_aaaaaaaa', 'פיתוח', [item('itm_task0001', 'task', 'Code Review'), item('itm_text0001', 'text', 'Branch')]),
      stage('stg_bbbbbbbb', 'שחרור', [item('itm_gng00001', 'gonogo', 'Go/No-Go')]),
      stage('stg_cccccccc', 'ריק', [])
    ]
  };
}

function settingsDoc() {
  return Object.assign(SET.defaultSettings(D.SYSTEM_ACTOR, T0), { owners: {} });
}

function usersDoc() {
  return { schemaVersion: 1, users: { usr_dana0001: E.newElement({ name: DANA.name, nationalId: '000000018', roles: ['dev'], hidden: false }, DANA, T0) } };
}

function componentFileDoc() {
  return { schemaVersion: 1, id: 'cmp_aaaa0001', rev: 2, def: E.newElement({ name: 'רכיב' }, DANA, T0), blocks: {} };
}

// ---------- json ----------

function jsonCases() {
  const cases = [];
  const docs = {
    hebrewAndEscapes: { name: 'גבייה 4.2', quote: 'a"b\\c/d', ctrl: '\u0001\u0008\u0009\n\u000b\u000c\r\u001f', html: '<a href="x">&\'</a>', seps: 'a b c', rlm: '‏שלום‎', bom: '﻿x', emoji: 'ok 😀 👍🏽', nbsp: 'a b' },
    loneSurrogates: { high: 'x\ud800y', low: 'x\udc00y', pairReversed: '\udc00\ud800', endHigh: 'z\udbff' },
    numbers: { list: [0, -0, 1, -1, 1.5, 0.1 + 0.2, 1e21, 1e20, 123456789012345680000, 1e-6, 1e-7, 1.5e-7, 5e-324, 1.7976931348623157e308, 2 ** 53, 2 ** 53 + 2, 1 / 3, 100, 1e300, -1e-300, 0.000001234, 123.456, 1234567890.0987654] },
    keyOrder: { b: 1, 2: 'two', a: 2, 1: 'one', 10: 'ten', '01': 'zero-one', 4294967295: 'not-index', 4294967294: 'max-index', '-1': 'neg', ' 3': 'space' },
    nested: { empty: {}, emptyArr: [], arr: [[], {}, [1, [2, [3]]], { a: { b: { c: null } } }], t: true, f: false, n: null },
    protoKey: JSON.parse('{"__proto__": {"x": 1}, "constructor": "c"}'),
    realVersion: richVersion(),
    realTemplate: templateDoc(),
    realSettings: settingsDoc(),
    realUsers: usersDoc()
  };
  for (const [name, value] of Object.entries(docs)) {
    cases.push({ kind: 'stringify', name, value, pretty: JSON.stringify(value, null, 2), compact: JSON.stringify(value) });
  }
  const texts = {
    numbersText: '[0, -0, -0.0, 1.0, 1E2, 1e+2, 1e-2, 0.5e1, 9007199254740993, 1e999, -1e999, 123456789012345678901234567890, 0.1, 1.00000000000000011102230246251565404236316680908203125]',
    duplicates: '{"a":1,"b":2,"a":3}',
    whitespace: ' \t\r\n{ "a" :\n[ 1 ,2 ] }\n',
    escapes: '"\\u05e9\\u05dc\\u05d5\\u05dd \\ud83d\\ude00 \\/ \\b\\f\\n\\r\\t \\u0000"',
    loneEscapes: '["\\ud800", "\\udfff", "\\ud800\\udc00"]',
    deepEmpty: '{"a":{"b":{"c":{"d":[[[]]]}}}}',
    topString: '"x"',
    topNumber: '42',
    hebrewRaw: '{"שם":"ערך","מספר":1}'
  };
  for (const [name, text] of Object.entries(texts)) {
    const v = JSON.parse(text);
    cases.push({ kind: 'parse', name, text, pretty: JSON.stringify(v, null, 2) });
  }
  const invalid = ['', ' ', '{', '{"a":}', '{"a":1,}', '[1,]', '01', '1.', '.5', '+1', '-', 'tru', 'nul', "{'a':1}", '{"a":1}x', '"a\tb"', '"\\x"', '"\\u12"', 'NaN', 'Infinity', '[1 2]', '{"a" 1}', '﻿{}'];
  for (const text of invalid) {
    let ok = true;
    try { JSON.parse(text); } catch (e) { ok = false; }
    cases.push({ kind: 'invalid', name: JSON.stringify(text), text, rejected: !ok });
  }
  return cases;
}

// ---------- elements ----------

function elementCases() {
  const cases = [];
  const add = (fn, args, run) => cases.push(Object.assign({ fn, args }, capture(run)));
  const el = E.newElement({ value: 'a' }, DANA, T0);
  const longHistory = Object.assign(E.newElement({ value: 0 }, DANA, T0), { rev: 11, history: Array.from({ length: 10 }, (_, i) => ({ rev: 10 - i, value: { value: 10 - i }, by: DANA, at: T0, note: '' })) });
  const withEntries = Object.assign(E.newElement({ data: {}, na: null }, DANA, T0), { entries: { row_aaaa0001: E.newElement({ x: 1 }, DANA, T0) } });
  const contents = [{ value: 'x' }, { list: [1, 2] }, { rev: 99, a: 1 }, 'abc', [1, 2], null, undefined, 5, { data: { a: 1 }, na: null }];
  for (const c of contents) add('newElement', { content: c, actor: DANA, now: T1, note: 'n' }, () => E.newElement(c, DANA, T1, 'n'));
  add('newElement', { content: { a: 1 }, actor: { id: 'usr_x' }, now: T1 }, () => E.newElement({ a: 1 }, { id: 'usr_x' }, T1));
  add('newElement', { content: { a: 1 }, actor: DANA, now: T1, note: '' }, () => E.newElement({ a: 1 }, DANA, T1, ''));
  const targets = { el, longHistory, withEntries, noMeta: { value: 'bare' }, strRev: Object.assign(E.newElement({ v: 1 }, DANA, T0), { rev: '3' }), noHistory: { rev: 1, by: DANA, at: T0, note: 'old', value: 'v' }, objHistory: { rev: 1, history: { odd: true }, v: 1 } };
  for (const [name, target] of Object.entries(targets)) {
    add('applyChange', { el: target, content: { value: 'b' }, actor: YOSI, now: T2, note: 'why', name }, () => E.applyChange(target, { value: 'b' }, YOSI, T2, 'why'));
    add('contentOf', { el: target, name }, () => E.contentOf(target));
  }
  add('applyChange', { el, content: { value: 'b' }, actor: YOSI, now: T2 }, () => E.applyChange(el, { value: 'b' }, YOSI, T2));
  const pairs = [[{ a: 1, b: [1, { c: 2, d: 3 }] }, { b: [1, { d: 3, c: 2 }], a: 1 }], [{ a: 1 }, { a: 1, b: undefined }], [[1, 2], [2, 1]], [null, undefined], [undefined, undefined], [0, -0], [{ 1: 'a', b: 2 }, { b: 2, 1: 'a' }], ['1', 1], [{}, []], [{ a: null }, {}]];
  for (const [a, b] of pairs) add('contentEquals', { a, b }, () => E.contentEquals(a, b));
  const values = [{ data: {}, na: null }, { data: { a: 1 }, na: null }, { data: {}, na: { reason: 'x' } }, { data: {}, noContent: { by: 'x' } }, {}, null, undefined, { data: 'str' }, { data: 0 }, { data: [] }, { data: [1] }];
  for (const c of values) add('isEmptyValueContent', { content: c }, () => E.isEmptyValueContent(c));
  return cases;
}

// ---------- ids ----------

function idCases() {
  const cases = [];
  const seq = (values) => { let i = 0; return () => values[i++ % values.length]; };
  const sequences = [[0], [0.999999], [0.5, 0.25, 0.75, 0.1], [0.0277, 0.0278, 0.972, 0.9999999999], [1], [-0.01], [0.3333333333333333]];
  for (const prefix of ['stg', 'usr', 'cmp', 'fld']) {
    for (const rng of sequences) cases.push(Object.assign({ fn: 'newId', prefix, rng }, capture(() => IDS.newId(prefix, seq(rng)))));
  }
  cases.push(Object.assign({ fn: 'newId', prefix: 'bad', rng: [0] }, capture(() => IDS.newId('bad', seq([0])))));
  for (const rng of sequences) cases.push(Object.assign({ fn: 'rand4', rng }, capture(() => IDS.rand4(seq(rng)))));
  const values = ['usr_abcdefgh', 'usr_abcdefg', 'USR_abcdefgh', 'usr_ABCDEFGH', 'xyz_12345678', 'usr_abcdefgh\n', 'stg_aaaaaaaa', 5, null, 'usr-abcdefgh'];
  for (const v of values) {
    cases.push(Object.assign({ fn: 'isId', input: v }, capture(() => IDS.isId(v))));
    cases.push(Object.assign({ fn: 'isId', input: v, prefix: 'usr' }, capture(() => IDS.isId(v, 'usr'))));
  }
  return cases;
}

// ---------- paths ----------

const ALL_PATHS = [
  'meta.status', 'meta.Name_1', 'meta.', 'meta.a.b', 'meta.__proto__', 'meta.constructor', 'rules', 'riskRule', 'def', 'products', 'tags', 'roles', 'positions', 'versionManagerGrants', 'statuses',
  'archiveAfterDays', 'refreshSeconds', 'enforcement', 'stage:stg_aaaaaaaa', 'stage:stg_aaaaaaaa.def', 'stage:stg_aaaaaaaa.access', 'stage:STG', 'stage:__proto__', 'stage:x.other',
  'item:itm_task0001', 'item:itm_task0001.def', 'item:itm_task0001.value', 'item:itm_task0001.access', 'item:itm_task0001.value.entries.row_aaaa0001', 'item:itm_task0001.value.entries.A-b_9',
  'item:itm_task0001.value.entries.prototype', 'item:itm_task0001.value.entries.', 'item:prototype', 'screen:scr_abcdefgh', 'screen:scr_abc', 'component:cmp_abcdefgh', 'cmp:cmp_abcdefgh.rec:rec_abcdefgh',
  'cmp:cmp_abcdefgh.field:fld_abcdefgh', 'cmp:cmp_abcdefgh.field:fld_abcdefgh.entries.row_abcdefgh', 'cmp:cmp_abcdefgh.field:fld_abcdefgh.entries.row_x', 'block:blk_abcdefgh', 'block:blk_abc', 'section:sec_abcdefgh',
  'env:env_abcdefgh', 'sidelist:lst_abcdefgh', 'sidelist:lst_abcdefgh.entries.row_abcdefgh', 'sidelist:lst_abc', 'team:dev:usr_dana0001', 'team:Dev:usr_dana0001', 'team:dev', 'team:dev:usr:x',
  'team:constructor:usr_a', 'manager:usr_dana0001', 'manager:a:b', 'manager:__proto__', 'owner:prd_a1b2c3d4:usr_dana0001', 'owner:prd', 'membership:prd_a:usr_b', 'positionRole:dev', 'positionRole:9dev',
  'positionRole:prototype', 'user:usr_dana0001', 'user:USR', 'user:constructor', 'unknown', '', 'meta.status\n', 'stage:stg_a\n', 'team:dev:usr_a\n', 'team:dev:usr_a ', ' rules', 'rules '
];

function pathCases() {
  const cases = [];
  for (const p of ALL_PATHS) cases.push(Object.assign({ op: 'parsePath', path: p }, capture(() => P.parsePath(p))));
  const docs = { version: richVersion, template: templateDoc, settings: settingsDoc, users: usersDoc, component: componentFileDoc, empty: () => ({ schemaVersion: 3 }) };
  const readPaths = ALL_PATHS.concat(['item:itm_text0001.value.entries.row_cccc0001', 'sidelist:lst_aaaa0001', 'sidelist:lst_aaaa0001.entries.row_aaaa0001', 'screen:scr_aaaa0001', 'team:dev:usr_dana0001',
    'component:cmp_aaaa0001', 'cmp:cmp_aaaa0001.rec:rec_aaaa0001', 'cmp:cmp_aaaa0001.field:fld_aaaa0001', 'cmp:cmp_aaaa0001.field:fld_list0001.entries.row_bbbb0001', 'stage:stg_bbbbbbbb.def', 'item:itm_gng00001.def',
    'meta.versionNumber', 'item:itm_none0001.value', 'stage:stg_none0001', 'user:usr_dana0001']);
  for (const [docName, make] of Object.entries(docs)) {
    for (const p of readPaths) cases.push(Object.assign({ op: 'getAt', docName, path: p }, capture(() => P.getAt(make(), p))));
  }
  for (const p of readPaths) cases.push(Object.assign({ op: 'mapSlot', path: p }, capture(() => P.mapSlot(p))));
  const setTargets = ['meta.status', 'meta.newField', 'rules', 'riskRule', 'def', 'products', 'archiveAfterDays', 'user:usr_new00001', 'screen:scr_bbbb0001', 'sidelist:lst_aaaa0001', 'sidelist:lst_bbbb0001',
    'sidelist:lst_aaaa0001.entries.row_new00001', 'sidelist:lst_none0001.entries.row_new00001', 'team:qa:usr_yosi0001', 'manager:usr_yosi0001', 'owner:prd_a:usr_b', 'membership:prd_a:usr_b', 'positionRole:qa',
    'component:cmp_bbbb0001', 'block:blk_aaaa0001', 'env:env_aaaa0001', 'cmp:cmp_aaaa0001.rec:rec_new00001', 'cmp:cmp_new00001.rec:rec_new00001', 'cmp:cmp_aaaa0001.field:fld_new00001',
    'cmp:cmp_new00001.field:fld_new00001.entries.row_new00001', 'cmp:cmp_aaaa0001.field:fld_list0001.entries.row_new00001', 'stage:stg_aaaaaaaa', 'stage:stg_none0001', 'stage:stg_bbbbbbbb.def', 'stage:stg_none0001.def',
    'stage:stg_aaaaaaaa.access', 'item:itm_task0001', 'item:itm_none0001', 'item:itm_task0001.def', 'item:itm_task0001.access', 'item:itm_text0001.value', 'item:itm_task0001.value',
    'item:itm_text0001.value.entries.row_new00001', 'item:itm_task0001.value.entries.row_new00001', 'unknown'];
  for (const docName of ['version', 'settings', 'empty']) {
    const make = docs[docName];
    for (const p of setTargets) {
      const doc = make();
      const r = capture(() => P.setAt(doc, p, clone({ rev: 1, mark: 'new' })));
      cases.push(Object.assign({ op: 'setAt', docName, path: p, el: { rev: 1, mark: 'new' } }, r, { after: doc }));
    }
  }
  // an item def naming another stage moves the item there
  {
    const doc = richVersion();
    const def = Object.assign(E.contentOf(P.getAt(doc, 'item:itm_task0001.def')), { stageId: 'stg_bbbbbbbb' });
    const before = richVersion();
    const r = capture(() => P.setAt(doc, 'item:itm_task0001.def', E.newElement(def, YOSI, T1)));
    cases.push(Object.assign({ op: 'setAt', docName: 'version-relocate', doc: before, path: 'item:itm_task0001.def', el: E.newElement(def, YOSI, T1) }, r, { after: doc }));
  }
  // value replacement keeps entries
  {
    const doc = richVersion();
    const before = richVersion();
    const newValue = E.newElement({ data: { x: 1 }, na: null }, YOSI, T1);
    const r = capture(() => P.setAt(doc, 'item:itm_text0001.value', clone(newValue)));
    cases.push(Object.assign({ op: 'setAt', docName: 'version-value-keeps-entries', doc: before, path: 'item:itm_text0001.value', el: newValue }, r, { after: doc }));
  }
  const wholeCases = [
    ['stage:stg_new00001', { id: 'stg_new00001', def: { rev: 1 }, items: [] }, undefined],
    ['item:itm_new00001', { id: 'itm_new00001', def: { rev: 1, stageId: 'stg_bbbbbbbb' } }, 'stg_aaaaaaaa'],
    ['item:itm_new00002', { id: 'itm_new00002', def: { rev: 1 } }, 'stg_aaaaaaaa'],
    ['item:itm_new00003', { id: 'itm_new00003', def: { rev: 1, stageId: 'stg_none0001' } }, 'stg_bbbbbbbb'],
    ['item:itm_new00004', { id: 'itm_new00004', def: { rev: 1 } }, 'stg_none0001'],
    ['item:itm_new00005', { id: 'itm_new00005' }, undefined],
    ['user:usr_new00001', { name: 'חדש' }, undefined],
    ['meta.status', { a: 1 }, undefined]
  ];
  for (const [docName, make] of Object.entries({ version: richVersion, template: templateDoc, users: usersDoc, stageless: () => ({ schemaVersion: 3, stages: [{ id: 'x' }] }) })) {
    for (const [p, obj, parent] of wholeCases) {
      const doc = make();
      const r = capture(() => P.addWhole(doc, p, clone(obj), parent));
      cases.push(Object.assign({ op: 'addWhole', docName, doc: make(), path: p, obj, parent }, r, { after: doc }));
    }
    for (const p of ['stage:stg_aaaaaaaa', 'stage:stg_none0001', 'item:itm_gng00001', 'item:itm_none0001', 'meta.status']) {
      const doc = make();
      const r = capture(() => P.removeWhole(doc, p));
      cases.push(Object.assign({ op: 'removeWhole', docName, doc: make(), path: p }, r, { after: doc }));
    }
    for (const id of ['itm_task0001', 'itm_none0001']) {
      const doc = make();
      if (doc.stages && doc.stages[0] && doc.stages[0].items && doc.stages[0].items[0]) delete doc.stages[0].items[0].value;
      const before = clone(doc);
      const r = capture(() => P.ensureItemValue(doc, id, { rev: 1, data: {} }));
      cases.push(Object.assign({ op: 'ensureItemValue', docName, doc: before, itemId: id, el: { rev: 1, data: {} } }, r, { after: doc }));
    }
  }
  for (const [docName, make] of Object.entries({ version: richVersion, empty: () => ({ schemaVersion: 3, componentData: { cmp_aaaa0001: 'str' } }) })) {
    for (const create of [false, true]) {
      for (const cid of ['cmp_aaaa0001', 'cmp_none0001']) {
        const d1 = make();
        const r1 = capture(() => P.recordsOf(d1, cid, create));
        cases.push(Object.assign({ op: 'recordsOf', docName, doc: make(), componentId: cid, create }, r1, { after: d1 }));
        const d2 = make();
        const r2 = capture(() => P.fieldsOf(d2, cid, create));
        cases.push(Object.assign({ op: 'fieldsOf', docName, doc: make(), componentId: cid, create }, r2, { after: d2 }));
      }
    }
  }
  return { cases, docs: Object.fromEntries(Object.entries(docs).map(([k, make]) => [k, make()])) };
}

// ---------- schema ----------

function schemaCases() {
  const cases = [];
  const paths = ['config/settings.json', 'config/users.json', 'config/permissions.json', 'versions/a.json', 'versions/sub/a.json', 'archive/2026/a.json', 'archive/26/a.json', 'archive/2026/x/a.json',
    'templates/t.json', 'templates/t.JSON', 'components/c.json', 'versions/.json', 'versions/a.json\n', 'Config/settings.json', ''];
  for (const p of paths) cases.push(Object.assign({ fn: 'maxVersionFor', path: p }, capture(() => S.maxVersionFor(p))));
  const texts = ['{"schemaVersion":1}', '{"schemaVersion":2}', '{"schemaVersion":3,"id":"x"}', '{"schemaVersion":4}', '{"schemaVersion":"1"}', '{"schemaVersion":null}', '{}', '[]', '"str"', '5', 'null',
    '{"schemaVersion":1,', '', '{"schemaVersion":1e999}', '{"schemaVersion":-1}', '{"schemaVersion":1.5}', '{"schemaVersion":1,"a":1,"a":2}'];
  for (const t of texts) {
    for (const max of [undefined, 1, 2, 3]) {
      const r = capture(() => S.classify(t, max));
      if (r.value && r.value.state === 'corrupt' && /^JSON parse failed: /.test(r.value.error)) r.value.error = 'JSON parse failed: <engine message>';
      cases.push(Object.assign({ fn: 'classify', text: t, maxVersion: max }, r));
    }
  }
  const upgrades = [
    ['config/settings.json', { schemaVersion: 1, products: { list: [] }, roles: { rev: 1, list: [{ id: 'dev', name: 'מפתח' }] } }],
    ['config/settings.json', { schemaVersion: 1, roles: { list: [] }, positions: { list: ['keep'] } }],
    ['config/settings.json', { schemaVersion: 2, roles: { list: [] } }],
    ['config/settings.json', { schemaVersion: '1', roles: { list: [] } }],
    ['config/settings.json', { schemaVersion: '3', roles: { list: [] } }],
    ['config/settings.json', { roles: 'x' }],
    ['config/users.json', { schemaVersion: 1, users: { usr_a: { rev: 3, name: 'א', roles: ['dev'], hidden: false }, usr_b: { name: 'ב' }, usr_c: 'bad', usr_d: { roles: 'x', z: 1 } } }],
    ['config/users.json', { schemaVersion: 1, users: [] }],
    ['config/users.json', { schemaVersion: 1 }],
    ['config/users.json', [1]],
    ['versions/a.json', { schemaVersion: 1 }]
  ];
  for (const [p, doc] of upgrades) cases.push(Object.assign({ fn: 'upgrade', path: p, doc }, capture(() => S.upgrade(p, doc))));
  const shapeDocs = [richVersion(), templateDoc(), settingsDoc(), usersDoc(), {}, [], null, { meta: [], rules: {}, stages: {}, id: 5, linkedScreens: null, sideLists: [], team: 'x', managers: {} },
    { products: {}, positions: [] }, { products: {}, roles: {}, owners: null }, { users: {} }, { enforcement: 'on', roles: { list: [] }, positionRoles: [], memberships: {} }, { enforcement: 'maybe', roles: {} }];
  for (const kind of ['version', 'template', 'settings', 'users', 'permissions', 'other']) {
    for (const doc of shapeDocs) cases.push(Object.assign({ fn: 'validateShape', kind, doc }, capture(() => S.validateShape(kind, doc))));
  }
  return cases;
}

// ---------- merge ----------

function mergeCases() {
  const cases = [];
  const add = (name, fresh, dirty, ctx) => {
    const r = capture(() => M.mergeDirty(fresh, dirty, ctx));
    cases.push(Object.assign({ fn: 'mergeDirty', name, fresh, dirty, ctx }, r));
    if (r.value && !r.throws) {
      cases.push(Object.assign({ fn: 'verifyApplied', name: name + ' (merged)', doc: r.value.merged, applied: r.value.applied, actor: ctx.actor }, capture(() => M.verifyApplied(r.value.merged, r.value.applied, ctx.actor))));
      cases.push(Object.assign({ fn: 'verifyApplied', name: name + ' (fresh)', doc: fresh, applied: r.value.applied, actor: ctx.actor }, capture(() => M.verifyApplied(fresh, r.value.applied, ctx.actor))));
    }
  };
  const ctx = (actor, extra) => Object.assign({ actor, now: T2, requireNoteOnOverride: true }, extra || {});
  const V = makeVersionDoc;
  const statusAt2 = () => { const d = V(); d.meta.status = E.applyChange(d.meta.status, { value: 'testing' }, DANA, T1, 'QA started'); return d; };
  const meta = (value, baseRev, note) => ({ 'meta.status': { baseRev, newContent: { value }, note: note || '' } });

  add('mine, no override', V(), meta('testing', 1), ctx(DANA));
  add('override without note', V(), { 'meta.name': { baseRev: 1, newContent: { value: 'חדש' }, note: '' } }, ctx(YOSI));
  add('override with whitespace note', V(), { 'meta.name': { baseRev: 1, newContent: { value: 'חדש' }, note: ' \t 　﻿ ' } }, ctx(YOSI));
  add('override with NEL-only note', V(), { 'meta.name': { baseRev: 1, newContent: { value: 'חדש' }, note: '\u0085' } }, ctx(YOSI));
  add('override with note', V(), { 'meta.name': { baseRev: 1, newContent: { value: 'חדש' }, note: 'כי' } }, ctx(YOSI));
  add('override, note not required', V(), { 'meta.name': { baseRev: 1, newContent: { value: 'חדש' }, note: '' } }, ctx(YOSI, { requireNoteOnOverride: false }));
  add('override with numeric note', V(), { 'meta.name': { baseRev: 1, newContent: { value: 'x' }, note: 5 } }, ctx(YOSI));
  add('stale baseRev conflict', statusAt2(), meta('ready', 1), ctx(YOSI));
  add('missing baseRev conflict', statusAt2(), { 'meta.status': { newContent: { value: 'ready' } } }, ctx(YOSI));
  add('resolution mine', statusAt2(), meta('ready', 1), ctx(YOSI, { resolutions: { 'meta.status': { choice: 'mine', rev: 2, note: 'QA finished' } } }));
  add('resolution mine without note', statusAt2(), meta('ready', 1), ctx(YOSI, { resolutions: { 'meta.status': { choice: 'mine', rev: 2 } } }));
  add('resolution stale rev', statusAt2(), meta('ready', 1), ctx(YOSI, { resolutions: { 'meta.status': { choice: 'mine', rev: 1, note: 'x' } } }));
  add('resolution string rev', statusAt2(), meta('ready', 1), ctx(YOSI, { resolutions: { 'meta.status': { choice: 'mine', rev: '2', note: 'x' } } }));
  add('resolution theirs', statusAt2(), meta('ready', 1), ctx(YOSI, { resolutions: { 'meta.status': { choice: 'theirs', rev: 2 } } }));
  add('resolution edit', statusAt2(), meta('ready', 1), ctx(YOSI, { resolutions: { 'meta.status': { choice: 'edit', rev: 2 } } }));
  add('already applied (mine)', statusAt2(), meta('testing', 1), ctx(DANA));
  add('already applied, null baseRev', statusAt2(), meta('testing', null), ctx(DANA));
  add('same content by someone else', statusAt2(), meta('testing', 1), ctx(YOSI));

  const newStage = { id: 'stg_new00001', origin: {}, def: E.newElement({ title: 'חדש', order: 30 }, YOSI, T1), items: [] };
  const newItem = (id, stageId) => ({ id, origin: {}, def: E.newElement(Object.assign({ type: 'text', label: 'L' }, stageId ? { stageId } : {}), YOSI, T1), value: E.newElement({ data: {}, na: null }, YOSI, T1) });
  add('whole stage and item into it', V(), {
    'item:itm_new00001': { baseRev: null, newContent: newItem('itm_new00001'), note: '', parent: 'stg_new00001' },
    'stage:stg_new00001': { baseRev: null, newContent: newStage, note: '' }
  }, ctx(YOSI));
  add('whole item by def.stageId', V(), { 'item:itm_new00002': { baseRev: null, newContent: newItem('itm_new00002', 'stg_bbbbbbbb'), note: '', parent: 'stg_aaaaaaaa' } }, ctx(YOSI));
  add('whole item orphan', V(), { 'item:itm_new00003': { baseRev: null, newContent: newItem('itm_new00003'), note: '', parent: 'stg_none0001' } }, ctx(YOSI));
  add('whole already present', V(), { 'stage:stg_aaaaaaaa': { baseRev: null, newContent: { id: 'stg_aaaaaaaa' }, note: '' } }, ctx(YOSI));
  add('whole user add', usersDoc(), { 'user:usr_new00001': { baseRev: null, newContent: E.newElement({ name: 'חדש', nationalId: '000000026', positions: [], status: 'pending', hidden: false }, { id: 'usr_new00001', name: 'חדש' }, T1), note: '' } }, ctx({ id: 'usr_new00001', name: 'חדש' }));

  add('value on empty value by other: no note', V(), { 'item:itm_text0001.value': { baseRev: 1, newContent: { data: { text: 'x' }, na: null }, note: '' } }, ctx(YOSI));
  const filled = () => { const d = V(); d.stages[0].items[1].value = E.applyChange(d.stages[0].items[1].value, { data: { text: 'a' }, na: null }, DANA, T1, ''); return d; };
  add('value on filled value by other: needs note', filled(), { 'item:itm_text0001.value': { baseRev: 2, newContent: { data: { text: 'b' }, na: null }, note: '' } }, ctx(YOSI));
  const noValue = () => { const d = V(); delete d.stages[0].items[1].value; return d; };
  add('first list row creates the value', noValue(), { 'item:itm_text0001.value.entries.row_aaaa0001': { baseRev: null, newContent: { cells: { a: 1 } }, note: '' } }, ctx(YOSI));
  add('list row on missing item: orphan', V(), { 'item:itm_none0001.value.entries.row_aaaa0001': { baseRev: null, newContent: { cells: {} }, note: '' } }, ctx(YOSI));
  add('linked screen and side list add', V(), {
    'sidelist:lst_aaaa0001.entries.row_aaaa0001': { baseRev: null, newContent: { text: 'שורה' }, note: '' },
    'screen:scr_aaaa0001': { baseRev: null, newContent: { title: 'מסך', url: 'https://x.test' }, note: '' },
    'sidelist:lst_aaaa0001': { baseRev: null, newContent: { title: 'רשימה' }, note: '' }
  }, ctx(YOSI));
  add('side list row without its list: orphan', V(), { 'sidelist:lst_none0001.entries.row_aaaa0001': { baseRev: null, newContent: { text: 'x' }, note: '' } }, ctx(YOSI));
  add('item def moves the item', V(), { 'item:itm_task0001.def': { baseRev: 1, newContent: Object.assign(E.contentOf(V().stages[0].items[0].def), { stageId: 'stg_bbbbbbbb' }), note: 'move' } }, ctx(YOSI));
  add('team, managers, components, component data', richVersion(), {
    'team:qa:usr_yosi0001': { baseRev: null, newContent: { hidden: false }, note: '' },
    'manager:usr_dana0001': { baseRev: 1, newContent: { hidden: true }, note: '' },
    'component:cmp_bbbb0001': { baseRev: null, newContent: { hidden: false }, note: '' },
    'cmp:cmp_aaaa0001.rec:rec_aaaa0001': { baseRev: 1, newContent: { data: { a: 2 } }, note: 'n' },
    'cmp:cmp_aaaa0001.field:fld_aaaa0001': { baseRev: 1, newContent: { data: 'y' }, note: '' },
    'cmp:cmp_aaaa0001.field:fld_list0001.entries.row_new00001': { baseRev: null, newContent: { data: { c: 'w' } }, note: '' },
    'cmp:cmp_new00001.rec:rec_new00001': { baseRev: null, newContent: { data: {} }, note: '' }
  }, ctx(DANA));
  add('component file maps', componentFileDoc(), {
    'block:blk_aaaa0001': { baseRev: null, newContent: { type: 'fields', title: 'א', order: 10, hidden: false, config: { layout: 2, fields: [] } }, note: '' },
    'def': { baseRev: 1, newContent: { name: 'רכיב 2' }, note: '' }
  }, ctx(DANA));
  add('settings: scalar, list, owner', settingsDoc(), {
    archiveAfterDays: { baseRev: null, newContent: 45, note: '' },
    refreshSeconds: { baseRev: null, newContent: undefined, note: '' },
    products: { baseRev: 1, newContent: { list: [{ id: 'prd_a1b2c3d4', name: 'גבייה', hidden: false }] }, note: '' },
    'owner:prd_a1b2c3d4:usr_dana0001': { baseRev: null, newContent: { hidden: false }, note: '' }
  }, ctx(DANA));
  add('permissions file', { schemaVersion: 1, enforcement: 'off', roles: E.newElement({ list: [] }, DANA, T0) }, {
    enforcement: { baseRev: null, newContent: 'on', note: '' },
    'membership:prd_a1b2c3d4:usr_yosi0001': { baseRev: null, newContent: { roles: ['r'] }, note: '' },
    'positionRole:qa': { baseRev: null, newContent: { roles: [] }, note: '' }
  }, ctx(DANA));

  const T = templateDoc;
  const del = (baseRev) => ({ baseRev, deleted: true, newContent: null });
  add('template def bumps root rev', T(), { def: { baseRev: 1, newContent: { name: 'b', description: '' }, note: '' } }, ctx(DANA));
  add('template nothing applied keeps root rev', T(), { def: { baseRev: 1, newContent: { name: 'תבנית', description: '' }, note: '' } }, ctx(DANA));
  add('delete a field', T(), { 'item:itm_text0001': del(1) }, ctx(DANA));
  add('delete a stage with its fields', T(), { 'stage:stg_aaaaaaaa': del(1), 'item:itm_task0001': del(1), 'item:itm_text0001': del(1) }, ctx(DANA));
  add('delete a stage holding an unseen field', T(), { 'stage:stg_aaaaaaaa': del(1), 'item:itm_task0001': del(1) }, ctx(DANA));
  add('delete a stage holding an unseen field, resolved mine', T(), { 'stage:stg_aaaaaaaa': del(1), 'item:itm_task0001': del(1) }, ctx(DANA, { resolutions: { 'stage:stg_aaaaaaaa': { choice: 'mine', rev: 1 } } }));
  add('delete an empty stage', T(), { 'stage:stg_cccccccc': del(1) }, ctx(DANA));
  const tplStale = () => { const d = T(); d.stages[1].items[0].def = E.applyChange(d.stages[1].items[0].def, { type: 'gonogo', label: 'changed' }, YOSI, T1, ''); return d; };
  add('delete with stale def rev', tplStale(), { 'item:itm_gng00001': del(1) }, ctx(DANA));
  add('delete with stale def rev, theirs', tplStale(), { 'item:itm_gng00001': del(1) }, ctx(DANA, { resolutions: { 'item:itm_gng00001': { choice: 'theirs', rev: 2 } } }));
  add('delete with stale def rev, edit', tplStale(), { 'item:itm_gng00001': del(1) }, ctx(DANA, { resolutions: { 'item:itm_gng00001': { choice: 'edit', rev: 2 } } }));
  add('delete with stale def rev, mine', tplStale(), { 'item:itm_gng00001': del(1) }, ctx(DANA, { resolutions: { 'item:itm_gng00001': { choice: 'mine', rev: 2 } } }));
  add('delete already gone', T(), { 'item:itm_none0001': del(1) }, ctx(DANA));
  add('delete on a version throws', V(), { 'item:itm_task0001': del(1) }, ctx(DANA));
  add('delete with null baseRev throws', T(), { 'item:itm_task0001': del(null) }, ctx(DANA));
  add('delete of a def path throws', T(), { 'item:itm_task0001.def': del(1) }, ctx(DANA));
  add('unknown path throws', V(), { 'meta.a.b': { baseRev: 1, newContent: {} } }, ctx(DANA));
  add('unsafe path throws', V(), { 'stage:__proto__': { baseRev: null, newContent: {} } }, ctx(DANA));
  add('null entry throws', V(), { 'meta.status': null }, ctx(DANA));
  add('order: deletions first, then stages, items, rest', T(), {
    'meta.x': { baseRev: null, newContent: { value: 1 } },
    'item:itm_new00001': { baseRev: null, newContent: newItem('itm_new00001'), parent: 'stg_new00001' },
    'stage:stg_new00001': { baseRev: null, newContent: newStage },
    'item:itm_gng00001': del(1),
    'stage:stg_bbbbbbbb': del(1),
    rules: { baseRev: 1, newContent: { releaseGate: 'block', requireNoteOnOverride: true }, note: '' }
  }, ctx(DANA));

  // verifyApplied on hand-made inputs
  const vdoc = statusAt2();
  const vcases = [
    [[{ path: 'meta.status', rev: 2 }], DANA], [[{ path: 'meta.status', rev: 2 }], YOSI], [[{ path: 'meta.status', rev: 3 }], DANA],
    [[{ path: 'archiveAfterDays', scalar: true, value: 30 }], DANA], [[{ path: 'stage:stg_aaaaaaaa', whole: true }], DANA], [[{ path: 'stage:stg_none0001', whole: true }], DANA],
    [[{ path: 'item:itm_task0001', deleted: true }], DANA], [[{ path: 'item:itm_none0001', deleted: true }], DANA]
  ];
  for (const [applied, actor] of vcases) cases.push(Object.assign({ fn: 'verifyApplied', name: 'hand-made', doc: vdoc, applied, actor }, capture(() => M.verifyApplied(vdoc, applied, actor))));

  // markDirty sequences
  const steps = (name, base, list) => {
    const dirty = {};
    const r = capture(() => { for (const s of list) M.markDirty(dirty, base, s.path, s.newContent, s.note, s.parent !== undefined ? { parent: s.parent } : undefined); return dirty; });
    cases.push(Object.assign({ fn: 'markDirty', name, base, steps: list }, r));
  };
  steps('edit then restore', V(), [{ path: 'meta.status', newContent: { value: 'x' }, note: 'n' }, { path: 'meta.status', newContent: { value: 'development' } }]);
  steps('two edits keep the first baseRev', statusAt2(), [{ path: 'meta.status', newContent: { value: 'a' } }, { path: 'meta.status', newContent: { value: 'b' }, note: 'z' }]);
  steps('whole stage with parent opts', V(), [{ path: 'stage:stg_new00001', newContent: newStage }, { path: 'item:itm_new00001', newContent: newItem('itm_new00001'), parent: 'stg_new00001' }]);
  steps('scalar set and back', settingsDoc(), [{ path: 'archiveAfterDays', newContent: 10 }, { path: 'refreshSeconds', newContent: 30 }]);
  steps('new element', V(), [{ path: 'screen:scr_aaaa0001', newContent: { title: 't' } }]);
  steps('existing whole path', V(), [{ path: 'stage:stg_aaaaaaaa', newContent: { id: 'stg_aaaaaaaa', x: 1 } }]);
  steps('unknown path throws', V(), [{ path: 'nope', newContent: {} }]);
  return cases;
}

// ---------- storage ----------

/** Declarative storage scenarios; the same file drives the C# StorageService test (server/tests/VersionTracker.Application.Tests/Parity). */
function storageScenarios() {
  const VP = 'versions/p__4.2__abcd.json';
  const v = () => JSON.stringify(makeVersionDoc());
  const vPretty = () => JSON.stringify(makeVersionDoc(), null, 2);
  const statusDirty = (value, note, baseRev) => ({ 'meta.status': { baseRev: baseRev === undefined ? 1 : baseRev, newContent: { value }, note: note || '' } });
  const tpl = { schemaVersion: 3, id: 'tpl_x0000001', rev: 7, def: E.newElement({ name: 'a' }, DANA, T0), rules: E.newElement({ releaseGate: 'warn' }, DANA, T0), stages: [] };
  const oddDoc = JSON.parse(JSON.stringify(Object.assign(makeVersionDoc(), { zeta: { b: 1, a: [1, 'ב', { y: null, x: true }] }, 10: 'ten', 2: 'two', alpha: 'שלום 😀', meta: Object.assign(makeVersionDoc().meta, { extra: E.newElement({ value: 'לא מוכר', unknownKey: { deep: [1.5, -0, 1e21] } }, DANA, T0) }) })));
  const allow = { deny: [] };
  const denyVerdict = { ok: false, reason: 'forbidden', denied: [{ path: 'meta.status', objects: ['version.status.set'], reason: 'missing' }], error: 'אין הרשאה' };
  return [
    { name: 'readJson states', files: [[VP, v()], ['versions/bad.json', '{"schemaVersion":1,'], ['versions/new.json', '{"schemaVersion":9,"id":"ver_n"}'], ['versions/arr.json', '[1]'], ['versions/nosv.json', '{"a":1}'],
      ['config/settings.json', '{"schemaVersion":2,"x":1}'], ['config/other.json', '{"schemaVersion":2}'], ['archive/2026/a.json', '{"schemaVersion":3}'], ['components/c.json', '{"schemaVersion":3}']],
      ops: [VP, 'versions/none.json', 'versions/bad.json', 'versions/new.json', 'versions/arr.json', 'versions/nosv.json', 'config/settings.json', 'config/other.json', 'archive/2026/a.json', 'components/c.json'].map((p) => ({ op: 'readJson', path: p })) },
    { name: 'save applies, writes, verifies', files: [[VP, v()]], ops: [{ op: 'save', path: VP, req: { base: makeVersionDoc(), dirty: statusDirty('testing', 'go'), actor: DANA } }] },
    { name: 'save with nothing dirty', files: [[VP, v()]], ops: [{ op: 'save', path: VP, req: { base: { any: 'base' }, dirty: {}, actor: DANA } }] },
    { name: 'two clients, different elements', files: [[VP, vPretty()]], ops: [
      { op: 'save', path: VP, req: { base: makeVersionDoc(), dirty: { 'item:itm_task0001.value': { baseRev: 1, newContent: { data: { done: true }, na: null }, note: '' } }, actor: DANA } },
      { op: 'save', path: VP, req: { base: makeVersionDoc(), dirty: { 'item:itm_text0001.value': { baseRev: 1, newContent: { data: { text: 'main' }, na: null }, note: '' } }, actor: YOSI } }] },
    { name: 'conflict, then mine, theirs and edit resolutions', files: [[VP, v()]], ops: [
      { op: 'save', path: VP, req: { base: makeVersionDoc(), dirty: statusDirty('testing', 'QA started'), actor: DANA } },
      { op: 'save', path: VP, req: { base: makeVersionDoc(), dirty: statusDirty('ready', ''), actor: YOSI } },
      { op: 'save', path: VP, req: { base: makeVersionDoc(), dirty: statusDirty('ready', ''), actor: YOSI, resolutions: { 'meta.status': { choice: 'edit', rev: 2 } } } },
      { op: 'save', path: VP, req: { base: makeVersionDoc(), dirty: statusDirty('ready', ''), actor: YOSI, resolutions: { 'meta.status': { choice: 'theirs', rev: 2 } } } },
      { op: 'save', path: VP, req: { base: makeVersionDoc(), dirty: statusDirty('ready', ''), actor: YOSI, resolutions: { 'meta.status': { choice: 'mine', rev: 2, note: 'QA finished' } } } }] },
    { name: 'override notes', files: [[VP, v()]], ops: [
      { op: 'save', path: VP, req: { base: makeVersionDoc(), dirty: { 'meta.name': { baseRev: 1, newContent: { value: 'חדש' }, note: '' } }, actor: YOSI } },
      { op: 'save', path: VP, req: { base: makeVersionDoc(), dirty: { 'meta.name': { baseRev: 1, newContent: { value: 'חדש' }, note: '' } }, actor: YOSI, requireNoteOnOverride: null } },
      { op: 'save', path: VP, req: { base: makeVersionDoc(), dirty: { 'meta.notes': { baseRev: 1, newContent: { value: 'n' }, note: '' } }, actor: YOSI, requireNoteOnOverride: false } },
      { op: 'save', path: VP, req: { base: makeVersionDoc(), dirty: { 'meta.jiraLink': { baseRev: 1, newContent: { value: 'j' }, note: '' } }, actor: YOSI, requireNoteOnOverride: 1 } }] },
    { name: 'rules.requireNoteOnOverride=false lets an override through', files: [[VP, JSON.stringify(Object.assign(makeVersionDoc(), { rules: E.applyChange(makeVersionDoc().rules, { releaseGate: 'warn', requireNoteOnOverride: false }, DANA, T1, '') }))]],
      ops: [{ op: 'save', path: VP, req: { base: makeVersionDoc(), dirty: { 'meta.name': { baseRev: 1, newContent: { value: 'חדש' }, note: '' } }, actor: YOSI } }] },
    { name: 'lost update caught by verify, retried', files: [[VP, v()]], faults: { afterWrite: { text: v(), times: 1 } }, ops: [{ op: 'save', path: VP, req: { base: makeVersionDoc(), dirty: statusDirty('testing'), actor: DANA } }] },
    { name: 'three failed verifications', files: [[VP, v()]], faults: { afterWrite: { text: v(), times: 99 } }, ops: [{ op: 'save', path: VP, req: { base: makeVersionDoc(), dirty: statusDirty('testing'), actor: DANA } }] },
    { name: 'verify reads back a corrupt file', files: [[VP, v()]], faults: { afterWrite: { text: '{broken', times: 99 } }, ops: [{ op: 'save', path: VP, req: { base: makeVersionDoc(), dirty: statusDirty('testing'), actor: DANA } }] },
    { name: 'write error retried and reported, then succeeds', files: [[VP, v()]], faults: { failWrite: true }, ops: [
      { op: 'save', path: VP, req: { base: makeVersionDoc(), dirty: statusDirty('testing'), actor: DANA } },
      { op: 'faults', faults: {} },
      { op: 'save', path: VP, req: { base: makeVersionDoc(), dirty: statusDirty('testing'), actor: DANA } }] },
    { name: 'unreadable once, then saved', files: [[VP, v()]], faults: { readError: { message: 'disk busy', times: 1 } }, ops: [{ op: 'save', path: VP, req: { base: makeVersionDoc(), dirty: statusDirty('testing'), actor: DANA } }] },
    { name: 'always unreadable', files: [[VP, v()]], faults: { readError: { message: 'disk busy', times: 99 } }, ops: [{ op: 'save', path: VP, req: { base: makeVersionDoc(), dirty: statusDirty('testing'), actor: DANA } }, { op: 'readJson', path: VP }] },
    { name: 'corrupt, newer and missing files are never written', files: [[VP, '{"schemaVersion":1,"broken'], ['versions/new.json', JSON.stringify(Object.assign(makeVersionDoc(), { schemaVersion: 4 }))]], ops: [
      { op: 'save', path: VP, req: { base: makeVersionDoc(), dirty: statusDirty('testing'), actor: DANA } },
      { op: 'save', path: 'versions/new.json', req: { base: makeVersionDoc(), dirty: statusDirty('testing'), actor: DANA } },
      { op: 'save', path: 'versions/gone.json', req: { base: makeVersionDoc(), dirty: statusDirty('testing'), actor: DANA } }] },
    { name: 'nothing new to write', files: [[VP, JSON.stringify(Object.assign(makeVersionDoc(), { meta: Object.assign(makeVersionDoc().meta, { status: E.applyChange(makeVersionDoc().meta.status, { value: 'x' }, DANA, T1, '') }) }))]],
      ops: [{ op: 'save', path: VP, req: { base: makeVersionDoc(), dirty: statusDirty('x'), actor: DANA } }, { op: 'save', path: VP, req: { base: makeVersionDoc(), dirty: statusDirty('y'), actor: YOSI, resolutions: { 'meta.status': { choice: 'theirs', rev: 2 } } } }] },
    { name: 'merge error rejects the save', files: [[VP, v()]], ops: [{ op: 'save', path: VP, req: { base: makeVersionDoc(), dirty: { 'item:itm_task0001': { baseRev: 1, deleted: true, newContent: null } }, actor: DANA } }] },
    { name: 'template root rev', files: [['templates/tpl_x0000001.json', JSON.stringify(tpl)]], ops: [{ op: 'save', path: 'templates/tpl_x0000001.json', req: { base: tpl, dirty: { def: { baseRev: 1, newContent: { name: 'b' }, note: '' } }, actor: DANA } }] },
    { name: 'unknown fields, key order and Hebrew survive a save', files: [[VP, JSON.stringify(oddDoc)]], ops: [{ op: 'save', path: VP, req: { base: oddDoc, dirty: statusDirty('testing', 'עברית'), actor: DANA } }, { op: 'readJson', path: VP }] },
    { name: 'registration adds a user', files: [['config/users.json', JSON.stringify(usersDoc(), null, 2)]], ops: [{ op: 'save', path: 'config/users.json', req: { base: usersDoc(), dirty: { 'user:usr_new00001': { baseRev: null, newContent: E.newElement({ name: 'חדש', nationalId: '000000026', roles: [], hidden: false }, { id: 'usr_new00001', name: 'חדש' }, T1), note: '' } }, actor: { id: 'usr_new00001', name: 'חדש' } } }] },
    { name: 'createDocument', files: [['versions/bad.json', '{broken']], ops: [
      { op: 'createDocument', path: 'versions/a.json', doc: makeVersionDoc() },
      { op: 'createDocument', path: 'versions/a.json', doc: Object.assign(makeVersionDoc(), { id: 'ver_other000' }), actor: DANA },
      { op: 'createDocument', path: 'versions/bad.json', doc: makeVersionDoc() },
      { op: 'readJson', path: 'versions/a.json' }] },
    { name: 'createDocument loses a race', faults: { afterWrite: { text: '{"schemaVersion":3,"id":"theirs"}', times: 1 } }, ops: [{ op: 'createDocument', path: 'versions/race.json', doc: makeVersionDoc() }] },
    { name: 'createDocument write fails', faults: { failWrite: true }, ops: [{ op: 'createDocument', path: 'versions/f.json', doc: makeVersionDoc() }, { op: 'exists', path: 'versions/f.json' }] },
    { name: 'createDocument reads back corrupt', faults: { afterWrite: { text: '{', times: 1 } }, ops: [{ op: 'createDocument', path: 'versions/c.json', doc: makeVersionDoc() }] },
    { name: 'writeVerified', ops: [
      { op: 'writeVerified', path: 'archive/2026/a.json', doc: { schemaVersion: 3, x: 1, heb: 'א' } },
      { op: 'faults', faults: { afterWrite: { text: '{"schemaVersion":3,"x":2}', times: 1 } } },
      { op: 'writeVerified', path: 'archive/2026/b.json', doc: { schemaVersion: 3, x: 1 } },
      { op: 'faults', faults: { afterWrite: { text: 'nope', times: 1 } } },
      { op: 'writeVerified', path: 'archive/2026/c.json', doc: { schemaVersion: 3, x: 1 } },
      { op: 'faults', faults: { failWrite: true } },
      { op: 'writeVerified', path: 'archive/2026/d.json', doc: { schemaVersion: 3 } }] },
    { name: 'loadDir with a cache', files: [['versions/b.json', v()], ['versions/a.json', v()], ['versions/c.json', v()], ['versions/bad.json', '{"schemaVersion":1,'], ['versions/readme.txt', 'ignore'], ['versions/UP.JSON', '{"schemaVersion":3}'], ['versions/sub/x.json', v()]],
      ops: [
        { op: 'loadDir', dir: 'versions' },
        { op: 'loadDir', dir: 'versions', cacheFrom: 0 },
        { op: 'put', path: 'versions/b.json', text: JSON.stringify(Object.assign(makeVersionDoc(), { id: 'ver_changed1' })) },
        { op: 'fsRemove', path: 'versions/c.json' },
        { op: 'put', path: 'versions/d.json', text: '{"schemaVersion":3,"id":"d"}' },
        { op: 'loadDir', dir: 'versions', cacheFrom: 1 },
        { op: 'loadDir', dir: 'templates' },
        { op: 'list', dir: 'versions' },
        { op: 'list', dir: 'versions/sub' },
        { op: 'exists', path: 'versions/a.json' },
        { op: 'exists', path: 'versions/zz.json' },
        { op: 'exists', path: 'versions/sub' }] },
    { name: 'remove', files: [['archive/2026/a.json', v()], ['archive/2026/bad.json', '{']], ops: [
      { op: 'remove', path: 'archive/2026/a.json' }, { op: 'remove', path: 'archive/2026/a.json' }, { op: 'remove', path: 'archive/2026/bad.json' }, { op: 'exists', path: 'archive/2026/a.json' }] },
    { name: 'migrate', files: [['config/settings.json', JSON.stringify({ schemaVersion: 1, products: E.newElement({ list: [] }, D.SYSTEM_ACTOR, T0), roles: E.newElement({ list: [{ id: 'dev', name: 'מפתח' }] }, DANA, T0) }, null, 2)],
      ['config/users.json', JSON.stringify(usersDoc(), null, 2)], ['config/permissions.json', '{"schemaVersion":1}'], ['config/bad.json', '{'], ['config/new.json', '{"schemaVersion":5}']],
      ops: [{ op: 'migrate', path: 'config/settings.json' }, { op: 'migrate', path: 'config/settings.json' }, { op: 'migrate', path: 'config/users.json' }, { op: 'migrate', path: 'config/permissions.json' },
        { op: 'migrate', path: 'config/none.json' }, { op: 'migrate', path: 'config/bad.json' }, { op: 'migrate', path: 'config/new.json' }] },
    { name: 'migrate write fails', files: [['config/users.json', JSON.stringify(usersDoc())]], faults: { failWrite: true }, ops: [{ op: 'migrate', path: 'config/users.json' }] },
    { name: 'ensureConfig on an empty folder, then again', ops: [{ op: 'ensureConfig', now: T0 }, { op: 'ensureConfig', now: T1 }] },
    { name: 'ensureConfig keeps a corrupt settings file', files: [['config/settings.json', '{']], ops: [{ op: 'ensureConfig', now: T0 }] },
    { name: 'ensureConfig write fails', faults: { failWrite: true }, ops: [{ op: 'ensureConfig', now: T0 }] },
    { name: 'authorizer hooks, all allowed', files: [[VP, v()], ['archive/2026/a.json', v()]], authorizer: allow, ops: [
      { op: 'save', path: VP, req: { base: makeVersionDoc(), dirty: statusDirty('testing', 'go'), actor: DANA } },
      { op: 'save', path: VP, req: { base: makeVersionDoc(), dirty: statusDirty('testing', 'go'), actor: DANA } },
      { op: 'createDocument', path: 'versions/n.json', doc: makeVersionDoc(), actor: DANA },
      { op: 'createDocument', path: 'versions/n.json', doc: makeVersionDoc(), actor: DANA },
      { op: 'writeVerified', path: 'archive/2026/b.json', doc: makeVersionDoc(), actor: YOSI },
      { op: 'remove', path: 'archive/2026/a.json', actor: YOSI },
      { op: 'remove', path: 'archive/2026/none.json', actor: YOSI },
      { op: 'migrate', path: 'config/settings.json' }] },
    { name: 'authorizer refuses at check', files: [[VP, v()], ['archive/2026/a.json', v()]], authorizer: { deny: [{ hook: 'check' }], verdict: denyVerdict }, ops: [
      { op: 'save', path: VP, req: { base: makeVersionDoc(), dirty: statusDirty('testing', 'go'), actor: DANA } },
      { op: 'save', path: 'versions/bad-none.json', req: { base: makeVersionDoc(), dirty: statusDirty('testing', 'go'), actor: DANA } },
      { op: 'createDocument', path: 'versions/n.json', doc: makeVersionDoc(), actor: DANA },
      { op: 'createDocument', path: VP, doc: makeVersionDoc(), actor: DANA },
      { op: 'writeVerified', path: 'archive/2026/b.json', doc: makeVersionDoc(), actor: YOSI },
      { op: 'remove', path: 'archive/2026/a.json', actor: YOSI }] },
    { name: 'authorizer refuses at finalize', files: [[VP, v()]], authorizer: { deny: [{ hook: 'finalize' }], verdict: { ok: false, reason: 'locked', error: 'נעול' } }, ops: [
      { op: 'save', path: VP, req: { base: makeVersionDoc(), dirty: statusDirty('testing', 'go'), actor: DANA } },
      { op: 'save', path: VP, req: { base: makeVersionDoc(), dirty: statusDirty('development', ''), actor: DANA } }] }
  ];
}

/** @param {Object} spec @param {Object[]} seen @returns {Object} a scripted authorizer that records what it is shown */
function scriptedAuthorizer(spec, seen) {
  const denied = (hook, req) => (spec.deny || []).some((d) => d.hook === hook && (!d.op || d.op === req.op) && (!d.path || d.path === req.path));
  const describe = async (hook, req) => ({
    hook, op: req.op, path: req.path, actorId: req.actor ? req.actor.id : null,
    dirtyKeys: req.dirty ? Object.keys(req.dirty) : null, freshId: req.fresh ? req.fresh.id || null : null, mergedRev: req.merged ? (req.merged.meta && req.merged.meta.status ? req.merged.meta.status.rev : null) : null,
    docId: req.doc !== undefined && req.doc !== null ? req.doc.id || null : null, hasDoc: req.doc !== undefined,
    ioState: (await req.io.readJson(req.path)).state, ioListCount: (await req.io.list(req.path.split('/')[0])).length
  });
  return {
    async check(req) { seen.push(await describe('check', req)); return denied('check', req) ? spec.verdict : { ok: true }; },
    async finalize(req) { seen.push(await describe('finalize', req)); return denied('finalize', req) ? spec.verdict : { ok: true }; }
  };
}

/** @param {Object} fsx fake fs @param {Object} faults */
function applyFaults(fsx, faults) {
  const f = faults || {};
  fsx.hooks = {};
  if (f.afterWrite) {
    let left = f.afterWrite.times;
    fsx.hooks.afterWrite = async (p) => { if (left > 0) { left--; fsx.put(p, f.afterWrite.text); } };
  }
  if (f.failWrite) fsx.hooks.failWrite = () => true;
  if (f.readError) {
    let left = f.readError.times;
    fsx.hooks.beforeRead = async () => { if (left > 0) { left--; throw new Error(f.readError.message); } };
  }
}

/** The engine's JSON.parse message is not part of the contract (V8 and C# word it differently): keep only the prefix. */
function normalizeParseErrors(v) {
  if (typeof v === 'string') return v.indexOf('JSON parse failed: ') === 0 ? 'JSON parse failed: <engine message>' : v;
  if (Array.isArray(v)) return v.map(normalizeParseErrors);
  if (v && typeof v === 'object') { const o = {}; Object.keys(v).forEach((k) => { o[k] = normalizeParseErrors(v[k]); }); return o; }
  return v;
}

async function runScenario(sc) {
  const fsx = createFakeFs();
  for (const [p, t] of sc.files || []) fsx.put(p, t);
  let tick = 0;
  const now = () => new Date(Date.parse(T2) + ++tick * 1000).toISOString();
  const seen = [];
  const authorizer = sc.authorizer === 'real' ? AUTH.createAuthorizer() : sc.authorizer ? scriptedAuthorizer(sc.authorizer, seen) : undefined;
  const store = createStorage(fsx, { now, authorizer });
  applyFaults(fsx, sc.faults);
  const raw = [];
  const results = [];
  for (const op of sc.ops) {
    let res;
    let keep;
    try {
      switch (op.op) {
        case 'readJson': res = await store.readJson(op.path); break;
        case 'save': res = await store.save(op.path, clone(op.req)); break;
        case 'createDocument': res = await store.createDocument(op.path, clone(op.doc), op.actor ? { actor: op.actor } : undefined); break;
        case 'writeVerified': res = await store.writeVerified(op.path, clone(op.doc), op.actor ? { actor: op.actor } : undefined); break;
        case 'remove': await store.remove(op.path, op.actor ? { actor: op.actor } : undefined); res = {}; break;
        case 'migrate': res = await store.migrate(op.path); break;
        case 'list': res = await store.list(op.dir); break;
        case 'exists': res = await store.exists(op.path); break;
        case 'put': fsx.put(op.path, op.text); res = null; break;
        case 'fsRemove': await fsx.remove(op.path); res = null; break;
        case 'faults': applyFaults(fsx, op.faults); res = null; break;
        case 'ensureConfig': res = await CONFIG.ensureConfig(store, op.now); break;
        case 'initialize': res = await AUTH.initialize(store, op.actor, op.now); break;
        case 'loadDir': {
          const prev = op.cacheFrom !== undefined ? raw[op.cacheFrom].cache : undefined;
          keep = await store.loadDir(op.dir, prev);
          const changed = keep.entries.filter((e) => !prev || prev[e.file] !== e);
          const unchanged = keep.entries.filter((e) => prev && prev[e.file] === e).map((e) => e.file);
          res = { entries: changed, unchanged };
          break;
        }
        default: throw new Error('unknown op ' + op.op);
      }
    } catch (e) {
      res = { throws: { name: e.name, message: e.message, verdict: e.verdict } };
    }
    raw.push(keep);
    results.push(res === undefined ? null : normalizeParseErrors(clone(res)));
  }
  return { results, files: Array.from(fsx.files.entries()).map(([p, f]) => [p, f.text]), seen };
}

/**
 * Storage scenarios run with the real authorizer on both sides for the phase-B1 areas (the phase-B2 areas are in b2Scenarios).
 * Enforcement on: DANA holds every object (admin role), YOSI is active with no role; OWNER owns the product in settings.
 */
function realAuthorizerScenarios() {
  const VP = 'versions/p__4.2__abcd.json';
  const OWNER = { id: 'usr_owner001', name: 'owner' };
  const NEWU = { id: 'usr_new00001', name: 'חדש' };
  const ALL = ['permissions.manage', 'settings.manage', 'products.manage', 'members.manage', 'template.create', 'template.edit', 'version.meta.edit', 'version.status.set',
    'version.structure.edit', 'version.rules.edit', 'version.screens.edit', 'version.release', 'version.gate.override', 'version.archive', 'scope.all'];
  const perms = (o) => JSON.stringify(PF.makePerms(Object.assign({ roles: { admin: ALL }, positionRoles: {} }, o || {})));
  const users = () => JSON.stringify(PF.makeUsers({ [DANA.id]: { directRoles: ['admin'] }, [YOSI.id]: { positions: ['qa'] }, [OWNER.id]: {} }));
  const settings = () => JSON.stringify({ schemaVersion: 2, products: PF.el({ list: [] }), positions: PF.el({ list: [] }), roles: PF.el({ list: [] }), archiveAfterDays: 30, refreshSeconds: 30,
    owners: { [PF.PRD + ':' + OWNER.id]: PF.el({ hidden: false }) } });
  const version = () => JSON.stringify(PF.makeVersion(['qa:' + YOSI.id]));
  const base = () => [['config/permissions.json', perms()], ['config/users.json', users()], ['config/settings.json', settings()], [VP, version()]];
  const fresh = (files, p) => JSON.parse(files.find((f) => f[0] === p)[1]);
  const metaName = (value) => ({ 'meta.name': { baseRev: 1, newContent: { value }, note: '' } });
  const files = base();
  const tplDoc = { schemaVersion: 3, id: 'tpl_new00001', rev: 1, def: E.newElement({ name: 'חדשה', hidden: false }, DANA, T0), rules: E.newElement({ releaseGate: 'warn' }, DANA, T0), stages: [] };
  const usersDoc = fresh(files, 'config/users.json');
  const selfReg = { ['user:' + NEWU.id]: { baseRev: null, newContent: { name: NEWU.name, nationalId: '123456782', positions: [], status: 'pending', hidden: false } } };
  const hideDanaRole = { ['user:' + DANA.id]: { baseRev: 1, newContent: Object.assign(E.contentOf(usersDoc.users[DANA.id]), { directRoles: [] }) } };
  return [
    { name: 'real authorizer: version meta by an admin and by a user without objects', files, authorizer: 'real', ops: [
      { op: 'save', path: VP, req: { base: fresh(files, VP), dirty: metaName('בעל הרשאה'), actor: DANA } },
      { op: 'save', path: VP, req: { base: fresh(files, VP), dirty: metaName('בלי הרשאה'), actor: YOSI } },
      { op: 'save', path: VP, req: { base: fresh(files, VP), dirty: { ['team:qa:' + OWNER.id]: { baseRev: null, newContent: { hidden: false } } }, actor: OWNER } },
      { op: 'save', path: VP, req: { base: fresh(files, VP), dirty: { 'bogus.path': { baseRev: 1, newContent: {} } }, actor: DANA } }] },
    { name: 'real authorizer: users file (self-registration, last holder lockout)', files: base(), authorizer: 'real', ops: [
      { op: 'save', path: 'config/users.json', req: { base: usersDoc, dirty: selfReg, actor: NEWU } },
      { op: 'save', path: 'config/users.json', req: { base: usersDoc, dirty: hideDanaRole, actor: DANA } }] },
    { name: 'real authorizer: template creation and settings', files: base(), authorizer: 'real', ops: [
      { op: 'createDocument', path: 'templates/tpl_new00001.json', doc: tplDoc, actor: YOSI },
      { op: 'createDocument', path: 'templates/tpl_new00001.json', doc: tplDoc, actor: DANA },
      { op: 'createDocument', path: 'config/other.json', doc: { schemaVersion: 1 }, actor: DANA },
      { op: 'save', path: 'config/settings.json', req: { base: fresh(files, 'config/settings.json'), dirty: { archiveAfterDays: { baseRev: null, newContent: 10 } }, actor: YOSI } }] },
    { name: 'real authorizer: locked and unreadable settings', files: [['config/permissions.json', '{"schemaVersion":1,"enforcement":'], ['config/users.json', users()], ['config/settings.json', settings()], [VP, version()]], authorizer: 'real', ops: [
      { op: 'save', path: VP, req: { base: fresh(files, VP), dirty: metaName('נעול'), actor: DANA } },
      { op: 'put', path: 'config/permissions.json', text: perms() },
      { op: 'put', path: 'config/settings.json', text: '{broken' },
      { op: 'save', path: VP, req: { base: fresh(files, VP), dirty: { ['team:qa:' + OWNER.id]: { baseRev: null, newContent: { hidden: false } } }, actor: OWNER } },
      { op: 'save', path: VP, req: { base: fresh(files, VP), dirty: metaName('בלי הגדרות'), actor: DANA } }] },
    { name: 'real authorizer: enforcement off allows everything B1 judges', files: [['config/permissions.json', perms({ enforcement: 'off' })], ['config/users.json', users()], [VP, version()]], authorizer: 'real', ops: [
      { op: 'save', path: VP, req: { base: fresh(files, VP), dirty: metaName('כבוי'), actor: YOSI } },
      { op: 'createDocument', path: 'templates/t.json', doc: tplDoc, actor: YOSI }] }
  ];
}

/**
 * Storage scenarios with the real authorizer for the phase-B2 areas (docs/SERVER_PLAN.md §12): side lists, component paths and the released/cancelled lock (also with enforcement off
 * and with no permissions file), library files, templates with a component list, version creation from a template, archive and restore moves, and initializePermissions.
 * Enforcement on: DANA holds every object (admin role), YOSI is active on position qa with no role, OWNER owns the product in settings.
 */
function b2Scenarios() {
  const VP = 'versions/p__4.2__abcd.json';
  const OWNER = { id: 'usr_owner001', name: 'owner' };
  const CMP = 'cmp_abcdefgh';
  const ALL = ['permissions.manage', 'settings.manage', 'products.manage', 'members.manage', 'template.create', 'template.edit', 'version.meta.edit', 'version.status.set',
    'version.structure.edit', 'version.rules.edit', 'version.screens.edit', 'version.release', 'version.gate.override', 'version.archive', 'scope.all', 'components.manage'];
  const perms = (o) => JSON.stringify(PF.makePerms(Object.assign({ roles: { admin: ALL }, positionRoles: {} }, o || {})));
  const users = () => JSON.stringify(PF.makeUsers({ [DANA.id]: { directRoles: ['admin'] }, [YOSI.id]: { positions: ['qa'] }, [OWNER.id]: {} }));
  const settings = () => JSON.stringify({ schemaVersion: 2, products: PF.el({ list: [] }), positions: PF.el({ list: [] }), roles: PF.el({ list: [] }), archiveAfterDays: 30, refreshSeconds: 30,
    owners: { [PF.PRD + ':' + OWNER.id]: PF.el({ hidden: false }) } });
  const versionDoc = (status, at) => {
    const d = PF.makeVersion(['qa:' + YOSI.id]);
    if (status) d.meta.status = Object.assign(PF.el({ value: status }), at ? { at } : {});
    return d;
  };
  const config = (permsText) => [['config/users.json', users()], ['config/settings.json', settings()]].concat(permsText === null ? [] : [['config/permissions.json', permsText || perms()]]);
  const put = (dirtyPath, newContent, baseRev) => ({ [dirtyPath]: { baseRev: baseRev === undefined ? null : baseRev, newContent, note: '' } });
  const save = (p, base, dirty, actor) => ({ op: 'save', path: p, req: { base, dirty, actor } });
  const listed = versionDoc();
  listed.components = { [CMP]: PF.el({ order: 10, hidden: false }) };
  const record = { blockId: 'blk_abcdefgh', cells: { col_abcdefgh: 'שלב', col_bbbbbbbb: true }, kinds: { col_abcdefgh: 'text', col_bbbbbbbb: 'bool' }, order: 10, hidden: false };
  const released = versionDoc('released', '2026-06-01T10:00:00.000Z');
  released.components = { [CMP]: PF.el({ order: 10, hidden: false }) };
  const componentDoc = { schemaVersion: 1, id: CMP, rev: 1, def: PF.el({ name: 'רכיב', description: '', hidden: false }),
    blocks: { blk_abcdefgh: PF.el({ type: 'table', title: 'שלבים', order: 10, hidden: false, config: { columns: [{ id: 'col_abcdefgh', label: 'שלב', kind: 'text' }], numbered: true } }) } };
  const fieldsBlock = { type: 'fields', title: 'פרטים', order: 20, hidden: false, config: { layout: 2, fields: [{ id: 'fld_basepurp', label: 'מטרה', type: 'text' }, { id: 'fld_cccccccc', label: 'סוג', type: 'select', options: ['א', 'ב'], wide: true }] } };
  const tplDoc = (components) => Object.assign({ schemaVersion: 3, id: 'tpl_test0001', rev: 1, def: PF.el({ name: 'תבנית', hidden: false }), rules: PF.el({ releaseGate: 'warn' }), stages: [] },
    components === undefined ? {} : { components });
  const newVersion = (by, over) => Object.assign({
    schemaVersion: 3, id: 'ver_new00001', rev: 1, origin: { templateId: 'tpl_test0001', templateRev: 1, createdAt: T0, createdBy: by },
    meta: { productId: PF.el({ value: PF.PRD }), name: PF.el({ value: 'חדשה' }), status: PF.el({ value: 'planning' }) }, rules: PF.el({ releaseGate: 'warn' }), stages: [],
    managers: { [by.id]: PF.el({ hidden: false }) }, team: {}, components: { [CMP]: PF.el({ order: 10, hidden: false }, by) }
  }, over || {});
  const live = versionDoc('released', '2026-06-01T10:00:00.000Z');
  const snapshot = { at: T2, components: {} };
  const AV = 'archive/2026/p__4.2__abcd.json';
  return [
    { name: 'real authorizer: side lists and component paths of a version', files: config().concat([[VP, JSON.stringify(versionDoc())]]), authorizer: 'real', ops: [
      save(VP, versionDoc(), put('sidelist:lst_abcdefgh', { name: 'רשימה', type: 'list_text' }), YOSI),
      save(VP, versionDoc(), put('sidelist:lst_abcdefgh.entries.row_abcdefgh', { data: { text: 'שורה' } }), OWNER),
      save(VP, versionDoc(), put('sidelist:lst_zzzzzzzz', { name: 'רעה', type: 'bogus' }), DANA),
      save(VP, versionDoc(), put('sidelist:lst_yyyyyyyy.entries.row_abcdefgh', { data: {} }), DANA),
      save(VP, versionDoc(), put('component:' + CMP, { order: 10, hidden: false }), YOSI),
      save(VP, listed, put('cmp:' + CMP + '.rec:rec_abcdefgh', record), YOSI),
      save(VP, listed, put('cmp:cmp_qqqqqqqq.field:fld_basepurp', { data: { text: 'x' }, kind: 'text' }), YOSI),
      save(VP, listed, put('cmp:' + CMP + '.field:fld_basepurp', { data: { text: 'מטרה' }, kind: 'text' }), { id: 'usr_new00001', name: 'זר' }),
      save(VP, listed, put('cmp:' + CMP + '.field:fld_basepurp', { data: { number: 3 }, kind: 'number' }), YOSI),
      save(VP, listed, put('cmp:' + CMP + '.field:fld_basepurp', { data: { text: 'בלי סוג' } }), YOSI),
      save(VP, listed, put('cmp:' + CMP + '.rec:rec_bbbbbbbb', Object.assign({}, record, { kinds: { col_abcdefgh: 'text' } })), YOSI)] },
    { name: 'real authorizer: the component lock of a released version holds in every mode', files: config(perms({ enforcement: 'off' })).concat([[VP, JSON.stringify(released)]]), authorizer: 'real', ops: [
      save(VP, released, put('cmp:' + CMP + '.rec:rec_abcdefgh', record), DANA),
      save(VP, released, put('meta.name', { value: 'כבוי' }, 1), YOSI),
      { op: 'fsRemove', path: 'config/permissions.json' },
      save(VP, released, Object.assign(put('component:' + CMP, { order: 20, hidden: true }, 1), put('meta.notes', { value: 'x' }, 1)), YOSI),
      { op: 'put', path: 'config/permissions.json', text: perms() },
      save(VP, released, put('component:' + CMP, { order: 20, hidden: true }, 1), DANA)] },
    { name: 'real authorizer: library files and templates with a component list', files: config(), authorizer: 'real', ops: [
      { op: 'createDocument', path: 'components/' + CMP + '.json', doc: componentDoc, actor: YOSI },
      { op: 'createDocument', path: 'components/' + CMP + '.json', doc: componentDoc, actor: DANA },
      { op: 'createDocument', path: 'components/cmp_bbbbbbbb.json', doc: componentDoc, actor: DANA },
      { op: 'save', path: 'components/' + CMP + '.json', req: { base: componentDoc, dirty: put('def', { name: 'שם חדש', description: 'ת', hidden: false }, 1), actor: DANA } },
      { op: 'save', path: 'components/' + CMP + '.json', req: { base: componentDoc, dirty: put('def', { kind: 'form', name: 'מפתח זר', description: '', hidden: false }, 2), actor: DANA } },
      { op: 'save', path: 'components/' + CMP + '.json', req: { base: componentDoc, dirty: put('block:blk_cccccccc', fieldsBlock), actor: DANA } },
      { op: 'save', path: 'components/' + CMP + '.json', req: { base: componentDoc, dirty: put('block:blk_abcdefgh', { type: 'fields', title: 'סוג אחר', order: 10, hidden: false, config: { layout: 1, fields: [] } }, 1), actor: DANA } },
      { op: 'save', path: 'components/' + CMP + '.json', req: { base: componentDoc, dirty: put('block:blk_dddddddd', { type: 'select', title: 'רע', order: 30, hidden: false, config: {} }), actor: DANA } },
      { op: 'save', path: 'components/' + CMP + '.json', req: { base: componentDoc, dirty: put('block:blk_eeeeeeee', fieldsBlock), actor: YOSI } },
      { op: 'save', path: 'components/' + CMP + '.json', req: { base: componentDoc, dirty: put('block:blk_abcdefgh', { type: 'table', title: 'שלבים', order: 10, hidden: false, config: { columns: [{ id: 'col_abcdefgh', label: 'שלב', kind: 'number', options: [{ id: 'opt_aaaaaaaa', label: 'נשמר' }] }], numbered: true } }, 1), actor: DANA } },
      { op: 'createDocument', path: 'templates/tpl_test0001.json', doc: tplDoc({ [CMP]: PF.el({ order: 10, hidden: false }) }), actor: DANA },
      { op: 'createDocument', path: 'templates/tpl_bad00001.json', doc: Object.assign(tplDoc({ bogus: PF.el({ order: 10 }) }), { id: 'tpl_bad00001' }), actor: DANA },
      { op: 'save', path: 'templates/tpl_test0001.json', req: { base: null, dirty: put('component:cmp_bbbbbbbb', { order: 20, hidden: false }), actor: DANA } }] },
    { name: 'real authorizer: version creation from a template', files: config().concat([['templates/tpl_test0001.json', JSON.stringify(tplDoc({ [CMP]: PF.el({ order: 10, hidden: false }) }))],
      ['archive/2026/taken.json', JSON.stringify(versionDoc('released'))]]), authorizer: 'real', ops: [
      { op: 'createDocument', path: 'versions/new__1.json', doc: newVersion(OWNER), actor: OWNER },
      { op: 'createDocument', path: 'versions/new__2.json', doc: newVersion(YOSI), actor: YOSI },
      { op: 'createDocument', path: 'versions/new__3.json', doc: newVersion(OWNER, { components: {} }), actor: OWNER },
      { op: 'createDocument', path: 'versions/new__4.json', doc: newVersion(OWNER, { origin: { templateId: 'tpl_nonexist', templateRev: 1, createdAt: T0, createdBy: OWNER } }), actor: OWNER },
      { op: 'createDocument', path: 'versions/taken.json', doc: newVersion(OWNER), actor: OWNER },
      { op: 'createDocument', path: 'versions/new__5.json', doc: newVersion(DANA, { sideLists: { lst_abcdefgh: PF.el({ name: 'x', type: 'list_text' }) } }), actor: DANA }] },
    { name: 'real authorizer: archive and restore moves', files: config().concat([[VP, JSON.stringify(live)]]), authorizer: 'real', ops: [
      { op: 'writeVerified', path: AV, doc: Object.assign({}, live, { componentSnapshot: { bad: true } }), actor: YOSI },
      { op: 'writeVerified', path: AV, doc: Object.assign({}, live, { componentSnapshot: snapshot }), actor: YOSI },
      { op: 'remove', path: VP, actor: YOSI },
      { op: 'writeVerified', path: VP, doc: live, actor: YOSI },
      { op: 'writeVerified', path: VP, doc: Object.assign({}, live, { meta: Object.assign({}, live.meta, { status: PF.el({ value: 'development' }) }) }), actor: DANA },
      { op: 'writeVerified', path: VP, doc: live, actor: DANA },
      { op: 'remove', path: AV, actor: DANA },
      { op: 'remove', path: VP, actor: DANA },
      { op: 'writeVerified', path: 'versions/other.json', doc: live, actor: DANA },
      { op: 'list', dir: 'archive/2026' }] },
    { name: 'real authorizer: initializePermissions', files: [['config/settings.json', JSON.stringify({ schemaVersion: 1, products: E.newElement({ list: [] }, D.SYSTEM_ACTOR, T0), roles: E.newElement({ list: [] }, DANA, T0) }, null, 2)],
      ['config/users.json', JSON.stringify({ schemaVersion: 1, users: { [DANA.id]: E.newElement({ name: DANA.name, roles: [] }, DANA, T0) } }, null, 2)]], authorizer: 'real', ops: [
      { op: 'initialize', actor: DANA, now: T2 },
      { op: 'initialize', actor: YOSI, now: T2 },
      { op: 'createDocument', path: 'versions/x.json', doc: { schemaVersion: 3, id: 'x' }, actor: YOSI }] }
  ];
}

/** @param {Object} cases @returns {{cases:Object[], docs:Object}} objects whose JSON is 300+ characters moved to `docs` (keyed by a hash) and referenced as {"$doc": key}, bottom-up */
function intern(cases) {
  const docs = {};
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk);
    if (!v || typeof v !== 'object') return v;
    const o = {};
    // defineProperty keeps an own "__proto__" key (hostile-key cases) that plain assignment would turn into a prototype change
    Object.keys(v).forEach((k) => { Object.defineProperty(o, k, { value: walk(v[k]), enumerable: true, writable: true, configurable: true }); });
    const text = JSON.stringify(o);
    if (text.length < 300) return o;
    const h = crypto.createHash('sha1').update(text).digest('hex').slice(0, 16);
    docs[h] = o;
    return { $doc: h };
  };
  return { cases: cases.map((c) => { const o = {}; Object.keys(c).forEach((k) => { o[k] = walk(c[k]); }); return o; }), docs }; // case keys are fixed names (fn, args, value, ...)
}

async function storageCases() {
  const cases = [];
  for (const sc of storageScenarios().concat(realAuthorizerScenarios(), b2Scenarios())) {
    const expect = await runScenario(sc);
    cases.push(Object.assign({}, clone(sc), { expect }));
  }
  return cases;
}

function configCases() {
  return [
    { fn: 'defaultSettings', actor: D.SYSTEM_ACTOR, now: T0, value: SET.defaultSettings(D.SYSTEM_ACTOR, T0) },
    { fn: 'defaultSettings', actor: DANA, now: T1, value: SET.defaultSettings(DANA, T1) },
    { fn: 'emptyUsers', value: { schemaVersion: S.CURRENT_SCHEMA_VERSION, users: {} } },
    { fn: 'folders', value: CONFIG.FOLDERS },
    { fn: 'files', value: CONFIG.FILES },
    { fn: 'systemActor', value: D.SYSTEM_ACTOR }
  ];
}

async function main() {
  write('json', jsonCases());
  write('elements', elementCases());
  write('ids', idCases());
  const pc = pathCases();
  write('paths', pc.cases, pc.docs);
  write('schema', schemaCases());
  write('merge', mergeCases());
  write('config', configCases());
  write('storage', await storageCases());
  const perm = await permissionCases();
  console.log('permission tests run for the fixtures: ' + perm.tests.passed + ' passed');
  for (const [name, group] of [['perm-model', perm.model], ['perm-required', perm.required], ['perm-authorizer', perm.authorizer]]) {
    const r = intern(group);
    write(name, r.cases, r.docs);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
