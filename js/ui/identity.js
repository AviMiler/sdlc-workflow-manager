// Identity UI (SPEC 5.1): first-run self-registration or picking an existing user, userId in localStorage, switch user, edit own roles; ids shown masked.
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
    if (r.state !== 'ok' && r.state !== 'newer') throw new Error('קובץ המשתמשים אינו קריא (' + r.state + '): ' + (r.error || USERS_PATH));
    ctx.setUsersDoc(r.doc);
    return r.doc;
  }

  async function register(ctx, input) {
    const usersDoc = await freshUsers(ctx);
    const roleIds = SET.activeRoles(ctx.settings).map((r) => r.id);
    const v = U.validateRegistration(usersDoc, input, roleIds);
    if (!v.ok) return { errors: v.errors.map(I.errorText) };
    const built = U.buildUser(input, ctx.now());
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
    const roles = SET.activeRoles(ctx.settings).map((r) => C.checkbox(r.name, false, (on) => { input.roles = I.toggleRole(input.roles, r.id, on); }));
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
        'נשמרת בקובץ המשתמשים בתיקיית הכלי ומוצגת ממוסכת בלבד. אינה נשמרת בקבצי הגירסאות.'),
      C.row('תפקידים (אחד או יותר)', h('div', { class: 'check-group' }, roles)),
      errors, h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn btn-primary', onClick: submit }, 'הרשמה והמשך')));
  }

  function pickCard(ctx, usersDoc, onDone) {
    const users = U.listUsers(usersDoc);
    if (!users.length) return null;
    let picked = users[0].id;
    const options = users.map((u) => ({ id: u.id, label: u.name + ' (ת״ז ' + u.maskedId + ')' }));
    const go = () => {
      const user = I.currentUser(usersDoc, picked);
      if (user) onDone(user); else toast.show('error', 'המשתמש שנבחר אינו זמין');
    };
    return h('div', { class: 'card' }, h('h3', null, 'כבר רשומים? בחרו את עצמכם'),
      C.row('משתמש', C.select(options, picked, (v) => { picked = v; })),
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
        pickCard(ctx, usersDoc, done), readOnly ? null : registrationCard(ctx, done)));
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

  /** Modal to edit the signed-in user's own roles (recorded as a normal element change). @param {Object} ctx @returns {Promise<void>} */
  async function editRoles(ctx) {
    const usersDoc = await freshUsers(ctx);
    const el = usersDoc.users[ctx.user.id];
    if (!el) throw new Error('המשתמש הנוכחי לא נמצא בקובץ המשתמשים');
    let roles = (el.roles || []).slice();
    const allIds = ctx.settings.roles.list.map((r) => r.id);
    const boxes = ctx.settings.roles.list.filter((r) => !r.hidden || roles.indexOf(r.id) !== -1)
      .map((r) => C.checkbox(r.name, roles.indexOf(r.id) !== -1, (on) => { roles = I.toggleRole(roles, r.id, on); }));
    const answer = await modal.open({
      title: 'התפקידים שלי',
      body: [h('p', { class: 'muted' }, el.name + ' (ת״ז ' + U.maskNationalId(el.nationalId) + ')'), h('div', { class: 'check-group' }, boxes)],
      buttons: [{ label: 'שמור', kind: 'primary', value: 'ok' }, { label: 'ביטול', value: null }],
      validate: (v) => (v === 'ok' ? I.validateRolesEdit(roles, allIds).map(I.errorText).join('\n') || null : null)
    });
    if (answer !== 'ok') return;
    const session = S.createSession(usersDoc, { actor: ctx.user, now: ctx.now });
    session.set('user:' + ctx.user.id, U.rolesContent(el, roles));
    const out = await ctx.save(USERS_PATH, session);
    if (out.status !== 'saved') return;
    ctx.setUsersDoc(session.base);
    ctx.setUser(I.currentUser(session.base, ctx.user.id));
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.identity = { ensureUser, switchUser, editRoles };
})(window);
