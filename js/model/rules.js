// Enforcement rules (SPEC §5.5): defaults/validation, release gate, status-change check, stage and field dependencies.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const C = isNode ? require('./compute.js') : root.VT.compute;
  const P = isNode ? require('../core/paths.js') : root.VT.paths;
  const IDS = isNode ? require('../core/ids.js') : root.VT.ids;

  const GATES = ['enforce', 'warn', 'off'];
  const DEP_MODES = ['block', 'warn'];
  const DEFAULT_RULES = { releaseGate: 'warn', requireNoteOnOverride: true };

  /**
   * @typedef {{stageId:string, stageTitle:string, itemId:string, label:string, requirement:string}} GateEntry
   * @typedef {{mode:string, allowed:boolean, needsConfirm:boolean, blockers:GateEntry[], warnings:GateEntry[]}} GateResult
   */

  /** @param {{releaseGate?:string, requireNoteOnOverride?:*}} rules @returns {{ok:boolean, errors:string[]}} */
  function validateRules(rules) {
    const errors = [];
    if (GATES.indexOf(rules.releaseGate) === -1) errors.push('releaseGate must be one of ' + GATES.join('/'));
    if (typeof rules.requireNoteOnOverride !== 'boolean') errors.push('requireNoteOnOverride must be boolean');
    return { ok: errors.length === 0, errors };
  }

  /**
   * Release gate (move to "released"): looks at visible block/warn fields that are not complete.
   * enforce: block-level incomplete fields block, warn-level ones warn. warn: everything only warns. off: nothing.
   * @param {Object} doc version document (use session.working to see unsaved edits)
   * @returns {GateResult}
   */
  function releaseGate(doc) {
    const mode = (doc.rules && doc.rules.releaseGate) || DEFAULT_RULES.releaseGate;
    const res = { mode, allowed: true, needsConfirm: false, blockers: [], warnings: [] };
    if (mode === 'off') return res;
    C.visibleStages(doc).forEach((stage) => {
      (stage.items || []).filter(C.isCounted).forEach((item) => {
        if (C.isItemComplete(item)) return;
        const entry = { stageId: stage.id, stageTitle: stage.def.title, itemId: item.id, label: item.def.label, requirement: item.def.requirement };
        if (mode === 'enforce' && item.def.requirement === 'block') res.blockers.push(entry);
        else res.warnings.push(entry);
      });
    });
    res.allowed = res.blockers.length === 0;
    res.needsConfirm = res.allowed && res.warnings.length > 0;
    return res;
  }

  /**
   * Checks a status change. Only the move to "released" goes through the gate.
   * @param {Object} doc @param {string} newStatus @returns {GateResult}
   */
  function checkStatusChange(doc, newStatus) {
    if (newStatus !== 'released') return { mode: 'n/a', allowed: true, needsConfirm: false, blockers: [], warnings: [] };
    return releaseGate(doc);
  }

  /** A stage is "met" as a dependency when hidden, missing, without any required field, or done. */
  function stageMet(doc, stageId) {
    const s = P.findStage(doc, stageId);
    if (!s) return true;
    const state = C.stageState(s);
    if (state === 'hidden' || state === 'done') return true;
    return C.visibleValueItems(s).filter(C.isCounted).length === 0;
  }

  /** An item is "met" as a dependency when missing, hidden (itself or via its stage), or complete. */
  function itemMet(doc, itemId) {
    const f = P.findItem(doc, itemId);
    if (!f || f.item.def.hidden || f.stage.def.hidden) return true;
    return C.isItemComplete(f.item);
  }

  /**
   * Unmet stage dependencies of a stage. The details group has none and is never a dependency (such entries are ignored).
   * @param {Object} doc @param {string} stageId
   * @returns {{locked:boolean, blocks:{stageId:string,title:string,mode:string}[], warnings:{stageId:string,title:string,mode:string}[]}}
   */
  function stageDependencies(doc, stageId) {
    const stage = P.findStage(doc, stageId);
    const out = { locked: false, blocks: [], warnings: [] };
    if (!stage || IDS.isDetailsStage(stage)) return out;
    (stage.def.dependsOn || []).forEach((d) => {
      if (IDS.isDetailsStage(P.findStage(doc, d.stageId))) return;
      if (stageMet(doc, d.stageId)) return;
      const dep = P.findStage(doc, d.stageId);
      const entry = { stageId: d.stageId, title: dep ? dep.def.title : d.stageId, mode: d.mode };
      (d.mode === 'block' ? out.blocks : out.warnings).push(entry);
    });
    out.locked = out.blocks.length > 0;
    return out;
  }

  /**
   * Edit state of one field: its own field dependencies plus those inherited from its stage.
   * @param {Object} doc @param {string} itemId
   * @returns {{locked:boolean, blocks:Object[], warnings:Object[]}} entries have stageId (stage dep) or itemId (field dep)
   */
  function itemEditState(doc, itemId) {
    const f = P.findItem(doc, itemId);
    const out = { locked: false, blocks: [], warnings: [] };
    if (!f) return out;
    const sd = stageDependencies(doc, f.stage.id);
    out.blocks.push.apply(out.blocks, sd.blocks);
    out.warnings.push.apply(out.warnings, sd.warnings);
    (f.item.def.dependsOn || []).forEach((d) => {
      if (itemMet(doc, d.itemId)) return;
      const dep = P.findItem(doc, d.itemId);
      const entry = { itemId: d.itemId, label: dep ? dep.item.def.label : d.itemId, mode: d.mode };
      (d.mode === 'block' ? out.blocks : out.warnings).push(entry);
    });
    out.locked = out.blocks.length > 0;
    return out;
  }

  const api = { GATES, DEP_MODES, DEFAULT_RULES, validateRules, releaseGate, checkStatusChange, stageDependencies, itemEditState };
  const VT = (root.VT = root.VT || {});
  VT.rules = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
