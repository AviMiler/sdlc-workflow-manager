// Version form header: title, status pill, progress ring, key meta line and alert badges, plus the collapsible editable meta fields (SPEC 5.4) with the status select through the release gate.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const V = root.VT.versions;
  const CMP = root.VT.compute;
  const C = root.VT.ui.controls;
  const O = root.VT.ui.versionOptions;
  const modal = root.VT.ui.modal;
  const toast = root.VT.ui.toast;

  const entryText = (e) => e.stageTitle + ' › ' + e.label;
  const DAY_MS = 86400000;

  /** @param {string} ymd "YYYY-MM-DD" @returns {string} "dd/mm/yyyy" (string split: no time zone shifts) */
  const dmy = (ymd) => (/^\d{4}-\d{2}-\d{2}$/.test(ymd || '') ? ymd.slice(8) + '/' + ymd.slice(5, 7) + '/' + ymd.slice(0, 4) : ymd || '');

  /** @param {string} planned "YYYY-MM-DD" @param {string} today "YYYY-MM-DD" @returns {string} "היום" / "מחר" / "בעוד N ימים" / "לפני N ימים" */
  function daysText(planned, today) {
    const utc = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
    const d = Math.round((utc(planned) - utc(today)) / DAY_MS);
    if (d === 0) return 'היום';
    if (d === 1) return 'מחר';
    return d > 0 ? 'בעוד ' + d + ' ימים' : 'לפני ' + -d + ' ימים';
  }

  /**
   * Read-only key facts under the title: product, type, planned date (with days left while active) and release manager.
   * @param {Object} ctx @param {(k:string)=>*} meta @param {{pastDue:boolean}} st computed state @returns {HTMLElement[]}
   */
  function keyMeta(ctx, meta, st) {
    const item = (iconName, label, value, extra) => h('span', { class: 'wi-meta-item' }, C.icon(iconName), h('span', { class: 'wi-meta-label' }, label), value, extra || null);
    const type = O.VERSION_TYPES.find((t) => t.id === meta('versionType'));
    const planned = meta('plannedRelease');
    const due = /^\d{4}-\d{2}-\d{2}$/.test(planned || '') && CMP.isActiveStatus(meta('status'))
      ? C.chip(daysText(planned, CMP.todayStr(ctx.now())), st.pastDue ? 'danger' : 'neutral') : null;
    return [
      item('folder', 'מערכת', root.VT.settings.productName(ctx.settings, meta('productId')) || '—'),
      item('flow', 'סוג', type ? type.label : meta('versionType') || '—'),
      item('calendar', 'שחרור', planned ? dmy(planned) : '—', due),
      item('person', 'מנהל שחרור', O.userName(ctx, meta('releaseManager')) || '—')
    ];
  }

  /**
   * Moves meta.status through versions.changeStatus: a blocking gate explains what is missing, a warning gate asks for confirmation.
   * @param {Object} session @param {string} newStatus @param {{gateOverride?:boolean}} [perm] without gateOverride a warning gate is reported as blocking (overriding it needs version.gate.override)
   * @returns {Promise<boolean>} true if the status was changed in the session
   */
  async function requestStatus(session, newStatus, perm) {
    const r = V.changeStatus(session, newStatus);
    if (r.ok) return true;
    if (r.reason === 'blocked') {
      await modal.open({
        title: 'לא ניתן לעבור לסטטוס "שוחרר"',
        body: [h('p', null, 'השדות הבאים חובה ולא הושלמו:'), h('ul', null, r.gate.blockers.map((e) => h('li', null, entryText(e))))],
        buttons: [{ label: 'סגור', value: true }]
      });
      return false;
    }
    if (perm && perm.gateOverride === false) {
      await modal.open({
        title: 'לא ניתן לעבור לסטטוס "שוחרר"',
        body: [h('p', null, 'השדות הבאים לא הושלמו, ועקיפת שער השחרור דורשת הרשאה (עקיפת שער שחרור) שאין לך:'), h('ul', null, r.gate.warnings.map((e) => h('li', null, entryText(e))))],
        buttons: [{ label: 'סגור', value: true }]
      });
      return false;
    }
    const ok = await modal.confirm('שדות שלא הושלמו', 'השדות הבאים לא הושלמו:\n' + r.gate.warnings.map((e) => '• ' + entryText(e)).join('\n') + '\n\nלעבור ל"שוחרר" בכל זאת?', { okLabel: 'המשך בכל זאת' });
    if (!ok) return false;
    return V.changeStatus(session, newStatus, { confirmed: true }).ok;
  }

  /**
   * @param {{session:Object, ctx:Object, readOnly:boolean, onChange:()=>void, onScreens?:()=>void, screensOpen?:()=>boolean}} o onScreens adds the "מסכים מקושרים (N)" button (screensOpen gives its aria-expanded state)
   * @returns {{el:HTMLElement, update:()=>void}} update() refreshes title, computed state and dirty marks without rebuilding the inputs
   */
  function create(o) {
    const { session, ctx } = o;
    const meta = (k) => session.working.meta[k].value;
    const rows = {};
    /** With permissions set up, choosing a release manager also makes them a member of the version (a previously chosen one that was never saved is dropped again). */
    function followReleaseManager(userId) {
      Object.keys(session.dirty).filter((p) => /^member:/.test(p) && session.dirty[p].baseRev === null && session.dirty[p].newContent.via === 'releaseManager').forEach((p) => session.discard(p));
      const add = root.VT.permissionsAdmin.releaseManagerMemberEdit(session.working, userId);
      if (add) session.set(add.path, add.content);
    }
    const setMeta = (k) => (v) => {
      session.set('meta.' + k, { value: v });
      if (k === 'releaseManager' && ctx.perms) followReleaseManager(v);
      o.onChange();
    };
    const field = (k, label, control) => { rows[k] = C.row(label, control); return rows[k]; };
    const perm = o.perm || { meta: true, status: true, release: true, gateOverride: true };
    const dis = { disabled: !!o.readOnly || !perm.meta };
    // status: "released" needs version.release, every other status needs version.status.set; the current status is always listed
    const statusOptions = O.STATUSES.filter((s) => s.id === meta('status') || (s.id === 'released' ? perm.release : perm.status));
    const statusSel = C.select(statusOptions, meta('status'), (v) => {
      requestStatus(session, v, perm).then(() => { statusSel.value = meta('status'); o.onChange(); }).catch((e) => toast.reportError('שינוי סטטוס', e));
    }, { disabled: !!o.readOnly || statusOptions.length < 2 });

    const grid = h('div', { class: 'wi-fields form-grid' },
      field('name', 'שם', C.text(meta('name'), setMeta('name'), dis)),
      field('versionNumber', 'מספר גירסה', C.text(meta('versionNumber'), setMeta('versionNumber'), dis)),
      field('productId', 'מערכת', C.select(O.productOptions(ctx, meta('productId')), meta('productId'), setMeta('productId'), dis)),
      field('versionType', 'סוג', C.select(O.VERSION_TYPES, meta('versionType'), setMeta('versionType'), dis)),
      field('plannedRelease', 'תאריך שחרור מתוכנן', h('input', { type: 'date', value: meta('plannedRelease'), disabled: dis.disabled, onChange: (e) => setMeta('plannedRelease')(e.target.value) })),
      field('releaseManager', 'מנהל שחרור', C.select(O.userOptions(ctx, meta('releaseManager')), meta('releaseManager'), setMeta('releaseManager'), dis)),
      field('jiraLink', 'קישור Jira / Epic', C.text(meta('jiraLink'), setMeta('jiraLink'), Object.assign({ class: 'ltr' }, dis))),
      field('status', 'סטטוס', statusSel),
      field('notes', 'הערות', C.textarea(meta('notes'), setMeta('notes'), dis)));

    const title = h('h2', { class: 'wi-title' });
    const statusPill = h('span', { class: 'status-pill' });
    const metaLine = h('div', { class: 'wi-meta' });
    const state = h('div', { class: 'version-state' });
    const ringSlot = h('span', { class: 'wi-ring' });
    const progressValue = h('div', { class: 'wi-progress-value' });
    const screensBtn = o.onScreens ? h('button', { type: 'button', class: 'btn btn-command no-print wi-screens', onClick: () => o.onScreens() }) : null;

    function update() {
      title.textContent = meta('name') + ' ' + meta('versionNumber');
      statusPill.className = 'status-pill status-pill-' + meta('status');
      root.VT.dom.mount(statusPill, h('span', { class: 'status-dot status-' + meta('status'), 'aria-hidden': 'true' }), O.statusLabel(meta('status')));
      const st = CMP.versionState(session.working, ctx.now());
      root.VT.dom.mount(ringSlot, C.progressRing(st.progress.percent, 56));
      progressValue.textContent = st.progress.total ? st.progress.done + '/' + st.progress.total + ' שדות הושלמו' : 'אין שדות חובה';
      root.VT.dom.mount(metaLine, keyMeta(ctx, meta, st));
      root.VT.dom.mount(state,
        st.blockedItems.length ? h('span', { class: 'badge badge-blocked' }, 'חסום: ' + st.blockedItems.length) : null,
        st.overdueItems.length ? h('span', { class: 'badge badge-overdue' }, 'באיחור: ' + st.overdueItems.length) : null,
        st.pastDue ? h('span', { class: 'badge badge-overdue' }, 'תאריך יעד עבר') : null);
      state.hidden = !state.firstChild;
      if (screensBtn) {
        screensBtn.textContent = 'מסכים מקושרים (' + root.VT.linkedScreens.visibleCount(session.working) + ')';
        screensBtn.setAttribute('aria-expanded', o.screensOpen && o.screensOpen() ? 'true' : 'false');
      }
      Object.keys(rows).forEach((k) => { rows[k].className = 'form-row' + (k === 'notes' ? ' form-row-wide' : '') + (session.dirty['meta.' + k] ? ' dirty' : ''); });
    }

    return {
      el: h('div', { class: 'wi-header' },
        h('div', { class: 'wi-top' },
          h('div', { class: 'wi-heading' },
            h('div', { class: 'wi-title-row' }, h('span', { class: 'wi-kind' }, 'גירסה'), title, statusPill, screensBtn),
            metaLine, state),
          h('div', { class: 'wi-progress' }, ringSlot, h('div', null, h('div', { class: 'wi-progress-label' }, 'התקדמות'), progressValue))),
        h('details', { class: 'wi-details', open: true }, h('summary', { class: 'wi-details-summary' }, 'פרטי הגירסה'), grid)),
      update
    };
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.versionHeader = { create, requestStatus };
})(window);
