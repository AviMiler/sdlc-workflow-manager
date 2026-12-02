// Access lists (pure, no dependencies): who may fill (responsible) and approve (approvers) a stage/field, their validation, the v1 ownerRole/config.role mapping, vote keys, matching, the single suggestion rule.
(function (root) {
  'use strict';

  /** The catalogue of per-field permission kinds (VERSION_ACCESS_DESIGN 3.2א): which list grants which action, and for which field types. */
  const FIELD_PERMS = [{ key: 'fill', list: 'responsible' }, { key: 'approve', list: 'approvers', types: ['approval', 'gonogo'] }];

  const LISTS = ['responsible', 'approvers'];
  const DECISION_TYPES = ['approval', 'gonogo'];
  /** Field types that carry no value and so no access element (kept in step with fieldTypes.isDisplayOnly). */
  const DISPLAY_ONLY = ['heading', 'info', 'embed'];
  const MAX_ROWS = 200;
  const ID_RULES = { user: /^[a-z0-9_]+$/, position: /^[a-z][a-z0-9_]*$/ };
  const USER_PREFIX = 'u-';

  /**
   * @typedef {{kind:'user'|'position', id:string, suggested?:true}} Entry one row of a list
   * @typedef {{responsible:Entry[], approvers:Entry[], restrict:{responsible?:string[], approvers?:string[]}, damaged:boolean}} Lists normalized access content (missing = empty); damaged = the stored element is malformed (its lists read as empty, and the field must be treated as closed)
   */

  const has = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
  const isPlain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const isPositionId = (v) => typeof v === 'string' && ID_RULES.position.test(v);

  /** @param {*} e @returns {boolean} a well-formed row: kind user|position, id of that kind's shape, only the keys kind/id/suggested (suggested only as true) */
  function isValidEntry(e) {
    if (!isPlain(e)) return false;
    if (Object.keys(e).some((k) => ['kind', 'id', 'suggested'].indexOf(k) === -1)) return false;
    if (has(e, 'suggested') && e.suggested !== true) return false;
    return (e.kind === 'user' || e.kind === 'position') && typeof e.id === 'string' && ID_RULES[e.kind].test(e.id);
  }

  /** @param {{def?:{type?:string}}} item @returns {boolean} false for display-only fields (heading, info, embed): they carry no value, so no access element */
  const carriesAccess = (item) => !!item && !!item.def && DISPLAY_ONLY.indexOf(item.def.type) === -1;

  const entryKey = (e) => e.kind + ':' + e.id;

  function checkList(name, list, errors, templateMode, allowSuggested) {
    if (!Array.isArray(list)) { errors.push(name + ' must be a list'); return; }
    if (list.length > MAX_ROWS) errors.push(name + ' has too many rows');
    const seen = {};
    list.forEach((e) => {
      if (!isValidEntry(e)) { errors.push(name + ' has a malformed row'); return; }
      if (templateMode && (e.kind !== 'position' || has(e, 'suggested'))) errors.push(name + ' of a template takes plain position rows only');
      if (!allowSuggested && has(e, 'suggested')) errors.push(name + ' may not carry the suggested mark');
      if (seen[entryKey(e)]) errors.push(name + ' has a duplicate row');
      seen[entryKey(e)] = true;
    });
  }

  /**
   * Validates the content of a stage/field access element.
   * @param {*} content {responsible, approvers?, restrict?}
   * @param {{templateMode?:boolean, allowApprovers?:boolean, isStage?:boolean}} [opts] templateMode: position rows only, no suggested mark, no restrict; allowApprovers: approval/gonogo fields;
   *   the suggested mark is allowed only on the responsible rows of a field (isStage:false)
   * @returns {string[]} English problems (empty = valid)
   */
  function validateLists(content, opts) {
    const o = opts || {};
    const errors = [];
    if (!isPlain(content)) return ['access content must be an object'];
    Object.keys(content).forEach((k) => {
      if (['responsible', 'approvers', 'restrict'].indexOf(k) === -1) errors.push('unknown key ' + k);
    });
    if (!has(content, 'responsible')) errors.push('responsible is required');
    else checkList('responsible', content.responsible, errors, o.templateMode, !o.isStage);
    if (has(content, 'approvers')) {
      if (!o.allowApprovers) errors.push('approvers are only for approval and go/no-go fields');
      else checkList('approvers', content.approvers, errors, o.templateMode, false);
    }
    if (has(content, 'restrict')) {
      if (o.templateMode) errors.push('a template has no restrict');
      else if (!isPlain(content.restrict)) errors.push('restrict must be an object');
      else {
        Object.keys(content.restrict).forEach((k) => {
          const v = content.restrict[k];
          if (LISTS.indexOf(k) === -1) errors.push('unknown restrict list ' + k);
          else if (!Array.isArray(v) || !v.every(isPositionId)) errors.push('restrict.' + k + ' must be a list of position ids');
        });
      }
    }
    return errors;
  }

  /** @param {*} id @returns {Entry[]} a one-row position list for a valid id, else none */
  const positionRows = (id) => (isPositionId(id) ? [{ kind: 'position', id }] : []);

  /**
   * The v1 -> v2 mapping of a stage or field that has no access element yet (owner decision D2). A stage: ownerRole -> one position row. A field of a version: responsible stays
   * EMPTY (fill stays open as it was); of a template: ownerRole -> one position row. approval config.role / gonogo config.roles -> approvers (a missing role = nobody, as before).
   * @param {{def?:Object}} node a stage or an item
   * @param {{isTemplate?:boolean, isStage?:boolean}} [opts]
   * @returns {{responsible:Entry[], approvers?:Entry[]}} access content (approvers only for approval/gonogo)
   */
  function legacyAccess(node, opts) {
    const o = opts || {};
    const def = (node && node.def) || {};
    if (o.isStage) return { responsible: positionRows(def.ownerRole) };
    const out = { responsible: o.isTemplate ? positionRows(def.ownerRole) : [] };
    const cfg = isPlain(def.config) ? def.config : {};
    if (def.type === 'approval') out.approvers = positionRows(cfg.role);
    else if (def.type === 'gonogo') {
      const roles = Array.isArray(cfg.roles) ? cfg.roles.filter((r, i, a) => isPositionId(r) && a.indexOf(r) === i) : [];
      out.approvers = roles.map((id) => ({ kind: 'position', id }));
    }
    return out;
  }

  const isDecisionNode = (node) => !!node && !!node.def && DECISION_TYPES.indexOf(node.def.type) !== -1;

  /**
   * The lists of a stage or field: its access element's content with missing parts empty. The legacy ownerRole / config.role keys are NEVER read here (they are mapped once, by the schema upgrade):
   * a node without an access element has empty lists. A malformed element reads as empty lists with damaged:true, so callers can treat the field as closed and show a warning.
   * Approvers exist only on approval and go/no-go fields (a retyped field's stale approvers are ignored).
   * @param {Object} node a stage or an item (the access element is `node.access`) @returns {Lists}
   */
  function accessOf(node) {
    const el = node ? node.access : undefined;
    const none = { responsible: [], approvers: [], restrict: {}, damaged: false };
    if (el === undefined) return none; // only "no element" is open; null and any other non-object is damage
    const isStage = !!node && Array.isArray(node.items);
    const damaged = !isPlain(el) || validateLists(accessContent(el), { allowApprovers: true, isStage }).length > 0 || rowsOutsideRestrict(accessContent(el));
    if (damaged) return Object.assign(none, { damaged: true });
    return { responsible: el.responsible, approvers: isDecisionNode(node) && Array.isArray(el.approvers) ? el.approvers : [], restrict: isPlain(el.restrict) ? el.restrict : {}, damaged: false };
  }

  /**
   * The ONE definition of an access element's content: every key but the element metadata (rev, by, at, note, history). Unlike elements.contentOf it does NOT strip `entries`, so a foreign `entries`
   * key is seen (and refused) by every validator instead of hiding inside the element.
   * @param {Object} el an access element @returns {Object}
   */
  function accessContent(el) {
    const out = {};
    Object.keys(el).forEach((k) => { if (['rev', 'by', 'at', 'note', 'history'].indexOf(k) === -1) out[k] = el[k]; });
    return out;
  }

  /** @param {*} r @returns {boolean} a well-formed restrict: an object whose keys are list names holding position ids */
  function isValidRestrict(r) {
    return isPlain(r) && Object.keys(r).every((k) => LISTS.indexOf(k) !== -1 && Array.isArray(r[k]) && r[k].every(isPositionId));
  }

  /** @param {Object} content a valid access content @returns {boolean} a position row of a restricted list is not one of the restricting positions (the stored lists contradict their own restriction) */
  function rowsOutsideRestrict(content) {
    return LISTS.some((k) => isPlain(content.restrict) && Array.isArray(content.restrict[k]) && Array.isArray(content[k])
      && content[k].some((e) => e.kind === 'position' && content.restrict[k].indexOf(e.id) === -1));
  }

  /** @param {Entry} entry @returns {string} the key of a go/no-go vote slot: a position's id, or "u-<userId>" for a named user */
  const voteKey = (entry) => (entry.kind === 'user' ? USER_PREFIX + entry.id : entry.id);

  /** @param {string} key a vote key @returns {{kind:'user'|'position', id:string}} the row the key stands for (neither id shape contains "-", so the prefix is unambiguous) */
  function parseVoteKey(key) {
    return String(key).indexOf(USER_PREFIX) === 0 ? { kind: 'user', id: key.slice(USER_PREFIX.length) } : { kind: 'position', id: key };
  }

  /** @param {Object} item @returns {string[]} the vote slots of a field: one per approvers row (none when the list is empty: nobody can approve, owner decision D3) */
  function voteKeys(item) {
    const keys = accessOf(item).approvers.map(voteKey);
    return keys.filter((k, i) => keys.indexOf(k) === i);
  }

  /** @param {Entry[]} approvers @param {string} key @returns {boolean} true when the key comes from a row of that list */
  function isVoteKeyFor(approvers, key) {
    return (approvers || []).some((e) => voteKey(e) === key);
  }

  /** @param {{id:string, positions?:string[], roles?:string[]}|null} user @param {Entry[]} list @returns {boolean} the user is named in the list or holds a listed position (an empty list matches nobody) */
  function matches(user, list) {
    if (!user || !Array.isArray(list)) return false;
    const held = Array.isArray(user.positions) ? user.positions : Array.isArray(user.roles) ? user.roles : [];
    return list.some((e) => (e.kind === 'user' ? e.id === user.id : held.indexOf(e.id) !== -1));
  }

  /** @param {{responsible:Entry[]}} stageAccess @returns {{responsible:Entry[]}} the single suggestion rule (design 4.1): a new field starts with a copy of its stage's list, every row marked suggested */
  function suggestResponsible(stageAccess) {
    return { responsible: ((stageAccess && stageAccess.responsible) || []).map((e) => ({ kind: e.kind, id: e.id, suggested: true })) };
  }

  /** @param {*} content a field's access content @param {{responsible:Entry[]}} stageAccess @returns {boolean} the content is exactly suggestResponsible(stageAccess): same rows in order, all marked, nothing else */
  function isSuggestionOf(content, stageAccess) {
    if (!isPlain(content) || Object.keys(content).some((k) => k !== 'responsible')) return false;
    const want = suggestResponsible(stageAccess).responsible;
    const got = content.responsible;
    return Array.isArray(got) && got.length === want.length && got.every((e, i) => isValidEntry(e) && e.suggested === true && e.kind === want[i].kind && e.id === want[i].id);
  }

  /**
   * "Apply to every field of the stage" (design 4.1): the new content of each visible, value-carrying field when the stage's rows are copied into its responsible list, once, without the
   * suggested mark. approvers and restrict are kept. A field restricted to positions only takes position rows inside the restriction and user rows that hold one of them.
   * @param {{access?:Object, items?:Object[]}} stage
   * @param {{positionsOfUser?:(userId:string)=>string[]|null}} [opts] needed to accept a user row into a restricted list (without it such rows are skipped)
   * @returns {{itemId:string, content:Object, skipped:Entry[]}[]}
   */
  function applyStageToItems(stage, opts) {
    const rows = accessOf(stage).responsible.map((e) => ({ kind: e.kind, id: e.id }));
    const positionsOfUser = (opts && opts.positionsOfUser) || (() => null);
    return (stage.items || []).filter((it) => carriesAccess(it) && !it.def.hidden).map((it) => {
      const lists = accessOf(it);
      const limit = Array.isArray(lists.restrict.responsible) ? lists.restrict.responsible : null;
      const kept = [];
      const skipped = [];
      rows.forEach((e) => {
        const held = e.kind === 'user' ? positionsOfUser(e.id) : null;
        const ok = !limit || (e.kind === 'position' ? limit.indexOf(e.id) !== -1 : Array.isArray(held) && held.some((p) => limit.indexOf(p) !== -1));
        (ok ? kept : skipped).push(e);
      });
      const content = { responsible: kept };
      if (DECISION_TYPES.indexOf(it.def.type) !== -1 || lists.approvers.length) content.approvers = lists.approvers;
      if (Object.keys(lists.restrict).length) content.restrict = lists.restrict;
      return { itemId: it.id, content, skipped };
    });
  }

  const api = {
    FIELD_PERMS, carriesAccess, accessContent, isValidRestrict, isValidEntry, validateLists, legacyAccess, accessOf, voteKey, parseVoteKey, voteKeys, isVoteKeyFor, matches, suggestResponsible, isSuggestionOf, applyStageToItems
  };
  const VT = (root.VT = root.VT || {});
  VT.accessLists = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
