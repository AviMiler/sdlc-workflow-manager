// CSV export (SPEC §5.9): cell escaping with formula guard, UTF-8 BOM, per-version rows (one per field, the details group first, then one per side list), dashboard rows.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const E = isNode ? require('../core/elements.js') : root.VT.elements;
  const F = isNode ? require('./fieldTypes.js') : root.VT.fieldTypes;
  const C = isNode ? require('./compute.js') : root.VT.compute;
  const IDS = isNode ? require('../core/ids.js') : root.VT.ids;
  const SL = isNode ? require('./sideLists.js') : root.VT.sideLists;

  const BOM = '﻿';
  const VERSION_HEADER = ['שלב', 'שדה', 'סוג', 'ערך', 'סטטוס השלמה', 'עודכן על ידי', 'מתי', 'הערה'];
  /** The "stage" cell of the rows of the version's side lists. */
  const SIDE_LISTS_STAGE = 'רשימות צד';
  const DASHBOARD_HEADER = ['מערכת', 'גירסה', 'מספר גירסה', 'תגיות', 'סטטוס', 'תאריך יעד', 'התקדמות %', 'התראות'];

  /**
   * One CSV cell. Strings that Excel would execute as formulas (=, +, -, @ ...) get a leading apostrophe,
   * except plain numeric strings. Quotes cells containing comma, quote or newline.
   * @param {*} v @returns {string}
   */
  function escapeCell(v) {
    if (v === null || v === undefined) return '';
    if (typeof v === 'number' || typeof v === 'boolean') return String(v);
    let s = String(v);
    if (/^[=+\-@\t\r]/.test(s) && !/^[-+]?\d+(\.\d+)?$/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  /** @param {*[][]} rows @returns {string} CSV text starting with a UTF-8 BOM, CRLF row separators */
  function toCsv(rows) {
    return BOM + rows.map((r) => r.map(escapeCell).join(',')).join('\r\n');
  }

  /** @param {Object} item @returns {{by:Object, at:string, note:string}|null} the most recent real edit of the value or its entries */
  function lastEdit(item) {
    const v = item.value;
    if (!v) return null;
    const cands = [];
    if (v.rev > 1 || !E.isEmptyValueContent(E.contentOf(v))) cands.push(v);
    Object.keys(v.entries || {}).forEach((k) => cands.push(v.entries[k]));
    if (cands.length === 0) return null;
    return cands.reduce((best, c) => (c.at > best.at ? c : best));
  }

  /** @param {Object} item @returns {string} completion status in Hebrew */
  function statusText(item) {
    const na = item.value && item.value.na;
    if (na && na.reason && item.def.allowNA) return 'לא רלוונטי';
    const p = F.rowProgress(item);
    const ratio = p && p.total > 0 ? ' (' + p.closed + '/' + p.total + ')' : '';
    if (C.isItemBlocked(item)) return 'חסום' + ratio;
    if (C.isItemComplete(item)) return 'הושלם' + ratio;
    if (C.isItemFilled(item)) return 'בתהליך' + ratio;
    return 'לא התחיל' + ratio;
  }

  /**
   * One row per visible side list (the informational lists of the version): stage "רשימות צד", the list name as the field, its type label, its counted rows through the per-type text of the list fields.
   * The completion cell is empty, or "(closed/total)" for a type with a row status: a side list is never "complete". Updated-by is the latest edit of the list or one of its rows.
   * @returns {string[][]} same columns as versionRows
   */
  function sideListRows(doc, ctx, typeLabel) {
    return SL.list(doc).map((sl) => {
      const item = SL.asItem(sl);
      const p = F.rowProgress(item);
      const cands = [sl.el].concat(Object.keys(item.value.entries).map((k) => item.value.entries[k]).filter((r) => r && typeof r === 'object'));
      const edit = cands.filter((c) => c.by && c.at).reduce((best, c) => (!best || c.at > best.at ? c : best), null);
      return [SIDE_LISTS_STAGE, sl.name, typeLabel[sl.type] || sl.type, F.csvValue(item, ctx), p && p.total > 0 ? '(' + p.closed + '/' + p.total + ')' : '',
        edit ? edit.by.name : '', edit ? edit.at : '', edit ? edit.note || '' : ''];
    });
  }

  /**
   * Rows of the version CSV (without header): one per visible field of a visible stage; display-only types skipped. The details group ("פרטי גירסה") comes first; the side lists come last.
   * @param {Object} doc version document
   * @param {{userName:(id:string)=>string, roleName:(id:string)=>string}} ctx
   * @returns {string[][]} [stage, field, type, value, completion, updatedBy, when, note]
   */
  function versionRows(doc, ctx) {
    const typeLabel = {};
    F.catalog().forEach((t) => { typeLabel[t.id] = t.label; });
    const rows = [];
    const stages = C.visibleStages(doc);
    stages.filter(IDS.isDetailsStage).concat(stages.filter((s) => !IDS.isDetailsStage(s))).forEach((stage) => {
      C.visibleValueItems(stage).forEach((item) => {
        const na = item.value && item.value.na;
        const value = na && na.reason && item.def.allowNA ? 'לא רלוונטי: ' + na.reason
          : C.hasValidNoContent(item) ? 'אין תוכן: ' + item.value.noContent.reason.trim() : F.csvValue(item, ctx);
        const edit = lastEdit(item);
        rows.push([
          stage.def.title, item.def.label, typeLabel[item.def.type] || item.def.type, value, statusText(item),
          edit ? edit.by.name : '', edit ? edit.at : '', edit ? edit.note || '' : ''
        ]);
      });
    });
    return rows.concat(sideListRows(doc, ctx, typeLabel));
  }

  /** @param {Object} doc @param {Object} ctx see versionRows @returns {string} the version CSV, BOM included */
  function versionCsv(doc, ctx) {
    return toCsv([VERSION_HEADER].concat(versionRows(doc, ctx)));
  }

  /**
   * @param {{productName:string,name:string,versionNumber:string,tags:string[],status:string,plannedRelease:string,progressPercent:number,alerts:string[]}[]} summaries
   * @returns {string} the dashboard CSV (the rows given, i.e. the currently filtered ones), BOM included
   */
  function dashboardCsv(summaries) {
    return toCsv([DASHBOARD_HEADER].concat(summaries.map((s) => [
      s.productName, s.name, s.versionNumber, (s.tags || []).join('; '), s.status, s.plannedRelease, s.progressPercent, (s.alerts || []).join('; ')
    ])));
  }

  const api = { BOM, escapeCell, toCsv, versionRows, versionCsv, dashboardCsv };
  const VT = (root.VT = root.VT || {});
  VT.csv = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
