// Tests for js/model/fieldTypes.js: per-type "complete", "blocked", "filled" (incl. the two approval kinds and per-position go/no-go slots), CSV text, catalog metadata.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const F = require('../js/model/fieldTypes.js');

/** Plain item for registry tests: type, config, data, entries, and (5th) the field's performers ("all" or position ids; missing = no access element at all). */
const mk = (type, config, data, entries, performers) => {
  const it = { id: 'itm_x', def: { type, config: config || {}, label: 'L' }, value: { data: data || {}, entries: entries || undefined, na: null } };
  if (performers !== undefined) it.access = { rev: 1, performers };
  return it;
};
const entry = (data) => ({ data });

test('catalog lists every type from FIELD_TYPES and marks display-only types', () => {
  ['task', 'status', 'checklist', 'approval', 'gonogo', 'text', 'textarea', 'number', 'date', 'datetime', 'select', 'multiselect', 'person', 'link', 'testResults', 'heading', 'info']
    .forEach((t) => assert.ok(F.isKnown(t), t));
  assert.strictEqual(F.isDisplayOnly('heading'), true);
  assert.strictEqual(F.isDisplayOnly('info'), true);
  assert.strictEqual(F.isDisplayOnly('task'), false);
  assert.strictEqual(F.hasEntries('checklist'), true);
  assert.strictEqual(F.hasEntries('gonogo'), true);
  assert.strictEqual(F.hasEntries('approval'), true, 'an approval of kind "all" keeps one entry per position');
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

test('gonogo: complete when every position of the field voted go, blocked when any voted no_go, filled when any voted', () => {
  const pos = ['qa', 'dba'];
  assert.strictEqual(F.isComplete(mk('gonogo', {}, {}, { qa: entry({ vote: 'go' }), dba: entry({ vote: 'go' }) }, pos)), true);
  assert.strictEqual(F.isComplete(mk('gonogo', {}, {}, { qa: entry({ vote: 'go' }) }, pos)), false);
  assert.strictEqual(F.isComplete(mk('gonogo', {}, {}, { qa: entry({ vote: 'go' }), dba: entry({ vote: 'pending' }) }, pos)), false);
  assert.strictEqual(F.isBlocked(mk('gonogo', {}, {}, { qa: entry({ vote: 'go' }), dba: entry({ vote: 'no_go' }) }, pos)), true);
  assert.strictEqual(F.isBlocked(mk('gonogo', {}, {}, { qa: entry({ vote: 'go' }) }, pos)), false);
  assert.strictEqual(F.isFilled(mk('gonogo', {}, {}, { qa: entry({ vote: 'go' }) }, pos)), true);
  assert.strictEqual(F.isFilled(mk('gonogo', {}, {}, { qa: entry({ vote: 'pending' }) }, pos)), false);
});

test('gonogo with no valid positions (damaged, "all", or no access element) is never complete, never blocked and never filled', () => {
  const votes = { qa: entry({ vote: 'go' }), dba: entry({ vote: 'no_go' }) };
  [undefined, 'all', [], 'garbage'].forEach((perf) => {
    assert.strictEqual(F.isComplete(mk('gonogo', {}, {}, votes, perf)), false, String(perf));
    assert.strictEqual(F.isBlocked(mk('gonogo', {}, {}, votes, perf)), false, String(perf));
    assert.strictEqual(F.isFilled(mk('gonogo', {}, {}, votes, perf)), false, String(perf));
  });
});

test('gonogo ignores votes of positions that left the field (only the current positions count)', () => {
  const votes = { qa: entry({ vote: 'go' }), dba: entry({ vote: 'no_go' }) };
  assert.strictEqual(F.isComplete(mk('gonogo', {}, {}, votes, ['qa'])), true);
  assert.strictEqual(F.isBlocked(mk('gonogo', {}, {}, votes, ['qa'])), false);
});

test('a position added to a go/no-go field makes it incomplete until that position votes go', () => {
  const votes = { qa: entry({ vote: 'go' }), dba: entry({ vote: 'go' }) };
  assert.strictEqual(F.isComplete(mk('gonogo', {}, {}, votes, ['qa', 'dba'])), true);
  assert.strictEqual(F.isComplete(mk('gonogo', {}, {}, votes, ['qa', 'dba', 'noc'])), false);
});

test('approval of kind "all": complete only when every position approved; one rejection blocks; one decision is "filled"', () => {
  const cfg = { approvalMode: 'all' };
  const ok = { qa: entry({ decision: 'approved' }), dev: entry({ decision: 'approved' }) };
  assert.strictEqual(F.isComplete(mk('approval', cfg, {}, ok, ['qa', 'dev'])), true);
  assert.strictEqual(F.isComplete(mk('approval', cfg, {}, { qa: ok.qa }, ['qa', 'dev'])), false);
  assert.strictEqual(F.isComplete(mk('approval', cfg, {}, ok, ['qa', 'dev', 'sec'])), false, 'a new position makes it incomplete again');
  assert.strictEqual(F.isBlocked(mk('approval', cfg, {}, { qa: ok.qa, dev: entry({ decision: 'rejected' }) }, ['qa', 'dev'])), true);
  assert.strictEqual(F.isBlocked(mk('approval', cfg, {}, { qa: ok.qa }, ['qa', 'dev'])), false);
  assert.strictEqual(F.isFilled(mk('approval', cfg, {}, { qa: ok.qa }, ['qa', 'dev'])), true);
  assert.strictEqual(F.isFilled(mk('approval', cfg, {}, { qa: entry({ decision: 'pending' }) }, ['qa', 'dev'])), false);
  assert.strictEqual(F.isComplete(mk('approval', cfg, { decision: 'approved' }, undefined, ['qa', 'dev'])), false, 'the single decision of the "any" kind means nothing here');
});

test('approval of kind "any" ignores per-position entries and needs no performers to read its decision', () => {
  assert.strictEqual(F.isComplete(mk('approval', { approvalMode: 'any' }, {}, { qa: entry({ decision: 'approved' }) }, ['qa'])), false);
  assert.strictEqual(F.isComplete(mk('approval', {}, { decision: 'approved' })), true);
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

test('csvValue renders each type as readable Hebrew/plain text', () => {
  const ctx = { userName: (id) => (id === 'usr_a' ? 'דנה' : id), roleName: (id) => id.toUpperCase() };
  assert.strictEqual(F.csvValue(mk('task', {}, { done: true }), ctx), 'בוצע');
  assert.strictEqual(F.csvValue(mk('task', {}, {}), ctx), 'לא בוצע');
  assert.strictEqual(F.csvValue(mk('status', {}, { status: 'blocked' }), ctx), 'חסום');
  assert.strictEqual(F.csvValue(mk('approval', {}, { decision: 'approved', comment: 'ok' }), ctx), 'אושר: ok');
  assert.strictEqual(F.csvValue(mk('approval', { approvalMode: 'all' }, {}, { qa: entry({ decision: 'approved' }), dev: entry({ decision: 'rejected' }) }, ['qa', 'dev', 'sec']), ctx), 'QA: אושר; DEV: נדחה; SEC: ממתין');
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
    F.csvValue(mk('gonogo', {}, {}, { qa: entry({ vote: 'go' }) }, ['qa', 'dba']), ctx),
    'QA: go; DBA: pending'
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
