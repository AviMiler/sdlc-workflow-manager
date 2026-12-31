// Settings (config/settings.json): default document (empty products and roles), product and position (formerly role) list edits (add/rename/hide, unique position names, the random id of a new position, delete of a system, guarded delete with reference counting, as new element content; reads `positions` or the legacy `roles` key), tunable parameters, and the stable colour tone of a system (productTone).
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const E = isNode ? require('../core/elements.js') : root.VT.elements;
  const IDS = isNode ? require('../core/ids.js') : root.VT.ids;
  const U = isNode ? require('./users.js') : root.VT.users;
  const TEAM = isNode ? require('../core/team.js') : root.VT.team;

  const DEFAULT_ARCHIVE_AFTER_DAYS = 30;
  const DEFAULT_REFRESH_SECONDS = 30;
  const MIN_REFRESH_SECONDS = 5;
  /** A fresh folder starts with no roles: the admin defines them (SPEC 5.2). */
  const DEFAULT_ROLES = [];

  /**
   * @param {{id:string,name:string}} actor @param {string} now ISO timestamp
   * @returns {Object} a fresh settings document: empty products, empty roles, 30-day archive, 30s refresh
   */
  function defaultSettings(actor, now) {
    return {
      schemaVersion: 1,
      products: E.newElement({ list: [] }, actor, now),
      tags: E.newElement({ list: [] }, actor, now),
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

  /** @param {Object} p a products entry @returns {Object} a shallow copy, carried on as it is (an old per-system `riskRule` key, dropped 2026-12-17, is neither read nor removed) */
  const copyProduct = (p) => Object.assign({}, p);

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
    return { ok: true, id, content: { list: settings.products.list.map(copyProduct).concat([{ id, name: clean, hidden: false }]) } };
  }

  function editProduct(settings, id, patch) {
    if (!settings.products.list.some((p) => p.id === id)) return { ok: false, error: 'unknown' };
    return { ok: true, content: { list: settings.products.list.map((p) => (p.id === id ? Object.assign({}, p, patch) : copyProduct(p))) } };
  }

  /** @param {Object} settings @param {string} id @param {string} name @returns {{ok:boolean, content?:Object, error?:'name'|'duplicate'|'unknown'}} duplicate = another system already has the name */
  function renameProduct(settings, id, name) {
    const clean = String(name || '').trim();
    if (!clean) return { ok: false, error: 'name' };
    const taken = settings.products.list.some((p) => p.id === id) && settings.products.list.some((p) => p.id !== id && same(p.name, clean));
    return taken ? { ok: false, error: 'duplicate' } : editProduct(settings, id, { name: clean });
  }

  /** @param {Object} settings @param {string} id @param {boolean} hidden @returns {{ok:boolean, content?:Object, error?:string}} hiding keeps the system; deleteProduct removes it */
  function setProductHidden(settings, id, hidden) {
    return editProduct(settings, id, { hidden: !!hidden });
  }

  /**
   * A system removed permanently: the new products content and the system-owner and team-lead elements that go with it (both listed in ownerPaths). The server refuses it while active versions belong to the system.
   * @param {Object} settings @param {string} id
   * @returns {{ok:true, content:{list:Object[]}, ownerPaths:string[]} | {ok:false, error:'unknown'}}
   */
  function deleteProduct(settings, id) {
    if (!settings.products.list.some((p) => p.id === id)) return { ok: false, error: 'unknown' };
    const pathsOf = (map, kind) => Object.keys(map || {}).filter((k) => k.indexOf(id + ':') === 0).map((k) => kind + ':' + k);
    return { ok: true, content: { list: settings.products.list.filter((p) => p.id !== id).map(copyProduct) }, ownerPaths: pathsOf(settings.owners, 'owner').concat(pathsOf(settings.leads, 'lead')) };
  }

  /** @param {Object} settings @returns {{id:string,name:string}[]} the tag catalog (empty for a file saved before tags existed) */
  function tagsOf(settings) {
    return settings.tags && Array.isArray(settings.tags.list) ? settings.tags.list : [];
  }

  /** @param {Object} settings @returns {{id:string,name:string}[]} tags a version can be given */
  const activeTags = (settings) => tagsOf(settings);

  /** @param {Object} settings @param {string} id @returns {string} tag name, or '' when the tag was deleted */
  function tagName(settings, id) {
    const t = tagsOf(settings).find((x) => x.id === id);
    return t ? t.name : '';
  }

  /** @param {Object} settings @param {string[]} ids @returns {string[]} names of the ids that still exist in the catalog, in the given order */
  function tagNames(settings, ids) {
    return (Array.isArray(ids) ? ids : []).map((id) => tagName(settings, id)).filter(Boolean);
  }

  /**
   * Content for session.set('tags', content) with a new tag appended.
   * @returns {{ok:true, id:string, content:{list:Object[]}} | {ok:false, error:'name'|'duplicate'}}
   */
  function addTag(settings, name, rng) {
    const clean = String(name || '').trim();
    if (!clean) return { ok: false, error: 'name' };
    if (tagsOf(settings).some((t) => same(t.name, clean))) return { ok: false, error: 'duplicate' };
    const id = IDS.newId('tag', rng);
    return { ok: true, id, content: { list: tagsOf(settings).map((t) => Object.assign({}, t)).concat([{ id, name: clean }]) } };
  }

  /** @returns {{ok:true, content:{list:Object[]}} | {ok:false, error:'name'|'duplicate'|'unknown'}} */
  function renameTag(settings, id, name) {
    const clean = String(name || '').trim();
    if (!tagsOf(settings).some((t) => t.id === id)) return { ok: false, error: 'unknown' };
    if (!clean) return { ok: false, error: 'name' };
    if (tagsOf(settings).some((t) => t.id !== id && same(t.name, clean))) return { ok: false, error: 'duplicate' };
    return { ok: true, content: { list: tagsOf(settings).map((t) => (t.id === id ? Object.assign({}, t, { name: clean }) : Object.assign({}, t))) } };
  }

  /** @returns {{ok:true, content:{list:Object[]}} | {ok:false, error:'unknown'}} a deleted tag simply stops showing on the versions that still hold its id */
  function deleteTag(settings, id) {
    if (!tagsOf(settings).some((t) => t.id === id)) return { ok: false, error: 'unknown' };
    return { ok: true, content: { list: tagsOf(settings).filter((t) => t.id !== id).map((t) => Object.assign({}, t)) } };
  }

  /** @param {string} productId @param {string} userId @returns {string} the path of a system-owner element in settings.json */
  const ownerPath = (productId, userId) => 'owner:' + productId + ':' + userId;

  /** @param {string} productId @param {string} userId @returns {string} the path of a team-lead element in settings.json (its content is ownerContent) */
  const leadPath = (productId, userId) => 'lead:' + productId + ':' + userId;

  /** @param {boolean} hidden @returns {{hidden:boolean}} content of an owner element (removing an owner hides the element; it can also be deleted) */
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

  const SYSTEM_TONES = 8;

  /**
   * The colour tone of a system (css --sys-1..8): its position in the settings product list (hidden ones keep their place, so hiding never recolours the others), wrapping after eight.
   * @param {Object|undefined} settings @param {string} id product id @returns {number} 1..8; 8 (the neutral slate) for an unknown system or no settings
   */
  function productTone(settings, id) {
    const list = settings && settings.products && settings.products.list;
    const at = list ? list.findIndex((p) => p.id === id) : -1;
    return at === -1 ? SYSTEM_TONES : (at % SYSTEM_TONES) + 1;
  }

  /**
   * Content for session.set('roles', content) with a new role appended.
   * @param {Object} settings @param {string} id slug [a-z][a-z0-9_]* @param {string} name
   * @returns {{ok:true, content:{list:Object[]}} | {ok:false, error:'id'|'name'|'duplicate'}} duplicate = the id, or the name of any position (hidden ones included)
   */
  function addRole(settings, id, name) {
    if (!/^[a-z][a-z0-9_]*$/.test(id || '')) return { ok: false, error: 'id' };
    if (!String(name || '').trim()) return { ok: false, error: 'name' };
    if (positionsOf(settings).list.some((r) => r.id === id || same(r.name, String(name).trim()))) return { ok: false, error: 'duplicate' };
    return { ok: true, content: { list: positionsOf(settings).list.map((r) => Object.assign({}, r)).concat([{ id, name: String(name).trim() }]) } };
  }

  /**
   * The id of a new position (the user types only the name, never the id): always random, "pos_<8 base36 chars>", whatever the name,
   * so a deleted position that is created again never gets its old id back (and with it old permissions or data).
   * @param {Object} settings @param {string[]} [alsoTaken] ids that must not be handed out although no position has them (e.g. still held by a user) @param {() => number} [rng]
   * @returns {string} an id that no position (hidden ones included) has
   */
  function newPositionId(settings, alsoTaken, rng) {
    const taken = new Set(positionsOf(settings).list.map((r) => r.id).concat(alsoTaken || []));
    let id;
    do { id = 'pos_' + IDS.rand4(rng) + IDS.rand4(rng); } while (taken.has(id));
    return id;
  }

  function editRole(settings, id, patch) {
    if (!positionsOf(settings).list.some((r) => r.id === id)) return { ok: false, error: 'unknown' };
    return { ok: true, content: { list: positionsOf(settings).list.map((r) => (r.id === id ? Object.assign({}, r, patch) : Object.assign({}, r))) } };
  }

  /** @param {Object} settings @param {string} id @param {string} name @returns {{ok:boolean, content?:Object, error?:'name'|'unknown'|'duplicate'}} content for session.set('roles', content); another position's name (hidden ones included) is a duplicate */
  function renameRole(settings, id, name) {
    const clean = String(name || '').trim();
    if (!clean) return { ok: false, error: 'name' };
    const list = positionsOf(settings).list;
    if (list.some((r) => r.id === id) && list.some((r) => r.id !== id && same(r.name, clean))) return { ok: false, error: 'duplicate' };
    return editRole(settings, id, { name: clean });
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

  /** @param {Object} it a field @param {string} id @returns {boolean} the position is one of the field's performers */
  const itemUsesPosition = (it, id) => TEAM.performersSpec(it).positions.indexOf(id) !== -1;

  /** @param {Object} doc template or version document @param {string} id @returns {boolean} a visible field of a visible stage names the position as a performer, or (version) a non-hidden team entry is of that position */
  function docUsesRole(doc, id) {
    const inFields = (doc.stages || []).some((st) => isVisible(defOf(st)) && (st.items || []).some((it) => isVisible(defOf(it)) && itemUsesPosition(it, id)));
    const team = doc.team && typeof doc.team === 'object' ? doc.team : {};
    return inFields || Object.keys(team).some((k) => team[k] && !team[k].hidden && (TEAM.parseTeamKey(k) || {}).positionId === id);
  }

  /**
   * Counts what still references a role, for deleteRole. Hidden users, stages and fields are ignored (nothing live points at them).
   * Archived versions are not scanned.
   * @param {string} id role id
   * @param {{usersDoc?:Object|null, templates?:Object[], versions?:Object[]}} sources documents already loaded
   * @returns {{users:number, templates:number, versions:number}} users with the role; templates / active versions whose visible fields name it as a performer (or whose team has someone in it)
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

  /**
   * The same rule as the server's ExportNames.IsFolderPath.
   * @param {string} text @returns {boolean} a full Windows folder path ("M:\\exports", "\\\\server\\share"), not a relative or device path
   */
  function isFolderPath(text) {
    if (text.length > 400 || /[*?"<>|\x00-\x1f]/.test(text)) return false;
    if (!/^[A-Za-z]:[\\/]/.test(text) && !/^\\\\[^\\/.?][^\\/]*[\\/][^\\/]+/.test(text)) return false;
    return text.indexOf(':', 2) === -1 && !text.split(/[\\/]/).some((p) => p === '.' || p === '..');
  }

  const api = {
    DEFAULT_ROLES, MIN_REFRESH_SECONDS, ownerPath, leadPath, ownerContent, defaultSettings, addProduct, renameProduct, setProductHidden, deleteProduct, activeProducts, productName, productTone,
    tagsOf, activeTags, tagName, tagNames, addTag, renameTag, deleteTag,
    positionsOf, positionsPath, addRole, newPositionId, renameRole, setRoleHidden, deleteRole, roleUsage, activeRoles, roleName, getArchiveAfterDays, getRefreshSeconds, validateParams, isFolderPath
  };
  const VT = (root.VT = root.VT || {});
  VT.settings = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
