// Tests for js/model/palette.js: quick-jump item list (screens, then versions), multi-word case-insensitive matching, clamped selection.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const P = require('../js/model/palette.js');

const SCREENS = [{ id: 'dashboard', label: 'שחרורים' }, { id: 'archive', label: 'ארכיון' }];
const ROWS = [
  { file: 'late.json', name: 'Payments', versionNumber: '4.2.0', productName: 'גבייה', plannedRelease: '2026-12-20' },
  { file: 'early.json', name: 'Reports', versionNumber: '4.0.0', productName: 'חיוב', plannedRelease: '2026-12-01' },
  { file: 'undated.json', name: 'Misc', versionNumber: '1.0.0', productName: 'גבייה', plannedRelease: '' }
];
const ids = (list) => list.map((x) => x.id);

test('buildItems lists screens first, then one item per version carrying its file as id', () => {
  const items = P.buildItems(SCREENS, ROWS);
  assert.deepStrictEqual(ids(items), ['dashboard', 'archive', 'late.json', 'early.json', 'undated.json']);
  assert.deepStrictEqual(items.slice(0, 2).map((x) => x.kind), ['screen', 'screen']);
  assert.deepStrictEqual(items.slice(2).map((x) => x.kind), ['version', 'version', 'version']);
});

test('a version item shows "name number" with its system as the sub line', () => {
  const v = P.buildItems([], ROWS)[0];
  assert.strictEqual(v.label, 'Payments 4.2.0');
  assert.strictEqual(v.sub, 'גבייה');
});

test('match with an empty or blank query returns everything: screens first, versions by planned release (undated last)', () => {
  const items = P.buildItems(SCREENS, ROWS);
  assert.deepStrictEqual(ids(P.match(items, '')), ['dashboard', 'archive', 'early.json', 'late.json', 'undated.json']);
  assert.deepStrictEqual(ids(P.match(items, '   ')), ['dashboard', 'archive', 'early.json', 'late.json', 'undated.json']);
});

test('match is case-insensitive and finds a version by its name', () => {
  const items = P.buildItems(SCREENS, ROWS);
  assert.deepStrictEqual(ids(P.match(items, 'PAYMENTS')), ['late.json']);
  assert.deepStrictEqual(ids(P.match(items, 'reports')), ['early.json']);
});

test('match finds a version by its number, as a substring', () => {
  const items = P.buildItems(SCREENS, ROWS);
  assert.deepStrictEqual(ids(P.match(items, '4.0')), ['early.json']);
  assert.deepStrictEqual(ids(P.match(items, '4.')), ['early.json', 'late.json']);
});

test('match finds versions by their system name', () => {
  const items = P.buildItems(SCREENS, ROWS);
  assert.deepStrictEqual(ids(P.match(items, 'גבייה')), ['late.json', 'undated.json']);
});

test('match needs every word: "גבייה 4.2" keeps only the 4.2 version of that system', () => {
  const items = P.buildItems(SCREENS, ROWS);
  assert.deepStrictEqual(ids(P.match(items, 'גבייה 4.2')), ['late.json']);
  assert.deepStrictEqual(ids(P.match(items, '4.2 גבייה')), ['late.json']);
  assert.deepStrictEqual(ids(P.match(items, 'חיוב 4.2')), []);
});

test('match finds a screen by its label and returns nothing for an unknown word', () => {
  const items = P.buildItems(SCREENS, ROWS);
  assert.deepStrictEqual(ids(P.match(items, 'ארכ')), ['archive']);
  assert.deepStrictEqual(ids(P.match(items, 'zzz')), []);
});

test('moveSelection steps by the delta and stops at both ends (no wrap-around)', () => {
  assert.strictEqual(P.moveSelection(0, 1, 3), 1);
  assert.strictEqual(P.moveSelection(1, 1, 3), 2);
  assert.strictEqual(P.moveSelection(2, 1, 3), 2);
  assert.strictEqual(P.moveSelection(0, -1, 3), 0);
  assert.strictEqual(P.moveSelection(2, -1, 3), 1);
});

test('moveSelection on an empty list stays at 0, and a stale index is pulled back into range', () => {
  assert.strictEqual(P.moveSelection(0, 1, 0), 0);
  assert.strictEqual(P.moveSelection(5, 0, 3), 2);
});

test('buildItems adds one system item per system between the screens and the versions (label = name, sub "מערכת")', () => {
  const items = P.buildItems(SCREENS, ROWS, [{ id: 'prd_a', name: 'גבייה' }, { id: 'prd_b', name: 'חיוב' }]);
  assert.deepStrictEqual(ids(items), ['dashboard', 'archive', 'prd_a', 'prd_b', 'late.json', 'early.json', 'undated.json']);
  assert.deepStrictEqual(items.slice(2, 4).map((x) => [x.kind, x.label, x.sub]), [['system', 'גבייה', 'מערכת'], ['system', 'חיוב', 'מערכת']]);
});

test('match lists matching systems before versions; an empty query keeps screens, systems, then versions by date', () => {
  const items = P.buildItems(SCREENS, ROWS, [{ id: 'prd_a', name: 'גבייה' }, { id: 'prd_b', name: 'חיוב' }]);
  assert.deepStrictEqual(ids(P.match(items, 'גבייה')), ['prd_a', 'late.json', 'undated.json']);
  assert.deepStrictEqual(ids(P.match(items, '')), ['dashboard', 'archive', 'prd_a', 'prd_b', 'early.json', 'late.json', 'undated.json']);
});

test('versions match exactly like the dashboard search: same keys, notes and list rows included', () => {
  const D = require('../js/model/dashboard.js');
  assert.deepStrictEqual(P.SEARCH_KEYS, D.SEARCH_KEYS);
  const rows = ROWS.map((r, i) => Object.assign({}, r, { notes: i === 0 ? 'דחוף לרבעון' : '', listText: i === 1 ? 'בדיקת קצה\nשורה שנייה' : '' }));
  const items = P.buildItems([], rows);
  ['רבעון', 'קצה שנייה', 'payments 4.2', 'גבייה', 'חיוב 4.0', 'zzz', '  '].forEach((q) => {
    const want = D.filterRows(rows, { text: q }).map((r) => r.file).sort();
    assert.deepStrictEqual(ids(P.match(items, q)).sort(), want, 'query "' + q + '"');
  });
});
