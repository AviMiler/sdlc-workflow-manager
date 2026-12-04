// Tests for the authorizer hooks and schema migration in js/core/storage.js, using a scripted authorizer (the real one is tested in authorize.test.js).
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { createStorage } = require('../js/core/storage.js');
const { createFakeFs } = require('./helpers/fakeFs.js');
const E = require('../js/core/elements.js');
const M = require('../js/core/merge.js');
const { makeVersionDoc, DANA, T0 } = require('./helpers/fixtures.js');

const el = (content) => E.newElement(content, DANA, T0);
const DENY = { ok: false, reason: 'forbidden', denied: [{ path: 'meta.notes', objects: ['version.meta.edit'], reason: 'forbidden' }], error: 'nope' };

/** An authorizer that records every call and answers from `script` (check/finalize verdict, default allow). */
function scripted(script) {
  const calls = [];
  return {
    calls,
    check: async (req) => { calls.push({ fn: 'check', req }); return (script && script.check && script.check(req)) || { ok: true }; },
    finalize: async (req) => { calls.push({ fn: 'finalize', req }); return (script && script.finalize && script.finalize(req)) || { ok: true }; }
  };
}

function setupVersion(authorizer, opts) {
  const fs = createFakeFs();
  fs.put('versions/v.json', JSON.stringify(makeVersionDoc()));
  const store = createStorage(fs, Object.assign({ now: () => T0, authorizer }, opts || {}));
  const dirty = {};
  M.markDirty(dirty, makeVersionDoc(), 'meta.notes', { value: 'hello' }, '');
  return { fs, store, dirty };
}

test('readJson accepts schemaVersion 2 for settings and users, and marks a version file above 3 as newer', async () => {
  const fs = createFakeFs();
  const store = createStorage(fs);
  fs.put('config/users.json', JSON.stringify({ schemaVersion: 2, users: {} }));
  fs.put('config/settings.json', JSON.stringify({ schemaVersion: 3, products: {}, roles: {} }));
  fs.put('versions/v.json', JSON.stringify(Object.assign(makeVersionDoc(), { schemaVersion: 4 })));
  assert.strictEqual((await store.readJson('config/users.json')).state, 'ok');
  assert.strictEqual((await store.readJson('config/settings.json')).state, 'newer');
  assert.strictEqual((await store.readJson('versions/v.json')).state, 'newer');
});

test('save with an allowing authorizer behaves like today and calls check before and finalize after the merge', async () => {
  const auth = scripted();
  const { fs, store, dirty } = setupVersion(auth);
  const r = await store.save('versions/v.json', { base: makeVersionDoc(), dirty, actor: DANA });
  assert.strictEqual(r.status, 'saved');
  assert.strictEqual(fs.peek('versions/v.json').meta.notes.value, 'hello');
  assert.deepStrictEqual(auth.calls.map((c) => c.fn), ['check', 'finalize']);
  const check = auth.calls[0].req;
  assert.strictEqual(check.op, 'save');
  assert.strictEqual(check.path, 'versions/v.json');
  assert.strictEqual(check.actor, DANA);
  assert.deepStrictEqual(Object.keys(check.dirty), ['meta.notes']);
  assert.strictEqual(check.fresh.meta.notes.value, '', 'check sees the freshly read document, not the merge');
  assert.strictEqual(auth.calls[1].req.merged.meta.notes.value, 'hello', 'finalize sees the merged document');
  assert.strictEqual(typeof check.io.readJson, 'function');
  assert.strictEqual(typeof check.io.list, 'function');
});

test('save with a denying check writes nothing and returns forbidden with the verdict details; dirty is untouched', async () => {
  const auth = scripted({ check: () => DENY });
  const { fs, store, dirty } = setupVersion(auth);
  const before = fs.writeCount;
  const r = await store.save('versions/v.json', { base: makeVersionDoc(), dirty, actor: DANA });
  assert.strictEqual(r.status, 'forbidden');
  assert.strictEqual(r.reason, 'forbidden');
  assert.strictEqual(r.denied[0].path, 'meta.notes');
  assert.strictEqual(r.error, 'nope');
  assert.strictEqual(fs.writeCount, before);
  assert.deepStrictEqual(Object.keys(dirty), ['meta.notes']);
});

test('save with a denying finalize (lockout) writes nothing', async () => {
  const auth = scripted({ finalize: () => ({ ok: false, reason: 'lockout', denied: [], error: 'last holder' }) });
  const { fs, store, dirty } = setupVersion(auth);
  const before = fs.writeCount;
  const r = await store.save('versions/v.json', { base: makeVersionDoc(), dirty, actor: DANA });
  assert.strictEqual(r.status, 'forbidden');
  assert.strictEqual(r.reason, 'lockout');
  assert.strictEqual(fs.writeCount, before);
});

test('check runs again on every retry attempt, each time against a fresh read', async () => {
  const auth = scripted();
  const { fs, store, dirty } = setupVersion(auth);
  let injected = false;
  fs.hooks.afterWrite = async (path) => {
    if (injected || path !== 'versions/v.json') return;
    injected = true; // another client overwrites the file right after our first write, so verification fails and save retries
    const other = fs.peek(path);
    other.meta.notes = E.newElement({ value: 'other' }, DANA, T0);
    other.meta.notes.rev = 5;
    fs.put(path, JSON.stringify(other));
  };
  const r = await store.save('versions/v.json', { base: makeVersionDoc(), dirty, actor: DANA });
  assert.strictEqual(r.status === 'saved' || r.status === 'conflicts', true);
  assert.ok(auth.calls.filter((c) => c.fn === 'check').length >= 2);
});

test('createDocument asks the authorizer, writes only when allowed, and never asks when the file already exists', async () => {
  const fs = createFakeFs();
  const auth = scripted({ check: (req) => (req.path === 'versions/no.json' ? DENY : null) });
  const store = createStorage(fs, { authorizer: auth });
  const denied = await store.createDocument('versions/no.json', makeVersionDoc(), { actor: DANA });
  assert.strictEqual(denied.status, 'forbidden');
  assert.strictEqual(await fs.exists('versions/no.json'), false);
  const ok = await store.createDocument('versions/yes.json', makeVersionDoc(), { actor: DANA });
  assert.strictEqual(ok.status, 'created');
  const callsBefore = auth.calls.length;
  assert.strictEqual((await store.createDocument('versions/yes.json', makeVersionDoc(), { actor: DANA })).status, 'exists');
  assert.strictEqual(auth.calls.length, callsBefore);
  const req = auth.calls[0].req;
  assert.strictEqual(req.op, 'create');
  assert.strictEqual(req.doc.id, 'ver_test0001');
  assert.strictEqual(req.actor, DANA);
});

test('writeVerified and remove are authorized: denial writes/removes nothing', async () => {
  const fs = createFakeFs();
  fs.put('versions/v.json', JSON.stringify(makeVersionDoc()));
  const auth = scripted({ check: () => DENY });
  const store = createStorage(fs, { authorizer: auth });
  const w = await store.writeVerified('versions/v.json', Object.assign(makeVersionDoc(), { id: 'ver_other001' }), { actor: DANA });
  assert.strictEqual(w.ok, false);
  assert.strictEqual(w.status, 'forbidden');
  assert.strictEqual(fs.peek('versions/v.json').id, 'ver_test0001');
  await assert.rejects(() => store.remove('versions/v.json', { actor: DANA }), (e) => e.name === 'ForbiddenError' && e.verdict.reason === 'forbidden');
  assert.strictEqual(await fs.exists('versions/v.json'), true);
  assert.deepStrictEqual(auth.calls.map((c) => c.req.op), ['write', 'remove']);
  assert.strictEqual(auth.calls[1].req.doc.id, 'ver_test0001', 'remove is shown the document about to be deleted');
});

test('remove of a missing file still rejects with NotFound (authorizer not consulted for a file that is not there)', async () => {
  const auth = scripted({ check: () => DENY });
  const store = createStorage(createFakeFs(), { authorizer: auth });
  await assert.rejects(() => store.remove('versions/gone.json', { actor: DANA }), (e) => store.isNotFound(e));
});

test('without an authorizer, writeVerified/createDocument/remove behave exactly as before', async () => {
  const fs = createFakeFs();
  const store = createStorage(fs);
  assert.strictEqual((await store.createDocument('versions/a.json', makeVersionDoc())).status, 'created');
  assert.strictEqual((await store.writeVerified('versions/a.json', makeVersionDoc())).ok, true);
  await store.remove('versions/a.json');
  assert.strictEqual(await fs.exists('versions/a.json'), false);
});

test('migrate upgrades users v1 to v2 once and reports current the second time', async () => {
  const fs = createFakeFs();
  const store = createStorage(fs);
  fs.put('config/users.json', JSON.stringify({ schemaVersion: 1, users: { usr_a: el({ name: 'x', roles: ['qa'] }) } }));
  assert.deepStrictEqual(await store.migrate('config/users.json'), { status: 'migrated' });
  const doc = fs.peek('config/users.json');
  assert.strictEqual(doc.schemaVersion, 2);
  assert.deepStrictEqual(doc.users.usr_a.positions, ['qa']);
  const writes = fs.writeCount;
  assert.deepStrictEqual(await store.migrate('config/users.json'), { status: 'current' });
  assert.strictEqual(fs.writeCount, writes, 'nothing written the second time');
});

test('migrate reports missing, corrupt and write failure, and never touches other files', async () => {
  const fs = createFakeFs();
  const store = createStorage(fs);
  assert.strictEqual((await store.migrate('config/settings.json')).status, 'missing');
  fs.put('config/settings.json', '{broken');
  assert.strictEqual((await store.migrate('config/settings.json')).status, 'corrupt');
  assert.strictEqual(fs.files.get('config/settings.json').text, '{broken');
  fs.put('config/users.json', JSON.stringify({ schemaVersion: 1, users: {} }));
  fs.hooks.failWrite = () => true;
  const r = await store.migrate('config/users.json');
  assert.strictEqual(r.status, 'failed');
  fs.hooks.failWrite = null;
  fs.put('versions/v.json', JSON.stringify(makeVersionDoc()));
  assert.strictEqual((await store.migrate('versions/v.json')).status, 'current');
});

test('migrate is not subject to the authorizer (a fixed upgrade, never caller-supplied)', async () => {
  const fs = createFakeFs();
  const auth = scripted({ check: () => DENY });
  const store = createStorage(fs, { authorizer: auth });
  fs.put('config/users.json', JSON.stringify({ schemaVersion: 1, users: {} }));
  assert.strictEqual((await store.migrate('config/users.json')).status, 'migrated');
  assert.strictEqual(auth.calls.length, 0);
});
