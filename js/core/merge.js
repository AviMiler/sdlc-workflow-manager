// Element-level merge of a dirty map into a freshly read document: apply, conflict detection, resolutions, override notes, verification.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const E = isNode ? require('./elements.js') : root.VT.elements;
  const P = isNode ? require('./paths.js') : root.VT.paths;
  const D = isNode ? require('./deletion.js') : root.VT.deletion;
  const CC = isNode ? require('./configCleanup.js') : root.VT.configCleanup;

  /**
   * @typedef {{baseRev: number|null, newContent: *, note?: string, parent?: string, deleted?: boolean, stamp?: string}} DirtyEntry
   * @typedef {{choice: 'mine'|'theirs'|'edit', rev: number, note?: string}} Resolution
   *   `rev` is the conflict's theirRev the user decided against (the current rev; for a deletion with a stamp, the current stamp); a stale one re-raises the conflict.
   * @typedef {{path:string, mine:*, theirs:*, theirRev:number, by:Object, at:string, note:string, baseRev:number|null, orphan?:boolean}} Conflict
   * @typedef {{path:string, rev?:number, whole?:boolean, scalar?:boolean, value?:*, already?:boolean}} Applied
   */

  /** Content of the value element created implicitly under a dynamic-list row (same shape as a fresh item value). */
  const EMPTY_VALUE = { data: {}, na: null };

  /** @param {string} path @returns {number} processing order: stages/users first, then items and side lists (a list before its rows), then the rest */
  function rank(path) {
    return /^(stage|user):[a-z0-9_]+$/.test(path) ? 0 : /^(item:[a-z0-9_]+|sidelist:lst_[a-z0-9]{8})$/.test(path) ? 1 : 2;
  }

  /**
   * Records an edit in the dirty map. The first baseRev is kept across edits; an edit that restores the
   * base content removes the entry.
   * @param {Object<string,DirtyEntry>} dirty mutated
   * @param {Object} base document as loaded
   * @param {string} path
   * @param {*} newContent element content (no metadata), whole stage/item object, or scalar value
   * @param {string} [note]
   * @param {{parent?: string}} [opts] parent stage id for whole items
   * @returns {void}
   */
  function markDirty(dirty, base, path, newContent, note, opts) {
    const p = P.parsePath(path);
    const existing = P.getAt(base, path);
    if (p.whole && !existing) {
      dirty[path] = { baseRev: null, newContent: E.deepClone(newContent), note: note || '', parent: opts && opts.parent };
      return;
    }
    if (p.kind === 'scalar') {
      if (E.contentEquals(existing, newContent)) delete dirty[path];
      else dirty[path] = { baseRev: null, newContent, note: note || '' };
      return;
    }
    if (existing && E.contentEquals(E.contentOf(existing), newContent)) {
      delete dirty[path];
      return;
    }
    const prev = dirty[path];
    dirty[path] = { baseRev: prev ? prev.baseRev : existing ? existing.rev : null, newContent: E.deepClone(newContent), note: note || '' };
  }

  /**
   * Merges the dirty map into `fresh` (never mutated) following DATA_MODEL §7 steps 2 and 6.
   * A linked screen (`screen:<id>`) or side list (`sidelist:<id>`, non-whole element paths) takes the missing-element branch when absent, so two parallel adds never conflict; so does a side-list row (`sidelist:<id>.entries.<row>`) as long as its list exists.
   * @param {Object} fresh freshly read document
   * @param {Object<string,DirtyEntry>} dirty
   * @param {{actor:{id:string,name:string}, now:string, requireNoteOnOverride:boolean, resolutions?:Object<string,Resolution>}} ctx
   * @returns {{merged:Object, applied:Applied[], conflicts:Conflict[], needsNote:string[], alreadyApplied:string[], dropped:string[], editPaths:string[]}}
   */
  function mergeDirty(fresh, dirty, ctx) {
    const merged = E.deepClone(fresh);
    const resolutions = ctx.resolutions || {};
    const out = { merged, applied: [], conflicts: [], needsNote: [], alreadyApplied: [], dropped: [], editPaths: [] };
    // deletions go first, a field before its stage, so a stage is only removed once the fields the user deleted with it are gone
    const order = (path) => (dirty[path] && dirty[path].deleted ? (path.indexOf('item:') === 0 ? -2 : -1) : rank(path));
    const paths = Object.keys(dirty).sort((a, b) => order(a) - order(b));
    const edited = []; // [path, the element it replaced]: cleaned up once every edit of this save is in

    /** Cleans what pointed at dropped options / entries / columns, and re-reads the revs of the elements this save wrote. */
    function cleanUp() {
      edited.forEach(([path, before]) => CC.afterChange(merged, path, before, P.getAt(merged, path), ctx.actor, ctx.now));
      out.applied.forEach((a) => {
        if (a.deleted || a.rev === undefined) return;
        const el = P.getAt(merged, a.path);
        if (el) a.rev = el.rev;
        else { delete a.rev; a.deleted = true; }
      });
    }

    const conflictFor = (path, entry, existing, orphan) => ({
      path, mine: entry.newContent, baseRev: entry.baseRev, orphan: !!orphan,
      theirs: existing ? E.contentOf(existing) : undefined,
      theirRev: existing ? existing.rev : 0,
      by: existing ? existing.by : null, at: existing ? existing.at : null, note: existing ? existing.note : ''
    });

    /**
     * A deletion entry `{baseRev, deleted:true, newContent:null, stamp?}` (DATA_MODEL §7): absent = already gone. The element's head rev (deletion.headRev)
     * must still be baseRev and, when a stamp is given, nothing inside it may have changed (else the usual theirs/mine choice).
     * A stage is removed with whatever fields it holds; one that still holds fields the user did not delete (added by someone else) is a conflict as well.
     */
    function mergeDeletion(path, p, entry) {
      if (!D.deletable(p.kind) || typeof entry.baseRev !== 'number') throw new Error('This element cannot be deleted: ' + path);
      const node = P.getAt(merged, path);
      if (!node) { out.alreadyApplied.push(path); out.applied.push({ path, deleted: true, already: true }); return; }
      const unseen = p.kind === 'stage' && (node.items || []).some((i) => !(dirty['item:' + i.id] && dirty['item:' + i.id].deleted));
      const blocked = p.kind === 'stage' && !unseen && (node.items || []).length > 0; // its own fields could not be deleted (conflict, kept): the stage stays
      if (blocked) return;
      const head = D.headRev(p, node);
      const stamp = typeof entry.stamp === 'string' ? D.stampOf(merged, p, node) : null;
      const current = stamp === null ? head : stamp;
      if (head !== entry.baseRev || (stamp !== null && stamp !== entry.stamp) || unseen) {
        const res = resolutions[path];
        if (!res || res.rev !== current) {
          const theirs = p.kind === 'stage' || p.kind === 'item' ? node.def : node;
          out.conflicts.push(Object.assign(conflictFor(path, entry, theirs, false), { theirRev: current }));
          return;
        }
        if (res.choice === 'theirs') { out.dropped.push(path); return; }
        if (res.choice === 'edit') { out.editPaths.push(path); return; }
      }
      P.removeWhole(merged, path);
      out.applied.push({ path, deleted: true });
    }

    /** @returns {boolean} true when the edit is of something that no longer exists, so writing it would bring a deleted element back */
    function goneByDeletion(path, p, entry) {
      if (!p.whole && typeof entry.baseRev === 'number' && !P.getAt(merged, path)) return true;
      // data of a component that was deleted from this version
      return !!merged.meta && (p.kind === 'cmpRecord' || p.kind === 'cmpField') && !dirty['component:' + p.componentId] && !P.getAt(merged, 'component:' + p.componentId);
    }

    for (const path of paths) {
      const entry = dirty[path];
      const p = P.parsePath(path);

      if (entry.deleted) { mergeDeletion(path, p, entry); continue; }
      if (p.kind !== 'scalar' && goneByDeletion(path, p, entry)) { out.conflicts.push(conflictFor(path, entry, null, true)); continue; }

      if (p.kind === 'scalar') {
        merged[p.name] = entry.newContent;
        out.applied.push({ path, scalar: true, value: entry.newContent });
        continue;
      }

      if (p.whole && entry.baseRev === null) {
        if (P.getAt(merged, path)) { out.alreadyApplied.push(path); out.applied.push({ path, whole: true, already: true }); continue; }
        if (P.addWhole(merged, path, E.deepClone(entry.newContent), entry.parent)) out.applied.push({ path, whole: true });
        else out.conflicts.push(conflictFor(path, entry, null, true));
        continue;
      }

      const existing = P.getAt(merged, path);
      if (!existing) {
        const el = E.newElement(entry.newContent, ctx.actor, ctx.now, entry.note);
        // a row of a dynamic list can be the first thing written to a field whose value element does not exist yet: create that value implicitly (not an applied edit)
        const placed = P.setAt(merged, path, el) || (p.kind === 'entry' && P.ensureItemValue(merged, p.itemId, E.newElement(EMPTY_VALUE, ctx.actor, ctx.now)) && P.setAt(merged, path, el));
        if (placed) out.applied.push({ path, rev: 1 });
        else out.conflicts.push(conflictFor(path, entry, null, true));
        continue;
      }

      const mine = existing.by && existing.by.id === ctx.actor.id;
      const sameContent = E.contentEquals(E.contentOf(existing), entry.newContent);
      if (mine && sameContent && (entry.baseRev === null || existing.rev === entry.baseRev + 1)) {
        out.alreadyApplied.push(path);
        out.applied.push({ path, rev: existing.rev, already: true });
        continue;
      }

      let note = entry.note || '';
      let override = false;
      if (existing.rev === entry.baseRev) {
        const isValue = p.kind === 'itemValue' || p.kind === 'entry' || p.kind === 'sideEntry' || p.kind === 'cmpField' || p.kind === 'cmpFieldEntry';
        override = !mine && !!(existing.by && existing.by.id) && !(isValue && E.isEmptyValueContent(E.contentOf(existing)));
      } else {
        const res = resolutions[path];
        if (!res || res.rev !== existing.rev) { out.conflicts.push(conflictFor(path, entry, existing, false)); continue; }
        if (res.choice === 'theirs') { out.dropped.push(path); continue; }
        if (res.choice === 'edit') { out.editPaths.push(path); continue; }
        note = res.note || note;
        override = !mine;
      }

      if (override && ctx.requireNoteOnOverride && !note.trim()) { out.needsNote.push(path); continue; }
      const next = E.applyChange(existing, entry.newContent, ctx.actor, ctx.now, note);
      P.setAt(merged, path, next);
      edited.push([path, existing]);
      out.applied.push({ path, rev: next.rev });
    }

    cleanUp();
    if (typeof merged.rev === 'number' && out.applied.some((a) => !a.already)) merged.rev += 1;
    return out;
  }

  /**
   * Read-after-write check (DATA_MODEL §7 step 5): every applied element exists with my rev and by.id.
   * @param {Object} doc document as re-read from disk
   * @param {Applied[]} applied
   * @param {{id:string}} actor
   * @returns {{ok:boolean, missing:string[]}}
   */
  function verifyApplied(doc, applied, actor) {
    const missing = [];
    for (const a of applied) {
      if (a.scalar) {
        if (!E.contentEquals(doc[P.parsePath(a.path).name], a.value)) missing.push(a.path);
        continue;
      }
      const el = P.getAt(doc, a.path);
      if (a.deleted) { if (el) missing.push(a.path); continue; } // a deletion is verified by the element's absence
      if (!el) { missing.push(a.path); continue; }
      if (a.whole) continue;
      if (el.rev !== a.rev || !el.by || el.by.id !== actor.id) missing.push(a.path);
    }
    return { ok: missing.length === 0, missing };
  }

  const api = { markDirty, mergeDirty, verifyApplied };
  const VT = (root.VT = root.VT || {});
  VT.merge = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
