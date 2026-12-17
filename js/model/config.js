// Config bootstrap (config/settings.json, config/users.json): create-if-absent on first run, folder creation (incl. components/), classified loading with fatal/read-only verdicts.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const SET = isNode ? require('./settings.js') : root.VT.settings;
  const D = isNode ? require('./defaults.js') : root.VT.defaults;
  const SCH = isNode ? require('../core/schema.js') : root.VT.schema;

  const FOLDERS = ['config', 'templates', 'versions', 'archive', 'components'];
  const FILES = { settings: 'config/settings.json', users: 'config/users.json' };

  /**
   * Creates the tool folders when the fs adapter supports mkdir (the File System Access adapter does; the storage fs interface does not require it).
   * @param {{mkdir?:(path:string)=>Promise<void>}} fs @returns {Promise<void>} rejects if a folder cannot be created
   */
  async function ensureFolders(fs) {
    if (typeof fs.mkdir !== 'function') return;
    for (const f of FOLDERS) await fs.mkdir(f);
  }

  /**
   * Writes settings.json and users.json only when absent (an existing file, even a corrupt one, is never touched).
   * @param {{createDocument:Function}} store @param {string} now ISO timestamp
   * @returns {Promise<{settings:'created'|'exists'|'failed', users:'created'|'exists'|'failed', errors:string[]}>}
   */
  async function ensureConfig(store, now) {
    const docs = { settings: SET.defaultSettings(D.SYSTEM_ACTOR, now), users: { schemaVersion: SCH.CURRENT_SCHEMA_VERSION, users: {} } };
    const out = { settings: 'exists', users: 'exists', errors: [] };
    for (const kind of ['settings', 'users']) {
      const r = await store.createDocument(FILES[kind], docs[kind]);
      out[kind] = r.status;
      if (r.status === 'failed') out.errors.push(FILES[kind] + ': ' + (r.error || 'write failed'));
    }
    return out;
  }

  /**
   * Reads and classifies both config files.
   * @param {{readJson:Function}} store
   * @returns {Promise<{settings:{state:string,doc?:Object,error?:string}, users:{state:string,doc?:Object,error?:string}, fatal:string[], readOnly:boolean}>}
   *   fatal = one message per file that is missing/corrupt/unreadable/wrong-shaped (the app cannot start); readOnly = some file has a newer schema
   */
  async function loadConfig(store) {
    const out = { settings: null, users: null, fatal: [], readOnly: false };
    for (const kind of ['settings', 'users']) {
      const r = await store.readJson(FILES[kind]);
      out[kind] = r;
      if (r.state === 'newer') out.readOnly = true;
      else if (r.state !== 'ok') out.fatal.push(FILES[kind] + ': ' + (r.error || r.state));
      else {
        const v = SCH.validateShape(kind, r.doc);
        if (!v.ok) out.fatal.push(FILES[kind] + ': ' + v.errors.join('; '));
      }
    }
    return out;
  }

  const api = { FOLDERS, FILES, ensureFolders, ensureConfig, loadConfig };
  const VT = (root.VT = root.VT || {});
  VT.config = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
