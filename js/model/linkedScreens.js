// Linked screens of a version ("מסכים מקושרים", top-level linkedScreens map): ordering, hidden, new screens, validation, print list. Pure logic.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const E = isNode ? require('../core/elements.js') : root.VT.elements;
  const IDS = isNode ? require('../core/ids.js') : root.VT.ids;
  const U = isNode ? require('../core/urls.js') : root.VT.urls;

  /**
   * @typedef {{id:string, el:Object, name:string, url:string, hidden:boolean, order:number}} ScreenRow
   * A screen element's own content is {hidden:boolean, order:number, name:string, url:string}.
   */

  /** @param {string} id @returns {string} the dirty path of a screen */
  const PATH = (id) => 'screen:' + id;

  /** @param {Object} doc version document @returns {Object<string,Object>} the screens map (empty when the version has none yet) */
  function mapOf(doc) {
    const m = doc && doc.linkedScreens;
    return m && typeof m === 'object' && !Array.isArray(m) ? m : {};
  }

  /** A usable entry: a valid screen id (scr_ + 8 base36, the same rule as the dirty path) holding a plain object. Hand-edited junk is skipped, never thrown on. */
  const isSound = (m, id) => IDS.isId(id, 'scr') && !!m[id] && typeof m[id] === 'object' && !Array.isArray(m[id]);

  /** @param {Object} doc @returns {number} how many entries of linkedScreens are damaged (and therefore left out of every list) */
  function skippedCount(doc) {
    const m = mapOf(doc);
    return Object.keys(m).filter((id) => !isSound(m, id)).length;
  }

  /**
   * @param {Object} doc version document @param {{includeHidden?:boolean}} [o]
   * @returns {ScreenRow[]} screens sorted by order, then creation time (el.at), then id; damaged entries are left out (see skippedCount)
   */
  function list(doc, o) {
    const m = mapOf(doc);
    const includeHidden = !!(o && o.includeHidden);
    return Object.keys(m).filter((id) => isSound(m, id))
      .map((id) => ({ id, el: m[id], name: String(m[id].name || ''), url: String(m[id].url || ''), hidden: !!m[id].hidden, order: typeof m[id].order === 'number' ? m[id].order : 0 }))
      .filter((s) => includeHidden || !s.hidden)
      .sort((a, b) => a.order - b.order || String(a.el.at || '').localeCompare(String(b.el.at || '')) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  /** @param {Object} doc @returns {number} number of screens that are not hidden */
  const visibleCount = (doc) => list(doc).length;

  /** @param {Object} doc @returns {number} next free order: highest order (hidden screens included) + 10 */
  function nextOrder(doc) {
    return list(doc, { includeHidden: true }).reduce((mx, s) => Math.max(mx, s.order), 0) + 10;
  }

  /**
   * @param {Object} doc @param {{name:string, url:string}} input @param {() => number} [rng] injectable random source
   * @returns {{id:string, content:{hidden:boolean, order:number, name:string, url:string}}} a new screen, not yet stored
   */
  function newScreen(doc, input, rng) {
    return { id: IDS.newId('scr', rng), content: { hidden: false, order: nextOrder(doc), name: String(input.name || '').trim(), url: String(input.url || '').trim() } };
  }

  /** @param {Object} el a screen element @returns {{hidden:boolean, order:number, name:string, url:string}} its own content */
  function contentOf(el) {
    const c = E.contentOf(el);
    return { hidden: !!c.hidden, order: c.order, name: c.name, url: c.url };
  }

  /** @param {{name:string, url:string}} input @returns {string[]} Hebrew problems (empty = valid) */
  function validate(input) {
    const errors = [];
    if (String(input.name || '').trim() === '') errors.push('יש להזין שם למסך');
    if (!U.isWebUrl(input.url)) errors.push('כתובת חייבת להתחיל ב-http:// או https://');
    return errors;
  }

  /** @param {Object} doc @returns {{name:string, url:string}[]} visible screens in order, for the printout */
  const printList = (doc) => list(doc).map((s) => ({ name: s.name, url: s.url }));

  const api = { PATH, list, skippedCount, visibleCount, nextOrder, newScreen, contentOf, validate, printList };
  const VT = (root.VT = root.VT || {});
  VT.linkedScreens = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
