// Integration tests for js/model/authorize.js: the real authorizer installed in storage over an in-memory fs (the single enforcement point), plus initialize/loadPermissions.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { createStorage } = require('../js/core/storage.js');
const AUTH = require('../js/model/authorize.js');
const ARC = require('../js/model/archive.js');
const DEF = require('../js/model/defaults.js');
const SET = require('../js/model/settings.js');
const VER = require('../js/model/versions.js');
const E = require('../js/core/elements.js');
const M = require('../js/core/merge.js');
const SCH = require('../js/core/schema.js');
const { createFakeFs } = require('./helpers/fakeFs.js');
const { makeVersionDoc } = require('./helpers/fixtures.js');
const { el, makePerms, makeUsers, makeVersion, PRD, PRD2, DANA, YOSI, T0 } = require('./helpers/permFixtures.js');

const NOW = '2026-12-01T10:00:00.000Z';
const VFILE = 'versions/' + PRD + '__4.2.0__ab12.json';
const actor = (id) => ({ id, name: id });
const EDITOR = actor('usr_editor01');
const OUTSIDER = actor('usr_outside1');
const ADMIN = actor('usr_admin001');
const VIEWER = actor('usr_viewer01');
const ALL_EDIT = ['version.view', 'version.meta.edit', 'version.fill', 'version.status.set', 'version.release', 'version.gate.override', 'version.create', 'version.archive', 'members.manage', 'template.view', 'template.create', 'template.edit'];

/** A tool folder with permissions (enforcement on by default), users and one version; the store has the real authorizer installed. */
function world(o) {
  const x = o || {};
  const fs = createFakeFs();
  const perms = makePerms({
    enforcement: x.enforcement || 'on',
    roles: { editor: ALL_EDIT, boss: ['permissions.manage', 'scope.all', 'version.view', 'version.create'], viewer: ['version.view'], regular: ['version.view', 'version.fill'] },
    positionRoles: { ed: ['editor'], chief: ['boss'], look: ['viewer'], reg: ['regular'], qa: ['regular'] },
    memberships: [PRD + ':' + EDITOR.id, PRD + ':' + VIEWER.id]
  });
  const users = makeUsers({
    [EDITOR.id]: { name: 'עורך', positions: ['ed'] }, [OUTSIDER.id]: { name: 'חיצוני', positions: ['ed'] }, [ADMIN.id]: { name: 'מנהל', positions: ['chief'] },
    [VIEWER.id]: { name: 'צופה', positions: ['look'] }
  });
  if (x.perms !== false) fs.put('config/permissions.json', JSON.stringify(x.perms || perms));
  fs.put('config/users.json', JSON.stringify(x.users || users));
  fs.put('config/settings.json', JSON.stringify({ schemaVersion: 2, products: el({ list: [] }), positions: el({ list: [] }), roles: el({ list: [] }), archiveAfterDays: 30, refreshSeconds: 30 }));
  const version = x.version || makeVersion({ [EDITOR.id]: 'creator' });
  fs.put(VFILE, JSON.stringify(version));
  const store = createStorage(fs, { now: () => NOW, authorizer: AUTH.createAuthorizer() });
  const plain = createStorage(fs, { now: () => NOW });
  return { fs, store, plain, version, perms, users };
}
const dirtyOf = (base, path, content) => { const d = {}; M.markDirty(d, base, path, content, 'הערה'); return d; };
const saveAs = (w, who, path, content, file) => w.store.save(file || VFILE, { base: w.version, dirty: dirtyOf(w.version, path, content), actor: who });
const NOTES = { value: 'שינוי' };

test('no permissions file: every operation behaves exactly like storage without an authorizer', async () => {
  const w = world({ perms: false });
  const r = await saveAs(w, OUTSIDER, 'meta.notes', NOTES);
  assert.strictEqual(r.status, 'saved');
  assert.strictEqual(w.fs.peek(VFILE).meta.notes.value, 'שינוי');
  assert.strictEqual((await w.store.createDocument('versions/new.json', makeVersionDoc(), { actor: undefined })).status, 'created');
  const reads = [];
  w.fs.hooks.beforeRead = async (p) => { reads.push(p); };
  await saveAs(w, OUTSIDER, 'meta.name', { value: 'y' });
  assert.ok(reads.indexOf('config/permissions.json') !== -1, 'one extra read, nothing else');
  assert.strictEqual(reads.indexOf('config/users.json'), -1, 'users are not read while permissions are absent');
});

test('enforcement off with a permissions file present allows everything (and does not read users)', async () => {
  const w = world({ enforcement: 'off' });
  assert.strictEqual((await saveAs(w, OUTSIDER, 'meta.notes', NOTES)).status, 'saved');
  assert.strictEqual((await saveAs(w, actor('usr_nobody01'), 'meta.name', { value: 'n' })).status, 'saved', 'even an unknown user: enforcement is off');
});

test('enforcement on: a member with the object saves; a non-member or a user lacking the object is forbidden and nothing is written', async () => {
  const w = world();
  assert.strictEqual((await saveAs(w, EDITOR, 'meta.notes', NOTES)).status, 'saved');
  const before = w.fs.writeCount;
  const outsider = await saveAs(w, OUTSIDER, 'meta.name', { value: 'x' });
  assert.strictEqual(outsider.status, 'forbidden');
  assert.strictEqual(outsider.reason, 'forbidden');
  assert.deepStrictEqual(outsider.denied, [{ path: 'meta.name', objects: ['version.meta.edit'], reason: 'forbidden' }]);
  const viewer = await saveAs(w, VIEWER, 'meta.name', { value: 'x' });
  assert.strictEqual(viewer.status, 'forbidden', 'member, but the viewer role has no version.meta.edit');
  assert.strictEqual(w.fs.writeCount, before);
  assert.strictEqual(w.fs.peek(VFILE).meta.name.value, 'גבייה 4.2');
});

test('enforcement on: an unknown actor, no actor, and a user who is not active are all refused', async () => {
  const w = world();
  assert.strictEqual((await saveAs(w, actor('usr_nobody01'), 'meta.notes', NOTES)).status, 'forbidden');
  assert.strictEqual((await saveAs(w, undefined, 'meta.notes', NOTES)).status, 'forbidden');
  const users = makeUsers({ [EDITOR.id]: { positions: ['ed'], status: 'pending' } });
  const w2 = world({ users });
  assert.strictEqual((await saveAs(w2, EDITOR, 'meta.notes', NOTES)).status, 'forbidden');
});

test('a scope.all holder acts in a version of a system they are not a member of', async () => {
  const w = world();
  w.perms.roles.list.find((r) => r.id === 'boss').objects.push('version.meta.edit');
  w.fs.put('config/permissions.json', JSON.stringify(w.perms));
  assert.strictEqual((await saveAs(w, ADMIN, 'meta.notes', NOTES)).status, 'saved');
});

test('approval decisions also need the position; a go/no-go vote needs the entry role', async () => {
  const w = world();
  const approve = { data: { decision: 'approved', comment: '' }, na: null, dueDate: null, assignee: null };
  const withoutPosition = await saveAs(w, EDITOR, 'item:itm_appr0001.value', approve);
  assert.strictEqual(withoutPosition.status, 'forbidden');
  assert.deepStrictEqual(withoutPosition.denied.map((d) => d.reason), ['position']);
  const users = makeUsers({ [EDITOR.id]: { positions: ['ed', 'qa'] } });
  const w2 = world({ users });
  assert.strictEqual((await saveAs(w2, EDITOR, 'item:itm_appr0001.value', approve)).status, 'saved');
  const vote = await saveAs(w2, EDITOR, 'item:itm_gng00001.value.entries.qa', { data: { vote: 'go', comment: '' } });
  assert.strictEqual(vote.status, 'saved');
});

test('releasing under the warn gate needs gate.override as well', async () => {
  const w = world();
  const perms = makePerms({ roles: { r: ['version.view', 'version.release'] }, positionRoles: { ed: ['r'] }, memberships: [PRD + ':' + EDITOR.id] });
  w.fs.put('config/permissions.json', JSON.stringify(perms));
  const r = await saveAs(w, EDITOR, 'meta.status', { value: 'released' });
  assert.strictEqual(r.status, 'forbidden');
  assert.deepStrictEqual(r.denied.map((d) => d.objects), [['version.gate.override']]);
});

test('createDocument of a version needs version.create in its system, authored by the actor', async () => {
  const w = world();
  const doc = (productId, by) => { const d = makeVersion({}, productId); d.origin.createdBy = by; d.id = 'ver_' + Math.random().toString(36).slice(2, 10).padEnd(8, '0'); return d; };
  const mine = await w.store.createDocument('versions/mine.json', doc(PRD, { id: EDITOR.id, name: 'x' }), { actor: EDITOR });
  assert.strictEqual(mine.status, 'created');
  const other = await w.store.createDocument('versions/other.json', doc(PRD2, { id: EDITOR.id, name: 'x' }), { actor: EDITOR });
  assert.strictEqual(other.status, 'forbidden');
  assert.strictEqual(await w.fs.exists('versions/other.json'), false);
  const forged = await w.store.createDocument('versions/forged.json', doc(PRD, { id: DANA.id, name: 'x' }), { actor: EDITOR });
  assert.strictEqual(forged.status, 'forbidden', 'createdBy must be the actor');
  const anon = await w.store.createDocument('versions/anon.json', doc(PRD, { id: EDITOR.id, name: 'x' }));
  assert.strictEqual(anon.status, 'forbidden');
});

test('versions created with members (creator + release manager) pass; an extra member does not', async () => {
  const w = world();
  const tpl = DEF.buildDefaultTemplates(NOW)[0].doc;
  const doc = VER.createVersionFromTemplate(tpl, { name: 'x', versionNumber: '1.0', productId: PRD, releaseManager: OUTSIDER.id }, EDITOR, NOW, { withMembers: true });
  assert.deepStrictEqual(Object.keys(doc.members).sort(), [EDITOR.id, OUTSIDER.id].sort());
  assert.strictEqual((await w.store.createDocument('versions/ok.json', doc, { actor: EDITOR })).status, 'created');
  doc.members.usr_friend001 = el({ via: 'manual', hidden: false });
  assert.strictEqual((await w.store.createDocument('versions/bad.json', doc, { actor: EDITOR })).status, 'forbidden');
});

test('templates: the default install is exempt with enforcement on; a user template needs template.create', async () => {
  const w = world();
  const inst = await DEF.installDefaults(w.store, NOW);
  assert.strictEqual(inst.created.length, 3);
  const tpl = { schemaVersion: 1, id: 'tpl_ab12cd34', rev: 1, def: el({ name: 'x' }), rules: el({}), stages: [] };
  assert.strictEqual((await w.store.createDocument('templates/tpl_ab12cd34.json', tpl, { actor: VIEWER })).status, 'forbidden');
  assert.strictEqual((await w.store.createDocument('templates/tpl_ab12cd34.json', tpl, { actor: EDITOR })).status, 'created');
});

function archivable(members) {
  const doc = makeVersion(members || { [EDITOR.id]: 'creator' });
  doc.meta.status = E.newElement({ value: 'released' }, DANA, '2026-01-01T00:00:00.000Z');
  return doc;
}

test('the archive sweep works with enforcement on, no actor needed; the archived copy lands and the live file goes', async () => {
  const w = world({ version: archivable() });
  const r = await ARC.sweep(w.store, [{ file: VFILE.split('/')[1], state: 'ok', doc: w.version }], { now: NOW, days: 30 });
  assert.deepStrictEqual(r.errors, []);
  assert.strictEqual(r.archived.length, 1);
  assert.strictEqual(await w.fs.exists(VFILE), false);
  assert.strictEqual(await w.fs.exists('archive/2026/' + VFILE.split('/')[1]), true);
});

test('removing a live version without an identical archive copy is refused, and so is overwriting with a fake archive copy of an active version', async () => {
  const w = world();
  await assert.rejects(() => w.store.remove(VFILE, { actor: EDITOR }), (e) => e.name === 'ForbiddenError');
  assert.strictEqual(await w.fs.exists(VFILE), true);
  const fake = await w.store.writeVerified('archive/2026/x.json', w.version, { actor: EDITOR });
  assert.strictEqual(fake.ok, false);
  assert.strictEqual(fake.status, 'forbidden');
});

test('a different archive copy does not unlock removing the live file', async () => {
  const w = world({ version: archivable() });
  const other = E.deepClone(w.version);
  other.meta.name = el({ value: 'else' });
  w.fs.put('archive/2026/' + VFILE.split('/')[1], JSON.stringify(other));
  await assert.rejects(() => w.store.remove(VFILE, { actor: EDITOR }), (e) => e.name === 'ForbiddenError');
});

test('restoring needs version.archive in the version; a user without it (or a non-member) is refused, a member with it succeeds', async () => {
  const archived = archivable();
  const file = VFILE.split('/')[1];
  const mk = () => { const w = world({ version: archived }); w.fs.files.delete(VFILE); w.fs.put('archive/2026/' + file, JSON.stringify(archived)); return w; };
  const opts = (who) => ({ now: NOW, days: 30, actor: who, status: 'development' });
  const viewerW = mk();
  assert.strictEqual((await ARC.restoreVersion(viewerW.store, 'archive/2026/' + file, opts(VIEWER))).status, 'error');
  assert.strictEqual(await viewerW.fs.exists(VFILE), false);
  const outsiderW = mk();
  assert.strictEqual((await ARC.restoreVersion(outsiderW.store, 'archive/2026/' + file, opts(OUTSIDER))).status, 'error');
  const okW = mk();
  assert.strictEqual((await ARC.restoreVersion(okW.store, 'archive/2026/' + file, opts(EDITOR))).status, 'restored');
  assert.strictEqual(await okW.fs.exists(VFILE), true);
  assert.strictEqual(await okW.fs.exists('archive/2026/' + file), false);
});

test('a forged restore (same version id, members rewritten to include the actor) is judged by the archived original, so it is refused', async () => {
  const archived = archivable();
  const file = VFILE.split('/')[1];
  const w = world({ version: archived });
  w.fs.files.delete(VFILE);
  w.fs.put('archive/2026/' + file, JSON.stringify(archived));
  const forged = E.deepClone(archived);
  forged.members[OUTSIDER.id] = el({ via: 'manual', hidden: false });
  const r = await w.store.writeVerified(VFILE, forged, { actor: OUTSIDER });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.status, 'forbidden');
  assert.strictEqual(await w.fs.exists(VFILE), false);
});

test('archive copies cannot be forged or overwritten with content that is not the live file', async () => {
  const live = archivable();
  const w = world({ version: live });
  const file = VFILE.split('/')[1];
  const other = E.deepClone(live);
  other.meta.name = el({ value: 'forged' });
  const forged = await w.store.writeVerified('archive/2026/' + file, other, { actor: OUTSIDER });
  assert.strictEqual(forged.status, 'forbidden');
  assert.strictEqual(await w.fs.exists('archive/2026/' + file), false);
  w.fs.put('archive/2026/' + file, JSON.stringify(live));
  const overwrite = await w.store.writeVerified('archive/2026/' + file, other, { actor: OUTSIDER });
  assert.strictEqual(overwrite.status, 'forbidden');
  assert.strictEqual(w.fs.peek('archive/2026/' + file).meta.name.value, live.meta.name.value);
  const real = await w.store.writeVerified('archive/2026/' + file, live, { actor: OUTSIDER });
  assert.strictEqual(real.ok, true, 'a copy of the live file is the archive move itself');
});

test('writing a live version file with no archived original is refused even for a version.archive holder', async () => {
  const w = world();
  const r = await w.store.writeVerified(VFILE, w.version, { actor: EDITOR });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.status, 'forbidden');
});

test('lockout: the last permissions.manage holder cannot be removed from the role, hidden, or stripped of the position', async () => {
  const w = world();
  const permsBase = JSON.parse(w.fs.files.get('config/permissions.json').text);
  const roleEdit = permsBase.roles.list.map((r) => (r.id === 'boss' ? Object.assign({}, r, { objects: ['scope.all', 'version.view'] }) : r));
  const asAdmin = (path, content, file, base) => w.store.save(file, { base, dirty: dirtyOf(base, path, content), actor: ADMIN });
  const r1 = await asAdmin('roles', { list: roleEdit }, 'config/permissions.json', permsBase);
  assert.strictEqual(r1.status, 'forbidden');
  assert.strictEqual(r1.reason, 'lockout');
  assert.strictEqual(r1.denied[0].reason, 'last-holder');
  const usersBase = JSON.parse(w.fs.files.get('config/users.json').text);
  const r2 = await asAdmin('user:' + ADMIN.id, Object.assign(E.contentOf(usersBase.users[ADMIN.id]), { hidden: true }), 'config/users.json', usersBase);
  assert.strictEqual(r2.reason, 'lockout');
  const r3 = await asAdmin('user:' + ADMIN.id, Object.assign(E.contentOf(usersBase.users[ADMIN.id]), { positions: [] }), 'config/users.json', usersBase);
  assert.strictEqual(r3.reason, 'lockout');
  const r4 = await asAdmin('positionRole:chief', { roleIds: [] }, 'config/permissions.json', permsBase);
  assert.strictEqual(r4.reason, 'lockout');
  assert.strictEqual(w.fs.peek('config/permissions.json').roles.list.find((r) => r.id === 'boss').objects.indexOf('permissions.manage') !== -1, true, 'nothing was written');
});

test('lockout: adding a second holder first makes removing the first fine', async () => {
  const w = world();
  const permsBase = JSON.parse(w.fs.files.get('config/permissions.json').text);
  const usersBase = JSON.parse(w.fs.files.get('config/users.json').text);
  const give = await w.store.save('config/users.json', { base: usersBase, dirty: dirtyOf(usersBase, 'user:' + EDITOR.id, Object.assign(E.contentOf(usersBase.users[EDITOR.id]), { directRoles: ['boss'] })), actor: ADMIN });
  assert.strictEqual(give.status, 'saved');
  const usersNow = give.doc;
  const strip = await w.store.save('config/users.json', { base: usersNow, dirty: dirtyOf(usersNow, 'user:' + ADMIN.id, Object.assign(E.contentOf(usersNow.users[ADMIN.id]), { hidden: true })), actor: EDITOR });
  assert.strictEqual(strip.status, 'saved');
  void permsBase;
});

test('lockout: enforcement cannot be switched on when no active user holds permissions.manage (bootstrap), and can once someone does', async () => {
  const perms = makePerms({ enforcement: 'off', roles: { boss: ['permissions.manage'] }, positionRoles: { chief: ['boss'] } });
  const users = makeUsers({ [ADMIN.id]: { positions: [] } });
  const w = world({ perms, users });
  const turnOn = (base, who) => w.store.save('config/permissions.json', { base, dirty: dirtyOf(base, 'enforcement', 'on'), actor: who });
  const r = await turnOn(perms, ADMIN);
  assert.strictEqual(r.status, 'forbidden');
  assert.strictEqual(r.denied[0].reason, 'enforcement-without-holder');
  const usersDoc = JSON.parse(w.fs.files.get('config/users.json').text);
  const grant = await w.store.save('config/users.json', { base: usersDoc, dirty: dirtyOf(usersDoc, 'user:' + ADMIN.id, Object.assign(E.contentOf(usersDoc.users[ADMIN.id]), { directRoles: ['boss'] })), actor: ADMIN });
  assert.strictEqual(grant.status, 'saved', 'self-grant is allowed while enforcement is off (bootstrap)');
  assert.strictEqual((await turnOn(perms, ADMIN)).status, 'saved');
  assert.strictEqual(w.fs.peek('config/permissions.json').enforcement, 'on');
});

test('a corrupt, unreadable-shaped or newer permissions file locks every non-exempt write', async () => {
  const w = world();
  w.fs.put('config/permissions.json', '{broken');
  const r = await saveAs(w, EDITOR, 'meta.notes', NOTES);
  assert.strictEqual(r.status, 'forbidden');
  assert.strictEqual(r.reason, 'locked');
  w.fs.put('config/permissions.json', JSON.stringify({ schemaVersion: 9, enforcement: 'off' }));
  assert.strictEqual((await saveAs(w, EDITOR, 'meta.notes', NOTES)).reason, 'locked');
  w.fs.put('config/permissions.json', JSON.stringify({ schemaVersion: 1, enforcement: 'banana', roles: { list: [] } }));
  assert.strictEqual((await saveAs(w, EDITOR, 'meta.notes', NOTES)).reason, 'locked', 'a wrong shape is not trusted either');
});

test('while locked, exempt writes (self-registration) still work; nothing else does', async () => {
  const w = world();
  w.fs.put('config/permissions.json', '{broken');
  const usersBase = JSON.parse(w.fs.files.get('config/users.json').text);
  const reg = { name: 'חדש', nationalId: '111111118', positions: [], requestedPositions: ['qa'], status: 'pending', hidden: false };
  const self = actor('usr_newbie001');
  assert.strictEqual((await w.store.save('config/users.json', { base: usersBase, dirty: dirtyOf(usersBase, 'user:' + self.id, reg), actor: self })).status, 'saved');
});

test('self-registration, claiming a provisioned record and editing your own name pass with enforcement on; granting yourself positions does not', async () => {
  const users = makeUsers({
    [ADMIN.id]: { name: 'מנהל', positions: ['chief'] }, usr_prov0001: { name: 'מראש', positions: ['reg'], status: 'provisioned' }, [EDITOR.id]: { name: 'עורך', positions: ['ed'] }
  });
  const w = world({ users });
  const get = () => JSON.parse(w.fs.files.get('config/users.json').text);
  const run = async (who, id, content) => { const base = get(); return w.store.save('config/users.json', { base, dirty: dirtyOf(base, 'user:' + id, content), actor: who }); };
  const newbie = actor('usr_newbie001');
  assert.strictEqual((await run(newbie, newbie.id, { name: 'חדש', nationalId: '111111118', positions: [], requestedPositions: ['qa'], status: 'pending', hidden: false })).status, 'saved');
  assert.strictEqual((await run(newbie, newbie.id, Object.assign(E.contentOf(get().users[newbie.id]), { positions: ['ed'], status: 'active' }))).status, 'forbidden', 'a pending user cannot approve themself');
  const claimant = actor('usr_prov0001');
  assert.strictEqual((await run(claimant, claimant.id, Object.assign(E.contentOf(get().users.usr_prov0001), { status: 'active' }))).status, 'saved');
  assert.strictEqual((await run(EDITOR, EDITOR.id, Object.assign(E.contentOf(get().users[EDITOR.id]), { name: 'שם חדש' }))).status, 'saved');
  assert.strictEqual((await run(EDITOR, EDITOR.id, Object.assign(E.contentOf(get().users[EDITOR.id]), { positions: ['ed', 'chief'] }))).status, 'forbidden');
  assert.strictEqual((await run(EDITOR, 'usr_prov0001', Object.assign(E.contentOf(get().users.usr_prov0001), { name: 'x' }))).status, 'forbidden', 'someone else\'s record');
});

test('join requests: your own passes; deciding needs members.manage in scope (a version scope is resolved from the version file) or permissions.manage', async () => {
  const w = world();
  const get = () => JSON.parse(w.fs.files.get('config/permissions.json').text);
  const run = async (who, path, content, base) => { const b = base || get(); return w.store.save('config/permissions.json', { base: b, dirty: dirtyOf(b, path, content), actor: who }); };
  const req = { userId: OUTSIDER.id, scopeType: 'version', scopeId: 'ver_test0001', productId: PRD, file: VFILE.split('/')[1], message: 'בבקשה', status: 'pending' };
  assert.strictEqual((await run(OUTSIDER, 'request:req_aaaaaaaa', req)).status, 'saved');
  assert.strictEqual((await run(VIEWER, 'request:req_bbbbbbbb', req)).status, 'forbidden', 'a request in someone else\'s name');
  const decide = (who) => run(who, 'request:req_aaaaaaaa', Object.assign({}, req, { status: 'approved' }));
  assert.strictEqual((await decide(VIEWER)).status, 'forbidden', 'member of the system but lacks members.manage');
  assert.strictEqual((await decide(OUTSIDER)).status, 'forbidden', 'the requester cannot approve themself');
  assert.strictEqual((await decide(EDITOR)).status, 'saved', 'system member holding members.manage');
});

test('a join request for a version file that cannot be read can only be decided by a permissions.manage holder', async () => {
  const w = world();
  const get = () => JSON.parse(w.fs.files.get('config/permissions.json').text);
  const req = { userId: OUTSIDER.id, scopeType: 'version', scopeId: 'ver_gone0001', productId: PRD, file: 'gone.json', message: '', status: 'pending' };
  const base0 = get();
  await w.store.save('config/permissions.json', { base: base0, dirty: dirtyOf(base0, 'request:req_cccccccc', req), actor: OUTSIDER });
  const base = get();
  const decideAs = (who) => w.store.save('config/permissions.json', { base, dirty: dirtyOf(base, 'request:req_cccccccc', Object.assign({}, req, { status: 'rejected' })), actor: who });
  assert.strictEqual((await decideAs(EDITOR)).status, 'forbidden');
  assert.strictEqual((await decideAs(ADMIN)).status, 'saved');
});

test('a path-traversal file name in a request scope is never read', async () => {
  const w = world();
  const get = () => JSON.parse(w.fs.files.get('config/permissions.json').text);
  const req = { userId: OUTSIDER.id, scopeType: 'version', scopeId: 'ver_x', productId: PRD, file: '../config/users.json', message: '', status: 'pending' };
  const base0 = get();
  await w.store.save('config/permissions.json', { base: base0, dirty: dirtyOf(base0, 'request:req_dddddddd', req), actor: OUTSIDER });
  const reads = [];
  w.fs.hooks.beforeRead = async (p) => { reads.push(p); };
  const base = get();
  const r = await w.store.save('config/permissions.json', { base, dirty: dirtyOf(base, 'request:req_dddddddd', Object.assign({}, req, { status: 'approved' })), actor: EDITOR });
  assert.strictEqual(r.status, 'forbidden');
  assert.strictEqual(reads.filter((p) => p.indexOf('..') !== -1).length, 0);
});

test('members: adding one needs members.manage; the release manager joining alongside a manager change is exempt', async () => {
  const w = world();
  const member = { via: 'manual', hidden: false };
  assert.strictEqual((await saveAs(w, VIEWER, 'member:usr_x0000001', member)).status, 'forbidden');
  assert.strictEqual((await saveAs(w, EDITOR, 'member:usr_x0000001', member)).status, 'saved');
  const d = {};
  M.markDirty(d, w.version, 'meta.releaseManager', { value: OUTSIDER.id }, 'הערה');
  M.markDirty(d, w.version, 'member:' + OUTSIDER.id, { via: 'releaseManager', hidden: false }, '');
  const r = await w.store.save(VFILE, { base: w.version, dirty: d, actor: EDITOR });
  assert.strictEqual(r.status, 'saved');
  assert.strictEqual(w.fs.peek(VFILE).members[OUTSIDER.id].via, 'releaseManager');
});

test('paths that make no sense for the file are refused with unknown-path', async () => {
  const w = world();
  const r = await w.store.save(VFILE, { base: w.version, dirty: { products: { baseRev: null, newContent: { list: [] }, note: '' } }, actor: EDITOR });
  assert.strictEqual(r.status, 'forbidden');
  assert.strictEqual(r.reason, 'unknown-path');
});

test('the decision uses the permissions as they are on disk now, not as the editor last saw them', async () => {
  const w = world({ version: makeVersion({}) });
  // another client hid the editor's system membership meanwhile (and he is no direct member of the version)
  const perms = JSON.parse(w.fs.files.get('config/permissions.json').text);
  perms.memberships[PRD + ':' + EDITOR.id].hidden = true;
  w.fs.put('config/permissions.json', JSON.stringify(perms));
  assert.strictEqual((await saveAs(w, EDITOR, 'meta.notes', NOTES)).status, 'forbidden');
});

test('loadPermissions reports missing, ok, corrupt, newer and bad shape', async () => {
  const w = world({ perms: false });
  assert.deepStrictEqual(await AUTH.loadPermissions(w.store), { state: 'missing', doc: null });
  w.fs.put('config/permissions.json', JSON.stringify(makePerms()));
  const ok = await AUTH.loadPermissions(w.store);
  assert.strictEqual(ok.state, 'ok');
  assert.strictEqual(ok.doc.enforcement, 'on');
  w.fs.put('config/permissions.json', '{x');
  assert.strictEqual((await AUTH.loadPermissions(w.store)).state, 'corrupt');
  w.fs.put('config/permissions.json', JSON.stringify({ schemaVersion: 2 }));
  assert.strictEqual((await AUTH.loadPermissions(w.store)).state, 'newer');
  w.fs.put('config/permissions.json', JSON.stringify({ schemaVersion: 1, enforcement: 'x' }));
  assert.strictEqual((await AUTH.loadPermissions(w.store)).state, 'corrupt');
});

test('initialize creates permissions.json (enforcement off, seeded), upgrades settings and users to v2, and is idempotent', async () => {
  const fs = createFakeFs();
  const store = createStorage(fs, { now: () => NOW, authorizer: AUTH.createAuthorizer() });
  fs.put('config/settings.json', JSON.stringify(SET.defaultSettings(DEF.SYSTEM_ACTOR, NOW)));
  fs.put('config/users.json', JSON.stringify({ schemaVersion: 1, users: { [DANA.id]: el({ name: 'דנה', nationalId: '123456782', roles: ['qa'], hidden: false }) } }));
  const r = await AUTH.initialize(store, DANA, NOW);
  assert.deepStrictEqual(r, { permissions: 'created', settings: 'migrated', users: 'migrated' });
  const perms = fs.peek('config/permissions.json');
  assert.strictEqual(perms.enforcement, 'off');
  assert.strictEqual(perms.roles.list.length, 4);
  assert.strictEqual(fs.peek('config/settings.json').schemaVersion, 2);
  assert.strictEqual(fs.peek('config/settings.json').positions.list.length, 9);
  assert.strictEqual(fs.peek('config/settings.json').roles.list.length, 9, 'frozen legacy mirror stays for old clients');
  assert.deepStrictEqual(fs.peek('config/users.json').users[DANA.id].positions, ['qa']);
  assert.strictEqual(SCH.validateShape('permissions', perms).ok, true);
  const again = await AUTH.initialize(store, DANA, NOW);
  assert.deepStrictEqual(again, { permissions: 'exists', settings: 'current', users: 'current' });
  assert.strictEqual(fs.peek('config/permissions.json').roles.rev, 1, 'the second run changed nothing');
});

test('initialize does not touch the config files when the permissions file cannot be created', async () => {
  const fs = createFakeFs();
  const store = createStorage(fs, { now: () => NOW });
  fs.put('config/users.json', JSON.stringify({ schemaVersion: 1, users: {} }));
  fs.hooks.failWrite = (p) => p === 'config/permissions.json';
  const r = await AUTH.initialize(store, DANA, NOW);
  assert.strictEqual(r.permissions, 'failed');
  assert.strictEqual(r.users, 'skipped');
  assert.strictEqual(fs.peek('config/users.json').schemaVersion, 1);
});
