// App shell: the side rail (#topbar): brand, Ctrl+K search trigger, navigation tabs (releases, state of the systems, my tasks, templates, component library, archive, AI approvals; then, under a "ניהול" heading, settings, permissions, MCP tools) with live counts (permissions: waiting registration requests; AI approvals: the user's pending requests), the systems list (filters the dashboard), and the user menu (roles / theme switch / setup guide / switch-user) at the bottom.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const toast = root.VT.ui.toast;

  const TABS = [
    { id: 'dashboard', label: 'שחרורים' },
    { id: 'systems', label: 'מצב המערכות' },
    { id: 'myTasks', label: 'המשימות שלי' },
    { id: 'templates', label: 'תבניות' },
    { id: 'components', label: 'ספריית רכיבים' },
    { id: 'archive', label: 'ארכיון' },
    { id: 'aiApprovals', label: 'אישורי AI' },
    { id: 'settings', label: 'הגדרות', admin: true },
    { id: 'permissions', label: 'הרשאות', admin: true },
    { id: 'mcp', label: 'MCP', admin: true }
  ];
  const THEME_OPTIONS = [{ id: 'light', label: 'בהיר', icon: 'sun' }, { id: 'dark', label: 'כהה', icon: 'moon' }, { id: 'system', label: 'אוטומטי', icon: 'monitor' }];

  /** @param {Object} ctx @param {string} tabId @returns {boolean} whether the signed-in user may use the tab (a tab whose screen would only refuse is not offered) */
  function tabAllowed(ctx, tabId) {
    const A = root.VT.ui.access;
    if (tabId === 'templates') return A.canAnywhere(ctx, 'template.view');
    if (tabId === 'settings') return A.canAnywhere(ctx, 'products.manage') || A.canAnywhere(ctx, 'settings.manage');
    if (tabId === 'permissions') return A.can(ctx, 'permissions.manage');
    if (tabId === 'mcp') return A.can(ctx, 'mcp.manage');
    return true;
  }

  let lastTab = TABS[0].id;
  /** The open user menu ({wrap, close}) so one document listener can close it on an outside click or Escape. */
  let openMenu = null;
  let docListening = false;

  /** @param {string} cls icon modifier (css/shell.css) @returns {HTMLElement} decorative 16px line icon */
  const icon = (cls) => h('span', { class: 'icon icon-' + cls, 'aria-hidden': 'true' });

  /** @param {string} name @returns {string} up to two initials ("דנה כהן" -> "דכ") */
  function initials(name) {
    return String(name || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w.charAt(0)).join('') || '?';
  }

  function listenDocument() {
    if (docListening || !root.document.addEventListener) return;
    docListening = true;
    root.document.addEventListener('mousedown', (e) => { if (openMenu && !openMenu.wrap.contains(e.target)) openMenu.close(); });
    root.document.addEventListener('keydown', (e) => { if (openMenu && e.key === 'Escape') openMenu.close(); });
  }

  /** Avatar button + dropdown with the user's name, roles and account actions. */
  function userMenu(ctx, safe) {
    const roles = (ctx.user.roles || []).map((id) => (ctx.settings ? root.VT.settings.roleName(ctx.settings, id) : id)).join(', ');
    const firstRole = (ctx.user.roles || []).slice(0, 1).map((id) => (ctx.settings ? root.VT.settings.roleName(ctx.settings, id) : id))[0] || '';
    const tone = 'tone-' + (root.VT.format.toneIndex(ctx.user.id, 6) + 1);
    const menu = h('div', { class: 'user-menu is-up', role: 'menu', hidden: true });
    const btn = h('button', { type: 'button', class: 'user-btn', 'aria-haspopup': 'menu', 'aria-expanded': 'false', title: ctx.user.name },
      h('span', { class: 'avatar ' + tone }, initials(ctx.user.name)),
      h('span', { class: 'user-btn-text' }, h('span', { class: 'user-btn-name' }, ctx.user.name), firstRole ? h('small', { class: 'user-btn-role' }, firstRole) : null));
    const wrap = h('div', { class: 'user-menu-wrap' }, btn, menu);
    const close = () => { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); if (openMenu && openMenu.wrap === wrap) openMenu = null; };
    btn.addEventListener('click', () => {
      if (!menu.hidden) { close(); return; }
      menu.hidden = false;
      btn.setAttribute('aria-expanded', 'true');
      openMenu = { wrap, close };
    });
    const item = (iconCls, label, fn) => h('button', { type: 'button', class: 'menu-item', role: 'menuitem', onClick: () => { close(); safe(label, fn)(); } }, icon(iconCls), label);
    const theme = root.VT.ui.theme;
    root.VT.dom.mount(menu,
      h('div', { class: 'user-menu-head' }, h('span', { class: 'avatar avatar-lg ' + tone }, initials(ctx.user.name)),
        h('div', { class: 'user-menu-id' }, h('div', { class: 'user-menu-name' }, ctx.user.name), roles ? h('div', { class: 'user-menu-roles' }, roles) : null)),
      h('div', { class: 'user-menu-section' }, h('div', { class: 'user-menu-label' }, 'ערכת נושא'),
        root.VT.ui.controls.seg(THEME_OPTIONS, theme.get(), (mode) => theme.set(mode), { label: 'ערכת נושא' })),
      h('div', { class: 'menu-sep', role: 'separator' }),
      item('person', 'התפקידים שלי', ctx.editRoles),
      item('flow', 'מדריך הקמה', () => ctx.nav('setup')),
      item('switch', 'החלף משתמש', ctx.switchUser));
    listenDocument();
    return wrap;
  }

  /** Elements whose number is painted by setCounts, rebuilt by every render: tab id -> button, system id -> button. */
  let countEls = { tabs: {}, sys: {} };
  /** Last numbers given to setCounts; render paints them again so they do not vanish on every navigation. */
  let counts = null;
  let currentView = '';
  /** The signed-in user's pending AI approval requests (aiApprovalsView.refreshCount), painted again by every render. */
  let approvals = 0;

  /** Shows `n` on a rail button through its data-count attribute (CSS prints it; the button text stays the plain label). Zero or missing shows nothing. */
  function paintCount(el, n) {
    if (!el) return;
    if (n > 0) el.setAttribute('data-count', String(n)); else el.removeAttribute('data-count');
  }

  /**
   * Paints the numbers on the rail without re-rendering it (an open user menu stays open).
   * @param {{versions:number, myTasks:number, byProduct:Object<string,number>}} c dashboard.railCounts result
   * @returns {void}
   */
  function setCounts(c) {
    counts = c;
    paintCount(countEls.tabs.dashboard, c.versions);
    paintCount(countEls.tabs.myTasks, c.myTasks);
    Object.keys(countEls.sys).forEach((id) => paintCount(countEls.sys[id], c.byProduct[id]));
  }

  /** Paints the number of registration requests waiting for approval on the permissions tab; only a holder of permissions.manage sees it. @param {Object} ctx @returns {void} */
  function paintRequests(ctx) {
    const manager = !!(ctx.access && ctx.access.objects && ctx.access.objects.includes('permissions.manage'));
    const n = manager && ctx.usersDoc ? root.VT.users.listUsers(ctx.usersDoc).filter((u) => u.status === 'pending').length : 0;
    paintCount(countEls.tabs.permissions, n);
  }

  /** Paints the number of the signed-in user's AI approval requests that wait for them on the "אישורי AI" tab. @param {number} n @returns {void} */
  function paintApprovals(n) {
    approvals = n;
    paintCount(countEls.tabs.aiApprovals, n);
  }

  /** Marks the system button that matches the dashboard's saved product filter (only while the dashboard is shown). @returns {void} */
  function syncSystem() {
    const product = root.VT.ui.dashboardFilters.loadFilters().product;
    Object.keys(countEls.sys).forEach((id) => {
      const on = currentView === 'dashboard' && product === id;
      countEls.sys[id].className = 'rail-sys' + (on ? ' active' : '');
      countEls.sys[id].setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  /** A system button: sets the dashboard's product filter (clicking the marked one clears it) and opens the dashboard. */
  function systemBtn(ctx, product) {
    const F = root.VT.ui.dashboardFilters;
    const tone = root.VT.settings.productTone(ctx.settings, product.id);
    const el = h('button', { type: 'button', class: 'rail-sys', title: product.name, 'aria-pressed': 'false', onClick: () => {
      const filters = F.loadFilters();
      filters.product = currentView === 'dashboard' && filters.product === product.id ? '' : product.id;
      F.saveFilters(filters);
      Promise.resolve(ctx.nav('dashboard')).catch((e) => toast.reportError('מעבר לשחרורים', e));
    } }, h('span', { class: 'sys-dot sys-' + tone, 'aria-hidden': 'true' }), h('span', { class: 'rail-sys-name' }, product.name));
    countEls.sys[product.id] = el;
    return el;
  }

  /**
   * Renders #topbar as the side rail: brand, search trigger (Ctrl+K), navigation tabs, the systems list and the user menu at the bottom.
   * A view that is not a tab (e.g. a version form) keeps the previously highlighted tab; one system's screen sits under the systems tab.
   * @param {Object} ctx app context (user, readOnly, settings, nav, switchUser, editRoles) @param {string} viewName current view id
   * @param {Object} [params] view params; an archived version always sits under the archive tab (also when restored from the URL)
   * @returns {void}
   */
  function render(ctx, viewName, params) {
    if (TABS.some((t) => t.id === viewName)) lastTab = viewName;
    else if (viewName === 'version' && params && params.archived) lastTab = 'archive';
    else if (viewName === 'system') lastTab = 'systems';
    openMenu = null;
    currentView = viewName;
    countEls = { tabs: {}, sys: {} };
    const safe = (label, fn) => () => Promise.resolve().then(fn).catch((e) => toast.reportError(label, e));
    const tabBtn = (t) => {
      const el = h('button', { type: 'button', class: 'tab' + (t.id === lastTab ? ' active' : ''), title: t.label, 'aria-current': t.id === lastTab ? 'page' : null, onClick: () => ctx.nav(t.id) },
        icon(t.id), h('span', { class: 'tab-label' }, t.label));
      countEls.tabs[t.id] = el;
      return el;
    };
    const allowed = TABS.filter((t) => tabAllowed(ctx, t.id));
    const daily = allowed.filter((t) => !t.admin);
    const admin = allowed.filter((t) => t.admin);
    const products = ctx.settings && ctx.settings.products ? root.VT.settings.activeProducts(ctx.settings) : [];
    root.VT.dom.mount(root.document.getElementById('topbar'),
      h('div', { class: 'rail-brand' }, h('span', { class: 'app-logo', 'aria-hidden': 'true' }), h('span', { class: 'app-name' }, 'מעקב גירסאות')),
      ctx.readOnly ? h('span', { class: 'badge badge-readonly' }, 'לקריאה בלבד') : null,
      h('button', { type: 'button', class: 'rail-find', 'aria-label': 'חיפוש ומעבר', 'aria-keyshortcuts': 'Control+K', onClick: () => root.VT.ui.palette.open(ctx) },
        icon('search'), h('span', { class: 'rail-find-label' }, 'חיפוש ומעבר'), h('kbd', { class: 'kbd' }, 'Ctrl K')),
      h('nav', { class: 'rail-nav', 'aria-label': 'ניווט ראשי' },
        h('div', { class: 'tabs' }, daily.map(tabBtn)),
        admin.length ? h('div', { class: 'rail-group', id: 'rail-admin' }, 'ניהול') : null,
        admin.length ? h('div', { class: 'tabs tabs-admin', role: 'group', 'aria-labelledby': 'rail-admin' }, admin.map(tabBtn)) : null,
        products.length ? h('div', { class: 'rail-group' }, 'מערכות') : null,
        products.length ? h('div', { class: 'rail-systems' }, products.map((p) => systemBtn(ctx, p))) : null),
      ctx.user ? h('div', { class: 'rail-me' }, userMenu(ctx, safe)) : null);
    if (counts) setCounts(counts);
    paintRequests(ctx);
    paintCount(countEls.tabs.aiApprovals, approvals);
    syncSystem();
  }

  /** Clears the rail (used while the identity or folder screen is shown); the numbers belong to the signed-in user and are dropped. @returns {void} */
  function clear() {
    openMenu = null;
    counts = null;
    approvals = 0;
    countEls = { tabs: {}, sys: {} };
    root.VT.dom.clear(root.document.getElementById('topbar'));
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.topbar = { TABS, render, clear, initials, tabAllowed, setCounts, paintRequests, paintApprovals, syncSystem };
})(window);
