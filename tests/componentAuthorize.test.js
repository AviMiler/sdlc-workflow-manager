// Integration tests of the component library rules (SPEC 5.13) through the real authorizer in storage: the version paths (member-or-manager tier, record content, the component must be listed), the released/cancelled lock even with enforcement off, the template list (template.edit), the library files (components.manage, which comes with permissions.manage), the new-version rule, and the archive snapshot (written with the copy, ignored by the move checks, dropped at restore).
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { createStorage } = require('../js/core/storage.js');
const AUTH = require('../js/model/authorize.js');
const ARC = require('../js/model/archive.js');
const PERM = require('../js/model/permissions.js');
const CL = require('../js/model/componentLibrary.js');
const VER = require('../js/model/versions.js');
const M = require('../js/core/merge.js');
const E = require('../js/core/elements.js');
const { createFakeFs } = require('./helpers/fakeFs.js');
const { el, makePerms, makeUsers, makeVersion, PRD, T0 } = require('./helpers/permFixtures.js');

const NOW = '2026-12-01T10:00:00.000Z';
const VFILE = 'versions/' + PRD + '__4.2.0__ab12.json';
const actor = (id) => ({ id, name: id });
const MEMBER = actor('usr_member01');
const OUTSIDER = actor('usr_outside1');
const ADMIN = actor('usr_admin001');
const LIBRARIAN = actor('usr_library1');
const CMP = 'cmp_plan0001';
const SEC = 'sec_aaaaaaaa';
const REC = 'cmp:' + CMP + '.rec:rec_aaaaaaa1';
const RECORD = { sectionId: SEC, cells: { col_text0001: 'גיבוי' }, responsible: MEMBER.id, status: { env_test0001: 'sts_done0001' }, order: 10, hidden: false };
const ENTRY = { order: 10, hidden: false };

function world(o) {
  const x = o || {};
  const fs = createFakeFs();
  fs.put('config/permissions.json', JSON.stringify(makePerms({
    enforcement: x.enforcement || 'on',
    roles: { worker: ['version.meta.edit'], boss: ['permissions.manage', 'scope.all', 'version.archive', 'version.status.set'], lib: ['components.manage'], tpl: ['template.view', 'template.edit'] },
    positionRoles: { w: ['worker'], chief: ['boss'], librarian: ['lib'], tpl: ['tpl'] },
    memberships: [PRD + ':' + MEMBER.id, PRD + ':' + OUTSIDER.id]
  })));
  fs.put('config/users.json', JSON.stringify(makeUsers({
    [MEMBER.id]: { name: 'חבר', positions: ['w'] }, [OUTSIDER.id]: { name: 'חיצוני', positions: ['w', 'tpl'] }, [ADMIN.id]: { name: 'מנהל', positions: ['chief'] }, [LIBRARIAN.id]: { name: 'ספרן', positions: ['librarian'] }
  })));
  fs.put('config/settings.json', JSON.stringify({ schemaVersion: 2, products: el({ list: [] }), positions: el({ list: [] }), roles: el({ list: [] }), archiveAfterDays: 30, refreshSeconds: 30, owners: {} }));
  const version = makeVersion(['dev:' + MEMBER.id]);
  if (x.status) version.meta.status = el({ value: x.status });
  if (x.listed !== false) version.components = { [CMP]: el(ENTRY) };
  fs.put(VFILE, JSON.stringify(version));
  const store = createStorage(fs, { now: () => NOW, authorizer: AUTH.createAuthorizer() });
  return { fs, store, version };
}
const dirtyOf = (base, entries) => { const d = {}; Object.keys(entries).forEach((p) => M.markDirty(d, base, p, entries[p], '')); return d; };
const saveAs = (w, who, entries, file, base) => w.store.save(file || VFILE, { base: base || w.version, dirty: dirtyOf(base || w.version, entries), actor: who });

test('a member of the version team adds the component to the list and a record in one save; an outsider (even with edit rights in the system) is refused', async () => {
  const w = world({ listed: false });
  const out = await saveAs(w, OUTSIDER, { ['component:' + CMP]: ENTRY, [REC]: RECORD });
  assert.strictEqual(out.status, 'forbidden');
  const ok = await saveAs(w, MEMBER, { ['component:' + CMP]: ENTRY, [REC]: RECORD });
  assert.strictEqual(ok.status, 'saved');
  const disk = w.fs.peek(VFILE);
  assert.deepStrictEqual(E.contentOf(disk.componentData[CMP].records.rec_aaaaaaa1), RECORD);
  assert.deepStrictEqual(E.contentOf(disk.components[CMP]), ENTRY);
});

test('record content is checked: exact keys, a section that never changes, col_ cells, env_ -> sts_ statuses; a record of a component not on the list is refused', async () => {
  const w = world();
  const bad = [
    Object.assign({}, RECORD, { extra: 1 }),
    Object.assign({}, RECORD, { sectionId: 'nope' }),
    Object.assign({}, RECORD, { cells: { notacol: 'x' } }),
    Object.assign({}, RECORD, { status: { env_test0001: 'done' } }),
    Object.assign({}, RECORD, { order: 'x' }),
    Object.assign({}, RECORD, { responsible: '' })
  ];
  for (const c of bad) assert.strictEqual((await saveAs(w, MEMBER, { [REC]: c })).status, 'forbidden', JSON.stringify(c));
  assert.strictEqual((await saveAs(w, MEMBER, { [REC]: RECORD })).status, 'saved');
  const base = w.fs.peek(VFILE);
  assert.strictEqual((await saveAs(w, MEMBER, { [REC]: Object.assign({}, RECORD, { sectionId: 'sec_bbbbbbbb' }) }, VFILE, base)).status, 'forbidden', 'a record never moves between sections');
  assert.strictEqual((await saveAs(w, MEMBER, { ['cmp:cmp_other001.rec:rec_aaaaaaa2']: RECORD }, VFILE, base)).status, 'forbidden');
  assert.strictEqual((await saveAs(w, MEMBER, { ['component:' + CMP]: { order: 10 } }, VFILE, base)).status, 'forbidden');
});

test('the lock (מ12): in a released or cancelled version no component path is written, also with enforcement off; on_hold stays editable; other edits are not affected', async () => {
  for (const status of ['released', 'cancelled']) {
    const w = world({ status, enforcement: 'off' });
    const r = await saveAs(w, MEMBER, { [REC]: RECORD });
    assert.strictEqual(r.status, 'forbidden', status);
    assert.strictEqual(r.reason, 'locked-version');
    assert.strictEqual((await saveAs(w, MEMBER, { ['component:' + CMP]: { order: 10, hidden: true } })).reason, 'locked-version');
    assert.notStrictEqual((await saveAs(w, MEMBER, { 'meta.notes': { value: 'הערה' } })).status, 'forbidden', 'the rest of the version is not locked by this rule (it may still ask for a note)');
  }
  assert.strictEqual((await saveAs(world({ status: 'on_hold' }), MEMBER, { [REC]: RECORD })).status, 'saved');
});

test('the template list needs template.edit and exactly {order, hidden}', async () => {
  const w = world();
  const TFILE = 'templates/tpl_test0001.json';
  const tpl = { schemaVersion: 3, id: 'tpl_test0001', rev: 1, def: el({ name: 'ת', description: '', hidden: false }), rules: el({}), stages: [] };
  w.fs.put(TFILE, JSON.stringify(tpl));
  assert.strictEqual((await saveAs(w, MEMBER, { ['component:' + CMP]: ENTRY }, TFILE, tpl)).status, 'forbidden');
  assert.strictEqual((await saveAs(w, OUTSIDER, { ['component:' + CMP]: { order: 10, hidden: 'no' } }, TFILE, tpl)).status, 'forbidden');
  assert.strictEqual((await saveAs(w, OUTSIDER, { ['component:' + CMP]: ENTRY }, TFILE, tpl)).status, 'saved');
});

test('library files: creating and editing a component or the environments file needs components.manage, which every holder of permissions.manage has too', async () => {
  const users = makeUsers({ [ADMIN.id]: { name: 'm', positions: ['chief'] } });
  const held = PERM.effectiveObjects(PERM.userRecord(users, ADMIN.id), makePerms({ roles: { boss: ['permissions.manage'] }, positionRoles: { chief: ['boss'] } }));
  assert.deepStrictEqual(held, ['components.manage', 'permissions.manage']);
  assert.strictEqual(PERM.impliedBy('components.manage', ['permissions.manage']), 'permissions.manage');
  assert.strictEqual(PERM.impliedBy('components.manage', ['settings.manage']), null);
  const w = world();
  const doc = CL.newComponent({ kind: 'plan', name: 'תוכנית' }, LIBRARIAN, T0);
  const path = CL.pathOf(doc.id);
  assert.strictEqual((await w.store.createDocument(path, doc, { actor: MEMBER })).status, 'forbidden');
  assert.strictEqual((await w.store.createDocument(path, Object.assign({}, doc, { id: 'cmp_other001' }), { actor: LIBRARIAN })).status, 'forbidden', 'the id must match the file name');
  assert.strictEqual((await w.store.createDocument(path, doc, { actor: LIBRARIAN })).status, 'created');
  const sec = { label: 'הכנות', order: 10, hidden: false, columns: [{ id: 'col_text0001', label: 'פעולה', kind: 'text' }] };
  assert.strictEqual((await saveAs(w, MEMBER, { ['section:' + SEC]: sec }, path, doc)).status, 'forbidden');
  assert.strictEqual((await saveAs(w, ADMIN, { ['section:' + SEC]: sec }, path, doc)).status, 'saved', 'permissions.manage brings components.manage');
  const stored = w.fs.peek(path);
  const dropped = { list: [stored.statuses.list[0]] };
  assert.strictEqual((await saveAs(w, LIBRARIAN, { statuses: dropped }, path, stored)).status, 'forbidden', 'a saved status is hidden, never dropped');
  assert.strictEqual((await saveAs(w, LIBRARIAN, { def: { kind: 'tfs', name: 'x', description: '', hidden: false } }, path, stored)).status, 'forbidden', 'the kind never changes');
  const envs = CL.newEnvironmentsDoc();
  envs.environments.env_test0001 = el({ label: 'בדיקות', order: 10, hidden: false });
  assert.strictEqual((await w.store.createDocument(CL.ENV_PATH, envs, { actor: MEMBER })).status, 'forbidden');
  assert.strictEqual((await w.store.createDocument(CL.ENV_PATH, envs, { actor: LIBRARIAN })).status, 'created');
  assert.strictEqual((await saveAs(w, LIBRARIAN, { 'env:env_prod0001': { label: 'ייצור', order: 20, hidden: false } }, CL.ENV_PATH, w.fs.peek(CL.ENV_PATH))).status, 'saved');
});

test('a new version must carry exactly the template\'s visible components and no component data', async () => {
  const w = world();
  const tpl = { schemaVersion: 3, id: 'tpl_test0001', rev: 1, def: el({ name: 'ת', description: '', hidden: false }), rules: el({}), stages: [], components: { [CMP]: el(ENTRY), cmp_hidden01: el({ order: 5, hidden: true }) } };
  w.fs.put('templates/tpl_test0001.json', JSON.stringify(tpl));
  const make = () => VER.createVersionFromTemplate(tpl, { name: 'v', versionNumber: '9', productId: PRD }, ADMIN, NOW);
  const good = make();
  assert.strictEqual((await w.store.createDocument('versions/' + PRD + '__9__aaaa.json', good, { actor: ADMIN })).status, 'created');
  const extra = make();
  extra.components.cmp_extra001 = el(ENTRY);
  assert.strictEqual((await w.store.createDocument('versions/' + PRD + '__9__bbbb.json', extra, { actor: ADMIN })).status, 'forbidden');
  const withData = make();
  withData.componentData = { [CMP]: { records: { rec_aaaaaaa1: el(RECORD) } } };
  assert.strictEqual((await w.store.createDocument('versions/' + PRD + '__9__cccc.json', withData, { actor: ADMIN })).status, 'forbidden');
});

test('archive: the copy keeps a snapshot of the component library; the move checks ignore it; restoring drops it', async () => {
  const w = world({ status: 'released' });
  const doc = w.fs.peek(VFILE);
  doc.meta.status = Object.assign(el({ value: 'released' }), { at: '2026-01-01T00:00:00.000Z' });
  w.fs.put(VFILE, JSON.stringify(doc));
  const snap = { at: NOW, environments: [{ id: 'env_test0001', label: 'בדיקות', order: 10, hidden: false }], components: { [CMP]: { id: CMP, kind: 'plan', name: 'תוכנית', description: '', hidden: false, sections: [], statuses: [] } } };
  const r = await ARC.archiveVersion(w.store, VFILE.slice('versions/'.length), { now: NOW, days: 30, actor: MEMBER, snapshotFor: () => snap });
  assert.strictEqual(r.status, 'archived');
  assert.strictEqual(w.fs.files.has(VFILE), false, 'the live file was removed (its copy matched once the snapshot is set aside)');
  assert.deepStrictEqual(w.fs.peek(r.path).componentSnapshot, snap);
  const back = await ARC.restoreVersion(w.store, r.path, { now: NOW, days: 30, actor: ADMIN, status: 'dev' });
  assert.strictEqual(back.status, 'restored');
  assert.strictEqual(w.fs.peek(VFILE).componentSnapshot, undefined);
});
