// A ready-made permissions scenario for the UI tests: two systems, five users with different scopes, three versions, enforcement on, plus small DOM finders.
'use strict';
const { findAll, textOf, byText } = require('./fakeDom.js');
const DEF = require('../../js/model/defaults.js');
const V = require('../../js/model/versions.js');
const E = require('../../js/core/elements.js');
const { makePerms, makeUsers, el, DANA } = require('./permFixtures.js');

const PRD_A = 'prd_a1b2c3d4';
const PRD_B = 'prd_bbbbbbbb';
const NOW = '2026-12-01T12:00:00.000Z';
const T0 = '2026-11-30T09:00:00.000Z';
const PRODUCTS = [{ id: PRD_A, name: 'גבייה' }, { id: PRD_B, name: 'חיוב' }];

/**
 * A version file built from the regular template; `members` = userId -> via; `managers` = user ids who manage the version. The lists copied from the template stay as they are
 * (every field is listed by its role), except that the very first field of the first stage is left open to every member so a plain member has something to fill.
 * @returns {{file:string, doc:Object}}
 */
function makeVersion(productId, number, members, over, managers) {
  const tpl = DEF.buildDefaultTemplates(T0).find((t) => t.doc.id === 'tpl_default_regular').doc;
  const meta = Object.assign({ name: 'שם ' + number, versionNumber: number, productId, plannedRelease: '2026-12-20', status: 'development' }, over || {});
  const doc = V.createVersionFromTemplate(tpl, meta, DANA, T0);
  doc.stages[0].items[0].access = el({ responsible: [] });
  doc.members = {};
  Object.keys(members || {}).forEach((id) => { doc.members[id] = el({ via: members[id], hidden: false }); });
  if (managers && managers.length) { doc.managers = {}; managers.forEach((id) => { doc.managers[id] = el({ hidden: false }); }); }
  return { file: V.versionFileName(productId, number, () => 0.5), doc };
}

/**
 * The scenario. Roles: viewer (template.view), lead (members.manage, version.fill, version.meta.edit, template.create), boss (permissions.manage + scope.all).
 * Users: sys (member of version A1), vers (member of version B1 only), none (no membership), boss, lead (member and manager of A1, owner of system A).
 * @param {{enforcement?:'on'|'off', extraUsers?:Object, extraRoles?:Object, extraMemberships?:string[], extraOwners?:string[]}} [o] extraOwners: "<prd>:<usr>" keys added to the system owners
 */
function world(o) {
  const x = o || {};
  const a1 = makeVersion(PRD_A, '4.0.0', { usr_sys00001: 'manual', usr_lead0001: 'creator' }, {}, ['usr_lead0001']);
  const a2 = makeVersion(PRD_A, '4.1.0', {});
  const b1 = makeVersion(PRD_B, '2.0.0', { usr_vers0001: 'manual' });
  const perms = makePerms({
    enforcement: x.enforcement || 'on',
    roles: Object.assign({
      viewer: ['version.archive', 'template.view'],
      lead: ['version.archive', 'members.manage', 'version.fill', 'version.meta.edit', 'template.view', 'template.create'],
      boss: ['permissions.manage', 'scope.all', 'version.archive', 'members.manage', 'products.manage', 'settings.manage', 'template.view', 'template.edit']
    }, x.extraRoles || {}),
    positionRoles: { release_manager: ['lead'], qa: ['viewer'], dev: ['viewer'], security: ['boss'], tester: ['viewer'] },
    memberships: [PRD_A + ':usr_sys00001', PRD_A + ':usr_lead0001'].concat(x.extraMemberships || [])
  });
  const users = makeUsers(Object.assign({
    usr_sys00001: { name: 'משתמש מערכת', positions: ['tester'] }, usr_vers0001: { name: 'משתמש גירסה', positions: ['tester'] }, usr_none0001: { name: 'משתמש חיצוני', positions: ['tester'] },
    usr_boss0001: { name: 'מנהל על', positions: ['security'] }, usr_lead0001: { name: 'ראש צוות', positions: ['release_manager'] }
  }, x.extraUsers || {}));
  return { users, perms, versions: { [a1.file]: a1.doc, [a2.file]: a2.doc, [b1.file]: b1.doc }, files: { a1: a1.file, a2: a2.file, b1: b1.file }, docs: { a1: a1.doc, a2: a2.doc, b1: b1.doc }, products: PRODUCTS, settingsV2: true, owners: [PRD_A + ':usr_lead0001'].concat(x.extraOwners || []) };
}

const rows = (app) => findAll(app.$('view'), (n) => n.tag === 'tr' && String(n.className).indexOf('clickable') !== -1);
const rowTexts = (app) => rows(app).map(textOf);
const cardOf = (app, title) => findAll(app.$('view'), (n) => n.tag === 'div' && /(^| )card( |$)/.test(n.className) && findAll(n, (h) => (h.tag === 'h3' || h.tag === 'h4') && textOf(h).trim() === title).length > 0)[0];
const btn = (root, label) => byText(root, 'button', label);
/** @returns {Object|undefined} the permissions screen tab button with that id (overview|users|roles|positions|requests) */
const permTab = (app, id) => findAll(app.$('view'), (n) => n.tag === 'button' && n.attrs.role === 'tab' && n.dataset.tab === id)[0];
/** @returns {Object|undefined} the role list entry of a role id (roles tab) */
const roleItem = (app, id) => findAll(app.$('view'), (n) => n.tag === 'button' && /(^| )role-item( |$)/.test(n.className) && n.dataset.role === id)[0];
/** @returns {Object|undefined} the row of a position id inside the positions card */
const posRow = (card, id) => findAll(card, (n) => n.tag === 'tr' && n.dataset.position === id)[0];

module.exports = { PRD_A, PRD_B, NOW, T0, PRODUCTS, makeVersion, world, rows, rowTexts, cardOf, btn, permTab, roleItem, posRow, E };
