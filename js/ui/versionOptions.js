// Option lists shared by the version screens: version types, statuses, and product / user pickers built from settings and users.json (no national ids).
(function (root) {
  'use strict';
  const U = root.VT.users;

  const VERSION_TYPES = [{ id: 'major', label: 'Major' }, { id: 'minor', label: 'Minor' }, { id: 'hotfix', label: 'Hotfix' }, { id: 'emergency', label: 'חירום' }];
  const STATUSES = [
    { id: 'planning', label: 'תכנון' }, { id: 'development', label: 'פיתוח' }, { id: 'testing', label: 'בדיקות' }, { id: 'ready', label: 'מוכן לשחרור' },
    { id: 'released', label: 'שוחרר' }, { id: 'cancelled', label: 'בוטל' }, { id: 'on_hold', label: 'מושהה' }
  ];

  /** @param {string} id @returns {string} status label (the id if unknown) */
  const statusLabel = (id) => { const s = STATUSES.find((x) => x.id === id); return s ? s.label : id; };

  /**
   * @param {{usersDoc:Object}} ctx @param {string} [currentId] kept in the list even if hidden or lacking the role @param {string|null} [role] only users with this role
   * @returns {{id:string,label:string}[]} picker options, first one is "no user"
   */
  function userOptions(ctx, currentId, role) {
    const list = U.listUsers(ctx.usersDoc, { includeHidden: true })
      .filter((u) => u.id === currentId || (!u.hidden && (!role || u.roles.indexOf(role) !== -1)));
    return [{ id: '', label: '—' }].concat(list.map((u) => ({ id: u.id, label: u.name })));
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

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.versionOptions = { VERSION_TYPES, STATUSES, statusLabel, userOptions, userName, productOptions };
})(window);
