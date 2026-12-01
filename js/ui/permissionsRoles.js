// Permissions screen, roles part: the roles table (add, rename, hide, guarded delete), the object matrix of the selected role, and the position-to-roles mapping card.
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const PERM = VT.permissions;
  const ADM = VT.permissionsAdmin;
  const SET = VT.settings;
  const C = VT.ui.controls;
  const modal = VT.ui.modal;
  const toast = VT.ui.toast;

  const ROLE_ERRORS = { name: 'יש להזין שם', duplicate: 'רול בשם הזה כבר קיים', unknown: 'הרול לא נמצא', in_use: 'הרול בשימוש ולא ניתן למחוק אותו. אפשר להסתיר אותו במקום.' };
  const roleName = (role) => role.name || role.id;

  /** Applies a role-list result to the permissions session, or shows its error. @returns {boolean} true when applied */
  function apply(env, result) {
    if (!result.ok) { toast.show('error', ROLE_ERRORS[result.error] || result.error); return false; }
    env.permsSession.set('roles', result.content);
    return true;
  }

  /**
   * @param {Object} env permissions screen environment (ctx, permsSession, users(), perms(), state, draw)
   * @returns {HTMLElement} the roles card
   */
  function rolesCard(env) {
    const roles = env.perms().roles.list;
    const run = (label, fn) => () => Promise.resolve().then(fn).then(env.draw).catch((e) => toast.reportError(label, e));
    const rename = async (r) => {
      const name = await modal.prompt('שינוי שם רול', 'שם הרול', { initial: r.name });
      if (name) apply(env, ADM.renameRole(env.perms(), r.id, name));
    };
    const remove = async (r) => {
      const usage = ADM.roleUsage(r.id, env.perms(), env.users());
      const blocked = ADM.deleteRole(env.perms(), r.id, usage);
      if (!blocked.ok) {
        const parts = [usage.positions ? usage.positions + ' תפקידים' : '', usage.users ? usage.users + ' משתמשים' : ''].filter(Boolean);
        toast.show('error', (ROLE_ERRORS[blocked.error] || blocked.error) + (parts.length ? ' בשימוש אצל: ' + parts.join(', ') + '.' : ''));
        return;
      }
      if (await modal.confirm('מחיקת רול', 'למחוק את הרול "' + roleName(r) + '"?\nהמחיקה סופית. הסתרה בטוחה יותר.', { okLabel: 'מחיקה', danger: true })) {
        if (env.state.selectedRole === r.id) env.state.selectedRole = null;
        apply(env, blocked);
      }
    };
    const row = (r) => h('tr', { class: r.hidden ? 'is-hidden' : '' },
      h('td', { class: 'settings-name' }, roleName(r), ' ', h('code', null, r.id)),
      h('td', null, String((r.objects || []).length) + ' אובייקטים', r.hidden ? h('span', { class: 'badge badge-readonly' }, 'מוסתר') : null),
      h('td', { class: 'settings-actions' }, h('div', { class: 'settings-actions-row' },
        h('button', { type: 'button', class: 'btn btn-small', onClick: run('בחירת רול', () => { env.state.selectedRole = r.id; }) }, 'עריכת אובייקטים'),
        h('button', { type: 'button', class: 'btn btn-small', onClick: run('שינוי שם רול', () => rename(r)) }, 'שינוי שם'),
        h('button', { type: 'button', class: 'btn btn-small', onClick: run('הסתרת רול', () => { apply(env, ADM.setRoleHidden(env.perms(), r.id, !r.hidden)); }) }, r.hidden ? 'שחזור' : 'הסתרה'),
        h('button', { type: 'button', class: 'btn btn-small settings-delete', onClick: run('מחיקת רול', () => remove(r)) }, 'מחיקה'))));
    const input = C.text('', () => {}, { placeholder: 'שם רול חדש' });
    const add = () => { if (apply(env, ADM.addRole(env.perms(), input.value))) input.value = ''; };
    return h('div', { class: 'card' }, h('h3', null, 'רולים'),
      h('p', { class: 'muted' }, 'רול הוא חבילת הרשאות. הוא גלובלי, והחברות במערכת או בגירסה קובעת איפה ההרשאות תקפות.'),
      h('div', { class: 'table-wrap' }, h('table', { class: 'data settings-table' }, h('tbody', null, roles.map(row)))),
      h('div', { class: 'list-row' }, input, h('button', { type: 'button', class: 'btn btn-small', onClick: run('הוספת רול', add) }, '+ הוספה')));
  }

  /** @param {Object} env @returns {HTMLElement|null} the object matrix of the selected role (checkboxes grouped like the catalog, each with its description), or null when none is selected */
  function matrixCard(env) {
    const role = env.perms().roles.list.find((r) => r.id === env.state.selectedRole);
    if (!role) return null;
    const toggle = (objectId) => (on) => {
      const current = (env.perms().roles.list.find((r) => r.id === role.id).objects || []).slice();
      const next = on ? current.concat([objectId]) : current.filter((o) => o !== objectId);
      apply(env, ADM.setRoleObjects(env.perms(), role.id, next));
      env.draw();
    };
    const groups = PERM.GROUPS.map((g) => h('div', { class: 'matrix-group' }, h('h4', null, g),
      PERM.CATALOG.filter((o) => o.group === g).map((o) => h('div', { class: 'matrix-row' },
        C.checkbox(o.label, (role.objects || []).indexOf(o.id) !== -1, toggle(o.id)), h('div', { class: 'muted' }, o.description)))));
    return h('div', { class: 'card' }, h('h3', null, 'אובייקטי הרול: ' + roleName(role)), groups);
  }

  /** @param {Object} env @returns {HTMLElement} one row per position with a checkbox per visible role (writes positionRole:<position>) */
  function positionsCard(env) {
    const roles = env.perms().roles.list.filter((r) => !r.hidden);
    const positions = SET.positionsOf(env.ctx.settings).list.filter((p) => !p.hidden && /^[a-z][a-z0-9_]*$/.test(p.id));
    const mapped = (id) => {
      const el = env.perms().positionRoles && env.perms().positionRoles[id];
      return el && Array.isArray(el.roleIds) ? el.roleIds : [];
    };
    const rows = positions.map((p) => {
      const current = mapped(p.id);
      const boxes = roles.map((r) => C.checkbox(roleName(r), current.indexOf(r.id) !== -1, (on) => {
        const now = mapped(p.id);
        env.permsSession.set('positionRole:' + p.id, ADM.positionRolesContent(on ? now.concat([r.id]) : now.filter((x) => x !== r.id)));
        env.draw();
      }));
      return C.row(p.name, h('div', { class: 'check-group' }, boxes));
    });
    return h('div', { class: 'card' }, h('h3', null, 'תפקידים לרולים'),
      h('p', { class: 'muted' }, 'כל מי שמחזיק בתפקיד מקבל את כל הרולים שסומנו לו. שינוי כאן משפיע על כל המחזיקים בתפקיד.'), rows);
  }

  VT.ui.permissionsRoles = { rolesCard, matrixCard, positionsCard };
})(window);
