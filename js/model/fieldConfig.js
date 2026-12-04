// Field config editing model (FIELD_TYPES.md): per-type editor control schema, config cleaning and validation (UI renders from the schema).
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const E = isNode ? require('../core/elements.js') : root.VT.elements;
  const IDS = isNode ? require('../core/ids.js') : root.VT.ids;
  const U = isNode ? require('../core/urls.js') : root.VT.urls;
  const L = isNode ? require('./listTypes.js') : root.VT.listTypes;

  /**
   * One editor control. kind: 'bool' | 'text' | 'textarea' | 'number' | 'role' (one role, optional unless required) | 'roles' (several)
   * | 'select' (fixed `options`) | 'entries' (checklist items) | 'options' (select choices) | 'optionSubset' (subset of the type's `options`) | 'columns' (list_table columns).
   * @typedef {{key:string, kind:string, label:string, required?:boolean, ltr?:boolean, int?:boolean, min?:number, max?:number, options?:{id:string,label:string}[], idPrefix?:string}} Control
   */

  const bool = (key, label) => ({ key, kind: 'bool', label });
  const num = (key, label, extra) => Object.assign({ key, kind: 'number', label }, extra || {});

  /** Controls shared by every dynamic list type (FIELD_TYPES "רשימות דינמיות"). */
  function listControls() {
    return [num('minRows', 'מספר שורות מינימלי', { int: true, min: 1 }), bool('allowNoContent', 'מותר לסמן "אין תוכן" (עם סיבה)')];
  }

  /** @type {Object<string, Control[]>} */
  const SCHEMAS = {
    task: [],
    status: [bool('requireNoteOnBlocked', 'הערה חובה בסימון "חסום"')],
    checklist: [{ key: 'entries', kind: 'entries', label: 'פריטי הצ׳קליסט', idPrefix: 'ent' }],
    approval: [bool('requireCommentOnReject', 'הערה חובה בדחייה')],
    gonogo: [{ key: 'rule', kind: 'select', label: 'כלל', options: [{ id: 'all', label: 'כולם חייבים להצביע Go' }] }],
    text: [{ key: 'placeholder', kind: 'text', label: 'טקסט רמז' }, { key: 'pattern', kind: 'text', label: 'תבנית תקינות (ביטוי רגולרי)', ltr: true }],
    textarea: [num('rows', 'מספר שורות', { int: true, min: 1 })],
    number: [num('min', 'מינימום'), num('max', 'מקסימום'), { key: 'unit', kind: 'text', label: 'יחידה' }, num('mustEqual', 'חייב להיות שווה ל')],
    date: [],
    datetime: [],
    select: [{ key: 'options', kind: 'options', label: 'אפשרויות', idPrefix: 'opt' }, { key: 'doneOptions', kind: 'optionSubset', label: 'אפשרויות שנחשבות "הושלם" (ריק = כל בחירה)' }],
    multiselect: [{ key: 'options', kind: 'options', label: 'אפשרויות', idPrefix: 'opt' }, num('min', 'מינימום בחירות', { int: true, min: 1 })],
    person: [{ key: 'role', kind: 'role', label: 'הגבלה לתפקיד (אופציונלי)' }],
    link: [],
    testResults: [num('maxFailed', 'מקסימום כשלונות מותר', { int: true, min: 0 })],
    list_table: [{ key: 'columns', kind: 'columns', label: 'עמודות' }].concat(listControls()),
    list_checklist: listControls(),
    list_links: listControls(),
    list_text: listControls(),
    list_tasks: listControls(),
    list_runbook: listControls(),
    list_kv: listControls(),
    list_risks: listControls(),
    heading: [{ key: 'text', kind: 'text', label: 'טקסט הכותרת' }],
    info: [{ key: 'text', kind: 'textarea', label: 'טקסט ההנחיה' }, { key: 'tone', kind: 'select', label: 'סוג', options: [{ id: 'info', label: 'מידע' }, { id: 'warning', label: 'אזהרה' }] }],
    embed: [{ key: 'url', kind: 'text', label: 'כתובת המסך (http/https)', ltr: true }, num('height', 'גובה המסגרת (פיקסלים)', { int: true, min: 200, max: 1200 })]
  };

  /** @param {string} type @returns {Control[]} editor controls for the type's config ([] for unknown types) */
  function schemaFor(type) {
    return Object.prototype.hasOwnProperty.call(SCHEMAS, type) ? SCHEMAS[type] : [];
  }

  /** @param {string} text @returns {number|null|undefined} null for blank input, the number, or undefined when it is not a finite number */
  function parseNumber(text) {
    const t = String(text === null || text === undefined ? '' : text).trim();
    if (t === '') return null;
    const n = Number(t);
    return isFinite(n) ? n : undefined;
  }

  /** @param {string} type @param {string} key list key ('entries'|'options') @returns {{id:string,label:string}} a blank list entry with a fresh id */
  function newEntry(type, key) {
    const ctl = schemaFor(type).find((c) => c.key === key);
    return { id: IDS.newId(ctl && ctl.idPrefix ? ctl.idPrefix : 'opt'), label: '' };
  }

  /** Trimmed, non-blank entries; a hidden (removed in the builder) entry keeps its hidden mark so saved values stay readable. */
  const labelled = (list) => (list || []).map((x) => Object.assign({ id: x.id, label: String(x.label || '').trim() }, x.hidden ? { hidden: true } : {})).filter((x) => x.label !== '');
  const visible = (list) => labelled(list).filter((x) => !x.hidden);

  /**
   * Normalizes a config before it is saved: blank list entries are dropped, labels trimmed, hidden marks kept, doneOptions limited to existing options.
   * @param {string} type @param {Object} config @returns {Object} a new config (input untouched)
   */
  function clean(type, config) {
    const out = E.deepClone(config);
    if (type === 'approval' || type === 'gonogo') { delete out.role; delete out.roles; } // who approves is the team (performers of the field), never the config; the approval kind (approvalMode) stays
    if (type === 'checklist') out.entries = labelled(out.entries);
    if (type === 'select' || type === 'multiselect') {
      out.options = labelled(out.options);
      if (out.doneOptions) out.doneOptions = out.doneOptions.filter((id) => out.options.some((o) => o.id === id));
    }
    if (type === 'embed') out.url = String(out.url || '').trim();
    if (L.isList(type)) return L.cleanConfig(type, out);
    return out;
  }

  const blank = (s) => typeof s !== 'string' || s.trim() === '';

  const VALIDATORS = {
    checklist: (c) => (visible(c.entries).length ? [] : ['צ׳קליסט חייב לכלול לפחות פריט אחד']),
    select: (c) => (visible(c.options).length ? [] : ['יש להגדיר לפחות אפשרות אחת']),
    multiselect: (c) => (visible(c.options).length ? [] : ['יש להגדיר לפחות אפשרות אחת']),
    approval: (c) => (c.approvalMode === undefined || c.approvalMode === 'any' || c.approvalMode === 'all' ? [] : ['סוג האישור אינו תקין']),
    heading: (c) => (blank(c.text) ? ['יש להזין טקסט לכותרת'] : []),
    info: (c) => (blank(c.text) ? ['יש להזין טקסט להנחיה'] : []),
    text: (c) => {
      if (!c.pattern) return [];
      try { new RegExp(c.pattern); return []; } catch (e) { return ['תבנית התקינות אינה ביטוי רגולרי חוקי']; }
    },
    embed: (c) => {
      const errs = [];
      if (!blank(c.url) && !U.isWebUrl(c.url)) errs.push('כתובת המסך חייבת להתחיל ב-http:// או https://');
      if (!(Number.isInteger(c.height) && c.height >= 200 && c.height <= 1200)) errs.push('גובה המסגרת חייב להיות מספר שלם בין 200 ל-1200');
      return errs;
    },
    number: (c) => (typeof c.min === 'number' && typeof c.max === 'number' && c.min > c.max ? ['המינימום גדול מהמקסימום'] : [])
  };

  L.LIST_TYPES.forEach((t) => { VALIDATORS[t] = (c) => L.validateConfig(t, c); });

  /** @param {string} type @param {Object} config @returns {string[]} Hebrew problems that should block saving this field (empty = valid) */
  function validate(type, config) {
    const v = VALIDATORS[type];
    return v ? v(config || {}) : [];
  }

  const api = { schemaFor, parseNumber, newEntry, clean, validate };
  const VT = (root.VT = root.VT || {});
  VT.fieldConfig = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
