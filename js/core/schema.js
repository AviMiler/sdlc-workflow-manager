// File schema handling: schemaVersion check, classification of raw file text (ok / corrupt / newer), minimal shape validation per file kind.
(function (root) {
  'use strict';

  const CURRENT_SCHEMA_VERSION = 1;

  /** @param {*} v @returns {boolean} */
  function isObject(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }

  /**
   * Parses raw file text and decides whether the app may edit it.
   * ok = current schema; newer = schemaVersion above this code (open read-only); corrupt = unparsable or not a document.
   * @param {string} text
   * @returns {{state:'ok'|'corrupt'|'newer', doc?:Object, error?:string}}
   */
  function classify(text) {
    let doc;
    try {
      doc = JSON.parse(text);
    } catch (e) {
      return { state: 'corrupt', error: 'JSON parse failed: ' + (e && e.message ? e.message : e) };
    }
    if (!isObject(doc)) return { state: 'corrupt', error: 'File is not a JSON object' };
    if (typeof doc.schemaVersion !== 'number') return { state: 'corrupt', error: 'Missing numeric schemaVersion' };
    if (doc.schemaVersion > CURRENT_SCHEMA_VERSION) return { state: 'newer', doc };
    return { state: 'ok', doc };
  }

  const SHAPES = {
    version: (d, err) => {
      if (!isObject(d.meta)) err.push('meta must be an object');
      if (!isObject(d.rules)) err.push('rules must be an object');
      if (!Array.isArray(d.stages)) err.push('stages must be an array');
      if (typeof d.id !== 'string') err.push('id must be a string');
      if (d.linkedScreens !== undefined && !isObject(d.linkedScreens)) err.push('linkedScreens must be an object');
    },
    template: (d, err) => {
      if (typeof d.id !== 'string') err.push('id must be a string');
      if (typeof d.rev !== 'number') err.push('rev must be a number');
      if (!isObject(d.def)) err.push('def must be an object');
      if (!isObject(d.rules)) err.push('rules must be an object');
      if (!Array.isArray(d.stages)) err.push('stages must be an array');
    },
    settings: (d, err) => {
      if (!isObject(d.products)) err.push('products must be an object');
      if (!isObject(d.roles)) err.push('roles must be an object');
    },
    users: (d, err) => {
      if (!isObject(d.users)) err.push('users must be an object');
    }
  };

  /**
   * @param {'version'|'template'|'settings'|'users'} kind
   * @param {Object} doc
   * @returns {{ok:boolean, errors:string[]}}
   * @throws {Error} on an unknown kind
   */
  function validateShape(kind, doc) {
    if (!SHAPES[kind]) throw new Error('Unknown document kind: ' + kind);
    const errors = [];
    if (!isObject(doc)) return { ok: false, errors: ['document must be an object'] };
    SHAPES[kind](doc, errors);
    return { ok: errors.length === 0, errors };
  }

  const api = { CURRENT_SCHEMA_VERSION, classify, validateShape };
  const VT = (root.VT = root.VT || {});
  VT.schema = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
