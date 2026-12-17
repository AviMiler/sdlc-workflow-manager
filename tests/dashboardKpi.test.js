// Tests for the dashboard KPI tiles logic in js/model/dashboard.js: kpiCounts, matchesKpi and the "kpi" filter key (SPEC §5.7).
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const D = require('../js/model/dashboard.js');

const NOW = new Date(2026, 11, 20, 12, 0, 0); // local noon, 2026-12-20
const ref = { stageId: 's', itemId: 'i', label: 'x' };

// hand-built rows (the shape versions.summarize + buildDashboard produce)
const R = [
  { id: 'a', status: 'development', plannedRelease: '2026-12-24', blockedItems: [], overdueStages: [], pastDue: false },
  { id: 'b', status: 'testing', plannedRelease: '2027-02-01', blockedItems: [ref], overdueStages: [], pastDue: false },
  { id: 'c', status: 'planning', plannedRelease: '2026-12-10', blockedItems: [], overdueStages: [], pastDue: true },
  { id: 'd', status: 'ready', plannedRelease: '2026-12-27', blockedItems: [], overdueStages: [ref], pastDue: false },
  { id: 'e', status: 'released', plannedRelease: '2026-12-22', blockedItems: [ref], overdueStages: [ref], pastDue: false },
  { id: 'f', status: 'cancelled', plannedRelease: '', blockedItems: [], overdueStages: [], pastDue: false },
  { id: 'g', status: 'on_hold', plannedRelease: '2026-12-20', blockedItems: [], overdueStages: [], pastDue: false },
  { id: 'h', status: 'testing', plannedRelease: '2026-12-28', blockedItems: [], overdueStages: [], pastDue: false }
];
const ids = (rows) => rows.map((r) => r.id).join('');

test('kpiCounts: counts active, blocked, overdue and releasing-within-7-days versions', () => {
  assert.deepStrictEqual(D.kpiCounts(R, NOW), { active: 6, blocked: 1, overdue: 2, soon: 3 });
});

test('kpiCounts: empty or missing list gives zeros', () => {
  const zero = { active: 0, blocked: 0, overdue: 0, soon: 0 };
  assert.deepStrictEqual(D.kpiCounts([], NOW), zero);
  assert.deepStrictEqual(D.kpiCounts(null, NOW), zero);
});

test('matchesKpi: released and cancelled versions never count as blocked, overdue or releasing soon', () => {
  ['active', 'blocked', 'overdue', 'soon'].forEach((k) => assert.strictEqual(D.matchesKpi(R[4], k, NOW), false, k));
});

test('matchesKpi: "soon" is today through today+7 inclusive; yesterday, +8 days and no date are out', () => {
  const row = (d) => ({ status: 'development', plannedRelease: d, blockedItems: [], overdueStages: [] });
  assert.strictEqual(D.matchesKpi(row('2026-12-20'), 'soon', NOW), true);
  assert.strictEqual(D.matchesKpi(row('2026-12-27'), 'soon', NOW), true);
  assert.strictEqual(D.matchesKpi(row('2026-12-28'), 'soon', NOW), false);
  assert.strictEqual(D.matchesKpi(row('2026-12-19'), 'soon', NOW), false);
  assert.strictEqual(D.matchesKpi(row(''), 'soon', NOW), false);
});

test('matchesKpi: an unknown key matches nothing; rows missing item lists do not throw', () => {
  assert.strictEqual(D.matchesKpi(R[0], 'bogus', NOW), false);
  assert.strictEqual(D.matchesKpi({ status: 'development' }, 'blocked', NOW), false);
  assert.strictEqual(D.matchesKpi({ status: 'development' }, 'overdue', NOW), false);
});

test('filterRows: the kpi key narrows rows to the tile and combines with other filters', () => {
  assert.strictEqual(ids(D.filterRows(R, { kpi: 'active' }, NOW)), 'abcdgh');
  assert.strictEqual(ids(D.filterRows(R, { kpi: 'testing' }, NOW)), 'abcdefgh', 'the testing tile is gone: an unknown kpi is dropped');
  assert.strictEqual(ids(D.filterRows(R, { kpi: 'blocked' }, NOW)), 'b');
  assert.strictEqual(ids(D.filterRows(R, { kpi: 'overdue' }, NOW)), 'cd');
  assert.strictEqual(ids(D.filterRows(R, { kpi: 'soon' }, NOW)), 'adg');
  assert.strictEqual(ids(D.filterRows(R, { kpi: 'soon', status: 'on_hold' }, NOW)), 'g');
  assert.strictEqual(ids(D.filterRows(R, { kpi: 'soon', status: 'active' }, NOW)), 'ad');
});

test('parseFilters: a stored kpi survives the round trip, an unknown one is dropped', () => {
  assert.strictEqual(D.parseFilters(D.serializeFilters({ kpi: 'blocked' })).kpi, 'blocked');
  assert.strictEqual(D.parseFilters('{"kpi":"everything"}').kpi, '');
  assert.strictEqual(ids(D.filterRows(R, { kpi: 'everything' }, NOW)), 'abcdefgh');
});
