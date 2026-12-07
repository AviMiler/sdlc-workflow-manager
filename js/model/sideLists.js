// Side lists of a version ("רשימות צד", top-level sideLists map): ordering, hidden, new lists, validation, print sections, rows of open tasks. Pure logic; rows reuse the list-field engine (listTypes.js).
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const E = isNode ? require('../core/elements.js') : root.VT.elements;
  const IDS = isNode ? require('../core/ids.js') : root.VT.ids;
  const L = isNode ? require('./listTypes.js') : root.VT.listTypes;
  const F = isNode ? require('./fieldTypes.js') : root.VT.fieldTypes;

  /**
   * @typedef {{id:string, el:Object, name:string, type:string, config:Object, hidden:boolean, order:number}} SideList
   * A side list element's own content is {name, type, config, hidden, order}; its rows are `el.entries.<row_id>` (the row shape of a list field: {hidden, order, data}).
   * `type` is one of the eight list_* types and never changes; `config` holds {columns} for list_table and is empty otherwise.
   */

  const isPlain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

  /** @param {string} id @returns {string} the dirty path of a side list */
  const PATH = (id) => 'sidelist:' + id;
  /** @param {string} id @param {string} rowId @returns {string} the dirty path of a row of a side list */
  const ENTRY_PATH = (id, rowId) => 'sidelist:' + id + '.entries.' + rowId;

  /** @param {Object} doc version document @returns {Object<string,*>} the side-list map (empty when the version has none yet) */
  function mapOf(doc) {
    const m = doc && doc.sideLists;
    return isPlain(m) ? m : {};
  }

  /** A usable entry: a valid list id (lst_ + 8 base36, the same rule as the dirty path) holding a plain object of one of the eight list types. Hand-edited junk is skipped, never thrown on. */
  const isSound = (m, id) => IDS.isId(id, 'lst') && isPlain(m[id]) && L.isList(m[id].type);

  /** @param {Object} doc @returns {number} how many entries of sideLists are damaged (and therefore left out of every list) */
  function skippedCount(doc) {
    const m = mapOf(doc);
    return Object.keys(m).filter((id) => !isSound(m, id)).length;
  }

  /**
   * @param {Object} doc version document @param {{includeHidden?:boolean}} [o]
   * @returns {SideList[]} lists sorted by order, then creation time (el.at), then id; damaged entries are left out (see skippedCount)
   */
  function list(doc, o) {
    const m = mapOf(doc);
    const includeHidden = !!(o && o.includeHidden);
    return Object.keys(m).filter((id) => isSound(m, id))
      .map((id) => ({
        id, el: m[id], name: String(m[id].name || ''), type: m[id].type, config: isPlain(m[id].config) ? m[id].config : {}, hidden: m[id].hidden === true,
        order: typeof m[id].order === 'number' ? m[id].order : 0
      }))
      .filter((s) => includeHidden || !s.hidden)
      .sort((a, b) => a.order - b.order || String(a.el.at || '').localeCompare(String(b.el.at || '')) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  /** @param {Object} doc @returns {number} number of lists that are not hidden */
  const visibleCount = (doc) => list(doc).length;

  /** @param {Object} doc @returns {number} next free order: highest order (hidden lists included) + 10 */
  function nextOrder(doc) {
    return list(doc, { includeHidden: true }).reduce((mx, s) => Math.max(mx, s.order), 0) + 10;
  }

  /** @param {string} type @param {Object} [config] @returns {Object} the stored config: the cleaned columns of a list_table, nothing else (minRows / allowNoContent do not apply to a side list) */
  function configFor(type, config) {
    if (type !== 'list_table') return {};
    return { columns: L.cleanConfig('list_table', { columns: (config && config.columns) || [] }).columns };
  }

  /**
   * @param {Object} doc @param {{name:string, type:string, config?:Object}} input @param {() => number} [rng] injectable random source
   * @returns {{id:string, content:{name:string, type:string, config:Object, hidden:boolean, order:number}}} a new list, not yet stored
   */
  function newList(doc, input, rng) {
    return { id: IDS.newId('lst', rng), content: { name: String(input.name || '').trim(), type: input.type, config: configFor(input.type, input.config), hidden: false, order: nextOrder(doc) } };
  }

  /** @param {Object} el a side list element @returns {{name:string, type:string, config:Object, hidden:boolean, order:number}} its own content (no rows, no metadata) */
  function contentOf(el) {
    const c = E.contentOf(el);
    return { name: c.name, type: c.type, config: isPlain(c.config) ? c.config : {}, hidden: c.hidden === true, order: c.order };
  }

  /** @param {{name:string, type:string, config?:Object}} input @returns {string[]} Hebrew problems (empty = valid) */
  function validate(input) {
    const errors = [];
    if (String(input.name || '').trim() === '') errors.push('יש להזין שם לרשימה');
    if (!L.isList(input.type)) errors.push('יש לבחור סוג רשימה');
    else if (input.type === 'list_table') {
      L.validateConfig('list_table', { minRows: 1, columns: (input.config && input.config.columns) || [] }).forEach((e) => errors.push(e));
    }
    return errors;
  }

  /** @param {SideList} sl @returns {{id:string, def:{type:string, label:string, config:Object}, value:{entries:Object}}} the list as a field item, so the list-field engine (rows, columns, text, progress) can be reused as is */
  function asItem(sl) {
    return { id: sl.id, def: { type: sl.type, label: sl.name, config: sl.config }, value: { entries: isPlain(sl.el.entries) ? sl.el.entries : {} } };
  }

  /**
   * @param {Object} doc @param {{userName:(id:string)=>string}} ctx
   * @returns {{id:string, name:string, typeLabel:string, headers:string[], rows:string[][]}[]} visible lists with the clean table of their counted rows, for the printout
   */
  function printSections(doc, ctx) {
    return list(doc).map((sl) => {
      const t = L.printTable(asItem(sl), ctx);
      const info = F.catalog().find((x) => x.id === sl.type);
      return { id: sl.id, name: sl.name, typeLabel: info ? info.label : sl.type, headers: t.headers, rows: t.rows };
    });
  }

  /**
   * @param {Object} doc @param {string} userId @param {{userName?:(id:string)=>string}} [ctx]
   * @returns {{listId:string, listName:string, rowId:string, title:string, dueDate:string|null}[]} open counted rows of visible list_tasks side lists assigned to the user
   */
  function openTasksFor(doc, userId, ctx) {
    const out = [];
    list(doc).filter((sl) => sl.type === 'list_tasks').forEach((sl) => {
      L.openTasksFor(asItem(sl), userId, ctx).forEach((t) => out.push({ listId: sl.id, listName: sl.name, rowId: t.rowId, title: t.title, dueDate: t.dueDate }));
    });
    return out;
  }

  const api = { PATH, ENTRY_PATH, list, skippedCount, visibleCount, nextOrder, newList, configFor, contentOf, validate, asItem, printSections, openTasksFor };
  const VT = (root.VT = root.VT || {});
  VT.sideLists = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
