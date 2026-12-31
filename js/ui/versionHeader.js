// Version page header (SPEC 5.4): breadcrumb, title with version tag, health pill (under the template's risk rule from templateRiskRules) and progress ring, the "עריכת פרטים" and "⋯" actions, and the read-only key facts (release date and how far, status, managers, unstaffed positions, system, Jira, tags, notes); the editable fields live in versionDetailsDrawer.js. Also the collapse of that header into the compact bar while the page is scrolled.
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
  const TEAM = root.VT.team;

  const NOTES_MAX = 90;
  const COLLAPSE_BELOW_H = 900; // window height in px: from here up there is room for the full header, which then never collapses
  const SBAR_H = 48; // the compact bar's height: --vh-sbar-h in css/version.css
  const COLLAPSE_AFTER = 24, EXPAND_WITHIN = 8; // px past the freed height: the gap between the two keeps a resting scroll position from flapping, and the padding is always still out of view when the header returns

  /** @param {string} ymd "YYYY-MM-DD" @returns {string} "dd/mm/yyyy" (string split: no time zone shifts) */
  const dmy = (ymd) => (/^\d{4}-\d{2}-\d{2}$/.test(ymd || '') ? ymd.slice(8) + '/' + ymd.slice(5, 7) + '/' + ymd.slice(0, 4) : ymd || '');

  /** @param {number} n at least 1 @returns {string} "N תפקידים לא משובצים" (SPEC 5.2ב) */
  const unstaffedText = (n) => (n === 1 ? 'תפקיד אחד לא משובץ' : n + ' תפקידים לא משובצים');

  /**
   * @typedef {Object} VersionHeaderOptions
   * @property {Object} session @property {Object} ctx @property {boolean} readOnly @property {boolean} archived opened from the archive (the crumb goes back to it)
   * @property {Object} perm what the user may do (exportV, structure ...) @property {()=>void} onOpenDetails @property {()=>void} onPull @property {()=>void} onPrint @property {()=>void} onExport
   * @property {{header:HTMLElement, bar:HTMLElement}} [pullChips] the "the template changed" chip (pullIndicator), placed after the health chip in the title row and in the compact bar; its owner shows and hides it
   * @property {()=>void} [onExportFolder] "ייצוא לתיקייה", offered to everyone on a version saved as released (also from the archive)
   * @property {(()=>void)|null} [onDelete] "מחיקת גירסה" (null when the user may not)
   * @property {{id:string,label:string}[]} [tabs] @property {string} [activeTab] @property {(id:string)=>void} [onTab] the tabs repeated in the compact sticky bar (QA 48)
   */

  /**
   * @param {VersionHeaderOptions} o
   * @returns {{el:HTMLElement, sticky:HTMLElement, watch:(area:HTMLElement)=>void, onScroll:()=>void, expand:()=>boolean, destroy:()=>void, update:()=>void, setDirty:(n:number)=>void, detailsBtn:HTMLElement}} sticky = the compact bar (name + version, status, stage + percent, release date, tabs, "⋯"; QA 48): shown instead of the full header once the page is scrolled, its content is built only then. watch() takes the area below the tabs; onScroll() is its scroll handler; expand() scrolls it back to the top and returns whether the header was collapsed. update() refreshes title, health, progress and the key facts from session.working (unsaved edits included); setDirty(n) shows a dot on "עריכת פרטים" while n meta fields are unsaved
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
      if (!o.readOnly && o.onStatus) {
        const LOOK = { release: ['שחרור', 'check'], hold: ['השהיה', 'clock'], resume: ['חידוש', 'back'], reactivate: ['החזרה לפעילות', 'back'], cancel: ['ביטול גירסה', 'x'] };
        CMP.lifecycleMoves(meta('status')).filter((m) => o.perm[m.perm]).forEach((m) => items.push({ label: LOOK[m.id][0], icon: LOOK[m.id][1], onSelect: () => o.onStatus(m.to) }));
      }
      if (!o.readOnly && o.perm.pull) items.push({ label: 'משוך שדות חדשים מהתבנית', icon: 'pull', onSelect: o.onPull });
      if (o.perm.exportV) items.push({ label: 'הדפסה', icon: 'print', onSelect: o.onPrint }, { label: 'ייצוא CSV', icon: 'download', onSelect: o.onExport });
      if (o.onExportFolder && session.base.meta.status.value === 'released') items.push({ label: 'ייצוא לתיקייה', icon: 'download', onSelect: o.onExportFolder });
      if (o.onDelete) items.push({ label: 'מחיקת גירסה', icon: 'x', danger: true, onSelect: o.onDelete });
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
      if (stuck) drawSticky();
    }

    // compact bar (QA 48), its content exists only while collapsed. Two layouts (css/version.css): normally the header sits above a scroll area of its own and onScroll() swaps header and bar; in a short or narrow window that area is no box, the whole sheet scrolls and the observer below shows the bar once the header has left
    const stickyBar = h('div', { class: 'vh-sbar no-print', hidden: true });
    const sticky = h('div', { class: 'vh-sticky no-print' }, stickyBar);
    let stuck = false;
    function drawSticky() {
      if (!stuck) { stickyBar.hidden = true; root.VT.dom.clear(stickyBar); return; }
      const doc = session.working;
      const now = ctx.now();
      const st = CMP.versionState(doc, now);
      const life = CMP.lifecycleOf(meta('status'));
      const cur = CMP.stageForNow(doc);
      const planned = meta('plannedRelease');
      const validPlanned = /^\d{4}-\d{2}-\d{2}$/.test(planned || '');
      const items = menuItems();
      const hp = root.VT.ui.dashboardList.HEALTH[CMP.healthOfDoc(doc, now, root.VT.ui.templateRiskRules.ruleOfDoc(ctx, doc))] || root.VT.ui.dashboardList.HEALTH.ok;
      const stageLine = (cur ? cur.title + ' ' + cur.index + '/' + cur.total : '—') + ' · ' + st.progress.percent + '%';
      root.VT.dom.mount(stickyBar,
        h('span', { class: 'vh-sbar-name' }, h('strong', null, meta('name') || ''), meta('versionNumber') ? h('span', { class: 'vtag ltr' }, 'v' + meta('versionNumber')) : null),
        h('span', { class: 'hpill ' + hp.cls }, life === 'active' ? hp.label : O.statusLabel(life)),
        o.pullChips ? o.pullChips.bar : null,
        h('span', { class: 'vh-sbar-stage' }, stageLine),
        validPlanned ? h('span', { class: 'vh-sbar-date ltr-num' }, dmy(planned)) : null,
        h('span', { class: 'topbar-spacer' }),
        o.tabs ? h('span', { class: 'vh-sbar-tabs' }, o.tabs.map((t) => h('button', { type: 'button', class: 'vh-sbar-tab' + (t.id === o.activeTab ? ' is-active' : ''), 'aria-current': t.id === o.activeTab ? 'true' : null, onClick: () => o.onTab && o.onTab(t.id) }, t.label))) : null,
        items.length ? C.menu({ icon: 'more', title: 'פעולות נוספות' }, items) : null);
      stickyBar.hidden = false;
    }
    let area = null; // the scroll area below the tabs
    let shift = 0; // how much taller the area got by collapsing; kept as top padding so the content does not move, and as --vh-lift so sticky panes still move up to the bar
    const scrollsAlone = () => !!area && area.clientHeight > 0;
    function pad(px) {
      shift = px;
      if (!area) return;
      area.style.paddingTop = px ? px + 'px' : '';
      if (area.style.setProperty) area.style.setProperty('--vh-lift', px + 'px');
    }
    // the padding is removed only after the header is back: the other order leaves a moment with a shorter scroll range, which clamps the position
    function collapse(on) {
      stuck = on;
      drawSticky();
      if (!on) pad(0);
    }
    // no layout is read between showing the bar and padding the area, so the browser never clamps the scroll position: the maximum scroll is the same collapsed and expanded, which also rules out a collapse / expand loop on short content
    function onScroll() {
      if (!scrollsAlone()) return;
      if (stuck) { if (area.scrollTop < shift + EXPAND_WITHIN) collapse(false); return; }
      if (root.innerHeight >= COLLAPSE_BELOW_H) return;
      const gain = area.getBoundingClientRect().top - sticky.getBoundingClientRect().top - SBAR_H;
      if (gain <= 0 || area.scrollTop < gain + COLLAPSE_AFTER) return;
      pad(gain);
      collapse(true);
    }
    function onResize() {
      if (stuck && (shift || scrollsAlone())) collapse(false); // also a bar left over from the whole-sheet layout; onScroll() collapses again if the window is still short
      onScroll();
    }
    if (root.addEventListener) root.addEventListener('resize', onResize);
    let observer = null;
    if (root.IntersectionObserver) {
      observer = new root.IntersectionObserver((entries) => {
        if (scrollsAlone()) return; // the header never leaves the screen here, onScroll() decides
        const e = entries[entries.length - 1];
        const r = e.boundingClientRect;
        const next = !e.isIntersecting && r.height > 0 && r.top <= 0; // scrolled off through the top (a hidden or detached header has no height)
        if (next === stuck) return;
        stuck = next;
        drawSticky();
      });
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

    /** @returns {HTMLElement} the notes; long ones are cut on screen (full in the tooltip) and printed in full */
    function notesValue(notes) {
      const cut = notes.length > NOTES_MAX;
      return h('span', { class: 'vh-notes', title: notes },
        h('span', { class: cut ? 'vh-notes-short' : null }, cut ? notes.slice(0, NOTES_MAX) + '…' : notes),
        cut ? h('span', { class: 'vh-notes-full' }, notes) : null);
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
      const hp = root.VT.ui.dashboardList.HEALTH[CMP.healthOfDoc(doc, now, root.VT.ui.templateRiskRules.ruleOfDoc(ctx, doc))] || root.VT.ui.dashboardList.HEALTH.ok;
      pill.className = 'hpill ' + hp.cls;
      pill.textContent = hp.label;
      root.VT.dom.mount(ringSlot, C.progressRing(st.progress.percent, 40));
      // QA 47: the header shows the percentage ring only; the exact count lives in its tooltip/accessible name
      progressEl.title = st.progress.total ? st.progress.done + '/' + st.progress.total + ' שדות הושלמו' : 'אין שדות חובה';
      progressEl.setAttribute('aria-label', progressEl.title);
      const planned = meta('plannedRelease');
      const validPlanned = /^\d{4}-\d{2}-\d{2}$/.test(planned || '');
      const active = CMP.isActiveStatus(meta('status'));
      const late = validPlanned && active && !CMP.isOnHold(meta('status')) && planned < CMP.todayStr(now);
      const tags = SET.tagNames(ctx.settings, meta('tags'));
      const people = VA.ownersOf(ctx.settings, meta('productId')).concat(VA.managersOf(doc)).filter((id, i, all) => all.indexOf(id) === i).map((id) => O.userName(ctx, id));
      const jira = jiraValue();
      const staffing = TEAM.activeIndex(TEAM.teamIndex(doc), root.VT.users.activeCheck(ctx.usersDoc));
      const unstaffed = TEAM.unstaffedPositions(doc, staffing).length;
      const notes = String(meta('notes') || '').trim();
      root.VT.dom.mount(crumbSlot, C.crumb([{ label: o.archived ? 'ארכיון' : 'שחרורים', onClick: () => ctx.nav(o.archived ? 'archive' : 'dashboard') }], SET.productName(ctx.settings, meta('productId')) || '—'));
      root.VT.dom.mount(facts,
        fact('שחרור', validPlanned ? h('span', { class: 'ltr-num' + (late ? ' is-late' : '') }, dmy(planned) + (active && FMT.versionDueText(meta('status'), planned, CMP.todayStr(now)) ? ' · ' + FMT.versionDueText(meta('status'), planned, CMP.todayStr(now)) : '')) : '—'),
        fact('שלב', stageText(doc)),
        fact('מנהלים', people.join(', ') || '—'),
        unstaffed ? fact('צוות', h('span', { class: 'chip chip-warn vh-unstaffed' }, unstaffedText(unstaffed))) : null,
        jira ? fact('Jira', jira) : null,
        tags.length ? fact('תגיות', h('span', { class: 'tag-list' }, tags.map((t) => C.chip(t, 'neutral')))) : null,
        notes ? fact('הערות', notesValue(notes)) : null);
      if (stuck) drawSticky();
    }
    update();
    const el = h('header', { class: 'vh view-header' }, crumbSlot, h('div', { class: 'vh-title-row' }, title, vtag, pill, o.pullChips ? o.pullChips.header : null, progressEl, h('span', { class: 'topbar-spacer' }), actions), facts);
    if (observer) observer.observe(el);
    function expand() {
      if (!stuck || !scrollsAlone()) return false;
      area.scrollTop = 0;
      collapse(false);
      return true;
    }
    const destroy = () => { if (observer) observer.disconnect(); if (root.removeEventListener) root.removeEventListener('resize', onResize); };
    return { el, sticky, watch: (node) => { area = node; }, onScroll, expand, destroy, update, setDirty: (n) => { dirtyDot.hidden = !n; }, detailsBtn, notebookBtn };
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.versionHeader = { create, dmy, unstaffedText };
})(window);
