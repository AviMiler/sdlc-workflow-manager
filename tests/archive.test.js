// Tests for js/model/archive.js: eligibility by meta.status.at, idempotent move to archive/<YYYY>/, restore, listing.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const A = require('../js/model/archive.js');
const E = require('../js/core/elements.js');
const { createStorage } = require('../js/core/storage.js');
const { createFakeFs } = require('./helpers/fakeFs.js');
const { DANA, YOSI, T0, makeVersionDoc } = require('./helpers/fixtures.js');

const NOW = '2026-12-31T12:00:00.000Z';
const daysAgo = (n) => new Date(Date.parse(NOW) - n * 86400000).toISOString();

function docWithStatus(status, at) {
  const d = makeVersionDoc();
  d.meta.status = E.applyChange(d.meta.status, { value: status }, DANA, at, '');
  return d;
}
function setup(doc, file) {
  const fs = createFakeFs();
  const store = createStorage(fs);
  fs.put('versions/' + (file || 'a.json'), JSON.stringify(doc));
  return { fs, store };
}
const opts = { now: NOW, days: 30 };

test('eligible: released or cancelled for more than the configured days, measured from meta.status.at', () => {
  assert.strictEqual(A.isArchiveEligible(docWithStatus('released', daysAgo(31)), NOW, 30), true);
  assert.strictEqual(A.isArchiveEligible(docWithStatus('cancelled', daysAgo(45)), NOW, 30), true);
  assert.strictEqual(A.isArchiveEligible(docWithStatus('released', daysAgo(29)), NOW, 30), false);
  assert.strictEqual(A.isArchiveEligible(docWithStatus('released', daysAgo(30)), NOW, 30), false);
  assert.strictEqual(A.isArchiveEligible(docWithStatus('released', daysAgo(10)), NOW, 7), true);
});

test('not eligible: any active status however old', () => {
  ['planning', 'development', 'testing', 'ready', 'on_hold'].forEach((s) => {
    assert.strictEqual(A.isArchiveEligible(docWithStatus(s, daysAgo(400)), NOW, 30), false, s);
  });
});

test('age uses the status change time, not plannedRelease or creation', () => {
  const d = docWithStatus('released', daysAgo(2));
  d.meta.plannedRelease = E.applyChange(d.meta.plannedRelease, { value: '2020-01-01' }, DANA, T0, '');
  assert.strictEqual(A.isArchiveEligible(d, NOW, 30), false);
});

test('archivePathFor puts the file under archive/<local year of the status change>/ (instants built from local dates, so it holds in every timezone)', () => {
  assert.strictEqual(A.archivePathFor('a.json', docWithStatus('released', new Date(2026, 2, 5, 12, 0).toISOString())), 'archive/2026/a.json');
  assert.strictEqual(A.archivePathFor('a.json', docWithStatus('released', new Date(2025, 11, 31, 23, 30).toISOString())), 'archive/2025/a.json');
  assert.strictEqual(A.archivePathFor('a.json', docWithStatus('released', new Date(2026, 0, 1, 0, 30).toISOString())), 'archive/2026/a.json');
});

test('archiveVersion copies, verifies, then removes from versions/', async () => {
  const doc = docWithStatus('released', daysAgo(40));
  const { fs, store } = setup(doc);
  const r = await A.archiveVersion(store, 'a.json', opts);
  assert.strictEqual(r.status, 'archived');
  const year = new Date(daysAgo(40)).getFullYear();
  assert.strictEqual(r.path, 'archive/' + year + '/a.json');
  assert.deepStrictEqual(fs.peek(r.path), doc);
  assert.strictEqual(fs.files.has('versions/a.json'), false);
});

test('archiveVersion leaves a non-eligible version alone', async () => {
  const { fs, store } = setup(docWithStatus('released', daysAgo(5)));
  const r = await A.archiveVersion(store, 'a.json', opts);
  assert.strictEqual(r.status, 'not-eligible');
  assert.strictEqual(fs.files.has('versions/a.json'), true);
  assert.strictEqual(fs.writeCount, 0);
});

test('archiveVersion is idempotent: a second run finds the file gone', async () => {
  const { store } = setup(docWithStatus('released', daysAgo(40)));
  await A.archiveVersion(store, 'a.json', opts);
  assert.strictEqual((await A.archiveVersion(store, 'a.json', opts)).status, 'gone');
});

test('two clients archiving the same file at once both finish cleanly and one archive copy exists', async () => {
  const doc = docWithStatus('cancelled', daysAgo(40));
  const { fs, store } = setup(doc);
  const results = await Promise.all([A.archiveVersion(store, 'a.json', opts), A.archiveVersion(store, 'a.json', opts)]);
  results.forEach((r) => assert.ok(['archived', 'gone'].includes(r.status), r.status));
  const archived = Array.from(fs.files.keys()).filter((k) => k.startsWith('archive/'));
  assert.strictEqual(archived.length, 1);
  assert.deepStrictEqual(fs.peek(archived[0]), doc);
  assert.strictEqual(fs.files.has('versions/a.json'), false);
});

test('an archive copy left by an interrupted run is accepted and the source is then removed', async () => {
  const doc = docWithStatus('released', daysAgo(40));
  const { fs, store } = setup(doc);
  const path = A.archivePathFor('a.json', doc);
  fs.put(path, JSON.stringify(doc));
  const writes = fs.writeCount;
  const r = await A.archiveVersion(store, 'a.json', opts);
  assert.strictEqual(r.status, 'archived');
  assert.strictEqual(fs.writeCount, writes);
  assert.strictEqual(fs.files.has('versions/a.json'), false);
});

test('if the archive copy cannot be verified the source stays where it is', async () => {
  const doc = docWithStatus('released', daysAgo(40));
  const { fs, store } = setup(doc);
  fs.hooks.afterWrite = async (p) => { if (p.startsWith('archive/')) fs.put(p, '{"schemaVersion":1,"truncated":'); };
  const r = await A.archiveVersion(store, 'a.json', opts);
  assert.strictEqual(r.status, 'error');
  assert.ok(r.error);
  assert.strictEqual(fs.files.has('versions/a.json'), true);
});

test('a source removed by someone else during the move is treated as success (NotFound ignored)', async () => {
  const doc = docWithStatus('released', daysAgo(40));
  const { fs, store } = setup(doc);
  fs.hooks.beforeRead = async (p) => { if (p.startsWith('archive/')) fs.files.delete('versions/a.json'); };
  const r = await A.archiveVersion(store, 'a.json', opts);
  assert.strictEqual(r.status, 'archived');
});

test('corrupt or newer-schema files are never moved', async () => {
  const { fs, store } = setup(docWithStatus('released', daysAgo(40)));
  fs.put('versions/bad.json', '{"schemaVersion":1,');
  fs.put('versions/new.json', JSON.stringify(Object.assign(docWithStatus('released', daysAgo(40)), { schemaVersion: 4 })));
  assert.strictEqual((await A.archiveVersion(store, 'bad.json', opts)).status, 'corrupt');
  assert.strictEqual((await A.archiveVersion(store, 'new.json', opts)).status, 'unsupported');
  assert.strictEqual(fs.files.has('versions/bad.json') && fs.files.has('versions/new.json'), true);
  assert.strictEqual(Array.from(fs.files.keys()).filter((k) => k.startsWith('archive/')).length, 0);
});

test('sweep archives every eligible loaded version and reports the rest', async () => {
  const fs = createFakeFs();
  const store = createStorage(fs);
  fs.put('versions/old1.json', JSON.stringify(docWithStatus('released', daysAgo(50))));
  fs.put('versions/old2.json', JSON.stringify(docWithStatus('cancelled', daysAgo(60))));
  fs.put('versions/fresh.json', JSON.stringify(docWithStatus('released', daysAgo(3))));
  fs.put('versions/active.json', JSON.stringify(docWithStatus('testing', daysAgo(90))));
  fs.put('versions/bad.json', '{broken');
  const { entries } = await store.loadVersions();
  const res = await A.sweep(store, entries, opts);
  assert.deepStrictEqual(res.archived.sort(), ['old1.json', 'old2.json']);
  assert.deepStrictEqual(res.errors, []);
  assert.deepStrictEqual(Array.from(fs.files.keys()).filter((k) => k.startsWith('versions/')).sort(), ['versions/active.json', 'versions/bad.json', 'versions/fresh.json']);
});

test('listArchive reads every year folder', async () => {
  const fs = createFakeFs();
  const store = createStorage(fs);
  fs.put('archive/2025/a.json', JSON.stringify(makeVersionDoc()));
  fs.put('archive/2026/b.json', JSON.stringify(makeVersionDoc()));
  fs.put('archive/2026/bad.json', '{x');
  const { entries } = await A.listArchive(store);
  assert.deepStrictEqual(entries.map((e) => e.path).sort(), ['archive/2025/a.json', 'archive/2026/b.json', 'archive/2026/bad.json']);
  assert.strictEqual(entries.find((e) => e.file === 'bad.json').state, 'corrupt');
  assert.strictEqual(entries.find((e) => e.file === 'a.json').year, '2025');
});

test('restore of a version that would be re-archived at once asks for a new status first', async () => {
  const doc = docWithStatus('released', daysAgo(40));
  const fs = createFakeFs();
  const store = createStorage(fs);
  fs.put('archive/2026/a.json', JSON.stringify(doc));
  const r = await A.restoreVersion(store, 'archive/2026/a.json', { now: NOW, days: 30, actor: YOSI });
  assert.strictEqual(r.status, 'needs-status');
  assert.strictEqual(fs.files.has('versions/a.json'), false);
  assert.strictEqual(fs.files.has('archive/2026/a.json'), true);
});

test('restore with a new status moves the file back, records the status change, and removes the archive copy', async () => {
  const doc = docWithStatus('released', daysAgo(40));
  const fs = createFakeFs();
  const store = createStorage(fs);
  fs.put('archive/2026/a.json', JSON.stringify(doc));
  const r = await A.restoreVersion(store, 'archive/2026/a.json', { now: NOW, days: 30, actor: YOSI, status: 'on_hold' });
  assert.strictEqual(r.status, 'restored');
  const back = fs.peek('versions/a.json');
  assert.strictEqual(back.meta.status.value, 'on_hold');
  assert.strictEqual(back.meta.status.rev, doc.meta.status.rev + 1);
  assert.deepStrictEqual(back.meta.status.by, YOSI);
  assert.strictEqual(back.meta.status.at, NOW);
  assert.strictEqual(back.meta.status.history[0].value.value, 'released');
  assert.strictEqual(fs.files.has('archive/2026/a.json'), false);
  assert.strictEqual(A.isArchiveEligible(back, NOW, 30), false);
});

test('restore of an archived version that is not eligible needs no status and does not overwrite a different live file', async () => {
  const doc = docWithStatus('released', daysAgo(5));
  const fs = createFakeFs();
  const store = createStorage(fs);
  fs.put('archive/2026/a.json', JSON.stringify(doc));
  fs.put('versions/a.json', JSON.stringify(Object.assign(makeVersionDoc(), { id: 'ver_other000' })));
  assert.strictEqual((await A.restoreVersion(store, 'archive/2026/a.json', { now: NOW, days: 30, actor: YOSI })).status, 'exists');
  await fs.remove('versions/a.json');
  assert.strictEqual((await A.restoreVersion(store, 'archive/2026/a.json', { now: NOW, days: 30, actor: YOSI })).status, 'restored');
  assert.strictEqual(fs.peek('versions/a.json').meta.status.rev, doc.meta.status.rev);
});

test('restore of a missing archive file reports missing', async () => {
  const store = createStorage(createFakeFs());
  assert.strictEqual((await A.restoreVersion(store, 'archive/2026/none.json', { now: NOW, days: 30, actor: YOSI })).status, 'missing');
});

test('archiveVersion aborts and keeps the source when it changed after the copy was verified', async () => {
  const doc = docWithStatus('released', daysAgo(40));
  const { fs, store } = setup(doc);
  const edited = JSON.parse(JSON.stringify(doc));
  edited.meta.notes = E.applyChange(edited.meta.notes, { value: 'edited meanwhile' }, YOSI, NOW, '');
  let swapped = false;
  fs.hooks.afterWrite = async (p) => { if (p.startsWith('archive/') && !swapped) { swapped = true; fs.put('versions/a.json', JSON.stringify(edited)); } };
  const r = await A.archiveVersion(store, 'a.json', opts);
  assert.strictEqual(r.status, 'changed');
  assert.deepStrictEqual(fs.peek('versions/a.json'), edited);
});

test('archiveVersion re-reads the source right before removing it, so an unchanged source is still archived', async () => {
  const doc = docWithStatus('released', daysAgo(40));
  const { fs, store } = setup(doc);
  let sourceReads = 0;
  fs.hooks.beforeRead = async (p) => { if (p === 'versions/a.json') sourceReads++; };
  const r = await A.archiveVersion(store, 'a.json', opts);
  assert.strictEqual(r.status, 'archived');
  assert.strictEqual(sourceReads, 2);
  assert.strictEqual(fs.files.has('versions/a.json'), false);
});
