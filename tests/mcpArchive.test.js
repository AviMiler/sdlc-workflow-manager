// A version restored by the MCP server's restore_archived_version agrees with the page (docs/MCP_STAGE8_PLAN.md §4): the golden files server/tests/parity/mcp-golden/versions/sample-archive-copy.json (a cancelled version in the archive, its copy carrying a component snapshot) and sample-restored-version.json (what the tool wrote to versions/; both written by the C# GoldenArchiveTests) classify ok, the copy is old enough to be archived again at once (so a status is needed), the page's own archive.restoreVersion produces exactly the live document the tool wrote and removes the archive copy, and the restored file is active, no longer eligible for the archive and carries no snapshot.
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('./helpers/harness.js');
const SCHEMA = require('../js/core/schema.js');
const C = require('../js/model/compute.js');
const A = require('../js/model/archive.js');
const E = require('../js/core/elements.js');
const { DANA, T0 } = require('./helpers/fixtures.js');

const DIR = path.join(__dirname, '..', 'server', 'tests', 'parity', 'mcp-golden', 'versions');
const copyText = fs.readFileSync(path.join(DIR, 'sample-archive-copy.json'), 'utf8');
const liveText = fs.readFileSync(path.join(DIR, 'sample-restored-version.json'), 'utf8');
const DAYS = 30;

/** An in-memory store holding the archive copy; records what restoreVersion writes and removes. */
function store(archivePath) {
  const writes = [];
  const removes = [];
  return {
    writes,
    removes,
    readJson: async (p) => (p === archivePath ? { state: 'ok', doc: JSON.parse(copyText) } : { state: 'missing' }),
    writeVerified: async (p, doc) => { writes.push({ path: p, doc }); return { ok: true }; },
    remove: async (p) => { removes.push(p); },
    isNotFound: () => false
  };
}

test('mcp archive: both golden files classify ok, the copy is cancelled with a snapshot, the restored file is active without one', () => {
  assert.strictEqual(SCHEMA.classify(copyText, SCHEMA.maxVersionFor('archive/2026/x.json')).state, 'ok');
  assert.strictEqual(SCHEMA.classify(liveText, SCHEMA.maxVersionFor('versions/x.json')).state, 'ok');
  const copy = JSON.parse(copyText);
  const live = JSON.parse(liveText);
  assert.strictEqual(copy.meta.status.value, 'cancelled');
  assert.ok(copy.componentSnapshot, 'the archive copy keeps the library snapshot');
  assert.strictEqual(live.componentSnapshot, undefined);
  assert.strictEqual(C.lifecycleOf(live.meta.status.value), 'active');
  assert.strictEqual(live.meta.status.note, 'שוחזר מהארכיון');
  assert.strictEqual(live.meta.status.at, T0);
  assert.deepStrictEqual(live.meta.status.history.map((h) => h.value.value), ['cancelled']);
});

test('mcp archive: the copy would be archived again at once, the restored file would not', () => {
  const copy = JSON.parse(copyText);
  const live = JSON.parse(liveText);
  assert.strictEqual(A.isArchiveEligible(copy, T0, DAYS), true);
  assert.strictEqual(A.isArchiveEligible(live, T0, DAYS), false);
});

test('mcp archive: the page restores the copy to the same live document the tool wrote', async () => {
  const archivePath = 'archive/2026/' + 'prd_aaaa0001__9.0__x.json';
  const s = store(archivePath);
  const r = await A.restoreVersion(s, archivePath, { now: T0, days: DAYS, actor: DANA, status: C.ACTIVE_VALUE });
  assert.strictEqual(r.status, 'restored');
  assert.strictEqual(s.writes.length, 1);
  assert.strictEqual(s.writes[0].path, 'versions/prd_aaaa0001__9.0__x.json');
  assert.ok(E.contentEquals(s.writes[0].doc, JSON.parse(liveText)), 'the page and the tool restore to the same document');
  assert.deepStrictEqual(s.removes, [archivePath]);
  const again = await A.restoreVersion(store(archivePath), archivePath, { now: T0, days: DAYS, actor: DANA });
  assert.strictEqual(again.status, 'needs-status', 'without a status the page asks for one, as the tool does');
});
