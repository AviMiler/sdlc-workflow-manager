// Archive view (SPEC 5.8; only versions the user may archive/restore, version.archive): archived versions grouped by year with search, read-only open, and "restore to active" (asks for a new status when it would be re-archived).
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
  const ACTIVE_STATUSES = F.STATUSES.filter((s) => s.id !== 'released' && s.id !== 'cancelled');

  /** @param {Object} doc @param {Object} ctx @returns {string} lower-cased text the search runs over */
  function searchText(doc, ctx) {
    const m = (k) => (doc.meta[k] ? doc.meta[k].value : '') || '';
    return [m('name'), m('versionNumber'), VT.settings.productName(ctx.settings, m('productId')), m('notes')].join('\n').toLowerCase();
  }

  /** Asks for the status a restored version should get. @returns {Promise<string|null>} status id, null when cancelled */
  function askStatus() {
    const select = C.select(ACTIVE_STATUSES, 'development', () => {});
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
    toast.show('error', 'שחזור נכשל: ' + (RESTORE_ERRORS[r.status] || r.error || r.status));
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
      const open = () => Promise.resolve(ctx.nav('version', { file: e.path, archived: true })).catch((err) => toast.reportError('פתיחת גירסה', err));
      const doRestore = async () => { try { if (await restore(ctx, e)) await load(); } catch (err) { toast.reportError('שחזור גירסה', err); } };
      return h('tr', null, h('td', null, VT.settings.productName(ctx.settings, m('productId'))), h('td', null, m('versionNumber') + ' - ' + m('name')),
        h('td', null, VT.settings.tagNames(ctx.settings, e.doc.meta.tags && e.doc.meta.tags.value).join(', ')), h('td', null, F.statusText(m('status'))), h('td', null, VT.format.formatDate(e.doc.meta.status.at)),
        h('td', null, h('button', { type: 'button', class: 'btn btn-small', onClick: open }, 'פתיחה'), ' ',
          ctx.readOnly ? null : h('button', { type: 'button', class: 'btn btn-small', onClick: doRestore }, 'שחזר לפעילות')));
    }

    function draw() {
      const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const allowed = entries; // viewing the archive is open to everyone; restoring is checked by the authorizer (version.archive in the version)
      const good = allowed.filter((e) => e.state === 'ok' && D.isVersionDoc(e.doc));
      const bad = allowed.filter((e) => !good.includes(e));
      const shown = good.filter((e) => { const t = searchText(e.doc, ctx); return words.every((w) => t.indexOf(w) !== -1); });
      const years = Array.from(new Set(shown.map((e) => e.year))).sort().reverse();
      VT.dom.mount(body,
        bad.map((e) => h('div', { class: e.state === 'newer' ? 'banner banner-warn' : 'banner banner-error', role: 'alert' },
          (e.state === 'newer' ? 'קובץ מסכמה חדשה יותר, אינו מוצג: ' : 'קובץ ארכיון פגום או לא קריא, מדולג (לא נדרס): ') + e.year + '/' + e.file + (e.error ? ' - ' + e.error : ''))),
        years.length ? years.map((y) => h('div', { class: 'card' }, h('h3', null, y),
          h('div', { class: 'table-wrap' }, h('table', { class: 'data' },
            h('thead', null, h('tr', null, ['מערכת', 'גירסה', 'תגיות', 'סטטוס', 'תאריך סטטוס', 'פעולות'].map((t) => h('th', null, t)))),
            h('tbody', null, shown.filter((e) => e.year === y).map(rowEl)))))) : h('div', { class: 'card' }, C.emptyState({ icon: 'archive', title: 'אין גירסאות בארכיון להצגה.', text: words.length ? 'נסו חיפוש אחר.' : 'גירסאות שהסתיימו (שוחררו או בוטלו) עוברות לכאן אוטומטית.' })));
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

    VT.dom.mount(container, h('div', { class: 'view-header' }, h('h2', null, 'ארכיון'), loading),
      h('div', { class: 'filters' }, h('label', null, 'חיפוש', C.text('', (v) => { text = v; draw(); }, { placeholder: 'שם, גירסה, מערכת, מנהל' }))), body);
    load();
  }

  VT.ui.archiveView = { render };
  VT.ui.registerView('archive', render);
})(window);
