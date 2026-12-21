// The side-list access tier the UI asks ("member-or-manager", judged on the version's team; pure versionAccess / permissions.createAccess). The server's authorizer enforces it (C#: Permissions/Requirements/SideListRules.cs, with its own tests).
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const VA = require('../js/model/versionAccess.js');
const PERM = require('../js/model/permissions.js');
const TEAM = require('../js/core/team.js');
const { makePerms, makeUsers, makeVersion, el } = require('./helpers/permFixtures.js');

const T0 = '2026-11-30T09:00:00.000Z';
const NOW = '2026-12-01T12:00:00.000Z';
const PRD = 'prd_a1b2c3d4';
const FILE = 'versions/' + PRD + '__4.2.0__ab12.json';
const TPL = 'templates/tpl_default_regular.json';
const actor = (id) => ({ id, name: id });
const MGR = actor('usr_mgr00001');   // listed manager of the version, not on the team
const OWNER = actor('usr_owner001'); // owner of the system, not on the team
const ROOT = actor('usr_root0001');  // scope.all, not on the team
const D1 = actor('usr_dev00001');    // on the team at dev
const D2 = actor('usr_dev00002');    // on the team at dev
const OUT = actor('usr_out00001');   // holds dev, NOT on the team
const GONE = actor('usr_gone0001');  // on the team, but the entry is hidden
const PEND = actor('usr_pend0001');  // on the team, but a registration still pending
const GHOST = actor('usr_ghost001'); // not in users.json at all

const LST = 'lst_aaaaaaaa';
const ROW = 'row_bbbbbbbb';
const LP = 'sidelist:' + LST;
const RP = LP + '.entries.' + ROW;
const listContent = (over) => Object.assign({ name: 'סיכונים', type: 'list_text', config: {}, hidden: false, order: 10 }, over || {});
const rowContent = (text, over) => Object.assign({ hidden: false, order: 10, data: { text: text || 'שורה' } }, over || {});
const COL = { id: 'col_aaaaaaaa', label: 'שם', kind: 'text' };
const tableContent = (columns) => listContent({ type: 'list_table', config: { columns } });

function versionDoc(over) {
  const doc = makeVersion(['dev:' + D1.id, 'dev:' + D2.id, 'dev:' + PEND.id, 'dev:' + GONE.id]);
  doc.team['dev:' + GONE.id] = el({ hidden: true });
  doc.managers = { [MGR.id]: el({ hidden: false }) };
  doc.sideLists = { [LST]: Object.assign(el(listContent()), { entries: { [ROW]: el(rowContent('קיים')) } }) };
  return over ? over(doc) || doc : doc;
}

// ---------- the tier ----------

test('tier member-or-manager (pure): a visible team member, a listed manager, a system owner and a scope.all holder pass; a non-member, a hidden entry, a pending user and an unknown user do not', () => {
  const d = versionDoc();
  const users = makeUsers({ [D1.id]: { positions: ['dev'] }, [OUT.id]: { positions: ['dev'] }, [MGR.id]: { positions: [] }, [GONE.id]: { positions: ['dev'] }, [PEND.id]: { positions: ['dev'], status: 'pending' }, [OWNER.id]: { positions: [] }, [ROOT.id]: { positions: [] } });
  const perms = makePerms({ roles: { root: ['scope.all'] }, positionRoles: {} });
  users.users[ROOT.id] = Object.assign({}, users.users[ROOT.id], { directRoles: ['root'] });
  const settings = { owners: { [PRD + ':' + OWNER.id]: el({ hidden: false }) } };
  const ctx = { perms, enforcement: 'on', settings, usersDoc: users };
  const alt = { tier: 'member-or-manager', scope: PERM.scopeOfVersion(d), team: TEAM.teamIndex(d) };
  const allows = (who) => VA.tierAllows(PERM.userRecord(users, who.id), alt, ctx);
  assert.deepStrictEqual([D1, MGR, OWNER, ROOT].map(allows), [true, true, true, true]);
  assert.deepStrictEqual([OUT, GONE, PEND, GHOST].map(allows), [false, false, false, false]);
  assert.strictEqual(VA.tierAllows(null, alt, ctx), false, 'no user');
  assert.strictEqual(VA.tierAllows(PERM.userRecord(users, OUT.id), alt, Object.assign({}, ctx, { enforcement: 'off' })), true, 'enforcement off is open like every tier');
  assert.strictEqual(VA.tierAllows(PERM.userRecord(users, D1.id), alt, Object.assign({}, ctx, { enforcement: 'locked' })), false, 'locked');
});

test('tier member-or-manager: a damaged team (not an object, an array, a malformed key) gives nobody membership, managers still pass', () => {
  const users = makeUsers({ [D1.id]: { positions: ['dev'] }, [MGR.id]: { positions: [] } });
  const ctx = { perms: makePerms({ roles: {} }), enforcement: 'on', settings: null, usersDoc: users };
  [{ team: 'junk' }, { team: [] }, { team: null }, { team: { 'dev:Bad Key': el({ hidden: false }) } }].forEach((bad) => {
    const d = Object.assign(versionDoc(), bad);
    d.team = bad.team;
    const alt = { tier: 'member-or-manager', scope: PERM.scopeOfVersion(d), team: TEAM.teamIndex(d) };
    assert.strictEqual(VA.tierAllows(PERM.userRecord(users, D1.id), alt, ctx), false, JSON.stringify(bad));
    assert.strictEqual(VA.tierAllows(PERM.userRecord(users, MGR.id), alt, ctx), true, 'manager: ' + JSON.stringify(bad));
  });
});

test('canUseSideLists (the UI question) asks the same tier over a document', () => {
  const d = versionDoc();
  const users = makeUsers({ [D1.id]: { positions: ['dev'] }, [OUT.id]: { positions: ['dev'] }, [MGR.id]: { positions: [] } });
  const ctx = { perms: makePerms({ roles: {} }), enforcement: 'on', settings: null, usersDoc: users };
  const can = (who) => VA.canUseSideLists(PERM.userRecord(users, who.id), d, ctx);
  assert.deepStrictEqual([D1, MGR, OUT].map(can), [true, true, false]);
  const access = (who) => PERM.createAccess({ perms: ctx.perms, permsState: 'ok', usersDoc: users, userId: who.id, settings: null });
  assert.deepStrictEqual([D1, MGR, OUT].map((who) => access(who).canUseSideLists(d)), [true, true, false]);
});
