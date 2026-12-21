// Config loading (config/settings.json, config/users.json): classified reading with fatal/read-only verdicts. The server creates missing folders and config files at its start-up.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const SCH = isNode ? require('../core/schema.js') : root.VT.schema;

  const FILES = { settings: 'config/settings.json', users: 'config/users.json' };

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

  const api = { FILES, loadConfig };
  const VT = (root.VT = root.VT || {});
  VT.config = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
