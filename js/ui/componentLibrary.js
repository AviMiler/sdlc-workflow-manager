// Component library loader (SPEC 5.13): reads components/ (the component files and environments.json) and templates/ once per load (storage lastModified cache) into the library shared by the library screen, the template card, the team notebook and the archive sweep (its snapshot); never throws.
(function (root) {
  'use strict';
  const VT = root.VT;
  const CL = VT.componentLibrary;
  const VC = VT.versionComponents;

  const EMPTY = () => ({ components: {}, environments: [] });
  /** One library per folder (store): the storage caches of components/ and templates/, the library read from them, the template entries and the raw environments file. */
  const memo = { store: null, cache: undefined, tplCache: undefined, lib: EMPTY(), templates: [], envDoc: null, loaded: false };

  function sameStore(ctx) {
    if (memo.store !== ctx.store) Object.assign(memo, { store: ctx.store, cache: undefined, tplCache: undefined, lib: EMPTY(), templates: [], envDoc: null, loaded: false });
  }

  /**
   * Reads components/ and templates/ (unchanged files are not re-read). Never rejects: a failed listing keeps what was read last (an empty library before any good read).
   * @param {Object} ctx app context (ctx.store) @returns {Promise<Object>} the Library (componentLibrary.fromEntries)
   */
  async function load(ctx) {
    sameStore(ctx);
    const store = ctx.store;
    if (!store || typeof store.loadDir !== 'function') return memo.lib;
    try {
      const [c, t] = await Promise.all([store.loadDir(CL.DIR, memo.cache), typeof store.loadTemplates === 'function' ? store.loadTemplates(memo.tplCache) : Promise.resolve(null)]);
      if (memo.store !== store) return memo.lib; // the folder changed meanwhile
      const env = c.entries.find((e) => e.file === CL.ENV_FILE);
      Object.assign(memo, { cache: c.cache, lib: CL.fromEntries(c.entries), envDoc: env && env.state === 'ok' ? env.doc : null, loaded: true });
      if (t) Object.assign(memo, { tplCache: t.cache, templates: t.entries });
    } catch (e) { /* the library stays as it was read last */ }
    return memo.lib;
  }

  /** @param {Object} ctx @returns {Object} the library of the last load for this folder (empty before one) */
  const get = (ctx) => (memo.store === ctx.store ? memo.lib : EMPTY());

  /** @param {string} id a cmp_ id @returns {string} the component's name from the last load ('' when unknown) */
  function nameOf(id) {
    const e = CL.entryOf(memo.lib, id);
    return e && e.state === 'ok' ? e.def.name : e && e.name ? e.name : '';
  }

  /** @param {Object} ctx @param {string} templateId @returns {string[]} the visible components of a visible template, in its order ([] for an unknown, hidden or unread template) */
  function templateIds(ctx, templateId) {
    if (memo.store !== ctx.store) return [];
    const e = memo.templates.find((x) => x && x.state === 'ok' && x.doc && x.doc.id === templateId);
    return e && !(e.doc.def && e.doc.def.hidden) ? VC.idsOf(e.doc) : [];
  }

  /** @param {Object} ctx @param {string} componentId @returns {number} visible templates that carry the component */
  const templateUseCount = (ctx, componentId) => (memo.store === ctx.store ? CL.templateUseCount(memo.templates, componentId) : 0);

  /** @param {Object} ctx @returns {Object|null} components/environments.json as read last (null when it does not exist or could not be read) */
  const environmentsDoc = (ctx) => (memo.store === ctx.store ? memo.envDoc : null);

  /**
   * The snapshot an archived copy keeps (archive.archiveVersion opts.snapshotFor): the version's visible components and the environments, from the last load.
   * @param {Object} ctx @param {Object} doc the version being archived @returns {Object|null} null when the version has no component or the library was never read
   */
  function snapshotFor(ctx, doc) {
    if (memo.store !== ctx.store || !memo.loaded) return null;
    return CL.snapshotOf(VC.entries(doc).map((x) => x.id), memo.lib, ctx.now());
  }

  VT.ui = VT.ui || {};
  VT.ui.componentLibrary = { load, get, nameOf, templateIds, templateUseCount, environmentsDoc, snapshotFor };
})(window);
