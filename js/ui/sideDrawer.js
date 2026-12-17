// The version form's team notebook ("מחברת צוות"): a small fixed handle on the left screen edge (icon, vertical title, active state) that opens an animated, drag-resizable side pane DOCKED beside the page (the page is narrowed by the pane width through --sidedrawer-w on the root; header with the version name and a close button, a horizontally scrolling tab row (a tab per component of the version, "רשימות", "מסכים"; arrow keys move between tabs) with a slot after it (the "+" of the components), a line above the content (the component suggestion), a save footer, and a full-screen mode a panel can ask for (Esc leaves it first). No counters anywhere. Presentation only: the tabs' content and their rules live in their own panels.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const C = root.VT.ui.controls;

  const DRAWER_ID = 'version-side-drawer';
  const TITLE = 'מחברת צוות';
  const DOCK_VAR = '--sidedrawer-w'; // the open pane's width: css/shell.css narrows the page sheet by it (plus a gap, via --sidedrawer-open)
  const OPEN_VAR = '--sidedrawer-open'; // 1 while the pane is open, absent otherwise (css multiplies the sheet gap by it)
  const WIDTH_KEY = 'vt.drawerWidth';
  const MIN_WIDTH = 360;
  const DEFAULT_WIDTH = 560;
  const MAX_WIDTH = 960;
  const VIEWPORT_SHARE = 0.9; // narrow windows: the pane overlays the page and never covers more than this share of the window
  const DOCKED_SHARE = 0.4; // wide windows: the pane sits beside the page and takes at most this share, so the page is never squeezed to nothing
  const NARROW_BELOW = 1500; // under this window width (css/shell.css, version.css, app.css) the pane overlays instead of docking
  const KEY_STEP = 24;
  let lastTab = null; // the last active tab id, kept for the page session (in memory only)

  /**
   * @param {number} width wanted width in px @param {number} [viewport] window width in px (default 1280)
   * @returns {number} the width kept between MIN_WIDTH and the smaller of MAX_WIDTH and 40% of the window (90% under 1500px, where the pane overlays); a narrow window wins over the minimum
   */
  function clampWidth(width, viewport) {
    const vw = viewport > 0 ? viewport : 1280;
    const max = Math.min(MAX_WIDTH, Math.floor(vw * (vw < NARROW_BELOW ? VIEWPORT_SHARE : DOCKED_SHARE)));
    const w = Number.isFinite(width) ? Math.round(width) : DEFAULT_WIDTH;
    return Math.max(Math.min(MIN_WIDTH, max), Math.min(max, w));
  }

  /** @returns {number} the remembered width (localStorage), or the default; storage trouble is never fatal */
  function storedWidth() {
    try {
      const v = parseInt(root.localStorage.getItem(WIDTH_KEY), 10);
      return Number.isFinite(v) ? v : DEFAULT_WIDTH;
    } catch (e) { return DEFAULT_WIDTH; }
  }

  function rememberWidth(w) {
    try { root.localStorage.setItem(WIDTH_KEY, String(w)); } catch (e) { /* not remembered: the drawer still works */ }
  }

  /**
   * @typedef {Object} DrawerTab
   * @property {string} id
   * @property {string} label tab title (no counts)
   * @property {{el:HTMLElement, update:()=>void}} panel the tab's content
   */

  /**
   * @param {{tabs:DrawerTab[], state:{open:boolean, tab?:string, fullScreen?:boolean}, title?:()=>string, footer?:{el:HTMLElement, update:(visible:boolean)=>void}|null, tabsEnd?:HTMLElement|null, top?:{el:HTMLElement, update:()=>void}|null}} o state lives in the version form's view, so it survives the form being rebuilt; the active tab also survives opening another version (the first tab when the remembered one is not here); title = the version name shown in the drawer header; footer = the inline save bar shown under the tabs' content (the host updates it); tabsEnd = shown right after the tab row; top = a line above the tabs' content
   * @returns {{el:HTMLElement, handle:HTMLElement, drawer:HTMLElement, update:()=>void, toggle:()=>boolean, setOpen:(open:boolean)=>void, select:(id:string)=>void, setWidth:(px:number)=>number, getWidth:()=>number, setFullScreen:(on:boolean)=>void, isFullScreen:()=>boolean, destroy:()=>void}}
   * update() refreshes the active tab, the version name, the open state and the tabs' content; Esc leaves the full screen first, then closes an open drawer (unless a full-screen screen frame is active).
   */
  function create(o) {
    const { tabs, state } = o;
    if (!tabs.some((t) => t.id === state.tab)) state.tab = tabs.some((t) => t.id === lastTab) ? lastTab : tabs[0].id;
    const panelId = (t) => DRAWER_ID + '-' + t.id;
    const tabId = (t) => DRAWER_ID + '-tab-' + t.id;
    const viewport = () => root.innerWidth || 1280;
    let width = clampWidth(storedWidth(), viewport());

    const handle = h('button', { type: 'button', class: 'btn sidedrawer-handle no-print', 'aria-controls': DRAWER_ID, 'aria-expanded': 'false', onClick: () => setOpen(!state.open) },
      C.icon('flow'), h('span', { class: 'sidedrawer-handle-title' }, TITLE));
    const tabBtns = tabs.map((t, i) => h('button', { type: 'button', role: 'tab', id: tabId(t), 'aria-controls': panelId(t), class: 'seg-btn sidedrawer-tab', onClick: () => select(t.id, true), onKeydown: (e) => onTabKey(e, i) }));
    const closeBtn = h('button', { type: 'button', class: 'btn btn-command sidedrawer-close', 'aria-label': 'סגירת הפאנל', onClick: () => setOpen(false, true) }, C.icon('x'), 'סגירה');
    const titleEl = h('h3', { class: 'sidedrawer-title' });
    const panels = tabs.map((t) => h('div', { class: 'sidedrawer-panel', role: 'tabpanel', id: panelId(t), 'aria-labelledby': tabId(t) }, t.panel.el));
    // the resize grip sits on the drawer's physical right edge (the drawer is on the left of the screen)
    const grip = h('div', { class: 'sidedrawer-grip', role: 'separator', 'aria-orientation': 'vertical', 'aria-label': 'שינוי רוחב הפאנל', tabIndex: 0, onKeydown: (e) => onGripKey(e), onPointerdown: (e) => startDrag(e) });
    const drawer = h('aside', { class: 'sidedrawer no-print', id: DRAWER_ID, 'aria-label': TITLE },
      h('div', { class: 'sidedrawer-head' },
        h('div', { class: 'sidedrawer-head-row' }, h('div', { class: 'sidedrawer-heading' }, h('span', { class: 'sidedrawer-kicker' }, TITLE), titleEl), closeBtn),
        h('div', { class: 'sidedrawer-tabrow' }, h('div', { class: 'seg sidedrawer-tabs', role: 'tablist', 'aria-label': 'תוכן הפאנל' }, tabBtns), o.tabsEnd || null)),
      o.top ? o.top.el : null,
      h('div', { class: 'sidedrawer-body' }, panels),
      o.footer ? o.footer.el : null,
      grip);
    const el = h('div', { class: 'sidedrawer-root no-print' }, handle, drawer);

    function onKey(e) {
      if (!e || e.key !== 'Escape' || !state.open) return;
      if (root.VT.ui.embedFrame && root.VT.ui.embedFrame.isActive()) return; // Esc leaves the full-screen frame first
      if (state.fullScreen) { setFullScreen(false); return; } // then the full-screen panel
      setOpen(false, true);
    }
    root.document.addEventListener('keydown', onKey);

    /** @param {number} px wanted width @param {boolean} [remember] keep it in localStorage (end of a drag / key press) @returns {number} the clamped width now in use */
    function setWidth(px, remember) {
      width = clampWidth(px, viewport());
      drawer.style.width = width + 'px';
      handle.style.left = state.open ? width + 'px' : '';
      if (remember) rememberWidth(width);
      dock();
      return width;
    }

    function onGripKey(e) {
      if (!e || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
      if (e.preventDefault) e.preventDefault();
      setWidth(width + (e.key === 'ArrowRight' ? KEY_STEP : -KEY_STEP), true); // the drawer grows towards the right
    }

    function startDrag(e) {
      if (e && e.preventDefault) e.preventDefault();
      const move = (ev) => setWidth(ev.clientX, false); // the drawer starts at the screen's left edge: its width is the pointer's x
      const up = () => {
        root.document.removeEventListener('pointermove', move);
        root.document.removeEventListener('pointerup', up);
        rememberWidth(width);
      };
      root.document.addEventListener('pointermove', move);
      root.document.addEventListener('pointerup', up);
    }

    /** @param {boolean} open @param {boolean} [refocus] return the focus to the handle (closing from inside the drawer) */
    function setOpen(open, refocus) {
      state.open = !!open;
      paint();
      if (refocus && !state.open && handle.focus) handle.focus();
    }

    /** @param {string} id @param {boolean} [focus] move the focus to the tab (keyboard / click) and scroll it into view */
    function select(id, focus) {
      const i = tabs.findIndex((t) => t.id === id);
      if (i === -1) return;
      state.tab = id;
      lastTab = id;
      paint();
      const b = tabBtns[i];
      if (typeof b.scrollIntoView === 'function') b.scrollIntoView({ block: 'nearest', inline: 'nearest' }); // the tab row scrolls: the chosen tab is always in view
      if (focus && b.focus) b.focus();
    }

    /** Tab row keys (roving focus): the app is RTL, so ArrowLeft goes to the next tab; Home / End to the first / last. */
    function onTabKey(e, i) {
      const n = tabs.length;
      const to = { ArrowLeft: (i + 1) % n, ArrowRight: (i - 1 + n) % n, Home: 0, End: n - 1 }[e && e.key];
      if (to === undefined) return;
      if (e.preventDefault) e.preventDefault();
      select(tabs[to].id, true);
    }

    /** @param {boolean} on the pane covers the whole window (a panel's "מסך מלא"); the tab row and the resize grip are hidden meanwhile */
    function setFullScreen(on) {
      state.fullScreen = !!on && state.open;
      paint();
      tabs.forEach((t) => t.panel.update());
    }

    /** Docks the page: the root's --sidedrawer-w is the open pane's width, removed while it is closed (css/shell.css narrows the sheet by it). */
    function dock() {
      const style = root.document.documentElement && root.document.documentElement.style;
      if (!style || typeof style.setProperty !== 'function') return;
      if (state.open) { style.setProperty(DOCK_VAR, width + 'px'); style.setProperty(OPEN_VAR, '1'); }
      else { style.removeProperty(DOCK_VAR); style.removeProperty(OPEN_VAR); }
    }

    function paint() {
      handle.setAttribute('aria-label', TITLE);
      handle.setAttribute('aria-expanded', state.open ? 'true' : 'false');
      handle.className = 'btn sidedrawer-handle no-print' + (state.open ? ' is-open' : '');
      handle.style.left = state.open ? width + 'px' : '';
      titleEl.textContent = o.title ? o.title() : '';
      drawer.hidden = !state.open;
      if (!state.open) state.fullScreen = false;
      drawer.className = 'sidedrawer no-print' + (state.fullScreen ? ' is-fullscreen' : '');
      dock();
      tabs.forEach((t, i) => {
        const active = t.id === state.tab;
        tabBtns[i].textContent = t.label;
        tabBtns[i].tabIndex = active ? 0 : -1;
        tabBtns[i].setAttribute('aria-selected', active ? 'true' : 'false');
        tabBtns[i].className = 'seg-btn sidedrawer-tab' + (active ? ' is-active' : '');
        panels[i].hidden = !active;
      });
    }

    function update() {
      tabs.forEach((t) => t.panel.update());
      if (o.top) o.top.update();
      paint();
    }

    /** A window resize re-clamps the remembered width (so a narrowed window never keeps an over-wide drawer, and widening restores it); the remembered value is not changed. */
    const onResize = () => { setWidth(storedWidth(), false); };
    if (root.addEventListener) root.addEventListener('resize', onResize);

    drawer.style.width = width + 'px';
    paint();
    function destroy() {
      if (state.open) { root.document.documentElement.style.removeProperty(DOCK_VAR); root.document.documentElement.style.removeProperty(OPEN_VAR); } // leaving the form never leaves the page narrowed (the open state itself is kept for a rebuilt form)
      root.document.removeEventListener('keydown', onKey);
      if (root.removeEventListener) root.removeEventListener('resize', onResize);
    }
    return { el, handle, drawer, update, toggle: () => { setOpen(!state.open); return state.open; }, setOpen, select, setWidth: (px) => setWidth(px, true), getWidth: () => width, setFullScreen, isFullScreen: () => !!state.fullScreen, destroy };
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.sideDrawer = { create, clampWidth, MIN_WIDTH, MAX_WIDTH, DEFAULT_WIDTH };
})(window);
