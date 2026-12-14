// Quick-jump palette (Ctrl/Cmd+K or the rail's search button): a dialog in #modal-root listing the screens the user may open, the systems (open the dashboard filtered to one) and every version; type to filter, arrows + Enter to go, Esc or a click outside to close.
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const toast = VT.ui.toast;
  const P = VT.palette;

  /** The open palette ({el, close}) or null; `bound` is the app context the shortcut opens it with. */
  let open_ = null;
  let bound = null;

  /** @param {Object} ctx app context @returns {{id:string,label:string}[]} screens the user may open, then the new-version and setup-guide screens */
  function screensFor(ctx) {
    const T = VT.ui.topbar;
    const out = T.TABS.filter((t) => T.tabAllowed(ctx, t.id)).map((t) => ({ id: t.id, label: t.label }));
    if (!ctx.readOnly && VT.ui.access.ownsAny(ctx)) out.push({ id: 'versionNew', label: 'גירסה חדשה' });
    out.push({ id: 'setup', label: 'מדריך הקמה' });
    return out;
  }

  /** @param {Object} ctx @returns {{id:string,name:string}[]} the active systems, in settings order */
  const systemsFor = (ctx) => (ctx.settings && ctx.settings.products ? VT.settings.activeProducts(ctx.settings) : []).map((p) => ({ id: p.id, name: p.name }));

  /** @param {Object} ctx @returns {Object[]} dashboard rows of the versions loaded so far (shared cache; empty before the first load) */
  function versionRows(ctx) {
    return VT.dashboard.buildDashboard(VT.ui.dashboard.cachedEntries(ctx), VT.ui.dashboard.rowContext(ctx), ctx.now()).rows;
  }

  /** @returns {boolean} whether the palette is on screen */
  const isOpen = () => !!open_ && root.document.getElementById('modal-root').contains(open_.el);

  /** @returns {void} closes the palette and gives the focus back to where it was */
  function close() {
    if (!open_) return;
    const { el, restore, onKey } = open_;
    open_ = null;
    root.document.removeEventListener('keydown', onKey);
    el.remove();
    if (restore && typeof restore.focus === 'function') restore.focus();
  }

  /**
   * Opens the palette (a second call while it is open does nothing).
   * @param {Object} [ctx] app context; defaults to the one given to bind() @returns {void}
   */
  function open(ctx) {
    const app = ctx || bound;
    if (!app || isOpen()) return;
    const screens = screensFor(app);
    const systems = systemsFor(app);
    let items = P.buildItems(screens, versionRows(app), systems);
    let shown = [];
    let selected = 0;
    const input = h('input', {
      type: 'text', class: 'palette-input', role: 'combobox', 'aria-label': 'חיפוש', 'aria-controls': 'palette-list', 'aria-expanded': 'true',
      'aria-autocomplete': 'list', placeholder: 'חיפוש גירסה או מסך', autocomplete: 'off', spellcheck: 'false'
    });
    const list = h('ul', { class: 'palette-list', id: 'palette-list', role: 'listbox', 'aria-label': 'תוצאות' });

    const go = (item) => {
      close();
      let done;
      if (item.kind === 'version') done = app.nav('version', { file: item.id });
      else if (item.kind === 'system') {
        // same as the rail's system button: set the dashboard's saved product filter, then open the dashboard
        const F = VT.ui.dashboardFilters;
        const filters = F.loadFilters();
        filters.product = item.id;
        F.saveFilters(filters);
        done = app.nav('dashboard');
      } else done = app.nav(item.id);
      Promise.resolve(done).catch((e) => toast.reportError('מעבר', e));
    };
    function draw() {
      shown = P.match(items, input.value);
      selected = P.moveSelection(selected, 0, shown.length);
      VT.dom.mount(list, shown.length ? shown.map((it, i) => h('li', { role: 'presentation' },
        h('button', { type: 'button', id: 'palette-opt-' + i, class: 'palette-item' + (i === selected ? ' is-active' : ''), role: 'option', 'aria-selected': i === selected ? 'true' : 'false', tabindex: '-1', onClick: () => go(it) },
          h('span', { class: 'palette-label' }, it.label), h('small', null, it.sub))))
        : h('li', { class: 'palette-empty', role: 'presentation' }, 'לא נמצא'));
      if (shown.length) input.setAttribute('aria-activedescendant', 'palette-opt-' + selected); else input.removeAttribute('aria-activedescendant');
    }
    const move = (delta) => { selected = P.moveSelection(selected, delta, shown.length); draw(); };
    input.addEventListener('input', () => { selected = 0; draw(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); move(1); } else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); } else if (e.key === 'Enter' && shown[selected]) { e.preventDefault(); go(shown[selected]); }
    });
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    const scrim = h('div', { class: 'palette-scrim', onClick: (e) => { if (e.target === scrim) close(); } },
      h('div', { class: 'palette', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'חיפוש ומעבר' }, input, list));
    open_ = { el: scrim, restore: root.document.activeElement, onKey };
    root.document.getElementById('modal-root').appendChild(scrim);
    root.document.addEventListener('keydown', onKey);
    draw();
    input.focus();
    if (!VT.ui.dashboard.cachedEntries(app).length) {
      VT.ui.dashboard.loadEntries(app).then(() => {
        if (!isOpen() || open_.el !== scrim) return;
        items = P.buildItems(screens, versionRows(app), systems);
        draw();
      }).catch(() => { /* the screens stay usable; a load error is reported by the screens that load versions */ });
    }
  }

  /** @param {Object} ctx app context that Ctrl+K opens the palette with @returns {void} */
  function bind(ctx) { bound = ctx; }

  VT.ui.palette = { open, close, isOpen, bind };
})(window);
