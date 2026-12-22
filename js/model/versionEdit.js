// Pure logic of the version form (SPEC 5.4/5.6): value-data merging, "updated by" info, history rows, stale dirty paths, stage resolving and per-stage dirty/stale marks, unsaved-change count, field status mark, new-version validation, Hebrew texts.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const E = isNode ? require('../core/elements.js') : root.VT.elements;
  const P = isNode ? require('../core/paths.js') : root.VT.paths;
  const CMP = isNode ? require('./compute.js') : root.VT.compute;

  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

  const isEmptyEntry = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

  /**
   * New value.data after an edit: keys of `partial` replace those of `data`; a key whose new value is empty (undefined, null, "", []) is removed.
   * @param {Object} data current value.data @param {Object} partial changed keys @returns {Object} a new object (inputs untouched)
   */
  function mergeData(data, partial) {
    const out = Object.assign({}, data);
    Object.keys(partial).forEach((k) => {
      if (isEmptyEntry(partial[k])) delete out[k];
      else out[k] = partial[k];
    });
    return out;
  }

  /**
   * Most recent real edit of an item's value or its entries (what "updated by X, Y ago" shows).
   * @param {{value?:Object}} item @returns {{by:{id:string,name:string}, at:string, note:string}|null} null when never edited (or no value)
   */
  function updateInfo(item) {
    const v = item.value;
    if (!v) return null;
    const cands = [];
    if (v.rev > 1 || !E.isEmptyValueContent(E.contentOf(v))) cands.push(v);
    Object.keys(v.entries || {}).forEach((k) => cands.push(v.entries[k]));
    if (cands.length === 0) return null;
    const best = cands.reduce((a, c) => (c.at > a.at ? c : a));
    return { by: best.by, at: best.at, note: best.note || '' };
  }

  /**
   * @param {Object|undefined} el an element @returns {{rev:number, by:Object, at:string, note:string, content:Object, current:boolean}[]}
   * the current content first, then up to HISTORY_LIMIT previous ones (newest first); [] when el is missing
   */
  function historyRows(el) {
    if (!el) return [];
    const rows = [{ rev: el.rev, by: el.by, at: el.at, note: el.note || '', content: E.contentOf(el), current: true }];
    (el.history || []).slice(0, E.HISTORY_LIMIT).forEach((h) => rows.push({ rev: h.rev, by: h.by, at: h.at, note: h.note || '', content: h.value, current: false }));
    return rows;
  }

  /**
   * The reason given when a status field became "blocked": the note of the newest edit of the value within the current run of "blocked" states (current content first, then the history).
   * @param {Object} item @returns {string} '' when the field is not blocked or no reason was recorded
   */
  function blockedReason(item) {
    const rows = historyRows(item.value);
    for (let i = 0; i < rows.length; i++) {
      const status = ((rows[i].content || {}).data || {}).status;
      if (status !== 'blocked') return '';
      if (rows[i].note) return rows[i].note;
    }
    return '';
  }

  /** @param {Object} item @returns {{key:string|null, el:Object}[]} elements whose history is worth showing: the value, then each entry (key = entry id) */
  function historySources(item) {
    const out = [];
    if (item.value) out.push({ key: null, el: item.value });
    Object.keys((item.value && item.value.entries) || {}).forEach((k) => out.push({ key: k, el: item.value.entries[k] }));
    return out;
  }

  /**
   * Dirty elements that another user changed on disk since this session loaded them (the form marks these "changed in the background").
   * @param {{base:Object, dirty:Object<string,{baseRev:number|null}>}} session after session.rebase(fresh)
   * @returns {string[]} dirty paths whose element in `base` has a different rev than the one the edit started from
   */
  function staleDirtyPaths(session) {
    return Object.keys(session.dirty).filter((path) => {
      const entry = session.dirty[path];
      if (entry.baseRev === null || entry.baseRev === undefined) return false;
      let el;
      try { el = P.getAt(session.base, path); } catch (e) { return false; }
      return !!el && typeof el.rev === 'number' && el.rev !== entry.baseRev;
    });
  }

  /** @param {Object} stage @returns {boolean} the form shows it: not hidden */
  const isShownStage = (stage) => !stage.def.hidden;

  /**
   * The stage the form shows: the requested one when it is shown in the form, else the version's current stage (compute.stageForNow), else null.
   * @param {{stages?:Object[]}} doc version document @param {string|null|undefined} requestedId stage id from the route or a click
   * @returns {string|null}
   */
  function resolveStage(doc, requestedId) {
    const wanted = (doc.stages || []).find((s) => s.id === requestedId);
    if (wanted && isShownStage(wanted)) return wanted.id;
    const now = CMP.stageForNow(doc);
    return now ? now.id : null;
  }

  /**
   * The stage a save has just completed (QA 46): a shown stage that is "done" in `after` and was not in `before`. When several qualify, the one the user was on (`preferredId`) wins, else the first.
   * @param {{stages?:Object[]}} before document before the save @param {{stages?:Object[]}} after document after the save @param {string|null} [preferredId] stage shown while saving
   * @returns {{id:string, title:string, next:{id:string,title:string}|null, allDone:boolean}|null} next = the stage shown after it (in def.order; null for the last one); allDone = every shown stage is passed (done, or without a counted field, like compute.stageForNow); null when no stage was completed
   */
  function completedStage(before, after, preferredId) {
    const shown = CMP.visibleStages;
    const wasDone = {};
    shown(before).forEach((s) => { wasDone[s.id] = CMP.stageState(s) === 'done'; });
    const stages = shown(after);
    const fresh = stages.filter((s) => CMP.stageState(s) === 'done' && wasDone[s.id] === false);
    if (!fresh.length) return null;
    const hit = fresh.find((s) => s.id === preferredId) || fresh[0];
    const next = stages[stages.indexOf(hit) + 1];
    return { id: hit.id, title: hit.def.title, next: next ? { id: next.id, title: next.def.title } : null, allDone: stages.every(CMP.stagePassed) };
  }

  /** @param {string} path dirty path @returns {{kind:string, itemId?:string, stageId?:string, listId?:string}|null} parsed, null for an unparsable path */
  function parseOrNull(path) {
    try { return P.parsePath(path); } catch (e) { return null; }
  }

  const ITEM_KINDS = ['item', 'itemDef', 'itemValue', 'itemAccess', 'entry'];

  /**
   * Edited and stale fields per stage, for the badges of the stage pipeline: every field counts once however many of its elements changed. Edits of the version meta count under "meta";
   * side lists, linked screens, the team and the rules belong to no stage and are ignored.
   * @param {{working:Object, dirty:Object}} session @param {string[]} stalePaths dirty paths another user changed on disk (staleDirtyPaths)
   * @returns {Object<string,{dirty:number, stale:number}>} stage id (or "meta") -> counts; only entries with something to show
   */
  function stageMarks(session, stalePaths) {
    const dirtyFields = {};
    const staleFields = {};
    const metaDirty = {};
    const add = (path, itemSet, metaSet) => {
      const p = parseOrNull(path);
      if (!p) return;
      if (p.kind === 'meta') { if (metaSet) metaSet[path] = true; return; }
      if (ITEM_KINDS.indexOf(p.kind) !== -1) itemSet[p.itemId] = true;
    };
    Object.keys(session.dirty).forEach((path) => add(path, dirtyFields, metaDirty));
    (stalePaths || []).forEach((path) => add(path, staleFields, null));
    const out = {};
    const bump = (itemId, field) => {
      const found = P.findItem(session.working, itemId);
      if (!found) return;
      out[found.stage.id] = out[found.stage.id] || { dirty: 0, stale: 0 };
      out[found.stage.id][field]++;
    };
    Object.keys(dirtyFields).forEach((id) => bump(id, 'dirty'));
    Object.keys(staleFields).forEach((id) => bump(id, 'stale'));
    if (Object.keys(metaDirty).length) out.meta = { dirty: Object.keys(metaDirty).length, stale: 0 };
    return out;
  }

  /**
   * "N unsaved changes": distinct edited elements. A field (value, entries, definition) counts once, a side list with its rows counts once; meta keys, team members, managers, screens count one each.
   * @param {{dirty:Object}} session @returns {number}
   */
  function dirtyCount(session) {
    const keys = {};
    Object.keys(session.dirty).forEach((path) => {
      const p = parseOrNull(path);
      let key = path;
      if (p && ITEM_KINDS.indexOf(p.kind) !== -1) key = 'item:' + p.itemId;
      else if (p && (p.kind === 'stage' || p.kind === 'stageDef' || p.kind === 'stageAccess')) key = 'stage:' + p.stageId;
      else if (p && (p.kind === 'sideList' || p.kind === 'sideEntry')) key = 'sidelist:' + p.listId;
      else if (p && p.kind === 'cmpFieldEntry') key = 'cmp:' + p.componentId + '.field:' + p.fieldId;
      keys[key] = true;
    });
    return Object.keys(keys).length;
  }

  /** @param {string} path @returns {boolean} the path belongs to the team notebook (a side list or its row, or a linked screen) */
  const isNotebookPath = (path) => path.indexOf('sidelist:') === 0 || path.indexOf('screen:') === 0 || path.indexOf('component:') === 0 || path.indexOf('cmp:') === 0;

  /** @param {{dirty:Object}} session @returns {string[]} the pending paths of the team notebook only: side lists and their rows, linked screens, the component list and component records */
  const notebookDirtyPaths = (session) => Object.keys(session.dirty).filter(isNotebookPath);

  /**
   * "N unsaved changes" of the team notebook alone: a side list with its rows counts once, each screen, component list entry, component record and general-info field (with its list rows) once; form, team and structure edits are not counted.
   * @param {{dirty:Object}} session @returns {number}
   */
  function notebookDirtyCount(session) {
    const keys = {};
    notebookDirtyPaths(session).forEach((path) => {
      const p = parseOrNull(path);
      keys[p && (p.kind === 'sideList' || p.kind === 'sideEntry') ? 'sidelist:' + p.listId : p && p.kind === 'cmpFieldEntry' ? 'cmp:' + p.componentId + '.field:' + p.fieldId : path] = true;
    });
    return Object.keys(keys).length;
  }

  /**
   * Status icon of a field row.
   * @param {Object} item field with def and value @param {{locked?:boolean, waiting?:string[]}} state locked = closed by a dependency; waiting = positions the field waits to have staffed
   * @returns {'locked'|'blocked'|'done'|'na'|'in_progress'|'decision'|'empty'}
   */
  function fieldMark(item, state) {
    if ((state && state.locked) || (state && state.waiting && state.waiting.length)) return 'locked';
    if (CMP.isItemBlocked(item)) return 'blocked';
    if (CMP.isItemComplete(item)) return CMP.hasValidNA(item) || CMP.hasValidNoContent(item) ? 'na' : 'done';
    if (CMP.isItemFilled(item)) return 'in_progress';
    return item.def.type === 'approval' || item.def.type === 'gonogo' ? 'decision' : 'empty';
  }

  /** @param {{dirty:Object}} session @param {string} screenId @returns {boolean} true if that linked screen has a pending edit or add */
  function isScreenDirty(session, screenId) {
    return !!session.dirty['screen:' + screenId];
  }

  /** @param {{dirty:Object}} session @param {string} listId @returns {boolean} true if that side list, or one of its rows, has a pending edit or add */
  function isSideListDirty(session, listId) {
    const own = 'sidelist:' + listId;
    return Object.keys(session.dirty).some((p) => p === own || p.indexOf(own + '.') === 0);
  }

  /** @param {{dirty:Object}} session @param {string} cmpId @returns {boolean} the component's list entry or one of its records is pending (the notebook tab mark) */
  function isComponentDirty(session, cmpId) {
    return Object.keys(session.dirty).some((p) => p === 'component:' + cmpId || p.indexOf('cmp:' + cmpId + '.') === 0);
  }

  /** @param {{dirty:Object}} session @param {string} itemId @returns {boolean} true if the field's value, entries, definition or whole add is pending */
  function isItemDirty(session, itemId) {
    const own = 'item:' + itemId;
    return Object.keys(session.dirty).some((p) => p === own || p.indexOf(own + '.') === 0);
  }

  /**
   * @param {{name:string, versionNumber:string, productId:string, templateId:string, plannedRelease:string}} input
   * @returns {('name'|'versionNumber'|'productId'|'templateId'|'plannedRelease')[]} invalid fields in form order; [] when acceptable
   */
  function validateNewVersion(input) {
    const errors = [];
    if (!String(input.name || '').trim()) errors.push('name');
    if (!String(input.versionNumber || '').trim()) errors.push('versionNumber');
    if (!input.productId) errors.push('productId');
    if (!input.templateId) errors.push('templateId');
    if (input.plannedRelease) {
      const d = new Date(input.plannedRelease + 'T00:00:00Z');
      const ok = DATE_RE.test(input.plannedRelease) && !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === input.plannedRelease;
      if (!ok) errors.push('plannedRelease');
    }
    return errors;
  }

  /** @param {'unknown'|'not-decision'|'role'|'unstaffed'|'not-slot'|'invalid'|'comment'} reason refusal from versions.applyDecision @param {string} [roleLabel] role needed @returns {string} Hebrew message */
  function decisionError(reason, roleLabel) {
    switch (reason) {
      case 'role': return 'אינך משובץ לתפקיד שמבצע את השדה' + (roleLabel ? ' (' + roleLabel + ')' : '');
      case 'unstaffed': return 'התפקיד טרם שובץ בגירסה' + (roleLabel ? ' (' + roleLabel + ')' : '') + ', ולכן אי אפשר לרשום החלטה';
      case 'not-slot': return 'התפקיד אינו מבצע את השדה';
      case 'comment': return 'דחייה דורשת הערה';
      case 'invalid': return 'החלטה לא חוקית';
      default: return 'לא ניתן לרשום החלטה בשדה זה';
    }
  }

  /** @param {{stageId?:string, itemId?:string, title?:string, label?:string}} dep entry from rules.itemEditState / stageDependencies @returns {string} what the dependency waits for */
  function dependencyText(dep) {
    return dep.itemId ? 'השדה "' + dep.label + '"' : 'השלב "' + dep.title + '"';
  }

  /** @param {string} productName @param {string} versionNumber @returns {string} "<product>_<number>.csv" without characters illegal in file names */
  function csvFileName(productName, versionNumber) {
    const clean = (s) => String(s).replace(/[\\/:*?"<>|\s\x00-\x1f]/g, '_');
    return clean(productName) + '_' + clean(versionNumber) + '.csv';
  }

  const api = { mergeData, updateInfo, historyRows, blockedReason, historySources, staleDirtyPaths, resolveStage, completedStage, stageMarks, dirtyCount, notebookDirtyPaths, notebookDirtyCount, fieldMark, isItemDirty, isScreenDirty, isSideListDirty, isComponentDirty, validateNewVersion, decisionError, dependencyText, csvFileName };
  const VT = (root.VT = root.VT || {});
  VT.versionEdit = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
