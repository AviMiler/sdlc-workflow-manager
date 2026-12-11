// Template/structure builders shared by templates and versions: new template/stage/field (a stage may be the details group; a field carries its performers), clone (the group keeps its fixed id), listing, active-version counts per template, reorder patches.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const E = isNode ? require('../core/elements.js') : root.VT.elements;
  const IDS = isNode ? require('../core/ids.js') : root.VT.ids;
  const F = isNode ? require('./fieldTypes.js') : root.VT.fieldTypes;
  const R = isNode ? require('./rules.js') : root.VT.rules;
  const C = isNode ? require('./compute.js') : root.VT.compute;

  /**
   * @typedef {{id:string, def:Object, items:Object[], origin?:Object}} Stage
   * @typedef {{id:string, def:Object, value?:Object, origin?:Object}} Item
   * @typedef {{id:string,name:string}} Actor
   */

  /**
   * @param {{name:string, description?:string}} props @param {Actor} actor @param {string} now
   * @param {{rng?:()=>number, id?:string}} [opts]
   * @returns {Object} a new empty template document (rev 1, default rules)
   */
  function newTemplate(props, actor, now, opts) {
    const o = opts || {};
    return {
      schemaVersion: 3,
      id: o.id || IDS.newId('tpl', o.rng),
      rev: 1,
      def: E.newElement({ name: props.name, description: props.description || '', hidden: false }, actor, now),
      rules: E.newElement(R.DEFAULT_RULES, actor, now),
      stages: []
    };
  }

  /**
   * @param {{title:string, order?:number, description?:string, kind?:string, dependsOn?:{stageId:string,mode:string}[], hidden?:boolean}} props
   *   kind = def.kind: only 'details' is used (the fixed "פרטי גירסה" group, see ids.DETAILS_STAGE_ID); omitted for an ordinary stage. A stage has no performers of its own: its positions come from its fields.
   * @param {Actor} actor @param {string} now @param {{rng?:()=>number, id?:string}} [opts]
   * @returns {Stage} a new stage with no items
   */
  function newStage(props, actor, now, opts) {
    const o = opts || {};
    const def = {
      title: props.title, order: props.order === undefined ? 10 : props.order,
      description: props.description || '', dependsOn: props.dependsOn || [], hidden: !!props.hidden
    };
    if (props.kind) def.kind = props.kind;
    return { id: o.id || IDS.newId('stg', o.rng), def: E.newElement(def, actor, now), items: [] };
  }

  /**
   * A new field. Config starts from the type's defaults (props.config overrides keys). With opts.withValue (versions) a
   * value element is created, except for display-only types.
   * @param {string} type field type id @param {Object} props label, help, requirement, allowNA, dueOffsetDays, dependsOn, order, config, hidden, access (content of the field's own `access` element: {performers: "all"|position ids}; ignored for display-only types)
   * @param {Actor} actor @param {string} now @param {{rng?:()=>number, id?:string, withValue?:boolean}} [opts]
   * @returns {Item}
   * @throws {Error} for an unknown type
   */
  function newItem(type, props, actor, now, opts) {
    if (!F.isKnown(type)) throw new Error('Unknown field type: ' + type);
    const o = opts || {};
    const display = F.isDisplayOnly(type);
    const def = {
      type, label: props.label || '', help: props.help || '', requirement: display ? 'optional' : props.requirement || 'warn',
      allowNA: !!props.allowNA, dueOffsetDays: props.dueOffsetDays === undefined ? null : props.dueOffsetDays,
      dependsOn: props.dependsOn || [], order: props.order === undefined ? 10 : props.order,
      config: Object.assign(F.defaultConfig(type), props.config || {}), hidden: !!props.hidden
    };
    const item = { id: o.id || IDS.newId('itm', o.rng), def: E.newElement(def, actor, now) };
    if (props.access && !display) item.access = E.newElement(props.access, actor, now);
    if (o.withValue && !display) item.value = E.newElement({ data: {}, na: null, dueDate: null, assignee: null }, actor, now);
    return item;
  }

  /** @param {{order:number}[]} list @returns {number} next free order value (max + 10, or 10) */
  function nextOrder(list) {
    return list.reduce((m, x) => Math.max(m, x.order), 0) + 10;
  }

  /**
   * Duplicates a template with all new ids (template, stages, fields), dependencies remapped, fresh rev-1 elements, name + " (עותק)". The details group keeps its fixed id.
   * @param {Object} src @param {Actor} actor @param {string} now @param {() => number} [rng]
   * @returns {Object}
   */
  function cloneTemplate(src, actor, now, rng) {
    const map = {};
    src.stages.forEach((s) => {
      map[s.id] = IDS.isDetailsStage(s) ? s.id : IDS.newId('stg', rng);
      s.items.forEach((i) => { map[i.id] = IDS.newId('itm', rng); });
    });
    const remap = (deps, key) => (deps || []).map((d) => Object.assign({}, d, { [key]: map[d[key]] || d[key] }));
    const copy = newTemplate({ name: E.contentOf(src.def).name + ' (עותק)', description: src.def.description }, actor, now, { rng });
    copy.rules = E.newElement(E.contentOf(src.rules), actor, now);
    const fresh = (el) => (el ? { access: E.newElement(E.contentOf(el), actor, now) } : {});
    copy.stages = src.stages.map((s) => ({
      id: map[s.id],
      def: E.newElement(Object.assign(E.contentOf(s.def), { dependsOn: remap(s.def.dependsOn, 'stageId') }), actor, now),
      items: s.items.map((i) => Object.assign({
        id: map[i.id],
        def: E.newElement(Object.assign(E.contentOf(i.def), { dependsOn: remap(i.def.dependsOn, 'itemId') }), actor, now)
      }, fresh(i.access)))
    }));
    return copy;
  }

  /**
   * @param {Object[]} docs template documents @param {{includeHidden?:boolean}} [opts]
   * @returns {{id:string,name:string,description:string,hidden:boolean,rev:number}[]} sorted by name
   */
  function listTemplates(docs, opts) {
    const includeHidden = !!(opts && opts.includeHidden);
    return docs
      .filter((d) => includeHidden || !d.def.hidden)
      .map((d) => ({ id: d.id, name: d.def.name, description: d.def.description || '', hidden: !!d.def.hidden, rev: d.rev }))
      .sort((a, b) => a.name.localeCompare(b.name, 'he'));
  }

  /**
   * Moves one stage/field one step and renumbers to 10,20,30...; returns only the elements whose order changed
   * (apply each with session.patch('<stage|item>:<id>.def', {order})).
   * @param {{id:string, order:number}[]} list current siblings @param {string} id @param {-1|1} direction
   * @returns {{id:string, order:number}[]} patches in new sequence order; [] if already at the edge
   */
  function reorderPatches(list, id, direction) {
    const seq = list.map((x, i) => ({ x, i })).sort((a, b) => a.x.order - b.x.order || a.i - b.i).map((p) => p.x);
    const from = seq.findIndex((x) => x.id === id);
    const to = from + direction;
    if (from === -1 || to < 0 || to >= seq.length) return [];
    const moved = seq.splice(from, 1)[0];
    seq.splice(to, 0, moved);
    const out = [];
    seq.forEach((x, k) => { if (x.order !== (k + 1) * 10) out.push({ id: x.id, order: (k + 1) * 10 }); });
    return out;
  }

  /**
   * @param {Object[]} versionDocs version documents (origin.templateId = the template they were created from)
   * @returns {Object<string,number>} template id -> number of ACTIVE (not released / cancelled) versions made from it; versions without an origin template are not counted
   */
  function activeVersionCounts(versionDocs) {
    const out = {};
    (versionDocs || []).forEach((d) => {
      const id = d && d.origin && d.origin.templateId;
      if (id && C.isActiveStatus(d.meta.status.value)) out[id] = (out[id] || 0) + 1;
    });
    return out;
  }

  const api = { activeVersionCounts, newTemplate, newStage, newItem, nextOrder, cloneTemplate, listTemplates, reorderPatches };
  const VT = (root.VT = root.VT || {});
  VT.templates = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
