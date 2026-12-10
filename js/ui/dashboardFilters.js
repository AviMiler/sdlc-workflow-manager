// Dashboard filter bar (SPEC 5.7): keyword search, product/status/tag/assignee pill filters, the "mine / all" scope, date range and a clear link, persisted in localStorage; also the shared status labels.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const C = root.VT.ui.controls;
  const D = root.VT.dashboard;

  const STORAGE_KEY = 'vt.dashboardFilters';
  const STATUSES = [
    { id: 'planning', label: 'תכנון' }, { id: 'development', label: 'פיתוח' }, { id: 'testing', label: 'בדיקות' }, { id: 'ready', label: 'מוכן' },
    { id: 'released', label: 'שוחרר' }, { id: 'cancelled', label: 'בוטל' }, { id: 'on_hold', label: 'מושהה' }
  ];
  const labelIn = (list) => (id) => { const x = list.find((y) => y.id === id); return x ? x.label : id; };
  const ANY = { id: '', label: 'הכל' };
  /** Filter keys that a "clear" resets; any non-empty one marks the bar as filtered. */
  const KEYS = ['text', 'product', 'status', 'tag', 'assignee', 'from', 'to', 'kpi'];
  const SCOPES = [{ id: 'mine', label: 'שלי' }, { id: 'all', label: 'הכל' }];

  /** @param {Object} ctx @returns {'mine'|'all'} the scope a user starts with: their own versions while permissions are enforced, everything otherwise */
  const defaultScope = (ctx) => (ctx.access && ctx.access.enforcement === 'on' ? 'mine' : 'all');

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

  /**
   * Builds the filter bar. `filters` is mutated in place on every change, saved, and then onChange() is called.
   * Each control sits in a <label> whose text starts with the filter name.
   * @param {Object} ctx app context (settings, usersDoc) @param {Object} filters current filters (dashboard.Filters)
   * @param {()=>void} onChange
   * @returns {HTMLElement}
   */
  function createBar(ctx, filters, onChange) {
    const bar = h('div', { class: 'filter-bar', role: 'search' });
    if (!filters.scope) filters.scope = defaultScope(ctx);
    const marks = []; // [{el, keys, base}] re-classed when a value changes, without rebuilding (keeps focus while typing)
    const products = ctx.settings && ctx.settings.products ? ctx.settings.products.list : [];
    const tags = root.VT.settings.tagsOf(ctx.settings || {}).map((t) => ({ id: t.id, label: t.name }));
    const users = ctx.usersDoc ? root.VT.users.listUsers(ctx.usersDoc, { includeHidden: true }).map((u) => ({ id: u.id, label: u.name })) : [];
    let clearBtn = null;

    function refreshMarks() {
      marks.forEach((m) => { m.el.className = m.base + (m.keys.some((k) => filters[k]) ? ' is-active' : ''); });
      if (clearBtn) clearBtn.hidden = !KEYS.some((k) => filters[k]);
    }
    const set = (key) => (value) => { filters[key] = value; saveFilters(filters); refreshMarks(); onChange(); };
    const mark = (el, keys) => { marks.push({ el, keys, base: el.className }); return el; };
    const pill = (key, label, options) => mark(h('label', { class: 'filter-pill' },
      h('span', { class: 'filter-pill-label' }, label), C.select([ANY].concat(options), filters[key], set(key))), [key]);
    const tagFilter = () => mark(h('div', { class: 'filter-pill filter-tags', role: 'group', 'aria-label': 'תגיות' },
      h('span', { class: 'filter-pill-label' }, 'תגיות'),
      root.VT.ui.multiCombo.create(tags, [].concat(filters.tag || []), (ids) => set('tag')(ids.length ? ids : ''), { label: 'סינון לפי תגיות', placeholder: 'הכל', emptyCatalogText: 'אין תגיות' })), ['tag']);
    const date = (key, label) => h('label', { class: 'filter-date' }, h('span', { class: 'filter-date-label' }, label),
      h('input', { type: 'date', value: filters[key], onChange: (e) => set(key)(e.target.value) }));

    function draw() {
      marks.length = 0;
      clearBtn = h('button', { type: 'button', class: 'link-btn', onClick: () => { Object.assign(filters, D.defaultFilters(), { scope: defaultScope(ctx) }); saveFilters(filters); draw(); onChange(); } }, 'נקה סינון');
      root.VT.dom.mount(bar,
        mark(h('label', { class: 'filter-search' }, h('span', { class: 'visually-hidden' }, 'חיפוש חופשי'), h('span', { class: 'icon icon-search', 'aria-hidden': 'true' }),
          C.text(filters.text, set('text'), { placeholder: 'סינון לפי שם, גירסה, מערכת, הערות או תוכן רשימות' })), ['text']),
        h('div', { class: 'filter-pills' },
          pill('product', 'מערכת', products.map((p) => ({ id: p.id, label: p.name }))),
          pill('status', 'סטטוס', STATUSES),
          tagFilter(),
          h('label', { class: 'filter-pill' }, h('span', { class: 'filter-pill-label' }, 'הצגה'), C.select(SCOPES, filters.scope, set('scope'))),
          pill('assignee', 'אחראי', users),
          mark(h('div', { class: 'filter-pill filter-range', role: 'group', 'aria-label': 'טווח תאריכי יעד' }, date('from', 'מתאריך'), date('to', 'עד תאריך')), ['from', 'to'])),
        clearBtn);
      refreshMarks();
    }
    draw();
    return bar;
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.dashboardFilters = { STATUSES, statusText: labelIn(STATUSES), loadFilters, saveFilters, createBar };
})(window);
