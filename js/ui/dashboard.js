// Dashboard view (SPEC 5.7/5.9): heading with a narrative subtitle, release timeline, segmented views + filters, the versions list grouped by system, empty states, CSV export, auto-refresh, and the archive sweep on each load (the archived copy keeps a component library snapshot); viewing and exporting are open to everyone.
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const D = VT.dashboard;
  const F = VT.ui.dashboardFilters;
  const C = VT.ui.controls;
  const L = VT.ui.dashboardList;
  const FMT = VT.format;
  const toast = VT.ui.toast;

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

  const TASK_PREFS_KEY = 'vt.myTasksPrefs';

  /** @returns {{scope:'current'|'all', product:string}} the saved "my tasks" choice: current stage (default) or all open, and the system filter (localStorage; defaults when unavailable or garbage) */
  function loadTaskPrefs() {
    try {
      const p = JSON.parse(root.localStorage.getItem(TASK_PREFS_KEY));
      return { scope: p && p.scope === 'all' ? 'all' : 'current', product: p && typeof p.product === 'string' ? p.product : '' };
    } catch (e) {
      return { scope: 'current', product: '' };
    }
  }

  /** @param {{scope:string, product:string}} prefs @returns {void} */
  function saveTaskPrefs(prefs) {
    try { root.localStorage.setItem(TASK_PREFS_KEY, JSON.stringify({ scope: prefs.scope === 'all' ? 'all' : 'current', product: prefs.product || '' })); } catch (e) { /* the choice is a convenience */ }
  }

  /** Paints the side rail's numbers from the cached versions (no file reads). @param {Object} ctx @param {{rows:Object[], docs:Object[]}} [built] rows already built from the cache (saves a rebuild) @returns {void} */
  function publishCounts(ctx, built0) {
    const built = built0 || D.buildDashboard(visibleEntries(ctx, cachedEntries(ctx)), rowContext(ctx), ctx.now());
    const tasks = ctx.user ? D.myTasks(built.docs, ctx.user, ctx.now(), { settings: ctx.settings, scope: loadTaskPrefs().scope, isActiveUser: VT.users.activeCheck(ctx.usersDoc) }) : [];
    VT.ui.topbar.setCounts(D.railCounts(built.rows, tasks));
  }

  /**
   * After a successful save of a version: puts the saved document into the cached entry and repaints the rail's numbers at once (QA 25), so "המשימות שלי" does not wait for a screen change.
   * @param {Object} ctx @param {string} file version file name @param {Object} doc the saved document @returns {void}
   */
  function noteSaved(ctx, file, doc) {
    if (memo.store !== ctx.store || !doc) return;
    const entry = memo.entries.find((e) => e.file === file && e.state === 'ok');
    if (!entry) return;
    entry.doc = doc;
    publishCounts(ctx);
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

  /** @param {Object} ctx @returns {{productName:(id:string)=>string, userName:(id:string)=>string, riskRule:(templateId:string)=>Object}} name lookups and the risk rule of a version's template (templateRiskRules, from the last load) for dashboard.buildDashboard */
  function rowContext(ctx) {
    const users = (ctx.usersDoc && ctx.usersDoc.users) || {};
    return {
      productName: (id) => VT.settings.productName(ctx.settings, id), riskRule: (templateId) => VT.ui.templateRiskRules.ruleFor(ctx, templateId), tagName: (id) => VT.settings.tagName(ctx.settings, id), userName: (id) => (users[id] ? users[id].name : id),
      isMine: (doc) => (ctx.access ? ctx.access.mine([doc]).length === 1 : true), isActiveUser: VT.users.activeCheck(ctx.usersDoc)
    };
  }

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
      (NOTE[w.kind] || 'קובץ פגום או לא קריא, מדולג (לא נדרס): ') + w.file + (w.error ? ' - ' + FMT.fileError(w.error) : '')));
  }

  /**
   * The subtitle: "N active versions. M need attention, and the next release is <due> (<number>)."
   * @param {{active:number, attention:number, next:{versionNumber:string, plannedRelease:string}|null}} nar dashboard.narrative @param {string} today "YYYY-MM-DD"
   * @param {()=>void} [onAttention] when given, "N need attention" is a link that calls it (the dashboard selects the 'דורש טיפול' view and scrolls to the list)
   * @returns {(Node|string)[]}
   */
  function subtitleParts(nar, today, onAttention) {
    if (!nar.active) return ['אין גירסאות פעילות.'];
    const out = [(nar.active === 1 ? 'גירסה פעילה אחת. ' : nar.active + ' גירסאות פעילות. ')];
    const nextParts = nar.next ? ['השחרור הבא ' + FMT.dueText(nar.next.plannedRelease, today) + ' (', h('bdi', { dir: 'ltr' }, nar.next.versionNumber), ').'] : null;
    if (nar.attention) {
      const text = nar.attention === 1 ? 'אחת דורשת טיפול' : nar.attention + ' דורשות טיפול';
      out.push(onAttention ? h('button', { type: 'button', class: 'link-btn text-danger dash-attention-link', onClick: onAttention }, text) : h('b', { class: 'text-danger' }, text));
      if (nextParts) out.push(', ו' + nextParts[0], nextParts[1], nextParts[2]); else out.push('.');
    } else if (nextParts) out.push(...nextParts);
    return out;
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
    const subtitle = h('p', { class: 'view-subtitle' });
    const warnSlot = h('div', { class: 'dash-warnings' });
    const timelineSlot = h('div', { class: 'dash-timeline' });
    const listSlot = h('div', { class: 'dash-list' });
    const setupSlot = h('div', { class: 'setup-slot' });
    const toolbar = F.createToolbar(ctx, filters, drawResults);
    const toolbarSlot = h('div', { class: 'dash-toolbar-slot' }, toolbar.el);
    const users = (ctx.usersDoc && ctx.usersDoc.users) || {};
    const env = () => ({
      today: VT.compute.todayStr(ctx.now()), userName: (id) => (users[id] ? users[id].name : id),
      positionName: (id) => (ctx.settings ? VT.settings.roleName(ctx.settings, id) : id)
    });

    const reportOnce = (kind, label, message) => {
      if (reported[label + message]) return;
      reported[label + message] = true;
      toast.show(kind, label + ': ' + message);
    };

    /** "הצגת הכל": every filter off and the "all" view, so the list shows every version. */
    function showAll() {
      Object.assign(filters, D.defaultFilters(), { view: 'all' });
      F.saveFilters(filters);
      toolbar.redraw();
      drawResults();
    }

    /** The subtitle link: switches to the 'דורש טיפול' view and scrolls the list into view. */
    function showAttention() {
      toolbar.setView('attention');
      if (typeof listSlot.scrollIntoView === 'function') listSlot.scrollIntoView({ block: 'start' });
    }

    function emptyEl() {
      if (built.rows.length) {
        return C.emptyState({ icon: 'search', title: 'אין גירסאות שמתאימות לסינון', text: 'נסו לשנות את הסינון או לנקות אותו.',
          action: h('button', { type: 'button', class: 'link-btn', onClick: showAll }, 'הצגת הכל') });
      }
      if (!memo.loaded) return C.emptyState({ icon: 'clock', title: 'טוען…', text: '', action: null });
      return C.emptyState({ icon: 'flow', title: 'אין גירסאות פעילות', text: 'גירסה חדשה נוצרת מתבנית וכוללת את השלבים, השדות והאישורים שלה.',
        action: ctx.readOnly || !VT.ui.access.ownsAny(ctx) ? null : h('button', { type: 'button', class: 'btn', onClick: newVersion }, C.icon('add'), 'יצירת גירסה חדשה') });
    }

    function drawResults() {
      const now = ctx.now();
      const hasRows = built.rows.length > 0;
      const products = ctx.settings && ctx.settings.products ? ctx.settings.products.list : [];
      visible = D.sortRows(D.filterRows(built.rows, filters, now), sort.key, sort.dir);
      toolbar.setCounts(D.viewCounts(built.rows, filters, now));
      VT.dom.mount(subtitle, subtitleParts(D.narrative(built.rows, now), VT.compute.todayStr(now), showAttention));
      timelineSlot.hidden = !hasRows;
      VT.dom.mount(warnSlot, warningEls(built.warnings));
      VT.dom.mount(timelineSlot, hasRows ? VT.ui.dashboardTimeline.createTimeline(ctx, VT.timeline.build(D.filterRows(built.rows, Object.assign({}, filters, { view: '', scope: '' }), now), now, { products })) : null);
      VT.dom.mount(listSlot, L.createList(ctx, D.groupBySystem(visible, products), sort, (key) => { sort.dir = sort.key === key && sort.dir === 'asc' ? 'desc' : 'asc'; sort.key = key; drawResults(); },
        Object.assign(env(), { empty: emptyEl() })));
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
        const CLU = VT.ui.componentLibrary;
        await CLU.load(ctx); // the archived copy keeps a snapshot of its components' definitions (SPEC 5.13); a library that cannot be read only means no snapshot
        const r = await VT.archive.sweep(ctx.store, candidates, { now, days, snapshotFor: (doc) => CLU.snapshotFor(ctx, doc) });
        r.errors.forEach((e) => reportOnce('error', 'ארכוב נכשל (' + e.file + ')', FMT.errorText(e.error)));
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
        let entries = (await Promise.all([loadEntries(ctx), VT.ui.templateRiskRules.load(ctx)]))[0]; // the template rules: once per load, never failing the load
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
        api.downloadText(VT.csv.dashboardCsv(D.dashboardCsvRows(visible.filter((r) => exportable[r.id]))), 'dashboard-' + VT.compute.todayStr(ctx.now()) + '.csv');
      } catch (e) {
        toast.reportError('ייצוא CSV', e);
      }
    };

    VT.dom.mount(container,
      h('div', { class: 'view-header dash-head' }, h('div', { class: 'view-title' }, h('h2', { class: 'page-title' }, 'שחרורים'), subtitle), loading, h('span', { class: 'topbar-spacer' }),
        h('div', { class: 'command-bar' },
          h('button', { type: 'button', class: 'btn', onClick: exportCsv }, 'ייצוא'),
          VT.ui.access.ownsAny(ctx) ? h('button', { type: 'button', class: 'btn btn-primary', onClick: newVersion }, h('span', { class: 'icon icon-add', 'aria-hidden': 'true' }), 'גירסה חדשה') : null)),
      setupSlot, warnSlot, timelineSlot, toolbarSlot, listSlot);
    // first run: while setup is incomplete no version exists, so the empty timeline, filters and list give way to the guide
    VT.ui.setupGuide.mountIfIncomplete(setupSlot, ctx).then((shown) => { [warnSlot, timelineSlot, toolbarSlot, listSlot].forEach((n) => { n.hidden = shown; }); if (!shown) drawResults(); })
      .catch((e) => toast.reportError('מדריך ההקמה', e));
    drawResults();
    load();
    scheduleRefresh();
    return () => {
      destroyed = true;
      if (timer !== null && root.clearTimeout) root.clearTimeout(timer);
    };
  }

  const api = { render, loadEntries, cachedEntries, rowContext, warningEls, downloadText, dmy: L.dmy, publishCounts, refreshCounts, noteSaved, loadTaskPrefs, saveTaskPrefs };
  VT.ui.dashboard = api;
  VT.ui.registerView('dashboard', render);
})(window);
