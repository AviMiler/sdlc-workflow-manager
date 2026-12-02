// Shared test fixtures: actors, a hand-built version document, and small builders (no dependency on js/model).
'use strict';
const E = require('../../js/core/elements.js');
const S = require('../../js/core/schema.js');
const AL = require('../../js/core/accessLists.js');

const DANA = { id: 'usr_dana0001', name: 'דנה כהן' };
const YOSI = { id: 'usr_yosi0001', name: 'יוסי לוי' };
const T0 = '2026-11-30T09:00:00.000Z';
const T1 = '2026-11-30T09:10:00.000Z';
const T2 = '2026-11-30T09:20:00.000Z';
const T3 = '2026-11-30T09:30:00.000Z';

/** Builds an item with def element and (unless display-only) an empty value element. */
function item(id, type, label, over, actor, now) {
  const def = Object.assign(
    { type, label, help: '', requirement: 'warn', allowNA: false, ownerRole: 'dev', dueOffsetDays: null, dependsOn: [], order: 10, config: {}, hidden: false },
    over || {}
  );
  const it = { id, origin: { templateItemId: id }, def: E.newElement(def, actor || DANA, now || T0) };
  // lists as a template would have given them: the owner role is the responsible row, approval/go-no-go roles are the approvers
  if (AL.carriesAccess(it)) it.access = E.newElement(AL.legacyAccess(it, { isTemplate: true }), actor || DANA, now || T0);
  if (type !== 'heading' && type !== 'info' && type !== 'embed') it.value = E.newElement({ data: {}, na: null, dueDate: null, assignee: null }, actor || DANA, now || T0);
  return it;
}

function stage(id, title, items, over) {
  const def = Object.assign({ title, order: 10, ownerRole: 'dev', description: '', dependsOn: [], hidden: false }, over || {});
  return { id, origin: { templateStageId: id }, def: E.newElement(def, DANA, T0), access: E.newElement(AL.legacyAccess({ def }, { isStage: true }), DANA, T0), items };
}

/** A small schemaVersion 1 version document (the shape of files written before Layer B): 2 stages, 5 items, ownerRole / config.role / config.roles instead of access elements. */
function buildDoc() {
  const metaEl = (value) => E.newElement({ value }, DANA, T0);
  return {
    schemaVersion: 1,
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
        item('itm_appr0001', 'approval', 'אישור QA', { requirement: 'block', ownerRole: 'qa', config: { role: 'qa', requireCommentOnReject: true } })
      ], { order: 10 }),
      stage('stg_bbbbbbbb', 'שחרור', [
        item('itm_gng00001', 'gonogo', 'Go/No-Go', { requirement: 'block', ownerRole: 'release_manager', config: { roles: ['qa', 'dba'], rule: 'all' } }),
        item('itm_chk00001', 'checklist', 'Smoke', { requirement: 'warn', config: { entries: [{ id: 'ent_login001', label: 'כניסה' }, { id: 'ent_logs0001', label: 'לוגים' }] } })
      ], { order: 20, dependsOn: [{ stageId: 'stg_aaaaaaaa', mode: 'warn' }] })
    ]
  };
}

/** A real schemaVersion 1 file: no access elements at all. */
function makeV1VersionDoc() {
  const d = buildDoc();
  d.stages.forEach((st) => { delete st.access; st.items.forEach((i) => { delete i.access; }); });
  return d;
}

/** The same document as the app sees it after reading (schemaVersion 2 with access elements, via the real upgrade). */
function makeVersionDoc() {
  return S.upgradeStructure('versions/ver_test0001.json', makeV1VersionDoc());
}

/** A schemaVersion 2 document whose lists follow the owner roles (the stage/field role is the responsible row, approval and go/no-go roles are the approvers), as a version made from a template has them. */
function makeOwnedVersionDoc() {
  const d = buildDoc();
  d.schemaVersion = 2;
  return d;
}

module.exports = { DANA, YOSI, T0, T1, T2, T3, item, stage, makeV1VersionDoc, makeVersionDoc, makeOwnedVersionDoc };
