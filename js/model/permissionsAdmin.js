// Permissions admin builders (pure): role list edits, usage counts and guarded delete, and the contents of position-role mappings and system memberships.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const IDS = isNode ? require('../core/ids.js') : root.VT.ids;
  const PERM = isNode ? require('./permissions.js') : root.VT.permissions;

  const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
  const unique = (list) => list.filter((x, i) => list.indexOf(x) === i);
  const rolesOf = (perms) => (perms && perms.roles && Array.isArray(perms.roles.list) ? perms.roles.list : []);
  const copyRole = (r) => Object.assign({}, r, { objects: (r.objects || []).slice() });

  /** Content for session.set('roles', content) with `change` applied to role `id`. @returns {{ok:true, content:{list:Object[]}}|{ok:false, error:'unknown'}} */
  function editRole(perms, id, change) {
    if (!rolesOf(perms).some((r) => r.id === id)) return { ok: false, error: 'unknown' };
    return { ok: true, content: { list: rolesOf(perms).map((r) => (r.id === id ? change(copyRole(r)) : copyRole(r))) } };
  }

  /**
   * Content for session.set('roles', content) with a new, empty role appended.
   * @param {Object} perms @param {string} name @param {() => number} [rng]
   * @returns {{ok:true, id:string, content:{list:Object[]}} | {ok:false, error:'name'|'duplicate'}}
   */
  function addRole(perms, name, rng) {
    const clean = String(name || '').trim();
    if (!clean) return { ok: false, error: 'name' };
    if (rolesOf(perms).some((r) => same(r.name, clean))) return { ok: false, error: 'duplicate' };
    const id = IDS.newId('rol', rng);
    return { ok: true, id, content: { list: rolesOf(perms).map(copyRole).concat([{ id, name: clean, objects: [], hidden: false }]) } };
  }

  /** @param {Object} perms @param {string} id @param {string} name @returns {{ok:boolean, content?:Object, error?:'name'|'unknown'|'duplicate'}} */
  function renameRole(perms, id, name) {
    const clean = String(name || '').trim();
    if (!clean) return { ok: false, error: 'name' };
    if (rolesOf(perms).some((r) => r.id !== id && same(r.name, clean))) return { ok: false, error: 'duplicate' };
    return editRole(perms, id, (r) => Object.assign(r, { name: clean }));
  }

  /** @param {Object} perms @param {string} id @param {boolean} hidden @returns {{ok:boolean, content?:Object, error?:'unknown'}} hiding retires a role without losing it */
  function setRoleHidden(perms, id, hidden) {
    return editRole(perms, id, (r) => Object.assign(r, { hidden: !!hidden }));
  }

  /**
   * Replaces a role's object list. Ids that are no longer in the code catalog are kept in the data (they are simply not checked, PERMISSIONS_DESIGN §9).
   * @param {Object} perms @param {string} id @param {string[]} objects chosen catalog object ids @returns {{ok:boolean, content?:Object, error?:'unknown'}}
   */
  function setRoleObjects(perms, id, objects) {
    return editRole(perms, id, (r) => {
      const chosen = unique(objects);
      const retained = (r.objects || []).filter((o) => !PERM.CATALOG_BY_ID[o] && chosen.indexOf(o) === -1);
      return Object.assign(r, { objects: chosen.concat(retained) });
    });
  }

  /**
   * What still references a role.
   * @param {string} id @param {Object} perms @param {{users?:Object}|null} usersDoc
   * @returns {{positions:number, users:number}} positions mapped to it; visible users holding it as a direct role
   */
  function roleUsage(id, perms, usersDoc) {
    const maps = perms && perms.positionRoles ? Object.keys(perms.positionRoles).filter((p) => (perms.positionRoles[p].roleIds || []).indexOf(id) !== -1).length : 0;
    const users = Object.values((usersDoc && usersDoc.users) || {}).filter((u) => !u.hidden && Array.isArray(u.directRoles) && u.directRoles.indexOf(id) !== -1).length;
    return { positions: maps, users };
  }

  /** @param {Object} perms @param {string} id @param {Object<string,number>} [usage] see roleUsage; any count above 0 blocks @returns {{ok:true, content:Object}|{ok:false, error:'unknown'|'in_use'}} */
  function deleteRole(perms, id, usage) {
    if (!rolesOf(perms).some((r) => r.id === id)) return { ok: false, error: 'unknown' };
    if (usage && Object.keys(usage).some((k) => usage[k] > 0)) return { ok: false, error: 'in_use' };
    return { ok: true, content: { list: rolesOf(perms).filter((r) => r.id !== id).map(copyRole) } };
  }

  /** @param {string[]} roleIds @returns {{roleIds:string[]}} content of a positionRole:<position> element */
  function positionRolesContent(roleIds) {
    return { roleIds: unique(roleIds) };
  }

  /** @param {string} productId @param {string} userId @returns {string} key of a system membership ("<prd>:<usr>") */
  function membershipKey(productId, userId) {
    return productId + ':' + userId;
  }

  const api = {
    addRole, renameRole, setRoleHidden, setRoleObjects, roleUsage, deleteRole, positionRolesContent, membershipKey
  };
  const VT = (root.VT = root.VT || {});
  VT.permissionsAdmin = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
