// Archive view (SPEC 5.8; only versions the user may archive/restore, version.archive): archived versions in the dashboard list look (year groups, status pill, date and how long ago) with search, read-only open, "restore to active" (asks for a new status when it would be re-archived) and permanent delete.
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const D = VT.dashboard;
  const A = VT.archive;
  const F = VT.ui.dashboardFilters;
  const C = VT.ui.controls;
  const toast = VT.ui.toast;

  const RESTORE_ERRORS = {
    exists: 'קיימת כבר גירסה בשם זה ברשימה הפעילה, השחזור בוטל', missing: 'הקובץ כבר לא קיים בארכיון', corrupt: 'קובץ הארכיון פגום, לא ניתן לשחזר',
    unsupported: 'הקובץ נכתב בגירסה חדשה יותר של הכלי, לא ניתן לשחזר'
  };
  const ACTIVE_STATUSES = [{ id: VT.compute.ACTIVE_VALUE, label: 'פעיל' }, { id: 'on_hold', label: 'מושהה' }];

  /** @param {Object} doc @param {Object} ctx @returns {string} lower-cased text the search runs over; the managers are the version header's (system owners and version managers) */
  function searchText(doc, ctx) {
    const m = (k) => (doc.meta[k] ? doc.meta[k].value : '') || '';
    const managers = VT.versionAccess.ownersOf(ctx.settings, m('productId')).concat(VT.versionAccess.managersOf(doc)).map((id) => VT.ui.versionOptions.userName(ctx, id));
    return [m('name'), m('versionNumber'), VT.settings.productName(ctx.settings, m('productId')), m('notes')].concat(managers).join('\n').toLowerCase();
  }

  /** Asks for the status a restored version should get. @returns {Promise<string|null>} status id, null when cancelled */
  function askStatus() {
    const select = C.select(ACTIVE_STATUSES, VT.compute.ACTIVE_VALUE, () => {});
    return VT.ui.modal.open({
      title: 'שחזור לפעילות', body: [h('p', null, 'הגירסה הייתה מועברת שוב לארכיון מיד בסטטוס הנוכחי. יש לבחור סטטוס חדש.'), C.row('סטטוס חדש', select)],
      buttons: [{ label: 'שחזור', kind: 'primary', value: 'ok' }, { label: 'ביטול', value: null }], result: (v) => (v === 'ok' ? select.value : null)
    });
  }

  /** Restores one archived file. @returns {Promise<boolean>} true when it was restored */
  async function restore(ctx, entry) {
    const opts = { now: ctx.now(), days: VT.settings.getArchiveAfterDays(ctx.settings), actor: { id: ctx.user.id, name: ctx.user.name } };
    let r = await A.restoreVersion(ctx.store, entry.path, opts);
    if (r.status === 'needs-status') {
      const status = await askStatus();
      if (!status) return false;
      r = await A.restoreVersion(ctx.store, entry.path, Object.assign({ status }, opts));
    }
    if (r.status === 'restored') { toast.show('success', 'הגירסה שוחזרה לפעילות'); return true; }
    toast.show('error', 'שחזור נכשל: ' + (RESTORE_ERRORS[r.status] || VT.format.fileError(r.error) || r.status));
    return false;
  }

  /**
   * View renderer for 'archive'. Reads the archive once on entry (and after a restore); search filters in memory. Nothing to clean up.
   * @param {HTMLElement} container @param {Object} ctx app context @returns {void}
   */
  function render(container, ctx) {
    let entries = [];
    let text = '';
    const body = h('div');
    const loading = h('span', { class: 'loading-indicator' }, 'טוען…');

    function rowEl(e) {
      const m = (k) => e.doc.meta[k].value;
      const params = { file: e.path, archived: true };
      const open = () => Promise.resolve(ctx.nav('version', params)).catch((err) => toast.reportError('פתיחת גירסה', err));
      const doRestore = async () => { try { if (await restore(ctx, e)) await load(); } catch (err) { toast.reportError('שחזור גירסה', err); } };
      const mayDelete = !ctx.readOnly && (!ctx.access || ctx.access.canManageTeam(e.doc));
      const doDelete = async () => {
        try {
          if (await VT.ui.permanentDelete.file(ctx, e.path, e.doc, { title: 'מחיקת גירסה', what: 'את הגירסה "' + m('name') + ' ' + m('versionNumber') + '" מהארכיון' })) await load();
        } catch (err) { toast.reportError('מחיקת גירסה', err); }
      };
      const tags = VT.settings.tagNames(ctx.settings, e.doc.meta.tags && e.doc.meta.tags.value);
      const at = e.doc.meta.status.at;
      const day = VT.format.formatDate(at);
      const ago = VT.format.agoText(VT.compute.todayStr(at), VT.compute.todayStr(ctx.now()));
      const cancelled = m('status') === 'cancelled';
      return h('tr', { class: 'archive-row' },
        h('td', { class: 'archive-name' }, h('b', null, m('name')),
          h('span', { class: 'vrow-sub' }, h('bdi', { dir: 'ltr' }, m('versionNumber')), ' · ' + VT.settings.productName(ctx.settings, m('productId')) + (tags.length ? ' · ' + tags.join(', ') : ''))),
        h('td', null, h('span', { class: 'hpill ' + (cancelled ? 'h-neutral' : 'h-ok') }, F.statusText(m('status')))),
        h('td', null, h('span', { class: 'vrow-due-rel' }, day), ago ? h('span', { class: 'vrow-due-date' }, ago) : null),
        h('td', { class: 'archive-actions' }, h('a', Object.assign({ class: 'btn btn-small' }, VT.ui.routeHash.linkProps('version', params, open)), 'פתיחה'), ' ',
          ctx.readOnly ? null : h('button', { type: 'button', class: 'btn btn-small', onClick: doRestore }, 'שחזר לפעילות'),
          mayDelete ? [' ', h('button', { type: 'button', class: 'btn btn-small', onClick: doDelete }, 'מחיקה')] : null));
    }

    function draw() {
      const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const allowed = entries; // viewing the archive is open to everyone; restoring is checked by the server's authorizer (version.archive in the version)
      const good = allowed.filter((e) => e.state === 'ok' && D.isVersionDoc(e.doc));
      const bad = allowed.filter((e) => !good.includes(e));
      const shown = good.filter((e) => { const t = searchText(e.doc, ctx); return words.every((w) => t.indexOf(w) !== -1); });
      const years = Array.from(new Set(shown.map((e) => e.year))).sort().reverse();
      VT.dom.mount(body,
        bad.map((e) => h('div', { class: e.state === 'newer' ? 'banner banner-warn' : 'banner banner-error', role: 'alert' },
          (e.state === 'newer' ? 'קובץ מסכמה חדשה יותר, אינו מוצג: ' : 'קובץ ארכיון פגום או לא קריא, מדולג (לא נדרס): ') + e.year + '/' + e.file + (e.error ? ' - ' + VT.format.fileError(e.error) : ''))),
        years.length ? years.map((y) => h('section', { class: 'archive-year' },
          h('div', { class: 'vgroup-head' }, y, h('span', { class: 'vgroup-n' }, String(shown.filter((e) => e.year === y).length))),
          h('table', { class: 'data archive-list' },
            h('thead', { class: 'visually-hidden' }, h('tr', null, ['גירסה', 'סטטוס', 'תאריך סטטוס', 'פעולות'].map((t) => h('th', null, t)))),
            h('tbody', null, shown.filter((e) => e.year === y).map(rowEl))))) : h('div', { class: 'card' }, C.emptyState({ icon: 'archive', title: 'אין גירסאות בארכיון להצגה.', text: words.length ? 'נסו חיפוש אחר.' : 'גירסאות שהסתיימו (שוחררו או בוטלו) עוברות לכאן אוטומטית.' })));
    }

    async function load() {
      loading.hidden = false;
      try {
        entries = (await A.listArchive(ctx.store)).entries;
        draw();
      } catch (e) {
        toast.reportError('טעינת הארכיון', e);
      } finally {
        loading.hidden = true;
      }
    }

    const search = h('label', { class: 'dash-search' }, C.icon('search'), h('span', { class: 'visually-hidden' }, 'חיפוש'),
      C.text('', (v) => { text = v; draw(); }, { placeholder: 'חיפוש לפי שם, גירסה, מערכת או מנהל' }));
    VT.dom.mount(container, h('div', { class: 'view-header dash-head' }, h('div', { class: 'view-title' }, h('h2', { class: 'page-title' }, 'ארכיון'), h('p', { class: 'view-subtitle muted' }, 'גירסאות ששוחררו או בוטלו. הן נשמרות לקריאה בלבד, ואפשר לשחזר אותן לפעילות.')),
      loading, h('span', { class: 'topbar-spacer' }), search), body);
    load();
  }

  VT.ui.archiveView = { render };
  VT.ui.registerView('archive', render);
})(window);
