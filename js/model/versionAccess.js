// Layer B access rules (pure): system owners, version managers, and the access tiers (manager, owner, holders, fill, approve, vote) asked by both the authorizer and the UI.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const AL = isNode ? require('../core/accessLists.js') : root.VT.accessLists;
  const U = isNode ? require('./users.js') : root.VT.users;
  const PERM = isNode ? require('./permissions.js') : root.VT.permissions;

  /**
   * What the rules need to know (the same shape the authorizer builds and the UI builds from ctx).
   * @typedef {{perms:Object|null, enforcement?:'on'|'off'|'locked', settings?:Object|null, usersDoc?:Object|null}} AccessCtx
   * @typedef {{productId?:string, versionId?:string, memberIds?:string[], managerIds?:string[]}} VersionScope see PERM.scopeOfVersion
   * @typedef {{tier:'manager', scope:VersionScope} | {tier:'owner', productId:string} | {tier:'holders', userIds:string[], positions:string[]}
   *   | {tier:'fill'|'approve', scope:VersionScope, list:Object[]} | {tier:'vote', scope:VersionScope, list:Object[], key:string}} Tier one requirement: who may do it
   */

  const has = (o, k) => !!o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
  const isPlain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

  /** @param {Object|null} settings @param {string} productId @returns {string[]} ids of the non-hidden owners of the system (`settings.owners["<prd>:<usr>"]`); no owners element = nobody */
  function ownersOf(settings, productId) {
    const owners = settings && isPlain(settings.owners) ? settings.owners : {};
    const prefix = productId + ':';
    return Object.keys(owners).filter((k) => k.indexOf(prefix) === 0 && isPlain(owners[k]) && !owners[k].hidden).map((k) => k.slice(prefix.length));
  }

  /** @param {Object|null} settings @returns {string[]} the keys of owner entries that are not objects (skipped as malformed; a warning is shown for them) */
  function malformedOwners(settings) {
    const owners = settings && isPlain(settings.owners) ? settings.owners : {};
    return Object.keys(owners).filter((k) => !isPlain(owners[k]));
  }

  /** @param {Object|null} doc a version document @returns {string[]} the ids of manager entries that are not objects (skipped as malformed) */
  function malformedManagers(doc) {
    const managers = doc && isPlain(doc.managers) ? doc.managers : {};
    return Object.keys(managers).filter((k) => !isPlain(managers[k]));
  }

  /** @param {Object|null} doc a version document @returns {string[]} ids of its non-hidden managers */
  function managersOf(doc) {
    const managers = doc && isPlain(doc.managers) ? doc.managers : {};
    return Object.keys(managers).filter((id) => isPlain(managers[id]) && !managers[id].hidden);
  }

  /** @param {{id:string, positions?:string[], roles?:string[]}|null} user @param {Object} doc @returns {boolean} the user is named in, or holds a position of, a responsible/approvers list of a visible stage or field */
  function isListed(user, doc) {
    const me = { id: user.id, positions: U.positionsOf(user) };
    return (Array.isArray(doc.stages) ? doc.stages : []).some((s) => !!s && !!s.def && !s.def.hidden && [s].concat(Array.isArray(s.items) ? s.items : []).some((n) => {
      if (!n.def || n.def.hidden) return false;
      const a = AL.accessOf(n);
      return AL.matches(me, a.responsible) || AL.matches(me, a.approvers);
    }));
  }

  /**
   * "My versions" (design 3.4 / 4.3): the user is a non-hidden member or manager, or is listed (by name or by a position they hold) in a stage or field list.
   * @param {{id:string, positions?:string[], roles?:string[]}|null} user @param {Object|null} doc a version document @returns {boolean}
   */
  function isMine(user, doc) {
    if (!user || !doc) return false;
    const members = isPlain(doc.members) ? doc.members : {};
    return (has(members, user.id) && isPlain(members[user.id]) && !members[user.id].hidden) || managersOf(doc).indexOf(user.id) !== -1 || isListed(user, doc);
  }

  const isActiveUser = (user) => !!user && !user.hidden && U.statusOf(user) === 'active';

  /** @returns {boolean} every listed user holds at least one of the positions (the users' own records decide, never the request) */
  function holdersOk(alt, ctx) {
    if (!Array.isArray(alt.userIds) || !Array.isArray(alt.positions)) return false;
    return alt.userIds.every((id) => {
      const rec = PERM.userRecord(ctx.usersDoc, id);
      return !!rec && U.positionsOf(rec).some((p) => alt.positions.indexOf(p) !== -1);
    });
  }

  /**
   * Is the user allowed this tier requirement? Enforcement off: yes; locked: no; a missing, hidden or not-active user: no.
   * manager: a scope.all holder, a listed manager of the version, or an owner of its system. owner: scope.all or an owner of the system. holders: about the listed users (not the actor).
   * fill: needs version.fill (the object, not a scope) and either an empty list with the user a member (or scope.all), or a match in the list. approve: version.fill and a match in
   * the approvers list (empty = nobody, owner decision D3). vote: version.fill and the slot is a row of the list that is the user's own (a held position, or their own u-<id>).
   * scope.all skips membership but never the lists.
   * @param {Object|null} user a user record (PERM.userRecord) @param {Tier} alt @param {AccessCtx} ctx @returns {boolean}
   */
  function tierAllows(user, alt, ctx) {
    const mode = ctx.enforcement || PERM.enforcementOf(ctx.perms);
    if (mode === 'off') return true;
    if (mode === 'locked') return false;
    if (!isActiveUser(user)) return false;
    if (alt.damaged === true && ['fill', 'approve', 'vote'].indexOf(alt.tier) !== -1) return false; // a malformed list closes the field instead of opening it
    if (alt.tier === 'holders') return holdersOk(alt, ctx);
    const held = PERM.effectiveObjects(user, ctx.perms);
    const all = held.indexOf('scope.all') !== -1;
    const scope = alt.scope || {};
    switch (alt.tier) {
      case 'manager': return all || (scope.managerIds || []).indexOf(user.id) !== -1 || ownersOf(ctx.settings, scope.productId).indexOf(user.id) !== -1;
      case 'owner': return all || ownersOf(ctx.settings, alt.productId).indexOf(user.id) !== -1;
      case 'fill': {
        if (held.indexOf('version.fill') === -1) return false;
        const list = alt.list || [];
        return list.length === 0 ? all || (scope.memberIds || []).indexOf(user.id) !== -1 : AL.matches(user, list);
      }
      case 'approve': return held.indexOf('version.fill') !== -1 && AL.matches(user, alt.list || []);
      case 'vote': {
        if (held.indexOf('version.fill') === -1 || !AL.isVoteKeyFor(alt.list || [], alt.key)) return false;
        return AL.matches(user, [AL.parseVoteKey(alt.key)]);
      }
      default: return false;
    }
  }

  /** @param {Object|null} user @param {AccessCtx} ctx @returns {boolean} owns at least one system, or holds scope.all (may open versions somewhere); off: yes, locked: no */
  function ownsAny(user, ctx) {
    const mode = ctx.enforcement || PERM.enforcementOf(ctx.perms);
    if (mode === 'off') return true;
    if (mode === 'locked' || !isActiveUser(user)) return false;
    const owners = ctx.settings && isPlain(ctx.settings.owners) ? ctx.settings.owners : {};
    return PERM.effectiveObjects(user, ctx.perms).indexOf('scope.all') !== -1
      || Object.keys(owners).some((k) => isPlain(owners[k]) && !owners[k].hidden && k.slice(k.indexOf(':') + 1) === user.id);
  }

  /** @param {Object|null} user @param {VersionScope} scope @param {AccessCtx} ctx @returns {boolean} may manage the version's members, managers and field lists */
  const isManager = (user, scope, ctx) => tierAllows(user, { tier: 'manager', scope }, ctx);
  /** @param {Object|null} user @param {string} productId @param {AccessCtx} ctx @returns {boolean} owns the system (may open versions in it) */
  const isOwner = (user, productId, ctx) => tierAllows(user, { tier: 'owner', productId }, ctx);
  /** @param {Object|null} user @param {Object} item a field @param {VersionScope} scope @param {AccessCtx} ctx @returns {boolean} may fill the field */
  const canFill = (user, item, scope, ctx) => { const a = AL.accessOf(item); return tierAllows(user, { tier: 'fill', scope, list: a.responsible, damaged: a.damaged }, ctx); };
  /** @returns {boolean} may decide an approval field / cast a vote of their own kind (see tierAllows) */
  const canApprove = (user, item, scope, ctx) => { const a = AL.accessOf(item); return tierAllows(user, { tier: 'approve', scope, list: a.approvers, damaged: a.damaged }, ctx); };
  /** @param {string} key vote key (AL.voteKey) @returns {boolean} may cast the vote of that slot of a go/no-go field */
  const canVote = (user, item, key, scope, ctx) => { const a = AL.accessOf(item); return tierAllows(user, { tier: 'vote', scope, list: a.approvers, key, damaged: a.damaged }, ctx); };

  const api = { ownersOf, managersOf, malformedOwners, malformedManagers, isMine, tierAllows, ownsAny, isManager, isOwner, canFill, canApprove, canVote };
  const VT = (root.VT = root.VT || {});
  VT.versionAccess = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
