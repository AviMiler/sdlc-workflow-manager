// Pure display helpers (no DOM): Hebrew relative time, date-time text, readable element content, human labels for dirty paths, a stable tone index for avatar / system colours, and the dashboard's date wording (day difference, short date, relative due text and how long ago a date was).
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const P = isNode ? require('../core/paths.js') : root.VT.paths;
  const C = isNode ? require('../model/compute.js') : root.VT.compute;
  const L = isNode ? require('../model/listTypes.js') : root.VT.listTypes;
  const SL = isNode ? require('../model/sideLists.js') : root.VT.sideLists;
  const FT = isNode ? require('../model/fieldTypes.js') : root.VT.fieldTypes;

  const MIN = 60000;
  const HOUR = 60 * MIN;
  const DAY = 24 * HOUR;
  const pad = (n) => (n < 10 ? '0' : '') + n;

  /** @param {*} iso @returns {Date|null} null when not a valid date */
  function toDate(iso) {
    if (!iso) return null;
    const d = new Date(iso);
    return isNaN(d.getTime()) ? null : d;
  }

  /** @param {string} iso @returns {string} local "dd/mm/yyyy" ('' for invalid input) */
  function formatDate(iso) {
    const d = toDate(iso);
    return d ? pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear() : '';
  }

  /** @param {string} iso @returns {string} local "dd/mm/yyyy hh:mm" ('' for invalid input) */
  function formatDateTime(iso) {
    const d = toDate(iso);
    return d ? formatDate(iso) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) : '';
  }

  function unitText(n, one, two, many) {
    return n === 1 ? 'לפני ' + one : n === 2 && two ? 'לפני ' + two : 'לפני ' + n + ' ' + many;
  }

  /**
   * "לפני 5 דקות" style text; dates older than 30 days fall back to dd/mm/yyyy.
   * @param {string} iso @param {string|number|Date} [now] defaults to the current time
   * @returns {string} '' for invalid input
   */
  function relativeTime(iso, now) {
    const d = toDate(iso);
    if (!d) return '';
    const diff = (now === undefined ? Date.now() : new Date(now).getTime()) - d.getTime();
    if (diff < MIN) return 'הרגע';
    if (diff < HOUR) return unitText(Math.floor(diff / MIN), 'דקה', null, 'דקות');
    if (diff < DAY) return unitText(Math.floor(diff / HOUR), 'שעה', 'שעתיים', 'שעות');
    if (diff < 30 * DAY) return unitText(Math.floor(diff / DAY), 'יום', 'יומיים', 'ימים');
    return formatDate(iso);
  }

  const KEY_LABELS = {
    done: 'בוצע', status: 'סטטוס', decision: 'החלטה', comment: 'הערה', text: 'טקסט', number: 'מספר', date: 'תאריך', datetime: 'תאריך ושעה',
    selected: 'נבחר', url: 'קישור', label: 'תווית', vote: 'הצבעה', checked: 'סומן', userId: 'משתמש', passed: 'עברו', failed: 'נכשלו',
    blocked: 'חסומים', total: 'סה"כ', dueDate: 'תאריך יעד', targetDate: 'תאריך יעד', assignee: 'אחראי', title: 'כותרת', hidden: 'מוסתר', requirement: 'דרישה',
    order: 'סדר', name: 'שם', roles: 'תפקידים', list: 'רשימה', type: 'סוג', allowNA: 'לא רלוונטי מותר', ownerRole: 'תפקיד אחראי',
    description: 'תיאור', help: 'הסבר', config: 'הגדרות', dependsOn: 'תלויות', releaseGate: 'שער שחרור', requireNoteOnOverride: 'הערה בדריסה',
    stageId: 'שלב',
    cells: 'תאים', key: 'מפתח', value: 'ערך', seq: 'מס׳', step: 'צעד', performer: 'מבצע', plannedTime: 'זמן מתוכנן', actualTime: 'זמן בפועל',
    severity: 'חומרה', owner: 'בעלים', rollback: 'Rollback', noContent: 'אין תוכן', performers: 'מבצעים', itemId: 'שדה', approvalMode: 'סוג אישור',
    entries: 'פריטים', options: 'אפשרויות', columns: 'עמודות', kind: 'סוג', rule: 'כלל', reason: 'סיבה', id: 'מזהה'
  };

  function isEmpty(v) {
    return v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0) || (typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 0);
  }

  /** Nesting depth past which a value is summarised instead of spelled out (hand-edited or deeply nested data must not flood the dialog). */
  const MAX_DEPTH = 3;

  /**
   * Readable text for any stored value, never raw JSON: a link {url,label} as "label — url", a named object by its name, any other object as "label: value; …" (Hebrew key labels, empty parts skipped), arrays joined by ", ".
   * @param {*} v @param {number} [depth] @returns {string}
   */
  function formatValue(v, depth) {
    const d = depth || 0;
    if (typeof v === 'boolean') return v ? 'כן' : 'לא';
    if (v === null || v === undefined) return '';
    if (Array.isArray(v)) return v.map((x) => formatValue(x, d + 1)).filter((x) => x !== '').join(', ');
    if (typeof v === 'object') {
      if (typeof v.url === 'string' && Object.keys(v).every((k) => k === 'url' || k === 'label')) return v.label && String(v.label).trim() ? v.label + ' — ' + v.url : v.url;
      const named = v.name || v.label || v.title;
      if (typeof named === 'string' && named.trim()) return named;
      if (d >= MAX_DEPTH) return '…';
      return Object.keys(v).filter((k) => !isEmpty(v[k])).map((k) => (KEY_LABELS[k] || k) + ': ' + formatValue(v[k], d + 1)).join('; ');
    }
    return String(v);
  }

  const CODE_TABLES = { status: FT.STATUS_TEXT, decision: FT.DECISION_TEXT, vote: FT.VOTE_TEXT };
  const CODED_KINDS = ['select', 'enum', 'person'];
  const optionLabel = (options, id) => { const o = (options || []).find((x) => x.id === id); return o ? o.label : id; };

  /**
   * Display text of one stored value under its data key: option ids by the field's options, user ids by name, status / decision / vote codes by the same labels the form shows, list-row enum / person cells by their column.
   * Anything without a known label (unknown or legacy code, no context) falls back to the plain formatValue text, never blank.
   * @param {string} k data key @param {*} v @param {Object} [ctx] see contentContext @returns {string}
   */
  function valueText(k, v, ctx) {
    const c = ctx || {};
    const col = c.columns && c.columns[k];
    if (col && CODED_KINDS.indexOf(col.kind) !== -1 && typeof v === 'string') return L.cellText(col, v, c) || v;
    if (Array.isArray(v) && k === 'selected') return v.map((x) => valueText(k, x, c)).join(', ');
    if (typeof v !== 'string') return formatValue(v);
    if (k === 'selected' && c.cfg) return optionLabel(c.cfg.options, v);
    if (k === 'userId' && c.userName) return c.userName(v) || v;
    const table = !col && CODE_TABLES[k];
    return table && Object.prototype.hasOwnProperty.call(table, v) ? table[v] : formatValue(v);
  }

  /** A table row's cells as "column: value; …" by column label (cells of an unknown column keep their id). */
  function cellsText(cells, ctx) {
    return Object.keys(cells).filter((id) => !isEmpty(cells[id])).map((id) => {
      const col = ctx.columns[id];
      return (col ? col.label : id) + ': ' + (col && CODED_KINDS.indexOf(col.kind) !== -1 && typeof cells[id] === 'string' ? L.cellText(col, cells[id], ctx) || cells[id] : formatValue(cells[id], 1));
    }).join('; ');
  }

  function linesOf(content, ctx) {
    const lines = [];
    const isScreen = 'hidden' in content && 'order' in content && 'name' in content && ('url' in content || ('type' in content && 'config' in content)); // a linked screen or a side list: hidden/order are bookkeeping
    const isRow = isScreen || ('hidden' in content && 'order' in content && 'data' in content); // a dynamic list row: hidden/order are bookkeeping, not content
    Object.keys(content).forEach((k) => {
      const v = content[k];
      if (k === 'na') { if (v) lines.push('לא רלוונטי: ' + (v.reason || '')); return; }
      if (k === 'noContent') { if (v) lines.push('אין תוכן: ' + (v.reason || '')); return; }
      if (isRow && k === 'order') return;
      if (isScreen && 'type' in content && k === 'owner') return; // the owner of a personal side list is a raw user id: not content to compare
      if (isRow && k === 'hidden') { if (v === true) lines.push(isScreen ? 'הוסתר' : 'הוסרה'); return; }
      if (k === 'data' && v && typeof v === 'object') { lines.push.apply(lines, linesOf(v, ctx)); return; }
      if (k === 'cells' && ctx && ctx.columns && v && typeof v === 'object' && !Array.isArray(v) && !isEmpty(v)) { lines.push('תאים: ' + cellsText(v, ctx)); return; }
      if (!isEmpty(v)) lines.push((KEY_LABELS[k] || k) + ': ' + (isScreen ? formatValue(v) : valueText(k, v, ctx)));
    });
    return lines;
  }

  /**
   * Lookups that let describeContent show labels instead of stored codes for the element at a dirty path.
   * @param {Object} doc the document the path belongs to @param {string} path
   * @returns {{cfg?:Object, columns?:Object, userName:(id:string)=>string, loneValue?:(v:string)=>string}} cfg = the field's config (option labels), columns = a list field's columns by key, userName = user id to name (the app's user list, else the id), loneValue = label of a lone {value} (the version status)
   */
  function contentContext(doc, path) {
    const ui = (root.VT && root.VT.ui) || {};
    const vo = ui.versionOptions;
    const ctx = { userName: ui.app && vo ? (id) => vo.userName(ui.app.ctx, id) : (id) => id };
    let p;
    try { p = P.parsePath(path); } catch (e) { return ctx; }
    if (p.kind === 'meta' && p.field === 'status' && vo) ctx.loneValue = vo.statusLabel;
    if (p.kind === 'itemValue' || p.kind === 'entry') {
      const f = doc && doc.stages ? P.findItem(doc, p.itemId) : null;
      if (f) {
        ctx.cfg = f.item.def.config || {};
        if (L.isList(f.item.def.type)) { ctx.columns = {}; L.columnsFor(f.item.def.type, ctx.cfg, { includeHidden: true }).forEach((c) => { ctx.columns[c.key] = c; }); }
      }
    }
    return ctx;
  }

  /**
   * Readable text for an element's content (what a conflict dialog shows as "mine" / "theirs").
   * @param {Object|undefined} content element content without metadata @param {Object} [ctx] from contentContext: lets stored codes show as the labels the form uses
   * @returns {string} one "label: value" line per non-empty field; a lone {value} is shown plainly
   */
  function describeContent(content, ctx) {
    if (content === undefined) return '(לא קיים)';
    if (content === null) return '(נמחק)'; // "mine" of a template deletion
    if (typeof content !== 'object') return String(content);
    const keys = Object.keys(content);
    if (keys.length === 1 && keys[0] === 'value') {
      if (isEmpty(content.value)) return '(ריק)';
      return ctx && ctx.loneValue && typeof content.value === 'string' ? ctx.loneValue(content.value) : formatValue(content.value);
    }
    const lines = linesOf(content, ctx);
    return lines.length ? lines.join('\n') : '(ריק)';
  }

  const META_LABELS = {
    name: 'שם', versionNumber: 'מספר גירסה', productId: 'מערכת', tags: 'תגיות', plannedRelease: 'תאריך שחרור מתוכנן',
    releaseManager: 'מנהל שחרור', jiraLink: 'קישור Jira', notes: 'הערות', status: 'סטטוס'
  };
  const LIST_LABELS = { products: 'מערכות', tags: 'תגיות', roles: 'תפקידים', positions: 'תפקידים', enforcement: 'אכיפת הרשאות', archiveAfterDays: 'ימים עד ארכוב', refreshSeconds: 'שניות רענון', exportFolder: 'תיקיית ייצוא', backupFolder: 'תיקיית גיבוי', versionManagerGrants: 'הרשאות מנהל גירסה', statuses: 'סטטוסים של הרכיב' };

  /** @param {string} id a cmp_ id @returns {string} "רכיב "<name>"" from the library the page last loaded (js/ui/componentLibrary.js, read at call time), else "רכיב" */
  function componentText(id) {
    const lib = root.VT && root.VT.ui && root.VT.ui.componentLibrary;
    const name = lib ? lib.nameOf(id) : '';
    return name ? 'רכיב "' + name + '"' : 'רכיב';
  }

  function itemPathLabel(doc, p, path) {
    const f = P.findItem(doc, p.itemId);
    if (!f) return path;
    const base = f.stage.def.title + ' › ' + f.item.def.label;
    if (p.kind === 'itemDef') return base + ' (הגדרה)';
    if (p.kind === 'itemValue') return base + ' (ערך)';
    if (p.kind === 'itemAccess') return base + ' (מבצעי השדה)';
    if (p.kind === 'entry') {
      const listed = L.isList(f.item.def.type) && f.item.value && f.item.value.entries && f.item.value.entries[p.key];
      return listed ? base + ' (שורה: ' + L.rowTitle(f.item, p.key) + ')' : base + ' (ערך: ' + p.key + ')';
    }
    return base;
  }

  /**
   * Human label for a dirty path, for conflict and error messages.
   * @param {Object} doc document the path belongs to @param {string} path @param {string} [viewer] the signed-in user's id: a personal side list of ANOTHER user is not named (its id is shown instead)
   * @returns {string} Hebrew label; the raw path when it cannot be resolved
   */
  function pathLabel(doc, path, viewer) {
    let p;
    try { p = P.parsePath(path); } catch (e) { return path; }
    if (p.kind === 'meta') return 'פרט גירסה: ' + (META_LABELS[p.field] || p.field);
    if (p.kind === 'rules') return 'כללי אכיפה';
    if (p.kind === 'riskRule') return 'כלל סיכון';
    if (p.kind === 'templateDef') return doc && /^cmp_/.test(String(doc.id || '')) ? 'הגדרות רכיב' : 'הגדרות תבנית';
    if (p.kind === 'component') return componentText(p.key) + (doc && doc.stages ? ' ברשימת הרכיבים' : '');
    if (p.kind === 'cmpRecord') return componentText(p.componentId) + ': שורה בטבלה';
    if (p.kind === 'cmpField' || p.kind === 'cmpFieldEntry') return componentText(p.componentId) + ': שדה';
    if (p.kind === 'block') { const b = doc && doc.blocks && doc.blocks[p.key]; return 'בלוק: ' + ((b && b.title) || p.key); }
    if (p.kind === 'list' && p.name === 'roles' && doc && doc.enforcement !== undefined) return 'רולים'; // the permissions file's roles, not the settings positions
    if (p.kind === 'list' || p.kind === 'scalar') return LIST_LABELS[p.name];
    if (p.kind === 'team') return 'שיבוץ בצוות: ' + p.key.replace(':', ' / ');
    if (p.kind === 'manager') return 'מנהל גירסה: ' + p.key;
    if (p.kind === 'owner') return 'אחראי מערכת: ' + p.key;
    if (p.kind === 'lead') return 'ראש צוות: ' + p.key;
    if (p.kind === 'membership') return 'חברות במערכת: ' + p.key;
    if (p.kind === 'positionRole') return 'רולים של תפקיד: ' + p.key;
    if (p.kind === 'sideList' || p.kind === 'sideEntry') {
      const sl = SL.list(doc, { includeHidden: true, viewer }).find((x) => x.id === p.listId);
      const base = 'רשימת צד: ' + (sl && sl.name ? sl.name : p.listId);
      if (p.kind === 'sideList') return base;
      return base + ' (שורה: ' + (sl && sl.el.entries && sl.el.entries[p.key] ? L.rowTitle(SL.asItem(sl), p.key) : p.key) + ')';
    }
    if (p.kind === 'screen') { const sc = doc.linkedScreens && doc.linkedScreens[p.screenId]; return 'מסך מקושר: ' + ((sc && sc.name) || p.screenId); }
    if (p.kind === 'user') { const u = doc.users && doc.users[p.userId]; return u ? 'משתמש: ' + u.name : path; }
    if (p.kind === 'stage' || p.kind === 'stageDef' || p.kind === 'stageAccess') {
      const s = P.findStage(doc, p.stageId);
      return s ? 'שלב: ' + s.def.title + (p.kind === 'stageDef' ? ' (הגדרה)' : p.kind === 'stageAccess' ? ' (אחראים)' : '') : path;
    }
    return itemPathLabel(doc, p, path);
  }

  /** @param {string} id any id (user, system) @param {number} n number of tones @returns {number} stable index 0..n-1 for the id (31-multiplier string hash; 0 for an empty or missing id), used to pick an avatar / system colour */
  function toneIndex(id, n) {
    let hash = 0;
    String(id === undefined || id === null ? '' : id).split('').forEach((c) => { hash = (hash * 31 + c.charCodeAt(0)) >>> 0; });
    return hash % n;
  }

  const MONTHS = ['ינו׳', 'פבר׳', 'מרץ', 'אפר׳', 'מאי', 'יוני', 'יולי', 'אוג׳', 'ספט׳', 'אוק׳', 'נוב׳', 'דצמ׳'];
  const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
  const dayDiff = C.dayDiff;

  /** @param {string} ymd "YYYY-MM-DD" @returns {string} "3 דצמ׳" ('' for anything else) */
  const shortDate = (ymd) => (YMD_RE.test(ymd || '') ? +ymd.slice(8) + ' ' + MONTHS[+ymd.slice(5, 7) - 1] : '');

  /**
   * Relative wording of a planned date: "איחור של יום / N ימים", "היום", "מחר", "בעוד יומיים", "בעוד N ימים" (to 13), "בעוד N שבועות" (to 27), "בעוד כחודש" (to 44), "בעוד N חודשים".
   * @param {string} planned "YYYY-MM-DD" @param {string} today "YYYY-MM-DD" @returns {string} '' when either date is not a valid "YYYY-MM-DD"
   */
  function dueText(planned, today) {
    if (!YMD_RE.test(planned || '') || !YMD_RE.test(today || '')) return '';
    const d = dayDiff(planned, today);
    if (d < 0) return d === -1 ? 'איחור של יום' : 'איחור של ' + -d + ' ימים';
    if (d === 0) return 'היום';
    if (d === 1) return 'מחר';
    if (d === 2) return 'בעוד יומיים';
    if (d < 14) return 'בעוד ' + d + ' ימים';
    if (d < 28) return 'בעוד ' + Math.round(d / 7) + ' שבועות';
    if (d < 45) return 'בעוד כחודש';
    return 'בעוד ' + Math.round(d / 30) + ' חודשים';
  }

  /** @param {string} status stored version status @param {string} planned "YYYY-MM-DD" @param {string} today "YYYY-MM-DD" @returns {string} dueText, but nothing for a passed date of an on-hold version (it is not late) */
  const versionDueText = (status, planned, today) => (C.isOnHold(status) && planned < today ? '' : dueText(planned, today));

  /**
   * Wording for how long ago a past date was: "היום", "אתמול", "לפני N ימים" (to 13), "לפני N שבועות" (to 59 days), "לפני N חודשים", "לפני שנה / N שנים".
   * @param {string} date "YYYY-MM-DD" @param {string} today "YYYY-MM-DD" @returns {string} '' for a future date or when either is not a valid "YYYY-MM-DD"
   */
  function agoText(date, today) {
    if (!YMD_RE.test(date || '') || !YMD_RE.test(today || '')) return '';
    const d = dayDiff(today, date);
    if (d < 0) return '';
    if (d === 0) return 'היום';
    if (d === 1) return 'אתמול';
    if (d < 14) return 'לפני ' + d + ' ימים';
    if (d < 60) return 'לפני ' + Math.round(d / 7) + ' שבועות';
    if (d < 365) return 'לפני ' + Math.round(d / 30) + ' חודשים';
    const y = Math.floor(d / 365);
    return y === 1 ? 'לפני שנה' : 'לפני ' + y + ' שנים';
  }

  /** @param {number} n @param {string} one the whole singular phrase @param {string} many the plural noun @returns {string} "1 X" is never written */
  const countText = (n, one, many) => (n === 1 ? one : n + ' ' + many);

  /** English error texts (the server's, the transport's, the JSON reader's) and file states, and what the user reads instead. The server keeps its English texts: the MCP client reads them too. */
  const KNOWN_ERRORS = [
    [/^JSON parse failed/, 'תוכן הקובץ אינו JSON תקין'],
    [/^File is not a JSON object/, 'תוכן הקובץ אינו תקין'],
    [/^The server did not answer|^Failed to fetch|abort/i, 'השרת לא ענה'],
    [/^Unexpected answer from the server/, 'התקבלה תשובה לא צפויה מהשרת'],
    [/^HTTP (\d+)/, 'התקבלה תשובה לא צפויה מהשרת (קוד $1)'],
    [/^Write failed/, 'כתיבת הקובץ נכשלה'],
    [/^Verification failed: another write/, 'שמירה אחרת דרסה את השינוי בזמן הכתיבה'],
    [/^Verification failed/, 'הקובץ שנכתב אינו תואם למה שנשמר'],
    [/^(Permission denied|Not allowed)/, 'אין לך הרשאה לבצע את הפעולה'],
    [/^Refused:/, 'השרת דחה את הפעולה'],
    [/^missing$/, 'הקובץ לא נמצא'],
    [/^unreadable$/, 'לא ניתן לקרוא את הקובץ']
  ];

  /** @param {string} text @returns {string|null} Hebrew for a known English error; the text itself when it is empty or already Hebrew; else null */
  function knownError(text) {
    const hit = KNOWN_ERRORS.find((k) => k[0].test(text));
    if (hit) { const m = hit[0].exec(text); return hit[1].replace('$1', m[1] || ''); }
    return !text || /[א-ת]/.test(text) ? text : null;
  }

  /** @param {string} [error] the error of an operation (save, create, delete, a thrown message) @returns {string} Hebrew; '' for none */
  function errorText(error) {
    const text = String(error || '');
    const known = knownError(text);
    return known === null ? 'אירעה שגיאה טכנית' : known;
  }

  /** @param {string} [error] why a file could not be read or is not usable @returns {string} Hebrew; '' for none */
  function fileError(error) {
    const text = String(error || '');
    const known = knownError(text);
    return known === null ? 'תוכן הקובץ אינו תקין' : known;
  }

  const api = { countText, knownError, errorText, fileError, formatDate, formatDateTime, relativeTime, describeContent, contentContext, pathLabel, toneIndex, dayDiff, shortDate, dueText, versionDueText, agoText };
  const VT = (root.VT = root.VT || {});
  VT.format = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
