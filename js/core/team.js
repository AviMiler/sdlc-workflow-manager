// Version team (pure, no dependencies): the performers of a field, the team of a version (position -> users), who may perform, unstaffed positions, the two approval kinds and go/no-go slots.
(function (root) {
  'use strict';

  /** Field types that carry no value and so no performers (kept in step with fieldTypes.isDisplayOnly). */
  const DISPLAY_ONLY = ['heading', 'info'];
  const META_KEYS = ['rev', 'by', 'at', 'note', 'history'];
  const MAX_POSITIONS = 50;
  const POSITION_RE = /^[a-z][a-z0-9_]*$/;
  const USER_RE = /^[a-z0-9_]+$/;

  /**
   * @typedef {{mode:'all'|'positions'|'none', positions:string[], damaged:boolean}} Spec who performs a field: every team member, the listed positions, or nobody (display-only, or damaged = closed for everyone)
   * @typedef {{byPosition:Object<string,string[]>, members:string[], damagedKeys:string[], damagedMap:boolean}} TeamIndex the visible team of a version
   */

  const isPlain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  /** Names that are properties of every object: never a position id (they would read inherited members of a position map). */
  const RESERVED = ['constructor', 'prototype'];
  const isPositionId = (v) => typeof v === 'string' && POSITION_RE.test(v) && RESERVED.indexOf(v) === -1;
  /** @param {TeamIndex} idx @param {string} positionId @returns {string[]} the users of a position, from an own key only (an inherited property is nobody) */
  const usersAt = (idx, positionId) => (idx && idx.byPosition && Object.prototype.hasOwnProperty.call(idx.byPosition, positionId) && Array.isArray(idx.byPosition[positionId]) ? idx.byPosition[positionId] : []);
  const typeOf = (item) => (item && isPlain(item.def) ? item.def.type : undefined);
  const isDisplayOnlyItem = (item) => DISPLAY_ONLY.indexOf(typeOf(item)) !== -1;
  const isVisible = (node) => isPlain(node) && isPlain(node.def) && !node.def.hidden;
  const unique = (list) => list.filter((x, i) => list.indexOf(x) === i);
  const stagesOf = (doc) => (doc && Array.isArray(doc.stages) ? doc.stages.filter(isVisible) : []);
  const itemsOf = (stage) => (Array.isArray(stage.items) ? stage.items.filter(isVisible) : []);

  /** @param {Object} item a field @returns {'any'|'all'} "all" only for an approval whose config says so (every position must approve); anything else reads as "any" */
  function approvalModeOf(item) {
    return typeOf(item) === 'approval' && isPlain(item.def.config) && item.def.config.approvalMode === 'all' ? 'all' : 'any';
  }

  /** @param {Object} item @returns {boolean} the field is counted per position (go/no-go, or an approval of kind "all"), so it cannot be given to "all" members */
  const isSlotted = (item) => typeOf(item) === 'gonogo' || approvalModeOf(item) === 'all';

  /**
   * Validates the content of a field's `access` element (meta keys already removed).
   * @param {*} content exactly {performers}: "all", or 1..50 distinct position ids
   * @param {{type?:string, approvalMode?:string}} [opts] the field's type and (approval) kind: "all" is refused for go/no-go and an approval of kind "all"; display-only fields take none
   * @returns {string[]} English problems (empty = valid)
   */
  function validatePerformers(content, opts) {
    const o = opts || {};
    if (!isPlain(content)) return ['access content must be an object'];
    const errors = [];
    Object.keys(content).forEach((k) => { if (k !== 'performers') errors.push('unknown key ' + k); });
    if (DISPLAY_ONLY.indexOf(o.type) !== -1) errors.push('a display-only field has no performers');
    const p = content.performers;
    if (p === 'all') {
      if (o.type === 'gonogo' || (o.type === 'approval' && o.approvalMode === 'all')) errors.push('"all" is not allowed here: the field is counted per position');
    } else if (!Array.isArray(p)) errors.push('performers must be "all" or a list of positions');
    else {
      if (p.length < 1) errors.push('performers needs at least one position');
      if (p.length > MAX_POSITIONS) errors.push('performers has too many positions');
      if (!p.every(isPositionId)) errors.push('performers holds a malformed position id');
      else if (unique(p).length !== p.length) errors.push('performers has a duplicate position');
    }
    return errors;
  }

  /**
   * Who performs a field, read from its `access` element. A display-only field has none. A value field with a missing, malformed or invalid element (incl. "all" where positions are
   * counted) is damaged: it reads as nobody and the field is closed for everyone until a manager repairs it.
   * @param {Object} item a field @returns {Spec}
   */
  function performersSpec(item) {
    if (!isPlain(item) || isDisplayOnlyItem(item)) return { mode: 'none', positions: [], damaged: false };
    const damaged = { mode: 'none', positions: [], damaged: true };
    const el = item.access;
    if (!isPlain(el)) return damaged;
    const content = {};
    Object.keys(el).forEach((k) => { if (META_KEYS.indexOf(k) === -1) content[k] = el[k]; });
    if (validatePerformers(content, { type: typeOf(item), approvalMode: approvalModeOf(item) }).length) return damaged;
    return content.performers === 'all' ? { mode: 'all', positions: [], damaged: false } : { mode: 'positions', positions: content.performers.slice(), damaged: false };
  }

  /** @param {string} positionId @param {string} userId @returns {string} the key of a team entry ("<position>:<user>") */
  const teamKey = (positionId, userId) => positionId + ':' + userId;

  /** @param {*} key @returns {{positionId:string, userId:string}|null} the parts of a team key, or null for a malformed one */
  function parseTeamKey(key) {
    if (typeof key !== 'string') return null;
    const parts = key.split(':');
    return parts.length === 2 && isPositionId(parts[0]) && USER_RE.test(parts[1]) ? { positionId: parts[0], userId: parts[1] } : null;
  }

  /**
   * The visible team of a version: users per position and the distinct members. A hidden entry (removed from the team) is skipped; a malformed key or a non-object element is skipped and listed in damagedKeys;
   * a `team` that is present but not an object is a damaged map (nobody on it). A missing team is an empty team.
   * @param {Object|null} doc a version document @returns {TeamIndex}
   */
  function teamIndex(doc) {
    const out = { byPosition: {}, members: [], damagedKeys: [], damagedMap: false };
    if (!doc || doc.team === undefined) return out;
    if (!isPlain(doc.team)) { out.damagedMap = true; return out; }
    Object.keys(doc.team).forEach((key) => {
      const parsed = parseTeamKey(key);
      const el = doc.team[key];
      if (!parsed || !isPlain(el)) { out.damagedKeys.push(key); return; }
      if (el.hidden) return;
      if (!Object.prototype.hasOwnProperty.call(out.byPosition, parsed.positionId)) out.byPosition[parsed.positionId] = [];
      out.byPosition[parsed.positionId].push(parsed.userId);
      if (out.members.indexOf(parsed.userId) === -1) out.members.push(parsed.userId);
    });
    return out;
  }

  /**
   * The index as staffing sees it: only users who can act (a position held only by hidden or inactive users is unstaffed). For reporting only, never for judging who may write.
   * @param {TeamIndex} idx @param {((userId:string)=>boolean)|null} [isActive] from users.activeCheck; absent (no user data) = the index as it is @returns {TeamIndex}
   */
  function activeIndex(idx, isActive) {
    if (!isActive) return idx;
    const byPosition = {};
    Object.keys(idx.byPosition).forEach((p) => { const users = idx.byPosition[p].filter((u) => isActive(u)); if (users.length) byPosition[p] = users; });
    return Object.assign({}, idx, { byPosition, members: idx.members.filter((u) => isActive(u)) });
  }

  /** @param {Object} stage @returns {string[]} the positions of the stage's visible fields (the "responsible for the stage" shown in its header), once each */
  function stagePositions(stage) {
    return unique([].concat(...itemsOf(stage || {}).map((i) => performersSpec(i).positions)));
  }

  /** @param {Object} doc template or version @returns {string[]} every position named by a visible field of a visible stage, once each, in order of appearance (the rows of the team table) */
  function positionsOfDoc(doc) {
    return unique([].concat(...stagesOf(doc).map(stagePositions)));
  }

  /** @param {Object} doc @param {TeamIndex} [idx] @returns {string[]} the positions of the document that nobody visible is assigned to */
  function unstaffedPositions(doc, idx) {
    const index = idx || teamIndex(doc);
    return positionsOfDoc(doc).filter((p) => !usersAt(index, p).length);
  }

  /** @param {Object} item @param {TeamIndex} idx @returns {string[]} the user ids who may perform the field: every member for "all", else the holders of its positions; nobody when damaged or display-only */
  function performersOf(item, idx) {
    const spec = performersSpec(item);
    if (spec.mode === 'all') return idx.members.slice();
    if (spec.mode !== 'positions') return [];
    return unique([].concat(...spec.positions.map((p) => usersAt(idx, p))));
  }

  /**
   * The positions a field is waiting to have staffed. A field performed by any one of its positions waits only while none of them is staffed (then all of them); a field counted per position
   * (go/no-go, "all" approval) waits for each position that is unstaffed. "all" with an empty team waits for "*".
   * @param {Object} item @param {TeamIndex} idx @returns {string[]}
   */
  function waitingFor(item, idx) {
    const spec = performersSpec(item);
    if (spec.mode === 'all') return idx.members.length ? [] : ['*'];
    if (spec.mode !== 'positions') return [];
    const empty = spec.positions.filter((p) => !(usersAt(idx, p)).length);
    if (isSlotted(item)) return empty;
    return empty.length === spec.positions.length ? spec.positions.slice() : [];
  }

  /** @param {Object} doc @param {string} positionId @param {TeamIndex} [idx] @returns {number} how many visible fields wait for that position to be staffed ("N שדות יהיו נעולים") */
  function lockedCount(doc, positionId, idx) {
    const index = idx || teamIndex(doc);
    let n = 0;
    stagesOf(doc).forEach((s) => itemsOf(s).forEach((i) => { if (waitingFor(i, index).indexOf(positionId) !== -1) n++; }));
    return n;
  }

  /** @param {Object} doc @param {string} positionId @returns {number} how many visible fields of visible stages list the position as a performer (staffed or not) */
  function fieldCount(doc, positionId) {
    let n = 0;
    stagesOf(doc).forEach((s) => itemsOf(s).forEach((i) => { if (performersSpec(i).positions.indexOf(positionId) !== -1) n++; }));
    return n;
  }

  /** @param {Object} doc @returns {{stageId:string, itemId:string, label:string}[]} visible value fields of visible stages whose performers are missing or invalid (a template with any cannot be saved) */
  function itemsWithoutPerformers(doc) {
    const out = [];
    stagesOf(doc).forEach((s) => itemsOf(s).forEach((i) => {
      if (performersSpec(i).damaged) out.push({ stageId: s.id, itemId: i.id, label: i.def.label || '' });
    }));
    return out;
  }

  /** @param {string} userId @param {Spec} spec @param {TeamIndex} idx @returns {boolean} the user is on the team in a position the spec names (or on the team at all for "all"); nobody for none/damaged */
  function specAllows(userId, spec, idx) {
    if (!spec || spec.damaged) return false;
    if (spec.mode === 'all') return idx.members.indexOf(userId) !== -1;
    return spec.mode === 'positions' && spec.positions.some((p) => (usersAt(idx, p)).indexOf(userId) !== -1);
  }

  /** @param {string} userId @param {Object} item @param {TeamIndex} idx @returns {boolean} may fill the field: no bypass for managers, owners or scope.all (design 4.3); a value.assignee left in an old file changes nothing */
  const canPerform = (userId, item, idx) => specAllows(userId, performersSpec(item), idx);

  /** @param {Object} item @returns {string[]} the vote/approval slots of a field counted per position (go/no-go, "all" approval): its positions; none for any other field or a damaged one */
  function slotKeys(item) {
    if (!isSlotted(item)) return [];
    const spec = performersSpec(item);
    return spec.mode === 'positions' ? spec.positions.slice() : [];
  }

  /** @param {string} userId @param {Spec} spec @param {string} key @param {TeamIndex} idx @returns {boolean} the key is a position of the spec and the user is assigned to it */
  const slotAllows = (userId, spec, key, idx) => !!spec && !spec.damaged && spec.mode === 'positions' && spec.positions.indexOf(key) !== -1 && usersAt(idx, key).indexOf(userId) !== -1;

  /** @param {string} userId @param {Object} item @param {string} key a position id @param {TeamIndex} idx @returns {boolean} may act for that slot of a go/no-go or "all" approval field */
  const canActForSlot = (userId, item, key, idx) => slotKeys(item).indexOf(key) !== -1 && slotAllows(userId, performersSpec(item), key, idx);

  const entryData = (item, key) => {
    const e = item && item.value && isPlain(item.value.entries) ? item.value.entries[key] : undefined;
    return isPlain(e) && isPlain(e.data) ? e.data : {};
  };
  const decisionOfSlot = (item, key) => entryData(item, key).decision;
  const dataDecision = (item) => (item && item.value && isPlain(item.value.data) ? item.value.data.decision : undefined);

  /** @param {Object} item an approval field @returns {boolean} kind "any": the stored decision is "approved"; kind "all": every position of the field has an approved entry (entries of positions no longer on the field are ignored; a new position is missing) */
  function isApproved(item) {
    if (approvalModeOf(item) === 'any') return dataDecision(item) === 'approved';
    const keys = slotKeys(item);
    return keys.length > 0 && keys.every((k) => decisionOfSlot(item, k) === 'approved');
  }

  /** @param {Object} item an approval field @returns {boolean} kind "any": the stored decision is "rejected"; kind "all": any position of the field rejected */
  function isRejected(item) {
    if (approvalModeOf(item) === 'any') return dataDecision(item) === 'rejected';
    return slotKeys(item).some((k) => decisionOfSlot(item, k) === 'rejected');
  }

  const api = {
    MAX_POSITIONS, DISPLAY_ONLY, isPositionId, usersAt, performersSpec, validatePerformers, teamKey, parseTeamKey, teamIndex, activeIndex, positionsOfDoc, stagePositions, unstaffedPositions, performersOf, waitingFor, lockedCount, fieldCount,
    itemsWithoutPerformers, specAllows, slotAllows, canPerform, approvalModeOf, isSlotted, slotKeys, canActForSlot, isApproved, isRejected
  };
  const VT = (root.VT = root.VT || {});
  VT.team = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
