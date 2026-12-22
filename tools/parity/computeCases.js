// Computed-state parity fixture generator (docs/MCP_PLAN.md §11 stage 1B): runs compute.js, the dependency rules of rules.js, the list text / my-tasks helpers of listTypes.js and sideLists.js, dashboard.js (rows, alerts, filter, my tasks) and versions.summarize over a fixed corpus of version documents at fixed moments, and writes input + JS result to server/tests/parity/compute.json. Usage: TZ=Asia/Jerusalem node tools/parity/computeCases.js
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(ROOT, 'server', 'tests', 'parity', 'compute.json');
const C = require(path.join(ROOT, 'js/model/compute.js'));
const R = require(path.join(ROOT, 'js/model/rules.js'));
const L = require(path.join(ROOT, 'js/model/listTypes.js'));
const SL = require(path.join(ROOT, 'js/model/sideLists.js'));
const D = require(path.join(ROOT, 'js/model/dashboard.js'));
const W = require(path.join(ROOT, 'js/model/dashboardViews.js'));
const S = require(path.join(ROOT, 'js/model/settings.js'));
const VA = require(path.join(ROOT, 'js/model/versionAccess.js'));
const T = require(path.join(ROOT, 'js/model/templates.js'));
const E = require(path.join(ROOT, 'js/core/elements.js'));
const { DANA, YOSI, T0, item, stage, makeVersionDoc } = require(path.join(ROOT, 'tests/helpers/fixtures.js'));

if (new Date('2026-12-19T22:30:00.000Z').getDate() !== 20) throw new Error('Run with TZ=Asia/Jerusalem (the C# tests run in that zone)');

const AVI = { id: 'usr_avi00001', name: 'אבי' };
const USERS = [DANA, YOSI, AVI];
const NOWS = ['2026-12-18T10:00:00.000Z', '2026-12-19T22:30:00.000Z', '2027-01-15T08:00:00.000Z'];
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const el = (content, at) => E.newElement(content, DANA, at || T0);

function capture(fn) {
  try {
    return { value: clone(fn()) };
  } catch (e) {
    return { throws: { name: e.name, message: e.message } };
  }
}

/** Sets an item's value element content. */
function withValue(it, content) {
  it.value = el(Object.assign({ data: {}, na: null }, content));
  return it;
}

const row = (data, over) => Object.assign(el({ hidden: false, order: 10, data }), over || {});

function richDoc() {
  const doc = makeVersionDoc();
  doc.id = 'ver_rich0001';
  doc.meta.name = el({ value: 'גירסה עשירה' });
  doc.meta.versionNumber = el({ value: '5.1.0' });
  doc.meta.tags = el({ value: ['tag_aaaaaaaa', 'tag_gone0000', 7] });
  doc.meta.notes = el({ value: 'הערה על Billing' });
  doc.meta.plannedRelease = el({ value: '2026-12-24' });
  const s1 = stage('stg_s1aaaaaa', 'פיתוח', [
    withValue(item('itm_task1111', 'task', 'Code Review', { requirement: 'block' }), { data: { done: true } }),
    withValue(item('itm_stat1111', 'status', 'מצב', { requirement: 'warn' }), { data: { status: 'blocked' } }),
    withValue(item('itm_text1111', 'text', 'Build', { requirement: 'warn', config: { pattern: '^[0-9]+$' } }), { data: { text: '123' } }),
    withValue(item('itm_appr1111', 'approval', 'אישור', { requirement: 'block' }), { data: { decision: 'rejected', comment: 'לא' } }),
    item('itm_head1111', 'heading', 'כותרת', { requirement: 'optional' }),
    withValue(item('itm_numb1111', 'number', 'כמות', { requirement: 'warn', config: { min: 1, max: 10 } }), { data: { number: 50 } }),
    withValue(item('itm_hide1111', 'textarea', 'מוסתר', { requirement: 'block', hidden: true }), { data: { text: 'x' } }),
    withValue(item('itm_selc1111', 'select', 'בחירה', { requirement: 'block', config: { options: [{ id: 'opt_a', label: 'A' }, { id: 'opt_b', label: 'B' }], doneOptions: ['opt_b'] } }), { data: { selected: 'opt_a' } })
  ], { order: 10, targetDate: '2026-12-10' });
  const s2 = stage('stg_s2bbbbbb', 'בדיקות', [
    withValue(item('itm_gono2222', 'gonogo', 'Go', { requirement: 'block', performers: ['qa', 'dba'] }), { entries: { qa: el({ data: { vote: 'go' } }), dba: el({ data: { vote: 'pending' } }) } }),
    withValue(item('itm_aall2222', 'approval', 'אישור כולם', { requirement: 'block', performers: ['qa', 'dev'], config: { approvalMode: 'all' } }), { entries: { qa: el({ data: { decision: 'approved' } }) } }),
    withValue(item('itm_chkl2222', 'checklist', 'בדיקות', { requirement: 'warn', config: { entries: [{ id: 'ent_a', label: 'א' }, { id: 'ent_b', label: 'ב' }, { id: 'ent_c', label: 'ג', hidden: true }] } }), { entries: { ent_a: el({ data: { checked: true } }) } }),
    withValue(item('itm_task2222', 'list_tasks', 'משימות', { requirement: 'warn', dependsOn: [{ itemId: 'itm_numb1111', mode: 'block' }, { itemId: 'itm_task1111', mode: 'block' }, { itemId: 'itm_gone0000', mode: 'warn' }] }), {
      entries: {
        row_aaaaaaa1: row({ title: 'לתקן באג', assignee: DANA.id, dueDate: '2026-12-15', status: 'open' }, { order: 20 }),
        row_aaaaaaa2: row({ title: 'סגור', assignee: DANA.id, dueDate: null, status: 'done' }, { order: 10 }),
        row_aaaaaaa3: row({ title: 'משימה ארוכה מאוד שהכותרת שלה עוברת את גבול הארבעים תווים', assignee: YOSI.id, dueDate: '2027-01-01', status: 'in_progress' }, { order: 30 }),
        row_aaaaaaa4: row({ title: 'מוסתרת', assignee: DANA.id, status: 'open' }, { hidden: true }),
        row_aaaaaaa5: row({ title: '   ', assignee: DANA.id, status: 'open' }),
        row_aaaaaaa6: row({ title: 'בלי תאריך', assignee: DANA.id, dueDate: '', status: 'in_progress' }, { order: 20, at: '2026-11-29T09:00:00.000Z' })
      }
    }),
    withValue(item('itm_risk2222', 'list_risks', 'סיכונים', { requirement: 'warn' }), {
      entries: { row_bbbbbbb1: row({ description: 'נפילה', severity: 'high', owner: YOSI.id, status: 'open' }), row_bbbbbbb2: row({ description: 'קטן', severity: 'low', owner: null, status: 'closed' }, { order: 5 }) }
    }),
    withValue(item('itm_mult2222', 'multiselect', 'רב', { requirement: 'optional', config: { options: [{ id: 'opt_a', label: 'A' }], min: 2 } }), { data: { selected: ['opt_a'] } }),
    withValue(item('itm_test2222', 'testResults', 'תוצאות', { requirement: 'warn', config: { maxFailed: 1 } }), { data: { total: 10, passed: 9, failed: 1 } }),
    withValue(item('itm_pers2222', 'person', 'אחראי', { requirement: 'warn' }), { data: { userId: AVI.id } }),
    withValue(item('itm_link2222', 'link', 'קישור', { requirement: 'optional' }), { data: { url: ' ' } }),
    withValue(item('itm_date2222', 'date', 'תאריך', { requirement: 'warn', allowNA: true }), { data: {}, na: { reason: 'לא נדרש' } }),
    withValue(item('itm_nana2222', 'status', 'NA לא מותר', { requirement: 'warn', allowNA: false }), { data: { status: 'blocked' }, na: { reason: 'סיבה' } }),
    withValue(item('itm_napo2222', 'status', 'NA מותר', { requirement: 'block', allowNA: true }), { data: { status: 'blocked' }, na: { reason: 'סיבה' } }),
    withValue(item('itm_dttm2222', 'datetime', 'מועד', { requirement: 'optional' }), { data: { datetime: '2026-12-20T10:00' } })
  ], { order: 20, targetDate: '2026-12-31', dependsOn: [{ stageId: 'stg_s1aaaaaa', mode: 'block' }, { stageId: 'stg_s3hidden', mode: 'block' }, { stageId: 'stg_nowhere0', mode: 'warn' }] });
  const s3 = stage('stg_s3hidden', 'מוסתר', [withValue(item('itm_hidst333', 'task', 'בשלב מוסתר', { requirement: 'block' }), { data: {} })], { order: 5, hidden: true });
  const s4 = stage('stg_s4dddddd', 'שחרור', [
    withValue(item('itm_tabl4444', 'list_table', 'טבלה', {
      requirement: 'block', config: {
        minRows: 2, allowNoContent: false,
        columns: [{ id: 'col_text', label: 'שם', kind: 'text' }, { id: 'col_sel', label: 'סוג', kind: 'select', options: [{ id: 'opt_x', label: 'איקס' }] }, { id: 'col_per', label: 'מי', kind: 'person' },
          { id: 'col_lnk', label: 'קישור', kind: 'link' }, { id: 'col_num', label: 'מספר', kind: 'number' }, { id: 'col_hid', label: 'מוסתרת', kind: 'date', hidden: true }]
      }
    }), {
      entries: {
        row_ccccccc1: row({ cells: { col_text: ' א ', col_sel: 'opt_x', col_per: DANA.id, col_lnk: { url: 'http://x', label: 'X' }, col_num: 4 } }),
        row_ccccccc2: row({ cells: { col_hid: '2026-01-01' } }),
        row_ccccccc3: row({ cells: { col_per: 'usr_unknown1', col_lnk: { url: 'http://y' }, col_sel: 'opt_none' } }, { order: 5 })
      }
    }),
    withValue(item('itm_runb4444', 'list_runbook', 'פריסה', { requirement: 'warn' }), {
      entries: {
        row_ddddddd1: row({ seq: 2, step: 'שני', performer: YOSI.id, plannedTime: '2026-12-20T10:00', actualTime: null, done: false, rollback: ' חזרה ' }),
        row_ddddddd2: row({ seq: 1, step: 'ראשון', performer: null, plannedTime: null, actualTime: '2026-12-19T09:00', done: true, rollback: '' }, { order: 50 })
      }
    }),
    withValue(item('itm_kvkv4444', 'list_kv', 'ערכים', { requirement: 'optional' }), { entries: { row_eeeeeee1: row({ key: 'גרסה', value: '1.2' }), row_eeeeeee2: row({ key: '', value: 'x' }) } }),
    withValue(item('itm_lnks4444', 'list_links', 'קישורים', { requirement: 'optional' }), { entries: { row_fffffff1: row({ url: 'http://a', label: 'א' }), row_fffffff2: row({ url: 'http://b', label: '' }) } }),
    withValue(item('itm_lchk4444', 'list_checklist', 'רשימה', { requirement: 'block', config: { minRows: 1, allowNoContent: true } }), { data: {}, noContent: { reason: 'אין' } }),
    withValue(item('itm_ltxt4444', 'list_text', 'טקסט', { requirement: 'warn', config: { minRows: 1, allowNoContent: true } }), { noContent: { reason: 'אין' }, entries: { row_ggggggg1: row({ text: 'שורה' }) } })
  ], { order: 30 });
  doc.stages = [s1, s2, s3, s4];
  doc.team = {
    'dev:usr_dana0001': el({ hidden: false }), 'qa:usr_yosi0001': el({ hidden: false }), 'qa:usr_avi00001': el({ hidden: true }), 'ops:usr_avi00001': el({ hidden: false }), 'bad key': el({ hidden: false })
  };
  doc.managers = { usr_dana0001: el({ hidden: false }), usr_avi00001: el({ hidden: true }) };
  doc.sideLists = {
    lst_shared01: Object.assign(el({ name: 'משותפת', type: 'list_tasks', config: {}, hidden: false, order: 20 }), { entries: { row_hhhhhhh1: row({ title: 'צד לדנה', assignee: DANA.id, dueDate: '2026-12-01', status: 'open' }), row_hhhhhhh2: row({ title: 'צד ליוסי', assignee: YOSI.id, status: 'open' }) } }),
    lst_danapers: Object.assign(el({ name: 'של דנה', type: 'list_tasks', config: {}, hidden: false, order: 10, owner: DANA.id }), { entries: { row_iiiiiii1: row({ title: 'אישי', assignee: DANA.id, status: 'open' }) } }),
    lst_yosipers: Object.assign(el({ name: 'של יוסי', type: 'list_tasks', config: {}, hidden: false, order: 10, owner: YOSI.id }), { entries: { row_jjjjjjj1: row({ title: 'אצל יוסי לדנה', assignee: DANA.id, status: 'open' }) } }),
    lst_hidden01: Object.assign(el({ name: 'מוסתרת', type: 'list_text', config: {}, hidden: true, order: 1 }), { entries: {} }),
    lst_badowner: el({ name: 'בעלים שבור', type: 'list_text', owner: '' }),
    not_a_list: el({ name: 'x', type: 'list_text' }),
    lst_badtype1: el({ name: 'y', type: 'nope' })
  };
  return doc;
}

function corpus() {
  const docs = {};
  const rich = richDoc();
  docs.rich = rich;
  docs.base = makeVersionDoc();
  const v = (name, mut) => { const d = clone(rich); d.id = 'ver_' + (name + '00000000').slice(0, 8); mut(d); docs[name] = d; };
  v('released', (d) => { d.meta.status.value = 'released'; });
  v('cancelled', (d) => { d.meta.status.value = 'cancelled'; });
  v('onhold', (d) => { d.meta.status.value = 'on_hold'; });
  v('pastdue', (d) => { d.meta.status.value = 'planning'; d.meta.plannedRelease.value = '2026-12-01'; });
  v('teambroken', (d) => { d.team = 'broken'; });
  v('allhidden', (d) => { d.stages.forEach((s) => { s.def.hidden = true; }); });
  v('nostages', (d) => { d.stages = []; d.team = {}; });
  v('soon', (d) => {
    d.meta.plannedRelease.value = '2026-12-21';
    d.stages.forEach((s) => s.items.forEach((i) => { if (i.value && i.value.data) { i.value.data = { status: 'done', done: true }; i.value.na = null; } }));
    d.stages[0].def.targetDate = '2027-02-01';
  });
  v('done', (d) => {
    d.stages = [stage('stg_onlyone1', 'יחיד', [withValue(item('itm_only1111', 'task', 'יחיד', { requirement: 'block' }), { data: { done: true } }), withValue(item('itm_opt11111', 'text', 'אופציונלי', { requirement: 'optional' }), {})], { order: 10 }),
      stage('stg_optonly1', 'רק אופציונלי', [withValue(item('itm_opt22222', 'text', 'אופציונלי', { requirement: 'optional' }), { data: { text: 'x' } })], { order: 20 })];
    d.team = { 'dev:usr_dana0001': el({ hidden: false }) };
  });
  v('ordering', (d) => {
    d.stages[0].def.order = 30; delete d.stages[1].def.order; d.stages[3].def.order = 30;
    d.stages[3].origin = { templateStageId: 'stg_s1aaaaaa' };
    d.origin.templateId = 'tpl_other001';
  });
  v('weird', (d) => { d.meta.plannedRelease.value = 20261224; d.meta.status.value = 'ready'; d.meta.notes.value = 0; d.meta.tags.value = 'x'; delete d.origin; });
  v('stafftask', (d) => {
    d.meta.productId.value = 'prd_b2b2b2b2';
    d.managers = { usr_yosi0001: el({ hidden: false }) };
    d.team = { 'qa:usr_dana0001': el({ hidden: false }), 'dba:usr_dana0001': el({ hidden: false }) };
    d.stages[1].items[0].value.entries = {};
  });
  v('heldlate', (d) => { d.meta.status.value = 'on_hold'; d.meta.plannedRelease.value = '2026-12-01'; });
  v('hidchk', (d) => { d.stages[1].items.find((i) => i.id === 'itm_chkl2222').value.entries = { ent_c: el({ data: { checked: true } }) }; });
  return docs;
}

/** Who can act, for the "unstaffed" cases: one active user, one not active, one hidden; an id that is not listed is not judged. */
const USERS_DOC = { users: { usr_dana0001: { status: 'active' }, usr_new00001: { status: 'rejected' }, usr_yosi0001: { status: 'pending' }, usr_avi00001: { status: 'active', hidden: true } } };
const IS_ACTIVE = require('../../js/model/users.js').activeCheck(USERS_DOC);

/** A one-stage version with `done` of `total` counted tasks done. */
function countedDoc(done, total) {
  const doc = makeVersionDoc();
  const items = [];
  for (let i = 0; i < total; i++) items.push(withValue(item('itm_' + String(i).padStart(8, '0'), 'task', 't', { requirement: 'warn' }), { data: { done: i < done } }));
  doc.stages = [stage('stg_onlyone1', 'יחיד', items, { order: 10 })];
  return doc;
}

const SETTINGS = {
  products: { list: [{ id: 'prd_a1b2c3d4', name: 'גבייה' }, { id: 'prd_b2b2b2b2', name: 'אשראי', hidden: true }] },
  tags: { list: [{ id: 'tag_aaaaaaaa', name: 'דחוף' }] },
  positions: { list: [{ id: 'dev', name: 'פיתוח' }, { id: 'qa', name: 'QA' }, { id: 'dba', name: 'DBA' }, { id: 'ops', name: 'תפעול' }] },
  owners: { 'prd_a1b2c3d4:usr_avi00001': el({ hidden: false }), 'prd_b2b2b2b2:usr_avi00001': el({ hidden: true }) }
};
const USER_NAMES = { usr_dana0001: 'דנה כהן', usr_yosi0001: 'יוסי לוי', usr_avi00001: 'אבי' };
const RISK_RULES = { tpl_test0001: { blocked: false, soonRules: [{ stage: 'last', days: 3 }, { stage: 'stg_s2bbbbbb', days: 10 }] }, tpl_other001: { blocked: true, soonRules: [], extra: 1 } };
const RULES = { none: undefined, valid: RISK_RULES.tpl_test0001, noBlock: { blocked: false, soonRules: [] }, invalid: { blocked: 'yes', soonRules: [] } };

const userName = (id) => (USER_NAMES[id] ? USER_NAMES[id] : id);
function rowCtx(viewer, staffing) {
  return {
    isActiveUser: staffing ? IS_ACTIVE : undefined,
    productName: (id) => S.productName(SETTINGS, id), tagName: (id) => S.tagName(SETTINGS, id), userName,
    riskRule: (templateId) => C.riskRuleOrDefault(Object.prototype.hasOwnProperty.call(RISK_RULES, templateId) ? RISK_RULES[templateId] : undefined),
    isMine: viewer ? (doc) => VA.isMine({ id: viewer }, doc) : undefined
  };
}

function docCases(docs) {
  const out = [];
  Object.keys(docs).forEach((name) => {
    const doc = docs[name];
    const push = (c, fn) => out.push(Object.assign(c, capture(fn)));
    push({ fn: 'visibleStageIds', docName: name }, () => C.visibleStages(doc).map((s) => s.id));
    push({ fn: 'versionProgress', docName: name }, () => C.versionProgress(doc));
    push({ fn: 'stageForNow', docName: name }, () => C.stageForNow(doc));
    push({ fn: 'stageDoneMap', docName: name }, () => C.stageDoneMap(doc));
    push({ fn: 'lastStageDone', docName: name }, () => C.lastStageDone(doc));
    push({ fn: 'assigneeIdsOf', docName: name }, () => D.buildDashboard([{ file: 'f.json', state: 'ok', doc }], rowCtx(null), NOWS[0]).rows.map((r) => r.assigneeIds)[0]);
    push({ fn: 'listTextOf', docName: name }, () => D.buildDashboard([{ file: 'f.json', state: 'ok', doc }], rowCtx(null), NOWS[0]).rows.map((r) => r.listText)[0]);
    [null, DANA.id, YOSI.id].forEach((viewer) => [false, true].forEach((includeHidden) =>
      push({ fn: 'sideLists', docName: name, viewer, includeHidden }, () => SL.list(doc, Object.assign({ includeHidden }, viewer ? { viewer } : {})).map((s) => ({ id: s.id, name: s.name, type: s.type, hidden: s.hidden, order: s.order, owner: s.owner })))));
    push({ fn: 'sideListsSkipped', docName: name }, () => SL.skippedCount(doc));
    NOWS.forEach((now) => {
      push({ fn: 'versionState', docName: name, now }, () => C.versionState(doc, now));
      push({ fn: 'alerts', docName: name, now }, () => D.alerts(doc, now));
      push({ fn: 'alerts', docName: name, now, staffing: true }, () => D.alerts(doc, now, IS_ACTIVE));
      Object.keys(RULES).forEach((rule) => push({ fn: 'healthOfDoc', docName: name, now, rule }, () => C.healthOfDoc(doc, now, RULES[rule])));
    });
    (doc.stages || []).forEach((s) => {
      push({ fn: 'stageState', docName: name, stageId: s.id }, () => C.stageState(s));
      push({ fn: 'stageProgress', docName: name, stageId: s.id }, () => C.stageProgress(s));
      push({ fn: 'stageTarget', docName: name, stageId: s.id }, () => C.stageTarget(s));
      push({ fn: 'stageDependencies', docName: name, stageId: s.id }, () => R.stageDependencies(doc, s.id));
      NOWS.forEach((now) => push({ fn: 'isStageOverdue', docName: name, stageId: s.id, now }, () => C.isStageOverdue(s, now)));
      s.items.forEach((i) => {
        push({ fn: 'item', docName: name, itemId: i.id }, () => ({
          complete: C.isItemComplete(i), blocked: C.isItemBlocked(i), filled: C.isItemFilled(i), counted: C.isCounted(i), validNA: C.hasValidNA(i), edit: R.itemEditState(doc, i.id)
        }));
        if (L.isList(i.def.type)) {
          push({ fn: 'csvValue', docName: name, itemId: i.id }, () => L.csvValue(i, { userName }));
          push({ fn: 'rowTitles', docName: name, itemId: i.id }, () => Object.keys(i.value.entries || {}).concat(['row_missing1']).map((r) => L.rowTitle(i, r)));
          USERS.forEach((u) => push({ fn: 'openTasksFor', docName: name, itemId: i.id, userId: u.id }, () => L.openTasksFor(i, u.id)));
        }
      });
    });
  });
  return out;
}

function healthCases() {
  const out = [];
  const vs = [
    { status: 'released' }, { status: 'cancelled', pastDue: true }, { status: 'on_hold', blockedCount: 3 }, { status: 'planning', pastDue: true }, { status: 'planning', overdueCount: 1 },
    { status: 'planning', blockedCount: 1 }, { status: 'planning', plannedRelease: '2026-12-20', lastStageDone: false }, { status: 'planning', plannedRelease: '2026-12-20', lastStageDone: true },
    { status: 'planning', plannedRelease: '2026-12-20' }, { status: 'planning', plannedRelease: '2026-12-27', stageDone: { last: false } }, { status: 'planning', plannedRelease: '2026-12-28', stageDone: { last: false } },
    { status: 'planning', plannedRelease: '2026-12-25', stageDone: { last: true, stg_s2bbbbbb: false } }, { status: 'planning', plannedRelease: '2026-12-15', stageDone: { last: false } },
    { status: 'planning', plannedRelease: 'bad', stageDone: { last: false } }, { status: 'ready', plannedRelease: '2026-12-21', stageDone: { last: 'no' }, lastStageDone: true },
    { status: 'planning', plannedRelease: '2026-12-21', stageDone: { stg_s2bbbbbb: false } }
  ];
  vs.forEach((v) => Object.keys(RULES).forEach((rule) => NOWS.slice(0, 2).forEach((now) => out.push(Object.assign({ fn: 'versionHealth', v, now, rule }, capture(() => C.versionHealth(v, now, RULES[rule])))))));
  ['planning', 'development', 'on_hold', 'released', 'cancelled', 'ready', '', null, 5].forEach((s) => out.push(Object.assign({ fn: 'lifecycle', status: s }, capture(() => ({ lifecycle: C.lifecycleOf(s), active: C.isActiveStatus(s) })))));
  NOWS.concat(['2026-03-27T22:30:00.000Z', '2026-10-24T21:30:00.000Z', '2026-12-20']).forEach((now) => out.push(Object.assign({ fn: 'todayStr', now }, capture(() => C.todayStr(now)))));
  [['2026-12-31', 1], ['2026-02-28', 1], ['2028-02-28', 1], ['2026-01-01', -1], ['2026-03-29', 60]].forEach(([d, n]) => out.push(Object.assign({ fn: 'addDays', date: d, days: n }, capture(() => C.addDays(d, n)))));
  [['2026-12-31', '2026-12-01'], ['2026-03-30', '2026-03-26'], ['2026-01-01', '2026-12-31']].forEach(([a, b]) => out.push(Object.assign({ fn: 'dayDiff', a, b }, capture(() => C.dayDiff(a, b)))));
  const tpl = (over) => Object.assign({ id: 'tpl_x0000001', def: el({ name: 't', hidden: false }) }, over);
  [tpl({ riskRule: el({ blocked: false, soonRules: [{ stage: 'last', days: 2 }] }) }), tpl({ def: el({ name: 't', hidden: true }), riskRule: el({ blocked: false, soonRules: [] }) }),
    tpl({}), tpl({ riskRule: [] }), tpl({ riskRule: el({ blocked: false, soonRules: [], soon: true }) }), null, 'x'].forEach((doc) =>
    out.push(Object.assign({ fn: 'riskRuleOf', doc }, capture(() => T.riskRuleOf(doc)))));
  return out;
}

function dashboardCases(docs) {
  const out = [];
  const entries = Object.keys(docs).map((name) => ({ file: name + '.json', state: 'ok', docName: name }));
  entries.push({ file: 'corrupt.json', state: 'corrupt', error: 'JSON parse failed: <engine message>' }, { file: 'newer.json', state: 'newer' }, { file: 'odd.json', state: 7 },
    { file: 'shape.json', state: 'ok', doc: { meta: {}, stages: [] } }, { file: 'noitems.json', state: 'ok', doc: { meta: clone(docs.base.meta), stages: [{ def: {} }] } }, null);
  const real = (list) => list.map((e) => (e && e.docName ? { file: e.file, state: e.state, doc: docs[e.docName] } : e));
  [[null, NOWS[1]], [DANA.id, NOWS[0]], [DANA.id, NOWS[1]], [DANA.id, NOWS[2]], [AVI.id, NOWS[1]]].forEach(([viewer, now]) => {
    const res = capture(() => {
      const b = D.buildDashboard(real(entries), rowCtx(viewer), now);
      return { rows: b.rows, warnings: b.warnings, docIds: b.docs.map((d) => d.id) };
    });
    out.push(Object.assign({ fn: 'buildDashboard', entries, viewer, now }, res));
    const built = D.buildDashboard(real(entries), rowCtx(viewer), now);
    const filters = [{}, { product: 'prd_a1b2c3d4' }, { product: 'prd_b2b2b2b2', view: 'mine' }, { view: 'mine' }, { view: 'mine', text: 'billing' }, { status: 'on_hold' }, { status: 'active', text: '  BILLING   ' },
      { text: 'גבייה 5.1' }, { text: 'שני ראשון' }, { text: 'אבי' }, { text: 'נוסף לא קיים' }, { text: 'דחוף' }];
    filters.forEach((f) => out.push(Object.assign({ fn: 'filterRows', viewer, now, filters: f }, capture(() => D.filterRows(built.rows, f, now).map((r) => r.file)))));
    out.push(Object.assign({ fn: 'views', viewer, now }, capture(() => built.rows.map((r) => ({ file: r.file, attention: W.needsAttention(r, now), week: W.inWeek(r, now) })))));
  });
  [[null, NOWS[1]], [DANA.id, NOWS[1]]].forEach(([viewer, now]) => out.push(Object.assign({ fn: 'buildDashboard', entries, viewer, now, staffing: true }, capture(() => {
    const b = D.buildDashboard(real(entries), rowCtx(viewer, true), now);
    return { rows: b.rows, warnings: b.warnings, docIds: b.docs.map((d) => d.id) };
  }))));
  [[199, 200], [200, 200], [1, 3]].forEach(([done, total]) => {
    const doc = countedDoc(done, total);
    out.push(Object.assign({ fn: 'inlineProgress', doc }, capture(() => C.versionProgress(doc))));
  });
  return out;
}

/** groupTasks of js/ui/myTasks.js (a UI file: copied here without the DOM). */
function groupTasks(split, tasks, now) {
  const byId = {};
  split.forEach((d) => { byId[d.doc.id] = d; });
  const groups = [];
  tasks.forEach((t) => {
    let g = groups.find((x) => x.id === t.versionId);
    if (!g) {
      const d = byId[t.versionId];
      const tid = d.doc && d.doc.origin ? d.doc.origin.templateId : undefined;
      const rule = C.riskRuleOrDefault(typeof tid === 'string' && Object.prototype.hasOwnProperty.call(RISK_RULES, tid) ? RISK_RULES[tid] : undefined);
      g = { id: t.versionId, file: d.file, name: t.versionName, versionNumber: d.doc.meta.versionNumber.value, plannedRelease: d.doc.meta.plannedRelease.value || '', health: C.healthOfDoc(d.doc, now, rule), tasks: [] };
      groups.push(g);
    }
    g.tasks.push(t);
  });
  return groups;
}

function myTaskCases(docs) {
  const out = [];
  const names = Object.keys(docs);
  const split = names.map((n) => ({ file: n + '.json', doc: docs[n] }));
  USERS.concat([{ id: '' }]).forEach((u) => ['all', 'current'].forEach((scope) => ['', 'prd_b2b2b2b2'].forEach((product) => NOWS.slice(0, 2).forEach((now) => {
    out.push(Object.assign({ fn: 'myTasks', docNames: names, userId: u.id, scope, product, now }, capture(() => {
      const tasks = D.myTasks(split.map((d) => d.doc), u, now, { settings: SETTINGS, scope, product });
      return groupTasks(split, tasks, now); // the groups hold every task in order (tasks come in document order)
    })));
  }))));
  USERS.forEach((u) => out.push(Object.assign({ fn: 'myTasks', docNames: names, userId: u.id, scope: 'all', product: '', now: NOWS[1], staffing: true }, capture(() =>
    groupTasks(split, D.myTasks(split.map((d) => d.doc), u, NOWS[1], { settings: SETTINGS, scope: 'all', product: '', isActiveUser: IS_ACTIVE }), NOWS[1])))));
  return out;
}

function main() {
  const docs = corpus();
  const env = { usersDoc: USERS_DOC, settings: SETTINGS, userNames: USER_NAMES, riskRules: RISK_RULES, rules: RULES, nows: NOWS };
  const cases = [].concat(docCases(docs), healthCases(), dashboardCases(docs), myTaskCases(docs));
  const head = '{"generatedBy":' + JSON.stringify('tools/parity/computeCases.js (do not edit; re-run with TZ=Asia/Jerusalem after any change to compute/rules/listTypes/sideLists/dashboard/dashboardViews/versions.summarize/team)') +
    ',\n"env":' + JSON.stringify(env) + ',\n"docs":' + JSON.stringify(docs);
  fs.writeFileSync(OUT, head + ',\n"cases":[\n' + cases.map((c) => JSON.stringify(c)).join(',\n') + '\n]}\n');
  console.log('compute.json: ' + cases.length + ' cases');
}

main();
