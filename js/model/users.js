// Users (config/users.json): Israeli national-id validation and masking, registration checks, user element construction (self-registered, pending, provisioned), claim/approve/reject/resend/position and own-name edits, status and positions-or-roles reading.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const E = isNode ? require('../core/elements.js') : root.VT.elements;
  const IDS = isNode ? require('../core/ids.js') : root.VT.ids;

  /** @param {*} id @returns {boolean} 9 digits whose weighted (1,2,1,2,...; digit sums over 9) total is divisible by 10 */
  function validateNationalId(id) {
    if (typeof id !== 'string' || !/^\d{9}$/.test(id)) return false;
    let sum = 0;
    for (let i = 0; i < 9; i++) {
      let n = Number(id[i]) * (i % 2 === 0 ? 1 : 2);
      if (n > 9) n -= 9;
      sum += n;
    }
    return sum % 10 === 0;
  }

  /** @param {string} id @returns {string} the id with everything but the last 3 digits replaced by "*" */
  function maskNationalId(id) {
    if (!id) return '';
    return id.slice(0, -3).replace(/./g, '*') + id.slice(-3);
  }

  /** @param {{users:Object}} usersDoc @param {string} nationalId @returns {string|null} user id with that national id (hidden users included) */
  function findByNationalId(usersDoc, nationalId) {
    const key = Object.keys(usersDoc.users || {}).find((k) => usersDoc.users[k].nationalId === nationalId);
    return key || null;
  }

  /**
   * @param {{users:Object}} usersDoc
   * @param {{name:string, nationalId:string, roles:string[]}} input
   * @param {string[]} [validRoleIds] active role ids from settings; when given, unknown roles are rejected, and an empty list means no role is required
   * @returns {{ok:boolean, errors:('name'|'nationalId'|'duplicate'|'roles'|'roleUnknown')[]}}
   */
  function validateRegistration(usersDoc, input, validRoleIds) {
    const errors = [];
    if (!input.name || !String(input.name).trim()) errors.push('name');
    if (!validateNationalId(input.nationalId)) errors.push('nationalId');
    else if (findByNationalId(usersDoc, input.nationalId)) errors.push('duplicate');
    const roles = input.roles || [];
    const noRolesDefined = !!validRoleIds && validRoleIds.length === 0; // nothing to choose from: no role is required
    if (roles.length === 0) { if (!noRolesDefined) errors.push('roles'); }
    else if (validRoleIds && roles.some((r) => validRoleIds.indexOf(r) === -1)) errors.push('roleUnknown');
    return { ok: errors.length === 0, errors };
  }

  /** @param {Object|null} user a user element/record @returns {string[]} its positions: the `positions` key, else the legacy `roles` key, else empty (a copy) */
  function positionsOf(user) {
    if (!user) return [];
    const list = Array.isArray(user.positions) ? user.positions : Array.isArray(user.roles) ? user.roles : [];
    return list.slice();
  }

  /** @param {Object|null} user @returns {'active'|'pending'|'provisioned'|'rejected'} a missing status is active (files written before the permissions feature); an unknown value fails closed as pending */
  function statusOf(user) {
    const s = user && user.status;
    if (s === undefined || s === null || s === 'active') return 'active';
    return s === 'provisioned' || s === 'rejected' ? s : 'pending';
  }

  /** @param {{users:Object}|null|undefined} usersDoc @returns {((userId:string)=>boolean)|null} false for a listed user who is hidden or not active (their positions are unstaffed); an id that is not listed is not judged; null when there is no user data */
  function activeCheck(usersDoc) {
    const users = usersDoc && usersDoc.users;
    if (!users) return null;
    return (id) => !Object.prototype.hasOwnProperty.call(users, id) || (!users[id].hidden && statusOf(users[id]) === 'active');
  }

  /**
   * Builds a new user element authored by the user themself (self-registration).
   * @param {{name:string, nationalId:string, roles:string[]}} input
   * @param {string} now ISO timestamp
   * @param {() => number} [rng]
   * @param {{schema?:number, pending?:boolean}} [opts] none = the pre-permissions shape (`roles`, no status). schema 2 = `positions` + status `active`;
   *   schema 2 with pending = no positions granted, the chosen ones kept as `requestedPositions`, status `pending`
   * @returns {{id:string, element:Object}} add it with session.addUser(id, element)
   */
  function buildUser(input, now, rng, opts) {
    const id = IDS.newId('usr', rng);
    const name = String(input.name).trim();
    const chosen = (input.roles || []).slice();
    let content = { name, nationalId: input.nationalId, roles: chosen, hidden: false };
    if (opts && opts.schema === 2) {
      content = opts.pending
        ? { name, nationalId: input.nationalId, positions: [], requestedPositions: chosen, status: 'pending', hidden: false }
        : { name, nationalId: input.nationalId, positions: chosen, status: 'active', hidden: false };
    }
    return { id, element: E.newElement(content, { id, name }, now) };
  }

  /**
   * A user set up in advance by an admin (permissions.manage); the person claims it later with a matching national id.
   * @param {{name:string, nationalId:string, positions:string[]}} input @param {{id:string,name:string}} actor the admin (author of the element)
   * @param {string} now @param {() => number} [rng]
   * @returns {{id:string, element:Object}} add it with session.addUser(id, element)
   */
  function buildProvisionedUser(input, actor, now, rng) {
    const id = IDS.newId('usr', rng);
    const content = { name: String(input.name).trim(), nationalId: input.nationalId, positions: (input.positions || []).slice(), status: 'provisioned', hidden: false };
    return { id, element: E.newElement(content, { id: actor.id, name: actor.name }, now) };
  }

  /** @param {{users:Object}} usersDoc @param {string} nationalId @returns {string|null} id of the visible, still unclaimed (provisioned) user with that national id */
  function findClaimable(usersDoc, nationalId) {
    const users = usersDoc.users || {};
    const key = Object.keys(users).find((k) => users[k].nationalId === nationalId && statusOf(users[k]) === 'provisioned' && !users[k].hidden);
    return key || null;
  }

  /** @param {Object} userEl a provisioned user element @returns {Object} new content for session.set('user:<id>', ...): same record, status active (the claim) */
  function claimContent(userEl) {
    return Object.assign(E.contentOf(userEl), { status: 'active' });
  }

  /** @param {Object} userEl a pending user element @param {string[]} positions the positions the admin grants @returns {Object} content: active, those positions, the request and any legacy `roles` dropped */
  function approveContent(userEl, positions) {
    const c = Object.assign(E.contentOf(userEl), { status: 'active', positions: positions.slice() });
    delete c.requestedPositions;
    delete c.rejectReason;
    delete c.roles;
    return c;
  }

  /** @param {Object} userEl a pending user element @param {string} [reason] optional text shown to the person @returns {Object} content: status rejected (the request is kept, so it can be sent again) */
  function rejectContent(userEl, reason) {
    const c = Object.assign(E.contentOf(userEl), { status: 'rejected' });
    const text = String(reason || '').trim();
    if (text) c.rejectReason = text; else delete c.rejectReason;
    return c;
  }

  /** @param {Object} userEl a rejected user element @returns {Object} content: the same request, pending again, without the old reason */
  function resendContent(userEl) {
    const c = Object.assign(E.contentOf(userEl), { status: 'pending' });
    delete c.rejectReason;
    return c;
  }

  /** @param {Object} userEl @param {string[]} positions @returns {Object} content with `positions` set and the legacy `roles` key removed (schema 2 files) */
  function positionsContent(userEl, positions) {
    const c = Object.assign(E.contentOf(userEl), { positions: positions.slice() });
    delete c.roles;
    return c;
  }

  /**
   * Users for display. The full national id is never included, only the masked form. `roles` carries the user's positions (either key).
   * @param {{users:Object}} usersDoc @param {{includeHidden?:boolean, excludeStatus?:string[]}} [opts] excludeStatus: statuses to leave out (e.g. ['provisioned'] for the "who are you" list)
   * @returns {{id:string,name:string,roles:string[],hidden:boolean,maskedId:string,status:string}[]} sorted by name
   */
  function listUsers(usersDoc, opts) {
    const includeHidden = !!(opts && opts.includeHidden);
    const excluded = (opts && opts.excludeStatus) || [];
    return Object.keys(usersDoc.users || {})
      .map((id) => ({ id, u: usersDoc.users[id] }))
      .filter((x) => (includeHidden || !x.u.hidden) && excluded.indexOf(statusOf(x.u)) === -1)
      .map((x) => ({ id: x.id, name: x.u.name, roles: positionsOf(x.u), hidden: !!x.u.hidden, maskedId: maskNationalId(x.u.nationalId), status: statusOf(x.u) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'he'));
  }

  /** @param {{id:string,name:string}} user @returns {{id:string,name:string}} what is stored in `by` (never the national id) */
  function userRef(user) {
    return { id: user.id, name: user.name };
  }

  /** @param {{roles?:string[]}|null} user @param {string} roleId @returns {boolean} */
  function hasRole(user, roleId) {
    return !!user && Array.isArray(user.roles) && user.roles.indexOf(roleId) !== -1;
  }

  /** @param {Object} userEl user element @param {string[]} roles @returns {Object} new content for session.set('user:<id>', ...) */
  function rolesContent(userEl, roles) {
    return Object.assign(E.contentOf(userEl), { roles: roles.slice() });
  }

  /** @param {Object} userEl user element @param {string} name @param {string[]|null} roles null = leave the positions alone (only a permissions manager changes them) @param {boolean} modern schema 2 users file @returns {Object} content of the user's own edit */
  function selfContent(userEl, name, roles, modern) {
    const content = roles === null ? E.contentOf(userEl) : modern ? positionsContent(userEl, roles) : rolesContent(userEl, roles);
    return Object.assign(content, { name: String(name).trim() });
  }

  const api = {
    validateNationalId, maskNationalId, findByNationalId, validateRegistration, positionsOf, statusOf, activeCheck, buildUser, buildProvisionedUser, findClaimable,
    claimContent, approveContent, rejectContent, resendContent, positionsContent, listUsers, userRef, hasRole, rolesContent, selfContent
  };
  const VT = (root.VT = root.VT || {});
  VT.users = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
