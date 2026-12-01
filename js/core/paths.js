// Dirty-path grammar ("meta.status", "stage:<id>.def", "item:<id>.value.entries.<key>", ...) and element lookup/placement in documents.
(function (root) {
  'use strict';

  /**
   * Parses a dirty path.
   * @param {string} path
   * @returns {{kind:string, whole:boolean, field?:string, name?:string, stageId?:string, itemId?:string, key?:string, userId?:string}}
   * kinds: meta, rules, templateDef, list (products|roles), scalar (archiveAfterDays|refreshSeconds), stage, stageDef,
   * item, itemDef, itemValue, entry, user, screen (a linked screen element, `screen:<scr_id>`). `whole` is true for add-as-a-whole-element
   * paths (stage, item, user).
   * @throws {Error} on an unknown path, or when a path segment is a reserved object key ("Unsafe path key")
   */
  function parsePath(path) {
    let m;
    if ((m = /^meta\.([A-Za-z0-9_]+)$/.exec(path))) return { kind: 'meta', field: safe(path, m[1]), whole: false };
    if (path === 'rules') return { kind: 'rules', whole: false };
    if (path === 'def') return { kind: 'templateDef', whole: false };
    if (path === 'products' || path === 'roles') return { kind: 'list', name: path, whole: false };
    if (path === 'archiveAfterDays' || path === 'refreshSeconds') return { kind: 'scalar', name: path, whole: false };
    if ((m = /^stage:([a-z0-9_]+)(\.def)?$/.exec(path))) {
      safe(path, m[1]);
      return m[2] ? { kind: 'stageDef', stageId: m[1], whole: false } : { kind: 'stage', stageId: m[1], whole: true };
    }
    if ((m = /^item:([a-z0-9_]+)(?:(\.def)|(\.value)|\.value\.entries\.([A-Za-z0-9_-]+))?$/.exec(path))) {
      safe(path, m[1]);
      if (m[2]) return { kind: 'itemDef', itemId: m[1], whole: false };
      if (m[3]) return { kind: 'itemValue', itemId: m[1], whole: false };
      if (m[4]) return { kind: 'entry', itemId: m[1], key: safe(path, m[4]), whole: false };
      return { kind: 'item', itemId: m[1], whole: true };
    }
    if ((m = /^screen:(scr_[a-z0-9]{8})$/.exec(path))) return { kind: 'screen', screenId: m[1], whole: false };
    if ((m = /^user:([a-z0-9_]+)$/.exec(path))) return { kind: 'user', userId: safe(path, m[1]), whole: true };
    throw new Error('Unknown path: ' + path);
  }

  const RESERVED = ['__proto__', 'constructor', 'prototype'];

  /** @param {string} path @param {string} key a captured path segment @returns {string} key; throws if it is a reserved object key */
  function safe(path, key) {
    if (RESERVED.indexOf(key) !== -1) throw new Error('Unsafe path key: ' + path);
    return key;
  }

  /** @param {*} v @returns {boolean} true for a non-null, non-array object */
  function isPlain(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }

  /** @param {Object} doc @param {string} stageId @returns {Object|null} the stage object */
  function findStage(doc, stageId) {
    return (doc.stages || []).find((s) => s.id === stageId) || null;
  }

  /** @param {Object} doc @param {string} itemId @returns {{stage:Object, item:Object}|null} */
  function findItem(doc, itemId) {
    for (const stage of doc.stages || []) {
      const item = (stage.items || []).find((i) => i.id === itemId);
      if (item) return { stage, item };
    }
    return null;
  }

  /** @param {Object} doc @param {string} path @returns {Object|*|undefined} element (or stage/item/scalar value for those kinds) or undefined */
  function getAt(doc, path) {
    const p = parsePath(path);
    switch (p.kind) {
      case 'meta': return doc.meta ? doc.meta[p.field] : undefined;
      case 'rules': return doc.rules;
      case 'templateDef': return doc.def;
      case 'list': case 'scalar': return doc[p.name];
      case 'stage': return findStage(doc, p.stageId) || undefined;
      case 'stageDef': { const s = findStage(doc, p.stageId); return s ? s.def : undefined; }
      case 'user': return doc.users ? doc.users[p.userId] : undefined;
      case 'screen': return isPlain(doc.linkedScreens) && Object.prototype.hasOwnProperty.call(doc.linkedScreens, p.screenId) ? doc.linkedScreens[p.screenId] : undefined;
      default: {
        const f = findItem(doc, p.itemId);
        if (!f) return undefined;
        if (p.kind === 'item') return f.item;
        if (p.kind === 'itemDef') return f.item.def;
        if (p.kind === 'itemValue') return f.item.value;
        return f.item.value && f.item.value.entries ? f.item.value.entries[p.key] : undefined;
      }
    }
  }

  /**
   * def.stageId is the authoritative parent of an item (DATA_MODEL §6): moves the item (value included) to that stage when it
   * names an existing stage other than the one holding it. Absent or unknown stageId: the item stays where it is.
   * @param {Object} doc mutated @param {{stage:Object, item:Object}} found
   */
  function relocate(doc, found) {
    const target = found.item.def && found.item.def.stageId;
    if (!target || target === found.stage.id) return;
    const dest = findStage(doc, target);
    if (!dest) return;
    found.stage.items.splice(found.stage.items.indexOf(found.item), 1);
    dest.items = dest.items || [];
    dest.items.push(found.item);
  }

  /**
   * Puts an element (or scalar) at a path, replacing the existing one. The container must exist.
   * An item def whose stageId names another existing stage also moves the item there (see relocate).
   * @param {Object} doc mutated in place
   * @param {string} path
   * @param {Object|*} el
   * @returns {boolean} false if the container (stage/item) does not exist
   */
  function setAt(doc, path, el) {
    const p = parsePath(path);
    switch (p.kind) {
      case 'meta': doc.meta = doc.meta || {}; doc.meta[p.field] = el; return true;
      case 'rules': doc.rules = el; return true;
      case 'templateDef': doc.def = el; return true;
      case 'list': case 'scalar': doc[p.name] = el; return true;
      case 'user': doc.users = doc.users || {}; doc.users[p.userId] = el; return true;
      case 'screen': if (!isPlain(doc.linkedScreens)) doc.linkedScreens = {}; doc.linkedScreens[p.screenId] = el; return true;
      case 'stage': {
        const i = (doc.stages || []).findIndex((s) => s.id === p.stageId);
        if (i === -1) return false;
        doc.stages[i] = el;
        return true;
      }
      case 'stageDef': { const s = findStage(doc, p.stageId); if (!s) return false; s.def = el; return true; }
      default: {
        const f = findItem(doc, p.itemId);
        if (!f) return false;
        if (p.kind === 'item') { f.stage.items[f.stage.items.indexOf(f.item)] = el; return true; }
        if (p.kind === 'itemDef') { f.item.def = el; relocate(doc, f); return true; }
        if (p.kind === 'itemValue') {
          const entries = f.item.value && f.item.value.entries;
          f.item.value = el;
          if (entries !== undefined && el.entries === undefined) el.entries = entries;
          return true;
        }
        if (!f.item.value) return false;
        f.item.value.entries = f.item.value.entries || {};
        f.item.value.entries[p.key] = el;
        return true;
      }
    }
  }

  /**
   * Creates the value element of an item that exists but has none (dynamic list rows can be the first thing written to a field). Never replaces one.
   * @param {Object} doc mutated in place @param {string} itemId @param {Object} el the new value element
   * @returns {boolean} false if the item does not exist
   */
  function ensureItemValue(doc, itemId, el) {
    const f = findItem(doc, itemId);
    if (!f) return false;
    if (!f.item.value) f.item.value = el;
    return true;
  }

  /**
   * Adds a whole stage, item or user. Stages append to doc.stages; items append to the stage named by their def.stageId when it
   * exists, else to parentStageId.
   * @param {Object} doc mutated in place
   * @param {string} path "stage:<id>" | "item:<id>" | "user:<id>"
   * @param {Object} obj the whole stage/item/user element
   * @param {string} [parentStageId] required for items
   * @returns {boolean} false if the parent stage does not exist or the path is not a whole path
   */
  function addWhole(doc, path, obj, parentStageId) {
    const p = parsePath(path);
    if (p.kind === 'stage') { doc.stages = doc.stages || []; doc.stages.push(obj); return true; }
    if (p.kind === 'user') { doc.users = doc.users || {}; doc.users[p.userId] = obj; return true; }
    if (p.kind === 'item') {
      const own = obj && obj.def && obj.def.stageId ? findStage(doc, obj.def.stageId) : null;
      const s = own || findStage(doc, parentStageId);
      if (!s) return false;
      s.items = s.items || [];
      s.items.push(obj);
      return true;
    }
    return false;
  }

  const api = { parsePath, findStage, findItem, getAt, setAt, ensureItemValue, addWhole };
  const VT = (root.VT = root.VT || {});
  VT.paths = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
