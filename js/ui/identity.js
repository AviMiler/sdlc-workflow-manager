// Identity UI (SPEC 5.1, 5.2א): first-run self-registration (pending approval while permissions are enforced), picking an existing user, claiming a pre-provisioned record by national id, userId in localStorage, switch user, edit own name and positions, the waiting and rejected-request screens; ids shown masked.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const S = root.VT.session;
  const U = root.VT.users;
  const SET = root.VT.settings;
  const I = root.VT.identity;
  const C = root.VT.ui.controls;
  const modal = root.VT.ui.modal;
  const toast = root.VT.ui.toast;

  const STORAGE_KEY = 'vt.userId';
  const USERS_PATH = 'config/users.json';

  /** @returns {string|null} stored user id; a blocked localStorage is reported visibly and treated as "nobody signed in" */
  function storedUserId() {
    try { return root.localStorage.getItem(STORAGE_KEY); } catch (e) { toast.reportError('קריאת המשתמש השמור (localStorage)', e); return null; }
  }

  /** @param {string|null} id remembers the signed-in user; null forgets it */
  function rememberUser(id) {
    try {
      if (id) root.localStorage.setItem(STORAGE_KEY, id); else root.localStorage.removeItem(STORAGE_KEY);
    } catch (e) { toast.reportError('שמירת המשתמש (localStorage)', e); }
  }

  /** Reads users.json fresh so duplicate checks and picks see everyone who registered meanwhile. @returns {Promise<Object>} the users document */
  async function freshUsers(ctx) {
    const r = await ctx.store.readJson(USERS_PATH);
    if (r.state !== 'ok' && r.state !== 'newer') throw new Error('קובץ המשתמשים אינו קריא (' + r.state + '): ' + (root.VT.format.fileError(r.error) || USERS_PATH));
    ctx.setUsersDoc(r.doc);
    return r.doc;
  }

  /** @param {Object} usersDoc @returns {boolean} true once the users file is at schema 2 (positions + status, i.e. permissions have been initialized) */
  const isModern = (usersDoc) => (usersDoc.schemaVersion || 1) >= 2;

  async function register(ctx, input) {
    const usersDoc = await freshUsers(ctx);
    await ctx.reloadAccess();
    const roleIds = SET.activeRoles(ctx.settings).map((r) => r.id);
    const v = U.validateRegistration(usersDoc, input, roleIds);
    if (!v.ok) return { errors: v.errors.map(I.errorText) };
    // schema-2 files carry a status: while permissions are enforced (or locked) a new registration waits for approval and holds nothing
    const built = U.buildUser(input, ctx.now(), undefined, isModern(usersDoc) ? { schema: 2, pending: ctx.access.enforcement !== 'off' } : undefined);
    const actor = { id: built.id, name: built.element.name };
    const session = S.createSession(usersDoc, { actor, now: ctx.now });
    session.addUser(built.id, built.element);
    const out = await ctx.save(USERS_PATH, session, { actor });
    if (out.status !== 'saved') return { errors: [] };
    ctx.setUsersDoc(session.base);
    return { user: I.currentUser(session.base, built.id) };
  }

  function registrationCard(ctx, onDone) {
    const input = { name: '', nationalId: '', roles: [] };
    const errors = h('div', { class: 'form-error', role: 'alert', hidden: true });
    const activeRoles = SET.activeRoles(ctx.settings);
    const roles = activeRoles.map((r) => C.checkbox(r.name, false, (on) => { input.roles = I.toggleRole(input.roles, r.id, on); }));
    const submit = () => {
      register(ctx, input).then((res) => {
        errors.hidden = !(res.errors && res.errors.length);
        root.VT.dom.mount(errors, (res.errors || []).map((m) => h('div', null, m)));
        if (res.user) onDone(res.user);
      }).catch((e) => toast.reportError('הרישום נכשל', e));
    };
    return h('div', { class: 'card' }, h('h3', null, 'רישום בפעם הראשונה'),
      C.row('שם מלא', C.text('', (v) => { input.name = v; }, { autocomplete: 'off' })),
      C.row('תעודת זהות', C.text('', (v) => { input.nationalId = v.trim(); }, { class: 'ltr', inputmode: 'numeric', maxlength: '9', autocomplete: 'off' }),
        'נשמרת בקובץ המשתמשים בשרת ומוצגת ממוסכת בלבד. אינה נשמרת בקבצי הגירסאות.'),
      activeRoles.length
        ? C.row('תפקידים (אחד או יותר)', h('div', { class: 'check-group' }, roles))
        : h('p', { class: 'muted' }, 'עדיין לא הוגדרו תפקידים. מנהל יוכל להגדיר תפקידים ולשייך אתכם אחר כך.'),
      errors, h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn btn-primary', onClick: submit }, 'הרשמה והמשך')));
  }

  /** Signs in as a user an admin set up in advance, by proving the national id. @returns {Promise<{errors?:string[], user?:Object}>} */
  async function claim(ctx, nationalId) {
    if (!U.validateNationalId(nationalId)) return { errors: [I.errorText('nationalId')] };
    const usersDoc = await freshUsers(ctx);
    const id = U.findClaimable(usersDoc, nationalId);
    if (!id) return { errors: ['תעודת הזהות לא נמצאה, או שהרשומה כבר נתבעה'] };
    const el = usersDoc.users[id];
    const actor = { id, name: el.name };
    const session = S.createSession(usersDoc, { actor, now: ctx.now });
    session.set('user:' + id, U.claimContent(el));
    const out = await ctx.save(USERS_PATH, session, { actor });
    if (out.status !== 'saved') return { errors: [] };
    ctx.setUsersDoc(session.base);
    return { user: I.currentUser(session.base, id) };
  }

  /** @returns {HTMLElement|null} the "enter with your national id" card, only when some pre-provisioned record is still unclaimed */
  function claimCard(ctx, usersDoc, onDone) {
    const open = Object.keys(usersDoc.users || {}).some((k) => usersDoc.users[k].status === 'provisioned' && !usersDoc.users[k].hidden);
    if (!open) return null;
    let nationalId = '';
    const errors = h('div', { class: 'form-error', role: 'alert', hidden: true });
    const submit = () => {
      claim(ctx, nationalId).then((res) => {
        errors.hidden = !(res.errors && res.errors.length);
        root.VT.dom.mount(errors, (res.errors || []).map((m) => h('div', null, m)));
        if (res.user) onDone(res.user);
      }).catch((e) => toast.reportError('הכניסה נכשלה', e));
    };
    return h('div', { class: 'card' }, h('h3', null, 'כניסה עם תעודת זהות'),
      h('p', { class: 'muted' }, 'אם מנהל הרשאות הקים אתכם מראש, הזינו את תעודת הזהות כדי להיכנס.'),
      C.row('תעודת זהות', C.text('', (v) => { nationalId = v.trim(); }, { class: 'ltr', inputmode: 'numeric', maxlength: '9', autocomplete: 'off' })),
      errors, h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn btn-primary', onClick: submit }, 'כניסה')));
  }

  function pickCard(ctx, usersDoc, onDone) {
    const users = U.listUsers(usersDoc, { excludeStatus: ['provisioned'] });
    if (!users.length) return null;
    let picked = users[0].id;
    const options = users.map((u) => ({ id: u.id, label: u.name, hint: 'ת״ז ' + u.maskedId }));
    const go = () => {
      const user = I.currentUser(usersDoc, picked);
      if (user) onDone(user); else toast.show('error', 'המשתמש שנבחר אינו זמין');
    };
    return h('div', { class: 'card' }, h('h3', null, 'כבר רשומים? בחרו את עצמכם'),
      C.row('משתמש', root.VT.ui.userPicker.create(options, picked, (v) => { picked = v; }, { label: 'משתמש' })),
      h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn btn-primary', onClick: go }, 'המשך')));
  }

  /**
   * Shows the identity screen in `container` until the user picks or registers.
   * @param {Object} ctx @param {HTMLElement} container @returns {Promise<{id:string,name:string,roles:string[]}>}
   */
  async function chooseUser(ctx, container) {
    const usersDoc = await freshUsers(ctx);
    return new Promise((resolve) => {
      const done = (user) => { rememberUser(user.id); resolve(user); };
      const readOnly = ctx.readOnly;
      root.VT.dom.mount(container, h('div', { class: 'auth-screen' },
        h('div', { class: 'auth-brand' }, h('span', { class: 'app-logo', 'aria-hidden': 'true' }), 'מעקב גירסאות'),
        h('div', { class: 'view-header' }, h('div', { class: 'view-title' }, h('h2', null, 'מי אתם?'), h('p', { class: 'view-subtitle' }, 'בחרו משתמש קיים או הירשמו בפעם הראשונה.'))),
        readOnly ? h('div', { class: 'banner banner-readonly' }, 'קובץ המשתמשים נכתב בגירסה חדשה יותר של הכלי: אפשר לבחור משתמש קיים אך לא להירשם.') : null,
        pickCard(ctx, usersDoc, done), readOnly ? null : claimCard(ctx, usersDoc, done), readOnly ? null : registrationCard(ctx, done)));
    });
  }

  /**
   * Resolves the signed-in user: the stored id if it is still valid, otherwise shows the identity screen.
   * @param {Object} ctx @param {HTMLElement} container @returns {Promise<{id:string,name:string,roles:string[]}>}
   */
  async function ensureUser(ctx, container) {
    const usersDoc = await freshUsers(ctx);
    const known = I.currentUser(usersDoc, storedUserId());
    return known || chooseUser(ctx, container);
  }

  /** Signs out and shows the identity screen again. @param {Object} ctx @param {HTMLElement} container @returns {Promise<{id:string,name:string,roles:string[]}>} */
  async function switchUser(ctx, container) {
    rememberUser(null);
    const user = await chooseUser(ctx, container);
    ctx.setUser(user);
    return user;
  }

  /** Modal to edit the signed-in user's own name and roles (recorded as a normal element change); roles are read-only when only a permissions manager assigns them. @param {Object} ctx @returns {Promise<void>} */
  async function editRoles(ctx) {
    const usersDoc = await freshUsers(ctx);
    const el = usersDoc.users[ctx.user.id];
    if (!el) throw new Error('המשתמש הנוכחי לא נמצא בקובץ המשתמשים');
    let roles = U.positionsOf(el);
    let name = el.name;
    const positions = SET.positionsOf(ctx.settings).list;
    const allIds = positions.map((r) => r.id);
    const activeIds = SET.activeRoles(ctx.settings).map((r) => r.id);
    // under enforcement only a permissions.manage holder assigns positions (to anyone, themself included): everyone else sees theirs read-only
    const locked = !!ctx.access && ctx.access.enforcement === 'on' && !ctx.access.can('permissions.manage');
    const boxes = positions.filter((r) => !r.hidden || roles.indexOf(r.id) !== -1)
      .map((r) => C.checkbox(r.name, roles.indexOf(r.id) !== -1, (on) => { roles = I.toggleRole(roles, r.id, on); }, locked));
    const answer = await modal.open({
      title: 'התפקידים שלי',
      body: [C.row('שם מלא', C.text(name, (v) => { name = v; }, { autocomplete: 'off' })), h('p', { class: 'muted' }, 'ת״ז ' + U.maskNationalId(el.nationalId)),
        locked ? h('p', { class: 'muted' }, 'התפקידים נקבעים על ידי מנהל הרשאות.') : null, h('div', { class: 'check-group' }, boxes)],
      buttons: [{ label: 'שמירה', kind: 'primary', value: 'ok' }, { label: 'ביטול', value: null }],
      validate: (v) => {
        if (v !== 'ok') return null;
        const codes = (name.trim() ? [] : ['name']).concat(locked ? [] : I.validateRolesEdit(roles, allIds, activeIds));
        return codes.map(I.errorText).join('\n') || null;
      }
    });
    if (answer !== 'ok') return;
    const session = S.createSession(usersDoc, { actor: ctx.user, now: ctx.now });
    session.set('user:' + ctx.user.id, U.selfContent(el, name, locked ? null : roles, isModern(usersDoc)));
    const out = await ctx.save(USERS_PATH, session);
    if (out.status !== 'saved') return;
    ctx.setUsersDoc(session.base);
    ctx.setUser(I.currentUser(session.base, ctx.user.id));
  }

  /** A rejected user sends the same request again (status back to pending). @param {Object} ctx @returns {Promise<void>} */
  async function resend(ctx) {
    const usersDoc = await freshUsers(ctx);
    const el = usersDoc.users[ctx.user.id];
    if (el && U.statusOf(el) === 'rejected') {
      const session = S.createSession(usersDoc, { actor: ctx.user, now: ctx.now });
      session.set('user:' + ctx.user.id, U.resendContent(el));
      const out = await ctx.save(USERS_PATH, session);
      if (out.status !== 'saved') return;
      ctx.setUsersDoc(session.base);
    }
    await ctx.recheckPending(); // shows whatever applies now: the waiting screen, or the app
  }

  /**
   * The only screen of a user who is not approved: waiting for approval, or the request was rejected (they hold no permission object).
   * @param {HTMLElement} container @param {Object} ctx @param {'pending'|'rejected'} gate from identity.gateOf @returns {void}
   */
  function renderGate(container, ctx, gate) {
    const rec = (ctx.usersDoc.users || {})[ctx.user.id] || {};
    const names = (rec.requestedPositions || []).map((id) => SET.roleName(ctx.settings, id)).join(', ');
    const rejected = gate === 'rejected';
    const run = (label, fn) => () => Promise.resolve().then(fn).catch((e) => toast.reportError(label, e));
    const check = async () => { if ((await ctx.recheckPending()) === 'pending') toast.show('info', 'ההרשמה עדיין ממתינה לאישור'); };
    const primary = rejected
      ? (ctx.readOnly ? null : h('button', { type: 'button', class: 'btn btn-primary', onClick: run('שליחת הבקשה', () => resend(ctx)) }, 'שליחת הבקשה מחדש'))
      : h('button', { type: 'button', class: 'btn btn-primary', onClick: run('בדיקת סטטוס', check) }, 'בדיקה מחדש');
    root.VT.dom.mount(container, h('div', { class: 'auth-screen' },
      h('div', { class: 'auth-brand' }, h('span', { class: 'app-logo', 'aria-hidden': 'true' }), 'מעקב גירסאות'),
      h('div', { class: 'card' },
        h('h3', null, rejected ? 'הבקשה נדחתה' : 'ההרשמה ממתינה לאישור'),
        h('p', null, 'שלום ' + ctx.user.name + (rejected ? ', מנהל הרשאות דחה את בקשת ההצטרפות.' : ', ההרשמה נקלטה. מנהל הרשאות צריך לאשר אותה לפני שאפשר להשתמש בכלי.')),
        rejected && rec.rejectReason ? h('p', null, 'סיבת הדחייה: ' + rec.rejectReason) : null,
        names ? h('p', { class: 'muted' }, 'התפקידים שביקשת: ' + names) : null,
        h('div', { class: 'form-actions' }, primary,
          h('button', { type: 'button', class: 'btn', onClick: run('החלפת משתמש', () => ctx.switchUser()) }, 'החלפת משתמש')))));
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.identity = { ensureUser, switchUser, editRoles, renderGate };
})(window);
