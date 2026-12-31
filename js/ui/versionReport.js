// The full version report (the PDF of the completion export, SPEC 5.9): details, team, every shown stage and field, components, SHARED side lists, linked screens, then the change history (versionReportHistory.js). Hidden items and personal side lists never appear.
(function (root) {
  'use strict';
  const R = root.VT.ui.reportHtml;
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
  const VA = root.VT.versionAccess;
  const VE = root.VT.versionEdit;
  const SET = root.VT.settings;
  const FMT = root.VT.format;
  const O = root.VT.ui.versionOptions;
  const RO = root.VT.ui.fieldReadOnly;

  /**
   * @typedef {{doc:Object, ctx:Object, lib:Object}} ReportSource doc = the saved version; ctx = the app context (settings, users, now); lib = the component library (the snapshot for an archived version)
   */

  const GATES = { enforce: 'אכיפה: "חובה חוסמת" עוצרת שחרור', warn: 'אזהרה בלבד', off: 'כבוי' };
  const TYPED = ['text', 'textarea'];
  const { esc, tag, textTag } = R;
  const same = (list) => list.filter((x, i) => list.indexOf(x) === i);

  /** @param {ReportSource} src @returns {{userName:(id:string)=>string, roleName:(id:string)=>string}} */
  const namesOf = (src) => ({ userName: (id) => O.userName(src.ctx, id), roleName: (id) => SET.roleName(src.ctx.settings, id) });
  const env = (src) => ({ ctx: src.ctx, doc: () => src.doc });
  const peopleText = (src, ids) => same(ids).map((id) => O.userName(src.ctx, id)).join(', ');

  /** @param {ReportSource} src @param {string} key a meta field @param {*} value its stored value @returns {string} the value as the screens show it */
  function metaText(src, key, value) {
    if (key === 'productId') return SET.productName(src.ctx.settings, value);
    if (key === 'tags') return SET.tagNames(src.ctx.settings, value).join(', ');
    if (key === 'status') return O.statusLabel(value);
    if (key === 'plannedRelease') return RO.displayDate(value);
    return String(value === null || value === undefined ? '' : value);
  }

  /** @param {ReportSource} src @param {Object} item a field @returns {string} who performs it: positions, or every member */
  function performersText(src, item) {
    const spec = TEAM.performersSpec(item);
    return spec.mode === 'all' ? 'כל חברי הגירסה' : spec.positions.map((p) => SET.roleName(src.ctx.settings, p)).join(', ');
  }

  /** @param {Object} column a listTypes column @param {{cells:Object, kinds:Object}} row a component table row @param {Object} names @returns {string} the cell as text, under the kind it was entered by */
  function componentCell(column, row, names) {
    const old = CD.frozenCellKind(row, { id: column.key, kind: column.kind });
    return L.cellText(old ? Object.assign({}, column, { kind: old }) : column, column.get(row), names);
  }

  function detailsSection(src) {
    const { doc, ctx } = src;
    const el = (k) => doc.meta[k] || {};
    const text = (k) => esc(metaText(src, k, el(k).value));
    const status = el('status');
    const released = status.value === 'released' ? FMT.formatDateTime(status.at) + (status.by && status.by.name ? ' · ' + status.by.name : '') : '';
    const tpl = doc.origin && doc.origin.templateId;
    const rules = doc.rules || {};
    return [
      tag('h1', '', esc(metaText(src, 'productId', el('productId').value) + ' — ' + (el('versionNumber').value || ''))),
      textTag('p', 'sub', el('name').value),
      R.facts([
        ['סטטוס', text('status')], ['שוחררה', esc(released)], ['תאריך שחרור מתוכנן', text('plannedRelease')], ['תגיות', text('tags')],
        ['קישור Jira', String(el('jiraLink').value || '').trim() ? R.link(el('jiraLink').value) : ''], ['הערות', R.typed(el('notes').value)],
        ['מנהלי הגירסה', esc(peopleText(src, VA.managersOf(doc)))], ['אחראי המערכת', esc(peopleText(src, VA.ownersOf(ctx.settings, el('productId').value)))],
        ['נוצרה', esc(doc.origin ? [FMT.formatDateTime(doc.origin.createdAt), doc.origin.createdBy && doc.origin.createdBy.name].filter(Boolean).join(' · ') : '')],
        ['תבנית', esc(tpl ? (src.templateName || tpl) : '')], ['שער שחרור', esc(GATES[rules.releaseGate] || rules.releaseGate || '')],
        ['הערה חובה בדריסה', rules.requireNoteOnOverride === false ? 'לא' : 'כן']
      ])
    ].join('');
  }

  function teamSection(src) {
    const idx = TEAM.teamIndex(src.doc);
    const positions = same(TEAM.positionsOfDoc(src.doc).concat(Object.keys(idx.byPosition)));
    if (!positions.length) return '';
    return tag('h2', '', 'צוות הגירסה') + R.textTable(['תפקיד', 'משובצים'], positions.map((p) => [SET.roleName(src.ctx.settings, p), peopleText(src, idx.byPosition[p] || []) || 'לא משובץ']));
  }

  /** The form keeps showing a hidden checklist entry that was checked; the report leaves every hidden entry out. */
  function withoutHiddenEntries(item) {
    if (item.def.type !== 'checklist' || !item.def.config) return item;
    const config = Object.assign({}, item.def.config, { entries: (item.def.config.entries || []).filter((e) => !e.hidden) });
    return Object.assign({}, item, { def: Object.assign({}, item.def, { config }) });
  }

  /** @param {ReportSource} src @param {Object} field a field item @returns {string} its value: a table for a list with rows, a link, or text */
  function valueHtml(src, field) {
    const item = withoutHiddenEntries(field);
    if (!F.isKnown(item.def.type)) return tag('span', 'muted', 'סוג שדה לא מוכר');
    const plain = !CMP.hasValidNA(item) && !CMP.hasValidNoContent(item);
    if (plain && F.isList(item.def.type)) {
      const t = L.printTable(item, namesOf(src));
      return t.rows.length ? R.textTable(t.headers, t.rows) : tag('span', 'muted', 'לא מולא');
    }
    const data = (item.value && item.value.data) || {};
    const html = plain && item.def.type === 'link' ? R.link(data.url, data.label) : plain && TYPED.indexOf(item.def.type) !== -1 ? R.typed(data.text) : esc(RO.text(item, env(src)));
    const blocked = plain && item.def.type === 'status' && data.status === 'blocked' ? VE.blockedReason(item) : '';
    return (html || tag('span', 'muted', 'לא מולא')) + (blocked ? tag('div', 'muted', esc('סיבה: ' + blocked)) : '');
  }

  function fieldRow(src, item) {
    const def = item.def;
    if (F.isDisplayOnly(def.type)) return R.groupRow((def.config && def.config.text) || def.label, 3);
    const info = VE.updateInfo(item);
    const about = [root.VT.ui.builderKit.typeLabel(def.type), root.VT.ui.builderKit.REQ_TEXT[def.requirement], performersText(src, item)].filter(Boolean).join(' · ');
    const deps = (def.dependsOn || []).map((d) => labelOfItem(src.doc, d.itemId)).filter(Boolean);
    const long = F.isList(def.type) || def.type === 'textarea' || def.type === 'checklist';
    return R.row([
      tag('b', '', esc(def.label)) + tag('div', 'muted', esc(about)) + textTag('div', 'muted', def.help) + (deps.length ? tag('div', 'muted', esc('תלוי ב: ' + deps.join(', '))) : ''),
      valueHtml(src, item),
      esc(root.VT.csv.statusText(item)) + (info ? tag('div', 'muted', esc(info.by.name + ' · ' + FMT.formatDateTime(info.at))) + (info.note ? tag('div', 'muted', esc('הערה: ' + info.note)) : '') : '')
    ], 'td', long ? 'long' : '');
  }

  const visibleItems = (stage) => (stage.items || []).filter((i) => !i.def.hidden);
  /** @returns {string} the label of a shown field ('' for a hidden or missing one: hidden items are not named) */
  function labelOfItem(doc, id) {
    const hit = CMP.visibleStages(doc).reduce((all, s) => all.concat(visibleItems(s)), []).find((i) => i.id === id);
    return hit ? hit.def.label : '';
  }

  function stageSection(src, stage) {
    const items = CMP.visibleValueItems(stage);
    const target = RO.displayDate(CMP.stageTarget(stage));
    const done = items.filter((i) => CMP.isItemComplete(i)).length;
    const deps = (stage.def.dependsOn || []).map((d) => CMP.visibleStages(src.doc).find((s) => s.id === d.stageId)).filter(Boolean).map((s) => s.def.title);
    const line = [items.length ? 'הושלמו ' + done + ' מתוך ' + items.length + ' שדות' : '', target ? 'תאריך יעד: ' + target : '', deps.length ? 'תלוי בשלבים: ' + deps.join(', ') : ''].filter(Boolean).join(' · ');
    const shown = visibleItems(stage);
    return tag('h2', '', esc('שלב: ' + stage.def.title)) + textTag('p', 'muted', line) + textTag('p', 'pre', stage.def.description) +
      (shown.length ? R.table(['שדה', 'ערך', 'מצב ועדכון אחרון'], shown.map((i) => fieldRow(src, i)), 'fields') : tag('p', 'muted', 'אין שדות בשלב'));
  }

  function fieldsBlock(src, cmpId, block) {
    return R.facts(CB.visibleFields(block).map((f) => {
      const frozen = CD.frozenItem(src.doc, cmpId, f);
      const item = frozen || CD.fieldItem(src.doc, cmpId, f);
      const empty = !frozen && !Object.keys(CD.valueOf(src.doc, cmpId, f.id)).length;
      return [f.label, empty ? '' : valueHtml(src, item)];
    }));
  }

  function tableBlock(src, cmpId, block) {
    const columns = CB.tableColumns(block);
    const rows = CD.rows(src.doc, cmpId, block.id);
    if (!columns.length || !rows.length) return tag('p', 'muted', 'אין שורות');
    const numbered = !!(block.config && block.config.numbered);
    return R.textTable((numbered ? ['#'] : []).concat(columns.map((c) => c.label)),
      rows.map((r, i) => (numbered ? [String(i + 1)] : []).concat(columns.map((c) => componentCell(c, r, namesOf(src))))), numbered ? 'numbered' : '');
  }

  function componentSection(src, tab) {
    if (tab.state !== 'ok') return tag('h2', '', esc('רכיב: ' + (tab.name || 'לא זמין'))) + tag('p', 'muted', 'הגדרת הרכיב אינה זמינה, ולכן תוכנו לא מוצג כאן.');
    const blocks = CL.visibleBlocks(tab.def);
    return tag('h2', '', esc('רכיב: ' + tab.def.name)) + textTag('p', 'pre', tab.def.description) +
      (blocks.length ? blocks.map((b) => textTag('h3', '', b.title) + (b.type === 'table' ? tableBlock(src, tab.id, b) : fieldsBlock(src, tab.id, b))).join('') : tag('p', 'muted', 'הרכיב ריק'));
  }

  function sideListsSection(src) {
    const lists = SL.printSections(src.doc, namesOf(src)); // shared lists only
    if (!lists.length) return '';
    return tag('h2', '', 'רשימות משותפות') + lists.map((l) => tag('h3', '', esc(l.name)) + (l.rows.length ? R.textTable(l.headers, l.rows) : tag('p', 'muted', 'הרשימה ריקה'))).join('');
  }

  function screensSection(src) {
    const screens = LS.list(src.doc);
    return screens.length ? tag('h2', '', 'מסכים מקושרים') + R.table(['שם', 'כתובת'], screens.map((s) => R.row([esc(s.name), R.link(s.url)]))) : '';
  }

  /**
   * @param {ReportSource & {templateName?:string}} src
   * @returns {string} the report's markup (a <style> and sections), as the server's exportVersion accepts it
   */
  function build(src) {
    const parts = [detailsSection(src), teamSection(src)].concat(CMP.visibleStages(src.doc).map((s) => stageSection(src, s)), VC.tabs(src.doc, src.lib).map((t) => componentSection(src, t)), [sideListsSection(src), screensSection(src)]);
    return '<style>' + R.STYLE + '</style>' + parts.filter(Boolean).map((p) => tag('section', '', p)).join('') +
      tag('section', 'appendix', root.VT.ui.versionReportHistory.build(src)) + tag('p', 'muted', esc('הופק ב-' + FMT.formatDateTime(src.ctx.now())));
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.versionReport = { build, metaText, performersText, componentCell, namesOf };
})(window);
