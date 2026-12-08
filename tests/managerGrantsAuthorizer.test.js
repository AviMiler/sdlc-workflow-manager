// Integration tests (real authorizer in storage, enforcement on) for the version-manager grants: a granted manager saves on THEIR version only, the setting itself is written with permissions.manage only, validated, and recorded in history.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { createStorage } = require('../js/core/storage.js');
const AUTH = require('../js/model/authorize.js');
const M = require('../js/core/merge.js');
const E = require('../js/core/elements.js');
const { createFakeFs } = require('./helpers/fakeFs.js');
const { el, makePerms, makeUsers, makeVersion, PRD } = require('./helpers/permFixtures.js');

const NOW = '2026-12-07T10:00:00.000Z';
const a = (id) => ({ id, name: id });
const MGR = a('usr_mgr00001'); // listed manager of V (not of W), holds only a team position, on the team of V
const MEMBER = a('usr_member01'); // on the team of V, not a manager
const ADMIN = a('usr_admin001'); // permissions.manage
const LEAD = a('usr_lead0001'); // products.manage + settings.manage only
const OWNER = a('usr_owner001'); // owner of PRD
const VF = 'versions/' + PRD + '__4.2.0__ab12.json'; // V
const WF = 'versions/' + PRD + '__4.3.0__cd34.json'; // W: MGR is only a member there
const SF = 'config/settings.json';

function world(grantList) {
  const fs = createFakeFs();
  fs.put('config/permissions.json', JSON.stringify(makePerms({
    roles: { admin: ['permissions.manage'], lead: ['products.manage', 'settings.manage'] },
    positionRoles: { adm: ['admin'], lead: ['lead'] }
  })));
  fs.put('config/users.json', JSON.stringify(makeUsers({
    [MGR.id]: { positions: ['dev'] }, [MEMBER.id]: { positions: ['dev'] }, [ADMIN.id]: { positions: ['adm'] }, [LEAD.id]: { positions: ['lead'] }, [OWNER.id]: { positions: ['dev'] }
  })));
  const settings = { schemaVersion: 2, products: el({ list: [] }), positions: el({ list: [] }), roles: el({ list: [] }), archiveAfterDays: 30, refreshSeconds: 30, owners: { [PRD + ':' + OWNER.id]: el({ hidden: false }) } };
  if (grantList !== undefined) settings.versionManagerGrants = el({ list: grantList });
  fs.put(SF, JSON.stringify(settings));
  const v = makeVersion(['dev:' + MGR.id, 'dev:' + MEMBER.id]);
  v.managers = { [MGR.id]: el({ hidden: false }) };
  fs.put(VF, JSON.stringify(v));
  const w = makeVersion(['dev:' + MGR.id]); // MGR is a member of W, not a manager
  w.id = 'ver_other0001';
  fs.put(WF, JSON.stringify(w));
  return { fs, store: createStorage(fs, { now: () => NOW, authorizer: AUTH.createAuthorizer() }) };
}
const disk = (w, p) => JSON.parse(w.fs.files.get(p).text);
const save = (w, file, who, edits) => {
  const base = disk(w, file);
  const dirty = {};
  Object.keys(edits).forEach((p) => M.markDirty(dirty, base, p, edits[p], ''));
  return w.store.save(file, { base, dirty, actor: who, requireNoteOnOverride: false });
};
const META = { 'meta.notes': { value: 'הערה חדשה' } };
const status = async (p) => (await p).status;
/** Awaits a save that must be refused and checks WHY: a denial for `path` with `reason` (default 'forbidden') that lists `object` among the acceptable ones. Returns the result. */
async function refused(pending, path, object, reason) {
  const r = await pending;
  assert.strictEqual(r.status, 'forbidden', 'status for ' + path);
  const d = (r.denied || []).find((x) => x.path === path);
  assert.ok(d, 'a denial for ' + path + ' in ' + JSON.stringify(r.denied));
  assert.strictEqual(d.reason, reason || 'forbidden', 'reason for ' + path);
  if (object) assert.ok(d.objects.indexOf(object) !== -1, object + ' among ' + JSON.stringify(d.objects));
  return r;
}

test('a manager of V saves a meta change once version.meta.edit is granted; without the grant (or with another one) it is forbidden', async () => {
  await refused(save(world(), VF, MGR, META), 'meta.notes', 'version.meta.edit'); // no setting at all
  await refused(save(world([]), VF, MGR, META), 'meta.notes', 'version.meta.edit'); // empty list
  await refused(save(world(['version.rules.edit']), VF, MGR, META), 'meta.notes', 'version.meta.edit'); // another object granted
  const w = world(['version.meta.edit']);
  assert.strictEqual(await status(save(w, VF, MGR, META)), 'saved');
  assert.strictEqual(disk(w, VF).meta.notes.value, 'הערה חדשה');
});

test('the grant covers the managed version only: the same save on W, and by a mere team member on V, is forbidden', async () => {
  const w = world(['version.meta.edit']);
  await refused(save(w, WF, MGR, META), 'meta.notes', 'version.meta.edit'); // a member of W, not its manager
  await refused(save(w, VF, MEMBER, META), 'meta.notes', 'version.meta.edit'); // a member of V, not a manager
});

test('a team member who is not a manager cannot make themself one to use the grants: the manager element needs the manager tier, alone or together with a granted change; the file stays as it was', async () => {
  const w = world(['version.meta.edit']);
  const before = JSON.stringify(disk(w, VF));
  const both = await refused(save(w, VF, MEMBER, { ['manager:' + MEMBER.id]: { hidden: false }, 'meta.name': { value: 'שם חדש' } }), 'manager:' + MEMBER.id, '@manager');
  assert.ok(both.denied.some((d) => d.path === 'meta.name' && d.reason === 'forbidden'), 'the meta change is refused too (the member holds no grant yet)');
  await refused(save(w, VF, MEMBER, { ['manager:' + MEMBER.id]: { hidden: false } }), 'manager:' + MEMBER.id, '@manager');
  assert.strictEqual(JSON.stringify(disk(w, VF)), before, 'nothing was written');
  // the listed manager may add one (manager tier), and from then on the new manager holds the grants
  assert.strictEqual(await status(save(w, VF, MGR, { ['manager:' + MEMBER.id]: { hidden: false } })), 'saved');
  assert.strictEqual(await status(save(w, VF, MEMBER, META)), 'saved');
});

test('hostile manager keys give no grant: __proto__ / constructor entries in managers are nobody, and writing such manager paths is refused as an unknown path', async () => {
  const w = world(['version.meta.edit']);
  const entry = JSON.stringify(el({ hidden: false }));
  // MGR's own entry is replaced by an unrelated one, next to the two hostile keys
  w.fs.put(VF, JSON.stringify(disk(w, VF)).replace('"managers":{"' + MGR.id + '":', '"managers":{"__proto__":' + entry + ',"constructor":' + entry + ',"usr_gone00001":'));
  assert.ok(Object.prototype.hasOwnProperty.call(disk(w, VF).managers, '__proto__'), 'the hostile key really is an own key on disk');
  await refused(save(w, VF, MGR, META), 'meta.notes', 'version.meta.edit');
  await refused(save(w, VF, MEMBER, META), 'meta.notes', 'version.meta.edit');
  for (const key of ['__proto__', 'constructor']) {
    const base = disk(w, VF);
    const dirty = { ['manager:' + key]: { baseRev: null, newContent: { hidden: false }, note: '' } };
    const r = await w.store.save(VF, { base, dirty, actor: OWNER, requireNoteOnOverride: false });
    assert.strictEqual(r.status, 'forbidden', key);
    assert.deepStrictEqual(r.denied.map((d) => [d.path, d.reason]), [['manager:' + key, 'unknown-path']], key);
  }
});

test('each granted object opens exactly its own paths: structure, rules, screens, status, release', async () => {
  const w = world(['version.structure.edit', 'version.rules.edit', 'version.screens.edit', 'version.status.set']);
  assert.strictEqual(await status(save(w, VF, MGR, { 'stage:stg_aaaaaaaa.def': { title: 'חדש', order: 10, description: '', dependsOn: [], hidden: false } })), 'saved', 'structure');
  assert.strictEqual(await status(save(w, VF, MGR, { rules: { releaseGate: 'warn', requireNoteOnOverride: false } })), 'saved', 'rules');
  assert.strictEqual(await status(save(w, VF, MGR, { 'screen:scr_abcdefgh': { name: 'מסך', url: 'https://example.com/x', order: 10, hidden: false } })), 'saved', 'screens');
  assert.strictEqual(await status(save(w, VF, MGR, { 'meta.status': { value: 'testing' } })), 'saved', 'status.set');
  await refused(save(w, VF, MGR, { 'meta.status': { value: 'released' } }), 'meta.status', 'version.release'); // release not granted
  await refused(save(w, VF, MGR, META), 'meta.notes', 'version.meta.edit'); // meta.edit not granted
});

test('an actor who holds only version.screens.edit may change linked screens but not a field\'s definition (item:<id>.def needs version.structure.edit)', async () => {
  const w = world(['version.screens.edit']);
  assert.strictEqual(await status(save(w, VF, MGR, { 'screen:scr_abcdefgh': { name: 'מסך', url: 'https://example.com/x', order: 10, hidden: false } })), 'saved', 'the screens grant works');
  const cur = disk(w, VF).stages[0].items.find((i) => i.id === 'itm_text0001').def;
  const content = Object.assign(E.contentOf(cur), { label: 'שם אחר' });
  const r = await refused(save(w, VF, MGR, { 'item:itm_text0001.def': content }), 'item:itm_text0001.def', 'version.structure.edit');
  assert.ok(r.denied.every((x) => x.objects.indexOf('version.screens.edit') === -1), 'screens.edit is not an acceptable object for a def');
  assert.strictEqual(disk(w, VF).stages[0].items.find((i) => i.id === 'itm_text0001').def.label, cur.label, 'nothing was written');
});

test('a manager granted version.structure.edit may repoint a field\'s performers (item:<id>.access): SPEC 5.2ב counts the performers change as part of version.structure.edit; it still does not let them fill the field', async () => {
  const w = world(['version.structure.edit']);
  const without = world([]);
  await refused(save(without, VF, MGR, { 'item:itm_text0001.access': { performers: ['qa'] } }), 'item:itm_text0001.access', 'version.structure.edit');
  assert.strictEqual(await status(save(w, VF, MGR, { 'item:itm_text0001.access': { performers: ['qa'] } })), 'saved');
  assert.deepStrictEqual(disk(w, VF).stages[0].items.find((i) => i.id === 'itm_text0001').access.performers, ['qa']);
  const text = { 'item:itm_text0001.value': { data: { text: 'x' }, na: null, dueDate: null, assignee: null } };
  await refused(save(w, VF, MGR, text), 'item:itm_text0001.value', '@perform', 'not-listed'); // MGR is on dev, the field is now qa's: repointing gave no right to fill it
});

test('version.release is grantable (owner decision): release alone passes the release check, the gate override is its own object', async () => {
  const gated = { 'meta.status': { value: 'released' } };
  const alone = await save(world(['version.release']), VF, MGR, gated);
  assert.strictEqual(alone.status, 'forbidden');
  assert.ok(alone.denied.every((d) => d.objects.indexOf('version.release') === -1), 'version.release itself is no longer what refuses: ' + JSON.stringify(alone.denied));
  const without = await save(world([]), VF, MGR, gated);
  assert.ok(without.denied.some((d) => d.objects.indexOf('version.release') !== -1), 'without the grant the release permission refuses');
  const both = await save(world(['version.release', 'version.gate.override']), VF, MGR, gated);
  assert.ok(both.denied === undefined || both.denied.every((d) => d.reason === 'gate-blocked'), 'only the gate itself may still refuse: ' + JSON.stringify(both));
});

test('garbage in the setting grants nothing and does not break saves of everyone else', async () => {
  const w = world(['permissions.manage', 'version.meta.edit.x', 5]);
  await refused(save(w, VF, MGR, META), 'meta.notes', 'version.meta.edit');
  const bad = world();
  const raw = disk(bad, SF);
  raw.versionManagerGrants = 'version.meta.edit';
  bad.fs.put(SF, JSON.stringify(raw));
  await refused(save(bad, VF, MGR, META), 'meta.notes', 'version.meta.edit'); // a non-list value
  const bare = world();
  const rawBare = disk(bare, SF);
  rawBare.versionManagerGrants = ['version.meta.edit']; // a bare array is not the shape the writer emits
  bare.fs.put(SF, JSON.stringify(rawBare));
  await refused(save(bare, VF, MGR, META), 'meta.notes', 'version.meta.edit');
  assert.strictEqual(await status(save(bad, VF, OWNER, { ['team:dev:' + MEMBER.id]: { hidden: true } })), 'saved', 'owners work as before');
});

test('a granted manager still cannot fill a field of a position they are not on, nor an unstaffed one', async () => {
  const w = world(['version.meta.edit', 'version.structure.edit', 'version.rules.edit', 'version.screens.edit', 'version.status.set', 'version.release', 'version.gate.override']);
  const v = disk(w, VF);
  v.team = { ['dev:' + MEMBER.id]: el({ hidden: false }) }; // the manager is no longer on the team
  w.fs.put(VF, JSON.stringify(v));
  const task = { 'item:itm_task0001.value': { data: { done: true }, na: null, dueDate: null, assignee: null } };
  await refused(save(w, VF, MGR, task), 'item:itm_task0001.value', '@perform', 'not-listed'); // not on the position
  const v2 = disk(w, VF);
  v2.team = {};
  w.fs.put(VF, JSON.stringify(v2));
  await refused(save(w, VF, MGR, task), 'item:itm_task0001.value', '@perform', 'not-listed'); // unstaffed
});

test('writing versionManagerGrants: permissions.manage only (not products.manage, settings.manage, a manager or an owner); ok with it, recorded as a setting change in history', async () => {
  const content = { list: ['version.meta.edit', 'version.release'] };
  const w = world();
  for (const who of [LEAD, MGR, OWNER, MEMBER]) {
    const r = await refused(save(w, SF, who, { versionManagerGrants: content }), 'versionManagerGrants', 'permissions.manage');
    assert.deepStrictEqual(r.denied.find((d) => d.path === 'versionManagerGrants').objects, ['permissions.manage'], who.id + ': exactly permissions.manage, not a settings object');
  }
  assert.strictEqual(disk(w, SF).versionManagerGrants, undefined, 'nothing was written');
  assert.strictEqual(await status(save(w, SF, ADMIN, { versionManagerGrants: content })), 'saved');
  const first = disk(w, SF).versionManagerGrants;
  assert.deepStrictEqual(first.list, ['version.meta.edit', 'version.release']);
  assert.strictEqual(first.by.id, ADMIN.id);
  assert.strictEqual(await status(save(w, SF, ADMIN, { versionManagerGrants: { list: ['version.release'] } })), 'saved');
  const second = disk(w, SF).versionManagerGrants;
  assert.strictEqual(second.rev, first.rev + 1, 'an element with a rev');
  assert.strictEqual(second.history.length, 1, 'the previous content is in the history');
  assert.deepStrictEqual(second.history[0].value.list, ['version.meta.edit', 'version.release']);
  await refused(save(w, VF, MGR, META), 'meta.notes', 'version.meta.edit'); // the manager of V lost meta.edit with the new list
});

test('writing versionManagerGrants rejects ids outside the seven, duplicates and a wrong shape (saved nothing)', async () => {
  const w = world();
  for (const bad of [{ list: ['permissions.manage'] }, { list: ['scope.all', 'version.release'] }, { list: ['template.edit'] }, { list: ['version.release', 'version.release'] }, { list: 'version.release' }, { list: ['version.archive'] }]) {
    await refused(save(w, SF, ADMIN, { versionManagerGrants: bad }), 'versionManagerGrants', null, 'forbidden-content');
  }
  assert.strictEqual(disk(w, SF).versionManagerGrants, undefined);
});

test('a manager cannot grant themself anything by editing the setting; other settings keep their own objects', async () => {
  const w = world();
  await refused(save(w, SF, MGR, { versionManagerGrants: { list: ['version.meta.edit'] } }), 'versionManagerGrants', 'permissions.manage');
  assert.strictEqual(await status(save(w, SF, LEAD, { archiveAfterDays: 45 })), 'saved', 'settings.manage still covers the parameters');
  await refused(save(w, SF, ADMIN, { archiveAfterDays: 46 }), 'archiveAfterDays', 'settings.manage'); // and permissions.manage does not
});
