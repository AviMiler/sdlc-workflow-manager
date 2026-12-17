// Permissions core (SPEC 5.2א, pure): the 17-object catalog (components.manage comes with permissions.manage), seed roles, effective objects of a user, can() (incl. the version-manager grants), lockout invariants, the read-side access helper (incl. the Layer B manager/owner/field questions).
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const E = isNode ? require('../core/elements.js') : root.VT.elements;
  const U = isNode ? require('./users.js') : root.VT.users;
  const MG = isNode ? require('./managerGrants.js') : root.VT.managerGrants;

  const GROUPS = ['גירסאות', 'ארכיון', 'תבניות', 'הגדרות', 'הרשאות'];

  /**
   * @typedef {{id:string, group:string, label:string, description:string, scope:'G'|'V'|'P'|'PV'}} CatalogObject
   * scope: G global, V version (inherited from its system), P system, PV system or version.
   */
  /** @type {CatalogObject[]} order = PERMISSIONS_DESIGN §6 */
  const CATALOG = [
    { id: 'version.meta.edit', group: GROUPS[0], label: 'עריכת פרטי גירסה', description: 'שם, מספר, תאריכים והערות, Jira', scope: 'V' },
    { id: 'version.status.set', group: GROUPS[0], label: 'שינוי סטטוס', description: 'שינוי סטטוס הגירסה, חוץ משחרור', scope: 'V' },
    { id: 'version.release', group: GROUPS[0], label: 'שחרור גירסה', description: 'מעבר לסטטוס "שוחרר"', scope: 'V' },
    { id: 'version.gate.override', group: GROUPS[0], label: 'עקיפת שער שחרור', description: 'שחרור למרות אזהרת שער השחרור', scope: 'V' },
    { id: 'version.structure.edit', group: GROUPS[0], label: 'עריכת מבנה גירסה', description: 'שלבים ושדות בטאב "מבנה"', scope: 'V' },
    { id: 'version.rules.edit', group: GROUPS[0], label: 'עריכת כללי אכיפה בגירסה', description: 'כללי האכיפה ברמת הגירסה', scope: 'V' },
    { id: 'version.screens.edit', group: GROUPS[0], label: 'מסכים מקושרים', description: 'מסכים מקושרים', scope: 'V' },
    { id: 'version.archive', group: GROUPS[1], label: 'ארכיון ושחזור', description: 'מסך הארכיון ושחזור גירסה לפעילות', scope: 'V' },
    { id: 'template.view', group: GROUPS[2], label: 'צפייה בתבניות', description: 'צפייה ברשימת התבניות ובתוכנן', scope: 'G' },
    { id: 'template.create', group: GROUPS[2], label: 'יצירת תבניות', description: 'יצירה ושכפול של תבנית', scope: 'G' },
    { id: 'template.edit', group: GROUPS[2], label: 'עריכת תבניות', description: 'עריכה, הסתרה ושחזור של תבנית', scope: 'G' },
    { id: 'products.manage', group: GROUPS[3], label: 'ניהול מערכות ותגיות', description: 'הוספה, שינוי שם והסתרה של מערכת; קביעת כלל הסיכון של מערכת; הוספה, שינוי שם ומחיקה של תגית', scope: 'G' },
    { id: 'settings.manage', group: GROUPS[3], label: 'ניהול תפקידים והגדרות', description: 'תפקידים (הוספה, שינוי שם, הסתרה, מחיקה) ופרמטרים כלליים', scope: 'G' },
    { id: 'components.manage', group: GROUPS[3], label: 'ניהול ספריית רכיבים', description: 'יצירה, עריכה והסתרה של רכיבים בספרייה, וניהול רשימת הסביבות', scope: 'G' },
    { id: 'permissions.manage', group: GROUPS[4], label: 'ניהול הרשאות', description: 'רולים, אובייקטי רול, תפקיד לרול, משתמשים ואכיפה', scope: 'G' },
    { id: 'members.manage', group: GROUPS[4], label: 'ניהול חברות', description: 'שיוך משתמשים למערכת', scope: 'PV' },
    { id: 'scope.all', group: GROUPS[4], label: 'גישה לכל המערכות והגירסאות', description: 'עוקף חברות: פועל בכל הגירסאות (צפייה פתוחה לכולם)', scope: 'G' }
  ];
  const OBJECT_IDS = CATALOG.map((o) => o.id);
  /** Objects a role holds automatically with another (owner decision מ19): object -> the object that grants it. Shown ticked and locked in the roles screen. */
  const IMPLIED = { 'components.manage': 'permissions.manage' };
  const CATALOG_BY_ID = {};
  CATALOG.forEach((o) => { CATALOG_BY_ID[o.id] = o; });

  const only = (pred) => CATALOG.filter(pred).map((o) => o.id);
  const SEED_ROLES = [
    { id: 'role_admin', name: 'מנהל הרשאות', objects: OBJECT_IDS.slice() },
    { id: 'role_lead', name: 'ראש צוות', objects: only((o) => o.id.indexOf('version.') === 0 || o.group === GROUPS[2] || o.id === 'members.manage') },
    { id: 'role_contributor', name: 'תורם', objects: ['template.view'] },
    { id: 'role_viewer', name: 'צופה', objects: ['template.view'] }
  ];

  const has = (obj, key) => !!obj && typeof obj === 'object' && Object.prototype.hasOwnProperty.call(obj, key);
  const isPlain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

  /**
   * A fresh config/permissions.json: enforcement off, the four seed roles (assigned to nobody), no mappings or memberships.
   * @param {{id:string,name:string}} actor @param {string} now ISO timestamp @returns {Object}
   */
  function seedPermissions(actor, now) {
    return {
      schemaVersion: 1,
      enforcement: 'off',
      roles: E.newElement({ list: SEED_ROLES.map((r) => ({ id: r.id, name: r.name, objects: r.objects.slice(), hidden: false })) }, actor, now),
      positionRoles: {},
      memberships: {}
    };
  }

  /**
   * @param {Object|null} perms the permissions document (if it could be read) @param {'ok'|'missing'|'corrupt'|'unreadable'|'newer'} [state] how reading the file went
   * @returns {'off'|'on'|'locked'} a missing file is off (the tool behaves as before); a corrupt, unreadable or newer file locks everything (fail closed)
   */
  function enforcementOf(perms, state) {
    const s = state || (perms ? 'ok' : 'missing');
    if (s === 'missing') return 'off';
    if (s !== 'ok' || !perms) return 'locked';
    return perms.enforcement === 'on' ? 'on' : perms.enforcement === 'off' ? 'off' : 'locked';
  }

  /** @param {{users?:Object}|null} usersDoc @param {string} id @returns {Object|null} the raw user record with its id added, or null */
  function userRecord(usersDoc, id) {
    if (!usersDoc || !id || !has(usersDoc.users, id)) return null;
    return Object.assign({ id }, usersDoc.users[id]);
  }

  /**
   * The permission objects a user holds: the union of the roles of all their positions (positionRoles) and their directRoles, limited to visible roles and to
   * objects still in the catalog. A user who is not active (pending, provisioned, unknown status), is hidden or missing holds nothing.
   * @param {Object|null} user a user record (see userRecord) @param {Object|null} perms @returns {string[]} object ids in catalog order
   */
  function effectiveObjects(user, perms) {
    if (!user || !perms || user.hidden || U.statusOf(user) !== 'active') return [];
    const live = {};
    ((perms.roles && Array.isArray(perms.roles.list)) ? perms.roles.list : []).forEach((r) => { if (r && !r.hidden) live[r.id] = r; });
    const roleIds = [];
    U.positionsOf(user).forEach((pos) => {
      const pr = has(perms.positionRoles, pos) ? perms.positionRoles[pos] : null;
      if (pr && Array.isArray(pr.roleIds)) pr.roleIds.forEach((id) => roleIds.push(id));
    });
    if (Array.isArray(user.directRoles)) user.directRoles.forEach((id) => roleIds.push(id));
    const held = {};
    roleIds.forEach((id) => {
      if (has(live, id) && Array.isArray(live[id].objects)) withImplied(live[id].objects).forEach((o) => { held[o] = true; });
    });
    return OBJECT_IDS.filter((o) => held[o] === true);
  }

  /** @param {string[]} objects a role's stored objects @returns {string[]} the same plus the objects they grant automatically (IMPLIED) */
  function withImplied(objects) {
    const out = objects.slice();
    Object.keys(IMPLIED).forEach((o) => { if (out.indexOf(o) === -1 && objects.indexOf(IMPLIED[o]) !== -1) out.push(o); });
    return out;
  }

  /** @param {string} objectId @param {string[]} objects a role's stored objects @returns {string|null} the object that grants it automatically to this role, null when it is not implied here */
  const impliedBy = (objectId, objects) => (has(IMPLIED, objectId) && (objects || []).indexOf(IMPLIED[objectId]) !== -1 ? IMPLIED[objectId] : null);

  /** @param {Object|null} perms @param {string} productId @param {string} userId @returns {boolean} a visible (not hidden) membership element for that system and user */
  function isProductMember(perms, productId, userId) {
    if (!perms || !isPlain(perms.memberships)) return false;
    const key = productId + ':' + userId;
    return has(perms.memberships, key) && !perms.memberships[key].hidden;
  }

  function hasAnyMembership(perms, userId) {
    if (!perms || !isPlain(perms.memberships)) return false;
    return Object.keys(perms.memberships).some((k) => k.slice(k.indexOf(':') + 1) === userId && !perms.memberships[k].hidden);
  }

  /**
   * @param {Object} doc a version document
   * @returns {{productId:string, versionId:string, memberIds:string[], managerIds:string[]}} what scope checks need: its system, its id, the users on its team (assigned to at least one position, not hidden)
   *   plus its non-hidden managers (memberIds), and the non-hidden managers alone (managerIds)
   */
  function scopeOfVersion(doc) {
    const TEAM = isNode ? require('../core/team.js') : root.VT.team;
    const managers = isPlain(doc && doc.managers) ? doc.managers : {};
    const managerIds = Object.keys(managers).filter((id) => isPlain(managers[id]) && !managers[id].hidden);
    const memberIds = TEAM.teamIndex(doc).members.slice();
    managerIds.forEach((id) => { if (memberIds.indexOf(id) === -1) memberIds.push(id); });
    return {
      productId: doc && doc.meta && doc.meta.productId ? doc.meta.productId.value : undefined,
      versionId: doc ? doc.id : undefined,
      memberIds,
      managerIds
    };
  }

  /**
   * @param {Object|null} user a user record @param {string} objectId @param {Object|null} scope see scopeOfVersion @param {Object|null} [settings]
   * @returns {boolean} the object is granted to version managers and the user is an active, visible manager of exactly this version scope
   */
  function grantedToManager(user, objectId, scope, settings) {
    if (!user || user.hidden || U.statusOf(user) !== 'active' || !scope || !Array.isArray(scope.memberIds) || !Array.isArray(scope.managerIds)) return false;
    return scope.managerIds.indexOf(user.id) !== -1 && MG.isGranted(settings, objectId);
  }

  /**
   * Is the user allowed this object? (1) enforcement off: yes; locked: no. (2) a missing, hidden or not-active user: no. (3) object not among the user's objects: no.
   * (4) global object: yes. (5) user holds scope.all: yes. (6) a version scope (it lists memberIds): the user must be a member of THAT version (system membership no longer inherits into versions).
   * (7) a system scope (no memberIds): only objects that apply to a system (not version-only ones), for a member of that system.
   * With no scope ("anywhere", for hiding UI): a system-only object needs some membership, any other passes (rows are filtered afterwards).
   * Version-manager grants (settings.versionManagerGrants, see managerGrants.js): an object the user does NOT hold through roles is still allowed when it is granted and the user is an active manager
   * of THIS version scope (scope.managerIds); nothing else (no other version, no system scope, no "anywhere", no field performing) is widened.
   * @param {Object|null} user a user record @param {string} objectId
   * @param {{productId?:string, versionId?:string, memberIds?:string[]}|null} scope see scopeOfVersion; a scope that still holds an unresolved `ref` matches nothing
   * @param {{perms:Object|null, enforcement?:'on'|'off'|'locked', settings?:Object|null}} ctx enforcement defaults to enforcementOf(perms); settings supplies the version-manager grants (missing = none)
   * @returns {boolean}
   */
  function can(user, objectId, scope, ctx) {
    const mode = ctx.enforcement || enforcementOf(ctx.perms);
    if (mode === 'off') return true;
    if (mode === 'locked') return false;
    const held = effectiveObjects(user, ctx.perms);
    if (held.indexOf(objectId) === -1) return grantedToManager(user, objectId, scope, ctx.settings);
    const entry = CATALOG_BY_ID[objectId];
    if (entry.scope === 'G' || held.indexOf('scope.all') !== -1) return true;
    if (!scope) return entry.scope === 'P' ? hasAnyMembership(ctx.perms, user.id) : true;
    if (Array.isArray(scope.memberIds)) return entry.scope !== 'P' && scope.memberIds.indexOf(user.id) !== -1;
    return entry.scope !== 'V' && isProductMember(ctx.perms, scope.productId, user.id);
  }

  /**
   * @param {Object|null} perms @param {{users?:Object}|null} usersDoc @param {string} [objectId] default 'permissions.manage'
   * @returns {string[]} ids of the active, visible users who hold the object
   */
  function activeHolders(perms, usersDoc, objectId) {
    if (!perms || !usersDoc || !isPlain(usersDoc.users)) return [];
    const object = objectId || 'permissions.manage';
    return Object.keys(usersDoc.users).filter((id) => effectiveObjects(userRecord(usersDoc, id), perms).indexOf(object) !== -1);
  }

  /**
   * The lockout guard (PERMISSIONS_DESIGN §9): the last holder of permissions.manage cannot be removed, and enforcement cannot be on without one.
   * @param {{permsBefore:Object|null, permsAfter:Object|null, usersBefore:Object|null, usersAfter:Object|null}} states documents before and after a write
   * @returns {{ok:true}|{ok:false, reason:'last-holder'|'enforcement-without-holder'}}
   */
  function checkInvariants(states) {
    const before = activeHolders(states.permsBefore, states.usersBefore);
    const after = activeHolders(states.permsAfter, states.usersAfter);
    if (before.length >= 1 && after.length === 0) return { ok: false, reason: 'last-holder' };
    if (states.permsAfter && states.permsAfter.enforcement === 'on' && after.length === 0) return { ok: false, reason: 'enforcement-without-holder' };
    return { ok: true };
  }

  /**
   * What the UI asks: the signed-in user's view of the permissions. Everything is allowed while enforcement is off (or the file is missing). The manager / owner / field questions
   * are the same tier rules the authorizer applies (versionAccess.tierAllows), so the UI only mirrors what the save would decide.
   * @param {{perms:Object|null, permsState:string, usersDoc:Object|null, userId:string|null, settings?:Object|null}} src settings supplies the system owners
   * @returns {{enforcement:'on'|'off'|'locked', user:Object|null, objects:string[], can:(objectId:string, scope?:Object|null)=>boolean, canAnywhere:(objectId:string)=>boolean,
   *   isManager:(doc:Object)=>boolean, isOwner:(productId:string)=>boolean, ownsAny:()=>boolean, isMember:(doc:Object)=>boolean,
   *   canPerform:(doc:Object, item:Object)=>boolean, canActForSlot:(doc:Object, item:Object, key:string)=>boolean, canManageTeam:(doc:Object)=>boolean, canUseSideLists:(doc:Object)=>boolean,
   *   mine:(list:Object[])=>Object[]}}
   *   mine keeps the versions (documents or loaded entries) the user is a member or manager of; entries that did not load are kept only for a scope.all holder; enforcement off keeps everything.
   */
  function createAccess(src) {
    const VA = isNode ? require('./versionAccess.js') : root.VT.versionAccess; // loaded on first use: versionAccess itself requires this module
    const enforcement = enforcementOf(src.perms, src.permsState);
    const user = userRecord(src.usersDoc, src.userId);
    const ctx = { perms: src.perms, enforcement, settings: src.settings || null };
    const tctx = { perms: src.perms, enforcement, settings: src.settings || null, usersDoc: src.usersDoc };
    const objects = effectiveObjects(user, src.perms);
    const seesAll = () => objects.indexOf('scope.all') !== -1;
    return {
      enforcement,
      user,
      objects,
      can: (objectId, scope) => can(user, objectId, scope || null, ctx),
      canAnywhere: (objectId) => can(user, objectId, null, ctx),
      isManager: (doc) => VA.isManager(user, scopeOfVersion(doc), tctx),
      isOwner: (productId) => VA.isOwner(user, productId, tctx),
      ownsAny: () => VA.ownsAny(user, tctx),
      isMember: (doc) => enforcement === 'off' || (enforcement === 'on' && !!user && scopeOfVersion(doc).memberIds.indexOf(user.id) !== -1), // team member or manager
      canPerform: (doc, item) => VA.canPerform(user, item, doc, tctx),
      canActForSlot: (doc, item, key) => VA.canActForSlot(user, item, key, doc, tctx),
      canManageTeam: (doc) => VA.canManageTeam(user, scopeOfVersion(doc), tctx),
      canUseSideLists: (doc) => VA.canUseSideLists(user, doc, tctx),
      mine: (list) => {
        if (enforcement === 'off') return list.slice();
        if (enforcement === 'locked') return [];
        return list.filter((it) => {
          const failed = !!it && it.state !== undefined && it.state !== 'ok';
          if (failed || !(it && (it.doc || it.meta))) return seesAll();
          return VA.isMine(user, it.doc || it);
        });
      }
    };
  }

  const api = {
    GROUPS, CATALOG, OBJECT_IDS, CATALOG_BY_ID, IMPLIED, withImplied, impliedBy, SEED_ROLES, seedPermissions, enforcementOf, userRecord, effectiveObjects, isProductMember,
    scopeOfVersion, can, activeHolders, checkInvariants, createAccess
  };
  const VT = (root.VT = root.VT || {});
  VT.permissions = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
