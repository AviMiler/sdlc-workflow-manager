// Tests for js/model/templates.js: building templates/stages/fields, cloning, listing, reorder patches.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const T = require('../js/model/templates.js');
const D = require('../js/model/defaults.js');
const E = require('../js/core/elements.js');
const S = require('../js/core/session.js');
const SCH = require('../js/core/schema.js');
const ids = require('../js/core/ids.js');
const { createStorage } = require('../js/core/storage.js');
const { createFakeFs } = require('./helpers/fakeFs.js');
const { DANA, T0, T1 } = require('./helpers/fixtures.js');

test('newTemplate: tpl_ id, rev 1, default rules, no stages, valid shape', () => {
  const t = T.newTemplate({ name: 'שלי', description: 'd' }, DANA, T0);
  assert.ok(ids.isId(t.id, 'tpl'));
  assert.strictEqual(t.rev, 1);
  assert.strictEqual(t.def.name, 'שלי');
  assert.strictEqual(t.def.hidden, false);
  assert.strictEqual(t.rules.releaseGate, 'warn');
  assert.strictEqual(t.rules.requireNoteOnOverride, true);
  assert.deepStrictEqual(t.stages, []);
  assert.strictEqual(SCH.validateShape('template', t).ok, true);
});

test('newStage and newItem build elements with defaults from the field-type catalog', () => {
  const st = T.newStage({ title: 'בדיקות', order: 40 }, DANA, T0);
  assert.ok(ids.isId(st.id, 'stg'));
  assert.deepStrictEqual(st.items, []);
  assert.deepStrictEqual([st.def.title, st.def.order, st.def.hidden, st.def.dependsOn], ['בדיקות', 40, false, []]);
  const it = T.newItem('testResults', { label: 'תוצאות', requirement: 'block', order: 10 }, DANA, T0);
  assert.ok(ids.isId(it.id, 'itm'));
  assert.strictEqual(it.def.type, 'testResults');
  assert.deepStrictEqual(it.def.config, { maxFailed: 0 });
  assert.strictEqual(it.def.requirement, 'block');
  assert.strictEqual(it.def.allowNA, false);
  assert.strictEqual(it.value, undefined);
});

test('newItem with withValue adds an empty value element, except for display-only types', () => {
  const it = T.newItem('task', { label: 'x' }, DANA, T0, { withValue: true });
  assert.deepStrictEqual(E.contentOf(it.value), { data: {}, na: null, dueDate: null, assignee: null });
  assert.strictEqual(it.value.rev, 1);
  assert.strictEqual(T.newItem('heading', { label: 'h' }, DANA, T0, { withValue: true }).value, undefined);
});

test('newItem rejects an unknown type', () => {
  assert.throws(() => T.newItem('bogus', { label: 'x' }, DANA, T0));
});

test('nextOrder returns the largest order plus 10 (or 10 for an empty list)', () => {
  assert.strictEqual(T.nextOrder([]), 10);
  assert.strictEqual(T.nextOrder([{ order: 10 }, { order: 40 }]), 50);
});

test('cloneTemplate gives new ids everywhere, remaps dependencies and keeps content', () => {
  const src = D.buildDefaultTemplates(T0).find((t) => t.doc.id === 'tpl_default_hotfix').doc;
  const copy = T.cloneTemplate(src, DANA, T1);
  assert.notStrictEqual(copy.id, src.id);
  assert.ok(ids.isId(copy.id, 'tpl'));
  assert.strictEqual(copy.rev, 1);
  assert.strictEqual(copy.def.name, src.def.name + ' (עותק)');
  assert.strictEqual(copy.def.rev, 1);
  assert.deepStrictEqual(copy.def.by, DANA);
  const srcIds = new Set();
  src.stages.forEach((s) => { srcIds.add(s.id); s.items.forEach((i) => srcIds.add(i.id)); });
  copy.stages.forEach((s) => { assert.ok(!srcIds.has(s.id)); s.items.forEach((i) => assert.ok(!srcIds.has(i.id))); });
  assert.deepStrictEqual(copy.stages.map((s) => s.def.title), src.stages.map((s) => s.def.title));
  for (let i = 1; i < copy.stages.length; i++) {
    assert.deepStrictEqual(copy.stages[i].def.dependsOn, [{ stageId: copy.stages[i - 1].id, mode: 'warn' }]);
  }
  assert.deepStrictEqual(copy.stages[4].items.map((x) => x.def.label), src.stages[4].items.map((x) => x.def.label));
  assert.strictEqual(src.def.name.endsWith('(עותק)'), false);
});

test('cloneTemplate remaps field dependencies and select option ids stay valid', () => {
  const t = T.newTemplate({ name: 'a' }, DANA, T0);
  const st = T.newStage({ title: 's', order: 10 }, DANA, T0);
  const a = T.newItem('task', { label: 'a', order: 10 }, DANA, T0);
  const b = T.newItem('task', { label: 'b', order: 20, dependsOn: [{ itemId: a.id, mode: 'block' }] }, DANA, T0);
  st.items.push(a, b);
  t.stages.push(st);
  const copy = T.cloneTemplate(t, DANA, T1);
  assert.deepStrictEqual(copy.stages[0].items[1].def.dependsOn, [{ itemId: copy.stages[0].items[0].id, mode: 'block' }]);
});

test('listTemplates summarises, sorts by name and hides hidden ones unless asked', () => {
  const a = T.newTemplate({ name: 'ב' }, DANA, T0);
  const b = T.newTemplate({ name: 'א' }, DANA, T0);
  const c = T.newTemplate({ name: 'ג' }, DANA, T0);
  c.def.hidden = true;
  assert.deepStrictEqual(T.listTemplates([a, b, c]).map((x) => x.name), ['א', 'ב']);
  assert.strictEqual(T.listTemplates([a, b, c], { includeHidden: true }).length, 3);
  assert.deepStrictEqual(Object.keys(T.listTemplates([a])[0]).sort(), ['description', 'hidden', 'id', 'name', 'rev']);
});

test('reorderPatches moves one step, renumbers 10,20,30.. and returns only changed orders; edges produce no change', () => {
  const list = [{ id: 'a', order: 10 }, { id: 'b', order: 20 }, { id: 'c', order: 30 }];
  assert.deepStrictEqual(T.reorderPatches(list, 'c', -1), [{ id: 'c', order: 20 }, { id: 'b', order: 30 }]);
  assert.deepStrictEqual(T.reorderPatches(list, 'a', 1), [{ id: 'b', order: 10 }, { id: 'a', order: 20 }]);
  assert.deepStrictEqual(T.reorderPatches(list, 'a', -1), []);
  assert.deepStrictEqual(T.reorderPatches(list, 'c', 1), []);
  const dup = [{ id: 'a', order: 10 }, { id: 'b', order: 10 }];
  assert.deepStrictEqual(T.reorderPatches(dup, 'b', -1), [{ id: 'a', order: 20 }]);
});

test('editing a template through a session and saving bumps the file rev; hiding keeps content', async () => {
  const fs = createFakeFs();
  const store = createStorage(fs);
  const t = T.newTemplate({ name: 'א' }, DANA, T0);
  const st = T.newStage({ title: 's', order: 10 }, DANA, T0);
  st.items.push(T.newItem('task', { label: 'a', order: 10 }, DANA, T0));
  t.stages.push(st);
  await store.createDocument('templates/' + t.id + '.json', t);
  const s = S.createSession(t, { actor: DANA, now: () => T1 });
  s.patch('stage:' + st.id + '.def', { hidden: true }, 'לא בשימוש');
  s.patch('def', { name: 'ב' }, '');
  const r = await store.save('templates/' + t.id + '.json', { base: s.base, dirty: s.dirty, actor: DANA });
  assert.strictEqual(r.status, 'saved');
  assert.strictEqual(r.doc.rev, 2);
  assert.strictEqual(r.doc.def.name, 'ב');
  assert.strictEqual(r.doc.stages[0].def.hidden, true);
  assert.strictEqual(r.doc.stages[0].items.length, 1);
});

test('newTemplate is schemaVersion 3; newStage and newItem write no ownerRole', () => {
  assert.strictEqual(T.newTemplate({ name: 'x' }, DANA, T0).schemaVersion, 3);
  const st = T.newStage({ title: 'א', ownerRole: 'qa' }, DANA, T0);
  const it = T.newItem('task', { label: 'x', ownerRole: 'qa' }, DANA, T0);
  assert.strictEqual('ownerRole' in st.def, false);
  assert.strictEqual('ownerRole' in it.def, false);
  assert.strictEqual(it.access, undefined, 'no performers element unless given (the builder refuses to save such a field)');
});

test('a stage has no list of its own: newStage ignores props.access', () => {
  const st = T.newStage({ title: 'א', access: { responsible: [{ kind: 'position', id: 'qa' }] } }, DANA, T0);
  assert.strictEqual(st.access, undefined);
  assert.strictEqual('access' in st.def, false);
});

test('newItem turns props.access into its own rev-1 performers element, never part of def; display-only fields take none', () => {
  const it = T.newItem('approval', { label: 'x', access: { performers: ['dba'] } }, DANA, T0);
  assert.deepStrictEqual([it.access.rev, it.access.performers, it.access.by], [1, ['dba'], DANA]);
  assert.strictEqual('access' in it.def, false);
  assert.strictEqual(T.newItem('task', { label: 'y', access: { performers: 'all' } }, DANA, T0).access.performers, 'all');
  assert.strictEqual(T.newItem('heading', { label: 'h', access: { performers: 'all' } }, DANA, T0).access, undefined);
});

test('cloneTemplate carries the performers of every field to the copy as fresh elements and never a stage list', () => {
  const src = D.buildDefaultTemplates(T0).find((t) => t.doc.id === 'tpl_default_hotfix').doc;
  src.stages[0].access = E.newElement({ responsible: [{ kind: 'position', id: 'dev' }] }, DANA, T0); // a stray legacy stage list
  const copy = T.cloneTemplate(src, DANA, T1);
  copy.stages.forEach((s, i) => {
    assert.strictEqual(s.access, undefined, 'stage ' + i);
    s.items.forEach((it, j) => {
      const was = src.stages[i].items[j];
      assert.deepStrictEqual(it.access.performers, was.access.performers);
      assert.deepStrictEqual([it.access.rev, it.access.at], [1, T1]);
    });
  });
  assert.deepStrictEqual(copy.stages[1].items[2].access.performers, ['qa']);
  assert.notStrictEqual(copy.stages[1].items[2].access.performers, src.stages[1].items[2].access.performers, 'a copy, not a shared array');
});

test('activeVersionCounts: versions per source template, counting only active ones (not released or cancelled) and ignoring versions without an origin template', () => {
  const doc = (tpl, status) => ({ origin: tpl ? { templateId: tpl } : undefined, meta: { status: { value: status } } });
  const counts = T.activeVersionCounts([doc('tpl_a', 'development'), doc('tpl_a', 'planning'), doc('tpl_a', 'released'), doc('tpl_b', 'cancelled'), doc('tpl_b', 'testing'), doc(null, 'development'), doc('tpl_c', 'on_hold')]);
  assert.deepStrictEqual(counts, { tpl_a: 2, tpl_b: 1, tpl_c: 1 });
  assert.deepStrictEqual(T.activeVersionCounts([]), {});
  assert.deepStrictEqual(T.activeVersionCounts(undefined), {});
});
