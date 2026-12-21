// Integration tests of the component library rules (SPEC 5.13) through the real authorizer in storage: the version paths (member-or-manager tier, table-row and field-value content, the component must be listed, no list rows), the released/cancelled lock even with enforcement off, the template list (template.edit), the library files (components.manage, which comes with permissions.manage; def and blocks with their saved parts kept), the new-version rule, and the archive snapshot.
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
const CMP = 'cmp_form0001';
const BLK = 'blk_tbl00001';
const REC = 'cmp:' + CMP + '.rec:rec_aaaaaaa1';
const ROW = { blockId: BLK, cells: { col_text0001: 'גיבוי', col_bool0001: true }, kinds: { col_text0001: 'text', col_bool0001: 'bool' }, order: 10, hidden: false };
const VALUE = 'cmp:' + CMP + '.field:fld_text0001';
const ENTRY = { order: 10, hidden: false };
const TABLE = { type: 'table', title: 'שלבים', order: 10, hidden: false, config: { columns: [{ id: 'col_text0001', label: 'פעולה', kind: 'text' }, { id: 'col_bool0001', label: 'נבדק', kind: 'bool' }], numbered: true } };
const FIELDS = { type: 'fields', title: '', order: 20, hidden: false, config: { layout: 2, fields: [{ id: 'fld_text0001', label: 'מספר build', type: 'text' }, { id: 'fld_sel00001', label: 'סביבה', type: 'select', options: [{ id: 'opt_aaaaaaaa', label: 'א' }] }] } };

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
const withCfg = (block, patch) => Object.assign({}, block, { config: Object.assign({}, block.config, patch) });

test('a member of the version team adds the component, a table row and a field value in one save; an outsider (even with edit rights in the system) is refused', async () => {
  const w = world({ listed: false });
  const all = { ['component:' + CMP]: ENTRY, [REC]: ROW, [VALUE]: { data: { text: '1.2.3' }, kind: 'text' } };
  assert.strictEqual((await saveAs(w, OUTSIDER, all)).status, 'forbidden');
  assert.strictEqual((await saveAs(w, MEMBER, all)).status, 'saved');
  const disk = w.fs.peek(VFILE);
  assert.deepStrictEqual(E.contentOf(disk.componentData[CMP].records.rec_aaaaaaa1), ROW);
  assert.deepStrictEqual(E.contentOf(disk.componentData[CMP].fields.fld_text0001), { data: { text: '1.2.3' }, kind: 'text' });
});

test('row content is checked: exact keys (no responsible), a blk_ table that never changes, col_ cells (a checkbox cell is a boolean), no status key; list rows of a field and rows of an unlisted component are refused', async () => {
  const w = world();
  const bad = [
    Object.assign({}, ROW, { extra: 1 }),
    Object.assign({}, ROW, { responsible: null }),
    Object.assign({}, ROW, { blockId: 'sec_aaaaaaaa' }),
    Object.assign({}, ROW, { cells: { notacol: 'x' }, kinds: { notacol: 'text' } }),
    Object.assign({}, ROW, { cells: { col_text0001: { a: 1 } }, kinds: { col_text0001: 'text' } }),
    Object.assign({}, ROW, { status: {} }),
    Object.assign({}, ROW, { order: 'x' }),
    { blockId: BLK, cells: ROW.cells, order: 10, hidden: false },
    Object.assign({}, ROW, { kinds: { col_text0001: 'text' } }),
    Object.assign({}, ROW, { kinds: { col_text0001: 'text', col_bool0001: 'bool', col_other001: 'text' } }),
    Object.assign({}, ROW, { kinds: { col_text0001: 'text', col_bool0001: 'checkbox' } })
  ];
  for (const c of bad) assert.strictEqual((await saveAs(w, MEMBER, { [REC]: c })).status, 'forbidden', JSON.stringify(c));
  assert.strictEqual((await saveAs(w, MEMBER, { [REC]: ROW })).status, 'saved');
  const base = w.fs.peek(VFILE);
  assert.strictEqual((await saveAs(w, MEMBER, { [REC]: Object.assign({}, ROW, { blockId: 'blk_other001' }) }, VFILE, base)).status, 'forbidden', 'a row never moves between tables');
  assert.strictEqual((await saveAs(w, MEMBER, { ['cmp:cmp_other001.rec:rec_aaaaaaa2']: ROW }, VFILE, base)).status, 'forbidden');
  assert.strictEqual((await saveAs(w, MEMBER, { [VALUE + '.entries.row_aaaaaaa1']: { data: { a: 1 } } }, VFILE, base)).status, 'forbidden', 'no component field has rows');
  assert.strictEqual((await saveAs(w, MEMBER, { [VALUE]: { data: 'x', kind: 'text' } }, VFILE, base)).status, 'forbidden');
  assert.strictEqual((await saveAs(w, MEMBER, { [VALUE]: { data: { text: 'x' } } }, VFILE, base)).status, 'forbidden', 'a value carries the type it was entered under');
  assert.strictEqual((await saveAs(w, MEMBER, { [VALUE]: { data: { text: 'x' }, kind: 'bool' } }, VFILE, base)).status, 'forbidden', 'a known field type');
  assert.strictEqual((await saveAs(w, MEMBER, { [VALUE]: { data: { number: 3 }, kind: 'number' } }, VFILE, base)).status, 'saved', 'any known field type (the field may have changed type)');
  assert.strictEqual((await saveAs(w, MEMBER, { ['component:' + CMP]: { order: 10 } }, VFILE, base)).status, 'forbidden');
});

test('the lock: in a released or cancelled version no component path is written, also with enforcement off; on_hold stays editable', async () => {
  for (const status of ['released', 'cancelled']) {
    const w = world({ status, enforcement: 'off' });
    const r = await saveAs(w, MEMBER, { [REC]: ROW });
    assert.strictEqual(r.status, 'forbidden', status);
    assert.strictEqual(r.reason, 'locked-version');
    assert.strictEqual((await saveAs(w, MEMBER, { [VALUE]: { data: { text: 'x' }, kind: 'text' } })).reason, 'locked-version');
    assert.notStrictEqual((await saveAs(w, MEMBER, { 'meta.notes': { value: 'הערה' } })).status, 'forbidden');
  }
  assert.strictEqual((await saveAs(world({ status: 'on_hold' }), MEMBER, { [REC]: ROW })).status, 'saved');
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

test('library files: creating a component and saving its blocks needs components.manage (permissions.manage brings it); a def has no kind', async () => {
  const users = makeUsers({ [ADMIN.id]: { name: 'm', positions: ['chief'] } });
  assert.deepStrictEqual(PERM.effectiveObjects(PERM.userRecord(users, ADMIN.id), makePerms({ roles: { boss: ['permissions.manage'] }, positionRoles: { chief: ['boss'] } })), ['components.manage', 'permissions.manage']);
  const w = world();
  const doc = CL.newComponent({ name: 'טופס' }, LIBRARIAN, T0);
  assert.deepStrictEqual(E.contentOf(doc.def), { name: 'טופס', description: '', hidden: false });
  const path = CL.pathOf(doc.id);
  assert.strictEqual((await w.store.createDocument(path, doc, { actor: MEMBER })).status, 'forbidden');
  assert.strictEqual((await w.store.createDocument(path, Object.assign({}, doc, { id: 'cmp_other001' }), { actor: LIBRARIAN })).status, 'forbidden', 'the id must match the file name');
  const withKind = Object.assign({}, doc, { def: el({ kind: 'plan', name: 'x', description: '', hidden: false }) });
  assert.strictEqual((await w.store.createDocument(path, withKind, { actor: LIBRARIAN })).status, 'forbidden', 'no kinds any more');
  assert.strictEqual((await w.store.createDocument(path, doc, { actor: LIBRARIAN })).status, 'created');
  assert.strictEqual((await saveAs(w, MEMBER, { ['block:' + BLK]: TABLE }, path, doc)).status, 'forbidden');
  assert.strictEqual((await saveAs(w, ADMIN, { ['block:' + BLK]: TABLE, 'block:blk_fld00001': FIELDS }, path, doc)).status, 'saved', 'permissions.manage brings components.manage');
  assert.throws(() => require('../js/core/paths.js').parsePath('section:sec_aaaaaaaa'), /Unknown path/, 'no sections any more');
  assert.strictEqual((await saveAs(w, LIBRARIAN, { def: { name: ' ', description: '', hidden: false } }, path, w.fs.peek(path))).status, 'forbidden', 'a name is required');
  const envs = { schemaVersion: 1, id: 'environments', rev: 1, environments: {} };
  assert.notStrictEqual((await w.store.createDocument('components/environments.json', envs, { actor: LIBRARIAN })).status, 'created', 'there is no environments file any more');
  assert.throws(() => require('../js/core/paths.js').parsePath('env:env_aaaaaaaa'), /Unknown path/, 'no environment paths');
});

test('block content: block type fixed once saved; a saved field\'s type and a saved column\'s kind may change (options kept on another kind); nothing saved is dropped (hidden instead); exact keys and known types', async () => {
  const w = world();
  const doc = CL.newComponent({ name: 'טופס' }, LIBRARIAN, T0);
  doc.blocks[BLK] = el(TABLE);
  doc.blocks.blk_fld00001 = el(FIELDS);
  const path = CL.pathOf(doc.id);
  assert.strictEqual((await w.store.createDocument(path, doc, { actor: LIBRARIAN })).status, 'created');
  const stored = w.fs.peek(path);
  const save = (p, c) => saveAs(w, LIBRARIAN, { [p]: c }, path, stored);
  const T = 'block:' + BLK;
  const F = 'block:blk_fld00001';
  const bad = [
    [T, Object.assign({}, TABLE, { type: 'fields', config: { layout: 1, fields: [] } })],
    [T, withCfg(TABLE, { columns: [TABLE.config.columns[0]] })],
    [T, withCfg(TABLE, { columns: [Object.assign({}, TABLE.config.columns[0], { kind: 'select' }), TABLE.config.columns[1]] })],
    [T, withCfg(TABLE, { columns: [Object.assign({}, TABLE.config.columns[0], { options: 'x' }), TABLE.config.columns[1]] })],
    [T, withCfg(TABLE, { statuses: [] })],
    [T, withCfg(TABLE, { columns: TABLE.config.columns.concat([{ id: 'col_x0000001', label: 'x', kind: 'datetime' }]) })],
    [T, withCfg(TABLE, { numbered: 'yes' })],
    [T, Object.assign({}, TABLE, { extra: 1 })],
    [F, withCfg(FIELDS, { layout: 4 })],
    [F, withCfg(FIELDS, { fields: [FIELDS.config.fields[0]] })],
    [F, withCfg(FIELDS, { fields: [Object.assign({}, FIELDS.config.fields[0], { type: 'select' }), FIELDS.config.fields[1]] })],
    [F, withCfg(FIELDS, { fields: FIELDS.config.fields.concat([{ id: 'fld_new00001', label: 'x', type: 'approval' }]) })],
    [F, withCfg(FIELDS, { fields: FIELDS.config.fields.concat([{ id: 'fld_new00001', label: '', type: 'text' }]) })],
    [F, withCfg(FIELDS, { fields: FIELDS.config.fields.concat([{ id: 'fld_new00001', label: 'x', type: 'text', help: 'עזרה' }]) })]
  ];
  for (const [p, c] of bad) assert.strictEqual((await save(p, c)).status, 'forbidden', JSON.stringify(c));
  const hidden = withCfg(TABLE, { columns: TABLE.config.columns.map((c) => Object.assign({}, c, { hidden: true })) });
  assert.strictEqual((await save(T, hidden)).status, 'saved', 'hiding a saved column is fine, also all of them');
  const fresh = (p, c) => saveAs(w, LIBRARIAN, { [p]: c }, path, w.fs.peek(path));
  assert.strictEqual((await fresh(T, withCfg(TABLE, { columns: [Object.assign({}, TABLE.config.columns[0], { kind: 'number' }), TABLE.config.columns[1]] }))).status, 'saved', 'a saved column changes kind');
  const typed = withCfg(FIELDS, { fields: [Object.assign({}, FIELDS.config.fields[0], { type: 'textarea' }), Object.assign({}, FIELDS.config.fields[1], { type: 'text' })] });
  assert.strictEqual((await fresh(F, typed)).status, 'saved', 'saved fields change type; a select that becomes text keeps its options');
  assert.deepStrictEqual(E.contentOf(w.fs.peek(path).blocks.blk_fld00001).config.fields[1].options, FIELDS.config.fields[1].options);
});

test('a new version must carry exactly the template\'s visible components and no component data', async () => {
  const w = world();
  const tpl = { schemaVersion: 3, id: 'tpl_test0001', rev: 1, def: el({ name: 'ת', description: '', hidden: false }), rules: el({}), stages: [], components: { [CMP]: el(ENTRY), cmp_hidden01: el({ order: 5, hidden: true }) } };
  w.fs.put('templates/tpl_test0001.json', JSON.stringify(tpl));
  const make = () => VER.createVersionFromTemplate(tpl, { name: 'v', versionNumber: '9', productId: PRD }, ADMIN, NOW);
  assert.strictEqual((await w.store.createDocument('versions/' + PRD + '__9__aaaa.json', make(), { actor: ADMIN })).status, 'created');
  const withData = make();
  withData.componentData = { [CMP]: { records: { rec_aaaaaaa1: el(ROW) } } };
  assert.strictEqual((await w.store.createDocument('versions/' + PRD + '__9__cccc.json', withData, { actor: ADMIN })).status, 'forbidden');
});

test('archive: the copy keeps a snapshot of the component definitions; restoring drops it', async () => {
  const w = world({ status: 'released' });
  const doc = w.fs.peek(VFILE);
  doc.meta.status = Object.assign(el({ value: 'released' }), { at: '2026-01-01T00:00:00.000Z' });
  w.fs.put(VFILE, JSON.stringify(doc));
  const snap = { at: NOW, components: { [CMP]: { id: CMP, name: 'טופס', description: '', hidden: false, blocks: [] } } };
  const r = await ARC.archiveVersion(w.store, VFILE.slice('versions/'.length), { now: NOW, days: 30, actor: MEMBER, snapshotFor: () => snap });
  assert.strictEqual(r.status, 'archived');
  assert.deepStrictEqual(w.fs.peek(r.path).componentSnapshot, snap);
  const back = await ARC.restoreVersion(w.store, r.path, { now: NOW, days: 30, actor: ADMIN, status: 'dev' });
  assert.strictEqual(back.status, 'restored');
  assert.strictEqual(w.fs.peek(VFILE).componentSnapshot, undefined);
});
