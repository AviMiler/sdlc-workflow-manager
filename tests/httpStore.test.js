// Server-mode store (js/ui/httpStore.js) over a mock fetch: request shape (POST <api>/api/<method>, JSON body, X-VT-User from the actor or the signed-in user), results passed through, error envelopes as named errors, loadDir's known/unchanged cache, and a lost connection mapped like a failed disk read/write.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const HS = require('../js/ui/httpStore.js');

/** A mock fetch: `answer(method, body, headers)` returns [status, json] or throws; every call is logged. */
function mockFetch(answer) {
  const calls = [];
  const fetch = async (url, init) => {
    const method = url.replace('http://api.test/api/', '');
    const body = JSON.parse(init.body);
    calls.push({ url, method, body, headers: init.headers, init });
    const [status, json] = await answer(method, body, init.headers);
    return { ok: status >= 200 && status < 300, status, text: async () => (typeof json === 'string' ? json : JSON.stringify(json)) };
  };
  return { fetch, calls };
}

const store = (answer, userId) => {
  const m = mockFetch(answer);
  return Object.assign(m, { s: HS.createHttpStore({ api: 'http://api.test/', fetch: m.fetch, userId: () => userId || null }) });
};
const ACTOR = { id: 'usr_dana0001', name: 'דנה' };

test('httpStore: every method POSTs JSON to <api>/api/<method>; reads carry the signed-in user when known', async () => {
  const t = store(async () => [200, { state: 'ok', doc: { a: 1 } }], 'usr_me000001');
  const r = await t.s.readJson('config/settings.json');
  assert.deepStrictEqual(r, { state: 'ok', doc: { a: 1 } });
  assert.strictEqual(t.calls[0].url, 'http://api.test/api/readJson');
  assert.strictEqual(t.calls[0].init.method, 'POST');
  assert.strictEqual(t.calls[0].headers['Content-Type'], 'application/json');
  assert.strictEqual(t.calls[0].headers['X-VT-User'], 'usr_me000001');
  assert.deepStrictEqual(t.calls[0].body, { path: 'config/settings.json' });
  const anon = store(async () => [200, { state: 'missing' }]);
  await anon.s.readJson('versions/a.json');
  assert.ok(!('X-VT-User' in anon.calls[0].headers), 'no user known: no header');
});

test('httpStore: save sends dirty, resolutions, requireNoteOnOverride and actorName (never base); the header is the actor, also before sign-in (self-registration)', async () => {
  const t = store(async () => [200, { status: 'saved', doc: { x: 1 }, applied: [], dropped: [], attempts: 1 }], null);
  const r = await t.s.save('config/users.json', { base: { big: true }, dirty: { 'user:usr_dana0001': { baseRev: 0 } }, actor: ACTOR, requireNoteOnOverride: false });
  assert.strictEqual(r.status, 'saved');
  assert.strictEqual(t.calls[0].headers['X-VT-User'], 'usr_dana0001');
  assert.deepStrictEqual(t.calls[0].body, { path: 'config/users.json', dirty: { 'user:usr_dana0001': { baseRev: 0 } }, resolutions: {}, requireNoteOnOverride: false, actorName: 'דנה' });
});

test('httpStore: save with nothing dirty returns the base without calling the server (as storage.save)', async () => {
  const t = store(async () => { throw new Error('no call expected'); });
  const base = { meta: {} };
  const r = await t.s.save('versions/a.json', { base, dirty: {}, actor: ACTOR });
  assert.deepStrictEqual(r, { status: 'saved', doc: base, applied: [], dropped: [], attempts: 0 });
  assert.strictEqual(r.doc, base);
  assert.strictEqual(t.calls.length, 0);
});

test('httpStore: results the JS store returns (conflicts, forbidden, exists, ok:false) pass through unchanged', async () => {
  const forbidden = { status: 'forbidden', reason: 'forbidden', denied: [{ path: 'meta.name', objects: ['version.meta.edit'], reason: 'forbidden' }], error: 'no' };
  const t = store(async (m) => [200, m === 'save' ? forbidden : m === 'createDocument' ? { status: 'exists' } : { ok: false, status: 'forbidden', reason: 'forbidden', denied: [], error: 'x' }]);
  assert.deepStrictEqual(await t.s.save('versions/a.json', { base: {}, dirty: { 'meta.name': {} }, actor: ACTOR }), forbidden);
  assert.deepStrictEqual(await t.s.createDocument('templates/t.json', { a: 1 }, { actor: ACTOR }), { status: 'exists' });
  assert.deepStrictEqual(t.calls[1].body, { path: 'templates/t.json', doc: { a: 1 } });
  assert.strictEqual(t.calls[1].headers['X-VT-User'], ACTOR.id);
  assert.strictEqual((await t.s.writeVerified('archive/2026/a.json', { a: 1 }, { actor: ACTOR })).status, 'forbidden');
});

test('httpStore: remove resolves undefined; a refusal rejects with ForbiddenError and its verdict, a missing file with NotFoundError', async () => {
  const verdict = { ok: false, reason: 'forbidden', denied: [], error: 'Not allowed' };
  let next = [200, {}];
  const t = store(async () => next);
  assert.strictEqual(await t.s.remove('versions/a.json', { actor: ACTOR }), undefined);
  assert.strictEqual(t.calls[0].headers['X-VT-User'], ACTOR.id);
  next = [403, { error: { name: 'ForbiddenError', message: 'Not allowed', verdict } }];
  await assert.rejects(t.s.remove('versions/a.json', { actor: ACTOR }), (e) => e.name === 'ForbiddenError' && e.message === 'Not allowed' && e.verdict.reason === 'forbidden');
  next = [404, { error: { name: 'NotFoundError', message: 'Not found: versions/b.json' } }];
  await assert.rejects(t.s.remove('versions/b.json', { actor: ACTOR }), (e) => t.s.isNotFound(e) && !e.verdict);
});

test('httpStore: other error envelopes keep their name (401, 400, 500 TypeError)', async () => {
  for (const [status, name] of [[401, 'UnauthenticatedError'], [400, 'BadRequestError'], [500, 'TypeError'], [500, 'Error']]) {
    const t = store(async () => [status, { error: { name, message: 'm' } }]);
    await assert.rejects(t.s.readJson('x'), (e) => e.name === name && e.message === 'm');
    await assert.rejects(t.s.list('archive'), (e) => e.name === name);
  }
});

test('httpStore: list and exists return the API value; a missing folder rejects NotFoundError (archive.js relies on it)', async () => {
  const t = store(async (m, b) => (m === 'exists' ? [200, b.path === 'a'] : b.dir === 'archive' ? [200, [{ name: '2026', kind: 'directory', lastModified: 0, size: 0 }]] : [404, { error: { name: 'NotFoundError', message: 'nope' } }]));
  assert.strictEqual(await t.s.exists('a'), true);
  assert.strictEqual(await t.s.exists('b'), false);
  assert.deepStrictEqual(await t.s.list('archive'), [{ name: '2026', kind: 'directory', lastModified: 0, size: 0 }]);
  await assert.rejects(t.s.list('components'), (e) => t.s.isNotFound(e));
});

test('httpStore: loadDir sends known {file:[lastModified,size]}, merges changed entries with the cached unchanged ones, sorted, and returns the next cache', async () => {
  const a = { file: 'a.json', path: 'versions/a.json', state: 'ok', doc: { n: 'a' }, lastModified: 10, size: 5 };
  const b = { file: 'b.json', path: 'versions/b.json', state: 'ok', doc: { n: 'b' }, lastModified: 20, size: 6 };
  let answer = [200, { entries: [b, a], unchanged: [] }];
  const t = store(async () => answer);
  const first = await t.s.loadVersions();
  assert.deepStrictEqual(t.calls[0].body, { dir: 'versions', known: {} });
  assert.deepStrictEqual(first.entries.map((e) => e.file), ['a.json', 'b.json']);
  const c = { file: 'c.json', path: 'versions/c.json', state: 'corrupt', error: 'bad', lastModified: 30, size: 1 };
  answer = [200, { entries: [c], unchanged: ['a.json'] }]; // b.json is gone
  const second = await t.s.loadVersions(first.cache);
  assert.deepStrictEqual(t.calls[1].body, { dir: 'versions', known: { 'a.json': [10, 5], 'b.json': [20, 6] } });
  assert.deepStrictEqual(second.entries.map((e) => e.file), ['a.json', 'c.json']);
  assert.strictEqual(second.entries[0], first.cache['a.json'], 'an unchanged file is the cached entry itself');
  assert.deepStrictEqual(Object.keys(second.cache).sort(), ['a.json', 'c.json']);
  await t.s.loadTemplates();
  assert.strictEqual(t.calls[2].body.dir, 'templates');
});

test('httpStore: a lost connection reads like an unreadable file and saves like a failed write; list/loadDir/exists/remove reject NetworkError', async () => {
  const t = store(async () => { throw new TypeError('Failed to fetch'); });
  const r = await t.s.readJson('config/settings.json');
  assert.strictEqual(r.state, 'unreadable');
  assert.match(r.error, /did not answer \(readJson\): Failed to fetch/);
  assert.strictEqual((await t.s.save('versions/a.json', { base: {}, dirty: { 'meta.x': {} }, actor: ACTOR })).status, 'failed');
  assert.strictEqual((await t.s.createDocument('templates/t.json', {}, { actor: ACTOR })).status, 'failed');
  assert.deepStrictEqual(Object.keys(await t.s.writeVerified('templates/t.json', {}, { actor: ACTOR })), ['ok', 'error']);
  assert.strictEqual((await t.s.migrate('config/users.json')).status, 'failed');
  for (const p of [t.s.list('archive'), t.s.loadDir('versions'), t.s.exists('a'), t.s.remove('a', { actor: ACTOR })]) {
    await assert.rejects(p, (e) => e.name === HS.TRANSPORT && !t.s.isNotFound(e));
  }
});

test('httpStore: an answer that is not the API (HTML error page, bad JSON, error without envelope) counts as a lost connection', async () => {
  for (const ans of [[502, '<html>bad gateway</html>'], [200, 'not json'], [500, { message: 'no envelope' }]]) {
    const t = store(async () => ans);
    assert.strictEqual((await t.s.readJson('x')).state, 'unreadable');
    await assert.rejects(t.s.list('versions'), (e) => e.name === HS.TRANSPORT);
  }
});
