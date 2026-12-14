// Version page header (SPEC 5.4): breadcrumb, title with version tag, health pill and progress ring, the "עריכת פרטים" and "⋯" actions, and the read-only key facts (release date and how far, status, managers, system, Jira, tags, notes); the editable fields live in versionDetailsDrawer.js.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const CMP = root.VT.compute;
  const C = root.VT.ui.controls;
  const O = root.VT.ui.versionOptions;
  const FMT = root.VT.format;
  const SET = root.VT.settings;
  const VA = root.VT.versionAccess;
  const U = root.VT.urls;

  const NOTES_MAX = 90;

  /** @param {string} ymd "YYYY-MM-DD" @returns {string} "dd/mm/yyyy" (string split: no time zone shifts) */
  const dmy = (ymd) => (/^\d{4}-\d{2}-\d{2}$/.test(ymd || '') ? ymd.slice(8) + '/' + ymd.slice(5, 7) + '/' + ymd.slice(0, 4) : ymd || '');

  /**
   * @typedef {Object} VersionHeaderOptions
   * @property {Object} session @property {Object} ctx @property {boolean} readOnly @property {boolean} archived opened from the archive (the crumb goes back to it)
   * @property {Object} perm what the user may do (exportV, structure ...) @property {()=>void} onOpenDetails @property {()=>void} onPull @property {()=>void} onPrint @property {()=>void} onExport
   */

  /**
   * @param {VersionHeaderOptions} o
   * @returns {{el:HTMLElement, update:()=>void, setDirty:(n:number)=>void, detailsBtn:HTMLElement}} update() refreshes title, health, progress and the key facts from session.working (unsaved edits included); setDirty(n) shows a dot on "עריכת פרטים" while n meta fields are unsaved
   */
  function create(o) {
    const { session, ctx } = o;
    const meta = (k) => (session.working.meta[k] ? session.working.meta[k].value : undefined);
    const title = h('h1', { class: 'vh-title' });
    const vtag = h('span', { class: 'vtag ltr' });
    const pill = h('span', { class: 'hpill' });
    const ringSlot = h('span', { class: 'vh-ring' });
    const progressEl = h('span', { class: 'vh-progress', role: 'img' }, ringSlot);
    const facts = h('dl', { class: 'vh-meta' });
    const crumbSlot = h('span', { class: 'vh-crumb' });
    const detailsBtn = h('button', { type: 'button', class: 'btn', dataset: { tour: 'version-details' }, onClick: () => o.onOpenDetails() }, o.readOnly ? 'פרטי הגירסה' : 'עריכת פרטים');
    const dirtyDot = h('span', { class: 'dirty-dot', hidden: true, role: 'img', 'aria-label': 'יש בפרטים שינויים שלא נשמרו' });
    detailsBtn.appendChild(dirtyDot);
    /** The "⋯" items; the lifecycle actions (SPEC 5.4: release through the gate, hold / resume, cancel) replace the old manual status select and depend on where the version is now. */
    function menuItems() {
      const items = [];
      const life = CMP.lifecycleOf(meta('status'));
      if (!o.readOnly && o.onStatus) {
        const st = (label, icon, to) => ({ label, icon, onSelect: () => o.onStatus(to) });
        if (life === 'active') {
          if (o.perm.release) items.push(st('שחרור', 'check', 'released'));
          if (o.perm.status) items.push(st('השהיה', 'clock', 'on_hold'));
        } else if (o.perm.status) items.push(st(life === 'on_hold' ? 'חידוש' : 'החזרה לפעילות', 'back', CMP.ACTIVE_VALUE));
        if (life !== 'cancelled' && life !== 'released' && o.perm.status) items.push(st('ביטול גירסה', 'x', 'cancelled'));
      }
      if (!o.readOnly && o.perm.structure) items.push({ label: 'משוך שדות חדשים מהתבנית', icon: 'pull', onSelect: o.onPull });
      if (o.perm.exportV) items.push({ label: 'הדפסה', icon: 'print', onSelect: o.onPrint }, { label: 'ייצוא CSV', icon: 'download', onSelect: o.onExport });
      return items;
    }
    const menuSlot = h('span', { class: 'vh-menu-slot' });
    let menuLife = null;
    function drawMenu() {
      const life = CMP.lifecycleOf(meta('status'));
      if (life === menuLife) return;
      menuLife = life;
      const items = menuItems();
      root.VT.dom.mount(menuSlot, items.length ? C.menu({ icon: 'more', title: 'פעולות נוספות' }, items) : null);
    }
    const notebookBtn = o.onOpenNotebook ? h('button', { type: 'button', class: 'btn btn-icon vh-notebook-btn', title: 'מחברת צוות', 'aria-label': 'מחברת צוות', onClick: () => o.onOpenNotebook() }, C.icon('flow')) : null; // shown by css only under 1000px, where it replaces the edge tab
    const actions = h('div', { class: 'vh-actions no-print' }, o.readOnly ? h('span', { class: 'badge badge-readonly' }, 'לקריאה בלבד') : null, notebookBtn, detailsBtn,
      menuSlot);

    const fact = (label, value) => h('div', { class: 'vh-fact' }, h('dt', null, label), h('dd', null, value));

    /** @returns {HTMLElement|string|null} the Jira link as a button when it is a web address, else the text; null when empty */
    function jiraValue() {
      const link = meta('jiraLink');
      if (!link || !String(link).trim()) return null;
      const safe = U.webUrl(link);
      return safe ? h('a', { class: 'vh-link ltr', href: safe, target: '_blank', rel: 'noopener noreferrer' }, String(link).trim().replace(/^https?:\/\//i, '')) : h('span', { class: 'ltr' }, String(link).trim());
    }

    /** @returns {string} the current stage ("title n/m"), with the lifecycle when the version is not running (on hold / released / cancelled) */
    function stageText(doc) {
      const cur = CMP.stageForNow(doc);
      const life = CMP.lifecycleOf(meta('status'));
      const now = cur ? cur.title + ' ' + cur.index + '/' + cur.total : '—';
      return life === 'active' ? now : O.statusLabel(life) + (cur && life === 'on_hold' ? ' · ' + now : '');
    }

    function update() {
      const doc = session.working;
      drawMenu();
      const now = ctx.now();
      const st = CMP.versionState(doc, now);
      title.textContent = meta('name') || '';
      vtag.textContent = meta('versionNumber') ? 'v' + meta('versionNumber') : '';
      vtag.hidden = !meta('versionNumber');
      const hp = root.VT.ui.dashboardList.HEALTH[CMP.healthOfDoc(doc, now, SET.riskRuleOf(ctx.settings, meta('productId')))] || root.VT.ui.dashboardList.HEALTH.ok;
      pill.className = 'hpill ' + hp.cls;
      pill.textContent = hp.label;
      root.VT.dom.mount(ringSlot, C.progressRing(st.progress.percent, 40));
      // QA 47: the header shows the percentage ring only; the exact count lives in its tooltip/accessible name
      progressEl.title = st.progress.total ? st.progress.done + '/' + st.progress.total + ' שדות הושלמו' : 'אין שדות חובה';
      progressEl.setAttribute('aria-label', progressEl.title);
      const planned = meta('plannedRelease');
      const validPlanned = /^\d{4}-\d{2}-\d{2}$/.test(planned || '');
      const active = CMP.isActiveStatus(meta('status'));
      const late = validPlanned && active && planned < CMP.todayStr(now);
      const tags = SET.tagNames(ctx.settings, meta('tags'));
      const people = VA.ownersOf(ctx.settings, meta('productId')).concat(VA.managersOf(doc)).filter((id, i, all) => all.indexOf(id) === i).map((id) => O.userName(ctx, id));
      const jira = jiraValue();
      const notes = String(meta('notes') || '').trim();
      root.VT.dom.mount(crumbSlot, C.crumb([{ label: o.archived ? 'ארכיון' : 'שחרורים', onClick: () => ctx.nav(o.archived ? 'archive' : 'dashboard') }], SET.productName(ctx.settings, meta('productId')) || '—'));
      root.VT.dom.mount(facts,
        fact('שחרור', validPlanned ? h('span', { class: 'ltr-num' + (late ? ' is-late' : '') }, dmy(planned) + (active ? ' · ' + FMT.dueText(planned, CMP.todayStr(now)) : '')) : '—'),
        fact('שלב', stageText(doc)),
        fact('מנהלים', people.join(', ') || '—'),
        jira ? fact('Jira', jira) : null,
        tags.length ? fact('תגיות', h('span', { class: 'tag-list' }, tags.map((t) => C.chip(t, 'neutral')))) : null,
        notes ? fact('הערות', h('span', { class: 'vh-notes', title: notes }, notes.length > NOTES_MAX ? notes.slice(0, NOTES_MAX) + '…' : notes)) : null);
    }
    update();
    const el = h('header', { class: 'vh view-header' }, crumbSlot, h('div', { class: 'vh-title-row' }, title, vtag, pill, progressEl, h('span', { class: 'topbar-spacer' }), actions), facts);
    return { el, update, setDirty: (n) => { dirtyDot.hidden = !n; }, detailsBtn, notebookBtn };
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.versionHeader = { create, dmy };
})(window);
