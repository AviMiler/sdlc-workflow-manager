// Tests for compute.stageForNow / versionHealth / healthOfDoc: the dashboard's current stage and health (on time, at risk, late, on hold, neutral when released/cancelled).
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const C = require('../js/model/compute.js');
const E = require('../js/core/elements.js');
const { DANA, T0, T1, item, stage, makeVersionDoc } = require('./helpers/fixtures.js');

const NOW = new Date(2026, 11, 10, 12, 0, 0); // local noon, 2026-12-10

const done = (it) => { it.value = E.applyChange(it.value, { data: { done: true }, na: null, dueDate: null }, DANA, T1, ''); };
const setMeta = (doc, key, value) => { doc.meta[key] = E.applyChange(doc.meta[key], { value }, DANA, T1, ''); };
const hide = (target) => { target.def = E.applyChange(target.def, Object.assign({}, E.contentOf(target.def), { hidden: true }), DANA, T1, ''); };
/** A version with the given stages [id, title, items]; planned far away and status "development" so health is "ok" unless a test says otherwise. */
function mk(stages, meta) {
  const doc = makeVersionDoc();
  doc.stages = stages.map(([id, title, items], i) => stage(id, title, items, { order: 10 * (i + 1) }));
  setMeta(doc, 'plannedRelease', '2027-03-01');
  Object.keys(meta || {}).forEach((k) => setMeta(doc, k, meta[k]));
  return doc;
}
const task = (id, req) => item(id, 'task', id, { requirement: req || 'block' });
const base = { status: 'development', plannedRelease: '2027-03-01', pastDue: false, blockedCount: 0, overdueCount: 0 };
const health = (over) => C.versionHealth(Object.assign({}, base, over), NOW);

// ---------- stageForNow ----------

test('stageForNow picks the first stage that is not done and counts it among the visible ones', () => {
  const a = task('itm_a0000001');
  const doc = mk([['stg_aaaaaaaa', 'פיתוח', [a]], ['stg_bbbbbbbb', 'בדיקות', [task('itm_b0000001')]], ['stg_cccccccc', 'שחרור', [task('itm_c0000001')]]]);
  done(a);
  assert.deepStrictEqual(C.stageForNow(doc), { id: 'stg_bbbbbbbb', title: 'בדיקות', index: 2, total: 3, allDone: false });
});

test('stageForNow is the first stage when nothing is done, and the last one when everything is', () => {
  const a = task('itm_a0000001');
  const b = task('itm_b0000001');
  const doc = mk([['stg_aaaaaaaa', 'פיתוח', [a]], ['stg_bbbbbbbb', 'שחרור', [b]]]);
  assert.strictEqual(C.stageForNow(doc).id, 'stg_aaaaaaaa');
  done(a);
  done(b);
  assert.deepStrictEqual(C.stageForNow(doc), { id: 'stg_bbbbbbbb', title: 'שחרור', index: 2, total: 2, allDone: true });
});

test('stageForNow skips hidden stages and does not count them', () => {
  const doc = mk([['stg_aaaaaaaa', 'פיתוח', [task('itm_a0000001')]], ['stg_bbbbbbbb', 'בדיקות', [task('itm_b0000001')]]]);
  hide(doc.stages[0]);
  assert.deepStrictEqual(C.stageForNow(doc), { id: 'stg_bbbbbbbb', title: 'בדיקות', index: 1, total: 1, allDone: false });
});

test('stageForNow treats a stage with only optional fields, or none, as passed', () => {
  const doc = mk([['stg_aaaaaaaa', 'פיתוח', [task('itm_a0000001', 'optional')]], ['stg_bbbbbbbb', 'ריק', []], ['stg_cccccccc', 'שחרור', [task('itm_c0000001')]]]);
  assert.strictEqual(C.stageForNow(doc).id, 'stg_cccccccc');
  assert.strictEqual(C.stageForNow(doc).index, 3);
});

test('stageForNow: when only optional-only stages remain after the done ones, the last stage is current and all are done', () => {
  const a = task('itm_a0000001');
  const doc = mk([['stg_aaaaaaaa', 'פיתוח', [a]], ['stg_bbbbbbbb', 'תיעוד', [task('itm_b0000001', 'optional')]]]);
  done(a);
  assert.deepStrictEqual(C.stageForNow(doc), { id: 'stg_bbbbbbbb', title: 'תיעוד', index: 2, total: 2, allDone: true });
});

test('stageForNow returns null without visible stages', () => {
  const doc = mk([['stg_aaaaaaaa', 'פיתוח', [task('itm_a0000001')]]]);
  assert.deepStrictEqual(C.stageForNow(doc), { id: 'stg_aaaaaaaa', title: 'פיתוח', index: 1, total: 1, allDone: false });
  hide(doc.stages[0]);
  assert.strictEqual(C.stageForNow(doc), null);
  assert.strictEqual(C.stageForNow({ stages: [] }), null);
});

// ---------- versionHealth ----------

test('health is ok for an active version with nothing wrong and a far date', () => {
  assert.strictEqual(health({}), 'ok');
});

test('health is late for a past planned date or an overdue field', () => {
  assert.strictEqual(health({ pastDue: true }), 'late');
  assert.strictEqual(health({ overdueCount: 1 }), 'late');
});

test('health is risk for a blocked field (also a rejected approval or no-go, which count as blocked)', () => {
  assert.strictEqual(health({ blockedCount: 2 }), 'risk');
});

test('late beats risk', () => {
  assert.strictEqual(health({ pastDue: true, blockedCount: 1 }), 'late');
});

test('release within 7 days is risk unless the last stage is done; the edges are today and today+7', () => {
  assert.strictEqual(health({ plannedRelease: '2026-12-10' }), 'risk');
  assert.strictEqual(health({ plannedRelease: '2026-12-17' }), 'risk');
  assert.strictEqual(health({ plannedRelease: '2026-12-18' }), 'ok');
  assert.strictEqual(health({ plannedRelease: '2026-12-09', pastDue: true }), 'late');
  assert.strictEqual(health({ plannedRelease: '2026-12-12', status: 'development', lastStageDone: true }), 'ok');
  assert.strictEqual(health({ plannedRelease: '2026-12-12', status: 'development', lastStageDone: true, blockedCount: 1 }), 'risk');
});

test('on hold beats late and risk', () => {
  assert.strictEqual(health({ status: 'on_hold', pastDue: true, blockedCount: 1, overdueCount: 3 }), 'on_hold');
});

test('released and cancelled versions are neutral whatever else holds', () => {
  assert.strictEqual(health({ status: 'released', pastDue: true, blockedCount: 1 }), 'released');
  assert.strictEqual(health({ status: 'cancelled', overdueCount: 1 }), 'cancelled');
});

test('a missing or malformed planned date never makes a version at risk by date', () => {
  assert.strictEqual(health({ plannedRelease: '' }), 'ok');
  assert.strictEqual(health({ plannedRelease: 'soon' }), 'ok');
});

// ---------- configurable risk rule ----------

const withRule = (rule, over) => C.versionHealth(Object.assign({}, base, over), NOW, rule);

test('the default risk rule is blocked + release within 7 days, and an undefined or invalid rule means the default', () => {
  assert.deepStrictEqual(C.DEFAULT_RISK_RULE, { blocked: true, soonRules: [{ stage: 'last', days: 7 }] });
  assert.strictEqual(withRule(undefined, { plannedRelease: '2026-12-17' }), 'risk');
  assert.strictEqual(withRule({ blocked: 'yes', soonRules: [{ stage: 'last', days: 7 }] }, { blockedCount: 1 }), 'risk', 'an invalid rule falls back to the default as a whole');
  assert.strictEqual(withRule({ blocked: true, soonRules: [{ stage: 'last', days: 99 }] }, { plannedRelease: '2026-12-17' }), 'risk');
  assert.strictEqual(withRule({ blocked: true, soonRules: [{ stage: 'last', days: 99 }] }, { plannedRelease: '2026-12-18' }), 'ok');
});

test('isRiskRule accepts exactly {blocked:boolean, soonRules:[{stage,days 0-60}]}: max 10, one per stage, no other keys; the old 3-key shape is invalid', () => {
  const ok = (rule) => assert.strictEqual(C.isRiskRule(rule), true, JSON.stringify(rule));
  const no = (rule) => assert.strictEqual(C.isRiskRule(rule), false, JSON.stringify(rule));
  ok({ blocked: false, soonRules: [] });
  ok({ blocked: true, soonRules: [{ stage: 'last', days: 60 }, { stage: 'stg_aaaaaaaa', days: 0 }] });
  ok({ blocked: true, soonRules: Array.from({ length: 10 }, (_, i) => ({ stage: 'stg_' + i, days: 1 })) });
  no({ blocked: true, soonRules: Array.from({ length: 11 }, (_, i) => ({ stage: 'stg_' + i, days: 1 })) });
  no({ blocked: true, soonRules: [{ stage: 'last', days: 7 }, { stage: 'last', days: 3 }] });
  no({ blocked: true, soonRules: [{ stage: 'stg_a', days: 7 }, { stage: 'stg_a', days: 3 }] });
  [null, undefined, 'x', [], {}, { blocked: true }, { soonRules: [] }, { blocked: 1, soonRules: [] }, { blocked: true, soonRules: 'x' }, { blocked: true, soonRules: {} }, { blocked: true, soonRules: [], extra: 1 },
    { blocked: true, soon: true, soonDays: 7 }, { blocked: true, soon: false, soonDays: 7, soonRules: [] },
    { blocked: true, soonRules: [{ stage: 'last', days: 61 }] }, { blocked: true, soonRules: [{ stage: 'last', days: -1 }] }, { blocked: true, soonRules: [{ stage: 'last', days: 2.5 }] },
    { blocked: true, soonRules: [{ stage: 'last', days: '7' }] }, { blocked: true, soonRules: [{ stage: 'last', days: NaN }] }, { blocked: true, soonRules: [{ stage: '', days: 7 }] },
    { blocked: true, soonRules: [{ stage: 7, days: 7 }] }, { blocked: true, soonRules: [{ stage: 'last' }] }, { blocked: true, soonRules: [{ days: 7 }] }, { blocked: true, soonRules: [{ stage: 'last', days: 7, x: 1 }] },
    { blocked: true, soonRules: [null] }, { blocked: true, soonRules: ['last'] }].forEach(no);
});

test('riskRuleOrDefault: a valid rule comes back as a fresh copy; the old 3-key shape and anything invalid read as the WHOLE default; the default is never shared', () => {
  assert.deepStrictEqual(C.DEFAULT_RISK_RULE, { blocked: true, soonRules: [{ stage: 'last', days: 7 }] });
  const rule = { blocked: false, soonRules: [{ stage: 'stg_a', days: 3 }] };
  const copy = C.riskRuleOrDefault(rule);
  assert.deepStrictEqual(copy, rule);
  copy.soonRules[0].days = 9;
  assert.strictEqual(rule.soonRules[0].days, 3);
  assert.deepStrictEqual(C.riskRuleOrDefault({ blocked: false, soon: false, soonDays: 3 }), { blocked: true, soonRules: [{ stage: 'last', days: 7 }] });
  const d = C.riskRuleOrDefault(undefined);
  d.soonRules[0].days = 1;
  assert.strictEqual(C.riskRuleOrDefault(null).soonRules[0].days, 7);
});

test('blocked off: a blocked field alone is no longer risk, but a release soon still is', () => {
  const rule = { blocked: false, soonRules: [{ stage: 'last', days: 7 }] };
  assert.strictEqual(withRule(rule, { blockedCount: 3 }), 'ok');
  assert.strictEqual(withRule(rule, { blockedCount: 3, plannedRelease: '2026-12-12' }), 'risk');
});

test('soon off: a release within days is no longer risk, but a blocked field still is', () => {
  const rule = { blocked: true, soonRules: [] };
  assert.strictEqual(withRule(rule, { plannedRelease: '2026-12-11' }), 'ok');
  assert.strictEqual(withRule(rule, { plannedRelease: '2026-12-11', blockedCount: 1 }), 'risk');
});

test('both off: only ok or late (and the neutral statuses)', () => {
  const off = { blocked: false, soonRules: [] };
  assert.strictEqual(withRule(off, { blockedCount: 5, plannedRelease: '2026-12-10' }), 'ok');
  assert.strictEqual(withRule(off, { pastDue: true, blockedCount: 5 }), 'late');
  assert.strictEqual(withRule(off, { status: 'on_hold' }), 'on_hold');
  assert.strictEqual(withRule(off, { status: 'released', blockedCount: 1 }), 'released');
});

test('a rule\'s days set the window: 0 is only today, 14 reaches two weeks, and a version whose last stage is done is never risk by date', () => {
  const days = (n) => ({ blocked: true, soonRules: [{ stage: 'last', days: n }] });
  assert.strictEqual(withRule(days(0), { plannedRelease: '2026-12-10' }), 'risk');
  assert.strictEqual(withRule(days(0), { plannedRelease: '2026-12-11' }), 'ok');
  assert.strictEqual(withRule(days(14), { plannedRelease: '2026-12-24' }), 'risk');
  assert.strictEqual(withRule(days(14), { plannedRelease: '2026-12-25' }), 'ok');
  assert.strictEqual(withRule(days(3), { plannedRelease: '2026-12-14' }), 'ok');
  assert.strictEqual(withRule(days(14), { plannedRelease: '2026-12-24', status: 'development', lastStageDone: true }), 'ok');
  assert.strictEqual(withRule(days(14), { plannedRelease: '2026-12-24', stageDone: { last: true } }), 'ok');
  assert.strictEqual(withRule(days(14), { plannedRelease: '2026-12-24', stageDone: { last: false } }), 'risk');
});

test('several soon rules: ANY rule that fires makes the version risky; each rule has its own days and its own stage', () => {
  const rule = { blocked: false, soonRules: [{ stage: 'last', days: 2 }, { stage: 'stg_test', days: 14 }] };
  const open = { last: false, stg_test: false };
  assert.strictEqual(withRule(rule, { plannedRelease: '2026-12-12', stageDone: open }), 'risk', 'the last rule alone fires (2 days)');
  assert.strictEqual(withRule(rule, { plannedRelease: '2026-12-20', stageDone: open }), 'risk', 'only the test-stage rule fires (14 days)');
  assert.strictEqual(withRule(rule, { plannedRelease: '2026-12-20', stageDone: { last: false, stg_test: true } }), 'ok', 'the test stage is done: its rule is off, the last rule is out of its 2 days');
  assert.strictEqual(withRule(rule, { plannedRelease: '2026-12-12', stageDone: { last: true, stg_test: false } }), 'risk', 'the last stage is done but the test stage is not and 2 days <= 14');
  assert.strictEqual(withRule(rule, { plannedRelease: '2026-12-25', stageDone: open }), 'ok', 'beyond every rule\'s days');
  assert.strictEqual(withRule(rule, { plannedRelease: '2026-12-09', stageDone: open }), 'ok', 'a release date in the past never counts as soon');
  assert.strictEqual(withRule(rule, { plannedRelease: '2026-12-12', stageDone: { last: true, stg_test: true } }), 'ok');
});

test('a soon rule whose stage is missing in the version (no key in stageDone) is ignored: it neither fires nor errors; the other rules still count', () => {
  const rule = { blocked: false, soonRules: [{ stage: 'stg_gone', days: 30 }] };
  assert.strictEqual(withRule(rule, { plannedRelease: '2026-12-11', stageDone: { last: false } }), 'ok');
  assert.strictEqual(withRule(rule, { plannedRelease: '2026-12-11', stageDone: {} }), 'ok');
  assert.strictEqual(withRule(rule, { plannedRelease: '2026-12-11' }), 'ok', 'a hand-built row without stageDone: only "last" can be judged');
  const two = { blocked: false, soonRules: [{ stage: 'stg_gone', days: 30 }, { stage: 'last', days: 5 }] };
  assert.strictEqual(withRule(two, { plannedRelease: '2026-12-12', stageDone: { last: false } }), 'risk');
  assert.strictEqual(withRule(two, { plannedRelease: '2026-12-11' }), 'risk', 'a row with only lastStageDone absent counts "last" as not done (as before)');
});

test('stageDoneMap: "last" is the last visible stage; every visible stage is keyed by origin.templateStageId (else its own id); hidden stages have no key; optional-only/empty stages are passed', () => {
  const a = task('itm_a0000001');
  const doc = mk([['stg_aaaaaaaa', 'פיתוח', [a]], ['stg_bbbbbbbb', 'בדיקות', [task('itm_b0000001')]], ['stg_cccccccc', 'שחרור', [task('itm_c0000001')]], ['stg_dddddddd', 'סיום', []]]);
  doc.stages[0].origin = { templateStageId: 'tpl_stage_dev' };
  doc.stages[1].origin = { templateStageId: 'tpl_stage_qa' };
  done(a);
  hide(doc.stages[2]);
  assert.deepStrictEqual(C.stageDoneMap(doc), { last: true, tpl_stage_dev: true, tpl_stage_qa: false, stg_dddddddd: true });
  assert.deepStrictEqual(C.stageDoneMap({ stages: [] }), {});
  assert.strictEqual(C.lastStageDone(doc), true);
});

test('healthOfDoc with per-stage rules: a rule on the test stage fires while it is open and stops once it is done, whatever the last stage does; a rule on a missing stage is ignored', () => {
  const a = task('itm_a0000001');
  const b = task('itm_b0000001');
  const doc = mk([['stg_aaaaaaaa', 'פיתוח', [a]], ['stg_bbbbbbbb', 'בדיקות', [b]], ['stg_cccccccc', 'שחרור', [task('itm_c0000001')]]], { plannedRelease: '2026-12-15' });
  doc.stages.forEach((s) => { s.origin = { templateStageId: 'tpl_' + s.id }; });
  const rule = (stage, days) => ({ blocked: false, soonRules: [{ stage, days }] });
  assert.strictEqual(C.healthOfDoc(doc, NOW, rule('tpl_stg_aaaaaaaa', 5)), 'risk');
  assert.strictEqual(C.healthOfDoc(doc, NOW, rule('tpl_stg_aaaaaaaa', 4)), 'ok', '5 days away, window 4');
  done(a);
  assert.strictEqual(C.healthOfDoc(doc, NOW, rule('tpl_stg_aaaaaaaa', 5)), 'ok', 'the development stage is done');
  assert.strictEqual(C.healthOfDoc(doc, NOW, rule('tpl_stg_bbbbbbbb', 5)), 'risk');
  assert.strictEqual(C.healthOfDoc(doc, NOW, rule('last', 5)), 'risk', 'the last stage is still open');
  done(b);
  done(doc.stages[2].items[0]);
  assert.strictEqual(C.healthOfDoc(doc, NOW, rule('last', 5)), 'ok', 'dynamic: the last stage is done');
  hide(doc.stages[2]);
  doc.stages[1].items[0].value = E.applyChange(doc.stages[1].items[0].value, { data: {}, na: null, dueDate: null }, DANA, T1, '');
  assert.strictEqual(C.healthOfDoc(doc, NOW, rule('last', 5)), 'risk', 'hiding the last stage moves "last" to the test stage, which is open again');
  assert.strictEqual(C.healthOfDoc(doc, NOW, rule('tpl_stg_cccccccc', 5)), 'ok', 'a hidden stage: its rule is ignored');
  assert.strictEqual(C.healthOfDoc(doc, NOW, rule('tpl_nowhere', 5)), 'ok', 'a stage the version never had: ignored');
});

// ---------- healthOfDoc ----------

test('healthOfDoc reads the version state: an overdue field makes it late', () => {
  const doc = mk([['stg_aaaaaaaa', 'פיתוח', [task('itm_a0000001')]]]);
  assert.strictEqual(C.healthOfDoc(doc, NOW), 'ok');
  const d = item('itm_d0000001', 'task', 'פרט', { requirement: 'block' });
  d.value = E.applyChange(d.value, { data: {}, na: null, dueDate: '2026-12-01' }, DANA, T1, '');
  doc.stages[0].items.push(d);
  assert.strictEqual(C.healthOfDoc(doc, NOW), 'late');
});

test('healthOfDoc: a blocked field is risk, a past planned date is late, on hold is on_hold', () => {
  const blocked = item('itm_s0000001', 'status', 'מצב', { requirement: 'block' });
  blocked.value = E.applyChange(blocked.value, { data: { status: 'blocked' }, na: null, dueDate: null }, DANA, T1, '');
  const doc = mk([['stg_aaaaaaaa', 'פיתוח', [blocked]]]);
  assert.strictEqual(C.healthOfDoc(doc, NOW), 'risk');
  setMeta(doc, 'plannedRelease', '2026-12-01');
  assert.strictEqual(C.healthOfDoc(doc, NOW), 'late');
  setMeta(doc, 'status', 'on_hold');
  assert.strictEqual(C.healthOfDoc(doc, NOW), 'on_hold');
  setMeta(doc, 'status', 'released');
  assert.strictEqual(C.healthOfDoc(doc, NOW), 'released');
});

// ---------- versions.summarize ----------

test('summarize carries health, the current stage and the distinct visible team users', () => {
  const V = require('../js/model/versions.js');
  const doc = mk([['stg_aaaaaaaa', 'פיתוח', [task('itm_a0000001')]], ['stg_bbbbbbbb', 'בדיקות', [item('itm_b0000001', 'task', 'ב', { requirement: 'block', performers: ['dba'] })]]]);
  const mkTeam = (key, hidden) => { doc.team[key] = E.newElement({ hidden: !!hidden }, DANA, T0); };
  mkTeam('dev:usr_aaaaaaaa');
  mkTeam('qa:usr_aaaaaaaa');
  mkTeam('qa:usr_bbbbbbbb');
  mkTeam('dba:usr_cccccccc', true);
  mkTeam('qa:usr_bbbbbbbb');
  const row = V.summarize(doc, { productName: (id) => id, userName: (id) => id }, NOW);
  assert.strictEqual(row.health, 'ok');
  assert.deepStrictEqual(row.currentStage, { id: 'stg_aaaaaaaa', title: 'פיתוח', index: 1, total: 2, allDone: false });
  assert.deepStrictEqual(row.teamUserIds, ['usr_aaaaaaaa', 'usr_bbbbbbbb']);
  assert.deepStrictEqual(row.unstaffedPositions, ['dba']);
  assert.strictEqual(row.unstaffed, 1);
  setMeta(doc, 'status', 'on_hold');
  assert.strictEqual(V.summarize(doc, { productName: (id) => id, userName: (id) => id }, NOW).health, 'on_hold');
});

test('healthOfDoc takes the rule too: the same document is risk by default and ok when its blocked field is switched off', () => {
  const blocked = item('itm_s0000001', 'status', 'מצב', { requirement: 'block' });
  blocked.value = E.applyChange(blocked.value, { data: { status: 'blocked' }, na: null, dueDate: null }, DANA, T1, '');
  const doc = mk([['stg_aaaaaaaa', 'פיתוח', [blocked]]]);
  assert.strictEqual(C.healthOfDoc(doc, NOW), 'risk');
  assert.strictEqual(C.healthOfDoc(doc, NOW, { blocked: false, soonRules: [{ stage: 'last', days: 7 }] }), 'ok');
  setMeta(doc, 'plannedRelease', '2026-12-20');
  assert.strictEqual(C.healthOfDoc(doc, NOW, { blocked: false, soonRules: [{ stage: 'last', days: 14 }] }), 'risk');
});

test('summarize applies the rule of the version\'s template from ctx.riskRule(origin.templateId), and the default without it or without an origin template', () => {
  const V = require('../js/model/versions.js');
  const blocked = item('itm_s0000001', 'status', 'מצב', { requirement: 'block' });
  blocked.value = E.applyChange(blocked.value, { data: { status: 'blocked' }, na: null, dueDate: null }, DANA, T1, '');
  const doc = mk([['stg_aaaaaaaa', 'פיתוח', [blocked]]]);
  doc.origin = { templateId: 'tpl_rule0001', templateRev: 1 };
  const ctx = (riskRule) => ({ productName: (id) => id, userName: (id) => id, riskRule });
  assert.strictEqual(V.summarize(doc, ctx(undefined), NOW).health, 'risk');
  const seen = [];
  const off = V.summarize(doc, ctx((id) => { seen.push(id); return { blocked: false, soonRules: [{ stage: 'last', days: 7 }] }; }), NOW);
  assert.strictEqual(off.health, 'ok');
  assert.deepStrictEqual(off.riskRule, { blocked: false, soonRules: [{ stage: 'last', days: 7 }] }, 'the row carries the rule it was judged by');
  assert.deepStrictEqual(V.summarize(doc, ctx(undefined), NOW).riskRule, C.DEFAULT_RISK_RULE);
  assert.deepStrictEqual(seen, ['tpl_rule0001'], 'the rule is looked up by the version\'s template, not its system');
  assert.strictEqual(off.blockedItems.length, 1, 'the blocked-field alert itself is unchanged');
  assert.deepStrictEqual(off.alerts, ['שדה חסום']);
  const orphan = Object.assign({}, doc, { origin: undefined });
  const asked = [];
  assert.strictEqual(V.summarize(orphan, ctx((id) => { asked.push(id); return { blocked: false, soonRules: [] }; }), NOW).health, 'risk', 'no origin template: the default');
  assert.deepStrictEqual(asked, [], 'nothing to look up');
  assert.strictEqual(V.summarize(doc, ctx(() => ({ blocked: false })), NOW).health, 'risk', 'an invalid rule from the lookup: the whole default');
});
