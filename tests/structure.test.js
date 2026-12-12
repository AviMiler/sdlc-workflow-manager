// Tests for js/model/structure.js: structure edits (add/hide/move/edit stages and fields), dependency candidates without cycles, field validation.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const ST = require('../js/model/structure.js');
const T = require('../js/model/templates.js');
const S = require('../js/core/session.js');
const P = require('../js/core/paths.js');
const { createStorage } = require('../js/core/storage.js');
const { createFakeFs } = require('./helpers/fakeFs.js');
const { DANA, YOSI, T0, T2, makeVersionDoc } = require('./helpers/fixtures.js');

const open = (doc) => S.createSession(doc, { actor: YOSI, now: () => T2 });

/** Template with two stages (orders 10, 20) holding two and one fields. */
function makeTemplate() {
  const tpl = T.newTemplate({ name: 'בדיקה' }, DANA, T0, { id: 'tpl_test0001' });
  const a = T.newStage({ title: 'שלב א', order: 10 }, DANA, T0, { id: 'stg_aaaaaaaa' });
  const b = T.newStage({ title: 'שלב ב', order: 20 }, DANA, T0, { id: 'stg_bbbbbbbb' });
  a.items.push(T.newItem('task', { label: 'משימה 1', order: 10 }, DANA, T0, { id: 'itm_one00001' }));
  a.items.push(T.newItem('text', { label: 'משימה 2', order: 20 }, DANA, T0, { id: 'itm_two00001' }));
  b.items.push(T.newItem('date', { label: 'תאריך', order: 10 }, DANA, T0, { id: 'itm_three001' }));
  tpl.stages.push(a, b);
  return tpl;
}

test('addStage appends a stage after the last order, with no items, as a pending whole add', () => {
  const s = open(makeTemplate());
  const id = ST.addStage(s, { title: 'שלב ג', access: { responsible: [{ kind: 'position', id: 'qa' }] } }, YOSI, T2); // a stage list is not part of the model: ignored
  assert.match(id, /^stg_[a-z0-9]{8}$/);
  const st = P.getAt(s.working, 'stage:' + id);
  assert.strictEqual(st.def.order, 30);
  assert.strictEqual(st.def.title, 'שלב ג');
  assert.strictEqual(st.access, undefined, 'a stage has no performers of its own');
  assert.strictEqual('ownerRole' in st.def, false);
  assert.deepStrictEqual(st.items, []);
  assert.strictEqual(s.dirty['stage:' + id].baseRev, null);
});

test('addField uses the type defaults, goes after the last field of that stage, and a template field has no value', () => {
  const s = open(makeTemplate());
  const id = ST.addField(s, 'stg_aaaaaaaa', 'approval', { label: 'אישור DBA' }, YOSI, T2);
  const it = P.getAt(s.working, 'item:' + id);
  assert.strictEqual(it.def.order, 30);
  assert.deepStrictEqual(it.def.config, { requireCommentOnReject: true });
  assert.strictEqual(it.value, undefined);
  assert.deepStrictEqual(s.dirty['item:' + id].parent, 'stg_aaaaaaaa');
});

test('addField in a version document also creates the empty value element, except for display-only types', () => {
  const s = open(makeVersionDoc());
  const a = ST.addField(s, 'stg_aaaaaaaa', 'text', { label: 'Build' }, YOSI, T2);
  const h = ST.addField(s, 'stg_aaaaaaaa', 'heading', { label: 'כותרת', config: { text: 'x' } }, YOSI, T2);
  assert.deepStrictEqual(P.getAt(s.working, 'item:' + a).value.data, {});
  assert.strictEqual(P.getAt(s.working, 'item:' + h).value, undefined);
});

test('addField to a stage that does not exist throws', () => {
  assert.throws(() => ST.addField(open(makeTemplate()), 'stg_nothere0', 'task', { label: 'x' }, YOSI, T2), /stage/i);
});

test('patchDef edits only the named def, keeping its other properties, and marks just that element dirty', () => {
  const s = open(makeTemplate());
  ST.patchDef(s, 'item', 'itm_one00001', { label: 'שם חדש', requirement: 'block' });
  const def = P.getAt(s.working, 'item:itm_one00001.def');
  assert.strictEqual(def.label, 'שם חדש');
  assert.strictEqual(def.requirement, 'block');
  assert.strictEqual(def.type, 'task');
  assert.deepStrictEqual(s.dirtyPaths(), ['item:itm_one00001.def']);
});

test('setHidden hides a field without touching its value, and can bring it back', () => {
  const s = open(makeVersionDoc());
  const before = JSON.stringify(P.getAt(s.working, 'item:itm_task0001.value'));
  ST.setHidden(s, 'item', 'itm_task0001', true);
  assert.strictEqual(P.getAt(s.working, 'item:itm_task0001.def').hidden, true);
  assert.strictEqual(JSON.stringify(P.getAt(s.working, 'item:itm_task0001.value')), before);
  assert.deepStrictEqual(s.dirtyPaths(), ['item:itm_task0001.def']);
  ST.setHidden(s, 'item', 'itm_task0001', false);
  assert.deepStrictEqual(s.dirtyPaths(), []);
});

test('move swaps a field with its neighbour and only the fields whose order changed become dirty', () => {
  const s = open(makeTemplate());
  assert.strictEqual(ST.move(s, 'item', 'itm_two00001', -1), true);
  assert.deepStrictEqual(ST.itemsOf(P.findStage(s.working, 'stg_aaaaaaaa')).map((i) => i.id), ['itm_two00001', 'itm_one00001']);
  assert.deepStrictEqual(s.dirtyPaths().sort(), ['item:itm_one00001.def', 'item:itm_two00001.def']);
});

test('move at the edge does nothing and reports false; stages move like fields', () => {
  const s = open(makeTemplate());
  assert.strictEqual(ST.move(s, 'item', 'itm_one00001', -1), false);
  assert.strictEqual(ST.move(s, 'stage', 'stg_bbbbbbbb', 1), false);
  assert.strictEqual(s.isDirty(), false);
  assert.strictEqual(ST.move(s, 'stage', 'stg_bbbbbbbb', -1), true);
  assert.deepStrictEqual(ST.stagesOf(s.working).map((x) => x.id), ['stg_bbbbbbbb', 'stg_aaaaaaaa']);
});

test('stage dependency candidates exclude the stage itself, hidden stages and stages that already depend on it (no cycles)', () => {
  const tpl = makeTemplate();
  tpl.stages.push(T.newStage({ title: 'שלב ג', order: 30, dependsOn: [{ stageId: 'stg_bbbbbbbb', mode: 'warn' }] }, DANA, T0, { id: 'stg_cccccccc' }));
  tpl.stages.push(T.newStage({ title: 'מוסתר', order: 40, hidden: true }, DANA, T0, { id: 'stg_dddddddd' }));
  tpl.stages[1].def.dependsOn = [{ stageId: 'stg_aaaaaaaa', mode: 'warn' }];
  assert.deepStrictEqual(ST.stageCandidates(tpl, 'stg_aaaaaaaa').map((x) => x.id), []);
  assert.deepStrictEqual(ST.stageCandidates(tpl, 'stg_bbbbbbbb').map((x) => x.id), ['stg_aaaaaaaa']);
  assert.deepStrictEqual(ST.stageCandidates(tpl, 'stg_cccccccc').map((x) => x.id), ['stg_aaaaaaaa', 'stg_bbbbbbbb']);
});

test('field dependency candidates exclude the field itself, display-only and hidden fields, and fields that depend on it', () => {
  const tpl = makeTemplate();
  tpl.stages[0].items.push(T.newItem('heading', { label: 'כותרת', order: 30, config: { text: 'x' } }, DANA, T0, { id: 'itm_head0001' }));
  tpl.stages[0].items.push(T.newItem('task', { label: 'מוסתר', order: 40, hidden: true }, DANA, T0, { id: 'itm_hide0001' }));
  tpl.stages[0].items[1].def.dependsOn = [{ itemId: 'itm_one00001', mode: 'block' }];
  assert.deepStrictEqual(ST.itemCandidates(tpl, 'itm_one00001').map((x) => x.id), ['itm_three001']);
  assert.deepStrictEqual(ST.itemCandidates(tpl, 'itm_two00001').map((x) => x.id), ['itm_one00001', 'itm_three001']);
});

test('candidates carry a display label: stage title, or "stage › field" for fields', () => {
  const tpl = makeTemplate();
  assert.deepStrictEqual(ST.stageCandidates(tpl, 'stg_bbbbbbbb'), [{ id: 'stg_aaaaaaaa', label: 'שלב א' }]);
  assert.strictEqual(ST.itemCandidates(tpl, 'itm_three001')[0].label, 'שלב א › משימה 1');
});

test('setDependency adds, changes the mode of, and removes one dependency without duplicates', () => {
  let deps = [];
  deps = ST.setDependency(deps, 'stageId', 'stg_a', 'warn');
  deps = ST.setDependency(deps, 'stageId', 'stg_b', 'block');
  deps = ST.setDependency(deps, 'stageId', 'stg_a', 'block');
  assert.deepStrictEqual(deps, [{ stageId: 'stg_a', mode: 'block' }, { stageId: 'stg_b', mode: 'block' }]);
  deps = ST.setDependency(deps, 'stageId', 'stg_a', null);
  assert.deepStrictEqual(deps, [{ stageId: 'stg_b', mode: 'block' }]);
});

test('validateItemDef requires a label (except display-only types) and reports config problems', () => {
  const def = (type, over) => Object.assign({ type, label: 'x', config: {} }, over);
  assert.strictEqual(ST.validateItemDef(def('task', { label: '  ' })).length, 1);
  assert.strictEqual(ST.validateItemDef(def('task')).length, 0);
  assert.strictEqual(ST.validateItemDef(def('heading', { label: '', config: { text: 'כותרת' } })).length, 0);
  assert.strictEqual(ST.validateItemDef(def('approval', { config: { requireCommentOnReject: true } })).length, 0);
  assert.strictEqual(ST.validateItemDef(def('checklist', { config: { entries: [{ id: 'ent_a', label: ' ' }] } })).length, 1);
});

test('a template edited with these operations saves: new stage and field land on disk, template rev goes up', async () => {
  const fs = createFakeFs();
  const store = createStorage(fs);
  fs.put('templates/tpl_test0001.json', JSON.stringify(makeTemplate()));
  const s = open(fs.peek('templates/tpl_test0001.json'));
  const stg = ST.addStage(s, { title: 'חדש' }, YOSI, T2);
  ST.addField(s, stg, 'link', { label: 'Jira' }, YOSI, T2);
  ST.move(s, 'item', 'itm_two00001', -1);
  const r = await store.save('templates/tpl_test0001.json', { base: s.base, dirty: s.dirty, actor: YOSI });
  assert.strictEqual(r.status, 'saved');
  const disk = fs.peek('templates/tpl_test0001.json');
  assert.strictEqual(disk.rev, 2);
  const added = disk.stages.find((x) => x.id === stg);
  assert.strictEqual(added.items[0].def.label, 'Jira');
  assert.strictEqual(disk.stages[0].items.find((i) => i.id === 'itm_two00001').def.order, 10);
});

const E = require('../js/core/elements.js');
const idsIn = (doc, stageId) => ST.itemsOf(P.findStage(doc, stageId)).map((i) => i.id);

test('moveFieldToStage moves a field to another stage at an index: def.stageId set, value carried, target renumbered', () => {
  const s = open(makeVersionDoc());
  const value = JSON.stringify(P.getAt(s.working, 'item:itm_text0001.value'));
  assert.strictEqual(ST.moveFieldToStage(s, 'itm_text0001', 'stg_bbbbbbbb', 1), true);
  assert.deepStrictEqual(idsIn(s.working, 'stg_bbbbbbbb'), ['itm_gng00001', 'itm_text0001', 'itm_chk00001']);
  assert.deepStrictEqual(idsIn(s.working, 'stg_aaaaaaaa'), ['itm_task0001', 'itm_appr0001']);
  assert.strictEqual(P.getAt(s.working, 'item:itm_text0001.def').stageId, 'stg_bbbbbbbb');
  assert.strictEqual(JSON.stringify(P.getAt(s.working, 'item:itm_text0001.value')), value);
  assert.deepStrictEqual(s.dirtyPaths().sort(), ['item:itm_chk00001.def', 'item:itm_text0001.def']);
});

test('moveFieldToStage within the same stage reorders to the index without setting stageId', () => {
  const s = open(makeTemplate());
  assert.strictEqual(ST.moveFieldToStage(s, 'itm_two00001', 'stg_aaaaaaaa', 0), true);
  assert.deepStrictEqual(idsIn(s.working, 'stg_aaaaaaaa'), ['itm_two00001', 'itm_one00001']);
  assert.strictEqual(P.getAt(s.working, 'item:itm_two00001.def').stageId, undefined);
});

test('moveFieldToStage clamps the index to the end, reports false for a no-op, and throws for an unknown stage or field', () => {
  const s = open(makeTemplate());
  assert.strictEqual(ST.moveFieldToStage(s, 'itm_one00001', 'stg_bbbbbbbb', 99), true);
  assert.deepStrictEqual(idsIn(s.working, 'stg_bbbbbbbb'), ['itm_three001', 'itm_one00001']);
  const before = s.dirtyPaths().length;
  assert.strictEqual(ST.moveFieldToStage(s, 'itm_one00001', 'stg_bbbbbbbb', 1), false);
  assert.strictEqual(s.dirtyPaths().length, before);
  assert.throws(() => ST.moveFieldToStage(s, 'itm_one00001', 'stg_nothere0', 0), /stage/i);
  assert.throws(() => ST.moveFieldToStage(s, 'itm_nothere0', 'stg_aaaaaaaa', 0), /field/i);
});

test('a field added in this session and then moved to another stage is saved into the target stage', async () => {
  const fs = createFakeFs();
  const store = createStorage(fs);
  fs.put('templates/tpl_test0001.json', JSON.stringify(makeTemplate()));
  const s = open(fs.peek('templates/tpl_test0001.json'));
  const id = ST.addField(s, 'stg_aaaaaaaa', 'task', { label: 'חדש' }, YOSI, T2);
  ST.moveFieldToStage(s, id, 'stg_bbbbbbbb', 0);
  assert.strictEqual((await store.save('templates/tpl_test0001.json', { base: s.base, dirty: s.dirty, actor: YOSI })).status, 'saved');
  assert.deepStrictEqual(idsIn(fs.peek('templates/tpl_test0001.json'), 'stg_bbbbbbbb'), [id, 'itm_three001']);
});

test('moveStageTo puts a stage at an index and renumbers only the stages whose order changed', () => {
  const tpl = makeTemplate();
  tpl.stages.push(T.newStage({ title: 'שלב ג', order: 30 }, DANA, T0, { id: 'stg_cccccccc' }));
  const s = open(tpl);
  assert.strictEqual(ST.moveStageTo(s, 'stg_cccccccc', 0), true);
  assert.deepStrictEqual(ST.stagesOf(s.working).map((x) => x.id), ['stg_cccccccc', 'stg_aaaaaaaa', 'stg_bbbbbbbb']);
  assert.deepStrictEqual(s.dirtyPaths().sort(), ['stage:stg_aaaaaaaa.def', 'stage:stg_bbbbbbbb.def', 'stage:stg_cccccccc.def']);
  assert.strictEqual(ST.moveStageTo(s, 'stg_cccccccc', 0), false);
});

test('duplicateField adds a fresh copy right after the source: new id, "(עותק)" label, rev 1, no origin, visible, empty value in a version', () => {
  const doc = makeVersionDoc();
  doc.stages[0].items[0].def.order = 10; doc.stages[0].items[1].def.order = 20; doc.stages[0].items[2].def.order = 30;
  doc.stages[0].items[0].value = E.applyChange(doc.stages[0].items[0].value, { data: { done: true }, na: null, dueDate: null, assignee: null }, DANA, T0);
  const s = open(doc);
  const id = ST.duplicateField(s, 'itm_task0001', YOSI, T2);
  assert.match(id, /^itm_[a-z0-9]{8}$/);
  assert.deepStrictEqual(idsIn(s.working, 'stg_aaaaaaaa'), ['itm_task0001', id, 'itm_text0001', 'itm_appr0001']);
  const copy = P.getAt(s.working, 'item:' + id);
  assert.strictEqual(copy.def.label, 'Code Review (עותק)');
  assert.strictEqual(copy.def.requirement, 'block');
  assert.strictEqual(copy.def.rev, 1);
  assert.strictEqual(copy.origin, undefined);
  assert.deepStrictEqual(copy.value.data, {});
  assert.strictEqual(s.dirty['item:' + id].baseRev, null);
});

test('duplicateField of a hidden field gives a visible copy and keeps its config and dependencies', () => {
  const tpl = makeTemplate();
  tpl.stages[0].items[1].def.hidden = true;
  tpl.stages[0].items[1].def.dependsOn = [{ itemId: 'itm_three001', mode: 'block' }];
  tpl.stages[0].items[1].def.config = { placeholder: 'x', pattern: '' };
  const s = open(tpl);
  const copy = P.getAt(s.working, 'item:' + ST.duplicateField(s, 'itm_two00001', YOSI, T2)).def;
  assert.strictEqual(copy.hidden, false);
  assert.deepStrictEqual(copy.dependsOn, [{ itemId: 'itm_three001', mode: 'block' }]);
  assert.deepStrictEqual(copy.config, { placeholder: 'x', pattern: '' });
});

test('duplicateStage copies the stage after the source with its visible fields under new ids; internal field dependencies point to the copies', () => {
  const tpl = makeTemplate();
  tpl.stages.push(T.newStage({ title: 'שלב ג', order: 30 }, DANA, T0, { id: 'stg_cccccccc' }));
  tpl.stages[0].def.dependsOn = [{ stageId: 'stg_cccccccc', mode: 'warn' }];
  tpl.stages[0].items[1].def.dependsOn = [{ itemId: 'itm_one00001', mode: 'block' }, { itemId: 'itm_three001', mode: 'warn' }];
  tpl.stages[0].items.push(T.newItem('task', { label: 'מוסתר', order: 30, hidden: true }, DANA, T0, { id: 'itm_hide0001' }));
  const s = open(tpl);
  const id = ST.duplicateStage(s, 'stg_aaaaaaaa', YOSI, T2);
  assert.deepStrictEqual(ST.stagesOf(s.working).map((x) => x.id), ['stg_aaaaaaaa', id, 'stg_bbbbbbbb', 'stg_cccccccc']);
  const copy = P.findStage(s.working, id);
  assert.strictEqual(copy.def.title, 'שלב א (עותק)');
  assert.deepStrictEqual(copy.def.dependsOn, [{ stageId: 'stg_cccccccc', mode: 'warn' }]);
  const items = ST.itemsOf(copy);
  assert.deepStrictEqual(items.map((i) => i.def.label), ['משימה 1', 'משימה 2']);
  assert.ok(items.every((i) => /^itm_/.test(i.id) && ['itm_one00001', 'itm_two00001'].indexOf(i.id) === -1));
  assert.deepStrictEqual(items[1].def.dependsOn, [{ itemId: items[0].id, mode: 'block' }, { itemId: 'itm_three001', mode: 'warn' }]);
  assert.strictEqual(P.findStage(s.working, 'stg_aaaaaaaa').items.length, 3);
});

test('duplicateStage of a stage whose fields carry an old def.stageId keeps the copies in the new stage', () => {
  const tpl = makeTemplate();
  tpl.stages[0].items[0].def.stageId = 'stg_aaaaaaaa';
  const s = open(tpl);
  const id = ST.duplicateStage(s, 'stg_aaaaaaaa', YOSI, T2);
  assert.strictEqual(P.findStage(s.working, id).items.length, 2);
  assert.strictEqual(P.findStage(s.working, 'stg_aaaaaaaa').items.length, 2);
});

test('duplicateStage in a version copies no values and the copy saves as new stage and items', async () => {
  const fs = createFakeFs();
  const store = createStorage(fs);
  const doc = makeVersionDoc();
  doc.stages[1].items[1].value = E.applyChange(doc.stages[1].items[1].value, { data: { x: 1 }, na: null, dueDate: null, assignee: null }, DANA, T0);
  fs.put('versions/v.json', JSON.stringify(doc));
  const s = open(fs.peek('versions/v.json'));
  const id = ST.duplicateStage(s, 'stg_bbbbbbbb', YOSI, T2);
  assert.strictEqual((await store.save('versions/v.json', { base: s.base, dirty: s.dirty, actor: YOSI })).status, 'saved');
  const saved = P.findStage(fs.peek('versions/v.json'), id);
  assert.strictEqual(saved.items.length, 2);
  assert.ok(saved.items.every((i) => i.value && Object.keys(i.value.data).length === 0 && !i.value.entries && !i.origin));
});

test('addField gives the new field the performers it was created with, in a template and in a version; none given = no access element (the builder refuses that)', () => {
  const t = open(makeTemplate());
  const a = ST.addField(t, 'stg_aaaaaaaa', 'text', { label: 'x', access: { performers: ['qa', 'dev'] } }, YOSI, T2);
  assert.deepStrictEqual(P.getAt(t.working, 'item:' + a).access.performers, ['qa', 'dev']);
  assert.deepStrictEqual(t.dirty['item:' + a].newContent.access.performers, ['qa', 'dev'], 'it travels inside the whole add');
  const b = ST.addField(t, 'stg_aaaaaaaa', 'text', { label: 'y' }, YOSI, T2);
  assert.strictEqual(P.getAt(t.working, 'item:' + b).access, undefined);
  const v = open(makeVersionDoc());
  const c = ST.addField(v, 'stg_aaaaaaaa', 'text', { label: 'z', access: { performers: 'all' } }, YOSI, T2);
  assert.strictEqual(P.getAt(v.working, 'item:' + c).access.performers, 'all');
  const d = ST.addField(v, 'stg_aaaaaaaa', 'heading', { label: 'h', config: { text: 'x' }, access: { performers: 'all' } }, YOSI, T2);
  assert.strictEqual(P.getAt(v.working, 'item:' + d).access, undefined, 'a display-only field takes none');
});

test('a new field in a version no longer inherits any list from its stage', () => {
  const v = open(makeVersionDoc());
  const id = ST.addField(v, 'stg_aaaaaaaa', 'text', { label: 'x' }, YOSI, T2);
  assert.strictEqual(P.getAt(v.working, 'item:' + id).access, undefined);
});

test('duplicateField copies the performers of the source (template and version) as its own rev-1 element', () => {
  const t = open(makeTemplate());
  t.working.stages[0].items[0].access = E.newElement({ performers: ['qa'] }, DANA, T0);
  const id = ST.duplicateField(t, 'itm_one00001', YOSI, T2);
  const copy = P.getAt(t.working, 'item:' + id);
  assert.deepStrictEqual([copy.access.performers, copy.access.rev], [['qa'], 1]);
  const v = open(makeVersionDoc());
  const vid = ST.duplicateField(v, 'itm_appr0001', YOSI, T2);
  assert.deepStrictEqual(P.getAt(v.working, 'item:' + vid).access.performers, ['qa']);
  assert.notStrictEqual(P.getAt(v.working, 'item:' + vid).access.performers, P.getAt(v.working, 'item:itm_appr0001').access.performers);
});

test('duplicateStage copies each visible field\'s performers into the copies; a stage never gets a list (template and version)', () => {
  const t = makeTemplate();
  t.stages[0].items[0].access = E.newElement({ performers: ['dev'] }, DANA, T0);
  t.stages[0].items[1].access = E.newElement({ performers: 'all' }, DANA, T0);
  t.stages[0].access = E.newElement({ responsible: [{ kind: 'position', id: 'dev' }] }, DANA, T0); // a stray legacy stage list
  const s = open(t);
  const copy = P.findStage(s.working, ST.duplicateStage(s, 'stg_aaaaaaaa', YOSI, T2));
  assert.strictEqual(copy.access, undefined);
  assert.deepStrictEqual(ST.itemsOf(copy).map((i) => i.access.performers), [['dev'], 'all']);
  const v = open(makeVersionDoc());
  const vcopy = P.findStage(v.working, ST.duplicateStage(v, 'stg_bbbbbbbb', YOSI, T2));
  assert.strictEqual(vcopy.access, undefined);
  assert.deepStrictEqual(ST.itemsOf(vcopy).map((i) => i.access.performers), [['qa', 'dba'], ['dev']]);
});

test('duplicateField and duplicateStage copy the performers only when the original has readable ones (a damaged or display-only original gives the copy nothing)', () => {
  const doc = makeVersionDoc();
  const items = doc.stages[0].items;
  items[1].access.performers = ['dev', 'qa'];
  delete items[0].access; // Code Review: no performers at all
  items.push(Object.assign({}, items[1], { id: 'itm_head0001', def: Object.assign({}, items[1].def, { type: 'heading' }), access: Object.assign({}, items[1].access) }));
  items.push(Object.assign({}, items[1], { id: 'itm_bad00001', access: Object.assign({}, items[1].access, { performers: [] }) }));
  const s = open(doc);
  const good = P.getAt(s.working, 'item:' + ST.duplicateField(s, 'itm_text0001', YOSI, T2));
  assert.deepStrictEqual(good.access.performers, ['dev', 'qa'], 'the good original is copied');
  ['itm_task0001', 'itm_head0001', 'itm_bad00001'].forEach((id) => {
    const copy = P.getAt(s.working, 'item:' + ST.duplicateField(s, id, YOSI, T2));
    assert.strictEqual(copy.access, undefined, id + ': nothing to copy');
  });
  const st = P.findStage(s.working, ST.duplicateStage(s, 'stg_aaaaaaaa', YOSI, T2));
  const byLabel = (l) => st.items.find((i) => i.def.label === l);
  assert.deepStrictEqual(byLabel('Branch').access.performers, ['dev', 'qa']);
  assert.strictEqual(byLabel('Code Review').access, undefined);
  assert.strictEqual(st.items.filter((i) => i.def.type === 'heading').every((i) => i.access === undefined), true);
  assert.ok(st.items.filter((i) => i.def.label === 'Branch').length >= 1);
});

test('there is no built-in details group: the old fixed id is an unknown stage, any stage can be hidden/moved/duplicated and fields move freely between stages', () => {
  const s = open(makeTemplate());
  assert.throws(() => ST.addField(s, 'stg_vdetails', 'text', { label: 'פרט' }, YOSI, T2), /Unknown stage/);
  assert.strictEqual(s.working.stages.length, 2, 'nothing was created lazily');
  assert.strictEqual(ST.moveFieldToStage(s, 'itm_one00001', 'stg_bbbbbbbb', 0), true);
  assert.strictEqual(ST.moveStageTo(s, 'stg_bbbbbbbb', 0), true);
  assert.deepStrictEqual(ST.stagesOf(s.working).map((x) => x.id), ['stg_bbbbbbbb', 'stg_aaaaaaaa']);
  ST.setHidden(s, 'stage', 'stg_aaaaaaaa', true);
  assert.ok(ST.duplicateStage(s, 'stg_bbbbbbbb', YOSI, T2));
});
