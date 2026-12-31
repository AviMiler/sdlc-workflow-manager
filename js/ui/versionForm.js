// View 'version' (SPEC 5.4-5.6, 5.9, 5.10): loads one version file, shows header, tabs (form / team / structure), the stage pipeline with ONE stage at a time (all stages stay in the DOM, the others hidden), the details drawer, the team notebook (its component tabs from the library, the side lists, the screens) and the floating save bar; saves, auto-refreshes, prints and exports CSV.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const S = root.VT.session;
  const E = root.VT.elements;
  const ST = root.VT.structure;
  const CSV = root.VT.csv;
  const SET = root.VT.settings;
  const VE = root.VT.versionEdit;
  const O = root.VT.ui.versionOptions;
  const toast = root.VT.ui.toast;
  const TEAM = root.VT.team;
  const P = root.VT.paths;
  const V = root.VT.versions;
  const TABS = ['form', 'team', 'structure'];
  const TAB_LABEL = { form: 'טופס', team: 'צוות', structure: 'מבנה' };

  /** What the auto-refresh tells the user when the file cannot be re-read (the user's unsaved edits are kept). */
  const READ_PROBLEM = {
    missing: 'הקובץ לא נמצא בעת הרענון האוטומטי (ייתכן שהועבר או נמחק). השינויים שלכם נשמרו כאן ולא נדרסו.',
    corrupt: 'הקובץ פגום ולא נקרא ברענון האוטומטי. השינויים שלכם נשמרו כאן ולא נדרסו.',
    newer: 'הקובץ נכתב בינתיים בגירסה חדשה יותר של הכלי ולא נקרא ברענון האוטומטי. השינויים שלכם נשמרו כאן.',
    unreadable: 'הקובץ לא ניתן לקריאה כרגע, הרענון האוטומטי דילג עליו. השינויים שלכם נשמרו כאן.',
    other: 'הרענון האוטומטי לא הצליח לקרוא את הקובץ. השינויים שלכם נשמרו כאן.'
  };

  /** @param {string} file bare file name in versions/ (dashboard, my tasks, versionNew) or a full path such as "archive/2026/x.json" (archive view, with archived:true) @returns {string} storage path */
  const pathFor = (file) => (String(file).indexOf('/') === -1 ? 'versions/' + file : file);

  /** True while the user is typing in a text-like control inside the view (a refresh would rebuild it and lose the cursor). */
  function isTyping(container) {
    const a = root.document.activeElement;
    if (!a || (typeof container.contains === 'function' && !container.contains(a))) return false;
    const tag = String(a.tagName || a.tag || '').toLowerCase();
    return tag === 'textarea' || (tag === 'input' && ['checkbox', 'radio', 'button'].indexOf(a.type) === -1);
  }

  /**
   * Replaces the container's content with `keepEl` (first) and `nodes`; when `keep` is true `keepEl` is already in the container and is NOT detached (an iframe inside it would reload).
   * @param {HTMLElement} container @param {HTMLElement} keepEl @param {boolean} keep @param {Array<Node|null>} nodes
   */
  function mountKeeping(container, keepEl, keep, nodes) {
    if (!keep || keepEl.parentNode !== container && keepEl.parent !== container) { root.VT.dom.mount(container, keepEl, nodes); return; }
    root.VT.dom.keepScroll(() => {
      Array.from(container.childNodes || container.children).forEach((c) => { if (c !== keepEl) container.removeChild(c); });
      nodes.forEach((n) => { if (n) container.appendChild(n); });
    });
  }

  /** @param {Object} node a node of the view @returns {Object[]} the node and its ancestors (innermost first) */
  function lineage(node) {
    const out = [];
    for (let x = node; x; x = x.parentNode || x.parent) out.push(x);
    return out;
  }
  const hasClass = (n, cls) => typeof n.className === 'string' && n.className.split(' ').indexOf(cls) !== -1;

  /** The version form for params.file. Returns a cleanup function (stops the auto-refresh and the unsaved-changes tracking). */
  async function render(container, ctx, params) {
    const routeParams = params || {};
    const path = pathFor(routeParams.file);
    const RR = root.VT.ui.templateRiskRules;
    const CLU = root.VT.ui.componentLibrary;
    const [r] = await Promise.all([ctx.store.readJson(path), RR.load(ctx), CLU.load(ctx)]); // the header's health uses the rule of the version's template; the notebook's component tabs use the library (both read live, never failing the page)
    const archived = !!routeParams.archived;
    if (r.state !== 'ok' && r.state !== 'newer') {
      const why = r.state === 'missing' ? 'הגירסה לא נמצאה (ייתכן שהועברה לארכיון או נמחקה)' : 'הקובץ פגום או לא קריא ולא נדרס';
      root.VT.dom.mount(container, h('div', { class: 'view-header' }, root.VT.ui.controls.crumb([{ label: archived ? 'ארכיון' : 'שחרורים', onClick: () => ctx.nav(archived ? 'archive' : 'dashboard') }], 'גירסה')),
        h('div', { class: 'banner banner-error', role: 'alert' }, why + ': ' + path + (r.error ? ' - ' + root.VT.format.fileError(r.error) : '')));
      return undefined;
    }
    const readOnly = r.state === 'newer' || !!ctx.readOnly || archived;
    const session = S.createSession(r.doc, { actor: ctx.user, now: ctx.now });
    ctx.trackSession(session, () => save());
    /** What the signed-in user may do in this version right now (membership can change when the file is refreshed). */
    const perm = () => {
      const scope = root.VT.ui.access.versionScope(session.working);
      const can = (object) => root.VT.ui.access.can(ctx, object, scope);
      return {
        meta: can('version.meta.edit'), status: can('version.status.set'), release: can('version.release'), gateOverride: can('version.gate.override'),
        screens: can('version.screens.edit'), structure: can('version.structure.edit'), rules: can('version.rules.edit'), exportV: true, // viewing and exporting are open to everyone
        // pulling from the template needs no object from a manager of the version or an owner of its system (judged on the SAVED managers, as the server does)
        pull: can('version.structure.edit') || !ctx.access || ctx.access.isManager(session.base)
      };
    };
    const first = perm();
    // stageId = the stage shown; routeStage = the one written to the hash (only a stage the user picked, or one the link named: the hash of an untouched page stays as it was)
    const requestedStage = typeof routeParams.stage === 'string' ? routeParams.stage : null;
    const view = { tab: 'form', busy: false, closed: false, timer: null, stale: [], formArea: null, header: null, stepper: null, panels: [], saveBar: null, stageId: requestedStage, routeStage: null, teamBadge: null, teamBtn: null,
      screens: { selectedId: null, showHidden: false }, screensPanel: null, sideLists: { showHidden: false, scope: 'all' }, sideListsPanel: null, drawerState: { open: false }, drawer: null, drawerKey: null, drawerFooter: null, details: null, readProblem: null, components: root.VT.ui.notebookComponents.newState(),
      problemBanner: h('div', { class: 'banner banner-warn version-read-problem no-print', role: 'status', hidden: true }), teamTab: null, detailsProblems: null };
    if (TABS.indexOf(routeParams.tab) !== -1) view.tab = routeParams.tab;
    const editor = root.VT.ui.StructureEditor.create({
      session, kind: 'version', ctx, readOnly: readOnly || !first.structure, rulesReadOnly: readOnly || !first.rules, onChange: () => updateAll(), onSave: () => save(), onDiscard: () => { session.accept(session.base); draw(); }
    });

    const pullIndicator = root.VT.ui.pullIndicator.create({ session, ctx, canPull: () => !readOnly && perm().pull, onPull: () => guard('משיכת שדות', pull)() });

    const metaValue = (k) => (session.working.meta && session.working.meta[k] && session.working.meta[k].value) || '';

    /** The hash of this page: the tab (the form is the default) and the stage the user picked. */
    function syncRoute() {
      if (ctx.setRouteParams) ctx.setRouteParams({ file: routeParams.file, archived: archived || undefined, tab: view.tab === 'form' ? undefined : view.tab, stage: view.routeStage || undefined });
    }

    /** The shown stages and fields, as the form is built from them. */
    const formShape = () => JSON.stringify(ST.stagesOf(session.working).filter((s) => !s.def.hidden).map((s) => [s.id, ST.itemsOf(s).filter((i) => !i.def.hidden).map((i) => i.id)]));
    const createStepper = () => root.VT.ui.stageStepper.create({ session, currentId: view.stageId, marks: {}, onPick: (id) => showStage(id, { user: true, scroll: true }) });

    /** A stage or field added, deleted, hidden or moved in the "מבנה" tab: the panels and the pipeline hold the old ones, so they are built again. */
    function syncShape() {
      if (view.shape === formShape()) return;
      view.stageId = VE.resolveStage(session.working, view.stageId);
      if (view.routeStage && view.routeStage !== view.stageId) { view.routeStage = null; syncRoute(); }
      buildForm();
      const stepper = createStepper();
      view.stepper.el.replaceWith(stepper.el);
      view.stepper = stepper;
    }

    function updateAll() {
      syncShape();
      view.stale = VE.staleDirtyPaths(session);
      const marks = VE.stageMarks(session, view.stale);
      view.header.update();
      view.header.setDirty(marks.meta ? marks.meta.dirty : 0);
      view.drawer.update();
      if (view.drawerFooter) view.drawerFooter.update(!readOnly); // the notebook's own save footer: same pending count, shown on every tab of the page
      view.details.update();
      if (view.detailsProblems && !detailsPending()) { view.detailsProblems = null; view.details.showProblems(null); }
      if (view.teamTab) view.teamTab.update();
      view.stepper.update(view.stageId, marks);
      view.panels.forEach((s) => s.update());
      const staffing = TEAM.activeIndex(TEAM.teamIndex(session.working), root.VT.users.activeCheck(ctx.usersDoc));
      const unstaffed = TEAM.unstaffedPositions(session.working, staffing).length; // the header says it in words (versionHeader)
      // the number is drawn by css (data-count), so the tab's text stays "צוות"; its accessible name carries the count
      view.teamBadge.setAttribute('data-count', String(unstaffed));
      view.teamBadge.hidden = !unstaffed;
      if (unstaffed) view.teamBtn.setAttribute('aria-label', TAB_LABEL.team + ', ' + root.VT.ui.versionHeader.unstaffedText(unstaffed));
      else view.teamBtn.removeAttribute('aria-label');
      pullIndicator.update();
      // the structure tab has its own save bar only when its editor is editable: a pull made there by a manager without it is saved from the page's bar
      if (view.saveBar) view.saveBar.update(!readOnly && (view.tab !== 'structure' || !first.structure));
    }

    const rowOptions = { session, ctx, readOnly, onChange: () => updateAll(), isStale: (id) => view.stale.some((p) => p.indexOf('item:' + id) === 0) };

    /** Every shown (not hidden) stage is built and numbered; only the current one is visible. */
    function buildForm() {
      view.shape = formShape();
      const shown = ST.stagesOf(session.working).filter((s) => !s.def.hidden);
      const total = shown.length;
      const brief = (s) => (s ? { id: s.id, title: s.def.title } : null);
      let n = 0;
      view.panels = shown.map((s, i) => root.VT.ui.stagePanel.create({
        stage: s, n: ++n, total, session, rowOptions, hidden: s.id !== view.stageId, prev: brief(shown[i - 1]), next: brief(shown[i + 1]), onGo: (id) => showStage(id, { user: true, scroll: true })
      }));
      root.VT.dom.mount(view.formArea, view.panels.length ? view.panels.map((s) => s.el) : h('p', { class: 'muted' }, 'אין שלבים בטופס. אפשר להוסיף בלשונית "מבנה".'), view.sideListsPanel.printSection(), view.screensPanel.printSection());
    }

    /**
     * Shows one stage: toggles `hidden` on the panels (no redraw, so drafts, focus and open list editors stay), repaints the pipeline, and (for a user pick) writes `stage` to the hash.
     * @param {string} id stage id @param {{user?:boolean, scroll?:boolean}} [opt] user = the user chose it (write the hash)
     * @returns {boolean} false when the stage is not shown in this form
     */
    function showStage(id, opt) {
      const panel = view.panels.find((p) => p.id === id);
      if (!panel) return false;
      view.stageId = id;
      view.panels.forEach((p) => p.setHidden(p.id !== id));
      view.stepper.update(id, VE.stageMarks(session, view.stale));
      if (opt && opt.user) { view.routeStage = id; syncRoute(); view.stageDone = null; if (view.stageDoneEl) view.stageDoneEl.hidden = true; } // picking a stage ends the QA-46 message
      if (opt && opt.scroll && typeof panel.el.scrollIntoView === 'function') panel.el.scrollIntoView({ block: 'nearest' });
      return true;
    }

    /** A link to one field (My Tasks, the `field` route param): shows its stage and opens, highlights and scrolls to it; an unknown or hidden field is ignored. */
    function revealField(id) {
      if (!id || view.tab !== 'form') return;
      const panel = view.panels.find((p) => p.rows.some((x) => x.id === id));
      if (!panel) return;
      showStage(panel.id);
      panel.rows.find((x) => x.id === id).reveal();
    }

    const guard = (label, fn) => () => { Promise.resolve().then(fn).catch((e) => toast.reportError(label, e)); };

    /** A "⋯" lifecycle action (release through the gate, hold / resume / cancel): an edit of meta.status in the session, saved with the save bar like any other edit. */
    async function changeLifecycle(to) {
      if (to === 'cancelled' && !(await root.VT.ui.modal.confirm('ביטול גירסה', 'לבטל את הגירסה? אפשר להחזיר אותה לפעילות מתפריט הפעולות.', { okLabel: 'ביטול גירסה', cancelLabel: 'חזרה', danger: true }))) return;
      if (await root.VT.ui.versionDetailsDrawer.requestStatus(session, to, perm())) updateAll();
    }

    const detailsPending = () => V.CHECKED_DETAILS.some((k) => !!session.dirty['meta.' + k]);

    /** The name, number and system are held to the rules of creating a version (both trimmed, not blank, the number free in the system): otherwise the details drawer says why. @returns {Promise<boolean>} true when the save may go on */
    async function detailsAllowSave() {
      view.detailsProblems = null;
      view.details.showProblems(null);
      if (!detailsPending()) return true;
      view.busy = true;
      let entries;
      try { entries = (await ctx.store.loadVersions()).entries; } finally { view.busy = false; }
      ['name', 'versionNumber'].forEach((k) => {
        const v = session.dirty['meta.' + k] ? session.working.meta[k].value : '';
        if (v !== v.trim()) session.set('meta.' + k, { value: v.trim() });
      });
      if (!session.isDirty()) { draw(); return false; } // trimming took the only change back: nothing to write
      const problems = V.detailsProblems(session, entries, String(path).replace(/^versions\//, ''));
      if (!problems.blank.length && !problems.duplicate) return true;
      view.detailsProblems = problems;
      view.details.open();
      view.details.showProblems(problems);
      updateAll();
      return false;
    }

    async function save() {
      if (!(await detailsAllowSave())) return;
      view.busy = true;
      let out = null;
      const before = JSON.parse(JSON.stringify(session.base));
      const releasing = !!session.dirty['meta.status'] && session.working.meta.status.value === 'released';
      try { out = await ctx.save(path, session); } finally { view.busy = false; }
      if (out && out.status === 'saved') view.stageDone = VE.completedStage(before, out.doc, view.stageId); // QA 46: a save that completes a stage says so (no automatic move); any other save clears the old message
      if (out && out.status === 'saved') { try { root.VT.ui.dashboard.noteSaved(ctx, String(path).replace(/^versions\//, ''), out.doc); } catch (e) { /* the rail numbers are a convenience */ } }
      editor.refresh();
      draw();
      if (releasing && out && out.status === 'saved' && out.doc.meta.status.value === 'released') root.VT.ui.completionExport.run(ctx, path, { doc: out.doc, released: true }); // not awaited: the page stays usable, the result comes as a toast
    }

    /** "מחיקת גירסה": for good, as it is on screen; unsaved edits go with it. */
    async function deleteVersion() {
      const name = metaValue('name') + ' ' + metaValue('versionNumber');
      const gone = await root.VT.ui.permanentDelete.file(ctx, path, session.base, { title: 'מחיקת גירסה', what: 'את הגירסה "' + name.trim() + '" עם כל מה שמולא בה', note: session.isDirty() ? 'גם השינויים שלא נשמרו יאבדו.' : '' });
      if (!gone) return;
      ctx.untrackSession(session);
      ctx.nav(archived ? 'archive' : 'dashboard');
    }

    async function pull() {
      if (await root.VT.ui.pullDialog.open(session, ctx)) { editor.refresh(); draw(); }
      await pullIndicator.load(); // the dialog read the template as it is now
    }

    function exportCsv() {
      const doc = session.working;
      const csv = CSV.versionCsv(doc, { userName: (id) => O.userName(ctx, id), roleName: (id) => SET.roleName(ctx.settings, id) });
      const product = SET.productName(ctx.settings, doc.meta.productId.value);
      root.VT.ui.download.downloadText(VE.csvFileName(product, doc.meta.versionNumber.value), csv);
    }

    /** QA 46: the message after a save that completed a stage: "השלב X הושלם ✓" with a "המשך ל-Y" button (no automatic move); after the last stage "כל השלבים הושלמו". */
    function stageDoneBanner() {
      const d = view.stageDone;
      if (!d) return null;
      const text = d.allDone ? 'כל השלבים הושלמו ✓' : 'השלב "' + d.title + '" הושלם ✓';
      const go = d.next && !d.allDone ? h('button', { type: 'button', class: 'btn btn-primary stage-done-next', onClick: () => showStage(d.next.id, { user: true, scroll: true }) }, 'המשך ל-' + d.next.title) : null;
      view.stageDoneEl = h('div', { class: 'banner banner-success stage-done no-print', role: 'status' }, h('span', { class: 'stage-done-text' }, text), go,
        h('button', { type: 'button', class: 'btn btn-ghost stage-done-close', 'aria-label': 'סגירה', onClick: () => { view.stageDone = null; view.stageDoneEl.hidden = true; } }, 'סגירה'));
      return view.stageDoneEl;
    }

    const setTab = (tab) => () => { view.stageDone = null; view.tab = tab; if (tab === 'structure') editor.refresh(); syncRoute(); draw(); };
    /** Everyone sees the team tab; only a manager of this version (incl. a system owner, or scope.all) edits it. */
    const canManage = () => !ctx.access || ctx.access.canManageTeam(session.working);
    /** Enforced, and the user is neither on the version team nor one of its managers (nor may manage its team): a read-only line says so instead of a join request (design 3.2, criterion 17). */
    const notOnTeam = () => !archived && !!ctx.access && ctx.access.enforcement === 'on' && !ctx.access.isMember(session.working) && !ctx.access.canManageTeam(session.working);
    const managersLine = () => {
      const ids = root.VT.versionAccess.ownersOf(ctx.settings, session.working.meta.productId.value).concat(root.VT.versionAccess.managersOf(session.working)).filter((id, i, all) => all.indexOf(id) === i);
      return ids.map((id) => O.userName(ctx, id)).join(', ') || '—';
    };
    /** Row options: who may perform judged on the SAVED data (session.base): a team change made in this session unlocks nothing until it is saved (the store judges the same). */
    const baseItem = (item) => { const f = P.findItem(session.base, item.id); return f ? f.item : null; };
    const enforced = () => !!ctx.access && ctx.access.enforcement !== 'off';

    /** Rebuilds the whole view from session.working (after save, pull, refresh, tab switch); the stage shown, the scroll position, the side drawer and the open details drawer are kept. */
    function draw() {
      root.VT.ui.embedFrame.closeAll();
      const p = perm();
      view.stageId = VE.resolveStage(session.working, view.stageId);
      if (view.routeStage && view.routeStage !== view.stageId) view.routeStage = null;
      Object.assign(rowOptions, {
        lockDecisions: enforced(),
        canPerform: (item) => !enforced() || (!!baseItem(item) && ctx.access.canPerform(session.base, baseItem(item))),
        canActForSlot: (item, key) => !enforced() || (!!baseItem(item) && ctx.access.canActForSlot(session.base, baseItem(item), key)),
        waiting: (item) => (enforced() && baseItem(item) ? TEAM.waitingFor(baseItem(item), TEAM.activeIndex(TEAM.teamIndex(session.base), root.VT.users.activeCheck(ctx.usersDoc))) : []),
        openTeam: canManage() && !readOnly ? setTab('team') : null
      });
      // side lists: judged on the SAVED team (session.base), like the performers of a field: a team change made in this session grants nothing until it is saved (the store judges the same)
      const sideListsEditable = !archived && (!ctx.access || ctx.access.canUseSideLists(session.base));
      const notice = notOnTeam() ? 'אינך משובץ בגירסה זו. המנהלים: ' + managersLine() : null;
      // the drawer (with its linked-screen iframes) is kept across redraws while what its panels were built with is unchanged: moving or re-creating an iframe reloads it and loses where the user navigated
      // the component tabs (SPEC 5.13): an archived version shows the library as it was archived (its snapshot), anything else the live library
      const lib = archived ? root.VT.componentLibrary.withSnapshot(session.working.componentSnapshot, CLU.get(ctx)) : CLU.get(ctx);
      const nb = root.VT.ui.notebookComponents.build({
        session, ctx, lib, templateIds: CLU.templateIds(ctx, session.working.origin ? session.working.origin.templateId : ''), readOnly, archived,
        memberOk: !ctx.access || ctx.access.canUseSideLists(session.base), state: view.components, drawerState: view.drawerState, drawer: () => view.drawer,
        onChange: () => updateAll(), redraw: () => draw(), isStale: (path) => view.stale.indexOf(path) !== -1
      });
      const drawerKey = JSON.stringify([readOnly, !!sideListsEditable, notice, readOnly || !p.screens, ctx.user ? ctx.user.id : null, nb.key]); // the user: personal side lists are shown per viewer
      const keepDrawer = !!view.drawer && view.drawerKey === drawerKey;
      if (!keepDrawer) {
        view.drawerKey = drawerKey;
        view.sideListsPanel = root.VT.ui.sideListsPanel.create({
          session, ctx, readOnly, editable: sideListsEditable, notice, state: view.sideLists, onChange: () => updateAll(),
          isStale: (id) => view.stale.some((p) => p === 'sidelist:' + id || p.indexOf('sidelist:' + id + '.') === 0)
        });
        view.screensPanel = root.VT.ui.screensPanel.create({ session, readOnly: readOnly || !p.screens, state: view.screens, onChange: () => updateAll(), isStale: (id) => view.stale.indexOf('screen:' + id) !== -1 });
      }
      // one pane per version, the team notebook (the fixed handle on the screen edge opens it, docked beside the page): tab 1 the side lists, tab 2 the linked screens; its footer is a second save bar over the same session
      if (!keepDrawer) {
        if (view.drawer) view.drawer.destroy();
        // the footer shows only while the notebook's OWN items (side lists, rows, linked screens) are pending and counts only those; the page keeps one primary save, the floating bar.
        // Its "שמור" is the same session save (the whole pending set is written, like the floating bar); its "ביטול" drops only the notebook's pending items, never the form's.
        view.drawerFooter = readOnly ? null : root.VT.ui.versionSaveBar.create({
          session, inline: true, countOf: VE.notebookDirtyCount, discardText: 'לבטל את השינויים שלא נשמרו במחברת (רכיבים, רשימות ומסכים)? שינויים אחרים בטופס יישארו. הפעולה אינה הפיכה.',
          onSave: guard('שמירה', save), onDiscard: () => { VE.notebookDirtyPaths(session).forEach((p) => { if (session.dirty[p]) session.discard(p); }); draw(); }
        });
        const built = nb.make();
        view.drawer = root.VT.ui.sideDrawer.create({
          state: view.drawerState,
          title: () => [metaValue('name'), metaValue('versionNumber')].filter(Boolean).join(' '),
          footer: view.drawerFooter,
          tabsEnd: built.tabsEnd,
          top: built.top,
          tabs: built.tabs.concat([ // a tab per component of the version first (the first one opens by default), then the side lists and the screens
            { id: 'sidelists', label: 'רשימות', panel: view.sideListsPanel },
            { id: 'screens', label: 'מסכים', panel: view.screensPanel }
          ])
        });
      }
      // the "עריכת פרטים" drawer is rebuilt with the view (its inputs follow session.working) and stays open if it was
      const detailsWasOpen = !!view.details && view.details.isOpen();
      const datesWereOpen = !!view.details && view.details.datesOpen();
      if (view.details) view.details.destroy();
      view.details = root.VT.ui.versionDetailsDrawer.create({ session, ctx, readOnly, perm: p, open: detailsWasOpen, datesOpen: datesWereOpen, onChange: () => updateAll(), onSave: guard('שמירה', save), onClose: () => view.header.detailsBtn.focus() });
      view.details.showProblems(view.detailsProblems);
      if (view.header) view.header.destroy();
      view.header = root.VT.ui.versionHeader.create({
        session, ctx, readOnly, archived, perm: p, tabs: TABS.map((id) => ({ id, label: TAB_LABEL[id] })), activeTab: view.tab, onTab: (id) => setTab(id)(), onOpenDetails: () => view.details.open(), pullChips: pullIndicator, onOpenNotebook: () => view.drawer.setOpen(!view.drawerState.open), onStatus: changeLifecycle, onPull: guard('משיכת שדות', pull), onPrint: () => root.print(), onExport: guard('ייצוא CSV', exportCsv),
        onExportFolder: guard('ייצוא לתיקייה', () => root.VT.ui.completionExport.run(ctx, path, { archived, unsaved: session.isDirty() })),
        onDelete: !ctx.readOnly && r.state === 'ok' && canManage() ? guard('מחיקת גירסה', deleteVersion) : null
      });
      view.formArea = h('div', { class: 'stage-list' });
      view.teamTab = root.VT.ui.versionTeamTab.create({ session, ctx, readOnly, canManage: canManage(), onChange: () => updateAll() });
      buildForm();
      view.stepper = createStepper();
      view.saveBar = readOnly ? null : root.VT.ui.versionSaveBar.create({ session, onSave: guard('שמירה', save), onDiscard: () => { session.accept(session.base); editor.refresh(); draw(); } });
      view.teamBadge = h('span', { class: 'tab-badge', hidden: true, 'aria-hidden': 'true' });
      const tabBtn = (id) => { const b = h('button', { type: 'button', role: 'tab', 'aria-selected': view.tab === id ? 'true' : 'false', class: 'tab-btn' + (view.tab === id ? ' is-active' : ''), onClick: setTab(id) },
        TAB_LABEL[id], id === 'team' ? view.teamBadge : null); if (id === 'team') view.teamBtn = b; return b; };
      let scrollArea = null;
      const nodes = [
        r.state === 'newer' ? h('div', { class: 'banner banner-readonly' }, 'הגירסה נכתבה בגירסה חדשה יותר של הכלי ונפתחה לקריאה בלבד.') : null,
        archived ? h('div', { class: 'banner banner-readonly' }, 'גירסה בארכיון, לקריאה בלבד. לשחזור לפעילות השתמשו במסך הארכיון.') : null,
        notOnTeam() ? h('div', { class: 'banner banner-readonly team-not-member', role: 'status' }, 'אינך משובץ בגירסה זו. המנהלים: ' + managersLine()) : null,
        view.problemBanner,
        stageDoneBanner(),
        view.header.sticky,
        view.header.el,
        h('div', { class: 'vtabs no-print', role: 'tablist' }, TABS.map(tabBtn)),
        scrollArea = h('div', { class: 'vscroll', onScroll: () => view.header.onScroll() }, // everything below the tabs: the only part of the page that scrolls (css/version.css), so the header above never does
          h('div', { class: 'vbody', hidden: view.tab !== 'form' }, view.stepper.el, view.formArea),
          h('div', { class: 'structure-host', hidden: view.tab !== 'structure' }, editor.el),
          h('div', { class: 'team-host', hidden: view.tab !== 'team' }, view.teamTab.el)),
        view.details.el,
        view.saveBar ? view.saveBar.el : null];
      view.header.watch(scrollArea);
      mountKeeping(container, view.drawer.el, keepDrawer, nodes);
      updateAll();
      if (detailsWasOpen) view.details.focusFirst();
    }

    /**
     * @param {Object[]} line the target's lineage (innermost first)
     * @returns {{title:string,text:string}|null} why the stage or field holding a hidden tour target is locked (so it cannot be shown), null when neither is locked
     */
    function lockedReason(line) {
      const find = (n, pred) => { for (const c of Array.from(n.children || [])) { if (pred(c)) return c; const d = find(c, pred); if (d) return d; } return null; };
      const noteText = (n, cls) => { const x = find(n, (c) => hasClass(c, cls) && !c.hidden && String(c.textContent || '').indexOf('נעול') === 0); return x ? String(x.textContent).trim() : ''; };
      const rowEl = line.find((n) => hasClass(n, 'field-row') && hasClass(n, 'is-locked'));
      if (rowEl) {
        const why = find(rowEl, (c) => hasClass(c, 'field-waiting') && !c.hidden) ? 'השדה ממתין לשיבוץ מבצע, וייפתח כשמישהו ישובץ בלשונית "צוות".' : noteText(rowEl, 'field-note') || 'השדה סגור לעריכה כרגע.';
        return { title: 'השדה נעול', text: 'אי אפשר להראות את הצעד הזה כי השדה נעול. ' + why + ' אפשר לדלג לצעד הבא.' };
      }
      const stageEl = line.find((n) => hasClass(n, 'stage') && hasClass(n, 'is-locked') && String(n.tagName || n.tag).toLowerCase() === 'section');
      if (!stageEl) return null;
      return { title: 'השלב נעול', text: 'אי אפשר להראות את הצעד הזה כי השלב נעול. ' + (noteText(stageEl, 'stage-note') || 'הוא ייפתח אחרי שיושלם שלב קודם.') + ' אפשר לדלג לצעד הבא.' };
    }

    /**
     * Tour hook (tour.js setRevealer): makes a control that is hidden by this view's own layout visible: switches to its tab, shows its stage, or opens the details drawer.
     * @param {Object} node the hidden target found under #view @returns {boolean|{locked:{title:string,text:string}}} true when something was changed (the tour looks again); `{locked}` when the target sits in a locked stage or field (nothing is shown, the tour explains it)
     */
    function reveal(node) {
      const line = lineage(node);
      const lock = lockedReason(line);
      if (lock) return { locked: lock };
      const stagePanelEl = line.find((n) => hasClass(n, 'stage') && String(n.tagName || n.tag).toLowerCase() === 'section');
      if (line.some((n) => hasClass(n, 'vh') || hasClass(n, 'vtabs')) && view.header.expand()) return true; // the header is collapsed to the compact bar
      if (line.some((n) => hasClass(n, 'vh-drawer-wrap'))) { if (view.details.isOpen()) return false; view.details.open(); return true; }
      const tab = line.some((n) => hasClass(n, 'structure-host')) ? 'structure' : line.some((n) => hasClass(n, 'team-host')) ? 'team' : (stagePanelEl || line.some((n) => hasClass(n, 'vbody'))) ? 'form' : null;
      let changed = false;
      if (tab && view.tab !== tab) { setTab(tab)(); changed = true; }
      if (stagePanelEl) {
        const id = stagePanelEl.getAttribute('data-stage-id') || (stagePanelEl.dataset && stagePanelEl.dataset.stageId);
        const panel = view.panels.find((x) => x.id === id);
        if (panel && panel.el.hidden) changed = showStage(id, { scroll: true }) || changed;
      }
      return changed;
    }
    const unregisterReveal = root.VT.ui.tour && root.VT.ui.tour.setRevealer ? root.VT.ui.tour.setRevealer(reveal) : null;

    /**
     * Shows (once per change of state, not every interval) a non-blocking line when the auto-refresh could not read the file; the user's edits stay untouched. An ok read clears it.
     * @param {string} state result state of the re-read ('ok' | 'missing' | 'corrupt' | 'newer' | 'unreadable' ...)
     */
    function reportReadState(state) {
      const next = state === 'ok' || (state === 'newer' && r.state === 'newer') ? null : state; // a file opened as newer already shows its own banner
      if (next === view.readProblem) return;
      view.readProblem = next;
      view.problemBanner.textContent = next ? READ_PROBLEM[next] || READ_PROBLEM.other : '';
      view.problemBanner.hidden = !next;
    }

    /** Auto-refresh (SPEC 5.6): adopt the file if someone else changed it; untouched fields update, edited ones are marked "changed in the background". */
    async function refreshOnce() {
      if (view.busy || view.closed || root.VT.ui.embedFrame.isActive()) return;
      const ruleBefore = JSON.stringify(RR.ruleOfDoc(ctx, session.working));
      const [fresh] = await Promise.all([ctx.store.readJson(path), RR.load(ctx), pullIndicator.load()]);
      if (view.closed) return;
      reportReadState(fresh.state);
      if (fresh.state !== 'ok' || view.busy || E.contentEquals(fresh.doc, session.base) || isTyping(container)) {
        if (JSON.stringify(RR.ruleOfDoc(ctx, session.working)) !== ruleBefore) view.header.update(); // the template's risk rule changed: only the health pill moves
        return;
      }
      session.rebase(fresh.doc);
      editor.refresh();
      draw();
    }

    function schedule() {
      const seconds = SET.getRefreshSeconds(ctx.settings);
      view.timer = root.setTimeout(() => {
        refreshOnce().catch((e) => toast.reportError('רענון אוטומטי', e)).then(() => { if (!view.closed) schedule(); });
      }, seconds * 1000);
    }

    draw();
    pullIndicator.load().catch((e) => toast.reportError('בדיקת שינויים בתבנית', e));
    if (requestedStage && view.stageId === requestedStage) view.routeStage = requestedStage; // a link to a stage keeps it in the hash
    revealField(routeParams.field);
    if (!archived) schedule();
    return () => {
      view.closed = true;
      if (unregisterReveal) unregisterReveal();
      if (view.details) view.details.destroy();
      if (view.header) view.header.destroy();
      if (view.drawer) view.drawer.destroy();
      root.VT.ui.embedFrame.closeAll();
      if (root.clearTimeout && view.timer) root.clearTimeout(view.timer);
      ctx.untrackSession(session);
    };
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.versionForm = { render, pathFor };
  VT.ui.registerView('version', render);
})(window);
