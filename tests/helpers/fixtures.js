// Shared test fixtures: actors, a hand-built schemaVersion 3 version document (fields carry performers, the version has a team), and small builders (no dependency on js/model).
'use strict';
const E = require('../../js/core/elements.js');

const DANA = { id: 'usr_dana0001', name: 'דנה כהן' };
const YOSI = { id: 'usr_yosi0001', name: 'יוסי לוי' };
const T0 = '2026-11-30T09:00:00.000Z';
const T1 = '2026-11-30T09:10:00.000Z';
const T2 = '2026-11-30T09:20:00.000Z';
const T3 = '2026-11-30T09:30:00.000Z';

const DISPLAY_ONLY = ['heading', 'info', 'embed'];

/** The performers a test field gets when the test names none: approvals belong to qa, go/no-go to qa + dba (counted per position), everything else to dev. */
const defaultPerformers = (type) => (type === 'approval' ? ['qa'] : type === 'gonogo' ? ['qa', 'dba'] : ['dev']);

/**
 * Builds an item with def element, its performers (`over.performers`: "all" or position ids; not a def key) and (unless display-only) an empty value element.
 * Display-only fields carry neither performers nor a value.
 */
function item(id, type, label, over, actor, now) {
  const rest = Object.assign({}, over || {});
  const performers = rest.performers !== undefined ? rest.performers : defaultPerformers(type);
  delete rest.performers;
  const def = Object.assign({ type, label, help: '', requirement: 'warn', allowNA: false, dueOffsetDays: null, dependsOn: [], order: 10, config: {}, hidden: false }, rest);
  const it = { id, origin: { templateItemId: id }, def: E.newElement(def, actor || DANA, now || T0) };
  if (DISPLAY_ONLY.indexOf(type) === -1) it.access = E.newElement({ performers }, actor || DANA, now || T0);
  if (DISPLAY_ONLY.indexOf(type) === -1) it.value = E.newElement({ data: {}, na: null, dueDate: null, assignee: null }, actor || DANA, now || T0);
  return it;
}

/** A stage (no stage-level list any more: a stage derives its positions from its fields). */
function stage(id, title, items, over) {
  const def = Object.assign({ title, order: 10, description: '', dependsOn: [], hidden: false }, over || {});
  return { id, origin: { templateStageId: id }, def: E.newElement(def, DANA, T0), items };
}

/** A small schemaVersion 3 version document: 2 stages, 5 items (dev / qa / qa+dba performers), an empty team. */
function makeVersionDoc() {
  const metaEl = (value) => E.newElement({ value }, DANA, T0);
  return {
    schemaVersion: 3,
    id: 'ver_test0001',
    origin: { templateId: 'tpl_test0001', templateRev: 1, createdAt: T0, createdBy: DANA },
    meta: {
      name: metaEl('גבייה 4.2'),
      versionNumber: metaEl('4.2.0'),
      productId: metaEl('prd_a1b2c3d4'),
      versionType: metaEl('minor'),
      plannedRelease: metaEl('2026-12-20'),
      releaseManager: metaEl(DANA.id),
      jiraLink: metaEl(''),
      notes: metaEl(''),
      status: metaEl('development')
    },
    rules: E.newElement({ releaseGate: 'warn', requireNoteOnOverride: true }, DANA, T0),
    stages: [
      stage('stg_aaaaaaaa', 'פיתוח', [
        item('itm_task0001', 'task', 'Code Review', { requirement: 'block' }),
        item('itm_text0001', 'text', 'Branch', { requirement: 'warn' }),
        item('itm_appr0001', 'approval', 'אישור QA', { requirement: 'block', config: { requireCommentOnReject: true } })
      ], { order: 10 }),
      stage('stg_bbbbbbbb', 'שחרור', [
        item('itm_gng00001', 'gonogo', 'Go/No-Go', { requirement: 'block', config: { rule: 'all' } }),
        item('itm_chk00001', 'checklist', 'Smoke', { requirement: 'warn', config: { entries: [{ id: 'ent_login001', label: 'כניסה' }, { id: 'ent_logs0001', label: 'לוגים' }] } })
      ], { order: 20, dependsOn: [{ stageId: 'stg_aaaaaaaa', mode: 'warn' }] })
    ],
    team: {}
  };
}

module.exports = { DANA, YOSI, T0, T1, T2, T3, item, stage, makeVersionDoc };
