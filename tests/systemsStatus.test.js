// Tests for js/model/systemsStatus.js: state of all systems (active by health, history, releases per month, totals), live + archive merge, search.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const M = require('../js/model/systemsStatus.js');
const E = require('../js/core/elements.js');
const { DANA, T1, makeVersionDoc } = require('./helpers/fixtures.js');

const NOW = new Date(2026, 11, 20, 12, 0, 0); // local noon, 2026-12-20
const at = (y, m, d) => new Date(y, m - 1, d, 12).toISOString();
let n = 0;
const row = (productId, status, over) => Object.assign({
  id: 'v' + (++n), file: 'f' + n + '.json', archived: false, productId, productName: productId, name: 'גירסה', versionNumber: n + '.0', status,
  statusAt: at(2026, 12, 1), plannedRelease: '', health: status === 'released' || status === 'cancelled' ? status : status === 'on_hold' ? 'on_hold' : 'ok', currentStage: null
}, over || {});
const sys = (id, over) => Object.assign({ id, name: id, hidden: false, ownerIds: ['usr_a'] }, over || {});
const only = (model, id) => model.systems.find((s) => s.id === id);

test('systems: state is the worst health of the active versions; on hold only when all of them are; none without active versions', () => {
  const rows = [
    row('a', 'development'), row('a', 'development', { health: 'risk' }), row('a', 'development', { health: 'late' }),
    row('b', 'on_hold'), row('b', 'development'),
    row('c', 'on_hold'),
    row('d', 'released')
  ];
  const model = M.build(['a', 'b', 'c', 'd', 'e'].map((id) => sys(id)), rows, NOW);
  assert.deepStrictEqual(['a', 'b', 'c', 'd', 'e'].map((id) => only(model, id).state), ['late', 'ok', 'on_hold', 'none', 'none']);
  assert.deepStrictEqual(only(model, 'a').counts, { ok: 1, risk: 1, late: 1, on_hold: 0 });
});

test('systems: those needing attention come first, otherwise settings order; totals count attention and missing owners', () => {
  const rows = [row('a', 'development'), row('b', 'development', { health: 'risk' }), row('c', 'development', { unstaffed: 2 }), row('c', 'released')];
  const model = M.build([sys('a'), sys('b', { ownerIds: [] }), sys('c'), sys('d', { ownerIds: [] })], rows, NOW);
  assert.deepStrictEqual(model.systems.map((s) => s.id), ['b', 'c', 'a', 'd']);
  assert.deepStrictEqual(model.totals, { systems: 4, active: 3, attention: 2, noOwner: 2 });
});

test('systems: a hidden system appears only when it has versions, a deleted one is never dropped', () => {
  const rows = [row('h1', 'released'), row('gone', 'development', { productName: 'gone' })];
  const model = M.build([sys('h1', { hidden: true }), sys('h2', { hidden: true })], rows, NOW);
  assert.deepStrictEqual(model.systems.map((s) => s.id).sort(), ['gone', 'h1']);
  assert.deepStrictEqual(only(model, 'gone').ownerIds, []);
});

test('systems: history is newest first, last release skips cancelled, next release is the earliest planned date from today', () => {
  const rows = [
    row('a', 'released', { versionNumber: '1.0', statusAt: at(2025, 3, 1) }), row('a', 'cancelled', { versionNumber: '3.0', statusAt: at(2026, 11, 1) }),
    row('a', 'released', { versionNumber: '2.0', statusAt: at(2026, 5, 1) }),
    row('a', 'development', { versionNumber: '4.0', plannedRelease: '2027-02-01' }), row('a', 'development', { versionNumber: '5.0', plannedRelease: '2026-12-01' }),
    row('a', 'development', { versionNumber: '6.0' }), row('a', 'development', { versionNumber: '7.0', plannedRelease: '2026-12-20' })
  ];
  const s = M.build([sys('a')], rows, NOW).systems[0];
  assert.deepStrictEqual(s.history.map((r) => r.versionNumber), ['3.0', '2.0', '1.0']);
  assert.deepStrictEqual(s.active.map((r) => r.versionNumber), ['5.0', '7.0', '4.0', '6.0']);
  assert.strictEqual(s.lastReleased.versionNumber, '2.0');
  assert.strictEqual(s.next.versionNumber, '7.0');
});

test('systems: releases per month cover the last 12 calendar months, oldest first, released only', () => {
  const rows = [
    row('a', 'released', { statusAt: at(2026, 12, 2) }), row('a', 'released', { statusAt: at(2026, 1, 31) }),
    row('a', 'released', { statusAt: at(2025, 12, 31) }), row('a', 'cancelled', { statusAt: at(2026, 6, 1) }), row('a', 'released', { statusAt: '' })
  ];
  const months = M.build([sys('a')], rows, NOW).months;
  assert.strictEqual(months.length, 12);
  assert.strictEqual(months[0].key, '2026-01');
  assert.strictEqual(months[11].key, '2026-12');
  assert.deepStrictEqual(months.map((m) => m.rows.length), [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]);
});

const doc = (id, status, statusAt, number) => {
  const d = makeVersionDoc();
  d.id = id;
  d.meta.status = E.newElement({ value: status }, DANA, statusAt || T1);
  d.meta.versionNumber = E.newElement({ value: number || '1.0' }, DANA, T1);
  return d;
};
const names = { productName: (id) => id, userName: (id) => id };

test('systems: rows merge live and archive by document id (live wins, the later archive copy otherwise) and keep warnings', () => {
  const live = [{ file: 'a.json', state: 'ok', doc: doc('ver_1', 'development') }, { file: 'bad.json', state: 'corrupt', error: 'x' }];
  const archived = [
    { file: 'a.json', path: 'archive/2025/a.json', year: '2025', state: 'ok', doc: doc('ver_1', 'released', at(2025, 1, 1)) },
    { file: 'b.json', path: 'archive/2025/b.json', year: '2025', state: 'ok', doc: doc('ver_2', 'released', at(2025, 1, 1), 'old') },
    { file: 'b.json', path: 'archive/2026/b.json', year: '2026', state: 'ok', doc: doc('ver_2', 'released', at(2026, 1, 1), 'new') },
    { file: 'c.json', path: 'archive/2026/c.json', year: '2026', state: 'corrupt', error: 'y' }
  ];
  const r = M.rowsFrom(live, archived, names, NOW);
  assert.deepStrictEqual(r.rows.map((x) => [x.id, x.archived, x.file]), [['ver_1', false, 'a.json'], ['ver_2', true, 'archive/2026/b.json']]);
  assert.strictEqual(r.rows[1].statusAt, at(2026, 1, 1));
  assert.deepStrictEqual(r.warnings.map((w) => w.file), ['bad.json', 'archive/2026/c.json']);
});

test('systems: search matches the system name or an owner name', () => {
  const states = M.build([sys('גבייה', { ownerIds: ['u1'] }), sys('פורטל', { ownerIds: ['u2'] })], [], NOW).systems;
  const nameOf = (id) => ({ u1: 'דנה כהן', u2: 'יוסי לוי' }[id]);
  assert.deepStrictEqual(M.search(states, 'יוסי', nameOf).map((s) => s.id), ['פורטל']);
  assert.deepStrictEqual(M.search(states, ' גבי ', nameOf).map((s) => s.id), ['גבייה']);
  assert.strictEqual(M.search(states, '', nameOf).length, 2);
});

test('systems: one system\'s detail counts its releases and cancellations and groups the history by year, newest first', () => {
  const rows = [
    row('a', 'released', { versionNumber: '1.0', statusAt: at(2024, 3, 1) }), row('a', 'cancelled', { versionNumber: '2.0', statusAt: at(2026, 2, 1) }),
    row('a', 'released', { versionNumber: '3.0', statusAt: at(2026, 5, 1) }), row('a', 'released', { versionNumber: '4.0', statusAt: '' }),
    row('a', 'development'), row('b', 'released', { statusAt: at(2026, 6, 1) })
  ];
  const d = M.detail(only(M.build([sys('a'), sys('b')], rows, NOW), 'a'), NOW);
  assert.deepStrictEqual([d.released, d.cancelled], [3, 1]);
  assert.deepStrictEqual(d.years.map((y) => [y.year, y.rows.map((r) => r.versionNumber)]), [['2026', ['3.0', '2.0']], ['2024', ['1.0']], ['', ['4.0']]]);
  assert.strictEqual(d.months.reduce((n, m) => n + m.rows.length, 0), 1, 'this system only');
});
