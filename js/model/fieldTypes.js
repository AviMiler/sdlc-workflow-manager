// Field-type registry (FIELD_TYPES.md): per type defaults, "complete", "blocked", "filled", approval role check, CSV text. Single place to add a type.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const L = isNode ? require('./listTypes.js') : root.VT.listTypes;
  const AL = isNode ? require('../core/accessLists.js') : root.VT.accessLists;

  const REQUIREMENTS = ['block', 'warn', 'optional'];

  /**
   * @typedef {{id?:string, def:{type:string, config?:Object, label?:string}, value?:{data?:Object, entries?:Object, na?:Object|null}}} Item
   * @typedef {{userName:(id:string)=>string, roleName:(id:string)=>string}} CsvCtx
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

  /** @param {string} key a vote key @param {CsvCtx} ctx @returns {string} the name of the user or position a vote slot stands for */
  function voteLabel(key, ctx) {
    const e = AL.parseVoteKey(key);
    return e.kind === 'user' ? ctx.userName(e.id) : ctx.roleName(e.id);
  }

  const STATUS_TEXT = { not_started: 'לא התחיל', in_progress: 'בתהליך', blocked: 'חסום', done: 'הושלם' };
  const DECISION_TEXT = { pending: 'ממתין', approved: 'אושר', rejected: 'נדחה' };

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
      complete: (p) => { const shown = (p.cfg.entries || []).filter((e) => !e.hidden); return shown.length > 0 && shown.every((e) => entryData(p.entries, e.id).checked === true); },
      filled: (p) => Object.keys(p.entries).some((k) => entryData(p.entries, k).checked === true),
      csv: (p) => (p.cfg.entries || []).map((e) => e.label + ': ' + (entryData(p.entries, e.id).checked === true ? 'כן' : 'לא')).join('; ') },
    approval: { label: 'אישור', group: 'approval', description: 'אישור או דחייה של מאשר מוגדר (משתמש או תפקיד)', defaultConfig: () => ({ requireCommentOnReject: true }),
      complete: (p) => p.data.decision === 'approved', blocked: (p) => p.data.decision === 'rejected',
      filled: (p) => p.data.decision === 'approved' || p.data.decision === 'rejected',
      csv: (p) => (DECISION_TEXT[p.data.decision || 'pending'] || String(p.data.decision)) + (nonBlank(p.data.comment) ? ': ' + p.data.comment : '') },
    gonogo: { label: 'Go / No-Go', group: 'approval', description: 'החלטת Go / No-Go של כמה מאשרים (משתמשים או תפקידים)', hasEntries: true, defaultConfig: () => ({ rule: 'all' }),
      // one vote slot per approvers row (AL.voteKeys); no approvers = no slot = never complete (owner decision D3)
      complete: (p) => { const keys = AL.voteKeys(p.item); return keys.length > 0 && keys.every((k) => entryData(p.entries, k).vote === 'go'); },
      blocked: (p) => AL.voteKeys(p.item).some((k) => entryData(p.entries, k).vote === 'no_go'),
      filled: (p) => AL.voteKeys(p.item).some((k) => ['go', 'no_go'].indexOf(entryData(p.entries, k).vote) !== -1),
      csv: (p, ctx) => AL.voteKeys(p.item).map((k) => voteLabel(k, ctx) + ': ' + (entryData(p.entries, k).vote || 'pending')).join('; ') },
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
    info: { label: 'הנחיה', group: 'display', description: 'הנחיה או אזהרה למי שממלא את הטופס', displayOnly: true, defaultConfig: () => ({ text: '', tone: 'info' }) },
    embed: { label: 'מסך מוטמע', group: 'display', description: 'מסך של מערכת אחרת בתוך הטופס, עם מסך מלא ופתיחה בחלון חדש', displayOnly: true, defaultConfig: () => ({ url: '', height: 480 }) }
  };

  /** @param {string} type @returns {boolean} */
  const isKnown = (type) => Object.prototype.hasOwnProperty.call(TYPES, type);
  /** @param {string} type @returns {boolean} true for heading/info/embed (no value, never counted) */
  const isDisplayOnly = (type) => isKnown(type) && !!TYPES[type].displayOnly;
  /** @param {string} type @returns {boolean} true for types whose value has per-key entries (checklist, gonogo) */
  const hasEntries = (type) => isKnown(type) && !!TYPES[type].hasEntries;

  /** @param {Item} item @returns {boolean} type-level "complete" (NA is handled by compute.isItemComplete) */
  function isComplete(item) {
    const t = TYPES[item.def.type];
    return !!t && !t.displayOnly && !!t.complete(parts(item));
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

  /**
   * Approvers check for approval-like fields (design 3.2): the user is named in, or holds a position of, the field's approvers list; an empty list means nobody (owner decision D3).
   * Go/no-go: the vote key must be a slot of that list and belong to this user (their own "u-<id>" slot, or a position they hold). Other types have no restriction.
   * @param {Item} item
   * @param {{id?:string, positions?:string[], roles?:string[]}|null} user
   * @param {string} [entryKey] vote key of the gonogo slot being voted (see AL.voteKey)
   * @returns {boolean}
   */
  function canDecide(item, user, entryKey) {
    const type = item.def.type;
    if (type !== 'approval' && type !== 'gonogo') return true;
    if (!user) return false;
    const approvers = AL.accessOf(item).approvers;
    if (type === 'approval') return AL.matches(user, approvers);
    if (!entryKey || !AL.isVoteKeyFor(approvers, entryKey)) return false;
    return AL.matches(user, [AL.parseVoteKey(entryKey)]);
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

  const api = { REQUIREMENTS, isList, rowProgress, isKnown, isDisplayOnly, hasEntries, isComplete, isBlocked, isFilled, canDecide, csvValue, defaultConfig, validateDef, catalog };
  const VT = (root.VT = root.VT || {});
  VT.fieldTypes = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
