// Tests for js/core/storage.js: reading/classifying files, the save algorithm (merge, conflicts, retry, verify), dir loading.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { createFakeFs } = require('./helpers/fakeFs.js');
const { createStorage } = require('../js/core/storage.js');
const E = require('../js/core/elements.js');
const P = require('../js/core/paths.js');
const { DANA, YOSI, T0, T1, T2, makeVersionDoc } = require('./helpers/fixtures.js');

const PATH = 'versions/p__4.2__abcd.json';
let tick = 0;
const clockFor = () => () => new Date(Date.parse(T2) + ++tick * 1000).toISOString();

function setup(doc) {
  const fs = createFakeFs();
  fs.put(PATH, JSON.stringify(doc || makeVersionDoc()));
  const store = createStorage(fs, { now: clockFor() });
  return { fs, store };
}

const statusDirty = (value, note) => ({ 'meta.status': { baseRev: 1, newContent: { value }, note: note || '' } });

test('readJson returns ok/missing/corrupt/newer states', async () => {
  const { fs, store } = setup();
  assert.strictEqual((await store.readJson(PATH)).state, 'ok');
  assert.strictEqual((await store.readJson('versions/none.json')).state, 'missing');
  fs.put('versions/bad.json', '{"schemaVersion":1,');
  const bad = await store.readJson('versions/bad.json');
  assert.strictEqual(bad.state, 'corrupt');
  assert.ok(bad.error);
  fs.put('versions/new.json', JSON.stringify({ schemaVersion: 9, id: 'ver_n' }));
  assert.strictEqual((await store.readJson('versions/new.json')).state, 'newer');
});

test('save applies dirty elements, writes, verifies and returns the saved doc', async () => {
  const { fs, store } = setup();
  const base = makeVersionDoc();
  const r = await store.save(PATH, { base, dirty: statusDirty('testing', 'go'), actor: DANA });
  assert.strictEqual(r.status, 'saved');
  assert.strictEqual(r.attempts, 1);
  const onDisk = fs.peek(PATH);
  assert.strictEqual(onDisk.meta.status.value, 'testing');
  assert.strictEqual(onDisk.meta.status.rev, 2);
  assert.strictEqual(onDisk.meta.status.by.id, DANA.id);
  assert.deepStrictEqual(r.doc, onDisk);
});

test('save with nothing dirty writes nothing', async () => {
  const { fs, store } = setup();
  const r = await store.save(PATH, { base: makeVersionDoc(), dirty: {}, actor: DANA });
  assert.strictEqual(r.status, 'saved');
  assert.strictEqual(fs.writeCount, 0);
});

test('two clients editing different elements both persist without conflict', async () => {
  const { fs, store } = setup();
  const a = makeVersionDoc();
  const b = makeVersionDoc();
  const ra = await store.save(PATH, { base: a, dirty: { 'item:itm_task0001.value': { baseRev: 1, newContent: { data: { done: true }, na: null }, note: '' } }, actor: DANA });
  const rb = await store.save(PATH, { base: b, dirty: { 'item:itm_text0001.value': { baseRev: 1, newContent: { data: { text: 'main' }, na: null }, note: '' } }, actor: YOSI });
  assert.strictEqual(ra.status, 'saved');
  assert.strictEqual(rb.status, 'saved');
  const onDisk = fs.peek(PATH);
  assert.strictEqual(P.getAt(onDisk, 'item:itm_task0001.value').data.done, true);
  assert.strictEqual(P.getAt(onDisk, 'item:itm_text0001.value').data.text, 'main');
});

test('same element edited by both: second saver gets a conflict and nothing is written', async () => {
  const { fs, store } = setup();
  await store.save(PATH, { base: makeVersionDoc(), dirty: statusDirty('testing', 'QA started'), actor: DANA });
  const before = fs.files.get(PATH).text;
  const writes = fs.writeCount;
  const r = await store.save(PATH, { base: makeVersionDoc(), dirty: statusDirty('ready', ''), actor: YOSI });
  assert.strictEqual(r.status, 'conflicts');
  assert.strictEqual(r.conflicts.length, 1);
  assert.strictEqual(r.conflicts[0].by.id, DANA.id);
  assert.strictEqual(r.conflicts[0].note, 'QA started');
  assert.deepStrictEqual(r.conflicts[0].theirs, { value: 'testing' });
  assert.strictEqual(fs.files.get(PATH).text, before);
  assert.strictEqual(fs.writeCount, writes);
});

test('resolving a conflict with mine + note saves over theirs and keeps theirs in history', async () => {
  const { fs, store } = setup();
  await store.save(PATH, { base: makeVersionDoc(), dirty: statusDirty('testing', 'QA started'), actor: DANA });
  const dirty = statusDirty('ready', '');
  const first = await store.save(PATH, { base: makeVersionDoc(), dirty, actor: YOSI });
  const resolutions = { 'meta.status': { choice: 'mine', rev: first.conflicts[0].theirRev, note: 'QA finished' } };
  const r = await store.save(PATH, { base: makeVersionDoc(), dirty, actor: YOSI, resolutions });
  assert.strictEqual(r.status, 'saved');
  const el = fs.peek(PATH).meta.status;
  assert.strictEqual(el.value, 'ready');
  assert.strictEqual(el.rev, 3);
  assert.strictEqual(el.history[0].value.value, 'testing');
  assert.strictEqual(el.history[0].by.id, DANA.id);
});

test('resolving with theirs saves nothing of mine and returns the fresh doc', async () => {
  const { fs, store } = setup();
  await store.save(PATH, { base: makeVersionDoc(), dirty: statusDirty('testing', ''), actor: DANA });
  const dirty = statusDirty('ready', '');
  const resolutions = { 'meta.status': { choice: 'theirs', rev: 2 } };
  const r = await store.save(PATH, { base: makeVersionDoc(), dirty, actor: YOSI, resolutions });
  assert.strictEqual(r.status, 'saved');
  assert.deepStrictEqual(r.dropped, ['meta.status']);
  assert.strictEqual(fs.peek(PATH).meta.status.value, 'testing');
  assert.strictEqual(r.doc.meta.status.value, 'testing');
});

test('resolving with edit returns status edit and writes nothing', async () => {
  const { fs, store } = setup();
  await store.save(PATH, { base: makeVersionDoc(), dirty: statusDirty('testing', ''), actor: DANA });
  const writes = fs.writeCount;
  const r = await store.save(PATH, { base: makeVersionDoc(), dirty: statusDirty('ready', ''), actor: YOSI, resolutions: { 'meta.status': { choice: 'edit', rev: 2 } } });
  assert.strictEqual(r.status, 'edit');
  assert.deepStrictEqual(r.paths, ['meta.status']);
  assert.strictEqual(r.fresh.meta.status.value, 'testing');
  assert.strictEqual(fs.writeCount, writes);
});

test('overriding another users value asks for a note and writes nothing', async () => {
  const { fs, store } = setup();
  const r = await store.save(PATH, { base: makeVersionDoc(), dirty: { 'meta.name': { baseRev: 1, newContent: { value: 'חדש' }, note: '' } }, actor: YOSI });
  assert.strictEqual(r.status, 'needs-note');
  assert.deepStrictEqual(r.paths, ['meta.name']);
  assert.strictEqual(fs.writeCount, 0);
});

test('requireNoteOnOverride=false in the doc rules lets an override through', async () => {
  const doc = makeVersionDoc();
  doc.rules = E.applyChange(doc.rules, { releaseGate: 'warn', requireNoteOnOverride: false }, DANA, T1, '');
  const { store } = setup(doc);
  const base = JSON.parse(JSON.stringify(doc));
  const r = await store.save(PATH, { base, dirty: { 'meta.name': { baseRev: 1, newContent: { value: 'חדש' }, note: '' } }, actor: YOSI });
  assert.strictEqual(r.status, 'saved');
});

test('a lost update caught by the read-after-write verify triggers a retry that succeeds', async () => {
  const { fs, store } = setup();
  const original = fs.files.get(PATH).text;
  let clobbered = false;
  fs.hooks.afterWrite = async (path) => {
    if (!clobbered) {
      clobbered = true;
      fs.put(path, original); // another client's write lands right after ours and erases it
    }
  };
  const r = await store.save(PATH, { base: makeVersionDoc(), dirty: statusDirty('testing', ''), actor: DANA });
  assert.strictEqual(r.status, 'saved');
  assert.strictEqual(r.attempts, 2);
  assert.strictEqual(fs.peek(PATH).meta.status.value, 'testing');
});

test('three failed verifications end in a visible failure and leave dirty untouched', async () => {
  const { fs, store } = setup();
  const original = fs.files.get(PATH).text;
  fs.hooks.afterWrite = async (path) => fs.put(path, original);
  const dirty = statusDirty('testing', '');
  const snapshot = JSON.stringify(dirty);
  const r = await store.save(PATH, { base: makeVersionDoc(), dirty, actor: DANA });
  assert.strictEqual(r.status, 'failed');
  assert.strictEqual(r.attempts, 3);
  assert.ok(r.error && r.error.length > 0);
  assert.strictEqual(JSON.stringify(dirty), snapshot);
});

test('a write error is retried and finally reported, never silent', async () => {
  const { fs, store } = setup();
  fs.hooks.failWrite = () => true;
  const r = await store.save(PATH, { base: makeVersionDoc(), dirty: statusDirty('testing', ''), actor: DANA });
  assert.strictEqual(r.status, 'failed');
  assert.match(r.error, /simulated write failure/);
  fs.hooks.failWrite = null;
  const ok = await store.save(PATH, { base: makeVersionDoc(), dirty: statusDirty('testing', ''), actor: DANA });
  assert.strictEqual(ok.status, 'saved');
});

test('a corrupt file is never overwritten by save', async () => {
  const { fs, store } = setup();
  fs.put(PATH, '{"schemaVersion":1,"broken');
  const r = await store.save(PATH, { base: makeVersionDoc(), dirty: statusDirty('testing', ''), actor: DANA });
  assert.strictEqual(r.status, 'corrupt');
  assert.strictEqual(fs.files.get(PATH).text, '{"schemaVersion":1,"broken');
  assert.strictEqual(fs.writeCount, 0);
});

test('a file with a newer schemaVersion is read-only for save', async () => {
  const { fs, store } = setup();
  const newer = Object.assign(makeVersionDoc(), { schemaVersion: 2 });
  fs.put(PATH, JSON.stringify(newer));
  const r = await store.save(PATH, { base: makeVersionDoc(), dirty: statusDirty('testing', ''), actor: DANA });
  assert.strictEqual(r.status, 'readonly');
  assert.strictEqual(fs.writeCount, 0);
});

test('save on a file that disappeared (archived by someone) reports missing', async () => {
  const { fs, store } = setup();
  await fs.remove(PATH);
  const r = await store.save(PATH, { base: makeVersionDoc(), dirty: statusDirty('testing', ''), actor: DANA });
  assert.strictEqual(r.status, 'missing');
});

test('saving a template file bumps its root rev once per save', async () => {
  const fs = createFakeFs();
  const tpl = { schemaVersion: 1, id: 'tpl_x0000001', rev: 7, def: E.newElement({ name: 'a' }, DANA, T0), rules: E.newElement({ releaseGate: 'warn' }, DANA, T0), stages: [] };
  fs.put('templates/tpl_x0000001.json', JSON.stringify(tpl));
  const store = createStorage(fs, { now: clockFor() });
  const r = await store.save('templates/tpl_x0000001.json', { base: tpl, dirty: { def: { baseRev: 1, newContent: { name: 'b' }, note: '' } }, actor: DANA });
  assert.strictEqual(r.status, 'saved');
  assert.strictEqual(fs.peek('templates/tpl_x0000001.json').rev, 8);
});

test('createDocument writes a new file and refuses to overwrite an existing one', async () => {
  const fs = createFakeFs();
  const store = createStorage(fs, { now: clockFor() });
  const doc = makeVersionDoc();
  assert.strictEqual((await store.createDocument('versions/a.json', doc)).status, 'created');
  assert.strictEqual((await store.createDocument('versions/a.json', Object.assign({}, doc, { id: 'ver_other000' }))).status, 'exists');
  assert.strictEqual(fs.peek('versions/a.json').id, 'ver_test0001');
  fs.put('versions/bad.json', '{broken');
  assert.strictEqual((await store.createDocument('versions/bad.json', doc)).status, 'exists');
});

test('writeVerified writes and confirms by re-reading', async () => {
  const fs = createFakeFs();
  const store = createStorage(fs, { now: clockFor() });
  assert.strictEqual((await store.writeVerified('archive/2026/a.json', { schemaVersion: 1, x: 1 })).ok, true);
  assert.strictEqual(fs.peek('archive/2026/a.json').x, 1);
  fs.hooks.afterWrite = async (p) => fs.put(p, '{"schemaVersion":1,"x":2}');
  const bad = await store.writeVerified('archive/2026/b.json', { schemaVersion: 1, x: 1 });
  assert.strictEqual(bad.ok, false);
});

test('loadVersions skips corrupt files with a warning entry and keeps going', async () => {
  const fs = createFakeFs();
  const store = createStorage(fs, { now: clockFor() });
  fs.put('versions/good1.json', JSON.stringify(makeVersionDoc()));
  fs.put('versions/good2.json', JSON.stringify(makeVersionDoc()));
  fs.put('versions/bad.json', '{"schemaVersion":1,');
  fs.put('versions/readme.txt', 'ignore me');
  const { entries } = await store.loadVersions();
  const byState = (s) => entries.filter((e) => e.state === s).map((e) => e.file).sort();
  assert.deepStrictEqual(byState('ok'), ['good1.json', 'good2.json']);
  assert.deepStrictEqual(byState('corrupt'), ['bad.json']);
  assert.strictEqual(entries.length, 3);
  assert.ok(entries.find((e) => e.file === 'bad.json').error);
});

test('loadVersions with a cache re-reads only changed files and drops removed ones', async () => {
  const fs = createFakeFs();
  const store = createStorage(fs, { now: clockFor() });
  for (const n of ['a', 'b', 'c']) fs.put('versions/' + n + '.json', JSON.stringify(makeVersionDoc()));
  const first = await store.loadVersions();
  let reads = 0;
  fs.hooks.beforeRead = async () => { reads++; };
  const same = await store.loadVersions(first.cache);
  assert.strictEqual(reads, 0);
  assert.strictEqual(same.entries.length, 3);
  fs.put('versions/b.json', JSON.stringify(Object.assign(makeVersionDoc(), { id: 'ver_changed1' })));
  await fs.remove('versions/c.json');
  const next = await store.loadVersions(same.cache);
  assert.strictEqual(reads, 1);
  assert.deepStrictEqual(next.entries.map((e) => e.file).sort(), ['a.json', 'b.json']);
  assert.strictEqual(next.entries.find((e) => e.file === 'b.json').doc.id, 'ver_changed1');
});

test('loadVersions on a missing directory returns an empty list', async () => {
  const store = createStorage(createFakeFs(), { now: clockFor() });
  assert.deepStrictEqual((await store.loadVersions()).entries, []);
});
