// Users (config/users.json): Israeli national-id validation and masking, registration checks, user element construction, role edits.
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
   * @param {string[]} [validRoleIds] role ids from settings; when given, unknown roles are rejected
   * @returns {{ok:boolean, errors:('name'|'nationalId'|'duplicate'|'roles'|'roleUnknown')[]}}
   */
  function validateRegistration(usersDoc, input, validRoleIds) {
    const errors = [];
    if (!input.name || !String(input.name).trim()) errors.push('name');
    if (!validateNationalId(input.nationalId)) errors.push('nationalId');
    else if (findByNationalId(usersDoc, input.nationalId)) errors.push('duplicate');
    const roles = input.roles || [];
    if (roles.length === 0) errors.push('roles');
    else if (validRoleIds && roles.some((r) => validRoleIds.indexOf(r) === -1)) errors.push('roleUnknown');
    return { ok: errors.length === 0, errors };
  }

  /**
   * Builds a new user element authored by the user themself (self-registration).
   * @param {{name:string, nationalId:string, roles:string[]}} input
   * @param {string} now ISO timestamp
   * @param {() => number} [rng]
   * @returns {{id:string, element:Object}} add it with session.addUser(id, element)
   */
  function buildUser(input, now, rng) {
    const id = IDS.newId('usr', rng);
    const name = String(input.name).trim();
    const element = E.newElement({ name, nationalId: input.nationalId, roles: (input.roles || []).slice(), hidden: false }, { id, name }, now);
    return { id, element };
  }

  /**
   * Users for display. The full national id is never included, only the masked form.
   * @param {{users:Object}} usersDoc @param {{includeHidden?:boolean}} [opts]
   * @returns {{id:string,name:string,roles:string[],hidden:boolean,maskedId:string}[]} sorted by name
   */
  function listUsers(usersDoc, opts) {
    const includeHidden = !!(opts && opts.includeHidden);
    return Object.keys(usersDoc.users || {})
      .map((id) => ({ id, u: usersDoc.users[id] }))
      .filter((x) => includeHidden || !x.u.hidden)
      .map((x) => ({ id: x.id, name: x.u.name, roles: (x.u.roles || []).slice(), hidden: !!x.u.hidden, maskedId: maskNationalId(x.u.nationalId) }))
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

  const api = { validateNationalId, maskNationalId, findByNationalId, validateRegistration, buildUser, listUsers, userRef, hasRole, rolesContent };
  const VT = (root.VT = root.VT || {});
  VT.users = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
