// Dynamic list field types (FIELD_TYPES "רשימות דינמיות"): row schema per type, counted/closed/blocked rules, ordering, text/CSV/print output, My Tasks rows, config cleaning and validation.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const E = isNode ? require('../core/elements.js') : root.VT.elements;
  const IDS = isNode ? require('../core/ids.js') : root.VT.ids;

  /**
   * @typedef {{id:string, el:Object, hidden:boolean, order:number, data:Object}} Row one row element of value.entries
   * @typedef {{key:string, label:string, kind:string, options:{id:string,label:string,hidden?:boolean}[]|null, main:boolean, get:(data:Object)=>*, set:(data:Object, value:*)=>Object}} Column
   *   kind: text | url | number | date | datetime | person | enum (fixed options) | select (options from the table config) | bool | link
   * @typedef {{userName:(id:string)=>string}} TextCtx
   */

  const nonBlank = (s) => typeof s === 'string' && s.trim() !== '';
  const TABLE_KINDS = ['text', 'number', 'date', 'select', 'person', 'link'];
  const TITLE_LIMIT = 40;
  const EMPTY_ROW_TEXT = '(שורה ריקה)';

  const OPTS = {
    taskStatus: [{ id: 'open', label: 'פתוחה' }, { id: 'in_progress', label: 'בתהליך' }, { id: 'done', label: 'בוצעה' }],
    severity: [{ id: 'low', label: 'נמוכה' }, { id: 'medium', label: 'בינונית' }, { id: 'high', label: 'גבוהה' }],
    riskStatus: [{ id: 'open', label: 'פתוח' }, { id: 'closed', label: 'סגור' }]
  };

  /** A fixed-schema column over data[key]. */
  const col = (key, label, kind, extra) => Object.assign({
    key, label, kind, main: false, options: null,
    get: (d) => d[key], set: (d, v) => Object.assign({}, d, { [key]: v })
  }, extra || {});

  const maxSeq = (entries) => Object.keys(entries || {}).reduce((m, k) => {
    const s = entries[k] && entries[k].data && entries[k].data.seq;
    return typeof s === 'number' && isFinite(s) && s > m ? s : m;
  }, 0);

  /**
   * One generic engine, driven by this table: no per-type logic outside it.
   * newData(cfg, entries) blank row data · columns() fixed columns (list_table builds its own from config) · closed(data) row status "closed" · blocked(data) blocks the field.
   */
  const ROW_TYPES = {
    list_table: { table: true, newData: () => ({ cells: {} }) },
    list_checklist: {
      newData: () => ({ label: '', checked: false }),
      columns: () => [col('checked', 'בוצע', 'bool'), col('label', 'פריט', 'text', { main: true })],
      closed: (d) => d.checked === true
    },
    list_links: { newData: () => ({ url: '', label: '' }), columns: () => [col('url', 'קישור', 'url', { main: true }), col('label', 'תיאור', 'text')] },
    list_text: { newData: () => ({ text: '' }), columns: () => [col('text', 'טקסט', 'text', { main: true })] },
    list_tasks: {
      newData: () => ({ title: '', assignee: null, dueDate: null, status: 'open' }),
      columns: () => [col('title', 'משימה', 'text', { main: true }), col('assignee', 'אחראי', 'person'), col('dueDate', 'יעד', 'date'), col('status', 'סטטוס', 'enum', { options: OPTS.taskStatus })],
      closed: (d) => d.status === 'done'
    },
    list_runbook: {
      newData: (cfg, entries) => ({ seq: maxSeq(entries) + 1, step: '', performer: null, plannedTime: null, actualTime: null, done: false, rollback: '' }),
      columns: () => [col('seq', 'מס׳', 'number'), col('step', 'צעד', 'text', { main: true }), col('performer', 'מבצע', 'person'), col('plannedTime', 'מתוכנן', 'datetime'),
        col('actualTime', 'בפועל', 'datetime'), col('done', 'בוצע', 'bool'), col('rollback', 'Rollback', 'text')],
      closed: (d) => d.done === true
    },
    list_kv: { newData: () => ({ key: '', value: '' }), columns: () => [col('key', 'מפתח', 'text', { main: true }), col('value', 'ערך', 'text')] },
    list_risks: {
      newData: () => ({ description: '', severity: 'medium', owner: null, status: 'open' }),
      columns: () => [col('description', 'תיאור', 'text', { main: true }), col('severity', 'חומרה', 'enum', { options: OPTS.severity }), col('owner', 'בעלים', 'person'),
        col('status', 'סטטוס', 'enum', { options: OPTS.riskStatus })],
      closed: (d) => d.status === 'closed',
      blocked: (d) => d.status === 'open' && d.severity === 'high'
    }
  };

  /** @type {string[]} the eight dynamic list type ids */
  const LIST_TYPES = Object.keys(ROW_TYPES);
  /** @param {string} type @returns {boolean} */
  const isList = (type) => Object.prototype.hasOwnProperty.call(ROW_TYPES, type);
  /** @param {string} type @returns {boolean} true if rows have a status that must be closed before the field is complete */
  const hasStatus = (type) => isList(type) && typeof ROW_TYPES[type].closed === 'function';

  /** @param {string} type @returns {Object} fresh default config (exactly the keys of the editor schema) */
  function defaultConfig(type) {
    const cfg = { minRows: 1, allowNoContent: false };
    if (type === 'list_table') cfg.columns = [];
    return cfg;
  }

  /** @param {string} kind a table column kind @returns {Object} a blank table column with a fresh col_ id (select columns carry an options list) */
  function newColumn(kind) {
    const c = { id: IDS.newId('col'), label: '', kind, hidden: false };
    if (kind === 'select') c.options = [];
    return c;
  }

  // ---------- columns and cells ----------

  /** @param {*} v a cell value @returns {boolean} an empty cell (null, blank text, a non-finite number, a link with neither url nor label); a boolean is never empty */
  const isEmptyCell = (v) => {
    if (v === null || v === undefined) return true;
    if (typeof v === 'string') return v.trim() === '';
    if (typeof v === 'number') return !isFinite(v);
    if (typeof v === 'object') return !nonBlank(v.url) && !nonBlank(v.label);
    return false;
  };

  /**
   * @param {string} type @param {Object} cfg field config @param {{includeHidden?:boolean}} [o]
   * @returns {Column[]} the row's columns: from config.columns for list_table (hidden columns only on request), fixed per type otherwise
   */
  function columnsFor(type, cfg, o) {
    const t = ROW_TYPES[type];
    if (!t) return [];
    if (!t.table) return t.columns();
    const includeHidden = !!(o && o.includeHidden);
    return ((cfg && cfg.columns) || []).filter((c) => includeHidden || !c.hidden).map((c) => ({
      key: c.id, label: c.label, kind: c.kind, options: c.kind === 'select' ? c.options || [] : null, main: false,
      get: (d) => (d.cells || {})[c.id],
      set: (d, v) => {
        const cells = Object.assign({}, d.cells);
        if (isEmptyCell(v)) delete cells[c.id]; else cells[c.id] = v;
        return Object.assign({}, d, { cells });
      }
    }));
  }

  const optionLabel = (options, id) => { const o = (options || []).find((x) => x.id === id); return o ? o.label : id; };
  const dateTimeText = (s) => String(s).replace('T', ' ');

  /** @param {Column} c @param {*} v @param {TextCtx} [ctx] @returns {string} the cell as display text ('' when empty) */
  function cellText(c, v, ctx) {
    if (c.kind === 'bool') return v === true ? '☑' : '☐';
    if (isEmptyCell(v)) return '';
    switch (c.kind) {
      case 'person': return ctx && ctx.userName ? ctx.userName(v) : String(v);
      case 'select': case 'enum': return optionLabel(c.options, v);
      case 'datetime': return dateTimeText(v);
      case 'link': return nonBlank(v.label) ? (nonBlank(v.url) ? v.label + ' — ' + v.url : v.label) : v.url;
      default: return String(v).trim();
    }
  }

  // ---------- rows ----------

  /**
   * @param {Object} entries value.entries @param {string} type @param {{includeHidden?:boolean}} [o]
   * @returns {Row[]} rows in display order: by order, then at, then id (a runbook by seq first); hidden rows only on request
   */
  function rowsOf(entries, type, o) {
    const includeHidden = !!(o && o.includeHidden);
    const rows = Object.keys(entries || {}).filter((id) => entries[id] && typeof entries[id] === 'object').map((id) => {
      const el = entries[id];
      return { id, el, hidden: el.hidden === true, order: typeof el.order === 'number' ? el.order : 0, data: el.data || {} };
    }).filter((r) => includeHidden || !r.hidden);
    const seq = (r) => (typeof r.data.seq === 'number' && isFinite(r.data.seq) ? r.data.seq : Infinity);
    const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
    rows.sort((a, b) => (type === 'list_runbook' ? cmp(seq(a), seq(b)) : 0) || cmp(a.order, b.order) || cmp(a.el.at || '', b.el.at || '') || cmp(a.id, b.id));
    return rows;
  }

  /** @param {Object} el a row element @returns {{hidden:boolean, order:number, data:Object}} the editable content of a row (what session.set writes) */
  function rowContent(el) {
    return { hidden: el.hidden === true, order: typeof el.order === 'number' ? el.order : 0, data: E.deepClone(el.data || {}) };
  }

  /** @param {string} type @param {Object} cfg @param {Object} data row data @returns {boolean} true if the row's main content is non-empty */
  function hasMain(type, cfg, data) {
    const d = data || {};
    if (!isList(type)) return false;
    if (ROW_TYPES[type].table) return columnsFor(type, cfg).some((c) => !isEmptyCell(c.get(d)));
    const main = columnsFor(type, cfg).find((c) => c.main);
    return !!main && nonBlank(main.get(d));
  }

  const parts = (item) => ({ type: item.def.type, cfg: item.def.config || {}, entries: (item.value && item.value.entries) || {} });

  /** @param {Object} item @returns {Row[]} counted rows: visible with main content, in display order */
  function countedRows(item) {
    const p = parts(item);
    return rowsOf(p.entries, p.type).filter((r) => hasMain(p.type, p.cfg, r.data));
  }

  /** @param {string} type @param {Object} data @returns {boolean} true if the row is closed (checked / done / closed); false for types without status */
  const isClosed = (type, data) => hasStatus(type) && ROW_TYPES[type].closed(data || {});

  /** @param {Object} item @returns {{closed:number, total:number}|null} closed/total counted rows, null for types without a row status */
  function rowProgress(item) {
    const type = item.def.type;
    if (!hasStatus(type)) return null;
    const rows = countedRows(item);
    return { closed: rows.filter((r) => isClosed(type, r.data)).length, total: rows.length };
  }

  /** @param {Object} entries @returns {number} max order over all rows (hidden included) + 10; 10 for the first row */
  function nextOrder(entries) {
    const max = Object.keys(entries || {}).reduce((m, k) => (entries[k] && typeof entries[k].order === 'number' && entries[k].order > m ? entries[k].order : m), 0);
    return max + 10;
  }

  /**
   * @param {string} type @param {Object} cfg @param {Object} entries current value.entries
   * @returns {{id:string, content:{hidden:boolean, order:number, data:Object}}} a blank row to write with session.set('...entries.<id>', content)
   */
  function newRow(type, cfg, entries) {
    return { id: IDS.newId('row'), content: { hidden: false, order: nextOrder(entries), data: ROW_TYPES[type].newData(cfg, entries) } };
  }

  /**
   * @param {string} type @param {Object} cfg @param {Object} data current row data @param {string} key column key (a column id for list_table) @param {*} value
   * @param {string} nowLocal local "YYYY-MM-DDTHH:mm", used when a runbook step is ticked done with no actual time
   * @returns {Object} new row data (input untouched)
   */
  function editRow(type, cfg, data, key, value, nowLocal) {
    const c = columnsFor(type, cfg, { includeHidden: true }).find((x) => x.key === key);
    let next = c ? c.set(data, value) : Object.assign({}, data, { [key]: value });
    if (type === 'list_runbook' && key === 'done' && value === true && !nonBlank(next.actualTime)) next = Object.assign({}, next, { actualTime: nowLocal });
    return next;
  }

  /** @param {Date|string|number} now @returns {string} local "YYYY-MM-DDTHH:mm" (the value format of datetime-local inputs) */
  function localNow(now) {
    const d = new Date(now);
    const p = (n) => (n < 10 ? '0' : '') + n;
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  // ---------- field state ----------

  /** @param {Object} item @returns {boolean} true if "no content" is a valid mark: the builder allows it, a reason is given, and no counted row exists (a stale mark after a parallel add is ignored) */
  function noContentValid(item) {
    const nc = item.value && item.value.noContent;
    return !!(parts(item).cfg.allowNoContent === true && nc && nonBlank(nc.reason) && countedRows(item).length === 0);
  }

  /** @param {Object} item @returns {boolean} counted rows >= minRows and, for status types, every counted row closed (NA / no-content are handled by compute) */
  function complete(item) {
    const p = parts(item);
    const rows = countedRows(item);
    const min = Number.isInteger(p.cfg.minRows) && p.cfg.minRows >= 1 ? p.cfg.minRows : 1;
    return rows.length >= min && (!hasStatus(p.type) || rows.every((r) => isClosed(p.type, r.data)));
  }

  /** @param {Object} item @returns {boolean} true if a counted row blocks the field (list_risks: open and high) */
  function blocked(item) {
    const t = ROW_TYPES[item.def.type];
    return !!t && typeof t.blocked === 'function' && countedRows(item).some((r) => t.blocked(r.data));
  }

  /** @param {Object} item @returns {boolean} true if any row is counted */
  const filled = (item) => countedRows(item).length > 0;

  // ---------- text output ----------

  const join = (list) => list.filter((x) => x !== '').join(', ');
  const when = (a, b) => (a || b ? (a ? dateTimeText(a) : '') + '→' + (b ? dateTimeText(b) : '') : '');

  /**
   * @param {string} type @param {Object} cfg @param {Object} data row data @param {TextCtx} ctx
   * @returns {string} the row as one CSV line (FIELD_TYPES "ייצוא CSV")
   */
  function rowText(type, cfg, data, ctx) {
    const cols = columnsFor(type, cfg);
    const text = (key) => { const c = cols.find((x) => x.key === key); return c ? cellText(c, data[key], ctx) : ''; };
    const paren = (list) => { const s = join(list); return s ? ' (' + s + ')' : ''; };
    switch (type) {
      case 'list_table': return cols.map((c) => [c.label, cellText(c, c.get(data), ctx)]).filter((x) => x[1] !== '').map((x) => x[0] + '=' + x[1]).join('; ');
      case 'list_checklist': return (data.checked === true ? '[x] ' : '[ ] ') + String(data.label || '').trim();
      case 'list_links': return nonBlank(data.label) ? data.label.trim() + ' — ' + String(data.url || '').trim() : String(data.url || '').trim();
      case 'list_text': return String(data.text || '').trim();
      case 'list_tasks': return (data.status === 'done' ? '[x] ' : data.status === 'in_progress' ? '[ב] ' : '[ ] ') + String(data.title || '').trim() + paren([text('assignee'), text('dueDate')]);
      case 'list_runbook': return (typeof data.seq === 'number' ? data.seq + '. ' : '') + String(data.step || '').trim() + paren([text('performer'), when(data.plannedTime, data.actualTime)]) +
        (data.done === true ? ' [x]' : ' [ ]') + (nonBlank(data.rollback) ? ' rollback: ' + data.rollback.trim() : '');
      case 'list_kv': return String(data.key || '').trim() + ': ' + String(data.value || '').trim();
      case 'list_risks': return '[' + text('status') + '] ' + text('severity') + ' — ' + String(data.description || '').trim() + paren([text('owner')]);
      default: return '';
    }
  }

  /** @param {Object} item @param {TextCtx} ctx @returns {string} counted rows, one text line each, joined with "\n" ('' when none) */
  function csvValue(item, ctx) {
    const p = parts(item);
    return countedRows(item).map((r) => rowText(p.type, p.cfg, r.data, ctx)).join('\n');
  }

  /**
   * @param {Object} item @param {TextCtx} ctx
   * @returns {{headers:string[], rows:string[][], noContent:string|null}} the clean table the print view shows: counted rows only; noContent = the reason when "no content" is valid
   */
  function printTable(item, ctx) {
    const p = parts(item);
    const cols = columnsFor(p.type, p.cfg);
    return {
      headers: cols.map((c) => c.label),
      rows: countedRows(item).map((r) => cols.map((c) => cellText(c, c.get(r.data), ctx))),
      noContent: noContentValid(item) ? item.value.noContent.reason.trim() : null
    };
  }

  /** @param {Object} item @param {string} rowId @param {TextCtx} [ctx] @returns {string} short name of a row for history and My Tasks (the id for an unknown row) */
  function rowTitle(item, rowId, ctx) {
    const p = parts(item);
    const el = p.entries[rowId];
    if (!el) return rowId;
    const data = el.data || {};
    const cols = columnsFor(p.type, p.cfg, { includeHidden: true });
    const c = ROW_TYPES[p.type].table ? cols.find((x) => !isEmptyCell(x.get(data))) : cols.find((x) => x.main);
    const s = c ? cellText(c, c.get(data), ctx) : '';
    if (s === '') return EMPTY_ROW_TEXT;
    return s.length > TITLE_LIMIT ? s.slice(0, TITLE_LIMIT) + '…' : s;
  }

  /**
   * @param {Object} item @param {string} userId @param {TextCtx} [ctx]
   * @returns {{rowId:string, title:string, dueDate:string|null}[]} counted, not-done rows of a list_tasks field assigned to the user (for "My tasks")
   */
  function openTasksFor(item, userId, ctx) {
    if (item.def.type !== 'list_tasks' || !userId) return [];
    return countedRows(item).filter((r) => r.data.assignee === userId && r.data.status !== 'done')
      .map((r) => ({ rowId: r.id, title: rowTitle(item, r.id, ctx), dueDate: nonBlank(r.data.dueDate) ? r.data.dueDate : null }));
  }

  // ---------- config ----------

  /** Trimmed, non-blank {id,label} options; a hidden mark is kept. */
  const labelledOptions = (list) => (list || []).map((x) => Object.assign({ id: x.id, label: String(x.label || '').trim() }, x.hidden ? { hidden: true } : {})).filter((x) => x.label !== '');

  /** @param {string} type @param {Object} config @returns {Object} normalized config (input untouched): booleans coerced, labels trimmed, blank options dropped, hidden marks kept.
   *  A column with a blank label is kept (validateConfig reports it) so a saved column is never dropped silently. */
  function cleanConfig(type, config) {
    const out = E.deepClone(config);
    out.allowNoContent = !!out.allowNoContent;
    if (type === 'list_table') {
      out.columns = (out.columns || []).map((c) => {
        const o = { id: c.id, label: String(c.label || '').trim(), kind: c.kind };
        if (c.hidden) o.hidden = true;
        if (c.kind === 'select') o.options = labelledOptions(c.options);
        return o;
      });
    }
    return out;
  }

  /** @param {string} type @param {Object} config @returns {string[]} Hebrew problems that block saving the field's config (empty = valid) */
  function validateConfig(type, config) {
    const errors = [];
    const cfg = config || {};
    if (!Number.isInteger(cfg.minRows) || cfg.minRows < 1) errors.push('מספר השורות המינימלי חייב להיות מספר שלם, 1 לפחות');
    if (type === 'list_table') {
      const visible = (cfg.columns || []).filter((c) => !c.hidden);
      if (visible.length === 0) errors.push('בטבלה חייבת להיות לפחות עמודה אחת');
      if (visible.some((c) => !nonBlank(c.label))) errors.push('לכל עמודה חייב להיות שם');
      if (visible.some((c) => TABLE_KINDS.indexOf(c.kind) === -1)) errors.push('סוג עמודה לא מוכר');
      if (visible.some((c) => c.kind === 'select' && !(c.options || []).some((o) => !o.hidden && nonBlank(o.label)))) errors.push('בעמודת בחירה יש להגדיר לפחות אפשרות אחת');
    }
    return errors;
  }

  const api = {
    LIST_TYPES, TABLE_KINDS, isList, hasStatus, defaultConfig, newColumn, columnsFor, isEmptyCell, cellText, rowsOf, rowContent, hasMain, countedRows, isClosed, rowProgress,
    nextOrder, newRow, editRow, localNow, noContentValid, complete, blocked, filled, rowText, csvValue, printTable, rowTitle, openTasksFor, cleanConfig, validateConfig
  };
  const VT = (root.VT = root.VT || {});
  VT.listTypes = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
