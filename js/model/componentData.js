// A component's data in a version (SPEC 5.13, pure): the values of its fields (`componentData.<cmp>.fields.<fld>` = {data, kind}, path `cmp:<cmp>.field:<fld>`) and the rows of its tables (`componentData.<cmp>.records.<rec>` = {blockId, cells, kinds, order, hidden}, path `cmp:<cmp>.rec:<rec>`), rows in order, row numbers, a new row at the end, and the kind each value was entered under (a value of an older field type / column kind stays frozen until it is edited under the new one).
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const IDS = isNode ? require('../core/ids.js') : root.VT.ids;
  const B = isNode ? require('./componentBlocks.js') : root.VT.componentBlocks;
  const L = isNode ? require('./listTypes.js') : root.VT.listTypes;

  const isPlain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const num = (v) => (typeof v === 'number' && isFinite(v) ? v : 0);

  /** @param {string} cmpId @param {string} recId @returns {string} the dirty path of a table row */
  const ROW_PATH = (cmpId, recId) => 'cmp:' + cmpId + '.rec:' + recId;
  /** @param {string} cmpId @param {string} fieldId @returns {string} the dirty path of a field's value */
  const FIELD_PATH = (cmpId, fieldId) => 'cmp:' + cmpId + '.field:' + fieldId;

  /**
   * @typedef {{blockId:string, cells:Object<string,*>, kinds:Object<string,string>, order:number, hidden:boolean}} RowContent kinds: column id -> the column kind the cell was entered under (same keys as cells)
   * @typedef {RowContent & {id:string, el:Object}} Row
   */

  /** @param {Object} doc @param {string} cmpId @param {string} key 'records' | 'fields' @returns {Object} the stored map (empty when absent) */
  function mapOf(doc, cmpId, key) {
    const d = doc && isPlain(doc.componentData) ? doc.componentData[cmpId] : null;
    return isPlain(d) && isPlain(d[key]) ? d[key] : {};
  }

  /** @param {Object} el a row element @returns {RowContent} its content, normalized */
  function contentOf(el) {
    return {
      blockId: String(el.blockId || ''), cells: isPlain(el.cells) ? Object.assign({}, el.cells) : {}, kinds: isPlain(el.kinds) ? Object.assign({}, el.kinds) : {}, order: num(el.order), hidden: el.hidden === true
    };
  }

  const sound = (m, id) => IDS.isId(id, 'rec') && isPlain(m[id]) && IDS.isId(m[id].blockId, 'blk');
  const byOrder = (a, b) => a.order - b.order || String(a.el.at || '').localeCompare(String(b.el.at || '')) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

  /** @param {Object} doc @param {string} cmpId @param {string} blockId @param {{includeHidden?:boolean}} [o] @returns {Row[]} the rows of one table in order (order, creation time, id); damaged entries skipped */
  function rows(doc, cmpId, blockId, o) {
    const m = mapOf(doc, cmpId, 'records');
    return Object.keys(m).filter((id) => sound(m, id) && m[id].blockId === blockId).map((id) => Object.assign({ id, el: m[id] }, contentOf(m[id])))
      .filter((r) => (o && o.includeHidden) || !r.hidden).sort(byOrder);
  }

  /** @param {Object} doc @param {string} cmpId @returns {number} rows skipped as damaged (not an object, bad key, no block) */
  function skippedCount(doc, cmpId) {
    const m = mapOf(doc, cmpId, 'records');
    return Object.keys(m).filter((id) => !sound(m, id)).length;
  }

  /** @param {Row[]} tableRows rows of one table, in order (hidden ones may be included) @returns {Object<string,number>} row id -> 1, 2, 3... (hidden rows have none) */
  function numbers(tableRows) {
    const out = {};
    let n = 0;
    tableRows.forEach((r) => { if (!r.hidden) out[r.id] = ++n; });
    return out;
  }

  /** @param {Object} doc @param {string} cmpId @param {string} blockId @param {()=>number} [rng] @returns {{id:string, content:RowContent}} a new, empty row at the end of the table (not stored) */
  function newRow(doc, cmpId, blockId, rng) {
    const order = rows(doc, cmpId, blockId, { includeHidden: true }).reduce((m, r) => Math.max(m, r.order), 0) + 10;
    return { id: IDS.newId('rec', rng), content: { blockId, cells: {}, kinds: {}, order, hidden: false } };
  }

  /**
   * One cell written under the column's CURRENT kind: an empty value removes the cell; the cell's kind is recorded beside it (cells and kinds keep the same keys).
   * @param {RowContent} content the row's current content @param {{id:string, kind:string}} column a column of the table @param {*} value
   * @returns {{cells:Object, kinds:Object}} the row's new cells and kinds (inputs untouched)
   */
  function setCell(content, column, value) {
    const cells = Object.assign({}, content.cells);
    const kinds = Object.assign({}, content.kinds);
    if (L.isEmptyCell(value)) { delete cells[column.id]; delete kinds[column.id]; } else { cells[column.id] = value; kinds[column.id] = column.kind; }
    return { cells, kinds };
  }

  /**
   * @param {{cells:Object, kinds?:Object}} row a row (content) @param {{id:string, kind:string}} column a column of the table
   * @returns {string|null} the older kind the cell was entered under when it differs from the column's current kind and the cell is not empty (the cell is then shown frozen by that kind until edited); null otherwise
   */
  function frozenCellKind(row, column) {
    const v = (row.cells || {})[column.id];
    const k = isPlain(row.kinds) ? row.kinds[column.id] : undefined;
    return typeof k === 'string' && k !== column.kind && !L.isEmptyCell(v) ? k : null;
  }

  /** @param {Object} doc @param {string} cmpId @param {string} fieldId @returns {Object} the stored value data of a field ({} when nothing was written) */
  function valueOf(doc, cmpId, fieldId) {
    const f = mapOf(doc, cmpId, 'fields')[fieldId];
    return isPlain(f) && isPlain(f.data) ? f.data : {};
  }

  /** @param {Object} doc @param {string} cmpId @param {string} fieldId @returns {string|null} the field type the stored value was entered under (null when nothing was written) */
  function valueKindOf(doc, cmpId, fieldId) {
    const f = mapOf(doc, cmpId, 'fields')[fieldId];
    return isPlain(f) && typeof f.kind === 'string' ? f.kind : null;
  }

  /**
   * @param {Object} doc @param {string} cmpId @param {{id:string, type:string}} field a field of a field group
   * @returns {string|null} the older field type the stored value was entered under, when it differs from the field's current type and the value is not empty (shown frozen by that type until edited); null otherwise
   */
  function frozenFieldKind(doc, cmpId, field) {
    const k = valueKindOf(doc, cmpId, field.id);
    return k !== null && k !== field.type && Object.keys(valueOf(doc, cmpId, field.id)).length ? k : null;
  }

  /**
   * @param {Object} doc @param {string} cmpId @param {Object} field a field of a field group
   * @returns {Object} the field as a field item for editing under its CURRENT type (componentBlocks.fieldItem): over its stored value, or empty when that value is frozen under an older type (an edit replaces it)
   */
  const fieldItem = (doc, cmpId, field) => B.fieldItem(field, frozenFieldKind(doc, cmpId, field) ? {} : valueOf(doc, cmpId, field.id));

  /**
   * @param {Object} doc @param {string} cmpId @param {Object} field a field of a field group
   * @returns {Object|null} the field as a field item of its OLDER type over its stored value (for showing a frozen value read-only); null when the value is not frozen
   */
  function frozenItem(doc, cmpId, field) {
    const k = frozenFieldKind(doc, cmpId, field);
    return k ? B.fieldItem(Object.assign({}, field, { type: k }), valueOf(doc, cmpId, field.id)) : null;
  }

  /**
   * The value content to write after an edit of a field: the sent keys merged into the stored data, or into nothing when the stored value is frozen under an older type; tagged with the field's current type.
   * @param {Object} doc @param {string} cmpId @param {{id:string, type:string}} field @param {Object} partial the changed data keys @param {(data:Object, partial:Object)=>Object} merge the field engine's merge (versionEdit.mergeData)
   * @returns {{data:Object, kind:string}}
   */
  function valueContent(doc, cmpId, field, partial, merge) {
    const cur = frozenFieldKind(doc, cmpId, field) ? {} : valueOf(doc, cmpId, field.id);
    return { data: merge(cur, partial), kind: field.type };
  }

  const api = { ROW_PATH, FIELD_PATH, contentOf, rows, skippedCount, numbers, newRow, setCell, frozenCellKind, valueOf, valueKindOf, frozenFieldKind, fieldItem, frozenItem, valueContent };
  const VT = (root.VT = root.VT || {});
  VT.componentData = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
