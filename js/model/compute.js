// Computed state (SPEC §6): field complete/blocked/overdue, stage state, version progress and alerts, stage-for-now and health (under the risk rule of the version's template: DEFAULT_RISK_RULE, MAX_SOON_DAYS, isRiskRule, riskRuleOrDefault), plus small date helpers.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const F = isNode ? require('./fieldTypes.js') : root.VT.fieldTypes;
  const L = isNode ? require('./listTypes.js') : root.VT.listTypes;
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

  /** @param {string} a "YYYY-MM-DD" @param {string} b "YYYY-MM-DD" @returns {number} whole calendar days from b to a (negative when a is earlier); UTC parse, so daylight saving never shifts it */
  function dayDiff(a, b) {
    const utc = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
    return Math.round((utc(a) - utc(b)) / 86400000);
  }

  /** @param {string} status @returns {boolean} active = anything but released/cancelled */
  function isActiveStatus(status) {
    return status !== 'released' && status !== 'cancelled';
  }

  /** The stored value that means "active" (SPEC 5.4: there is no manual planning/development/testing/ready status any more; those old values are all read as active). */
  const ACTIVE_VALUE = 'planning';

  /** @param {string} status stored meta.status value @returns {'active'|'on_hold'|'released'|'cancelled'} the lifecycle: any value but on_hold/released/cancelled (incl. the old planning/development/testing/ready and unknown ones) is active */
  function lifecycleOf(status) {
    return status === 'on_hold' || status === 'released' || status === 'cancelled' ? status : 'active';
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

  /** @param {Object} doc @returns {Stage[]} non-hidden stages sorted by def.order (stable: equal order keeps stored order, missing order sorts last; same rule as structure.js stagesOf, which cannot be required here: templates.js requires this file) */
  function visibleStages(doc) {
    const ord = (s) => (Number.isFinite(s.def.order) ? s.def.order : Infinity);
    return (doc.stages || []).filter((s) => !isStageHidden(s)).map((x, i) => ({ x, i }))
      .sort((a, b) => ord(a.x) - ord(b.x) || a.i - b.i).map((p) => p.x);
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

  /** @param {Object} doc @returns {{done:number,total:number,percent:number}} share of visible block/warn fields completed over the visible stages */
  function versionProgress(doc) {
    return progressOf(visibleStages(doc));
  }

  /** @param {Stage} stage @returns {{done:number,total:number,percent:number}} the same share for one stage */
  function stageProgress(stage) {
    return progressOf([stage]);
  }

  /**
   * Everything the dashboard needs about one version. `stages` lists every stage with its state.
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
      return { id: s.id, title: s.def.title, state };
    });
    const planned = doc.meta && doc.meta.plannedRelease && doc.meta.plannedRelease.value;
    const status = doc.meta && doc.meta.status && doc.meta.status.value;
    const pastDue = !!planned && planned < todayStr(now) && isActiveStatus(status);
    return {
      progress: versionProgress(doc), stages, blockedItems, overdueItems, pastDue,
      hasAlert: blockedItems.length > 0 || overdueItems.length > 0 || pastDue
    };
  }

  /**
   * The stage a version is "in" right now (visible stages only; hidden stages are skipped). A stage is passed when it is done, or when it has no
   * counted (block/warn) field at all, so an optional-only or empty stage never keeps a version in it. Current = the first stage not passed; when every stage is passed, the last one.
   * @param {{stages?:Stage[]}} doc version document
   * @returns {{id:string, title:string, index:number, total:number, allDone:boolean}|null} index is 1-based among the visible stages; null when there are none
   */
  function stageForNow(doc) {
    const stages = visibleStages(doc);
    if (!stages.length) return null;
    const passed = (s) => stageState(s) === 'done' || visibleValueItems(s).filter(isCounted).length === 0;
    const at = stages.findIndex((s) => !passed(s));
    const i = at === -1 ? stages.length - 1 : at;
    return { id: stages[i].id, title: stages[i].def.title, index: i + 1, total: stages.length, allDone: at === -1 };
  }

  /** @param {{stages?:Stage[]}} doc @returns {boolean} the last visible stage is passed (done, or without a counted field; false without visible stages): the "release soon" risk rule is met once it is */
  function lastStageDone(doc) {
    const stages = visibleStages(doc);
    const last = stages[stages.length - 1];
    return !!last && (stageState(last) === 'done' || visibleValueItems(last).filter(isCounted).length === 0); // like stageForNow: a stage without a counted field is passed
  }

  const HEALTH_SOON_DAYS = 7;
  const MAX_SOON_DAYS = 60;
  const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
  /** The risk rule of a template that has none (or an invalid one, or is hidden / deleted / unread): a blocked field, or a release within 7 days while the last stage is not done (SPEC 5.7). */
  const DEFAULT_RISK_RULE = Object.freeze({ blocked: true, soon: true, soonDays: HEALTH_SOON_DAYS });

  /** @param {*} rule @returns {boolean} exactly {blocked:boolean, soon:boolean, soonDays:integer 0-60}: no other keys, nothing missing */
  function isRiskRule(rule) {
    if (!rule || typeof rule !== 'object' || Array.isArray(rule)) return false;
    const keys = Object.keys(rule);
    if (keys.length !== 3 || !['blocked', 'soon', 'soonDays'].every((k) => keys.indexOf(k) !== -1)) return false;
    return typeof rule.blocked === 'boolean' && typeof rule.soon === 'boolean' && Number.isInteger(rule.soonDays) && rule.soonDays >= 0 && rule.soonDays <= MAX_SOON_DAYS;
  }

  /** @param {*} rule @returns {{blocked:boolean, soon:boolean, soonDays:number}} the rule when valid, else the default AS A WHOLE (a half-valid rule is never mixed with defaults) */
  const riskRuleOrDefault = (rule) => (isRiskRule(rule) ? { blocked: rule.blocked, soon: rule.soon, soonDays: rule.soonDays } : { blocked: DEFAULT_RISK_RULE.blocked, soon: DEFAULT_RISK_RULE.soon, soonDays: DEFAULT_RISK_RULE.soonDays });

  /**
   * Health of a version for the dashboard (SPEC 5.7): released/cancelled are neutral; on_hold; late (planned date passed or an overdue field); risk per the version's template rule
   * (a blocked field, which also covers a rejected approval and a no-go, and/or a release from today through today+soonDays while the last stage is not done); else ok.
   * @param {{status:string, plannedRelease?:string, pastDue?:boolean, blockedCount?:number, overdueCount?:number, lastStageDone?:boolean}} v lastStageDone: the last visible stage is done (the "soon" risk does not apply then)
   * @param {Date|string|number} now
   * @param {{blocked:boolean, soon:boolean, soonDays:number}} [rule] the risk rule of the version's template; undefined or invalid = DEFAULT_RISK_RULE
   * @returns {'released'|'cancelled'|'on_hold'|'late'|'risk'|'ok'}
   */
  function versionHealth(v, now, rule) {
    if (v.status === 'released' || v.status === 'cancelled') return v.status;
    if (v.status === 'on_hold') return 'on_hold';
    if (v.pastDue || (v.overdueCount || 0) > 0) return 'late';
    const r = riskRuleOrDefault(rule);
    const today = todayStr(now);
    const soon = r.soon && v.lastStageDone !== true && YMD_RE.test(v.plannedRelease || '') && v.plannedRelease >= today && v.plannedRelease <= addDays(today, r.soonDays);
    return (r.blocked && (v.blockedCount || 0) > 0) || soon ? 'risk' : 'ok';
  }

  /** @param {Object} doc version document @param {Date|string|number} now @param {{blocked:boolean, soon:boolean, soonDays:number}} [rule] the risk rule of the version's template @returns {'released'|'cancelled'|'on_hold'|'late'|'risk'|'ok'} versionHealth of the saved document */
  function healthOfDoc(doc, now, rule) {
    const st = versionState(doc, now);
    return versionHealth({
      status: doc.meta.status.value, plannedRelease: doc.meta.plannedRelease.value, pastDue: st.pastDue, blockedCount: st.blockedItems.length, overdueCount: st.overdueItems.length, lastStageDone: lastStageDone(doc)
    }, now, rule);
  }

  const api = {
    todayStr, addDays, dayDiff, isActiveStatus, ACTIVE_VALUE, lifecycleOf, lastStageDone, hasValidNA, hasValidNoContent, isItemComplete, isItemBlocked, isItemFilled, isItemOverdue, isCounted,
    visibleStages, visibleValueItems, stageState, versionProgress, stageProgress, versionState, stageForNow, versionHealth, healthOfDoc,
    DEFAULT_RISK_RULE, MAX_SOON_DAYS, isRiskRule, riskRuleOrDefault
  };
  const VT = (root.VT = root.VT || {});
  VT.compute = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
