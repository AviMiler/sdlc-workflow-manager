// Settings parity fixture generator (docs/MCP_STAGE7_PLAN.md §4): runs js/model/settings.js (addProduct / renameProduct / setProductHidden, tags, addRole / renameRole / setRoleHidden / deleteRole, roleUsage, newPositionId, positionsOf / positionsPath / tagsOf, the parameter readers and validateParams, ownerPath / ownerContent) over fixed settings, users, template and version documents and writes input + JS result to server/tests/parity/settings.json. Usage: TZ=Asia/Jerusalem node tools/parity/settingsCases.js
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(ROOT, 'server', 'tests', 'parity', 'settings.json');
const SET = require(path.join(ROOT, 'js/model/settings.js'));
const E = require(path.join(ROOT, 'js/core/elements.js'));
const { DANA, T0 } = require(path.join(ROOT, 'tests/helpers/fixtures.js'));

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const el = (content) => E.newElement(content, DANA, T0);

function capture(fn) {
  try {
    return { value: clone(fn()) };
  } catch (e) {
    return { throws: { name: e.name, message: e.message } };
  }
}

/** Runs fn with Math.random replaced by a recorded deterministic source (addProduct / addTag draw their id from it). */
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

const products = [
  { id: 'prd_aaaa0001', name: 'גבייה', hidden: false },
  { id: 'prd_aaaa0002', name: 'Billing Core', hidden: false, riskRule: { blocked: true } },
  { id: 'prd_aaaa0003', name: 'ישנה', hidden: true },
  { id: 'prd_aaaa0004', name: 'ללא סימון הסתרה' }
];
const tags = [{ id: 'tag_aaaa0001', name: 'דחוף' }, { id: 'tag_aaaa0002', name: 'Q1' }];
const positions = [{ id: 'qa', name: 'QA' }, { id: 'dev', name: 'פיתוח' }, { id: 'ops', name: 'תפעול', hidden: true }, { id: 'dba', name: 'DBA', note: 'extra key' }];

/** Settings documents: the old file (`roles`), a schema-2 file (`positions` + frozen `roles` mirror), no tags, empty, and damaged ones. */
function settingsDocs() {
  const base = { schemaVersion: 1, products: el({ list: products }), tags: el({ list: tags }), roles: el({ list: positions }), owners: { 'prd_aaaa0001:usr_a': el({ hidden: false }), 'prd_aaaa0001:usr_b': el({ hidden: true }) }, archiveAfterDays: 30, refreshSeconds: 30 };
  return {
    v1: base,
    v2: Object.assign({}, base, { schemaVersion: 2, positions: el({ list: positions.slice(0, 2) }), roles: el({ list: [{ id: 'old', name: 'frozen' }] }) }),
    noTags: { schemaVersion: 1, products: el({ list: products }), roles: el({ list: positions }), archiveAfterDays: 7, refreshSeconds: 10 },
    empty: SET.defaultSettings(DANA, T0),
    noPositions: { schemaVersion: 1, products: el({ list: products }), tags: el({ list: tags }) },
    noProducts: { schemaVersion: 1, tags: el({ list: tags }), roles: el({ list: positions }) },
    tagsNotList: { schemaVersion: 1, products: el({ list: products }), tags: el({ list: 'x' }), roles: el({ list: positions }) }
  };
}

const templateItem = (positionsList, extra) => Object.assign({ id: 'itm_x', def: el({ type: 'text', label: 'x', hidden: false }), access: el({ performers: positionsList }) }, extra || {});
const stage = (items, hidden) => ({ id: 'stg_x', def: el({ title: 's', hidden: !!hidden }), items });

/** Templates and versions that use positions in every way docUsesRole looks at. */
function referenceDocs() {
  return {
    tplQa: { id: 'tpl_a', stages: [stage([templateItem(['qa']), templateItem('all')])] },
    tplHiddenStage: { id: 'tpl_b', stages: [stage([templateItem(['ops'])], true)] },
    tplHiddenItem: { id: 'tpl_c', stages: [stage([templateItem(['ops'], { def: el({ type: 'text', label: 'x', hidden: true }) })])] },
    tplDamaged: { id: 'tpl_d', stages: [stage([templateItem(['dev'], { access: undefined }), { id: 'itm_y', def: el({ type: 'heading', label: 'h' }) }])] },
    tplEmpty: { id: 'tpl_e', stages: [] },
    tplNoStages: { id: 'tpl_f' },
    tplBadStages: { id: 'tpl_g', stages: 'x' },
    verTeam: { id: 'ver_a', stages: [], team: { 'ops:usr_a': el({}), 'qa:usr_b': el({ hidden: true }), 'dev:usr_c': el({ hidden: false }), bad: el({}) } },
    verFields: { id: 'ver_b', stages: [stage([templateItem(['dba', 'dev'])])], team: {} },
    verTeamArray: { id: 'ver_c', stages: [], team: [1] },
    verTeamNull: { id: 'ver_d', stages: [stage([])], team: { 'qa:usr_a': null, 'qa:usr_b': 7 } }
  };
}

const usersDocs = {
  users: { schemaVersion: 1, users: { usr_a: el({ name: 'א', positions: ['qa', 'dev'], hidden: false }), usr_b: el({ name: 'ב', roles: ['ops'], hidden: false }), usr_c: el({ name: 'ג', positions: ['ops'], hidden: true }), usr_d: el({ name: 'ד' }), usr_e: 'junk', usr_f: el({ name: 'ו', positions: 'qa', roles: ['dba'] }) } },
  noUsers: { schemaVersion: 1 },
  usersArray: { schemaVersion: 1, users: [1] }
};

const NAMES = ['  נתב  ', 'Billing', 'billing', '  BILLING CORE ', 'גבייה', 'ISTANBUL', 'ünï', 'ÜNÏ', '', '   ', undefined, 'שם חדש'];
const IDS = ['prd_aaaa0001', 'prd_aaaa0003', 'prd_zzzz0000', 'tag_aaaa0001', 'tag_aaaa0002', 'qa', 'ops', 'nope', 'constructor', ''];
/** Names against the existing positions: same, other case and spaces, a hidden one's name. */
const POSITION_NAMES = ['QA', ' qa ', 'פיתוח', 'תפעול', ' תפעול ', 'dBa', 'QA 2'];
const ROLE_IDS = ['qa', 'dev', 'team_lead', 'Qa', '1x', 'x-y', 'x y', '', '_x', 'x_', 'a1_b2', 'constructor', 'prototype', '__proto__', 'ops', 'qa\n', undefined, 'é'];

function listCases(docs) {
  const out = [];
  let seed = 1;
  Object.keys(docs).forEach((docName) => {
    NAMES.forEach((name) => {
      out.push(Object.assign({ fn: 'addProduct', docName, name }, seeded(seed++, () => SET.addProduct(clone(docs[docName]), name, Math.random))));
      out.push(Object.assign({ fn: 'addTag', docName, name }, seeded(seed++, () => SET.addTag(clone(docs[docName]), name, Math.random))));
    });
    IDS.forEach((id) => {
      NAMES.forEach((name) => {
        out.push(Object.assign({ fn: 'renameProduct', docName, id, name }, capture(() => SET.renameProduct(clone(docs[docName]), id, name))));
        out.push(Object.assign({ fn: 'renameTag', docName, id, name }, capture(() => SET.renameTag(clone(docs[docName]), id, name))));
        out.push(Object.assign({ fn: 'renameRole', docName, id, name }, capture(() => SET.renameRole(clone(docs[docName]), id, name))));
      });
      [true, false].forEach((hidden) => {
        out.push(Object.assign({ fn: 'setProductHidden', docName, id, hidden }, capture(() => SET.setProductHidden(clone(docs[docName]), id, hidden))));
        out.push(Object.assign({ fn: 'setRoleHidden', docName, id, hidden }, capture(() => SET.setRoleHidden(clone(docs[docName]), id, hidden))));
      });
      out.push(Object.assign({ fn: 'deleteTag', docName, id }, capture(() => SET.deleteTag(clone(docs[docName]), id))));
      [undefined, { users: 0, templates: 0, versions: 0 }, { users: 1, templates: 0, versions: 0 }, { users: 0, templates: 0, versions: 2 }].forEach((usage) => {
        out.push(Object.assign({ fn: 'deleteRole', docName, id, usage }, capture(() => SET.deleteRole(clone(docs[docName]), id, clone(usage)))));
      });
    });
    ROLE_IDS.forEach((id) => ['QA', '  מנהל  ', '', undefined].forEach((name) => {
      out.push(Object.assign({ fn: 'addRole', docName, id, name }, capture(() => SET.addRole(clone(docs[docName]), id, name))));
    }));
    POSITION_NAMES.forEach((name) => {
      out.push(Object.assign({ fn: 'addRole', docName, id: 'new_one', name }, capture(() => SET.addRole(clone(docs[docName]), 'new_one', name))));
      ['qa', 'dev', 'ops', 'nope'].forEach((id) => out.push(Object.assign({ fn: 'renameRole', docName, id, name }, capture(() => SET.renameRole(clone(docs[docName]), id, name)))));
    });
    [[], ['pos_taken000', 'qa']].forEach((alsoTaken) => {
      out.push(Object.assign({ fn: 'newPositionId', docName, alsoTaken }, seeded(seed++, () => SET.newPositionId(clone(docs[docName]), alsoTaken, Math.random))));
    });
    out.push(Object.assign({ fn: 'positionsOf', docName }, capture(() => SET.positionsOf(clone(docs[docName])))));
    out.push(Object.assign({ fn: 'positionsPath', docName }, capture(() => SET.positionsPath(clone(docs[docName])))));
    out.push(Object.assign({ fn: 'tagsOf', docName }, capture(() => SET.tagsOf(clone(docs[docName])))));
    out.push(Object.assign({ fn: 'getArchiveAfterDays', docName }, capture(() => SET.getArchiveAfterDays(clone(docs[docName])))));
    out.push(Object.assign({ fn: 'getRefreshSeconds', docName }, capture(() => SET.getRefreshSeconds(clone(docs[docName])))));
  });
  return out;
}

function paramCases() {
  const out = [];
  const values = [undefined, null, 0, -3, 1, 2, 4, 5, 6, 7.5, 30, 365, '7', true, [], {}];
  values.forEach((v) => {
    out.push(Object.assign({ fn: 'getArchiveAfterDays', input: v }, capture(() => SET.getArchiveAfterDays({ archiveAfterDays: v }))));
    out.push(Object.assign({ fn: 'getRefreshSeconds', input: v }, capture(() => SET.getRefreshSeconds({ refreshSeconds: v }))));
    values.forEach((w) => out.push(Object.assign({ fn: 'validateParams', archiveAfterDays: v, refreshSeconds: w }, capture(() => SET.validateParams({ archiveAfterDays: v, refreshSeconds: w })))));
  });
  out.push(Object.assign({ fn: 'ownerPath', productId: 'prd_aaaa0001', userId: 'usr_a' }, capture(() => SET.ownerPath('prd_aaaa0001', 'usr_a'))));
  [true, false, 1, 0, undefined].forEach((hidden) => out.push(Object.assign({ fn: 'ownerContent', hidden }, capture(() => SET.ownerContent(hidden)))));
  return out;
}

function usageCases(refs) {
  const out = [];
  const names = Object.keys(refs);
  const sources = {
    tpls: ['tplQa', 'tplHiddenStage', 'tplHiddenItem', 'tplDamaged', 'tplEmpty', 'tplNoStages'],
    vers: ['verTeam', 'verFields', 'verTeamArray', 'verTeamNull']
  };
  ['qa', 'dev', 'ops', 'dba', 'nope', ''].forEach((id) => {
    names.forEach((n) => out.push(Object.assign({ fn: 'docUsesRole', id, refName: n }, capture(() => SET.roleUsage(id, { versions: [clone(refs[n])] }).versions))));
    Object.keys(usersDocs).forEach((u) => out.push(Object.assign({ fn: 'roleUsage', id, usersName: u, templates: sources.tpls, versions: sources.vers }, capture(() => SET.roleUsage(id, { usersDoc: clone(usersDocs[u]), templates: sources.tpls.map((n) => clone(refs[n])), versions: sources.vers.map((n) => clone(refs[n])) })))));
    out.push(Object.assign({ fn: 'roleUsage', id, usersName: null, templates: [], versions: [] }, capture(() => SET.roleUsage(id, undefined))));
  });
  return out;
}

function main() {
  const docs = settingsDocs();
  const refs = referenceDocs();
  const cases = [].concat(listCases(docs), paramCases(), usageCases(refs));
  const head = '{"generatedBy":' + JSON.stringify('tools/parity/settingsCases.js (do not edit; re-run (TZ=Asia/Jerusalem) after any change to js/model/settings.js or js/core/team.js)') + ',\n"docs":' + JSON.stringify(docs) + ',\n"refs":' + JSON.stringify(refs) + ',\n"users":' + JSON.stringify(usersDocs);
  fs.writeFileSync(OUT, head + ',\n"cases":[\n' + cases.map((c) => JSON.stringify(c)).join(',\n') + '\n]}\n');
  console.log('settings.json: ' + cases.length + ' cases');
}

main();
