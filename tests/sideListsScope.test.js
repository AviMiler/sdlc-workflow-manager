// Tests for the share scope of side lists (SPEC 5.3ג): `owner` absent = shared, `owner` = a user id = personal (UI-level privacy). Model (list / newList / contentOf), and the exclusion of personal lists from print, CSV and "my tasks".
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const SL = require('../js/model/sideLists.js');
const CSV = require('../js/model/csv.js');
const D = require('../js/model/dashboard.js');
const FMT = require('../js/ui/format.js');
const E = require('../js/core/elements.js');
const { makeVersionDoc, DANA, YOSI, T0 } = require('./helpers/fixtures.js');

const el = (content) => E.newElement(content, DANA, T0);
const rowEl = (data) => el({ hidden: false, order: 10, data });
const listEl = (type, name, rows, over) => Object.assign(el(Object.assign({ name, type, config: {}, hidden: false, order: 10 }, over || {})), { entries: rows || {} });
const withLists = (lists) => Object.assign(makeVersionDoc(), { sideLists: lists });
const ctx = { userName: (id) => id, roleName: (id) => id };
const names = (lists) => lists.map((s) => s.name);

/** A shared list, a list personal to DANA and a list personal to YOSI. */
const mixed = () => withLists({
  lst_aaaaaaaa: listEl('list_text', 'משותפת', { row_aaaaaaaa: rowEl({ text: 'גלוי לכולם' }) }, { order: 10 }),
  lst_bbbbbbbb: listEl('list_text', 'של דנה', { row_aaaaaaaa: rowEl({ text: 'סוד של דנה' }) }, { order: 20, owner: DANA.id }),
  lst_cccccccc: listEl('list_text', 'של יוסי', { row_aaaaaaaa: rowEl({ text: 'סוד של יוסי' }) }, { order: 30, owner: YOSI.id })
});

test('list without a viewer returns every list (shared and personal, for counts and dirty logic); with a viewer, the personal lists of OTHER users are left out', () => {
  const doc = mixed();
  assert.deepStrictEqual(names(SL.list(doc)), ['משותפת', 'של דנה', 'של יוסי']);
  assert.deepStrictEqual(names(SL.list(doc, { viewer: DANA.id })), ['משותפת', 'של דנה']);
  assert.deepStrictEqual(names(SL.list(doc, { viewer: YOSI.id })), ['משותפת', 'של יוסי']);
  assert.deepStrictEqual(names(SL.list(doc, { viewer: 'usr_other001' })), ['משותפת']);
});

test('list: scope "shared" keeps lists without an owner, "personal" keeps the viewer\'s own lists only, "all" both', () => {
  const doc = mixed();
  assert.deepStrictEqual(names(SL.list(doc, { viewer: DANA.id, scope: 'shared' })), ['משותפת']);
  assert.deepStrictEqual(names(SL.list(doc, { viewer: DANA.id, scope: 'personal' })), ['של דנה']);
  assert.deepStrictEqual(names(SL.list(doc, { viewer: DANA.id, scope: 'all' })), ['משותפת', 'של דנה']);
  assert.deepStrictEqual(names(SL.list(doc, { viewer: 'usr_other001', scope: 'personal' })), [], 'someone with no personal lists sees none');
});

test('visibleCount follows the same viewer filter; hidden personal lists stay hidden', () => {
  const doc = withLists({ lst_aaaaaaaa: listEl('list_text', 'א', {}, { owner: DANA.id }), lst_bbbbbbbb: listEl('list_text', 'ב', {}, { order: 20, owner: DANA.id, hidden: true }) });
  assert.strictEqual(SL.visibleCount(doc), 1);
  assert.strictEqual(SL.visibleCount(doc, { viewer: YOSI.id }), 0);
  assert.strictEqual(SL.visibleCount(doc, { viewer: DANA.id }), 1);
});

test('a list exposes isPersonal / owner: absent owner = shared', () => {
  const [shared, personal] = SL.list(mixed());
  assert.deepStrictEqual([shared.owner, SL.isPersonal(shared)], [null, false]);
  assert.deepStrictEqual([personal.owner, SL.isPersonal(personal)], [DANA.id, true]);
});

test('an owner that is not a non-empty string is a damaged entry: skipped for everyone and counted (a malformed owner is never read as "shared")', () => {
  const doc = withLists({
    lst_aaaaaaaa: listEl('list_text', 'תקינה'),
    lst_bbbbbbbb: listEl('list_text', 'מספר', {}, { owner: 5 }),
    lst_cccccccc: listEl('list_text', 'ריק', {}, { owner: '' }),
    lst_dddddddd: listEl('list_text', 'null', {}, { owner: null }),
    lst_eeeeeeee: listEl('list_text', 'אובייקט', {}, { owner: { id: DANA.id } })
  });
  assert.deepStrictEqual(names(SL.list(doc)), ['תקינה']);
  assert.strictEqual(SL.skippedCount(doc), 4);
});

test('newList carries the owner only when one is given (a personal list); the default is a shared list with no owner key at all', () => {
  const doc = makeVersionDoc();
  assert.deepStrictEqual(SL.newList(doc, { name: 'א', type: 'list_text' }).content, { name: 'א', type: 'list_text', config: {}, hidden: false, order: 10 });
  assert.deepStrictEqual(SL.newList(doc, { name: 'א', type: 'list_text', owner: '' }).content, { name: 'א', type: 'list_text', config: {}, hidden: false, order: 10 }, 'a blank owner is shared');
  assert.deepStrictEqual(SL.newList(doc, { name: 'א', type: 'list_text', owner: DANA.id }).content, { name: 'א', type: 'list_text', config: {}, hidden: false, order: 10, owner: DANA.id });
});

test('contentOf keeps the owner (a rename or hide must write it back unchanged) and omits it for a shared list', () => {
  assert.deepStrictEqual(SL.contentOf(listEl('list_text', 'א', {}, { owner: DANA.id })), { name: 'א', type: 'list_text', config: {}, hidden: false, order: 10, owner: DANA.id });
  assert.ok(!('owner' in SL.contentOf(listEl('list_text', 'א'))));
});

test('printSections leaves out every personal list, even the viewer\'s own', () => {
  const sections = SL.printSections(mixed(), ctx);
  assert.deepStrictEqual(sections.map((s) => s.name), ['משותפת']);
  assert.ok(!JSON.stringify(sections).includes('סוד'));
});

test('CSV leaves out every personal list (no row, no value), the shared one is exported', () => {
  const rows = CSV.versionRows(mixed(), ctx).filter((r) => r[0] === 'רשימות צד');
  assert.deepStrictEqual(rows.map((r) => r[1]), ['משותפת']);
  assert.ok(!JSON.stringify(CSV.versionCsv(mixed(), ctx)).includes('סוד'));
});

test('my tasks count open rows of shared lists and of the viewer\'s OWN personal lists only; another user\'s personal list never reaches me', () => {
  const doc = withLists({
    lst_aaaaaaaa: listEl('list_tasks', 'משותפת', { row_aaaaaaaa: rowEl({ title: 'משותפת-ט', assignee: YOSI.id, status: 'open' }) }, { order: 10 }),
    lst_bbbbbbbb: listEl('list_tasks', 'אישית ליוסי', { row_aaaaaaaa: rowEl({ title: 'אישית-ליוסי-ט', assignee: YOSI.id, status: 'open' }) }, { order: 20, owner: YOSI.id }),
    lst_cccccccc: listEl('list_tasks', 'אישית לדנה', { row_aaaaaaaa: rowEl({ title: 'אישית-לדנה-ט', assignee: YOSI.id, status: 'open' }) }, { order: 30, owner: DANA.id })
  });
  const titles = (id) => SL.openTasksFor(doc, id).map((t) => t.title);
  assert.deepStrictEqual(titles(YOSI.id), ['משותפת-ט', 'אישית-ליוסי-ט']);
  const dash = D.myTasks([doc], YOSI, '2026-12-05T00:00:00Z').filter((t) => t.kind === 'row').map((t) => t.rowTitle);
  assert.deepStrictEqual(dash, ['משותפת-ט', 'אישית-ליוסי-ט'], 'the dashboard task list uses the same rule');
});

test('describeContent does not print the raw owner id of a side-list element in a conflict dialog', () => {
  const text = FMT.describeContent({ name: 'סיכונים', type: 'list_text', config: {}, hidden: false, order: 10, owner: DANA.id });
  assert.match(text, /שם: סיכונים/);
  assert.ok(!text.includes(DANA.id));
});

// ---------- messages never name another user's personal list ----------

test('pathLabel names a side list and its row for its owner and for shared lists, but only the id for another user (no name, no row title)', () => {
  const doc = withLists({
    lst_aaaaaaaa: listEl('list_text', 'משותפת', { row_aaaaaaaa: rowEl({ text: 'גלוי' }) }),
    lst_bbbbbbbb: listEl('list_text', 'פרטית של דנה', { row_aaaaaaaa: rowEl({ text: 'סוד' }) }, { order: 20, owner: DANA.id })
  });
  const mine = 'sidelist:lst_bbbbbbbb';
  assert.strictEqual(FMT.pathLabel(doc, mine, DANA.id), 'רשימת צד: פרטית של דנה');
  assert.strictEqual(FMT.pathLabel(doc, mine, YOSI.id), 'רשימת צד: lst_bbbbbbbb', 'another user sees the id only');
  assert.strictEqual(FMT.pathLabel(doc, mine + '.entries.row_aaaaaaaa', YOSI.id), 'רשימת צד: lst_bbbbbbbb (שורה: row_aaaaaaaa)');
  assert.strictEqual(FMT.pathLabel(doc, 'sidelist:lst_aaaaaaaa', YOSI.id), 'רשימת צד: משותפת');
  assert.strictEqual(FMT.pathLabel(doc, mine), 'רשימת צד: פרטית של דנה', 'without a viewer nothing is filtered (internal callers)');
});

test('the save flow hands the signed-in user to its dialogs, so a conflict or note prompt never names someone else\'s personal list', async () => {
  const SF = require('../js/ui/saveFlow.js');
  const seen = [];
  const store = { save: async () => (seen.length ? { status: 'saved', doc: makeVersionDoc(), applied: [], dropped: [] } : { status: 'needs-note', paths: ['sidelist:lst_bbbbbbbb'], fresh: makeVersionDoc() }) };
  const session = { base: {}, dirty: {}, accept() {}, rebase() {}, set() {}, get() { return {}; } };
  const dialogs = { askNote: async (paths, info) => { seen.push(info.viewer); return { 'sidelist:lst_bbbbbbbb': 'x' }; }, resolveConflicts: async () => null };
  await SF.runSave({ store, path: 'versions/a.json', session, actor: YOSI, dialogs, notify() {} }).catch(() => {});
  assert.deepStrictEqual(seen, [YOSI.id]);
});
