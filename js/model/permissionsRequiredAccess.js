// Layer B requirement helpers (pure): the performers, team, manager and whole-add checks of a version or template file save, and the checks on a new version document (incl. its component list: a copy of the template's); used by permissionsRequired.js.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const E = isNode ? require('../core/elements.js') : root.VT.elements;
  const P = isNode ? require('../core/paths.js') : root.VT.paths;
  const TEAM = isNode ? require('../core/team.js') : root.VT.team;
  const SLR = isNode ? require('./permissionsRequiredSideLists.js') : root.VT.permissionsRequiredSideLists;
  const PRC = isNode ? require('./permissionsRequiredComponents.js') : root.VT.permissionsRequiredComponents;

  const DECISION_TYPES = ['approval', 'gonogo'];
  const has = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
  const isPlain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const tier = (name, extra) => Object.assign({ tier: name }, extra);
  const alt = (object, scope) => ({ object, scope: scope === undefined ? null : scope });
  const onlyKeys = (c, keys) => isPlain(c) && Object.keys(c).every((k) => keys.indexOf(k) !== -1);
  const INITIAL_STATUS = 'planning'; // what versions.createVersionFromTemplate writes as meta.status

  /**
   * The old approval/go-no-go keys (def.config.role / def.config.roles) must not be introduced or changed by a write: who decides lives in the field's performers only.
   * @param {Object|null} def the def being written @param {Object|null} stored the stored def of the same field (null for a whole add) @returns {boolean} true = refuse
   */
  function legacyKeyViolation(def, stored) {
    if (!isPlain(def) || DECISION_TYPES.indexOf(def.type) === -1 || !isPlain(def.config)) return false;
    const was = stored && isPlain(stored.config) ? stored.config : {};
    return ['role', 'roles'].some((k) => has(def.config, k) && !E.contentEquals(def.config[k], was[k]));
  }

  /** @param {Object|null} def @returns {string|undefined} the approval kind a def would give ("all" or "any"; undefined when it is no approval) */
  const modeOfDef = (def) => (isPlain(def) && def.type === 'approval' ? (isPlain(def.config) && def.config.approvalMode === 'all' ? 'all' : 'any') : undefined);

  /** @returns {Object|null} the field as stored, else the field of a whole add in this save, else null */
  function itemNode(fresh, dirty, itemId) {
    const f = P.findItem(fresh, itemId);
    if (f) return f.item;
    const add = dirty['item:' + itemId];
    return add && add.baseRev === null && isPlain(add.newContent) ? add.newContent : null;
  }

  /** @returns {Object|null} the def a save is judged by: the one written in this save (def edit or whole add), else the stored one */
  function effectiveDef(fresh, dirty, itemId) {
    const pending = dirty['item:' + itemId + '.def'];
    if (pending && isPlain(pending.newContent)) return pending.newContent;
    const node = itemNode(fresh, dirty, itemId);
    return node && isPlain(node.def) ? E.contentOf(node.def) : null;
  }

  /** @returns {*} the performers a save leaves on a field: the ones this save writes, else the stored ones (undefined = no readable element) */
  function effectivePerformers(fresh, dirty, itemId) {
    const pending = dirty['item:' + itemId + '.access'];
    if (pending && isPlain(pending.newContent)) return pending.newContent.performers;
    const node = itemNode(fresh, dirty, itemId);
    return node && isPlain(node.access) ? node.access.performers : undefined;
  }

  /**
   * A field made an approval of kind "all" or a go/no-go while its performers are "all" is damaged (the kinds are counted per position): refused, whichever of the two parts this save writes.
   * @param {Object} newDef the def being written @param {*} performers the performers the field has after the save @returns {boolean} true = refuse
   */
  function comboViolation(newDef, performers) {
    if (!isPlain(newDef)) return false;
    return performers === 'all' && (newDef.type === 'gonogo' || modeOfDef(newDef) === 'all');
  }

  /**
   * `item:<id>.access`: exactly {performers}, valid for the field's type and approval kind (the def of this save, else the stored one); a display-only field takes none.
   * A version file needs version.structure.edit, a template template.edit.
   */
  function performersRequirement(res, path, p, entry, fresh, dirty, V, fileKind) {
    const node = itemNode(fresh, dirty, p.itemId);
    const def = effectiveDef(fresh, dirty, p.itemId);
    if (!node || !def || TEAM.validatePerformers(entry.newContent, { type: def.type, approvalMode: modeOfDef(def) }).length) { res.invalid.push({ path, reason: 'forbidden-content' }); return; }
    res.requirements.push({ path, anyOf: [fileKind === 'template' ? alt('template.edit', null) : alt('version.structure.edit', V)] });
  }

  /**
   * What the access element folded into a whole add needs: a stage carries none; a value field carries valid performers for its own type and kind; a display-only field carries none.
   * @param {Object} c the content of the add @param {'stage'|'item'} kind @returns {boolean} true = acceptable
   */
  function addAccessOk(c, kind) {
    if (!isPlain(c)) return false;
    if (kind === 'stage') return !has(c, 'access');
    if (legacyKeyViolation(c.def, null)) return false;
    const def = isPlain(c.def) ? c.def : {};
    if (TEAM.DISPLAY_ONLY.indexOf(def.type) !== -1) return !has(c, 'access');
    if (!isPlain(c.access)) return false;
    return TEAM.validatePerformers(E.contentOf(c.access), { type: def.type, approvalMode: modeOfDef(def) }).length === 0;
  }

  /** A version manager element: content {hidden}; managed by a manager (a system owner and a scope.all holder count as managers). */
  function managerRequirement(res, path, entry, V) {
    if (!onlyKeys(entry.newContent, ['hidden']) || typeof entry.newContent.hidden !== 'boolean') { res.invalid.push({ path, reason: 'forbidden-content' }); return; }
    res.requirements.push({ path, anyOf: [tier('manager', { scope: V })] });
  }

  /**
   * A version team element `team:<position>:<user>`: content exactly {hidden}; always the manager tier. A new (or re-activated) entry must name a position the version uses after this save
   * (previewed, so a field added in the same save counts) and a user who holds that position and is active (holders tier).
   * @param {() => string[]} positionsNow the positions of the version as this save would leave it
   */
  function teamRequirement(res, path, p, entry, fresh, V, positionsNow) {
    const c = entry.newContent;
    const parsed = TEAM.parseTeamKey(p.key);
    if (!parsed || !onlyKeys(c, ['hidden']) || typeof c.hidden !== 'boolean' || !has(c, 'hidden')) { res.invalid.push({ path, reason: 'forbidden-content' }); return; }
    const stored = P.getAt(fresh, path);
    const becomesVisible = c.hidden === false && (!isPlain(stored) || stored.hidden === true);
    if (becomesVisible && positionsNow().indexOf(parsed.positionId) === -1) { res.invalid.push({ path, reason: 'not-version-position' }); return; }
    res.requirements.push({ path, anyOf: [tier('manager', { scope: V })] });
    if (becomesVisible) res.requirements.push({ path, anyOf: [tier('holders', { userIds: [parsed.userId], positions: [parsed.positionId] })] });
  }

  /** @param {*} v the value element of a new field @returns {boolean} nothing filled in: no data, no NA, no "no content" mark, no entries (a due date is computed, not entered) */
  function valueIsEmpty(v) {
    if (v === undefined) return true;
    if (!isPlain(v)) return false;
    const c = E.contentOf(v);
    return E.isEmptyValueContent(c) && (v.entries === undefined || (isPlain(v.entries) && Object.keys(v.entries).length === 0));
  }

  /** @param {*} el a def element of the new version @param {Object} defs template def contents by id @param {string} id @returns {boolean} the def is exactly the template's (fails closed when the template fact is missing) */
  function sameDef(el, defs, id) {
    return isPlain(el) && isPlain(defs) && has(defs, id) && isPlain(defs[id]) && E.contentEquals(E.contentOf(el), defs[id]);
  }

  /**
   * The performers of the template's fields, for the creation check.
   * @param {Object} doc a new version @param {{stages:Object, items:Object, stageDefs:Object, itemDefs:Object}} tpl facts.templatePerformers: stages id -> true; items id -> {performers} (null for a display-only field); stageDefs / itemDefs: id -> def content
   * @returns {{item:Object, want:Object|null}[]|null} null when the document has a stage or field the template does not, an access element on a stage, a damaged template field, a value, or a def (stage or field) that is not exactly the template's
   */
  function itemsToCheck(doc, tpl) {
    const out = [];
    for (const s of Array.isArray(doc.stages) ? doc.stages : []) {
      if (!isPlain(s) || !has(tpl.stages, s.id) || has(s, 'access') || !sameDef(s.def, tpl.stageDefs, s.id)) return null;
      for (const i of Array.isArray(s.items) ? s.items : []) {
        if (!isPlain(i) || !has(tpl.items, i.id) || !valueIsEmpty(i.value) || !sameDef(i.def, tpl.itemDefs, i.id)) return null; // a new version starts with no values and the template's own definitions
        const want = tpl.items[i.id];
        if (want !== null && !(isPlain(want) && has(want, 'performers'))) return null;
        out.push({ item: i, want });
      }
    }
    return out;
  }

  /**
   * A new version file: only an owner of its system (or scope.all) opens one, from a template that exists, as its creator and only manager, at schemaVersion 3 with no members list. Every stage and
   * field is the template's, def included; each field's performers are exactly the template's; the team holds only {hidden:false} elements of positions the version uses, each user holding that position
   * (one holders requirement per position). `sideLists` must be absent or empty.
   */
  function createVersion(res, file, doc, actor, facts) {
    const bad = () => res.invalid.push({ path: file, reason: 'forbidden-document' });
    const by = doc.origin && doc.origin.createdBy ? doc.origin.createdBy.id : undefined;
    const managers = isPlain(doc.managers) ? doc.managers : {};
    if (facts.templateExists !== true) return res.invalid.push({ path: file, reason: 'forbidden-document', cause: 'template-missing' });
    if (!actor || doc.schemaVersion !== 3 || by !== actor.id || !doc.meta || !doc.meta.productId || has(doc, 'members')) return bad();
    if (!SLR.startsEmpty(doc)) return bad(); // a new version starts without side lists
    if (!PRC.newVersionOk(doc, facts.templatePerformers && facts.templatePerformers.components)) return bad(); // the component list is a copy of the template's, with no data
    if (!isPlain(facts.templatePerformers) || !isPlain(facts.templatePerformers.stages) || !isPlain(facts.templatePerformers.items)) return bad();
    const exact = (el, want) => isPlain(el) && E.contentEquals(E.contentOf(el), want);
    if (Object.keys(managers).length !== 1 || !has(managers, actor.id) || !exact(managers[actor.id], { hidden: false })) return bad();
    if (!doc.meta.status || doc.meta.status.value !== INITIAL_STATUS) return bad();
    const items = itemsToCheck(doc, facts.templatePerformers);
    if (!items) return bad();
    for (const x of items) {
      if (x.want === null ? has(x.item, 'access') : !exact(x.item.access, x.want)) return bad();
    }
    if (!isPlain(doc.team)) return bad();
    const used = TEAM.positionsOfDoc(doc);
    const byPosition = Object.create(null);
    for (const key of Object.keys(doc.team)) {
      const parsed = TEAM.parseTeamKey(key);
      if (!parsed || used.indexOf(parsed.positionId) === -1 || !exact(doc.team[key], { hidden: false })) return bad();
      (byPosition[parsed.positionId] = byPosition[parsed.positionId] || []).push(parsed.userId);
    }
    res.requirements.push({ path: file, anyOf: [tier('owner', { productId: doc.meta.productId.value })] });
    Object.keys(byPosition).forEach((pos) => res.requirements.push({ path: file, anyOf: [tier('holders', { userIds: byPosition[pos], positions: [pos] })] }));
  }

  const api = { legacyKeyViolation, modeOfDef, itemNode, effectiveDef, effectivePerformers, comboViolation, performersRequirement, addAccessOk, managerRequirement, teamRequirement, createVersion };
  const VT = (root.VT = root.VT || {});
  VT.permissionsRequiredAccess = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
