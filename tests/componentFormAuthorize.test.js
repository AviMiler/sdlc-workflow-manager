// Integration tests of the general-info ("form") component rules (SPEC 5.13) through the real authorizer in storage: the value of a field and the rows of a list field in a version (member-or-manager tier, exact shapes, the component must be listed, the released/cancelled lock), and the extra fields of a form component file (components.manage, allowed types, the type never changes, forms only).
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { createStorage } = require('../js/core/storage.js');
const AUTH = require('../js/model/authorize.js');
const CL = require('../js/model/componentLibrary.js');
const M = require('../js/core/merge.js');
const E = require('../js/core/elements.js');
const { createFakeFs } = require('./helpers/fakeFs.js');
const { el, makePerms, makeUsers, makeVersion, PRD, T0 } = require('./helpers/permFixtures.js');

const NOW = '2026-12-01T10:00:00.000Z';
const VFILE = 'versions/' + PRD + '__4.2.0__ab12.json';
const actor = (id) => ({ id, name: id });
const MEMBER = actor('usr_member01');
const OUTSIDER = actor('usr_outside1');
const LIBRARIAN = actor('usr_library1');
const CMP = 'cmp_form0001';
const FLD = 'fld_basepurp';
const LIST = 'fld_baselnks';
const VALUE = 'cmp:' + CMP + '.field:' + FLD;
const ROW = 'cmp:' + CMP + '.field:' + LIST + '.entries.row_aaaaaaa1';
const ENTRY = { order: 10, hidden: false };

function world(o) {
  const x = o || {};
  const fs = createFakeFs();
  fs.put('config/permissions.json', JSON.stringify(makePerms({
    enforcement: x.enforcement || 'on',
    roles: { worker: ['version.meta.edit'], lib: ['components.manage'] }, positionRoles: { w: ['worker'], librarian: ['lib'] },
    memberships: [PRD + ':' + MEMBER.id, PRD + ':' + OUTSIDER.id]
  })));
  fs.put('config/users.json', JSON.stringify(makeUsers({ [MEMBER.id]: { name: 'חבר', positions: ['w'] }, [OUTSIDER.id]: { name: 'חיצוני', positions: ['w'] }, [LIBRARIAN.id]: { name: 'ספרן', positions: ['librarian'] } })));
  fs.put('config/settings.json', JSON.stringify({ schemaVersion: 2, products: el({ list: [] }), positions: el({ list: [] }), roles: el({ list: [] }), archiveAfterDays: 30, refreshSeconds: 30, owners: {} }));
  const version = makeVersion(['dev:' + MEMBER.id]);
  if (x.status) version.meta.status = el({ value: x.status });
  version.components = { [CMP]: el(ENTRY) };
  fs.put(VFILE, JSON.stringify(version));
  return { fs, version, store: createStorage(fs, { now: () => NOW, authorizer: AUTH.createAuthorizer() }) };
}
const dirtyOf = (base, entries) => { const d = {}; Object.keys(entries).forEach((p) => M.markDirty(d, base, p, entries[p], '')); return d; };
const saveAs = (w, who, entries, file, base) => w.store.save(file || VFILE, { base: base || w.version, dirty: dirtyOf(base || w.version, entries), actor: who });

test('a field value and the rows of a list field are written by a team member: exact shapes, one element each, the component must be listed', async () => {
  const w = world();
  assert.strictEqual((await saveAs(w, OUTSIDER, { [VALUE]: { data: { text: 'מטרה' } } })).status, 'forbidden', 'outside the team');
  const bad = [{ data: { text: 'x' }, extra: 1 }, { data: 'x' }, { data: [] }, {}, { data: { text: 'x'.repeat(41000) } }];
  for (const c of bad) assert.strictEqual((await saveAs(w, MEMBER, { [VALUE]: c })).status, 'forbidden', JSON.stringify(c).slice(0, 40));
  assert.strictEqual((await saveAs(w, MEMBER, { [VALUE]: { data: { text: 'מטרה' } }, [ROW]: { hidden: false, order: 10, data: { url: 'https://a.example', label: 'א' } } })).status, 'saved');
  const disk = w.fs.peek(VFILE);
  assert.deepStrictEqual(E.contentOf(disk.componentData[CMP].fields[FLD]), { data: { text: 'מטרה' } });
  assert.deepStrictEqual(E.contentOf(disk.componentData[CMP].fields[LIST].entries.row_aaaaaaa1), { hidden: false, order: 10, data: { url: 'https://a.example', label: 'א' } });
  const base = w.fs.peek(VFILE);
  for (const c of [{ hidden: 'no', order: 10, data: {} }, { hidden: false, order: 'x', data: {} }, { hidden: false, order: 10 }, { hidden: false, order: 10, data: {}, more: 1 }]) {
    assert.strictEqual((await saveAs(w, MEMBER, { [ROW]: c }, VFILE, base)).status, 'forbidden', JSON.stringify(c));
  }
  assert.strictEqual((await saveAs(w, MEMBER, { ['cmp:cmp_other001.field:' + FLD]: { data: {} } }, VFILE, base)).status, 'forbidden', 'a component that is not on the list');
});

test('two members adding a row to the same list field do not conflict (each row is its own element)', async () => {
  const w = world();
  const base = w.fs.peek(VFILE);
  const rowA = 'cmp:' + CMP + '.field:' + LIST + '.entries.row_aaaaaaa1';
  const rowB = 'cmp:' + CMP + '.field:' + LIST + '.entries.row_bbbbbbb1';
  assert.strictEqual((await saveAs(w, MEMBER, { [rowA]: { hidden: false, order: 10, data: { url: 'a' } } }, VFILE, base)).status, 'saved');
  assert.strictEqual((await saveAs(w, MEMBER, { [rowB]: { hidden: false, order: 20, data: { url: 'b' } } }, VFILE, base)).status, 'saved');
  assert.deepStrictEqual(Object.keys(w.fs.peek(VFILE).componentData[CMP].fields[LIST].entries).sort(), ['row_aaaaaaa1', 'row_bbbbbbb1']);
});

test('the lock (מ12) covers field values and rows too, also with enforcement off', async () => {
  for (const status of ['released', 'cancelled']) {
    const w = world({ status, enforcement: 'off' });
    assert.strictEqual((await saveAs(w, MEMBER, { [VALUE]: { data: { text: 'x' } } })).reason, 'locked-version', status);
    assert.strictEqual((await saveAs(w, MEMBER, { [ROW]: { hidden: false, order: 10, data: {} } })).reason, 'locked-version', status);
  }
  assert.strictEqual((await saveAs(world({ status: 'on_hold' }), MEMBER, { [VALUE]: { data: { text: 'x' } } })).status, 'saved');
});

test('extra fields of a form component: components.manage, only the allowed types, the type never changes, a select needs well-formed options, plans take none', async () => {
  const w = world();
  const doc = CL.newComponent({ kind: 'form', name: 'מידע כללי' }, LIBRARIAN, T0);
  const path = CL.pathOf(doc.id);
  assert.strictEqual((await w.store.createDocument(path, doc, { actor: LIBRARIAN })).status, 'created');
  const field = (type, config) => ({ label: 'שדה', type, config: config || {}, order: 10, hidden: false });
  const id = (n) => 'field:fld_extra00' + n;
  assert.strictEqual((await saveAs(w, MEMBER, { [id(1)]: field('text') }, path, doc)).status, 'forbidden', 'needs components.manage');
  for (const [i, c] of [field('approval'), field('number'), field('text', { placeholder: 'x' }), field('select', { options: 'x' }), Object.assign(field('text'), { label: ' ' }), Object.assign(field('text'), { extra: 1 })].entries()) {
    assert.strictEqual((await saveAs(w, LIBRARIAN, { [id(i)]: c }, path, doc)).status, 'forbidden', JSON.stringify(c));
  }
  const select = field('select', { options: [{ id: 'opt_aaaaaaa1', label: 'כן' }] });
  assert.strictEqual((await saveAs(w, LIBRARIAN, { [id(1)]: select, [id(2)]: field('list_risks'), [id(3)]: field('person') }, path, doc)).status, 'saved');
  const stored = w.fs.peek(path);
  assert.strictEqual((await saveAs(w, LIBRARIAN, { [id(1)]: Object.assign({}, select, { type: 'text', config: {} }) }, path, stored)).status, 'forbidden', 'the type never changes');
  assert.strictEqual((await saveAs(w, LIBRARIAN, { [id(1)]: Object.assign({}, select, { hidden: true }) }, path, stored)).status, 'saved', 'a saved field is hidden, never dropped');
  const plan = CL.newComponent({ kind: 'plan', name: 'תוכנית' }, LIBRARIAN, T0);
  assert.strictEqual((await w.store.createDocument(CL.pathOf(plan.id), plan, { actor: LIBRARIAN })).status, 'created');
  assert.strictEqual((await saveAs(w, LIBRARIAN, { [id(1)]: field('text') }, CL.pathOf(plan.id), plan)).status, 'forbidden', 'only a form has extra fields');
  const withFields = CL.newComponent({ kind: 'plan', name: 'ת2' }, LIBRARIAN, T0);
  withFields.fields = { fld_extra001: el(field('text')) };
  assert.strictEqual((await w.store.createDocument(CL.pathOf(withFields.id), withFields, { actor: LIBRARIAN })).status, 'forbidden');
  const formWithFields = CL.newComponent({ kind: 'form', name: 'ת3' }, LIBRARIAN, T0);
  formWithFields.fields = { fld_extra001: el(field('list_links')) };
  assert.strictEqual((await w.store.createDocument(CL.pathOf(formWithFields.id), formWithFields, { actor: LIBRARIAN })).status, 'created');
});
