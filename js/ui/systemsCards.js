// A system's card on the systems screen (SPEC 5.18): owners, derived state, last and next release, and every version of the system - active first, then history (long history folded).
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const toast = VT.ui.toast;

  /** History rows shown before "הצגת כל ההיסטוריה". */
  const HISTORY_SHOWN = 5;

  const dmy = (ymd) => VT.ui.dashboardList.dmy(ymd) || '—';
  const pill = (health) => { const p = VT.ui.dashboardList.HEALTH[health]; return h('span', { class: 'hpill ' + (p ? p.cls : 'h-neutral') }, p ? p.label : 'אין גירסאות פעילות'); };

  /** @returns {Object} link props for a version row (an archived version opens read-only) */
  function linkTo(ctx, row) {
    const params = row.archived ? { file: row.file, archived: true } : { file: row.file };
    return VT.ui.routeHash.linkProps('version', params, () => Promise.resolve(ctx.nav('version', params)).catch((e) => toast.reportError('פתיחת גירסה', e)));
  }

  const nameOf = (row) => [h('b', null, row.name || row.versionNumber), h('span', { class: 'vrow-sub' }, 'גירסה ', h('bdi', { dir: 'ltr' }, row.versionNumber), row.archived ? ' · בארכיון' : '')];

  /** @returns {HTMLElement} an active version: health, current stage, planned date */
  function activeRow(ctx, row) {
    const cur = row.currentStage;
    return h('li', null, h('a', Object.assign({ class: 'sys-ver', dataset: { file: row.file } }, linkTo(ctx, row)),
      h('span', { class: 'sys-ver-name' }, nameOf(row)),
      h('span', { class: 'sys-ver-health' }, pill(row.health)),
      h('span', { class: 'sys-ver-stage', title: cur ? cur.title : null }, cur ? 'שלב ' + cur.index + '/' + cur.total + ': ' + cur.title : '—'),
      h('span', { class: 'sys-ver-date' }, h('small', null, 'יעד'), dmy(row.plannedRelease))));
  }

  /** @returns {HTMLElement} a released or cancelled version with the date it became so */
  function historyRow(ctx, row) {
    return h('li', null, h('a', Object.assign({ class: 'sys-ver is-past', dataset: { file: row.file } }, linkTo(ctx, row)),
      h('span', { class: 'sys-ver-name' }, nameOf(row)),
      h('span', { class: 'sys-ver-health' }, pill(row.status)),
      h('span', { class: 'sys-ver-date' }, VT.format.formatDate(row.statusAt) || '—')));
  }

  /** A "label: value" line of the card; `value` is a node or text. */
  const fact = (label, value) => h('div', { class: 'sys-fact' }, h('dt', null, label), h('dd', null, value));

  /** @returns {Array} the owners' names, or that none is defined (with a settings link for who may edit them) */
  function ownersValue(ctx, system) {
    if (system.ownerIds.length) return system.ownerIds.map((id) => VT.ui.versionOptions.userName(ctx, id)).join(', ');
    const mayEdit = !ctx.readOnly && VT.ui.access.canAnywhere(ctx, 'products.manage');
    return [h('span', { class: 'sys-missing' }, 'לא הוגדר אחראי'),
      mayEdit ? [' ', h('a', Object.assign({ class: 'link-btn' }, VT.ui.routeHash.linkProps('settings', {}, () => Promise.resolve(ctx.nav('settings')).catch((e) => toast.reportError('מעבר להגדרות', e)))), 'להגדרות')] : null];
  }

  const versionLink = (ctx, row, date) => h('span', null, h('a', Object.assign({ class: 'link-btn' }, linkTo(ctx, row)), h('bdi', { dir: 'ltr' }, row.versionNumber)), ' · ' + date);

  /**
   * @param {Object} ctx @param {Object} system one of systemsStatus.build().systems
   * @param {{partial:boolean, expanded:Set<string>}} view partial: the archive could not be read, so history and the last release are not complete; expanded: ids of the systems whose whole history is shown (kept by the screen across redraws)
   * @returns {HTMLElement}
   */
  function createCard(ctx, system, view) {
    const titleId = 'sys-title-' + system.id;
    const historySlot = h('div');
    const drawHistory = () => {
      const all = view.expanded.has(system.id);
      const toggle = system.history.length > HISTORY_SHOWN ? h('button', { type: 'button', class: 'link-btn sys-more', 'aria-expanded': all ? 'true' : 'false', onClick: () => {
        if (all) view.expanded.delete(system.id); else view.expanded.add(system.id);
        const next = drawHistory();
        if (next && next.focus) next.focus();
      } }, all ? 'הצגת פחות היסטוריה' : 'הצגת כל ההיסטוריה (' + system.history.length + ')') : null;
      VT.dom.mount(historySlot,
        h('h4', null, 'היסטוריה'),
        view.partial ? h('p', { class: 'sys-none' }, 'חלקית: הארכיון לא נקרא.') : null,
        system.history.length ? h('ul', { class: 'sys-vers' }, (all ? system.history : system.history.slice(0, HISTORY_SHOWN)).map((r) => historyRow(ctx, r)))
          : view.partial ? null : h('p', { class: 'sys-none' }, 'אין גירסאות ששוחררו או בוטלו.'),
        toggle);
      return toggle;
    };
    drawHistory();
    const last = system.lastReleased;
    return h('article', { class: 'card sys-card', dataset: { system: system.id }, tabIndex: -1, 'aria-labelledby': titleId },
      h('div', { class: 'sys-card-head' },
        h('span', { class: 'sys-dot sys-' + VT.settings.productTone(ctx.settings, system.id), 'aria-hidden': 'true' }),
        h('h3', { id: titleId }, system.name), pill(system.state)),
      h('dl', { class: 'sys-facts' },
        fact(system.ownerIds.length > 1 ? 'אחראים' : 'אחראי', ownersValue(ctx, system)),
        fact('שחרור אחרון', view.partial ? 'לא ידוע' : last ? versionLink(ctx, last, VT.format.formatDate(last.statusAt) || '—') : 'אין'),
        fact('השחרור המתוכנן הבא', system.next ? versionLink(ctx, system.next, dmy(system.next.plannedRelease)) : 'לא נקבע')),
      h('h4', null, 'גירסאות פעילות'),
      system.active.length ? h('ul', { class: 'sys-vers' }, system.active.map((r) => activeRow(ctx, r))) : h('p', { class: 'sys-none' }, 'אין גירסאות פעילות.'),
      historySlot);
  }

  VT.ui.systemsCards = { createCard, HISTORY_SHOWN };
})(window);
