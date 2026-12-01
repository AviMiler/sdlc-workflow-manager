// Acceptance criteria 1-11 of PERMISSIONS_DESIGN §13 (SPEC 5.2א) as end-to-end scenarios over the in-memory fs with several clients, each on its own storage with the real authorizer installed; criterion 11 = the same operations with no permissions file.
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
      boss: ALL, lead: ['version.view', 'version.create', 'version.fill', 'version.meta.edit', 'version.export', 'version.archive', 'members.manage', 'template.view'],
      worker: ['version.view', 'version.fill', 'version.export', 'version.archive', 'template.view'], reader: ['version.view', 'template.view']
    },
    positionRoles: { chief: ['boss'], release_manager: ['lead'], dev: ['worker'], qa: ['worker'], support: ['reader'] },
    memberships: [PRD_A + ':' + LEAD.id, PRD_A + ':' + DEV.id, PRD_A + ':' + QA.id]
  });
}
const usersDoc = () => makeUsers({
  [ADMIN.id]: { name: 'מנהל', positions: ['chief'] }, [LEAD.id]: { name: 'ראש צוות', positions: ['release_manager'] }, [DEV.id]: { name: 'מפתח', positions: ['dev'] },
  [QA.id]: { name: 'בודק', positions: ['qa'] }, [OUT.id]: { name: 'חיצוני', positions: ['dev'] }, [VONLY.id]: { name: 'גירסה בלבד', positions: ['support'] },
  usr_prov0001: { name: 'מראש', nationalId: '222222226', positions: ['dev'], status: 'provisioned' },
  usr_pend0001: { name: 'ממתין', nationalId: '444444442', positions: [], requestedPositions: ['dev'], status: 'pending' }
});

/** A folder with config, default templates and three versions: two in system A (the second is "later"), one in B where VONLY is a direct member. */
async function world(over) {
  const o = over || {};
  const fs = createFakeFs();
  const settings = SET.defaultSettings(DEF.SYSTEM_ACTOR, T0);
  settings.products.list = [{ id: PRD_A, name: 'גבייה', hidden: false }, { id: PRD_B, name: 'חיוב', hidden: false }];
  fs.put('config/settings.json', JSON.stringify(require('../js/core/schema.js').upgrade('config/settings.json', settings)));
  fs.put('config/users.json', JSON.stringify(usersDoc()));
  if (o.perms !== false) fs.put('config/permissions.json', JSON.stringify(o.perms || permsDoc(o)));
  const client = (who) => ({ who, store: createStorage(fs, { now: () => NOW, authorizer: AUTH.createAuthorizer() }) });
  const w = { fs, client, plain: createStorage(fs, { now: () => NOW }) };
  await DEF.installDefaults(w.plain, T0);
  const tpl = fs.peek('templates/tpl_default_regular.json');
  const make = (file, productId, number, members) => {
    const doc = V.createVersionFromTemplate(tpl, { name: 'גירסה ' + number, versionNumber: number, productId, plannedRelease: '2026-12-20', releaseManager: '' }, LEAD, T0);
    doc.members = {};
    Object.keys(members).forEach((id) => { doc.members[id] = el({ via: members[id], hidden: false }); });
    fs.put('versions/' + file, JSON.stringify(doc));
  };
  make(FILE_A, PRD_A, '1.0.0', { [LEAD.id]: 'creator' });
  make(FILE_A2, PRD_A, '1.1.0', {});
  make(FILE_B, PRD_B, '2.0.0', { [VONLY.id]: 'manual' });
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
const visibleFiles = async (w, who, object) => {
  const entries = (await w.plain.loadVersions()).entries;
  return PERM.visibleVersions(record(w, who.id), entries, ctxOf(w), object).map((e) => e.file).sort();
};

test('criterion 1: a user who is neither a system nor a version member sees the version nowhere: list, my tasks, archive, export', async () => {
  const w = await world();
  assert.deepStrictEqual(await visibleFiles(w, OUT), []);
  const entries = (await w.plain.loadVersions()).entries;
  const shown = PERM.visibleVersions(record(w, OUT.id), entries, ctxOf(w));
  assert.strictEqual(D.buildDashboard(shown, { productName: (x) => x, userName: (x) => x }, NOW).rows.length, 0);
  assert.deepStrictEqual(D.myTasks(D.splitEntries(shown).docs.map((d) => d.doc), { id: OUT.id, roles: ['dev'] }, NOW), []);
  const archived = E.deepClone(read(w.fs, 'versions/' + FILE_A));
  archived.meta.status = E.newElement({ value: 'released' }, LEAD, '2026-11-01T00:00:00.000Z');
  w.fs.put('archive/2026/' + FILE_A, JSON.stringify(archived));
  const inArchive = (await ARC.listArchive(w.plain)).entries;
  assert.strictEqual(PERM.visibleVersions(record(w, OUT.id), inArchive, ctxOf(w), 'version.archive').length, 0);
  assert.strictEqual(PERM.visibleVersions(record(w, DEV.id), inArchive, ctxOf(w), 'version.archive').length, 1);
  assert.strictEqual(PERM.visibleVersions(record(w, OUT.id), entries, ctxOf(w), 'version.export').length, 0);
  assert.ok(CSV.dashboardCsv([]).length > 0);
});

test('criterion 2: a system member sees and acts in all its versions including one created later; a version-only member sees no sibling', async () => {
  const w = await world();
  assert.deepStrictEqual(await visibleFiles(w, DEV), [FILE_A, FILE_A2]);
  const later = E.deepClone(read(w.fs, 'versions/' + FILE_A2));
  later.id = 'ver_later0001';
  w.fs.put('versions/a__1.2.0__aaaa.json', JSON.stringify(later));
  assert.deepStrictEqual(await visibleFiles(w, DEV), [FILE_A, FILE_A2, 'a__1.2.0__aaaa.json']);
  assert.deepStrictEqual(await visibleFiles(w, VONLY), [FILE_B], 'only the version it was added to');
  const c = w.client(DEV);
  const base = read(w.fs, 'versions/a__1.2.0__aaaa.json');
  assert.strictEqual((await saveEdit(c, 'versions/a__1.2.0__aaaa.json', base, { ['item:' + base.stages[0].items[0].id + '.value']: { data: { text: 'x' }, na: null, dueDate: null, assignee: null } })).status, 'saved');
});

test('criterion 3: an object in none of the user roles is refused even for a member; an object held without membership is refused unless the user holds scope.all', async () => {
  const w = await world();
  const base = read(w.fs, 'versions/' + FILE_A);
  const rename = { 'meta.name': { value: 'שם חדש' } };
  const dev = await saveEdit(w.client(DEV), 'versions/' + FILE_A, base, rename);
  assert.strictEqual(dev.status, 'forbidden');
  assert.deepStrictEqual(dev.denied.map((d) => d.objects), [['version.meta.edit']]);
  const out = await saveEdit(w.client(OUT), 'versions/' + FILE_A, base, { ['item:' + base.stages[0].items[0].id + '.value']: { data: { text: 'x' }, na: null, dueDate: null, assignee: null } });
  assert.strictEqual(out.status, 'forbidden', 'OUT holds version.fill but is no member');
  assert.strictEqual((await saveEdit(w.client(ADMIN), 'versions/' + FILE_A, base, rename)).status, 'saved', 'scope.all');
  assert.strictEqual(read(w.fs, 'versions/' + FILE_A).meta.name.value, 'שם חדש');
});

test('criterion 4: changing a role changes every holder of the linked position at once, with no code change', async () => {
  const w = await world();
  const base = read(w.fs, 'versions/' + FILE_A);
  const fill = (id) => ({ ['item:' + base.stages[0].items[0].id + '.value']: { data: { text: id }, na: null, dueDate: null, assignee: null } });
  assert.strictEqual((await saveEdit(w.client(DEV), 'versions/' + FILE_A, base, fill('a'))).status, 'saved');
  const perms = permsDoc();
  const edit = (objects) => {
    const session = S.createSession(permsOf(w), { actor: ADMIN, now: () => NOW });
    session.set('roles', ADM.setRoleObjects(session.working, 'worker', objects).content);
    return w.client(ADMIN).store.save('config/permissions.json', { base: session.base, dirty: session.dirty, actor: ADMIN });
  };
  assert.strictEqual((await edit(['version.view'])).status, 'saved');
  const now = read(w.fs, 'versions/' + FILE_A);
  assert.strictEqual((await saveEdit(w.client(DEV), 'versions/' + FILE_A, now, fill('b'))).status, 'forbidden');
  assert.strictEqual((await saveEdit(w.client(QA), 'versions/' + FILE_A, now, fill('c'))).status, 'forbidden', 'QA maps to the same role');
  assert.strictEqual((await edit(['version.view', 'version.fill'])).status, 'saved');
  assert.strictEqual((await saveEdit(w.client(QA), 'versions/' + FILE_A, read(w.fs, 'versions/' + FILE_A), fill('d'))).status, 'saved');
  void perms;
});

test('criterion 5: permissions.manage cannot be removed from the last holder, and enforcement cannot be on without a holder', async () => {
  const w = await world();
  const session = S.createSession(permsOf(w), { actor: ADMIN, now: () => NOW });
  session.set('roles', ADM.setRoleObjects(session.working, 'boss', ['version.view', 'scope.all']).content);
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

test('criterion 6: a user requests access, a members.manage holder approves or rejects, and the decision is recorded in the history', async () => {
  const w = await world();
  const requester = w.client(OUT);
  const built = ADM.newRequest({ scopeType: 'version', scopeId: read(w.fs, 'versions/' + FILE_A).id, productId: PRD_A, file: FILE_A, message: 'צריך גישה' }, OUT);
  const session = S.createSession(permsOf(w), { actor: OUT, now: () => NOW });
  session.set('request:' + built.id, built.content);
  assert.strictEqual((await requester.store.save('config/permissions.json', { base: session.base, dirty: session.dirty, actor: OUT })).status, 'saved');
  const queue = ADM.pendingRequestsFor(LEAD.id, permsOf(w), read(w.fs, 'config/users.json'), { [read(w.fs, 'versions/' + FILE_A).id]: { file: FILE_A, productId: PRD_A, memberIds: [LEAD.id] } });
  assert.deepStrictEqual(queue.map((r) => r.id), [built.id]);
  const lead = w.client(LEAD);
  const decide = (decision, note) => {
    const s = S.createSession(permsOf(w), { actor: LEAD, now: () => NOW });
    s.set('request:' + built.id, ADM.decideRequestContent(permsOf(w).requests[built.id], decision), note);
    return lead.store.save('config/permissions.json', { base: s.base, dirty: s.dirty, actor: LEAD });
  };
  assert.strictEqual((await w.client(DEV).store.save('config/permissions.json', (() => { const s = S.createSession(permsOf(w), { actor: DEV, now: () => NOW }); s.set('request:' + built.id, ADM.decideRequestContent(permsOf(w).requests[built.id], 'approved')); return { base: s.base, dirty: s.dirty, actor: DEV }; })())).status, 'forbidden', 'a worker cannot decide');
  assert.strictEqual((await decide('rejected', 'לא עכשיו')).status, 'saved');
  const rec = permsOf(w).requests[built.id];
  assert.strictEqual(rec.status, 'rejected');
  assert.strictEqual(rec.by.id, LEAD.id);
  assert.strictEqual(rec.note, 'לא עכשיו');
  assert.strictEqual(rec.history[0].value.status, 'pending');
  assert.strictEqual(rec.history[0].by.id, OUT.id);
});

test('criterion 7: without the position a user still cannot approve or vote (an approval field role and a go/no-go role); with it they can', async () => {
  const w = await world();
  const base = read(w.fs, 'versions/' + FILE_A);
  const find = (label) => { for (const s of base.stages) for (const i of s.items) if (i.def.label === label) return i; throw new Error(label); };
  const appr = find('אישור QA');
  const approve = { ['item:' + appr.id + '.value']: { data: { decision: 'approved', comment: '' }, na: null, dueDate: null, assignee: null } };
  assert.strictEqual((await saveEdit(w.client(DEV), 'versions/' + FILE_A, base, approve)).status, 'forbidden', 'DEV is a worker but not in position qa');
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
  assert.deepStrictEqual(PERM.effectiveObjects(record(w, 'usr_prov0001'), permsOf(w)), ['template.view', 'version.archive', 'version.export', 'version.fill', 'version.view'].sort((a, b) => ALL.indexOf(a) - ALL.indexOf(b)));
  const stolen = S.createSession(read(w.fs, 'config/users.json'), { actor: OUT, now: () => NOW });
  stolen.set('user:usr_pend0001', Object.assign(E.contentOf(read(w.fs, 'config/users.json').users.usr_pend0001), { status: 'active', positions: ['chief'] }));
  assert.strictEqual((await w.client(OUT).store.save('config/users.json', { base: stolen.base, dirty: stolen.dirty, actor: OUT })).status, 'forbidden');
});

test('criterion 9: the creator and the chosen release manager become members of a new version; a request nobody can decide goes to the permissions.manage holders', async () => {
  const w = await world();
  const tpl = read(w.fs, 'templates/tpl_default_regular.json');
  const doc = V.createVersionFromTemplate(tpl, { name: 'חדשה', versionNumber: '3.0.0', productId: PRD_A, releaseManager: QA.id }, LEAD, NOW, { withMembers: true });
  const created = await w.client(LEAD).store.createDocument('versions/a__3.0.0__aaaa.json', doc, { actor: LEAD });
  assert.strictEqual(created.status, 'created');
  const members = read(w.fs, 'versions/a__3.0.0__aaaa.json').members;
  assert.deepStrictEqual(Object.keys(members).sort(), [LEAD.id, QA.id].sort());
  assert.deepStrictEqual([members[LEAD.id].via, members[QA.id].via], ['creator', 'releaseManager']);
  const system = { userId: OUT.id, scopeType: 'product', scopeId: PRD_B, productId: PRD_B, message: '', status: 'pending' };
  assert.deepStrictEqual(ADM.approversFor(system, permsOf(w), read(w.fs, 'config/users.json'), null), [ADMIN.id], 'nobody manages members of system B');
  const forged = V.createVersionFromTemplate(tpl, { name: 'x', versionNumber: '4.0.0', productId: PRD_B, releaseManager: '' }, LEAD, NOW, { withMembers: true });
  assert.strictEqual((await w.client(LEAD).store.createDocument('versions/b__4.0.0__aaaa.json', forged, { actor: LEAD })).status, 'forbidden', 'LEAD is no member of system B');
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
    assert.strictEqual(PERM.visibleVersions(record(w, OUT.id), entries, mode.perms === false ? { perms: null } : ctxOf(w)).length, entries.length);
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

test('requiredObjects and visibleVersions are pure: they need no storage and no DOM', () => {
  const doc = { id: 'ver_x0000001', meta: { productId: { value: PRD_A }, status: { value: 'development' } }, rules: {}, stages: [], members: {} };
  const need = RQ.requiredObjects({ 'meta.name': { baseRev: 1, newContent: { value: 'x' } } }, doc, { file: 'versions/x.json', actor: DEV });
  assert.deepStrictEqual(need.requirements, [{ path: 'meta.name', anyOf: [{ object: 'version.meta.edit', scope: { productId: PRD_A, versionId: 'ver_x0000001', memberIds: [] } }] }]);
  const perms = permsDoc();
  const users = usersDoc();
  assert.deepStrictEqual(PERM.visibleVersions(PERM.userRecord(users, DEV.id), [doc], { perms }), [doc]);
  assert.deepStrictEqual(PERM.visibleVersions(PERM.userRecord(users, OUT.id), [doc], { perms }), []);
});
