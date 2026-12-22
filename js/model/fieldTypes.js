// Field-type registry (FIELD_TYPES.md): per type defaults, "complete", "blocked", "filled" (approval kinds and per-position go/no-go slots), CSV text. Single place to add a type.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const L = isNode ? require('./listTypes.js') : root.VT.listTypes;
  const TEAM = isNode ? require('../core/team.js') : root.VT.team;

  const REQUIREMENTS = ['block', 'warn', 'optional'];

  /**
   * @typedef {{id?:string, def:{type:string, config?:Object, label?:string}, value?:{data?:Object, entries?:Object, na?:Object|null}}} Item
   * @typedef {{userName:(id:string)=>string, roleName:(id:string)=>string}} CsvCtx roleName names a position (the slot of a go/no-go or "all" approval field)
   */

  /** @param {Item} item @returns {{cfg:Object, data:Object, entries:Object, item:Item}} item is passed along for the dynamic list types (they read noContent and row elements) */
  function parts(item) {
    const v = item.value || {};
    return { cfg: (item.def && item.def.config) || {}, data: v.data || {}, entries: v.entries || {}, item };
  }

  const nonBlank = (s) => typeof s === 'string' && s.trim() !== '';
  const isNum = (n) => typeof n === 'number' && isFinite(n);
  const entryData = (entries, key) => (entries[key] && entries[key].data) || {};
  const labelOf = (options, id) => { const o = (options || []).find((x) => x.id === id); return o ? o.label : id; };

  function matchesPattern(pattern, text) {
    if (!pattern) return true;
    try { return new RegExp(pattern).test(text); } catch (e) { return true; }
  }

  const STATUS_TEXT = { not_started: 'לא התחיל', in_progress: 'בתהליך', blocked: 'חסום', done: 'הושלם' };
  const DECISION_TEXT = { pending: 'ממתין', approved: 'אושר', rejected: 'נדחה' };
  const VOTE_TEXT = { pending: 'ממתין', go: 'Go', no_go: 'No-Go' };
  /** A checklist's entries that are not hidden: only they are counted and exported. */
  const shownEntries = (cfg) => (cfg.entries || []).filter((e) => !e.hidden);
  const decisionOf = (entries, key) => entryData(entries, key).decision;

  /** Approval kind "any" keeps one decision in value.data; kind "all" keeps one entry per position (TEAM.slotKeys) in value.entries. */
  const isAllKind = (item) => TEAM.approvalModeOf(item) === 'all';

  /** Registry entry of a dynamic list type: complete/blocked/filled/csv delegate to listTypes (whole item in p.item). */
  function listType(label, description, type) {
    return {
      label, group: 'lists', description, hasEntries: true, defaultConfig: () => L.defaultConfig(type),
      complete: (p) => L.complete(p.item), blocked: (p) => L.blocked(p.item), filled: (p) => L.filled(p.item), csv: (p, ctx) => L.csvValue(p.item, ctx)
    };
  }

  /**
   * Registry. Per type: label (Hebrew), group, description (one Hebrew line), displayOnly, hasEntries, defaultConfig(), complete(p), blocked(p), filled(p), csv(p, ctx).
   * `p` = {cfg, data, entries} from parts(item).
   */
  const TYPES = {
    task: { label: 'משימה', group: 'tracking', description: 'משימה אחת שמסמנים כשהיא בוצעה', defaultConfig: () => ({}),
      complete: (p) => p.data.done === true, filled: (p) => p.data.done === true,
      csv: (p) => (p.data.done === true ? 'בוצע' : 'לא בוצע') },
    status: { label: 'סטטוס', group: 'tracking', description: 'מצב עבודה: לא התחיל, בתהליך, חסום או הושלם', defaultConfig: () => ({ requireNoteOnBlocked: true }),
      complete: (p) => p.data.status === 'done', blocked: (p) => p.data.status === 'blocked',
      filled: (p) => !!p.data.status && p.data.status !== 'not_started',
      csv: (p) => STATUS_TEXT[p.data.status || 'not_started'] || String(p.data.status) },
    checklist: { label: 'צ׳קליסט', group: 'tracking', description: 'רשימת פריטים שמסמנים אחד אחד', hasEntries: true, defaultConfig: () => ({ entries: [] }),
      complete: (p) => { const shown = shownEntries(p.cfg); return shown.length > 0 && shown.every((e) => entryData(p.entries, e.id).checked === true); },
      filled: (p) => shownEntries(p.cfg).some((e) => entryData(p.entries, e.id).checked === true),
      csv: (p) => shownEntries(p.cfg).map((e) => e.label + ': ' + (entryData(p.entries, e.id).checked === true ? 'כן' : 'לא')).join('; ') },
    approval: { label: 'אישור', group: 'approval', description: 'אישור של מבצע אחד, או של כל התפקידים', hasEntries: true, defaultConfig: () => ({ requireCommentOnReject: true }), // approvalMode (any|all) is set by the builder; missing = "any"
      complete: (p) => TEAM.isApproved(p.item), blocked: (p) => TEAM.isRejected(p.item),
      filled: (p) => (isAllKind(p.item)
        ? TEAM.slotKeys(p.item).some((k) => ['approved', 'rejected'].indexOf(decisionOf(p.entries, k)) !== -1)
        : p.data.decision === 'approved' || p.data.decision === 'rejected'),
      csv: (p, ctx) => (isAllKind(p.item)
        ? TEAM.slotKeys(p.item).map((k) => ctx.roleName(k) + ': ' + (DECISION_TEXT[decisionOf(p.entries, k) || 'pending'] || String(decisionOf(p.entries, k)))).join('; ')
        : (DECISION_TEXT[p.data.decision || 'pending'] || String(p.data.decision)) + (nonBlank(p.data.comment) ? ': ' + p.data.comment : '')) },
    gonogo: { label: 'Go / No-Go', group: 'approval', description: 'החלטת Go / No-Go: קול אחד לכל תפקיד בשדה', hasEntries: true, defaultConfig: () => ({ rule: 'all' }),
      // one vote slot per position of the field (TEAM.slotKeys); no valid positions = no slot = never complete
      complete: (p) => { const keys = TEAM.slotKeys(p.item); return keys.length > 0 && keys.every((k) => entryData(p.entries, k).vote === 'go'); },
      blocked: (p) => TEAM.slotKeys(p.item).some((k) => entryData(p.entries, k).vote === 'no_go'),
      filled: (p) => TEAM.slotKeys(p.item).some((k) => ['go', 'no_go'].indexOf(entryData(p.entries, k).vote) !== -1),
      csv: (p, ctx) => TEAM.slotKeys(p.item).map((k) => ctx.roleName(k) + ': ' + (VOTE_TEXT[entryData(p.entries, k).vote || 'pending'] || String(entryData(p.entries, k).vote))).join('; ') },
    text: { label: 'טקסט', group: 'data', description: 'שורת טקסט קצרה, כמו שם ענף או מספר build', defaultConfig: () => ({ placeholder: '', pattern: '' }),
      complete: (p) => nonBlank(p.data.text) && matchesPattern(p.cfg.pattern, p.data.text), filled: (p) => nonBlank(p.data.text),
      csv: (p) => p.data.text || '' },
    textarea: { label: 'טקסט ארוך', group: 'data', description: 'טקסט חופשי ארוך והערות', defaultConfig: () => ({ rows: 4 }),
      complete: (p) => nonBlank(p.data.text), filled: (p) => nonBlank(p.data.text), csv: (p) => p.data.text || '' },
    number: { label: 'מספר', group: 'data', description: 'מספר עם טווח, יחידה וערך נדרש', defaultConfig: () => ({ min: null, max: null, unit: '', mustEqual: null }),
      complete: (p) => {
        const n = p.data.number;
        if (!isNum(n)) return false;
        if (isNum(p.cfg.min) && n < p.cfg.min) return false;
        if (isNum(p.cfg.max) && n > p.cfg.max) return false;
        if (isNum(p.cfg.mustEqual) && n !== p.cfg.mustEqual) return false;
        return true;
      },
      filled: (p) => isNum(p.data.number),
      csv: (p) => (isNum(p.data.number) ? String(p.data.number) + (p.cfg.unit ? ' ' + p.cfg.unit : '') : '') },
    date: { label: 'תאריך', group: 'data', description: 'תאריך אחד', defaultConfig: () => ({}),
      complete: (p) => nonBlank(p.data.date), filled: (p) => nonBlank(p.data.date), csv: (p) => p.data.date || '' },
    datetime: { label: 'תאריך ושעה', group: 'data', description: 'תאריך ושעה', defaultConfig: () => ({}),
      complete: (p) => nonBlank(p.data.datetime), filled: (p) => nonBlank(p.data.datetime), csv: (p) => p.data.datetime || '' },
    select: { label: 'בחירה', group: 'data', description: 'בחירה של אפשרות אחת מרשימה', defaultConfig: () => ({ options: [], doneOptions: [] }),
      complete: (p) => nonBlank(p.data.selected) && (!(p.cfg.doneOptions || []).length || p.cfg.doneOptions.indexOf(p.data.selected) !== -1),
      filled: (p) => nonBlank(p.data.selected), csv: (p) => (p.data.selected ? labelOf(p.cfg.options, p.data.selected) : '') },
    multiselect: { label: 'בחירה מרובה', group: 'data', description: 'בחירה של כמה אפשרויות מרשימה', defaultConfig: () => ({ options: [], min: 1 }),
      complete: (p) => (p.data.selected || []).length >= (isNum(p.cfg.min) ? p.cfg.min : 1) && (p.data.selected || []).length > 0,
      filled: (p) => (p.data.selected || []).length > 0, csv: (p) => (p.data.selected || []).map((id) => labelOf(p.cfg.options, id)).join('; ') },
    person: { label: 'אחראי', group: 'data', description: 'משתמש אחראי, אפשר להגביל לתפקיד', defaultConfig: () => ({ role: null }),
      complete: (p) => nonBlank(p.data.userId), filled: (p) => nonBlank(p.data.userId), csv: (p, ctx) => (p.data.userId ? ctx.userName(p.data.userId) : '') },
    link: { label: 'קישור', group: 'data', description: 'קישור לאתר או נתיב בכונן', defaultConfig: () => ({}),
      complete: (p) => nonBlank(p.data.url), filled: (p) => nonBlank(p.data.url),
      csv: (p) => (nonBlank(p.data.label) ? p.data.label + ' (' + p.data.url + ')' : p.data.url || '') },
    testResults: { label: 'תוצאות בדיקות', group: 'data', description: 'תוצאות בדיקות: עברו, נכשלו וחסומים', defaultConfig: () => ({ maxFailed: 0 }),
      complete: (p) => isNum(p.data.total) && p.data.total > 0 && (p.data.failed || 0) <= (isNum(p.cfg.maxFailed) ? p.cfg.maxFailed : 0),
      filled: (p) => isNum(p.data.total) && p.data.total > 0,
      csv: (p) => (isNum(p.data.total) ? 'עברו ' + (p.data.passed || 0) + ', נכשלו ' + (p.data.failed || 0) + ', חסומים ' + (p.data.blocked || 0) + ', סה"כ ' + p.data.total : '') },
    // dynamic list types: one engine in listTypes.js; the registry only delegates
    list_table: listType('טבלה דינמית', 'טבלה עם עמודות שהבונה מגדיר, והממלא מוסיף שורות', 'list_table'),
    list_checklist: listType('צ׳קליסט דינמי', 'צ׳קליסט שהממלא מוסיף לו פריטים בזמן העבודה', 'list_checklist'),
    list_links: listType('רשימת קישורים', 'קישורים וטיקטים שהממלא מוסיף', 'list_links'),
    list_text: listType('רשימת טקסט', 'רשימה חופשית של שורות טקסט', 'list_text'),
    list_tasks: listType('רשימת משימות', 'משימות עם אחראי ותאריך, שמופיעות ב"המשימות שלי"', 'list_tasks'),
    list_runbook: listType('שלבי פריסה', 'צעדי פריסה לפי סדר, עם מבצע, זמנים ו־rollback', 'list_runbook'),
    list_kv: listType('מפתח וערך', 'זוגות של מפתח וערך, כמו הגדרות או גרסאות', 'list_kv'),
    list_risks: listType('סיכונים ובעיות', 'סיכונים עם חומרה; סיכון פתוח בחומרה גבוהה חוסם', 'list_risks'),
    heading: { label: 'כותרת', group: 'display', description: 'כותרת משנה שמחלקת את השלב לקבוצות', displayOnly: true, defaultConfig: () => ({ text: '' }) },
    info: { label: 'הנחיה', group: 'display', description: 'הנחיה או אזהרה למי שממלא את הטופס', displayOnly: true, defaultConfig: () => ({ text: '', tone: 'info' }) }
  };

  /** @param {string} type @returns {boolean} */
  const isKnown = (type) => Object.prototype.hasOwnProperty.call(TYPES, type);
  /** @param {string} type @returns {boolean} true for heading/info (no value, never counted) */
  const isDisplayOnly = (type) => isKnown(type) && !!TYPES[type].displayOnly;
  /** @param {string} type @returns {boolean} true for types whose value has per-key entries (checklist, gonogo, approval of kind "all") */
  const hasEntries = (type) => isKnown(type) && !!TYPES[type].hasEntries;

  /** @param {Item} item @returns {boolean} type-level "complete" (NA is handled by compute.isItemComplete) */
  function isComplete(item) {
    const t = TYPES[item.def.type];
    return !!t && !t.displayOnly && !!t.complete(parts(item));
  }

  /** @param {Item} item @returns {string} Hebrew reason a typed number/text value is kept but does not complete the field (range, mustEqual, pattern); '' when fine or empty. Same rules as the types' `complete`. */
  function valueProblem(item) {
    const p = parts(item);
    const type = item.def.type;
    if (type === 'text') return nonBlank(p.data.text) && !matchesPattern(p.cfg.pattern, p.data.text) ? 'הטקסט לא תואם לתבנית הנדרשת' : '';
    if (type !== 'number' || !isNum(p.data.number)) return '';
    const n = p.data.number;
    const { min, max, mustEqual } = p.cfg;
    if (isNum(mustEqual) && n !== mustEqual) return 'הערך חייב להיות ' + mustEqual;
    if (isNum(min) && isNum(max) && (n < min || n > max)) return 'הערך מחוץ לטווח ' + min + '–' + max + ', ולכן השדה לא הושלם';
    if (isNum(min) && n < min) return 'הערך קטן מהמינימום ' + min + ', ולכן השדה לא הושלם';
    if (isNum(max) && n > max) return 'הערך גדול מהמקסימום ' + max + ', ולכן השדה לא הושלם';
    return '';
  }

  /** @param {Item} item @returns {boolean} rejected approval, blocked status, or any no_go vote */
  function isBlocked(item) {
    const t = TYPES[item.def.type];
    return !!t && !t.displayOnly && !!t.blocked && !!t.blocked(parts(item));
  }

  /** @param {Item} item @returns {boolean} true if anything meaningful was entered */
  function isFilled(item) {
    const t = TYPES[item.def.type];
    return !!t && !t.displayOnly && !!t.filled(parts(item));
  }

  /** @param {Item} item @param {CsvCtx} ctx @returns {string} the value rendered as text for CSV export (empty for display-only) */
  function csvValue(item, ctx) {
    const t = TYPES[item.def.type];
    return t && !t.displayOnly ? String(t.csv(parts(item), ctx)) : '';
  }

  /** @param {string} type @returns {Object} fresh default config for the type */
  function defaultConfig(type) {
    return isKnown(type) ? TYPES[type].defaultConfig() : {};
  }

  /** @param {{type:string, requirement?:string}} def @returns {{ok:boolean, errors:string[]}} */
  function validateDef(def) {
    const errors = [];
    if (!isKnown(def.type)) errors.push('unknown type: ' + def.type);
    if (def.requirement !== undefined && REQUIREMENTS.indexOf(def.requirement) === -1) errors.push('bad requirement: ' + def.requirement);
    return { ok: errors.length === 0, errors };
  }

  /** @returns {{id:string,label:string,group:string,description:string}[]} catalog for the field-type picker (description = one Hebrew line for a type palette) */
  function catalog() {
    return Object.keys(TYPES).map((id) => ({ id, label: TYPES[id].label, group: TYPES[id].group, description: TYPES[id].description }));
  }

  /** @param {string} type @returns {boolean} true for the eight dynamic list types (rows added by the filler) */
  const isList = (type) => L.isList(type);

  /** @param {Item} item @returns {{closed:number,total:number}|null} closed/total counted rows of a list field with row status; null otherwise */
  const rowProgress = (item) => (item && item.def && L.isList(item.def.type) ? L.rowProgress(item) : null);

  const api = { STATUS_TEXT, DECISION_TEXT, VOTE_TEXT, REQUIREMENTS, isList, rowProgress, isKnown, isDisplayOnly, hasEntries, isComplete, valueProblem, isBlocked, isFilled, csvValue, defaultConfig, validateDef, catalog };
  const VT = (root.VT = root.VT || {});
  VT.fieldTypes = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
