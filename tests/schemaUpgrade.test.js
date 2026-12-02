// Tests for the version/template schemaVersion 2 upgrade (access elements, owner decision D2): the pure mapping, storage.readJson upgrading on read, persisting only on a user save, verified writes of v1 documents, archive moves.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const S = require('../js/core/schema.js');
const E = require('../js/core/elements.js');
const M = require('../js/core/merge.js');
const ARC = require('../js/model/archive.js');
const AUTH = require('../js/model/authorize.js');
const { createStorage } = require('../js/core/storage.js');
const { createFakeFs } = require('./helpers/fakeFs.js');
const { makeV1VersionDoc, DANA, T0 } = require('./helpers/fixtures.js');
const { makePerms, makeUsers } = require('./helpers/permFixtures.js');

const pos = (id) => ({ kind: 'position', id });
const VPATH = 'versions/ver_test0001.json';
const synthetic = (at) => ({ rev: 1, by: { id: '', name: '' }, at, note: '', history: [] });
const stageOf = (doc, id) => doc.stages.find((s) => s.id === id);
const itemOf = (doc, id) => doc.stages.reduce((f, s) => f || s.items.find((i) => i.id === id), null);

function templateV1() {
  const v = makeV1VersionDoc();
  return { schemaVersion: 1, id: 'tpl_test0001', rev: 3, def: E.newElement({ name: 'ת', description: '', versionType: 'minor', hidden: false }, DANA, T0), rules: v.rules, stages: v.stages.map((s) => ({ id: s.id, def: s.def, items: s.items.map((i) => ({ id: i.id, def: i.def })) })) };
}

test('maxVersionFor is 2 for versions, archived versions and templates; permissions stays 1; settings/users stay 2', () => {
  assert.strictEqual(S.maxVersionFor('versions/x.json'), 2);
  assert.strictEqual(S.maxVersionFor('archive/2026/x.json'), 2);
  assert.strictEqual(S.maxVersionFor('templates/tpl_a.json'), 2);
  assert.strictEqual(S.maxVersionFor('config/permissions.json'), 1);
  assert.strictEqual(S.maxVersionFor('config/settings.json'), 2);
  assert.strictEqual(S.maxVersionFor('other/x.json'), 1);
});

test('upgradeStructure of a version maps ownerRole, approval role and go/no-go roles into access elements and bumps schemaVersion', () => {
  const v1 = makeV1VersionDoc();
  const up = S.upgradeStructure(VPATH, v1);
  assert.strictEqual(up.schemaVersion, 2);
  assert.deepStrictEqual(stageOf(up, 'stg_aaaaaaaa').access, Object.assign(synthetic(stageOf(v1, 'stg_aaaaaaaa').def.at), { responsible: [pos('dev')] }), 'a stage: ownerRole -> one position row');
  assert.deepStrictEqual(itemOf(up, 'itm_text0001').access.responsible, [], 'a version field stays open to fill (D2)');
  assert.deepStrictEqual(itemOf(up, 'itm_appr0001').access.approvers, [pos('qa')]);
  assert.deepStrictEqual(itemOf(up, 'itm_appr0001').access.responsible, []);
  assert.deepStrictEqual(itemOf(up, 'itm_gng00001').access.approvers, [pos('qa'), pos('dba')]);
  assert.strictEqual('approvers' in itemOf(up, 'itm_task0001').access, false, 'only approval and go/no-go fields have approvers');
});

test('upgradeStructure leaves def untouched (old keys stay in the file, unread) and does not mutate its input', () => {
  const v1 = makeV1VersionDoc();
  const before = JSON.stringify(v1);
  const up = S.upgradeStructure(VPATH, v1);
  assert.strictEqual(JSON.stringify(v1), before);
  assert.deepStrictEqual(itemOf(up, 'itm_appr0001').def, itemOf(v1, 'itm_appr0001').def);
  assert.strictEqual(itemOf(up, 'itm_appr0001').def.config.role, 'qa');
  assert.strictEqual(itemOf(up, 'itm_appr0001').def.ownerRole, 'qa');
});

test('upgradeStructure of a template maps a field ownerRole to a position row (D2: templates migrate fully)', () => {
  const up = S.upgradeStructure('templates/tpl_test0001.json', templateV1());
  assert.strictEqual(up.schemaVersion, 2);
  assert.deepStrictEqual(itemOf(up, 'itm_appr0001').access.responsible, [pos('qa')]);
  assert.deepStrictEqual(itemOf(up, 'itm_appr0001').access.approvers, [pos('qa')]);
  assert.deepStrictEqual(itemOf(up, 'itm_text0001').access.responsible, [pos('dev')]);
  assert.deepStrictEqual(stageOf(up, 'stg_bbbbbbbb').access.responsible, [pos('dev')]);
});

test('upgradeStructure gives display-only fields no access element and archived versions the version mapping', () => {
  const v1 = makeV1VersionDoc();
  v1.stages[0].items.push({ id: 'itm_head0001', def: E.newElement({ type: 'heading', label: 'כ', ownerRole: 'qa', config: { text: 'כ' }, hidden: false, order: 99 }, DANA, T0) });
  const up = S.upgradeStructure('archive/2026/ver_test0001.json', v1);
  assert.strictEqual('access' in itemOf(up, 'itm_head0001'), false);
  assert.deepStrictEqual(itemOf(up, 'itm_text0001').access.responsible, []);
});

test('upgradeStructure returns null when there is nothing to do: already v2, a non-structure path, a non-document', () => {
  const up = S.upgradeStructure(VPATH, makeV1VersionDoc());
  assert.strictEqual(S.upgradeStructure(VPATH, up), null, 'idempotent: an upgraded document needs nothing');
  assert.strictEqual(S.upgradeStructure('config/users.json', makeV1VersionDoc()), null);
  assert.strictEqual(S.upgradeStructure('config/permissions.json', { schemaVersion: 1 }), null);
  assert.strictEqual(S.upgradeStructure(VPATH, null), null);
  assert.strictEqual(S.upgradeStructure(VPATH, []), null);
});

test('upgradeStructure is deterministic: two runs give identical documents (archive-move facts compare two reads)', () => {
  const a = S.upgradeStructure(VPATH, makeV1VersionDoc());
  const b = S.upgradeStructure(VPATH, makeV1VersionDoc());
  assert.strictEqual(E.contentEquals(a, b), true);
});

test('upgradeStructure keeps an access element that is already there', () => {
  const v1 = makeV1VersionDoc();
  v1.stages[0].items[1].access = Object.assign(synthetic(T0), { responsible: [{ kind: 'user', id: 'usr_a' }] });
  const up = S.upgradeStructure(VPATH, v1);
  assert.deepStrictEqual(itemOf(up, 'itm_text0001').access.responsible, [{ kind: 'user', id: 'usr_a' }]);
});

test('validateShape of a version: managers must be an object when present', () => {
  const v = S.upgradeStructure(VPATH, makeV1VersionDoc());
  assert.deepStrictEqual(S.validateShape('version', Object.assign({}, v, { managers: {} })), { ok: true, errors: [] });
  assert.ok(S.validateShape('version', Object.assign({}, v, { managers: [] })).errors.some((e) => /managers/.test(e)));
  assert.ok(S.validateShape('settings', { products: {}, roles: {}, owners: [] }).errors.some((e) => /owners/.test(e)));
  assert.strictEqual(S.validateShape('settings', { products: {}, roles: {}, owners: {} }).ok, true);
});

test('readJson upgrades a v1 version, template and archived version in memory and writes nothing', async () => {
  const fs = createFakeFs();
  fs.put(VPATH, JSON.stringify(makeV1VersionDoc()));
  fs.put('templates/tpl_test0001.json', JSON.stringify(templateV1()));
  fs.put('archive/2026/ver_test0001.json', JSON.stringify(makeV1VersionDoc()));
  const store = createStorage(fs);
  for (const p of [VPATH, 'templates/tpl_test0001.json', 'archive/2026/ver_test0001.json']) {
    const r = await store.readJson(p);
    assert.strictEqual(r.state, 'ok', p);
    assert.strictEqual(r.doc.schemaVersion, 2, p);
    assert.ok(r.doc.stages[0].access, p + ' has the access element in memory');
  }
  assert.strictEqual(fs.writeCount, 0, 'reading never persists the upgrade');
  assert.strictEqual(fs.peek(VPATH).schemaVersion, 1);
  assert.strictEqual(E.contentEquals((await store.readJson(VPATH)).doc, (await store.readJson(VPATH)).doc), true, 'two reads are identical');
});

test('readJson still reports a version file with a schemaVersion above 2 as newer', async () => {
  const fs = createFakeFs();
  fs.put(VPATH, JSON.stringify(Object.assign(makeV1VersionDoc(), { schemaVersion: 3 })));
  assert.strictEqual((await createStorage(fs).readJson(VPATH)).state, 'newer');
});

test('a user save of a v1 file persists schemaVersion 2 and the access elements; an unchanged save writes nothing', async () => {
  const fs = createFakeFs();
  fs.put(VPATH, JSON.stringify(makeV1VersionDoc()));
  const store = createStorage(fs, { now: () => T0 });
  const base = (await store.readJson(VPATH)).doc;
  const noop = await store.save(VPATH, { base, dirty: {}, actor: DANA });
  assert.strictEqual(noop.status, 'saved');
  assert.strictEqual(fs.writeCount, 0);
  const dirty = {};
  M.markDirty(dirty, base, 'meta.notes', { value: 'x' }, '');
  const r = await store.save(VPATH, { base, dirty, actor: DANA });
  assert.strictEqual(r.status, 'saved');
  const disk = fs.peek(VPATH);
  assert.strictEqual(disk.schemaVersion, 2);
  assert.deepStrictEqual(disk.stages[0].access.responsible, [pos('dev')]);
  assert.strictEqual(disk.meta.notes.value, 'x');
});

test('writeVerified of a v1 document verifies against its upgrade (the read-back is v2)', async () => {
  const fs = createFakeFs();
  const store = createStorage(fs);
  const w = await store.writeVerified('versions/new.json', makeV1VersionDoc());
  assert.deepStrictEqual(w, { ok: true });
  assert.strictEqual(fs.peek('versions/new.json').schemaVersion, 1, 'the bytes are written as given');
});

test('writeVerified still detects content that differs on disk', async () => {
  const fs = createFakeFs();
  fs.hooks.afterWrite = async (p) => { fs.put(p, JSON.stringify(Object.assign(makeV1VersionDoc(), { id: 'ver_other' }))); };
  const w = await createStorage(fs).writeVerified('versions/new.json', makeV1VersionDoc());
  assert.strictEqual(w.ok, false);
});

test('archiving a v1 version (with the authorizer and enforcement on) works: the copy is the same upgraded document and the original goes', async () => {
  const v1 = makeV1VersionDoc();
  v1.meta.status = E.newElement({ value: 'released' }, DANA, '2026-01-01T00:00:00.000Z');
  const fs = createFakeFs();
  fs.put('config/permissions.json', JSON.stringify(makePerms({ roles: { viewer: ['template.view'] } })));
  fs.put('config/users.json', JSON.stringify(makeUsers({ usr_x0000001: { positions: [] } })));
  fs.put(VPATH, JSON.stringify(v1));
  const store = createStorage(fs, { now: () => T0, authorizer: AUTH.createAuthorizer() });
  const r = await ARC.archiveVersion(store, 'ver_test0001.json', { now: '2026-12-01T00:00:00.000Z', days: 30 });
  assert.strictEqual(r.status, 'archived');
  assert.strictEqual(await fs.exists(VPATH), false);
  const copy = (await store.readJson(r.path)).doc;
  assert.strictEqual(copy.schemaVersion, 2);
  assert.strictEqual(E.contentEquals(copy, S.upgradeStructure(VPATH, v1)), true);
});

test('merging into an upgraded v1 document needs no conflict on the synthetic access element (rev 1, no real author)', () => {
  const fresh = S.upgradeStructure(VPATH, makeV1VersionDoc());
  const dirty = {};
  M.markDirty(dirty, fresh, 'item:itm_text0001.access', { responsible: [{ kind: 'user', id: 'usr_a' }] }, '');
  assert.strictEqual(dirty['item:itm_text0001.access'].baseRev, 1);
  const m = M.mergeDirty(fresh, dirty, { actor: DANA, now: T0, requireNoteOnOverride: true });
  assert.deepStrictEqual(m.conflicts, []);
  assert.deepStrictEqual(m.needsNote, [], 'an element nobody authored needs no override note');
  assert.strictEqual(itemOf(m.merged, 'itm_text0001').access.rev, 2);
  assert.strictEqual(itemOf(m.merged, 'itm_text0001').access.history.length, 1);
});

test('upgradeStructure keeps a present but malformed access element (it reads as damaged and closes the field) instead of overwriting it with the legacy mapping', () => {
  const v1 = makeV1VersionDoc();
  v1.stages[0].items[1].access = 'qa';
  v1.stages[0].access = [];
  const up = S.upgradeStructure(VPATH, v1);
  assert.strictEqual(itemOf(up, 'itm_text0001').access, 'qa');
  assert.deepStrictEqual(stageOf(up, 'stg_aaaaaaaa').access, []);
  assert.strictEqual(itemOf(up, 'itm_appr0001').access.approvers.length, 1, 'the others are mapped as before');
});

test('upgradeStructure keeps a stored null access as it is (damaged), it does not fill it', () => {
  const v1 = makeV1VersionDoc();
  v1.stages[0].items[1].access = null;
  v1.stages[0].access = null;
  const up = S.upgradeStructure(VPATH, v1);
  assert.strictEqual(itemOf(up, 'itm_text0001').access, null);
  assert.strictEqual(stageOf(up, 'stg_aaaaaaaa').access, null);
});
