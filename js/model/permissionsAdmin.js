// Permissions admin builders (pure): role list edits, usage counts and guarded delete, mapping/membership/member/request contents, and who may decide which join request (members.manage holders, version managers, system owners).
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const E = isNode ? require('../core/elements.js') : root.VT.elements;
  const IDS = isNode ? require('../core/ids.js') : root.VT.ids;
  const PERM = isNode ? require('./permissions.js') : root.VT.permissions;
  const VA = isNode ? require('./versionAccess.js') : root.VT.versionAccess;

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

  /** @param {'creator'|'field'|'approved'|'manual'|'releaseManager'} via (releaseManager is legacy: nothing writes it any more) @returns {{via:string, hidden:false}} content of a version member element */
  function memberContent(via) {
    return { via, hidden: false };
  }

  /**
   * A join request authored by the requester.
   * @param {{scopeType:'product'|'version', scopeId:string, productId?:string, file?:string, message?:string}} input productId defaults to scopeId for a system request; file is for version requests
   * @param {{id:string,name:string}} actor the requester @param {() => number} [rng]
   * @returns {{id:string, content:Object}} save as `request:<id>` in permissions.json
   */
  function newRequest(input, actor, rng) {
    const content = { userId: actor.id, scopeType: input.scopeType, scopeId: input.scopeId, productId: input.productId || (input.scopeType === 'product' ? input.scopeId : undefined) };
    if (input.scopeType === 'version') content.file = input.file;
    content.message = String(input.message || '').trim();
    content.status = 'pending';
    return { id: IDS.newId('req', rng), content };
  }

  /** @param {Object} requestEl @param {'approved'|'rejected'} decision @returns {Object} new content for the request element (the approver's comment goes in the element note) @throws {Error} for any other decision */
  function decideRequestContent(requestEl, decision) {
    if (decision !== 'approved' && decision !== 'rejected') throw new Error('Unknown request decision: ' + decision);
    return Object.assign(E.contentOf(requestEl), { status: decision });
  }

  /** @returns {{productId:string, versionId?:string, memberIds?:string[], managerIds?:string[]}|null} the scope a request is decided in; null for a version that cannot be resolved */
  function scopeOfRequest(request, scope) {
    if (request.scopeType === 'product') return { productId: request.scopeId };
    if (!scope) return null;
    return scope.meta ? PERM.scopeOfVersion(scope) : scope;
  }

  /**
   * Who may decide a request: active holders of members.manage in its scope, plus (for a version request) the version's managers and the owners of its system, and for a system request its owners;
   * when there are none (or the version cannot be resolved), the permissions.manage holders.
   * @param {{scopeType:string, scopeId:string}} request @param {Object} perms @param {{users:Object}} usersDoc
   * @param {Object|{productId:string, versionId:string, memberIds:string[], managerIds?:string[]}|null} scope the version document (or its scope) for a version request
   * @param {Object|null} [settings] config/settings.json (the system owners)
   * @returns {string[]} user ids
   */
  function approversFor(request, perms, usersDoc, scope, settings) {
    const resolved = scopeOfRequest(request, scope);
    const ctx = { perms, enforcement: 'on', settings: settings || null, usersDoc };
    const ids = Object.keys((usersDoc && usersDoc.users) || {});
    const direct = resolved ? ids.filter((id) => {
      const rec = PERM.userRecord(usersDoc, id);
      if (PERM.can(rec, 'members.manage', resolved, ctx)) return true;
      if (request.scopeType === 'version') return VA.isManager(rec, resolved, ctx);
      return VA.isOwner(rec, resolved.productId, ctx);
    }) : [];
    return direct.length ? direct : PERM.activeHolders(perms, usersDoc);
  }

  /**
   * The pending requests a user may decide (the approvers' queue).
   * @param {string} userId @param {Object} perms @param {{users:Object}} usersDoc
   * @param {Object<string,{file:string, productId:string, memberIds:string[], managerIds?:string[]}>} versionIndex version id -> what is known of it (from the loaded versions)
   * @param {Object|null} [settings] config/settings.json (the system owners)
   * @returns {Object[]} request elements, each with its `id` added
   */
  function pendingRequestsFor(userId, perms, usersDoc, versionIndex, settings) {
    const requests = (perms && perms.requests) || {};
    return Object.keys(requests)
      .filter((id) => requests[id].status === 'pending')
      .filter((id) => {
        const r = requests[id];
        const ix = r.scopeType === 'version' && versionIndex ? versionIndex[r.scopeId] : null;
        const scope = ix ? { productId: ix.productId, versionId: r.scopeId, memberIds: ix.memberIds, managerIds: ix.managerIds || [] } : null;
        return approversFor(r, perms, usersDoc, scope, settings).indexOf(userId) !== -1;
      })
      .map((id) => Object.assign({ id }, requests[id]));
  }

  const api = {
    addRole, renameRole, setRoleHidden, setRoleObjects, roleUsage, deleteRole, positionRolesContent, membershipKey, memberContent,
    newRequest, decideRequestContent, approversFor, pendingRequestsFor
  };
  const VT = (root.VT = root.VT || {});
  VT.permissionsAdmin = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
