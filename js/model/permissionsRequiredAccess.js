// Layer B requirement helpers (pure): the access-list, member, manager and whole-add checks of a version file save, and the checks on a new version document; used by permissionsRequired.js.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const E = isNode ? require('../core/elements.js') : root.VT.elements;
  const P = isNode ? require('../core/paths.js') : root.VT.paths;
  const AL = isNode ? require('../core/accessLists.js') : root.VT.accessLists;

  const MEMBER_VIA = ['creator', 'field', 'manual', 'approved', 'releaseManager'];
  /** The labels a manager may put on a NEW (or re-activated) member: "creator" belongs to createVersion only, "releaseManager" is legacy and never written again. */
  const NEW_MEMBER_VIA = ['manual', 'field', 'approved'];
  const DECISION_TYPES = ['approval', 'gonogo'];
  const LISTS = ['responsible', 'approvers'];
  const has = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
  const isPlain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const tier = (name, extra) => Object.assign({ tier: name }, extra);
  const alt = (object, scope) => ({ object, scope: scope === undefined ? null : scope });
  const onlyKeys = (c, keys) => isPlain(c) && Object.keys(c).every((k) => keys.indexOf(k) !== -1);
  const isEmptyList = (v) => v === undefined || (Array.isArray(v) && v.length === 0);
  const rowKey = (e) => e.kind + ':' + e.id;

  /** The lists a field is judged by: the stored (fresh) field, else the field of a whole add in the same save, else empty. A save can never loosen the check of the field it edits. */
  function listsOfItem(fresh, dirty, itemId) {
    const f = P.findItem(fresh, itemId);
    if (f) return AL.accessOf(f.item);
    const add = dirty['item:' + itemId];
    return add && add.baseRev === null && isPlain(add.newContent) ? AL.accessOf(add.newContent) : AL.accessOf(null);
  }

  /** @returns {Object|null} the stage as stored, else the stage of a whole add in this save, else null */
  function stageNode(fresh, dirty, stageId) {
    const s = P.findStage(fresh, stageId);
    if (s) return s;
    const add = dirty['stage:' + stageId];
    return add && add.baseRev === null && isPlain(add.newContent) ? add.newContent : null;
  }

  /**
   * The access content a whole add carries.
   * @returns {{ok:boolean, content?:Object}} ok:false = malformed or carrying a restrict (restrict is set at creation only, never by an add); content undefined = no access element
   */
  function addAccessContent(c, allowApprovers, isStage) {
    if (!has(c, 'access')) return { ok: true };
    if (!isPlain(c.access)) return { ok: false };
    const content = AL.accessContent(c.access);
    if (has(content, 'restrict') || AL.validateLists(content, { allowApprovers, isStage }).length) return { ok: false };
    return { ok: true, content };
  }

  /**
   * The old approval/go-no-go keys (def.config.role / def.config.roles) must not be introduced or changed by a v2 write: who approves lives in the access lists only, and the old keys are mapped once by the schema upgrade.
   * @param {Object|null} def the def being written @param {Object|null} stored the stored def of the same field (null for a whole add) @returns {boolean} true = refuse
   */
  function legacyKeyViolation(def, stored) {
    if (!isPlain(def) || DECISION_TYPES.indexOf(def.type) === -1 || !isPlain(def.config)) return false;
    const was = stored && isPlain(stored.config) ? stored.config : {};
    return ['role', 'roles'].some((k) => has(def.config, k) && !E.contentEquals(def.config[k], was[k]));
  }

  const isEmptyAccess = (content) => !content || (content.responsible.length === 0 && isEmptyList(content.approvers));

  /** @returns {Object} content stripped to what the suggestion rule compares: an empty approvers key is no approvers */
  const comparable = (content) => (isEmptyList(content.approvers) ? { responsible: content.responsible } : content);

  /**
   * What the access element folded into a whole stage/item add needs: nothing for an empty list or exactly the suggestion rule's copy of the stage list (an item), the manager tier for anything else.
   * @returns {boolean|null} true = needs manager, false = needs nothing, null = malformed (invalid)
   */
  function addNeedsManager(c, kind, fresh, dirty, entry) {
    const isItem = kind === 'item';
    if (isItem && has(c, 'access') && !AL.carriesAccess(c)) return null; // display-only fields carry no lists
    if (isItem && legacyKeyViolation(c.def, null)) return null;
    // the stage a new field belongs to is the one it is added under (entry.parent); a def.stageId that says otherwise is refused, so the suggestion is always judged against that stage
    if (isItem && isPlain(c.def) && has(c.def, 'stageId') && c.def.stageId !== entry.parent) return null;
    const r = addAccessContent(c, isItem && !!c.def && DECISION_TYPES.indexOf(c.def.type) !== -1, !isItem);
    if (!r.ok) return null;
    if (isEmptyAccess(r.content)) return false;
    if (!isItem) return true;
    const stage = stageNode(fresh, dirty, entry.parent);
    return !(stage && AL.isSuggestionOf(comparable(r.content), AL.accessOf(stage)));
  }


  /** Does any access list written in this save (an access edit, or the access of a whole add) name the user? (what makes a member "via field" legitimate) */
  function savePutsUserInAList(dirty, userId) {
    const named = (content) => isPlain(content) && LISTS.some((k) => Array.isArray(content[k]) && content[k].some((e) => isPlain(e) && e.kind === 'user' && e.id === userId));
    return Object.keys(dirty).some((path) => {
      let p;
      try { p = P.parsePath(path); } catch (e) { return false; }
      const c = dirty[path].newContent;
      if (p.kind === 'stageAccess' || p.kind === 'itemAccess') return named(c);
      return (p.kind === 'stage' || p.kind === 'item') && isPlain(c) && isPlain(c.access) && named(c.access);
    });
  }

  /**
   * A version member element: content {via, hidden}. A NEW element, or one that becomes visible again, may only carry manual / field / approved ("creator" is createVersion's, "releaseManager" is legacy);
   * becoming visible "via field" also needs a list row naming that user in the same save. Hiding a member and re-saving with the same label are always fine (a legacy label may stay).
   * A manager, a members.manage holder or a permissions.manage holder may write it.
   */
  function memberRequirement(res, path, p, entry, fresh, dirty, V) {
    const c = entry.newContent;
    const stored = P.getAt(fresh, path);
    const wellFormed = onlyKeys(c, ['via', 'hidden']) && MEMBER_VIA.indexOf(c.via) !== -1 && typeof c.hidden === 'boolean';
    const becomesVisible = c.hidden === false && (!stored || stored.hidden === true);
    const labelChanged = !stored || stored.via !== c.via;
    const badLabel = wellFormed && (becomesVisible || labelChanged) && NEW_MEMBER_VIA.indexOf(c.via) === -1;
    const needsRow = wellFormed && c.via === 'field' && c.hidden === false && (becomesVisible || labelChanged) && !savePutsUserInAList(dirty, p.key);
    if (!wellFormed || badLabel || needsRow) {
      res.invalid.push({ path, reason: 'forbidden-content' });
      return;
    }
    res.requirements.push({ path, anyOf: [tier('manager', { scope: V }), alt('members.manage', V), alt('permissions.manage', null)] });
  }

  /** A version manager element: content {hidden}; managed by a manager (a system owner and a scope.all holder count as managers). */
  function managerRequirement(res, path, entry, V) {
    if (!onlyKeys(entry.newContent, ['hidden']) || typeof entry.newContent.hidden !== 'boolean') { res.invalid.push({ path, reason: 'forbidden-content' }); return; }
    res.requirements.push({ path, anyOf: [tier('manager', { scope: V })] });
  }

  /**
   * `stage:<id>.access` / `item:<id>.access`: the manager tier, a valid lists content, an unchanged restrict (set at creation, immutable), no new position row outside a restricted list's positions,
   * and for new user rows in a restricted list a holders requirement (the user must hold one of the list's restrict positions).
   */
  function accessRequirement(res, path, p, entry, fresh, dirty, V) {
    const isStage = p.kind === 'stageAccess';
    const found = isStage ? P.findStage(fresh, p.stageId) : (P.findItem(fresh, p.itemId) || {}).item;
    const node = found || (isStage ? stageNode(fresh, dirty, p.stageId) : (dirty['item:' + p.itemId] && dirty['item:' + p.itemId].baseRev === null ? dirty['item:' + p.itemId].newContent : null));
    const type = !isStage && node && node.def ? node.def.type : undefined;
    const c = entry.newContent;
    if (!isStage && node && !AL.carriesAccess(node)) { res.invalid.push({ path, reason: 'forbidden-content' }); return; } // a heading, info or embed has no lists
    if (AL.validateLists(c, { allowApprovers: DECISION_TYPES.indexOf(type) !== -1, isStage }).length) { res.invalid.push({ path, reason: 'forbidden-content' }); return; }
    const storedRestrict = found && isPlain(found.access) && has(found.access, 'restrict') ? found.access.restrict : undefined;
    // a restriction is immutable, except that a malformed one (unreadable, so it restricts nothing) may be dropped: that is how a manager repairs a damaged field
    const dropsBroken = storedRestrict !== undefined && !AL.isValidRestrict(storedRestrict) && c.restrict === undefined;
    if (!dropsBroken && !E.contentEquals(c.restrict, storedRestrict)) { res.invalid.push({ path, reason: 'forbidden-content' }); return; }
    // the rows as stored, even when the element reads as damaged (a row that was already there is never "new")
    const raw = found && isPlain(found.access) ? found.access : {};
    const before = { responsible: Array.isArray(raw.responsible) ? raw.responsible.filter(isPlain) : [], approvers: Array.isArray(raw.approvers) ? raw.approvers.filter(isPlain) : [] };
    const extra = [];
    for (const list of LISTS) {
      const limit = storedRestrict && Array.isArray(storedRestrict[list]) ? storedRestrict[list] : null;
      if (!limit || !Array.isArray(c[list])) continue;
      const known = {};
      before[list].forEach((e) => { known[rowKey(e)] = true; });
      const added = c[list].filter((e) => !known[rowKey(e)]);
      if (added.some((e) => e.kind === 'position' && limit.indexOf(e.id) === -1)) { res.invalid.push({ path, reason: 'position-restricted' }); return; }
      const userIds = added.filter((e) => e.kind === 'user').map((e) => e.id);
      if (userIds.length) extra.push({ path, anyOf: [tier('holders', { userIds, positions: limit.slice() })] });
    }
    res.requirements.push({ path, anyOf: [tier('manager', { scope: V })] });
    extra.forEach((r) => res.requirements.push(r));
  }


  /**
   * Every stage and value-carrying field of a new version document with the template lists it must match.
   * @param {Object} doc @param {{stages:Object, items:Object}} tpl facts.templateLists: id -> {responsible:string[], approvers:string[]} (the POSITION ids the template lists)
   * @returns {{el:*, allowApprovers:boolean, isStage:boolean, tpl:{responsible:string[], approvers:string[]}}[]|null} null when the document has a stage or field the template does not
   */
  const INITIAL_STATUS = 'planning'; // what versions.createVersionFromTemplate writes as meta.status

  /** @param {*} v the value element of a new field @returns {boolean} nothing filled in: no data, no NA, no assignee, no "no content" mark, no entries (a due date is computed, not entered) */
  function valueIsEmpty(v) {
    if (v === undefined) return true;
    if (!isPlain(v)) return false;
    const c = E.contentOf(v);
    return E.isEmptyValueContent(c) && (c.assignee === null || c.assignee === undefined) && (v.entries === undefined || (isPlain(v.entries) && Object.keys(v.entries).length === 0));
  }

  function accessElementsOf(doc, tpl) {
    const out = [];
    for (const s of Array.isArray(doc.stages) ? doc.stages : []) {
      if (!isPlain(s) || !has(tpl.stages, s.id)) return null;
      out.push({ el: s.access, allowApprovers: false, isStage: true, tpl: tpl.stages[s.id] });
      for (const i of Array.isArray(s.items) ? s.items : []) {
        if (!isPlain(i) || !has(tpl.items, i.id)) return null;
        if (!AL.carriesAccess(i) && has(i, 'access')) return null; // a display-only field carries no lists
        if (!valueIsEmpty(i.value)) return null; // a new version starts with no values
        if (AL.carriesAccess(i)) out.push({ el: i.access, allowApprovers: !!i.def && DECISION_TYPES.indexOf(i.def.type) !== -1, isStage: false, tpl: tpl.items[i.id] });
      }
    }
    return out;
  }

  /** @param {{responsible:string[], approvers:string[]}} t the template's positions of a field @returns {Object|undefined} the restrict a copy must carry: the positions of each list the template filled in */
  function expectedRestrict(t) {
    const r = {};
    LISTS.forEach((k) => { if (t[k].length) r[k] = t[k].slice(); });
    return Object.keys(r).length ? r : undefined;
  }

  /**
   * A new version file: only an owner of its system (or scope.all) opens one, from a template that exists, as its creator and only manager. Every stage and field is the template's, every access
   * element is well formed, carries exactly the template's restriction, lists only template POSITIONS, and the users in a restricted list hold the restricting positions (holders tier).
   * Members: the creator (via creator) and users picked into a list (via field).
   */
  function createVersion(res, file, doc, actor, facts) {
    const bad = () => res.invalid.push({ path: file, reason: 'forbidden-document' });
    const by = doc.origin && doc.origin.createdBy ? doc.origin.createdBy.id : undefined;
    const managers = isPlain(doc.managers) ? doc.managers : {};
    const members = isPlain(doc.members) ? doc.members : {};
    if (facts.templateExists !== true) return res.invalid.push({ path: file, reason: 'forbidden-document', cause: 'template-missing' });
    if (!actor || doc.schemaVersion !== 2 || by !== actor.id || !doc.meta || !doc.meta.productId) return bad();
    if (!isPlain(facts.templateLists) || !isPlain(facts.templateLists.stages) || !isPlain(facts.templateLists.items)) return bad();
    const exact = (el, want) => isPlain(el) && E.contentEquals(E.contentOf(el), want);
    if (Object.keys(managers).length !== 1 || !has(managers, actor.id) || !exact(managers[actor.id], { hidden: false })) return bad();
    if (!has(members, actor.id) || !exact(members[actor.id], { via: 'creator', hidden: false })) return bad();
    if (!doc.meta.status || doc.meta.status.value !== INITIAL_STATUS) return bad();
    const elements = accessElementsOf(doc, facts.templateLists);
    if (!elements) return bad();
    const listed = {};
    const holders = [];
    for (const a of elements) {
      if (a.el !== undefined && !isPlain(a.el)) return bad();
      const content = a.el === undefined ? { responsible: [] } : AL.accessContent(a.el);
      if (AL.validateLists(content, { allowApprovers: a.allowApprovers, isStage: a.isStage }).length) return bad();
      if (!E.contentEquals(content.restrict, a.isStage ? undefined : expectedRestrict(a.tpl))) return bad();
      for (const list of LISTS) {
        const rows = Array.isArray(content[list]) ? content[list] : [];
        const allowed = a.tpl[list] || [];
        if (rows.some((e) => e.kind === 'position' && allowed.indexOf(e.id) === -1)) return bad();
        const userIds = rows.filter((e) => e.kind === 'user').map((e) => e.id);
        userIds.forEach((id) => { listed[id] = true; });
        if (userIds.length && allowed.length && !a.isStage) holders.push({ userIds, positions: allowed.slice() });
      }
    }
    for (const id of Object.keys(members)) {
      if (id === actor.id) continue;
      if (!exact(members[id], { via: 'field', hidden: false }) || !listed[id]) return bad();
    }
    res.requirements.push({ path: file, anyOf: [tier('owner', { productId: doc.meta.productId.value })] });
    holders.forEach((h) => res.requirements.push({ path: file, anyOf: [tier('holders', h)] }));
  }

  const api = { legacyKeyViolation, listsOfItem, addNeedsManager, memberRequirement, managerRequirement, accessRequirement, createVersion };
  const VT = (root.VT = root.VT || {});
  VT.permissionsRequiredAccess = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
