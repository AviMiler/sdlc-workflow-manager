// Version access rules (pure): system owners, system team leads (display only), version managers, and the access tiers (manager, owner, holders, perform, slot, member-or-manager) asked by the UI to hide what the server's authorizer (its C# port of these rules) would refuse.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const TEAM = isNode ? require('../core/team.js') : root.VT.team;
  const U = isNode ? require('./users.js') : root.VT.users;
  const PERM = isNode ? require('./permissions.js') : root.VT.permissions;

  /**
   * What the rules need to know (the UI builds it from ctx).
   * @typedef {{perms:Object|null, enforcement?:'on'|'off'|'locked', settings?:Object|null, usersDoc?:Object|null}} AccessCtx
   * @typedef {{productId?:string, versionId?:string, memberIds?:string[], managerIds?:string[]}} VersionScope see PERM.scopeOfVersion
   * @typedef {{tier:'manager', scope:VersionScope} | {tier:'owner', productId:string} | {tier:'holders', userIds:string[], positions:string[]}
   *   | {tier:'perform', spec:Object, team:Object} | {tier:'slot', spec:Object, team:Object, key:string} | {tier:'member-or-manager', scope:VersionScope, team:Object}} Tier one requirement: who may do it
   *   spec = TEAM.performersSpec of the field and team = TEAM.teamIndex of the version the field (or side list) is in
   */

  const isPlain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const LEAD_OBJECT = 'products.manage';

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

  /** @param {Object|null} settings @param {string} productId @returns {string[]} ids of the non-hidden team leads of the system (`settings.leads["<prd>:<usr>"]`). Display only: a lead gets no access from this */
  function leadsOf(settings, productId) {
    return ownersOf({ owners: settings ? settings.leads : null }, productId);
  }

  /** @param {Object|null} settings @returns {string[]} the keys of team-lead entries that are not objects */
  function malformedLeads(settings) {
    return malformedOwners({ owners: settings ? settings.leads : null });
  }

  /**
   * Who may be made a team lead: the active, visible users whose positions or direct roles give LEAD_OBJECT, with enforcement on or off. No permissions file (permissions never set up,
   * everything open): every active, visible user. A file that cannot be used: unknown.
   * @param {Object|null} perms @param {string} permsState @param {{users?:Object}|null} usersDoc @returns {string[]|null} null = unknown
   */
  function leadCandidates(perms, permsState, usersDoc) {
    if (permsState !== 'ok' && permsState !== 'missing') return null;
    const users = (usersDoc && usersDoc.users) || {};
    return Object.keys(users).filter((id) => isActiveUser(users[id]) && (permsState === 'missing' || PERM.effectiveObjects(PERM.userRecord(usersDoc, id), perms).indexOf(LEAD_OBJECT) !== -1));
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

  /**
   * "My versions" (design 6): the user is assigned to a position on the version team, is a manager of it, or is an owner or team lead of its system. Holding a position without being assigned does not count.
   * @param {{id:string}|null} user @param {Object|null} doc a version document @param {Object|null} [settings] supplies the system owners and team leads @returns {boolean}
   */
  function isMine(user, doc, settings) {
    if (!user || !doc) return false;
    if (TEAM.teamIndex(doc).members.indexOf(user.id) !== -1 || managersOf(doc).indexOf(user.id) !== -1) return true;
    const productId = doc.meta && doc.meta.productId ? doc.meta.productId.value : undefined;
    return !!productId && (ownersOf(settings, productId).indexOf(user.id) !== -1 || leadsOf(settings, productId).indexOf(user.id) !== -1);
  }

  const isActiveUser = (user) => !!user && !user.hidden && U.statusOf(user) === 'active';

  /** @returns {boolean} every listed user is an active, visible user who holds at least one of the positions (the users' own records decide, never the request) */
  function holdersOk(alt, ctx) {
    if (!Array.isArray(alt.userIds) || !Array.isArray(alt.positions)) return false;
    return alt.userIds.every((id) => {
      const rec = PERM.userRecord(ctx.usersDoc, id);
      return isActiveUser(rec) && U.positionsOf(rec).some((p) => alt.positions.indexOf(p) !== -1);
    });
  }

  /**
   * Is the user allowed this tier requirement? Enforcement off: yes; locked: no; a missing, hidden or not-active user: no.
   * manager: a scope.all holder, a listed manager of the version, or an owner of its system. owner: scope.all or an owner of the system. holders: about the listed users (not the actor).
   * perform: the user is assigned on the version team to one of the field's positions (or to any position for "all"); a damaged or unstaffed field is closed for everyone. slot: the user is
   * assigned to that very position of a go/no-go or "all" approval field. No catalog object and no scope.all is involved in perform/slot: the assignment alone decides (design 4.3).
   * member-or-manager (the side lists): the user has a visible entry on the version's team (alt.team, the STORED one: a damaged team has no members), or passes the manager tier.
   * @param {Object|null} user a user record (PERM.userRecord) @param {Tier} alt @param {AccessCtx} ctx @returns {boolean}
   */
  function tierAllows(user, alt, ctx) {
    const mode = ctx.enforcement || PERM.enforcementOf(ctx.perms);
    if (mode === 'off') return true;
    if (mode === 'locked') return false;
    if (!isActiveUser(user)) return false;
    if (alt.tier === 'holders') return holdersOk(alt, ctx);
    if (alt.tier === 'perform') return TEAM.specAllows(user.id, alt.spec, alt.team);
    if (alt.tier === 'slot') return TEAM.slotAllows(user.id, alt.spec, alt.key, alt.team);
    const all = PERM.effectiveObjects(user, ctx.perms).indexOf('scope.all') !== -1;
    const scope = alt.scope || {};
    const managerOk = () => all || (scope.managerIds || []).indexOf(user.id) !== -1 || ownersOf(ctx.settings, scope.productId).indexOf(user.id) !== -1;
    switch (alt.tier) {
      case 'manager': return managerOk();
      case 'owner': return all || ownersOf(ctx.settings, alt.productId).indexOf(user.id) !== -1;
      case 'member-or-manager': return (!!alt.team && Array.isArray(alt.team.members) && alt.team.members.indexOf(user.id) !== -1) || managerOk();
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

  /** @param {Object|null} user @param {VersionScope} scope @param {AccessCtx} ctx @returns {boolean} may manage the version's team and managers */
  const isManager = (user, scope, ctx) => tierAllows(user, { tier: 'manager', scope }, ctx);
  /** @returns {boolean} may assign and remove team members and managers: the manager tier (decision 4) */
  const canManageTeam = isManager;
  /** @param {Object|null} user @param {string} productId @param {AccessCtx} ctx @returns {boolean} owns the system (may open versions in it) */
  const isOwner = (user, productId, ctx) => tierAllows(user, { tier: 'owner', productId }, ctx);
  /** @param {Object|null} user @param {Object} item a field @param {Object} doc the version document (its team is read) @param {AccessCtx} ctx @returns {boolean} may fill the field */
  const canPerform = (user, item, doc, ctx) => tierAllows(user, { tier: 'perform', spec: TEAM.performersSpec(item), team: TEAM.teamIndex(doc) }, ctx);
  /** @param {string} key a position id @returns {boolean} may act for that slot of a go/no-go or "all" approval field */
  const canActForSlot = (user, item, key, doc, ctx) => tierAllows(user, { tier: 'slot', spec: TEAM.performersSpec(item), team: TEAM.teamIndex(doc), key }, ctx);

  /** @param {Object|null} user @param {Object} doc a version document (its team and managers are read) @param {AccessCtx} ctx @returns {boolean} may use the version's side lists: on its team, or a manager (incl. owner, scope.all) */
  const canUseSideLists = (user, doc, ctx) => tierAllows(user, { tier: 'member-or-manager', scope: PERM.scopeOfVersion(doc), team: TEAM.teamIndex(doc) }, ctx);

  const api = { ownersOf, leadsOf, leadCandidates, managersOf, malformedOwners, malformedLeads, malformedManagers, isMine, tierAllows, ownsAny, isManager, canManageTeam, isOwner, canPerform, canActForSlot, canUseSideLists };
  const VT = (root.VT = root.VT || {});
  VT.versionAccess = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
