// Computed state (SPEC §6): field complete/blocked/overdue, stage state, version progress and alerts, plus small date helpers. The details group ("פרטי גירסה") is left out of the progress percentage and the stage list, but its fields still raise blocked/overdue alerts.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const F = isNode ? require('./fieldTypes.js') : root.VT.fieldTypes;
  const L = isNode ? require('./listTypes.js') : root.VT.listTypes;
  const IDS = isNode ? require('../core/ids.js') : root.VT.ids;
  const TEAM = isNode ? require('../core/team.js') : root.VT.team;

  /**
   * @typedef {{id:string, def:Object, value?:Object}} Item
   * @typedef {{id:string, def:Object, items:Item[]}} Stage
   * @typedef {'hidden'|'done'|'blocked'|'in_progress'|'not_started'} StageState
   */

  /** @param {Date|string|number} now @returns {string} local calendar date "YYYY-MM-DD" */
  function todayStr(now) {
    const d = new Date(now);
    const p = (n) => (n < 10 ? '0' : '') + n;
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  /** @param {string} dateStr "YYYY-MM-DD" @param {number} days may be negative @returns {string} "YYYY-MM-DD" */
  function addDays(dateStr, days) {
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
  }

  /** @param {string} status @returns {boolean} active = anything but released/cancelled */
  function isActiveStatus(status) {
    return status !== 'released' && status !== 'cancelled';
  }

  /** @param {Item} item @returns {boolean} true if the item has a not-relevant mark with a non-blank reason that its def allows; never for a decision counted per position (go/no-go, approval of kind "all"): one position cannot clear the others */
  function hasValidNA(item) {
    if (TEAM.isSlotted(item)) return false;
    const na = item.value && item.value.na;
    return !!(na && typeof na.reason === 'string' && na.reason.trim() !== '' && item.def.allowNA);
  }

  /** @param {Item} item @returns {boolean} a dynamic list field marked "no content" with a reason, allowed by its config, with no counted row (FIELD_TYPES) */
  function hasValidNoContent(item) {
    return F.isList(item.def.type) && L.noContentValid(item);
  }

  /** @param {Item} item @returns {boolean} complete by type, NA with a reason (when allowNA), or a valid "no content" mark */
  function isItemComplete(item) {
    if (F.isDisplayOnly(item.def.type)) return false;
    return hasValidNA(item) || hasValidNoContent(item) || F.isComplete(item);
  }

  /** @param {Item} item @returns {boolean} blocked status, rejected approval or no_go vote (an NA mark clears it) */
  function isItemBlocked(item) {
    return !hasValidNA(item) && F.isBlocked(item);
  }

  /** @param {Item} item @returns {boolean} something was entered (or NA / "no content" marked) */
  function isItemFilled(item) {
    return !!(item.value && (item.value.na || item.value.noContent)) || F.isFilled(item);
  }

  /** @param {Item} item @param {Date|string|number} now @returns {boolean} has a dueDate before today and is not complete */
  function isItemOverdue(item, now) {
    const due = item.value && item.value.dueDate;
    return !!due && due < todayStr(now) && !isItemComplete(item);
  }

  /** @param {Item} item @returns {boolean} visible, has a value, and is block/warn (counts in stage-done and progress) */
  function isCounted(item) {
    return !item.def.hidden && !F.isDisplayOnly(item.def.type) && (item.def.requirement === 'block' || item.def.requirement === 'warn');
  }

  /** @param {Stage} stage @returns {boolean} */
  const isStageHidden = (stage) => !!stage.def.hidden;

  /** @param {Stage} stage @returns {Item[]} visible fields with a value (display-only types excluded) */
  function visibleValueItems(stage) {
    return (stage.items || []).filter((i) => !i.def.hidden && !F.isDisplayOnly(i.def.type));
  }

  /** @param {Object} doc @returns {Stage[]} non-hidden stages in stored order */
  function visibleStages(doc) {
    return (doc.stages || []).filter((s) => !isStageHidden(s));
  }

  /**
   * Stage state: hidden; done if every visible block/warn field is complete (and there is at least one);
   * blocked if any visible field is blocked; in_progress if anything is filled; else not_started.
   * @param {Stage} stage @returns {StageState}
   */
  function stageState(stage) {
    if (isStageHidden(stage)) return 'hidden';
    const items = visibleValueItems(stage);
    const counted = items.filter(isCounted);
    if (counted.length > 0 && counted.every(isItemComplete)) return 'done';
    if (items.some(isItemBlocked)) return 'blocked';
    if (items.some(isItemFilled)) return 'in_progress';
    return 'not_started';
  }

  /** @param {Stage[]} stages @returns {{done:number,total:number,percent:number}} share of visible block/warn fields completed in these stages */
  function progressOf(stages) {
    let done = 0;
    let total = 0;
    stages.forEach((s) => (s.items || []).filter(isCounted).forEach((i) => { total++; if (isItemComplete(i)) done++; }));
    return { done, total, percent: total === 0 ? 0 : Math.round((done / total) * 100) };
  }

  /** @param {Object} doc @returns {{done:number,total:number,percent:number}} share of visible block/warn fields completed over the ordinary stages (the details group is not counted) */
  function versionProgress(doc) {
    return progressOf(visibleStages(doc).filter((s) => !IDS.isDetailsStage(s)));
  }

  /** @param {Stage} stage @returns {{done:number,total:number,percent:number}} the same share for one stage, including the details group (its own count) */
  function stageProgress(stage) {
    return progressOf([stage]);
  }

  /**
   * Everything the dashboard needs about one version. `stages` lists the ordinary stages only; blocked/overdue fields of the details group are included in the item lists.
   * @param {Object} doc version document
   * @param {Date|string|number} now
   * @returns {{progress:Object, stages:{id:string,title:string,state:StageState}[], blockedItems:Object[], overdueItems:Object[], pastDue:boolean, hasAlert:boolean}}
   */
  function versionState(doc, now) {
    const blockedItems = [];
    const overdueItems = [];
    const stages = (doc.stages || []).map((s) => {
      const state = stageState(s);
      if (state !== 'hidden') {
        visibleValueItems(s).forEach((i) => {
          const ref = { stageId: s.id, itemId: i.id, label: i.def.label };
          if (isItemBlocked(i)) blockedItems.push(ref);
          if (isItemOverdue(i, now)) overdueItems.push(ref);
        });
      }
      return IDS.isDetailsStage(s) ? null : { id: s.id, title: s.def.title, state };
    }).filter(Boolean);
    const planned = doc.meta && doc.meta.plannedRelease && doc.meta.plannedRelease.value;
    const status = doc.meta && doc.meta.status && doc.meta.status.value;
    const pastDue = !!planned && planned < todayStr(now) && isActiveStatus(status);
    return {
      progress: versionProgress(doc), stages, blockedItems, overdueItems, pastDue,
      hasAlert: blockedItems.length > 0 || overdueItems.length > 0 || pastDue
    };
  }

  const api = {
    todayStr, addDays, isActiveStatus, hasValidNA, hasValidNoContent, isItemComplete, isItemBlocked, isItemFilled, isItemOverdue, isCounted,
    visibleStages, visibleValueItems, stageState, versionProgress, stageProgress, versionState
  };
  const VT = (root.VT = root.VT || {});
  VT.compute = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
