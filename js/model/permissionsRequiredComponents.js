// Component library requirement rules (pure, SPEC 5.13): content checks and requirements of the component paths (a version's `component:<cmp>` list entries, `cmp:<cmp>.rec:<rec>` table rows and `cmp:<cmp>.field:<fld>` field values: the member-or-manager tier; a template's list: template.edit; component files (def and blocks) and components/environments.json: components.manage), the released/cancelled lock that holds even with enforcement off, the new-version rule (a copy of the template's list, no data), and the shape of an archived version's snapshot.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const P = isNode ? require('../core/paths.js') : root.VT.paths;
  const E = isNode ? require('../core/elements.js') : root.VT.elements;
  const IDS = isNode ? require('../core/ids.js') : root.VT.ids;
  const VC = isNode ? require('./versionComponents.js') : root.VT.versionComponents;
  const SLR = isNode ? require('./permissionsRequiredSideLists.js') : root.VT.permissionsRequiredSideLists;
  const B = isNode ? require('./componentBlocks.js') : root.VT.componentBlocks;

  const ENTRY_KEYS = ['order', 'hidden'];
  const RECORD_KEYS = ['blockId', 'cells', 'status', 'order', 'hidden'];
  const DEF_KEYS = ['name', 'description', 'hidden'];
  const BLOCK_KEYS = ['type', 'title', 'order', 'hidden', 'config'];
  const FIELD_KEYS = ['id', 'label', 'type', 'wide', 'hidden', 'options'];
  const COLUMN_KEYS = ['id', 'label', 'kind', 'hidden', 'options'];
  const STATUS_KEYS = ['id', 'label', 'hidden'];
  const ENV_KEYS = ['label', 'order', 'hidden'];
  const SNAPSHOT_KEYS = ['at', 'environments', 'components'];
  const MAX_STATUSES = 50;
  const MAX_FIELDS = 100;
  const MAX_COLUMNS = 50;
  const MAX_BLOCKS = 100;
  const MAX_VALUE = 40000;
  const MAX_CELLS = 100;
  const MAX_TEXT = 10000;
  const COMPONENT_PATH = /^components\/(cmp_[a-z0-9]{8})\.json$/;
  const ENV_PATH = 'components/environments.json';

  const has = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
  const isPlain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const onlyKeys = (c, keys) => isPlain(c) && Object.keys(c).every((k) => keys.indexOf(k) !== -1);
  const allKeys = (c, keys) => onlyKeys(c, keys) && keys.every((k) => has(c, k));
  const isNum = (n) => typeof n === 'number' && isFinite(n);
  const isBool = (b) => typeof b === 'boolean';
  const nonBlank = (s, max) => typeof s === 'string' && s.trim() !== '' && s.length <= (max || 200);
  const memberTier = (V, TI) => ({ tier: 'member-or-manager', scope: V, team: TI });

  /** @param {string} path @returns {'component'|'environments'|null} a library file kind */
  function libraryFileKind(path) {
    if (path === ENV_PATH) return 'environments';
    return COMPONENT_PATH.test(path) ? 'component' : null;
  }

  // ---------- content shapes ----------

  /** @returns {boolean} a list entry (template or version): exactly {order:number, hidden:boolean} */
  const entryOk = (c) => allKeys(c, ENTRY_KEYS) && isNum(c.order) && isBool(c.hidden);

  /** @returns {boolean} one cell value: empty, a boolean (a checkbox column), a string, a number, or a link {url, label} of strings */
  function cellOk(v) {
    if (v === null || typeof v === 'boolean') return true;
    if (typeof v === 'number') return isFinite(v);
    if (typeof v === 'string') return v.length <= MAX_TEXT;
    return onlyKeys(v, ['url', 'label']) && Object.keys(v).every((k) => typeof v[k] === 'string' && v[k].length <= MAX_TEXT);
  }

  /**
   * @param {*} c the new row content @param {Object|null} stored the stored row element
   * @returns {boolean} exactly the row keys: a blk_ table (never changed once stored), cells keyed by col_ ids, a status per env_ id given as a sts_ id, a numeric order, hidden
   */
  function recordOk(c, stored) {
    if (!allKeys(c, RECORD_KEYS) || !IDS.isId(c.blockId, 'blk') || !isPlain(c.cells) || !isPlain(c.status) || !isNum(c.order) || !isBool(c.hidden)) return false;
    if (isPlain(stored) && stored.blockId !== c.blockId) return false;
    const cellKeys = Object.keys(c.cells);
    if (cellKeys.length > MAX_CELLS || !cellKeys.every((k) => IDS.isId(k, 'col') && cellOk(c.cells[k]))) return false;
    return Object.keys(c.status).every((k) => IDS.isId(k, 'env') && IDS.isId(c.status[k], 'sts'));
  }

  /** @returns {boolean} the value of a component field: exactly {data}, a plain object of a sane size */
  const fieldValueOk = (c) => allKeys(c, ['data']) && isPlain(c.data) && JSON.stringify(c).length <= MAX_VALUE;

  /** @returns {boolean} a component def: a name, a description, hidden */
  const defOk = (c) => allKeys(c, DEF_KEYS) && nonBlank(c.name) && typeof c.description === 'string' && c.description.length <= 2000 && isBool(c.hidden);

  const optionalBool = (o, k) => !has(o, k) || isBool(o[k]);

  /**
   * One list of a block's config (fields, columns or statuses): an array of at most `max` entries that each pass `ok`, with distinct ids, and every saved entry still there with the same `same` key (a saved one is hidden, never dropped).
   * @param {*} list @param {*} storedList @param {number} max @param {(x:*)=>boolean} ok @param {string|null} same the key a saved entry keeps (type / kind), null for none @returns {boolean}
   */
  function partsOk(list, storedList, max, ok, same) {
    if (!Array.isArray(list) || list.length > max || !list.every(ok)) return false;
    const ids = list.map((x) => x.id);
    if (ids.some((id, i) => ids.indexOf(id) !== i)) return false;
    const was = Array.isArray(storedList) ? storedList.filter(isPlain) : [];
    return was.every((w) => list.some((x) => x.id === w.id && (!same || x[same] === w[same])));
  }

  /** @returns {boolean} a field of a field group: fld_ id, a label, a known type, optional wide / hidden flags, options only (and always) for a select */
  function fieldOk(f) {
    if (!onlyKeys(f, FIELD_KEYS) || !IDS.isId(f.id, 'fld') || !nonBlank(f.label) || !B.isFieldType(f.type) || !optionalBool(f, 'wide') || !optionalBool(f, 'hidden')) return false;
    return f.type === 'select' ? SLR.optionsOk(f.options) : !has(f, 'options');
  }

  /** @returns {boolean} a table column: col_ id, a label (string), a known kind (the list_table kinds or a checkbox), optional hidden, options only (and always) for a select */
  function columnOk(c) {
    if (!onlyKeys(c, COLUMN_KEYS) || !IDS.isId(c.id, 'col') || typeof c.label !== 'string' || c.label.length > 200 || !B.COLUMN_KINDS.some((k) => k.id === c.kind) || !optionalBool(c, 'hidden')) return false;
    return c.kind === 'select' ? SLR.optionsOk(c.options) : !has(c, 'options');
  }

  /** @returns {boolean} a table status: sts_ id, a label, optional hidden */
  const statusOk = (s) => onlyKeys(s, STATUS_KEYS) && IDS.isId(s.id, 'sts') && nonBlank(s.label) && optionalBool(s, 'hidden');

  /**
   * @param {*} c the new block content @param {Object|null} stored the stored block element
   * @returns {boolean} exactly the block keys: a known type (never changed once stored), a title (may be empty), order, hidden, and the type's config: a field group {layout 1-3, fields}; a table {columns, numbered, statuses}. Saved fields keep their type, saved columns their kind, and no saved field, column or status is dropped.
   */
  function blockOk(c, stored) {
    if (!allKeys(c, BLOCK_KEYS) || !B.isBlockType(c.type) || typeof c.title !== 'string' || c.title.length > 200 || !isNum(c.order) || !isBool(c.hidden) || !isPlain(c.config)) return false;
    const was = isPlain(stored) ? stored : null;
    if (was && was.type !== c.type) return false;
    const wasCfg = was && isPlain(was.config) ? was.config : {};
    const k = c.config;
    if (c.type === 'fields') return allKeys(k, ['layout', 'fields']) && B.LAYOUTS.indexOf(k.layout) !== -1 && partsOk(k.fields, wasCfg.fields, MAX_FIELDS, fieldOk, 'type');
    return allKeys(k, ['columns', 'numbered', 'statuses']) && isBool(k.numbered) && partsOk(k.columns, wasCfg.columns, MAX_COLUMNS, columnOk, 'kind') && partsOk(k.statuses, wasCfg.statuses, MAX_STATUSES, statusOk, null);
  }

  /** @returns {boolean} an environment: label, order, hidden */
  const envOk = (c) => allKeys(c, ENV_KEYS) && nonBlank(c.label) && isNum(c.order) && isBool(c.hidden);

  // ---------- saves ----------

  /**
   * A version path of the component library (`component:<cmp>`, a table row `cmp:<cmp>.rec:<rec>` or a field value `cmp:<cmp>.field:<fld>`): the member-or-manager tier of side lists (judged on the STORED team), after the content check.
   * A row or value needs its component on the version's list (stored, or added in this very save); `cmp:<cmp>.field:<fld>.entries.<row>` is refused (no component field has rows).
   * @param {{requirements:Object[], invalid:Object[]}} res @param {string} path @param {Object} p parsed path @param {{newContent:*}} entry @param {Object} fresh @param {Object} dirty @param {Object} V version scope @param {Object} TI stored team index
   */
  function versionRequirement(res, path, p, entry, fresh, dirty, V, TI) {
    const refuse = (reason) => res.invalid.push({ path, reason });
    const c = entry.newContent;
    if (p.kind === 'component') {
      if (!entryOk(c)) { refuse('forbidden-content'); return; }
    } else {
      const listed = VC.isListed(fresh, p.componentId) || (has(dirty, 'component:' + p.componentId) && entryOk(dirty['component:' + p.componentId].newContent));
      if (!listed) { refuse('unknown-path'); return; }
      if (p.kind === 'cmpFieldEntry') { refuse('unknown-path'); return; } // no component field has rows
      const ok = p.kind === 'cmpRecord' ? recordOk(c, P.getAt(fresh, path)) : fieldValueOk(c);
      if (!ok) { refuse('forbidden-content'); return; }
    }
    res.requirements.push({ path, anyOf: [memberTier(V, TI)] });
  }

  /** A template's list entry (`component:<cmp>`): template.edit, exactly {order, hidden}. */
  function templateRequirement(res, path, p, entry) {
    if (p.kind !== 'component' || !entryOk(entry.newContent)) { res.invalid.push({ path, reason: p.kind === 'component' ? 'forbidden-content' : 'unknown-path' }); return; }
    res.requirements.push({ path, anyOf: [{ object: 'template.edit', scope: null }] });
  }

  /**
   * A save of a component file (def, block:<blk>) or of the environments file (env:<env>): components.manage, after the content check.
   * @param {'component'|'environments'} kind
   */
  function libraryRequirement(res, path, p, entry, fresh, kind) {
    const refuse = (reason) => res.invalid.push({ path, reason });
    const c = entry.newContent;
    const stored = P.getAt(fresh, path);
    let ok;
    if (kind === 'environments') ok = p.kind === 'env' ? envOk(c) : null;
    else if (p.kind === 'templateDef') ok = defOk(c);
    else if (p.kind === 'block') ok = blockOk(c, stored);
    else ok = null;
    if (ok === null) { refuse('unknown-path'); return; }
    if (!ok) { refuse('forbidden-content'); return; }
    res.requirements.push({ path, anyOf: [{ object: 'components.manage', scope: null }] });
  }

  /**
   * The lock of מ12, applied by the authorizer before anything else, also with enforcement off: in a released or cancelled version (as stored) no component path may be written.
   * @param {Object<string,Object>} dirty @param {Object} fresh the stored version @returns {string[]} the refused paths (empty when the version is active or nothing touches a component)
   */
  function lockedPaths(dirty, fresh) {
    if (!VC.isLocked(fresh)) return [];
    return Object.keys(dirty || {}).filter((path) => path.indexOf('component:') === 0 || path.indexOf('cmp:') === 0);
  }

  // ---------- whole files ----------

  /** @param {Object} doc a component file being created @param {string} file its path @returns {boolean} a sound new component: schemaVersion 1, id = file name, a valid def, and (when present) a map of at most 100 sound blocks */
  function componentDocOk(doc, file) {
    const m = COMPONENT_PATH.exec(file);
    if (!m || !isPlain(doc) || doc.schemaVersion !== 1 || doc.id !== m[1] || !isPlain(doc.def) || !defOk(E.contentOf(doc.def))) return false;
    if (!has(doc, 'blocks')) return true;
    const blocks = doc.blocks;
    return isPlain(blocks) && Object.keys(blocks).length <= MAX_BLOCKS && Object.keys(blocks).every((k) => IDS.isId(k, 'blk') && isPlain(blocks[k]) && blockOk(E.contentOf(blocks[k]), null));
  }

  /** @param {Object} doc the environments file being created @returns {boolean} schemaVersion 1 and sound environments */
  function environmentsDocOk(doc) {
    if (!isPlain(doc) || doc.schemaVersion !== 1 || (has(doc, 'environments') && !isPlain(doc.environments))) return false;
    const m = doc.environments || {};
    return Object.keys(m).every((k) => IDS.isId(k, 'env') && isPlain(m[k]) && envOk(E.contentOf(m[k])));
  }

  /**
   * A new library file: components.manage, when sound.
   * @param {{requirements:Object[], invalid:Object[]}} res @param {string} file @param {Object} doc
   */
  function createRequirement(res, file, doc) {
    const kind = libraryFileKind(file);
    const ok = kind === 'environments' ? environmentsDocOk(doc) : kind === 'component' ? componentDocOk(doc, file) : false;
    if (!ok) { res.invalid.push({ path: file, reason: 'forbidden-content' }); return; }
    res.requirements.push({ path: file, anyOf: [{ object: 'components.manage', scope: null }] });
  }

  /** @param {Object} doc a new template file @returns {boolean} its component list (when present) is a map of sound entries */
  function templateDocOk(doc) {
    if (!has(doc, 'components')) return true;
    const m = doc.components;
    return isPlain(m) && Object.keys(m).every((k) => IDS.isId(k, 'cmp') && isPlain(m[k]) && entryOk(E.contentOf(m[k])));
  }

  /**
   * A new version and its template (owner decision מ9: the list is copied at creation): the visible entries of the template, same order, nothing hidden; no records and no snapshot.
   * @param {Object} doc the new version @param {Object<string,{order:number,hidden:boolean}>} want versionComponents.visibleContent(template) @returns {boolean}
   */
  function newVersionOk(doc, want) {
    if (has(doc, 'componentSnapshot')) return false;
    if (has(doc, 'componentData') && !(isPlain(doc.componentData) && Object.keys(doc.componentData).length === 0)) return false;
    const m = has(doc, 'components') ? doc.components : {};
    if (!isPlain(m)) return false;
    const keys = Object.keys(m);
    const wantKeys = Object.keys(want || {});
    if (keys.length !== wantKeys.length) return false;
    return keys.every((k) => has(want, k) && isPlain(m[k]) && E.contentEquals(E.contentOf(m[k]), want[k]));
  }

  /** @param {*} snap an archived version's componentSnapshot @returns {boolean} the expected shape: {at, environments:[], components:{cmp_ -> definition}} (it is shown, never written back) */
  function snapshotOk(snap) {
    if (!onlyKeys(snap, SNAPSHOT_KEYS) || typeof snap.at !== 'string' || !Array.isArray(snap.environments) || !isPlain(snap.components)) return false;
    return Object.keys(snap.components).every((k) => IDS.isId(k, 'cmp') && isPlain(snap.components[k]));
  }

  const api = {
    libraryFileKind, entryOk, recordOk, fieldValueOk, defOk, fieldOk, columnOk, statusOk, blockOk, envOk, versionRequirement, templateRequirement, libraryRequirement, lockedPaths,
    createRequirement, templateDocOk, newVersionOk, snapshotOk
  };
  const VT = (root.VT = root.VT || {});
  VT.permissionsRequiredComponents = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
