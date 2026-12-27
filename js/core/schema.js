// File schema handling: schemaVersion check with a per-file ceiling, classification of raw file text (ok / corrupt / newer), the settings/users v1->v2 upgrade, minimal shape validation per file kind.
(function (root) {
  'use strict';
  const CURRENT_SCHEMA_VERSION = 1;

  /** The settings and users files may be at schemaVersion 2 (permissions feature); every other file stays at CURRENT_SCHEMA_VERSION, except version and template files (below). */
  const CONFIG_V2_PATHS = ['config/settings.json', 'config/users.json'];
  /** Version files (live and archived) and template files are at schemaVersion 3 (performers on fields, the version team). */
  const STRUCTURE_VERSION = 3;
  const STRUCTURE_PATH = /^(versions\/[^/]+|archive\/\d{4}\/[^/]+|templates\/[^/]+)\.json$/;

  /** @param {*} v @returns {boolean} */
  function isObject(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }

  /** @param {string} path file path relative to the tool folder @returns {number} highest schemaVersion this code may edit at that path */
  function maxVersionFor(path) {
    if (STRUCTURE_PATH.test(path)) return STRUCTURE_VERSION;
    return CONFIG_V2_PATHS.indexOf(path) !== -1 ? 2 : CURRENT_SCHEMA_VERSION;
  }

  /**
   * Parses raw file text and decides whether the app may edit it.
   * ok = schemaVersion up to maxVersion; newer = above it (opens read-only, the document is handed back untouched); corrupt = unparsable or not a document.
   * @param {string} text @param {number} [maxVersion] highest editable schemaVersion (default CURRENT_SCHEMA_VERSION; see maxVersionFor)
   * @returns {{state:'ok'|'corrupt'|'newer', doc?:Object, error?:string}}
   */
  function classify(text, maxVersion) {
    let doc;
    try {
      doc = JSON.parse(text);
    } catch (e) {
      return { state: 'corrupt', error: 'JSON parse failed: ' + (e && e.message ? e.message : e) };
    }
    if (!isObject(doc)) return { state: 'corrupt', error: 'File is not a JSON object' };
    if (typeof doc.schemaVersion !== 'number') return { state: 'corrupt', error: 'Missing numeric schemaVersion' };
    if (doc.schemaVersion > (maxVersion === undefined ? CURRENT_SCHEMA_VERSION : maxVersion)) return { state: 'newer', doc };
    return { state: 'ok', doc };
  }

  const SHAPES = {
    version: (d, err) => {
      if (!isObject(d.meta)) err.push('meta must be an object');
      if (!isObject(d.rules)) err.push('rules must be an object');
      if (!Array.isArray(d.stages)) err.push('stages must be an array');
      if (typeof d.id !== 'string') err.push('id must be a string');
      if (d.linkedScreens !== undefined && !isObject(d.linkedScreens)) err.push('linkedScreens must be an object');
      if (d.sideLists !== undefined && !isObject(d.sideLists)) err.push('sideLists must be an object');
      if (d.team !== undefined && !isObject(d.team)) err.push('team must be an object');
      if (d.managers !== undefined && !isObject(d.managers)) err.push('managers must be an object');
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
      if (d.positions !== undefined ? !isObject(d.positions) : !isObject(d.roles)) err.push('positions (or the legacy roles) must be an object');
      if (d.owners !== undefined && !isObject(d.owners)) err.push('owners must be an object');
      if (d.leads !== undefined && !isObject(d.leads)) err.push('leads must be an object');
    },
    users: (d, err) => {
      if (!isObject(d.users)) err.push('users must be an object');
    },
    permissions: (d, err) => {
      if (d.enforcement !== 'on' && d.enforcement !== 'off') err.push('enforcement must be "on" or "off"');
      if (!isObject(d.roles) || !Array.isArray(d.roles.list)) err.push('roles must be an element with a list');
      ['positionRoles', 'memberships'].forEach((k) => { if (d[k] !== undefined && !isObject(d[k])) err.push(k + ' must be an object'); });
    }
  };

  /**
   * @param {'version'|'template'|'settings'|'users'|'permissions'} kind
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

  const deepCopy = (v) => JSON.parse(JSON.stringify(v));

  /**
   * The fixed schema upgrade of a settings/users file to schemaVersion 2 (permissions feature). Settings: `positions` is a copy of `roles`, and `roles` stays
   * as a frozen mirror for clients that still read it. Users: each user's `roles` becomes `positions` (element rev untouched). Pure; the input is not mutated.
   * @param {string} path "config/settings.json" | "config/users.json" (anything else is never upgraded)
   * @param {Object} doc parsed document
   * @returns {Object|null} the upgraded copy, or null when nothing to do (already v2, or not an upgradable file)
   */
  function upgrade(path, doc) {
    if (CONFIG_V2_PATHS.indexOf(path) === -1 || !isObject(doc) || doc.schemaVersion >= 2) return null;
    const out = deepCopy(doc);
    out.schemaVersion = 2;
    if (path === 'config/settings.json') {
      if (out.positions === undefined && isObject(out.roles)) out.positions = deepCopy(out.roles);
      return out;
    }
    Object.keys(isObject(out.users) ? out.users : {}).forEach((id) => {
      const u = out.users[id];
      if (!isObject(u)) return;
      u.positions = Array.isArray(u.roles) ? u.roles : [];
      delete u.roles;
    });
    return out;
  }

  const api = { CURRENT_SCHEMA_VERSION, maxVersionFor, classify, upgrade, validateShape };
  const VT = (root.VT = root.VT || {});
  VT.schema = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
