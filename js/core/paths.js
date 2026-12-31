// Dirty-path grammar ("meta.status", "stage:<id>.def", "item:<id>.value.entries.<key>", the component library's "component:<cmp>", "cmp:<cmp>.rec:<rec>", "block:<blk>", ...) and element lookup/placement in documents.
(function (root) {
  'use strict';

  /**
   * Parses a dirty path.
   * @param {string} path
   * @returns {{kind:string, whole:boolean, field?:string, name?:string, stageId?:string, itemId?:string, key?:string, userId?:string}}
   * kinds: meta, rules, riskRule (the template's risk rule element, template files only), templateDef, list (products|tags|roles|positions|versionManagerGrants), scalar (archiveAfterDays|refreshSeconds|exportFolder|backupFolder|enforcement), stage, stageDef, stageAccess (`stage:<id>.access`),
   * item, itemDef, itemValue, itemAccess (`item:<id>.access`), entry, user, screen (a linked screen element, `screen:<scr_id>`), sideList (`sidelist:<lst_id>`) and sideEntry (`sidelist:<lst_id>.entries.<row_id>`, a row of a side list), and the map-element kinds team
   * (`team:<position>:<usr>`) and manager (`manager:<usr>`) (version file), component (`component:<cmp_id>`, a component on the list of a version or template: map `components`), cmpRecord (`cmp:<cmp_id>.rec:<rec_id>`, a record of a component in a version:
   * `componentData.<cmp>.records.<rec>`), cmpField (`cmp:<cmp_id>.field:<fld_id>`, the value of a component field: `componentData.<cmp>.fields.<fld>`) and cmpFieldEntry (`cmp:<cmp_id>.field:<fld_id>.entries.<row_id>`, a row of a list value (no component field type has rows; the authorizer refuses it): `componentData.<cmp>.fields.<fld>.entries.<row>`),
   * block (`block:<blk_id>`, a block of a component file: map `blocks`), owner (`owner:<prd>:<usr>`, settings file), membership (`membership:<prd>:<usr>`), positionRole (`positionRole:<position>`) (permissions file), mcpTool (`mcpTool:<tool>`, config/mcp-admin.json: map `tools`), mcpRequest (`mcpRequest:<apr_id>`, an MCP request file: map `requests`), which carry `map` (the document key) and `key`. `whole` is true for add-as-a-whole-element paths (stage, item, user).
   * @throws {Error} on an unknown path, or when a path segment is a reserved object key ("Unsafe path key")
   */
  function parsePath(path) {
    let m;
    if ((m = /^meta\.([A-Za-z0-9_]+)$/.exec(path))) return { kind: 'meta', field: safe(path, m[1]), whole: false };
    if (path === 'rules') return { kind: 'rules', whole: false };
    if (path === 'riskRule') return { kind: 'riskRule', whole: false };
    if (path === 'def') return { kind: 'templateDef', whole: false };
    if (path === 'products' || path === 'tags' || path === 'roles' || path === 'positions' || path === 'versionManagerGrants' || path === 'statuses') return { kind: 'list', name: path, whole: false };
    if (path === 'archiveAfterDays' || path === 'refreshSeconds' || path === 'exportFolder' || path === 'backupFolder' || path === 'enforcement') return { kind: 'scalar', name: path, whole: false };
    if ((m = /^stage:([a-z0-9_]+)(\.def|\.access)?$/.exec(path))) {
      safe(path, m[1]);
      if (m[2]) return { kind: m[2] === '.def' ? 'stageDef' : 'stageAccess', stageId: m[1], whole: false };
      return { kind: 'stage', stageId: m[1], whole: true };
    }
    if ((m = /^item:([a-z0-9_]+)(?:(\.def)|(\.value)|(\.access)|\.value\.entries\.([A-Za-z0-9_-]+))?$/.exec(path))) {
      safe(path, m[1]);
      if (m[2]) return { kind: 'itemDef', itemId: m[1], whole: false };
      if (m[3]) return { kind: 'itemValue', itemId: m[1], whole: false };
      if (m[4]) return { kind: 'itemAccess', itemId: m[1], whole: false };
      if (m[5]) return { kind: 'entry', itemId: m[1], key: safe(path, m[5]), whole: false };
      return { kind: 'item', itemId: m[1], whole: true };
    }
    if ((m = /^screen:(scr_[a-z0-9]{8})$/.exec(path))) return { kind: 'screen', screenId: m[1], whole: false };
    if ((m = /^component:(cmp_[a-z0-9]{8})$/.exec(path))) return { kind: 'component', map: 'components', key: m[1], whole: false };
    if ((m = /^cmp:(cmp_[a-z0-9]{8})\.rec:(rec_[a-z0-9]{8})$/.exec(path))) return { kind: 'cmpRecord', componentId: m[1], recordId: m[2], whole: false };
    if ((m = /^cmp:(cmp_[a-z0-9]{8})\.field:(fld_[a-z0-9]{8})(?:\.entries\.(row_[a-z0-9]{8}))?$/.exec(path))) {
      return m[3] ? { kind: 'cmpFieldEntry', componentId: m[1], fieldId: m[2], key: m[3], whole: false } : { kind: 'cmpField', componentId: m[1], fieldId: m[2], whole: false };
    }
    if ((m = /^block:(blk_[a-z0-9]{8})$/.exec(path))) return { kind: 'block', map: 'blocks', key: m[1], whole: false };
    if ((m = /^sidelist:(lst_[a-z0-9]{8})(?:\.entries\.(row_[a-z0-9]{8}))?$/.exec(path))) {
      return m[2] ? { kind: 'sideEntry', listId: m[1], key: m[2], whole: false } : { kind: 'sideList', listId: m[1], whole: false };
    }
    const mapKind = /^(team|manager|owner|lead|membership|positionRole|mcpTool|mcpRequest):(.+)$/.exec(path);
    if (mapKind && MAP_KEYS[mapKind[1]].test(mapKind[2])) {
      mapKind[2].split(':').forEach((part) => safe(path, part));
      return { kind: mapKind[1], map: MAP_NAMES[mapKind[1]], key: mapKind[2], whole: false };
    }
    if ((m = /^user:([a-z0-9_]+)$/.exec(path))) return { kind: 'user', userId: safe(path, m[1]), whole: true };
    throw new Error('Unknown path: ' + path);
  }

  const RESERVED = ['__proto__', 'constructor', 'prototype'];
  /** Map-element kinds besides linked screens: document key and the shape of the element key (membership and owner keys are "<prd>:<usr>", a team key "<position>:<usr>"). */
  const MAP_NAMES = { team: 'team', manager: 'managers', owner: 'owners', lead: 'leads', membership: 'memberships', positionRole: 'positionRoles', mcpTool: 'tools', mcpRequest: 'requests' };
  const MAP_KEYS = { team: /^[a-z][a-z0-9_]*:[a-z0-9_]+$/, manager: /^[a-z0-9_]+$/, owner: /^[a-z0-9_]+:[a-z0-9_]+$/, lead: /^[a-z0-9_]+:[a-z0-9_]+$/, membership: /^[a-z0-9_]+:[a-z0-9_]+$/, positionRole: /^[a-z][a-z0-9_]*$/, mcpTool: /^[a-z][a-z0-9_]*$/, mcpRequest: /^apr_[a-z0-9]{8}$/ };

  /** @param {string} path @param {string} key a captured path segment @returns {string} key; throws if it is a reserved object key */
  function safe(path, key) {
    if (RESERVED.indexOf(key) !== -1) throw new Error('Unsafe path key: ' + path);
    return key;
  }

  /** @param {*} v @returns {boolean} true for a non-null, non-array object */
  function isPlain(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }

  /** @param {{kind:string, screenId?:string, listId?:string, map?:string, key?:string}} p parsed path @returns {{map:string, key:string}} the document map and key of a map-element path (linked screens and side lists included) */
  function slotOf(p) {
    if (p.kind === 'screen') return { map: 'linkedScreens', key: p.screenId };
    if (p.kind === 'sideList') return { map: 'sideLists', key: p.listId };
    return { map: p.map, key: p.key };
  }

  /**
   * The records map of one component in a version (`componentData.<cmp>.records`).
   * @param {Object} doc @param {string} componentId @param {boolean} create make the missing containers (a first record creates them, like a first linked screen) @returns {Object|null} null when absent and not created
   */
  function recordsOf(doc, componentId, create) {
    if (!isPlain(doc.componentData)) { if (!create) return null; doc.componentData = {}; }
    const holder = Object.prototype.hasOwnProperty.call(doc.componentData, componentId) ? doc.componentData[componentId] : undefined;
    if (!isPlain(holder)) { if (!create) return null; doc.componentData[componentId] = {}; }
    const c = doc.componentData[componentId];
    if (!isPlain(c.records)) { if (!create) return null; c.records = {}; }
    return c.records;
  }

  /**
   * The field container of one component in a version (`componentData.<cmp>.fields.<fld>`): a scalar field's value element, or for a list field a plain {entries} holder.
   * @param {Object} doc @param {string} componentId @param {boolean} create make the missing containers @returns {Object|null} the `fields` map; null when absent and not created
   */
  function fieldsOf(doc, componentId, create) {
    if (!isPlain(doc.componentData)) { if (!create) return null; doc.componentData = {}; }
    if (!isPlain(Object.prototype.hasOwnProperty.call(doc.componentData, componentId) ? doc.componentData[componentId] : undefined)) { if (!create) return null; doc.componentData[componentId] = {}; }
    const c = doc.componentData[componentId];
    if (!isPlain(c.fields)) { if (!create) return null; c.fields = {}; }
    return c.fields;
  }

  /** @param {string} path @returns {{map:string, key:string}|null} where a map-element path (screen, side list, team, manager, owner, membership, positionRole, component, block) lives in the document; null for any other kind (a side-list row lives inside its list) */
  function mapSlot(path) {
    const p = parsePath(path);
    return p.kind === 'screen' || p.kind === 'sideList' || p.map ? slotOf(p) : null;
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
      case 'riskRule': return doc.riskRule;
      case 'templateDef': return doc.def;
      case 'list': case 'scalar': return doc[p.name];
      case 'stage': return findStage(doc, p.stageId) || undefined;
      case 'stageDef': { const s = findStage(doc, p.stageId); return s ? s.def : undefined; }
      case 'stageAccess': { const s = findStage(doc, p.stageId); return s ? s.access : undefined; }
      case 'user': return doc.users ? doc.users[p.userId] : undefined;
      case 'screen': case 'sideList': case 'team': case 'manager': case 'owner': case 'lead': case 'membership': case 'positionRole': case 'component': case 'block': case 'mcpTool': case 'mcpRequest': {
        const slot = slotOf(p);
        return isPlain(doc[slot.map]) && Object.prototype.hasOwnProperty.call(doc[slot.map], slot.key) ? doc[slot.map][slot.key] : undefined;
      }
      case 'cmpRecord': {
        const records = recordsOf(doc, p.componentId, false);
        return records && Object.prototype.hasOwnProperty.call(records, p.recordId) ? records[p.recordId] : undefined;
      }
      case 'cmpField': case 'cmpFieldEntry': {
        const fields = fieldsOf(doc, p.componentId, false);
        const f = fields && Object.prototype.hasOwnProperty.call(fields, p.fieldId) ? fields[p.fieldId] : undefined;
        if (p.kind === 'cmpField') return f;
        return isPlain(f) && isPlain(f.entries) && Object.prototype.hasOwnProperty.call(f.entries, p.key) ? f.entries[p.key] : undefined;
      }
      case 'sideEntry': {
        const list = getAt(doc, 'sidelist:' + p.listId);
        return isPlain(list) && isPlain(list.entries) && Object.prototype.hasOwnProperty.call(list.entries, p.key) ? list.entries[p.key] : undefined;
      }
      default: {
        const f = findItem(doc, p.itemId);
        if (!f) return undefined;
        if (p.kind === 'item') return f.item;
        if (p.kind === 'itemDef') return f.item.def;
        if (p.kind === 'itemValue') return f.item.value;
        if (p.kind === 'itemAccess') return f.item.access;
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
      case 'riskRule': doc.riskRule = el; return true;
      case 'templateDef': doc.def = el; return true;
      case 'list': case 'scalar': doc[p.name] = el; return true;
      case 'user': doc.users = doc.users || {}; doc.users[p.userId] = el; return true;
      case 'screen': case 'sideList': case 'team': case 'manager': case 'owner': case 'lead': case 'membership': case 'positionRole': case 'component': case 'block': case 'mcpTool': case 'mcpRequest': {
        const slot = slotOf(p);
        if (!isPlain(doc[slot.map])) doc[slot.map] = {};
        doc[slot.map][slot.key] = el;
        return true;
      }
      case 'cmpRecord': recordsOf(doc, p.componentId, true)[p.recordId] = el; return true;
      case 'cmpField': fieldsOf(doc, p.componentId, true)[p.fieldId] = el; return true;
      case 'cmpFieldEntry': {
        const fields = fieldsOf(doc, p.componentId, true);
        if (!isPlain(fields[p.fieldId])) fields[p.fieldId] = {};
        if (!isPlain(fields[p.fieldId].entries)) fields[p.fieldId].entries = {};
        fields[p.fieldId].entries[p.key] = el;
        return true;
      }
      case 'sideEntry': {
        const list = getAt(doc, 'sidelist:' + p.listId);
        if (!isPlain(list)) return false;
        if (!isPlain(list.entries)) list.entries = {};
        list.entries[p.key] = el;
        return true;
      }
      case 'stage': {
        const i = (doc.stages || []).findIndex((s) => s.id === p.stageId);
        if (i === -1) return false;
        doc.stages[i] = el;
        return true;
      }
      case 'stageDef': { const s = findStage(doc, p.stageId); if (!s) return false; s.def = el; return true; }
      case 'stageAccess': { const s = findStage(doc, p.stageId); if (!s) return false; s.access = el; return true; }
      default: {
        const f = findItem(doc, p.itemId);
        if (!f) return false;
        if (p.kind === 'item') { f.stage.items[f.stage.items.indexOf(f.item)] = el; return true; }
        if (p.kind === 'itemDef') { f.item.def = el; relocate(doc, f); return true; }
        if (p.kind === 'itemAccess') { f.item.access = el; return true; }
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

  /**
   * Removes one element (permanent deletion; merge, session): a stage with its fields, a field, a list row, or a map element. A version component takes its data along.
   * @param {Object} doc mutated in place @param {string} path
   * @returns {boolean} false if the element is not there or the path is not of a removable kind
   */
  function removeWhole(doc, path) {
    const p = parsePath(path);
    if (getAt(doc, path) === undefined) return false;
    switch (p.kind) {
      case 'stage': doc.stages.splice(doc.stages.findIndex((s) => s.id === p.stageId), 1); return true;
      case 'item': { const f = findItem(doc, p.itemId); f.stage.items.splice(f.stage.items.indexOf(f.item), 1); return true; }
      case 'entry': delete findItem(doc, p.itemId).item.value.entries[p.key]; return true;
      case 'sideEntry': delete getAt(doc, 'sidelist:' + p.listId).entries[p.key]; return true;
      case 'cmpRecord': delete recordsOf(doc, p.componentId, false)[p.recordId]; return true;
      case 'user': delete doc.users[p.userId]; return true;
      case 'screen': case 'sideList': case 'team': case 'manager': case 'owner': case 'lead': case 'component': case 'block': {
        const slot = slotOf(p);
        delete doc[slot.map][slot.key];
        if (p.kind === 'component' && isPlain(doc.componentData)) delete doc.componentData[slot.key];
        return true;
      }
      default: return false;
    }
  }

  const api = { parsePath, mapSlot, recordsOf, fieldsOf, findStage, findItem, getAt, setAt, ensureItemValue, addWhole, removeWhole };
  const VT = (root.VT = root.VT || {});
  VT.paths = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
