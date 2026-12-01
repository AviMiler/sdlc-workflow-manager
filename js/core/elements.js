// Element model: the unit of editing and conflict (rev, by, at, note, 10-entry history) and its immutable change function.
(function (root) {
  'use strict';

  const HISTORY_LIMIT = 10;
  /** Keys that are element metadata, never content. "entries" holds separately versioned child elements. */
  const META_KEYS = ['rev', 'by', 'at', 'note', 'history'];

  /** @template T @param {T} value @returns {T} deep copy of JSON-compatible data */
  function deepClone(value) {
    return value === undefined ? value : JSON.parse(JSON.stringify(value));
  }

  /** @param {*} v @returns {*} v with object keys sorted recursively (for order-insensitive comparison) */
  function canonical(v) {
    if (Array.isArray(v)) return v.map(canonical);
    if (v && typeof v === 'object') {
      const out = {};
      Object.keys(v).sort().forEach((k) => { out[k] = canonical(v[k]); });
      return out;
    }
    return v;
  }

  /** @param {*} a @param {*} b @returns {boolean} deep equality, ignoring object key order */
  function contentEquals(a, b) {
    return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
  }

  /**
   * A new element at rev 1.
   * @param {Object} content element content (merged into the element)
   * @param {{id:string,name:string}} actor
   * @param {string} now ISO timestamp
   * @param {string} [note]
   * @returns {Object}
   */
  function newElement(content, actor, now, note) {
    return Object.assign({ rev: 1, by: { id: actor.id, name: actor.name }, at: now, note: note || '', history: [] }, deepClone(content));
  }

  /** @param {Object} el @returns {Object} the element's own content: everything but metadata and entries */
  function contentOf(el) {
    const out = {};
    Object.keys(el).forEach((k) => {
      if (META_KEYS.indexOf(k) === -1 && k !== 'entries') out[k] = deepClone(el[k]);
    });
    return out;
  }

  /**
   * Returns a new element with `content` applied: rev+1, new by/at/note, previous content pushed to history (max 10).
   * Child "entries" are carried over untouched. The input is not mutated.
   * @param {Object} el current element
   * @param {Object} content full replacement content (no metadata)
   * @param {{id:string,name:string}} actor
   * @param {string} now ISO timestamp
   * @param {string} [note]
   * @returns {Object}
   */
  function applyChange(el, content, actor, now, note) {
    const prev = { rev: el.rev, value: contentOf(el), by: el.by, at: el.at, note: el.note || '' };
    const next = Object.assign(
      { rev: el.rev + 1, by: { id: actor.id, name: actor.name }, at: now, note: note || '', history: [prev].concat(el.history || []).slice(0, HISTORY_LIMIT) },
      deepClone(content)
    );
    if (el.entries !== undefined) next.entries = deepClone(el.entries);
    return deepClone(next);
  }

  /** @param {{data?:Object, na?:Object|null, noContent?:Object|null}} content value-element content @returns {boolean} true if nothing was entered (an NA or "no content" mark counts as entered) */
  function isEmptyValueContent(content) {
    const data = content && content.data;
    const noData = !data || Object.keys(data).length === 0;
    return noData && !(content && content.na) && !(content && content.noContent);
  }

  const api = { HISTORY_LIMIT, META_KEYS, deepClone, contentEquals, newElement, contentOf, applyChange, isEmptyValueContent };
  const VT = (root.VT = root.VT || {});
  VT.elements = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
