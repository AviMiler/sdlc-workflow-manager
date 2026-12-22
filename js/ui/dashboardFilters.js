// Dashboard filters (SPEC 5.7): the toolbar (segmented views with counts, keyword search, "סינון נוסף" button, system chip) and the "more filters" panel (system, status, tags, assignee, KPI, date range, clear), persisted in localStorage; also the shared status labels.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const C = root.VT.ui.controls;
  const D = root.VT.dashboard;

  const STORAGE_KEY = 'vt.dashboardFilters';
  /** The status filter (SPEC 5.7): active / on hold; the stage is its own filter. */
  const STATUSES = [{ id: 'active', label: 'פעיל' }, { id: 'on_hold', label: 'מושהה' }];
  const LIFECYCLES = [{ id: 'active', label: 'פעיל' }, { id: 'on_hold', label: 'מושהה' }, { id: 'released', label: 'שוחרר' }, { id: 'cancelled', label: 'בוטל' }];
  const labelIn = (list) => (id) => { const x = list.find((y) => y.id === root.VT.compute.lifecycleOf(id)); return x ? x.label : id; };
  const ANY = { id: '', label: 'הכל' };
  /** Filter keys that a "clear" resets; any non-empty one marks the toolbar as filtered. */
  const KEYS = ['text', 'product', 'status', 'stage', 'tag', 'assignee', 'from', 'to', 'kpi'];
  /** The filters that live in the "more filters" panel (their count is the badge on the button). */
  const PANEL_KEYS = ['product', 'status', 'stage', 'tag', 'assignee', 'from', 'to', 'kpi'];
  const VIEW_LABELS = { all: 'הכל', mine: 'שלי', attention: 'דורש טיפול', week: 'השבוע' };
  const KPI_OPTIONS = [{ id: 'active', label: 'פעילות' }, { id: 'blocked', label: 'חסומות' }, { id: 'overdue', label: 'באיחור' }, { id: 'soon', label: 'שחרור בשבוע הקרוב' }];

  /** @param {Object} ctx @returns {'mine'|'all'} the view a user starts with: their own versions while permissions are enforced, everything otherwise */
  const defaultView = (ctx) => (ctx.access && ctx.access.enforcement === 'on' ? 'mine' : 'all');

  /** @returns {Object} saved filters (defaults when nothing usable is stored or localStorage is unavailable) */
  function loadFilters() {
    try {
      return D.parseFilters(root.localStorage.getItem(STORAGE_KEY));
    } catch (e) {
      return D.defaultFilters();
    }
  }

  /** @param {Object} filters saved to localStorage; failures (private mode, quota) are ignored on purpose: filters are a convenience */
  function saveFilters(filters) {
    try {
      root.localStorage.setItem(STORAGE_KEY, D.serializeFilters(filters));
    } catch (e) { /* not persisted */ }
    root.VT.ui.topbar.syncSystem(); // the rail marks the system that is filtered
  }

  /** @param {Object} filters @returns {number} how many of the panel's filters are set */
  const panelCount = (filters) => PANEL_KEYS.filter((k) => filters[k] && (!Array.isArray(filters[k]) || filters[k].length)).length;

  /**
   * Builds the "more filters" panel. `filters` is mutated in place on every change, saved, and then onChange() is called.
   * Each control sits in a <label> whose text starts with the filter name.
   * @param {Object} ctx app context (settings, usersDoc) @param {Object} filters current filters (dashboard.Filters)
   * @param {()=>void} onChange @param {()=>void} [onClear] called after "נקה סינון" reset the filters (the toolbar redraws itself)
   * @returns {HTMLElement}
   */
  function createBar(ctx, filters, onChange, onClear) {
    const bar = h('div', { class: 'filter-bar dash-more', role: 'group', 'aria-label': 'סינון נוסף' });
    const marks = []; // [{el, keys, base}] re-classed when a value changes, without rebuilding (keeps focus while typing)
    const products = ctx.settings && ctx.settings.products ? ctx.settings.products.list : [];
    const tags = root.VT.settings.tagsOf(ctx.settings || {}).map((t) => ({ id: t.id, label: t.name }));
    const users = ctx.usersDoc ? root.VT.users.listUsers(ctx.usersDoc, { includeHidden: true }).map((u) => ({ id: u.id, label: u.name })) : [];
    /** @returns {string[]} the current stages of the loaded versions (titles), plus the chosen one so it never disappears from the list */
    function stageTitles() {
      const titles = [];
      const add = (t) => { if (t && titles.indexOf(t) === -1) titles.push(t); };
      try {
        root.VT.ui.dashboard.cachedEntries(ctx).forEach((e) => { if (e.state === 'ok' && e.doc && e.doc.stages && root.VT.compute.lifecycleOf(e.doc.meta.status.value) !== 'released') { const cur = root.VT.compute.stageForNow(e.doc); if (cur) add(cur.title); } });
      } catch (e) { /* the stage list is a convenience */ }
      add(filters.stage);
      return titles;
    }
    let stages = stageTitles();
    let stagePill = null;
    let clearBtn = null;

    function refreshMarks() {
      marks.forEach((m) => { m.el.className = m.base + (m.keys.some((k) => filters[k]) ? ' is-active' : ''); });
      if (clearBtn) clearBtn.hidden = !KEYS.some((k) => filters[k]);
    }
    const set = (key) => (value) => { filters[key] = value; saveFilters(filters); refreshMarks(); onChange(); };
    const mark = (el, keys) => { marks.push({ el, keys, base: el.className }); return el; };
    const pill = (key, label, options) => mark(h('label', { class: 'filter-pill' },
      h('span', { class: 'filter-pill-label' }, label), C.select([ANY].concat(options), filters[key], set(key))), [key]);
    const stageFilter = () => pill('stage', 'שלב', stages.map((t) => ({ id: t, label: t })));
    /** The versions load after the panel is built (page refresh): redraws only the stage choices, and only when they changed. */
    bar.syncStages = () => {
      const next = stageTitles();
      if (next.join('\n') === stages.join('\n')) return;
      stages = next;
      const old = stagePill;
      const at = marks.findIndex((m) => m.el === old);
      if (at !== -1) marks.splice(at, 1);
      stagePill = stageFilter();
      old.replaceWith(stagePill);
      refreshMarks();
    };
    const tagFilter = () => mark(h('div', { class: 'filter-pill filter-tags', role: 'group', 'aria-label': 'תגיות' },
      h('span', { class: 'filter-pill-label' }, 'תגיות'),
      root.VT.ui.multiCombo.create(tags, [].concat(filters.tag || []), (ids) => set('tag')(ids.length ? ids : ''), { label: 'סינון לפי תגיות', placeholder: 'הכל', emptyCatalogText: 'אין תגיות' })), ['tag']);
    const date = (key, label) => h('label', { class: 'filter-date' }, h('span', { class: 'filter-date-label' }, label),
      h('input', { type: 'date', value: filters[key], onChange: (e) => set(key)(e.target.value) }));

    function draw() {
      marks.length = 0;
      clearBtn = h('button', { type: 'button', class: 'link-btn', onClick: () => { Object.assign(filters, D.defaultFilters(), { view: defaultView(ctx) }); saveFilters(filters); draw(); onChange(); if (onClear) onClear(); } }, 'נקה סינון');
      root.VT.dom.mount(bar,
        h('div', { class: 'filter-pills' },
          pill('product', 'מערכת', products.map((p) => ({ id: p.id, label: p.name }))),
          pill('status', 'סטטוס', STATUSES),
          (stagePill = stageFilter()),
          tagFilter(),
          pill('assignee', 'אחראי', users),
          pill('kpi', 'מדד', KPI_OPTIONS),
          mark(h('div', { class: 'filter-pill filter-range', role: 'group', 'aria-label': 'טווח תאריכי יעד' }, date('from', 'מתאריך'), date('to', 'עד תאריך')), ['from', 'to'])),
        clearBtn);
      refreshMarks();
    }
    draw();
    return bar;
  }

  /**
   * Builds the toolbar: segmented views (each with its count), the keyword search, the "סינון נוסף" button with the number of active panel filters, a chip for the filtered system, and the panel itself.
   * `filters` is mutated and saved on every change, then onChange() is called. Changing the filters elsewhere (the rail's system buttons) is picked up by redrawing the toolbar.
   * @param {Object} ctx app context @param {Object} filters current filters (dashboard.Filters; an empty view becomes the default view) @param {()=>void} onChange
   * @returns {{el:HTMLElement, setCounts:(counts:{all:number,mine:number,attention:number,week:number})=>void, redraw:()=>void}} setCounts repaints the numbers of the segmented views without rebuilding anything; redraw rebuilds the toolbar from `filters` (after they were changed from outside)
   */
  function createToolbar(ctx, filters, onChange) {
    if (!filters.view) filters.view = defaultView(ctx);
    const el = h('div', { class: 'dash-toolbar' });
    let counts = null;
    let panel = null;
    let moreOpen = panelCount(filters) - (filters.product ? 1 : 0) > 0;
    const segEls = {};
    const numEls = {};
    const moreBadge = h('span', { class: 'dash-more-n' });
    const moreBtn = h('button', { type: 'button', class: 'btn dash-more-btn', 'aria-expanded': 'false', onClick: () => { moreOpen = !moreOpen; paintMore(); } }, 'סינון נוסף', moreBadge);
    const chipSlot = h('span', { class: 'dash-chips' });
    const productName = () => { const p = ((ctx.settings && ctx.settings.products && ctx.settings.products.list) || []).find((x) => x.id === filters.product); return p ? p.name : filters.product; };

    function paintSeg() {
      D.VIEWS.forEach((v) => {
        const on = filters.view === v;
        segEls[v].className = 'seg-btn' + (on ? ' is-active' : '');
        segEls[v].setAttribute('aria-selected', on ? 'true' : 'false');
        segEls[v].tabIndex = on ? 0 : -1;
        numEls[v].textContent = counts && counts[v] ? String(counts[v]) : '';
      });
    }
    function paintMore() {
      const n = panelCount(filters);
      moreBadge.textContent = n ? String(n) : '';
      moreBadge.hidden = !n;
      moreBtn.className = 'btn dash-more-btn' + (n ? ' is-active' : '');
      moreBtn.setAttribute('aria-expanded', moreOpen ? 'true' : 'false');
      panel.hidden = !moreOpen;
      root.VT.dom.mount(chipSlot, filters.product ? h('button', { type: 'button', class: 'dash-chip', title: 'הסרת הסינון לפי מערכת', onClick: () => { filters.product = ''; saveFilters(filters); draw(); onChange(); } },
        'מערכת: ' + productName(), h('span', { class: 'dash-chip-x', 'aria-hidden': 'true' }, '×')) : null);
    }
    const pickView = (v) => { filters.view = v; saveFilters(filters); paintSeg(); onChange(); };
    function onSegKey(e, i) {
      const next = { ArrowLeft: (i + 1) % D.VIEWS.length, ArrowRight: (i - 1 + D.VIEWS.length) % D.VIEWS.length }[e.key];
      if (next === undefined) return;
      e.preventDefault();
      segEls[D.VIEWS[next]].focus();
      pickView(D.VIEWS[next]);
    }

    function draw() {
      const seg = h('div', { class: 'seg dash-seg', role: 'tablist', 'aria-label': 'תצוגה' }, D.VIEWS.map((v, i) => {
        numEls[v] = h('span', { class: 'seg-n' });
        segEls[v] = h('button', { type: 'button', class: 'seg-btn', role: 'tab', 'aria-selected': 'false', dataset: { view: v }, onClick: () => pickView(v), onKeydown: (e) => onSegKey(e, i) }, VIEW_LABELS[v], numEls[v]);
        return segEls[v];
      }));
      const search = h('label', { class: 'dash-search' + (filters.text ? ' is-active' : '') }, h('span', { class: 'visually-hidden' }, 'חיפוש חופשי'), C.icon('search'),
        C.text(filters.text, (value) => { filters.text = value; saveFilters(filters); search.className = 'dash-search' + (value ? ' is-active' : ''); onChange(); },
          { placeholder: 'סינון לפי שם, מספר או תוכן' }));
      panel = createBar(ctx, filters, () => { paintMore(); onChange(); }, () => draw());
      root.VT.dom.mount(el, h('div', { class: 'dash-bar' }, seg, search, moreBtn, chipSlot), panel);
      paintSeg();
      paintMore();
    }
    draw();
    return {
      el,
      setCounts: (c) => { counts = c; paintSeg(); panel.syncStages(); },
      /** Selects a view as if its tab was clicked (saved, list redrawn). */
      setView: (v) => pickView(v),
      redraw: () => { if (!filters.view) filters.view = defaultView(ctx); draw(); }
    };
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.dashboardFilters = { STATUSES, statusText: labelIn(LIFECYCLES), loadFilters, saveFilters, createBar, createToolbar, defaultView, panelCount };
})(window);
