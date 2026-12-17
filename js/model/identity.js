// Identity helpers (SPEC 5.1): resolve the signed-in user from users.json without the national id, Hebrew texts for registration errors, role toggling, whether a user is held at the waiting/rejected screen.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const U = isNode ? require('./users.js') : root.VT.users;

  const ERROR_TEXTS = {
    name: 'יש להזין שם מלא',
    nationalId: 'מספר תעודת הזהות אינו תקין (9 ספרות כולל ספרת ביקורת)',
    duplicate: 'תעודת הזהות כבר רשומה. בחרו את הרשומה שלכם מהרשימה',
    roles: 'יש לבחור לפחות תפקיד אחד',
    roleUnknown: 'נבחר תפקיד שאינו קיים בהגדרות'
  };

  /**
   * @param {{users:Object}} usersDoc @param {string|null} userId id kept in localStorage
   * @returns {{id:string,name:string,roles:string[]}|null} the actor-facing user (national id deliberately left out; `roles` = the user's positions, from either key);
   *   null if unknown, hidden or a provisioned record nobody has claimed yet
   */
  function currentUser(usersDoc, userId) {
    const u = userId && usersDoc.users ? usersDoc.users[userId] : null;
    if (!u || u.hidden || U.statusOf(u) === 'provisioned') return null;
    return { id: userId, name: u.name, roles: U.positionsOf(u) };
  }

  /**
   * @param {Object|null} user the user's record in users.json @param {'on'|'off'|'locked'} enforcement
   * @returns {'pending'|'rejected'|null} why this user gets no screen at all: waiting for approval (only while permissions are enforced or locked), rejected (always); null = may use the app
   */
  function gateOf(user, enforcement) {
    if (!user) return null;
    const status = U.statusOf(user);
    if (status === 'rejected') return 'rejected';
    return status === 'pending' && enforcement !== 'off' ? 'pending' : null;
  }

  /** @param {string} code error code from users.validateRegistration or validateRolesEdit @returns {string} Hebrew message (the code itself if unknown) */
  function errorText(code) {
    return ERROR_TEXTS[code] || code;
  }

  /**
   * @param {string[]} roles chosen role ids @param {string[]} validRoleIds role ids a selection may contain
   * @param {string[]} [activeRoleIds] active (non-hidden) role ids; a role is required only when this is non-empty (defaults to validRoleIds)
   * @returns {('roles'|'roleUnknown')[]} error codes; empty when the selection is acceptable
   */
  function validateRolesEdit(roles, validRoleIds, activeRoleIds) {
    if (!roles.length) return (activeRoleIds || validRoleIds).length ? ['roles'] : [];
    return roles.some((r) => validRoleIds.indexOf(r) === -1) ? ['roleUnknown'] : [];
  }

  /** @param {string[]} roles @param {string} roleId @param {boolean} on @returns {string[]} a new array with the role added or removed */
  function toggleRole(roles, roleId, on) {
    if (!on) return roles.filter((r) => r !== roleId);
    return roles.indexOf(roleId) === -1 ? roles.concat([roleId]) : roles.slice();
  }

  const api = { currentUser, gateOf, errorText, validateRolesEdit, toggleRole };
  const VT = (root.VT = root.VT || {});
  VT.identity = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
