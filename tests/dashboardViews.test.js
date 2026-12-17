// Tests for the dashboard's segmented views (all / mine / needs attention / this week): view filter and its migration from the old scope, counts per view, the narrative subtitle and the grouping by system.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const D = require('../js/model/dashboard.js');
const V = require('../js/model/dashboardViews.js');

const NOW = new Date(2026, 11, 10, 12, 0, 0); // 2026-12-10
let n = 0;
/** A hand-built dashboard row (the shape versions.summarize + buildDashboard produce) with sensible "healthy, far away" defaults. */
function row(over) {
  n += 1;
  return Object.assign({
    id: 'ver_' + n, file: 'v' + n + '.json', productId: 'p1', productName: 'גבייה', name: 'גירסה ' + n, versionNumber: '1.0.' + n, status: 'development', plannedRelease: '2027-03-01',
    health: 'ok', unstaffed: 0, teamDamaged: false, teamMapDamaged: false, isMine: true, blockedItems: [], overdueStages: [], pastDue: false, tagIds: [], notes: '', listText: ''
  }, over || {});
}
const ids = (rows) => rows.map((r) => r.versionNumber).join(',');

// ---------- needsAttention / inWeek ----------

test('needsAttention: late or risk health, unstaffed positions or a damaged team; healthy, on hold and neutral ones do not', () => {
  assert.strictEqual(D.needsAttention(row({}), NOW), false);
  assert.strictEqual(D.needsAttention(row({ health: 'late' }), NOW), true);
  assert.strictEqual(D.needsAttention(row({ health: 'risk' }), NOW), true);
  assert.strictEqual(D.needsAttention(row({ unstaffed: 2 }), NOW), true);
  assert.strictEqual(D.needsAttention(row({ teamDamaged: true }), NOW), true);
  assert.strictEqual(D.needsAttention(row({ teamMapDamaged: true }), NOW), true);
  assert.strictEqual(D.needsAttention(row({ health: 'on_hold' }), NOW), false);
});

test('needsAttention never flags a released or cancelled version, whatever its numbers say', () => {
  assert.strictEqual(D.needsAttention(row({ status: 'released', health: 'released', unstaffed: 3, teamDamaged: true }), NOW), false);
  assert.strictEqual(D.needsAttention(row({ status: 'cancelled', health: 'cancelled', unstaffed: 1 }), NOW), false);
});

test('needsAttention computes the health from a row that lacks it (blocked field = risk, past date = late, on hold wins)', () => {
  const bare = (over) => Object.assign({ status: 'development', plannedRelease: '2027-03-01', blockedItems: [], overdueStages: [], pastDue: false }, over);
  assert.strictEqual(D.needsAttention(bare({ blockedItems: [{}] }), NOW), true);
  assert.strictEqual(D.needsAttention(bare({ pastDue: true }), NOW), true);
  assert.strictEqual(D.needsAttention(bare({ pastDue: true, status: 'on_hold' }), NOW), false);
  assert.strictEqual(D.needsAttention(bare({}), NOW), false);
});

test('inWeek: active versions planned from today through today+7 (8 calendar days, inclusive)', () => {
  const w = (d, st) => D.inWeek(row({ plannedRelease: d, status: st || 'development' }), NOW);
  assert.strictEqual(w('2026-12-09'), false);
  assert.strictEqual(w('2026-12-10'), true);
  assert.strictEqual(w('2026-12-17'), true);
  assert.strictEqual(w('2026-12-18'), false);
  assert.strictEqual(w('2026-12-12', 'released'), false);
  assert.strictEqual(w(''), false);
});

// ---------- view in filters ----------

test('defaultFilters has an empty view; normalizeFilters keeps a known view and drops an unknown one', () => {
  assert.strictEqual(D.defaultFilters().view, '');
  assert.deepStrictEqual(D.VIEWS, ['all', 'mine', 'attention', 'week']);
  D.VIEWS.forEach((v) => assert.strictEqual(D.parseFilters(D.serializeFilters({ view: v })).view, v));
  assert.strictEqual(D.parseFilters('{"view":"everything"}').view, '');
  assert.strictEqual(D.parseFilters('{"view":5}').view, '');
});

test('migration: a stored scope "mine" without a view becomes the view "mine", scope "all" becomes "all"; an explicit view wins and drops the scope', () => {
  assert.strictEqual(D.parseFilters('{"scope":"mine"}').view, 'mine');
  assert.strictEqual(D.parseFilters('{"scope":"all"}').view, 'all');
  const both = D.parseFilters('{"scope":"mine","view":"attention"}');
  assert.deepStrictEqual([both.view, both.scope], ['attention', '']);
  assert.strictEqual(D.parseFilters('{}').view, '');
});

test('filterRows with a view: mine keeps my rows, attention and week keep only active rows that match, all keeps everything', () => {
  const rows = [
    row({ versionNumber: 'a', isMine: false, health: 'late', pastDue: true, plannedRelease: '2026-12-01' }),
    row({ versionNumber: 'b', isMine: true, health: 'risk', plannedRelease: '2026-12-12' }),
    row({ versionNumber: 'c', isMine: true, unstaffed: 1 }),
    row({ versionNumber: 'd', status: 'released', health: 'released', plannedRelease: '2026-12-11', unstaffed: 2 }),
    row({ versionNumber: 'e', isMine: false })
  ];
  const f = (view, extra) => ids(D.filterRows(rows, Object.assign({ view }, extra || {}), NOW));
  assert.strictEqual(f('all'), 'a,b,c,d,e');
  assert.strictEqual(f(''), 'a,b,c,d,e');
  assert.strictEqual(f('mine'), 'b,c,d');
  assert.strictEqual(f('attention'), 'a,b,c');
  assert.strictEqual(f('week'), 'b');
  assert.strictEqual(f('attention', { product: 'p1', status: 'development' }), 'a,b,c');
});

test('the mine view is ignored while a text search is set (searching shows everything), the other views still apply', () => {
  const rows = [row({ versionNumber: 'a', isMine: false, name: 'שלום', health: 'late' }), row({ versionNumber: 'b', isMine: true, name: 'שלום' })];
  assert.strictEqual(ids(D.filterRows(rows, { view: 'mine', text: 'שלום' }, NOW)), 'a,b');
  assert.strictEqual(ids(D.filterRows(rows, { view: 'attention', text: 'שלום' }, NOW)), 'a');
});

test('the legacy scope filter still works on its own', () => {
  const rows = [row({ versionNumber: 'a', isMine: false }), row({ versionNumber: 'b' })];
  assert.strictEqual(ids(D.filterRows(rows, { scope: 'mine' }, NOW)), 'b');
});

// ---------- viewCounts ----------

test('viewCounts counts each view over the rows that pass every other filter, so a click shows exactly that many', () => {
  const rows = [
    row({ versionNumber: 'a', productId: 'p1', isMine: false, health: 'late' }),
    row({ versionNumber: 'b', productId: 'p1', isMine: true, plannedRelease: '2026-12-12', health: 'risk' }),
    row({ versionNumber: 'c', productId: 'p2', isMine: true }),
    row({ versionNumber: 'd', productId: 'p2', status: 'released', health: 'released', plannedRelease: '2026-12-11', isMine: true })
  ];
  assert.deepStrictEqual(D.viewCounts(rows, {}, NOW), { all: 4, mine: 3, attention: 2, week: 1 });
  const p1 = { product: 'p1', view: 'week' };
  assert.deepStrictEqual(D.viewCounts(rows, p1, NOW), { all: 2, mine: 1, attention: 2, week: 1 });
  D.VIEWS.forEach((v) => assert.strictEqual(D.viewCounts(rows, p1, NOW)[v], D.filterRows(rows, Object.assign({}, p1, { view: v }), NOW).length, v));
});

test('viewCounts honours the text search (mine then counts every match) and the legacy scope is not applied twice', () => {
  const rows = [row({ versionNumber: 'a', isMine: false, name: 'x' }), row({ versionNumber: 'b', isMine: true, name: 'x' }), row({ versionNumber: 'c', isMine: true, name: 'y' })];
  assert.deepStrictEqual(D.viewCounts(rows, { text: 'x' }, NOW), { all: 2, mine: 2, attention: 0, week: 0 });
  assert.strictEqual(D.viewCounts(rows, { scope: 'mine', view: 'all' }, NOW).all, 3);
});

// ---------- narrative ----------

test('narrative: active versions, how many need attention and the next release', () => {
  const rows = [
    row({ versionNumber: '3.0', name: 'א', plannedRelease: '2026-12-20' }),
    row({ versionNumber: '2.0', name: 'ב', plannedRelease: '2026-12-12', health: 'risk' }),
    row({ versionNumber: '1.0', name: 'ג', plannedRelease: '2026-12-01', health: 'late', pastDue: true }),
    row({ versionNumber: '0.9', name: 'ד', status: 'released', health: 'released', plannedRelease: '2026-12-11', unstaffed: 1 })
  ];
  assert.deepStrictEqual(D.narrative(rows, NOW), { active: 3, attention: 2, next: { versionNumber: '2.0', name: 'ב', plannedRelease: '2026-12-12' } });
});

test('narrative: today counts as upcoming, a late version is never "next", and no upcoming version gives null', () => {
  const today = D.narrative([row({ versionNumber: '5', plannedRelease: '2026-12-10' }), row({ versionNumber: '4', plannedRelease: '2026-12-09', health: 'late' })], NOW);
  assert.strictEqual(today.next.versionNumber, '5');
  assert.strictEqual(D.narrative([row({ plannedRelease: '2026-12-01', health: 'late' }), row({ plannedRelease: '' })], NOW).next, null);
  assert.deepStrictEqual(D.narrative([], NOW), { active: 0, attention: 0, next: null });
});

// ---------- groupBySystem ----------

test('groupBySystem: groups in settings order, keeps row order, drops empty systems and lists unknown ones last', () => {
  const products = [{ id: 'p1', name: 'גבייה' }, { id: 'p2', name: 'חיוב' }, { id: 'p3', name: 'פורטל' }];
  const rows = [row({ versionNumber: 'a', productId: 'p2' }), row({ versionNumber: 'b', productId: 'zz', productName: 'ישן' }), row({ versionNumber: 'c', productId: 'p1' }), row({ versionNumber: 'd', productId: 'p2' })];
  const g = D.groupBySystem(rows, products);
  assert.deepStrictEqual(g.map((x) => [x.productId, x.name, ids(x.rows)]), [['p1', 'גבייה', 'c'], ['p2', 'חיוב', 'a,d'], ['zz', 'ישן', 'b']]);
  assert.deepStrictEqual(D.groupBySystem([], products), []);
  assert.strictEqual(D.groupBySystem(rows, null).length, 3);
});

test('healthOf on a row that lacks health uses the rule the row carries (riskRule), else the default', () => {
  const bare = (over) => Object.assign({ status: 'development', plannedRelease: '2027-03-01', blockedItems: [{}], overdueStages: [], pastDue: false }, over);
  assert.strictEqual(V.healthOf(bare({}), NOW), 'risk');
  assert.strictEqual(V.healthOf(bare({ riskRule: { blocked: false, soonRules: [{ stage: 'last', days: 7 }] } }), NOW), 'ok');
  assert.strictEqual(V.healthOf(bare({ blockedItems: [], plannedRelease: '2026-12-20', riskRule: { blocked: true, soonRules: [{ stage: 'last', days: 10 }] } }), NOW), 'risk');
  assert.strictEqual(V.healthOf(bare({ riskRule: { blocked: false, soonRules: [{ stage: 'last', days: 7 }] }, health: 'late' }), NOW), 'late', 'a row that has a health keeps it');
  assert.strictEqual(D.needsAttention(bare({ riskRule: { blocked: false, soonRules: [] } }), NOW), false);
});

test('the week view and the narrative stay fixed at 7 days whatever the template risk rule is', () => {
  const rule = { blocked: true, soonRules: [{ stage: 'last', days: 30 }] };
  assert.strictEqual(D.inWeek(row({ plannedRelease: '2026-12-18', riskRule: rule }), NOW), false);
  assert.strictEqual(D.inWeek(row({ plannedRelease: '2026-12-17', riskRule: { blocked: true, soonRules: [{ stage: 'last', days: 0 }] } }), NOW), true);
});
