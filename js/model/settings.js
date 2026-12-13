// Settings (config/settings.json): default document (empty products and roles), product and position (formerly role) list edits (add/rename/hide, guarded delete with reference counting, as new element content; reads `positions` or the legacy `roles` key), the per-system risk rule (riskRuleOf / setProductRiskRule), tunable parameters, and the stable colour tone of a system (productTone).
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const E = isNode ? require('../core/elements.js') : root.VT.elements;
  const IDS = isNode ? require('../core/ids.js') : root.VT.ids;
  const U = isNode ? require('./users.js') : root.VT.users;
  const C = isNode ? require('./compute.js') : root.VT.compute;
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

  /** @param {Object} p a products entry @returns {Object} a copy without a corrupt `riskRule` (absent = the default), so no products edit ever carries invalid content on, and the authorizer never refuses the save because of it */
  function cleanProduct(p) {
    const c = Object.assign({}, p);
    if ('riskRule' in c && !C.isRiskRule(c.riskRule)) delete c.riskRule;
    return c;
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
    return { ok: true, id, content: { list: settings.products.list.map(cleanProduct).concat([{ id, name: clean, hidden: false }]) } };
  }

  function editProduct(settings, id, patch) {
    if (!settings.products.list.some((p) => p.id === id)) return { ok: false, error: 'unknown' };
    return { ok: true, content: { list: settings.products.list.map((p) => (p.id === id ? cleanProduct(Object.assign({}, p, patch)) : cleanProduct(p))) } };
  }

  /** @param {Object} settings @param {string} id @param {string} name @returns {{ok:boolean, content?:Object, error?:string}} */
  function renameProduct(settings, id, name) {
    return String(name || '').trim() ? editProduct(settings, id, { name: String(name).trim() }) : { ok: false, error: 'name' };
  }

  /** @param {Object} settings @param {string} id @param {boolean} hidden @returns {{ok:boolean, content?:Object, error?:string}} products are hidden, never deleted */
  function setProductHidden(settings, id, hidden) {
    return editProduct(settings, id, { hidden: !!hidden });
  }

  /** The risk rule of a system with none stored (owned by compute.js, which decides health from it): blocked field, or release within 7 days while not ready. */
  const DEFAULT_RISK_RULE = C.DEFAULT_RISK_RULE;

  /**
   * The risk rule of a system (SPEC 5.7), stored as `riskRule` on its settings.products entry. Anything missing or invalid (unknown system, no settings, a stored value that is not exactly
   * {blocked:boolean, soon:boolean, soonDays:integer 0-60}) reads as the WHOLE default rule; a half-valid rule is never mixed with defaults.
   * @param {Object|undefined} settings @param {string} productId @returns {{blocked:boolean, soon:boolean, soonDays:number}} a fresh object
   */
  function riskRuleOf(settings, productId) {
    const list = settings && settings.products && Array.isArray(settings.products.list) ? settings.products.list : [];
    const p = list.find((x) => x && x.id === productId);
    return C.riskRuleOrDefault(p ? p.riskRule : undefined);
  }

  /**
   * Content for session.set('products', content) with the risk rule of one system replaced.
   * @param {Object} settings @param {string} id product id @param {{blocked:boolean, soon:boolean, soonDays:number}} rule
   * @returns {{ok:true, content:{list:Object[]}} | {ok:false, error:'unknown'|'rule'}} 'rule' = not exactly {blocked:boolean, soon:boolean, soonDays:integer 0-60}
   */
  function setProductRiskRule(settings, id, rule) {
    if (!C.isRiskRule(rule)) return { ok: false, error: 'rule' };
    return editProduct(settings, id, { riskRule: { blocked: rule.blocked, soon: rule.soon, soonDays: rule.soonDays } });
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

  const api = {
    DEFAULT_ROLES, MIN_REFRESH_SECONDS, ownerPath, ownerContent, defaultSettings, addProduct, renameProduct, setProductHidden, DEFAULT_RISK_RULE, riskRuleOf, setProductRiskRule, activeProducts, productName, productTone,
    tagsOf, activeTags, tagName, tagNames, addTag, renameTag, deleteTag,
    positionsOf, positionsPath, addRole, renameRole, setRoleHidden, deleteRole, roleUsage, activeRoles, roleName, getArchiveAfterDays, getRefreshSeconds, validateParams
  };
  const VT = (root.VT = root.VT || {});
  VT.settings = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
