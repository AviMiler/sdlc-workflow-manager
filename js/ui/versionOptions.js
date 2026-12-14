// Option lists shared by the version screens: statuses, and product / user pickers built from settings and users.json (no national ids).
(function (root) {
  'use strict';
  const U = root.VT.users;

  /** The lifecycle of a version (SPEC 5.4): there is no manual planning/development/testing/ready status; those old stored values all read as "active". */
  const STATUSES = [{ id: 'active', label: 'פעיל' }, { id: 'on_hold', label: 'מושהה' }, { id: 'released', label: 'שוחרר' }, { id: 'cancelled', label: 'בוטל' }];

  /** @param {string} id stored status or lifecycle @returns {string} label of its lifecycle ("פעיל" for any old active value) */
  const statusLabel = (id) => { const s = STATUSES.find((x) => x.id === root.VT.compute.lifecycleOf(id)); return s ? s.label : id; };

  /** @param {{settings:Object}} ctx @param {{roles?:string[]}} u @returns {string} the user's position names, comma-separated */
  function positionNames(ctx, u) {
    return (u.roles || []).map((r) => root.VT.settings.roleName(ctx.settings, r)).join(', ');
  }

  /**
   * @param {{usersDoc:Object}} ctx @param {string} [currentId] kept in the list even if hidden or lacking the role @param {string|null} [role] only users with this role
   * @returns {{id:string,label:string}[]} picker options, first one is "no user"
   */
  function userOptions(ctx, currentId, role) {
    const list = U.listUsers(ctx.usersDoc, { includeHidden: true })
      .filter((u) => u.id === currentId || (!u.hidden && (!role || u.roles.indexOf(role) !== -1)));
    return [{ id: '', label: '—' }].concat(list.map((u) => ({ id: u.id, label: u.name, hint: positionNames(ctx, u) })));
  }

  /** @param {{usersDoc:Object}} ctx @param {string} id @returns {string} the user's name, or the id when unknown, or '' for no id */
  function userName(ctx, id) {
    const u = id && ctx.usersDoc && ctx.usersDoc.users ? ctx.usersDoc.users[id] : null;
    return u ? u.name : id || '';
  }

  /** @param {{settings:Object}} ctx @param {string} [currentId] kept even if hidden @returns {{id:string,label:string}[]} non-hidden products */
  function productOptions(ctx, currentId) {
    const list = ctx.settings.products.list.filter((p) => !p.hidden || p.id === currentId);
    return list.map((p) => ({ id: p.id, label: p.name }));
  }

  /** @param {{settings:Object}} ctx @returns {{id:string,label:string}[]} the tag catalog as picker options */
  function tagOptions(ctx) {
    return root.VT.settings.tagsOf(ctx.settings).map((t) => ({ id: t.id, label: t.name }));
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.versionOptions = { STATUSES, statusLabel, positionNames, userOptions, userName, productOptions, tagOptions };
})(window);
