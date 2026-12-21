// UI permission helper (VT.ui.access): thin wrappers over ctx.access so every screen asks the same way; everything is allowed when ctx.access is absent. Viewing and exporting are open to everyone (no gate). Enforcement itself lives in the server (its authorizer).
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const PERM = isNode ? require('../model/permissions.js') : root.VT.permissions;

  /** @param {Object} ctx @param {string} object catalog id @param {Object|null} [scope] see PERM.scopeOfVersion @returns {boolean} false only when ctx.access exists and refuses */
  function can(ctx, object, scope) {
    return ctx.access ? ctx.access.can(object, scope || null) : true;
  }

  /** @param {Object} ctx @param {string} object @returns {boolean} may the user do this somewhere (for hiding a control that would never work) */
  function canAnywhere(ctx, object) {
    return ctx.access ? ctx.access.canAnywhere(object) : true;
  }

  /** @param {Object} doc a version document @returns {{productId:string, versionId:string, memberIds:string[]}} its permission scope */
  function versionScope(doc) {
    return PERM.scopeOfVersion(doc);
  }

  /** @param {Object} ctx @returns {boolean} may the user open versions somewhere (an owner of a system, or scope.all)? Everything is allowed when ctx.access is absent */
  function ownsAny(ctx) {
    return ctx.access ? ctx.access.ownsAny() : true;
  }

  /** @param {Object} ctx @param {string} productId @returns {boolean} owns that system (or holds scope.all) */
  function isOwner(ctx, productId) {
    return ctx.access ? ctx.access.isOwner(productId) : true;
  }

  /** @param {Object} ctx @param {string} object @param {Object|null} scope @param {Node|null} node @returns {Node|null} the node when allowed, else null (for use as an h() child) */
  function onlyIf(ctx, object, scope, node) {
    return can(ctx, object, scope) ? node : null;
  }

  const api = { can, canAnywhere, versionScope, ownsAny, isOwner, onlyIf };
  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.access = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
