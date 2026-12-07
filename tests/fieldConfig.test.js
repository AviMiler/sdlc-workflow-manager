// Tests for js/model/fieldConfig.js: per-type config editor schema, cleaning (drop blanks, keep references consistent) and validation.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const FC = require('../js/model/fieldConfig.js');
const F = require('../js/model/fieldTypes.js');

test('every field type in the catalog has editor controls for exactly the keys of its default config', () => {
  F.catalog().forEach((t) => {
    const controlKeys = FC.schemaFor(t.id).map((c) => c.key).sort();
    assert.deepStrictEqual(controlKeys, Object.keys(F.defaultConfig(t.id)).sort(), t.id);
  });
});

test('schemaFor an unknown type is an empty list rather than a crash', () => {
  assert.deepStrictEqual(FC.schemaFor('mystery'), []);
});

test('parseNumber turns blank into null, numbers into numbers, and garbage into undefined', () => {
  assert.strictEqual(FC.parseNumber(''), null);
  assert.strictEqual(FC.parseNumber('  '), null);
  assert.strictEqual(FC.parseNumber('12'), 12);
  assert.strictEqual(FC.parseNumber('-3.5'), -3.5);
  assert.strictEqual(FC.parseNumber('abc'), undefined);
  assert.strictEqual(FC.parseNumber('1e999'), undefined);
});

test('newEntry creates an id with the prefix of the list kind (ent_ for checklist entries, opt_ for options)', () => {
  assert.match(FC.newEntry('checklist', 'entries').id, /^ent_[a-z0-9]{8}$/);
  assert.match(FC.newEntry('select', 'options').id, /^opt_[a-z0-9]{8}$/);
  assert.strictEqual(FC.newEntry('select', 'options').label, '');
});

test('clean drops blank options and trims labels, and removes doneOptions that no longer point at an option', () => {
  const cfg = { options: [{ id: 'opt_a', label: ' כן ' }, { id: 'opt_b', label: '   ' }, { id: 'opt_c', label: 'לא' }], doneOptions: ['opt_a', 'opt_b', 'opt_gone'] };
  assert.deepStrictEqual(FC.clean('select', cfg), { options: [{ id: 'opt_a', label: 'כן' }, { id: 'opt_c', label: 'לא' }], doneOptions: ['opt_a'] });
});

test('clean drops blank checklist entries and does not touch other types', () => {
  assert.deepStrictEqual(FC.clean('checklist', { entries: [{ id: 'ent_a', label: 'x' }, { id: 'ent_b', label: '' }] }), { entries: [{ id: 'ent_a', label: 'x' }] });
  assert.deepStrictEqual(FC.clean('task', {}), {});
  const text = { placeholder: 'p', pattern: '^a' };
  assert.deepStrictEqual(FC.clean('text', text), text);
});

test('clean does not mutate its input', () => {
  const cfg = { entries: [{ id: 'ent_a', label: ' x ' }, { id: 'ent_b', label: '' }] };
  FC.clean('checklist', cfg);
  assert.deepStrictEqual(cfg, { entries: [{ id: 'ent_a', label: ' x ' }, { id: 'ent_b', label: '' }] });
});

test('validate requires entries for checklist and options for select/multiselect; approval and go/no-go configs no longer carry roles, so they need none', () => {
  assert.strictEqual(FC.validate('approval', { requireCommentOnReject: true }).length, 0, 'who may approve is the performers of the field, not the config');
  assert.strictEqual(FC.validate('gonogo', { rule: 'all' }).length, 0);
  assert.strictEqual(FC.validate('checklist', { entries: [] }).length, 1);
  assert.strictEqual(FC.validate('select', { options: [], doneOptions: [] }).length, 1);
  assert.strictEqual(FC.validate('multiselect', { options: [{ id: 'opt_a', label: 'x' }], min: 1 }).length, 0);
});

test('validate rejects an unparsable text pattern (which would otherwise silently accept everything) and min greater than max', () => {
  assert.strictEqual(FC.validate('text', { placeholder: '', pattern: '(' }).length, 1);
  assert.strictEqual(FC.validate('text', { placeholder: '', pattern: '^v\\d+$' }).length, 0);
  assert.strictEqual(FC.validate('number', { min: 5, max: 1, unit: '', mustEqual: null }).length, 1);
  assert.strictEqual(FC.validate('number', { min: 1, max: 5, unit: '', mustEqual: null }).length, 0);
});

test('validate requires text for a heading and info block', () => {
  assert.strictEqual(FC.validate('heading', { text: '  ' }).length, 1);
  assert.strictEqual(FC.validate('info', { text: 'שימו לב', tone: 'warning' }).length, 0);
});

test('validate messages are Hebrew strings', () => {
  const msgs = FC.validate('checklist', { entries: [] });
  assert.strictEqual(msgs.length, 1);
  msgs.forEach((m) => assert.match(m, /[֐-׿]/));
});

test('the approval and go/no-go editors have no role controls (who performs lives in the field performers (access.performers))', () => {
  assert.deepStrictEqual(FC.schemaFor('approval').map((c) => c.key), ['requireCommentOnReject']);
  assert.deepStrictEqual(FC.schemaFor('gonogo').map((c) => c.key), ['rule']);
});

test('clean keeps the hidden mark of a removed option or checklist entry (nothing is deleted) and does not add it to visible ones', () => {
  const sel = FC.clean('select', { options: [{ id: 'o1', label: 'A' }, { id: 'o2', label: 'B', hidden: true }], doneOptions: ['o2'] });
  assert.deepStrictEqual(sel.options, [{ id: 'o1', label: 'A' }, { id: 'o2', label: 'B', hidden: true }]);
  assert.deepStrictEqual(sel.doneOptions, ['o2']);
  assert.deepStrictEqual(FC.clean('checklist', { entries: [{ id: 'e1', label: 'x', hidden: true }] }).entries, [{ id: 'e1', label: 'x', hidden: true }]);
});

test('validate needs at least one visible option or entry: hidden ones do not count', () => {
  assert.strictEqual(FC.validate('select', { options: [{ id: 'o1', label: 'A', hidden: true }] }).length, 1);
  assert.strictEqual(FC.validate('multiselect', { options: [{ id: 'o1', label: 'A', hidden: true }, { id: 'o2', label: 'B' }] }).length, 0);
  assert.strictEqual(FC.validate('checklist', { entries: [{ id: 'e1', label: 'x', hidden: true }] }).length, 1);
});

test('clean drops the old approval / go-no-go keys (role, roles): who approves is the performers of the field, never the config; a person field keeps its role', () => {
  assert.deepStrictEqual(FC.clean('approval', { role: 'qa', requireCommentOnReject: true }), { requireCommentOnReject: true });
  assert.deepStrictEqual(FC.clean('gonogo', { roles: ['qa'], rule: 'all' }), { rule: 'all' });
  assert.deepStrictEqual(FC.clean('person', { role: 'dev' }), { role: 'dev' });
});

test('clean keeps the approval kind (approvalMode) while dropping the old role keys', () => {
  assert.deepStrictEqual(FC.clean('approval', { role: 'qa', approvalMode: 'all', requireCommentOnReject: false }), { approvalMode: 'all', requireCommentOnReject: false });
  assert.deepStrictEqual(FC.clean('approval', { approvalMode: 'any' }), { approvalMode: 'any' });
});

test('validate accepts the approval kinds any and all (or none) and refuses anything else', () => {
  assert.deepStrictEqual(FC.validate('approval', { approvalMode: 'all' }), []);
  assert.deepStrictEqual(FC.validate('approval', { approvalMode: 'any' }), []);
  assert.deepStrictEqual(FC.validate('approval', {}), []);
  assert.strictEqual(FC.validate('approval', { approvalMode: 'both' }).length, 1);
  assert.strictEqual(FC.validate('approval', { approvalMode: null }).length, 1);
  assert.deepStrictEqual(FC.validate('gonogo', { approvalMode: 'both' }), [], 'only approvals have a kind');
});
