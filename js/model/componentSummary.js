// The "סיכום" tab of a version (SPEC 5.13, pure): a snapshot computed on every render from the version, its component list and the library, never stored. The purpose, dates, notes and open risks of the version's general-info component (when it has one), and the counters of every plan component ("בוצע X מתוך Y" per environment, records per section).
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const VC = isNode ? require('./versionComponents.js') : root.VT.versionComponents;
  const CL = isNode ? require('./componentLibrary.js') : root.VT.componentLibrary;
  const PL = isNode ? require('./componentPlan.js') : root.VT.componentPlan;
  const CF = isNode ? require('./componentForm.js') : root.VT.componentForm;

  /**
   * @typedef {{cmpId:string, name:string, purpose:string, plannedRelease:string, stages:{id:string,title:string,date:string}[], notes:string, risks:{id:string,text:string,severity:string,owner:string|null}[]}} FormSummary
   * @typedef {{id:string, name:string, total:number, envs:{id:string,label:string,done:number,total:number}[], sections:{id:string,label:string,count:number}[]}} PlanSummary
   */

  /**
   * @param {Object} doc a version (the working copy) @param {Object} lib a Library @param {string[]} ownerIds the system owners of the version's product @param {(doc:Object)=>string[]} managersOf versionAccess.managersOf
   * @returns {{form:FormSummary|null, plans:PlanSummary[], unavailable:{id:string, name:string}[]}}
   *   form = the first visible general-info component of the version that can be read (null: that section is left out); plans = every plan component in tab order; unavailable = the components whose definition cannot be read (their kind is unknown)
   */
  function summarize(doc, lib, ownerIds, managersOf) {
    const tabs = VC.tabs(doc, lib);
    const formTab = tabs.find((t) => t.state === 'ok' && t.def.kind === 'form');
    let form = null;
    if (formTab) {
      const d = CF.detailsOf(doc, ownerIds, managersOf);
      const open = CF.openItems(doc, formTab.id);
      form = { cmpId: formTab.id, name: formTab.def.name, purpose: open.purpose, plannedRelease: d.plannedRelease, stages: d.stages, notes: d.notes, risks: open.risks };
    }
    const plans = [];
    const unavailable = [];
    tabs.forEach((t) => {
      if (t.state !== 'ok') { unavailable.push({ id: t.id, name: t.name || 'רכיב לא זמין' }); return; }
      if (t.def.kind !== 'plan') return;
      const sections = PL.sectionCounts(doc, t.id, t.def);
      plans.push({ id: t.id, name: t.def.name, total: sections.reduce((n, s) => n + s.count, 0), envs: PL.progress(doc, t.id, t.def, lib.environments || []), sections });
    });
    return { form, plans, unavailable };
  }

  const api = { summarize };
  const VT = (root.VT = root.VT || {});
  VT.componentSummary = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
