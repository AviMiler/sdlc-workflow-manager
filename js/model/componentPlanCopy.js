// Copying a deployment plan from another version (SPEC 5.13, pure): what a source version offers for a target plan (records matched by component, section and column id), the preview counts and notes, the new records (new ids, statuses reset, order continuing the target's), and applying them to a session ("הוספה" or "החלפה": the existing records are hidden, never deleted). Never writes to the source.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const IDS = isNode ? require('../core/ids.js') : root.VT.ids;
  const CL = isNode ? require('./componentLibrary.js') : root.VT.componentLibrary;
  const PL = isNode ? require('./componentPlan.js') : root.VT.componentPlan;

  /**
   * @typedef {{id:string, label:string, count:number}} SectionCount
   * @typedef {{total:number, sections:SectionCount[], skippedRecords:number, skippedCells:number, clearedPeople:number, damaged:number, removedInSource:number}} Preview
   * total: records that will be copied; skippedRecords: source records in a section the target plan does not define (or hides); skippedCells: cells in a column the target section does not define;
   * clearedPeople: responsible users who are not registered here (cleared); damaged: source records that could not be read; removedInSource: source records marked removed (not copied)
   * @typedef {{id:string, content:Object}} NewRecord
   * @typedef {{preview:Preview, adds:NewRecord[]}} CopyPlan
   */

  /** @param {Object} srcDoc a version document (any state) @param {string} cmpId @returns {number} the visible records the version holds for the plan component (0 when none or unreadable) */
  function sourceCount(srcDoc, cmpId) {
    try { return PL.records(srcDoc, cmpId).length; } catch (e) { return 0; }
  }

  /**
   * @param {Object} srcDoc the source version (read only) @param {Object} targetDoc the version being edited (its working copy: orders continue after the records already there)
   * @param {string} cmpId the plan component @param {Object} def its definition (sections and columns are matched by id) @param {(userId:string)=>boolean} knownUser true for a registered user
   * @param {()=>number} [rng] id randomness (tests)
   * @returns {CopyPlan} the preview and the records to add, per section in the source's order, numbered 1..n by their order
   */
  function plan(srcDoc, targetDoc, cmpId, def, knownUser, rng) {
    const live = {};
    CL.visibleSections(def).forEach((s) => { live[s.id] = { section: s, cols: {} }; PL.columnsOf(s).forEach((c) => { live[s.id].cols[c.key] = true; }); });
    const all = PL.records(srcDoc, cmpId, { includeHidden: true });
    const preview = { total: 0, sections: [], skippedRecords: 0, skippedCells: 0, clearedPeople: 0, damaged: PL.skippedCount(srcDoc, cmpId), removedInSource: all.filter((r) => r.hidden).length };
    const adds = [];
    const base = {};
    const counts = {};
    all.filter((r) => !r.hidden).forEach((r) => {
      const t = live[r.sectionId];
      if (!t) { preview.skippedRecords++; return; }
      const cells = {};
      Object.keys(r.cells).forEach((k) => { if (t.cols[k]) cells[k] = r.cells[k]; else preview.skippedCells++; });
      let responsible = r.responsible;
      if (responsible && !knownUser(responsible)) { responsible = null; preview.clearedPeople++; }
      if (base[r.sectionId] === undefined) base[r.sectionId] = PL.records(targetDoc, cmpId, { includeHidden: true, sectionId: r.sectionId }).reduce((m, x) => Math.max(m, x.order), 0);
      counts[r.sectionId] = (counts[r.sectionId] || 0) + 1;
      adds.push({ id: IDS.newId('rec', rng), content: { sectionId: r.sectionId, cells, responsible, status: {}, order: base[r.sectionId] + 10 * counts[r.sectionId], hidden: false } });
    });
    CL.visibleSections(def).forEach((s) => { if (counts[s.id]) preview.sections.push({ id: s.id, label: s.label, count: counts[s.id] }); });
    preview.total = adds.length;
    return { preview, adds };
  }

  /**
   * Puts the copy into a session (nothing is saved here): the new records, and for "replace" the existing visible records of the plan marked hidden (one never saved simply goes away).
   * @param {Object} session @param {string} cmpId @param {CopyPlan} copy @param {'append'|'replace'} mode @returns {{added:number, hidden:number}}
   */
  function apply(session, cmpId, copy, mode) {
    let hidden = 0;
    if (mode === 'replace') {
      PL.records(session.working, cmpId).forEach((r) => {
        const path = PL.PATH(cmpId, r.id);
        const saved = PL.records(session.base, cmpId, { includeHidden: true }).some((x) => x.id === r.id);
        if (!saved) session.discard(path);
        else session.set(path, Object.assign(PL.contentOf(session.get(path)), { hidden: true }));
        hidden++;
      });
    }
    copy.adds.forEach((n) => session.set(PL.PATH(cmpId, n.id), n.content));
    return { added: copy.adds.length, hidden };
  }

  const api = { sourceCount, plan, apply };
  const VT = (root.VT = root.VT || {});
  VT.componentPlanCopy = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
