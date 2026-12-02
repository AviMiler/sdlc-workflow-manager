// Settings (config/settings.json): default document, product and position (formerly role) list edits (add/rename/hide, guarded delete with reference counting, as new element content; reads `positions` or the legacy `roles` key), tunable parameters.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const E = isNode ? require('../core/elements.js') : root.VT.elements;
  const IDS = isNode ? require('../core/ids.js') : root.VT.ids;
  const U = isNode ? require('./users.js') : root.VT.users;
  const AL = isNode ? require('../core/accessLists.js') : root.VT.accessLists;

  const DEFAULT_ARCHIVE_AFTER_DAYS = 30;
  const DEFAULT_REFRESH_SECONDS = 30;
  const MIN_REFRESH_SECONDS = 5;
  const DEFAULT_ROLES = [
    { id: 'dev', name: 'פיתוח' }, { id: 'qa', name: 'QA' },
    { id: 'dba', name: 'DBA' }, { id: 'noc', name: 'NOC' }, { id: 'security', name: 'אבטחת מידע' },
    { id: 'cab', name: 'CAB' }, { id: 'docs', name: 'תיעוד' }, { id: 'support', name: 'תמיכה' }
  ];

  /**
   * @param {{id:string,name:string}} actor @param {string} now ISO timestamp
   * @returns {Object} a fresh settings document: empty products, default roles, 30-day archive, 30s refresh
   */
  function defaultSettings(actor, now) {
    return {
      schemaVersion: 1,
      products: E.newElement({ list: [] }, actor, now),
      roles: E.newElement({ list: DEFAULT_ROLES.map((r) => Object.assign({}, r)) }, actor, now),
      archiveAfterDays: DEFAULT_ARCHIVE_AFTER_DAYS,
      refreshSeconds: DEFAULT_REFRESH_SECONDS
    };
  }

  const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

  /** @param {Object} settings @returns {{list:Object[]}} the positions element: `positions` in schema 2 files, the legacy `roles` key before that */
  function positionsOf(settings) {
    return settings.positions || settings.roles;
  }

  /** @param {Object} settings @returns {'positions'|'roles'} the dirty path to write position-list edits to (the frozen `roles` mirror of a v2 file is never written) */
  function positionsPath(settings) {
    return settings.positions ? 'positions' : 'roles';
  }

  /**
   * Content for session.set('products', content) with a new product appended.
   * @param {Object} settings @param {string} name @param {() => number} [rng]
   * @returns {{ok:true, id:string, content:{list:Object[]}} | {ok:false, error:'name'|'duplicate'}}
   */
  function addProduct(settings, name, rng) {
    const clean = String(name || '').trim();
    if (!clean) return { ok: false, error: 'name' };
    if (settings.products.list.some((p) => same(p.name, clean))) return { ok: false, error: 'duplicate' };
    const id = IDS.newId('prd', rng);
    return { ok: true, id, content: { list: settings.products.list.map((p) => Object.assign({}, p)).concat([{ id, name: clean, hidden: false }]) } };
  }

  function editProduct(settings, id, patch) {
    if (!settings.products.list.some((p) => p.id === id)) return { ok: false, error: 'unknown' };
    return { ok: true, content: { list: settings.products.list.map((p) => (p.id === id ? Object.assign({}, p, patch) : Object.assign({}, p))) } };
  }

  /** @param {Object} settings @param {string} id @param {string} name @returns {{ok:boolean, content?:Object, error?:string}} */
  function renameProduct(settings, id, name) {
    return String(name || '').trim() ? editProduct(settings, id, { name: String(name).trim() }) : { ok: false, error: 'name' };
  }

  /** @param {Object} settings @param {string} id @param {boolean} hidden @returns {{ok:boolean, content?:Object, error?:string}} products are hidden, never deleted */
  function setProductHidden(settings, id, hidden) {
    return editProduct(settings, id, { hidden: !!hidden });
  }

  /** @param {string} productId @param {string} userId @returns {string} the path of a system-owner element in settings.json */
  const ownerPath = (productId, userId) => 'owner:' + productId + ':' + userId;

  /** @param {boolean} hidden @returns {{hidden:boolean}} content of an owner element (owners are hidden, never deleted) */
  const ownerContent = (hidden) => ({ hidden: !!hidden });

  /** @param {Object} settings @returns {{id:string,name:string,hidden:boolean}[]} non-hidden products */
  function activeProducts(settings) {
    return settings.products.list.filter((p) => !p.hidden);
  }

  /** @param {Object} settings @param {string} id @returns {string} product name, or the id if unknown */
  function productName(settings, id) {
    const p = settings.products.list.find((x) => x.id === id);
    return p ? p.name : id;
  }

  /**
   * Content for session.set('roles', content) with a new role appended.
   * @param {Object} settings @param {string} id slug [a-z][a-z0-9_]* @param {string} name
   * @returns {{ok:true, content:{list:Object[]}} | {ok:false, error:'id'|'name'|'duplicate'}}
   */
  function addRole(settings, id, name) {
    if (!/^[a-z][a-z0-9_]*$/.test(id || '')) return { ok: false, error: 'id' };
    if (!String(name || '').trim()) return { ok: false, error: 'name' };
    if (positionsOf(settings).list.some((r) => r.id === id)) return { ok: false, error: 'duplicate' };
    return { ok: true, content: { list: positionsOf(settings).list.map((r) => Object.assign({}, r)).concat([{ id, name: String(name).trim() }]) } };
  }

  function editRole(settings, id, patch) {
    if (!positionsOf(settings).list.some((r) => r.id === id)) return { ok: false, error: 'unknown' };
    return { ok: true, content: { list: positionsOf(settings).list.map((r) => (r.id === id ? Object.assign({}, r, patch) : Object.assign({}, r))) } };
  }

  /** @param {Object} settings @param {string} id @param {string} name @returns {{ok:boolean, content?:Object, error?:'name'|'unknown'}} content for session.set('roles', content) */
  function renameRole(settings, id, name) {
    return String(name || '').trim() ? editRole(settings, id, { name: String(name).trim() }) : { ok: false, error: 'name' };
  }

  /** @param {Object} settings @param {string} id @param {boolean} hidden @returns {{ok:boolean, content?:Object, error?:string}} hiding is the safe way to retire a role (role ids live in users and field configs); deleteRole is the guarded alternative */
  function setRoleHidden(settings, id, hidden) {
    return editRole(settings, id, { hidden: !!hidden });
  }

  /**
   * Content for session.set('roles', content) with a role removed. Refuses while the caller reports references.
   * @param {Object} settings @param {string} id
   * @param {Object<string,number>} [usage] reference counts by kind, e.g. {users, templates, versions}; any count > 0 blocks the delete
   * @returns {{ok:true, content:{list:Object[]}} | {ok:false, error:'unknown'|'in_use'}} the input is not mutated
   */
  function deleteRole(settings, id, usage) {
    if (!positionsOf(settings).list.some((r) => r.id === id)) return { ok: false, error: 'unknown' };
    if (usage && Object.keys(usage).some((k) => usage[k] > 0)) return { ok: false, error: 'in_use' };
    return { ok: true, content: { list: positionsOf(settings).list.filter((r) => r.id !== id).map((r) => Object.assign({}, r)) } };
  }

  const isVisible = (x) => !!x && !x.hidden;
  const defOf = (x) => (x && x.def) || {};

  /** @param {Object} node a stage or field @param {string} id @returns {boolean} the position is a row of its responsible or approvers list, or one of its restrict positions */
  function nodeUsesRole(node, id) {
    const lists = AL.accessOf(node);
    return lists.responsible.concat(lists.approvers).some((e) => e.kind === 'position' && e.id === id)
      || ['responsible', 'approvers'].some((k) => Array.isArray(lists.restrict[k]) && lists.restrict[k].indexOf(id) !== -1);
  }

  /** @param {Object} doc template or version document @param {string} id @returns {boolean} a visible stage or field lists the position (responsible, approvers or restrict) */
  function docUsesRole(doc, id) {
    return (doc.stages || []).some((st) => isVisible(defOf(st)) && (nodeUsesRole(st, id) || (st.items || []).some((it) => isVisible(defOf(it)) && nodeUsesRole(it, id))));
  }

  /**
   * Counts what still references a role, for deleteRole. Hidden users, stages and fields are ignored (nothing live points at them).
   * Archived versions are not scanned.
   * @param {string} id role id
   * @param {{usersDoc?:Object|null, templates?:Object[], versions?:Object[]}} sources documents already loaded
   * @returns {{users:number, templates:number, versions:number}} users with the role; templates / active versions whose visible stages or fields list it (responsible, approvers, restrict)
   */
  function roleUsage(id, sources) {
    const src = sources || {};
    const users = Object.values((src.usersDoc && src.usersDoc.users) || {}).filter((u) => isVisible(u) && U.positionsOf(u).indexOf(id) !== -1).length;
    return {
      users,
      templates: (src.templates || []).filter((d) => docUsesRole(d, id)).length,
      versions: (src.versions || []).filter((d) => docUsesRole(d, id)).length
    };
  }

  /** @param {Object} settings @returns {{id:string,name:string,hidden?:boolean}[]} roles that are not hidden (use for pickers; hidden ones still resolve via roleName) */
  function activeRoles(settings) {
    return positionsOf(settings).list.filter((r) => !r.hidden);
  }

  /** @param {Object} settings @param {string} id @returns {string} role display name, or the id if unknown */
  function roleName(settings, id) {
    const r = positionsOf(settings).list.find((x) => x.id === id);
    return r ? r.name : id;
  }

  /** @param {Object} settings @returns {number} days after which released/cancelled versions are archived (default 30) */
  function getArchiveAfterDays(settings) {
    const n = settings.archiveAfterDays;
    return typeof n === 'number' && isFinite(n) && n > 0 ? n : DEFAULT_ARCHIVE_AFTER_DAYS;
  }

  /** @param {Object} settings @returns {number} auto-refresh interval in seconds (default 30, minimum 5) */
  function getRefreshSeconds(settings) {
    const n = settings.refreshSeconds;
    return typeof n === 'number' && isFinite(n) && n > 0 ? Math.max(MIN_REFRESH_SECONDS, n) : DEFAULT_REFRESH_SECONDS;
  }

  /**
   * @param {{archiveAfterDays:*, refreshSeconds:*}} params values typed by the user
   * @returns {('archiveAfterDays'|'refreshSeconds')[]} names of invalid fields (whole days >= 1; seconds >= MIN_REFRESH_SECONDS)
   */
  function validateParams(params) {
    const errors = [];
    const d = params.archiveAfterDays;
    if (typeof d !== 'number' || !isFinite(d) || Math.floor(d) !== d || d < 1) errors.push('archiveAfterDays');
    const r = params.refreshSeconds;
    if (typeof r !== 'number' || !isFinite(r) || r < MIN_REFRESH_SECONDS) errors.push('refreshSeconds');
    return errors;
  }

  const api = {
    DEFAULT_ROLES, MIN_REFRESH_SECONDS, ownerPath, ownerContent, defaultSettings, addProduct, renameProduct, setProductHidden, activeProducts, productName,
    positionsOf, positionsPath, addRole, renameRole, setRoleHidden, deleteRole, roleUsage, activeRoles, roleName, getArchiveAfterDays, getRefreshSeconds, validateParams
  };
  const VT = (root.VT = root.VT || {});
  VT.settings = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
