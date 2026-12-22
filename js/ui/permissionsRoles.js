// Permissions screen, "רולים" tab: a searchable role list (add, select) beside the selected role's detail (rename, hide, guarded delete, catalog objects by group with select/clear all; an object a role holds automatically with another is shown ticked and locked).
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const PERM = VT.permissions;
  const ADM = VT.permissionsAdmin;
  const C = VT.ui.controls;
  const K = VT.ui.permissionsKit;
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

  /** @returns {Object|null} the selected role: the stored choice, else the first visible role, else any role (also stored in env.state.selectedRole) */
  function selectedRole(env, roles) {
    const role = roles.find((r) => r.id === env.state.selectedRole) || roles.find((r) => !r.hidden) || roles[0] || null;
    env.state.selectedRole = role ? role.id : null;
    return role;
  }

  /** The list card: search, one button per role, and the "new role" row. */
  function listCard(env, roles, selected, run) {
    const usage = (r) => ADM.roleUsage(r.id, env.perms(), env.users());
    const items = roles.map((r) => {
      const u = usage(r);
      const on = !!selected && selected.id === r.id;
      return K.focusKey(env, 'role:' + r.id, h('button', {
        type: 'button', class: 'role-item' + (on ? ' is-selected' : '') + (r.hidden ? ' is-hidden' : ''), dataset: { role: r.id, search: roleName(r) }, 'aria-current': on ? 'true' : null,
        onClick: run('בחירת רול', () => { env.state.selectedRole = r.id; })
      }, h('span', { class: 'role-item-top' }, h('strong', { class: 'role-item-name' }, roleName(r)), r.hidden ? C.chip('מוסתר', 'neutral') : null),
      h('span', { class: 'role-item-meta' }, VT.format.countText((r.objects || []).length, 'אובייקט אחד', 'אובייקטים') + ' · ' + VT.format.countText(u.positions, 'תפקיד אחד', 'תפקידים') + ' · ' + VT.format.countText(u.users, 'משתמש אחד', 'משתמשים'))));
    });
    const miss = h('p', { class: 'muted perm-miss', hidden: true }, 'לא נמצאו רולים');
    const search = K.searchBox(env, 'roles-search', 'חיפוש רול', env.state.rolesQuery, (v) => { env.state.rolesQuery = v; K.filterRows(items, v, miss); });
    const add = run('הוספת רול', () => {
      const built = ADM.addRole(env.perms(), env.state.newRoleName);
      if (apply(env, built)) { env.state.selectedRole = built.id; env.state.newRoleName = ''; env.state.rolesQuery = ''; }
    });
    const draft = K.focusKey(env, 'role-new', C.text(env.state.newRoleName, (v) => { env.state.newRoleName = v; }, { placeholder: 'שם רול חדש', 'aria-label': 'שם רול חדש', autocomplete: 'off' }));
    draft.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
    K.filterRows(items, env.state.rolesQuery, miss);
    return h('div', { class: 'card perm-roles-list' }, h('h3', null, 'רולים'),
      roles.length ? [search, h('div', { class: 'role-list' }, items), miss]
        : C.emptyState({ icon: 'permissions', title: 'אין עדיין רולים', text: 'רול הוא חבילת הרשאות. הוסיפו את הרול הראשון כדי להגדיר לו אובייקטים.' }),
      h('div', { class: 'perm-add-row' }, draft, h('button', { type: 'button', class: 'btn btn-small', onClick: add }, '+ הוספה')));
  }

  /** The detail card of one role: counter, rename/hide/delete, and its catalog objects grouped like the catalog. */
  function detailCard(env, role, run) {
    const rename = async () => {
      const name = await modal.prompt('שינוי שם רול', 'שם הרול', { initial: role.name });
      if (name) apply(env, ADM.renameRole(env.perms(), role.id, name));
    };
    const remove = async () => {
      const usage = ADM.roleUsage(role.id, env.perms(), env.users());
      const blocked = ADM.deleteRole(env.perms(), role.id, usage);
      if (!blocked.ok) {
        const parts = [usage.positions ? VT.format.countText(usage.positions, 'תפקיד אחד', 'תפקידים') : '', usage.users ? VT.format.countText(usage.users, 'משתמש אחד', 'משתמשים') : ''].filter(Boolean);
        toast.show('error', (ROLE_ERRORS[blocked.error] || blocked.error) + (parts.length ? ' בשימוש אצל: ' + parts.join(', ') + '.' : ''));
        return;
      }
      if (await VT.ui.permanentDelete.confirm('מחיקת רול', 'את הרול "' + roleName(role) + '"', 'הסתרה בטוחה יותר.')) {
        if (apply(env, blocked)) env.state.selectedRole = null;
      }
    };
    const current = () => (env.perms().roles.list.find((r) => r.id === role.id).objects || []).slice();
    const setObjects = (next) => { apply(env, ADM.setRoleObjects(env.perms(), role.id, next)); env.redraw(); };
    const held = PERM.withImplied(role.objects || []); // the objects granted automatically count and show as held (מ19)
    const chosen = held.filter((o) => PERM.CATALOG_BY_ID[o]).length;
    const groups = PERM.GROUPS.map((g) => {
      const inGroup = PERM.CATALOG.filter((o) => o.group === g);
      const ids = inGroup.map((o) => o.id);
      const k = ids.filter((id) => held.indexOf(id) !== -1).length;
      const all = k === ids.length;
      const bulk = () => setObjects(all ? current().filter((o) => ids.indexOf(o) === -1) : current().concat(ids.filter((o) => current().indexOf(o) === -1)));
      return h('div', { class: 'obj-group' },
        h('div', { class: 'obj-group-head' }, h('h4', null, g), h('span', { class: 'obj-group-count' }, k + '/' + ids.length),
          K.focusKey(env, 'bulk:' + g, h('button', { type: 'button', class: 'link-btn', onClick: bulk }, all ? 'ניקוי הכול' : 'בחירת הכול'))),
        inGroup.map((o) => {
          const by = PERM.impliedBy(o.id, role.objects || []);
          const box = C.checkbox(o.label, held.indexOf(o.id) !== -1, (on) => setObjects(on ? current().concat([o.id]) : current().filter((x) => x !== o.id)), !!by);
          K.focusKey(env, 'obj:' + o.id, box.children[0]);
          const note = by ? h('div', { class: 'obj-implied' }, 'ניתן אוטומטית עם ' + PERM.CATALOG_BY_ID[by].label) : null;
          return h('div', { class: 'obj-row' + (by ? ' is-implied' : '') }, box, h('div', { class: 'muted obj-desc' }, o.description, note), K.scopeTag(o.scope));
        }));
    });
    return h('div', { class: 'card perm-role-detail' },
      h('div', { class: 'role-detail-head' },
        h('h3', null, 'אובייקטי הרול: ' + roleName(role)), C.chip(chosen + '/' + PERM.CATALOG.length, 'primary'), role.hidden ? C.chip('מוסתר', 'neutral') : null,
        h('div', { class: 'role-detail-actions' },
          K.focusKey(env, 'rd:rename:' + role.id, h('button', { type: 'button', class: 'btn btn-ghost btn-small', onClick: run('שינוי שם רול', rename) }, 'שינוי שם')),
          K.focusKey(env, 'rd:hide:' + role.id, h('button', { type: 'button', class: 'btn btn-ghost btn-small', onClick: run('הסתרת רול', () => { apply(env, ADM.setRoleHidden(env.perms(), role.id, !role.hidden)); }) }, role.hidden ? 'שחזור' : 'הסתרה')),
          K.focusKey(env, 'rd:delete:' + role.id, h('button', { type: 'button', class: 'btn btn-ghost btn-small settings-delete', onClick: run('מחיקת רול', remove) }, 'מחיקה')))),
      h('p', { class: 'muted' }, 'רול הוא חבילת הרשאות. הוא גלובלי, והחברות במערכת או בגירסה קובעת איפה ההרשאות תקפות.'),
      groups);
  }

  /**
   * @param {Object} env permissions screen environment (ctx, permsSession, users(), perms(), state, nodes, draw)
   * @returns {HTMLElement} the roles tab content: list card and detail card side by side
   */
  function rolesPanel(env) {
    const roles = env.perms().roles.list;
    const run = (label, fn) => () => Promise.resolve().then(fn).then(env.draw).catch((e) => toast.reportError(label, e));
    const selected = selectedRole(env, roles);
    return h('div', { class: 'perm-split' + (selected ? '' : ' is-single') }, listCard(env, roles, selected, run), selected ? detailCard(env, selected, run) : null);
  }

  VT.ui.permissionsRoles = { rolesPanel };
})(window);
