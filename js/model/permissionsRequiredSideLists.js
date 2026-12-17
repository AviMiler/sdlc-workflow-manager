// Side-list requirement helpers (pure): the content checks (incl. the set-once `owner` of a personal list, UI-level privacy only) and the member-or-manager tier of `sidelist:<lst_id>` and `sidelist:<lst_id>.entries.<row_id>` writes, and the creation rule for sideLists; used by permissionsRequired*.js.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const P = isNode ? require('../core/paths.js') : root.VT.paths;
  const L = isNode ? require('./listTypes.js') : root.VT.listTypes;

  const LIST_KEYS = ['name', 'type', 'config', 'hidden', 'order', 'owner'];
  const ROW_KEYS = ['hidden', 'order', 'data'];
  const COLUMN_KEYS = ['id', 'label', 'kind', 'hidden', 'options'];
  const OPTION_KEYS = ['id', 'label', 'hidden'];
  const MAX_COLUMNS = 100;
  const MAX_OPTIONS = 200;
  const COLUMN_ID = /^col_[a-z0-9]{8}$/;
  const OPTION_ID = /^opt_[a-z0-9]{8}$/;
  const RESERVED = ['__proto__', 'constructor', 'prototype'];

  const has = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
  const isPlain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const onlyKeys = (c, keys) => isPlain(c) && Object.keys(c).every((k) => keys.indexOf(k) !== -1);
  const noReserved = (o) => Object.keys(o).every((k) => RESERVED.indexOf(k) === -1);
  const isOptionalBool = (c, k) => !has(c, k) || typeof c[k] === 'boolean';
  const isFiniteNumber = (n) => typeof n === 'number' && isFinite(n);

  /** @returns {boolean} the options of a select column are plain {id, label, hidden?} with opt_ ids and string labels */
  function optionsOk(options) {
    return Array.isArray(options) && options.length <= MAX_OPTIONS
      && options.every((o) => onlyKeys(o, OPTION_KEYS) && OPTION_ID.test(o.id) && typeof o.label === 'string' && isOptionalBool(o, 'hidden'));
  }

  /** @returns {boolean} one column of a list_table config: only id (col_ + 8 base36), label, kind (one of the table kinds), hidden, and options for a select column */
  function columnOk(c) {
    if (!onlyKeys(c, COLUMN_KEYS) || !noReserved(c)) return false;
    if (typeof c.id !== 'string' || !COLUMN_ID.test(c.id) || typeof c.label !== 'string' || L.TABLE_KINDS.indexOf(c.kind) === -1 || !isOptionalBool(c, 'hidden')) return false;
    return c.kind === 'select' ? optionsOk(c.options) : !has(c, 'options');
  }

  /**
   * @param {string} type the list type @param {*} config the config being written @param {Object|null} stored the stored list's config (columns of a saved list_table are kept: same kind, never dropped)
   * @returns {boolean} no config at all for a type but list_table; for a table exactly {columns}: valid, distinct ids, every saved column still there with its kind (hide it instead of dropping it)
   */
  function configOk(type, config, stored) {
    if (!isPlain(config)) return false;
    if (type !== 'list_table') return Object.keys(config).length === 0;
    if (!onlyKeys(config, ['columns']) || !Array.isArray(config.columns) || config.columns.length > MAX_COLUMNS || !config.columns.every(columnOk)) return false;
    const ids = config.columns.map((c) => c.id);
    if (ids.some((id, i) => ids.indexOf(id) !== i)) return false;
    const was = stored && Array.isArray(stored.columns) ? stored.columns.filter((c) => isPlain(c)) : [];
    return was.every((s) => config.columns.some((c) => c.id === s.id && c.kind === s.kind));
  }

  /**
   * The share scope of a side list (SPEC 5.3ג): `owner` absent = shared, `owner` = a user id = personal. This is UI-level privacy ONLY: the version file stays readable by anyone who can open it, so nothing here
   * hides data. What is enforced is that the scope is set once, honestly, at creation: a new list's owner is a non-empty string equal to the saving user (when the authorizer knows who is saving; without
   * an actor only the type is checked), and on a stored list `owner` can be neither added, changed nor removed.
   * @param {Object} c the new content @param {Object|null} stored the stored list element (null/undefined on creation) @param {{id?:string}|undefined} actor the saving user
   * @returns {boolean}
   */
  function ownerOk(c, stored, actor) {
    if (isPlain(stored)) return has(c, 'owner') === has(stored, 'owner') && (!has(c, 'owner') || c.owner === stored.owner);
    if (!has(c, 'owner')) return true;
    if (typeof c.owner !== 'string' || c.owner.trim() === '') return false;
    return !actor || typeof actor.id !== 'string' || actor.id === '' || c.owner === actor.id;
  }

  /** @returns {boolean} the content of a side list element: exactly the allowed keys, a non-blank name, one of the eight types (never changed from the stored one), valid config, typed hidden/order, an honest immutable owner */
  function listContentOk(c, stored, actor) {
    if (!onlyKeys(c, LIST_KEYS) || !noReserved(c)) return false;
    if (typeof c.name !== 'string' || c.name.trim() === '' || typeof c.type !== 'string' || !L.isList(c.type)) return false;
    if (!isOptionalBool(c, 'hidden') || (has(c, 'order') && !isFiniteNumber(c.order))) return false;
    if (isPlain(stored) && stored.type !== c.type) return false;
    if (!ownerOk(c, stored, actor)) return false;
    return configOk(c.type, has(c, 'config') ? c.config : {}, isPlain(stored) ? stored.config : null);
  }

  /** @returns {boolean} the content of a row: hidden, order and a plain data object, nothing else */
  const rowContentOk = (c) => onlyKeys(c, ROW_KEYS) && has(c, 'data') && isPlain(c.data) && isOptionalBool(c, 'hidden') && (!has(c, 'order') || isFiniteNumber(c.order));

  /**
   * A write to a side list or one of its rows (a version file only): any member of the version or any manager (the member-or-manager tier, judged on the STORED team `TI`, so a team change
   * written in the same save grants nothing). No catalog object. The content is checked first; a row needs its list (stored, or added in this very save).
   * @param {{requirements:Object[], invalid:Object[]}} res @param {string} path @param {{kind:'sideList'|'sideEntry', listId:string}} p @param {{newContent:*}} entry
   * @param {Object} fresh the stored document @param {Object<string,Object>} dirty the whole save @param {Object} V the version scope @param {Object} TI TEAM.teamIndex(fresh) @param {{id:string}} [actor] the saving user (for the owner of a new personal list)
   */
  function sideListRequirement(res, path, p, entry, fresh, dirty, V, TI, actor) {
    const refuse = (reason) => res.invalid.push({ path, reason });
    const c = entry.newContent;
    if (p.kind === 'sideList') {
      if (!listContentOk(c, P.getAt(fresh, path), actor)) { refuse('forbidden-content'); return; }
    } else {
      const listPath = 'sidelist:' + p.listId;
      const pending = dirty[listPath];
      if (!isPlain(P.getAt(fresh, listPath)) && !(pending && pending.baseRev === null)) { refuse('unknown-path'); return; }
      if (!rowContentOk(c)) { refuse('forbidden-content'); return; }
    }
    res.requirements.push({ path, anyOf: [{ tier: 'member-or-manager', scope: V, team: TI }] });
  }

  /** @param {Object} doc a new version document @returns {boolean} sideLists is absent or an empty object: a new version starts without side lists (a damaged map or any entry is refused) */
  function startsEmpty(doc) {
    return !has(doc, 'sideLists') || (isPlain(doc.sideLists) && Object.keys(doc.sideLists).length === 0);
  }

  const api = { sideListRequirement, startsEmpty, configOk, columnOk, optionsOk };
  const VT = (root.VT = root.VT || {});
  VT.permissionsRequiredSideLists = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
