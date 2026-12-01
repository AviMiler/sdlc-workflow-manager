// Permissions screen (view 'permissions', SPEC 5.2א): initialization of permissions, then the admin cards (roles + matrix, positions to roles, users, memberships, join requests, enforcement) with a save bar for permissions and one for users.
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const S = VT.session;
  const PERM = VT.permissions;
  const C = VT.ui.controls;
  const toast = VT.ui.toast;

  const PERMS_PATH = 'config/permissions.json';
  const USERS_PATH = 'config/users.json';

  /** The first-run card: sets up config/permissions.json and upgrades settings and users to schema 2. */
  function initCard(ctx) {
    const run = () => {
      VT.authorize.initialize(ctx.store, ctx.user, ctx.now()).then(async (r) => {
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
      h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn btn-primary', onClick: run }, 'הפעל ניהול הרשאות')));
  }

  /** The enforcement switch (refused without an active permissions.manage holder) and who holds scope.all. */
  function generalCard(env) {
    const on = env.perms().enforcement === 'on';
    const holders = PERM.activeHolders(env.perms(), env.users());
    const blocked = !on && holders.length === 0;
    const wide = PERM.activeHolders(env.perms(), env.users(), 'scope.all').map((id) => (env.users().users[id] || {}).name || id);
    return h('div', { class: 'card' }, h('h3', null, 'הגדרה כללית'),
      C.switch('אכיפת הרשאות', on, (v) => { env.permsSession.set('enforcement', v ? 'on' : 'off'); env.draw(); }, blocked),
      blocked ? h('p', { class: 'form-error' }, 'אין משתמש פעיל עם ניהול הרשאות. תנו לעצמכם רול עם ניהול הרשאות (בכרטיס "תפקידים לרולים" או "משתמשים"), שמרו, ואז אפשר להפעיל.') : null,
      h('p', { class: 'muted' }, on ? 'האכיפה פועלת: כל שמירה נבדקת מול ההרשאות.' : 'האכיפה כבויה: הכלי פועל כרגיל ואינו בודק הרשאות.'),
      h('p', null, 'גישה לכל המערכות והגירסאות: ' + (wide.length ? wide.join(', ') : 'אין')));
  }

  /** A save bar: dirty marker, save, discard. */
  function bar(label, session, save, discard) {
    const dirty = session.isDirty();
    return h('div', { class: 'savebar', hidden: !dirty },
      h('span', { class: 'savebar-text', role: 'status' }, dirty ? '● שינויים שלא נשמרו: ' + label : ''),
      h('button', { type: 'button', class: 'btn btn-ghost', disabled: !dirty, onClick: discard }, 'ביטול שינויי ' + label),
      h('button', { type: 'button', class: 'btn btn-primary', disabled: !dirty, onClick: save }, 'שמירת ' + label));
  }

  async function adminScreen(container, ctx) {
    const perms = await ctx.store.readJson(PERMS_PATH);
    const users = await ctx.store.readJson(USERS_PATH);
    if (perms.state !== 'ok' || (users.state !== 'ok' && users.state !== 'newer')) throw new Error('קובצי ההרשאות או המשתמשים אינם קריאים');
    const env = { ctx, state: { selectedRole: null, usersFilter: 'all', selectedVersion: '' } };
    env.permsSession = S.createSession(perms.doc, { actor: ctx.user, now: ctx.now });
    env.usersSession = S.createSession(users.doc, { actor: ctx.user, now: ctx.now });
    env.perms = () => env.permsSession.working;
    env.users = () => env.usersSession.working;
    ctx.trackSession(env.permsSession);
    ctx.trackSession(env.usersSession);
    let token = 0;
    let closed = false;

    const refreshCtx = async () => { await ctx.reloadAccess(); ctx.setUser(ctx.user); };
    const savePerms = async () => {
      const out = await ctx.save(PERMS_PATH, env.permsSession);
      if (out.status === 'saved') await refreshCtx();
      await env.draw();
    };
    const saveUsers = async () => {
      const out = await ctx.save(USERS_PATH, env.usersSession);
      if (out.status === 'saved') {
        ctx.setUsersDoc(env.usersSession.base);
        ctx.setUser(VT.identity.currentUser(env.usersSession.base, ctx.user.id) || ctx.user);
        await refreshCtx();
      }
      await env.draw();
    };
    const guard = (label, fn) => () => Promise.resolve().then(fn).catch((e) => toast.reportError(label, e));
    const discard = (session) => () => { session.accept(session.base); env.draw(); };

    env.draw = async function draw() {
      const mine = ++token;
      const roles = VT.ui.permissionsRoles;
      const members = await VT.ui.permissionsMembers.membersCard(env);
      const queue = await VT.ui.accessRequest.queueEl(ctx, draw);
      if (closed || mine !== token) return;
      VT.dom.mount(container,
        h('div', { class: 'view-header' }, h('div', { class: 'view-title' }, h('h2', null, 'הרשאות'), h('p', { class: 'view-subtitle' }, 'רולים, תפקידים, משתמשים וחברויות'))),
        generalCard(env), roles.rolesCard(env), roles.matrixCard(env), roles.positionsCard(env), VT.ui.permissionsUsers.usersCard(env), members, queue,
        h('div', { class: 'permissions-bars' }, bar('הרשאות', env.permsSession, guard('שמירת הרשאות', savePerms), discard(env.permsSession)),
          bar('משתמשים', env.usersSession, guard('שמירת משתמשים', saveUsers), discard(env.usersSession))));
    };
    await env.draw();
    return () => { closed = true; ctx.untrackSession(env.permsSession); ctx.untrackSession(env.usersSession); };
  }

  /**
   * View renderer for 'permissions'. Needs permissions.manage while enforcement is on.
   * @param {HTMLElement} container @param {Object} ctx @returns {Promise<function():void|undefined>} cleanup
   */
  async function render(container, ctx) {
    const note = (cls, text) => VT.dom.mount(container, h('div', { class: 'view-header' }, h('h2', null, 'הרשאות')), h('div', { class: 'banner ' + cls, role: 'alert' }, text));
    if (ctx.permsState !== 'ok' && ctx.permsState !== 'missing') { note('banner-error', 'קובץ ההרשאות פגום, לא קריא או נכתב בגירסה חדשה יותר, ולכן ההרשאות נעולות. הקובץ לא נדרס. יש לתקן אותו ידנית או לעדכן את הכלי.'); return undefined; }
    if (!VT.ui.access.can(ctx, 'permissions.manage')) { note('banner-error', 'אין לך הרשאה לנהל הרשאות.'); return undefined; }
    if (ctx.permsState === 'missing' || (ctx.permsState === 'ok' && ((ctx.usersDoc.schemaVersion || 1) < 2))) {
      VT.dom.mount(container, h('div', { class: 'view-header' }, h('h2', null, 'הרשאות')), ctx.readOnly ? h('div', { class: 'banner banner-readonly' }, 'הכלי פתוח לקריאה בלבד, לא ניתן להפעיל ניהול הרשאות.') : initCard(ctx));
      return undefined;
    }
    if (ctx.readOnly) { note('banner-readonly', 'הכלי פתוח לקריאה בלבד, לא ניתן לערוך הרשאות.'); return undefined; }
    return adminScreen(container, ctx);
  }

  VT.ui.permissionsAdmin = { render };
  VT.ui.registerView('permissions', render);
})(window);
