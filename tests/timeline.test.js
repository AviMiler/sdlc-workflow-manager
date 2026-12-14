// Tests for js/model/timeline.js: the 7-week release timeline (window, ticks, today line, lanes per system, out-of-range markers, overlap rows and folding).
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const TL = require('../js/model/timeline.js');

const NOW = new Date(2026, 11, 10, 12, 0, 0); // 2026-12-10
const PRODUCTS = [{ id: 'p1', name: 'גבייה' }, { id: 'p2', name: 'חיוב' }];
let n = 0;
function row(over) {
  n += 1;
  return Object.assign({ id: 'ver_' + n, file: 'v' + n + '.json', productId: 'p1', productName: 'גבייה', name: 'ג' + n, versionNumber: '1.' + n, status: 'development', plannedRelease: '2026-12-20', health: 'ok' }, over || {});
}
const build = (rows, opts) => TL.build(rows, NOW, Object.assign({ products: PRODUCTS }, opts || {}));
const pillsOf = (m, i) => m.lanes[i || 0].pills;

test('window: starts a week before today, spans 7 weeks, today sits at 1/7 and the ticks are weekly', () => {
  const m = build([]);
  assert.strictEqual(m.start, '2026-12-03');
  assert.strictEqual(m.end, '2027-01-21');
  assert.ok(Math.abs(m.todayPct - 100 / 7) < 1e-9);
  assert.deepStrictEqual(m.ticks.map((t) => t.date), ['2026-12-03', '2026-12-10', '2026-12-17', '2026-12-24', '2026-12-31', '2027-01-07', '2027-01-14', '2027-01-21']);
  assert.strictEqual(m.ticks[0].pct, 0);
  assert.strictEqual(m.ticks[7].pct, 100);
  assert.strictEqual(m.ticks[1].isToday, true);
  assert.strictEqual(m.ticks[2].isToday, false);
  assert.deepStrictEqual(m.lanes, []);
});

test('a pill sits at its date: percent of the window by calendar days', () => {
  const m = build([row({ plannedRelease: '2026-12-17' }), row({ plannedRelease: '2026-12-03' }), row({ plannedRelease: '2027-01-21', productId: 'p2' })]);
  assert.strictEqual(pillsOf(m)[1].pct, (14 / 49) * 100);
  assert.strictEqual(pillsOf(m)[0].pct, 0);
  assert.strictEqual(pillsOf(m, 1)[0].pct, 100);
});

test('a pill carries what the UI needs: file, number, name, health, date and the row', () => {
  const r = row({ plannedRelease: '2026-12-12', health: 'risk' });
  const p = pillsOf(build([r]))[0];
  assert.deepStrictEqual([p.id, p.file, p.versionNumber, p.name, p.health, p.date], [r.id, r.file, r.versionNumber, r.name, 'risk', '2026-12-12']);
  assert.strictEqual(p.row, r);
  assert.strictEqual(p.rowIndex, 0);
});

test('lanes follow the settings order, one per system with an active dated version', () => {
  const m = build([row({ productId: 'p2', productName: 'חיוב' }), row({ productId: 'p1' }), row({ productId: 'p1', status: 'released', health: 'released' })]);
  assert.deepStrictEqual(m.lanes.map((l) => [l.productId, l.name, l.pills.length]), [['p1', 'גבייה', 1], ['p2', 'חיוב', 1]]);
});

test('released, cancelled and undated versions are not drawn; undated active ones are counted', () => {
  const m = build([row({ status: 'released' }), row({ status: 'cancelled' }), row({ plannedRelease: '' }), row({ plannedRelease: 'x' }), row({ status: 'on_hold', plannedRelease: '2026-12-25' })]);
  assert.strictEqual(m.undated, 2);
  assert.strictEqual(m.undatedMarks.length, 2);
  assert.ok(m.undatedMarks.every((x) => x.date === undefined || x.date === '' || x.date === 'x'));
  assert.strictEqual(m.lanes.length, 1);
  assert.strictEqual(pillsOf(m).length, 1);
  assert.strictEqual(pillsOf(m)[0].health, 'ok');
});

test('a version outside the window becomes a marker at that edge: before the start, after the end', () => {
  const m = build([row({ plannedRelease: '2026-12-02', versionNumber: 'old' }), row({ plannedRelease: '2027-01-22', versionNumber: 'far1' }), row({ plannedRelease: '2027-06-01', versionNumber: 'far2' }), row({ plannedRelease: '2026-12-20' })]);
  const lane = m.lanes[0];
  assert.deepStrictEqual(lane.before.map((p) => p.versionNumber), ['old']);
  assert.deepStrictEqual(lane.after.map((p) => p.versionNumber), ['far1', 'far2']);
  assert.strictEqual(lane.pills.length, 1);
});

test('a lane with only out-of-range versions is still shown', () => {
  const m = build([row({ plannedRelease: '2026-01-01' })]);
  assert.strictEqual(m.lanes.length, 1);
  assert.strictEqual(m.lanes[0].pills.length, 0);
  assert.strictEqual(m.lanes[0].before.length, 1);
  assert.strictEqual(m.lanes[0].rows, 1);
});

test('close pills go to different rows; far apart ones share row 0; the lane reports its row count', () => {
  const m = build([row({ plannedRelease: '2026-12-20', versionNumber: 'a' }), row({ plannedRelease: '2026-12-21', versionNumber: 'b' }), row({ plannedRelease: '2027-01-15', versionNumber: 'c' })]);
  assert.deepStrictEqual(pillsOf(m).map((p) => [p.versionNumber, p.rowIndex]), [['a', 0], ['b', 1], ['c', 0]]);
  assert.strictEqual(m.lanes[0].rows, 2);
});

test('rows are reused once there is room: the gap is MIN_GAP_PCT of the window', () => {
  const gapDays = Math.ceil((TL.MIN_GAP_PCT / 100) * 49) + 1;
  const d = (k) => new Date(Date.UTC(2026, 11, 14 + k)).toISOString().slice(0, 10);
  const m = build([row({ plannedRelease: d(0), versionNumber: 'a' }), row({ plannedRelease: d(gapDays), versionNumber: 'b' })]);
  assert.deepStrictEqual(pillsOf(m).map((p) => p.rowIndex), [0, 0]);
});

test('at most 3 rows: the pills that do not fit fold into the third-row pill as a "+N" with their numbers', () => {
  const rows = ['a', 'b', 'c', 'd', 'e'].map((v) => row({ plannedRelease: '2026-12-20', versionNumber: v }));
  const m = build(rows);
  assert.strictEqual(m.lanes[0].rows, 3);
  assert.deepStrictEqual(pillsOf(m).map((p) => [p.versionNumber, p.rowIndex]), [['a', 0], ['b', 1], ['c', 2]]);
  const last = pillsOf(m)[2];
  assert.deepStrictEqual(last.folded.map((p) => p.versionNumber), ['d', 'e']);
  assert.strictEqual(pillsOf(m)[0].folded.length, 0);
});

test('pills are placed in date order whatever the input order', () => {
  const m = build([row({ plannedRelease: '2027-01-10', versionNumber: 'z' }), row({ plannedRelease: '2026-12-12', versionNumber: 'y' })]);
  assert.deepStrictEqual(pillsOf(m).map((p) => p.versionNumber), ['y', 'z']);
});

test('works without a products list: lanes by first appearance', () => {
  const m = TL.build([row({ productId: 'q', productName: 'ש' })], NOW, {});
  assert.deepStrictEqual(m.lanes.map((l) => l.name), ['ש']);
});
