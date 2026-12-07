// The version form's one side drawer: a fixed vertical handle on the screen edge (with the counts) that opens a fixed, scrollable drawer holding two tabs ("רשימות צד", "מסכים מקושרים"). Presentation only: the tabs' content and their rules live in their own panels.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;

  const DRAWER_ID = 'version-side-drawer';
  let lastTab = null; // the last active tab id, kept for the page session (in memory only)

  /**
   * @typedef {Object} DrawerTab
   * @property {string} id
   * @property {string} label tab title (the count is added by the drawer)
   * @property {()=>number} count the number shown in the handle and the tab
   * @property {{el:HTMLElement, update:()=>void}} panel the tab's content
   */

  /**
   * @param {{tabs:DrawerTab[], state:{open:boolean, tab?:string}}} o state lives in the version form's view, so it survives the form being rebuilt; the active tab also survives opening another version
   * @returns {{el:HTMLElement, handle:HTMLElement, drawer:HTMLElement, update:()=>void, toggle:()=>boolean, setOpen:(open:boolean)=>void, select:(id:string)=>void, destroy:()=>void}}
   * update() refreshes the counts, the active tab and the open state, and the tabs' content; Esc closes an open drawer (unless a full-screen screen frame is active).
   */
  function create(o) {
    const { tabs, state } = o;
    if (!tabs.some((t) => t.id === state.tab)) state.tab = tabs.some((t) => t.id === lastTab) ? lastTab : tabs[0].id;
    const panelId = (t) => DRAWER_ID + '-' + t.id;
    const tabId = (t) => DRAWER_ID + '-tab-' + t.id;

    const handle = h('button', { type: 'button', class: 'btn sidedrawer-handle no-print', 'aria-controls': DRAWER_ID, 'aria-expanded': 'false', onClick: () => setOpen(!state.open) });
    const tabBtns = tabs.map((t) => h('button', { type: 'button', role: 'tab', id: tabId(t), 'aria-controls': panelId(t), class: 'btn sidedrawer-tab', onClick: () => select(t.id) }));
    const closeBtn = h('button', { type: 'button', class: 'btn btn-command', 'aria-label': 'סגירת הפאנל', onClick: () => setOpen(false, true) }, 'סגירה');
    const panels = tabs.map((t) => h('div', { class: 'sidedrawer-panel', role: 'tabpanel', id: panelId(t), 'aria-labelledby': tabId(t) }, t.panel.el));
    const drawer = h('aside', { class: 'sidedrawer no-print', id: DRAWER_ID, 'aria-label': tabs.map((t) => t.label).join(' ו') },
      h('div', { class: 'sidedrawer-head' }, h('div', { class: 'sidedrawer-tabs', role: 'tablist', 'aria-label': 'תוכן הפאנל' }, tabBtns), closeBtn),
      h('div', { class: 'sidedrawer-body' }, panels));
    const el = h('div', { class: 'sidedrawer-root no-print' }, handle, drawer);

    function onKey(e) {
      if (!e || e.key !== 'Escape' || !state.open) return;
      if (root.VT.ui.embedFrame && root.VT.ui.embedFrame.isActive()) return; // Esc leaves the full-screen frame first
      setOpen(false, true);
    }
    root.document.addEventListener('keydown', onKey);

    /** @param {boolean} open @param {boolean} [refocus] return the focus to the handle (closing from inside the drawer) */
    function setOpen(open, refocus) {
      state.open = !!open;
      paint();
      if (refocus && !state.open && handle.focus) handle.focus();
    }

    function select(id) {
      if (!tabs.some((t) => t.id === id)) return;
      state.tab = id;
      lastTab = id;
      paint();
    }

    function paint() {
      const counts = tabs.map((t) => t.label + ' (' + t.count() + ')');
      handle.textContent = counts.join(' · ');
      handle.setAttribute('aria-expanded', state.open ? 'true' : 'false');
      handle.className = 'btn sidedrawer-handle no-print' + (state.open ? ' is-open' : '');
      drawer.hidden = !state.open;
      tabs.forEach((t, i) => {
        const active = t.id === state.tab;
        tabBtns[i].textContent = counts[i];
        tabBtns[i].setAttribute('aria-selected', active ? 'true' : 'false');
        tabBtns[i].className = 'btn sidedrawer-tab' + (active ? ' is-active' : '');
        panels[i].hidden = !active;
      });
    }

    function update() {
      tabs.forEach((t) => t.panel.update());
      paint();
    }

    paint();
    return { el, handle, drawer, update, toggle: () => { setOpen(!state.open); return state.open; }, setOpen, select, destroy: () => root.document.removeEventListener('keydown', onKey) };
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.sideDrawer = { create };
})(window);
