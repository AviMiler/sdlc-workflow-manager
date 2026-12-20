// Component blocks (SPEC 5.13, pure): what a free-form component is built from. A block is a group of fields (1, 2 or 3 columns; a field takes one column or the full row) or a simple table (user-defined columns, optional row numbers, optional simple statuses with a status column per visible environment). Block and field types, their Hebrew labels, new blocks / fields / columns / statuses, the problems that block saving, and a field as a field item for the field-type engine.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const IDS = isNode ? require('../core/ids.js') : root.VT.ids;
  const F = isNode ? require('./fieldTypes.js') : root.VT.fieldTypes;
  const L = isNode ? require('./listTypes.js') : root.VT.listTypes;

  /** @type {{id:string, label:string, description:string, icon:string}[]} the block types, in picker order */
  const BLOCK_TYPES = [
    { id: 'fields', label: 'קבוצת שדות', description: 'שדות למילוי בגירסה: טקסט, מספר, תאריך, משתמש, בחירה, קישור ותיבת סימון.', icon: 'info' },
    { id: 'table', label: 'טבלה', description: 'טבלה עם עמודות שאתם מגדירים, ושורות שמוסיפים בגירסה. אפשר להוסיף סטטוס לכל סביבה.', icon: 'flow' }
  ];
  /** @type {{id:string, label:string, renderAs:string}[]} the field types of a field group (renderAs = the field-type engine's type that edits it) */
  const FIELD_TYPES = [
    { id: 'text', label: 'טקסט', renderAs: 'text' },
    { id: 'textarea', label: 'טקסט ארוך', renderAs: 'textarea' },
    { id: 'number', label: 'מספר', renderAs: 'number' },
    { id: 'date', label: 'תאריך', renderAs: 'date' },
    { id: 'person', label: 'משתמש', renderAs: 'person' },
    { id: 'select', label: 'בחירה', renderAs: 'select' },
    { id: 'link', label: 'קישור', renderAs: 'link' },
    { id: 'checkbox', label: 'תיבת סימון', renderAs: 'task' }
  ];
  /** @type {{id:string, label:string}[]} the column kinds of a table: the list_table kinds and a checkbox ("bool") */
  const COLUMN_KINDS = [
    { id: 'text', label: 'טקסט' }, { id: 'number', label: 'מספר' }, { id: 'date', label: 'תאריך' }, { id: 'select', label: 'בחירה' },
    { id: 'person', label: 'משתמש' }, { id: 'link', label: 'קישור' }, { id: 'bool', label: 'תיבת סימון' }
  ];
  const LAYOUTS = [1, 2, 3];

  const nonBlank = (s) => typeof s === 'string' && s.trim() !== '';
  const find = (list, id) => list.find((x) => x.id === id) || null;

  /** @param {string} type @returns {boolean} a known block type */
  const isBlockType = (type) => !!find(BLOCK_TYPES, type);
  /** @param {string} type @returns {string} the Hebrew label of a block type (the raw type when unknown) */
  const blockLabel = (type) => { const t = find(BLOCK_TYPES, type); return t ? t.label : String(type || ''); };
  /** @param {string} type @returns {boolean} a known field type */
  const isFieldType = (type) => !!find(FIELD_TYPES, type);
  /** @param {string} type @returns {string} the Hebrew label of a field type */
  const fieldLabel = (type) => { const t = find(FIELD_TYPES, type); return t ? t.label : String(type || ''); };
  /** @param {string} kind @returns {string} the Hebrew label of a column kind */
  const columnLabel = (kind) => { const t = find(COLUMN_KINDS, kind); return t ? t.label : String(kind || ''); };

  /**
   * @param {string} type 'fields' | 'table' @param {number} order @returns {{type:string, title:string, order:number, hidden:boolean, config:Object}} the content of a new, empty block
   * @throws {Error} for an unknown block type
   */
  function newBlockContent(type, order) {
    if (!isBlockType(type)) throw new Error('Unknown block type: ' + type);
    const config = type === 'fields' ? { layout: 1, fields: [] } : { columns: [], numbered: false, statuses: [] };
    return { type, title: '', order, hidden: false, config };
  }

  /** @param {Object<string,{order?:number}>} blocks the blocks map of a component file @returns {number} the next block order (highest + 10) */
  function nextBlockOrder(blocks) {
    return Object.keys(blocks || {}).reduce((m, k) => Math.max(m, blocks[k] && typeof blocks[k].order === 'number' && isFinite(blocks[k].order) ? blocks[k].order : 0), 0) + 10;
  }

  /** @param {string} type a field type @param {string} label @param {()=>number} [rng] @returns {{id:string, label:string, type:string, wide:boolean, options?:Object[]}} a new field (a select starts with no options) */
  function newField(type, label, rng) {
    const f = { id: IDS.newId('fld', rng), label: String(label || '').trim(), type, wide: type === 'textarea' };
    if (type === 'select') f.options = [];
    return f;
  }

  /** @param {string} kind a column kind @returns {Object} a new table column ({id, label:'', kind}, options for a select) */
  function newColumn(kind) {
    return L.newColumn(kind);
  }

  /** @param {string} label @param {()=>number} [rng] @returns {{id:string, label:string}} a new table status */
  const newStatus = (label, rng) => ({ id: IDS.newId('sts', rng), label: String(label || '').trim() });

  const visible = (list) => (list || []).filter((x) => !x.hidden);
  /** @param {Object} block @returns {Object[]} the visible fields of a field group */
  const visibleFields = (block) => visible(block.config && block.config.fields);
  /** @param {Object} block @returns {Object[]} the visible columns of a table */
  const visibleColumns = (block) => visible(block.config && block.config.columns);
  /** @param {Object} block @returns {Object[]} the visible statuses of a table (none = the table has no status columns) */
  const visibleStatuses = (block) => visible(block.config && block.config.statuses);
  /** @param {Object} block @returns {boolean} the table has status columns (at least one visible status) */
  const hasStatus = (block) => visibleStatuses(block).length > 0;

  const optionsMissing = (options) => !visible(options).some((o) => nonBlank(o.label));

  /**
   * @param {{type:string, config:Object}} block a block being edited @returns {string[]} Hebrew problems that block saving (empty = valid)
   */
  function blockProblems(block) {
    const out = [];
    const c = block.config || {};
    if (block.type === 'fields') {
      visible(c.fields).forEach((f) => {
        if (!nonBlank(f.label)) out.push('לכל שדה חייב להיות שם');
        else if (f.type === 'select' && optionsMissing(f.options)) out.push('בשדה הבחירה "' + f.label.trim() + '" יש להגדיר לפחות אפשרות אחת');
      });
    } else if (block.type === 'table') {
      visible(c.columns).forEach((col) => {
        if (!nonBlank(col.label)) out.push('לכל עמודה חייב להיות שם');
        else if (col.kind === 'select' && optionsMissing(col.options)) out.push('בעמודת הבחירה "' + col.label.trim() + '" יש להגדיר לפחות אפשרות אחת');
      });
      if (visible(c.statuses).some((s) => !nonBlank(s.label))) out.push('לכל סטטוס חייב להיות שם');
    } else out.push('סוג בלוק לא מוכר');
    return out.filter((x, i, all) => all.indexOf(x) === i);
  }

  /**
   * A field of a field group as a field item, so the field-type engine (fieldRenderers / fieldReadOnly) edits and shows it unchanged.
   * @param {{id:string, label:string, type:string, options?:Object[]}} field @param {Object} data the stored value data ({} when empty)
   * @returns {{id:string, def:{type:string, label:string, config:Object}, value:{data:Object, entries:Object, na:null}}}
   */
  function fieldItem(field, data) {
    const t = find(FIELD_TYPES, field.type);
    const type = t ? t.renderAs : 'text';
    const config = F.defaultConfig(type) || {};
    if (field.type === 'select') { config.options = field.options || []; config.doneOptions = []; }
    return { id: field.id, def: { type, label: field.label, config }, value: { data: data || {}, entries: {}, na: null } };
  }

  /** @param {Object} block a table @returns {Object[]} listTypes columns (get / set / label / kind / options) of its visible columns */
  const tableColumns = (block) => L.columnsFor('list_table', { columns: visibleColumns(block) });

  const api = {
    BLOCK_TYPES, FIELD_TYPES, COLUMN_KINDS, LAYOUTS, isBlockType, blockLabel, isFieldType, fieldLabel, columnLabel, newBlockContent, nextBlockOrder, newField, newColumn, newStatus,
    visibleFields, visibleColumns, visibleStatuses, hasStatus, blockProblems, fieldItem, tableColumns
  };
  const VT = (root.VT = root.VT || {});
  VT.componentBlocks = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
