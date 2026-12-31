// Pieces shared by the systems screens (SPEC 5.18): the state pill, the owners (or that none is defined), links to a system and to a version, and the row of figures.
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const toast = VT.ui.toast;

  const go = (ctx, label, name, params) => () => Promise.resolve(ctx.nav(name, params)).catch((e) => toast.reportError(label, e));

  /** @returns {{href:string, onClick:Function}} link props to one system's screen */
  const systemLink = (ctx, id) => VT.ui.routeHash.linkProps('system', { id }, go(ctx, 'פתיחת מערכת', 'system', { id }));

  /** @param {Object} ctx @param {Object} row version row @returns {{href:string, onClick:Function}} link props to a version (an archived one opens read-only) */
  function versionLink(ctx, row) {
    const params = row.archived ? { file: row.file, archived: true } : { file: row.file };
    return VT.ui.routeHash.linkProps('version', params, go(ctx, 'פתיחת גירסה', 'version', params));
  }

  /** @param {string} health a health, a released/cancelled status, or 'none' @returns {HTMLElement} */
  function pill(health) {
    const p = VT.ui.dashboardList.HEALTH[health];
    return h('span', { class: 'hpill ' + (p ? p.cls : 'h-neutral') }, p ? p.label : 'אין גירסאות פעילות');
  }

  /** @returns {HTMLElement|string} the owners' names, or that none is defined */
  function ownersText(ctx, system) {
    if (!system.ownerIds.length) return h('span', { class: 'sys-missing' }, 'לא הוגדר אחראי');
    return system.ownerIds.map((id) => VT.ui.versionOptions.userName(ctx, id)).join(', ');
  }

  /** @returns {HTMLElement|null} a link to the settings, only for who may edit systems */
  function settingsLink(ctx) {
    if (ctx.readOnly || !VT.ui.access.canAnywhere(ctx, 'products.manage')) return null;
    return h('a', Object.assign({ class: 'link-btn' }, VT.ui.routeHash.linkProps('settings', {}, go(ctx, 'מעבר להגדרות', 'settings'))), 'להגדרות');
  }

  /** @param {{label:string, value:(number|string), tone?:'danger'|'warn'}[]} items the tone marks a non-zero number @returns {HTMLElement} */
  function tiles(items) {
    return h('ul', { class: 'sys-tiles', 'aria-label': 'מדדים' }, items.map((it) => h('li', { class: 'sys-tile' + (it.tone && it.value ? ' is-' + it.tone : '') },
      h('span', { class: 'sys-tile-label' }, it.label), h('b', { class: 'sys-tile-value' }, String(it.value)))));
  }

  VT.ui.systemsParts = { systemLink, versionLink, pill, ownersText, settingsLink, tiles };
})(window);
