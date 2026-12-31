// The change-history appendix of the version report (SPEC 5.9): who changed what and when, for everything the report shows. Hidden items, hidden columns and personal side lists are left out, also inside older values. Up to 10 earlier values are stored per item.
(function (root) {
  'use strict';
  const R = root.VT.ui.reportHtml;
  const E = root.VT.elements;
  const F = root.VT.fieldTypes;
  const L = root.VT.listTypes;
  const CMP = root.VT.compute;
  const CB = root.VT.componentBlocks;
  const CD = root.VT.componentData;
  const CL = root.VT.componentLibrary;
  const VC = root.VT.versionComponents;
  const SL = root.VT.sideLists;
  const LS = root.VT.linkedScreens;
  const TEAM = root.VT.team;
  const VE = root.VT.versionEdit;
  const SET = root.VT.settings;
  const FMT = root.VT.format;
  const RO = root.VT.ui.fieldReadOnly;

  /** @typedef {{title:string, el:Object, say:(content:Object)=>string}} Source one element, and how a (current or older) content of it reads */

  const META = [['name', 'שם'], ['versionNumber', 'מספר גירסה'], ['productId', 'מערכת'], ['tags', 'תגיות'], ['status', 'סטטוס'], ['plannedRelease', 'תאריך שחרור מתוכנן'], ['jiraLink', 'קישור Jira'], ['notes', 'הערות']];
  const OTHER = 'שינוי הגדרה אחר (סדר, תלויות או הגדרות פנימיות)';
  const isPlain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const labelled = (pairs) => pairs.filter((p) => String(p[1] === null || p[1] === undefined ? '' : p[1]).trim() !== '').map((p) => p[0] + ': ' + p[1]).join('\n');
  const presence = (c) => (c.hidden ? 'הוסר' : 'נוסף');

  /** An element as the version was created with, or an empty value nobody touched, is not a change. */
  function isUntouched(doc, el) {
    if (el.rev > 1 || (el.history || []).length) return false;
    return (!!doc.origin && el.at === doc.origin.createdAt) || ('data' in el && !('order' in el) && E.isEmptyValueContent(E.contentOf(el)));
  }

  /** @returns {string[]} the table rows of one element, newest first ([] when it never changed) */
  function rowsOf(doc, source) {
    if (!isPlain(source.el) || isUntouched(doc, source.el)) return [];
    const list = VE.historyRows(source.el);
    const texts = list.map((r) => (isPlain(r.content) ? source.say(r.content) : '') || '(ריק)');
    const rows = list.map((r, i) => R.row([FMT.formatDateTime(r.at), (r.by && r.by.name) || '', i + 1 < list.length && texts[i] === texts[i + 1] ? OTHER : texts[i], r.note].map(R.esc), 'td', 'long'));
    const lost = source.el.rev - list.length;
    if (lost > 0) rows.push(R.row(['', '', 'שינויים מוקדמים יותר (' + lost + ') אינם שמורים', ''].map(R.esc)));
    return [R.groupRow(source.title, 4)].concat(rows);
  }

  /** The visible columns of a list, and a row's content without the cells of any other column. */
  function listReader(type, cfg, names) {
    const columns = {};
    L.columnsFor(type, cfg).forEach((c) => { columns[c.key] = c; });
    const context = { cfg, columns, userName: names.userName };
    const shownCells = (data) => {
      if (!isPlain(data) || !isPlain(data.cells)) return data;
      const cells = {};
      Object.keys(data.cells).filter((k) => columns[k]).forEach((k) => { cells[k] = data.cells[k]; });
      return Object.assign({}, data, { cells });
    };
    return (content) => FMT.describeContent(Object.assign({}, content, { data: shownCells(content.data) }), context);
  }

  /** @param {Object} item a list as a field item @param {string} title @param {Object} names @returns {Source[]} its visible rows (a table's row is named by its number: its first cell may be a hidden column) */
  function listSources(item, title, names) {
    const type = item.def.type;
    const say = listReader(type, item.def.config || {}, names);
    return L.rowsOf((item.value && item.value.entries) || {}, type).map((r, i) => ({ title: title + ' › שורה ' + (i + 1) + (type === 'list_table' ? '' : ': ' + L.rowTitle(item, r.id, names)), el: r.el, say }));
  }

  function fieldSources(src, item) {
    const names = root.VT.ui.versionReport.namesOf(src);
    const def = item.def;
    const kit = root.VT.ui.builderKit;
    const out = [{
      title: def.label + ' (הגדרת השדה)', el: def,
      say: (c) => labelled([['שם', c.label], ['סוג', kit.typeLabel(c.type)], ['דרישה', kit.REQ_TEXT[c.requirement]], ['הסבר', c.help], ['טקסט', F.isDisplayOnly(c.type) && c.config ? c.config.text : '']])
    }];
    if (F.isDisplayOnly(def.type)) return out;
    if (isPlain(item.access) && item.access.rev > 1) out.push({ title: def.label + ' (מבצעי השדה)', el: item.access, say: (c) => root.VT.ui.versionReport.performersText(src, { def, access: c }) });
    const context = FMT.contentContext(src.doc, 'item:' + item.id + '.value');
    if (item.value) out.push({ title: def.label, el: item.value, say: (c) => FMT.describeContent(c, context) });
    if (F.isList(def.type)) return out.concat(listSources(item, def.label, names));
    const entries = (item.value && item.value.entries) || {};
    const keys = def.type === 'checklist' ? ((def.config && def.config.entries) || []).filter((e) => !e.hidden).map((e) => [e.id, e.label]) : F.hasEntries(def.type) ? TEAM.slotKeys(item).map((k) => [k, names.roleName(k)]) : [];
    keys.filter((k) => entries[k[0]]).forEach((k) => out.push({ title: def.label + ' › ' + k[1], el: entries[k[0]], say: (c) => FMT.describeContent(c, context) }));
    return out;
  }

  function stageSources(src, stage) {
    const own = { title: 'השלב עצמו', el: stage.def, say: (c) => labelled([['שם', c.title], ['תאריך יעד', RO.displayDate(c.targetDate)], ['תיאור', c.description]]) };
    return [own].concat(...(stage.items || []).filter((i) => !i.def.hidden).map((i) => fieldSources(src, i)));
  }

  function detailSources(src) {
    const { doc } = src;
    const names = root.VT.ui.versionReport.namesOf(src);
    const kit = root.VT.ui.versionReport;
    const people = (map, title) => (isPlain(map) ? Object.keys(map).filter((k) => isPlain(map[k]) && !map[k].hidden).map((k) => ({ title: title(k), el: map[k], say: presence })) : []);
    const teamTitle = (k) => { const p = TEAM.parseTeamKey(k); return 'שיבוץ: ' + (p ? names.roleName(p.positionId) + ' — ' + names.userName(p.userId) : k); };
    return META.filter((m) => doc.meta[m[0]]).map((m) => ({ title: m[1], el: doc.meta[m[0]], say: (c) => kit.metaText(src, m[0], c.value) }))
      .concat(doc.rules ? [{ title: 'כללי אכיפה', el: doc.rules, say: (c) => FMT.describeContent(c) }] : [], people(doc.managers, (id) => 'מנהל גירסה: ' + names.userName(id)), people(doc.team, teamTitle));
  }

  function componentSources(src, tab) {
    const { doc } = src;
    const names = root.VT.ui.versionReport.namesOf(src);
    const data = isPlain(doc.componentData) && isPlain(doc.componentData[tab.id]) ? doc.componentData[tab.id] : {};
    const out = [{ title: 'הרכיב בגירסה', el: doc.components[tab.id], say: presence }];
    CL.visibleBlocks(tab.def).forEach((b) => {
      if (b.type === 'table') {
        const columns = CB.tableColumns(b);
        const say = (c) => { const r = CD.contentOf(c); return r.hidden ? 'הוסרה' : labelled(columns.filter((x) => !L.isEmptyCell(x.get(r))).map((x) => [x.label, root.VT.ui.versionReport.componentCell(x, r, names)])); };
        CD.rows(doc, tab.id, b.id).forEach((r, i) => out.push({ title: (b.title || 'טבלה') + ' › שורה ' + (i + 1), el: r.el, say }));
        return;
      }
      CB.visibleFields(b).forEach((f) => {
        const el = isPlain(data.fields) ? data.fields[f.id] : null;
        if (el) out.push({ title: f.label, el, say: (c) => (Object.keys(c.data || {}).length ? RO.text(CB.fieldItem(Object.assign({}, f, { type: c.kind || f.type }), c.data), { ctx: src.ctx }) : '') });
      });
    });
    return out;
  }

  function sideListSources(src) {
    const names = root.VT.ui.versionReport.namesOf(src);
    return [].concat(...SL.list(src.doc, { scope: 'shared' }).map((sl) => [{ title: sl.name, el: sl.el, say: (c) => labelled([['שם הרשימה', c.name]]) }].concat(listSources(SL.asItem(sl), sl.name, names))));
  }

  const screenSources = (src) => LS.list(src.doc).map((s) => ({ title: s.name, el: s.el, say: (c) => labelled([['שם', c.name], ['כתובת', c.url]]) }));

  /** @param {{doc:Object, ctx:Object, lib:Object}} src see versionReport.js @returns {string} the appendix markup */
  function build(src) {
    const areas = [['פרטי הגירסה והצוות', detailSources(src)]]
      .concat(CMP.visibleStages(src.doc).map((s) => ['שלב: ' + s.def.title, stageSources(src, s)]),
        VC.tabs(src.doc, src.lib).filter((t) => t.state === 'ok').map((t) => ['רכיב: ' + t.def.name, componentSources(src, t)]),
        [['רשימות משותפות', sideListSources(src)], ['מסכים מקושרים', screenSources(src)]]);
    const shown = areas.map((a) => [a[0], [].concat(...a[1].map((s) => rowsOf(src.doc, s)))]).filter((a) => a[1].length);
    return R.tag('h2', '', 'נספח: היסטוריית השינויים') +
      R.tag('p', 'muted', 'לכל פריט מוצגים הערך הנוכחי ועד ' + E.HISTORY_LIMIT + ' ערכים קודמים, מהחדש לישן. פריטים שלא השתנו מאז פתיחת הגירסה אינם מופיעים.') +
      (shown.length ? shown.map((a) => R.tag('h3', '', R.esc(a[0])) + R.table(['מתי', 'מי', 'תוכן', 'הערה'], a[1], 'history')).join('') : R.tag('p', 'muted', 'אין שינויים'));
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.versionReportHistory = { build };
})(window);
