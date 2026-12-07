// Version-manager grants (SPEC 5.2ב, pure): the global setting settings.versionManagerGrants, the seven version objects it may hold, reading it fail-closed, and validating a list before it is saved.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;

  /** The only objects a version manager can be granted (on the versions they manage). Anything else in the setting is ignored; a write containing anything else is refused. */
  const ALLOWED = ['version.meta.edit', 'version.structure.edit', 'version.rules.edit', 'version.screens.edit', 'version.status.set', 'version.release', 'version.gate.override'];

  /**
   * @param {Object|null} settings the settings document
   * @returns {string[]} the granted object ids that are allowed, without duplicates, in ALLOWED order. The setting is read only in the shape the writer emits, an element `{list:[...]}`;
   *   anything else (a bare array, a missing or malformed value), and every entry that is not an allowed id, count as nothing (fail closed).
   */
  function grantsOf(settings) {
    const raw = settings && typeof settings === 'object' ? settings.versionManagerGrants : undefined;
    const list = raw && typeof raw === 'object' && !Array.isArray(raw) && Array.isArray(raw.list) ? raw.list : [];
    return ALLOWED.filter((id) => list.indexOf(id) !== -1);
  }

  /** @param {Object|null} settings @param {string} objectId @returns {boolean} the object is granted to the managers of the versions they manage */
  function isGranted(settings, objectId) {
    return grantsOf(settings).indexOf(objectId) !== -1;
  }

  /**
   * @param {*} list the list about to be saved
   * @returns {{ok:boolean, invalid:*[]}} ok only for an array of unique allowed ids; invalid lists what is not allowed (empty when the list is not an array, or only repeats)
   */
  function validate(list) {
    if (!Array.isArray(list)) return { ok: false, invalid: [] };
    const invalid = list.filter((id) => ALLOWED.indexOf(id) === -1);
    const repeated = list.some((id, i) => list.indexOf(id) !== i);
    return { ok: invalid.length === 0 && !repeated, invalid };
  }

  /** @param {string[]} ids @returns {{list:string[]}} element content for session.set('versionManagerGrants', content): the allowed ids only, in ALLOWED order */
  function content(ids) {
    return { list: ALLOWED.filter((id) => Array.isArray(ids) && ids.indexOf(id) !== -1) };
  }

  const api = { ALLOWED, grantsOf, isGranted, validate, content };
  const VT = (root.VT = root.VT || {});
  VT.managerGrants = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
