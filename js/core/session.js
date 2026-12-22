// Editing session: holds the loaded base document, a working copy that shows pending edits, and the dirty map handed to storage.save.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const E = isNode ? require('./elements.js') : root.VT.elements;
  const P = isNode ? require('./paths.js') : root.VT.paths;
  const M = isNode ? require('./merge.js') : root.VT.merge;
  const D = isNode ? require('./deletion.js') : root.VT.deletion;

  /**
   * @typedef {Object} Session
   * @property {Object} base document as last loaded/saved (never edited)
   * @property {Object} working copy of base with pending edits applied (compute functions read this)
   * @property {Object<string,Object>} dirty path -> {baseRev,newContent,note,parent?} (pass to storage.save)
   * @property {(path:string)=>Object|undefined} get element at path in working
   * @property {(path:string, content:Object, note?:string)=>void} set replace element content (throws for an existing whole stage:/item: path)
   * @property {(path:string, partial:Object, note?:string)=>void} patch merge partial into current content
   * @property {(path:string)=>void} discard drop the pending edit of an entry: restores the saved element, or removes an entry that was never saved
   * @property {(stage:Object)=>void} addStage add a whole new stage
   * @property {(stageId:string, item:Object)=>void} addItem add a whole new item under a stage
   * @property {(userId:string, element:Object)=>void} addUser add a whole new user element (users file)
   * @property {()=>boolean} isDirty
   * @property {()=>string[]} dirtyPaths
   * @property {(saved:Object)=>void} accept adopt a saved document and clear dirty
   * @property {(fresh:Object, dropPaths?:string[])=>void} rebase adopt a newer document, keep remaining edits
   */

  /**
   * @param {Object} doc loaded document (cloned)
   * @param {{actor:{id:string,name:string}, now?:()=>string}} opts
   * @returns {Session}
   */
  function createSession(doc, opts) {
    const now = (opts && opts.now) || (() => new Date().toISOString());
    const actor = opts.actor;
    const s = { base: E.deepClone(doc), working: E.deepClone(doc), dirty: {} };

    /** Writes `content` into the working copy: update an existing element's content, or create the element locally. */
    function writeLocal(path, content, note) {
      const existing = P.getAt(s.working, path);
      if (existing) {
        const next = Object.assign({}, existing);
        Object.keys(next).forEach((k) => { if (E.META_KEYS.indexOf(k) === -1 && k !== 'entries') delete next[k]; });
        P.setAt(s.working, path, Object.assign(next, E.deepClone(content)));
      } else {
        const el = E.newElement(content, actor, now(), note);
        if (!P.setAt(s.working, path, el)) {
          // a dynamic-list row written before the field has any value element: create an empty one locally (merge does the same on disk)
          const p = P.parsePath(path);
          if (p.kind === 'entry' && P.ensureItemValue(s.working, p.itemId, E.newElement({ data: {}, na: null }, actor, now()))) P.setAt(s.working, path, el);
        }
      }
    }

    s.get = (path) => P.getAt(s.working, path);

    /** If the element belongs to a stage/item still pending as a whole add, refresh that add and report true. */
    function foldIntoPendingAdd(path) {
      const p = P.parsePath(path);
      let owner = null;
      if (p.kind === 'stageDef' || p.kind === 'stageAccess') owner = 'stage:' + p.stageId;
      else if (p.kind === 'itemDef' || p.kind === 'itemAccess' || p.kind === 'itemValue' || p.kind === 'entry') owner = 'item:' + p.itemId;
      else if (p.kind === 'user') owner = path;
      const pending = owner && s.dirty[owner] && s.dirty[owner].baseRev === null ? s.dirty[owner] : null;
      if (!pending) return false;
      const whole = E.deepClone(P.getAt(s.working, owner));
      if (owner.indexOf('stage:') === 0) whole.items = [];
      pending.newContent = whole;
      return true;
    }

    s.set = (path, content, note) => {
      const p = P.parsePath(path);
      if ((p.kind === 'stage' || p.kind === 'item') && P.getAt(s.working, path)) {
        throw new Error('session.set cannot replace a whole ' + p.kind + ' (' + path + '); edit its .def/.value elements or use addStage/addItem');
      }
      if (p.kind === 'scalar') {
        s.working[p.name] = content;
      } else {
        writeLocal(path, content, note);
        if (foldIntoPendingAdd(path)) return;
      }
      M.markDirty(s.dirty, s.base, path, content, note || '');
    };

    s.patch = (path, partial, note) => {
      const el = P.getAt(s.working, path);
      s.set(path, Object.assign(el ? E.contentOf(el) : {}, E.deepClone(partial)), note);
    };

    /** Drops the pending edit at `path`: the saved element comes back into working, or (never saved) the element is removed. */
    s.discard = (path) => {
      delete s.dirty[path];
      const saved = P.getAt(s.base, path);
      if (saved) P.setAt(s.working, path, E.deepClone(saved));
      else {
        const p = P.parsePath(path);
        const holder = p.kind === 'entry' ? P.getAt(s.working, 'item:' + p.itemId + '.value') : p.kind === 'sideEntry' ? P.getAt(s.working, 'sidelist:' + p.listId) : null;
        const slot = P.mapSlot(path);
        const accessHolder = p.kind === 'stageAccess' ? P.getAt(s.working, 'stage:' + p.stageId) : p.kind === 'itemAccess' ? P.getAt(s.working, 'item:' + p.itemId) : null;
        if (holder && holder.entries) delete holder.entries[p.key];
        else if (p.kind === 'cmpRecord') { const records = P.recordsOf(s.working, p.componentId, false); if (records) delete records[p.recordId]; }
        else if (p.kind === 'cmpField' || p.kind === 'cmpFieldEntry') {
          const fields = P.fieldsOf(s.working, p.componentId, false);
          if (fields && p.kind === 'cmpField') delete fields[p.fieldId];
          else if (fields && fields[p.fieldId] && fields[p.fieldId].entries) delete fields[p.fieldId].entries[p.key];
        }
        else if (accessHolder) delete accessHolder.access;
        else if (slot && s.working[slot.map]) delete s.working[slot.map][slot.key];
        // a never-saved side list takes the rows added to it in this session along
        if (p.kind === 'sideList') Object.keys(s.dirty).forEach((k) => { if (k.indexOf(path + '.entries.') === 0) delete s.dirty[k]; });
      }
      foldIntoPendingAdd(path);
    };

    s.addStage = (stage) => {
      const bare = Object.assign(E.deepClone(stage), { items: [] });
      P.addWhole(s.working, 'stage:' + stage.id, E.deepClone(bare));
      M.markDirty(s.dirty, s.base, 'stage:' + stage.id, bare, '');
      (stage.items || []).forEach((i) => s.addItem(stage.id, i));
    };

    s.addItem = (stageId, item) => {
      if (!P.addWhole(s.working, 'item:' + item.id, E.deepClone(item), stageId)) throw new Error('Unknown stage: ' + stageId);
      M.markDirty(s.dirty, s.base, 'item:' + item.id, item, '', { parent: stageId });
    };

    /**
     * Permanently deletes an element (deletion.deletable kinds). Never saved: the pending add (and edits of it) just disappears.
     * Saved: a deletion entry {baseRev, deleted:true, newContent:null, stamp} that storage checks against that rev and stamp.
     * Callers delete a stage's fields first (structure.deleteStage) so each one is checked against its own rev.
     */
    s.remove = (path) => {
      const p = P.parsePath(path);
      if (!D.deletable(p.kind)) throw new Error('This element cannot be deleted: ' + path);
      const prefixes = [path + '.'].concat(p.kind === 'component' ? ['cmp:' + p.key + '.'] : []);
      Object.keys(s.dirty).forEach((k) => { if (k === path || prefixes.some((x) => k.indexOf(x) === 0)) delete s.dirty[k]; });
      const saved = P.getAt(s.base, path);
      if (saved) s.dirty[path] = { baseRev: D.headRev(p, saved), deleted: true, newContent: null, note: '', stamp: D.stampOf(s.base, p, saved) };
      P.removeWhole(s.working, path);
      if (!saved) foldIntoPendingAdd(path);
    };

    s.addUser = (userId, element) => {
      P.addWhole(s.working, 'user:' + userId, E.deepClone(element));
      M.markDirty(s.dirty, s.base, 'user:' + userId, element, '');
    };

    s.isDirty = () => Object.keys(s.dirty).length > 0;
    s.dirtyPaths = () => Object.keys(s.dirty);

    /** Element kinds that are removed by hiding them: what "the user took it away again" means once it is saved. */
    const HIDEABLE = ['entry', 'sideEntry', 'sideList', 'screen', 'component', 'cmpRecord', 'cmpFieldEntry', 'block'];
    const valueAt = (p, path) => (p.kind === 'scalar' ? s.working[p.name] : P.getAt(s.working, path));

    /** The paths of `sent` whose pending edit is gone again (set back to the loaded value, discarded, or removed), with what the user holds there now. Call before the saved doc replaces working. */
    function withdrawnSince(sent) {
      return Object.keys(sent).filter((path) => !s.dirty[path] && !sent[path].deleted).map((path) => {
        const p = P.parsePath(path);
        return { path, p, sent: sent[path], now: E.deepClone(valueAt(p, path)) };
      });
    }

    /** The template stages and fields whose deletion was sent and has been discarded since: what the user got back, and a field's stage. Call before the saved doc replaces working. */
    function undeletedSince(sent) {
      return Object.keys(sent).filter((path) => sent[path].deleted && !s.dirty[path]).map((path) => {
        const p = P.parsePath(path);
        const found = p.kind === 'item' ? P.findItem(s.working, p.itemId) : null;
        return { path, p, stageId: found ? found.stage.id : null, now: E.deepClone(P.getAt(s.working, path)) };
      });
    }

    /** Adds back, as pending adds, what the save deleted and the user had discarded the deletion of: stages first, then fields. */
    function restoreUndeleted(undeleted) {
      undeleted.filter((u) => u.now && !P.getAt(s.working, u.path)).sort((a, b) => (a.p.kind === 'stage' ? 0 : 1) - (b.p.kind === 'stage' ? 0 : 1)).forEach((u) => {
        if (u.p.kind === 'stage') s.addStage(Object.assign(u.now, { items: [] }));
        else if (P.findStage(s.working, u.stageId)) s.addItem(u.stageId, u.now);
      });
    }

    /** Makes what the user holds now a new pending edit over the saved doc, for every withdrawn path the save did write. Another user's value kept by the save is left alone. */
    function restoreWithdrawn(withdrawn) {
      const gone = withdrawn.filter((w) => w.now === undefined);
      const under = (w) => gone.some((g) => (g.p.kind === 'sideList' && w.path.indexOf(g.path + '.') === 0) || (g.p.kind === 'component' && w.path.indexOf('cmp:' + g.p.key + '.') === 0));
      const rank = (w) => (w.p.kind === 'item' ? 0 : w.p.kind === 'stage' ? 1 : 2); // fields are deleted before their stage
      withdrawn.slice().sort((a, b) => rank(a) - rank(b)).forEach((w) => {
        const { path, p } = w;
        const saved = valueAt(p, path);
        if (saved === undefined || under(w)) return;
        if (p.whole) {
          if (w.now !== undefined) return;
          if (p.kind === 'user') s.set(path, Object.assign(E.contentOf(saved), { hidden: true }));
          else if (s.base.meta) s.patch(path + '.def', { hidden: true });
          else s.remove(path);
          return;
        }
        const written = p.kind === 'scalar' ? saved === w.sent.newContent : E.contentEquals(E.contentOf(saved), w.sent.newContent);
        if (!written) return;
        if (w.now !== undefined) s.set(path, p.kind === 'scalar' ? w.now : E.contentOf(w.now));
        else if (p.kind === 'cmpField') s.set(path, Object.assign(E.contentOf(saved), { data: {} }));
        else if (HIDEABLE.indexOf(p.kind) !== -1) s.set(path, Object.assign(E.contentOf(saved), { hidden: true }));
      });
    }

    /** A whole add that was saved and then edited again: carries the late edits as edits of its elements. `sentContent` is what was saved. */
    function carryLateAdd(path, p, entry, sentContent) {
      const c = entry.newContent;
      if (p.kind === 'user') { s.set(path, E.contentOf(c), entry.note); return; }
      if (c.def) s.set(path + '.def', E.contentOf(c.def), entry.note);
      if (c.access) s.set(path + '.access', E.contentOf(c.access), entry.note);
      if (p.kind !== 'item' || !c.value) return;
      s.set(path + '.value', E.contentOf(c.value), entry.note);
      const rows = c.value.entries || {};
      Object.keys(rows).forEach((k) => s.set(path + '.value.entries.' + k, E.contentOf(rows[k]), entry.note));
      // a row that was saved with the add and taken away since
      Object.keys((sentContent && sentContent.value && sentContent.value.entries) || {}).filter((k) => !rows[k]).forEach((k) => {
        const rowPath = path + '.value.entries.' + k;
        const saved = P.getAt(s.working, rowPath);
        if (saved) s.set(rowPath, Object.assign(E.contentOf(saved), { hidden: true }));
      });
    }

    /**
     * Adopts a saved document and clears dirty. With `sent` (a deep copy of `s.dirty` taken when the save started), any edit made
     * after that snapshot stays pending over the saved doc: a new or changed entry is re-applied, and an edit that was withdrawn
     * (value set back, discarded, removed) becomes the edit that brings the saved doc to what the user holds now.
     * Without `sent` everything pending is dropped (discard).
     */
    s.accept = (saved, sent) => {
      const late = {};
      if (sent) Object.keys(s.dirty).forEach((path) => { if (JSON.stringify(s.dirty[path]) !== JSON.stringify(sent[path])) late[path] = s.dirty[path]; });
      const withdrawn = sent ? withdrawnSince(sent) : [];
      const undeleted = sent ? undeletedSince(sent) : [];
      s.base = E.deepClone(saved);
      s.working = E.deepClone(saved);
      s.dirty = {};
      restoreUndeleted(undeleted); // first: a later edit of a restored element folds into its add
      const wholeFirst = (x) => (/^(stage|item):[a-z0-9_]+$/.test(x) ? 0 : /^sidelist:lst_[a-z0-9]{8}$/.test(x) ? 1 : 2);
      Object.keys(late).sort((a, b) => wholeFirst(a) - wholeFirst(b)).forEach((path) => {
        const entry = late[path];
        const p = P.parsePath(path);
        const exists = !!P.getAt(s.working, path);
        if (entry.deleted) { if (exists) s.remove(path); return; }
        if (p.whole && exists) { carryLateAdd(path, p, entry, sent[path] && sent[path].newContent); return; }
        if (p.whole) {
          if (p.kind === 'stage') s.addStage(E.deepClone(entry.newContent));
          else s.addItem(entry.parent, E.deepClone(entry.newContent));
          return;
        }
        s.set(path, entry.newContent, entry.note);
      });
      restoreWithdrawn(withdrawn);
    };

    s.rebase = (fresh, dropPaths) => {
      const keep = {};
      Object.keys(s.dirty).forEach((p) => { if ((dropPaths || []).indexOf(p) === -1) keep[p] = s.dirty[p]; });
      s.base = E.deepClone(fresh);
      s.working = E.deepClone(fresh);
      s.dirty = {};
      const wholeFirst = (x) => (/^(stage|item):[a-z0-9_]+$/.test(x) ? 0 : /^sidelist:lst_[a-z0-9]{8}$/.test(x) ? 1 : 2); // stages and items, then side lists (before their rows), then the rest
      Object.keys(keep).sort((a, b) => wholeFirst(a) - wholeFirst(b)).forEach((path) => {
        const entry = keep[path];
        const p = P.parsePath(path);
        if (entry.deleted) { P.removeWhole(s.working, path); s.dirty[path] = entry; return; }
        // an edit of something deleted meanwhile is not written locally (that would bring it back); it stays dirty so the save reports it
        if (!p.whole && typeof entry.baseRev === 'number' && !P.getAt(fresh, path)) { s.dirty[path] = entry; return; }
        // a pending whole add the fresh file already has (created by another client) is moot: keep the one that exists
        if (p.whole && entry.baseRev === null && P.getAt(s.working, path)) return;
        if (p.whole && entry.baseRev === null) P.addWhole(s.working, path, E.deepClone(entry.newContent), entry.parent);
        else if (p.kind === 'scalar') s.working[p.name] = entry.newContent;
        else writeLocal(path, entry.newContent, entry.note);
        s.dirty[path] = entry;
      });
    };

    return s;
  }

  const api = { createSession };
  const VT = (root.VT = root.VT || {});
  VT.session = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
