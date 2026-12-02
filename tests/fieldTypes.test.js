// Tests for js/model/fieldTypes.js: per-type "complete", "blocked", "filled", approvers checks (access lists), CSV text, catalog metadata.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const F = require('../js/model/fieldTypes.js');

/** Plain item for registry tests: type, config, data, entries, and (4th/5th) the access element content: {responsible?, approvers?}. */
const mk = (type, config, data, entries, access) => {
  const it = { id: 'itm_x', def: { type, config: config || {}, label: 'L' }, value: { data: data || {}, entries: entries || undefined, na: null } };
  if (access) it.access = Object.assign({ rev: 1, responsible: [] }, access);
  return it;
};
const entry = (data) => ({ data });
const pos = (id) => ({ kind: 'position', id });
const usr = (id) => ({ kind: 'user', id });
const approvedBy = (...rows) => ({ approvers: rows });

test('catalog lists every type from FIELD_TYPES and marks display-only types', () => {
  ['task', 'status', 'checklist', 'approval', 'gonogo', 'text', 'textarea', 'number', 'date', 'datetime', 'select', 'multiselect', 'person', 'link', 'testResults', 'heading', 'info']
    .forEach((t) => assert.ok(F.isKnown(t), t));
  assert.strictEqual(F.isDisplayOnly('heading'), true);
  assert.strictEqual(F.isDisplayOnly('info'), true);
  assert.strictEqual(F.isDisplayOnly('task'), false);
  assert.strictEqual(F.hasEntries('checklist'), true);
  assert.strictEqual(F.hasEntries('gonogo'), true);
  assert.strictEqual(F.hasEntries('approval'), false);
  assert.strictEqual(F.isKnown('bogus'), false);
});

test('task is complete only when done', () => {
  assert.strictEqual(F.isComplete(mk('task', {}, { done: true })), true);
  assert.strictEqual(F.isComplete(mk('task', {}, { done: false })), false);
  assert.strictEqual(F.isComplete(mk('task', {}, {})), false);
});

test('status is complete only when done; blocked when blocked', () => {
  assert.strictEqual(F.isComplete(mk('status', {}, { status: 'done' })), true);
  assert.strictEqual(F.isComplete(mk('status', {}, { status: 'in_progress' })), false);
  assert.strictEqual(F.isBlocked(mk('status', {}, { status: 'blocked' })), true);
  assert.strictEqual(F.isBlocked(mk('status', {}, { status: 'done' })), false);
});

test('checklist is complete when every configured entry is checked', () => {
  const cfg = { entries: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] };
  assert.strictEqual(F.isComplete(mk('checklist', cfg, {}, { a: entry({ checked: true }), b: entry({ checked: true }) })), true);
  assert.strictEqual(F.isComplete(mk('checklist', cfg, {}, { a: entry({ checked: true }) })), false);
  assert.strictEqual(F.isComplete(mk('checklist', cfg, {}, { a: entry({ checked: true }), b: entry({ checked: false }) })), false);
  assert.strictEqual(F.isComplete(mk('checklist', { entries: [] }, {}, {})), false);
});

test('approval: complete when approved, blocked when rejected, filled when decided', () => {
  assert.strictEqual(F.isComplete(mk('approval', {}, { decision: 'approved' })), true);
  assert.strictEqual(F.isComplete(mk('approval', {}, { decision: 'pending' })), false);
  assert.strictEqual(F.isBlocked(mk('approval', {}, { decision: 'rejected' })), true);
  assert.strictEqual(F.isFilled(mk('approval', {}, { decision: 'pending' })), false);
  assert.strictEqual(F.isFilled(mk('approval', {}, { decision: 'rejected' })), true);
});

test('gonogo: complete when every approvers row voted go, blocked when any voted no_go', () => {
  const acc = approvedBy(pos('qa'), pos('dba'));
  assert.strictEqual(F.isComplete(mk('gonogo', {}, {}, { qa: entry({ vote: 'go' }), dba: entry({ vote: 'go' }) }, acc)), true);
  assert.strictEqual(F.isComplete(mk('gonogo', {}, {}, { qa: entry({ vote: 'go' }) }, acc)), false);
  assert.strictEqual(F.isComplete(mk('gonogo', {}, {}, { qa: entry({ vote: 'go' }), dba: entry({ vote: 'pending' }) }, acc)), false);
  assert.strictEqual(F.isBlocked(mk('gonogo', {}, {}, { qa: entry({ vote: 'go' }), dba: entry({ vote: 'no_go' }) }, acc)), true);
  assert.strictEqual(F.isBlocked(mk('gonogo', {}, {}, { qa: entry({ vote: 'go' }) }, acc)), false);
  assert.strictEqual(F.isFilled(mk('gonogo', {}, {}, { qa: entry({ vote: 'go' }) }, acc)), true);
});

test('gonogo with a named user: that user has their own slot u-<id>, and it must be voted go too', () => {
  const acc = approvedBy(pos('qa'), usr('usr_a'));
  assert.strictEqual(F.isComplete(mk('gonogo', {}, {}, { qa: entry({ vote: 'go' }), 'u-usr_a': entry({ vote: 'go' }) }, acc)), true);
  assert.strictEqual(F.isComplete(mk('gonogo', {}, {}, { qa: entry({ vote: 'go' }) }, acc)), false);
  assert.strictEqual(F.isBlocked(mk('gonogo', {}, {}, { 'u-usr_a': entry({ vote: 'no_go' }) }, acc)), true);
});

test('gonogo with NO approvers is never complete, never blocked and never filled (D3: nobody approves)', () => {
  const votes = { qa: entry({ vote: 'go' }), dba: entry({ vote: 'no_go' }) };
  assert.strictEqual(F.isComplete(mk('gonogo', {}, {}, votes, approvedBy())), false);
  assert.strictEqual(F.isComplete(mk('gonogo', {}, {}, votes)), false, 'no access element at all');
  assert.strictEqual(F.isBlocked(mk('gonogo', {}, {}, votes, approvedBy())), false, 'a vote of a slot that is not (or no longer) in the list does not count');
  assert.strictEqual(F.isFilled(mk('gonogo', {}, {}, votes, approvedBy())), false);
});

test('gonogo ignores votes of slots that left the approvers list (only the current keys count)', () => {
  const acc = approvedBy(pos('qa'));
  assert.strictEqual(F.isComplete(mk('gonogo', {}, {}, { qa: entry({ vote: 'go' }), dba: entry({ vote: 'no_go' }) }, acc)), true);
  assert.strictEqual(F.isBlocked(mk('gonogo', {}, {}, { qa: entry({ vote: 'go' }), dba: entry({ vote: 'no_go' }) }, acc)), false);
});

test('text and textarea are complete when non-blank; pattern must match when configured', () => {
  assert.strictEqual(F.isComplete(mk('text', {}, { text: 'main' })), true);
  assert.strictEqual(F.isComplete(mk('text', {}, { text: '   ' })), false);
  assert.strictEqual(F.isComplete(mk('textarea', {}, { text: 'x' })), true);
  assert.strictEqual(F.isComplete(mk('text', { pattern: '^v\\d+$' }, { text: 'v12' })), true);
  assert.strictEqual(F.isComplete(mk('text', { pattern: '^v\\d+$' }, { text: 'x12' })), false);
  assert.strictEqual(F.isComplete(mk('text', { pattern: '(' }, { text: 'x' })), true);
});

test('number: needs a value inside min/max and equal to mustEqual when set', () => {
  assert.strictEqual(F.isComplete(mk('number', {}, { number: 5 })), true);
  assert.strictEqual(F.isComplete(mk('number', {}, {})), false);
  assert.strictEqual(F.isComplete(mk('number', {}, { number: 0 })), true);
  assert.strictEqual(F.isComplete(mk('number', { min: 1 }, { number: 0 })), false);
  assert.strictEqual(F.isComplete(mk('number', { max: 10 }, { number: 11 })), false);
  assert.strictEqual(F.isComplete(mk('number', { mustEqual: 0 }, { number: 0 })), true);
  assert.strictEqual(F.isComplete(mk('number', { mustEqual: 0 }, { number: 2 })), false);
  assert.strictEqual(F.isComplete(mk('number', { mustEqual: null }, { number: 2 })), true);
});

test('date and datetime need a value', () => {
  assert.strictEqual(F.isComplete(mk('date', {}, { date: '2026-12-01' })), true);
  assert.strictEqual(F.isComplete(mk('date', {}, { date: '' })), false);
  assert.strictEqual(F.isComplete(mk('datetime', {}, { datetime: '2026-12-01T10:00:00Z' })), true);
  assert.strictEqual(F.isComplete(mk('datetime', {}, {})), false);
});

test('select: a choice, and one of doneOptions when defined', () => {
  assert.strictEqual(F.isComplete(mk('select', { options: [{ id: 'opt_a', label: 'A' }] }, { selected: 'opt_a' })), true);
  assert.strictEqual(F.isComplete(mk('select', { options: [] }, { selected: '' })), false);
  assert.strictEqual(F.isComplete(mk('select', { doneOptions: ['opt_a'] }, { selected: 'opt_b' })), false);
  assert.strictEqual(F.isComplete(mk('select', { doneOptions: ['opt_a'] }, { selected: 'opt_a' })), true);
  assert.strictEqual(F.isComplete(mk('select', { doneOptions: [] }, { selected: 'opt_b' })), true);
});

test('multiselect needs at least min selections (default 1)', () => {
  assert.strictEqual(F.isComplete(mk('multiselect', {}, { selected: ['a'] })), true);
  assert.strictEqual(F.isComplete(mk('multiselect', {}, { selected: [] })), false);
  assert.strictEqual(F.isComplete(mk('multiselect', { min: 2 }, { selected: ['a'] })), false);
  assert.strictEqual(F.isComplete(mk('multiselect', { min: 2 }, { selected: ['a', 'b'] })), true);
});

test('person needs a userId; link needs a url', () => {
  assert.strictEqual(F.isComplete(mk('person', {}, { userId: 'usr_a0000001' })), true);
  assert.strictEqual(F.isComplete(mk('person', {}, { userId: '' })), false);
  assert.strictEqual(F.isComplete(mk('link', {}, { url: 'M:\\x' })), true);
  assert.strictEqual(F.isComplete(mk('link', {}, { url: '  ' })), false);
});

test('testResults needs total > 0 and failed <= maxFailed', () => {
  assert.strictEqual(F.isComplete(mk('testResults', { maxFailed: 0 }, { passed: 5, failed: 0, blocked: 0, total: 5 })), true);
  assert.strictEqual(F.isComplete(mk('testResults', { maxFailed: 0 }, { passed: 4, failed: 1, blocked: 0, total: 5 })), false);
  assert.strictEqual(F.isComplete(mk('testResults', { maxFailed: 2 }, { passed: 3, failed: 2, blocked: 0, total: 5 })), true);
  assert.strictEqual(F.isComplete(mk('testResults', { maxFailed: 0 }, { passed: 0, failed: 0, blocked: 0, total: 0 })), false);
  assert.strictEqual(F.isComplete(mk('testResults', {}, { passed: 1, failed: 0, total: 1 })), true);
});

test('display-only types are never complete, blocked or filled', () => {
  const h = { id: 'itm_h', def: { type: 'heading', config: { text: 'x' } } };
  assert.strictEqual(F.isComplete(h), false);
  assert.strictEqual(F.isBlocked(h), false);
  assert.strictEqual(F.isFilled(h), false);
});

test('isFilled is false for an untouched item and true once something is entered', () => {
  assert.strictEqual(F.isFilled(mk('task', {}, {})), false);
  assert.strictEqual(F.isFilled(mk('task', {}, { done: true })), true);
  assert.strictEqual(F.isFilled(mk('text', {}, { text: 'a' })), true);
  assert.strictEqual(F.isFilled(mk('status', {}, { status: 'not_started' })), false);
  assert.strictEqual(F.isFilled(mk('status', {}, { status: 'in_progress' })), true);
  assert.strictEqual(F.isFilled(mk('checklist', { entries: [{ id: 'a' }] }, {}, { a: entry({ checked: true }) })), true);
  assert.strictEqual(F.isFilled(mk('number', {}, { number: 0 })), true);
});

test('canDecide: approval needs a match in the approvers list (named, or a held position); an empty list is nobody', () => {
  const item = mk('approval', {}, {}, undefined, approvedBy(pos('dba'), usr('usr_n')));
  assert.strictEqual(F.canDecide(item, { id: 'u', positions: ['dba', 'dev'] }), true);
  assert.strictEqual(F.canDecide(item, { id: 'usr_n', positions: [] }), true, 'by name');
  assert.strictEqual(F.canDecide(item, { id: 'u', positions: ['dev'] }), false);
  assert.strictEqual(F.canDecide(item, { id: 'u', positions: [] }), false);
  assert.strictEqual(F.canDecide(item, null), false);
  assert.strictEqual(F.canDecide(mk('approval', {}, {}, undefined, approvedBy()), { id: 'u', positions: ['dba'] }), false, 'D3');
});

test('canDecide: gonogo needs the vote key to be a slot of the list and to belong to the user', () => {
  const item = mk('gonogo', {}, {}, undefined, approvedBy(pos('qa'), pos('dba'), usr('usr_n')));
  assert.strictEqual(F.canDecide(item, { id: 'u', positions: ['qa'] }, 'qa'), true);
  assert.strictEqual(F.canDecide(item, { id: 'u', positions: ['qa'] }, 'dba'), false, 'a slot of another position');
  assert.strictEqual(F.canDecide(item, { id: 'u', positions: ['noc'] }, 'noc'), false, 'a position that is not in the list');
  assert.strictEqual(F.canDecide(item, { id: 'u', positions: ['qa'] }), false, 'no key');
  assert.strictEqual(F.canDecide(item, { id: 'usr_n', positions: [] }, 'u-usr_n'), true, 'own named slot');
  assert.strictEqual(F.canDecide(item, { id: 'usr_other', positions: ['qa'] }, 'u-usr_n'), false, "someone else's named slot");
});

test('canDecide is true for non-approval types (no role restriction)', () => {
  assert.strictEqual(F.canDecide(mk('task', {}, {}), { id: 'u', roles: [] }), true);
});

test('csvValue renders each type as readable Hebrew/plain text', () => {
  const ctx = { userName: (id) => (id === 'usr_a' ? 'דנה' : id), roleName: (id) => id.toUpperCase() };
  assert.strictEqual(F.csvValue(mk('task', {}, { done: true }), ctx), 'בוצע');
  assert.strictEqual(F.csvValue(mk('task', {}, {}), ctx), 'לא בוצע');
  assert.strictEqual(F.csvValue(mk('status', {}, { status: 'blocked' }), ctx), 'חסום');
  assert.strictEqual(F.csvValue(mk('approval', {}, { decision: 'approved', comment: 'ok' }), ctx), 'אושר: ok');
  assert.strictEqual(F.csvValue(mk('text', {}, { text: 'main' }), ctx), 'main');
  assert.strictEqual(F.csvValue(mk('number', { unit: 'ms' }, { number: 5 }), ctx), '5 ms');
  assert.strictEqual(F.csvValue(mk('person', {}, { userId: 'usr_a' }), ctx), 'דנה');
  assert.strictEqual(F.csvValue(mk('link', {}, { url: 'http://x', label: 'Epic' }), ctx), 'Epic (http://x)');
  assert.strictEqual(F.csvValue(mk('select', { options: [{ id: 'opt_a', label: 'כן' }] }, { selected: 'opt_a' }), ctx), 'כן');
  assert.strictEqual(F.csvValue(mk('multiselect', { options: [{ id: 'o1', label: 'א' }, { id: 'o2', label: 'ב' }] }, { selected: ['o1', 'o2'] }), ctx), 'א; ב');
  assert.strictEqual(F.csvValue(mk('testResults', {}, { passed: 4, failed: 1, blocked: 0, total: 5 }), ctx), 'עברו 4, נכשלו 1, חסומים 0, סה"כ 5');
  assert.strictEqual(
    F.csvValue(mk('checklist', { entries: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] }, {}, { a: entry({ checked: true }) }), ctx),
    'A: כן; B: לא'
  );
  assert.strictEqual(
    F.csvValue(mk('gonogo', {}, {}, { qa: entry({ vote: 'go' }) }, approvedBy(pos('qa'), pos('dba'), usr('usr_a'))), ctx),
    'QA: go; DBA: pending; דנה: pending'
  );
});

test('validateDef rejects unknown types and bad requirement values', () => {
  assert.strictEqual(F.validateDef({ type: 'task', requirement: 'block' }).ok, true);
  assert.strictEqual(F.validateDef({ type: 'nope', requirement: 'block' }).ok, false);
  assert.strictEqual(F.validateDef({ type: 'task', requirement: 'maybe' }).ok, false);
});

test('every catalog entry carries a label, its group and a one-line Hebrew description for the type palette', () => {
  const cat = F.catalog();
  assert.strictEqual(cat.length, 26);
  cat.forEach((t) => {
    assert.ok(t.label.trim() !== '', t.id + ' label');
    assert.ok(['tracking', 'approval', 'data', 'lists', 'display'].indexOf(t.group) !== -1, t.id + ' group');
    assert.match(t.description, /[א-ת]/, t.id + ' description');
    assert.ok(t.description.indexOf('\n') === -1 && t.description.length <= 80, t.id + ' is one short line');
  });
  assert.strictEqual(new Set(cat.map((t) => t.description)).size, 26, 'descriptions are distinct');
});

test('defaultConfig returns a fresh config for the type', () => {
  assert.deepStrictEqual(F.defaultConfig('testResults'), { maxFailed: 0 });
  assert.deepStrictEqual(F.defaultConfig('multiselect'), { options: [], min: 1 });
  const a = F.defaultConfig('select');
  a.options.push(1);
  assert.deepStrictEqual(F.defaultConfig('select').options, []);
});

test('checklist: a hidden entry no longer counts toward completion; with only hidden entries the field is not complete', () => {
  const cfg = { entries: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B', hidden: true }] };
  assert.strictEqual(F.isComplete(mk('checklist', cfg, {}, { a: entry({ checked: true }) })), true);
  assert.strictEqual(F.isComplete(mk('checklist', { entries: [{ id: 'b', label: 'B', hidden: true }] }, {}, { b: entry({ checked: true }) })), false);
});

test('embed is a display-only field: no value, never complete, blocked or filled, empty csv text', () => {
  assert.strictEqual(F.isKnown('embed'), true);
  assert.strictEqual(F.isDisplayOnly('embed'), true);
  assert.deepStrictEqual(F.defaultConfig('embed'), { url: '', height: 480 });
  const it = { id: 'itm_e', def: { type: 'embed', label: 'מסך', config: { url: 'https://a.b/x', height: 480 } } };
  assert.strictEqual(F.isComplete(it), false);
  assert.strictEqual(F.isBlocked(it), false);
  assert.strictEqual(F.isFilled(it), false);
  assert.strictEqual(F.csvValue(it, { settings: {} }), '');
  const entry = F.catalog().find((t) => t.id === 'embed');
  assert.strictEqual(entry.group, 'display');
  assert.strictEqual(entry.label, 'מסך מוטמע');
});
