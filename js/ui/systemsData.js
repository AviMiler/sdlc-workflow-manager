// Data of the systems screens (SPEC 5.18): loads the live versions and the archive, builds the model, shows the warning and failure banners and refreshes like the releases screen; the screen only draws.
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const M = VT.systemsStatus;
  const toast = VT.ui.toast;

  /** Archive cache of one folder (archive.listArchive), so a refresh or another systems screen reads only files that changed. */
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

  /**
   * Starts loading and keeps refreshing. `draw` is called only when what it would show changed, so a quiet refresh leaves the screen (and the focus) alone.
   * @param {Object} ctx app context
   * @param {(data:({model:Object, partial:boolean}|null), failed:boolean)=>void} draw data: systemsStatus.build() and whether the archive could not be read; null before the first good load (failed: it did not succeed)
   * @returns {{loading:HTMLElement, notices:HTMLElement, stop:()=>void}} the two elements go into the screen; stop() is the view's cleanup
   */
  function watch(ctx, draw) {
    let data = null;
    let failure = '';
    let shownKey = '';
    let timer = null;
    let destroyed = false;
    const loading = h('span', { class: 'loading-indicator' }, 'טוען…');
    const notices = h('div', { class: 'sys-notices' });

    function show() {
      VT.dom.mount(notices,
        failure ? banner((data ? 'הרענון נכשל, מוצגים נתונים מהטעינה הקודמת: ' : 'הגירסאות לא נקראו: ') + failure) : null,
        data && data.archiveError ? banner('הארכיון לא נקרא, ולכן ההיסטוריה המוצגת חלקית: ' + data.archiveError) : null,
        data ? VT.ui.dashboard.warningEls(data.warnings) : null);
      const key = data ? JSON.stringify([data.model, data.archiveError, VT.compute.todayStr(ctx.now()), data.model.systems.map((s) => s.ownerIds.map((id) => VT.ui.versionOptions.userName(ctx, id)))]) : 'none:' + !!failure;
      if (key === shownKey) return;
      shownKey = key;
      draw(data ? { model: data.model, partial: !!data.archiveError } : null, !!failure);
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
      show();
    }

    function scheduleRefresh() {
      timer = root.setTimeout(async () => {
        if (destroyed) return;
        await load();
        if (!destroyed) scheduleRefresh();
      }, VT.settings.getRefreshSeconds(ctx.settings) * 1000);
    }

    show();
    load().then(() => { if (!destroyed) scheduleRefresh(); }).catch((e) => toast.reportError('מצב המערכות', e));
    return {
      loading, notices,
      stop: () => {
        destroyed = true;
        if (timer !== null && root.clearTimeout) root.clearTimeout(timer);
      }
    };
  }

  VT.ui.systemsData = { watch };
})(window);
