// A component's data in a version (SPEC 5.13, pure): the values of its fields (`componentData.<cmp>.fields.<fld>` = {data}, path `cmp:<cmp>.field:<fld>`) and the rows of its tables (`componentData.<cmp>.records.<rec>` = {blockId, cells, status, order, hidden}, path `cmp:<cmp>.rec:<rec>`; status = a status id per environment), rows in order, row numbers, a new row at the end, and a row's status in an environment.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const IDS = isNode ? require('../core/ids.js') : root.VT.ids;
  const B = isNode ? require('./componentBlocks.js') : root.VT.componentBlocks;

  const isPlain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const num = (v) => (typeof v === 'number' && isFinite(v) ? v : 0);

  /** @param {string} cmpId @param {string} recId @returns {string} the dirty path of a table row */
  const ROW_PATH = (cmpId, recId) => 'cmp:' + cmpId + '.rec:' + recId;
  /** @param {string} cmpId @param {string} fieldId @returns {string} the dirty path of a field's value */
  const FIELD_PATH = (cmpId, fieldId) => 'cmp:' + cmpId + '.field:' + fieldId;

  /**
   * @typedef {{blockId:string, cells:Object<string,*>, status:Object<string,string>, order:number, hidden:boolean}} RowContent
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
      blockId: String(el.blockId || ''), cells: isPlain(el.cells) ? Object.assign({}, el.cells) : {},
      status: isPlain(el.status) ? Object.assign({}, el.status) : {}, order: num(el.order), hidden: el.hidden === true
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
    return { id: IDS.newId('rec', rng), content: { blockId, cells: {}, status: {}, order, hidden: false } };
  }

  /**
   * @param {Object} block the table @param {{status:Object<string,string>}} row @param {string} envId
   * @returns {string|null} the row's status in that environment: the stored one when the table still defines it (hidden statuses too), else the first visible status; null when the table has none
   */
  function statusOf(block, row, envId) {
    const s = row.status && row.status[envId];
    const all = (block.config && block.config.statuses) || [];
    if (s && all.some((x) => x.id === s)) return s;
    const v = B.visibleStatuses(block);
    return v.length ? v[0].id : null;
  }

  /** @param {Object} block @param {string|null} statusId @returns {string} its label ('' for none) */
  const statusLabel = (block, statusId) => { const s = ((block.config && block.config.statuses) || []).find((x) => x.id === statusId); return s ? s.label : ''; };

  /** @param {Object} doc @param {string} cmpId @param {string} fieldId @returns {Object} the stored value data of a field ({} when nothing was written) */
  function valueOf(doc, cmpId, fieldId) {
    const f = mapOf(doc, cmpId, 'fields')[fieldId];
    return isPlain(f) && isPlain(f.data) ? f.data : {};
  }

  /** @param {Object} doc @param {string} cmpId @param {Object} field a field of a field group @returns {Object} the field as a field item over its stored value (componentBlocks.fieldItem) */
  const fieldItem = (doc, cmpId, field) => B.fieldItem(field, valueOf(doc, cmpId, field.id));

  const api = { ROW_PATH, FIELD_PATH, contentOf, rows, skippedCount, numbers, newRow, statusOf, statusLabel, valueOf, fieldItem };
  const VT = (root.VT = root.VT || {});
  VT.componentData = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
