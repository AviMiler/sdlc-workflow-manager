// Acceptance criteria 1-11 of PERMISSIONS_DESIGN §13 (SPEC 5.2א), restated for Layer B (open viewing, version membership, system owners, no inheritance), as end-to-end scenarios over the in-memory fs with several clients, each on its own storage with the real authorizer installed; criterion 11 = the same operations with no permissions file.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { createFakeFs } = require('./helpers/fakeFs.js');
const { createStorage } = require('../js/core/storage.js');
const S = require('../js/core/session.js');
const E = require('../js/core/elements.js');
const M = require('../js/core/merge.js');
const DEF = require('../js/model/defaults.js');
const V = require('../js/model/versions.js');
const D = require('../js/model/dashboard.js');
const ARC = require('../js/model/archive.js');
const CSV = require('../js/model/csv.js');
const U = require('../js/model/users.js');
const SET = require('../js/model/settings.js');
const PERM = require('../js/model/permissions.js');
const RQ = require('../js/model/permissionsRequired.js');
const ADM = require('../js/model/permissionsAdmin.js');
const AUTH = require('../js/model/authorize.js');
const { makePerms, makeUsers, el } = require('./helpers/permFixtures.js');

const T0 = '2026-11-30T09:00:00.000Z';
const NOW = '2026-12-01T12:00:00.000Z';
const PRD_A = 'prd_aaaaaaaa';
const PRD_B = 'prd_bbbbbbbb';
const actor = (id) => ({ id, name: id });
const ADMIN = actor('usr_admin001');
const LEAD = actor('usr_lead0001');
const DEV = actor('usr_dev00001');
const QA = actor('usr_qa000001');
const OUT = actor('usr_out00001');
const VONLY = actor('usr_vonly001');
const NEWBIE = actor('usr_newbie01');
const NOBODY = actor('usr_nobody01');
const ALL = PERM.OBJECT_IDS;
const FILE_A = 'a__1.0.0__aaaa.json';
const FILE_A2 = 'a__1.1.0__aaaa.json';
const FILE_B = 'b__2.0.0__aaaa.json';

/** Roles and users of the scenario; permissions are enforced unless `over.enforcement` says otherwise. */
function permsDoc(over) {
  const o = over || {};
  return makePerms({
    enforcement: o.enforcement || 'on',
    roles: {
      boss: ALL, lead: ['version.meta.edit', 'version.archive', 'members.manage', 'template.view'],
      worker: ['version.archive', 'template.view'], reader: ['template.view']
    },
    positionRoles: { chief: ['boss'], release_manager: ['lead'], dev: ['worker'], qa: ['worker'], support: ['worker'] },
    memberships: [PRD_A + ':' + LEAD.id, PRD_A + ':' + DEV.id, PRD_A + ':' + QA.id]
  });
}
const usersDoc = () => makeUsers({
  [ADMIN.id]: { name: 'מנהל', positions: ['chief'] }, [LEAD.id]: { name: 'ראש צוות', positions: ['release_manager'] }, [DEV.id]: { name: 'מפתח', positions: ['dev'] },
  [QA.id]: { name: 'בודק', positions: ['qa'] }, [OUT.id]: { name: 'חיצוני', positions: ['dev'] }, [NOBODY.id]: { name: 'ללא תפקיד', positions: [] }, [VONLY.id]: { name: 'גירסה בלבד', positions: ['support'] },
  usr_prov0001: { name: 'מראש', nationalId: '222222226', positions: ['dev'], status: 'provisioned' },
  usr_pend0001: { name: 'ממתין', nationalId: '444444442', positions: [], requestedPositions: ['dev'], status: 'pending' }
});

/** A folder with config, default templates and three versions: two in system A (LEAD owns A; in the first LEAD manages, DEV and QA are members), one in B where VONLY is on the team. */
async function world(over) {
  const o = over || {};
  const fs = createFakeFs();
  const settings = SET.defaultSettings(DEF.SYSTEM_ACTOR, T0);
  settings.products.list = [{ id: PRD_A, name: 'גבייה', hidden: false }, { id: PRD_B, name: 'חיוב', hidden: false }];
  const upgraded = require('../js/core/schema.js').upgrade('config/settings.json', settings);
  upgraded.owners = { [PRD_A + ':' + LEAD.id]: el({ hidden: false }) };
  fs.put('config/settings.json', JSON.stringify(upgraded));
  fs.put('config/users.json', JSON.stringify(usersDoc()));
  if (o.perms !== false) fs.put('config/permissions.json', JSON.stringify(o.perms || permsDoc(o)));
  const client = (who) => ({ who, store: createStorage(fs, { now: () => NOW, authorizer: AUTH.createAuthorizer() }) });
  const w = { fs, client, plain: createStorage(fs, { now: () => NOW }) };
  await DEF.installDefaults(w.plain, T0);
  const tpl = fs.peek('templates/tpl_default_regular.json');
  const make = (file, productId, number, team, managers) => { // team = "<position>:<user>" keys; the first field of the template is for all version members
    const doc = V.createVersionFromTemplate(tpl, { name: 'גירסה ' + number, versionNumber: number, productId, plannedRelease: '2026-12-20' }, LEAD, T0);
    team.forEach((key) => { doc.team[key] = el({ hidden: false }); });
    if (managers) { doc.managers = {}; managers.forEach((id) => { doc.managers[id] = el({ hidden: false }); }); }
    fs.put('versions/' + file, JSON.stringify(doc));
  };
  make(FILE_A, PRD_A, '1.0.0', ['dev:' + DEV.id, 'qa:' + QA.id], [LEAD.id]);
  make(FILE_A2, PRD_A, '1.1.0', []);
  make(FILE_B, PRD_B, '2.0.0', ['dev:' + VONLY.id]);
  return w;
}

const saveEdit = (c, path, base, edits) => {
  const dirty = {};
  Object.keys(edits).forEach((p) => M.markDirty(dirty, base, p, edits[p], 'הערה'));
  return c.store.save(path, { base, dirty, actor: c.who });
};
const read = (fs, path) => fs.peek(path);
const record = (w, id) => PERM.userRecord(read(w.fs, 'config/users.json'), id);
const permsOf = (w) => read(w.fs, 'config/permissions.json');
const ctxOf = (w) => ({ perms: permsOf(w) });
const accessOf = (w, who) => PERM.createAccess({ perms: permsOf(w), permsState: 'ok', usersDoc: read(w.fs, 'config/users.json'), userId: who.id, settings: read(w.fs, 'config/settings.json') });
/** The files of "my versions" (on the team or manager) of a user, as the dashboard default shows them. */
const mineFiles = async (w, who) => {
  const entries = (await w.plain.loadVersions()).entries;
  return accessOf(w, who).mine(entries).map((e) => e.file).sort();
};

test('criterion 1: viewing is open: a user who belongs to nothing still sees every version (list, archive, export); "mine" shows only their own, and they can act nowhere', async () => {
  const w = await world();
  const entries = (await w.plain.loadVersions()).entries;
  assert.strictEqual(D.buildDashboard(entries, { productName: (x) => x, userName: (x) => x }, NOW).rows.length, 3, 'nothing is hidden from anyone');
  assert.deepStrictEqual(await mineFiles(w, NOBODY), [], 'no assignment: nothing is "mine"');
  assert.deepStrictEqual(await mineFiles(w, OUT), [], 'holding a position without being assigned to it on a version does not make the version theirs');
  assert.deepStrictEqual(await mineFiles(w, DEV), [FILE_A], 'assigned to a position of the version');
  assert.deepStrictEqual(await mineFiles(w, LEAD), [FILE_A, FILE_A2, FILE_B].sort(), 'the creator of the fixtures is the manager of all three');
  const archived = E.deepClone(read(w.fs, 'versions/' + FILE_A));
  archived.meta.status = E.newElement({ value: 'released' }, LEAD, '2026-11-01T00:00:00.000Z');
  w.fs.put('archive/2026/' + FILE_A, JSON.stringify(archived));
  assert.strictEqual((await ARC.listArchive(w.plain)).entries.length, 1, 'the archive lists for everyone');
  const base = read(w.fs, 'versions/' + FILE_A2);
  assert.strictEqual((await saveEdit(w.client(OUT), 'versions/' + FILE_A2, base, { 'meta.notes': { value: 'x' } })).status, 'forbidden', 'seeing is not acting');
  assert.ok(CSV.dashboardCsv([]).length > 0);
});

test('criterion 2: the team is per version: a team member acts only in its own version; membership of the system or of a sibling gives nothing', async () => {
  const w = await world();
  const fillIn = (file, who) => { // each caller writes its own text, so an allowed save is a real change and a refused one is not a no-op
    const base = read(w.fs, 'versions/' + file);
    return saveEdit(w.client(who), 'versions/' + file, base, { ['item:' + base.stages[0].items[0].id + '.value']: { data: { text: who.id }, na: null, dueDate: null, assignee: null } });
  };
  assert.strictEqual((await fillIn(FILE_A, DEV)).status, 'saved');
  assert.strictEqual((await fillIn(FILE_A2, DEV)).status, 'forbidden', 'a sibling version of the same system');
  const later = E.deepClone(read(w.fs, 'versions/' + FILE_A2));
  later.id = 'ver_later0001';
  w.fs.put('versions/a__1.2.0__aaaa.json', JSON.stringify(later));
  assert.strictEqual((await fillIn('a__1.2.0__aaaa.json', DEV)).status, 'forbidden', 'a version created later: no inheritance from the system');
  assert.strictEqual((await fillIn(FILE_B, VONLY)).status, 'saved', 'the team member of B acts in B');
  assert.strictEqual((await fillIn(FILE_A, VONLY)).status, 'forbidden');
});

test('criterion 3: an object in none of the user roles is refused even for a member; an object held without membership is refused unless the user holds scope.all', async () => {
  const w = await world();
  const base = read(w.fs, 'versions/' + FILE_A);
  const rename = { 'meta.name': { value: 'שם חדש' } };
  const dev = await saveEdit(w.client(DEV), 'versions/' + FILE_A, base, rename);
  assert.strictEqual(dev.status, 'forbidden');
  assert.deepStrictEqual(dev.denied.map((d) => d.objects), [['version.meta.edit']]);
  const out = await saveEdit(w.client(OUT), 'versions/' + FILE_A, base, { ['item:' + base.stages[0].items[0].id + '.value']: { data: { text: 'x' }, na: null, dueDate: null, assignee: null } });
  assert.strictEqual(out.status, 'forbidden', 'OUT holds dev but is not on the team of this version');
  assert.strictEqual((await saveEdit(w.client(ADMIN), 'versions/' + FILE_A, base, rename)).status, 'saved', 'scope.all');
  assert.strictEqual(read(w.fs, 'versions/' + FILE_A).meta.name.value, 'שם חדש');
});

test('criterion 4: changing a role changes every holder of the linked position at once, with no code change', async () => {
  const w = await world();
  const rename = (name) => ({ 'meta.name': { value: name } });
  const as = (who, name) => saveEdit(w.client(who), 'versions/' + FILE_A, read(w.fs, 'versions/' + FILE_A), rename(name));
  assert.strictEqual((await as(DEV, 'א')).status, 'forbidden', 'the worker role has no version.meta.edit yet');
  const edit = (objects) => {
    const session = S.createSession(permsOf(w), { actor: ADMIN, now: () => NOW });
    session.set('roles', ADM.setRoleObjects(session.working, 'worker', objects).content);
    return w.client(ADMIN).store.save('config/permissions.json', { base: session.base, dirty: session.dirty, actor: ADMIN });
  };
  assert.strictEqual((await edit(['template.view', 'version.meta.edit'])).status, 'saved');
  assert.strictEqual((await as(DEV, 'ב')).status, 'saved');
  assert.strictEqual((await as(QA, 'ג')).status, 'saved', 'QA maps to the same role');
  assert.strictEqual((await edit(['template.view'])).status, 'saved');
  assert.strictEqual((await as(QA, 'ד')).status, 'forbidden');
});

test('criterion 5: permissions.manage cannot be removed from the last holder, and enforcement cannot be on without a holder', async () => {
  const w = await world();
  const session = S.createSession(permsOf(w), { actor: ADMIN, now: () => NOW });
  session.set('roles', ADM.setRoleObjects(session.working, 'boss', ['template.view', 'scope.all']).content);
  const strip = await w.client(ADMIN).store.save('config/permissions.json', { base: session.base, dirty: session.dirty, actor: ADMIN });
  assert.strictEqual(strip.status, 'forbidden');
  assert.strictEqual(strip.reason, 'lockout');
  const none = await world({ enforcement: 'off', perms: makePerms({ enforcement: 'off', roles: { boss: ALL }, positionRoles: {} }) });
  const s2 = S.createSession(permsOf(none), { actor: ADMIN, now: () => NOW });
  s2.set('enforcement', 'on');
  const on = await none.client(ADMIN).store.save('config/permissions.json', { base: s2.base, dirty: s2.dirty, actor: ADMIN });
  assert.strictEqual(on.status, 'forbidden');
  assert.strictEqual(on.denied[0].reason, 'enforcement-without-holder');
});

test('criterion 7: a user who is not assigned to the approving position cannot approve or vote; someone assigned to it can', async () => {
  const w = await world();
  const base = read(w.fs, 'versions/' + FILE_A);
  const find = (label) => { for (const s of base.stages) for (const i of s.items) if (i.def.label === label) return i; throw new Error(label); };
  const appr = find('אישור QA');
  const approve = { ['item:' + appr.id + '.value']: { data: { decision: 'approved', comment: '' }, na: null, dueDate: null, assignee: null } };
  assert.strictEqual((await saveEdit(w.client(DEV), 'versions/' + FILE_A, base, approve)).status, 'forbidden', 'DEV is on the team but at dev, not at the approving position qa');
  assert.strictEqual((await saveEdit(w.client(QA), 'versions/' + FILE_A, base, approve)).status, 'saved');
  const gng = find('החלטת Go/No-Go');
  const vote = (role) => ({ ['item:' + gng.id + '.value.entries.' + role]: { data: { vote: 'go', comment: '' } } });
  const fresh = read(w.fs, 'versions/' + FILE_A);
  assert.strictEqual((await saveEdit(w.client(QA), 'versions/' + FILE_A, fresh, vote('dba'))).status, 'forbidden');
  assert.strictEqual((await saveEdit(w.client(QA), 'versions/' + FILE_A, fresh, vote('qa'))).status, 'saved');
});

test('criterion 8: a self-registered user holds nothing until approved; a pre-provisioned person is claimed only with the matching national id', async () => {
  const w = await world();
  assert.deepStrictEqual(PERM.effectiveObjects(record(w, 'usr_pend0001'), permsOf(w)), []);
  assert.deepStrictEqual(PERM.effectiveObjects(record(w, 'usr_prov0001'), permsOf(w)), []);
  const reg = U.buildUser({ name: 'חדש', nationalId: '111111118', roles: ['dev'] }, NOW, undefined, { schema: 2, pending: true });
  const newcomer = { id: reg.id, name: 'חדש' };
  const s = S.createSession(read(w.fs, 'config/users.json'), { actor: newcomer, now: () => NOW });
  s.addUser(reg.id, reg.element);
  const saved = await w.client(newcomer).store.save('config/users.json', { base: s.base, dirty: s.dirty, actor: newcomer });
  assert.strictEqual(saved.status, 'saved');
  assert.deepStrictEqual(PERM.effectiveObjects(PERM.userRecord(read(w.fs, 'config/users.json'), reg.id), permsOf(w)), []);
  assert.strictEqual(U.findClaimable(read(w.fs, 'config/users.json'), '999999990'), null);
  assert.strictEqual(U.findClaimable(read(w.fs, 'config/users.json'), '222222226'), 'usr_prov0001');
  const prov = actor('usr_prov0001');
  const doc = read(w.fs, 'config/users.json');
  const claim = S.createSession(doc, { actor: prov, now: () => NOW });
  claim.set('user:usr_prov0001', U.claimContent(doc.users.usr_prov0001));
  assert.strictEqual((await w.client(prov).store.save('config/users.json', { base: claim.base, dirty: claim.dirty, actor: prov })).status, 'saved');
  assert.deepStrictEqual(PERM.effectiveObjects(record(w, 'usr_prov0001'), permsOf(w)), ['template.view', 'version.archive'].sort((a, b) => ALL.indexOf(a) - ALL.indexOf(b)));
  const stolen = S.createSession(read(w.fs, 'config/users.json'), { actor: OUT, now: () => NOW });
  stolen.set('user:usr_pend0001', Object.assign(E.contentOf(read(w.fs, 'config/users.json').users.usr_pend0001), { status: 'active', positions: ['chief'] }));
  assert.strictEqual((await w.client(OUT).store.save('config/users.json', { base: stolen.base, dirty: stolen.dirty, actor: OUT })).status, 'forbidden');
});

test('criterion 9: only the owner of a system opens a version there; the creator becomes its only manager and the team starts as picked', async () => {
  const w = await world();
  const tpl = read(w.fs, 'templates/tpl_default_regular.json');
  const doc = V.createVersionFromTemplate(tpl, { name: 'חדשה', versionNumber: '3.0.0', productId: PRD_A }, LEAD, NOW);
  const created = await w.client(LEAD).store.createDocument('versions/a__3.0.0__aaaa.json', doc, { actor: LEAD });
  assert.strictEqual(created.status, 'created');
  const written = read(w.fs, 'versions/a__3.0.0__aaaa.json');
  assert.strictEqual(written.members, undefined, 'there is no members list');
  assert.deepStrictEqual(written.team, {}, 'an empty team: the creator picked nobody');
  assert.deepStrictEqual(Object.keys(written.managers), [LEAD.id]);
  const forged = V.createVersionFromTemplate(tpl, { name: 'x', versionNumber: '4.0.0', productId: PRD_B }, LEAD, NOW);
  assert.strictEqual((await w.client(LEAD).store.createDocument('versions/b__4.0.0__aaaa.json', forged, { actor: LEAD })).status, 'forbidden', 'LEAD owns system A, not B');
  const byDev = V.createVersionFromTemplate(tpl, { name: 'x', versionNumber: '5.0.0', productId: PRD_A }, DEV, NOW);
  assert.strictEqual((await w.client(DEV).store.createDocument('versions/a__5.0.0__aaaa.json', byDev, { actor: DEV })).status, 'forbidden', 'a member of a version in A is not an owner of A');
});

test('criterion 10: a permissions.manage holder may grant themself a role; the change is recorded in the history', async () => {
  const w = await world();
  const doc = read(w.fs, 'config/users.json');
  const s = S.createSession(doc, { actor: ADMIN, now: () => NOW });
  s.set('user:' + ADMIN.id, Object.assign(E.contentOf(doc.users[ADMIN.id]), { directRoles: ['worker'] }));
  assert.strictEqual((await w.client(ADMIN).store.save('config/users.json', { base: s.base, dirty: s.dirty, actor: ADMIN })).status, 'saved');
  const rec = read(w.fs, 'config/users.json').users[ADMIN.id];
  assert.deepStrictEqual(rec.directRoles, ['worker']);
  assert.strictEqual(rec.rev, 2);
  assert.strictEqual(rec.by.id, ADMIN.id);
  assert.deepStrictEqual(rec.history[0].value.positions, ['chief']);
  const lead = S.createSession(doc, { actor: LEAD, now: () => NOW });
  lead.set('user:' + LEAD.id, Object.assign(E.contentOf(doc.users[LEAD.id]), { directRoles: ['boss'] }));
  assert.strictEqual((await w.client(LEAD).store.save('config/users.json', { base: lead.base, dirty: lead.dirty, actor: LEAD })).status, 'forbidden', 'everyone else cannot');
});

test('criterion 11: with no permissions file, or enforcement off, every operation behaves exactly as without the feature', async () => {
  for (const mode of [{ perms: false }, { enforcement: 'off' }]) {
    const w = await world(mode);
    const base = read(w.fs, 'versions/' + FILE_A);
    const c = w.client(OUT);
    assert.strictEqual((await saveEdit(c, 'versions/' + FILE_A, base, { 'meta.name': { value: 'כל אחד' } })).status, 'saved', JSON.stringify(mode));
    assert.strictEqual((await c.store.createDocument('versions/x__9.0.0__aaaa.json', V.createVersionFromTemplate(read(w.fs, 'templates/tpl_default_regular.json'), { name: 'x', versionNumber: '9.0.0', productId: PRD_B }, OUT, NOW))).status, 'created');
    const entries = (await w.plain.loadVersions()).entries;
    const acc = PERM.createAccess({ perms: mode.perms === false ? null : permsOf(w), permsState: mode.perms === false ? 'missing' : 'ok', usersDoc: read(w.fs, 'config/users.json'), userId: OUT.id });
    assert.strictEqual(acc.mine(entries).length, entries.length, 'everything is "mine" when nothing is enforced');
    assert.strictEqual(acc.ownsAny() && acc.isOwner(PRD_B), true);
  }
});

test('a save without the required object is refused when the UI is bypassed: the store is called directly with a hand-made dirty map', async () => {
  const w = await world();
  const base = read(w.fs, 'versions/' + FILE_A);
  const hand = { 'rules': { baseRev: base.rules.rev, newContent: { releaseGate: 'off', requireNoteOnOverride: false }, note: 'x' } };
  const r = await w.client(DEV).store.save('versions/' + FILE_A, { base, dirty: hand, actor: DEV });
  assert.strictEqual(r.status, 'forbidden');
  assert.deepStrictEqual(r.denied, [{ path: 'rules', objects: ['version.rules.edit'], reason: 'forbidden' }]);
  assert.strictEqual(read(w.fs, 'versions/' + FILE_A).rules.releaseGate, base.rules.releaseGate);
});

test('requiredObjects and the access helper are pure: they need no storage and no DOM', () => {
  const doc = { id: 'ver_x0000001', meta: { productId: { value: PRD_A }, status: { value: 'development' } }, rules: {}, stages: [], team: { ['dev:' + DEV.id]: el({ hidden: false }) } };
  const need = RQ.requiredObjects({ 'meta.name': { baseRev: 1, newContent: { value: 'x' } } }, doc, { file: 'versions/x.json', actor: DEV });
  assert.deepStrictEqual(need.requirements, [{ path: 'meta.name', anyOf: [{ object: 'version.meta.edit', scope: { productId: PRD_A, versionId: 'ver_x0000001', memberIds: [DEV.id], managerIds: [] } }] }]);
  const perms = permsDoc();
  const users = usersDoc();
  const mine = (id) => PERM.createAccess({ perms, permsState: 'ok', usersDoc: users, userId: id }).mine([doc]);
  assert.deepStrictEqual(mine(DEV.id), [doc]);
  assert.deepStrictEqual(mine(OUT.id), []);
});
