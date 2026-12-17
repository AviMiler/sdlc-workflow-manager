// The component list of a template or a version (SPEC 5.13, pure): `components.<cmp_id>` = element {order, hidden}, one element per component (parallel adds never conflict; removing = hidden, data kept). The version's tabs resolved against the library, what can be added in the notebook, the "new in the template" suggestion, the copy a new version gets, and the released/cancelled lock.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const E = isNode ? require('../core/elements.js') : root.VT.elements;
  const IDS = isNode ? require('../core/ids.js') : root.VT.ids;
  const CL = isNode ? require('./componentLibrary.js') : root.VT.componentLibrary;

  const isPlain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const LOCKED_STATUSES = ['released', 'cancelled'];

  /** @param {string} id @returns {string} the dirty path of a component on a template's or version's list */
  const PATH = (id) => 'component:' + id;

  /**
   * @typedef {{id:string, order:number, hidden:boolean, el:Object}} ListEntry
   * @typedef {{id:string, state:'ok'|'unavailable', def?:Object, why?:string, name?:string}} Tab state 'unavailable' = the definition could not be read (missing, damaged, newer schema, unknown kind)
   */

  /** @param {Object} doc @param {{includeHidden?:boolean}} [o] @returns {ListEntry[]} the list in tab order (order, creation time, id); damaged entries skipped */
  function entries(doc, o) {
    const m = doc && isPlain(doc.components) ? doc.components : {};
    return Object.keys(m).filter((id) => IDS.isId(id, 'cmp') && isPlain(m[id]))
      .map((id) => ({ id, order: typeof m[id].order === 'number' && isFinite(m[id].order) ? m[id].order : 0, hidden: m[id].hidden === true, el: m[id] }))
      .filter((x) => (o && o.includeHidden) || !x.hidden)
      .sort((a, b) => a.order - b.order || String(a.el.at || '').localeCompare(String(b.el.at || '')) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  /** @param {Object} doc @param {string} id @returns {boolean} the component is on the list (visible or removed) */
  const isListed = (doc, id) => !!doc && isPlain(doc.components) && isPlain(doc.components[id]);

  /** @param {Object} doc @returns {number} the next order: highest (removed ones too) + 10 */
  const nextOrder = (doc) => entries(doc, { includeHidden: true }).reduce((m, x) => Math.max(m, x.order), 0) + 10;

  /** @param {Object} doc a version @returns {boolean} released or cancelled: the components are read-only (owner decision מ12, also with enforcement off) */
  function isLocked(doc) {
    const s = doc && doc.meta && doc.meta.status ? doc.meta.status.value : '';
    return LOCKED_STATUSES.indexOf(s) !== -1;
  }

  /**
   * The notebook tabs of a version: every visible list entry whose component is not hidden in the library, in list order.
   * @param {Object} doc @param {Object} lib a Library (componentLibrary) @returns {Tab[]} a component hidden in the library has no tab; one that cannot be read has one, with a notice
   */
  function tabs(doc, lib) {
    const out = [];
    entries(doc).forEach((x) => {
      const e = CL.entryOf(lib, x.id);
      if (e && e.state === 'ok') { if (!e.def.hidden) out.push({ id: x.id, state: 'ok', def: e.def }); return; }
      out.push({ id: x.id, state: 'unavailable', why: e ? e.state : 'missing', name: e && e.name ? e.name : '' });
    });
    return out;
  }

  /** @param {Object} doc a version @param {Object} lib a Library @returns {boolean} a visible, readable general-info ("form") component is on the version's list (a version carries one: the summary tab reads it) */
  function hasForm(doc, lib) {
    return entries(doc).some((x) => { const e = CL.entryOf(lib, x.id); return !!e && e.state === 'ok' && !e.def.hidden && e.def.kind === 'form'; });
  }

  /**
   * What "הוספת רכיב" offers in a version: visible library components not shown in it (never listed, or removed earlier: adding again restores the data).
   * @param {Object} doc @param {Object} lib @param {string[]} templateIds the visible components of the version's template, in its order
   * @returns {{id:string, name:string, kind:string, fromTemplate:boolean, removed:boolean}[]} the template's components first (in its order), then the rest by name
   */
  function addable(doc, lib, templateIds) {
    const shown = {};
    entries(doc).forEach((x) => { shown[x.id] = true; });
    const tpl = templateIds || [];
    const out = CL.definitions(lib).filter((d) => !shown[d.id]).map((d) => ({ id: d.id, name: d.name, kind: d.kind, fromTemplate: tpl.indexOf(d.id) !== -1, removed: isListed(doc, d.id) }));
    return out.filter((x) => x.fromTemplate).sort((a, b) => tpl.indexOf(a.id) - tpl.indexOf(b.id)).concat(out.filter((x) => !x.fromTemplate));
  }

  /**
   * The "new in the template" suggestion (like pulling new fields): the first component of the template that the version has never had (a removed one is not offered again) and that the library shows; a second general-info component is never suggested.
   * @param {Object} doc @param {Object} lib @param {string[]} templateIds @param {string[]} [dismissed] ids the user put off in this page session @returns {{id:string, name:string}|null}
   */
  function suggestion(doc, lib, templateIds, dismissed) {
    const skip = dismissed || [];
    const formTaken = hasForm(doc, lib);
    for (const id of templateIds || []) {
      if (isListed(doc, id) || skip.indexOf(id) !== -1) continue;
      const e = CL.entryOf(lib, id);
      if (e && e.state === 'ok' && !e.def.hidden && !(formTaken && e.def.kind === 'form')) return { id, name: e.def.name };
    }
    return null;
  }

  /** @param {Object} tplDoc a template @returns {string[]} the ids of its visible components, in its order */
  const idsOf = (tplDoc) => entries(tplDoc).map((x) => x.id);

  /**
   * The list a new version (or a template copy) starts with: a copy of the source's visible entries (same order), each a new element by the creator.
   * @param {Object} srcDoc a template @param {{id:string,name:string}} actor @param {string} now @returns {Object<string,Object>} components map (empty when the source has none)
   */
  function copyList(srcDoc, actor, now) {
    const out = {};
    entries(srcDoc).forEach((x) => { out[x.id] = E.newElement({ order: x.order, hidden: false }, actor, now); });
    return out;
  }

  /** @param {Object} doc @returns {Object<string,{order:number,hidden:boolean}>} the content of every visible entry (what a new version must carry) */
  function visibleContent(doc) {
    const out = {};
    entries(doc).forEach((x) => { out[x.id] = { order: x.order, hidden: false }; });
    return out;
  }

  const api = { PATH, entries, isListed, nextOrder, isLocked, tabs, hasForm, addable, suggestion, idsOf, copyList, visibleContent };
  const VT = (root.VT = root.VT || {});
  VT.versionComponents = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
