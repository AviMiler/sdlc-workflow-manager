// Structure editing operations shared by the template builder and version editing: add/hide/move/duplicate/edit stages and fields, move a field to another stage, dependency candidates, field validation, and the fixed "פרטי גירסה" details group (created by its first field, always first, never hidden/moved/duplicated).
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const P = isNode ? require('../core/paths.js') : root.VT.paths;
  const E = isNode ? require('../core/elements.js') : root.VT.elements;
  const IDS = isNode ? require('../core/ids.js') : root.VT.ids;
  const T = isNode ? require('./templates.js') : root.VT.templates;
  const F = isNode ? require('./fieldTypes.js') : root.VT.fieldTypes;
  const FC = isNode ? require('./fieldConfig.js') : root.VT.fieldConfig;
  const AL = isNode ? require('../core/accessLists.js') : root.VT.accessLists;

  /**
   * @typedef {{id:string,name:string}} Actor
   * @typedef {'stage'|'item'} Kind
   * @typedef {{id:string,label:string}} Candidate
   */

  /** Title of the fixed version-details group (a stage with def.kind 'details' and id ids.DETAILS_STAGE_ID). */
  const DETAILS_TITLE = 'פרטי גירסה';
  const DETAILS_FORBIDDEN = 'לא ניתן לבצע פעולה זו על קבוצת "' + DETAILS_TITLE + '"';
  const DETAILS_MOVE_FORBIDDEN = 'לא ניתן להעביר שדה אל קבוצת "' + DETAILS_TITLE + '" או ממנה';

  const DELETE_VERSION_FORBIDDEN = 'לא מוחקים מגירסה: אפשר רק להסתיר';

  const byOrder = (list, orderOf) => list.map((x, i) => ({ x, i })).sort((a, b) => orderOf(a.x) - orderOf(b.x) || a.i - b.i).map((p) => p.x);

  /** @param {Object} doc template or version @returns {Object[]} all stages (hidden included) sorted by def.order; the details group, when there is one, is always first */
  function stagesOf(doc) {
    const sorted = byOrder(doc.stages || [], (s) => s.def.order);
    return sorted.filter(IDS.isDetailsStage).concat(sorted.filter((s) => !IDS.isDetailsStage(s)));
  }

  /** @param {Object} doc @returns {Object[]} the ordinary stages (hidden included) by def.order, without the details group */
  function regularStagesOf(doc) {
    return stagesOf(doc).filter((s) => !IDS.isDetailsStage(s));
  }

  /** @param {Object} doc @returns {Object|null} the details group stage (found by def.kind), or null while no field was ever added to it */
  function detailsStageOf(doc) {
    return (doc.stages || []).find(IDS.isDetailsStage) || null;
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
   * @param {Object} session @param {{title:string, description?:string, access?:Object}} props @param {Actor} actor @param {string} now ISO
   * @returns {string} the new stage id
   */
  function addStage(session, props, actor, now) {
    const order = T.nextOrder(regularStagesOf(session.working).map((s) => s.def));
    const stage = T.newStage(Object.assign({}, props, { order }), actor, now);
    session.addStage(stage);
    return stage.id;
  }

  /**
   * The single suggestion rule (design 4.1): in a VERSION a new field starts with a copy of its stage list, every row marked suggested; templates have no rule. An access given by the caller wins.
   * @returns {{access?:Object}} what to add to the field props
   */
  function suggestedAccess(doc, stage, given) {
    if (given || !isVersion(doc)) return {};
    const s = AL.suggestResponsible(AL.accessOf(stage));
    return s.responsible.length ? { access: s } : {};
  }

  /**
   * The details group of a document, created (a pending whole add with the fixed id, first in order, no list, no dependencies) when it does not exist yet.
   * Two clients creating it at once agree on the id, so the second add merges as already present.
   * @param {Object} session @param {Actor} actor @param {string} now ISO @returns {Object} the stage as in session.working
   */
  function ensureDetailsStage(session, actor, now) {
    const found = detailsStageOf(session.working);
    if (found) return found;
    session.addStage(T.newStage({ title: DETAILS_TITLE, order: 0, kind: 'details' }, actor, now, { id: IDS.DETAILS_STAGE_ID }));
    return P.findStage(session.working, IDS.DETAILS_STAGE_ID);
  }

  /**
   * Adds a field at the end of a stage (pending whole add). Config starts from the type's defaults; versions also get the empty value element.
   * Naming the fixed details stage id creates that group on first use (ensureDetailsStage).
   * @param {Object} session @param {string} stageId @param {string} type field type id @param {Object} props label, help, requirement, config...
   * @param {Actor} actor @param {string} now ISO @returns {string} the new item id
   * @throws {Error} unknown type or stage
   */
  function addField(session, stageId, type, props, actor, now) {
    const stage = P.findStage(session.working, stageId) || (stageId === IDS.DETAILS_STAGE_ID ? ensureDetailsStage(session, actor, now) : null);
    if (!stage) throw new Error('Unknown stage: ' + stageId);
    const order = T.nextOrder(itemsOf(stage).map((i) => i.def));
    const item = T.newItem(type, Object.assign({}, props, { order }, suggestedAccess(session.working, stage, props.access)), actor, now, { withValue: isVersion(session.working) });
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
    if (kind === 'stage' && IDS.isDetailsStage(P.findStage(session.working, id))) throw new Error(DETAILS_FORBIDDEN);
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
   * Permanently deletes a stage and all its fields from a TEMPLATE. Dependencies on the stage and on its fields are removed from the others.
   * @param {Object} session over a template @param {string} stageId @throws {Error} unknown stage; the details group; a version document
   */
  function deleteStage(session, stageId) {
    if (isVersion(session.working)) throw new Error(DELETE_VERSION_FORBIDDEN);
    const stage = P.findStage(session.working, stageId);
    if (!stage) throw new Error('Unknown stage: ' + stageId);
    if (IDS.isDetailsStage(stage)) throw new Error(DETAILS_FORBIDDEN);
    const itemIds = (stage.items || []).map((i) => i.id);
    dropDependencies(session, [stageId], itemIds);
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
      if (IDS.isDetailsStage(P.findStage(session.working, id))) throw new Error(DETAILS_FORBIDDEN);
      siblings = regularStagesOf(session.working);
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
   * Whether a field may go to a stage: within its own stage always; between the details group and any other stage never (the group has its own fields).
   * @param {Object} doc @param {string} itemId @param {string} stageId target stage @returns {boolean} false for an unknown field or stage too
   */
  function canMoveField(doc, itemId, stageId) {
    const f = P.findItem(doc, itemId);
    const target = P.findStage(doc, stageId);
    if (!f || !target) return false;
    return f.stage.id === stageId || (!IDS.isDetailsStage(f.stage) && !IDS.isDetailsStage(target));
  }

  /**
   * Moves a field to position `index` of a stage (DATA_MODEL §6). Into another stage this is a def edit that sets def.stageId
   * (the value travels with the item); within its stage it is a reorder. Fields of the target stage are renumbered.
   * @param {Object} session @param {string} itemId @param {string} stageId target stage @param {number} index position among the
   * target stage's other fields (all of them, hidden included), clamped to the end
   * @returns {boolean} false when nothing changed
   * @throws {Error} unknown field or stage; a move between the details group and another stage (canMoveField)
   */
  function moveFieldToStage(session, itemId, stageId, index) {
    const f = P.findItem(session.working, itemId);
    if (!f) throw new Error('Unknown field: ' + itemId);
    const target = P.findStage(session.working, stageId);
    if (!target) throw new Error('Unknown stage: ' + stageId);
    if (!canMoveField(session.working, itemId, stageId)) throw new Error(DETAILS_MOVE_FORBIDDEN);
    const cross = f.stage.id !== stageId;
    return renumber(session, 'item', insertAt(itemsOf(target), f.item, index), cross ? { id: itemId, partial: { stageId } } : null);
  }

  /**
   * Moves a stage to position `index` among the ordinary stages (hidden included, the details group not counted) and renumbers.
   * @param {Object} session @param {string} stageId @param {number} index @returns {boolean} false when nothing changed
   * @throws {Error} unknown stage; the details group (always first)
   */
  function moveStageTo(session, stageId, index) {
    const stage = P.findStage(session.working, stageId);
    if (!stage) throw new Error('Unknown stage: ' + stageId);
    if (IDS.isDetailsStage(stage)) throw new Error(DETAILS_FORBIDDEN);
    return renumber(session, 'stage', insertAt(regularStagesOf(session.working), stage, index));
  }

  /** @param {Object} def item def element @returns {Object} its content as props for a visible copy (no stageId: a copy lives where it is added) */
  function copyProps(def) {
    const props = E.contentOf(def);
    delete props.stageId;
    props.hidden = false;
    // the old approval / go-no-go keys are mapped by the schema upgrade only; a copy must not carry them (who approves is the access lists)
    if ((props.type === 'approval' || props.type === 'gonogo') && props.config) { props.config = E.deepClone(props.config); delete props.config.role; delete props.config.roles; }
    return props;
  }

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
    // a copy in a template keeps the lists of the original; in a version it gets the suggestion of its stage like any new field
    if (!isVersion(session.working) && f.item.access) props.access = E.contentOf(f.item.access);
    const item = T.newItem(props.type, Object.assign(props, suggestedAccess(session.working, f.stage, props.access)), actor, now, { withValue: isVersion(session.working) });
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
   * @throws {Error} unknown stage; the details group (there is only one)
   */
  function duplicateStage(session, stageId, actor, now) {
    const src = P.findStage(session.working, stageId);
    if (!src) throw new Error('Unknown stage: ' + stageId);
    if (IDS.isDetailsStage(src)) throw new Error(DETAILS_FORBIDDEN);
    // a copied stage in a template keeps its list; in a version it starts empty (no rule applies to a stage)
    const stageProps = Object.assign(E.contentOf(src.def), { title: src.def.title + ' (עותק)', hidden: false });
    if (!isVersion(session.working) && src.access) stageProps.access = E.contentOf(src.access);
    const stage = T.newStage(stageProps, actor, now);
    const visible = itemsOf(src).filter((i) => !i.def.hidden);
    const map = {};
    visible.forEach((i) => { map[i.id] = IDS.newId('itm'); });
    visible.forEach((i) => {
      const props = copyProps(i.def);
      props.dependsOn = (props.dependsOn || []).map((d) => Object.assign({}, d, { itemId: map[d.itemId] || d.itemId }));
      if (!isVersion(session.working) && i.access) props.access = E.contentOf(i.access);
      stage.items.push(T.newItem(props.type, props, actor, now, { id: map[i.id], withValue: isVersion(session.working) }));
    });
    const seq = regularStagesOf(session.working);
    session.addStage(stage);
    seq.splice(seq.indexOf(src) + 1, 0, P.findStage(session.working, stage.id));
    renumber(session, 'stage', seq);
    return stage.id;
  }

  /** True if following dependencies from `from` reaches `target` (used to refuse dependency cycles). */
  function reaches(from, target, depsOf, seen) {
    if (from === target) return true;
    const visited = seen || {};
    if (visited[from]) return false;
    visited[from] = true;
    return depsOf(from).some((d) => reaches(d, target, depsOf, visited));
  }

  /**
   * Stages that may be added as a dependency of `stageId`: visible, not itself, not the details group, and not (transitively) depending on it.
   * @param {Object} doc @param {string} stageId @returns {Candidate[]} in stage order
   */
  function stageCandidates(doc, stageId) {
    const depsOf = (id) => { const s = P.findStage(doc, id); return s ? (s.def.dependsOn || []).map((d) => d.stageId) : []; };
    return regularStagesOf(doc).filter((s) => !s.def.hidden && s.id !== stageId && !reaches(s.id, stageId, depsOf)).map((s) => ({ id: s.id, label: s.def.title }));
  }

  /**
   * Fields that may be added as a dependency of `itemId`: visible fields of visible stages that can be completed (not display-only),
   * not itself, and not (transitively) depending on it.
   * @param {Object} doc @param {string} itemId @returns {Candidate[]} labelled "stage › field", in document order
   */
  function itemCandidates(doc, itemId) {
    const depsOf = (id) => { const f = P.findItem(doc, id); return f ? (f.item.def.dependsOn || []).map((d) => d.itemId) : []; };
    const out = [];
    stagesOf(doc).filter((s) => !s.def.hidden).forEach((s) => {
      itemsOf(s).forEach((i) => {
        if (i.id === itemId || i.def.hidden || F.isDisplayOnly(i.def.type) || reaches(i.id, itemId, depsOf)) return;
        out.push({ id: i.id, label: s.def.title + ' › ' + i.def.label });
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

  const api = { DETAILS_TITLE, stagesOf, regularStagesOf, detailsStageOf, itemsOf, isVersion, addStage, ensureDetailsStage, addField, patchDef, setHidden, deleteField, deleteStage, move, canMoveField, moveFieldToStage, moveStageTo, duplicateField, duplicateStage, stageCandidates, itemCandidates, setDependency, validateItemDef };
  const VT = (root.VT = root.VT || {});
  VT.structure = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
