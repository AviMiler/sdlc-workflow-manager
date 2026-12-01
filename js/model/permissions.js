// Permissions core (SPEC 5.2א, pure): the 20-object catalog, seed roles, effective objects of a user, can(), version visibility, lockout invariants, the read-side access helper.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const E = isNode ? require('../core/elements.js') : root.VT.elements;
  const U = isNode ? require('./users.js') : root.VT.users;

  const GROUPS = ['גירסאות', 'ארכיון', 'תבניות', 'הגדרות', 'הרשאות'];

  /**
   * @typedef {{id:string, group:string, label:string, description:string, scope:'G'|'V'|'P'|'PV'}} CatalogObject
   * scope: G global, V version (inherited from its system), P system, PV system or version.
   */
  /** @type {CatalogObject[]} order = PERMISSIONS_DESIGN §6 */
  const CATALOG = [
    { id: 'version.view', group: GROUPS[0], label: 'צפייה בגירסאות', description: 'רשימה בדשבורד, מסך הגירסה ו"המשימות שלי"', scope: 'V' },
    { id: 'version.create', group: GROUPS[0], label: 'יצירת גירסה', description: 'יצירת גירסה חדשה במערכת', scope: 'P' },
    { id: 'version.meta.edit', group: GROUPS[0], label: 'עריכת פרטי גירסה', description: 'שם, מספר, תאריכים, הערות, Jira ומנהל שחרור', scope: 'V' },
    { id: 'version.status.set', group: GROUPS[0], label: 'שינוי סטטוס', description: 'שינוי סטטוס הגירסה, חוץ משחרור', scope: 'V' },
    { id: 'version.release', group: GROUPS[0], label: 'שחרור גירסה', description: 'מעבר לסטטוס "שוחרר"', scope: 'V' },
    { id: 'version.gate.override', group: GROUPS[0], label: 'עקיפת שער שחרור', description: 'שחרור למרות אזהרת שער השחרור', scope: 'V' },
    { id: 'version.structure.edit', group: GROUPS[0], label: 'עריכת מבנה גירסה', description: 'שלבים ושדות בטאב "מבנה"', scope: 'V' },
    { id: 'version.rules.edit', group: GROUPS[0], label: 'עריכת כללי אכיפה בגירסה', description: 'כללי האכיפה ברמת הגירסה', scope: 'V' },
    { id: 'version.screens.edit', group: GROUPS[0], label: 'מסכים מקושרים', description: 'מסכים מקושרים וכתובת שדה embed', scope: 'V' },
    { id: 'version.fill', group: GROUPS[0], label: 'מילוי שדות', description: 'מילוי ערכי שדות ושורות ברשימות, ללא הגבלה לפי התפקיד האחראי', scope: 'V' },
    { id: 'version.export', group: GROUPS[0], label: 'הדפסה וייצוא', description: 'הדפסה ו-CSV של גירסה ושל הדשבורד (רק מה שנראה)', scope: 'V' },
    { id: 'version.archive', group: GROUPS[1], label: 'ארכיון ושחזור', description: 'מסך הארכיון ושחזור גירסה לפעילות', scope: 'V' },
    { id: 'template.view', group: GROUPS[2], label: 'צפייה בתבניות', description: 'צפייה ברשימת התבניות ובתוכנן', scope: 'G' },
    { id: 'template.create', group: GROUPS[2], label: 'יצירת תבניות', description: 'יצירה ושכפול של תבנית', scope: 'G' },
    { id: 'template.edit', group: GROUPS[2], label: 'עריכת תבניות', description: 'עריכה, הסתרה ושחזור של תבנית', scope: 'G' },
    { id: 'products.manage', group: GROUPS[3], label: 'ניהול מערכות', description: 'הוספה, שינוי שם והסתרה של מערכת', scope: 'G' },
    { id: 'settings.manage', group: GROUPS[3], label: 'ניהול תפקידים והגדרות', description: 'תפקידים (הוספה, שינוי שם, הסתרה, מחיקה) ופרמטרים כלליים', scope: 'G' },
    { id: 'permissions.manage', group: GROUPS[4], label: 'ניהול הרשאות', description: 'רולים, אובייקטי רול, תפקיד לרול, משתמשים, אכיפה וקישור מכשיר מחדש', scope: 'G' },
    { id: 'members.manage', group: GROUPS[4], label: 'ניהול חברות', description: 'שיוך משתמשים למערכת או לגירסה והחלטה בבקשות הצטרפות', scope: 'PV' },
    { id: 'scope.all', group: GROUPS[4], label: 'גישה לכל המערכות והגירסאות', description: 'עוקף חברות: רואה ופועל בכל המערכות והגירסאות', scope: 'G' }
  ];
  const OBJECT_IDS = CATALOG.map((o) => o.id);
  const CATALOG_BY_ID = {};
  CATALOG.forEach((o) => { CATALOG_BY_ID[o.id] = o; });

  const only = (pred) => CATALOG.filter(pred).map((o) => o.id);
  const SEED_ROLES = [
    { id: 'role_admin', name: 'מנהל הרשאות', objects: OBJECT_IDS.slice() },
    { id: 'role_lead', name: 'ראש צוות', objects: only((o) => o.id.indexOf('version.') === 0 || o.group === GROUPS[2] || o.id === 'members.manage') },
    { id: 'role_contributor', name: 'תורם', objects: ['version.view', 'version.fill', 'version.export', 'template.view'] },
    { id: 'role_viewer', name: 'צופה', objects: ['version.view', 'template.view'] }
  ];

  const has = (obj, key) => !!obj && typeof obj === 'object' && Object.prototype.hasOwnProperty.call(obj, key);
  const isPlain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

  /**
   * A fresh config/permissions.json: enforcement off, the four seed roles (assigned to nobody), no mappings, memberships or requests.
   * @param {{id:string,name:string}} actor @param {string} now ISO timestamp @returns {Object}
   */
  function seedPermissions(actor, now) {
    return {
      schemaVersion: 1,
      enforcement: 'off',
      roles: E.newElement({ list: SEED_ROLES.map((r) => ({ id: r.id, name: r.name, objects: r.objects.slice(), hidden: false })) }, actor, now),
      positionRoles: {},
      memberships: {},
      requests: {}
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
      if (has(live, id) && Array.isArray(live[id].objects)) live[id].objects.forEach((o) => { held[o] = true; });
    });
    return OBJECT_IDS.filter((o) => held[o] === true);
  }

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
   * @returns {{productId:string, versionId:string, memberIds:string[]}} what scope checks need: its system, its id, and the non-hidden direct members
   */
  function scopeOfVersion(doc) {
    const members = isPlain(doc && doc.members) ? doc.members : {};
    return {
      productId: doc && doc.meta && doc.meta.productId ? doc.meta.productId.value : undefined,
      versionId: doc ? doc.id : undefined,
      memberIds: Object.keys(members).filter((id) => !members[id].hidden)
    };
  }

  /**
   * Is the user allowed this object? (1) enforcement off: yes; locked: no. (2) a missing, hidden or not-active user: no. (3) object not among the user's objects: no.
   * (4) global object: yes. (5) user holds scope.all: yes. (6) system object: member of that system. (7) version object (system objects inherit): member of the system or of the version.
   * With no scope ("anywhere", for hiding UI): a system object needs some membership, a version object passes (rows are filtered afterwards).
   * @param {Object|null} user a user record @param {string} objectId
   * @param {{productId?:string, versionId?:string, memberIds?:string[]}|null} scope see scopeOfVersion; a scope that still holds an unresolved `ref` matches nothing
   * @param {{perms:Object|null, enforcement?:'on'|'off'|'locked'}} ctx enforcement defaults to enforcementOf(perms)
   * @returns {boolean}
   */
  function can(user, objectId, scope, ctx) {
    const mode = ctx.enforcement || enforcementOf(ctx.perms);
    if (mode === 'off') return true;
    if (mode === 'locked') return false;
    const held = effectiveObjects(user, ctx.perms);
    if (held.indexOf(objectId) === -1) return false;
    const entry = CATALOG_BY_ID[objectId];
    if (entry.scope === 'G' || held.indexOf('scope.all') !== -1) return true;
    if (!scope) return entry.scope === 'P' ? hasAnyMembership(ctx.perms, user.id) : true;
    if (isProductMember(ctx.perms, scope.productId, user.id)) return true;
    return entry.scope !== 'P' && Array.isArray(scope.memberIds) && scope.memberIds.indexOf(user.id) !== -1;
  }

  /**
   * Keeps what the user may see. Enforcement off returns everything; locked returns nothing.
   * @param {Object|null} user @param {(Object|{doc?:Object, state?:string})[]} list version documents or loaded entries ({file, state, doc})
   * @param {{perms:Object|null, enforcement?:string}} ctx @param {string} [objectId] default 'version.view'
   * @returns {Object[]} the kept items (same objects); entries that did not load (corrupt, newer) are kept only for a scope.all holder
   */
  function visibleVersions(user, list, ctx, objectId) {
    const mode = ctx.enforcement || enforcementOf(ctx.perms);
    if (mode === 'off') return list.slice();
    if (mode === 'locked') return [];
    const object = objectId || 'version.view';
    const held = effectiveObjects(user, ctx.perms);
    return list.filter((it) => {
      const failed = !!it && it.state !== undefined && it.state !== 'ok';
      if (failed || !(it && (it.doc || it.meta))) return held.indexOf(object) !== -1 && held.indexOf('scope.all') !== -1;
      return can(user, object, scopeOfVersion(it.doc || it), ctx);
    });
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
   * What the UI asks: the signed-in user's view of the permissions. Everything is allowed while enforcement is off (or the file is missing).
   * @param {{perms:Object|null, permsState:string, usersDoc:Object|null, userId:string|null}} src
   * @returns {{enforcement:'on'|'off'|'locked', user:Object|null, objects:string[], can:(objectId:string, scope?:Object|null)=>boolean, canAnywhere:(objectId:string)=>boolean, visible:(list:Object[], objectId?:string)=>Object[]}}
   */
  function createAccess(src) {
    const enforcement = enforcementOf(src.perms, src.permsState);
    const user = userRecord(src.usersDoc, src.userId);
    const ctx = { perms: src.perms, enforcement };
    return {
      enforcement,
      user,
      objects: effectiveObjects(user, src.perms),
      can: (objectId, scope) => can(user, objectId, scope || null, ctx),
      canAnywhere: (objectId) => can(user, objectId, null, ctx),
      visible: (list, objectId) => visibleVersions(user, list, ctx, objectId)
    };
  }

  const api = {
    GROUPS, CATALOG, OBJECT_IDS, CATALOG_BY_ID, SEED_ROLES, seedPermissions, enforcementOf, userRecord, effectiveObjects, isProductMember,
    scopeOfVersion, can, visibleVersions, activeHolders, checkInvariants, createAccess
  };
  const VT = (root.VT = root.VT || {});
  VT.permissions = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
