// Permissions of the side lists ("רשימות צד"): the storage authorizer is the only enforcement point; the "member-or-manager" tier is judged on the STORED team. Pure requirement tests plus end-to-end saves through the real authorizer.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { createFakeFs } = require('./helpers/fakeFs.js');
const { createStorage } = require('../js/core/storage.js');
const M = require('../js/core/merge.js');
const E = require('../js/core/elements.js');
const RQ = require('../js/model/permissionsRequired.js');
const VA = require('../js/model/versionAccess.js');
const PERM = require('../js/model/permissions.js');
const TEAM = require('../js/core/team.js');
const DEF = require('../js/model/defaults.js');
const SET = require('../js/model/settings.js');
const AUTH = require('../js/model/authorize.js');
const V = require('../js/model/versions.js');
const { makePerms, makeUsers, makeVersion, el } = require('./helpers/permFixtures.js');

const T0 = '2026-11-30T09:00:00.000Z';
const NOW = '2026-12-01T12:00:00.000Z';
const PRD = 'prd_a1b2c3d4';
const FILE = 'versions/' + PRD + '__4.2.0__ab12.json';
const TPL = 'templates/tpl_default_regular.json';
const actor = (id) => ({ id, name: id });
const MGR = actor('usr_mgr00001');   // listed manager of the version, not on the team
const OWNER = actor('usr_owner001'); // owner of the system, not on the team
const ROOT = actor('usr_root0001');  // scope.all, not on the team
const D1 = actor('usr_dev00001');    // on the team at dev
const D2 = actor('usr_dev00002');    // on the team at dev
const OUT = actor('usr_out00001');   // holds dev, NOT on the team
const GONE = actor('usr_gone0001');  // on the team, but the entry is hidden
const PEND = actor('usr_pend0001');  // on the team, but a registration still pending
const GHOST = actor('usr_ghost001'); // not in users.json at all

const LST = 'lst_aaaaaaaa';
const ROW = 'row_bbbbbbbb';
const LP = 'sidelist:' + LST;
const RP = LP + '.entries.' + ROW;
const listContent = (over) => Object.assign({ name: 'סיכונים', type: 'list_text', config: {}, hidden: false, order: 10 }, over || {});
const rowContent = (text, over) => Object.assign({ hidden: false, order: 10, data: { text: text || 'שורה' } }, over || {});
const COL = { id: 'col_aaaaaaaa', label: 'שם', kind: 'text' };
const tableContent = (columns) => listContent({ type: 'list_table', config: { columns } });

function versionDoc(over) {
  const doc = makeVersion(['dev:' + D1.id, 'dev:' + D2.id, 'dev:' + PEND.id, 'dev:' + GONE.id]);
  doc.team['dev:' + GONE.id] = el({ hidden: true });
  doc.managers = { [MGR.id]: el({ hidden: false }) };
  doc.sideLists = { [LST]: Object.assign(el(listContent()), { entries: { [ROW]: el(rowContent('קיים')) } }) };
  return over ? over(doc) || doc : doc;
}

async function world(o) {
  const x = o || {};
  const fs = createFakeFs();
  const settings = require('../js/core/schema.js').upgrade('config/settings.json', SET.defaultSettings(DEF.SYSTEM_ACTOR, T0));
  settings.products.list = [{ id: PRD, name: 'גבייה', hidden: false }];
  settings.owners = { [PRD + ':' + OWNER.id]: el({ hidden: false }) };
  fs.put('config/settings.json', JSON.stringify(settings));
  fs.put('config/users.json', JSON.stringify(makeUsers({
    [MGR.id]: { positions: [] }, [OWNER.id]: { positions: [] }, [ROOT.id]: { positions: ['chief'] }, [D1.id]: { positions: ['dev'] }, [D2.id]: { positions: ['dev'] },
    [OUT.id]: { positions: ['dev'] }, [GONE.id]: { positions: ['dev'] }, [PEND.id]: { positions: ['dev'], status: 'pending' }
  })));
  if (x.perms !== null) {
    fs.put('config/permissions.json', JSON.stringify(makePerms({ enforcement: x.enforcement || 'on', roles: { worker: ['template.view'], root: ['scope.all', 'template.edit'] }, positionRoles: { dev: ['worker'], chief: ['root'] } })));
  }
  const plain = createStorage(fs, { now: () => NOW });
  await DEF.installDefaults(plain, T0);
  fs.put(FILE, JSON.stringify(x.doc || versionDoc()));
  const client = (who) => ({ who, store: createStorage(fs, { now: () => NOW, authorizer: AUTH.createAuthorizer() }) });
  return { fs, plain, client };
}
const doc = (w) => w.fs.peek(FILE);
/** Saves `edits` (path -> new content) against the stored file as `c`. */
const save = (w, c, edits, base) => {
  const b = base || doc(w);
  const dirty = {};
  Object.keys(edits).forEach((p) => M.markDirty(dirty, b, p, edits[p], ''));
  return c.store.save(FILE, { base: b, dirty, actor: c.who, requireNoteOnOverride: false });
};
const rawSave = (w, c, dirty) => c.store.save(FILE, { base: doc(w), dirty, actor: c.who, requireNoteOnOverride: false });
const status = async (p) => (await p).status;
const added = (content) => ({ baseRev: null, newContent: content, note: '' });
const NEWROW = (n) => LP + '.entries.row_new0000' + n;

// ---------- the tier ----------

test('tier member-or-manager (pure): a visible team member, a listed manager, a system owner and a scope.all holder pass; a non-member, a hidden entry, a pending user and an unknown user do not', () => {
  const d = versionDoc();
  const users = makeUsers({ [D1.id]: { positions: ['dev'] }, [OUT.id]: { positions: ['dev'] }, [MGR.id]: { positions: [] }, [GONE.id]: { positions: ['dev'] }, [PEND.id]: { positions: ['dev'], status: 'pending' }, [OWNER.id]: { positions: [] }, [ROOT.id]: { positions: [] } });
  const perms = makePerms({ roles: { root: ['scope.all'] }, positionRoles: {} });
  users.users[ROOT.id] = Object.assign({}, users.users[ROOT.id], { directRoles: ['root'] });
  const settings = { owners: { [PRD + ':' + OWNER.id]: el({ hidden: false }) } };
  const ctx = { perms, enforcement: 'on', settings, usersDoc: users };
  const alt = { tier: 'member-or-manager', scope: PERM.scopeOfVersion(d), team: TEAM.teamIndex(d) };
  const allows = (who) => VA.tierAllows(PERM.userRecord(users, who.id), alt, ctx);
  assert.deepStrictEqual([D1, MGR, OWNER, ROOT].map(allows), [true, true, true, true]);
  assert.deepStrictEqual([OUT, GONE, PEND, GHOST].map(allows), [false, false, false, false]);
  assert.strictEqual(VA.tierAllows(null, alt, ctx), false, 'no user');
  assert.strictEqual(VA.tierAllows(PERM.userRecord(users, OUT.id), alt, Object.assign({}, ctx, { enforcement: 'off' })), true, 'enforcement off is open like every tier');
  assert.strictEqual(VA.tierAllows(PERM.userRecord(users, D1.id), alt, Object.assign({}, ctx, { enforcement: 'locked' })), false, 'locked');
});

test('tier member-or-manager: a damaged team (not an object, an array, a malformed key) gives nobody membership, managers still pass', () => {
  const users = makeUsers({ [D1.id]: { positions: ['dev'] }, [MGR.id]: { positions: [] } });
  const ctx = { perms: makePerms({ roles: {} }), enforcement: 'on', settings: null, usersDoc: users };
  [{ team: 'junk' }, { team: [] }, { team: null }, { team: { 'dev:Bad Key': el({ hidden: false }) } }].forEach((bad) => {
    const d = Object.assign(versionDoc(), bad);
    d.team = bad.team;
    const alt = { tier: 'member-or-manager', scope: PERM.scopeOfVersion(d), team: TEAM.teamIndex(d) };
    assert.strictEqual(VA.tierAllows(PERM.userRecord(users, D1.id), alt, ctx), false, JSON.stringify(bad));
    assert.strictEqual(VA.tierAllows(PERM.userRecord(users, MGR.id), alt, ctx), true, 'manager: ' + JSON.stringify(bad));
  });
});

test('canUseSideLists (the UI question) asks the same tier over a document', () => {
  const d = versionDoc();
  const users = makeUsers({ [D1.id]: { positions: ['dev'] }, [OUT.id]: { positions: ['dev'] }, [MGR.id]: { positions: [] } });
  const ctx = { perms: makePerms({ roles: {} }), enforcement: 'on', settings: null, usersDoc: users };
  const can = (who) => VA.canUseSideLists(PERM.userRecord(users, who.id), d, ctx);
  assert.deepStrictEqual([D1, MGR, OUT].map(can), [true, true, false]);
  const access = (who) => PERM.createAccess({ perms: ctx.perms, permsState: 'ok', usersDoc: users, userId: who.id, settings: null });
  assert.deepStrictEqual([D1, MGR, OUT].map((who) => access(who).canUseSideLists(d)), [true, true, false]);
});

// ---------- requirements (pure) ----------

const V_SCOPE = () => PERM.scopeOfVersion(versionDoc());
const run = (dirty, d, file) => RQ.requiredObjects(dirty, d || versionDoc(), { file: file || FILE, actor: D1 });
const cd = (content, baseRev) => ({ baseRev: baseRev === undefined ? 1 : baseRev, newContent: content, note: '' });

test('every side-list write (add, rename, columns, hide, row add, row edit) needs exactly the member-or-manager tier on the STORED team and no catalog object', () => {
  const res = run({ [LP]: cd(listContent({ name: 'חדש' })), 'sidelist:lst_cccccccc': added(listContent()), [RP]: cd(rowContent('x')), [NEWROW(1)]: added(rowContent('y')) });
  assert.deepStrictEqual(res.invalid, []);
  assert.strictEqual(res.requirements.length, 4);
  res.requirements.forEach((r) => {
    assert.strictEqual(r.anyOf.length, 1);
    assert.strictEqual(r.anyOf[0].tier, 'member-or-manager');
    assert.strictEqual(r.anyOf[0].object, undefined, 'no catalog object');
    assert.deepStrictEqual(r.anyOf[0].team, TEAM.teamIndex(versionDoc()));
    assert.deepStrictEqual(r.anyOf[0].scope, V_SCOPE());
  });
});

test('self-assigning to the team and adding a list in the same save does not grant access: the tier is judged on the stored team', () => {
  const users = makeUsers({ [OUT.id]: { positions: ['dev'] }, [MGR.id]: { positions: [] } });
  const ctx = { perms: makePerms({ roles: {} }), enforcement: 'on', settings: null, usersDoc: users };
  const res = run({ ['team:dev:' + OUT.id]: added({ hidden: false }), 'sidelist:lst_cccccccc': added(listContent()) });
  const verdict = RQ.evaluate(res, PERM.userRecord(users, OUT.id), ctx);
  assert.ok(verdict.denied.some((x) => x.path === 'sidelist:lst_cccccccc'), 'the side-list add is denied: ' + JSON.stringify(verdict.denied));
  assert.strictEqual(verdict.ok, false);
});

test('a list name must be a non-blank string: empty, spaces, missing, a number, an object are refused; a legitimate name with surrounding spaces is not our business', () => {
  [{ name: '' }, { name: '   ' }, { name: undefined }, { name: 5 }, { name: {} }, { name: null }].forEach((over) => {
    const c = listContent(over);
    if (over.name === undefined) delete c.name;
    assert.strictEqual(run({ 'sidelist:lst_cccccccc': added(c) }).invalid.length, 1, JSON.stringify(over));
  });
});

test('the type must be one of the eight list types, and a stored list never changes its type', () => {
  ['text', 'task', 'checklist', 'embed', 'heading', '', 5, null, '__proto__', 'constructor', 'list_other'].forEach((type) => {
    assert.strictEqual(run({ 'sidelist:lst_cccccccc': added(listContent({ type })) }).invalid.length, 1, String(type));
  });
  ['list_table', 'list_checklist', 'list_links', 'list_text', 'list_tasks', 'list_runbook', 'list_kv', 'list_risks'].forEach((type) => {
    const content = listContent({ type, config: type === 'list_table' ? { columns: [COL] } : {} });
    assert.deepStrictEqual(run({ 'sidelist:lst_cccccccc': added(content) }).invalid, [], type);
  });
  assert.strictEqual(run({ [LP]: cd(listContent({ type: 'list_kv' })) }).invalid.length, 1, 'list_text -> list_kv');
  assert.strictEqual(run({ [LP]: cd(listContent({ type: 'list_table', config: { columns: [COL] } })) }).invalid.length, 1, 'list_text -> list_table');
  assert.deepStrictEqual(run({ [LP]: cd(listContent({ name: 'שם אחר' })) }).invalid, [], 'a rename keeps the type');
});

test('list content: only name, type, config, hidden, order; metadata keys and entries are refused (they would forge who/when or smuggle rows); hidden and order are typed', () => {
  const bad = (over) => run({ [LP]: cd(Object.assign(listContent(), over)) }).invalid.length;
  assert.strictEqual(bad({ rev: 9 }), 1);
  assert.strictEqual(bad({ by: { id: 'usr_x', name: 'x' } }), 1);
  assert.strictEqual(bad({ at: T0 }), 1);
  assert.strictEqual(bad({ note: 'x' }), 1);
  assert.strictEqual(bad({ history: [] }), 1);
  assert.strictEqual(bad({ entries: { row_zzzzzzzz: el(rowContent()) } }), 1);
  assert.strictEqual(bad({ requirement: 'block' }), 1, 'a side list has no requirement');
  assert.strictEqual(bad({ access: { performers: 'all' } }), 1, 'no access element');
  assert.strictEqual(bad({ na: { reason: 'x' } }), 1, 'no not-relevant mark');
  assert.strictEqual(bad({ hidden: 'yes' }), 1);
  assert.strictEqual(bad({ order: '10' }), 1);
  assert.strictEqual(bad({ order: Infinity }), 1);
  assert.strictEqual(run({ [LP]: cd('x') }).invalid.length, 1, 'not an object');
  assert.strictEqual(run({ [LP]: cd([]) }).invalid.length, 1, 'an array');
  assert.strictEqual(run({ [LP]: cd(null) }).invalid.length, 1);
  const withProto = JSON.parse('{"name":"x","type":"list_text","config":{},"hidden":false,"order":10,"__proto__":{"a":1}}');
  assert.strictEqual(run({ [LP]: cd(withProto) }).invalid.length, 1, 'a reserved key in the content');
});

// ---------- share scope: the optional `owner` (UI-level privacy only; the file stays readable by anyone) ----------

const personalContent = (owner, over) => listContent(Object.assign({ owner }, over || {}));
const storedPersonal = () => versionDoc((d) => { d.sideLists[LST] = Object.assign(el(personalContent(D1.id)), { entries: {} }); });

test('owner: a new list may carry owner = the saving user\'s id; another user\'s id, a blank, a non-string and a missing-actor mismatch are refused', () => {
  const add = (content, ctxOver) => RQ.requiredObjects({ 'sidelist:lst_cccccccc': added(content) }, versionDoc(), Object.assign({ file: FILE, actor: D1 }, ctxOver || {}));
  assert.deepStrictEqual(add(personalContent(D1.id)).invalid, [], 'own id');
  assert.strictEqual(add(personalContent(D1.id)).requirements.length, 1, 'still the member-or-manager tier');
  assert.strictEqual(add(personalContent(D2.id)).invalid.length, 1, 'someone else\'s id cannot be forged');
  [personalContent(''), personalContent('   '), personalContent(5), personalContent(null), personalContent({ id: D1.id }), personalContent(['x'])].forEach((c, i) => {
    assert.strictEqual(add(c).invalid.length, 1, 'malformed owner #' + i);
  });
  assert.deepStrictEqual(add(listContent()).invalid, [], 'no owner = shared');
});

test('owner: when the authorizer has no actor identity only the type is validated (a non-empty string passes, a number does not)', () => {
  const add = (content) => RQ.requiredObjects({ 'sidelist:lst_cccccccc': added(content) }, versionDoc(), { file: FILE });
  assert.deepStrictEqual(add(personalContent('usr_anyone01')).invalid, []);
  assert.strictEqual(add(personalContent(5)).invalid.length, 1);
  assert.strictEqual(add(personalContent('')).invalid.length, 1);
});

test('owner: on a stored list it can be neither changed, nor added to a shared list, nor removed from a personal one; a rename or hide that keeps it passes', () => {
  const personal = storedPersonal();
  const edit = (content, d) => run({ [LP]: cd(content) }, d).invalid.length;
  assert.strictEqual(edit(personalContent(D1.id, { name: 'שם חדש' }), personal), 0, 'rename keeps the owner');
  assert.strictEqual(edit(personalContent(D1.id, { hidden: true }), personal), 0, 'hide keeps the owner');
  assert.strictEqual(edit(personalContent(D2.id), personal), 1, 'changed to someone else');
  assert.strictEqual(edit(personalContent(D1.id.replace('1', '9')), personal), 1, 'changed to any other value');
  assert.strictEqual(edit(listContent(), personal), 1, 'removed: a personal list cannot be made shared');
  assert.strictEqual(edit(personalContent(D1.id), versionDoc()), 1, 'added to a shared list: it cannot be made personal');
  assert.strictEqual(edit(listContent({ name: 'שם חדש' }), versionDoc()), 0, 'a shared list stays editable');
});

test('owner: a row write into a personal list needs the same tier as any side-list row (UI privacy is not an access rule)', () => {
  const r = run({ [RP]: cd(rowContent('x')) }, storedPersonal());
  assert.deepStrictEqual(r.invalid, []);
  assert.strictEqual(r.requirements[0].anyOf[0].tier, 'member-or-manager');
});

test('owner (end to end): a member saves a personal list as himself; forging another member as owner, or re-assigning / dropping the owner later, is refused and nothing is written', async () => {
  const w = await world();
  const c = w.client(D1);
  assert.strictEqual(await status(save(w, c, { 'sidelist:lst_cccccccc': personalContent(D2.id) })), 'forbidden', 'D1 cannot create a list owned by D2');
  assert.strictEqual(doc(w).sideLists.lst_cccccccc, undefined);
  assert.strictEqual(await status(save(w, c, { 'sidelist:lst_cccccccc': personalContent(D1.id) })), 'saved');
  assert.strictEqual(doc(w).sideLists.lst_cccccccc.owner, D1.id);
  assert.strictEqual(doc(w).sideLists.lst_cccccccc.by.id, D1.id);
  assert.strictEqual(await status(save(w, c, { 'sidelist:lst_cccccccc': personalContent(D1.id, { name: 'שם אחר' }) })), 'saved', 'rename');
  assert.strictEqual(await status(save(w, c, { 'sidelist:lst_cccccccc': personalContent(D2.id, { name: 'שם אחר' }) })), 'forbidden', 're-assign');
  assert.strictEqual(await status(save(w, c, { 'sidelist:lst_cccccccc': listContent({ name: 'שם אחר' }) })), 'forbidden', 'make it shared');
  assert.strictEqual(await status(save(w, c, { [LP]: personalContent(D1.id) })), 'forbidden', 'make a shared list personal');
  assert.strictEqual(doc(w).sideLists.lst_cccccccc.owner, D1.id);
  assert.strictEqual(doc(w).sideLists[LST].owner, undefined);
});

test('row content: only hidden, order and data (a plain object); metadata, entries and extra keys are refused; the row\'s list must exist (stored, or added in this very save)', () => {
  const bad = (content, dirty, d) => run(Object.assign({ [RP]: cd(content) }, dirty || {}), d).invalid.length;
  assert.strictEqual(bad(rowContent()), 0);
  assert.strictEqual(bad(Object.assign(rowContent(), { rev: 3 })), 1);
  assert.strictEqual(bad(Object.assign(rowContent(), { by: { id: 'x', name: 'x' } })), 1);
  assert.strictEqual(bad(Object.assign(rowContent(), { entries: {} })), 1);
  assert.strictEqual(bad(Object.assign(rowContent(), { na: null })), 1);
  assert.strictEqual(bad({ hidden: false, order: 10, data: 'x' }), 1);
  assert.strictEqual(bad({ hidden: false, order: 10, data: [] }), 1);
  assert.strictEqual(bad({ hidden: false, order: 10 }), 1, 'no data');
  assert.strictEqual(bad({ hidden: 1, order: 10, data: {} }), 1);
  assert.strictEqual(bad(rowContent(), null, makeVersion([])), 1, 'the list does not exist');
  assert.strictEqual(bad(rowContent(), { [LP]: added(listContent()) }, makeVersion([])), 0, 'but it is added in this save');
});

test('path hardening: reserved keys, wrong id shapes and unknown sub-paths of a side list are unknown paths (never reach a prototype)', () => {
  [LP + '.entries.__proto__', LP + '.entries.constructor', LP + '.entries.prototype', 'sidelist:__proto__', 'sidelist:constructor', LP + '.value', LP + '.def', LP + '.entries', 'sidelist:lst_AAAAAAAA', LP + '.entries.row_x'].forEach((p) => {
    const r = run({ [p]: added(rowContent()) });
    assert.deepStrictEqual(r.invalid.map((i) => i.reason), ['unknown-path'], p);
    assert.deepStrictEqual(r.requirements, [], p);
  });
});

test('list_table columns: valid shapes pass; a stored column keeps its kind and may not be dropped (hide it); unknown kinds, bad ids, extra keys and a non-array are refused; other types carry no config', () => {
  const stored = versionDoc((d) => { d.sideLists[LST] = Object.assign(el(tableContent([COL, { id: 'col_bbbbbbbb', label: 'סוג', kind: 'select', options: [{ id: 'opt_aaaaaaaa', label: 'א' }] }])), { entries: {} }); });
  const edit = (columns) => run({ [LP]: cd(tableContent(columns)) }, stored).invalid.length;
  const sel = { id: 'col_bbbbbbbb', label: 'סוג', kind: 'select', options: [{ id: 'opt_aaaaaaaa', label: 'א' }] };
  assert.strictEqual(edit([COL, sel]), 0, 'unchanged');
  assert.strictEqual(edit([Object.assign({}, COL, { label: 'שם חדש' }), sel]), 0, 'rename a column');
  assert.strictEqual(edit([Object.assign({}, COL, { hidden: true }), sel]), 0, 'hide a column');
  assert.strictEqual(edit([COL, sel, { id: 'col_cccccccc', label: 'חדש', kind: 'date' }]), 0, 'add a column');
  assert.strictEqual(edit([COL, Object.assign({}, sel, { options: [{ id: 'opt_aaaaaaaa', label: 'א' }, { id: 'opt_bbbbbbbb', label: 'ב', hidden: true }] })]), 0, 'options');
  assert.strictEqual(edit([Object.assign({}, COL, { kind: 'number' }), sel]), 1, 'the kind of a saved column is immutable');
  assert.strictEqual(edit([COL]), 1, 'a saved column cannot be dropped');
  assert.strictEqual(edit([COL, sel, { id: 'col_cccccccc', label: 'x', kind: 'formula' }]), 1, 'unknown kind');
  assert.strictEqual(edit([COL, sel, { id: 'bad', label: 'x', kind: 'text' }]), 1, 'bad id');
  assert.strictEqual(edit([COL, sel, { id: 'col_cccccccc', label: 'x', kind: 'text', extra: 1 }]), 1, 'extra key');
  assert.strictEqual(edit([COL, sel, { id: 'col_cccccccc', label: 5, kind: 'text' }]), 1, 'label type');
  assert.strictEqual(edit([COL, sel, { id: COL.id, label: 'כפול', kind: 'text' }]), 1, 'duplicate id');
  assert.strictEqual(run({ [LP]: cd(listContent({ type: 'list_table', config: { columns: 'x' } })) }, stored).invalid.length, 1, 'columns not an array');
  assert.strictEqual(run({ [LP]: cd(listContent({ type: 'list_table', config: { columns: [COL], minRows: 3 } })) }, stored).invalid.length, 1, 'minRows is not a side-list setting');
  assert.strictEqual(run({ 'sidelist:lst_cccccccc': added(listContent({ type: 'list_text', config: { columns: [COL] } })) }).invalid.length, 1, 'a non-table list has no config');
  assert.strictEqual(run({ 'sidelist:lst_cccccccc': added(listContent({ type: 'list_text', config: 'x' })) }).invalid.length, 1);
});

test('a side-list path in a template, settings, users or permissions file is invalid in every file but a version', () => {
  const tpl = { schemaVersion: 3, id: 'tpl_a', rev: 1, def: {}, rules: {}, stages: [] };
  [[tpl, 'templates/tpl_a.json'], [{}, 'config/settings.json'], [{ users: {} }, 'config/users.json'], [{ roles: {} }, 'config/permissions.json']].forEach(([d, file]) => {
    [LP, RP].forEach((p) => {
      const r = RQ.requiredObjects({ [p]: added(p === LP ? listContent() : rowContent()) }, d, { file, actor: D1 });
      assert.deepStrictEqual(r.requirements, [], file + ' ' + p);
      assert.deepStrictEqual(r.invalid.map((i) => i.reason), ['unknown-path'], file + ' ' + p);
    });
  });
  const archived = RQ.requiredObjects({ [LP]: added(listContent()) }, versionDoc(), { file: 'archive/2026/x.json', actor: D1 });
  assert.strictEqual(archived.invalid.length, 1, 'an archived version is not edited');
});

test('the side-list tier appears in the denial as "@member-or-manager" (what the UI turns into a Hebrew line)', () => {
  const users = makeUsers({ [OUT.id]: { positions: ['dev'] } });
  const verdict = RQ.evaluate(run({ [RP]: cd(rowContent('x')) }), PERM.userRecord(users, OUT.id), { perms: makePerms({ roles: {} }), enforcement: 'on', settings: null, usersDoc: users });
  assert.deepStrictEqual(verdict.denied.map((d) => [d.path, d.objects, d.reason]), [[RP, ['@member-or-manager'], 'forbidden']]);
});

// ---------- end to end through the real authorizer ----------

test('a team member adds a list, fills it, renames it, hides it and restores it; each is its own saved element with the member as author', async () => {
  const w = await world();
  const c = w.client(D1);
  assert.strictEqual(await status(save(w, c, { 'sidelist:lst_cccccccc': listContent({ name: 'חדשה', order: 20 }) })), 'saved');
  assert.strictEqual(await status(save(w, c, { 'sidelist:lst_cccccccc.entries.row_dddddddd': rowContent('ראשון') })), 'saved');
  assert.strictEqual(doc(w).sideLists.lst_cccccccc.entries.row_dddddddd.by.id, D1.id);
  assert.strictEqual(await status(save(w, c, { 'sidelist:lst_cccccccc.entries.row_dddddddd': rowContent('ערוך') })), 'saved');
  assert.strictEqual(doc(w).sideLists.lst_cccccccc.entries.row_dddddddd.rev, 2);
  assert.strictEqual(await status(save(w, c, { [RP]: rowContent('קיים', { hidden: true }) })), 'saved', 'removing a row hides it');
  assert.strictEqual(await status(save(w, c, { [LP]: listContent({ name: 'שם חדש' }) })), 'saved');
  assert.strictEqual(await status(save(w, c, { [LP]: listContent({ name: 'שם חדש', hidden: true }) })), 'saved');
  assert.strictEqual(await status(save(w, c, { [LP]: listContent({ name: 'שם חדש', hidden: false }) })), 'saved');
  assert.strictEqual(doc(w).sideLists[LST].name, 'שם חדש');
  assert.strictEqual(doc(w).sideLists[LST].entries[ROW].hidden, true, 'the rows survive list edits');
});

test('a manager, the system owner and a scope.all holder who are NOT on the team may use the side lists (the manager tier); a plain holder of "dev" who is not assigned may not', async () => {
  const w = await world();
  for (const [i, who] of [MGR, OWNER, ROOT].entries()) {
    assert.strictEqual(await status(save(w, w.client(who), { [NEWROW(i + 5)]: rowContent(who.id) })), 'saved', who.id);
  }
  for (const who of [OUT, GHOST]) {
    const r = await save(w, w.client(who), { [NEWROW(2)]: rowContent('x') });
    assert.strictEqual(r.status, 'forbidden', who.id);
    assert.deepStrictEqual(r.denied.map((d) => d.objects), [['@member-or-manager']]);
  }
  assert.strictEqual(Object.keys(doc(w).sideLists[LST].entries).length, 4, 'the original row and the three allowed ones');
});

test('a removed (hidden) team entry, a pending user and an unknown user are not members', async () => {
  const w = await world();
  for (const who of [GONE, PEND, GHOST]) {
    assert.strictEqual(await status(save(w, w.client(who), { 'sidelist:lst_cccccccc': listContent() })), 'forbidden', who.id);
  }
  assert.strictEqual(doc(w).sideLists.lst_cccccccc, undefined);
});

test('a non-member cannot grant himself access in the same save (the team entry and the list add together are refused, nothing is written)', async () => {
  const w = await world();
  const r = await save(w, w.client(OUT), { ['team:dev:' + OUT.id]: { hidden: false }, 'sidelist:lst_cccccccc': listContent() });
  assert.strictEqual(r.status, 'forbidden');
  assert.strictEqual(doc(w).sideLists.lst_cccccccc, undefined);
  assert.strictEqual(doc(w).team['dev:' + OUT.id], undefined);
});

test('a damaged team (not an object, or an array) leaves nobody a member, but managers still write; a hand-damaged side-list entry does not stop a save', async () => {
  for (const junk of ['junk', [], null]) {
    const w = await world({ doc: versionDoc((d) => { d.team = junk; }) });
    assert.strictEqual(await status(save(w, w.client(D1), { [NEWROW(1)]: rowContent('x') })), 'forbidden', JSON.stringify(junk));
    assert.strictEqual(await status(save(w, w.client(MGR), { [NEWROW(1)]: rowContent('x') })), 'saved', 'manager: ' + JSON.stringify(junk));
  }
  const damaged = await world({ doc: versionDoc((d) => { d.sideLists.lst_nullnull = null; d.sideLists.bad_key = 5; }) });
  assert.strictEqual(await status(save(damaged, damaged.client(D1), { [NEWROW(1)]: rowContent('x') })), 'saved');
  assert.strictEqual(doc(damaged).sideLists.lst_nullnull, null, 'the damaged entry was not overwritten');
});

test('enforcement off, or no permissions.json at all, leaves the side lists open to any actor (like every tier)', async () => {
  for (const o of [{ enforcement: 'off' }, { perms: null }]) {
    const w = await world(o);
    assert.strictEqual(await status(save(w, w.client(OUT), { [NEWROW(1)]: rowContent('x') })), 'saved', JSON.stringify(o));
    assert.strictEqual(await status(save(w, w.client(GHOST), { 'sidelist:lst_cccccccc': listContent() })), 'saved', JSON.stringify(o));
  }
});

test('even with permissions on, malformed content is refused for a member: wrong type, type change, blank name, metadata, entries, a reserved path key', async () => {
  const w = await world();
  const c = w.client(D1);
  const refused = async (dirty, label) => { const r = await rawSave(w, c, dirty); assert.strictEqual(r.status, 'forbidden', label); };
  await refused({ 'sidelist:lst_cccccccc': added(listContent({ type: 'task' })) }, 'type not a list type');
  await refused({ [LP]: { baseRev: 1, newContent: listContent({ type: 'list_kv' }), note: '' } }, 'type change');
  await refused({ 'sidelist:lst_cccccccc': added(listContent({ name: '  ' })) }, 'blank name');
  await refused({ [LP]: { baseRev: 1, newContent: Object.assign(listContent(), { rev: 99, by: { id: ROOT.id, name: 'x' } }), note: '' } }, 'forged metadata');
  await refused({ [LP]: { baseRev: 1, newContent: Object.assign(listContent(), { entries: { row_zzzzzzzz: el(rowContent()) } }), note: '' } }, 'rows smuggled in the list element');
  await refused({ [LP + '.entries.__proto__']: added(rowContent()) }, 'reserved key');
  await refused({ [LP + '.entries.constructor']: added(rowContent()) }, 'reserved key');
  assert.strictEqual(doc(w).sideLists[LST].type, 'list_text');
  assert.strictEqual(doc(w).sideLists[LST].rev, 1);
});

test('any member may edit the columns of a side list_table (add, rename, hide), but not change a saved column\'s kind', async () => {
  const w = await world({ doc: versionDoc((d) => { d.sideLists[LST] = Object.assign(el(tableContent([COL])), { entries: {} }); }) });
  const c = w.client(D2);
  assert.strictEqual(await status(save(w, c, { [LP]: tableContent([Object.assign({}, COL, { label: 'שם חדש' }), { id: 'col_bbbbbbbb', label: 'תאריך', kind: 'date' }]) })), 'saved');
  assert.strictEqual(await status(save(w, c, { [LP]: tableContent([Object.assign({}, COL, { label: 'שם חדש', hidden: true }), { id: 'col_bbbbbbbb', label: 'תאריך', kind: 'date' }]) })), 'saved');
  assert.strictEqual(await status(save(w, c, { [LP]: tableContent([Object.assign({}, COL, { kind: 'number' }), { id: 'col_bbbbbbbb', label: 'תאריך', kind: 'date' }]) })), 'forbidden');
  assert.strictEqual(doc(w).sideLists[LST].config.columns[0].kind, 'text');
});

test('this is no bypass of field performers: a team member who does not perform a field still cannot fill it, side lists or not', async () => {
  const w = await world();
  const stage = doc(w).stages[0];
  const task = stage.items.find((i) => i.id === 'itm_task0001');
  const r = await save(w, w.client(D1), { 'item:itm_appr0001.value': { data: { decision: 'approved', comment: '' }, na: null, dueDate: null, assignee: null } });
  assert.strictEqual(r.status, 'forbidden', 'the approval belongs to qa');
  assert.ok(task);
});

test('parallel adds do not conflict: two members adding rows to the same list, or different lists, from the same stale base both land', async () => {
  const w = await world();
  const base = doc(w);
  assert.strictEqual(await status(save(w, w.client(D1), { [NEWROW(1)]: rowContent('מדנה') }, base)), 'saved');
  assert.strictEqual(await status(save(w, w.client(D2), { [NEWROW(2)]: rowContent('מיוסי') }, base)), 'saved');
  assert.strictEqual(await status(save(w, w.client(D1), { 'sidelist:lst_cccccccc': listContent({ name: 'א', order: 20 }) }, base)), 'saved');
  assert.strictEqual(await status(save(w, w.client(D2), { 'sidelist:lst_dddddddd': listContent({ name: 'ב', order: 30 }) }, base)), 'saved');
  assert.deepStrictEqual(Object.keys(doc(w).sideLists[LST].entries).sort(), [ROW, 'row_new00001', 'row_new00002']);
  assert.deepStrictEqual(Object.keys(doc(w).sideLists).sort(), [LST, 'lst_cccccccc', 'lst_dddddddd']);
});

test('edits check that element\'s own rev: a stale rename or a stale row edit conflicts; an edit of another row does not', async () => {
  const w = await world();
  const base = doc(w);
  assert.strictEqual(await status(save(w, w.client(D1), { [LP]: listContent({ name: 'של דנה' }) }, base)), 'saved');
  assert.strictEqual(await status(save(w, w.client(D2), { [LP]: listContent({ name: 'של יוסי' }) }, base)), 'conflicts');
  assert.strictEqual(await status(save(w, w.client(D1), { [RP]: rowContent('א') }, base)), 'saved');
  assert.strictEqual(await status(save(w, w.client(D2), { [RP]: rowContent('ב') }, base)), 'conflicts');
  assert.strictEqual(await status(save(w, w.client(D2), { [NEWROW(3)]: rowContent('ג') }, base)), 'saved', 'a new row is not touched by the other rows');
});

test('opening a version: sideLists must be absent or empty; a copy carrying lists is refused', async () => {
  const w = await world();
  const tpl = w.fs.peek(TPL);
  const make = (n) => V.createVersionFromTemplate(tpl, { name: 'x', versionNumber: n, productId: PRD }, OWNER, T0, { picks: {} });
  const create = (d, n) => w.client(OWNER).store.createDocument('versions/' + PRD + '__' + n + '__cd34.json', d, { actor: OWNER });
  assert.strictEqual((await create(make('1.0.0'), '1.0.0')).status, 'created', 'none at all');
  assert.strictEqual((await create(Object.assign(make('1.0.1'), { sideLists: {} }), '1.0.1')).status, 'created', 'an empty map');
  const withList = Object.assign(make('1.0.2'), { sideLists: { [LST]: el(listContent()) } });
  assert.strictEqual((await create(withList, '1.0.2')).status, 'forbidden', 'a list');
  assert.strictEqual((await create(Object.assign(make('1.0.3'), { sideLists: { [LST]: null } }), '1.0.3')).status, 'forbidden', 'even a damaged entry');
  assert.strictEqual((await create(Object.assign(make('1.0.4'), { sideLists: [] }), '1.0.4')).status, 'forbidden', 'a non-object map');
  assert.strictEqual((await create(Object.assign(make('1.0.5'), { sideLists: null }), '1.0.5')).status, 'forbidden');
});

test('a template save carrying a side-list path is refused even for a template editor', async () => {
  const w = await world();
  const root = w.client(ROOT);
  const tpl = w.fs.peek(TPL);
  const r = await root.store.save(TPL, { base: tpl, dirty: { [LP]: added(listContent()) }, actor: ROOT });
  assert.strictEqual(r.status, 'forbidden');
  assert.strictEqual(w.fs.peek(TPL).sideLists, undefined);
  assert.ok(E.contentEquals(w.fs.peek(TPL), tpl));
});
