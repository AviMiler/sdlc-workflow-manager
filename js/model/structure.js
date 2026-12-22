// Structure editing operations shared by the template builder and version editing: add/hide/move/duplicate/edit stages and fields (a field carries its performers; a stage has no list), move a field to another stage, dependency candidates, field validation.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const P = isNode ? require('../core/paths.js') : root.VT.paths;
  const E = isNode ? require('../core/elements.js') : root.VT.elements;
  const IDS = isNode ? require('../core/ids.js') : root.VT.ids;
  const T = isNode ? require('./templates.js') : root.VT.templates;
  const F = isNode ? require('./fieldTypes.js') : root.VT.fieldTypes;
  const C = isNode ? require('./compute.js') : root.VT.compute;
  const FC = isNode ? require('./fieldConfig.js') : root.VT.fieldConfig;
  const TEAM = isNode ? require('../core/team.js') : root.VT.team;

  /**
   * @typedef {{id:string,name:string}} Actor
   * @typedef {'stage'|'item'} Kind
   * @typedef {{id:string,label:string}} Candidate
   */

  const DELETE_VERSION_FORBIDDEN = 'לא מוחקים מגירסה: אפשר רק להסתיר';

  const byOrder = (list, orderOf) => list.map((x, i) => ({ x, i })).sort((a, b) => orderOf(a.x) - orderOf(b.x) || a.i - b.i).map((p) => p.x);

  /** @param {Object} doc template or version @returns {Object[]} all stages (hidden included) sorted by def.order */
  function stagesOf(doc) {
    return byOrder(doc.stages || [], (s) => s.def.order);
  }

  /** @param {Object} stage @returns {Object[]} all fields of the stage (hidden included) sorted by def.order */
  function itemsOf(stage) {
    return byOrder(stage.items || [], (i) => i.def.order);
  }

  /** @param {Object} doc @returns {boolean} true for a version document (has meta, so new fields need a value element) */
  function isVersion(doc) {
    return !!doc.meta;
  }

  /**
   * Adds a stage after the last one (pending whole add; saved with the session).
   * @param {Object} session @param {{title:string, description?:string}} props @param {Actor} actor @param {string} now ISO
   * @returns {string} the new stage id
   */
  function addStage(session, props, actor, now) {
    const order = T.nextOrder(stagesOf(session.working).map((s) => s.def));
    const stage = T.newStage(Object.assign({}, props, { order }), actor, now);
    session.addStage(stage);
    return stage.id;
  }

  /**
   * Adds a field at the end of a stage (pending whole add). Config starts from the type's defaults; versions also get the empty value element. props.access = {performers} (display-only fields take none).
   * @param {Object} session @param {string} stageId @param {string} type field type id @param {Object} props label, help, requirement, config...
   * @param {Actor} actor @param {string} now ISO @returns {string} the new item id
   * @throws {Error} unknown type or stage
   */
  function addField(session, stageId, type, props, actor, now) {
    const stage = P.findStage(session.working, stageId);
    if (!stage) throw new Error('Unknown stage: ' + stageId);
    const order = T.nextOrder(itemsOf(stage).map((i) => i.def));
    const item = T.newItem(type, Object.assign({}, props, { order }), actor, now, { withValue: isVersion(session.working) });
    session.addItem(stage.id, item);
    return item.id;
  }

  /**
   * Edits part of a stage or field definition (one element, one conflict unit).
   * @param {Object} session @param {Kind} kind @param {string} id @param {Object} partial def properties to change @param {string} [note]
   */
  function patchDef(session, kind, id, partial, note) {
    session.patch(kind + ':' + id + '.def', partial, note);
  }

  /** @param {Object} session @param {Kind} kind @param {string} id @param {boolean} hidden hide/restore: nothing is ever deleted, values stay */
  function setHidden(session, kind, id, hidden) {
    patchDef(session, kind, id, { hidden: !!hidden });
  }

  /** Removes every dependency on the given stage / field ids from the stages and fields of the document that are not themselves going away (a normal def edit: rev + history). */
  function dropDependencies(session, stageIds, itemIds) {
    const gone = (d) => stageIds.indexOf(d.stageId) !== -1 || itemIds.indexOf(d.itemId) !== -1;
    stagesOf(session.working).forEach((s) => {
      if (stageIds.indexOf(s.id) === -1 && (s.def.dependsOn || []).some(gone)) patchDef(session, 'stage', s.id, { dependsOn: s.def.dependsOn.filter((d) => !gone(d)) });
      if (stageIds.indexOf(s.id) !== -1) return;
      itemsOf(s).forEach((i) => {
        if (itemIds.indexOf(i.id) === -1 && (i.def.dependsOn || []).some(gone)) patchDef(session, 'item', i.id, { dependsOn: i.def.dependsOn.filter((d) => !gone(d)) });
      });
    });
  }

  /**
   * Permanently deletes a field from a TEMPLATE (versions only hide). Dependencies on it are removed from the other fields and stages.
   * @param {Object} session over a template @param {string} itemId @throws {Error} unknown field; a version document
   */
  function deleteField(session, itemId) {
    if (isVersion(session.working)) throw new Error(DELETE_VERSION_FORBIDDEN);
    if (!P.findItem(session.working, itemId)) throw new Error('Unknown field: ' + itemId);
    dropDependencies(session, [], [itemId]);
    session.remove('item:' + itemId);
  }

  /**
   * Permanently deletes a stage and all its fields from a TEMPLATE. Dependencies on the stage and on its fields are removed from the others, and its soon rules from the template's risk rule.
   * @param {Object} session over a template @param {string} stageId @throws {Error} unknown stage; a version document
   */
  function deleteStage(session, stageId) {
    if (isVersion(session.working)) throw new Error(DELETE_VERSION_FORBIDDEN);
    const stage = P.findStage(session.working, stageId);
    if (!stage) throw new Error('Unknown stage: ' + stageId);
    const itemIds = (stage.items || []).map((i) => i.id);
    dropDependencies(session, [stageId], itemIds);
    const risk = session.working.riskRule && E.contentOf(session.working.riskRule);
    // the template's risk rule must not name the deleted stage (blocked is kept)
    if (risk && Array.isArray(risk.soonRules) && risk.soonRules.some((r) => r && r.stage === stageId)) session.patch('riskRule', { soonRules: risk.soonRules.filter((r) => !(r && r.stage === stageId)) });
    itemIds.forEach((id) => session.remove('item:' + id));
    session.remove('stage:' + stageId);
  }

  /**
   * Moves a stage, or a field within its stage, one step up (-1) or down (+1) and renumbers the order values.
   * @param {Object} session @param {Kind} kind @param {string} id @param {-1|1} direction
   * @returns {boolean} false when already at the edge
   */
  function move(session, kind, id, direction) {
    let siblings;
    if (kind === 'stage') {
      siblings = stagesOf(session.working);
    } else {
      const f = P.findItem(session.working, id);
      siblings = f ? itemsOf(f.stage) : [];
    }
    const patches = T.reorderPatches(siblings.map((x) => ({ id: x.id, order: x.def.order })), id, direction);
    patches.forEach((p) => patchDef(session, kind, p.id, { order: p.order }));
    return patches.length > 0;
  }

  /**
   * Gives `seq` the orders 10, 20, 30... and patches only the definitions that change; `extra` adds def keys for one id.
   * @param {Object} session @param {Kind} kind @param {Object[]} seq stages or items in their new sequence
   * @param {{id:string, partial:Object}} [extra] @returns {boolean} true if anything was patched
   */
  function renumber(session, kind, seq, extra) {
    let changed = false;
    seq.forEach((x, k) => {
      const partial = {};
      if (x.def.order !== (k + 1) * 10) partial.order = (k + 1) * 10;
      if (extra && extra.id === x.id) Object.assign(partial, extra.partial);
      if (Object.keys(partial).length) { patchDef(session, kind, x.id, partial); changed = true; }
    });
    return changed;
  }

  /** @param {Object[]} list @param {Object} node @param {number} index @returns {Object[]} list without node, with node inserted at index (clamped) */
  function insertAt(list, node, index) {
    const rest = list.filter((x) => x.id !== node.id);
    const at = Math.max(0, Math.min(index, rest.length));
    return rest.slice(0, at).concat([node], rest.slice(at));
  }

  /**
   * Whether a field may go to a stage: any existing field to any existing stage.
   * @param {Object} doc @param {string} itemId @param {string} stageId target stage @returns {boolean} false for an unknown field or stage
   */
  function canMoveField(doc, itemId, stageId) {
    const f = P.findItem(doc, itemId);
    const target = P.findStage(doc, stageId);
    return !!f && !!target;
  }

  /**
   * Moves a field to position `index` of a stage (DATA_MODEL §6). Into another stage this is a def edit that sets def.stageId
   * (the value travels with the item); within its stage it is a reorder. Fields of the target stage are renumbered.
   * @param {Object} session @param {string} itemId @param {string} stageId target stage @param {number} index position among the
   * target stage's other fields (all of them, hidden included), clamped to the end
   * @returns {boolean} false when nothing changed
   * @throws {Error} unknown field or stage
   */
  function moveFieldToStage(session, itemId, stageId, index) {
    const f = P.findItem(session.working, itemId);
    if (!f) throw new Error('Unknown field: ' + itemId);
    const target = P.findStage(session.working, stageId);
    if (!target) throw new Error('Unknown stage: ' + stageId);
    const cross = f.stage.id !== stageId;
    return renumber(session, 'item', insertAt(itemsOf(target), f.item, index), cross ? { id: itemId, partial: { stageId } } : null);
  }

  /**
   * Moves a stage to position `index` among the stages (hidden included) and renumbers.
   * @param {Object} session @param {string} stageId @param {number} index @returns {boolean} false when nothing changed
   * @throws {Error} unknown stage
   */
  function moveStageTo(session, stageId, index) {
    const stage = P.findStage(session.working, stageId);
    if (!stage) throw new Error('Unknown stage: ' + stageId);
    return renumber(session, 'stage', insertAt(stagesOf(session.working), stage, index));
  }

  /** @param {Object} def item def element @returns {Object} its content as props for a visible copy (no stageId: a copy lives where it is added) */
  function copyProps(def) {
    const props = E.contentOf(def);
    delete props.stageId;
    props.hidden = false;
    // the old approval / go-no-go keys are never carried over: who approves is the team (the field's performers)
    if ((props.type === 'approval' || props.type === 'gonogo') && props.config) { props.config = E.deepClone(props.config); delete props.config.role; delete props.config.roles; }
    return props;
  }

  /** @param {Object} item @returns {boolean} the field has readable performers of its own to copy: not display-only and not damaged */
  const copiesAccess = (item) => !!item.access && !TEAM.performersSpec(item).damaged && !F.isDisplayOnly(item.def.type);

  /**
   * Duplicates a field right after itself: a new element (new id, rev 1, no origin), label + " (עותק)", visible; config and
   * dependencies copied, value never copied (a version gets an empty value element).
   * @param {Object} session @param {string} itemId @param {Actor} actor @param {string} now ISO @returns {string} the new item id
   * @throws {Error} unknown field
   */
  function duplicateField(session, itemId, actor, now) {
    const f = P.findItem(session.working, itemId);
    if (!f) throw new Error('Unknown field: ' + itemId);
    const props = copyProps(f.item.def);
    if (props.label) props.label += ' (עותק)';
    if (copiesAccess(f.item)) props.access = E.contentOf(f.item.access); // the copy is performed by the same positions as the original (a damaged original gives nothing to copy)
    const item = T.newItem(props.type, props, actor, now, { withValue: isVersion(session.working) });
    const seq = itemsOf(f.stage);
    session.addItem(f.stage.id, item);
    const copy = P.findItem(session.working, item.id).item;
    seq.splice(seq.indexOf(f.item) + 1, 0, copy);
    renumber(session, 'item', seq);
    return item.id;
  }

  /**
   * Duplicates a stage right after itself with its visible fields: new ids, rev-1 elements, no origin, no values; title + " (עותק)".
   * Field dependencies inside the stage point to the copies; dependencies outside it (and the stage's own) are kept.
   * @param {Object} session @param {string} stageId @param {Actor} actor @param {string} now ISO @returns {string} the new stage id
   * @throws {Error} unknown stage
   */
  function duplicateStage(session, stageId, actor, now) {
    const src = P.findStage(session.working, stageId);
    if (!src) throw new Error('Unknown stage: ' + stageId);
    const stage = T.newStage(Object.assign(E.contentOf(src.def), { title: src.def.title + ' (עותק)', hidden: false }), actor, now);
    const visible = itemsOf(src).filter((i) => !i.def.hidden);
    const map = {};
    visible.forEach((i) => { map[i.id] = IDS.newId('itm'); });
    visible.forEach((i) => {
      const props = copyProps(i.def);
      props.dependsOn = (props.dependsOn || []).map((d) => Object.assign({}, d, { itemId: map[d.itemId] || d.itemId }));
      if (copiesAccess(i)) props.access = E.contentOf(i.access);
      stage.items.push(T.newItem(props.type, props, actor, now, { id: map[i.id], withValue: isVersion(session.working) }));
    });
    const seq = stagesOf(session.working);
    session.addStage(stage);
    seq.splice(seq.indexOf(src) + 1, 0, P.findStage(session.working, stage.id));
    renumber(session, 'stage', seq);
    return stage.id;
  }

  /**
   * What each stage and field (by id) waits for, in one graph so that a cycle through both kinds is seen: a stage waits for the stages it depends on and for its counted
   * fields (it is done only when they are); a field waits for the fields it depends on and, inherited from its stage (rules.itemEditState), for the stages that stage depends on.
   * @param {Object} doc @returns {Object<string,string[]>}
   */
  function waitGraph(doc) {
    const graph = {};
    stagesOf(doc).forEach((s) => {
      const stageDeps = (s.def.dependsOn || []).map((d) => d.stageId);
      const counted = s.def.hidden ? [] : itemsOf(s).filter(C.isCounted).map((i) => i.id);
      graph[s.id] = stageDeps.concat(counted);
      itemsOf(s).forEach((i) => { graph[i.id] = (i.def.dependsOn || []).map((d) => d.itemId).concat(stageDeps); });
    });
    return graph;
  }

  /** True if following the wait graph from `from` reaches one of `targets` (used to refuse dependency cycles). */
  function reaches(graph, from, targets, seen) {
    if (targets.indexOf(from) !== -1) return true;
    const visited = seen || {};
    if (visited[from]) return false;
    visited[from] = true;
    return (graph[from] || []).some((d) => reaches(graph, d, targets, visited));
  }

  /** @param {Object} stage @returns {Object[]} the fields of the stage another field may depend on (visible, completable) */
  const completableItems = (stage) => itemsOf(stage).filter((i) => !i.def.hidden && !F.isDisplayOnly(i.def.type));

  /**
   * Stages that may be added as a dependency of `stageId`: visible, not itself, and not (transitively, through stages and fields) waiting for it or for one of its fields.
   * @param {Object} doc @param {string} stageId @returns {Candidate[]} in stage order
   */
  function stageCandidates(doc, stageId) {
    const graph = waitGraph(doc);
    const own = P.findStage(doc, stageId);
    const targets = [stageId].concat(own ? completableItems(own).map((i) => i.id) : []); // its fields inherit the dependency
    return stagesOf(doc).filter((s) => !s.def.hidden && s.id !== stageId && !reaches(graph, s.id, targets)).map((s) => ({ id: s.id, label: s.def.title }));
  }

  /**
   * Fields that may be added as a dependency of `itemId`: visible fields of visible stages that can be completed (not display-only),
   * not itself, and not (transitively, through fields and stages) waiting for it.
   * @param {Object} doc @param {string} itemId @param {string} [newInStageId] for a field not added yet: the stage it is going into
   * @returns {Candidate[]} labelled "stage › field", in document order
   */
  function itemCandidates(doc, itemId, newInStageId) {
    const graph = waitGraph(doc);
    const targets = newInStageId && !P.findItem(doc, itemId) ? [itemId, newInStageId] : [itemId]; // a new field will be waited for by its stage
    const out = [];
    stagesOf(doc).filter((s) => !s.def.hidden).forEach((s) => {
      completableItems(s).forEach((i) => {
        if (i.id !== itemId && !reaches(graph, i.id, targets)) out.push({ id: i.id, label: s.def.title + ' › ' + i.def.label });
      });
    });
    return out;
  }

  /**
   * Returns a new dependsOn list with one dependency added, its mode changed, or (mode === null) removed.
   * @param {{mode:string}[]} deps @param {'stageId'|'itemId'} key @param {string} id @param {'block'|'warn'|null} mode
   * @returns {Object[]}
   */
  function setDependency(deps, key, id, mode) {
    const rest = (deps || []).filter((d) => d[key] !== id).map((d) => Object.assign({}, d));
    if (mode === null) return rest;
    const existing = (deps || []).findIndex((d) => d[key] === id);
    const entry = { [key]: id, mode };
    if (existing === -1) return rest.concat([entry]);
    rest.splice(existing, 0, entry);
    return rest;
  }

  /** @param {{type:string, label?:string, config?:Object}} def @returns {string[]} Hebrew problems that should block saving the field */
  function validateItemDef(def) {
    const errors = [];
    if (!F.isDisplayOnly(def.type) && !String(def.label || '').trim()) errors.push('יש להזין שם לשדה');
    return errors.concat(FC.validate(def.type, FC.clean(def.type, def.config || {})));
  }

  const api = { stagesOf, itemsOf, isVersion, addStage, addField, patchDef, setHidden, deleteField, deleteStage, move, canMoveField, moveFieldToStage, moveStageTo, duplicateField, duplicateStage, stageCandidates, itemCandidates, setDependency, validateItemDef };
  const VT = (root.VT = root.VT || {});
  VT.structure = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
