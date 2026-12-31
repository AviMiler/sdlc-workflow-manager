// The overview's list of systems (SPEC 5.18): one row per system, the whole row a link to the system's screen (so it holds no other link).
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;

  const COLUMNS = ['מערכת', 'מצב', 'אחראים', 'פעילות', 'דורשות טיפול', 'שחרור אחרון', 'השחרור הבא'];

  const dmy = (ymd) => VT.ui.dashboardList.dmy(ymd) || '—';

  /** @param {string} cls @param {number} column index in COLUMNS (its title is read by screen readers, and shown when the row is narrow) @returns {HTMLElement} */
  const cell = (cls, column, ...body) => h('span', { class: 'sys-cell ' + cls }, h('span', { class: 'sys-cell-label' }, COLUMNS[column] + ': '), body);

  const release = (row, date) => h('span', { class: 'sys-release' }, h('bdi', { dir: 'ltr' }, row.versionNumber), h('small', null, date));

  /** @returns {HTMLElement} */
  function rowEl(ctx, system, partial) {
    const P = VT.ui.systemsParts;
    const last = system.lastReleased;
    return h('li', null, h('a', Object.assign({ class: 'sys-row', dataset: { system: system.id } }, P.systemLink(ctx, system.id)),
      cell('sys-cell-name', 0, h('span', { class: 'sys-dot sys-' + VT.settings.productTone(ctx.settings, system.id), 'aria-hidden': 'true' }), h('span', null, system.name)),
      cell('sys-cell-state', 1, P.pill(system.state)),
      cell('sys-cell-owners', 2, P.ownersText(ctx, system)),
      cell('sys-cell-num', 3, String(system.active.length)),
      cell('sys-cell-num' + (system.attention ? ' is-danger' : ''), 4, String(system.attention)),
      cell('sys-cell-last', 5, partial ? 'לא ידוע' : last ? release(last, VT.format.formatDate(last.statusAt) || '—') : 'אין'),
      cell('sys-cell-next', 6, system.next ? release(system.next, dmy(system.next.plannedRelease)) : 'לא נקבע')));
  }

  /** @param {Object} ctx @param {Object[]} systems systemsStatus.build().systems @param {boolean} partial the archive could not be read, so the last release is not known @returns {HTMLElement} */
  function createList(ctx, systems, partial) {
    return h('div', { class: 'sys-list-box' },
      h('div', { class: 'sys-list-head', 'aria-hidden': 'true' }, COLUMNS.map((c) => h('span', null, c))),
      h('ul', { class: 'sys-list' }, systems.map((s) => rowEl(ctx, s, partial))));
  }

  VT.ui.systemsList = { createList };
})(window);
