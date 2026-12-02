// Storage layer over an injectable fs interface: classified reads, the optimistic-concurrency save algorithm (DATA_MODEL §7), the injected authorizer hook (the single permission enforcement point), schema migration, directory loading with lastModified cache.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const E = isNode ? require('./elements.js') : root.VT.elements;
  const M = isNode ? require('./merge.js') : root.VT.merge;
  const S = isNode ? require('./schema.js') : root.VT.schema;

  /**
   * The fs interface storage needs (wave 2 adapts the File System Access API to it; tests use an in-memory fake).
   * Paths are "/"-separated, relative to the tool folder, e.g. "versions/x.json".
   * @typedef {Object} Fs
   * @property {(path:string)=>Promise<string>} readText rejects with error.name==='NotFoundError' when absent
   * @property {(path:string, text:string)=>Promise<void>} writeText creates parent folders as needed
   * @property {(path:string)=>Promise<void>} remove rejects with NotFoundError when absent
   * @property {(dir:string)=>Promise<{name:string,kind:'file'|'directory',lastModified:number,size:number}[]>} list
   * @property {(path:string)=>Promise<boolean>} exists
   */

  /** @param {*} e @returns {boolean} */
  function isNotFound(e) {
    return !!e && e.name === 'NotFoundError';
  }

  /** @param {*} e @returns {string} */
  function messageOf(e) {
    return e && e.message ? e.message : String(e);
  }

  /**
   * Maps over items with bounded concurrency, preserving order.
   * @template T,R @param {T[]} items @param {number} limit @param {(x:T)=>Promise<R>} fn @returns {Promise<R[]>}
   */
  async function mapLimit(items, limit, fn) {
    const out = new Array(items.length);
    let next = 0;
    async function worker() {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
    return out;
  }

  /**
   * What an authorizer is shown (it never gets a caller flag, only the operation, the document(s) and the actor).
   * @typedef {{ok:true} | {ok:false, reason:'forbidden'|'lockout'|'locked'|'unknown-path', denied:{path:string, objects:string[], reason:string}[], error:string}} Verdict
   * @typedef {Object} Authorizer
   * @property {(req:{op:'save'|'create'|'write'|'remove', path:string, actor?:Object, dirty?:Object, fresh?:Object, doc?:Object, io:{readJson:Function, list:Function}})=>Promise<Verdict>} check runs after the fresh read and before the merge (save) / before any whole-file write
   * @property {(req:{op:'save', path:string, actor?:Object, fresh:Object, merged:Object, io:Object})=>Promise<Verdict>} finalize runs on the merged document before it is written
   */

  /**
   * @param {Fs} fs
   * @param {{now?:()=>string, maxAttempts?:number, concurrency?:number, authorizer?:Authorizer}} [opts] authorizer: only the running app installs one
   * @returns {Object} storage API (see method docs below)
   */
  function createStorage(fs, opts) {
    const o = opts || {};
    const now = o.now || (() => new Date().toISOString());
    const maxAttempts = o.maxAttempts || 3;
    const concurrency = o.concurrency || 8;
    const authorizer = o.authorizer || null;

    /**
     * Reads and classifies a JSON file (settings/users/versions/templates may be at schemaVersion 2, see schema.maxVersionFor; a v1 version/template comes back upgraded to v2 in memory, see schema.upgradeStructure). Never throws.
     * @param {string} path
     * @returns {Promise<{state:'ok'|'newer'|'corrupt'|'missing'|'unreadable', doc?:Object, error?:string}>}
     */
    async function readJson(path) {
      let text;
      try {
        text = await fs.readText(path);
      } catch (e) {
        return isNotFound(e) ? { state: 'missing' } : { state: 'unreadable', error: messageOf(e) };
      }
      const r = S.classify(text, S.maxVersionFor(path));
      if (r.state === 'ok') r.doc = S.upgradeStructure(path, r.doc) || r.doc; // a v1 version/template is handed on as v2 (in memory only); a user save persists it
      return r;
    }

    /** Raw access handed to the authorizer: it reads and lists on its own, unauthorized (it is the authorizer). */
    const io = { readJson, list: (dir) => fs.list(dir) };

    /** @param {Object} req what the authorizer is shown @returns {Promise<Object>} {ok:true} without an authorizer */
    async function authorize(req) {
      return authorizer ? authorizer.check(Object.assign({ io }, req)) : { ok: true };
    }

    /** Writes and re-reads without asking the authorizer (callers have already decided). @param {string} path @param {Object} doc @returns {Promise<{ok:boolean, error?:string, state?:string}>} */
    async function writeRaw(path, doc) {
      try {
        await fs.writeText(path, JSON.stringify(doc, null, 2));
      } catch (e) {
        return { ok: false, error: messageOf(e) };
      }
      const back = await readJson(path);
      if (back.state === 'ok' && E.contentEquals(back.doc, S.upgradeStructure(path, doc) || doc)) return { ok: true }; // the read-back of a v1 document is its v2 upgrade
      return { ok: false, state: back.state, error: 'Verification failed: content on disk differs from what was written' };
    }

    /**
     * Writes a JSON document and re-reads it to confirm the content landed. Authorized (op 'write') when an authorizer is installed.
     * @param {string} path @param {Object} doc @param {{actor?:{id:string,name:string}}} [wopts] who is writing (the authorizer needs it)
     * @returns {Promise<{ok:boolean, error?:string, state?:string, status?:'forbidden', reason?:string, denied?:Object[]}>}
     */
    async function writeVerified(path, doc, wopts) {
      const v = await authorize({ op: 'write', path, doc, actor: wopts && wopts.actor });
      if (!v.ok) return { ok: false, status: 'forbidden', reason: v.reason, denied: v.denied, error: v.error };
      return writeRaw(path, doc);
    }

    /**
     * Creates a new file only if nothing exists at `path` (a corrupt file counts as existing and is never touched). Authorized (op 'create') after the exists check.
     * @param {string} path @param {Object} doc @param {{actor?:{id:string,name:string}}} [copts]
     * @returns {Promise<{status:'created'|'exists'|'failed'|'forbidden', error?:string, reason?:string, denied?:Object[]}>}
     */
    async function createDocument(path, doc, copts) {
      if (await fs.exists(path)) return { status: 'exists' };
      const v = await authorize({ op: 'create', path, doc, actor: copts && copts.actor });
      if (!v.ok) return { status: 'forbidden', reason: v.reason, denied: v.denied, error: v.error };
      const w = await writeRaw(path, doc);
      if (w.ok) return { status: 'created' };
      if (w.state === 'ok') return { status: 'exists' };
      return { status: 'failed', error: w.error };
    }

    /**
     * The save algorithm: fresh read, element-level merge, write, read-back verify; up to maxAttempts.
     * Nothing is written when there are unresolved conflicts, missing notes, or an 'edit' resolution.
     * Corrupt files are never overwritten; files with a newer schemaVersion are read-only.
     * `dirty` is never mutated, so after any non-'saved' result the caller still holds the edits.
     * @param {string} path
     * @param {{base:Object, dirty:Object<string,Object>, actor:{id:string,name:string}, resolutions?:Object<string,Object>, requireNoteOnOverride?:boolean}} req
     * @returns {Promise<
     *   {status:'saved', doc:Object, applied:Object[], dropped:string[], attempts:number} |
     *   {status:'conflicts', conflicts:Object[], fresh:Object} |
     *   {status:'edit', paths:string[], conflicts:Object[], fresh:Object} |
     *   {status:'needs-note', paths:string[], fresh:Object} |
     *   {status:'forbidden', reason:'forbidden'|'lockout'|'locked'|'unknown-path', denied:Object[], error:string} |
     *   {status:'missing'|'corrupt'|'readonly'|'failed', error?:string, attempts?:number}>}
     * With an authorizer: check (on the fresh document, before the merge) and finalize (on the merged document, before the write) can refuse with 'forbidden'; nothing is written then.
     */
    async function save(path, req) {
      const dirty = req.dirty;
      if (Object.keys(dirty).length === 0) return { status: 'saved', doc: req.base, applied: [], dropped: [], attempts: 0 };
      let lastError = 'Unknown error';

      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const r = await readJson(path);
        if (r.state === 'missing') return { status: 'missing', error: 'File no longer exists: ' + path };
        if (r.state === 'corrupt') return { status: 'corrupt', error: r.error };
        if (r.state === 'newer') return { status: 'readonly', error: 'File uses a newer schemaVersion; opened read-only' };
        if (r.state === 'unreadable') { lastError = r.error; continue; }

        const fresh = r.doc;
        const verdict = authorizer ? await authorizer.check({ op: 'save', path, dirty, fresh, actor: req.actor, io }) : { ok: true };
        if (!verdict.ok) return { status: 'forbidden', reason: verdict.reason, denied: verdict.denied, error: verdict.error };
        const requireNote = req.requireNoteOnOverride !== undefined
          ? req.requireNoteOnOverride
          : !!(fresh.meta && fresh.rules) && fresh.rules.requireNoteOnOverride !== false;
        const m = M.mergeDirty(fresh, dirty, { actor: req.actor, now: now(), requireNoteOnOverride: requireNote, resolutions: req.resolutions || {} });

        if (m.editPaths.length) return { status: 'edit', paths: m.editPaths, conflicts: m.conflicts, fresh };
        if (m.conflicts.length) return { status: 'conflicts', conflicts: m.conflicts, fresh };
        if (m.needsNote.length) return { status: 'needs-note', paths: m.needsNote, fresh };

        if (!m.applied.some((a) => !a.already)) {
          return { status: 'saved', doc: fresh, applied: m.applied, dropped: m.dropped, attempts: attempt };
        }

        const final = authorizer ? await authorizer.finalize({ op: 'save', path, fresh, merged: m.merged, actor: req.actor, io }) : { ok: true };
        if (!final.ok) return { status: 'forbidden', reason: final.reason, denied: final.denied, error: final.error };

        try {
          await fs.writeText(path, JSON.stringify(m.merged, null, 2));
        } catch (e) {
          lastError = 'Write failed: ' + messageOf(e);
          continue;
        }
        const back = await readJson(path);
        if (back.state !== 'ok') { lastError = 'Verification failed: file is ' + back.state + ' after write'; continue; }
        const v = M.verifyApplied(back.doc, m.applied, req.actor);
        if (v.ok) return { status: 'saved', doc: back.doc, applied: m.applied, dropped: m.dropped, attempts: attempt };
        lastError = 'Verification failed: another write replaced ' + v.missing.join(', ');
      }
      return { status: 'failed', error: lastError, attempts: maxAttempts };
    }

    /**
     * Lists and reads every *.json in a folder. Files whose lastModified+size match `cache` are not re-read.
     * Corrupt/newer files are returned with their state, never thrown.
     * @param {string} dir
     * @param {Object<string,Object>} [cache] the `cache` returned by the previous call
     * @returns {Promise<{entries:{file:string,path:string,state:string,doc?:Object,error?:string,lastModified:number,size:number}[], cache:Object}>}
     */
    async function loadDir(dir, cache) {
      let list;
      try {
        list = await fs.list(dir);
      } catch (e) {
        if (isNotFound(e)) return { entries: [], cache: {} };
        throw e;
      }
      const files = list.filter((f) => f.kind === 'file' && /\.json$/i.test(f.name));
      const prev = cache || {};
      const results = await mapLimit(files, concurrency, async (f) => {
        const hit = prev[f.name];
        if (hit && hit.lastModified === f.lastModified && hit.size === f.size) return hit;
        const path = dir + '/' + f.name;
        const r = await readJson(path);
        if (r.state === 'missing') return null;
        return { file: f.name, path, state: r.state, doc: r.doc, error: r.error, lastModified: f.lastModified, size: f.size };
      });
      const entries = results.filter(Boolean).sort((a, b) => (a.file < b.file ? -1 : 1));
      const next = {};
      entries.forEach((e) => { next[e.file] = e; });
      return { entries, cache: next };
    }

    /**
     * Removes a file. Authorized (op 'remove', shown the document about to go) when an authorizer is installed; a missing file rejects with NotFound as before.
     * @param {string} path @param {{actor?:{id:string,name:string}}} [ropts]
     * @returns {Promise<void>} rejects with an Error named 'ForbiddenError' (`.verdict` = the verdict) when refused
     */
    async function remove(path, ropts) {
      if (authorizer) {
        const r = await readJson(path);
        if (r.state !== 'missing') {
          const v = await authorize({ op: 'remove', path, doc: r.doc, actor: ropts && ropts.actor });
          if (!v.ok) {
            const err = new Error(v.error || 'Not allowed to remove ' + path);
            err.name = 'ForbiddenError';
            err.verdict = v;
            throw err;
          }
        }
      }
      return fs.remove(path);
    }

    /**
     * Upgrades a settings/users file to its newest schemaVersion with the fixed upgrade in schema.js (a caller cannot supply one). Not authorized: it changes no content.
     * Read-modify-write of the whole file, so run it only from the explicit "initialize permissions" action.
     * @param {string} path @returns {Promise<{status:'migrated'|'current'|'missing'|'corrupt'|'failed', error?:string}>}
     */
    async function migrate(path) {
      const r = await readJson(path);
      if (r.state === 'missing') return { status: 'missing' };
      if (r.state === 'corrupt') return { status: 'corrupt', error: r.error };
      if (r.state !== 'ok') return { status: 'failed', error: r.error || r.state };
      const up = S.upgrade(path, r.doc);
      if (!up) return { status: 'current' };
      const w = await writeRaw(path, up);
      return w.ok ? { status: 'migrated' } : { status: 'failed', error: w.error };
    }

    return {
      readJson,
      save,
      createDocument,
      writeVerified,
      migrate,
      loadDir,
      loadVersions: (cache) => loadDir('versions', cache),
      loadTemplates: (cache) => loadDir('templates', cache),
      list: (dir) => fs.list(dir),
      exists: (path) => fs.exists(path),
      remove,
      isNotFound
    };
  }

  const api = { createStorage, isNotFound };
  const VT = (root.VT = root.VT || {});
  VT.storage = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
