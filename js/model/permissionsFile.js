// Permissions file access for the page: reads config/permissions.json classified (loadPermissions) and the explicit "set up permissions" action (initialize). Enforcement is the server's; the page only reads the file to hide what would be refused.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const SCH = isNode ? require('../core/schema.js') : root.VT.schema;
  const PERM = isNode ? require('./permissions.js') : root.VT.permissions;

  const PERMS_PATH = 'config/permissions.json';
  const SETTINGS_PATH = 'config/settings.json';
  const USERS_PATH = 'config/users.json';

  /**
   * @param {{readJson:(path:string)=>Promise<{state:string, doc?:Object}>}} store storage API
   * @returns {Promise<{state:'ok'|'missing'|'corrupt'|'unreadable'|'newer', doc:Object|null}>} the permissions file, classified; a wrong shape counts as corrupt.
   *   state feeds PERM.enforcementOf: missing = no permissions, anything unreadable or wrongly shaped locks.
   */
  async function loadPermissions(store) {
    const r = await store.readJson(PERMS_PATH);
    if (r.state !== 'ok') return { state: r.state, doc: null };
    return SCH.validateShape('permissions', r.doc).ok ? { state: 'ok', doc: r.doc } : { state: 'corrupt', doc: null };
  }

  /**
   * The explicit "set up permissions" action: creates config/permissions.json (seeded, enforcement off) and upgrades settings.json and users.json to schemaVersion 2.
   * Safe to run again. Nothing is upgraded when the permissions file could not be created.
   * @param {{createDocument:Function, migrate:Function}} store @param {{id:string,name:string}} actor @param {string} now ISO timestamp
   * @returns {Promise<{permissions:'created'|'exists'|'failed'|'forbidden', settings:string, users:string}>} settings/users: migrated | current | missing | corrupt | failed | skipped
   */
  async function initialize(store, actor, now) {
    const created = await store.createDocument(PERMS_PATH, PERM.seedPermissions(actor, now), { actor });
    if (created.status === 'failed' || created.status === 'forbidden') return { permissions: created.status, settings: 'skipped', users: 'skipped' };
    const settings = await store.migrate(SETTINGS_PATH);
    const users = await store.migrate(USERS_PATH);
    return { permissions: created.status, settings: settings.status, users: users.status };
  }

  const api = { loadPermissions, initialize, PERMS_PATH };
  const VT = (root.VT = root.VT || {});
  VT.permissionsFile = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
