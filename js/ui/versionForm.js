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
        details ? null : root.VT.ui.accessChips.chips(rowOptions.ctx, root.VT.accessLists.accessOf(stage).responsible, { readOnly: true }), details ? null : pill, h('span', { class: 'topbar-spacer' }), count), note,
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
        meta: can('version.meta.edit'), status: can('version.status.set'), release: can('version.release'), gateOverride: can('version.gate.override'), fill: can('version.fill'),
        screens: can('version.screens.edit'), structure: can('version.structure.edit'), rules: can('version.rules.edit'), exportV: true // viewing and exporting are open to everyone
      };
    };
    const first = perm();
    const view = { tab: 'form', busy: false, closed: false, timer: null, stale: [], formArea: null, header: null, stepper: null, stages: [], saveBtn: null, savebar: null, status: null, collapsed: {},
      screens: { open: false, selectedId: null, showHidden: false }, screensPanel: null, accessTab: null };
    const editor = root.VT.ui.StructureEditor.create({
      session, kind: 'version', ctx, readOnly: readOnly || !first.structure, rulesReadOnly: readOnly || !first.rules, onChange: () => updateAll(), onSave: () => save(), onDiscard: () => { session.accept(session.base); draw(); }
    });

    function updateAll() {
      view.stale = VE.staleDirtyPaths(session);
      view.header.update();
      view.screensPanel.update();
      view.stepper.update();
      view.stages.forEach((s) => s.update());
      const dirty = session.isDirty();
      view.status.textContent = dirty ? '● שינויים שלא נשמרו' : '';
      view.saveBtn.disabled = !dirty || readOnly;
      if (view.savebar) view.savebar.hidden = !dirty || readOnly || (view.tab !== 'form' && view.tab !== 'access');
    }

    const rowOptions = { session, ctx, readOnly, onChange: () => updateAll(), isStale: (id) => view.stale.some((p) => p.indexOf('item:' + id) === 0) };

    /** The details group is shown first, and only while it has a visible field (adding one is through the "מבנה" tab); the ordinary stages are numbered without it. */
    function buildForm() {
      const shown = ST.stagesOf(session.working).filter((s) => !s.def.hidden && (!IDS.isDetailsStage(s) || ST.itemsOf(s).some((i) => !i.def.hidden)));
      let n = 0;
      const stages = shown.map((s) => stageCard(s, IDS.isDetailsStage(s) ? 0 : ++n, session, rowOptions, view.collapsed));
      view.stages = stages;
      root.VT.dom.mount(view.formArea, stages.length ? stages.map((s) => s.el) : h('p', { class: 'muted' }, 'אין שלבים בטופס. אפשר להוסיף בלשונית "מבנה".'), view.screensPanel.printSection());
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
    /** Everyone sees the access tab; only a manager of this version (incl. a system owner, or scope.all) edits it. */
    /** Enforced, not a member, and not holding scope.all (who acts everywhere): the join-request banner is shown (design 3.2א). */
    const notMember = () => !archived && !!ctx.access && ctx.access.enforcement === 'on' && !ctx.access.isMember(session.working) && ctx.access.objects.indexOf('scope.all') === -1;
    const canManage = () => !ctx.access || ctx.access.isManager(session.working);

    /** Rebuilds the whole view from session.working (after save, pull, refresh, tab switch). */
    function draw() {
      root.VT.ui.embedFrame.closeAll();
      const p = perm();
      Object.assign(rowOptions, { fillReadOnly: !p.fill, canFill: (item) => (ctx.access ? ctx.access.canFill(session.working, item) : true), screensReadOnly: !p.screens, lockDecisions: !!(ctx.access && ctx.access.enforcement === 'on') });
      view.screensPanel = root.VT.ui.screensPanel.create({ session, readOnly: readOnly || !p.screens, state: view.screens, onChange: () => updateAll(), onClose: () => view.header.update(), isStale: (id) => view.stale.indexOf('screen:' + id) !== -1 });
      view.header = root.VT.ui.versionHeader.create({
        session, ctx, readOnly, perm: p, onChange: () => updateAll(), screensOpen: () => view.screens.open,
        onScreens: () => { view.screensPanel.toggle(); view.header.update(); }
      });
      view.formArea = h('div', { class: 'stage-list', hidden: view.tab !== 'form' });
      view.accessTab = root.VT.ui.versionAccessTab.create({ session, ctx, readOnly, canManage: canManage(), onChange: () => updateAll() });
      view.stepper = root.VT.ui.stageStepper.create({ session, onPick: (id) => { const card = view.stages.find((s) => s.id === id); if (card) card.reveal(); } });
      view.stepper.el.hidden = view.tab !== 'form';
      view.saveBtn = h('button', { type: 'button', class: 'btn btn-primary', onClick: guard('שמירה', save) }, icon('save'), 'שמור');
      view.status = h('span', { class: 'dirty-marker' });
      view.savebar = readOnly ? null : h('div', { class: 'savebar no-print', hidden: true }, h('span', { class: 'savebar-text', role: 'status' }, '● שינויים שלא נשמרו'), view.saveBtn);
      const tabBtn = (id, label) => h('button', { type: 'button', role: 'tab', 'aria-selected': view.tab === id ? 'true' : 'false', class: 'tab-btn btn' + (view.tab === id ? ' btn-primary' : ''), onClick: setTab(id) }, label);
      buildForm();
      root.VT.dom.mount(container,
        h('div', { class: 'view-header form-commands no-print' }, back, view.status, h('span', { class: 'topbar-spacer' }),
          h('div', { class: 'command-bar' },
            readOnly ? h('span', { class: 'badge badge-readonly' }, 'לקריאה בלבד') : null,
            readOnly || !p.structure ? null : h('button', { type: 'button', class: 'btn btn-command', onClick: guard('משיכת שדות', pull) }, icon('pull'), 'משוך שדות חדשים מהתבנית'),
            p.exportV ? h('button', { type: 'button', class: 'btn btn-command', onClick: () => root.print() }, icon('print'), 'הדפסה') : null,
            p.exportV ? h('button', { type: 'button', class: 'btn btn-command', onClick: guard('ייצוא CSV', exportCsv) }, icon('download'), 'ייצוא CSV') : null)),
        r.state === 'newer' ? h('div', { class: 'banner banner-readonly' }, 'הגירסה נכתבה בגירסה חדשה יותר של הכלי ונפתחה לקריאה בלבד.') : null,
        archived ? h('div', { class: 'banner banner-readonly' }, 'גירסה בארכיון, לקריאה בלבד. לשחזור לפעילות השתמשו במסך הארכיון.') : null,
        notMember() ? root.VT.ui.accessRequest.joinBanner(ctx, { file: params.file, doc: session.working }) : null,
        view.header.el,
        h('div', { class: 'pivot-bar no-print', role: 'tablist' }, tabBtn('form', 'טופס'), tabBtn('structure', 'מבנה'), tabBtn('access', 'אחריות וחברים')),
        view.stepper.el,
        view.formArea,
        view.screensPanel.el,
        h('div', { class: 'structure-host', hidden: view.tab !== 'structure' }, editor.el),
        h('div', { hidden: view.tab !== 'access' }, view.accessTab.el),
        view.savebar);
      updateAll();
    }

    /** Auto-refresh (SPEC 5.6): adopt the file if someone else changed it; untouched fields update, edited ones are marked "changed in the background". */
    async function refreshOnce() {
      if (view.busy || view.closed || root.VT.ui.embedFrame.isActive()) return;
      const fresh = await ctx.store.readJson(path);
      if (fresh.state !== 'ok' || view.closed || view.busy || E.contentEquals(fresh.doc, session.base) || isTyping(container)) return;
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
