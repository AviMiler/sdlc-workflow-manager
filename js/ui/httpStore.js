// The page's store (its only one): the storage interface (readJson, save, createDocument, ...) over the C# API (POST <api>/api/<method>, X-VT-User = the acting user); error envelopes come back as errors with the API's names (ForbiddenError with its verdict, NotFoundError, ...), and a lost connection comes back like a failed read or write (status 'failed' / state 'unreadable'), so the edits stay in the form.
(function (root) {
  'use strict';

  /** Name of the error a transport failure (no answer, or an answer that is not the API's) is reported with. */
  const TRANSPORT = 'NetworkError';

  /** @param {*} e @returns {boolean} */
  function isNotFound(e) {
    return !!e && e.name === 'NotFoundError';
  }

  /** @param {*} e @returns {string} */
  function messageOf(e) {
    return e && e.message ? e.message : String(e);
  }

  /** @param {string} name @param {string} message @param {Object} [verdict] @returns {Error} */
  function namedError(name, message, verdict) {
    const err = new Error(message);
    err.name = name;
    if (verdict) err.verdict = verdict;
    return err;
  }

  /**
   * @param {{api:string, fetch:(url:string, init:Object)=>Promise<{ok:boolean, status:number, text:()=>Promise<string>}>, userId?:()=>(string|null)}} opts
   *   api: base address of the API, e.g. "http://127.0.0.1:5080"; userId: the signed-in user's id (used when a call names no actor)
   * @returns {Object} the storage API (readJson, save, checkSave, createDocument, writeVerified, migrate, loadDir, loadVersions, loadTemplates, list, exists, remove, deleteDocument, checkDelete, exportVersion, checkFolder, pickFolder, isNotFound)
   */
  function createHttpStore(opts) {
    const base = String(opts.api).replace(/\/+$/, '');
    const doFetch = opts.fetch;
    const userId = opts.userId || (() => null);

    /**
     * One API call. Resolves with the method's result; rejects with the API's error (same name, message, verdict) or a NetworkError.
     * @param {string} method @param {Object} body @param {{id?:string}|undefined} [actor] who acts (falls back to userId())
     * @returns {Promise<*>}
     */
    async function call(method, body, actor) {
      const id = (actor && actor.id) || userId();
      const headers = { 'Content-Type': 'application/json' };
      if (id) headers['X-VT-User'] = id;
      let res;
      let text;
      try {
        res = await doFetch(base + '/api/' + method, { method: 'POST', headers, body: JSON.stringify(body) });
        text = await res.text();
      } catch (e) {
        throw namedError(TRANSPORT, 'השרת לא ענה. בדקו שהוא פועל ונסו שוב.');
      }
      let parsed;
      try { parsed = JSON.parse(text); } catch (e) { parsed = undefined; }
      if (res.ok && parsed !== undefined) return parsed;
      const err = parsed && typeof parsed === 'object' ? parsed.error : null;
      if (!res.ok && err && typeof err.name === 'string') throw Object.assign(namedError(err.name, String(err.message || err.name), err.verdict || undefined), { fromServer: true });
      throw namedError(TRANSPORT, 'התקבלה תשובה לא צפויה מהשרת (קוד ' + res.status + ')');
    }

    /** @param {*} e @returns {boolean} the call never got the API's answer */
    const isTransport = (e) => !!e && e.name === TRANSPORT;

    /** Never throws on a lost connection (like an unreadable file). @param {string} path @returns {Promise<{state:string, doc?:Object, error?:string}>} */
    async function readJson(path) {
      try {
        return await call('readJson', { path });
      } catch (e) {
        if (isTransport(e)) return { state: 'unreadable', error: e.message };
        throw e;
      }
    }

    /**
     * The save algorithm runs on the server; an empty dirty returns the base without a call.
     * @param {string} path @param {{base:Object, dirty:Object, actor:{id:string,name:string}, resolutions?:Object, requireNoteOnOverride?:boolean}} req
     * @returns {Promise<Object>} the storage.save result; a lost connection = {status:'failed', error}
     */
    async function save(path, req) {
      if (Object.keys(req.dirty).length === 0) return { status: 'saved', doc: req.base, applied: [], dropped: [], attempts: 0 };
      const body = { path, dirty: req.dirty, resolutions: req.resolutions || {}, requireNoteOnOverride: req.requireNoteOnOverride, actorName: req.actor ? req.actor.name : undefined };
      try {
        return await call('save', body, req.actor);
      } catch (e) {
        if (isTransport(e)) return { status: 'failed', error: e.message };
        throw e;
      }
    }

    /** @param {string} path @param {Object} doc @param {{actor?:Object}} [copts] @returns {Promise<Object>} {status:'created'|'exists'|'failed'|'forbidden', ...} */
    async function createDocument(path, doc, copts) {
      try {
        return await call('createDocument', { path, doc }, copts && copts.actor);
      } catch (e) {
        if (isTransport(e)) return { status: 'failed', error: e.message };
        throw e;
      }
    }

    /** @param {string} path @param {Object} doc @param {{actor?:Object}} [wopts] @returns {Promise<Object>} {ok, error?, state?, status?, reason?, denied?} */
    async function writeVerified(path, doc, wopts) {
      try {
        return await call('writeVerified', { path, doc }, wopts && wopts.actor);
      } catch (e) {
        if (isTransport(e)) return { ok: false, error: e.message };
        throw e;
      }
    }

    /** @param {string} path @returns {Promise<{status:string, error?:string}>} */
    async function migrate(path) {
      try {
        return await call('migrate', { path });
      } catch (e) {
        if (isTransport(e)) return { status: 'failed', error: e.message };
        throw e;
      }
    }

    /**
     * Reads a folder; files whose lastModified+size match `cache` are not sent again (the API's known/unchanged protocol) and come from the cache.
     * @param {string} dir @param {Object<string,Object>} [cache] the `cache` returned by the previous call
     * @returns {Promise<{entries:Object[], cache:Object}>}
     */
    async function loadDir(dir, cache) {
      const prev = cache || {};
      const known = {};
      Object.keys(prev).forEach((f) => { known[f] = [prev[f].lastModified, prev[f].size]; });
      const r = await call('loadDir', { dir, known });
      const entries = (r.entries || []).concat((r.unchanged || []).map((f) => prev[f]).filter(Boolean))
        .sort((a, b) => (a.file < b.file ? -1 : 1));
      const next = {};
      entries.forEach((e) => { next[e.file] = e; });
      return { entries, cache: next };
    }

    /** @param {string} path @param {{actor?:Object}} [ropts] @returns {Promise<void>} rejects with the API's ForbiddenError (`.verdict`) or NotFoundError */
    async function remove(path, ropts) {
      await call('remove', { path }, ropts && ropts.actor);
    }

    /** save without writing (the same checks). @param {string} path @param {{dirty:Object, actor:Object}} req @returns {Promise<Object>} a save result, 'ok' where save would write */
    async function checkSave(path, req) {
      try {
        return await call('checkSave', { path, dirty: req.dirty, resolutions: {}, actorName: req.actor ? req.actor.name : undefined }, req.actor);
      } catch (e) {
        if (isTransport(e)) return { status: 'failed', error: e.message };
        throw e;
      }
    }

    /** @param {string} method 'delete' | 'checkDelete' @returns {Promise<{status:string, reason?:string, denied?:Object[], error?:string}>} */
    async function deleteCall(method, path, stamp, actor) {
      try {
        return await call(method, { path, stamp }, actor);
      } catch (e) {
        if (isTransport(e)) return { status: 'failed', error: e.message };
        throw e;
      }
    }

    return {
      readJson,
      save,
      checkSave,
      deleteDocument: (path, stamp, actor) => deleteCall('delete', path, stamp, actor),
      checkDelete: (path, stamp, actor) => deleteCall('checkDelete', path, stamp, actor),
      createDocument,
      writeVerified,
      migrate,
      loadDir,
      loadVersions: (c) => loadDir('versions', c),
      loadTemplates: (c) => loadDir('templates', c),
      list: (dir) => call('list', { dir }),
      exists: (path) => call('exists', { path }),
      /** @returns {Promise<{categories:string[], tools:{name:string, category:string, label:string, write:boolean}[]}>} the Hebrew catalog of the MCP tools (SPEC 5.16) */
      mcpToolCatalog: () => call('mcpToolCatalog', {}),
      /** Writes the CSV and PDF of a released version into the export folders (SPEC 5.9). @param {string} path @param {{csv:string, html:string}} files @param {Object} actor @returns {Promise<Object>} see CompletionExporter.cs */
      exportVersion: (path, files, actor) => call('exportVersion', { path, csv: files.csv, html: files.html }, actor),
      /** @returns {Promise<{status:'ok'|'invalid'|'data-folder'|'missing'|'denied'}>} */
      checkFolder: (folder, actor) => call('checkFolder', { folder }, actor),
      /** Opens the Windows folder dialog on this computer. @returns {Promise<{status:'picked'|'cancelled'|'busy'|'unavailable', folder?:string}>} */
      pickFolder: (start, actor) => call('pickFolder', { start }, actor),
      remove,
      isNotFound
    };
  }

  const api = { createHttpStore, isNotFound, TRANSPORT };
  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.httpStore = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
