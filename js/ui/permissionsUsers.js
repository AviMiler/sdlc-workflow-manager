// Permissions screen, "משתמשים" tab: the users card (search, status filter with counts, rows with chips, approve/reject (with an optional reason), "more" menu for editing positions and direct roles, hide, delete) and the pre-provisioning dialog.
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
  const K = VT.ui.permissionsKit;
  const modal = VT.ui.modal;
  const toast = VT.ui.toast;

  const FILTERS = [{ id: 'all', label: 'הכול' }, { id: 'active', label: 'פעילים' }, { id: 'pending', label: 'ממתינים לאישור' }, { id: 'provisioned', label: 'הוקמו מראש' }, { id: 'rejected', label: 'נדחו' }, { id: 'hidden', label: 'מוסתרים' }];
  const HEAD = ['משתמש', 'ת״ז', 'סטטוס', 'תפקידים', 'רולים ישירים', 'הרשאות אפקטיביות', ''];
  const matches = (filter, u) => (filter === 'hidden' ? u.hidden : !u.hidden && (filter === 'all' || u.status === filter));

  /** @param {Object} env @returns {boolean} true when the users file is at schema 2 (positions key) */
  const modern = (env) => (env.users().schemaVersion || 1) >= 2;

  /** Checkbox group over `items` ({id,name}) that edits the `chosen` array in place. */
  function checkGroup(items, chosen) {
    return h('div', { class: 'check-group' }, items.map((x) => C.checkbox(x.name || x.id, chosen.indexOf(x.id) !== -1, (on) => {
      const i = chosen.indexOf(x.id);
      if (on && i === -1) chosen.push(x.id); else if (!on && i !== -1) chosen.splice(i, 1);
    })));
  }

  /** The "set up a user in advance" dialog (name, national id, positions); stays open with the validation message until the input is valid, then adds the user to the users session. */
  async function provision(env, positions) {
    const input = { name: '', nationalId: '', positions: [] };
    const check = () => U.validateRegistration(env.users(), { name: input.name, nationalId: input.nationalId, roles: input.positions }, positions.map((p) => p.id));
    const form = h('div', { class: 'provision-form' },
      h('p', { class: 'muted' }, 'האדם יזין את תעודת הזהות בכניסה הראשונה ויקושר לרשומה.'),
      C.row('שם מלא', C.text('', (v) => { input.name = v; }, { placeholder: 'שם מלא' })),
      C.row('תעודת זהות', C.text('', (v) => { input.nationalId = v.trim(); }, { class: 'ltr', inputmode: 'numeric', maxlength: '9', autocomplete: 'off', placeholder: 'תעודת זהות' })),
      C.row('תפקידים', checkGroup(positions, input.positions)));
    const ok = await modal.open({ title: 'הקמת משתמש מראש', body: form, buttons: [{ label: 'הקמה', kind: 'primary', value: 'ok' }, { label: 'ביטול', value: null }],
      validate: (v) => { const r = v === 'ok' ? check() : { ok: true }; return r.ok ? null : r.errors.map((c) => I.errorText(c)).join(' · '); } });
    if (ok !== 'ok') return;
    const built = U.buildProvisionedUser({ name: input.name, nationalId: input.nationalId, positions: input.positions }, env.ctx.user, env.ctx.now());
    env.usersSession.addUser(built.id, built.element);
  }

  /**
   * @param {Object} env permissions screen environment (ctx, usersSession, users(), perms(), state, nodes, draw)
   * @returns {HTMLElement} the users card
   */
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
        buttons: [{ label: 'אישור', kind: 'primary', value: 'ok' }, { label: 'ביטול', value: null }],
        validate: (v) => (v === 'ok' && positions.length && !chosen.length ? I.errorText('roles') : null) });
      if (ok === 'ok') setUser(id, U.approveContent(el, chosen));
    };
    const reject = async (id) => {
      const el = elOf(id);
      let reason = '';
      const ok = await modal.open({ title: 'דחיית בקשה: ' + el.name, body: C.row('סיבת הדחייה (לא חובה)', C.textarea('', (v) => { reason = v; }, { rows: '3' }), 'תוצג למי ששלח את הבקשה.'),
        buttons: [{ label: 'דחיית הבקשה', kind: 'danger', value: 'ok' }, { label: 'ביטול', value: null }] });
      if (ok === 'ok') setUser(id, U.rejectContent(el, reason));
    };
    const edit = async (id) => {
      const el = elOf(id);
      const chosen = U.positionsOf(el);
      const direct = (el.directRoles || []).slice();
      const ok = await modal.open({ title: 'עריכת תפקידים: ' + el.name,
        body: [h('h4', null, 'תפקידים'), checkGroup(positions, chosen), h('h4', null, 'רולים ישירים (חריגה)'), checkGroup(roles, direct)],
        buttons: [{ label: 'שמירה', kind: 'primary', value: 'ok' }, { label: 'ביטול', value: null }] });
      if (ok !== 'ok') return;
      const content = modern(env) ? U.positionsContent(el, chosen) : U.rolesContent(el, chosen);
      if (direct.length || el.directRoles) content.directRoles = direct;
      setUser(id, content);
    };
    const hide = (id, on) => setUser(id, Object.assign(E.contentOf(elOf(id)), { hidden: on }));

    const erase = async (id) => {
      const name = elOf(id).name;
      const remove = (s) => s.remove('user:' + id);
      const PD = VT.ui.permanentDelete;
      if (await PD.inUse(ctx, 'config/users.json', env.usersSession.base, remove)) return;
      if (await PD.confirm('מחיקת משתמש', 'את המשתמש "' + name + '"', 'גירסאות בארכיון לא נבדקו, ובהן יוצג מזהה במקום השם. המחיקה תתבצע בשמירה.')) remove(env.usersSession);
    };

    const all = U.listUsers(env.users(), { includeHidden: true });
    const filter = env.state.usersFilter || 'all';
    const chips = (names, variant) => names.map((n) => C.chip(n, variant));
    const row = (u) => {
      const el = elOf(u.id);
      const objects = PERM.effectiveObjects(PERM.userRecord(env.users(), u.id), env.perms());
      const requested = u.status === 'pending' || u.status === 'rejected' ? (el.requestedPositions || []).map(nameOfPosition) : [];
      const direct = (el.directRoles || []).map(nameOfRole);
      const pending = u.status === 'pending' && !u.hidden;
      const approvable = pending || (u.status === 'rejected' && !u.hidden);
      return h('tr', { class: u.hidden ? 'is-hidden' : '', dataset: { search: u.name + ' ' + u.maskedId } },
        h('td', null, K.person(u.name)), h('td', { class: 'ltr perm-id' }, u.maskedId), h('td', { title: u.status === 'rejected' && el.rejectReason ? 'סיבת הדחייה: ' + el.rejectReason : null }, K.statusChip(u.status, u.hidden)),
        h('td', null, h('div', { class: 'perm-chips' }, chips(u.roles.map(nameOfPosition), 'neutral'), requested.map((n) => h('span', { class: 'chip chip-requested' }, 'ביקש: ' + n)), u.roles.length || requested.length ? null : h('span', { class: 'muted' }, '—'))),
        h('td', null, h('div', { class: 'perm-chips' }, direct.length ? chips(direct, 'primary') : h('span', { class: 'muted' }, '—'))),
        h('td', { title: objects.map((o) => PERM.CATALOG_BY_ID[o].label).join(', ') }, VT.format.countText(objects.length, 'הרשאה אחת', 'הרשאות')),
        h('td', { class: 'perm-actions' }, h('div', { class: 'perm-row-actions' },
          approvable ? h('button', { type: 'button', class: 'btn btn-small', onClick: run('אישור משתמש', () => approve(u.id)) }, 'אישור') : null,
          pending ? h('button', { type: 'button', class: 'btn btn-ghost btn-small', onClick: run('דחיית משתמש', () => reject(u.id)) }, 'דחייה') : null,
          C.menu({ icon: 'more', title: 'פעולות נוספות' }, [
            { label: 'עריכת תפקידים', icon: 'edit', onSelect: run('עריכת תפקידים', () => edit(u.id)) },
            { label: u.hidden ? 'שחזור' : 'הסתרה', icon: u.hidden ? 'eye' : 'hide', onSelect: run('הסתרת משתמש', () => hide(u.id, !u.hidden)) },
            { label: 'מחיקה', icon: 'x', danger: true, onSelect: run('מחיקת משתמש', () => erase(u.id)) }]))));
    };
    const shown = all.filter((u) => matches(filter, u));
    const rows = shown.map(row);
    const miss = h('tr', { class: 'perm-miss', hidden: true }, h('td', { colspan: String(HEAD.length) }, h('span', { class: 'muted' }, 'לא נמצאו משתמשים התואמים לחיפוש')));
    const search = K.searchBox(env, 'users-search', 'חיפוש משתמש', env.state.usersQuery, (v) => { env.state.usersQuery = v; K.filterRows(rows, v, miss); });
    const options = FILTERS.map((f) => ({ id: f.id, label: f.label + ' (' + all.filter((u) => matches(f.id, u)).length + ')' }));
    const seg = C.seg(options, filter, (v) => { env.state.usersFilter = v; env.redraw(); }, { label: 'סינון לפי סטטוס' });
    Array.from(seg.children).forEach((b) => K.focusKey(env, 'ufilter:' + b.dataset.value, b));
    K.filterRows(rows, env.state.usersQuery, miss);
    const add = h('button', { type: 'button', class: 'btn btn-primary', onClick: run('הקמת משתמש מראש', () => provision(env, positions)) }, C.icon('add'), 'הקמת משתמש מראש');
    return h('div', { class: 'card' }, h('h3', null, 'משתמשים'),
      h('div', { class: 'perm-toolbar' }, search, seg, h('span', { class: 'perm-toolbar-gap' }), add),
      shown.length ? h('div', { class: 'table-wrap perm-table-wrap' }, h('table', { class: 'data perm-users' }, h('thead', null, h('tr', null, HEAD.map((t) => h('th', null, t)))), h('tbody', null, rows, miss)))
        : C.emptyState({ icon: 'person', title: 'אין משתמשים להצגה', text: 'אין משתמשים במצב שנבחר.' }));
  }

  VT.ui.permissionsUsers = { usersCard };
})(window);
