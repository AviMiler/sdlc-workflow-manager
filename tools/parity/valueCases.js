// Field-filling parity fixture generator (docs/MCP_STAGE3_PLAN.md §4): runs mergeData, valueProblem, applyDecision (over a real editing session, with the team in every state), the list-row writers of listTypes.js (newRow with a recorded random source, editRow, rowContent, nextOrder, localNow) and urls.isWebUrl over fixed cases and writes input + JS result to server/tests/parity/values.json. Usage: TZ=Asia/Jerusalem node tools/parity/valueCases.js
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(ROOT, 'server', 'tests', 'parity', 'values.json');
const VE = require(path.join(ROOT, 'js/model/versionEdit.js'));
const F = require(path.join(ROOT, 'js/model/fieldTypes.js'));
const V = require(path.join(ROOT, 'js/model/versions.js'));
const L = require(path.join(ROOT, 'js/model/listTypes.js'));
const S = require(path.join(ROOT, 'js/core/session.js'));
const E = require(path.join(ROOT, 'js/core/elements.js'));
const U = require(path.join(ROOT, 'js/core/urls.js'));
const { DANA, T0, T1, item, stage, makeVersionDoc } = require(path.join(ROOT, 'tests/helpers/fixtures.js'));

if (new Date('2026-12-19T22:30:00.000Z').getDate() !== 20) throw new Error('Run with TZ=Asia/Jerusalem (the C# tests run in that zone)');

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const el = (content, at) => E.newElement(content, DANA, at || T0);

function capture(fn) {
  try {
    return { value: clone(fn()) };
  } catch (e) {
    return { throws: { name: e.name, message: e.message } };
  }
}

/** Runs fn with Math.random replaced by a recorded deterministic source (listTypes.newRow draws its id from it). */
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

// ---------- mergeData ----------

function mergeCases() {
  const datas = [undefined, {}, { text: 'a' }, { a: 1, b: 2, c: [1] }, { done: true }, { selected: ['x', 'y'] }, { 10: 'x', b: 1 }];
  const partials = [{}, { text: 'b' }, { text: '' }, { text: null }, { b: 5, d: 4 }, { c: [] }, { c: [2] }, { done: false }, { n: 0 }, { selected: [] }, { z: undefined }, { 2: 'two', a: 0 }];
  const out = [];
  datas.forEach((data) => partials.forEach((partial) => out.push(Object.assign({ fn: 'mergeData', data, partial }, capture(() => VE.mergeData(clone(data), clone(partial)))))));
  return out;
}

// ---------- valueProblem ----------

function problemCases() {
  const out = [];
  const add = (type, config, value) => {
    const it = { def: { type, config }, value };
    out.push(Object.assign({ fn: 'valueProblem', item: it }, capture(() => F.valueProblem(clone(it)))));
  };
  ['', '^[A-Z]+$', '\\d{3}', '^v[0-9.]+$', '(', '[', '(?:ab)+', '^x$|^y$'].forEach((pattern) => ['', ' ', 'ABC', 'abc', '123', 'v1.2', 'xy', 'ababab', 'x'].forEach((text) => add('text', { pattern }, { data: { text } })));
  add('text', {}, { data: { text: 'anything' } });
  add('text', undefined, { data: { text: 'anything' } });
  add('text', { pattern: '^a$' }, undefined);
  add('text', { pattern: '^a$' }, { data: {} });
  add('text', { pattern: '^a$' }, { data: { text: 5 } });
  const cfgs = [{}, { min: 1 }, { max: 5 }, { min: 1, max: 5 }, { mustEqual: 3 }, { min: 1, max: 5, mustEqual: 3 }, { min: null, max: null, mustEqual: null }, { min: 0.5, max: 2.5 }, { min: 5, max: 1 }, { mustEqual: 0 }, { min: '1' }, { max: 1e21 }];
  [0, 1, 3, 5, 6, -1, 2.5, 0.5, 1e21, 1e-7, 100, '5', null, true].forEach((number) => cfgs.forEach((cfg) => add('number', cfg, { data: { number } })));
  add('number', { min: 1 }, undefined);
  add('number', { min: 1 }, { data: {} });
  add('number', undefined, { data: { number: 4 } });
  ['task', 'status', 'textarea', 'date', 'select', 'link', 'testResults', 'approval', 'list_text'].forEach((type) => add(type, { min: 1, max: 2, pattern: 'x' }, { data: { number: 99, text: 'zzz' } }));
  return out;
}

// ---------- applyDecision ----------

const TEAM = { 'qa:usr_qa000001': el({ hidden: false }), 'qa:usr_both0001': el({ hidden: false }), 'dev:usr_dev00001': el({ hidden: false }), 'dev:usr_both0001': el({ hidden: true }) };

function decisionDoc(variant) {
  const doc = makeVersionDoc();
  doc.team = clone(TEAM);
  const stageDef = doc.stages[0];
  const mk = (id, type, over, cfg) => item(id, type, id, Object.assign({ config: cfg || {} }, over || {}));
  stageDef.items = [
    mk('itm_anyqa001', 'approval', { performers: ['qa'] }, { requireCommentOnReject: true }),
    mk('itm_anyfree1', 'approval', { performers: ['qa'] }, { requireCommentOnReject: false }),
    mk('itm_anyall01', 'approval', { performers: 'all' }, { requireCommentOnReject: true }),
    mk('itm_anyops01', 'approval', { performers: ['ops'] }, {}),
    mk('itm_anymix01', 'approval', { performers: ['ops', 'qa'] }, {}),
    mk('itm_all00001', 'approval', { performers: ['qa', 'dev'] }, { approvalMode: 'all', requireCommentOnReject: true }),
    mk('itm_allops01', 'approval', { performers: ['qa', 'ops'] }, { approvalMode: 'all' }),
    mk('itm_gng00001', 'gonogo', { performers: ['qa', 'dev', 'ops'] }, { rule: 'all' }),
    mk('itm_bad00001', 'approval', { performers: 'oops' }, {}),
    mk('itm_text0001', 'text', { performers: ['dev'] }, {})
  ];
  if (variant === 'noteam') doc.team = {};
  if (variant === 'noaccess') delete stageDef.items[0].access;
  if (variant === 'damagedteam') doc.team = { 'bad key': el({ hidden: false }), 'qa:usr_qa000001': 5 };
  return doc;
}

function decisionCases() {
  const out = [];
  const users = ['usr_qa000001', 'usr_dev00001', 'usr_both0001', 'usr_none0001'];
  const itemIds = ['itm_anyqa001', 'itm_anyfree1', 'itm_anyall01', 'itm_anyops01', 'itm_anymix01', 'itm_all00001', 'itm_allops01', 'itm_gng00001', 'itm_bad00001', 'itm_text0001', 'itm_nothere01'];
  const approvals = [{ decision: 'approved' }, { decision: 'approved', comment: 'ok' }, { decision: 'rejected' }, { decision: 'rejected', comment: '  ' }, { decision: 'rejected', comment: 'bug' }, { decision: 'pending', comment: '' }, { decision: 'maybe' }, {}];
  const votes = [{ vote: 'go' }, { vote: 'no_go', comment: 'risk' }, { vote: 'pending' }, { vote: 'abstain' }];
  const keys = [undefined, 'qa', 'dev', 'ops', 'nope'];
  ['team', 'noteam', 'damagedteam'].forEach((variant) => {
    itemIds.forEach((itemId) => users.forEach((userId) => {
      const inputs = [];
      keys.forEach((entryKey) => approvals.concat(votes).forEach((i) => inputs.push(Object.assign({ entryKey }, i))));
      // every combination for the first user, every fifth for the others (the refusal checks come before the decision's own checks) (the case count stays reviewable)
      (userId === users[0] ? inputs : inputs.filter((x, k) => k % 5 === 0)).forEach((input) => {
        out.push(Object.assign({ fn: 'applyDecision', variant, itemId, userId, input }, capture(() => {
          const session = S.createSession(decisionDoc(variant), { actor: { id: userId, name: 'x' }, now: () => T1 });
          const result = V.applyDecision(session, itemId, { id: userId }, clone(input));
          return { result, dirty: session.dirty };
        })));
      });
    }));
  });
  // a decision written over an existing one (patch keeps na / noContent, a slot entry keeps its meta)
  const doc = decisionDoc('team');
  doc.stages[0].items[0].value = el({ data: { decision: 'approved', comment: 'old' }, na: { reason: 'x' } });
  doc.stages[0].items[5].value = el({ data: {}, na: null }, T0);
  doc.stages[0].items[5].value.entries = { qa: el({ data: { decision: 'rejected', comment: 'no' } }) };
  out.push(Object.assign({ fn: 'applyDecisionOver', userId: 'usr_qa000001', itemId: 'itm_anyqa001', input: { decision: 'pending', comment: '' }, doc }, capture(() => {
    const session = S.createSession(clone(doc), { actor: { id: 'usr_qa000001', name: 'x' }, now: () => T1 });
    const result = V.applyDecision(session, 'itm_anyqa001', { id: 'usr_qa000001' }, { decision: 'pending', comment: '' });
    return { result, dirty: session.dirty, working: session.working.stages[0].items[0].value };
  })));
  out.push(Object.assign({ fn: 'applyDecisionOver', userId: 'usr_qa000001', itemId: 'itm_all00001', input: { entryKey: 'qa', decision: 'approved', comment: 'fixed' }, doc }, capture(() => {
    const session = S.createSession(clone(doc), { actor: { id: 'usr_qa000001', name: 'x' }, now: () => T1 });
    const result = V.applyDecision(session, 'itm_all00001', { id: 'usr_qa000001' }, { entryKey: 'qa', decision: 'approved', comment: 'fixed' });
    return { result, dirty: session.dirty, working: session.working.stages[0].items[5].value };
  })));
  return out;
}

// ---------- list rows ----------

const COLS = [{ id: 'col_text0001', label: 'שם', kind: 'text' }, { id: 'col_num00001', label: 'מספר', kind: 'number' }, { id: 'col_date0001', label: 'תאריך', kind: 'date' },
  { id: 'col_sel00001', label: 'בחירה', kind: 'select', options: [{ id: 'opt_a0000001', label: 'A' }, { id: 'opt_b0000001', label: 'B', hidden: true }] }, { id: 'col_per00001', label: 'אחראי', kind: 'person' },
  { id: 'col_link0001', label: 'קישור', kind: 'link' }, { id: 'col_hide0001', label: 'מוסתר', kind: 'text', hidden: true }];
const TYPE_CFG = { list_table: { minRows: 1, allowNoContent: false, columns: COLS }, list_checklist: {}, list_links: {}, list_text: {}, list_tasks: {}, list_runbook: {}, list_kv: {}, list_risks: {} };
const EXISTING = {
  list_runbook: { row_aaaaaaa1: el({ hidden: false, order: 10, data: { seq: 3, step: 'a', done: false } }), row_aaaaaaa2: el({ hidden: true, order: 40, data: { seq: 7, step: 'b' } }), row_aaaaaaa3: el({ hidden: false, order: 20, data: { seq: 'x' } }) },
  list_text: { row_aaaaaaa1: el({ hidden: false, order: 15, data: { text: 'a' } }), junk: 5, nothing: null },
  list_table: { row_aaaaaaa1: el({ hidden: false, order: 10, data: { cells: { col_text0001: 'x' } } }) }
};

function rowCases() {
  const out = [];
  let seed = 500;
  Object.keys(TYPE_CFG).forEach((type) => [undefined, {}, EXISTING[type]].forEach((entries, k) => {
    if (k === 2 && !entries) return;
    out.push(Object.assign({ fn: 'newRow', type, cfg: TYPE_CFG[type], entries }, seeded(seed++, () => L.newRow(type, clone(TYPE_CFG[type]), clone(entries)))));
  }));
  out.push(Object.assign({ fn: 'newRow', type: 'list_nope', cfg: {}, entries: {} }, seeded(seed++, () => L.newRow('list_nope', {}, {}))));
  [undefined, {}, { a: { order: 10 }, b: { order: 'x' }, c: null, d: { order: 25.5 }, e: { order: -5 } }, EXISTING.list_runbook].forEach((entries) => out.push(Object.assign({ fn: 'nextOrder', entries }, capture(() => L.nextOrder(clone(entries))))));
  Object.keys(EXISTING).forEach((k) => Object.keys(EXISTING[k]).filter((r) => EXISTING[k][r] && typeof EXISTING[k][r] === 'object').forEach((r) => out.push(Object.assign({ fn: 'rowContent', el: EXISTING[k][r] }, capture(() => L.rowContent(clone(EXISTING[k][r])))))));
  out.push(Object.assign({ fn: 'rowContent', el: { data: undefined } }, capture(() => L.rowContent({}))));

  const NOW = '2026-12-20T09:15';
  const edit = (type, data, key, value, cfg) => out.push(Object.assign({ fn: 'editRow', type, cfg: cfg || TYPE_CFG[type], data, key, cell: value, nowLocal: NOW }, capture(() => L.editRow(type, clone(cfg || TYPE_CFG[type]), clone(data), key, clone(value), NOW))));
  edit('list_checklist', { label: '', checked: false }, 'label', 'פריט');
  edit('list_checklist', { label: 'a', checked: false }, 'checked', true);
  edit('list_links', { url: '', label: '' }, 'url', 'https://x.example');
  edit('list_text', { text: '' }, 'text', 'שורה');
  edit('list_text', { text: 'a' }, 'extra', 5);
  edit('list_tasks', { title: '', assignee: null, dueDate: null, status: 'open' }, 'assignee', 'usr_dev00001');
  edit('list_tasks', { title: 't', assignee: 'x', dueDate: null, status: 'open' }, 'status', 'done');
  edit('list_tasks', { title: 't', assignee: 'x', dueDate: '2026-01-01', status: 'open' }, 'dueDate', null);
  edit('list_kv', { key: '', value: '' }, 'key', 'k');
  edit('list_risks', { description: '', severity: 'medium', owner: null, status: 'open' }, 'severity', 'high');
  const rb = { seq: 1, step: 's', performer: null, plannedTime: null, actualTime: null, done: false, rollback: '' };
  edit('list_runbook', rb, 'done', true);
  edit('list_runbook', Object.assign({}, rb, { actualTime: '2026-12-01T10:00' }), 'done', true);
  edit('list_runbook', Object.assign({}, rb, { actualTime: '  ' }), 'done', true);
  edit('list_runbook', Object.assign({}, rb, { done: true }), 'done', false);
  edit('list_runbook', rb, 'actualTime', '2026-12-02T08:30');
  edit('list_runbook', rb, 'seq', 4);
  edit('list_table', { cells: {} }, 'col_text0001', 'טקסט');
  edit('list_table', { cells: { col_text0001: 'x' } }, 'col_text0001', '  ');
  edit('list_table', { cells: { col_text0001: 'x' } }, 'col_text0001', null);
  edit('list_table', { cells: { col_text0001: 'x' } }, 'col_num00001', 5);
  edit('list_table', { cells: {} }, 'col_num00001', 0);
  edit('list_table', { cells: {} }, 'col_link0001', { url: '', label: '' });
  edit('list_table', { cells: {} }, 'col_link0001', { url: 'https://a.b', label: 'x' });
  edit('list_table', { cells: {} }, 'col_hide0001', 'hidden column still writes');
  edit('list_table', { cells: {} }, 'col_unknown1', 'x');
  edit('list_table', {}, 'col_text0001', 'x');
  edit('list_table', { cells: { a: 1 }, extra: true }, 'col_date0001', '2026-12-24');
  edit('list_nope', {}, 'a', 1, {});

  ['2026-12-20T09:15:00.000Z', '2026-12-19T22:30:00.000Z', '2026-07-01T12:00:00.000Z', '2026-03-26T23:59:59.999Z', '2026-03-27T00:00:00.000Z', '2026-10-24T22:30:00.000Z', '2027-01-01T00:00:00.000Z']
    .forEach((now) => out.push(Object.assign({ fn: 'localNow', now }, capture(() => L.localNow(now)))));
  return out;
}

function urlCases() {
  const urls = ['https://jira.example/EPIC-1', 'http://x', 'HTTP://UPPER.COM/a', ' https://a.b/c ', 'https://u:p@host/x', 'https://trusted.com@evil.com', 'ftp://x.y', 'javascript:alert(1)', '//host/x', 'https://', 'https:// a.b',
    'https://a b.c', 'M:\\drive\\path', '\\\\server\\share', 'https://host:8080/p?q=1#f', 'https://[::1]/x', 'https://exa mple.com', '', 'www.site.com', 'https://a.b\t', 'https://münchen.de/x', 'file:///c:/x'];
  return urls.map((url) => Object.assign({ fn: 'isWebUrl', url }, capture(() => U.isWebUrl(url))));
}

function main() {
  const cases = [].concat(mergeCases(), problemCases(), decisionCases(), rowCases(), urlCases());
  const head = '{"generatedBy":' + JSON.stringify('tools/parity/valueCases.js (do not edit; re-run (TZ=Asia/Jerusalem) after any change to versionEdit.mergeData, fieldTypes.valueProblem, versions.applyDecision, the row writers of listTypes.js or urls.isWebUrl)') + ',\n"docs":' + JSON.stringify({ 'decision-team': decisionDoc('team'), 'decision-noteam': decisionDoc('noteam'), 'decision-damagedteam': decisionDoc('damagedteam') });
  fs.writeFileSync(OUT, head + ',\n"cases":[\n' + cases.map((c) => JSON.stringify(c)).join(',\n') + '\n]}\n');
  console.log('values.json: ' + cases.length + ' cases');
}

main();
