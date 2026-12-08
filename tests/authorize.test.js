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
const ALL_EDIT = ['version.view', 'version.meta.edit', 'version.status.set', 'version.release', 'version.gate.override', 'version.create', 'version.archive', 'members.manage', 'template.view', 'template.create', 'template.edit'];

/** A tool folder with permissions (enforcement on by default), users and one version; the store has the real authorizer installed. */
function world(o) {
  const x = o || {};
  const fs = createFakeFs();
  const perms = makePerms({
    enforcement: x.enforcement || 'on',
    roles: { editor: ALL_EDIT, boss: ['permissions.manage', 'scope.all', 'version.view', 'version.create'], viewer: ['version.view'], regular: ['version.view', 'version.meta.edit'] },
    positionRoles: { ed: ['editor'], chief: ['boss'], look: ['viewer'], reg: ['regular'], qa: ['regular'] },
    memberships: [PRD + ':' + EDITOR.id, PRD + ':' + VIEWER.id]
  });
  const users = makeUsers({
    [EDITOR.id]: { name: 'עורך', positions: ['ed'] }, [OUTSIDER.id]: { name: 'חיצוני', positions: ['ed'] }, [ADMIN.id]: { name: 'מנהל', positions: ['chief'] },
    [VIEWER.id]: { name: 'צופה', positions: ['look'] }
  });
  if (x.perms !== false) fs.put('config/permissions.json', JSON.stringify(x.perms || perms));
  fs.put('config/users.json', JSON.stringify(x.users || users));
  fs.put('config/settings.json', JSON.stringify({ schemaVersion: 2, products: el({ list: [] }), positions: el({ list: [] }), roles: el({ list: [] }), archiveAfterDays: 30, refreshSeconds: 30, owners: x.owners || { [PRD + ':' + EDITOR.id]: el({ hidden: false }) } }));
  fs.put('templates/tpl_test0001.json', JSON.stringify({ schemaVersion: 3, id: 'tpl_test0001', rev: 1, def: el({ name: 'ת', description: '', hidden: false }), rules: el({}), stages: [] }));
  const version = x.version || makeVersion(['dev:' + EDITOR.id]);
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

test('approval decisions need an assignment to the approving position; a go/no-go vote needs its own slot', async () => {
  const w = world();
  const approve = { data: { decision: 'approved', comment: '' }, na: null, dueDate: null, assignee: null };
  const withoutPosition = await saveAs(w, EDITOR, 'item:itm_appr0001.value', approve);
  assert.strictEqual(withoutPosition.status, 'forbidden');
  assert.deepStrictEqual(withoutPosition.denied.map((d) => d.reason), ['not-listed']);
  const w2 = world({ version: makeVersion(['dev:' + EDITOR.id, 'qa:' + EDITOR.id]) });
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

/** A well-formed new version document: schema 3, its creator the only manager and an empty team, from the template tpl_test0001. */
function newVersionDoc(productId, by, over) {
  const d = makeVersion([], productId);
  d.schemaVersion = 3;
  d.meta.status = el({ value: 'planning' });
  d.stages = []; // the stand-in template tpl_test0001 has no stages, and a new version may only hold the template's
  d.origin.createdBy = by;
  d.managers = { [by.id]: el({ hidden: false }) };
  d.id = 'ver_' + Math.random().toString(36).slice(2, 10).padEnd(8, '0');
  return Object.assign(d, over || {});
}

test('createDocument of a version needs ownership of its system, authored by the actor, from an existing template', async () => {
  const w = world();
  const me = { id: EDITOR.id, name: 'x' };
  const mine = await w.store.createDocument('versions/mine.json', newVersionDoc(PRD, me), { actor: EDITOR });
  assert.strictEqual(mine.status, 'created');
  const other = await w.store.createDocument('versions/other.json', newVersionDoc(PRD2, me), { actor: EDITOR });
  assert.strictEqual(other.status, 'forbidden', 'EDITOR owns PRD, not PRD2');
  assert.strictEqual(await w.fs.exists('versions/other.json'), false);
  const forged = await w.store.createDocument('versions/forged.json', newVersionDoc(PRD, { id: DANA.id, name: 'x' }), { actor: EDITOR });
  assert.strictEqual(forged.status, 'forbidden', 'createdBy must be the actor');
  const anon = await w.store.createDocument('versions/anon.json', newVersionDoc(PRD, me));
  assert.strictEqual(anon.status, 'forbidden');
  const noTemplate = await w.store.createDocument('versions/notpl.json', newVersionDoc(PRD, me, { origin: { templateId: 'tpl_nonexist', templateRev: 1, createdAt: NOW, createdBy: me } }), { actor: EDITOR });
  assert.strictEqual(noTemplate.status, 'forbidden', 'a version needs a template that exists');
  w.fs.put('templates/tpl_hidden01.json', JSON.stringify({ schemaVersion: 3, id: 'tpl_hidden01', rev: 1, def: el({ name: 'ת', hidden: true }), rules: el({}), stages: [] }));
  const hiddenTpl = await w.store.createDocument('versions/hid.json', newVersionDoc(PRD, me, { origin: { templateId: 'tpl_hidden01', templateRev: 1, createdAt: NOW, createdBy: me } }), { actor: EDITOR });
  assert.strictEqual(hiddenTpl.status, 'forbidden', 'a hidden template is not offered');
});

test('only the owner of a system opens versions in it: a plain member, a manager elsewhere and a hidden owner element are refused; scope.all passes', async () => {
  const w = world({ owners: { [PRD + ':' + EDITOR.id]: el({ hidden: true }) } });
  const me = { id: EDITOR.id, name: 'x' };
  assert.strictEqual((await w.store.createDocument('versions/a.json', newVersionDoc(PRD, me), { actor: EDITOR })).status, 'forbidden', 'a hidden owner element');
  const admin = { id: ADMIN.id, name: 'x' };
  assert.strictEqual((await w.store.createDocument('versions/b.json', newVersionDoc(PRD, admin), { actor: ADMIN })).status, 'created', 'scope.all opens versions anywhere');
  const w2 = world({ owners: { [PRD2 + ':' + EDITOR.id]: el({ hidden: false }) } });
  assert.strictEqual((await w2.store.createDocument('versions/c.json', newVersionDoc(PRD, me), { actor: EDITOR })).status, 'forbidden', 'owner of another system');
});

test('versions created from a template pass; a team member who does not hold the position does not; one who holds it does', async () => {
  const w = world();
  const tpl = DEF.buildDefaultTemplates(NOW)[0].doc;
  w.fs.put('templates/' + tpl.id + '.json', JSON.stringify(tpl));
  const doc = VER.createVersionFromTemplate(tpl, { name: 'x', versionNumber: '1.0', productId: PRD }, EDITOR, NOW);
  assert.deepStrictEqual(doc.team, {});
  assert.strictEqual((await w.store.createDocument('versions/ok.json', doc, { actor: EDITOR })).status, 'created');
  doc.team['dev:' + OUTSIDER.id] = el({ hidden: false });
  assert.strictEqual((await w.store.createDocument('versions/bad.json', doc, { actor: EDITOR })).status, 'forbidden', 'OUTSIDER holds position ed, not dev');
  const users = makeUsers({ [EDITOR.id]: { positions: ['ed'] }, [OUTSIDER.id]: { positions: ['dev'] } });
  w.fs.put('config/users.json', JSON.stringify(users));
  assert.strictEqual((await w.store.createDocument('versions/ok2.json', doc, { actor: EDITOR })).status, 'created');
  doc.team['cab:' + OUTSIDER.id] = el({ hidden: false });
  assert.strictEqual((await w.store.createDocument('versions/bad2.json', doc, { actor: EDITOR })).status, 'forbidden', 'holds dev, not cab');
  delete doc.team['cab:' + OUTSIDER.id];
  doc.members = { [EDITOR.id]: el({ via: 'creator', hidden: false }) };
  assert.strictEqual((await w.store.createDocument('versions/bad3.json', doc, { actor: EDITOR })).status, 'forbidden', 'no members list in a new version');
});

test('templates: with enforcement on, creating any template (a built-in default included) needs template.create', async () => {
  const w = world();
  const inst = await DEF.installDefaults(w.store, NOW);
  assert.strictEqual(inst.created.length, 0, 'no default-template exemption: an actor-less install is refused');
  const tpl = { schemaVersion: 3, id: 'tpl_ab12cd34', rev: 1, def: el({ name: 'x' }), rules: el({}), stages: [] };
  assert.strictEqual((await w.store.createDocument('templates/tpl_ab12cd34.json', tpl, { actor: VIEWER })).status, 'forbidden');
  assert.strictEqual((await w.store.createDocument('templates/tpl_ab12cd34.json', tpl, { actor: EDITOR })).status, 'created');
});

function archivable(team) {
  const doc = makeVersion(team || ['dev:' + EDITOR.id]);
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

test('a forged restore (same version id, team rewritten to include the actor) is judged by the archived original, so it is refused', async () => {
  const archived = archivable();
  const file = VFILE.split('/')[1];
  const w = world({ version: archived });
  w.fs.files.delete(VFILE);
  w.fs.put('archive/2026/' + file, JSON.stringify(archived));
  const forged = E.deepClone(archived);
  forged.team['dev:' + OUTSIDER.id] = el({ hidden: false });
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

test('join requests are gone: request:<id> is no path of the permissions file, so no one can write one (not even a permissions.manage holder)', async () => {
  const w = world();
  const get = () => JSON.parse(w.fs.files.get('config/permissions.json').text);
  const base = get();
  assert.throws(() => dirtyOf(base, 'request:req_aaaaaaaa', { userId: OUTSIDER.id, scopeType: 'product', scopeId: PRD, status: 'pending' }), /Unknown path/);
  const forged = { base, dirty: { 'request:req_aaaaaaaa': { baseRev: null, newContent: { userId: OUTSIDER.id, status: 'pending' } } }, actor: ADMIN };
  const r = await w.store.save('config/permissions.json', forged).catch(() => ({ status: 'threw' }));
  assert.notStrictEqual(r.status, 'saved');
  assert.strictEqual(get().requests, undefined);
});

test('team: adding a person needs the manager tier and a holder of the position; a plain team member is refused', async () => {
  const withManager = makeVersion(['dev:' + VIEWER.id]);
  withManager.managers = { [VIEWER.id]: el({ hidden: false }) };
  const users = makeUsers({ [EDITOR.id]: { positions: ['ed', 'dev'] }, [OUTSIDER.id]: { positions: ['ed'] }, [VIEWER.id]: { positions: ['look'] }, usr_x0000001: { positions: ['dev'] } });
  const w = world({ version: withManager, users });
  assert.strictEqual((await saveAs(w, VIEWER, 'team:dev:usr_x0000001', { hidden: false })).status, 'saved', 'the manager tier is enough; usr_x holds dev');
  const nonHolder = await saveAs(w, VIEWER, 'team:dev:' + OUTSIDER.id, { hidden: false });
  assert.strictEqual(nonHolder.status, 'forbidden', 'OUTSIDER does not hold dev');
  assert.ok(nonHolder.denied.some((x) => x.objects.indexOf('@holders') !== -1));
  const unused = await saveAs(w, VIEWER, 'team:cab:usr_x0000001', { hidden: false });
  assert.strictEqual(unused.status, 'forbidden', 'no field of the version uses cab');
  assert.strictEqual(unused.denied[0].reason, 'not-version-position');
  const plain = world({ version: makeVersion(['dev:' + VIEWER.id]), users });
  assert.strictEqual((await saveAs(plain, VIEWER, 'team:dev:usr_x0000001', { hidden: false })).status, 'forbidden', 'a plain team member is no manager');
  assert.throws(() => dirtyOf(w.version, 'member:usr_x0000001', { via: 'manual', hidden: false }), /Unknown path/, 'there are no members any more');
});

test('a version manager changes the performers of a field; a plain team member does not (version.structure.edit is also needed)', async () => {
  const withManager = makeVersion(['dev:' + VIEWER.id]);
  withManager.managers = { [VIEWER.id]: el({ hidden: false }) };
  const w = world({ version: withManager });
  assert.strictEqual((await saveAs(w, VIEWER, 'item:itm_text0001.access', { performers: ['qa'] })).status, 'forbidden', 'the viewer role has no version.structure.edit');
  const perms = makePerms({ roles: { builder: ['version.structure.edit'] }, positionRoles: { look: ['builder'] }, memberships: [PRD + ':' + VIEWER.id] });
  w.fs.put('config/permissions.json', JSON.stringify(perms));
  assert.strictEqual((await saveAs(w, VIEWER, 'item:itm_text0001.access', { performers: ['qa'] })).status, 'saved');
  const stage = await saveAs(w, VIEWER, 'stage:stg_aaaaaaaa.access', { performers: ['qa'] });
  assert.strictEqual(stage.status, 'forbidden', 'a stage has no list of its own');
});

test('a system owner and a scope.all holder manage the team of every version of their system without being on it or listed managers', async () => {
  const users = makeUsers({ [EDITOR.id]: { positions: ['ed', 'dev'] }, [ADMIN.id]: { positions: ['chief', 'dev'] } });
  const w = world({ version: makeVersion([]), users });
  assert.strictEqual((await saveAs(w, EDITOR, 'team:dev:' + EDITOR.id, { hidden: false })).status, 'saved', 'EDITOR owns PRD (the fixture settings)');
  const w2 = world({ version: makeVersion([]), users });
  assert.strictEqual((await saveAs(w2, ADMIN, 'team:dev:' + ADMIN.id, { hidden: false })).status, 'saved', 'scope.all');
  const w3 = world({ version: makeVersion([]), users, owners: {} });
  assert.strictEqual((await saveAs(w3, EDITOR, 'team:dev:' + EDITOR.id, { hidden: false })).status, 'forbidden', 'no owner element: not a manager');
});

test('unreadable or corrupt settings mean no owners (fail closed): an owner-based manager is refused, a listed manager still works', async () => {
  const users = makeUsers({ [EDITOR.id]: { positions: ['ed', 'dev'] } });
  const w = world({ version: makeVersion([]), users });
  w.fs.put('config/settings.json', '{broken');
  assert.strictEqual((await saveAs(w, EDITOR, 'team:dev:' + EDITOR.id, { hidden: false })).status, 'forbidden');
  const w2 = world({ version: Object.assign(makeVersion(['dev:' + EDITOR.id]), { managers: { [EDITOR.id]: el({ hidden: false }) } }), users });
  w2.fs.put('config/settings.json', '{broken');
  assert.strictEqual((await saveAs(w2, EDITOR, 'team:dev:' + EDITOR.id, { hidden: true })).status, 'saved');
});

test('paths that make no sense for the file are refused with unknown-path', async () => {
  const w = world();
  const r = await w.store.save(VFILE, { base: w.version, dirty: { products: { baseRev: null, newContent: { list: [] }, note: '' } }, actor: EDITOR });
  assert.strictEqual(r.status, 'forbidden');
  assert.strictEqual(r.reason, 'unknown-path');
});

test('the decision uses the team and permissions as they are on disk now, not as the editor last saw them', async () => {
  const w = world();
  assert.strictEqual((await saveAs(w, EDITOR, 'meta.notes', NOTES)).status, 'saved');
  // another client removed the editor from the team meanwhile
  const doc = JSON.parse(w.fs.files.get(VFILE).text);
  doc.team['dev:' + EDITOR.id].hidden = true;
  w.fs.put(VFILE, JSON.stringify(doc));
  assert.strictEqual((await saveAs(w, EDITOR, 'meta.name', { value: 'n' })).status, 'forbidden');
});

test('filling a field is decided on the STORED team: adding yourself to the team and filling in one save is refused; no bypass for owner, manager or scope.all', async () => {
  const users = makeUsers({ [EDITOR.id]: { positions: ['ed', 'dev'] }, [ADMIN.id]: { positions: ['chief', 'dev'] } });
  const w = world({ version: makeVersion([]), users });
  const dirty = {};
  M.markDirty(dirty, w.version, 'team:dev:' + EDITOR.id, { hidden: false }, '');
  M.markDirty(dirty, w.version, 'item:itm_task0001.value', { data: { done: true }, na: null, dueDate: null, assignee: null }, '');
  const both = await w.store.save(VFILE, { base: w.version, dirty, actor: EDITOR });
  assert.strictEqual(both.status, 'forbidden');
  assert.ok(both.denied.some((x) => x.reason === 'not-listed'));
  assert.strictEqual((await saveAs(w, EDITOR, 'item:itm_task0001.value', { data: { done: true }, na: null, dueDate: null, assignee: null })).status, 'forbidden', 'an owner who is not on the team');
  assert.strictEqual((await saveAs(w, ADMIN, 'item:itm_task0001.value', { data: { done: true }, na: null, dueDate: null, assignee: null })).status, 'forbidden', 'scope.all does not perform');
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
  const seeded = SET.defaultSettings(DEF.SYSTEM_ACTOR, NOW);
  seeded.roles.list = ['dev', 'qa', 'dba', 'noc', 'security', 'cab', 'docs', 'support'].map((id) => ({ id, name: id }));
  fs.put('config/settings.json', JSON.stringify(seeded));
  fs.put('config/users.json', JSON.stringify({ schemaVersion: 1, users: { [DANA.id]: el({ name: 'דנה', nationalId: '123456782', roles: ['qa'], hidden: false }) } }));
  const r = await AUTH.initialize(store, DANA, NOW);
  assert.deepStrictEqual(r, { permissions: 'created', settings: 'migrated', users: 'migrated' });
  const perms = fs.peek('config/permissions.json');
  assert.strictEqual(perms.enforcement, 'off');
  assert.strictEqual(perms.roles.list.length, 4);
  assert.strictEqual(fs.peek('config/settings.json').schemaVersion, 2);
  assert.strictEqual(fs.peek('config/settings.json').positions.list.length, 8);
  assert.strictEqual(fs.peek('config/settings.json').roles.list.length, 8, 'frozen legacy mirror stays for old clients');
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
