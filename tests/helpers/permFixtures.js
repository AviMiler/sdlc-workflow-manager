// Test fixtures for the permissions feature: permissions/users documents with hand-picked roles, and version documents with a team.
'use strict';
const E = require('../../js/core/elements.js');
const { makeVersionDoc, DANA, YOSI, T0 } = require('./fixtures.js');

const el = (content, actor) => E.newElement(content, actor || DANA, T0);
const PRD = 'prd_a1b2c3d4'; // the product of makeVersionDoc()
const PRD2 = 'prd_zzzzzzzz';

/**
 * @param {{enforcement?:'on'|'off', roles?:Object<string,string[]>, positionRoles?:Object<string,string[]>, memberships?:string[], hiddenRoles?:string[]}} [o]
 *   roles: roleId -> object ids; positionRoles: position -> roleIds; memberships: "<prd>:<usr>" keys
 */
function makePerms(o) {
  const x = o || {};
  const roles = x.roles || {};
  const perms = {
    schemaVersion: 1,
    enforcement: x.enforcement || 'on',
    roles: el({ list: Object.keys(roles).map((id) => ({ id, name: id, objects: roles[id].slice(), hidden: (x.hiddenRoles || []).indexOf(id) !== -1 })) }),
    positionRoles: {},
    memberships: {}
  };
  Object.keys(x.positionRoles || {}).forEach((pos) => { perms.positionRoles[pos] = el({ roleIds: x.positionRoles[pos].slice() }); });
  (x.memberships || []).forEach((k) => { perms.memberships[k] = el({ hidden: false }); });
  return perms;
}

/** @param {Object<string,Object>} users userId -> content ({name, positions|roles, directRoles, status, hidden}) @returns {Object} a users document (schemaVersion 2) */
function makeUsers(users) {
  const doc = { schemaVersion: 2, users: {} };
  Object.keys(users).forEach((id) => { doc.users[id] = el(Object.assign({ name: id, nationalId: '123456782', positions: [], hidden: false }, users[id]), { id, name: id }); });
  return doc;
}

/**
 * A version document (the fixtures document: positions dev, qa, dba) with the given team entries, in product `productId`.
 * @param {string[]} [team] team keys "<position>:<user>"; each becomes a visible team element @param {string} [productId]
 */
function makeVersion(team, productId) {
  const doc = makeVersionDoc();
  if (productId) doc.meta.productId = el({ value: productId });
  doc.team = {};
  (team || []).forEach((key) => { doc.team[key] = el({ hidden: false }); });
  return doc;
}

module.exports = { el, makePerms, makeUsers, makeVersion, PRD, PRD2, DANA, YOSI, T0 };
