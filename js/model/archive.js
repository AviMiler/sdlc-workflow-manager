// Archive (DATA_MODEL §9): eligibility by meta.status.at, idempotent copy-verify-remove into archive/<YYYY>/ (the copy may carry a snapshot of the component library, SPEC 5.13), listing and restore.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const E = isNode ? require('../core/elements.js') : root.VT.elements;
  const C = isNode ? require('./compute.js') : root.VT.compute;
  const CL = isNode ? require('./componentLibrary.js') : root.VT.componentLibrary;

  const DAY_MS = 86400000;

  /**
   * @param {Object} doc version document @param {Date|string|number} now @param {number} days archiveAfterDays
   * @returns {boolean} released/cancelled and the status changed more than `days` days ago (age from meta.status.at)
   */
  function isArchiveEligible(doc, now, days) {
    const status = doc.meta.status;
    if (C.isActiveStatus(status.value)) return false;
    return new Date(now).getTime() - Date.parse(status.at) > days * DAY_MS;
  }

  /** @param {string} file file name @param {Object} doc @returns {string} "archive/<year of meta.status.at>/<file>" */
  function archivePathFor(file, doc) {
    return 'archive/' + new Date(doc.meta.status.at).getFullYear() + '/' + file;
  }

  /**
   * Moves one version file to the archive: write copy (or accept an identical existing one), verify by re-reading, then remove
   * the original. Safe to run concurrently from several clients: a missing original (NotFound) means someone else finished.
   * If a different archive copy already exists, the live file overwrites it; a corrupt archive copy is never overwritten.
   * @param {Object} store storage API @param {string} file name inside versions/ @param {{now:string, days:number, actor?:{id:string,name:string}, snapshotFor?:(doc:Object)=>Object|null}} opts actor is passed to the server's authorizer (archive moves are exempt, so it may be omitted);
   *   snapshotFor: the component library snapshot the archive copy keeps as `componentSnapshot` (null = none). Copies are compared without it: an existing copy that differs only there is accepted as is.
   * Right before removing, the source is read again; if it no longer equals what was copied (someone saved meanwhile) nothing is removed and
   * the result is 'changed' (the archive copy stays; the next sweep re-archives or overwrites it).
   * @returns {Promise<{status:'archived', path:string}|{status:'gone'|'not-eligible'|'corrupt'|'unsupported'|'changed'}|{status:'error', error:string}>}
   */
  async function archiveVersion(store, file, opts) {
    const src = 'versions/' + file;
    const r = await store.readJson(src);
    if (r.state === 'missing') return { status: 'gone' };
    if (r.state === 'corrupt') return { status: 'corrupt' };
    if (r.state === 'newer') return { status: 'unsupported' };
    if (r.state !== 'ok') return { status: 'error', error: r.error || r.state };
    if (!isArchiveEligible(r.doc, opts.now, opts.days)) return { status: 'not-eligible' };

    const dest = archivePathFor(file, r.doc);
    const existing = await store.readJson(dest);
    if (existing.state === 'corrupt') return { status: 'error', error: 'Archive copy exists but is corrupt: ' + dest };
    if (!(existing.state === 'ok' && E.contentEquals(CL.withoutSnapshot(existing.doc), r.doc))) {
      const snap = opts.snapshotFor ? opts.snapshotFor(r.doc) : null;
      const w = await store.writeVerified(dest, snap ? Object.assign({}, r.doc, { componentSnapshot: snap }) : r.doc, { actor: opts.actor });
      if (!w.ok) return { status: 'error', error: w.error };
    }
    const again = await store.readJson(src);
    if (again.state === 'ok' && !E.contentEquals(again.doc, r.doc)) return { status: 'changed' };
    if (again.state !== 'ok' && again.state !== 'missing') return { status: 'error', error: again.error || again.state };
    try {
      if (again.state === 'ok') await store.remove(src, { actor: opts.actor });
    } catch (e) {
      if (!store.isNotFound(e)) return { status: 'error', error: e && e.message ? e.message : String(e) };
    }
    return { status: 'archived', path: dest };
  }

  /**
   * Archives every eligible entry of a loaded versions list.
   * @param {Object} store @param {{file:string,state:string,doc?:Object}[]} entries @param {{now:string, days:number, actor?:{id:string,name:string}}} opts
   * @returns {Promise<{archived:string[], skipped:string[], errors:{file:string,error:string}[]}>}
   */
  async function sweep(store, entries, opts) {
    const out = { archived: [], skipped: [], errors: [] };
    for (const e of entries) {
      if (e.state !== 'ok' || !isArchiveEligible(e.doc, opts.now, opts.days)) continue;
      const r = await archiveVersion(store, e.file, opts);
      if (r.status === 'archived') out.archived.push(e.file);
      else if (r.status === 'error') out.errors.push({ file: e.file, error: r.error });
      else out.skipped.push(e.file);
    }
    return out;
  }

  /**
   * @param {Object} store @param {Object<string,Object>} [cache] the `cache` of an earlier call: unchanged files are not read again
   * @returns {Promise<{entries:Object[], cache:Object<string,Object>}>} every file under archive/<year>/ (with state, doc, year, path)
   */
  async function listArchive(store, cache) {
    let dirs;
    try {
      dirs = await store.list('archive');
    } catch (e) {
      if (store.isNotFound(e)) return { entries: [], cache: {} };
      throw e;
    }
    const entries = [];
    const next = {};
    for (const d of dirs.filter((x) => x.kind === 'directory')) {
      const r = await store.loadDir('archive/' + d.name, cache ? cache[d.name] : undefined);
      next[d.name] = r.cache;
      r.entries.forEach((e) => entries.push(Object.assign({ year: d.name }, e)));
    }
    return { entries, cache: next };
  }

  /**
   * Moves an archived version back to versions/. If it would be archived again immediately (still released/cancelled and old),
   * a new status must be given; it is recorded as a normal status change by `actor`. An existing different live file is never overwritten. The component snapshot stays behind (a live version reads the library live).
   * @param {Object} store @param {string} archivePath @param {{now:string, days:number, actor:{id:string,name:string}, status?:string}} opts
   * @returns {Promise<{status:'restored', path:string}|{status:'needs-status'|'exists'|'missing'|'corrupt'|'unsupported'}|{status:'error', error:string}>}
   */
  async function restoreVersion(store, archivePath, opts) {
    const r = await store.readJson(archivePath);
    if (r.state === 'missing') return { status: 'missing' };
    if (r.state === 'corrupt') return { status: 'corrupt' };
    if (r.state === 'newer') return { status: 'unsupported' };
    if (r.state !== 'ok') return { status: 'error', error: r.error || r.state };
    if (!opts.status && isArchiveEligible(r.doc, opts.now, opts.days)) return { status: 'needs-status' };

    let doc = CL.withoutSnapshot(r.doc);
    if (opts.status) {
      doc = E.deepClone(doc);
      doc.meta.status = E.applyChange(doc.meta.status, { value: opts.status }, { id: opts.actor.id, name: opts.actor.name }, opts.now, 'שוחזר מהארכיון');
    }
    const dest = 'versions/' + archivePath.split('/').pop();
    const existing = await store.readJson(dest);
    if (existing.state !== 'missing' && !(existing.state === 'ok' && E.contentEquals(existing.doc, doc))) return { status: 'exists' };
    if (existing.state === 'missing') {
      const w = await store.writeVerified(dest, doc, { actor: opts.actor });
      if (!w.ok) return { status: 'error', error: w.error };
    }
    try {
      await store.remove(archivePath, { actor: opts.actor });
    } catch (e) {
      if (!store.isNotFound(e)) return { status: 'error', error: e && e.message ? e.message : String(e) };
    }
    return { status: 'restored', path: dest };
  }

  const api = { isArchiveEligible, archivePathFor, archiveVersion, sweep, listArchive, restoreVersion };
  const VT = (root.VT = root.VT || {});
  VT.archive = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
