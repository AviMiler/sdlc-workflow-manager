// Archive restore parity fixture generator (docs/MCP_STAGE8_PLAN.md §4): runs archive.isArchiveEligible over statuses, status dates (ISO forms, boundaries, empty) and day counts, and archive.restoreVersion over archive copies (old and recent, released and cancelled, with component snapshot, with history) against a recording in-memory store (live file missing / identical / different / corrupt / newer / unreadable) with and without a new status; writes input + JS result to server/tests/parity/archive.json. Usage: TZ=Asia/Jerusalem node tools/parity/archiveCases.js
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(ROOT, 'server', 'tests', 'parity', 'archive.json');
const A = require(path.join(ROOT, 'js/model/archive.js'));
const E = require(path.join(ROOT, 'js/core/elements.js'));
const { DANA, YOSI, T0, T1, makeVersionDoc } = require(path.join(ROOT, 'tests/helpers/fixtures.js'));

if (new Date('2026-12-19T22:30:00.000Z').getDate() !== 20) throw new Error('Run with TZ=Asia/Jerusalem (the C# tests run in that zone)');

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const NOW = '2026-11-30T09:10:00.000Z';

function capture(fn) {
  try {
    return { value: clone(fn()) };
  } catch (e) {
    return { throws: { name: e.name, message: e.message } };
  }
}

/** The sample version with the status of one variant. */
function variant(name) {
  const doc = makeVersionDoc();
  const setStatus = (value, at) => { doc.meta.status = E.newElement({ value }, YOSI, at); };
  switch (name) {
    case 'released-old': setStatus('released', '2026-01-05T08:00:00.000Z'); break;
    case 'cancelled-old': setStatus('cancelled', '2026-03-01T08:00:00.000Z'); break;
    case 'released-recent': setStatus('released', '2026-11-25T08:00:00.000Z'); break;
    case 'released-boundary': setStatus('released', '2026-10-31T09:10:00.000Z'); break;
    case 'planning-in-archive': setStatus('planning', '2026-01-05T08:00:00.000Z'); break;
    case 'released-old-snapshot': setStatus('released', '2026-01-05T08:00:00.000Z'); doc.componentSnapshot = { at: '2026-01-05T08:00:00.000Z', environments: [], components: {} }; break;
    case 'cancelled-old-history':
      setStatus('planning', '2026-01-01T08:00:00.000Z');
      doc.meta.status = E.applyChange(doc.meta.status, { value: 'on_hold' }, YOSI, '2026-02-01T08:00:00.000Z', 'hold');
      doc.meta.status = E.applyChange(doc.meta.status, { value: 'cancelled' }, YOSI, '2026-03-01T08:00:00.000Z', 'stop');
      doc.componentSnapshot = { at: '2026-03-01T08:00:00.000Z', environments: [], components: {} };
      break;
    case 'released-nodate': setStatus('released', '2026-01-05T08:00:00.000Z'); delete doc.meta.status.at; break;
    default: throw new Error(name);
  }
  return doc;
}

const VARIANTS = ['released-old', 'cancelled-old', 'released-recent', 'released-boundary', 'planning-in-archive', 'released-old-snapshot', 'cancelled-old-history', 'released-nodate'];
const docs = {};
VARIANTS.forEach((n) => { docs[n] = variant(n); });
const interned = new Map();
function intern(doc) {
  const text = JSON.stringify(doc);
  if (!interned.has(text)) { const key = 'out' + interned.size; interned.set(text, key); docs[key] = doc; }
  return { $doc: interned.get(text) };
}

function eligibleCases() {
  const out = [];
  const ats = ['2026-10-31T09:10:00.000Z', '2026-10-31T09:09:59.999Z', '2026-10-31T09:10:00.001Z', '2026-10-31', '2026-11-01', '2026-10-30T11:10:00', '2026-10-31T11:10:00', '2026-10-31T11:10:00+02:00', '2026-10-31T04:10:00-05:00',
    '2026-11-30T09:10:00.000Z', '2027-01-01T00:00:00.000Z', '2025-12-31T22:00:00.000Z', '2026-01-05T08:00:00.000Z', '', null, undefined];
  ['released', 'cancelled', 'planning', 'on_hold', 'development', undefined].forEach((value) => ats.forEach((at) => [30, 1, 0.5, 365].forEach((days) => {
    const status = { rev: 1, by: YOSI, at, note: '', history: [] };
    if (value !== undefined) status.value = value;
    if (at === undefined) delete status.at;
    const doc = { meta: { status } };
    out.push(Object.assign({ fn: 'eligible', name: String(value) + '@' + String(at) + '/' + days, doc: clone(doc), now: NOW, days }, capture(() => A.isArchiveEligible(doc, NOW, days))));
  })));
  ['2026-12-31T00:00:00.000Z', '2026-10-30T09:10:00.000Z'].forEach((now) => out.push(Object.assign({ fn: 'eligible', name: 'now ' + now, doc: { meta: { status: { value: 'released', at: '2026-10-31T09:10:00.000Z' } } }, now, days: 30 },
    capture(() => A.isArchiveEligible({ meta: { status: { value: 'released', at: '2026-10-31T09:10:00.000Z' } } }, now, 30)))));
  return out;
}

/** A recording store: the archive path reads the archive copy, the live path reads `live`. */
function recordingStore(archivePath, archiveDoc, live) {
  const writes = [];
  const removes = [];
  return {
    writes,
    removes,
    readJson: async (p) => (p === archivePath ? { state: 'ok', doc: clone(archiveDoc) } : live),
    writeVerified: async (p, doc) => { writes.push({ path: p, doc: clone(doc) }); return { ok: true }; },
    remove: async (p) => { removes.push(p); },
    isNotFound: () => false
  };
}

async function runRestore(archivePath, archiveDoc, live, status, now, days) {
  const store = recordingStore(archivePath, archiveDoc, live);
  const opts = { now, days, actor: DANA };
  if (status !== undefined) opts.status = status;
  const result = await A.restoreVersion(store, archivePath, opts);
  return { result, writes: store.writes, removes: store.removes };
}

async function restoreCases() {
  const out = [];
  const archivePath = 'archive/2026/prd_aaaa0001__9.0__ab12.json';
  for (const docName of VARIANTS) {
    for (const status of [undefined, '', 'planning', 'on_hold']) {
      // the document a restore without a live file would write: the "identical live file" and its tampered twin
      const first = await runRestore(archivePath, docs[docName], { state: 'missing' }, status, NOW, 30);
      const written = first.writes.length ? first.writes[0].doc : null;
      const lives = [
        ['missing', { state: 'missing' }],
        ['corrupt', { state: 'corrupt', error: 'bad json' }],
        ['newer', { state: 'newer' }],
        ['unreadable', { state: 'unreadable', error: 'locked' }]
      ];
      if (written) {
        lives.push(['identical', { state: 'ok', doc: written }]);
        const changed = clone(written);
        changed.meta.name = E.applyChange(changed.meta.name, { value: 'שם אחר' }, YOSI, T1, '');
        lives.push(['different', { state: 'ok', doc: changed }]);
        lives.push(['status-only-different', { state: 'ok', doc: Object.assign(clone(written), { meta: Object.assign({}, written.meta, { status: E.newElement({ value: 'on_hold' }, YOSI, T1) }) }) }]);
      }
      for (const [liveName, live] of lives) {
        const days = 30;
        const run = await runRestore(archivePath, docs[docName], live, status, NOW, days);
        const value = { status: run.result.status, path: run.result.path, writes: run.writes.map((w) => ({ path: w.path, doc: intern(w.doc) })), removes: run.removes };
        out.push({
          fn: 'restore', docName, name: 'status=' + JSON.stringify(status) + ' live=' + liveName, archivePath, status: status === undefined ? null : status, now: NOW, days,
          liveState: live.state, liveDoc: live.doc ? intern(live.doc) : null, value: clone(value)
        });
      }
    }
  }
  // a longer archive window: the recent version is not eligible, the boundary one is
  for (const docName of ['released-recent', 'released-boundary', 'released-old']) {
    for (const days of [1, 7, 90, 400]) {
      const run = await runRestore(archivePath, docs[docName], { state: 'missing' }, undefined, NOW, days);
      out.push({ fn: 'restore', docName, name: 'days=' + days, archivePath, status: null, now: NOW, days, liveState: 'missing', liveDoc: null,
        value: clone({ status: run.result.status, path: run.result.path, writes: run.writes.map((w) => ({ path: w.path, doc: intern(w.doc) })), removes: run.removes }) });
    }
  }
  return out;
}

async function main() {
  const cases = [].concat(eligibleCases(), await restoreCases());
  const head = '{"generatedBy":' + JSON.stringify('tools/parity/archiveCases.js (do not edit; re-run (TZ=Asia/Jerusalem) after any change to archive.isArchiveEligible or archive.restoreVersion)') + ',\n"docs":' + JSON.stringify(docs);
  fs.writeFileSync(OUT, head + ',\n"cases":[\n' + cases.map((c) => JSON.stringify(c)).join(',\n') + '\n]}\n');
  console.log('archive.json: ' + cases.length + ' cases, ' + Object.keys(docs).length + ' docs');
}

main().catch((e) => { console.error(e); process.exit(1); });
