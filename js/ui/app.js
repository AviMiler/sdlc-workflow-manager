// App bootstrap and view router: the data server (named by the page's web host; without it only an explanation screen) -> store (httpStore over the server's API, which enforces the permissions) -> config -> identity -> permissions access -> side rail; owns the shared context given to every view.
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const toast = VT.ui.toast;
  const router = VT.ui.router;
  const $ = (id) => root.document.getElementById(id);

  /**
   * App context passed to every view renderer (and to wave 2b / 3 code).
   * @typedef {Object} AppContext
   * @property {Object|null} store storage API over the server's API (VT.ui.httpStore)
   * @property {Object|null} settings settings document (last saved state)
   * @property {Object|null} usersDoc users document (contains national ids: never copy it into version data or the DOM unmasked)
   * @property {{id:string,name:string,roles:string[]}|null} user signed-in user
   * @property {boolean} readOnly true when a config file has a newer schema (saving is refused)
   * @property {()=>string} now current time as ISO string
   * @property {(name:string, params?:Object)=>Promise<void>} nav switch view (asks first when there are unsaved edits)
   * @property {(path:string, session:Object, extra?:Object)=>Promise<Object>} save saveFlow.runSave with store/actor filled in; resolves to the SaveOutcome
   * @property {(session:Object, save?:()=>(void|Promise<void>))=>void} trackSession include a session in the unsaved-changes guard; `save` (the view's own save) lets the leave dialog offer "שמירה ומעבר"
   * @property {(session:Object)=>void} untrackSession
   * @property {()=>Promise<void>} reloadConfig re-read settings.json and users.json (and the permissions file) into ctx
   * @property {Object|null} perms permissions document (config/permissions.json), null when missing or unusable
   * @property {'ok'|'missing'|'corrupt'|'unreadable'|'newer'} permsState how reading the permissions file went (missing = permissions not set up, everything allowed)
   * @property {Object} access read-side permission helper for the signed-in user (VT.permissions.createAccess): enforcement, user, objects, can(object, scope), canAnywhere(object), isManager(doc), isOwner(productId), ownsAny(), isMember(doc), canPerform/canActForSlot/canManageTeam, mine(list).
   *   The real enforcement is the server's authorizer behind ctx.store; this only lets screens hide or disable what would be refused.
   * @property {()=>Promise<void>} reloadAccess re-read the permissions file and rebuild ctx.access
   */
  const ctx = {
    store: null, settings: null, usersDoc: null, user: null, readOnly: false, perms: null, permsState: 'missing', access: null,
    now: () => new Date().toISOString(),
    toast,
    trackSession: router.trackSession,
    untrackSession: router.untrackSession
  };
  const state = { name: null, params: {}, cleanup: null, token: 0, hash: '', restoring: false, takeover: null, choosing: false }; // takeover: the node of a screen that replaces the app (waiting, rejected, "who are you"); choosing: the identity screen is open

  ctx.save = (path, session, extra) => VT.saveFlow.runSave(Object.assign({ store: ctx.store, path, session, actor: ctx.user }, extra || {}));
  /** Rebuilds ctx.access from what ctx currently holds (no file reads). */
  function buildAccess() {
    ctx.access = VT.permissions.createAccess({ perms: ctx.perms, permsState: ctx.permsState, usersDoc: ctx.usersDoc, userId: ctx.user ? ctx.user.id : null, settings: ctx.settings });
  }
  buildAccess();

  ctx.reloadAccess = async function reloadAccess() {
    const r = await VT.permissionsFile.loadPermissions(ctx.store);
    ctx.perms = r.doc;
    ctx.permsState = r.state;
    buildAccess();
  };
  ctx.setSettings = (doc) => { ctx.settings = doc; buildAccess(); VT.ui.topbar.render(ctx, state.name, state.params); }; // the rail lists the systems
  ctx.setUsersDoc = (doc) => { ctx.usersDoc = doc; buildAccess(); };
  ctx.setUser = (user) => { ctx.user = user; buildAccess(); VT.ui.topbar.render(ctx, state.name, state.params); };

  function runCleanup() {
    const fn = state.cleanup;
    state.cleanup = null;
    if (fn) fn();
    router.unsavedSessions().forEach(router.untrackSession); // abandoned after the user agreed to leave
  }

  /** No user yet (start-up, or the "who are you" screen): no route may open, whatever the address bar says. */
  const nobody = () => !ctx.user || state.choosing;

  /**
   * Swaps #view for an empty copy: a screen still loading keeps painting into the node it was given, which is no longer on the page.
   * @returns {HTMLElement} the new #view
   */
  function freshView() {
    const next = h('div', { id: 'view' });
    $('view').replaceWith(next);
    return next;
  }

  function showViewError(container, label, e) {
    toast.reportError(label, e);
    VT.dom.mount(container, h('div', { class: 'banner banner-error', role: 'alert' }, label + ': ' + toast.messageOf(e)));
  }

  const hasHistory = () => !!(root.history && typeof root.history.pushState === 'function');
  const currentHash = () => (root.location && typeof root.location.hash === 'string' ? root.location.hash : '');

  /** Writes the address-bar hash with pushState/replaceState (neither fires hashchange, so no nav loop). */
  function writeHash(hash, mode) {
    state.hash = hash;
    if (!hasHistory() || mode === 'none' || currentHash() === hash) return;
    if (mode === 'push') root.history.pushState(null, '', hash); else root.history.replaceState(null, '', hash);
  }

  /**
   * The leave dialog. "שמירה ומעבר" (offered when every unsaved session has a save) saves first and leaves only if nothing is left unsaved (a conflict or a refused save keeps the user here).
   * @returns {Promise<boolean>} true when the user may leave
   */
  async function confirmLeave() {
    const title = 'שינויים שלא נשמרו';
    if (!router.canSaveUnsaved()) return VT.ui.modal.confirm(title, 'יש שינויים שלא נשמרו. לעזוב את המסך ולאבד אותם?', { okLabel: 'עזיבה ללא שמירה', danger: true });
    const choice = await VT.ui.modal.open({
      title, body: h('p', { style: { whiteSpace: 'pre-wrap' } }, 'יש שינויים שלא נשמרו. לשמור אותם ולעבור, או לעזוב ולאבד אותם?'),
      buttons: [{ label: 'שמירה ומעבר', kind: 'primary', value: 'save' }, { label: 'עזיבה ללא שמירה', kind: 'danger', value: 'discard' }, { label: 'ביטול', value: 'stay' }]
    });
    if (choice === 'discard') return true;
    if (choice !== 'save') return false;
    try {
      return await router.saveUnsaved();
    } catch (e) {
      toast.reportError('שמירה', e);
      return false;
    }
  }

  /**
   * Switches to a registered view and records it in the URL hash. Refuses (returns false) if the user declines to drop unsaved edits.
   * @param {string} name @param {Object} params @param {'push'|'replace'|'none'} mode how the hash is written after a successful render
   * @returns {Promise<boolean>} false only when nothing was switched (unknown view, or the user declined to drop unsaved edits)
   */
  async function navigate(name, params, mode) {
    const render = router.getView(name);
    if (!render) { toast.show('error', 'מסך לא קיים: ' + name); return false; }
    if (nobody()) return true;
    const why = gate();
    if (why) { showGate(why); return true; } // also reached from the address bar and back/forward
    if (router.hasUnsaved() && !(await confirmLeave())) return false;
    runCleanup();
    state.takeover = null;
    const token = ++state.token;
    const container = freshView();
    VT.dom.scrollHostToTop(); // a new screen starts at the top of the sheet (navigate is only called for route changes; in-place refreshes re-render through mount/keepScroll)
    state.name = name;
    state.params = params || {};
    VT.ui.topbar.render(ctx, name, state.params);
    refreshRequests();
    VT.ui.aiApprovalsView.refreshCount(ctx);
    try {
      const cleanup = await render(container, ctx, params || {});
      if (token !== state.token) { // a newer navigation owns the hash, or a takeover screen owns the whole view
        if (typeof cleanup === 'function') cleanup();
        return true;
      }
      if (typeof cleanup === 'function') state.cleanup = cleanup;
      writeHash(VT.ui.routeHash.formatHash(name, params), mode);
      return true;
    } catch (e) {
      if (token === state.token) showViewError(container, 'שגיאה בטעינת המסך "' + name + '"', e);
      else toast.reportError('טעינת המסך "' + name + '"', e);
      return true; // shown (as an error); the hash is not written
    }
  }

  /** @param {string} name @param {Object} [params] @returns {Promise<void>} switch view (user navigation: adds a history entry) */
  ctx.nav = async function nav(name, params) { await navigate(name, params, 'push'); };

  /** @param {Object} params the current view's new route params (e.g. its tab): replaces the address-bar hash without a new history entry and without re-rendering */
  ctx.setRouteParams = function setRouteParams(params) {
    state.params = params || {};
    writeHash(VT.ui.routeHash.formatHash(state.name, state.params), 'replace');
  };

  /** @param {Object} route parsed hash @returns {Promise<string|null>} Hebrew problem text when the file the route points at is unusable, else null */
  async function routeProblem(route) {
    const p = route.params;
    let path = null;
    if (route.name === 'version') {
      const file = String(p.file);
      const ok = /\.json$/.test(file) && file.indexOf('..') === -1 && file.indexOf('\\') === -1 && (file.indexOf('/') === -1 || file.indexOf('archive/') === 0);
      if (p.file === undefined || !ok || (file.indexOf('archive/') === 0) !== (p.archived === true)) return 'כתובת הגירסה אינה תקינה';
      path = VT.ui.versionForm.pathFor(file);
    } else if (route.name === 'component') {
      if (!/^cmp_[a-z0-9]{8}$/.test(String(p.id))) return 'כתובת הרכיב אינה תקינה';
      path = VT.componentLibrary.pathOf(p.id);
    } else if (route.name === 'templates' && p.templateId !== undefined) {
      if (!/^[\w-]+$/.test(String(p.templateId))) return 'כתובת התבנית אינה תקינה';
      path = 'templates/' + p.templateId + '.json';
    }
    if (!path) return null;
    try {
      const r = await ctx.store.readJson(path);
      if (r.state === 'ok' || r.state === 'newer') return null;
      return (r.state === 'missing' ? 'הקובץ לא נמצא: ' : 'הקובץ פגום או לא קריא: ') + path;
    } catch (e) { return 'הקובץ לא נקרא: ' + path + ' (' + toast.messageOf(e) + ')'; }
  }

  /**
   * Opens the route written in a URL hash (start-up, browser back/forward). Anything unusable falls back to the dashboard with a toast and replaces the bad history entry.
   * @param {string} hash @param {'replace'|'none'} mode @returns {Promise<boolean>} false when the user declined to leave unsaved edits
   */
  async function openHash(hash, mode) {
    if (nobody()) return true; // the address stays; it is opened once a user is chosen
    const why = gate();
    if (why) { showGate(why); return true; }
    const route = VT.ui.routeHash.parseHash(hash);
    let problem = null;
    if (hash && hash !== '#' && hash !== '#/' && !route) problem = 'כתובת לא תקינה, נפתח מסך השחרורים';
    else if (route && !router.getView(route.name)) problem = 'מסך לא קיים: ' + route.name + ', נפתח מסך השחרורים';
    else if (route) { const why = await routeProblem(route); if (why) problem = why + ' (נפתח מסך השחרורים)'; }
    if (!route || problem) {
      if (problem) toast.show('error', problem);
      return navigate('dashboard', {}, 'replace');
    }
    return navigate(route.name, route.params, mode);
  }

  ctx.reloadConfig = async function reloadConfig() {
    const cfg = await VT.config.loadConfig(ctx.store);
    if (cfg.fatal.length) throw new Error(cfg.fatal.map(fatalText).join('\n'));
    ctx.settings = cfg.settings.doc;
    ctx.usersDoc = cfg.users.doc;
    ctx.readOnly = cfg.readOnly;
    if (ctx.user) ctx.user = VT.identity.currentUser(ctx.usersDoc, ctx.user.id) || ctx.user;
    await ctx.reloadAccess();
  };

  /** @returns {'pending'|'rejected'|null} why the signed-in user gets no screen (identity.gateOf) */
  function gate() {
    const rec = ctx.user && ctx.usersDoc && ctx.usersDoc.users ? ctx.usersDoc.users[ctx.user.id] : null;
    return VT.identity.gateOf(rec, ctx.access.enforcement);
  }

  /** Takes the app off the screen (no view, timer, rail or Ctrl+K palette stays behind) and returns the node a screen replacing it is painted into. A view still loading cannot paint over it. */
  function takeOver() {
    runCleanup();
    state.token++;
    VT.ui.palette.close();
    VT.ui.palette.bind(null);
    VT.ui.topbar.clear();
    state.takeover = h('div');
    VT.dom.mount(freshView(), state.takeover);
    return state.takeover;
  }

  /** Shows the waiting / rejected screen instead of the app. */
  function showGate(why) {
    VT.ui.identity.renderGate(takeOver(), ctx, why);
  }

  /** "Check again" and "send again": reloads users and permissions, then shows the gate screen or opens the app. @returns {Promise<'pending'|'rejected'|null>} what still holds the user */
  ctx.recheckPending = async function recheckPending() {
    await ctx.reloadConfig();
    const why = gate();
    if (why) { showGate(why); return why; }
    showReadOnlyBanner();
    await openHash(currentHash(), 'replace');
    afterFirstOpen();
    return null;
  };

  /** Keeps a permissions manager's count of waiting requests current: re-reads the users file in the background and repaints the rail. */
  async function refreshRequests() {
    if (!ctx.access.objects.includes('permissions.manage')) return;
    const before = ctx.usersDoc;
    try {
      const r = await ctx.store.readJson('config/users.json');
      if ((r.state !== 'ok' && r.state !== 'newer') || ctx.usersDoc !== before) return; // a save in between is newer than this read
      ctx.setUsersDoc(r.doc);
      VT.ui.topbar.paintRequests(ctx);
    } catch (e) { /* the number stays as last loaded */ }
  }

  ctx.editRoles = () => VT.ui.identity.editRoles(ctx);
  ctx.switchUser = async () => {
    if (router.hasUnsaved()) { toast.show('warn', 'יש שינויים שלא נשמרו. שמרו או בטלו אותם לפני החלפת משתמש.'); return; }
    const screen = takeOver();
    state.choosing = true;
    try {
      await VT.ui.identity.switchUser(ctx, screen);
    } finally { state.choosing = false; }
    await ctx.reloadAccess();
    const why = gate();
    if (why) { showGate(why); return; }
    await ctx.nav('dashboard');
    afterFirstOpen();
  };
  /** Config files unusable: a reload (the data folder is the server's). */
  /** @param {string} message "<config file>: <why>" (config.loadConfig) @returns {string} the same with the reason in Hebrew */
  function fatalText(message) {
    const cut = message.indexOf(': ');
    return cut < 0 ? VT.format.fileError(message) : message.slice(0, cut + 2) + VT.format.fileError(message.slice(cut + 2));
  }

  function showFatal(messages) {
    VT.ui.topbar.clear();
    VT.dom.mount($('view'), h('div', { class: 'banner banner-error', role: 'alert' },
      h('p', null, 'לא ניתן להפעיל את הכלי: קובצי הגדרות פגומים או לא קריאים. הקבצים לא נדרסו.'), messages.map((m) => h('div', null, fatalText(m)))),
      h('button', { type: 'button', class: 'btn', onClick: () => root.location.reload() }, 'טעינה מחדש'));
  }

  function showReadOnlyBanner() {
    VT.dom.mount($('banner-root'), ctx.readOnly
      ? h('div', { class: 'banner banner-readonly' }, 'קובץ הגדרות או משתמשים נכתב בגירסה חדשה יותר של הכלי. הכלי פתוח לקריאה בלבד, ושמירה אינה אפשרית עד לעדכון הקוד.')
      : null);
  }

  /** The store over the API (the server created folders and config at its start-up and enforces the permissions). @param {string} api */
  function openServer(api) {
    ctx.store = VT.ui.httpStore.createHttpStore({ api, fetch: (url, init) => root.fetch(url, init), userId: () => (ctx.user ? ctx.user.id : null) });
  }

  /** Loads settings/users into ctx; returns false (after showing why) if a config file is unusable. @returns {Promise<boolean>} */
  async function loadStartConfig() {
    const cfg = await VT.config.loadConfig(ctx.store);
    if (cfg.fatal.length) { showFatal(cfg.fatal); return false; }
    ctx.settings = cfg.settings.doc;
    ctx.usersDoc = cfg.users.doc;
    ctx.readOnly = cfg.readOnly;
    return true;
  }

  /** After the first screen opened: loads the versions in the background so the rail's numbers show on any start screen (the dashboard and my tasks publish them themselves) and binds the Ctrl+K palette. */
  function afterFirstOpen() {
    VT.ui.palette.bind(ctx);
    if (state.name !== 'dashboard' && state.name !== 'myTasks') VT.ui.dashboard.refreshCounts(ctx);
  }

  /** Full start-up sequence. @returns {Promise<void>} */
  async function start() {
    const found = await VT.ui.serverMode.detect(root);
    if (found.mode !== 'server') {
      VT.ui.topbar.clear();
      if (found.mode === 'unavailable') VT.ui.serverMode.renderUnavailable($('view'), found, () => root.location.reload());
      else VT.ui.serverMode.renderNoServer($('view'));
      return;
    }
    openServer(found.api);
    if (!(await loadStartConfig())) return;
    ctx.user = await VT.ui.identity.ensureUser(ctx, $('view'));
    await ctx.reloadAccess();
    showReadOnlyBanner();
    const why = gate();
    if (why) { showGate(why); return; }
    await openHash(currentHash(), 'replace');
    afterFirstOpen();
  }

  /** Browser back/forward or a hand-edited hash: show that route; if the user declines to drop unsaved edits, put the previous hash back without a new history entry. */
  async function onHashChange() {
    if (state.restoring) return;
    const route = VT.ui.routeHash.parseHash(currentHash());
    if (route && VT.ui.routeHash.formatHash(route.name, route.params) === state.hash) return; // our own write, or no real change
    state.restoring = true;
    try {
      if (!(await openHash(currentHash(), 'none')) && state.hash && hasHistory()) root.history.replaceState(null, '', state.hash);
    } finally { state.restoring = false; }
  }

  function installGlobalGuards() {
    root.addEventListener('beforeunload', (e) => {
      if (router.hasUnsaved()) { e.preventDefault(); e.returnValue = ''; }
    });
    root.addEventListener('hashchange', () => { onHashChange().catch((e) => toast.reportError('ניווט', e)); });
    root.addEventListener('error', (e) => toast.reportError('שגיאה לא צפויה', e.error || e.message));
    root.addEventListener('unhandledrejection', (e) => toast.reportError('שגיאה לא צפויה', e.reason));
  }

  VT.ui.app = { ctx, start };
  installGlobalGuards();
  VT.ui.shortcuts.install(root.document, toast);
  start().catch((e) => {
    toast.reportError('אתחול הכלי נכשל', e);
    VT.dom.mount($('view'), h('div', { class: 'banner banner-error', role: 'alert' }, 'אתחול הכלי נכשל: ' + toast.messageOf(e)));
  });
})(window);
