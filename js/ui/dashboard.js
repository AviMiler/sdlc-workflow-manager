// Dashboard view (SPEC 5.7/5.9): KPI tiles that filter, versions grid with a stage pipeline and alerts, filter bar, sorting, empty state, CSV export, auto-refresh, and the archive sweep on each load; viewing and exporting are open to everyone.
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const D = VT.dashboard;
  const F = VT.ui.dashboardFilters;
  const C = VT.ui.controls;
  const toast = VT.ui.toast;

  const STAGE_TEXT = { not_started: 'לא התחיל', in_progress: 'בתהליך', blocked: 'חסום', done: 'הושלם', hidden: 'מוסתר' };
  const ALERT_TEXT = { blocked: 'חסום', rejected: 'אישור נדחה', overdue: 'באיחור', pastDue: 'תאריך יעד עבר', unstaffed: 'עמדות ללא משובץ', teamDamaged: 'צוות פגום' };
  const ALERT_TITLE = { teamDamaged: 'רשימת הצוות בקובץ פגומה. פרטים בלשונית "צוות" של הגירסה' };
  /** KPI tiles in display order (keys = dashboard.KPIS): label, icon (css/shell.css) and color tone (css/grid.css). */
  const KPI_TILES = [
    { key: 'active', label: 'פעילות', hint: 'לא שוחררו ולא בוטלו', icon: 'flow', tone: 'primary' },
    { key: 'testing', label: 'בבדיקות', hint: 'בסטטוס בדיקות', icon: 'ft-testResults', tone: 'info' },
    { key: 'blocked', label: 'חסומות', hint: 'יש שדה חסום', icon: 'block', tone: 'danger' },
    { key: 'overdue', label: 'באיחור', hint: 'שדה באיחור או תאריך יעד שעבר', icon: 'clock', tone: 'warn' },
    { key: 'soon', label: 'שחרור בשבוע הקרוב', hint: 'תאריך יעד ב־7 הימים הקרובים', icon: 'calendar', tone: 'ok' }
  ];
  const COLUMNS = [
    { key: 'productName', label: 'מערכת' }, { key: 'versionNumber', label: 'גירסה' }, { key: 'tags', label: 'תגיות' }, { key: 'status', label: 'סטטוס' },
    { key: 'plannedRelease', label: 'תאריך יעד' }, { key: 'progressPercent', label: 'התקדמות' }
  ];

  /** Versions cache shared by the views of one folder (dashboard, my tasks): storage.loadDir skips files whose lastModified+size are unchanged. */
  const memo = { store: null, cache: undefined, entries: [], loaded: false };
  const sort = { key: 'plannedRelease', dir: 'asc' };

  /** @param {Object} ctx @returns {Promise<Object[]>} fresh version entries (storage.loadVersions), using and updating the shared cache */
  async function loadEntries(ctx) {
    if (memo.store !== ctx.store) Object.assign(memo, { store: ctx.store, cache: undefined, entries: [], loaded: false });
    const r = await ctx.store.loadVersions(memo.cache);
    Object.assign(memo, { cache: r.cache, entries: r.entries, loaded: true });
    return r.entries;
  }

  /** @param {Object} ctx @returns {Object[]} entries of the last load for this folder (empty before the first load) */
  const cachedEntries = (ctx) => (memo.store === ctx.store ? memo.entries : []);

  /** Paints the side rail's numbers from the cached versions (no file reads). @param {Object} ctx @param {{rows:Object[], docs:Object[]}} [built] rows already built from the cache (saves a rebuild) @returns {void} */
  function publishCounts(ctx, built0) {
    const built = built0 || D.buildDashboard(visibleEntries(ctx, cachedEntries(ctx)), rowContext(ctx), ctx.now());
    const tasks = ctx.user ? D.myTasks(built.docs, ctx.user, ctx.now(), { settings: ctx.settings }) : [];
    VT.ui.topbar.setCounts(D.railCounts(built.rows, tasks));
  }

  /** Loads the versions in the background and paints the rail's numbers; never reports an error (screens that show versions do). @param {Object} ctx @returns {Promise<void>} */
  async function refreshCounts(ctx) {
    try {
      await loadEntries(ctx);
      publishCounts(ctx);
    } catch (e) { /* the numbers simply stay empty */ }
  }

  /** @param {Object} ctx @param {Object[]} entries @returns {Object[]} the entries to list: viewing is open to every active user, so all of them */
  const visibleEntries = (ctx, entries) => entries;

  /** @param {Object} ctx @returns {{productName:(id:string)=>string, userName:(id:string)=>string}} name lookups for dashboard.buildDashboard */
  function rowContext(ctx) {
    const users = (ctx.usersDoc && ctx.usersDoc.users) || {};
    return {
      productName: (id) => VT.settings.productName(ctx.settings, id), tagName: (id) => VT.settings.tagName(ctx.settings, id), userName: (id) => (users[id] ? users[id].name : id),
      isMine: (doc) => (ctx.access ? ctx.access.mine([doc]).length === 1 : true)
    };
  }

  /** @param {string} ymd "YYYY-MM-DD" @returns {string} "dd/mm/yyyy" (string split: no time zone shifts) */
  const dmy = (ymd) => (/^\d{4}-\d{2}-\d{2}$/.test(ymd || '') ? ymd.slice(8) + '/' + ymd.slice(5, 7) + '/' + ymd.slice(0, 4) : ymd || '');

  /** Saves text as a download. Replaceable (tests); `text` is written as-is, so a BOM must already be in it. */
  function downloadText(text, filename) {
    const url = root.URL.createObjectURL(new root.Blob([text], { type: 'text/csv;charset=utf-8' }));
    const a = h('a', { href: url, download: filename });
    root.document.body.appendChild(a);
    a.click();
    a.remove();
    root.setTimeout(() => root.URL.revokeObjectURL(url), 1000);
  }

  function warningEls(warnings) {
    const NOTE = { newer: 'גירסה מסכמה חדשה יותר, אינה מוצגת: ' };
    return warnings.map((w) => h('div', { class: w.kind === 'newer' ? 'banner banner-warn' : 'banner banner-error', role: 'alert' },
      (NOTE[w.kind] || 'קובץ פגום או לא קריא, מדולג (לא נדרס): ') + w.file + (w.error ? ' - ' + w.error : '')));
  }

  function alertBadges(row) {
    const groups = {};
    (row.alertList || []).forEach((a) => { (groups[a.kind] = groups[a.kind] || []).push(a.label || ''); });
    return Object.keys(groups).map((kind) => {
      const labels = groups[kind].filter(Boolean);
      return h('span', { class: 'badge badge-' + (kind === 'pastDue' ? 'warn' : kind), title: ALERT_TITLE[kind] || labels.join(', ') },
        ALERT_TEXT[kind] + (groups[kind].length > 1 ? ' ×' + groups[kind].length : ''));
    });
  }

  function rowEl(ctx, row) {
    const open = () => Promise.resolve(ctx.nav('version', { file: row.file })).catch((e) => toast.reportError('פתיחת גירסה', e));
    const cells = (row.stageStates || []).map((s) => h('span', { class: 'stage-cell ' + s.state, title: s.title + ': ' + (STAGE_TEXT[s.state] || s.state) }));
    return h('tr', { class: 'clickable' + ((row.alertList || []).length ? ' has-alert' : ''), tabindex: '0', onClick: open, onKeydown: (e) => { if (e.key === 'Enter') open(); } },
      h('td', { class: 'cell-secondary' }, row.productName),
      h('td', { class: 'cell-title' }, h('span', { class: 'row-link' }, row.versionNumber), row.name ? h('span', { class: 'row-sub' }, row.name) : null),
      h('td', null, h('span', { class: 'tag-list' }, (row.tags || []).map((t) => root.VT.ui.controls.chip(t, 'primary')))),
      h('td', null, h('span', { class: 'status-chip' }, h('span', { class: 'status-dot status-' + row.status, 'aria-hidden': 'true' }), F.statusText(row.status))),
      h('td', { class: 'cell-num' }, dmy(row.plannedRelease)),
      h('td', null, h('span', { class: 'progress' + (row.progressPercent >= 100 ? ' is-done' : '') }, h('span', { style: { width: row.progressPercent + '%' } })), h('span', { class: 'progress-text' }, row.progressPercent + '%')),
      h('td', null, h('span', { class: 'stage-cells pipeline' }, cells)), h('td', null, h('span', { class: 'alert-list' }, alertBadges(row))));
  }

  /**
   * KPI tiles row: each tile shows its count over all rows and toggles the matching "kpi" filter.
   * @param {Object} counts dashboard.kpiCounts result @param {string} active current filters.kpi @param {(key:string)=>void} onPick
   * @returns {HTMLElement}
   */
  function kpiRow(counts, active, onPick) {
    return h('div', { class: 'kpi-row', role: 'group', 'aria-label': 'מדדים' }, KPI_TILES.map((t) => h('button', {
      type: 'button', class: 'kpi kpi-' + t.tone + (active === t.key ? ' is-active' : ''), 'aria-pressed': active === t.key ? 'true' : 'false',
      title: t.hint + (active === t.key ? ' (לחיצה מבטלת את הסינון)' : ' (לחיצה מסננת את הטבלה)'), onClick: () => onPick(t.key)
    }, h('span', { class: 'kpi-icon' }, C.icon(t.icon)), h('span', { class: 'kpi-body' }, h('span', { class: 'kpi-label' }, t.label), h('span', { class: 'kpi-value' }, String(counts[t.key]))))));
  }

  function tableEl(ctx, rows, empty, onSort) {
    const th = (c) => {
      const active = sort.key === c.key;
      const toggle = () => onSort(c.key);
      return h('th', { class: 'sortable' + (active ? ' is-sorted' : ''), tabindex: '0', 'aria-sort': active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none', onClick: toggle, onKeydown: (e) => { if (e.key === 'Enter') toggle(); } },
        c.label, active ? h('span', { class: 'sort-icon', 'aria-hidden': 'true' }, sort.dir === 'asc' ? '↑' : '↓') : null);
    };
    return h('table', { class: 'data' },
      h('thead', null, h('tr', null, COLUMNS.map(th), h('th', null, 'שלבים'), h('th', null, 'התראות'))),
      h('tbody', null, rows.length ? rows.map((r) => rowEl(ctx, r)) : h('tr', { class: 'empty-row' }, h('td', { colspan: String(COLUMNS.length + 2) }, C.emptyState(empty)))));
  }

  /**
   * View renderer for 'dashboard'. Shows the cached rows at once and loads in the background; returns a cleanup that stops the refresh timer.
   * @param {HTMLElement} container @param {Object} ctx app context @returns {function():void}
   */
  function render(container, ctx) {
    const filters = F.loadFilters();
    let built = D.buildDashboard(visibleEntries(ctx, cachedEntries(ctx)), rowContext(ctx), ctx.now());
    let exportable = {};
    let visible = [];
    let busy = false;
    let destroyed = false;
    let timer = null;
    const reported = {};
    const loading = h('span', { class: 'loading-indicator' }, 'טוען…');
    const newVersion = () => Promise.resolve(ctx.nav('versionNew')).catch((e) => toast.reportError('גירסה חדשה', e));
    const results = h('div');
    const kpis = h('div');
    const setupSlot = h('div', { class: 'setup-slot' });
    const barSlot = h('div');
    const drawBar = () => VT.dom.mount(barSlot, F.createBar(ctx, filters, drawResults));

    const reportOnce = (kind, label, message) => {
      if (reported[label + message]) return;
      reported[label + message] = true;
      toast.show(kind, label + ': ' + message);
    };

    function drawResults() {
      visible = D.sortRows(D.filterRows(built.rows, filters, ctx.now()), sort.key, sort.dir);
      let empty = { icon: 'clock', title: 'טוען…', text: '', action: null };
      if (built.rows.length) empty = { icon: 'search', title: 'אין גירסאות שמתאימות לסינון', text: 'נסו לשנות את הסינון או לנקות אותו.', action: null };
      else if (memo.loaded) {
        empty = { icon: 'flow', title: 'אין גירסאות פעילות', text: 'גירסה חדשה נוצרת מתבנית וכוללת את השלבים, השדות והאישורים שלה.',
          action: ctx.readOnly || !VT.ui.access.ownsAny(ctx) ? null : h('button', { type: 'button', class: 'btn', onClick: newVersion }, C.icon('add'), 'יצירת גירסה חדשה') };
      }
      const scoped = D.filterRows(built.rows, { scope: filters.scope, text: filters.text }, ctx.now());
      VT.dom.mount(kpis, kpiRow(D.kpiCounts(scoped, ctx.now()), filters.kpi, (key) => {
        filters.kpi = filters.kpi === key ? '' : key;
        F.saveFilters(filters);
        drawBar();
        drawResults();
      }));
      VT.dom.mount(results, warningEls(built.warnings),
        h('div', { class: 'table-wrap' },
          h('div', { class: 'grid-caption' }, h('span', { class: 'grid-count' }, 'מוצגות ' + visible.length + ' מתוך ' + scoped.length),
            h('span', { class: 'topbar-spacer' }),
            h('div', { class: 'status-legend' }, Object.keys(STAGE_TEXT).map((k) => h('span', null, h('span', { class: 'stage-cell ' + k }), STAGE_TEXT[k])))),
          h('div', { class: 'table-scroll' }, tableEl(ctx, visible, empty, (key) => { sort.dir = sort.key === key && sort.dir === 'asc' ? 'desc' : 'asc'; sort.key = key; drawResults(); }))));
    }

    /** Rebuilds the rows from loaded entries, showing only what the user may see, and notes which of those versions the user may export. */
    function rebuild(entries) {
      const shown = visibleEntries(ctx, entries);
      built = D.buildDashboard(shown, rowContext(ctx), ctx.now());
      publishCounts(ctx, built);
      exportable = {};
      shown.forEach((e) => { if (e.doc) exportable[e.doc.id] = true; }); // exporting is open to everyone
    }

    /** Archives eligible versions found in `entries`; failures become toasts. @returns {Promise<boolean>} true when something was archived */
    async function sweep(entries) {
      if (ctx.readOnly) return false;
      const now = ctx.now();
      const days = VT.settings.getArchiveAfterDays(ctx.settings);
      const candidates = D.archiveCandidates(entries, now, days);
      if (!candidates.length) return false;
      try {
        const r = await VT.archive.sweep(ctx.store, candidates, { now, days });
        r.errors.forEach((e) => reportOnce('error', 'ארכוב נכשל (' + e.file + ')', e.error));
        if (r.archived.length) toast.show('info', 'גירסאות שהועברו לארכיון: ' + r.archived.length);
        return r.archived.length > 0;
      } catch (e) {
        reportOnce('error', 'ארכוב גירסאות', toast.messageOf(e));
        return false;
      }
    }

    async function load() {
      if (busy || destroyed) return;
      busy = true;
      loading.hidden = false;
      try {
        let entries = await loadEntries(ctx);
        if (destroyed) return;
        rebuild(entries);
        drawResults();
        if (await sweep(entries)) {
          entries = await loadEntries(ctx);
          if (destroyed) return;
          rebuild(entries);
          drawResults();
        }
      } catch (e) {
        if (!destroyed) reportOnce('error', 'טעינת גירסאות', toast.messageOf(e));
      } finally {
        busy = false;
        loading.hidden = true;
      }
    }

    function scheduleRefresh() {
      timer = root.setTimeout(async () => {
        if (destroyed) return;
        await load();
        if (!destroyed) scheduleRefresh();
      }, VT.settings.getRefreshSeconds(ctx.settings) * 1000);
    }

    const exportCsv = () => {
      try {
        api.downloadText(VT.csv.dashboardCsv(D.dashboardCsvRows(visible.filter((r) => exportable[r.id]))), 'dashboard-' + String(ctx.now()).slice(0, 10) + '.csv');
      } catch (e) {
        toast.reportError('ייצוא CSV', e);
      }
    };

    VT.dom.mount(container,
      h('div', { class: 'view-header' }, h('div', { class: 'view-title' }, h('h2', null, 'דשבורד'), h('p', { class: 'view-subtitle' }, 'כל הגירסאות הפעילות במבט אחד')), loading, h('span', { class: 'topbar-spacer' }),
        h('div', { class: 'command-bar' },
          VT.ui.access.ownsAny(ctx) ? h('button', { type: 'button', class: 'btn btn-primary', onClick: newVersion }, h('span', { class: 'icon icon-add', 'aria-hidden': 'true' }), 'גירסה חדשה') : null,
          h('button', { type: 'button', class: 'btn btn-command', onClick: exportCsv }, h('span', { class: 'icon icon-download', 'aria-hidden': 'true' }), 'ייצוא CSV'))),
      setupSlot, kpis, barSlot, results);
    // first run: while setup is incomplete no version exists, so the empty KPIs, filters and table give way to the guide
    VT.ui.setupGuide.mountIfIncomplete(setupSlot, ctx).then((shown) => { [kpis, barSlot, results].forEach((n) => { n.hidden = shown; }); })
      .catch((e) => toast.reportError('מדריך ההקמה', e));
    drawBar();
    drawResults();
    load();
    scheduleRefresh();
    return () => {
      destroyed = true;
      if (timer !== null && root.clearTimeout) root.clearTimeout(timer);
    };
  }

  const api = { render, loadEntries, cachedEntries, rowContext, downloadText, dmy, publishCounts, refreshCounts };
  VT.ui.dashboard = api;
  VT.ui.registerView('dashboard', render);
})(window);
