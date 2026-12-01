// App shell: top header (logo, app name, breadcrumb, join-request badge, user avatar menu with roles / theme switch / switch-user / change-folder) and the side navigation tabs (dashboard, my tasks, templates, archive, settings, permissions).
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const toast = root.VT.ui.toast;

  const TABS = [
    { id: 'dashboard', label: 'דשבורד' },
    { id: 'myTasks', label: 'המשימות שלי' },
    { id: 'templates', label: 'תבניות' },
    { id: 'archive', label: 'ארכיון' },
    { id: 'settings', label: 'הגדרות' },
    { id: 'permissions', label: 'הרשאות' }
  ];
  /** Breadcrumb labels for views that are not tabs (shown under the last highlighted tab). */
  const SUB_VIEWS = { version: 'גירסה', versionNew: 'גירסה חדשה', accessRequests: 'בקשות הצטרפות' };
  const THEME_OPTIONS = [{ id: 'light', label: 'בהיר', icon: 'sun' }, { id: 'dark', label: 'כהה', icon: 'moon' }, { id: 'system', label: 'מערכת', icon: 'monitor' }];

  /** @param {Object} ctx @param {string} tabId @returns {boolean} whether the signed-in user may use the tab (a tab whose screen would only refuse is not offered) */
  function tabAllowed(ctx, tabId) {
    const A = root.VT.ui.access;
    if (tabId === 'templates') return A.canAnywhere(ctx, 'template.view');
    if (tabId === 'archive') return A.canAnywhere(ctx, 'version.archive');
    if (tabId === 'settings') return A.canAnywhere(ctx, 'products.manage') || A.canAnywhere(ctx, 'settings.manage');
    if (tabId === 'permissions') return A.can(ctx, 'permissions.manage');
    return true;
  }

  let lastTab = TABS[0].id;
  /** The open user menu ({wrap, close}) so one document listener can close it on an outside click or Escape. */
  let openMenu = null;
  let docListening = false;
  /** Pending join requests the signed-in user may decide (set by accessRequest.refreshBadge) and the button that shows them. */
  let requestCount = 0;
  let requestsBtn = null;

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
    const menu = h('div', { class: 'user-menu', role: 'menu', hidden: true });
    const btn = h('button', { type: 'button', class: 'user-btn', 'aria-haspopup': 'menu', 'aria-expanded': 'false', title: ctx.user.name },
      h('span', { class: 'avatar' }, initials(ctx.user.name)), h('span', { class: 'user-btn-name' }, ctx.user.name));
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
      h('div', { class: 'user-menu-head' }, h('span', { class: 'avatar avatar-lg' }, initials(ctx.user.name)),
        h('div', { class: 'user-menu-id' }, h('div', { class: 'user-menu-name' }, ctx.user.name), roles ? h('div', { class: 'user-menu-roles' }, roles) : null)),
      h('div', { class: 'user-menu-section' }, h('div', { class: 'user-menu-label' }, 'ערכת נושא'),
        root.VT.ui.controls.seg(THEME_OPTIONS, theme.get(), (mode) => theme.set(mode), { label: 'ערכת נושא' })),
      h('div', { class: 'menu-sep', role: 'separator' }),
      item('person', 'התפקידים שלי', ctx.editRoles),
      item('switch', 'החלף משתמש', ctx.switchUser),
      item('folder', 'החלף תיקייה', ctx.changeFolder));
    listenDocument();
    return wrap;
  }

  /** @param {Object} ctx @param {string} viewName @returns {HTMLElement[]} breadcrumb items: the section tab, then the sub view when it is not a tab */
  function crumbs(ctx, viewName) {
    const tab = TABS.find((t) => t.id === lastTab);
    if (!SUB_VIEWS[viewName]) return [h('span', { class: 'crumb crumb-current', 'aria-current': 'page' }, tab.label)];
    return [
      h('button', { type: 'button', class: 'crumb crumb-link', onClick: () => ctx.nav(tab.id) }, tab.label),
      h('span', { class: 'crumb-sep', 'aria-hidden': 'true' }, '›'),
      h('span', { class: 'crumb crumb-current', 'aria-current': 'page' }, SUB_VIEWS[viewName])
    ];
  }

  /**
   * Renders #topbar (header + side navigation). A view that is not a tab (e.g. a version form) keeps the previously highlighted tab.
   * @param {Object} ctx app context (user, readOnly, settings, nav, switchUser, editRoles, changeFolder) @param {string} viewName current view id
   * @param {Object} [params] view params; an archived version always sits under the archive tab (also when restored from the URL)
   * @returns {void}
   */
  function render(ctx, viewName, params) {
    if (TABS.some((t) => t.id === viewName)) lastTab = viewName;
    else if (viewName === 'version' && params && params.archived) lastTab = 'archive';
    openMenu = null;
    const safe = (label, fn) => () => Promise.resolve().then(fn).catch((e) => toast.reportError(label, e));
    const tabBtn = (t) => h('button', { type: 'button', class: 'tab' + (t.id === lastTab ? ' active' : ''), title: t.label, 'aria-current': t.id === lastTab ? 'page' : null, onClick: () => ctx.nav(t.id) },
      icon(t.id), h('span', { class: 'tab-label' }, t.label));
    const shown = TABS.filter((t) => tabAllowed(ctx, t.id));
    const main = shown.filter((t) => t.id !== 'settings' && t.id !== 'permissions');
    const settings = shown.filter((t) => t.id === 'settings' || t.id === 'permissions');
    requestsBtn = h('button', { type: 'button', class: 'btn btn-command topbar-requests', onClick: () => ctx.nav('accessRequests') });
    paintRequests();
    root.VT.dom.mount(root.document.getElementById('topbar'),
      h('div', { class: 'app-header' },
        h('div', { class: 'app-brand' }, h('span', { class: 'app-logo', 'aria-hidden': 'true' }), h('span', { class: 'app-name' }, 'מעקב גירסאות')),
        h('nav', { class: 'breadcrumb', 'aria-label': 'מיקום' }, crumbs(ctx, viewName)),
        h('span', { class: 'topbar-spacer' }),
        h('span', { class: 'save-anchor', 'aria-hidden': 'true' }),
        ctx.readOnly ? h('span', { class: 'badge badge-readonly' }, 'לקריאה בלבד') : null,
        ctx.user ? requestsBtn : null,
        ctx.user ? userMenu(ctx, safe) : null),
      h('nav', { class: 'side-nav', 'aria-label': 'ניווט ראשי' },
        h('div', { class: 'tabs' }, main.map(tabBtn)),
        h('span', { class: 'topbar-spacer' }),
        h('div', { class: 'tabs tabs-footer' }, settings.map(tabBtn))));
  }

  function paintRequests() {
    if (!requestsBtn) return;
    root.VT.dom.mount(requestsBtn, icon('requests'), 'בקשות (' + requestCount + ')');
    requestsBtn.hidden = requestCount === 0;
  }

  /** @param {number} n pending join requests waiting for the signed-in user; shows or hides the "requests (N)" button in the header @returns {void} */
  function setRequestCount(n) {
    requestCount = n;
    paintRequests();
  }

  /** Clears the bar (used while the identity or folder screen is shown). @returns {void} */
  function clear() {
    openMenu = null;
    root.VT.dom.clear(root.document.getElementById('topbar'));
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.topbar = { TABS, render, clear, initials, setRequestCount };
})(window);
