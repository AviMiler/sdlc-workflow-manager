// Component library requirement rules (pure, SPEC 5.13): content checks and requirements of the component paths (a version's `component:<cmp>` list entries, `cmp:<cmp>.rec:<rec>` plan records and `cmp:<cmp>.field:<fld>` general-info values with their list rows: the member-or-manager tier; a template's list: template.edit; component files, including the extra fields of a general-info component, and components/environments.json: components.manage), the released/cancelled lock that holds even with enforcement off, the new-version rule (a copy of the template's list, no data), and the shape of an archived version's snapshot.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const P = isNode ? require('../core/paths.js') : root.VT.paths;
  const E = isNode ? require('../core/elements.js') : root.VT.elements;
  const IDS = isNode ? require('../core/ids.js') : root.VT.ids;
  const K = isNode ? require('./componentKinds.js') : root.VT.componentKinds;
  const VC = isNode ? require('./versionComponents.js') : root.VT.versionComponents;
  const SLR = isNode ? require('./permissionsRequiredSideLists.js') : root.VT.permissionsRequiredSideLists;
  const CF = isNode ? require('./componentForm.js') : root.VT.componentForm;

  const ENTRY_KEYS = ['order', 'hidden'];
  const RECORD_KEYS = ['sectionId', 'cells', 'responsible', 'status', 'order', 'hidden'];
  const DEF_KEYS = ['kind', 'name', 'description', 'hidden'];
  const FIELD_KEYS = ['label', 'order', 'hidden', 'type', 'config'];
  const ROW_KEYS = ['hidden', 'order', 'data'];
  const SECTION_KEYS = ['label', 'order', 'hidden', 'columns'];
  const STATUS_KEYS = ['id', 'label', 'done', 'hidden'];
  const ENV_KEYS = ['label', 'order', 'hidden'];
  const SNAPSHOT_KEYS = ['at', 'environments', 'components'];
  const MAX_STATUSES = 50;
  const MAX_FIELDS = 100;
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

  /** @returns {boolean} one cell value: empty, a string, a number, or a link {url, label} of strings */
  function cellOk(v) {
    if (v === null || typeof v === 'number') return v === null || isFinite(v);
    if (typeof v === 'string') return v.length <= MAX_TEXT;
    return onlyKeys(v, ['url', 'label']) && Object.keys(v).every((k) => typeof v[k] === 'string' && v[k].length <= MAX_TEXT);
  }

  /**
   * @param {*} c the new record content @param {Object|null} stored the stored record element
   * @returns {boolean} exactly the record keys: a sec_ section (never changed once stored), cells keyed by col_ ids, a responsible user id or null, a status per env_ id given as a sts_ id, a numeric order, hidden
   */
  function recordOk(c, stored) {
    if (!allKeys(c, RECORD_KEYS) || !IDS.isId(c.sectionId, 'sec') || !isPlain(c.cells) || !isPlain(c.status) || !isNum(c.order) || !isBool(c.hidden)) return false;
    if (isPlain(stored) && stored.sectionId !== c.sectionId) return false;
    const cellKeys = Object.keys(c.cells);
    if (cellKeys.length > MAX_CELLS || !cellKeys.every((k) => IDS.isId(k, 'col') && cellOk(c.cells[k]))) return false;
    if (!(c.responsible === null || nonBlank(c.responsible, 64))) return false;
    return Object.keys(c.status).every((k) => IDS.isId(k, 'env') && IDS.isId(c.status[k], 'sts'));
  }

  /** @returns {boolean} the value of a general-info field: exactly {data}, a plain object of a sane size */
  const fieldValueOk = (c) => allKeys(c, ['data']) && isPlain(c.data) && JSON.stringify(c).length <= MAX_VALUE;

  /** @returns {boolean} one row of a list field: {hidden?, order?, data} with a plain data object of a sane size (the side-list row shape) */
  const fieldRowOk = (c) => onlyKeys(c, ROW_KEYS) && has(c, 'data') && isPlain(c.data) && (!has(c, 'hidden') || isBool(c.hidden)) && (!has(c, 'order') || isNum(c.order)) && JSON.stringify(c).length <= MAX_VALUE;

  /** @returns {boolean} a component def: kind (known, never changed), a name, a description, hidden */
  function defOk(c, stored) {
    if (!allKeys(c, DEF_KEYS) || !K.isKnown(c.kind) || !nonBlank(c.name) || typeof c.description !== 'string' || c.description.length > 2000 || !isBool(c.hidden)) return false;
    return !isPlain(stored) || stored.kind === c.kind;
  }

  /** @returns {boolean} a section: a label, order, hidden, and table columns (the list_table rules: saved columns kept with their kind) */
  function sectionOk(c, stored) {
    if (!allKeys(c, SECTION_KEYS) || !nonBlank(c.label) || !isNum(c.order) || !isBool(c.hidden)) return false;
    return SLR.configOk('list_table', { columns: c.columns }, isPlain(stored) ? { columns: stored.columns } : null);
  }

  /** @returns {boolean} an extra field of a general-info component: label, one of the allowed types (never changed once stored), order, hidden, and the type's config (only a select has one: its options) */
  function fieldOk(c, stored) {
    if (!allKeys(c, FIELD_KEYS) || !nonBlank(c.label) || CF.EXTRA_TYPES.indexOf(c.type) === -1 || !isNum(c.order) || !isBool(c.hidden) || !isPlain(c.config)) return false;
    if (isPlain(stored) && stored.type !== c.type) return false;
    return c.type === 'select' ? onlyKeys(c.config, ['options']) && SLR.optionsOk(c.config.options) : Object.keys(c.config).length === 0;
  }

  /** @returns {boolean} the statuses: {list} of sts_ entries with a label and a "done" flag, unique ids, saved ids never dropped, at least one visible */
  function statusesOk(c, stored) {
    if (!allKeys(c, ['list']) || !Array.isArray(c.list) || c.list.length > MAX_STATUSES) return false;
    if (!c.list.every((s) => onlyKeys(s, STATUS_KEYS) && IDS.isId(s.id, 'sts') && nonBlank(s.label) && isBool(s.done) && (!has(s, 'hidden') || isBool(s.hidden)))) return false;
    const ids = c.list.map((s) => s.id);
    if (ids.some((id, i) => ids.indexOf(id) !== i) || !c.list.some((s) => s.hidden !== true)) return false;
    const was = isPlain(stored) && Array.isArray(stored.list) ? stored.list.filter(isPlain) : [];
    return was.every((s) => ids.indexOf(s.id) !== -1);
  }

  /** @returns {boolean} an environment: label, order, hidden */
  const envOk = (c) => allKeys(c, ENV_KEYS) && nonBlank(c.label) && isNum(c.order) && isBool(c.hidden);

  // ---------- saves ----------

  /**
   * A version path of the component library (`component:<cmp>`, `cmp:<cmp>.rec:<rec>`, `cmp:<cmp>.field:<fld>` or `cmp:<cmp>.field:<fld>.entries.<row>`): the member-or-manager tier of side lists (judged on the STORED team), after the content check.
   * A record needs its component on the version's list (stored, or added in this very save).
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
      const ok = p.kind === 'cmpRecord' ? recordOk(c, P.getAt(fresh, path)) : p.kind === 'cmpField' ? fieldValueOk(c) : fieldRowOk(c);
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
   * A save of a component file (def, section:<sec>, statuses) or of the environments file (env:<env>): components.manage, after the content check.
   * @param {'component'|'environments'} kind
   */
  function libraryRequirement(res, path, p, entry, fresh, kind) {
    const refuse = (reason) => res.invalid.push({ path, reason });
    const c = entry.newContent;
    const stored = P.getAt(fresh, path);
    let ok;
    if (kind === 'environments') ok = p.kind === 'env' ? envOk(c) : null;
    else if (p.kind === 'templateDef') ok = defOk(c, stored);
    else if (p.kind === 'section') ok = sectionOk(c, stored);
    else if (p.kind === 'field') ok = isPlain(fresh.def) && fresh.def.kind === 'form' && fieldOk(c, stored);
    else if (p.kind === 'list' && p.name === 'statuses') ok = statusesOk(c, stored);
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

  /** @param {Object} doc a component file being created @param {string} file its path @returns {boolean} a sound new component: schemaVersion 1, id = file name, rev 1, a valid def / sections / statuses */
  function componentDocOk(doc, file) {
    const m = COMPONENT_PATH.exec(file);
    if (!m || !isPlain(doc) || doc.schemaVersion !== 1 || doc.id !== m[1] || !isPlain(doc.def) || !defOk(E.contentOf(doc.def), null)) return false;
    if (has(doc, 'fields') && (E.contentOf(doc.def).kind !== 'form' || !isPlain(doc.fields) || Object.keys(doc.fields).length > MAX_FIELDS
      || !Object.keys(doc.fields).every((k) => IDS.isId(k, 'fld') && isPlain(doc.fields[k]) && fieldOk(E.contentOf(doc.fields[k]), null)))) return false;
    if (has(doc, 'sections') && (!isPlain(doc.sections) || !Object.keys(doc.sections).every((k) => IDS.isId(k, 'sec') && isPlain(doc.sections[k]) && sectionOk(E.contentOf(doc.sections[k]), null)))) return false;
    return !has(doc, 'statuses') || (isPlain(doc.statuses) && statusesOk(E.contentOf(doc.statuses), null));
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
    libraryFileKind, entryOk, recordOk, fieldValueOk, fieldRowOk, defOk, fieldOk, sectionOk, statusesOk, envOk, versionRequirement, templateRequirement, libraryRequirement, lockedPaths,
    createRequirement, templateDocOk, newVersionOk, snapshotOk
  };
  const VT = (root.VT = root.VT || {});
  VT.permissionsRequiredComponents = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
