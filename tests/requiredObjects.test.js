// Tests for js/model/permissionsRequired.js: which permission objects a dirty map / whole-file operation needs (one test per mapping row), the exemptions and evaluate().
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const RQ = require('../js/model/permissionsRequired.js');
const E = require('../js/core/elements.js');
const { item } = require('./helpers/fixtures.js');
const { el, makePerms, makeUsers, makeVersion, PRD, PRD2, DANA, YOSI, T0 } = require('./helpers/permFixtures.js');

const d = (content, baseRev) => ({ baseRev: baseRev === undefined ? 1 : baseRev, newContent: content, note: '' });
const added = (content) => d(content, null);
const VFILE = 'versions/' + PRD + '__4.2.0__ab12.json';
const V = { productId: PRD, versionId: 'ver_test0001', memberIds: [DANA.id] };
const fresh = () => makeVersion({ [DANA.id]: 'creator' });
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
  ['name', 'versionNumber', 'versionType', 'plannedRelease', 'jiraLink', 'notes', 'releaseManager'].forEach((f) => {
    const res = run({ ['meta.' + f]: d({ value: 'x' }) });
    const r = only(res, 'meta.' + f);
    assert.deepStrictEqual(r.anyOf, [{ object: 'version.meta.edit', scope: V }], f);
    assert.ok(isClean(res), f);
  });
});

test('changing meta.productId needs meta.edit here AND version.create in the new system', () => {
  const res = run({ 'meta.productId': d({ value: PRD2 }) });
  const rs = one(res, 'meta.productId');
  assert.strictEqual(rs.length, 2);
  assert.deepStrictEqual(rs[0].anyOf, [{ object: 'version.meta.edit', scope: V }]);
  assert.deepStrictEqual(rs[1].anyOf, [{ object: 'version.create', scope: { productId: PRD2 } }]);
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
  const withFill = run({ 'meta.status': d({ value: 'released' }), 'item:itm_task0001.value': d({ data: { done: true }, na: null, dueDate: null, assignee: null }) }, doc);
  assert.ok(!one(withFill, 'meta.status').some((r) => r.gate === 'blocked'), 'completing the field in the same save clears the gate');
});

test('rules, structure and field-definition edits need their version objects', () => {
  const res = run({
    rules: d({ releaseGate: 'off', requireNoteOnOverride: true }), 'stage:stg_aaaaaaaa.def': d({ title: 'x' }), 'stage:stg_aaaaaaaa': added({ def: {}, items: [] }),
    'item:itm_task0001': added({ def: {} }), 'item:itm_task0001.def': d({ label: 'y' })
  });
  assert.deepStrictEqual(only(res, 'rules').anyOf, [{ object: 'version.rules.edit', scope: V }]);
  ['stage:stg_aaaaaaaa.def', 'stage:stg_aaaaaaaa', 'item:itm_task0001', 'item:itm_task0001.def'].forEach((p) => {
    assert.deepStrictEqual(only(res, p).anyOf, [{ object: 'version.structure.edit', scope: V }], p);
  });
});

test('an embed field whose ONLY change is config.url needs version.screens.edit; any other change is a structure edit', () => {
  const doc = fresh();
  doc.stages[0].items.push(item('itm_embd0001', 'embed', 'Dash', { config: { url: 'https://a.example', height: 400 } }));
  const base = E.contentOf(doc.stages[0].items[3].def);
  const urlOnly = Object.assign({}, base, { config: Object.assign({}, base.config, { url: 'https://b.example' }) });
  assert.deepStrictEqual(only(run({ 'item:itm_embd0001.def': d(urlOnly) }, doc), 'item:itm_embd0001.def').anyOf, [{ object: 'version.screens.edit', scope: V }]);
  const urlAndLabel = Object.assign({}, urlOnly, { label: 'renamed' });
  assert.deepStrictEqual(only(run({ 'item:itm_embd0001.def': d(urlAndLabel) }, doc), 'item:itm_embd0001.def').anyOf, [{ object: 'version.structure.edit', scope: V }]);
  const urlAndHeight = Object.assign({}, base, { config: { url: 'https://b.example', height: 900 } });
  assert.deepStrictEqual(only(run({ 'item:itm_embd0001.def': d(urlAndHeight) }, doc), 'item:itm_embd0001.def').anyOf, [{ object: 'version.structure.edit', scope: V }]);
  const textUrl = Object.assign({}, E.contentOf(doc.stages[0].items[1].def), { config: { url: 'x' } });
  assert.deepStrictEqual(only(run({ 'item:itm_text0001.def': d(textUrl) }, doc), 'item:itm_text0001.def').anyOf, [{ object: 'version.structure.edit', scope: V }], 'a non-embed field never gets the url shortcut');
});

test('linked screens need version.screens.edit', () => {
  const res = run({ 'screen:scr_aaaaaaaa': added({ name: 'x', url: 'https://example.com', order: 10, hidden: false }) });
  assert.deepStrictEqual(only(res, 'screen:scr_aaaaaaaa').anyOf, [{ object: 'version.screens.edit', scope: V }]);
});

test('filling a field value or a list row needs version.fill', () => {
  const res = run({ 'item:itm_task0001.value': d({ data: { done: true } }), 'item:itm_chk00001.value.entries.ent_login001': d({ data: { checked: true } }) });
  assert.deepStrictEqual(only(res, 'item:itm_task0001.value').anyOf, [{ object: 'version.fill', scope: V }]);
  const r = only(res, 'item:itm_chk00001.value.entries.ent_login001');
  assert.deepStrictEqual(r.anyOf, [{ object: 'version.fill', scope: V }]);
  assert.strictEqual(r.position, undefined);
});

test('changing an approval decision also needs the approval position; a comment-only edit does not', () => {
  const doc = fresh();
  const decide = run({ 'item:itm_appr0001.value': d({ data: { decision: 'approved', comment: '' }, na: null, dueDate: null, assignee: null }) }, doc);
  const r = only(decide, 'item:itm_appr0001.value');
  assert.deepStrictEqual(r.anyOf, [{ object: 'version.fill', scope: V }]);
  assert.strictEqual(r.position, 'qa');
  const decided = fresh();
  decided.stages[0].items[2].value = el({ data: { decision: 'approved', comment: '' }, na: null, dueDate: null, assignee: null });
  const comment = only(run({ 'item:itm_appr0001.value': d({ data: { decision: 'approved', comment: 'ok' }, na: null, dueDate: null, assignee: null }) }, decided), 'item:itm_appr0001.value');
  assert.strictEqual(comment.position, undefined);
  const clear = only(run({ 'item:itm_appr0001.value': d({ data: { comment: 'x' }, na: null, dueDate: null, assignee: null }) }, decided), 'item:itm_appr0001.value');
  assert.strictEqual(clear.position, 'qa', 'removing a decision is a decision change');
});

test('a go/no-go vote needs the position equal to the entry key; a key outside the configured roles is invalid', () => {
  const vote = run({ 'item:itm_gng00001.value.entries.qa': d({ data: { vote: 'go', comment: '' } }) });
  const r = only(vote, 'item:itm_gng00001.value.entries.qa');
  assert.deepStrictEqual(r.anyOf, [{ object: 'version.fill', scope: V }]);
  assert.strictEqual(r.position, 'qa');
  const stranger = run({ 'item:itm_gng00001.value.entries.dev': d({ data: { vote: 'go', comment: '' } }) });
  assert.strictEqual(stranger.invalid.length, 1);
  assert.strictEqual(stranger.invalid[0].path, 'item:itm_gng00001.value.entries.dev');
  const sameVote = fresh();
  sameVote.stages[1].items[0].value = el({ data: {}, na: null, dueDate: null, assignee: null });
  sameVote.stages[1].items[0].value.entries = { qa: el({ data: { vote: 'go', comment: '' } }) };
  assert.strictEqual(only(run({ 'item:itm_gng00001.value.entries.qa': d({ data: { vote: 'go', comment: 'later' } }) }, sameVote), 'item:itm_gng00001.value.entries.qa').position, undefined);
});

test('adding a member needs members.manage in the version or permissions.manage', () => {
  const res = run({ 'member:usr_yosi0001': added({ via: 'manual', hidden: false }) });
  assert.deepStrictEqual(only(res, 'member:usr_yosi0001').anyOf, [{ object: 'members.manage', scope: V }, { object: 'permissions.manage', scope: null }]);
});

test('the release manager auto-membership is exempt only when it matches the effective release manager and is a plain add', () => {
  const rmChange = run({ 'meta.releaseManager': d({ value: 'usr_yosi0001' }), 'member:usr_yosi0001': added({ via: 'releaseManager', hidden: false }) });
  assert.deepStrictEqual(rmChange.exempt.map((e) => e.path), ['member:usr_yosi0001']);
  assert.strictEqual(one(rmChange, 'member:usr_yosi0001').length, 0);
  assert.ok(one(rmChange, 'meta.releaseManager').length === 1, 'the meta change itself is still checked');
  const unchanged = run({ ['member:' + DANA.id]: added({ via: 'releaseManager', hidden: false }) }, makeVersion({}));
  assert.deepStrictEqual(unchanged.exempt.map((e) => e.path), ['member:' + DANA.id], 'the existing release manager (fixture: Dana) joins');
  const notRm = run({ 'member:usr_yosi0001': added({ via: 'releaseManager', hidden: false }) });
  assert.strictEqual(notRm.exempt.length, 0, 'usr_yosi0001 is not the release manager');
  assert.strictEqual(one(notRm, 'member:usr_yosi0001').length, 1);
  const manual = run({ 'meta.releaseManager': d({ value: 'usr_yosi0001' }), 'member:usr_yosi0001': added({ via: 'manual', hidden: false }) });
  assert.strictEqual(manual.exempt.length, 0);
  const hiddenOne = run({ 'meta.releaseManager': d({ value: 'usr_yosi0001' }), 'member:usr_yosi0001': added({ via: 'releaseManager', hidden: true }) });
  assert.strictEqual(hiddenOne.exempt.length, 0);
  const existing = run({ 'meta.releaseManager': d({ value: DANA.id }), ['member:' + DANA.id]: d({ via: 'releaseManager', hidden: false }) });
  assert.strictEqual(existing.exempt.length, 0, 'editing an existing member is never exempt');
  assert.strictEqual(one(existing, 'member:' + DANA.id).length, 1);
});

test('a version file edited through save never reaches the archive: archive paths are invalid', () => {
  const res = RQ.requiredObjects({ 'meta.notes': d({ value: 'x' }) }, fresh(), { file: 'archive/2026/a.json', actor: DANA });
  assert.deepStrictEqual(res.requirements, []);
  assert.strictEqual(res.invalid.length, 1);
});

test('paths of the wrong kind for the file, unparsable paths and unknown files are invalid, never silently allowed', () => {
  ['def', 'products', 'user:usr_x', 'enforcement', 'positionRole:qa', 'membership:prd_a:usr_b'].forEach((p) => {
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
  const tpl = { schemaVersion: 1, id: 'tpl_a', rev: 1, def: {}, rules: {}, stages: [] };
  ['def', 'rules', 'stage:stg_aaaaaaaa', 'stage:stg_aaaaaaaa.def', 'item:itm_task0001', 'item:itm_task0001.def'].forEach((p) => {
    const res = RQ.requiredObjects({ [p]: d({}) }, tpl, { file: 'templates/tpl_a.json', actor: DANA });
    assert.deepStrictEqual(only(res, p).anyOf, [{ object: 'template.edit', scope: null }], p);
  });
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
const ownRequest = (over) => Object.assign({ userId: YOSI.id, scopeType: 'product', scopeId: PRD, productId: PRD, message: 'בבקשה', status: 'pending' }, over || {});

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

test('permissions file: your own pending join request is exempt (product and version scope)', () => {
  const prod = RQ.requiredObjects({ 'request:req_aaaaaaaa': added(ownRequest()) }, makePerms(), pctx(YOSI));
  assert.deepStrictEqual(prod.exempt.map((e) => e.path), ['request:req_aaaaaaaa']);
  const ver = RQ.requiredObjects({ 'request:req_bbbbbbbb': added(ownRequest({ scopeType: 'version', scopeId: 'ver_test0001', file: 'f.json' })) }, makePerms(), pctx(YOSI));
  assert.deepStrictEqual(ver.exempt.map((e) => e.path), ['request:req_bbbbbbbb']);
});

test('permissions file: a request for someone else, already decided, of a bad scope type or missing its version file/system needs permissions.manage', () => {
  const cases = {
    'for someone else': ownRequest({ userId: DANA.id }), 'already approved': ownRequest({ status: 'approved' }), 'unknown scope type': ownRequest({ scopeType: 'global' }),
    'version without file': ownRequest({ scopeType: 'version', scopeId: 'ver_test0001' }), 'version without system': ownRequest({ scopeType: 'version', scopeId: 'ver_test0001', file: 'f.json', productId: undefined }),
    'without scope id': ownRequest({ scopeId: undefined })
  };
  Object.keys(cases).forEach((label) => {
    const res = RQ.requiredObjects({ 'request:req_aaaaaaaa': added(cases[label]) }, makePerms(), pctx(YOSI));
    assert.strictEqual(res.exempt.length, 0, label);
    assert.deepStrictEqual(only(res, 'request:req_aaaaaaaa').anyOf, PERMS_ONLY, label);
  });
});

test('permissions file: deciding a pending request needs members.manage in its scope (a version scope is resolved by the authorizer) or permissions.manage', () => {
  const perms = makePerms({ requests: {
    req_aaaaaaaa: el(ownRequest()),
    req_bbbbbbbb: el(ownRequest({ scopeType: 'version', scopeId: 'ver_test0001', file: 'f.json' }))
  } });
  const prod = RQ.requiredObjects({ 'request:req_aaaaaaaa': d(Object.assign(E.contentOf(perms.requests.req_aaaaaaaa), { status: 'approved' })) }, perms, pctx(DANA));
  assert.deepStrictEqual(only(prod, 'request:req_aaaaaaaa').anyOf, [{ object: 'members.manage', scope: { productId: PRD } }, { object: 'permissions.manage', scope: null }]);
  const ver = RQ.requiredObjects({ 'request:req_bbbbbbbb': d(Object.assign(E.contentOf(perms.requests.req_bbbbbbbb), { status: 'rejected' })) }, perms, pctx(DANA));
  assert.deepStrictEqual(only(ver, 'request:req_bbbbbbbb').anyOf, [{ object: 'members.manage', scope: { ref: 'version', file: 'f.json', productId: PRD } }, { object: 'permissions.manage', scope: null }]);
});

test('permissions file: any other change to a request (re-deciding, editing the message, another status) needs permissions.manage', () => {
  const perms = makePerms({ requests: { req_aaaaaaaa: el(ownRequest({ status: 'approved' })), req_bbbbbbbb: el(ownRequest()) } });
  const reDecide = RQ.requiredObjects({ 'request:req_aaaaaaaa': d(Object.assign(E.contentOf(perms.requests.req_aaaaaaaa), { status: 'rejected' })) }, perms, pctx(DANA));
  assert.deepStrictEqual(only(reDecide, 'request:req_aaaaaaaa').anyOf, PERMS_ONLY);
  const edit = RQ.requiredObjects({ 'request:req_bbbbbbbb': d(Object.assign(E.contentOf(perms.requests.req_bbbbbbbb), { message: 'שונה', status: 'approved' })) }, perms, pctx(DANA));
  assert.deepStrictEqual(only(edit, 'request:req_bbbbbbbb').anyOf, PERMS_ONLY);
  const retarget = RQ.requiredObjects({ 'request:req_bbbbbbbb': d(Object.assign(E.contentOf(perms.requests.req_bbbbbbbb), { scopeId: PRD2, status: 'approved' })) }, perms, pctx(DANA));
  assert.deepStrictEqual(only(retarget, 'request:req_bbbbbbbb').anyOf, PERMS_ONLY);
  const bogus = RQ.requiredObjects({ 'request:req_bbbbbbbb': d(Object.assign(E.contentOf(perms.requests.req_bbbbbbbb), { status: 'pending-ish' })) }, perms, pctx(DANA));
  assert.deepStrictEqual(only(bogus, 'request:req_bbbbbbbb').anyOf, PERMS_ONLY);
});

test('permissions file: paths that do not belong there are invalid', () => {
  const res = RQ.requiredObjects({ 'meta.name': d({}), 'member:usr_a': d({}), products: d({}) }, makePerms(), pctx(DANA));
  assert.strictEqual(res.invalid.length, 3);
});

// --- whole documents ----------------------------------------------------------------------------------------------------------
const wctx = (actor, facts) => ({ actor, facts });
const newVersion = (members) => { const v = makeVersion(members || {}); return v; };

test('creating a version needs version.create in its system, authored by the actor with only creator/release manager as members', () => {
  const doc = newVersion({ [DANA.id]: 'creator' });
  const res = RQ.requiredForDocument('create', VFILE, doc, wctx(DANA));
  assert.deepStrictEqual(res.requirements, [{ path: VFILE, anyOf: [{ object: 'version.create', scope: { productId: PRD } }] }]);
  assert.deepStrictEqual(res.invalid, []);
  const withRm = newVersion({ [DANA.id]: 'creator', usr_other0001: 'releaseManager' });
  withRm.meta.releaseManager = el({ value: 'usr_other0001' });
  assert.deepStrictEqual(RQ.requiredForDocument('create', VFILE, withRm, wctx(DANA)).invalid, []);
  assert.strictEqual(RQ.requiredForDocument('create', VFILE, newVersion({}), wctx(DANA)).invalid.length, 0, 'no members at all is fine (permissions disabled flows)');
});

test('creating a version is invalid when authored by someone else or seeded with an arbitrary member', () => {
  assert.strictEqual(RQ.requiredForDocument('create', VFILE, newVersion({ [DANA.id]: 'creator' }), wctx(YOSI)).invalid.length, 1, 'createdBy is Dana, actor is Yosi');
  const sneaky = newVersion({ [DANA.id]: 'creator', usr_friend0001: 'manual' });
  assert.strictEqual(RQ.requiredForDocument('create', VFILE, sneaky, wctx(DANA)).invalid.length, 1);
  const noActor = RQ.requiredForDocument('create', VFILE, newVersion({}), wctx(undefined));
  assert.strictEqual(noActor.invalid.length, 1);
});

test('creating a template needs template.create, except the system default templates', () => {
  const tpl = { schemaVersion: 1, id: 'tpl_ab12cd34', rev: 1, def: el({ name: 'x' }), rules: el({}), stages: [] };
  assert.deepStrictEqual(RQ.requiredForDocument('create', 'templates/tpl_ab12cd34.json', tpl, wctx(DANA)).requirements, [{ path: 'templates/tpl_ab12cd34.json', anyOf: [{ object: 'template.create', scope: null }] }]);
  const genuine = require('../js/model/defaults.js').buildDefaultTemplates(T0)[0];
  const exempt = RQ.requiredForDocument('create', genuine.path, genuine.doc, wctx(undefined));
  assert.deepStrictEqual(exempt.requirements, []);
  assert.strictEqual(exempt.exempt.length, 1);
  const claimed = { schemaVersion: 1, id: 'tpl_default_regular', rev: 1, def: E.newElement({ name: 'x' }, { id: 'system', name: 'מערכת' }, T0), rules: el({}), stages: [] };
  assert.strictEqual(RQ.requiredForDocument('create', genuine.path, claimed, wctx(DANA)).exempt.length, 0, 'default id and system author claimed, content is not the shipped template');
  assert.strictEqual(RQ.requiredForDocument('create', 'templates/other.json', genuine.doc, wctx(DANA)).exempt.length, 0, 'genuine content at another path');
});

test('creating a config file needs permissions.manage (the authorizer only asks while permissions are enforced; first-run bootstrap runs with none)', () => {
  ['config/settings.json', 'config/users.json', 'config/permissions.json'].forEach((f) => {
    const res = RQ.requiredForDocument('create', f, { schemaVersion: 1 }, wctx(undefined));
    assert.strictEqual(res.exempt.length, 0, f);
    assert.deepStrictEqual(res.requirements, [{ path: f, anyOf: [{ object: 'permissions.manage', scope: null }] }]);
  });
});

test('writing an archive copy is exempt only for a released/cancelled version whose identical live file exists (fact supplied by the authorizer)', () => {
  const done = makeVersion({});
  done.meta.status = el({ value: 'released' });
  const arch = (doc, facts) => RQ.requiredForDocument('write', 'archive/2026/a.json', doc, wctx(undefined, facts));
  assert.strictEqual(arch(done, { liveCopyEqual: true }).exempt.length, 1);
  assert.strictEqual(arch(done, { liveCopyEqual: false }).invalid.length, 1, 'a copy of something that is not the live file is a forgery');
  assert.strictEqual(arch(done, undefined).invalid.length, 1);
  assert.strictEqual(arch(makeVersion({}), { liveCopyEqual: true }).invalid.length, 1, 'an active version is not archived');
});

const GOOD_RESTORE = { archiveCopySameId: true, archiveContentMatches: true, liveExists: false, archiveStatus: 'development' };

test('restoring needs version.archive in the version scope and an archived original (fact supplied by the authorizer)', () => {
  const doc = makeVersion({ [DANA.id]: 'creator' });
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
  const doc = makeVersion({ [DANA.id]: 'creator' });
  doc.meta.status = el({ value: 'testing' });
  const res = RQ.requiredForDocument('write', VFILE, doc, wctx(DANA, GOOD_RESTORE));
  assert.deepStrictEqual(res.requirements.map((r) => r.anyOf[0].object), ['version.archive', 'version.status.set']);
  doc.meta.status = el({ value: 'released' });
  assert.ok(RQ.requiredForDocument('write', VFILE, doc, wctx(DANA, GOOD_RESTORE)).requirements.some((r) => r.anyOf.some((a) => a.object === 'version.release')));
});

test('creating a live version whose file name an archived copy already has is refused', () => {
  const doc = makeVersion({});
  assert.strictEqual(RQ.requiredForDocument('create', VFILE, doc, wctx(DANA, { archiveNameTaken: true })).invalid.length, 1);
  assert.strictEqual(RQ.requiredForDocument('create', VFILE, doc, wctx(DANA, { archiveNameTaken: false })).invalid.length, 0);
});

test('restoring takes the scope from the archived original, not from the document being written (which an actor could forge)', () => {
  const forged = makeVersion({ [DANA.id]: 'creator', usr_attacker1: 'manual' });
  const trusted = { productId: PRD2, versionId: 'ver_test0001', memberIds: [] };
  const res = RQ.requiredForDocument('write', VFILE, forged, wctx(YOSI, Object.assign({}, GOOD_RESTORE, { archiveScope: trusted })));
  assert.deepStrictEqual(res.requirements, [{ path: VFILE, anyOf: [{ object: 'version.archive', scope: trusted }] }]);
});

test('removing the live copy is exempt only when an identical archive copy exists; removing an archive copy only when the live file has the same version id', () => {
  const doc = makeVersion({});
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
    roles: { editor: ['version.meta.edit', 'version.fill', 'members.manage'], boss: ['permissions.manage'] },
    positionRoles: { qa: ['editor'], chief: ['boss'] }, memberships: [PRD + ':' + DANA.id]
  });
  const users = makeUsers({ [DANA.id]: { positions: ['qa'] }, [YOSI.id]: { positions: ['chief'] }, usr_none0001: { positions: ['qa'] } });
  return { perms, users, ctx: { perms } };
};

test('evaluate allows when every requirement is met and denies listing the unmet object ids', () => {
  const { users, ctx } = evalWorld();
  const dana = users.users[DANA.id] && Object.assign({ id: DANA.id }, users.users[DANA.id]);
  const ok = RQ.evaluate(run({ 'meta.notes': d({ value: 'x' }), 'item:itm_task0001.value': d({ data: { done: true } }) }), dana, ctx);
  assert.deepStrictEqual(ok, { ok: true, denied: [] });
  const denied = RQ.evaluate(run({ 'meta.notes': d({ value: 'x' }), rules: d({ releaseGate: 'off', requireNoteOnOverride: true }) }), dana, ctx);
  assert.strictEqual(denied.ok, false);
  assert.deepStrictEqual(denied.denied, [{ path: 'rules', objects: ['version.rules.edit'], reason: 'forbidden' }]);
});

test('evaluate treats anyOf as OR and several requirements on one path as AND', () => {
  const { users, ctx } = evalWorld();
  const rec = (id) => Object.assign({ id }, users.users[id]);
  const member = run({ 'member:usr_x0000001': added({ via: 'manual', hidden: false }) });
  assert.strictEqual(RQ.evaluate(member, rec(DANA.id), ctx).ok, true, 'members.manage as a system member');
  assert.strictEqual(RQ.evaluate(member, rec(YOSI.id), ctx).ok, true, 'or permissions.manage');
  assert.strictEqual(RQ.evaluate(member, rec('usr_none0001'), ctx).ok, false, 'has the object but is no member and lacks permissions.manage');
  const move = run({ 'meta.productId': d({ value: PRD2 }) });
  const r = RQ.evaluate(move, rec(DANA.id), ctx);
  assert.strictEqual(r.ok, false, 'meta.edit passes, version.create in the new system does not');
  assert.deepStrictEqual(r.denied.map((x) => x.objects), [['version.create']]);
});

test('evaluate checks the position of an approval decision and refuses a blocked gate and invalid paths', () => {
  const { users, ctx } = evalWorld();
  const dana = Object.assign({ id: DANA.id }, users.users[DANA.id]);
  const asQa = run({ 'item:itm_appr0001.value': d({ data: { decision: 'approved', comment: '' } }) });
  assert.strictEqual(RQ.evaluate(asQa, dana, ctx).ok, true, 'Dana holds position qa');
  const notQa = Object.assign({ id: DANA.id }, users.users[DANA.id], { positions: ['chief'] });
  const refused = RQ.evaluate(asQa, notQa, { perms: makePerms({ roles: { editor: ['version.fill'] }, positionRoles: { chief: ['editor'] }, memberships: [PRD + ':' + DANA.id] }) });
  assert.strictEqual(refused.ok, false);
  assert.strictEqual(refused.denied[0].reason, 'position');
  const blocked = RQ.evaluate({ requirements: [{ path: 'meta.status', anyOf: [{ object: 'version.fill', scope: V }], gate: 'blocked' }], exempt: [], invalid: [] }, dana, ctx);
  assert.strictEqual(blocked.denied[0].reason, 'gate-blocked');
  const invalid = RQ.evaluate({ requirements: [], exempt: [], invalid: [{ path: 'x', reason: 'unknown-path' }] }, dana, ctx);
  assert.deepStrictEqual(invalid, { ok: false, denied: [{ path: 'x', objects: [], reason: 'unknown-path' }] });
});

test('evaluate denies everything for a missing user but passes a fully exempt result', () => {
  const { ctx } = evalWorld();
  assert.strictEqual(RQ.evaluate(run({ 'meta.notes': d({ value: 'x' }) }), null, ctx).ok, false);
  assert.deepStrictEqual(RQ.evaluate({ requirements: [], exempt: [{ path: 'user:usr_a', reason: 'self-registration' }], invalid: [] }, null, ctx), { ok: true, denied: [] });
});
