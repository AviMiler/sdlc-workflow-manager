// File schema handling: schemaVersion check with a per-file ceiling, classification of raw file text (ok / corrupt / newer), the settings/users and version/template v1->v2 upgrades, minimal shape validation per file kind.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const AL = isNode ? require('./accessLists.js') : root.VT.accessLists;

  const CURRENT_SCHEMA_VERSION = 1;

  /** The settings and users files may be at schemaVersion 2 (permissions feature); every other file stays at CURRENT_SCHEMA_VERSION, except version and template files (below). */
  const CONFIG_V2_PATHS = ['config/settings.json', 'config/users.json'];
  /** Version files (live and archived) and template files are at schemaVersion 2 since Layer B (access elements on stages and fields). */
  const STRUCTURE_PATH = /^(versions\/[^/]+|archive\/\d{4}\/[^/]+|templates\/[^/]+)\.json$/;

  /** @param {*} v @returns {boolean} */
  function isObject(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }

  /** @param {string} path file path relative to the tool folder @returns {number} highest schemaVersion this code may edit at that path */
  function maxVersionFor(path) {
    return CONFIG_V2_PATHS.indexOf(path) !== -1 || STRUCTURE_PATH.test(path) ? 2 : CURRENT_SCHEMA_VERSION;
  }

  /**
   * Parses raw file text and decides whether the app may edit it.
   * ok = schemaVersion up to maxVersion; newer = above it (open read-only); corrupt = unparsable or not a document.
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
      if (d.members !== undefined && !isObject(d.members)) err.push('members must be an object');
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
    },
    users: (d, err) => {
      if (!isObject(d.users)) err.push('users must be an object');
    },
    permissions: (d, err) => {
      if (d.enforcement !== 'on' && d.enforcement !== 'off') err.push('enforcement must be "on" or "off"');
      if (!isObject(d.roles) || !Array.isArray(d.roles.list)) err.push('roles must be an element with a list');
      ['positionRoles', 'memberships', 'requests'].forEach((k) => { if (d[k] !== undefined && !isObject(d[k])) err.push(k + ' must be an object'); });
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

  /** An access element nobody authored: rev 1, no real author (so a later edit is never an "override" needing a note), stamped with the definition's own time so the upgrade is deterministic. */
  const accessElement = (content, def) => Object.assign({ rev: 1, by: { id: '', name: '' }, at: (def && def.at) || '', note: '', history: [] }, content);

  /**
   * The fixed schema upgrade of a version, archived version or template to schemaVersion 2 (Layer B): every stage and value-carrying field gets an `access` element
   * built from the old ownerRole / config.role / config.roles by AL.legacyAccess (owner decision D2). Nothing else changes; the old keys stay in the file, unread.
   * Deterministic (two runs give identical documents) and pure; the input is not mutated.
   * @param {string} path file path, e.g. "versions/x.json" | "archive/2026/x.json" | "templates/tpl_x.json"
   * @param {Object} doc parsed document
   * @returns {Object|null} the upgraded copy, or null when nothing to do (already v2, or not a structure file)
   */
  function upgradeStructure(path, doc) {
    if (!STRUCTURE_PATH.test(path) || !isObject(doc) || !(doc.schemaVersion < 2)) return null;
    const out = deepCopy(doc);
    out.schemaVersion = 2;
    const isTemplate = path.indexOf('templates/') === 0;
    (Array.isArray(out.stages) ? out.stages : []).forEach((stage) => {
      if (!isObject(stage)) return;
      if (stage.access === undefined) stage.access = accessElement(AL.legacyAccess(stage, { isStage: true }), stage.def); // a present but malformed element is kept (it reads as damaged)
      (Array.isArray(stage.items) ? stage.items : []).forEach((item) => {
        if (!isObject(item) || !isObject(item.def) || !AL.carriesAccess(item) || item.access !== undefined) return;
        item.access = accessElement(AL.legacyAccess(item, { isTemplate }), item.def);
      });
    });
    return out;
  }

  const api = { CURRENT_SCHEMA_VERSION, maxVersionFor, classify, upgrade, upgradeStructure, validateShape };
  const VT = (root.VT = root.VT || {});
  VT.schema = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
