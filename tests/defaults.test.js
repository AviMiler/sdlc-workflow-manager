// Tests for js/model/defaults.js: the three default templates (DEFAULT_TEMPLATES.md) and their install-if-absent behaviour.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const D = require('../js/model/defaults.js');
const TEAM = require('../js/core/team.js');
const F = require('../js/model/fieldTypes.js');
const SCH = require('../js/core/schema.js');
const ids = require('../js/core/ids.js');
const { createStorage } = require('../js/core/storage.js');
const { createFakeFs } = require('./helpers/fakeFs.js');

const NOW = '2026-11-30T10:00:00.000Z';
const byId = (id) => D.buildDefaultTemplates(NOW).find((t) => t.doc.id === id).doc;
const stageTitles = (doc) => doc.stages.map((s) => s.def.title);
const find = (doc, label) => {
  for (const s of doc.stages) for (const i of s.items) if (i.def.label === label) return i;
  return null;
};

test('three templates with the fixed ids, at templates/<id>.json, rev 1, valid shape', () => {
  const list = D.buildDefaultTemplates(NOW);
  assert.deepStrictEqual(list.map((t) => t.doc.id), ['tpl_default_regular', 'tpl_default_hotfix', 'tpl_default_emergency']);
  list.forEach((t) => {
    assert.strictEqual(t.path, 'templates/' + t.doc.id + '.json');
    assert.strictEqual(t.doc.rev, 1);
    assert.strictEqual(t.doc.schemaVersion, 3);
    assert.deepStrictEqual(SCH.validateShape('template', t.doc), { ok: true, errors: [] });
  });
});

test('template defs carry name, versionType, and rules warn + note-on-override', () => {
  assert.strictEqual(byId('tpl_default_regular').def.versionType, 'minor');
  assert.strictEqual(byId('tpl_default_hotfix').def.versionType, 'hotfix');
  assert.strictEqual(byId('tpl_default_emergency').def.versionType, 'emergency');
  ['tpl_default_regular', 'tpl_default_hotfix', 'tpl_default_emergency'].forEach((id) => {
    const d = byId(id);
    assert.ok(d.def.name.length > 0);
    assert.strictEqual(d.def.hidden, false);
    assert.strictEqual(d.rules.releaseGate, 'warn');
    assert.strictEqual(d.rules.requireNoteOnOverride, true);
  });
});

test('regular template: 10 stages with the documented titles and field counts', () => {
  const d = byId('tpl_default_regular');
  assert.strictEqual(d.stages.length, 10);
  assert.deepStrictEqual(d.stages.map((s) => s.items.length), [5, 6, 6, 4, 5, 4, 4, 4, 5, 4]);
  assert.strictEqual(stageTitles(d)[0], 'תכנון ופתיחה');
  assert.strictEqual(stageTitles(d)[4], 'DBA');
  assert.strictEqual(stageTitles(d)[9], 'אחרי שחרור');
});

test('hotfix has 6 stages and emergency 3, with the documented field counts', () => {
  assert.deepStrictEqual(byId('tpl_default_hotfix').stages.map((s) => s.items.length), [5, 3, 3, 3, 5, 2]);
  assert.deepStrictEqual(byId('tpl_default_emergency').stages.map((s) => s.items.length), [3, 3, 4]);
});

test('every stage depends on the previous stage in warn mode; the first has no dependency', () => {
  ['tpl_default_regular', 'tpl_default_hotfix', 'tpl_default_emergency'].forEach((id) => {
    const d = byId(id);
    assert.deepStrictEqual(d.stages[0].def.dependsOn, []);
    for (let i = 1; i < d.stages.length; i++) {
      assert.deepStrictEqual(d.stages[i].def.dependsOn, [{ stageId: d.stages[i - 1].id, mode: 'warn' }]);
    }
  });
});

test('ids are valid, unique within a template, and identical on every build', () => {
  const a = D.buildDefaultTemplates(NOW);
  const b = D.buildDefaultTemplates('2030-01-01T00:00:00.000Z');
  a.forEach((t, k) => {
    const seen = new Set();
    t.doc.stages.forEach((s) => {
      assert.ok(ids.isId(s.id, 'stg'), s.id);
      s.items.forEach((i) => { assert.ok(ids.isId(i.id, 'itm'), i.id); seen.add(i.id); });
      seen.add(s.id);
    });
    assert.strictEqual(seen.size, t.doc.stages.length + t.doc.stages.reduce((n, s) => n + s.items.length, 0));
    assert.deepStrictEqual(t.doc.stages.map((s) => s.id), b[k].doc.stages.map((s) => s.id));
  });
});

test('stage and field orders ascend; every field def is valid and has no value', () => {
  D.buildDefaultTemplates(NOW).forEach((t) => {
    const orders = t.doc.stages.map((s) => s.def.order);
    assert.deepStrictEqual(orders.slice().sort((x, y) => x - y), orders);
    t.doc.stages.forEach((s) => s.items.forEach((i) => {
      assert.strictEqual(F.validateDef(i.def).ok, true, i.def.label);
      assert.strictEqual(i.value, undefined);
      assert.strictEqual(i.def.hidden, false);
    }));
  });
});

test('regular template fields match the spec table (type, requirement, NA, role, config)', () => {
  const d = byId('tpl_default_regular');
  const cr = find(d, 'Code Review הושלם').def;
  assert.deepStrictEqual([cr.type, cr.requirement, cr.allowNA], ['task', 'block', false]);
  assert.deepStrictEqual(find(d, 'Code Review הושלם').access.performers, ['dev'], 'the stage role is the field performer');
  assert.strictEqual('ownerRole' in cr, false, 'no ownerRole is written any more');
  const unit = find(d, 'בדיקות יחידה עוברות').def;
  assert.deepStrictEqual([unit.type, unit.requirement, unit.allowNA], ['task', 'warn', true]);
  const freeze = find(d, 'Code Freeze').def;
  assert.deepStrictEqual([freeze.type, freeze.requirement, freeze.dueOffsetDays], ['date', 'warn', -14]);
  const bugs = find(d, 'באגים קריטיים פתוחים').def;
  assert.deepStrictEqual([bugs.type, bugs.requirement, bugs.config.mustEqual], ['number', 'block', 0]);
  assert.strictEqual(find(d, 'באגים פתוחים (סה"כ)').def.requirement, 'optional');
  const qa = find(d, 'אישור QA').def;
  assert.deepStrictEqual([qa.type, qa.requirement, qa.config], ['approval', 'block', { requireCommentOnReject: true }]);
  assert.deepStrictEqual(find(d, 'אישור QA').access.performers, ['qa']);
  const auto = find(d, 'תוצאות בדיקות אוטומטיות').def;
  assert.deepStrictEqual([auto.type, auto.allowNA, auto.config.maxFailed], ['testResults', true, 0]);
  const gng = find(d, 'החלטת Go/No-Go').def;
  assert.deepStrictEqual([gng.type, gng.requirement, gng.config], ['gonogo', 'block', { rule: 'all' }]);
  assert.deepStrictEqual(find(d, 'החלטת Go/No-Go').access.performers, ['qa', 'dba', 'noc']);
  const smoke = find(d, 'בדיקות Smoke בייצור').def;
  assert.strictEqual(smoke.type, 'checklist');
  assert.deepStrictEqual(smoke.config.entries.map((e) => e.label), ['כניסה למערכת', 'תהליך מרכזי', 'ממשקים', 'לוגים']);
  smoke.config.entries.forEach((e) => assert.ok(ids.isId(e.id, 'ent')));
  assert.strictEqual(find(d, 'אחראי פיתוח').def.config.role, 'dev');
  assert.strictEqual(find(d, 'אחראי QA').def.config.role, 'qa');
});

test('select fields have options with opt_ ids; the DB-changes question allows NA and explains itself', () => {
  const d = byId('tpl_default_regular');
  ['יש שינויי DB בגירסה?', 'הערכת סיכון', 'נדרש Rollback?'].forEach((label) => {
    const f = find(d, label).def;
    assert.strictEqual(f.type, 'select');
    assert.ok(f.config.options.length >= 2, label);
    f.config.options.forEach((o) => assert.match(o.id, /^opt_[a-z0-9]{8}$/));
  });
  assert.deepStrictEqual(find(d, 'הערכת סיכון').def.config.options.map((o) => o.label), ['נמוך', 'בינוני', 'גבוה']);
  const db = find(d, 'יש שינויי DB בגירסה?').def;
  assert.strictEqual(db.allowNA, true);
  assert.ok(db.help.length > 0);
  const hot = find(byId('tpl_default_hotfix'), 'יש שינויי DB?').def;
  assert.strictEqual(hot.allowNA, true);
  assert.ok(hot.help.length > 0);
});

test('hotfix and emergency follow their tables', () => {
  const h = byId('tpl_default_hotfix');
  assert.strictEqual(find(h, 'תיאור התיקון').def.type, 'textarea');
  assert.strictEqual(find(h, 'רגרסיה מצומצמת').def.allowNA, true);
  assert.deepStrictEqual(find(h, 'Go/No-Go').access.performers, ['qa', 'noc']);
  assert.strictEqual(find(h, 'אישור CAB').def.requirement, 'warn');
  const e = byId('tpl_default_emergency');
  const retro = find(e, 'בקשת שינוי רטרואקטיבית').def;
  assert.deepStrictEqual([retro.type, retro.requirement, retro.dueOffsetDays], ['link', 'warn', 2]);
  assert.strictEqual(find(e, 'מי אישר טלפונית').def.type, 'person');
  assert.strictEqual(find(e, 'Smoke').def.requirement, 'warn');
  assert.strictEqual(find(e, 'תחקיר').def.requirement, 'optional');
});

test('installDefaults writes the three templates on an empty folder and nothing on the second run', async () => {
  const fs = createFakeFs();
  const store = createStorage(fs);
  const first = await D.installDefaults(store, NOW);
  assert.deepStrictEqual(first.created.sort(), ['tpl_default_emergency', 'tpl_default_hotfix', 'tpl_default_regular']);
  assert.strictEqual(fs.writeCount, 3);
  const second = await D.installDefaults(store, NOW);
  assert.deepStrictEqual(second.created, []);
  assert.strictEqual(second.existing.length, 3);
  assert.strictEqual(fs.writeCount, 3);
});

test('installDefaults never overwrites an edited or corrupt template', async () => {
  const fs = createFakeFs();
  fs.put('templates/tpl_default_regular.json', '{"edited by someone"');
  fs.put('templates/tpl_default_hotfix.json', JSON.stringify({ schemaVersion: 1, id: 'tpl_default_hotfix', rev: 9, def: {}, rules: {}, stages: [] }));
  const res = await D.installDefaults(createStorage(fs), NOW);
  assert.deepStrictEqual(res.created, ['tpl_default_emergency']);
  assert.strictEqual(fs.files.get('templates/tpl_default_regular.json').text, '{"edited by someone"');
  assert.strictEqual(fs.peek('templates/tpl_default_hotfix.json').rev, 9);
});

test('every value field of every default template has valid performers; display-only fields and stages carry none', () => {
  D.buildDefaultTemplates(NOW).forEach((t) => {
    assert.deepStrictEqual(TEAM.itemsWithoutPerformers(t.doc), [], t.doc.id);
    t.doc.stages.forEach((s) => {
      assert.strictEqual(s.access, undefined, 'stage ' + s.def.title);
      s.items.forEach((i) => assert.strictEqual(F.isDisplayOnly(i.def.type), i.access === undefined, i.def.label));
    });
  });
});

test('performers: a field with no role anywhere is for every version member; an explicit role wins over the stage role; approvals and go/no-go use their positions', () => {
  const d = byId('tpl_default_regular');
  assert.strictEqual(find(d, 'קישור Epic / Jira').access.performers, 'all', 'the stage has no role');
  assert.strictEqual(find(d, 'NOC עודכן על השחרור').access.performers, 'all', 'role: null');
  assert.strictEqual(find(d, 'הערכת סיכון').access.performers, 'all', 'role: null in a stage with a role');
  assert.deepStrictEqual(find(d, 'בדיקות עומס / ביצועים').access.performers, ['qa'], 'a field role beats the stage role (security)');
  assert.deepStrictEqual(find(d, 'סריקת אבטחה').access.performers, ['security']);
  assert.deepStrictEqual(find(d, 'אישור אבטחת מידע').access.performers, ['security']);
});

test('no default approval is of kind "all" (the kind is chosen in the builder); no default go/no-go or approval takes "all members"', () => {
  D.buildDefaultTemplates(NOW).forEach((t) => t.doc.stages.forEach((s) => s.items.forEach((i) => {
    if (i.def.type === 'approval') assert.notStrictEqual(i.def.config.approvalMode, 'all', i.def.label);
    if (i.def.type === 'approval' || i.def.type === 'gonogo') assert.ok(Array.isArray(i.access.performers), i.def.label);
  })));
});
