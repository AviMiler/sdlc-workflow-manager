// Template risk rules for health (SPEC §6): loads templates/ once per load (storage lastModified cache) into a templateId -> rule index shared by the dashboard, my tasks, the palette and the version header; never throws, and anything unknown reads as the default rule.
(function (root) {
  'use strict';
  const VT = root.VT;

  /** One index per folder (store): the storage cache of templates/ and the rules read from it (templates.riskRuleIndex). */
  const memo = { store: null, cache: undefined, index: {} };

  /** @param {Object} ctx app context @returns {void} starts over when the folder (store) changed */
  function sameStore(ctx) {
    if (memo.store !== ctx.store) Object.assign(memo, { store: ctx.store, cache: undefined, index: {} });
  }

  /**
   * Reads templates/ (unchanged files are not re-read) and rebuilds the index. Never rejects: a failed read must never block a screen. Before the first good read every
   * template reads as the default; after one, a failed listing keeps the rules last read (a corrupt or missing single file always reads as the default).
   * @param {Object} ctx app context (ctx.store.loadTemplates) @returns {Promise<void>}
   */
  async function load(ctx) {
    sameStore(ctx);
    const store = ctx.store;
    if (!store || typeof store.loadTemplates !== 'function') return;
    try {
      const r = await store.loadTemplates(memo.cache);
      if (memo.store !== store) return; // the folder changed meanwhile
      Object.assign(memo, { cache: r.cache, index: VT.templates.riskRuleIndex(r.entries) });
    } catch (e) { /* the rules simply stay as they were (the default before any good read) */ }
  }

  /**
   * @param {Object} ctx app context @param {string|undefined} templateId the version's origin.templateId
   * @returns {{blocked:boolean, soonRules:{stage:string,days:number}[]}} the template's rule from the last load; the default for an unknown, hidden, deleted or unread template (a fresh object)
   */
  function ruleFor(ctx, templateId) {
    const index = memo.store === ctx.store ? memo.index : {};
    const known = typeof templateId === 'string' && Object.prototype.hasOwnProperty.call(index, templateId);
    return VT.compute.riskRuleOrDefault(known ? index[templateId] : undefined);
  }

  /** @param {Object} ctx @param {Object} doc version document @returns {{blocked:boolean, soonRules:{stage:string,days:number}[]}} the rule of the template the version was made from (origin.templateId) */
  const ruleOfDoc = (ctx, doc) => ruleFor(ctx, doc && doc.origin ? doc.origin.templateId : undefined);

  VT.ui = VT.ui || {};
  VT.ui.templateRiskRules = { load, ruleFor, ruleOfDoc };
})(window);
