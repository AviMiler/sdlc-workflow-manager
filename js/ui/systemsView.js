// Systems overview (SPEC 5.18), read only: the figures, two charts and one row per system (each opens the system's screen), with search by system or owner.
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const C = VT.ui.controls;
  const M = VT.systemsStatus;

  /**
   * View renderer for 'systems'. Returns a cleanup that stops the refresh timer.
   * @param {HTMLElement} container @param {Object} ctx app context @returns {function():void}
   */
  function render(container, ctx) {
    let current = null;
    let text = '';
    const summary = h('div');
    const list = h('div');
    const searchBox = C.text('', (v) => { text = v; drawList(); }, { placeholder: 'חיפוש לפי מערכת או אחראי' });
    const toolbar = h('div', { class: 'sys-toolbar', hidden: true }, h('h3', null, 'המערכות'),
      h('label', { class: 'dash-search' }, C.icon('search'), h('span', { class: 'visually-hidden' }, 'חיפוש מערכת'), searchBox));

    function drawList() {
      if (!current) return;
      const shown = M.search(current.model.systems, text, (id) => VT.ui.versionOptions.userName(ctx, id));
      VT.dom.mount(list, shown.length ? VT.ui.systemsList.createList(ctx, shown, current.partial)
        : C.emptyState({ icon: 'search', title: 'אין מערכות שמתאימות לחיפוש', text: 'נסו חיפוש אחר.', action: null }));
    }

    function draw(data, failed) {
      current = data;
      if (!data) {
        VT.dom.mount(summary, failed ? null : C.emptyState({ icon: 'clock', title: 'טוען…', text: '', action: null }));
        return;
      }
      const { systems, months, totals } = data.model;
      toolbar.hidden = !systems.length;
      if (!systems.length) {
        VT.dom.mount(summary, C.emptyState({ icon: 'flow', title: 'אין מערכות להצגה', text: 'מערכות מגדירים במסך ההגדרות.', action: null }));
        VT.dom.clear(list);
        return;
      }
      VT.dom.mount(summary,
        VT.ui.systemsParts.tiles([{ label: 'מערכות', value: totals.systems }, { label: 'גירסאות פעילות', value: totals.active },
          { label: 'גירסאות שדורשות טיפול', value: totals.attention, tone: 'danger' }, { label: 'מערכות בלי אחראי', value: totals.noOwner, tone: 'warn' }]),
        h('div', { class: 'sys-charts' }, VT.ui.systemsCharts.healthChart(ctx, systems), VT.ui.systemsCharts.monthsChart(months, data.partial)));
      drawList();
    }

    const watched = VT.ui.systemsData.watch(ctx, draw);
    VT.dom.mount(container,
      h('div', { class: 'view-header' }, h('div', { class: 'view-title' }, h('h2', { class: 'page-title' }, 'מצב המערכות'),
        h('p', { class: 'view-subtitle' }, 'תמונת מצב כללית. לחיצה על מערכת פותחת את המסך שלה.')), watched.loading),
      watched.notices, summary, toolbar, list);
    return watched.stop;
  }

  VT.ui.systemsView = { render };
  VT.ui.registerView('systems', render);
})(window);
