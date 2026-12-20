// Side list and linked screen parity fixture generator (docs/MCP_STAGE5_PLAN.md §4): runs sideLists.js (list with every viewer / scope / hidden filter, skippedCount, nextOrder, configFor, newList with a recorded random source, contentOf, validate) and linkedScreens.js (list, skippedCount, nextOrder, newScreen, contentOf, validate) over fixed documents and inputs and writes input + JS result to server/tests/parity/sides.json. Usage: TZ=Asia/Jerusalem node tools/parity/sideCases.js
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(ROOT, 'server', 'tests', 'parity', 'sides.json');
const SL = require(path.join(ROOT, 'js/model/sideLists.js'));
const LS = require(path.join(ROOT, 'js/model/linkedScreens.js'));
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

/** Runs fn with Math.random replaced by a recorded deterministic source (newList / newScreen draw their id from it). */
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
const TABLE = { columns: [col('col_name0001', 'שם', 'text'), col('col_qty00001', 'כמות', 'number'), col('col_pick0001', 'שלב', 'select', { options: [{ id: 'opt_aaaa0001', label: 'א' }, { id: 'opt_aaaa0002', label: 'ב', hidden: true }] }), col('col_old00001', 'ישנה', 'date', { hidden: true })] };

/** Documents with side lists and screens in every state: shared, personal of two users, hidden, equal orders broken by `at`, damaged entries. */
function docs() {
  const lists = {
    lst_aaaa0001: el({ name: 'משימות', type: 'list_tasks', config: {}, hidden: false, order: 10 }, T0),
    lst_aaaa0002: el({ name: 'אישית של א', type: 'list_text', config: {}, hidden: false, order: 20, owner: 'usr_a' }, T0),
    lst_aaaa0003: el({ name: 'אישית של ב', type: 'list_links', config: {}, hidden: false, order: 30, owner: 'usr_b' }, T0),
    lst_aaaa0004: el({ name: 'טבלה', type: 'list_table', config: TABLE, hidden: false, order: 40 }, T0),
    lst_aaaa0005: el({ name: 'מוסתרת', type: 'list_kv', config: {}, hidden: true, order: 50 }, T0),
    lst_aaaa0006: el({ name: 'מוסתרת אישית', type: 'list_risks', config: {}, hidden: true, order: 60, owner: 'usr_a' }, T0),
    lst_aaaa0007: el({ name: 'אותו סדר, מאוחר', type: 'list_checklist', config: {}, hidden: false, order: 10 }, T1),
    lst_aaaa0008: el({ name: 'אותו סדר, מוקדם', type: 'list_runbook', config: {}, hidden: false, order: 10 }, T0),
    lst_bad00001: 'junk',
    lst_bad00002: el({ name: 'סוג לא מוכר', type: 'list_nope', config: {}, hidden: false, order: 5 }),
    lst_bad00003: el({ name: 'בעלים ריק', type: 'list_text', config: {}, hidden: false, order: 5, owner: '' }),
    lst_bad00004: el({ name: 'בעלים לא מחרוזת', type: 'list_text', config: {}, hidden: false, order: 5, owner: 7 }),
    bad_key: el({ name: 'מפתח לא חוקי', type: 'list_text', config: {}, hidden: false, order: 5 })
  };
  const screens = {
    scr_aaaa0001: el({ hidden: false, order: 10, name: 'מסך א', url: 'https://a.example/x' }, T0),
    scr_aaaa0002: el({ hidden: true, order: 20, name: 'מוסתר', url: 'https://b.example' }, T0),
    scr_aaaa0003: el({ hidden: false, order: 10, name: 'אותו סדר', url: 'http://c.example' }, T1),
    scr_aaaa0004: el({ hidden: false, order: 40, name: 'ללא כתובת' }, T0),
    scr_bad00001: null,
    scr_bad00002: [1, 2],
    bad_key: el({ hidden: false, order: 1, name: 'x', url: 'https://x.y' })
  };
  return {
    both: { sideLists: lists, linkedScreens: screens },
    empty: {},
    emptyMaps: { sideLists: {}, linkedScreens: {} },
    notObjects: { sideLists: [1], linkedScreens: 'x' },
    onlyHidden: { sideLists: { lst_hhhh0001: el({ name: 'ח', type: 'list_text', config: {}, hidden: true, order: 70 }) }, linkedScreens: { scr_hhhh0001: el({ hidden: true, order: 90, name: 'ח', url: 'https://h.example' }) } },
    noOrder: { sideLists: { lst_nnnn0001: el({ name: 'בלי סדר', type: 'list_text', config: {}, hidden: false }) }, linkedScreens: { scr_nnnn0001: el({ hidden: false, name: 'בלי סדר', url: 'https://n.example' }) } }
  };
}

const LIST_OPTIONS = [{}, { includeHidden: true }, { viewer: 'usr_a' }, { viewer: 'usr_b', includeHidden: true }, { viewer: 'usr_c' }, { scope: 'shared' }, { scope: 'personal' }, { scope: 'personal', viewer: 'usr_a' },
  { scope: 'shared', viewer: 'usr_b', includeHidden: true }, { scope: 'all', viewer: 'usr_a', includeHidden: true }];

const summary = (s) => ({ id: s.id, name: s.name, type: s.type, config: s.config, hidden: s.hidden, order: s.order, owner: s.owner });
const screenSummary = (s) => ({ id: s.id, name: s.name, url: s.url, hidden: s.hidden, order: s.order });

function readCases(documents) {
  const out = [];
  Object.keys(documents).forEach((name) => {
    LIST_OPTIONS.forEach((o) => out.push(Object.assign({ fn: 'sideLists.list', docName: name, options: o }, capture(() => SL.list(clone(documents[name]), o).map(summary)))));
    out.push(Object.assign({ fn: 'sideLists.skippedCount', docName: name }, capture(() => SL.skippedCount(clone(documents[name])))));
    out.push(Object.assign({ fn: 'sideLists.nextOrder', docName: name }, capture(() => SL.nextOrder(clone(documents[name])))));
    [false, true].forEach((includeHidden) => out.push(Object.assign({ fn: 'linkedScreens.list', docName: name, includeHidden }, capture(() => LS.list(clone(documents[name]), { includeHidden }).map(screenSummary)))));
    out.push(Object.assign({ fn: 'linkedScreens.skippedCount', docName: name }, capture(() => LS.skippedCount(clone(documents[name])))));
    out.push(Object.assign({ fn: 'linkedScreens.nextOrder', docName: name }, capture(() => LS.nextOrder(clone(documents[name])))));
  });
  return out;
}

function newListCases(documents) {
  const inputs = [
    { name: '  רשימה  ', type: 'list_text' },
    { name: 'משימות', type: 'list_tasks', owner: 'usr_a' },
    { name: 'משותפת', type: 'list_links', owner: '' },
    { name: 'טבלה', type: 'list_table', config: TABLE },
    { name: 'טבלה אישית', type: 'list_table', config: { columns: [col('col_x0000001', '  שם  ', 'text'), col('col_x0000002', 'בחירה', 'select', { options: [{ id: 'opt_x0000001', label: ' א ' }, { id: 'opt_x0000002', label: '   ' }] })] }, owner: 'usr_b' },
    { name: 'טבלה בלי עמודות', type: 'list_table' },
    { name: 'טבלה ריקה', type: 'list_table', config: { columns: [] } },
    { name: 'טקסט עם config', type: 'list_text', config: { columns: [col('col_y0000001', 'x', 'text')], minRows: 4 } },
    { name: '', type: 'list_text' },
    { type: 'list_kv' },
    { name: 'סוג לא מוכר', type: 'list_nope' },
    { name: 'בלי סוג' }
  ];
  const out = [];
  let seed = 1;
  ['both', 'empty', 'onlyHidden'].forEach((docName) => inputs.forEach((input) => {
    out.push(Object.assign({ fn: 'sideLists.newList', docName, input }, seeded(seed++, () => SL.newList(clone(documents[docName]), clone(input)))));
  }));
  return out;
}

function otherListCases() {
  const out = [];
  [undefined, null, {}, TABLE, { columns: [] }, { columns: [col('col_z0000001', '  ', 'text')] }, { columns: TABLE.columns, minRows: 3, allowNoContent: true }].forEach((config) => {
    ['list_table', 'list_text', 'list_tasks', 'list_nope'].forEach((type) => out.push(Object.assign({ fn: 'sideLists.configFor', type, config }, capture(() => SL.configFor(type, clone(config))))));
  });
  const elements = [
    el({ name: 'א', type: 'list_text', config: {}, hidden: false, order: 10 }),
    el({ name: 'ב', type: 'list_table', config: TABLE, hidden: true, order: 20, owner: 'usr_a' }),
    el({ name: 'ג', type: 'list_kv', hidden: 1, order: 30, owner: '' }),
    el({ name: 'ד', type: 'list_kv', config: [1], order: 30, owner: 5 }),
    el({ name: 'ה', type: 'list_links' })
  ];
  elements.forEach((element) => out.push(Object.assign({ fn: 'sideLists.contentOf', el: element }, capture(() => SL.contentOf(clone(element))))));
  const inputs = [
    { name: 'ok', type: 'list_text' }, { name: '  ', type: 'list_text' }, { type: 'list_text' }, { name: 'x' }, { name: 'x', type: 'list_nope' }, { name: '', type: 'list_nope' },
    { name: 't', type: 'list_table' }, { name: 't', type: 'list_table', config: { columns: [] } }, { name: 't', type: 'list_table', config: TABLE },
    { name: 't', type: 'list_table', config: { columns: [col('col_a0000001', '', 'text')] } }, { name: 't', type: 'list_table', config: { columns: [col('col_a0000001', 'x', 'nope')] } },
    { name: 't', type: 'list_table', config: { columns: [col('col_a0000001', 'x', 'select')] } }, { name: 't', type: 'list_table', config: { columns: [col('col_a0000001', 'x', 'select', { options: [{ id: 'opt_a0000001', label: '  ' }] })] } },
    { name: 't', type: 'list_table', config: { columns: [col('col_a0000001', 'x', 'select', { options: [{ id: 'opt_a0000001', label: 'ok' }] })] } },
    { name: 't', type: 'list_table', config: { columns: [col('col_a0000001', 'x', 'text', { hidden: true })] } }
  ];
  inputs.forEach((input) => out.push(Object.assign({ fn: 'sideLists.validate', input }, capture(() => SL.validate(clone(input))))));
  return out;
}

function screenCases(documents) {
  const out = [];
  const inputs = [{ name: ' מסך ', url: ' https://a.example/x ' }, { name: 'x', url: 'http://h' }, { name: '', url: 'https://a.b' }, { name: 'x', url: 'ftp://a.b' }, { name: 'x', url: 'javascript:alert(1)' },
    { name: 'x', url: '' }, { name: 'x' }, { url: 'https://a.b' }, { name: '  ', url: 'https://user:pw@a.b' }, { name: 'x', url: 'M:\\drive' }];
  let seed = 100;
  ['both', 'empty', 'onlyHidden'].forEach((docName) => inputs.forEach((input) => out.push(Object.assign({ fn: 'linkedScreens.newScreen', docName, input }, seeded(seed++, () => LS.newScreen(clone(documents[docName]), clone(input)))))));
  inputs.forEach((input) => out.push(Object.assign({ fn: 'linkedScreens.validate', input }, capture(() => LS.validate(clone(input))))));
  [el({ hidden: false, order: 10, name: 'א', url: 'https://a.b' }), el({ hidden: 1, order: 20, name: 'ב' }), el({ name: 'ג' }), el({})].forEach((element) => out.push(Object.assign({ fn: 'linkedScreens.contentOf', el: element }, capture(() => LS.contentOf(clone(element))))));
  return out;
}

function main() {
  const documents = docs();
  const cases = [].concat(readCases(documents), newListCases(documents), otherListCases(), screenCases(documents));
  const head = '{"generatedBy":' + JSON.stringify('tools/parity/sideCases.js (do not edit; re-run (TZ=Asia/Jerusalem) after any change to sideLists.js, linkedScreens.js, listTypes.cleanConfig / validateConfig or urls.isWebUrl)') + ',\n"docs":' + JSON.stringify(documents);
  fs.writeFileSync(OUT, head + ',\n"cases":[\n' + cases.map((c) => JSON.stringify(c)).join(',\n') + '\n]}\n');
  console.log('sides.json: ' + cases.length + ' cases');
}

main();
