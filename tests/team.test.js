// Tests for js/core/team.js (pure): performers of a field, the version team, who may perform, unstaffed positions, the two approval kinds and go/no-go slots (docs/VERSION_TEAM_DESIGN.md).
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const TEAM = require('../js/core/team.js');

const meta = { rev: 1, by: { id: 'usr_x', name: 'x' }, at: '2026-12-04T09:00:00.000Z', note: '', history: [] };
const acc = (performers) => Object.assign({}, meta, { performers });
const field = (id, type, performers, over) => Object.assign({ id, def: Object.assign({ type, label: id, hidden: false, config: {} }, over || {}), access: acc(performers) }, type === 'heading' || type === 'info' ? { access: undefined } : {});
const stage = (id, items, hidden) => ({ id, def: { title: id, hidden: !!hidden }, items });
const member = (hidden) => Object.assign({}, meta, { hidden: !!hidden });
const docOf = (stages, team) => ({ stages, team: team || {} });
const T = (...pairs) => { const out = {}; pairs.forEach(([k, h]) => { out[k] = member(h); }); return out; };

// ---------- performersSpec / validatePerformers ----------

test('performersSpec reads "all" and a position list; the element metadata is not content', () => {
  assert.deepStrictEqual(TEAM.performersSpec(field('a', 'text', 'all')), { mode: 'all', positions: [], damaged: false });
  assert.deepStrictEqual(TEAM.performersSpec(field('a', 'text', ['dev', 'qa'])), { mode: 'positions', positions: ['dev', 'qa'], damaged: false });
});

test('performersSpec: a display-only field has no performers and is not damaged', () => {
  ['heading', 'info'].forEach((type) => assert.deepStrictEqual(TEAM.performersSpec(field('h', type, undefined)), { mode: 'none', positions: [], damaged: false }, type));
});

test('performersSpec: a value field without an access element, or with a malformed one, is damaged (closed for everyone)', () => {
  const missing = field('a', 'text', 'all'); delete missing.access;
  const bad = [undefined, null, 'dev', [], ['dev', 'dev'], ['Dev'], ['dev x'], [5], ['dev', ''], Array.from({ length: 51 }, (_, i) => 'p' + i)];
  assert.strictEqual(TEAM.performersSpec(missing).damaged, true, 'no element');
  bad.forEach((p) => assert.strictEqual(TEAM.performersSpec(field('a', 'text', p)).damaged, true, JSON.stringify(p)));
  const extra = field('a', 'text', ['dev']); extra.access.responsible = [];
  assert.strictEqual(TEAM.performersSpec(extra).damaged, true, 'an extra key');
  const notObject = field('a', 'text', ['dev']); notObject.access = 'x';
  assert.strictEqual(TEAM.performersSpec(notObject).damaged, true, 'a non-object element');
  assert.deepStrictEqual(TEAM.performersSpec(field('a', 'text', ['dev'])).positions, ['dev'], 'a damaged read never leaks positions');
  assert.deepStrictEqual(TEAM.performersSpec(field('a', 'text', [])), { mode: 'none', positions: [], damaged: true });
});

test('performersSpec: "all" is damaged on go/no-go and on an approval of kind "all" (counted per position), fine on a plain approval', () => {
  assert.strictEqual(TEAM.performersSpec(field('g', 'gonogo', 'all')).damaged, true);
  assert.strictEqual(TEAM.performersSpec(field('a', 'approval', 'all', { config: { approvalMode: 'all' } })).damaged, true);
  assert.strictEqual(TEAM.performersSpec(field('a', 'approval', 'all', { config: { approvalMode: 'any' } })).damaged, false);
  assert.strictEqual(TEAM.performersSpec(field('a', 'approval', 'all')).damaged, false, 'a missing approvalMode reads as "any"');
  assert.strictEqual(TEAM.performersSpec(field('a', 'approval', ['qa'], { config: { approvalMode: 'all' } })).damaged, false);
});

test('validatePerformers: exactly {performers}; "all" or 1..50 unique position ids; "all" is refused where positions are counted', () => {
  const ok = (c, o) => assert.deepStrictEqual(TEAM.validatePerformers(c, o || { type: 'text' }), [], JSON.stringify(c));
  const bad = (c, o) => assert.ok(TEAM.validatePerformers(c, o || { type: 'text' }).length > 0, JSON.stringify(c) + ' ' + JSON.stringify(o));
  ok({ performers: 'all' });
  ok({ performers: ['dev'] });
  ok({ performers: Array.from({ length: 50 }, (_, i) => 'p' + i) });
  bad({ performers: [] });
  bad({ performers: ['dev', 'dev'] });
  bad({ performers: ['Dev'] });
  bad({ performers: Array.from({ length: 51 }, (_, i) => 'p' + i) });
  bad({ performers: 'dev' });
  bad({});
  bad({ performers: ['dev'], extra: 1 });
  bad({ performers: ['dev'], rev: 2 }, { type: 'text' });
  bad(null);
  bad(['dev']);
  bad({ performers: 'all' }, { type: 'gonogo' });
  bad({ performers: 'all' }, { type: 'approval', approvalMode: 'all' });
  ok({ performers: 'all' }, { type: 'approval', approvalMode: 'any' });
  ok({ performers: ['qa'] }, { type: 'gonogo' });
  bad({ performers: ['qa'] }, { type: 'heading' });
});

// ---------- team keys and index ----------

test('teamKey and parseTeamKey round-trip; a malformed key is refused', () => {
  assert.strictEqual(TEAM.teamKey('qa', 'usr_a0000001'), 'qa:usr_a0000001');
  assert.deepStrictEqual(TEAM.parseTeamKey('qa:usr_a0000001'), { positionId: 'qa', userId: 'usr_a0000001' });
  ['', 'qa', ':usr_a', 'qa:', 'QA:usr_a', 'qa:usr a', 'qa:usr:a', 'qa::usr_a', 5, null].forEach((k) => assert.strictEqual(TEAM.parseTeamKey(k), null, String(k)));
});

test('teamIndex: assigned users per position, the distinct members, hidden rows skipped', () => {
  const idx = TEAM.teamIndex(docOf([], T(['qa:usr_a', false], ['qa:usr_b', false], ['dev:usr_a', false], ['dev:usr_c', true])));
  assert.deepStrictEqual(idx.byPosition, { qa: ['usr_a', 'usr_b'], dev: ['usr_a'] });
  assert.deepStrictEqual(idx.members.slice().sort(), ['usr_a', 'usr_b']);
  assert.deepStrictEqual([idx.damagedKeys, idx.damagedMap], [[], false]);
});

test('teamIndex: a bad key or a non-object element is skipped and reported, never crashes; a missing team is empty', () => {
  const idx = TEAM.teamIndex(docOf([], { 'qa:usr_a': member(false), 'nope': member(false), 'dev:usr_b': null, 'dev:usr_c': 'x', 'QA:usr_d': member(false) }));
  assert.deepStrictEqual(idx.byPosition, { qa: ['usr_a'] });
  assert.deepStrictEqual(idx.damagedKeys.slice().sort(), ['QA:usr_d', 'dev:usr_b', 'dev:usr_c', 'nope']);
  assert.deepStrictEqual(TEAM.teamIndex({ stages: [] }), { byPosition: {}, members: [], damagedKeys: [], damagedMap: false });
  assert.deepStrictEqual(TEAM.teamIndex(null).members, []);
});

test('teamIndex: a team that is not an object is a damaged map with nobody on it', () => {
  [[], 'x', 5, null].forEach((team) => {
    const idx = TEAM.teamIndex({ stages: [], team });
    assert.strictEqual(idx.damagedMap, true, JSON.stringify(team));
    assert.deepStrictEqual(idx.members, []);
  });
});

// ---------- positions of a document ----------

test('positionsOfDoc: positions of visible fields of visible stages, once each, in order of appearance; "all", display-only, hidden and damaged fields add none', () => {
  const doc = docOf([
    stage('s1', [field('a', 'text', ['qa', 'dev']), field('b', 'text', 'all'), field('h', 'heading', undefined), field('c', 'text', ['dev', 'sec']), field('d', 'text', ['hid'], { hidden: true }), field('e', 'text', 'bad')]),
    stage('s2', [field('f', 'text', ['gone'])], true),
    stage('s3', [field('g', 'approval', ['ops'])])
  ]);
  assert.deepStrictEqual(TEAM.positionsOfDoc(doc), ['qa', 'dev', 'sec', 'ops']);
  assert.deepStrictEqual(TEAM.positionsOfDoc({ stages: [] }), []);
});

test('stagePositions: the union of the positions of the stage fields that are visible', () => {
  const s = stage('s1', [field('a', 'text', ['qa']), field('b', 'text', ['qa', 'dev']), field('c', 'text', ['hid'], { hidden: true }), field('d', 'text', 'all')]);
  assert.deepStrictEqual(TEAM.stagePositions(s), ['qa', 'dev']);
});

test('unstaffedPositions: a position with nobody visible on the team, however many fields use it', () => {
  const doc = docOf([stage('s1', [field('a', 'text', ['qa', 'dev']), field('b', 'text', ['sec'])])], T(['qa:usr_a', false], ['dev:usr_b', true], ['other:usr_c', false]));
  assert.deepStrictEqual(TEAM.unstaffedPositions(doc), ['dev', 'sec']);
  assert.deepStrictEqual(TEAM.unstaffedPositions(doc, TEAM.teamIndex(doc)), ['dev', 'sec'], 'a given index gives the same answer');
});

// ---------- who performs ----------

const world = () => docOf([stage('s1', [
  field('plain', 'text', ['qa']), field('both', 'text', ['qa', 'dev']), field('everyone', 'text', 'all'), field('lonely', 'text', ['sec'])
])], T(['qa:usr_qa', false], ['dev:usr_dev', false], ['qa:usr_gone', true]));
const itemOf = (doc, id) => doc.stages[0].items.find((i) => i.id === id);

test('canPerform: a team member of one of the field positions, nobody else; a non-member cannot fill a field', () => {
  const doc = world(); const idx = TEAM.teamIndex(doc);
  assert.strictEqual(TEAM.canPerform('usr_qa', itemOf(doc, 'plain'), idx), true);
  assert.strictEqual(TEAM.canPerform('usr_dev', itemOf(doc, 'plain'), idx), false, 'on the team, but in another position');
  assert.strictEqual(TEAM.canPerform('usr_dev', itemOf(doc, 'both'), idx), true);
  assert.strictEqual(TEAM.canPerform('usr_out', itemOf(doc, 'both'), idx), false, 'not on the team');
  assert.strictEqual(TEAM.canPerform('usr_gone', itemOf(doc, 'plain'), idx), false, 'removed from the team (hidden)');
});

test('canPerform: "all" means every team member (any position) and not a non-member', () => {
  const doc = world(); const idx = TEAM.teamIndex(doc);
  assert.strictEqual(TEAM.canPerform('usr_qa', itemOf(doc, 'everyone'), idx), true);
  assert.strictEqual(TEAM.canPerform('usr_dev', itemOf(doc, 'everyone'), idx), true);
  assert.strictEqual(TEAM.canPerform('usr_out', itemOf(doc, 'everyone'), idx), false);
});

test('canPerform: a field whose position nobody holds is locked for everyone; the assignee of the value changes nothing', () => {
  const doc = world(); const idx = TEAM.teamIndex(doc);
  const lonely = itemOf(doc, 'lonely');
  lonely.value = Object.assign({}, meta, { data: {}, na: null, dueDate: null, assignee: 'usr_qa' });
  ['usr_qa', 'usr_dev', 'usr_out', 'usr_boss'].forEach((u) => assert.strictEqual(TEAM.canPerform(u, lonely, idx), false, u));
});

test('canPerform: a damaged or display-only field is closed to everyone, even a team member', () => {
  const doc = world(); const idx = TEAM.teamIndex(doc);
  assert.strictEqual(TEAM.canPerform('usr_qa', field('x', 'text', 'garbage'), idx), false);
  assert.strictEqual(TEAM.canPerform('usr_qa', field('h', 'heading', undefined), idx), false);
});

test('performersOf lists each distinct team member of the field positions; "all" lists the whole team; unstaffed or damaged lists nobody', () => {
  const doc = docOf([stage('s1', [field('a', 'text', ['qa', 'dev']), field('b', 'text', 'all'), field('c', 'text', ['sec']), field('d', 'text', 'garbage')])], T(['qa:usr_a', false], ['dev:usr_a', false], ['dev:usr_b', false]));
  const idx = TEAM.teamIndex(doc);
  const of = (id) => TEAM.performersOf(itemOf(doc, id), idx).slice().sort();
  assert.deepStrictEqual(of('a'), ['usr_a', 'usr_b']);
  assert.deepStrictEqual(of('b'), ['usr_a', 'usr_b']);
  assert.deepStrictEqual(of('c'), []);
  assert.deepStrictEqual(of('d'), []);
});

test('assigning or replacing a person in a position moves every field of that position to them at once, with no field edit', () => {
  const doc = docOf([stage('s1', [field('a', 'text', ['qa']), field('b', 'checklist', ['qa']), field('c', 'text', ['dev'])])], T(['qa:usr_old', false]));
  const can = (u, id) => TEAM.canPerform(u, itemOf(doc, id), TEAM.teamIndex(doc));
  assert.deepStrictEqual(['a', 'b', 'c'].map((id) => can('usr_new', id)), [false, false, false]);
  doc.team['qa:usr_new'] = member(false);
  assert.deepStrictEqual(['a', 'b', 'c'].map((id) => can('usr_new', id)), [true, true, false], 'assigned');
  doc.team['qa:usr_old'] = member(true);
  assert.deepStrictEqual(['a', 'b'].map((id) => can('usr_old', id)), [false, false], 'replaced: the old one loses them');
  assert.deepStrictEqual(['a', 'b'].map((id) => can('usr_new', id)), [true, true]);
});

test('waitingFor: the positions a locked field waits for ("*" for "all" with an empty team); a field with at least one staffed position waits for nothing', () => {
  const doc = docOf([stage('s1', [field('a', 'text', ['qa', 'dev']), field('b', 'text', ['sec', 'ops']), field('c', 'text', 'all'), field('d', 'text', 'garbage')])], T(['qa:usr_a', false]));
  const idx = TEAM.teamIndex(doc);
  assert.deepStrictEqual(TEAM.waitingFor(itemOf(doc, 'a'), idx), []);
  assert.deepStrictEqual(TEAM.waitingFor(itemOf(doc, 'b'), idx), ['sec', 'ops']);
  assert.deepStrictEqual(TEAM.waitingFor(itemOf(doc, 'c'), idx), []);
  assert.deepStrictEqual(TEAM.waitingFor(itemOf(doc, 'c'), TEAM.teamIndex({ stages: [] })), ['*']);
  assert.deepStrictEqual(TEAM.waitingFor(itemOf(doc, 'd'), idx), []);
});

test('lockedCount: how many visible fields stay locked while a position is unstaffed ("N שדות יהיו נעולים")', () => {
  const doc = docOf([
    stage('s1', [field('a', 'text', ['sec']), field('b', 'text', ['sec', 'qa']), field('c', 'text', ['sec'], { hidden: true }), field('d', 'text', ['ops'])]),
    stage('s2', [field('e', 'text', ['sec'])], true)
  ], T(['qa:usr_a', false]));
  const idx = TEAM.teamIndex(doc);
  assert.strictEqual(TEAM.lockedCount(doc, 'sec', idx), 1, 'a (b is open through qa; c and the s2 stage are hidden)');
  assert.strictEqual(TEAM.lockedCount(doc, 'ops', idx), 1);
  assert.strictEqual(TEAM.lockedCount(doc, 'qa', idx), 0, 'qa is staffed');
});

test('itemsWithoutPerformers: visible value fields whose performers are missing or invalid, with their stage', () => {
  const noAccess = field('n', 'text', 'all'); delete noAccess.access;
  const doc = docOf([
    stage('s1', [field('ok', 'text', ['qa']), noAccess, field('bad', 'text', []), field('h', 'heading', undefined), field('hid', 'text', 'x', { hidden: true }), field('g', 'gonogo', 'all')]),
    stage('s2', [field('z', 'text', 'x')], true)
  ]);
  assert.deepStrictEqual(TEAM.itemsWithoutPerformers(doc).map((r) => [r.stageId, r.itemId]), [['s1', 'n'], ['s1', 'bad'], ['s1', 'g']]);
});

// ---------- approval kinds and slots ----------

const approval = (mode, perf, entries, data) => {
  const it = field('ap', 'approval', perf, mode ? { config: { approvalMode: mode } } : {});
  it.value = Object.assign({}, meta, { data: data || {}, entries });
  return it;
};
const entry = (decision, by) => Object.assign({}, meta, { by: by || meta.by, data: { decision, comment: '' } });

test('approvalModeOf: only an approval marked "all" is "all"; anything else reads as "any"', () => {
  assert.strictEqual(TEAM.approvalModeOf(field('a', 'approval', ['qa'], { config: { approvalMode: 'all' } })), 'all');
  assert.strictEqual(TEAM.approvalModeOf(field('a', 'approval', ['qa'], { config: { approvalMode: 'any' } })), 'any');
  assert.strictEqual(TEAM.approvalModeOf(field('a', 'approval', ['qa'], { config: { approvalMode: 'bogus' } })), 'any');
  assert.strictEqual(TEAM.approvalModeOf(field('a', 'approval', ['qa'])), 'any');
  assert.strictEqual(TEAM.approvalModeOf(field('t', 'text', ['qa'], { config: { approvalMode: 'all' } })), 'any');
});

test('isApproved, kind "any": the stored decision is enough (by any performer); isRejected likewise', () => {
  assert.strictEqual(TEAM.isApproved(approval('any', ['qa'], undefined, { decision: 'approved' })), true);
  assert.strictEqual(TEAM.isApproved(approval(null, ['qa'], undefined, { decision: 'pending' })), false);
  assert.strictEqual(TEAM.isRejected(approval('any', ['qa'], undefined, { decision: 'rejected' })), true);
  assert.strictEqual(TEAM.isRejected(approval('any', ['qa'], undefined, { decision: 'approved' })), false);
  assert.strictEqual(TEAM.isApproved(approval('any', ['qa'], { qa: entry('approved') }, {})), false, 'entries mean nothing to an "any" approval');
});

test('isApproved, kind "all": every position of the field has an approved entry; one missing, pending or rejected is not enough', () => {
  const need = (entries) => TEAM.isApproved(approval('all', ['qa', 'dev'], entries));
  assert.strictEqual(need({ qa: entry('approved'), dev: entry('approved') }), true);
  assert.strictEqual(need({ qa: entry('approved') }), false);
  assert.strictEqual(need({ qa: entry('approved'), dev: entry('pending') }), false);
  assert.strictEqual(need({ qa: entry('approved'), dev: entry('rejected') }), false);
  assert.strictEqual(need(undefined), false);
  assert.strictEqual(TEAM.isApproved(approval('all', 'garbage', { qa: entry('approved') })), false, 'a damaged field is never approved');
});

test('isRejected, kind "all": any one position rejecting rejects the field', () => {
  assert.strictEqual(TEAM.isRejected(approval('all', ['qa', 'dev'], { qa: entry('approved'), dev: entry('rejected') })), true);
  assert.strictEqual(TEAM.isRejected(approval('all', ['qa', 'dev'], { qa: entry('approved') })), false);
});

test('a position added to an approved "all" approval makes it incomplete again; an entry of a position that left the field is ignored', () => {
  const entries = { qa: entry('approved'), dev: entry('approved') };
  assert.strictEqual(TEAM.isApproved(approval('all', ['qa', 'dev'], entries)), true);
  assert.strictEqual(TEAM.isApproved(approval('all', ['qa', 'dev', 'sec'], entries)), false, 'sec has not approved');
  assert.strictEqual(TEAM.isApproved(approval('all', ['qa'], entries)), true, 'dev left the field');
  assert.strictEqual(TEAM.isRejected(approval('all', ['qa'], { qa: entry('approved'), dev: entry('rejected') })), false, 'the rejection of a position that left does not count');
});

test('an approval belongs to the position: it stays after the approver is replaced or removed from the team', () => {
  const doc = docOf([stage('s1', [approval('all', ['qa'], { qa: entry('approved', { id: 'usr_old', name: 'old' }) })])], T(['qa:usr_old', false]));
  const item = doc.stages[0].items[0];
  assert.strictEqual(TEAM.isApproved(item), true);
  doc.team['qa:usr_old'] = member(true);
  doc.team['qa:usr_new'] = member(false);
  assert.strictEqual(TEAM.isApproved(item), true, 'still approved after the replacement');
  assert.strictEqual(TEAM.canActForSlot('usr_new', item, 'qa', TEAM.teamIndex(doc)), true, 'the new holder may change it, like any edit');
  assert.strictEqual(item.value.entries.qa.by.id, 'usr_old', 'who really approved stays in the entry');
});

test('slotKeys: the positions of a go/no-go field and of an "all" approval; none for any other field or a damaged one', () => {
  assert.deepStrictEqual(TEAM.slotKeys(field('g', 'gonogo', ['qa', 'dev'])), ['qa', 'dev']);
  assert.deepStrictEqual(TEAM.slotKeys(approval('all', ['qa', 'sec'])), ['qa', 'sec']);
  assert.deepStrictEqual(TEAM.slotKeys(approval('any', ['qa'])), []);
  assert.deepStrictEqual(TEAM.slotKeys(field('t', 'text', ['qa'])), []);
  assert.deepStrictEqual(TEAM.slotKeys(field('g', 'gonogo', 'all')), [], 'damaged');
});

test('canActForSlot: one vote per position; a member of that position may act for it, a member of another position may not, one in both may act for each', () => {
  const doc = docOf([stage('s1', [field('g', 'gonogo', ['qa', 'dev']), field('t', 'text', ['qa'])])], T(['qa:usr_q', false], ['dev:usr_d', false], ['qa:usr_both', false], ['dev:usr_both', false], ['dev:usr_off', true]));
  const idx = TEAM.teamIndex(doc);
  const g = itemOf(doc, 'g');
  assert.strictEqual(TEAM.canActForSlot('usr_q', g, 'qa', idx), true);
  assert.strictEqual(TEAM.canActForSlot('usr_q', g, 'dev', idx), false, "another position's slot");
  assert.strictEqual(TEAM.canActForSlot('usr_d', g, 'qa', idx), false);
  assert.strictEqual(TEAM.canActForSlot('usr_both', g, 'qa', idx), true);
  assert.strictEqual(TEAM.canActForSlot('usr_both', g, 'dev', idx), true);
  assert.strictEqual(TEAM.canActForSlot('usr_off', g, 'dev', idx), false, 'removed from the team');
  assert.strictEqual(TEAM.canActForSlot('usr_q', g, 'sec', idx), false, 'a key that is not a position of the field');
  assert.strictEqual(TEAM.canActForSlot('usr_q', itemOf(doc, 't'), 'qa', idx), false, 'a plain field has no slots');
});

test('canActForSlot: an unstaffed position cannot vote, whoever asks', () => {
  const doc = docOf([stage('s1', [field('g', 'gonogo', ['qa', 'dev'])])], T(['qa:usr_q', false]));
  assert.strictEqual(TEAM.canActForSlot('usr_q', doc.stages[0].items[0], 'dev', TEAM.teamIndex(doc)), false);
});

test('reserved names are never positions: a team key "constructor:alice" is damaged and skipped, performers ["constructor"] are damaged, and nothing throws or reads an inherited member', () => {
  assert.strictEqual(TEAM.parseTeamKey('constructor:alice'), null);
  assert.strictEqual(TEAM.parseTeamKey('prototype:alice'), null);
  assert.strictEqual(TEAM.parseTeamKey('__proto__:alice'), null);
  const idx = TEAM.teamIndex(docOf([], T(['constructor:alice', false], ['dev:bob', false])));
  assert.deepStrictEqual(idx.damagedKeys, ['constructor:alice']);
  assert.deepStrictEqual(idx.byPosition, { dev: ['bob'] });
  assert.deepStrictEqual(idx.members, ['bob']);
  assert.deepStrictEqual(TEAM.usersAt(idx, 'constructor'), [], 'an inherited property is nobody');
  assert.deepStrictEqual(TEAM.usersAt(idx, 'dev'), ['bob']);
  ['constructor', 'prototype'].forEach((p) => {
    const f = field('a', 'text', [p]);
    assert.strictEqual(TEAM.performersSpec(f).damaged, true, p);
    assert.ok(TEAM.validatePerformers({ performers: [p] }, { type: 'text' }).length > 0, p);
    assert.strictEqual(TEAM.canPerform('alice', f, idx), false, p);
    assert.deepStrictEqual(TEAM.performersOf(f, idx), [], p);
  });
  const doc = docOf([stage('s1', [field('a', 'text', ['constructor']), field('b', 'text', ['dev'])])], T(['dev:bob', false]));
  assert.deepStrictEqual(TEAM.positionsOfDoc(doc), ['dev'], 'a damaged field names no position');
  assert.deepStrictEqual(TEAM.unstaffedPositions(doc), []);
  assert.deepStrictEqual(TEAM.itemsWithoutPerformers(doc).map((e) => e.itemId), ['a']);
});

test('fieldCount: how many visible fields of visible stages name a position, locked or not (the "N שדות" column of the team table)', () => {
  const doc = docOf([
    stage('s1', [field('a', 'text', ['sec']), field('b', 'text', ['sec', 'qa']), field('c', 'text', ['sec'], { hidden: true }), field('d', 'text', ['ops']), field('e', 'text', 'all')]),
    stage('s2', [field('f', 'text', ['sec'])], true)
  ], T(['qa:usr_a', false]));
  assert.strictEqual(TEAM.fieldCount(doc, 'sec'), 2, 'a and b (c is hidden, f is in a hidden stage, e is for everyone)');
  assert.strictEqual(TEAM.fieldCount(doc, 'qa'), 1);
  assert.strictEqual(TEAM.fieldCount(doc, 'nobody'), 0);
});
