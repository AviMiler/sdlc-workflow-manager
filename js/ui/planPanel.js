// A "plan" component's tab in the team notebook (SPEC 5.13): name and description, "בוצע X מתוך Y" per environment, filters (responsible incl. "שלי", environment, status; not kept), the sections (js/ui/planTable.js), full screen, print (this tab only) and CSV (all visible records, filters never apply), and the tab's "⋯" (copy a plan from another version, show removed records, remove the component from the version).
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const PL = root.VT.componentPlan;
  const CL = root.VT.componentLibrary;
  const C = root.VT.ui.controls;
  const O = root.VT.ui.versionOptions;
  const PT = root.VT.ui.planTable;

  const PRINT_CLASS = 'is-printing-plan';

  /** @returns {{filter:{responsible:string, env:string, status:string}, showHidden:boolean, collapsed:Object, pinned:Object}} a fresh per-component view state (lives in the version form's view, not saved) */
  const newState = () => ({ filter: { responsible: '', env: '', status: '' }, showHidden: false, collapsed: {}, pinned: {} });

  /**
   * @param {{cmpId:string, def:Object, envs:Object[], session:Object, ctx:Object, editable:boolean, why:string, state:Object, onChange:()=>void, isStale:(path:string)=>boolean,
   *   fullScreen:{get:()=>boolean, set:(on:boolean)=>void}, onRemove:(()=>void)|null, onOpenLibrary:(()=>void)|null, onEditComponent:(()=>void)|null, versionName:()=>string}} o
   *   envs: every environment (hidden ones are left out here); editable: the user may edit now; why: the line shown when the plan is read-only for a reason the user should know ('' for none);
   *   onRemove: "הסרת הרכיב מהגירסה" (null when the user may not); onOpenLibrary / onEditComponent: links to the library and to this component's editor (components.manage holders, null otherwise)
   * @returns {{el:HTMLElement, update:()=>void}}
   */
  function create(o) {
    const { cmpId, def, session, ctx, state } = o;
    const envs = CL.visibleEnvironments(o.envs);
    const sections = CL.visibleSections(def);
    const focus = { nodes: {} };
    const viewerId = ctx.user ? ctx.user.id : '';
    const textCtx = { userName: (id) => O.userName(ctx, id) };

    const fullBtn = h('button', { type: 'button', class: 'btn btn-command plan-full', onClick: () => o.fullScreen.set(!o.fullScreen.get()) });
    const tools = h('div', { class: 'plan-tools' },
      fullBtn,
      h('button', { type: 'button', class: 'btn btn-command', onClick: () => printPlan() }, C.icon('print'), 'הדפסה'),
      h('button', { type: 'button', class: 'btn btn-command', onClick: () => exportCsv() }, C.icon('download'), 'CSV'),
      C.menu({ icon: 'more', title: 'פעולות נוספות' }, [
        o.editable && sections.length ? { label: 'העתקת תוכנית מגירסה אחרת…', icon: 'duplicate', onSelect: () => copyFromVersion() } : null,
        { label: 'הצגת רשומות שהוסרו', icon: 'eye', onSelect: () => { state.showHidden = !state.showHidden; o.onChange(); } },
        o.onRemove ? 'separator' : null,
        o.onRemove ? { label: 'הסרת הרכיב מהגירסה', icon: 'trash', danger: true, onSelect: o.onRemove } : null
      ].filter(Boolean)));
    const showHiddenNote = h('div', { class: 'plan-note', hidden: true }, h('span', null, 'מוצגות גם רשומות שהוסרו.'),
      h('button', { type: 'button', class: 'link-btn', onClick: () => { state.showHidden = false; o.onChange(); } }, 'הסתרה'));
    const progress = h('ul', { class: 'plan-progress', 'aria-label': 'התקדמות לפי סביבה' });
    const filters = buildFilters();
    const tables = sections.map((s) => PT.create({ cmpId, section: s, def, envs, session, ctx, editable: o.editable, state, onChange: o.onChange, isStale: o.isStale, focus }));
    const skipped = h('div', { class: 'banner banner-warn plan-skipped', role: 'status', hidden: true });
    const copyHint = o.editable && sections.length ? h('div', { class: 'plan-callout', role: 'note', hidden: true }, C.icon('duplicate'),
      h('div', null, h('strong', null, 'התוכנית ריקה'), h('div', { class: 'muted' }, 'אפשר להתחיל מתוכנית של גירסה קודמת, מכל מערכת.')),
      h('button', { type: 'button', class: 'btn btn-secondary btn-small', onClick: () => copyFromVersion() }, 'העתקה מגירסה אחרת')) : null;

    const noEnvs = envs.length ? null : h('div', { class: 'plan-callout', role: 'note' }, C.icon('info'),
      h('div', null, h('strong', null, 'עדיין לא הוגדרו סביבות'), h('div', { class: 'muted' }, 'עמודות הסטטוס יופיעו אחרי שיוגדרו סביבות בספריית הרכיבים.')),
      o.onOpenLibrary ? h('button', { type: 'button', class: 'btn btn-secondary btn-small', onClick: o.onOpenLibrary }, 'לספריית הרכיבים') : null);
    const noSections = sections.length ? null : C.emptyState({
      icon: 'components', title: 'לתוכנית עדיין לא הוגדרו חלקים', text: 'החלקים והעמודות מוגדרים בספריית הרכיבים, ומשם הם מופיעים בכל הגירסאות.',
      action: o.onEditComponent ? h('button', { type: 'button', class: 'btn btn-secondary', onClick: o.onEditComponent }, 'עריכת הרכיב') : null
    });

    const el = h('div', { class: 'plan-panel' },
      h('div', { class: 'plan-head' },
        h('div', { class: 'plan-title-row' }, h('div', { class: 'plan-titles' }, h('h3', { class: 'plan-name' }, def.name), def.description ? h('p', { class: 'plan-desc muted' }, def.description) : null), tools),
        envs.length && sections.length ? progress : null,
        o.why ? h('div', { class: 'plan-readonly', role: 'note' }, C.icon('info'), h('span', null, o.why)) : null,
        sections.length ? filters.el : null),
      h('div', { class: 'plan-body' }, skipped, copyHint, noEnvs, showHiddenNote, noSections, tables.map((t) => t.el)));

    function buildFilters() {
      const respSel = h('select', { 'aria-label': 'סינון לפי אחראי', onChange: (e) => setFilter('responsible', e.target.value) });
      const envSel = C.select([{ id: '', label: 'כל הסביבות' }].concat(envs.map((e) => ({ id: e.id, label: e.label }))), '', (v) => setFilter('env', v));
      envSel.setAttribute('aria-label', 'סינון לפי סביבה');
      const stsSel = C.select([{ id: '', label: 'כל הסטטוסים' }].concat(CL.visibleStatuses(def).map((s) => ({ id: s.id, label: s.label }))), '', (v) => setFilter('status', v));
      stsSel.setAttribute('aria-label', 'סינון לפי סטטוס');
      const clear = h('button', { type: 'button', class: 'link-btn plan-filter-clear', onClick: () => { state.filter = { responsible: '', env: '', status: '' }; state.pinned = {}; o.onChange(); } }, 'ניקוי סינון');
      const reorderNote = h('span', { class: 'plan-filter-note muted' }, 'הסידור אינו זמין בזמן סינון');
      const wrap = h('div', { class: 'plan-filters', role: 'group', 'aria-label': 'סינון' }, C.icon('filter'), respSel, envs.length ? envSel : null, envs.length ? stsSel : null, clear, reorderNote);
      function paint() {
        const used = {};
        PL.records(session.working, cmpId).forEach((r) => { if (r.responsible) used[r.responsible] = true; });
        const people = Object.keys(used).map((id) => ({ id, label: O.userName(ctx, id) })).sort((a, b) => a.label.localeCompare(b.label, 'he'));
        const opts = [{ id: '', label: 'כל האחראים' }].concat(viewerId ? [{ id: 'me', label: 'שלי' }] : [], people);
        root.VT.dom.mount(respSel, opts.map((x) => h('option', { value: x.id }, x.label)));
        respSel.value = state.filter.responsible;
        envSel.value = state.filter.env;
        stsSel.value = state.filter.status;
        const on = PL.isFiltering(state.filter);
        clear.hidden = !on;
        reorderNote.hidden = !(on && o.editable);
        wrap.className = 'plan-filters' + (on ? ' is-filtering' : '');
      }
      return { el: wrap, paint };
    }

    function setFilter(key, value) {
      state.filter = Object.assign({}, state.filter, { [key]: value });
      state.pinned = {};
      o.onChange();
    }

    function paintProgress() {
      const rows = PL.progress(session.working, cmpId, def, o.envs);
      root.VT.dom.mount(progress, rows.map((p) => {
        const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
        return h('li', { class: 'plan-env' + (p.total && p.done === p.total ? ' is-complete' : '') },
          h('span', { class: 'plan-env-name' }, p.label),
          h('span', { class: 'plan-env-count' }, 'בוצע ' + p.done + ' מתוך ' + p.total),
          h('span', { class: 'plan-env-bar', role: 'progressbar', 'aria-label': p.label, 'aria-valuemin': '0', 'aria-valuemax': String(p.total), 'aria-valuenow': String(p.done) }, h('span', { style: { width: pct + '%' } })));
      }));
    }

    /** "העתקת תוכנית מגירסה אחרת": the copy joins the notebook's unsaved changes (no separate save). */
    async function copyFromVersion() {
      try {
        const r = await root.VT.ui.planCopyDialog.run({ ctx, session, cmpId, def });
        if (!r) return;
        o.onChange();
        root.VT.ui.toast.show('success', 'הועתקו ' + r.added + ' רשומות' + (r.hidden ? ', ' + r.hidden + ' קיימות הוסרו' : '') + '. השינוי יישמר עם "שמירה" במחברת.');
      } catch (e) {
        root.VT.ui.toast.reportError('העתקת תוכנית', e);
      }
    }

    function exportCsv() {
      root.VT.ui.download.downloadText(PL.csvFileName(def.name, o.versionName()), PL.csvText(session.working, cmpId, def, o.envs, textCtx));
    }

    /** Prints this plan alone: a print-only copy (one clean table per section, all visible records) is shown to the printer while the rest of the page is hidden. */
    function printPlan() {
      const doc = root.document;
      const out = h('div', { class: 'plan-print', dir: 'rtl' },
        h('h1', null, def.name), h('p', { class: 'plan-print-sub' }, o.versionName()),
        PL.printSections(session.working, cmpId, def, o.envs, textCtx).map((s) => h('section', { class: 'plan-print-section' }, h('h2', null, s.label),
          s.rows.length ? h('table', null, h('thead', null, h('tr', null, s.headers.map((x) => h('th', null, x)))), h('tbody', null, s.rows.map((r) => h('tr', null, r.map((x) => h('td', null, x || '')))))) : h('p', null, 'אין רשומות.'))));
      doc.body.appendChild(out);
      const html = doc.documentElement;
      html.className = (html.className ? html.className + ' ' : '') + PRINT_CLASS;
      try { root.print(); } finally {
        out.remove();
        html.className = String(html.className || '').split(' ').filter((c) => c && c !== PRINT_CLASS).join(' ');
      }
    }

    function update() {
      const full = o.fullScreen.get();
      root.VT.dom.mount(fullBtn, C.icon(full ? 'collapse' : 'expand'), full ? 'חזרה' : 'מסך מלא');
      fullBtn.setAttribute('aria-pressed', full ? 'true' : 'false');
      paintProgress();
      filters.paint();
      tables.forEach((t) => t.update());
      const bad = PL.skippedCount(session.working, cmpId);
      skipped.hidden = !bad;
      skipped.textContent = bad ? (bad === 1 ? 'רשומה אחת פגומה ולא מוצגת.' : bad + ' רשומות פגומות ולא מוצגות.') + ' הקובץ לא נדרס.' : '';
      showHiddenNote.hidden = !state.showHidden;
      if (copyHint) copyHint.hidden = PL.records(session.working, cmpId).length > 0;
    }

    update();
    return { el, update };
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.planPanel = { create, newState, PRINT_CLASS };
})(window);
