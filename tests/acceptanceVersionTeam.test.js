// Acceptance criteria 1-17 of docs/VERSION_TEAM_DESIGN.md §11 (SPEC 5.2ב), as end-to-end scenarios over the in-memory fs: every client has its own storage with the real authorizer installed.
// The screens themselves are covered by builderTeam (1), uiVersionCreateTeam (2, 3), uiVersionTeamTab (3, 10, 13, 17) and fieldRenderers (7-9); this file judges the stored data.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { createFakeFs } = require('./helpers/fakeFs.js');
const { createStorage } = require('../js/core/storage.js');
const S = require('../js/core/session.js');
const M = require('../js/core/merge.js');
const E = require('../js/core/elements.js');
const TEAM = require('../js/core/team.js');
const C = require('../js/model/compute.js');
const DEF = require('../js/model/defaults.js');
const D = require('../js/model/dashboard.js');
const SET = require('../js/model/settings.js');
const PERM = require('../js/model/permissions.js');
const AUTH = require('../js/model/authorize.js');
const R = require('../js/model/rules.js');
const V = require('../js/model/versions.js');
const { makePerms, makeUsers, el } = require('./helpers/permFixtures.js');
const { makeVersionDoc, item } = require('./helpers/fixtures.js');

const T0 = '2026-11-30T09:00:00.000Z';
const NOW = '2026-12-01T12:00:00.000Z';
const PRD = 'prd_a1b2c3d4';
const FILE = 'versions/' + PRD + '__4.2.0__ab12.json';
const TPL = 'templates/tpl_default_regular.json';
const actor = (id) => ({ id, name: id });
const MGR = actor('usr_mgr00001');
const OWNER = actor('usr_owner001');
const ROOT = actor('usr_root0001');
const D1 = actor('usr_dev00001');
const D2 = actor('usr_dev00002');
const Q1 = actor('usr_qa000001');
const Q2 = actor('usr_qa000002');
const B1 = actor('usr_dba00001');
const OUT = actor('usr_out00001');
const LOST = actor('usr_lost0001');

const approved = { data: { decision: 'approved', comment: '' }, na: null, dueDate: null, assignee: null };
const fillOf = (text) => ({ data: { text }, na: null, dueDate: null, assignee: null });

/**
 * The version: the fixtures' 2 stages (dev: Code Review, Branch, Smoke; qa: approval; qa+dba: go/no-go) plus a field for all members, a position-counted approval ("all": qa and dba) and an
 * approval left as "any". MGR manages it, OWNER owns its system, ROOT holds scope.all; D1, D2, OUT, LOST hold "dev", Q1 and Q2 "qa", B1 "dba", LOST has lost it (positions: []).
 */
function versionDoc(team) {
  const doc = makeVersionDoc();
  doc.stages[0].items.push(item('itm_all00001', 'text', 'לכולם', { requirement: 'warn', performers: 'all' }));
  doc.stages[0].items.push(item('itm_appr0002', 'approval', 'אישור כפול', { requirement: 'block', config: { approvalMode: 'all' }, performers: ['qa', 'dba'] }));
  doc.managers = { [MGR.id]: el({ hidden: false }) };
  doc.team = {};
  (team || []).forEach((key) => { doc.team[key] = el({ hidden: false }); });
  return doc;
}

async function world(o) {
  const x = o || {};
  const fs = createFakeFs();
  const settings = require('../js/core/schema.js').upgrade('config/settings.json', SET.defaultSettings(DEF.SYSTEM_ACTOR, T0));
  settings.products.list = [{ id: PRD, name: 'גבייה', hidden: false }];
  settings.owners = { [PRD + ':' + OWNER.id]: el({ hidden: false }) };
  fs.put('config/settings.json', JSON.stringify(settings));
  fs.put('config/users.json', JSON.stringify(makeUsers({
    [MGR.id]: { name: 'מנהל', positions: ['release_manager'] }, [OWNER.id]: { name: 'אחראי', positions: [] }, [ROOT.id]: { name: 'על', positions: ['chief'] },
    [D1.id]: { name: 'מפתח א', positions: ['dev'] }, [D2.id]: { name: 'מפתח ב', positions: ['dev'] }, [Q1.id]: { name: 'בודק א', positions: ['qa'] }, [Q2.id]: { name: 'בודק ב', positions: ['qa'] },
    [B1.id]: { name: 'מסד', positions: ['dba'] }, [OUT.id]: { name: 'מחוץ', positions: ['dev'] }, [LOST.id]: { name: 'איבד', positions: [] }
  })));
  fs.put('config/permissions.json', JSON.stringify(makePerms({
    enforcement: 'on',
    roles: {
      worker: ['template.view'],
      rm: ['version.status.set', 'version.release', 'version.meta.edit', 'version.structure.edit', 'template.view'],
      root: ['scope.all', 'permissions.manage', 'version.status.set', 'version.release', 'version.structure.edit', 'template.view', 'template.edit']
    },
    positionRoles: { dev: ['worker'], qa: ['worker'], dba: ['worker'], release_manager: ['rm'], chief: ['root'] }
  })));
  const plain = createStorage(fs, { now: () => NOW });
  await DEF.installDefaults(plain, T0);
  fs.put(FILE, JSON.stringify(x.doc || versionDoc(x.team)));
  const client = (who) => ({ who, store: createStorage(fs, { now: () => NOW, authorizer: AUTH.createAuthorizer() }) });
  return { fs, plain, client };
}

/** Saves `edits` (path -> new content) against the stored file as `c`; each edit carries a note so a status change or a conflict never stops on a missing one. */
const save = (w, c, edits, file) => {
  const base = w.fs.peek(file || FILE);
  const dirty = {};
  Object.keys(edits).forEach((p) => M.markDirty(dirty, base, p, edits[p], 'הערה'));
  return c.store.save(file || FILE, { base, dirty, actor: c.who });
};
const doc = (w) => w.fs.peek(FILE);
const itemOf = (d, id) => d.stages.reduce((acc, s) => acc.concat(s.items), []).find((i) => i.id === id);
const tasksOf = (w, who) => D.myTasks([doc(w)], who, NOW).filter((t) => t.kind === 'field').map((t) => t.itemId);
const staff = (key) => ({ ['team:' + key]: { hidden: false } });

// ---------- 1: a template must give every field its performers ----------

test('criterion 1: a template field with no performers is listed as invalid and the store refuses the save; the same field with positions, or "all", is saved', async () => {
  const w = await world();
  const root = w.client(ROOT);
  const tpl = w.fs.peek(TPL);
  assert.deepStrictEqual(TEAM.itemsWithoutPerformers(tpl).map((e) => e.itemId), [], 'the shipped template has performers on every field');
  const stageId = tpl.stages[0].id;
  const s = S.createSession(tpl, { actor: ROOT, now: () => NOW });
  const bare = { id: 'itm_new00001', origin: { templateItemId: 'itm_new00001' }, def: E.newElement({ type: 'text', label: 'חדש', help: '', requirement: 'warn', allowNA: false, dueOffsetDays: null, dependsOn: [], order: 99, config: {}, hidden: false }, ROOT, NOW) };
  s.addItem(stageId, bare);
  assert.deepStrictEqual(TEAM.itemsWithoutPerformers(s.working).map((e) => e.itemId), ['itm_new00001'], 'the builder flags it (and blocks its own save)');
  const refused = await root.store.save(TPL, { base: tpl, dirty: s.dirty, actor: ROOT });
  assert.notStrictEqual(refused.status, 'saved', 'the store holds the same line');
  assert.strictEqual(itemOf(w.fs.peek(TPL), 'itm_new00001'), undefined, 'nothing was written');
  [['dev', 'qa'], 'all'].forEach((performers, i) => {
    const id = 'itm_new0000' + (i + 2);
    const t = w.fs.peek(TPL);
    const s2 = S.createSession(t, { actor: ROOT, now: () => NOW });
    s2.addItem(stageId, Object.assign({}, bare, { id, origin: { templateItemId: id }, access: E.newElement({ performers }, ROOT, NOW) }));
    return root.store.save(TPL, { base: t, dirty: s2.dirty, actor: ROOT }).then((r) => assert.strictEqual(r.status, 'saved', JSON.stringify(performers)));
  });
});

// ---------- 2, 3: opening a version ----------

test('criterion 2: the positions of a new version are exactly those its template uses, and only the holder of a position can be on its team', async () => {
  const w = await world();
  const tpl = w.fs.peek(TPL);
  const created = V.createVersionFromTemplate(tpl, { name: 'x', versionNumber: '1.0.0', productId: PRD }, MGR, T0, { picks: { dev: [D1.id], qa: [Q1.id], ghost: [D2.id] } });
  const used = TEAM.positionsOfDoc(created);
  assert.ok(used.length >= 3 && used.indexOf('dev') !== -1 && used.indexOf('qa') !== -1);
  assert.deepStrictEqual(Object.keys(created.team).sort(), ['dev:' + D1.id, 'qa:' + Q1.id], 'a pick for a position the template does not use is not written');
  assert.deepStrictEqual(Object.keys(created.managers), [MGR.id], 'the creator is the only manager');
  const mgr = w.client(MGR);
  assert.strictEqual((await save(w, mgr, staff('dev:' + LOST.id))).status, 'forbidden', 'someone who does not hold "dev" cannot be put on it');
  assert.strictEqual((await save(w, mgr, staff('dev:' + D1.id))).status, 'saved');
});

test('criterion 3: a version is opened with a position nobody is assigned to (even with no holders in the system); its fields are locked for everyone, the manager, the system owner and scope.all included', async () => {
  const w = await world();
  const created = V.createVersionFromTemplate(w.fs.peek(TPL), { name: 'x', versionNumber: '1.0.0', productId: PRD }, MGR, T0, { picks: {} });
  assert.deepStrictEqual(TEAM.unstaffedPositions(created), TEAM.positionsOfDoc(created), 'every position is "לא משובץ"');
  assert.strictEqual((await w.plain.createDocument('versions/' + PRD + '__1.0.0__cd34.json', created)).status, 'created', 'opening is allowed');
  const edit = { 'item:itm_text0001.value': fillOf('x') };
  for (const who of [MGR, OWNER, ROOT, D1, Q1]) {
    assert.strictEqual((await save(w, w.client(who), edit)).status, 'forbidden', who.id + ' cannot fill a field of an unstaffed position');
  }
  assert.strictEqual(itemOf(doc(w), 'itm_text0001').value.rev, 1, 'nothing changed');
  assert.ok(TEAM.lockedCount(doc(w), 'dev') >= 3, 'the screen can say how many fields are locked');
});

// ---------- 4, 5: assigning and replacing ----------

test('criterion 4: assigning someone to a position opens all its fields for them at once and puts them in "my tasks"; no field is edited', async () => {
  const w = await world();
  const edit = { 'item:itm_text0001.value': fillOf('d1') };
  assert.strictEqual((await save(w, w.client(D1), edit)).status, 'forbidden');
  assert.deepStrictEqual(tasksOf(w, D1), []);
  const before = JSON.stringify(doc(w).stages);
  assert.strictEqual((await save(w, w.client(MGR), staff('dev:' + D1.id))).status, 'saved');
  assert.strictEqual(JSON.stringify(doc(w).stages), before, 'the stages are untouched by the assignment');
  assert.ok(['itm_task0001', 'itm_text0001', 'itm_chk00001'].every((id) => tasksOf(w, D1).indexOf(id) !== -1), 'every field of "dev" is a task now');
  assert.strictEqual(tasksOf(w, D1).indexOf('itm_appr0001'), -1, 'not a field of another position');
  assert.strictEqual((await save(w, w.client(D1), edit)).status, 'saved');
});

test('criterion 5: replacing a person (remove, assign) moves every field of the position to the new person', async () => {
  const w = await world({ team: ['dev:' + D1.id] });
  assert.strictEqual((await save(w, w.client(D1), { 'item:itm_text0001.value': fillOf('d1') })).status, 'saved');
  assert.strictEqual((await save(w, w.client(MGR), { ['team:dev:' + D1.id]: { hidden: true }, ['team:dev:' + D2.id]: { hidden: false } })).status, 'saved');
  assert.strictEqual((await save(w, w.client(D1), { 'item:itm_text0001.value': fillOf('again') })).status, 'forbidden', 'the removed person lost the fields');
  assert.deepStrictEqual(tasksOf(w, D1), []);
  assert.strictEqual((await save(w, w.client(D2), { 'item:itm_text0001.value': fillOf('d2') })).status, 'saved');
  assert.ok(tasksOf(w, D2).indexOf('itm_task0001') !== -1);
  assert.strictEqual(doc(w).team['dev:' + D1.id].hidden, true, 'the removed person stays in the file, hidden');
});

// ---------- 6 ----------

test('criterion 6: a field of "all version members" is filled by anyone on the team, whatever their position, and not by someone outside it', async () => {
  const w = await world({ team: ['dev:' + D1.id, 'qa:' + Q1.id] });
  const edit = (who) => ({ 'item:itm_all00001.value': fillOf(who.id) });
  assert.strictEqual((await save(w, w.client(D1), edit(D1))).status, 'saved');
  assert.strictEqual((await save(w, w.client(Q1), edit(Q1))).status, 'saved');
  assert.strictEqual((await save(w, w.client(OUT), edit(OUT))).status, 'forbidden', 'holds "dev" but is not on this team');
  assert.strictEqual((await save(w, w.client(MGR), edit(MGR))).status, 'forbidden', 'a manager who is not on the team does not fill');
  assert.strictEqual((await save(w, w.client(ROOT), edit(ROOT))).status, 'forbidden', 'scope.all is no bypass');
});

// ---------- 7, 7a, 8, 8a ----------

test('criterion 7: a plain approval is done when one performer approved; "everyone" is done only when each position of the field has approved, and a position added to the field reopens it', async () => {
  const w = await world({ team: ['qa:' + Q1.id, 'qa:' + Q2.id, 'dba:' + B1.id, 'dev:' + D1.id] });
  assert.strictEqual((await save(w, w.client(Q2), { 'item:itm_appr0001.value': approved })).status, 'saved');
  assert.strictEqual(TEAM.isApproved(itemOf(doc(w), 'itm_appr0001')), true, 'one performer of "qa" is enough');
  assert.strictEqual((await save(w, w.client(Q1), { 'item:itm_appr0002.value.entries.qa': approved })).status, 'saved');
  assert.strictEqual(TEAM.isApproved(itemOf(doc(w), 'itm_appr0002')), false, 'dba has not approved yet');
  assert.strictEqual((await save(w, w.client(B1), { 'item:itm_appr0002.value.entries.dba': approved })).status, 'saved');
  assert.strictEqual(TEAM.isApproved(itemOf(doc(w), 'itm_appr0002')), true, 'every position approved');
  assert.strictEqual(C.isItemComplete(itemOf(doc(w), 'itm_appr0002')), true);
  const access = itemOf(doc(w), 'itm_appr0002').access;
  assert.strictEqual((await save(w, w.client(MGR), { 'item:itm_appr0002.access': { performers: access.performers.concat('dev') } })).status, 'saved');
  assert.strictEqual(TEAM.isApproved(itemOf(doc(w), 'itm_appr0002')), false, 'a new position has not approved: not completed again');
  assert.strictEqual(C.isItemComplete(itemOf(doc(w), 'itm_appr0002')), false);
});

test('criterion 7a: an approval and a vote belong to the position: they stay after the one who gave them is replaced, and the history says who gave them', async () => {
  const w = await world({ team: ['qa:' + Q1.id, 'dba:' + B1.id] });
  assert.strictEqual((await save(w, w.client(Q1), { 'item:itm_appr0002.value.entries.qa': approved })).status, 'saved');
  assert.strictEqual((await save(w, w.client(Q1), { 'item:itm_gng00001.value.entries.qa': { data: { vote: 'go', comment: '' } } })).status, 'saved');
  assert.strictEqual((await save(w, w.client(MGR), { ['team:qa:' + Q1.id]: { hidden: true }, ['team:qa:' + Q2.id]: { hidden: false } })).status, 'saved');
  const d = doc(w);
  assert.strictEqual(itemOf(d, 'itm_appr0002').value.entries.qa.data.decision, 'approved', 'still approved');
  assert.strictEqual(itemOf(d, 'itm_gng00001').value.entries.qa.data.vote, 'go', 'still voted');
  assert.strictEqual(itemOf(d, 'itm_gng00001').value.entries.qa.by.id, Q1.id, 'the element names who voted');
  assert.strictEqual((await save(w, w.client(Q2), { 'item:itm_gng00001.value.entries.qa': { data: { vote: 'no-go', comment: 'שונה' } } })).status, 'saved', 'the new holder may change it like any edit');
  const e = itemOf(doc(w), 'itm_gng00001').value.entries.qa;
  assert.deepStrictEqual([e.by.id, e.history.length, e.history[e.history.length - 1].by.id], [Q2.id, 1, Q1.id], 'the previous vote stays in the history with its voter');
});

test('criterion 8: go/no-go has one vote per position, and anyone assigned to that position votes in their own name; another position cannot vote for it', async () => {
  const w = await world({ team: ['qa:' + Q1.id, 'qa:' + Q2.id, 'dba:' + B1.id, 'dev:' + D1.id] });
  const vote = (v) => ({ data: { vote: v, comment: '' } });
  assert.strictEqual((await save(w, w.client(Q2), { 'item:itm_gng00001.value.entries.qa': vote('go') })).status, 'saved');
  assert.strictEqual(itemOf(doc(w), 'itm_gng00001').value.entries.qa.by.id, Q2.id, 'in their own name');
  assert.strictEqual((await save(w, w.client(Q1), { 'item:itm_gng00001.value.entries.dba': vote('go') })).status, 'forbidden', 'qa cannot vote for dba');
  assert.strictEqual((await save(w, w.client(D1), { 'item:itm_gng00001.value.entries.qa': vote('no-go') })).status, 'forbidden', 'a team member of another position');
  assert.strictEqual((await save(w, w.client(MGR), { 'item:itm_gng00001.value.entries.dba': vote('go') })).status, 'forbidden', 'a manager does not vote');
  assert.strictEqual((await save(w, w.client(B1), { 'item:itm_gng00001.value.entries.dba': vote('go') })).status, 'saved');
  assert.deepStrictEqual(Object.keys(itemOf(doc(w), 'itm_gng00001').value.entries).sort(), ['dba', 'qa']);
  assert.deepStrictEqual(TEAM.slotKeys(itemOf(doc(w), 'itm_gng00001')), ['qa', 'dba']);
});

test('criterion 8 (bypass): a member of one position cannot clear the no-go of another position by marking the field not relevant; the field stays blocked', async () => {
  const d = versionDoc(['qa:' + Q1.id, 'dba:' + B1.id]);
  itemOf(d, 'itm_gng00001').def.allowNA = true;
  itemOf(d, 'itm_appr0002').def.allowNA = true;
  const w = await world({ doc: d });
  assert.strictEqual((await save(w, w.client(B1), { 'item:itm_gng00001.value.entries.dba': { data: { vote: 'no_go', comment: 'x' } } })).status, 'saved');
  const na = { data: {}, na: { reason: 'לא רלוונטי' }, dueDate: null, assignee: null };
  assert.strictEqual((await save(w, w.client(Q1), { 'item:itm_gng00001.value': na })).status, 'forbidden', 'qa saves na on the go/no-go');
  assert.strictEqual((await save(w, w.client(Q1), { 'item:itm_appr0002.value': na })).status, 'forbidden', 'and on the "everyone" approval');
  assert.strictEqual((await save(w, w.client(MGR), { 'item:itm_gng00001.value': na })).status, 'forbidden', 'nobody else either');
  assert.strictEqual(itemOf(doc(w), 'itm_gng00001').value.na, null, 'nothing was written');
  assert.strictEqual(C.isItemBlocked(itemOf(doc(w), 'itm_gng00001')), true);
  const forged = JSON.parse(JSON.stringify(doc(w)));
  itemOf(forged, 'itm_gng00001').value.na = { reason: 'forged' };
  assert.strictEqual(C.isItemBlocked(itemOf(forged, 'itm_gng00001')), true, 'even a file that carries the mark ignores it');
  assert.strictEqual(C.isItemComplete(itemOf(forged, 'itm_gng00001')), false);
});

test('criterion 8a: "everyone" approval and go/no-go cannot be given to "all version members": the store refuses the performers (a stored one closes the field)', async () => {
  const w = await world({ team: ['qa:' + Q1.id] });
  const mgr = w.client(MGR);
  assert.notStrictEqual((await save(w, mgr, { 'item:itm_gng00001.access': { performers: 'all' } })).status, 'saved');
  assert.notStrictEqual((await save(w, mgr, { 'item:itm_appr0002.access': { performers: 'all' } })).status, 'saved');
  assert.strictEqual((await save(w, mgr, { 'item:itm_appr0001.access': { performers: 'all' } })).status, 'saved', 'a plain approval may');
  assert.deepStrictEqual(TEAM.validatePerformers({ performers: 'all' }, { type: 'gonogo' }).length > 0, true);
  const damaged = versionDoc(['qa:' + Q1.id]);
  itemOf(damaged, 'itm_gng00001').access.performers = 'all';
  assert.strictEqual(TEAM.performersSpec(itemOf(damaged, 'itm_gng00001')).damaged, true);
  assert.strictEqual(TEAM.canPerform(Q1.id, itemOf(damaged, 'itm_gng00001'), TEAM.teamIndex(damaged)), false, 'closed for everyone');
});

// ---------- 9 ----------

test('criterion 9: the catalog describes both approval kinds (the description of a field in a version, with its kind and who must approve, is rendered and tested in fieldRenderers)', () => {
  const FT = require('../js/model/fieldTypes.js');
  assert.ok(FT.catalog().some((t) => t.id === 'approval' && /כל התפקידים/.test(t.description)), 'the catalog describes both kinds');
});

// ---------- 10, 11 ----------

test('criterion 10: only a holder of the position can be assigned; one who lost the position afterwards stays on the team and keeps the fields', async () => {
  const w = await world();
  const mgr = w.client(MGR);
  assert.strictEqual((await save(w, mgr, staff('dev:' + LOST.id))).status, 'forbidden', 'holds nothing');
  assert.strictEqual((await save(w, mgr, staff('qa:' + D1.id))).status, 'forbidden', 'holds another position');
  assert.strictEqual((await save(w, mgr, staff('dev:' + D1.id))).status, 'saved');
  const users = w.fs.peek('config/users.json');
  users.users[D1.id].positions = [];
  w.fs.put('config/users.json', JSON.stringify(users));
  assert.ok(doc(w).team['dev:' + D1.id] && !doc(w).team['dev:' + D1.id].hidden, 'still on the team');
  assert.strictEqual((await save(w, w.client(D1), { 'item:itm_text0001.value': fillOf('still') })).status, 'saved', 'the team, not the role, decides who performs');
});

test('criterion 11: the version manager, the system owner and scope.all change the team and the managers; nobody else, a team member included', async () => {
  const w = await world({ team: ['dev:' + D1.id] });
  const ok = [[MGR, 'dev:' + D2.id], [OWNER, 'qa:' + Q1.id], [ROOT, 'qa:' + Q2.id]];
  for (const [who, key] of ok) assert.strictEqual((await save(w, w.client(who), staff(key))).status, 'saved', 'team by ' + who.id);
  for (const [who, uid] of [[MGR, D2.id], [OWNER, B1.id], [ROOT, Q2.id]]) assert.strictEqual((await save(w, w.client(who), { ['manager:' + uid]: { hidden: false } })).status, 'saved', 'managers by ' + who.id);
  for (const who of [D1, Q1, OUT, LOST]) {
    assert.strictEqual((await save(w, w.client(who), staff('dba:' + B1.id))).status, 'forbidden', 'team by ' + who.id);
    assert.strictEqual((await save(w, w.client(who), { ['manager:' + who.id]: { hidden: false } })).status, 'forbidden', 'managers by ' + who.id);
  }
});

// ---------- 12, 13 ----------

test('criterion 12: there is no "version.fill" object (16 in the catalog); filling follows only the assignment, whatever roles a user holds', async () => {
  assert.strictEqual(PERM.OBJECT_IDS.length, 16);
  assert.strictEqual(PERM.OBJECT_IDS.indexOf('version.fill'), -1);
  const w = await world({ team: ['dev:' + D1.id] });
  const root = PERM.OBJECT_IDS.slice();
  const perms = w.fs.peek('config/permissions.json');
  perms.roles.list.push({ id: 'everything', name: 'הכול', objects: root, hidden: false });
  perms.positionRoles.dev = el({ roleIds: ['everything'] });
  w.fs.put('config/permissions.json', JSON.stringify(perms));
  assert.strictEqual((await save(w, w.client(OUT), { 'item:itm_text0001.value': fillOf('x') })).status, 'forbidden', 'every object, not on the team');
  assert.strictEqual((await save(w, w.client(D1), { 'item:itm_text0001.value': fillOf('x') })).status, 'saved');
});

test('criterion 13: the dashboard row carries the number of unstaffed positions, and a manager gets a "staff" task for each (the others do not)', async () => {
  const w = await world({ team: ['dev:' + D1.id] });
  const entries = (await w.plain.loadVersions()).entries;
  const row = D.buildDashboard(entries, { productName: (x) => x, userName: (x) => x }, NOW).rows[0];
  const unstaffed = TEAM.unstaffedPositions(doc(w));
  assert.deepStrictEqual(unstaffed.slice().sort(), ['dba', 'qa']);
  assert.deepStrictEqual(row.alertList.filter((a) => a.kind === 'unstaffed'), [{ kind: 'unstaffed', count: 2 }]);
  const settings = w.fs.peek('config/settings.json');
  const staffTasks = (who) => D.myTasks([doc(w)], who, NOW, { settings }).filter((t) => t.kind === 'staff').map((t) => t.positionId).sort();
  assert.deepStrictEqual(staffTasks(MGR), ['dba', 'qa']);
  assert.deepStrictEqual(staffTasks(OWNER), ['dba', 'qa'], 'the owner of the system manages it too');
  assert.deepStrictEqual(staffTasks(D1), [], 'a team member is not asked to staff');
  assert.strictEqual((await save(w, w.client(MGR), Object.assign(staff('qa:' + Q1.id), staff('dba:' + B1.id)))).status, 'saved');
  assert.deepStrictEqual(staffTasks(MGR), []);
  assert.deepStrictEqual(D.alerts(doc(w), NOW).filter((a) => a.kind === 'unstaffed'), []);
});

// ---------- 14 ----------

test('criterion 14: the release gate blocks on a required blocking field that was not filled, even when it is locked because its position is unstaffed', async () => {
  const d = versionDoc();
  d.rules = el({ releaseGate: 'enforce', requireNoteOnOverride: true });
  d.meta.status = el({ value: 'development' });
  const w = await world({ doc: d });
  assert.deepStrictEqual(TEAM.unstaffedPositions(doc(w)).indexOf('dev') !== -1, true);
  const gate = R.releaseGate(doc(w));
  assert.strictEqual(gate.allowed, false);
  assert.ok(gate.blockers.some((b) => b.itemId === 'itm_task0001'), 'Code Review (dev, unstaffed, blocking) is listed');
  const release = await save(w, w.client(ROOT), { 'meta.status': { value: 'released' } });
  assert.strictEqual(release.status, 'forbidden', 'not even scope.all passes the gate');
  assert.strictEqual(doc(w).meta.status.value, 'development');
});

// ---------- 15 ----------

test('criterion 15: new version, template and archived files are written at schemaVersion 3, and a file from a newer schema stays read-only', async () => {
  const w = await world();
  assert.strictEqual(doc(w).schemaVersion, 3);
  assert.strictEqual(w.fs.peek(TPL).schemaVersion, 3);
  assert.strictEqual(V.createVersionFromTemplate(w.fs.peek(TPL), { name: 'x', versionNumber: '1.0.0', productId: PRD }, MGR, T0).schemaVersion, 3);
  const newer = JSON.parse(JSON.stringify(doc(w)));
  newer.schemaVersion = 4;
  w.fs.put('versions/' + PRD + '__9.0.0__new1.json', JSON.stringify(newer));
  const entry = (await w.plain.loadVersions()).entries.find((e) => e.file.indexOf('9.0.0') !== -1);
  assert.strictEqual(entry.state, 'newer');
  assert.strictEqual((await save(w, w.client(MGR), { 'meta.notes': { value: 'x' } }, 'versions/' + PRD + '__9.0.0__new1.json')).status, 'readonly');
});

// ---------- 16 ----------

test('criterion 16: every change to the team and to the managers is recorded with who and when, and nothing is deleted', async () => {
  const w = await world();
  assert.strictEqual((await save(w, w.client(MGR), staff('dev:' + D1.id))).status, 'saved');
  const added = doc(w).team['dev:' + D1.id];
  assert.deepStrictEqual([added.by.id, added.at, added.rev, added.hidden], [MGR.id, NOW, 1, false]);
  assert.strictEqual((await save(w, w.client(OWNER), { ['team:dev:' + D1.id]: { hidden: true } })).status, 'saved');
  const removed = doc(w).team['dev:' + D1.id];
  assert.deepStrictEqual([removed.by.id, removed.rev, removed.hidden, removed.history.length, removed.history[0].by.id], [OWNER.id, 2, true, 1, MGR.id], 'the removal is an edit; the earlier state stays in the history');
  assert.strictEqual((await save(w, w.client(ROOT), { ['manager:' + D2.id]: { hidden: false } })).status, 'saved');
  assert.strictEqual((await save(w, w.client(ROOT), { ['manager:' + D2.id]: { hidden: true } })).status, 'saved');
  const mgr = doc(w).managers[D2.id];
  assert.deepStrictEqual([mgr.by.id, mgr.rev, mgr.hidden, mgr.history.length], [ROOT.id, 2, true, 1]);
  assert.ok(doc(w).managers[MGR.id], 'the other manager is untouched');
});

// ---------- 17 ----------

test('criterion 17: there is no join request: the paths are unknown to the file format, and someone outside the team can still read the version but not change a field', async () => {
  const P = require('../js/core/paths.js');
  assert.throws(() => P.parsePath('request:req_ab12cd34'), /Unknown path/);
  assert.throws(() => P.parsePath('member:usr_a'), /Unknown path/);
  const w = await world({ team: ['dev:' + D1.id] });
  const entries = (await w.client(OUT).store.loadVersions()).entries;
  assert.strictEqual(entries.length, 1, 'viewing is open');
  assert.strictEqual(entries[0].state, 'ok');
  assert.strictEqual((await save(w, w.client(OUT), { 'item:itm_text0001.value': fillOf('x') })).status, 'forbidden');
  const access = PERM.createAccess({ perms: w.fs.peek('config/permissions.json'), permsState: 'ok', usersDoc: w.fs.peek('config/users.json'), userId: OUT.id, settings: w.fs.peek('config/settings.json') });
  assert.strictEqual(access.canManageTeam(doc(w)), false);
  assert.strictEqual(access.canPerform(doc(w), itemOf(doc(w), 'itm_text0001')), false);
  assert.deepStrictEqual(require('../js/model/versionAccess.js').managersOf(doc(w)), [MGR.id], 'the read-only line names the managers');
});
