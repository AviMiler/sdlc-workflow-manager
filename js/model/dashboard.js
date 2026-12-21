// Dashboard logic (SPEC §5.7/§5.8/§5.9): row building from loaded entries with corrupt-file warnings, filter/sort/search, the segmented views with counts (dashboardViews.js), the KPI filter, row alerts, "my tasks", CSV rows, filter persistence, archive candidates, side-rail counts.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const C = isNode ? require('./compute.js') : root.VT.compute;
  const V = isNode ? require('./versions.js') : root.VT.versions;
  const A = isNode ? require('./archive.js') : root.VT.archive;
  const W = isNode ? require('./dashboardViews.js') : root.VT.dashboardViews;
  const L = isNode ? require('./listTypes.js') : root.VT.listTypes;
  const SL = isNode ? require('./sideLists.js') : root.VT.sideLists;
  const TEAM = isNode ? require('../core/team.js') : root.VT.team;
  /** versionAccess is read lazily (it needs permissions, which needs this layer's neighbours at load time) */
  const VA = () => (isNode ? require('./versionAccess.js') : root.VT.versionAccess);

  const TEXT_LIMIT = 200;
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  const FILTER_KEYS = ['product', 'status', 'stage', 'tag', 'assignee', 'from', 'to', 'text', 'kpi', 'scope', 'view'];
  const SCOPES = ['mine', 'all'];
  /** KPI tiles (SPEC §5.7), in display order; each is also a value of the "kpi" filter. */
  const KPIS = ['active', 'blocked', 'overdue', 'soon'];
  const DATE_KEYS = ['from', 'to'];
  const REQUIRED_META = ['name', 'versionNumber', 'productId', 'plannedRelease', 'status'];

  /**
   * @typedef {{product:string, status:'active'|'on_hold'|'' (lifecycle; old planning/development/testing/ready read as active), stage:string (title of the version's current stage), tag:string|string[], assignee:string (a user responsible in the version: a team member of a field's position, or the assignee of a list_tasks row), from:string, to:string, text:string, kpi:string, scope:string, view:string}} Filters "" = no restriction; tag is "", one tag id or a list of ids (a row matches when it has any of them); from/to are "YYYY-MM-DD"; kpi is one of KPIS; view is one of VIEWS (all / mine / attention / week; "" = the UI picks) and replaces scope, which is only still read from old saved filters (scope "mine" with no view becomes view "mine", "all" becomes "all"; an explicit view drops the scope)
   * @typedef {{file:string, state:string, doc?:Object, error?:string}} Entry as returned by storage.loadDir
   * @typedef {{file:string, kind:'corrupt'|'newer'|'unreadable'|'invalid'|string, error:string}} Warning
   */

  const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  const nonBlank = (s) => typeof s === 'string' && s.trim() !== '';
  const messageOf = (e) => (e && e.message ? e.message : String(e));

  /** @param {*} doc @returns {boolean} true if the document has every part that summarize/compute/archive read (meta fields, stages, items with def) */
  function isVersionDoc(doc) {
    if (!isObj(doc) || !isObj(doc.meta) || !Array.isArray(doc.stages)) return false;
    if (!REQUIRED_META.every((k) => isObj(doc.meta[k]) && 'value' in doc.meta[k])) return false;
    return doc.stages.every((s) => isObj(s) && isObj(s.def) && Array.isArray(s.items) && s.items.every((i) => isObj(i) && isObj(i.def)));
  }

  // ---------- entries -> docs / warnings / rows ----------

  /**
   * Separates usable version documents from files that must not be summarized (SPEC §7, acceptance 8): corrupt, newer-schema,
   * unreadable, or of unexpected shape. Null entries are ignored.
   * @param {Entry[]} entries @returns {{docs:{file:string, doc:Object}[], warnings:Warning[]}}
   */
  function splitEntries(entries) {
    const out = { docs: [], warnings: [] };
    (entries || []).forEach((e) => {
      if (!e) return;
      if (e.state === 'ok') {
        if (isVersionDoc(e.doc)) out.docs.push({ file: e.file, doc: e.doc });
        else out.warnings.push({ file: e.file, kind: 'invalid', error: 'Unexpected file structure' });
      } else {
        out.warnings.push({ file: e.file, kind: typeof e.state === 'string' ? e.state : 'invalid', error: e.error || '' });
      }
    });
    return out;
  }

  /**
   * @param {Object} doc valid version document
   * @returns {string[]} distinct user ids responsible in the version: the team members of the positions of every visible field of a visible stage (the field's performers; "all" = the whole team), then the assignees of counted list_tasks rows.
   *   A value.assignee left in an old file is ignored. This is what the dashboard person filter matches.
   */
  function assigneeIdsOf(doc) {
    const seen = {};
    const idx = TEAM.teamIndex(doc);
    C.visibleStages(doc).forEach((s) => C.visibleValueItems(s).forEach((i) => {
      TEAM.performersOf(i, idx).forEach((u) => { seen[u] = true; });
      if (i.def.type === 'list_tasks') L.countedRows(i).forEach((r) => { if (nonBlank(r.data.assignee)) seen[r.data.assignee] = true; });
    }));
    return Object.keys(seen);
  }

  /**
   * The text of the counted rows of every visible list field (visible stages), one row per line, as in the version CSV (FIELD_TYPES "חיפוש בדשבורד").
   * Searched by the free-text filter only. Side lists are left out (SPEC 5.3ג: not in the dashboard search). A damaged list never costs the dashboard row: its text is skipped.
   * @param {Object} doc version document @param {{userName?:(id:string)=>string}} ctx @returns {string}
   */
  function listTextOf(doc, ctx) {
    const tctx = { userName: ctx && typeof ctx.userName === 'function' ? ctx.userName : (id) => id };
    const items = [];
    C.visibleStages(doc).forEach((s) => C.visibleValueItems(s).forEach((i) => { if (L.isList(i.def.type)) items.push(i); }));
    return items.map((i) => { try { return L.csvValue(i, tctx); } catch (e) { return ''; } }).filter(Boolean).join('\n');
  }

  /**
   * Dashboard rows for loaded entries: versions.summarize plus the fields filters need (file, productId, notes, assigneeIds, isMine)
   * and alertList (see alerts). Entries that cannot be summarized become warnings; summarize is never called on them.
   * @param {Entry[]} entries @param {{productName:(id:string)=>string, userName:(id:string)=>string, tagName?:(id:string)=>string, isMine?:(doc:Object)=>boolean}} ctx isMine marks the versions of the signed-in user (member or manager); absent = all mine
   * @param {Date|string|number} now
   * @returns {{rows:Object[], docs:Object[], warnings:Warning[]}} docs are the version documents behind rows (same order), for myTasks
   */
  function buildDashboard(entries, ctx, now) {
    const split = splitEntries(entries);
    const out = { rows: [], docs: [], warnings: split.warnings };
    split.docs.forEach(({ file, doc }) => {
      try {
        const m = (k) => doc.meta[k].value;
        const row = Object.assign(V.summarize(doc, ctx, now), {
          file, productId: m('productId'), notes: doc.meta.notes && doc.meta.notes.value ? String(doc.meta.notes.value) : '',
          assigneeIds: assigneeIdsOf(doc), alertList: alerts(doc, now, ctx.isActiveUser), isMine: ctx.isMine ? !!ctx.isMine(doc) : true,
          listText: listTextOf(doc, ctx)
        });
        out.rows.push(row);
        out.docs.push(doc);
      } catch (e) {
        out.warnings.push({ file, kind: 'invalid', error: messageOf(e) });
      }
    });
    return out;
  }

  // ---------- filters ----------

  /** @returns {Filters} no restriction */
  function defaultFilters() {
    const f = {};
    FILTER_KEYS.forEach((k) => { f[k] = ''; });
    return f;
  }

  /** @param {*} raw @returns {Filters} only known keys, strings only, trimmed and length-capped, bad dates dropped */
  function normalizeFilters(raw) {
    const f = defaultFilters();
    if (!isObj(raw)) return f;
    FILTER_KEYS.forEach((k) => {
      const v = raw[k];
      if (k === 'tag' && Array.isArray(v)) {
        const ids = v.filter((x, i, all) => typeof x === 'string' && x.trim() !== '' && all.indexOf(x) === i).map((x) => x.trim().slice(0, TEXT_LIMIT));
        f.tag = ids.length ? ids : '';
        return;
      }
      if (typeof v !== 'string') return;
      const s = v.trim().slice(0, TEXT_LIMIT);
      if (DATE_KEYS.indexOf(k) !== -1 && !DATE_RE.test(s)) f[k] = '';
      else if (k === 'kpi' && KPIS.indexOf(s) === -1) f[k] = '';
      else if (k === 'status') f[k] = s === 'on_hold' ? 'on_hold' : s === '' ? '' : 'active'; // SPEC 5.7: the status filter is active / on hold; an old saved planning/development/testing/ready means active
      else if (k === 'scope' && SCOPES.indexOf(s) === -1) f[k] = '';
      else if (k === 'view' && W.VIEWS.indexOf(s) === -1) f[k] = '';
      else f[k] = s;
    });
    if (f.view !== '') f.scope = '';
    else if (f.scope !== '') f.view = f.scope;
    return f;
  }

  /** @param {Filters} filters @returns {string} JSON for localStorage */
  function serializeFilters(filters) {
    return JSON.stringify(normalizeFilters(filters));
  }

  /** @param {string|null|undefined} text stored JSON, possibly garbage @returns {Filters} never throws; defaults for anything unusable */
  function parseFilters(text) {
    if (typeof text !== 'string') return defaultFilters();
    try {
      return normalizeFilters(JSON.parse(text));
    } catch (e) {
      return defaultFilters();
    }
  }

  /** @param {Object} row @param {string[]} keys @returns {string} lower-cased text of the given row fields */
  const haystack = (row, keys) => keys.map((k) => (row[k] === undefined || row[k] === null ? '' : String(row[k]))).join('\n').toLowerCase();
  const SEARCH_KEYS = ['name', 'versionNumber', 'productName', 'notes', 'listText'];

  /**
   * Filters dashboard rows (all given criteria must hold). Product compares to the row's productId, falling back to the display name. view: see dashboardViews.matchesView ("mine" keeps rows with isMine !== false, except
   * while a text search is set: searching shows everything); the legacy scope "mine" does the same.
   * Date range is inclusive on plannedRelease; rows without a date are excluded while a range is set. Text: every whitespace-separated word must occur,
   * case-insensitively, in name, version number, product, notes or the rows of the version's list fields (listText; not side lists); words may come from different places.
   * kpi: see matchesKpi.
   * @param {Object[]} rows @param {Partial<Filters>|null} filters @param {Date|string|number} [now] today's date for the "soon" KPI
   * @returns {Object[]} new array, input untouched
   */
  function filterRows(rows, filters, now) {
    const f = normalizeFilters(filters);
    const words = f.text === '' ? [] : f.text.toLowerCase().split(/\s+/);
    return (rows || []).filter((r) => {
      if (f.product && (r.productId !== undefined ? r.productId : r.productName) !== f.product) return false;
      if (f.scope === 'mine' && f.text === '' && r.isMine === false) return false;
      if (!W.matchesView(r, f.view, now, f.text)) return false;
      if (f.status && C.lifecycleOf(r.status) !== f.status) return false;
      if (f.stage && !(r.currentStage && r.currentStage.title === f.stage)) return false;
      if (f.tag && !(Array.isArray(r.tagIds) && [].concat(f.tag).some((t) => r.tagIds.indexOf(t) !== -1))) return false;
      if (f.assignee && !(Array.isArray(r.assigneeIds) && r.assigneeIds.indexOf(f.assignee) !== -1)) return false;
      if (f.from || f.to) {
        if (!r.plannedRelease) return false;
        if (f.from && r.plannedRelease < f.from) return false;
        if (f.to && r.plannedRelease > f.to) return false;
      }
      if (f.kpi && !matchesKpi(r, f.kpi, now)) return false;
      if (words.length) {
        const h = haystack(r, SEARCH_KEYS);
        if (!words.every((w) => h.indexOf(w) !== -1)) return false;
      }
      return true;
    });
  }

  // ---------- KPI tiles ----------

  /**
   * Whether a dashboard row belongs to a KPI tile. Only active versions (not released/cancelled) count for any tile.
   * active: any active version; blocked: a blocked field; overdue: an overdue field or a past planned date;
   * soon: planned release from today through today+7 (inclusive).
   * @param {{status:string, plannedRelease?:string, blockedItems?:Object[], overdueStages?:Object[], pastDue?:boolean}} row
   * @param {string} kpi one of KPIS (anything else matches nothing) @param {Date|string|number} now
   * @returns {boolean}
   */
  function matchesKpi(row, kpi, now) {
    if (!row || !C.isActiveStatus(row.status)) return false;
    const count = (list) => (Array.isArray(list) ? list.length : 0);
    switch (kpi) {
      case 'active': return true;
      case 'blocked': return count(row.blockedItems) > 0;
      case 'overdue': return count(row.overdueStages) > 0 || !!row.pastDue;
      case 'soon': return W.inWeek(row, now);
      default: return false;
    }
  }

  /** @param {Object[]} rows dashboard rows @param {Date|string|number} now @returns {{active:number, blocked:number, overdue:number, soon:number}} */
  function kpiCounts(rows, now) {
    const out = {};
    KPIS.forEach((k) => { out[k] = (rows || []).filter((r) => matchesKpi(r, k, now)).length; });
    return out;
  }

  /**
   * The number on each segmented view: rows that pass every other filter (text, system, status, tags, assignee, dates, KPI) and belong to the view, so the number equals the list a click shows.
   * @param {Object[]} rows @param {Partial<Filters>|null} filters the current filters (their view and legacy scope are ignored) @param {Date|string|number} now
   * @returns {{all:number, mine:number, attention:number, week:number}}
   */
  function viewCounts(rows, filters, now) {
    const f = normalizeFilters(filters);
    const base = filterRows(rows, Object.assign({}, f, { view: '', scope: '' }), now);
    const out = {};
    W.VIEWS.forEach((v) => { out[v] = base.filter((r) => W.matchesView(r, v, now, f.text)).length; });
    return out;
  }

  const isEmpty = (v) => v === undefined || v === null || v === '';

  /**
   * Stable sort by one row key; strings compare numeric-aware (4.2.0 before 4.10.0), empty values come last in both directions, ties keep input order.
   * @param {Object[]} rows @param {string} key @param {'asc'|'desc'} [dir='asc'] @returns {Object[]} new array
   */
  function sortRows(rows, key, dir) {
    const sign = dir === 'desc' ? -1 : 1;
    return (rows || []).map((r, i) => ({ r, i })).sort((x, y) => {
      const a = x.r[key];
      const b = y.r[key];
      if (isEmpty(a) || isEmpty(b)) return isEmpty(a) && isEmpty(b) ? x.i - y.i : isEmpty(a) ? 1 : -1;
      const c = typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'he', { numeric: true, sensitivity: 'base' });
      return c !== 0 ? sign * c : x.i - y.i;
    }).map((x) => x.r);
  }

  // ---------- alerts ----------

  /**
   * Alert list that flags a dashboard row (SPEC §5.7). Hidden stages/fields raise nothing (computed by compute.versionState).
   * @param {Object} docOrRow a version document, or a summarize row (then "rejected" cannot be told apart from "blocked")
   * @param {Date|string|number} now @param {((userId:string)=>boolean)|null} [isActiveUser] for a document: who can act (a row already counted it)
   * @returns {({kind:'blocked'|'rejected'|'overdue', stageId:string, itemId:string, label:string}|{kind:'pastDue', plannedRelease:string}|{kind:'teamDamaged'}|{kind:'unstaffed', count:number})[]}
   *   teamDamaged (before unstaffed) = the team list in the file is damaged (a whole non-object `team`, or malformed keys/elements); row: summarize's teamDamaged
   *   unstaffed (last, only when count > 0) = how many positions of the version nobody is assigned to; not raised when the whole team map is damaged (the count means nothing then)
   */
  function alerts(docOrRow, now, isActiveUser) {
    let blocked;
    let overdue;
    let pastDue;
    let planned;
    let unstaffed;
    let teamDamaged;
    let mapDamaged;
    const typeOf = {};
    if (Array.isArray(docOrRow.stages)) {
      const st = C.versionState(docOrRow, now);
      blocked = st.blockedItems;
      overdue = st.overdueStages;
      pastDue = st.pastDue;
      planned = docOrRow.meta.plannedRelease.value;
      const idx = TEAM.teamIndex(docOrRow);
      unstaffed = TEAM.unstaffedPositions(docOrRow, TEAM.activeIndex(idx, isActiveUser)).length;
      mapDamaged = idx.damagedMap;
      teamDamaged = idx.damagedMap || idx.damagedKeys.length > 0;
      C.visibleStages(docOrRow).forEach((s) => C.visibleValueItems(s).forEach((i) => { typeOf[i.id] = i.def.type; }));
    } else {
      blocked = docOrRow.blockedItems || [];
      overdue = docOrRow.overdueStages || [];
      pastDue = !!docOrRow.pastDue;
      planned = docOrRow.plannedRelease;
      unstaffed = typeof docOrRow.unstaffed === 'number' ? docOrRow.unstaffed : 0;
      mapDamaged = docOrRow.teamMapDamaged === true;
      teamDamaged = docOrRow.teamDamaged === true || mapDamaged;
    }
    const out = [];
    blocked.forEach((r) => out.push({ kind: typeOf[r.itemId] === 'approval' ? 'rejected' : 'blocked', stageId: r.stageId, itemId: r.itemId, label: r.label }));
    overdue.forEach((r) => out.push({ kind: 'overdue', stageId: r.stageId, itemId: r.itemId, label: r.label }));
    if (pastDue) out.push({ kind: 'pastDue', plannedRelease: planned });
    if (teamDamaged) out.push({ kind: 'teamDamaged' });
    if (unstaffed > 0 && !mapDamaged) out.push({ kind: 'unstaffed', count: unstaffed });
    return out;
  }

  // ---------- my tasks ----------

  const slotDecided = (item, key) => {
    const e = item.value && isObj(item.value.entries) ? item.value.entries[key] : null;
    const d = isObj(e) && isObj(e.data) ? e.data : {};
    return ['go', 'no_go'].indexOf(d.vote) !== -1 || ['approved', 'rejected'].indexOf(d.decision) !== -1;
  };

  /**
   * Why a field is mine through the version team (design 6), or null: I am assigned to one of its positions ("performer"), or to a position of a go/no-go or "all" approval whose slot is still open ("slot").
   * No position of the field staffed, "all version members" with an empty team, and a damaged performers element give nobody a task.
   * @param {Object} item @param {Object} idx TEAM.teamIndex of the version @param {{id:string}} me @returns {'performer'|'slot'|null}
   */
  function teamReason(item, idx, me) {
    const keys = TEAM.slotKeys(item);
    if (keys.length) return keys.some((k) => TEAM.canActForSlot(me.id, item, k, idx) && !slotDecided(item, k)) ? 'slot' : null;
    return TEAM.canPerform(me.id, item, idx) ? 'performer' : null;
  }

  /** @param {Object} doc @param {{id:string}} user @param {Object|null} settings @returns {boolean} a manager of the version or an owner of its system */
  function managesVersion(doc, user, settings) {
    const va = VA();
    return va.managersOf(doc).indexOf(user.id) !== -1 || va.ownersOf(settings || null, doc.meta.productId.value).indexOf(user.id) !== -1;
  }

  /**
   * Open fields of active versions that are mine: I am assigned on the version team to one of its positions (a go/no-go or "all" approval is mine while my own slot is open); a value.assignee left in an old file is ignored.
   * An unstaffed field is nobody's task. In addition every open counted row of a list_tasks field assigned to me is its own entry (kind 'row', with rowId/rowTitle and the row's due date),
   * placed before the field's own entry; every open row of a visible side list_tasks assigned to me follows the field entries (kind 'row', sideList: true, stageName "רשימות צד", itemId = the list id, label = the list name); and a manager of the version (or owner of its system) gets one kind 'staff' entry per position nobody is assigned to, after the version's field entries.
   * Skipped: hidden stages/fields, display-only fields, completed fields (incl. "not relevant" with a reason), released/cancelled versions, malformed documents.
   * Scope (SPEC 5.7): opts.scope 'current' keeps only the entries of the version's current stage (compute.stageForNow) plus every overdue entry, whatever its stage; side-list rows and staff entries are always kept; 'all' (default here) keeps every open entry.
   * opts.product keeps only versions of that system.
   * @param {Object[]} docs version documents @param {{id:string}|null} user @param {Date|string|number} now @param {{settings?:Object|null, scope?:'current'|'all', product?:string, isActiveUser?:((userId:string)=>boolean)|null}} [opts] settings supply the system owners (for staff tasks); isActiveUser: a position held only by users who cannot act is unstaffed
   * @returns {({kind:'field', versionId:string, versionName:string, stageId:string, stageName:string, itemId:string, label:string, dueDate:string|null,
   *   overdue:boolean, blocked:boolean, reason:'performer'|'slot'}
   *   |{kind:'row', versionId:string, versionName:string, stageId:string|null, stageName:string, itemId:string, label:string, dueDate:string|null,
   *   overdue:boolean, blocked:false, assignee:string, reason:'assignee', rowId:string, rowTitle:string, sideList?:true}
   *   |{kind:'staff', versionId:string, versionName:string, positionId:string, lockedCount:number, reason:'staff'})[]} in document order
   */
  function myTasks(docs, user, now, opts) {
    if (!user || !nonBlank(user.id)) return [];
    const settings = opts && opts.settings ? opts.settings : null;
    const currentOnly = !!opts && opts.scope === 'current';
    const product = opts && opts.product ? opts.product : '';
    const out = [];
    (docs || []).forEach((doc) => {
      if (!isVersionDoc(doc) || !C.isActiveStatus(doc.meta.status.value)) return;
      if (product && doc.meta.productId.value !== product) return;
      const cur = currentOnly ? C.stageForNow(doc) : null;
      const inScope = (stage, overdue) => !currentOnly || overdue || (!!cur && cur.id === stage.id);
      const idx = TEAM.teamIndex(doc);
      C.visibleStages(doc).forEach((stage) => C.visibleValueItems(stage).forEach((item) => {
        const stageLate = C.isVersionStageOverdue(doc, stage, now);
        if (item.def.type === 'list_tasks' && !C.hasValidNA(item)) {
          L.openTasksFor(item, user.id).filter((t) => inScope(stage, !!t.dueDate && t.dueDate < C.todayStr(now))).forEach((t) => out.push({
            kind: 'row', versionId: doc.id, versionName: doc.meta.name.value, stageId: stage.id, stageName: stage.def.title, itemId: item.id, label: item.def.label,
            rowId: t.rowId, rowTitle: t.title, dueDate: t.dueDate, overdue: !!t.dueDate && t.dueDate < C.todayStr(now), blocked: false, assignee: user.id, reason: 'assignee'
          }));
        }
        if (C.isItemComplete(item)) return;
        const reason = teamReason(item, idx, user);
        if (!reason || !inScope(stage, stageLate)) return;
        out.push({
          kind: 'field', versionId: doc.id, versionName: doc.meta.name.value, stageId: stage.id, stageName: stage.def.title, itemId: item.id, label: item.def.label,
          dueDate: C.stageTarget(stage), overdue: stageLate, blocked: C.isItemBlocked(item), reason
        });
      }));
      SL.openTasksFor(doc, user.id).forEach((t) => out.push({
        kind: 'row', sideList: true, versionId: doc.id, versionName: doc.meta.name.value, stageId: null, stageName: 'רשימות צד', itemId: t.listId, label: t.listName,
        rowId: t.rowId, rowTitle: t.title, dueDate: t.dueDate, overdue: !!t.dueDate && t.dueDate < C.todayStr(now), blocked: false, assignee: user.id, reason: 'assignee'
      }));
      if (managesVersion(doc, user, settings)) {
        const staffing = TEAM.activeIndex(idx, opts && opts.isActiveUser);
        TEAM.unstaffedPositions(doc, staffing).forEach((p) => out.push({
          kind: 'staff', versionId: doc.id, versionName: doc.meta.name.value, positionId: p, lockedCount: TEAM.lockedCount(doc, p, staffing), reason: 'staff'
        }));
      }
    });
    return out;
  }

  // ---------- export / archive ----------

  /**
   * Narrows (filtered) dashboard rows to exactly what csv.dashboardCsv reads, with safe defaults; extra row fields (doc, notes, ...) never leak into the file.
   * @param {Object[]} rows @returns {{productName:string,name:string,versionNumber:string,tags:string[],status:string,plannedRelease:string,progressPercent:number,alerts:string[]}[]}
   */
  function dashboardCsvRows(rows) {
    const s = (v) => (v === undefined || v === null ? '' : v);
    return (rows || []).map((r) => ({
      productName: s(r.productName), name: s(r.name), versionNumber: s(r.versionNumber), tags: Array.isArray(r.tags) ? r.tags.slice() : [], status: r.status ? C.LIFECYCLE_TEXT[C.lifecycleOf(r.status)] : '',
      plannedRelease: s(r.plannedRelease), progressPercent: typeof r.progressPercent === 'number' ? r.progressPercent : 0,
      alerts: Array.isArray(r.alerts) ? r.alerts.slice() : []
    }));
  }

  /**
   * Entries a client should move to the archive now (SPEC §5.8). Only readable, well-formed documents are considered; eligibility is archive.isArchiveEligible.
   * @param {Entry[]} entries @param {Date|string|number} now @param {number} days archiveAfterDays @returns {Entry[]}
   */
  function archiveCandidates(entries, now, days) {
    return (entries || []).filter((e) => {
      if (!e || e.state !== 'ok' || !isVersionDoc(e.doc) || !nonBlank(e.doc.meta.status.at)) return false;
      try {
        return A.isArchiveEligible(e.doc, now, days);
      } catch (err) {
        return false;
      }
    });
  }

  /**
   * Numbers shown in the side rail (cheap: no filters): active versions in total and per system, and the signed-in user's open tasks.
   * @param {{status:string, productId?:string}[]} rows dashboard rows @param {Object[]} tasks myTasks result
   * @returns {{versions:number, myTasks:number, byProduct:Object<string,number>}} byProduct lists only systems with at least one active version
   */
  function railCounts(rows, tasks) {
    const out = { versions: 0, myTasks: (tasks || []).length, byProduct: {} };
    (rows || []).forEach((r) => {
      if (!C.isActiveStatus(r.status)) return;
      out.versions += 1;
      if (r.productId) out.byProduct[r.productId] = (out.byProduct[r.productId] || 0) + 1;
    });
    return out;
  }

  const api = {
    KPIS, VIEWS: W.VIEWS, needsAttention: W.needsAttention, inWeek: W.inWeek, narrative: W.narrative, groupBySystem: W.groupBySystem, viewCounts, isVersionDoc, splitEntries, buildDashboard, defaultFilters, serializeFilters, parseFilters, filterRows, sortRows, matchesKpi, kpiCounts,
    alerts, myTasks, dashboardCsvRows, archiveCandidates, railCounts, SEARCH_KEYS
  };
  const VT = (root.VT = root.VT || {});
  VT.dashboard = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
