// Tests for js/model/permissionsRequired.js: which permission objects a dirty map / whole-file operation needs (one test per mapping row), the exemptions and evaluate().
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const RQ = require('../js/model/permissionsRequired.js');
const E = require('../js/core/elements.js');
const TEAM = require('../js/core/team.js');
const { item } = require('./helpers/fixtures.js');
const { el, makePerms, makeUsers, makeVersion, PRD, PRD2, DANA, YOSI, T0 } = require('./helpers/permFixtures.js');

const d = (content, baseRev) => ({ baseRev: baseRev === undefined ? 1 : baseRev, newContent: content, note: '' });
const added = (content) => d(content, null);
const VFILE = 'versions/' + PRD + '__4.2.0__ab12.json';
const V = { productId: PRD, versionId: 'ver_test0001', memberIds: [DANA.id], managerIds: [] };
const pos = (id) => ({ kind: 'position', id });
/** The fixtures version with Dana assigned to every position it uses (dev, qa, dba), so memberIds is [Dana]. */
const fresh = () => makeVersion(['dev:' + DANA.id, 'qa:' + DANA.id, 'dba:' + DANA.id]);
const TI = () => TEAM.teamIndex(fresh());
const spec = (positions) => ({ mode: 'positions', positions, damaged: false });
const run = (dirty, doc, file, actor) => RQ.requiredObjects(dirty, doc || fresh(), { file: file || VFILE, actor: actor || DANA });
const one = (res, path) => res.requirements.filter((r) => r.path === path);
const objectsOf = (r) => r.anyOf.map((a) => a.object);
/** The single requirement of `path`, asserted to exist exactly once. */
function only(res, path) {
  const r = one(res, path);
  assert.strictEqual(r.length, 1, 'requirements for ' + path + ': ' + JSON.stringify(res));
  return r[0];
}
const isClean = (res) => res.exempt.length === 0 && res.invalid.length === 0;

test('fileKind classifies tool paths and rejects look-alikes', () => {
  assert.strictEqual(RQ.fileKind('versions/a.json'), 'version');
  assert.strictEqual(RQ.fileKind('archive/2026/a.json'), 'archivedVersion');
  assert.strictEqual(RQ.fileKind('templates/tpl_a.json'), 'template');
  assert.strictEqual(RQ.fileKind('config/settings.json'), 'settings');
  assert.strictEqual(RQ.fileKind('config/users.json'), 'users');
  assert.strictEqual(RQ.fileKind('config/permissions.json'), 'permissions');
  assert.strictEqual(RQ.fileKind('versions/sub/a.json'), 'unknown');
  assert.strictEqual(RQ.fileKind('versions/../config/users.json'), 'unknown');
  assert.strictEqual(RQ.fileKind('archive/x/a.json'), 'unknown');
  assert.strictEqual(RQ.fileKind('config/other.json'), 'unknown');
});

// --- version files -----------------------------------------------------------------------------------------------------------
test('version meta fields (all but productId and status) need version.meta.edit in the version scope', () => {
  ['name', 'versionNumber', 'tags', 'plannedRelease', 'jiraLink', 'notes'].forEach((f) => {
    const res = run({ ['meta.' + f]: d({ value: 'x' }) });
    const r = only(res, 'meta.' + f);
    assert.deepStrictEqual(r.anyOf, [{ object: 'version.meta.edit', scope: V }], f);
    assert.ok(isClean(res), f);
  });
});

test('meta.releaseManager is no longer a version field: writing it is an unknown path', () => {
  const res = run({ 'meta.releaseManager': d({ value: 'usr_yosi0001' }) });
  assert.deepStrictEqual(res.requirements, []);
  assert.deepStrictEqual(res.invalid, [{ path: 'meta.releaseManager', reason: 'unknown-path' }]);
});

test('changing meta.productId needs meta.edit here AND ownership of the new system', () => {
  const res = run({ 'meta.productId': d({ value: PRD2 }) });
  const rs = one(res, 'meta.productId');
  assert.strictEqual(rs.length, 2);
  assert.deepStrictEqual(rs[0].anyOf, [{ object: 'version.meta.edit', scope: V }]);
  assert.deepStrictEqual(rs[1].anyOf, [{ tier: 'owner', productId: PRD2 }]);
});

test('a status change other than release needs version.status.set, including reopening a released version', () => {
  assert.deepStrictEqual(only(run({ 'meta.status': d({ value: 'testing' }) }), 'meta.status').anyOf, [{ object: 'version.status.set', scope: V }]);
  assert.deepStrictEqual(only(run({ 'meta.status': d({ value: 'cancelled' }) }), 'meta.status').anyOf, [{ object: 'version.status.set', scope: V }]);
  const released = fresh();
  released.meta.status = el({ value: 'released' });
  assert.deepStrictEqual(only(run({ 'meta.status': d({ value: 'development' }) }, released), 'meta.status').anyOf, [{ object: 'version.status.set', scope: V }]);
});

test('releasing needs version.release, plus version.gate.override when the gate would ask for confirmation', () => {
  const res = run({ 'meta.status': d({ value: 'released' }) });
  const rs = one(res, 'meta.status');
  assert.deepStrictEqual(rs.map(objectsOf), [['version.release'], ['version.gate.override']], 'warn gate with incomplete fields needs the override');
  assert.deepStrictEqual(rs[0].anyOf[0].scope, V);
  const off = fresh();
  off.rules = el({ releaseGate: 'off', requireNoteOnOverride: true });
  assert.deepStrictEqual(one(run({ 'meta.status': d({ value: 'released' }) }, off), 'meta.status').map(objectsOf), [['version.release']]);
});

test('releasing under an enforce gate with blockers is blocked outright; the preview counts the edits in the same save', () => {
  const doc = fresh();
  doc.rules = el({ releaseGate: 'enforce', requireNoteOnOverride: true });
  doc.stages.forEach((s) => s.items.forEach((i) => { if (i.id !== 'itm_task0001') i.def = el(Object.assign(E.contentOf(i.def), { hidden: true })); }));
  const blocked = one(run({ 'meta.status': d({ value: 'released' }) }, doc), 'meta.status');
  assert.ok(blocked.some((r) => r.gate === 'blocked'), 'task is block-level and not done');
  const withFill = run({ 'meta.status': d({ value: 'released' }), 'item:itm_task0001.value': d({ data: { done: true }, na: null, dueDate: null }) }, doc);
  assert.ok(!one(withFill, 'meta.status').some((r) => r.gate === 'blocked'), 'completing the field in the same save clears the gate');
});

test('rules, structure and field-definition edits need their version objects', () => {
  const res = run({
    rules: d({ releaseGate: 'off', requireNoteOnOverride: true }), 'stage:stg_aaaaaaaa.def': d({ title: 'x' }), 'stage:stg_aaaaaaaa': added({ def: {}, items: [] }),
    'item:itm_task0001': added({ def: { type: 'text', label: 'x' }, access: el({ performers: ['dev'] }) }), 'item:itm_task0001.def': d({ label: 'y' })
  });
  assert.deepStrictEqual(only(res, 'rules').anyOf, [{ object: 'version.rules.edit', scope: V }]);
  ['stage:stg_aaaaaaaa.def', 'stage:stg_aaaaaaaa', 'item:itm_task0001', 'item:itm_task0001.def'].forEach((p) => {
    assert.deepStrictEqual(only(res, p).anyOf, [{ object: 'version.structure.edit', scope: V }], p);
  });
});

test('no def write opens a path around version.structure.edit: even a url-only change of an old embed item is a structure edit', () => {
  const doc = fresh();
  doc.stages[0].items.push(item('itm_embd0001', 'embed', 'Dash', { config: { url: 'https://a.example', height: 400 } }));
  const base = E.contentOf(doc.stages[0].items[3].def);
  const urlOnly = Object.assign({}, base, { config: Object.assign({}, base.config, { url: 'https://b.example' }) });
  assert.deepStrictEqual(only(run({ 'item:itm_embd0001.def': d(urlOnly) }, doc), 'item:itm_embd0001.def').anyOf, [{ object: 'version.structure.edit', scope: V }]);
  const textUrl = Object.assign({}, E.contentOf(doc.stages[0].items[1].def), { config: { url: 'x' } });
  assert.deepStrictEqual(only(run({ 'item:itm_text0001.def': d(textUrl) }, doc), 'item:itm_text0001.def').anyOf, [{ object: 'version.structure.edit', scope: V }]);
});

test('linked screens need version.screens.edit', () => {
  const res = run({ 'screen:scr_aaaaaaaa': added({ name: 'x', url: 'https://example.com', order: 10, hidden: false }) });
  assert.deepStrictEqual(only(res, 'screen:scr_aaaaaaaa').anyOf, [{ object: 'version.screens.edit', scope: V }]);
});

test('filling a field value or a list row needs the perform tier on the STORED performers and the STORED team of the version', () => {
  const res = run({ 'item:itm_task0001.value': d({ data: { done: true } }), 'item:itm_chk00001.value.entries.ent_login001': d({ data: { checked: true } }) });
  assert.deepStrictEqual(only(res, 'item:itm_task0001.value').anyOf, [{ tier: 'perform', spec: spec(['dev']), team: TI() }]);
  assert.deepStrictEqual(only(res, 'item:itm_chk00001.value.entries.ent_login001').anyOf, [{ tier: 'perform', spec: spec(['dev']), team: TI() }]);
  const everyone = fresh();
  everyone.stages[0].items[0].access = el({ performers: 'all' });
  assert.deepStrictEqual(only(run({ 'item:itm_task0001.value': d({ data: { done: true } }) }, everyone), 'item:itm_task0001.value').anyOf, [{ tier: 'perform', spec: { mode: 'all', positions: [], damaged: false }, team: TI() }]);
});

test('a save that edits the performers of a field cannot loosen the perform check of that same field: the stored performers decide', () => {
  const listed = fresh();
  listed.stages[0].items[0].access = el({ performers: ['qa'] });
  const res = run({ 'item:itm_task0001.access': d({ performers: ['dev'] }), 'item:itm_task0001.value': d({ data: { done: true } }) }, listed);
  assert.deepStrictEqual(only(res, 'item:itm_task0001.value').anyOf, [{ tier: 'perform', spec: spec(['qa']), team: TI() }]);
});

test('a team change in the same save never grants: the perform tier carries the STORED team (adding yourself and filling in one save is refused by evaluate)', () => {
  const doc = makeVersion(['qa:' + DANA.id]);
  const res = run({ 'team:dev:usr_yosi0001': added({ hidden: false }), 'item:itm_task0001.value': d({ data: { done: true } }) }, doc);
  assert.deepStrictEqual(only(res, 'item:itm_task0001.value').anyOf, [{ tier: 'perform', spec: spec(['dev']), team: TEAM.teamIndex(doc) }]);
  assert.deepStrictEqual(TEAM.teamIndex(doc).byPosition, { qa: [DANA.id] });
});

test('an approval decision (kind "any") is a perform of the field, a comment edit too', () => {
  const decide = run({ 'item:itm_appr0001.value': d({ data: { decision: 'approved', comment: '' }, na: null, dueDate: null }) });
  assert.deepStrictEqual(only(decide, 'item:itm_appr0001.value').anyOf, [{ tier: 'perform', spec: spec(['qa']), team: TI() }]);
});

test('a go/no-go vote needs the slot tier of its own position; a position the field does not list is invalid', () => {
  const vote = run({ 'item:itm_gng00001.value.entries.qa': d({ data: { vote: 'go', comment: '' } }) });
  assert.deepStrictEqual(only(vote, 'item:itm_gng00001.value.entries.qa').anyOf, [{ tier: 'slot', spec: spec(['qa', 'dba']), team: TI(), key: 'qa' }]);
  const stranger = run({ 'item:itm_gng00001.value.entries.dev': d({ data: { vote: 'go', comment: '' } }) });
  assert.strictEqual(stranger.invalid.length, 1);
  assert.strictEqual(stranger.invalid[0].path, 'item:itm_gng00001.value.entries.dev');
  assert.strictEqual(stranger.invalid[0].reason, 'role-not-configured');
  const legacyKey = run({ ['item:itm_gng00001.value.entries.u-' + YOSI.id]: d({ data: { vote: 'go', comment: '' } }) });
  assert.strictEqual(legacyKey.invalid[0].reason, 'role-not-configured', 'a per-user slot does not exist any more');
  const sameVote = fresh();
  sameVote.stages[1].items[0].value = el({ data: {}, na: null, dueDate: null });
  sameVote.stages[1].items[0].value.entries = { qa: el({ data: { vote: 'go', comment: '' } }) };
  assert.strictEqual(only(run({ 'item:itm_gng00001.value.entries.qa': d({ data: { vote: 'go', comment: 'later' } }) }, sameVote), 'item:itm_gng00001.value.entries.qa').anyOf[0].tier, 'slot', 'a comment-only edit of a slot belongs to whoever may act for it');
});

test('an approval of kind "all" works per position like a go/no-go: slot tier, one entry per position', () => {
  const doc = fresh();
  doc.stages[0].items[2].def.config = Object.assign({}, doc.stages[0].items[2].def.config, { approvalMode: 'all' });
  doc.stages[0].items[2].access = el({ performers: ['qa', 'dba'] });
  const res = run({ 'item:itm_appr0001.value.entries.dba': d({ data: { decision: 'approved', comment: '' } }), 'item:itm_appr0001.value.entries.dev': d({ data: { decision: 'approved', comment: '' } }) }, doc);
  assert.deepStrictEqual(only(res, 'item:itm_appr0001.value.entries.dba').anyOf, [{ tier: 'slot', spec: spec(['qa', 'dba']), team: TEAM.teamIndex(doc), key: 'dba' }]);
  assert.deepStrictEqual(res.invalid.map((i) => [i.path, i.reason]), [['item:itm_appr0001.value.entries.dev', 'role-not-configured']]);
});

test('changing the approval kind and writing the value or an entry of the same field in one save is invalid (the kind says where the decision lives); retyping a decision field and filling it too', () => {
  const doc = fresh();
  const def = E.contentOf(doc.stages[0].items[2].def);
  const toAll = Object.assign({}, def, { config: Object.assign({}, def.config, { approvalMode: 'all' }) });
  const mixed = run({ 'item:itm_appr0001.def': d(toAll), 'item:itm_appr0001.value': d({ data: { decision: 'approved', comment: '' } }) }, doc);
  assert.deepStrictEqual(mixed.invalid.map((i) => i.path), ['item:itm_appr0001.value']);
  const alone = run({ 'item:itm_appr0001.def': d(Object.assign({}, def, { label: 'x' })), 'item:itm_appr0001.value': d({ data: { decision: 'approved', comment: '' } }) }, doc);
  assert.deepStrictEqual(alone.invalid, [], 'editing something else of the def is fine');
  const retype = run({ 'item:itm_appr0001.def': d(Object.assign({}, def, { type: 'text', config: {} })), 'item:itm_appr0001.value': d({ data: { text: 'x' } }) }, doc);
  assert.strictEqual(retype.invalid.length, 1);
});

test('a manager element is {hidden} only and needs the manager tier', () => {
  const ok = run({ 'manager:usr_yosi0001': added({ hidden: false }) });
  assert.deepStrictEqual(only(ok, 'manager:usr_yosi0001').anyOf, [{ tier: 'manager', scope: V }]);
  assert.strictEqual(run({ 'manager:usr_yosi0001': added({ hidden: false, via: 'x' }) }).invalid.length, 1);
  assert.strictEqual(run({ 'manager:usr_yosi0001': added({ hidden: 'yes' }) }).invalid.length, 1);
  assert.strictEqual(run({ 'manager:usr_yosi0001': added({}) }).invalid.length, 1);
});

test('a version file edited through save never reaches the archive: archive paths are invalid', () => {
  const res = RQ.requiredObjects({ 'meta.notes': d({ value: 'x' }) }, fresh(), { file: 'archive/2026/a.json', actor: DANA });
  assert.deepStrictEqual(res.requirements, []);
  assert.strictEqual(res.invalid.length, 1);
});

test('paths of the wrong kind for the file, unparsable paths and unknown files are invalid, never silently allowed', () => {
  ['def', 'products', 'user:usr_x', 'enforcement', 'positionRole:qa', 'membership:prd_a:usr_b', 'owner:prd_a:usr_b'].forEach((p) => {
    const res = run({ [p]: d({}) });
    assert.strictEqual(res.invalid.length, 1, p);
    assert.strictEqual(res.requirements.length, 0, p);
  });
  const bad = run({ 'not a path': d({}), 'member:__proto__': d({}) });
  assert.strictEqual(bad.invalid.length, 2);
  assert.ok(bad.invalid.every((i) => i.reason === 'unknown-path'));
  const unknownFile = RQ.requiredObjects({ 'meta.notes': d({}) }, {}, { file: 'config/other.json', actor: DANA });
  assert.strictEqual(unknownFile.invalid.length, 1);
});

// --- templates ----------------------------------------------------------------------------------------------------------------
test('every template edit needs template.edit (global)', () => {
  const tpl = { schemaVersion: 3, id: 'tpl_a', rev: 1, def: {}, rules: {}, stages: [] };
  ['def', 'rules', 'stage:stg_aaaaaaaa', 'stage:stg_aaaaaaaa.def', 'item:itm_task0001', 'item:itm_task0001.def'].forEach((p) => {
    const content = p === 'item:itm_task0001' ? { def: { type: 'text', label: 'x' }, access: el({ performers: ['dev'] }) } : {};
    const res = RQ.requiredObjects({ [p]: d(content) }, tpl, { file: 'templates/tpl_a.json', actor: DANA });
    assert.deepStrictEqual(only(res, p).anyOf, [{ object: 'template.edit', scope: null }], p);
  });
  const performers = RQ.requiredObjects({ 'item:itm_task0001.access': d({ performers: ['qa'] }) }, { stages: [{ id: 'stg_a', items: [item('itm_task0001', 'task', 'x')] }] }, { file: 'templates/tpl_a.json', actor: DANA });
  assert.deepStrictEqual(only(performers, 'item:itm_task0001.access').anyOf, [{ object: 'template.edit', scope: null }], 'performers of a template field');
  const noAccess = RQ.requiredObjects({ 'item:itm_new00001': added({ def: { type: 'text', label: 'x' } }) }, tpl, { file: 'templates/tpl_a.json', actor: DANA });
  assert.strictEqual(noAccess.invalid.length, 1, 'a template field is added with performers too');
  const res = RQ.requiredObjects({ 'item:itm_task0001.value': d({}) }, tpl, { file: 'templates/tpl_a.json', actor: DANA });
  assert.strictEqual(res.invalid.length, 1, 'templates have no values');
});

// --- settings -----------------------------------------------------------------------------------------------------------------
test('settings: products need products.manage; positions, legacy roles and parameters need settings.manage', () => {
  const ctx = { file: 'config/settings.json', actor: DANA };
  assert.deepStrictEqual(only(RQ.requiredObjects({ products: d({ list: [] }) }, {}, ctx), 'products').anyOf, [{ object: 'products.manage', scope: null }]);
  ['positions', 'roles', 'archiveAfterDays', 'refreshSeconds'].forEach((p) => {
    assert.deepStrictEqual(only(RQ.requiredObjects({ [p]: d({ list: [] }) }, {}, ctx), p).anyOf, [{ object: 'settings.manage', scope: null }], p);
  });
  assert.strictEqual(RQ.requiredObjects({ enforcement: d('on') }, {}, ctx).invalid.length, 1);
});

test('settings: an old per-system riskRule in a products entry (dropped 2026-12-17) is ignored: any value needs products.manage only and is never refused; a riskRule path in settings is unknown', () => {
  const ctx = { file: 'config/settings.json', actor: DANA };
  const prod = (riskRule) => ({ list: [{ id: PRD, name: 'A', hidden: false }, Object.assign({ id: PRD2, name: 'B', hidden: false }, riskRule === undefined ? {} : { riskRule })] });
  [undefined, { blocked: false, soonRules: [{ stage: 'last', days: 0 }] }, { blocked: true, soonRules: [{ stage: 'last', days: 61 }] }, { blocked: 'yes' }, null, 'risk', []].forEach((rule) => {
    const res = RQ.requiredObjects({ products: d(prod(rule)) }, {}, ctx);
    assert.ok(isClean(res), JSON.stringify(rule));
    assert.deepStrictEqual(only(res, 'products').anyOf, [{ object: 'products.manage', scope: null }], JSON.stringify(rule));
  });
  assert.deepStrictEqual(RQ.requiredObjects({ riskRule: d({ blocked: true, soonRules: [{ stage: 'last', days: 7 }] }) }, {}, ctx).invalid, [{ path: 'riskRule', reason: 'unknown-path' }]);
});

test('template: the riskRule element needs template.edit (not products.manage) and must be exactly {blocked:boolean, soon:boolean, soonDays:integer 0-60}; anything else is forbidden-content', () => {
  const ctx = { file: 'templates/tpl_a.json', actor: DANA };
  [{ blocked: false, soonRules: [{ stage: 'last', days: 0 }] }, { blocked: true, soonRules: [] }].forEach((rule) => {
    [d(rule), added(rule)].forEach((entry) => {
      const res = RQ.requiredObjects({ riskRule: entry }, {}, ctx);
      assert.ok(isClean(res), JSON.stringify(rule));
      assert.deepStrictEqual(only(res, 'riskRule').anyOf, [{ object: 'template.edit', scope: null }]);
    });
  });
  [{ blocked: true, soonRules: [{ stage: 'last', days: 61 }] }, { blocked: true, soon: true, soonDays: -1 }, { blocked: true, soon: true, soonDays: 1.5 }, { blocked: true, soon: true, soonDays: '7' },
    { blocked: 'yes', soonRules: [{ stage: 'last', days: 7 }] }, { blocked: true, soon: 1, soonDays: 7 }, { blocked: true, soon: true }, { blocked: true, soon: true, soonDays: 7, extra: true },
    { blocked: true, soon: true, soonDays: 7, rev: 3 }, { blocked: true, soonRules: [{ stage: 'last', days: 7 }, { stage: 'last', days: 3 }] },
    { blocked: true, soonRules: Array.from({ length: 11 }, (_, i) => ({ stage: 'stg_' + i, days: 1 })) }, { blocked: true, soonRules: [{ stage: 'last', days: 7.5 }] },
    null, 'risk', [], {}].forEach((bad) => {
    const res = RQ.requiredObjects({ riskRule: d(bad) }, {}, ctx);
    assert.deepStrictEqual(res.invalid, [{ path: 'riskRule', reason: 'forbidden-content' }], JSON.stringify(bad));
    assert.strictEqual(res.requirements.length, 0, 'a refused content asks for nothing');
  });
});

test('version: there is no riskRule path in a version file (no copy, no version-level editing)', () => {
  assert.deepStrictEqual(run({ riskRule: d({ blocked: true, soonRules: [{ stage: 'last', days: 7 }] }) }).invalid, [{ path: 'riskRule', reason: 'unknown-path' }]);
});

test('settings: versionManagerGrants needs permissions.manage (not settings.manage); only an exact {list} of allowed unique ids is accepted', () => {
  const ctx = { file: 'config/settings.json', actor: DANA };
  const p = 'versionManagerGrants';
  const ok = RQ.requiredObjects({ [p]: d({ list: ['version.release', 'version.meta.edit'] }) }, {}, ctx);
  assert.deepStrictEqual(only(ok, p).anyOf, [{ object: 'permissions.manage', scope: null }]);
  assert.ok(isClean(ok));
  assert.deepStrictEqual(only(RQ.requiredObjects({ [p]: added({ list: [] }) }, {}, ctx), p).anyOf, [{ object: 'permissions.manage', scope: null }], 'the first write (an empty list) too');
  [{ list: ['permissions.manage'] }, { list: ['version.release', 'version.release'] }, { list: 'version.release' }, { list: [5] }, {}, { list: [], extra: 1 }, ['version.release'], 'x'].forEach((bad) => {
    const res = RQ.requiredObjects({ [p]: d(bad) }, {}, ctx);
    assert.deepStrictEqual(res.invalid, [{ path: p, reason: 'forbidden-content' }], JSON.stringify(bad));
    assert.deepStrictEqual(res.requirements, [], JSON.stringify(bad));
  });
});

// --- users --------------------------------------------------------------------------------------------------------------------
const usersFresh = () => makeUsers({
  [DANA.id]: { name: 'דנה', positions: ['qa'] },
  usr_prov0001: { name: 'מראש', positions: ['qa'], status: 'provisioned' },
  usr_pend0001: { name: 'ממתין', positions: [], requestedPositions: ['qa'], status: 'pending' },
  usr_hide0001: { name: 'מוסתר', positions: [], hidden: true }
});
const uctx = (actor) => ({ file: 'config/users.json', actor });
const contentOf = (doc, id, patch) => Object.assign(E.contentOf(doc.users[id]), patch || {});
const PERMS_ONLY = [{ object: 'permissions.manage', scope: null }];
const registration = (over) => Object.assign({ name: 'יוסי', nationalId: '111111118', positions: [], requestedPositions: ['qa'], status: 'pending', hidden: false }, over || {});

test('users: a person registering themself as pending with no positions is exempt', () => {
  const res = RQ.requiredObjects({ ['user:' + YOSI.id]: added(registration()) }, usersFresh(), uctx(YOSI));
  assert.deepStrictEqual(res.exempt.map((e) => e.path), ['user:' + YOSI.id]);
  assert.deepStrictEqual(res.requirements, []);
});

test('users: registration is NOT exempt for someone else, with positions, active status, direct roles, legacy roles or hidden', () => {
  const cases = [
    ['for another user', 'usr_other0001', registration(), YOSI], ['with positions', YOSI.id, registration({ positions: ['qa'] }), YOSI],
    ['already active', YOSI.id, registration({ status: 'active' }), YOSI], ['with direct roles', YOSI.id, registration({ directRoles: ['role_admin'] }), YOSI],
    ['with legacy roles', YOSI.id, registration({ roles: ['qa'] }), YOSI], ['hidden', YOSI.id, registration({ hidden: true }), YOSI]
  ];
  cases.forEach(([label, id, content, actor]) => {
    const res = RQ.requiredObjects({ ['user:' + id]: added(content) }, usersFresh(), uctx(actor));
    assert.strictEqual(res.exempt.length, 0, label);
    assert.deepStrictEqual(only(res, 'user:' + id).anyOf, PERMS_ONLY, label);
  });
});

test('users: the claim of a provisioned record is exempt only for that user and only as status -> active', () => {
  const doc = usersFresh();
  const claim = RQ.requiredObjects({ 'user:usr_prov0001': d(contentOf(doc, 'usr_prov0001', { status: 'active' })) }, doc, uctx({ id: 'usr_prov0001', name: 'מראש' }));
  assert.deepStrictEqual(claim.exempt.map((e) => e.path), ['user:usr_prov0001']);
  const withPositions = RQ.requiredObjects({ 'user:usr_prov0001': d(contentOf(doc, 'usr_prov0001', { status: 'active', positions: ['qa', 'dev'] })) }, doc, uctx({ id: 'usr_prov0001', name: 'מראש' }));
  assert.strictEqual(withPositions.exempt.length, 0);
  assert.deepStrictEqual(only(withPositions, 'user:usr_prov0001').anyOf, PERMS_ONLY);
  const byOther = RQ.requiredObjects({ 'user:usr_prov0001': d(contentOf(doc, 'usr_prov0001', { status: 'active' })) }, doc, uctx(YOSI));
  assert.strictEqual(byOther.exempt.length, 0);
  const pendingToActive = RQ.requiredObjects({ 'user:usr_pend0001': d(contentOf(doc, 'usr_pend0001', { status: 'active' })) }, doc, uctx({ id: 'usr_pend0001', name: 'ממתין' }));
  assert.strictEqual(pendingToActive.exempt.length, 0, 'a pending user cannot approve themself');
  assert.deepStrictEqual(only(pendingToActive, 'user:usr_pend0001').anyOf, PERMS_ONLY);
});

test('users: editing your own name is exempt; with any other key, for a non-active or hidden record, or for someone else it needs permissions.manage', () => {
  const doc = usersFresh();
  const ok = RQ.requiredObjects({ ['user:' + DANA.id]: d(contentOf(doc, DANA.id, { name: 'דנה כהן' })) }, doc, uctx(DANA));
  assert.deepStrictEqual(ok.exempt.map((e) => e.path), ['user:' + DANA.id]);
  const grant = RQ.requiredObjects({ ['user:' + DANA.id]: d(contentOf(doc, DANA.id, { name: 'דנה', positions: ['qa', 'release_manager'] })) }, doc, uctx(DANA));
  assert.strictEqual(grant.exempt.length, 0, 'a user cannot give themself positions');
  assert.deepStrictEqual(only(grant, 'user:' + DANA.id).anyOf, PERMS_ONLY);
  const direct = RQ.requiredObjects({ ['user:' + DANA.id]: d(contentOf(doc, DANA.id, { directRoles: ['role_admin'] })) }, doc, uctx(DANA));
  assert.strictEqual(direct.exempt.length, 0);
  const status = RQ.requiredObjects({ ['user:' + DANA.id]: d(contentOf(doc, DANA.id, { status: 'pending' })) }, doc, uctx(DANA));
  assert.strictEqual(status.exempt.length, 0);
  const other = RQ.requiredObjects({ 'user:usr_prov0001': d(contentOf(doc, 'usr_prov0001', { name: 'x' })) }, doc, uctx(DANA));
  assert.strictEqual(other.exempt.length, 0);
  const pending = RQ.requiredObjects({ 'user:usr_pend0001': d(contentOf(doc, 'usr_pend0001', { name: 'x' })) }, doc, uctx({ id: 'usr_pend0001', name: 'x' }));
  assert.strictEqual(pending.exempt.length, 0, 'only an active record may edit its own name');
  const hidden = RQ.requiredObjects({ 'user:usr_hide0001': d(contentOf(doc, 'usr_hide0001', { name: 'x' })) }, doc, uctx({ id: 'usr_hide0001', name: 'x' }));
  assert.strictEqual(hidden.exempt.length, 0);
});

test('users: approving, provisioning, hiding and editing positions all need permissions.manage', () => {
  const doc = usersFresh();
  const res = RQ.requiredObjects({
    'user:usr_pend0001': d(contentOf(doc, 'usr_pend0001', { status: 'active', positions: ['qa'] })),
    'user:usr_new00001': added(registration({ status: 'provisioned', positions: ['qa'] })),
    ['user:' + DANA.id]: d(contentOf(doc, DANA.id, { hidden: true }))
  }, doc, uctx(YOSI));
  ['user:usr_pend0001', 'user:usr_new00001', 'user:' + DANA.id].forEach((p) => assert.deepStrictEqual(only(res, p).anyOf, PERMS_ONLY, p));
  assert.strictEqual(res.exempt.length, 0);
});

// --- permissions file ---------------------------------------------------------------------------------------------------------
const pctx = (actor) => ({ file: 'config/permissions.json', actor });

test('permissions file: enforcement, roles and position-role mappings need permissions.manage', () => {
  const perms = makePerms();
  ['enforcement', 'roles', 'positionRole:qa'].forEach((p) => {
    const res = RQ.requiredObjects({ [p]: d({}) }, perms, pctx(DANA));
    assert.deepStrictEqual(only(res, p).anyOf, PERMS_ONLY, p);
  });
});

test('permissions file: a system membership needs members.manage in that system or permissions.manage', () => {
  const res = RQ.requiredObjects({ ['membership:' + PRD + ':usr_a']: added({ hidden: false }) }, makePerms(), pctx(DANA));
  assert.deepStrictEqual(only(res, 'membership:' + PRD + ':usr_a').anyOf, [{ object: 'members.manage', scope: { productId: PRD } }, { object: 'permissions.manage', scope: null }]);
});

test('permissions file: a join request path is no longer known and is invalid for everyone', () => {
  const res = RQ.requiredObjects({ 'request:req_aaaaaaaa': added({ userId: YOSI.id, status: 'pending' }) }, makePerms(), pctx(YOSI));
  assert.strictEqual(res.invalid.length, 1);
  assert.strictEqual(res.exempt.length, 0);
});

test('permissions file: paths that do not belong there are invalid', () => {
  const res = RQ.requiredObjects({ 'meta.name': d({}), 'member:usr_a': d({}), products: d({}) }, makePerms(), pctx(DANA));
  assert.strictEqual(res.invalid.length, 3);
});

// --- whole documents ----------------------------------------------------------------------------------------------------------
const wctx = (actor, facts) => ({ actor, facts });
/** A version as createVersionFromTemplate writes it: schema 3, planning, the creator as the only manager, `team` = "<position>:<user>" keys, performers copied from the template (the fixtures' own). */
const newVersion = (team, over) => {
  const v = makeVersion(team || []);
  v.schemaVersion = 3;
  v.meta.status = el({ value: 'planning' });
  v.managers = { [DANA.id]: el({ hidden: false }) };
  return Object.assign(v, over || {});
};
/** The facts the authorizer computes for a new version: its template exists and every field of `doc` is the template's with the performers `doc` carries (override: item id -> performers fact). */
const tplFacts = (doc, over) => {
  const t = { stages: {}, items: {}, stageDefs: {}, itemDefs: {} };
  doc.stages.forEach((st) => { t.stages[st.id] = true; t.stageDefs[st.id] = E.contentOf(st.def); st.items.forEach((i) => { t.items[i.id] = i.access ? { performers: E.contentOf(i.access).performers } : null; t.itemDefs[i.id] = E.contentOf(i.def); }); });
  Object.assign(t.items, over || {});
  return { templateExists: true, templatePerformers: t };
};
const create = (doc, facts, actor) => RQ.requiredForDocument('create', VFILE, doc, wctx(actor === undefined ? DANA : actor, facts || tplFacts(doc)));

test('creating a version needs ownership of its system (the owner tier), authored by the actor, from an existing template; each picked team member needs a holders check of their position', () => {
  const doc = newVersion();
  const res = create(doc);
  assert.deepStrictEqual(res.requirements, [{ path: VFILE, anyOf: [{ tier: 'owner', productId: PRD }] }]);
  assert.deepStrictEqual(res.invalid, []);
  const picked = newVersion(['dev:usr_yosi0001', 'dev:usr_dana0001', 'qa:usr_yosi0001']);
  const withTeam = create(picked);
  assert.deepStrictEqual(withTeam.invalid, []);
  assert.deepStrictEqual(withTeam.requirements.slice(1), [
    { path: VFILE, anyOf: [{ tier: 'holders', userIds: ['usr_yosi0001', 'usr_dana0001'], positions: ['dev'] }] },
    { path: VFILE, anyOf: [{ tier: 'holders', userIds: ['usr_yosi0001'], positions: ['qa'] }] }
  ]);
});

test('creating a version is invalid when any structural rule is broken: author, schema, managers, members, status, template', () => {
  const bad = (doc, facts, actor) => create(doc, facts, actor).invalid.length;
  assert.strictEqual(bad(newVersion(), undefined, YOSI), 1, 'createdBy is Dana, actor is Yosi');
  assert.strictEqual(bad(newVersion()), 0, 'the control case is valid');
  assert.strictEqual(RQ.requiredForDocument('create', VFILE, newVersion(), wctx(undefined, tplFacts(newVersion()))).invalid.length, 1, 'no actor');
  assert.strictEqual(bad(newVersion([], { schemaVersion: 2 })), 1, 'must be schema 3');
  assert.strictEqual(bad(newVersion(), { templateExists: false }), 1, 'the template must exist');
  assert.strictEqual(bad(newVersion(), {}), 1, 'unknown template fact fails closed');
  assert.strictEqual(bad(newVersion([], { members: { [DANA.id]: el({ via: 'creator', hidden: false }) } })), 1, 'there is no members list any more');
  const noManagers = newVersion(); delete noManagers.managers;
  assert.strictEqual(bad(noManagers), 1, 'the creator is the manager');
  const twoManagers = newVersion(); twoManagers.managers.usr_friend0001 = el({ hidden: false });
  assert.strictEqual(bad(twoManagers), 1, 'exactly one manager');
  const otherManager = newVersion(); otherManager.managers = { usr_friend0001: el({ hidden: false }) };
  assert.strictEqual(bad(otherManager), 1, 'the manager is the actor');
  const hiddenManager = newVersion(); hiddenManager.managers[DANA.id] = el({ hidden: true });
  assert.strictEqual(bad(hiddenManager), 1);
  const active = newVersion(); active.meta.status = el({ value: 'development' });
  assert.strictEqual(bad(active), 1, 'a new version is in planning');
});

test('creating a version: every field is the template\'s with exactly its performers; stages carry no access; no value is filled in', () => {
  const bad = (doc, over) => create(doc, tplFacts(doc, over)).invalid.length;
  assert.strictEqual(bad(newVersion()), 0, 'the control');
  const other = newVersion();
  assert.strictEqual(bad(other, { itm_task0001: { performers: ['qa'] } }), 1, 'performers differ from the template');
  assert.strictEqual(bad(other, { itm_task0001: { performers: 'all' } }), 1, 'the template says "all"');
  assert.strictEqual(bad(other, { itm_task0001: null }), 1, 'the template field is display-only but the copy has performers');
  assert.strictEqual(bad(other, { itm_task0001: { damaged: true } }), 1, 'a template field with unreadable performers cannot be copied');
  const noAccess = newVersion(); delete noAccess.stages[0].items[0].access;
  assert.strictEqual(create(noAccess, tplFacts(newVersion())).invalid.length, 1, 'a copy without performers');
  const heading = newVersion(); heading.stages[0].items.push(item('itm_head0001', 'heading', 'כותרת'));
  assert.strictEqual(bad(heading), 0, 'a display-only field with none, as in the template');
  heading.stages[0].items[3].access = el({ performers: ['dev'] });
  assert.strictEqual(create(heading, tplFacts(heading, { itm_head0001: null })).invalid.length, 1, 'a display-only field with performers');
  const stageAccess = newVersion(); stageAccess.stages[0].access = el({ performers: ['dev'] });
  assert.strictEqual(bad(stageAccess), 1, 'a stage has no list');
  const filled = newVersion(); filled.stages[0].items[0].value = el({ data: { done: true }, na: null, dueDate: null });
  assert.strictEqual(bad(filled), 1, 'a new version starts with no values');
  const extraField = newVersion(); const facts = tplFacts(extraField);
  extraField.stages[0].items.push(Object.assign({}, extraField.stages[0].items[0], { id: 'itm_notintpl1' }));
  assert.strictEqual(create(extraField, facts).invalid.length, 1, 'a field the template lacks');
  assert.strictEqual(create(newVersion(), { templateExists: true }).invalid.length, 1, 'without the template performers fact the creation fails closed');
});


test('creating a version: every field and stage def is exactly that of the template; a creator who weakens the approval kind, the requirement or a stage title is refused', () => {
  const doc = newVersion();
  const appr = doc.stages[0].items.find((i) => i.id === 'itm_appr0001');
  appr.def.config = Object.assign({}, appr.def.config, { approvalMode: 'all' });
  const facts = tplFacts(doc);
  assert.deepStrictEqual(create(doc, facts).invalid, [], 'the control: a copy with the own defs of the template');
  const weaker = JSON.parse(JSON.stringify(doc));
  weaker.stages[0].items.find((i) => i.id === 'itm_appr0001').def.config.approvalMode = 'any';
  assert.strictEqual(create(weaker, facts).invalid.length, 1, 'approvalMode all -> any');
  const requirement = JSON.parse(JSON.stringify(doc));
  requirement.stages[0].items[0].def.requirement = 'optional';
  assert.strictEqual(create(requirement, facts).invalid.length, 1, 'requirement');
  const retyped = JSON.parse(JSON.stringify(doc));
  retyped.stages[0].items[0].def.type = 'text';
  assert.strictEqual(create(retyped, facts).invalid.length, 1, 'type');
  const stage = JSON.parse(JSON.stringify(doc));
  stage.stages[0].def.title = 'אחר';
  assert.strictEqual(create(stage, facts).invalid.length, 1, 'stage def');
  const noDefs = { templateExists: true, templatePerformers: { stages: facts.templatePerformers.stages, items: facts.templatePerformers.items } };
  assert.strictEqual(create(doc, noDefs).invalid.length, 1, 'without the def facts the creation fails closed');
});
test('creating a version: the team holds only visible {hidden:false} elements of positions the version uses, with well-formed keys', () => {
  const bad = (doc) => create(doc).invalid.length;
  assert.strictEqual(bad(newVersion(['dev:usr_yosi0001'])), 0);
  assert.strictEqual(bad(newVersion(['cab:usr_yosi0001'])), 1, 'a position no field uses');
  assert.strictEqual(bad(newVersion(['dev:bad user'])), 1, 'a malformed key');
  const hidden = newVersion(['dev:usr_yosi0001']); hidden.team['dev:usr_yosi0001'] = el({ hidden: true });
  assert.strictEqual(bad(hidden), 1, 'a hidden entry');
  const extra = newVersion(['dev:usr_yosi0001']); extra.team['dev:usr_yosi0001'] = el({ hidden: false, via: 'x' });
  assert.strictEqual(bad(extra), 1, 'an extra key');
  const noTeam = newVersion(); delete noTeam.team;
  assert.strictEqual(bad(noTeam), 1, 'the team map is part of the document');
  const notMap = newVersion(); notMap.team = [];
  assert.strictEqual(bad(notMap), 1);
});

test('creating a template needs template.create, a built-in default included (no exemption)', () => {
  const tpl = { schemaVersion: 2, id: 'tpl_ab12cd34', rev: 1, def: el({ name: 'x' }), rules: el({}), stages: [] };
  assert.deepStrictEqual(RQ.requiredForDocument('create', 'templates/tpl_ab12cd34.json', tpl, wctx(DANA)).requirements, [{ path: 'templates/tpl_ab12cd34.json', anyOf: [{ object: 'template.create', scope: null }] }]);
  const genuine = require('../js/model/defaults.js').buildDefaultTemplates(T0)[0];
  const res = RQ.requiredForDocument('create', genuine.path, genuine.doc, wctx(undefined));
  assert.strictEqual(res.exempt.length, 0);
  assert.deepStrictEqual(res.requirements, [{ path: genuine.path, anyOf: [{ object: 'template.create', scope: null }] }]);
});

test('creating a template that carries a riskRule: a valid element needs template.create only; an invalid one is forbidden-content', () => {
  const tpl = (riskRule) => Object.assign({ schemaVersion: 3, id: 'tpl_ab12cd34', rev: 1, def: el({ name: 'x' }), rules: el({}), stages: [] }, riskRule === undefined ? {} : { riskRule });
  const FILE = 'templates/tpl_ab12cd34.json';
  const ok = RQ.requiredForDocument('create', FILE, tpl(el({ blocked: false, soonRules: [] })), wctx(DANA));
  assert.ok(isClean(ok));
  assert.deepStrictEqual(ok.requirements, [{ path: FILE, anyOf: [{ object: 'template.create', scope: null }] }]);
  [el({ blocked: true }), el({ blocked: true, soonRules: [{ stage: 'last', days: 99 }] }), null, 'x', []].forEach((bad) => {
    const res = RQ.requiredForDocument('create', FILE, tpl(bad), wctx(DANA));
    assert.deepStrictEqual(res.invalid, [{ path: FILE, reason: 'forbidden-content' }], JSON.stringify(bad));
    assert.strictEqual(res.requirements.length, 0);
  });
});

test('creating a config file needs permissions.manage (the authorizer only asks while permissions are enforced; first-run bootstrap runs with none)', () => {
  ['config/settings.json', 'config/users.json', 'config/permissions.json'].forEach((f) => {
    const res = RQ.requiredForDocument('create', f, { schemaVersion: 1 }, wctx(undefined));
    assert.strictEqual(res.exempt.length, 0, f);
    assert.deepStrictEqual(res.requirements, [{ path: f, anyOf: [{ object: 'permissions.manage', scope: null }] }]);
  });
});

test('writing an archive copy is exempt only for a released/cancelled version whose identical live file exists (fact supplied by the authorizer)', () => {
  const done = makeVersion([]);
  done.meta.status = el({ value: 'released' });
  const arch = (doc, facts) => RQ.requiredForDocument('write', 'archive/2026/a.json', doc, wctx(undefined, facts));
  assert.strictEqual(arch(done, { liveCopyEqual: true }).exempt.length, 1);
  assert.strictEqual(arch(done, { liveCopyEqual: false }).invalid.length, 1, 'a copy of something that is not the live file is a forgery');
  assert.strictEqual(arch(done, undefined).invalid.length, 1);
  assert.strictEqual(arch(makeVersion([]), { liveCopyEqual: true }).invalid.length, 1, 'an active version is not archived');
});

const GOOD_RESTORE = { archiveCopySameId: true, archiveContentMatches: true, liveExists: false, archiveStatus: 'development' };

test('restoring needs version.archive in the version scope and an archived original (fact supplied by the authorizer)', () => {
  const doc = makeVersion(['dev:' + DANA.id]);
  const ok = RQ.requiredForDocument('write', VFILE, doc, wctx(DANA, GOOD_RESTORE));
  assert.deepStrictEqual(ok.requirements, [{ path: VFILE, anyOf: [{ object: 'version.archive', scope: V }] }]);
  assert.deepStrictEqual(ok.invalid, []);
  const none = RQ.requiredForDocument('write', VFILE, doc, wctx(DANA, { archiveCopySameId: false }));
  assert.strictEqual(none.invalid.length, 1, 'overwriting a live version file with writeVerified is not a restore');
  assert.strictEqual(RQ.requiredForDocument('write', VFILE, doc, wctx(DANA)).invalid.length, 1);
  assert.strictEqual(RQ.requiredForDocument('write', VFILE, doc, wctx(DANA, Object.assign({}, GOOD_RESTORE, { archiveContentMatches: false }))).invalid.length, 1, 'content differs from the archived original');
  assert.strictEqual(RQ.requiredForDocument('write', VFILE, doc, wctx(DANA, Object.assign({}, GOOD_RESTORE, { liveExists: true }))).invalid.length, 1, 'a live file already exists');
});

test('a restore that changes the status also needs what a status change needs', () => {
  const doc = makeVersion(['dev:' + DANA.id]);
  doc.meta.status = el({ value: 'testing' });
  const res = RQ.requiredForDocument('write', VFILE, doc, wctx(DANA, GOOD_RESTORE));
  assert.deepStrictEqual(res.requirements.map((r) => r.anyOf[0].object), ['version.archive', 'version.status.set']);
  doc.meta.status = el({ value: 'released' });
  assert.ok(RQ.requiredForDocument('write', VFILE, doc, wctx(DANA, GOOD_RESTORE)).requirements.some((r) => r.anyOf.some((a) => a.object === 'version.release')));
});

test('creating a live version whose file name an archived copy already has is refused', () => {
  const doc = newVersion();
  assert.strictEqual(RQ.requiredForDocument('create', VFILE, doc, wctx(DANA, Object.assign({ archiveNameTaken: true }, tplFacts(doc)))).invalid.length, 1);
  assert.strictEqual(RQ.requiredForDocument('create', VFILE, doc, wctx(DANA, Object.assign({ archiveNameTaken: false }, tplFacts(doc)))).invalid.length, 0);
});

test('restoring takes the scope from the archived original, not from the document being written (which an actor could forge)', () => {
  const forged = makeVersion(['dev:' + DANA.id, 'dev:usr_attacker1']);
  const trusted = { productId: PRD2, versionId: 'ver_test0001', memberIds: [], managerIds: [] };
  const res = RQ.requiredForDocument('write', VFILE, forged, wctx(YOSI, Object.assign({}, GOOD_RESTORE, { archiveScope: trusted })));
  assert.deepStrictEqual(res.requirements, [{ path: VFILE, anyOf: [{ object: 'version.archive', scope: trusted }] }]);
});

test('removing the live copy is exempt only when an identical archive copy exists; removing an archive copy only when the live file has the same version id', () => {
  const doc = makeVersion([]);
  const live = (facts) => RQ.requiredForDocument('remove', VFILE, doc, wctx(undefined, facts));
  assert.strictEqual(live({ archiveCopyEqual: true }).exempt.length, 1);
  assert.strictEqual(live({ archiveCopyEqual: false }).invalid.length, 1);
  assert.strictEqual(live(undefined).invalid.length, 1);
  const arch = (facts) => RQ.requiredForDocument('remove', 'archive/2026/' + VFILE.split('/')[1], doc, wctx(undefined, facts));
  assert.strictEqual(arch({ liveCopyMatchesArchive: true }).exempt.length, 1);
  assert.strictEqual(arch({ liveCopyMatchesArchive: false }).invalid.length, 1);
});

test('removing or writing anything else (templates, config, unknown paths) is invalid', () => {
  assert.strictEqual(RQ.requiredForDocument('remove', 'templates/tpl_a.json', {}, wctx(DANA)).invalid.length, 1);
  assert.strictEqual(RQ.requiredForDocument('remove', 'config/users.json', {}, wctx(DANA)).invalid.length, 1);
  assert.strictEqual(RQ.requiredForDocument('write', 'config/permissions.json', {}, wctx(DANA)).invalid.length, 1);
  assert.strictEqual(RQ.requiredForDocument('create', 'other/x.json', {}, wctx(DANA)).invalid.length, 1);
});

// --- evaluate -----------------------------------------------------------------------------------------------------------------
const evalWorld = () => {
  const perms = makePerms({
    roles: { editor: ['version.meta.edit', 'members.manage'], boss: ['permissions.manage'] },
    positionRoles: { qa: ['editor'], chief: ['boss'] }
  });
  const users = makeUsers({ [DANA.id]: { positions: ['qa'] }, [YOSI.id]: { positions: ['chief'] }, usr_none0001: { positions: ['qa'] } });
  return { perms, users, ctx: { perms, usersDoc: users, settings: null } };
};
const rec = (users, id) => Object.assign({ id }, users.users[id]);

test('evaluate allows when every requirement is met and denies listing the unmet object ids', () => {
  const { users, ctx } = evalWorld();
  const dana = rec(users, DANA.id);
  const ok = RQ.evaluate(run({ 'meta.notes': d({ value: 'x' }), 'item:itm_task0001.value': d({ data: { done: true } }) }), dana, ctx);
  assert.deepStrictEqual(ok, { ok: true, denied: [] });
  const denied = RQ.evaluate(run({ 'meta.notes': d({ value: 'x' }), rules: d({ releaseGate: 'off', requireNoteOnOverride: true }) }), dana, ctx);
  assert.strictEqual(denied.ok, false);
  assert.deepStrictEqual(denied.denied, [{ path: 'rules', objects: ['version.rules.edit'], reason: 'forbidden' }]);
});

test('evaluate treats anyOf as OR; a tier shows as @tier in the denied objects; a refused perform tier is "not-listed"', () => {
  const { users, ctx } = evalWorld();
  const either = { requirements: [{ path: 'x', anyOf: [{ tier: 'manager', scope: V }, { object: 'permissions.manage', scope: null }] }], exempt: [], invalid: [] };
  assert.strictEqual(RQ.evaluate(either, rec(users, YOSI.id), ctx).ok, true, 'permissions.manage');
  const none = RQ.evaluate(either, rec(users, DANA.id), ctx);
  assert.strictEqual(none.ok, false, 'neither a manager of the version nor a permissions.manage holder');
  assert.deepStrictEqual(none.denied[0].objects, ['@manager', 'permissions.manage']);
  assert.strictEqual(none.denied[0].reason, 'forbidden');
  const perform = RQ.evaluate(run({ 'item:itm_task0001.value': d({ data: { done: true } }) }), rec(users, 'usr_none0001'), ctx);
  assert.deepStrictEqual(perform.denied, [{ path: 'item:itm_task0001.value', objects: ['@perform'], reason: 'not-listed' }]);
  const asDana = RQ.evaluate(run({ 'item:itm_task0001.value': d({ data: { done: true } }) }), rec(users, DANA.id), ctx);
  assert.deepStrictEqual(asDana, { ok: true, denied: [] }, 'Dana is assigned to dev');
});

test('evaluate: several requirements on one path are ANDed (productId: meta.edit passes, owning the new system does not)', () => {
  const { users, ctx } = evalWorld();
  const r = RQ.evaluate(run({ 'meta.productId': d({ value: PRD2 }) }), rec(users, DANA.id), ctx);
  assert.strictEqual(r.ok, false);
  assert.deepStrictEqual(r.denied.map((x) => x.objects), [['@owner']]);
  const owned = Object.assign({}, ctx, { settings: { owners: { [PRD2 + ':' + DANA.id]: el({ hidden: false }) } } });
  assert.strictEqual(RQ.evaluate(run({ 'meta.productId': d({ value: PRD2 }) }), rec(users, DANA.id), owned).ok, true);
});

test('evaluate checks the team for an approval decision, the slot of a vote, and refuses a blocked gate and invalid paths', () => {
  const { users, ctx } = evalWorld();
  const dana = rec(users, DANA.id);
  const asQa = run({ 'item:itm_appr0001.value': d({ data: { decision: 'approved', comment: '' } }) });
  assert.strictEqual(RQ.evaluate(asQa, dana, ctx).ok, true, 'Dana is assigned to qa');
  const outsider = RQ.evaluate(asQa, rec(users, 'usr_none0001'), ctx);
  assert.strictEqual(outsider.ok, false);
  assert.strictEqual(outsider.denied[0].reason, 'not-listed');
  const unstaffed = makeVersion(['dev:' + DANA.id]);
  assert.strictEqual(RQ.evaluate(run({ 'item:itm_appr0001.value': d({ data: { decision: 'approved', comment: '' } }) }, unstaffed), dana, ctx).ok, false, 'qa has nobody: the field is locked for everyone');
  const vote = run({ 'item:itm_gng00001.value.entries.dba': d({ data: { vote: 'go', comment: '' } }) });
  assert.strictEqual(RQ.evaluate(vote, dana, ctx).ok, true, 'assigned to dba');
  const qaOnly = makeVersion(['qa:' + DANA.id, 'dba:usr_none0001']);
  assert.strictEqual(RQ.evaluate(run({ 'item:itm_gng00001.value.entries.dba': d({ data: { vote: 'go', comment: '' } }) }, qaOnly), dana, ctx).ok, false, 'a vote of another position');
  const blocked = RQ.evaluate({ requirements: [{ path: 'meta.status', anyOf: [{ object: 'version.meta.edit', scope: V }], gate: 'blocked' }], exempt: [], invalid: [] }, dana, ctx);
  assert.strictEqual(blocked.denied[0].reason, 'gate-blocked');
  const invalid = RQ.evaluate({ requirements: [], exempt: [], invalid: [{ path: 'x', reason: 'unknown-path' }] }, dana, ctx);
  assert.deepStrictEqual(invalid, { ok: false, denied: [{ path: 'x', objects: [], reason: 'unknown-path' }] });
});

test('evaluate denies everything for a missing user but passes a fully exempt result', () => {
  const { ctx } = evalWorld();
  assert.strictEqual(RQ.evaluate(run({ 'meta.notes': d({ value: 'x' }) }), null, ctx).ok, false);
  assert.deepStrictEqual(RQ.evaluate({ requirements: [], exempt: [{ path: 'user:usr_a', reason: 'self-registration' }], invalid: [] }, null, ctx), { ok: true, denied: [] });
});

test('creating a version: a team key naming a reserved word as the position (constructor:user) is invalid, never a throw', () => {
  const doc = newVersion(['dev:usr_yosi0001']);
  doc.team['constructor:usr_yosi0001'] = el({ hidden: false });
  assert.doesNotThrow(() => create(doc));
  assert.strictEqual(create(doc).invalid.length, 1);
});
