// One system's screen (SPEC 5.18), read only, route #/system?id=<system id>: state and owners, figures, charts, last and next release, the active versions as rows of the releases list, and the history by year.
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const C = VT.ui.controls;
  const M = VT.systemsStatus;
  const toast = VT.ui.toast;

  /** An older year with more versions than this starts closed. */
  const LONG_YEAR = 10;

  const dmy = (ymd) => VT.ui.dashboardList.dmy(ymd) || '—';
  const fact = (label, value) => h('div', { class: 'sys-fact' }, h('dt', null, label), h('dd', null, value));
  const releaseLink = (ctx, row, date) => [h('a', Object.assign({ class: 'link-btn' }, VT.ui.systemsParts.versionLink(ctx, row)), h('bdi', { dir: 'ltr' }, row.versionNumber)), ' · ' + date];
  const section = (title, ...body) => h('section', { class: 'sys-section', 'aria-label': title }, h('h3', null, title), body);

  /** @returns {HTMLElement} the active versions, as the releases list shows them */
  function activeList(ctx, system) {
    if (!system.active.length) return h('p', { class: 'sys-none' }, 'אין גירסאות פעילות.');
    const users = (ctx.usersDoc && ctx.usersDoc.users) || {};
    const env = {
      today: VT.compute.todayStr(ctx.now()), userName: (id) => (users[id] ? users[id].name : id),
      positionName: (id) => (ctx.settings ? VT.settings.roleName(ctx.settings, id) : id)
    };
    return h('div', { class: 'vlist sys-active' }, VT.ui.dashboardList.staticHead(), system.active.map((r) => VT.ui.dashboardList.rowEl(ctx, r, env)));
  }

  /** @returns {HTMLElement} a released or cancelled version with the date it became so */
  function historyRow(ctx, row) {
    return h('li', null, h('a', Object.assign({ class: 'sys-ver', dataset: { file: row.file } }, VT.ui.systemsParts.versionLink(ctx, row)),
      h('span', { class: 'sys-ver-name' }, h('b', null, row.name || row.versionNumber), h('span', { class: 'vrow-sub' }, 'גירסה ', h('bdi', { dir: 'ltr' }, row.versionNumber), row.archived ? ' · בארכיון' : '')),
      h('span', null, VT.ui.systemsParts.pill(row.status)),
      h('span', { class: 'sys-ver-date' }, VT.format.formatDate(row.statusAt) || '—')));
  }

  /** @param {Map<string,boolean>} opened years the user opened or closed, kept across refreshes @returns {HTMLElement|HTMLElement[]} a fold per year */
  function historyList(ctx, years, partial, opened) {
    const note = partial ? h('p', { class: 'sys-none' }, 'חלקית: הארכיון לא נקרא.') : null;
    if (!years.length) return note || h('p', { class: 'sys-none' }, 'אין גירסאות ששוחררו או בוטלו.');
    return [note, years.map((y, i) => {
      const open = opened.has(y.year) ? opened.get(y.year) : i === 0 || y.rows.length <= LONG_YEAR;
      const el = h('details', { class: 'sys-year', dataset: { year: y.year }, open },
        h('summary', null, y.year || 'ללא תאריך', h('span', null, y.rows.length === 1 ? 'גירסה אחת' : y.rows.length + ' גירסאות')),
        h('ul', { class: 'sys-vers' }, y.rows.map((r) => historyRow(ctx, r))));
      el.addEventListener('toggle', () => opened.set(y.year, !!el.open));
      return el;
    })];
  }

  /**
   * View renderer for 'system'. Returns a cleanup that stops the refresh timer.
   * @param {HTMLElement} container @param {Object} ctx app context @param {{id?:string}} params @returns {function():void}
   */
  function render(container, ctx, params) {
    const id = params && params.id;
    const opened = new Map();
    const head = h('div');
    const body = h('div');
    const back = () => Promise.resolve(ctx.nav('systems')).catch((e) => toast.reportError('מצב המערכות', e));
    const crumb = (current) => C.crumb([{ label: 'מצב המערכות', onClick: back }], current);

    function draw(data, failed) {
      const system = data ? data.model.systems.find((s) => s.id === id) : null;
      if (!system) {
        VT.dom.mount(head, h('div', { class: 'view-header' }, crumb('מערכת')));
        VT.dom.mount(body, failed && !data ? null : !data ? C.emptyState({ icon: 'clock', title: 'טוען…', text: '', action: null })
          : C.emptyState({ icon: 'search', title: 'המערכת לא נמצאה', text: data.partial ? 'ייתכן שהגירסאות שלה בארכיון, שלא נקרא.' : 'אין מערכת כזו ואין גירסאות ששייכות לה.',
            action: h('button', { type: 'button', class: 'btn', onClick: back }, 'למצב המערכות') }));
        return;
      }
      const P = VT.ui.systemsParts;
      const d = M.detail(system, ctx.now());
      const last = system.lastReleased;
      const total = (n) => (data.partial ? 'לא ידוע' : n);
      VT.dom.mount(head, h('div', { class: 'view-header' }, crumb(system.name),
        h('div', { class: 'sys-title' }, h('span', { class: 'sys-dot sys-' + VT.settings.productTone(ctx.settings, system.id), 'aria-hidden': 'true' }),
          h('h2', { class: 'page-title' }, system.name), P.pill(system.state))));
      const link = system.ownerIds.length ? null : P.settingsLink(ctx);
      VT.dom.mount(body,
        h('dl', { class: 'sys-facts' },
          fact(system.ownerIds.length > 1 ? 'אחראים' : 'אחראי', [P.ownersText(ctx, system), link ? [' ', link] : null]),
          fact('שחרור אחרון', data.partial ? 'לא ידוע' : last ? releaseLink(ctx, last, VT.format.formatDate(last.statusAt) || '—') : 'אין'),
          fact('השחרור המתוכנן הבא', system.next ? releaseLink(ctx, system.next, dmy(system.next.plannedRelease)) : 'לא נקבע')),
        P.tiles([{ label: 'גירסאות פעילות', value: system.active.length }, { label: 'דורשות טיפול', value: system.attention, tone: 'danger' },
          { label: 'שוחררו בסך הכל', value: total(d.released) }, { label: 'בוטלו בסך הכל', value: total(d.cancelled) }]),
        h('div', { class: 'sys-charts' }, VT.ui.systemsCharts.systemHealthChart(system), VT.ui.systemsCharts.monthsChart(d.months, data.partial)),
        section('גירסאות פעילות', activeList(ctx, system)),
        section('היסטוריה', historyList(ctx, d.years, data.partial, opened)));
    }

    const watched = VT.ui.systemsData.watch(ctx, draw);
    VT.dom.mount(container, head, watched.loading, watched.notices, body);
    return watched.stop;
  }

  VT.ui.systemView = { render };
  VT.ui.registerView('system', render);
})(window);
