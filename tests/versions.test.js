// Tests for js/model/versions.js: template -> version copy, file names, status change via gate, approval role checks, pull-from-template, dashboard summary.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const V = require('../js/model/versions.js');
const D = require('../js/model/defaults.js');
const T = require('../js/model/templates.js');
const SCH = require('../js/core/schema.js');
const S = require('../js/core/session.js');
const E = require('../js/core/elements.js');
const P = require('../js/core/paths.js');
const ids = require('../js/core/ids.js');
const { DANA, YOSI, T0, T1, T2 } = require('./helpers/fixtures.js');

const NOW = '2026-12-01T12:00:00.000Z';
const META = { name: 'גבייה 4.2', versionNumber: '4.2.0', productId: 'prd_a1b2c3d4', plannedRelease: '2026-12-20', releaseManager: DANA.id, jiraLink: 'https://jira/EPIC-1', notes: '' };
const regular = () => D.buildDefaultTemplates(T0).find((t) => t.doc.id === 'tpl_default_regular').doc;
const emergency = () => D.buildDefaultTemplates(T0).find((t) => t.doc.id === 'tpl_default_emergency').doc;
const make = (tpl, meta) => V.createVersionFromTemplate(tpl || regular(), Object.assign({}, META, meta || {}), DANA, T1);
const label = (doc, text) => { for (const s of doc.stages) for (const i of s.items) if (i.def.label === text) return i; return null; };
const open = (doc, actor) => S.createSession(doc, { actor: actor || DANA, now: () => T2 });

test('createVersionFromTemplate: valid shape, ver_ id, origin, meta elements at rev 1 by the creator', () => {
  const tpl = regular();
  const v = make(tpl);
  assert.deepStrictEqual(SCH.validateShape('version', v), { ok: true, errors: [] });
  assert.ok(ids.isId(v.id, 'ver'));
  assert.strictEqual(v.schemaVersion, 1);
  assert.deepStrictEqual(v.origin, { templateId: 'tpl_default_regular', templateRev: 1, createdAt: T1, createdBy: DANA });
  assert.strictEqual(v.meta.name.value, 'גבייה 4.2');
  assert.strictEqual(v.meta.status.value, 'planning');
  assert.strictEqual(v.meta.versionType.value, 'minor');
  assert.strictEqual(v.meta.plannedRelease.value, '2026-12-20');
  Object.keys(v.meta).forEach((k) => { assert.strictEqual(v.meta[k].rev, 1); assert.deepStrictEqual(v.meta[k].by, DANA); });
  assert.deepStrictEqual(Object.keys(v.meta).sort(), ['jiraLink', 'name', 'notes', 'plannedRelease', 'productId', 'releaseManager', 'status', 'versionNumber', 'versionType']);
});

test('createVersionFromTemplate copies stages, fields and rules with origin links and fresh elements', () => {
  const tpl = regular();
  const v = make(tpl);
  assert.deepStrictEqual(E.contentOf(v.rules), E.contentOf(tpl.rules));
  assert.strictEqual(v.rules.rev, 1);
  assert.strictEqual(v.stages.length, tpl.stages.length);
  v.stages.forEach((s, i) => {
    assert.strictEqual(s.id, tpl.stages[i].id);
    assert.deepStrictEqual(s.origin, { templateStageId: tpl.stages[i].id });
    assert.deepStrictEqual(E.contentOf(s.def), E.contentOf(tpl.stages[i].def));
    assert.strictEqual(s.def.rev, 1);
    s.items.forEach((it, j) => {
      assert.deepStrictEqual(it.origin, { templateItemId: tpl.stages[i].items[j].id });
      assert.deepStrictEqual(E.contentOf(it.def), E.contentOf(tpl.stages[i].items[j].def));
      assert.deepStrictEqual(E.contentOf(it.value).data, {});
      assert.strictEqual(it.value.rev, 1);
    });
  });
});

test('the version is a deep copy: editing it never touches the template object', () => {
  const tpl = regular();
  const before = JSON.stringify(tpl);
  const v = make(tpl);
  v.stages[0].def.title = 'changed';
  v.stages[0].items[0].def.config.x = 1;
  assert.strictEqual(JSON.stringify(tpl), before);
});

test('dueDate is computed from dueOffsetDays and the planned release; null otherwise', () => {
  const v = make();
  assert.strictEqual(label(v, 'Code Freeze').value.dueDate, '2026-12-06');
  assert.strictEqual(label(v, 'Branch').value.dueDate, null);
  assert.strictEqual(label(make(regular(), { plannedRelease: '' }), 'Code Freeze').value.dueDate, null);
  assert.strictEqual(label(make(emergency(), { plannedRelease: '2026-12-10' }), 'בקשת שינוי רטרואקטיבית').value.dueDate, '2026-12-12');
});

test('createdBy keeps only id and name even if the actor object carries more', () => {
  const rich = Object.assign({ nationalId: '123456782', roles: ['qa'] }, DANA);
  const v = V.createVersionFromTemplate(regular(), META, rich, T1);
  assert.deepStrictEqual(v.origin.createdBy, DANA);
  assert.strictEqual(JSON.stringify(v).indexOf('123456782'), -1);
});

test('display-only fields in a template get no value element in the version', () => {
  const tpl = regular();
  tpl.stages[0].items.push(T.newItem('heading', { label: 'כותרת', order: 99 }, DANA, T0));
  const v = make(tpl);
  assert.strictEqual(label(v, 'כותרת').value, undefined);
});

test('versionFileName is <productId>__<versionNumber>__<rand4>.json with illegal characters replaced', () => {
  assert.match(V.versionFileName('prd_a1b2c3d4', '4.2.0'), /^prd_a1b2c3d4__4\.2\.0__[a-z0-9]{4}\.json$/);
  assert.strictEqual(V.versionFileName('prd_a1b2c3d4', '4/2:0 "x"', () => 0), 'prd_a1b2c3d4__4_2_0__x___0000.json');
  assert.ok(V.versionFileName('p', 'v', () => 0).endsWith('__0000.json'));
});

test('findDuplicate returns the existing file with the same product and number', () => {
  const a = make();
  const entries = [{ file: 'a.json', state: 'ok', doc: a }, { file: 'b.json', state: 'corrupt' }];
  assert.strictEqual(V.findDuplicate(entries, 'prd_a1b2c3d4', '4.2.0'), 'a.json');
  assert.strictEqual(V.findDuplicate(entries, 'prd_a1b2c3d4', '9.9.9'), null);
  assert.strictEqual(V.findDuplicate(entries, 'prd_other000', '4.2.0'), null);
});

test('isActive is false only for released and cancelled', () => {
  const v = make();
  assert.strictEqual(V.isActive(v), true);
  v.meta.status = E.applyChange(v.meta.status, { value: 'released' }, DANA, T1, '');
  assert.strictEqual(V.isActive(v), false);
});

test('changeStatus to released is blocked by an enforcing gate and allowed once the block fields are fixed', () => {
  const s = open(make());
  s.patch('rules', { releaseGate: 'enforce' });
  const r = V.changeStatus(s, 'released', {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.reason, 'blocked');
  assert.ok(r.gate.blockers.length > 0);
  assert.strictEqual(s.get('meta.status').value, 'planning');
  s.working.stages.forEach((st) => st.items.filter((i) => i.def.requirement === 'block').forEach((i) => {
    s.patch('item:' + i.id + '.def', { requirement: 'optional' });
  }));
  const r2 = V.changeStatus(s, 'released', {});
  assert.strictEqual(r2.reason, 'confirm');
  const r3 = V.changeStatus(s, 'released', { confirmed: true });
  assert.strictEqual(r3.ok, true);
  assert.strictEqual(s.get('meta.status').value, 'released');
});

test('changeStatus to any other status is never gated', () => {
  const s = open(make());
  s.patch('rules', { releaseGate: 'enforce' });
  assert.strictEqual(V.changeStatus(s, 'testing', {}).ok, true);
});

test('approval: a user without the role cannot decide, with the role can; reject needs a comment', () => {
  const s = open(make());
  const qa = label(s.working, 'אישור QA');
  const noRole = { id: YOSI.id, name: YOSI.name, roles: ['dev'] };
  const withRole = { id: YOSI.id, name: YOSI.name, roles: ['qa'] };
  assert.deepStrictEqual(V.applyDecision(s, qa.id, noRole, { decision: 'approved' }), { ok: false, reason: 'role' });
  assert.strictEqual(s.isDirty(), false);
  assert.deepStrictEqual(V.applyDecision(s, qa.id, withRole, { decision: 'rejected', comment: ' ' }), { ok: false, reason: 'comment' });
  assert.strictEqual(V.applyDecision(s, qa.id, withRole, { decision: 'approved', comment: 'ok' }).ok, true);
  assert.deepStrictEqual(s.get('item:' + qa.id + '.value').data, { decision: 'approved', comment: 'ok' });
  assert.strictEqual(s.dirty['item:' + qa.id + '.value'].baseRev, 1);
});

test('go/no-go: each role votes only its own entry, stored as a separate element', () => {
  const s = open(make());
  const g = label(s.working, 'החלטת Go/No-Go');
  const qaUser = { id: YOSI.id, name: YOSI.name, roles: ['qa'] };
  assert.deepStrictEqual(V.applyDecision(s, g.id, qaUser, { entryKey: 'dba', vote: 'go' }), { ok: false, reason: 'role' });
  assert.deepStrictEqual(V.applyDecision(s, g.id, qaUser, { entryKey: 'noc' , vote: 'go' }), { ok: false, reason: 'role' });
  assert.strictEqual(V.applyDecision(s, g.id, qaUser, { entryKey: 'qa', vote: 'go', comment: '' }).ok, true);
  assert.deepStrictEqual(s.dirtyPaths(), ['item:' + g.id + '.value.entries.qa']);
  assert.strictEqual(s.get('item:' + g.id + '.value.entries.qa').data.vote, 'go');
});

test('applyDecision rejects non-decision fields', () => {
  const s = open(make());
  const t = label(s.working, 'Code Review הושלם');
  assert.strictEqual(V.applyDecision(s, t.id, { id: 'u', name: 'u', roles: [] }, { decision: 'approved' }).ok, false);
  assert.strictEqual(V.applyDecision(s, 'itm_nonexist', { id: 'u', name: 'u', roles: [] }, {}).reason, 'unknown');
});

/** Template with changes made after the version was created. */
function evolvedTemplate() {
  const tpl = regular();
  const newStage = T.newStage({ title: 'שלב חדש בתבנית', order: 110 }, DANA, T1);
  newStage.items.push(T.newItem('task', { label: 'חדש א', order: 10, requirement: 'warn', dueOffsetDays: -3 }, DANA, T1), T.newItem('text', { label: 'חדש ב', order: 20 }, DANA, T1));
  tpl.stages.push(newStage);
  const devStage = tpl.stages[1];
  const added = T.newItem('link', { label: 'שדה חדש בפיתוח', order: 70, requirement: 'warn' }, DANA, T1);
  devStage.items.push(added);
  const hiddenOne = T.newItem('task', { label: 'מוסתר בתבנית', order: 80, hidden: true }, DANA, T1);
  devStage.items.push(hiddenOne);
  tpl.rev = 2;
  return { tpl, newStage, added, hiddenOne, devStage };
}

test('pullDiff lists only what is new in the template: new stages with their fields, new fields in known stages', () => {
  const v = make();
  const { tpl, newStage, added } = evolvedTemplate();
  const d = V.pullDiff(v, tpl);
  assert.deepStrictEqual(d.stages.map((x) => x.stage.id), [newStage.id]);
  assert.deepStrictEqual(d.stages[0].items.map((i) => i.def.label), ['חדש א', 'חדש ב']);
  assert.deepStrictEqual(d.items.map((x) => [x.item.id, x.versionStageId]), [[added.id, tpl.stages[1].id]]);
  assert.strictEqual(d.isEmpty, false);
});

test('pullDiff is empty for an unchanged template and ignores things hidden in the version', () => {
  const v = make();
  assert.strictEqual(V.pullDiff(v, regular()).isEmpty, true);
  const s = open(v);
  s.patch('stage:' + v.stages[0].id + '.def', { hidden: true });
  s.patch('item:' + v.stages[1].items[0].id + '.def', { hidden: true });
  assert.strictEqual(V.pullDiff(s.working, regular()).isEmpty, true);
});

test('pullDiff does not offer version-only additions as differences and includes template-hidden items only on request', () => {
  const v = make();
  const s = open(v);
  const extra = T.newItem('task', { label: 'רק בגירסה', order: 5 }, DANA, T2, { withValue: true });
  s.addItem(v.stages[0].id, extra);
  const { tpl, hiddenOne } = evolvedTemplate();
  const d = V.pullDiff(s.working, tpl);
  assert.ok(!d.items.some((x) => x.item.id === extra.id));
  assert.ok(!d.items.some((x) => x.item.id === hiddenOne.id));
  assert.ok(V.pullDiff(s.working, tpl, { includeHidden: true }).items.some((x) => x.item.id === hiddenOne.id));
});

test('applyPull adds only the selected items and leaves every existing element untouched', () => {
  const v = make();
  const s0 = open(v);
  const cr = label(s0.working, 'Code Review הושלם');
  s0.patch('item:' + cr.id + '.value', { data: { done: true } });
  s0.patch('meta.status', { value: 'development' });
  s0.accept(E.deepClone(s0.working));
  const base = E.deepClone(s0.working);
  const { tpl, added, newStage } = evolvedTemplate();
  const res = V.applyPull(s0, tpl, { stageIds: [], itemIds: [added.id] }, DANA, T2);
  assert.deepStrictEqual(res.addedItems, [added.id]);
  assert.deepStrictEqual(res.addedStages, []);
  assert.strictEqual(P.findItem(s0.working, added.id).stage.id, tpl.stages[1].id);
  assert.strictEqual(P.findStage(s0.working, newStage.id), null);
  const added1 = P.findItem(s0.working, added.id).item;
  assert.deepStrictEqual(added1.origin, { templateItemId: added.id });
  assert.strictEqual(added1.def.rev, 1);
  assert.strictEqual(added1.value.rev, 1);
  const after = E.deepClone(s0.working);
  P.findItem(after, added.id).stage.items.pop();
  assert.deepStrictEqual(after, base);
  assert.deepStrictEqual(s0.dirtyPaths(), ['item:' + added.id]);
});

test('applyPull of a whole new stage brings its fields (dueDate computed) and records origin links', () => {
  const s = open(make());
  const { tpl, newStage } = evolvedTemplate();
  const res = V.applyPull(s, tpl, { stageIds: [newStage.id] }, DANA, T2);
  assert.deepStrictEqual(res.addedStages, [newStage.id]);
  assert.strictEqual(res.addedItems.length, 2);
  const st = P.findStage(s.working, newStage.id);
  assert.deepStrictEqual(st.origin, { templateStageId: newStage.id });
  assert.strictEqual(st.items.length, 2);
  assert.strictEqual(st.items[0].value.dueDate, '2026-12-17');
  assert.strictEqual(V.pullDiff(s.working, tpl).stages.length, 0);
});

test('applyPull skips an item whose new stage was not selected, and honours explicit item selection inside a selected stage', () => {
  const s = open(make());
  const { tpl, newStage } = evolvedTemplate();
  const [a, b] = newStage.items;
  const r1 = V.applyPull(s, tpl, { stageIds: [], itemIds: [a.id] }, DANA, T2);
  assert.deepStrictEqual(r1.skipped, [{ id: a.id, reason: 'stage-not-selected' }]);
  assert.strictEqual(s.isDirty(), false);
  const r2 = V.applyPull(s, tpl, { stageIds: [newStage.id], itemIds: [b.id] }, DANA, T2);
  assert.deepStrictEqual(r2.addedItems, [b.id]);
  assert.strictEqual(P.findStage(s.working, newStage.id).items.length, 1);
});

test('summarize builds the dashboard row with names, progress, stage states and alerts', () => {
  const v = make();
  const s = open(v);
  s.patch('item:' + label(s.working, 'Code Freeze').id + '.value', { dueDate: '2026-11-01' });
  s.patch('item:' + label(s.working, 'Code Review הושלם').id + '.value', { data: { done: true } });
  const row = V.summarize(s.working, { productName: () => 'גבייה', userName: () => 'דנה' }, NOW);
  assert.deepStrictEqual(
    { productName: row.productName, name: row.name, versionNumber: row.versionNumber, versionType: row.versionType, status: row.status, plannedRelease: row.plannedRelease, releaseManagerName: row.releaseManagerName },
    { productName: 'גבייה', name: 'גבייה 4.2', versionNumber: '4.2.0', versionType: 'minor', status: 'planning', plannedRelease: '2026-12-20', releaseManagerName: 'דנה' }
  );
  assert.strictEqual(row.stageStates.length, 10);
  assert.strictEqual(row.stageStates[1].state, 'in_progress');
  assert.ok(row.progressPercent > 0);
  assert.deepStrictEqual(row.alerts, ['שדה באיחור']);
  assert.strictEqual(row.id, v.id);
});

test('a new version starts with an empty linkedScreens map and the schema accepts it', () => {
  const v = make();
  assert.deepStrictEqual(v.linkedScreens, {});
  assert.deepStrictEqual(SCH.validateShape('version', v), { ok: true, errors: [] });
});

test('an embed field is copied from the template with its default url and no value element', () => {
  const tpl = regular();
  const stage0 = tpl.stages[0];
  stage0.items.push(T.newItem('embed', { label: 'מסך הבדיקות', config: { url: 'https://qa.example/run' } }, DANA, T0));
  const v = make(tpl);
  const copy = label(v, 'מסך הבדיקות');
  assert.strictEqual(copy.def.config.url, 'https://qa.example/run');
  assert.strictEqual(copy.value, undefined);
});

test('templates never carry linkedScreens, and pulling from a template leaves a version\'s linkedScreens alone', () => {
  const tpl = regular();
  assert.strictEqual(tpl.linkedScreens, undefined);
  assert.strictEqual(T.newTemplate({ name: 'x', description: '', versionType: 'major' }, DANA, T0).linkedScreens, undefined);
  assert.strictEqual(T.cloneTemplate(tpl, DANA, T1).linkedScreens, undefined);
  const s0 = open(make());
  P.setAt(s0.working, 'screen:scr_aaaaaaaa', E.newElement({ hidden: false, order: 10, name: 'x', url: 'https://a.b' }, DANA, T0));
  const before = JSON.stringify(s0.working.linkedScreens);
  const { tpl: evolved, added } = evolvedTemplate();
  V.applyPull(s0, evolved, { stageIds: [], itemIds: [added.id] }, DANA, T2);
  assert.strictEqual(JSON.stringify(s0.working.linkedScreens), before);
});
