// Systems screen (SPEC 5.18), read only: totals, two charts and a card per system, over the live versions and the archive; loading, failure and empty states, search by system or owner, auto-refresh.
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const C = VT.ui.controls;
  const M = VT.systemsStatus;
  const toast = VT.ui.toast;

  /** Archive cache of one folder (archive.listArchive), so a refresh reads only files that changed. */
  const memo = { store: null, cache: undefined };

  /** @returns {Promise<{entries:Object[], error:string}>} the archive; a failure is reported in `error`, never thrown */
  async function readArchive(ctx) {
    if (memo.store !== ctx.store) Object.assign(memo, { store: ctx.store, cache: undefined });
    try {
      const r = await VT.archive.listArchive(ctx.store, memo.cache);
      memo.cache = r.cache;
      return { entries: r.entries, error: '' };
    } catch (e) {
      return { entries: [], error: toast.messageOf(e) };
    }
  }

  /** @returns {Object[]} the settings' systems with their owners ("אחראים"), in settings order */
  function systemsOf(ctx) {
    const list = ctx.settings && ctx.settings.products ? ctx.settings.products.list : [];
    return list.map((p) => ({ id: p.id, name: p.name, hidden: !!p.hidden, ownerIds: VT.versionAccess.ownersOf(ctx.settings, p.id) }));
  }

  const banner = (text) => h('div', { class: 'banner banner-error', role: 'alert' }, text);

  /** @returns {HTMLElement} the row of figures */
  function tiles(totals) {
    const tile = (label, n, tone) => h('li', { class: 'sys-tile' + (tone && n ? ' is-' + tone : '') }, h('span', { class: 'sys-tile-label' }, label), h('b', { class: 'sys-tile-value' }, String(n)));
    return h('ul', { class: 'sys-tiles', 'aria-label': 'מדדים' }, tile('מערכות', totals.systems), tile('גירסאות פעילות', totals.active),
      tile('גירסאות שדורשות טיפול', totals.attention, 'danger'), tile('מערכות בלי אחראי', totals.noOwner, 'warn'));
  }

  /**
   * View renderer for 'systems'. Returns a cleanup that stops the refresh timer.
   * @param {HTMLElement} container @param {Object} ctx app context @returns {function():void}
   */
  function render(container, ctx) {
    let data = null; // {model, warnings, archiveError} of the last good load
    let failure = '';
    let shownKey = '';
    let text = '';
    let timer = null;
    let destroyed = false;
    const view = { partial: false, expanded: new Set() };
    const userName = (id) => VT.ui.versionOptions.userName(ctx, id);
    const loading = h('span', { class: 'loading-indicator' }, 'טוען…');
    const notices = h('div', { class: 'sys-notices' });
    const summary = h('div');
    const cards = h('div', { class: 'sys-cards' });
    const searchBox = C.text('', (v) => { text = v; drawCards(); }, { placeholder: 'חיפוש לפי מערכת או אחראי' });
    const toolbar = h('div', { class: 'sys-toolbar', hidden: true }, h('h3', null, 'המערכות'),
      h('label', { class: 'dash-search' }, C.icon('search'), h('span', { class: 'visually-hidden' }, 'חיפוש מערכת'), searchBox));

    function drawCards() {
      if (!data) return;
      const shown = M.search(data.model.systems, text, userName);
      VT.dom.mount(cards, shown.length ? shown.map((s) => VT.ui.systemsCards.createCard(ctx, s, view))
        : h('div', { class: 'card' }, C.emptyState({ icon: 'search', title: 'אין מערכות שמתאימות לחיפוש', text: 'נסו חיפוש אחר.', action: null })));
    }

    /** A click on a system in the chart: shows its card (dropping a search that hides it) and moves to it. */
    function goTo(systemId) {
      const find = () => Array.from(cards.children).find((el) => el.dataset && el.dataset.system === systemId);
      if (!find()) { text = ''; searchBox.value = ''; drawCards(); }
      const card = find();
      if (!card) return;
      if (card.scrollIntoView) card.scrollIntoView({ block: 'start' });
      if (card.focus) card.focus({ preventScroll: true });
    }

    function draw() {
      VT.dom.mount(notices,
        failure ? banner((data ? 'הרענון נכשל, מוצגים נתונים מהטעינה הקודמת: ' : 'הגירסאות לא נקראו: ') + failure) : null,
        data && data.archiveError ? banner('הארכיון לא נקרא, ולכן ההיסטוריה המוצגת חלקית: ' + data.archiveError) : null,
        data ? VT.ui.dashboard.warningEls(data.warnings) : null);
      if (!data) {
        VT.dom.mount(summary, failure ? null : C.emptyState({ icon: 'clock', title: 'טוען…', text: '', action: null }));
        return;
      }
      const model = data.model;
      const key = JSON.stringify([model, data.archiveError, model.systems.map((s) => s.ownerIds.map(userName))]);
      if (key === shownKey) return; // a refresh that changed nothing leaves the screen (and the focus) alone
      shownKey = key;
      view.partial = !!data.archiveError;
      toolbar.hidden = !model.systems.length;
      if (!model.systems.length) {
        VT.dom.mount(summary, C.emptyState({ icon: 'flow', title: 'אין מערכות להצגה', text: 'מערכות מגדירים במסך ההגדרות.', action: null }));
        VT.dom.clear(cards);
        return;
      }
      VT.dom.mount(summary, tiles(model.totals), h('div', { class: 'sys-charts' },
        VT.ui.systemsCharts.healthChart(ctx, model.systems, goTo), VT.ui.systemsCharts.monthsChart(model.months, view.partial)));
      drawCards();
    }

    async function load() {
      loading.hidden = false;
      try {
        // versions first, the archive after: a version moving there meanwhile is seen twice (counted once), never missed
        const live = (await Promise.all([VT.ui.dashboard.loadEntries(ctx), VT.ui.templateRiskRules.load(ctx)]))[0];
        const archive = await readArchive(ctx);
        if (destroyed) return;
        const now = ctx.now();
        const built = M.rowsFrom(live, archive.entries, VT.ui.dashboard.rowContext(ctx), now);
        data = { model: M.build(systemsOf(ctx), built.rows, now), warnings: built.warnings, archiveError: archive.error };
        failure = '';
      } catch (e) {
        if (destroyed) return;
        failure = toast.messageOf(e);
      }
      loading.hidden = true;
      draw();
    }

    function scheduleRefresh() {
      timer = root.setTimeout(async () => {
        if (destroyed) return;
        await load();
        if (!destroyed) scheduleRefresh();
      }, VT.settings.getRefreshSeconds(ctx.settings) * 1000);
    }

    VT.dom.mount(container,
      h('div', { class: 'view-header' }, h('div', { class: 'view-title' }, h('h2', { class: 'page-title' }, 'מצב המערכות'),
        h('p', { class: 'view-subtitle' }, 'האחראים, הגירסאות הפעילות וההיסטוריה של כל מערכת.')), loading),
      notices, summary, toolbar, cards);
    draw();
    load().then(() => { if (!destroyed) scheduleRefresh(); }).catch((e) => toast.reportError('מצב המערכות', e));
    return () => {
      destroyed = true;
      if (timer !== null && root.clearTimeout) root.clearTimeout(timer);
    };
  }

  VT.ui.systemsView = { render };
  VT.ui.registerView('systems', render);
})(window);
