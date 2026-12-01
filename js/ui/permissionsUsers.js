// Permissions screen, users part: the users table (status filter, approve/reject pending, edit positions and direct roles, hide), effective-permission summary and pre-provisioning of a user.
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const PERM = VT.permissions;
  const SET = VT.settings;
  const U = VT.users;
  const E = VT.elements;
  const I = VT.identity;
  const C = VT.ui.controls;
  const modal = VT.ui.modal;
  const toast = VT.ui.toast;

  const STATUS_TEXT = { active: 'פעיל', pending: 'ממתין לאישור', provisioned: 'הוקם מראש' };
  const FILTERS = [{ id: 'all', label: 'הכול' }, { id: 'active', label: 'פעילים' }, { id: 'pending', label: 'ממתינים לאישור' }, { id: 'provisioned', label: 'הוקמו מראש' }, { id: 'hidden', label: 'מוסתרים' }];

  /** @param {Object} env @returns {boolean} true when the users file is at schema 2 (positions key) */
  const modern = (env) => (env.users().schemaVersion || 1) >= 2;

  /** Checkbox group over `items` ({id,name}) that edits the `chosen` array in place. */
  function checkGroup(items, chosen) {
    return h('div', { class: 'check-group' }, items.map((x) => C.checkbox(x.name || x.id, chosen.indexOf(x.id) !== -1, (on) => {
      const i = chosen.indexOf(x.id);
      if (on && i === -1) chosen.push(x.id); else if (!on && i !== -1) chosen.splice(i, 1);
    })));
  }

  function usersCard(env) {
    const { ctx } = env;
    const positions = SET.positionsOf(ctx.settings).list.filter((p) => !p.hidden);
    const roles = env.perms().roles.list.filter((r) => !r.hidden);
    const nameOfPosition = (id) => SET.roleName(ctx.settings, id);
    const nameOfRole = (id) => { const r = env.perms().roles.list.find((x) => x.id === id); return r ? r.name || r.id : id; };
    const run = (label, fn) => () => Promise.resolve().then(fn).then(env.draw).catch((e) => toast.reportError(label, e));
    const setUser = (id, content) => env.usersSession.set('user:' + id, content);
    const elOf = (id) => env.users().users[id];

    const approve = async (id) => {
      const el = elOf(id);
      const chosen = (el.requestedPositions || []).filter((p) => positions.some((x) => x.id === p));
      const ok = await modal.open({ title: 'אישור משתמש: ' + el.name, body: [h('p', { class: 'muted' }, 'התפקידים שביקש מסומנים. אפשר לשנות לפני האישור.'), checkGroup(positions, chosen)],
        buttons: [{ label: 'אישור', kind: 'primary', value: 'ok' }, { label: 'ביטול', value: null }] });
      if (ok === 'ok') setUser(id, U.approveContent(el, chosen));
    };
    const edit = async (id) => {
      const el = elOf(id);
      const chosen = U.positionsOf(el);
      const direct = (el.directRoles || []).slice();
      const ok = await modal.open({ title: 'עריכת תפקידים: ' + el.name,
        body: [h('h4', null, 'תפקידים'), checkGroup(positions, chosen), h('h4', null, 'רולים ישירים (חריגה)'), checkGroup(roles, direct)],
        buttons: [{ label: 'שמור', kind: 'primary', value: 'ok' }, { label: 'ביטול', value: null }] });
      if (ok !== 'ok') return;
      const content = modern(env) ? U.positionsContent(el, chosen) : U.rolesContent(el, chosen);
      if (direct.length || el.directRoles) content.directRoles = direct;
      setUser(id, content);
    };
    const hide = (id, on) => setUser(id, Object.assign(E.contentOf(elOf(id)), { hidden: on }));

    const filter = env.state.usersFilter || 'all';
    const list = U.listUsers(env.users(), { includeHidden: true }).filter((u) => (filter === 'hidden' ? u.hidden : !u.hidden && (filter === 'all' || u.status === filter)));
    const row = (u) => {
      const el = elOf(u.id);
      const objects = PERM.effectiveObjects(PERM.userRecord(env.users(), u.id), env.perms());
      const requested = u.status === 'pending' ? (el.requestedPositions || []).map(nameOfPosition).join(', ') : '';
      return h('tr', { class: u.hidden ? 'is-hidden' : '' },
        h('td', { class: 'settings-name' }, u.name), h('td', { class: 'ltr' }, u.maskedId),
        h('td', null, STATUS_TEXT[u.status] || u.status),
        h('td', null, u.roles.map(nameOfPosition).join(', '), requested ? ' (ביקש: ' + requested + ')' : ''),
        h('td', null, (el.directRoles || []).map(nameOfRole).join(', ')),
        h('td', { title: objects.map((o) => PERM.CATALOG_BY_ID[o].label).join(', ') }, objects.length + ' הרשאות'),
        h('td', { class: 'settings-actions' }, h('div', { class: 'settings-actions-row' },
          u.status === 'pending' && !u.hidden ? [h('button', { type: 'button', class: 'btn btn-small', onClick: run('אישור משתמש', () => approve(u.id)) }, 'אישור'),
            h('button', { type: 'button', class: 'btn btn-small', onClick: run('דחיית משתמש', () => hide(u.id, true)) }, 'דחייה')] : null,
          h('button', { type: 'button', class: 'btn btn-small', onClick: run('עריכת תפקידים', () => edit(u.id)) }, 'עריכת תפקידים'),
          h('button', { type: 'button', class: 'btn btn-small', onClick: run('הסתרת משתמש', () => hide(u.id, !u.hidden)) }, u.hidden ? 'שחזור' : 'הסתרה'))));
    };
    const head = ['שם', 'ת״ז', 'סטטוס', 'תפקידים', 'רולים ישירים', 'הרשאות אפקטיביות', 'פעולות'];
    return h('div', { class: 'card' }, h('h3', null, 'משתמשים'),
      C.row('סינון', C.select(FILTERS, filter, (v) => { env.state.usersFilter = v; env.draw(); })),
      list.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'data settings-table' }, h('thead', null, h('tr', null, head.map((t) => h('th', null, t)))), h('tbody', null, list.map(row))))
        : h('p', { class: 'muted' }, 'אין משתמשים להצגה.'),
      provisionForm(env, positions));
  }

  /** The "set up a user in advance" form (name, national id, positions). */
  function provisionForm(env, positions) {
    const input = { name: '', nationalId: '', positions: [] };
    const errors = h('div', { class: 'form-error', role: 'alert', hidden: true });
    const submit = () => {
      const v = U.validateRegistration(env.users(), { name: input.name, nationalId: input.nationalId, roles: input.positions }, positions.map((p) => p.id));
      errors.hidden = v.ok;
      VT.dom.mount(errors, v.errors.map((c) => h('div', null, I.errorText(c))));
      if (!v.ok) return;
      const built = U.buildProvisionedUser({ name: input.name, nationalId: input.nationalId, positions: input.positions }, env.ctx.user, env.ctx.now());
      env.usersSession.addUser(built.id, built.element);
      env.draw();
    };
    return h('div', { class: 'provision-form' }, h('h4', null, 'הקמת משתמש מראש'),
      h('p', { class: 'muted' }, 'האדם יזין את תעודת הזהות בכניסה הראשונה ויקושר לרשומה.'),
      C.row('שם מלא', C.text('', (v) => { input.name = v; }, { placeholder: 'שם מלא' })),
      C.row('תעודת זהות', C.text('', (v) => { input.nationalId = v.trim(); }, { class: 'ltr', inputmode: 'numeric', maxlength: '9', autocomplete: 'off', placeholder: 'תעודת זהות' })),
      C.row('תפקידים', checkGroup(positions, input.positions)),
      errors, h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'btn btn-small', onClick: submit }, 'הקמה')));
  }

  VT.ui.permissionsUsers = { usersCard };
})(window);
