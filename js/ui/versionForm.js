// View 'version' (SPEC 5.4-5.6, 5.9, 5.10): loads one version file, shows header + stage stepper + the details group and stages/fields + structure tab, saves, auto-refreshes, prints and exports CSV.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const S = root.VT.session;
  const E = root.VT.elements;
  const ST = root.VT.structure;
  const CMP = root.VT.compute;
  const R = root.VT.rules;
  const CSV = root.VT.csv;
  const SET = root.VT.settings;
  const VE = root.VT.versionEdit;
  const O = root.VT.ui.versionOptions;
  const toast = root.VT.ui.toast;
  const IDS = root.VT.ids;
  const TEAM = root.VT.team;
  const P = root.VT.paths;
  const TABS = ['form', 'structure', 'team'];

  /** What the auto-refresh tells the user when the file cannot be re-read (the user's unsaved edits are kept). */
  const READ_PROBLEM = {
    missing: 'הקובץ לא נמצא בעת הרענון האוטומטי (ייתכן שהועבר או נמחק). השינויים שלכם נשמרו כאן ולא נדרסו.',
    corrupt: 'הקובץ פגום ולא נקרא ברענון האוטומטי. השינויים שלכם נשמרו כאן ולא נדרסו.',
    newer: 'הקובץ נכתב בינתיים בגירסה חדשה יותר של הכלי ולא נקרא ברענון האוטומטי. השינויים שלכם נשמרו כאן.',
    unreadable: 'הקובץ לא ניתן לקריאה כרגע, הרענון האוטומטי דילג עליו. השינויים שלכם נשמרו כאן.',
    other: 'הרענון האוטומטי לא הצליח לקרוא את הקובץ. השינויים שלכם נשמרו כאן.'
  };

  const STATE_TEXT = { not_started: 'לא התחיל', in_progress: 'בתהליך', blocked: 'חסום', done: 'הושלם' };

  /** @param {string} file bare file name in versions/ (dashboard, my tasks, versionNew) or a full path such as "archive/2026/x.json" (archive view, with archived:true) @returns {string} storage path */
  const pathFor = (file) => (String(file).indexOf('/') === -1 ? 'versions/' + file : file);

  /** @param {string} cls icon modifier (css/shell.css) @returns {HTMLElement} decorative 16px line icon */
  const icon = (cls) => h('span', { class: 'icon icon-' + cls, 'aria-hidden': 'true' });

  /**
   * Collapsible stage card (number, toggle, title, state pill, completed/required count, dependency note) around its field rows; update() recomputes state and lock text,
   * reveal() expands the card and scrolls it into view (stage stepper). The details group ("פרטי גירסה") is the same card without number, state pill, responsible chips and dependencies (only its count).
   * @param {Object} stage @param {number} n 1-based position among the ordinary visible stages (ignored for the details group) @param {Object} session @param {Object} rowOptions
   * @param {Object<string,boolean>} collapsed stage id -> collapsed, kept by the view across redraws
   * @returns {{id:string, el:HTMLElement, update:()=>void, reveal:()=>void}}
   */
  function stageCard(stage, n, session, rowOptions, collapsed) {
    const details = IDS.isDetailsStage(stage);
    const rows = ST.itemsOf(stage).filter((i) => !i.def.hidden).map((i) => root.VT.ui.fieldRow.create(Object.assign({ itemId: i.id }, rowOptions)));
    const pill = h('span', { class: 'state-pill' });
    const count = h('span', { class: 'stage-count' });
    const note = h('div', { class: 'field-note stage-note' });
    let locked = false;
    const cls = 'stage' + (details ? ' stage-details' : '');
    const toggle = h('button', { type: 'button', class: 'stage-toggle', 'aria-label': 'הצגה או הסתרה של ' + (details ? 'הקבוצה' : 'השלב') + ' "' + stage.def.title + '"' }, icon('chevron'));
    const el = h('section', { class: cls },
      h('div', { class: 'stage-header' }, toggle, details ? null : h('span', { class: 'stage-num', 'aria-hidden': 'true' }, String(n)), h('h3', null, stage.def.title),
        details ? null : h('span', { class: 'chip-group stage-positions' }, TEAM.stagePositions(stage).map((p) => root.VT.ui.controls.chip(SET.roleName(rowOptions.ctx.settings, p), 'info'))), details ? null : pill, h('span', { class: 'topbar-spacer' }), count), note,
      h('div', { class: 'stage-body' }, rows.length ? rows.map((r) => r.el) : h('p', { class: 'muted' }, 'אין שדות בשלב')));
    const setClass = () => {
      el.className = cls + (locked ? ' is-locked' : '') + (collapsed[stage.id] ? ' is-collapsed' : '');
      toggle.setAttribute('aria-expanded', collapsed[stage.id] ? 'false' : 'true');
    };
    toggle.addEventListener('click', () => { collapsed[stage.id] = !collapsed[stage.id]; setClass(); });
    function update() {
      const cur = session.working.stages.find((s) => s.id === stage.id);
      const progress = CMP.stageProgress(cur);
      count.textContent = progress.total ? progress.done + '/' + progress.total + ' הושלמו' : '';
      if (!details) {
        const state = CMP.stageState(cur);
        const deps = R.stageDependencies(session.working, stage.id);
        root.VT.dom.mount(pill, h('span', { class: 'stage-cell ' + state, 'aria-hidden': 'true' }), STATE_TEXT[state] || '');
        pill.className = 'state-pill state-' + state;
        const lines = deps.blocks.map((d) => 'נעול עד להשלמת השלב "' + d.title + '"').concat(deps.warnings.map((d) => 'אזהרה: השלב "' + d.title + '" טרם הושלם'));
        note.textContent = lines.join(' · ');
        note.hidden = lines.length === 0;
        locked = deps.locked;
      } else note.hidden = true;
      setClass();
      rows.forEach((r) => r.update());
    }
    function reveal() {
      collapsed[stage.id] = false;
      setClass();
      if (typeof el.scrollIntoView === 'function') el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    return { id: stage.id, el, update, reveal };
  }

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
    const win = typeof root.scrollTo === 'function' ? root : null;
    const at = win ? { x: root.scrollX, y: root.scrollY } : null;
    Array.from(container.childNodes || container.children).forEach((c) => { if (c !== keepEl) container.removeChild(c); });
    nodes.forEach((n) => { if (n) container.appendChild(n); });
    if (at && (root.scrollX !== at.x || root.scrollY !== at.y)) root.scrollTo(at.x, at.y);
  }

  /** The version form for params.file. Returns a cleanup function (stops the auto-refresh and the unsaved-changes tracking). */
  async function render(container, ctx, params) {
    const path = pathFor(params && params.file);
    const r = await ctx.store.readJson(path);
    const back = h('button', { type: 'button', class: 'btn btn-command', onClick: () => ctx.nav(params && params.archived ? 'archive' : 'dashboard') }, icon('back'), params && params.archived ? 'לארכיון' : 'לדשבורד');
    if (r.state !== 'ok' && r.state !== 'newer') {
      const why = r.state === 'missing' ? 'הגירסה לא נמצאה (ייתכן שהועברה לארכיון או נמחקה)' : 'הקובץ פגום או לא קריא ולא נדרס';
      root.VT.dom.mount(container, h('div', { class: 'view-header' }, back), h('div', { class: 'banner banner-error', role: 'alert' }, why + ': ' + path + (r.error ? ' - ' + r.error : '')));
      return undefined;
    }
    const archived = !!(params && params.archived);
    const readOnly = r.state === 'newer' || !!ctx.readOnly || archived;
    const session = S.createSession(r.doc, { actor: ctx.user, now: ctx.now });
    ctx.trackSession(session);
    /** What the signed-in user may do in this version right now (membership can change when the file is refreshed). */
    const perm = () => {
      const scope = root.VT.ui.access.versionScope(session.working);
      const can = (object) => root.VT.ui.access.can(ctx, object, scope);
      return {
        meta: can('version.meta.edit'), status: can('version.status.set'), release: can('version.release'), gateOverride: can('version.gate.override'),
        screens: can('version.screens.edit'), structure: can('version.structure.edit'), rules: can('version.rules.edit'), exportV: true // viewing and exporting are open to everyone
      };
    };
    const first = perm();
    const view = { tab: 'form', busy: false, closed: false, timer: null, stale: [], formArea: null, header: null, stepper: null, stages: [], saveBtn: null, savebar: null, status: null, collapsed: {},
      screens: { selectedId: null, showHidden: false }, screensPanel: null, sideLists: { showHidden: false }, sideListsPanel: null, drawerState: { open: false }, drawer: null, drawerKey: null, readProblem: null, problemBanner: h('div', { class: 'banner banner-warn version-read-problem no-print', role: 'status', hidden: true }), teamTab: null };
    if (params && TABS.indexOf(params.tab) !== -1) view.tab = params.tab;
    const editor = root.VT.ui.StructureEditor.create({
      session, kind: 'version', ctx, readOnly: readOnly || !first.structure, rulesReadOnly: readOnly || !first.rules, onChange: () => updateAll(), onSave: () => save(), onDiscard: () => { session.accept(session.base); draw(); }
    });

    const metaValue = (k) => (session.working.meta && session.working.meta[k] && session.working.meta[k].value) || '';

    function updateAll() {
      view.stale = VE.staleDirtyPaths(session);
      view.header.update();
      view.drawer.update();
      if (view.teamTab) view.teamTab.update();
      view.stepper.update();
      view.stages.forEach((s) => s.update());
      const dirty = session.isDirty();
      view.status.textContent = dirty ? '● שינויים שלא נשמרו' : '';
      view.saveBtn.disabled = !dirty || readOnly;
      if (view.savebar) view.savebar.hidden = !dirty || readOnly || (view.tab !== 'form' && view.tab !== 'team');
    }

    const rowOptions = { session, ctx, readOnly, onChange: () => updateAll(), isStale: (id) => view.stale.some((p) => p.indexOf('item:' + id) === 0) };

    /** The details group is shown first, and only while it has a visible field (adding one is through the "מבנה" tab); the ordinary stages are numbered without it. */
    function buildForm() {
      const shown = ST.stagesOf(session.working).filter((s) => !s.def.hidden && (!IDS.isDetailsStage(s) || ST.itemsOf(s).some((i) => !i.def.hidden)));
      let n = 0;
      const stages = shown.map((s) => stageCard(s, IDS.isDetailsStage(s) ? 0 : ++n, session, rowOptions, view.collapsed));
      view.stages = stages;
      root.VT.dom.mount(view.formArea, stages.length ? stages.map((s) => s.el) : h('p', { class: 'muted' }, 'אין שלבים בטופס. אפשר להוסיף בלשונית "מבנה".'), view.sideListsPanel.printSection(), view.screensPanel.printSection());
    }

    const guard = (label, fn) => () => { Promise.resolve().then(fn).catch((e) => toast.reportError(label, e)); };

    async function save() {
      view.busy = true;
      try { await ctx.save(path, session); } finally { view.busy = false; }
      editor.refresh();
      draw();
    }

    async function pull() {
      if (await root.VT.ui.pullDialog.open(session, ctx)) { editor.refresh(); draw(); }
    }

    function exportCsv() {
      const doc = session.working;
      const csv = CSV.versionCsv(doc, { userName: (id) => O.userName(ctx, id), roleName: (id) => SET.roleName(ctx.settings, id) });
      const product = SET.productName(ctx.settings, doc.meta.productId.value);
      root.VT.ui.download.downloadText(VE.csvFileName(product, doc.meta.versionNumber.value), csv);
    }

    const setTab = (tab) => () => { view.tab = tab; if (tab === 'structure') editor.refresh(); draw(); };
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

    /** Rebuilds the whole view from session.working (after save, pull, refresh, tab switch). */
    function draw() {
      root.VT.ui.embedFrame.closeAll();
      const p = perm();
      Object.assign(rowOptions, {
        lockDecisions: enforced(),
        canPerform: (item) => !enforced() || (!!baseItem(item) && ctx.access.canPerform(session.base, baseItem(item))),
        canEditPlanning: (item) => !enforced() || ctx.access.canManageTeam(session.base) || (!!baseItem(item) && ctx.access.canPerform(session.base, baseItem(item))),
        canActForSlot: (item, key) => !enforced() || (!!baseItem(item) && ctx.access.canActForSlot(session.base, baseItem(item), key)),
        waiting: (item) => (enforced() && baseItem(item) ? TEAM.waitingFor(baseItem(item), TEAM.teamIndex(session.base)) : [])
      });
      // side lists: judged on the SAVED team (session.base), like the performers of a field: a team change made in this session grants nothing until it is saved (the store judges the same)
      const sideListsEditable = !archived && (!ctx.access || ctx.access.canUseSideLists(session.base));
      const notice = notOnTeam() ? 'אינך משובץ בגירסה זו. המנהלים: ' + managersLine() : null;
      // the drawer (with its linked-screen iframes) is kept across redraws while what its panels were built with is unchanged: moving or re-creating an iframe reloads it and loses where the user navigated
      const drawerKey = JSON.stringify([readOnly, !!sideListsEditable, notice, readOnly || !p.screens]);
      const keepDrawer = !!view.drawer && view.drawerKey === drawerKey;
      if (!keepDrawer) {
        view.drawerKey = drawerKey;
        view.sideListsPanel = root.VT.ui.sideListsPanel.create({
          session, ctx, readOnly, editable: sideListsEditable, notice, state: view.sideLists, onChange: () => updateAll(),
          isStale: (id) => view.stale.some((p) => p === 'sidelist:' + id || p.indexOf('sidelist:' + id + '.') === 0)
        });
        view.screensPanel = root.VT.ui.screensPanel.create({ session, readOnly: readOnly || !p.screens, state: view.screens, onChange: () => updateAll(), isStale: (id) => view.stale.indexOf('screen:' + id) !== -1 });
      }
      view.header = root.VT.ui.versionHeader.create({
        session, ctx, readOnly, perm: p, onChange: () => updateAll()
      });
      // one drawer per version (the fixed handle on the screen edge opens it): tab 1 the side lists, tab 2 the linked screens
      if (!keepDrawer) {
        if (view.drawer) view.drawer.destroy();
        view.drawer = root.VT.ui.sideDrawer.create({
          state: view.drawerState,
          title: () => [metaValue('name'), metaValue('versionNumber')].filter(Boolean).join(' '),
          tabs: [
            { id: 'sidelists', label: 'רשימות צד', count: () => root.VT.sideLists.visibleCount(session.working), panel: view.sideListsPanel },
            { id: 'screens', label: 'מסכים מקושרים', count: () => root.VT.linkedScreens.visibleCount(session.working), panel: view.screensPanel }
          ]
        });
      }
      view.formArea = h('div', { class: 'stage-list', hidden: view.tab !== 'form' });
      view.teamTab = root.VT.ui.versionTeamTab.create({ session, ctx, readOnly, canManage: canManage(), onChange: () => updateAll() });
      view.stepper = root.VT.ui.stageStepper.create({ session, onPick: (id) => { const card = view.stages.find((s) => s.id === id); if (card) card.reveal(); } });
      view.stepper.el.hidden = view.tab !== 'form';
      view.saveBtn = h('button', Object.assign({ type: 'button', class: 'btn btn-primary', onClick: guard('שמירה', save) }, root.VT.ui.shortcuts.saveAttrs()), icon('save'), 'שמור');
      view.status = h('span', { class: 'dirty-marker' });
      view.savebar = readOnly ? null : h('div', { class: 'savebar no-print', hidden: true }, h('span', { class: 'savebar-text', role: 'status' }, '● שינויים שלא נשמרו'), view.saveBtn);
      const tabBtn = (id, label) => h('button', { type: 'button', role: 'tab', 'aria-selected': view.tab === id ? 'true' : 'false', class: 'tab-btn btn' + (view.tab === id ? ' is-active' : ''), onClick: setTab(id) }, label);
      buildForm();
      const nodes = [
        h('div', { class: 'view-header form-commands no-print' }, back, view.status, h('span', { class: 'topbar-spacer' }),
          h('div', { class: 'command-bar' },
            readOnly ? h('span', { class: 'badge badge-readonly' }, 'לקריאה בלבד') : null,
            readOnly || !p.structure ? null : h('button', { type: 'button', class: 'btn btn-command', onClick: guard('משיכת שדות', pull) }, icon('pull'), 'משוך שדות חדשים מהתבנית'),
            p.exportV ? h('button', { type: 'button', class: 'btn btn-command', onClick: () => root.print() }, icon('print'), 'הדפסה') : null,
            p.exportV ? h('button', { type: 'button', class: 'btn btn-command', onClick: guard('ייצוא CSV', exportCsv) }, icon('download'), 'ייצוא CSV') : null)),
        r.state === 'newer' ? h('div', { class: 'banner banner-readonly' }, 'הגירסה נכתבה בגירסה חדשה יותר של הכלי ונפתחה לקריאה בלבד.') : null,
        archived ? h('div', { class: 'banner banner-readonly' }, 'גירסה בארכיון, לקריאה בלבד. לשחזור לפעילות השתמשו במסך הארכיון.') : null,
        notOnTeam() ? h('div', { class: 'banner banner-readonly team-not-member', role: 'status' }, 'אינך משובץ בגירסה זו. המנהלים: ' + managersLine()) : null,
        view.problemBanner,
        view.header.el,
        h('div', { class: 'pivot-bar no-print', role: 'tablist' }, tabBtn('form', 'טופס'), tabBtn('structure', 'מבנה'), tabBtn('team', 'צוות')),
        view.stepper.el,
        view.formArea,
        h('div', { class: 'structure-host', hidden: view.tab !== 'structure' }, editor.el),
        h('div', { hidden: view.tab !== 'team' }, view.teamTab.el),
        view.savebar];
      mountKeeping(container, view.drawer.el, keepDrawer, nodes);
      updateAll();
    }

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
      const fresh = await ctx.store.readJson(path);
      if (view.closed) return;
      reportReadState(fresh.state);
      if (fresh.state !== 'ok' || view.busy || E.contentEquals(fresh.doc, session.base) || isTyping(container)) return;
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
    if (!archived) schedule();
    return () => {
      view.closed = true;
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
