// Permissions screen kit: the tab bar and panels, KPI tiles, person/status/scope chips, the search box with in-place row filtering, and focus capture/restore across the screen's full redraws.
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const C = VT.ui.controls;
  const SET = VT.settings;

  const TABS = [{ id: 'overview', label: 'סקירה' }, { id: 'users', label: 'משתמשים' }, { id: 'roles', label: 'רולים' }, { id: 'positions', label: 'תפקידים לרולים' }, { id: 'manager', label: 'מנהל גירסה' }];
  const STATUS = { active: ['ok', 'פעיל'], pending: ['warn', 'ממתין לאישור'], provisioned: ['info', 'הוקם מראש'], rejected: ['danger', 'נדחה'] };
  const SCOPES = { G: ['כללי', 'חל על כל הכלי'], V: ['גירסה', 'חל על גירסה שהמשתמש חבר בה'], P: ['מערכת', 'חל על מערכת'], PV: ['מערכת/גירסה', 'חל על מערכת או על גירסה'] };

  /**
   * Registers a node under a key so the screen can give it the focus again after a redraw.
   * @param {{nodes:Object<string,HTMLElement>}} env @param {string} key unique within one draw @param {HTMLElement} node @returns {HTMLElement} the same node
   */
  function focusKey(env, key, node) {
    node.dataset.focusKey = key;
    env.nodes[key] = node;
    return node;
  }

  /** @returns {{key:string, start:(number|null), end:(number|null)}|null} the focused registered node (see focusKey) and its caret, or null */
  function captureFocus() {
    const el = root.document.activeElement;
    const key = el && el.dataset && el.dataset.focusKey;
    return key ? { key, start: typeof el.selectionStart === 'number' ? el.selectionStart : null, end: typeof el.selectionEnd === 'number' ? el.selectionEnd : null } : null;
  }

  /** Focuses the node now registered under the captured key again (and its caret), when it exists. @param {Object} env @param {{key:string,start:*,end:*}|null} saved @returns {void} */
  function restoreFocus(env, saved) {
    const node = saved && env.nodes[saved.key];
    if (!node) return;
    node.focus();
    if (saved.start !== null && typeof node.setSelectionRange === 'function') {
      try { node.setSelectionRange(saved.start, saved.end); } catch (e) { /* input types without a caret */ }
    }
  }

  /**
   * The tablist. Arrow keys move between tabs (the app is RTL: ArrowLeft goes to the next one), Home/End jump; a tab change goes through env.show (redraws the screen) and keeps the focus on the tab.
   * @param {Object} env permissions screen environment (state.tab, nodes, show) @param {{users?:number}} counts badge numbers (hidden at 0)
   * @returns {HTMLElement}
   */
  function tabBar(env, counts) {
    const select = (id, focus) => {
      return env.show(id).then(() => { if (focus && env.nodes['tab:' + id]) env.nodes['tab:' + id].focus(); });
    };
    const onKey = (e, i) => {
      const n = TABS.length;
      const next = { ArrowLeft: (i + 1) % n, ArrowRight: (i - 1 + n) % n, Home: 0, End: n - 1 }[e.key];
      if (next === undefined) return;
      e.preventDefault();
      select(TABS[next].id, true);
    };
    const buttons = TABS.map((t, i) => {
      const on = t.id === env.state.tab;
      const count = (counts && counts[t.id]) || 0;
      return focusKey(env, 'tab:' + t.id, h('button', {
        type: 'button', role: 'tab', id: 'ptab-' + t.id, class: 'perm-tab' + (on ? ' is-active' : ''), 'aria-selected': on ? 'true' : 'false', 'aria-controls': 'ppanel-' + t.id,
        tabIndex: on ? 0 : -1, dataset: { tab: t.id }, onClick: () => select(t.id, false), onKeydown: (e) => onKey(e, i)
      }, t.label, count ? Object.assign(C.chip(String(count), 'warn'), { className: 'chip chip-warn perm-tab-badge' }) : null));
    });
    return h('div', { class: 'perm-tabs', role: 'tablist', 'aria-label': 'אזורי ניהול ההרשאות' }, buttons);
  }

  /** @param {string} id tab id @param {...*} children @returns {HTMLElement} the tabpanel of that tab */
  function panel(id, children) {
    return h('div', { class: 'perm-panel', role: 'tabpanel', id: 'ppanel-' + id, 'aria-labelledby': 'ptab-' + id }, children);
  }

  /**
   * @param {{key:string, label:string, value:number, icon:string, tone?:'info'|'warn'|'ok'|'danger', onClick:()=>void, hint?:string}[]} items
   * @returns {HTMLElement} a row of clickable KPI tiles (the dashboard's tile look)
   */
  function kpis(items) {
    return h('div', { class: 'kpi-row perm-kpis', role: 'group', 'aria-label': 'מדדים' }, items.map((it) => h('button', {
      type: 'button', class: 'kpi' + (it.tone ? ' kpi-' + it.tone : ''), dataset: { kpi: it.key }, title: it.hint || null, onClick: it.onClick
    }, h('span', { class: 'kpi-icon' }, C.icon(it.icon)), h('span', { class: 'kpi-body' }, h('span', { class: 'kpi-label' }, it.label), h('span', { class: 'kpi-value' }, String(it.value))))));
  }

  /** @param {string} name @returns {HTMLElement} avatar with initials, then the name */
  function person(name) {
    return h('span', { class: 'perm-person' }, h('span', { class: 'avatar avatar-sm', 'aria-hidden': 'true' }, VT.ui.topbar.initials(name)), h('span', { class: 'perm-person-name' }, name));
  }

  /** @param {string} status 'active'|'pending'|'provisioned'|'rejected' @param {boolean} [hidden] a hidden user shows "מוסתר" whatever the status @returns {HTMLElement} status chip */
  function statusChip(status, hidden) {
    if (hidden) return C.chip('מוסתר', 'neutral');
    const s = STATUS[status];
    return s ? C.chip(s[1], s[0]) : C.chip(String(status), 'neutral');
  }

  /** @param {'G'|'V'|'P'|'PV'} scope catalog scope @returns {HTMLElement} small tag naming where an object applies, with an explanation as tooltip */
  function scopeTag(scope) {
    const s = SCOPES[scope] || [String(scope), ''];
    return h('span', { class: 'scope-tag', title: s[1] }, s[0]);
  }

  /** @param {{ctx:Object}} env @returns {{id:string, name:string}[]} the positions that can be mapped to roles: visible, with an id of the allowed form */
  function mappablePositions(env) {
    return SET.positionsOf(env.ctx.settings).list.filter((p) => !p.hidden && /^[a-z][a-z0-9_]*$/.test(p.id));
  }

  /**
   * Search box with a magnifier. Typing calls onInput on every keystroke (no redraw needed by the caller).
   * @param {Object} env @param {string} key focus key @param {string} label accessible name and placeholder @param {string} value stored query @param {(text:string)=>void} onInput @returns {HTMLElement}
   */
  function searchBox(env, key, label, value, onInput) {
    return h('div', { class: 'filter-search' }, C.icon('search'),
      focusKey(env, key, C.text(value, onInput, { placeholder: label, 'aria-label': label, autocomplete: 'off' })));
  }

  /**
   * Shows only the rows whose dataset.search contains the query (case-insensitive), in place.
   * @param {HTMLElement[]} nodes rows with dataset.search @param {string} query @param {HTMLElement} [emptyEl] shown only when a query matches nothing
   * @returns {number} how many rows are shown
   */
  function filterRows(nodes, query, emptyEl) {
    const q = String(query || '').trim().toLowerCase();
    let shown = 0;
    nodes.forEach((n) => {
      const hit = !q || String(n.dataset.search || '').toLowerCase().indexOf(q) !== -1;
      n.hidden = !hit;
      if (hit) shown++;
    });
    if (emptyEl) emptyEl.hidden = !(q && nodes.length && !shown);
    return shown;
  }

  const VTui = (VT.ui = VT.ui || {});
  VTui.permissionsKit = { TABS, tabBar, panel, kpis, person, statusChip, scopeTag, mappablePositions, searchBox, focusKey, captureFocus, restoreFocus, filterRows };
})(window);
