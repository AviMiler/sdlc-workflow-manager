// Permissions screen (view 'permissions', SPEC 5.2א): initialization of permissions, then the tabbed admin screen (overview, users, roles, positions to roles, version manager) with a save bar for permissions, one for users and one for the version-manager grants (settings).
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const S = VT.session;
  const toast = VT.ui.toast;
  const K = VT.ui.permissionsKit;

  const PERMS_PATH = 'config/permissions.json';
  const USERS_PATH = 'config/users.json';
  const SETTINGS_PATH = 'config/settings.json';

  /** The first-run card: sets up config/permissions.json and upgrades settings and users to schema 2. */
  function initCard(ctx) {
    const run = () => {
      VT.permissionsFile.initialize(ctx.store, ctx.user, ctx.now()).then(async (r) => {
        if (r.permissions === 'failed' || r.permissions === 'forbidden') { toast.show('error', 'הפעלת ניהול ההרשאות נכשלה'); return; }
        const bad = ['settings', 'users'].filter((k) => ['migrated', 'current'].indexOf(r[k]) === -1);
        if (bad.length) toast.show('error', 'שדרוג קובץ נכשל: ' + bad.join(', '));
        else toast.show('success', 'ניהול ההרשאות הופעל. האכיפה כבויה עד שתפעילו אותה.');
        await ctx.reloadConfig();
        await ctx.nav('permissions');
      }).catch((e) => toast.reportError('הפעלת ניהול הרשאות', e));
    };
    return h('div', { class: 'card' }, h('h3', null, 'הפעלת ניהול הרשאות'),
      h('p', null, 'ניהול ההרשאות מגדיר מי רשאי לראות ולעשות מה, לפי רולים וחברות במערכת או בגירסה. ההפעלה יוצרת את קובץ ההרשאות עם רולים ראשוניים ומשדרגת את קובצי ההגדרות והמשתמשים.'),
      h('p', { class: 'banner banner-warn' }, 'אחרי ההפעלה, גירסאות ישנות של הכלי יפתחו את קובצי ההגדרות והמשתמשים לקריאה בלבד עד לעדכון.'),
      h('p', { class: 'muted' }, 'ההפעלה אינה מפעילה אכיפה: הכלי ממשיך לפעול כרגיל עד שתגדירו הרשאות ותדליקו את מתג האכיפה.'),
      h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn btn-primary', 'data-tour': 'perms-init', onClick: run }, 'הפעל ניהול הרשאות')));
  }

  /** A save bar: dirty marker, save, discard. */
  function bar(label, session, save, discard) {
    const dirty = session.isDirty();
    return h('div', { class: 'savebar', hidden: !dirty },
      h('span', { class: 'savebar-text', role: 'status' }, dirty ? '● שינויים שלא נשמרו: ' + label : ''),
      h('button', { type: 'button', class: 'btn btn-ghost', disabled: !dirty, onClick: discard }, 'ביטול שינויי ' + label),
      h('button', Object.assign({ type: 'button', class: 'btn btn-primary', disabled: !dirty, onClick: save }, root.VT.ui.shortcuts.saveAttrs()), 'שמירת ' + label));
  }

  async function adminScreen(container, ctx, params) {
    const perms = await ctx.store.readJson(PERMS_PATH);
    const users = await ctx.store.readJson(USERS_PATH);
    const settings = await ctx.store.readJson(SETTINGS_PATH); // only the version-manager tab needs it: an unreadable file leaves that tab read-only
    if (perms.state !== 'ok' || (users.state !== 'ok' && users.state !== 'newer')) throw new Error('קובצי ההרשאות או המשתמשים אינם קריאים');
    const env = { ctx, nodes: {}, state: { tab: K.TABS.some((t) => t.id === (params && params.tab)) ? params.tab : 'overview', selectedRole: null, usersFilter: 'all', usersQuery: '', rolesQuery: '', newRoleName: '' } };
    env.permsSession = S.createSession(perms.doc, { actor: ctx.user, now: ctx.now });
    env.usersSession = S.createSession(users.doc, { actor: ctx.user, now: ctx.now });
    env.settingsSession = settings.state === 'ok' ? S.createSession(settings.doc, { actor: ctx.user, now: ctx.now }) : null;
    env.perms = () => env.permsSession.working;
    env.users = () => env.usersSession.working;
    ctx.trackSession(env.permsSession, () => savePerms());
    ctx.trackSession(env.usersSession, () => saveUsers());
    if (env.settingsSession) ctx.trackSession(env.settingsSession, () => saveSettings());
    let token = 0;
    let closed = false;

    const refreshCtx = async () => { await ctx.reloadAccess(); ctx.setUser(ctx.user); };
    const savePerms = async () => {
      try {
        const out = await ctx.save(PERMS_PATH, env.permsSession);
        if (out.status === 'saved') await refreshCtx();
      } finally { await env.draw(); }
    };
    const saveUsers = async () => {
      try {
        const out = await ctx.save(USERS_PATH, env.usersSession);
        if (out.status === 'saved') {
          ctx.setUsersDoc(env.usersSession.base);
          ctx.setUser(VT.identity.currentUser(env.usersSession.base, ctx.user.id) || ctx.user);
          await refreshCtx();
        }
      } finally { await env.draw(); }
    };
    const saveSettings = async () => {
      try {
        const out = await ctx.save(SETTINGS_PATH, env.settingsSession);
        if (out.status === 'saved') { ctx.setSettings(env.settingsSession.base); await refreshCtx(); }
      } finally { await env.draw(); }
    };
    const guard = (label, fn) => () => Promise.resolve().then(fn).catch((e) => toast.reportError(label, e));
    const discard = (session) => () => { session.accept(session.base); env.redraw(); };

    const panelFor = async (summary) => {
      switch (env.state.tab) {
        case 'users': return K.panel('users', VT.ui.permissionsUsers.usersCard(env));
        case 'roles': return K.panel('roles', VT.ui.permissionsRoles.rolesPanel(env));
        case 'positions': return K.panel('positions', VT.ui.permissionsPositions.positionsCard(env));
        case 'manager': return K.panel('manager', VT.ui.permissionsVersionManager.managerPanel(env));
        default: return VT.ui.permissionsOverview.overviewPanel(env, summary);
      }
    };

    env.draw = async function draw() {
      const mine = ++token;
      const focus = K.captureFocus();
      env.nodes = {};
      const summary = VT.ui.permissionsOverview.summarize(env);
      const panel = await panelFor(summary);
      if (closed || mine !== token) return;
      VT.dom.mount(container, VT.ui.permissionsOverview.header(env, summary), K.tabBar(env, { users: summary.pending }), panel,
        h('div', { class: 'permissions-bars' }, bar('הרשאות', env.permsSession, guard('שמירת הרשאות', savePerms), discard(env.permsSession)),
          bar('משתמשים', env.usersSession, guard('שמירת משתמשים', saveUsers), discard(env.usersSession)),
          env.settingsSession ? bar('מנהל גירסה', env.settingsSession, guard('שמירת הרשאות מנהל גירסה', saveSettings), discard(env.settingsSession)) : null));
      K.restoreFocus(env, focus);
    };
    env.redraw = () => env.draw().catch((e) => toast.reportError('רענון מסך הרשאות', e));
    env.show = (tab) => {
      env.state.tab = tab;
      if (ctx.setRouteParams) ctx.setRouteParams(tab === 'overview' ? {} : { tab }); // the tab lives in the hash (F5 keeps it); a tab switch replaces the history entry
      return env.draw().catch((e) => toast.reportError('רענון מסך הרשאות', e));
    };
    await env.draw();
    return () => { closed = true; ctx.untrackSession(env.permsSession); ctx.untrackSession(env.usersSession); if (env.settingsSession) ctx.untrackSession(env.settingsSession); };
  }

  /**
   * View renderer for 'permissions'. Needs permissions.manage while enforcement is on.
   * @param {HTMLElement} container @param {Object} ctx @param {{tab?:string}} [params] route params (tab: the permissions tab to open) @returns {Promise<function():void|undefined>} cleanup
   */
  async function render(container, ctx, params) {
    const note = (cls, text) => VT.dom.mount(container, h('div', { class: 'view-header' }, h('h2', null, 'הרשאות')), h('div', { class: 'banner ' + cls, role: 'alert' }, text));
    if (ctx.permsState !== 'ok' && ctx.permsState !== 'missing') { note('banner-error', 'קובץ ההרשאות פגום, לא קריא או נכתב בגירסה חדשה יותר, ולכן ההרשאות נעולות. הקובץ לא נדרס. יש לתקן אותו ידנית או לעדכן את הכלי.'); return undefined; }
    if (!VT.ui.access.can(ctx, 'permissions.manage')) { note('banner-error', 'אין לך הרשאה לנהל הרשאות.'); return undefined; }
    if (ctx.permsState === 'missing' || (ctx.permsState === 'ok' && ((ctx.usersDoc.schemaVersion || 1) < 2))) {
      VT.dom.mount(container, h('div', { class: 'view-header' }, h('h2', null, 'הרשאות')), ctx.readOnly ? h('div', { class: 'banner banner-readonly' }, 'הכלי פתוח לקריאה בלבד, לא ניתן להפעיל ניהול הרשאות.') : initCard(ctx));
      return undefined;
    }
    if (ctx.readOnly) { note('banner-readonly', 'הכלי פתוח לקריאה בלבד, לא ניתן לערוך הרשאות.'); return undefined; }
    return adminScreen(container, ctx, params);
  }

  VT.ui.permissionsAdmin = { render };
  VT.ui.registerView('permissions', render);
})(window);
