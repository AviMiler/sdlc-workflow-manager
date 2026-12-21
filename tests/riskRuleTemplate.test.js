// Tests for the per-template risk rule (SPEC §6, DATA_MODEL §5): the template model (riskRuleOf, riskRuleIndex, clone), the `riskRule` path through session and merge, the conflict label, and the real server's authorizer through the API (template.edit, forbidden-content).
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const T = require('../js/model/templates.js');
const C = require('../js/model/compute.js');
const V = require('../js/model/versions.js');
const P = require('../js/core/paths.js');
const S = require('../js/core/session.js');
const M = require('../js/core/merge.js');
const E = require('../js/core/elements.js');
const FMT = require('../js/ui/format.js');
const { createDataFolder } = require('./helpers/dataFolder.js');
const { createServerStore } = require('./helpers/serverFetch.js');
const { el, makePerms, makeUsers, DANA, T0 } = require('./helpers/permFixtures.js');

const NOW = '2026-12-17T10:00:00.000Z';
const RULE = { blocked: false, soonRules: [{ stage: 'last', days: 21 }, { stage: 'tpl_stage_qa', days: 3 }] };
const OLD_SHAPE = { blocked: false, soon: true, soonDays: 21 };
const tpl = (rule, over) => Object.assign(T.newTemplate({ name: 'רגיל' }, DANA, T0, { id: 'tpl_rule0001' }), rule === undefined ? {} : { riskRule: el(rule) }, over || {});

// ---------- model ----------

test('a new template has no riskRule (missing = the default); riskRuleOf reads a valid rule and the WHOLE default otherwise', () => {
  const fresh = T.newTemplate({ name: 'x' }, DANA, T0);
  assert.strictEqual('riskRule' in fresh, false);
  assert.deepStrictEqual(T.riskRuleOf(fresh), C.DEFAULT_RISK_RULE);
  assert.deepStrictEqual(T.riskRuleOf(tpl(RULE)), RULE);
  [{ blocked: false }, { blocked: false, soonRules: [{ stage: 'last', days: 61 }] }, { blocked: 'no', soonRules: [{ stage: 'last', days: 7 }] }, { blocked: true, soonRules: [], x: 1 }, OLD_SHAPE, { blocked: true, soon: true, soonDays: 7 }, { blocked: true, soonRules: [{ stage: 'last', days: 7 }, { stage: 'last', days: 2 }] }].forEach((bad) => {
    assert.deepStrictEqual(T.riskRuleOf(tpl(bad)), C.DEFAULT_RISK_RULE, JSON.stringify(bad));
  });
  ['risk', null, [], 7].forEach((raw) => assert.deepStrictEqual(T.riskRuleOf(tpl(undefined, { riskRule: raw })), C.DEFAULT_RISK_RULE, JSON.stringify(raw)));
  assert.deepStrictEqual(T.riskRuleOf(null), C.DEFAULT_RISK_RULE);
  assert.deepStrictEqual(T.riskRuleOf(undefined), C.DEFAULT_RISK_RULE);
  const r = T.riskRuleOf(fresh);
  r.soonRules[0].days = 30;
  assert.strictEqual(T.riskRuleOf(fresh).soonRules[0].days, 7, 'a fresh object: the default is never shared');
});

test('riskRuleOf: a hidden template reads as the default whatever rule it carries', () => {
  const t = tpl(RULE);
  t.def = E.applyChange(t.def, Object.assign(E.contentOf(t.def), { hidden: true }), DANA, NOW, '');
  assert.deepStrictEqual(T.riskRuleOf(t), C.DEFAULT_RISK_RULE);
});

test('riskRuleIndex: one rule per readable template file named <id>.json; corrupt, newer-unreadable and misnamed files are left out (= the default for their versions)', () => {
  const a = tpl(RULE);
  const b = Object.assign(tpl({ blocked: true, soonRules: [] }), { id: 'tpl_rule0002' });
  const idx = T.riskRuleIndex([
    { file: 'tpl_rule0001.json', state: 'ok', doc: a },
    { file: 'tpl_rule0002.json', state: 'ok', doc: b },
    { file: 'tpl_bad00001.json', state: 'corrupt', error: 'x' },
    { file: 'tpl_other001.json', state: 'ok', doc: Object.assign(tpl(RULE), { id: 'tpl_rule0009' }) },
    null
  ]);
  assert.deepStrictEqual(idx, { tpl_rule0001: RULE, tpl_rule0002: { blocked: true, soonRules: [] } });
  assert.deepStrictEqual(T.riskRuleIndex(undefined), {});
});

test('cloneTemplate copies a valid riskRule as a fresh rev-1 element, and drops an invalid one (it reads as the default anyway)', () => {
  const src = tpl(RULE);
  src.riskRule = E.applyChange(src.riskRule, { blocked: true, soonRules: [{ stage: 'last', days: 3 }] }, DANA, NOW, 'tweak');
  const copy = T.cloneTemplate(src, DANA, NOW);
  assert.deepStrictEqual(E.contentOf(copy.riskRule), { blocked: true, soonRules: [{ stage: 'last', days: 3 }] });
  assert.strictEqual(copy.riskRule.rev, 1);
  assert.deepStrictEqual(copy.riskRule.history, []);
  assert.notStrictEqual(copy.riskRule, src.riskRule);
  assert.strictEqual('riskRule' in T.cloneTemplate(tpl({ blocked: true }), DANA, NOW), false);
  assert.strictEqual('riskRule' in T.cloneTemplate(tpl(OLD_SHAPE), DANA, NOW), false, 'the old 3-key shape is not carried on');
  assert.strictEqual('riskRule' in T.cloneTemplate(tpl(), DANA, NOW), false);
});

test('cloneTemplate points the rule at the copy own stage ids (last stays), and drops a rule whose stage the source no longer has', () => {
  const src = tpl({ blocked: false, soonRules: [{ stage: 'last', days: 5 }, { stage: 'stg_qa000001', days: 3 }, { stage: 'stg_gone0001', days: 2 }] });
  src.stages.push(T.newStage({ title: 'QA', order: 10 }, DANA, T0, { id: 'stg_qa000001' }));
  const copy = T.cloneTemplate(src, DANA, NOW);
  assert.deepStrictEqual(E.contentOf(copy.riskRule), { blocked: false, soonRules: [{ stage: 'last', days: 5 }, { stage: copy.stages[0].id, days: 3 }] });
  assert.notStrictEqual(copy.stages[0].id, 'stg_qa000001');
  assert.strictEqual(C.isRiskRule(E.contentOf(copy.riskRule)), true);
});

test('a version made from a template with a rule gets no copy of it (only rules is copied)', () => {
  const doc = V.createVersionFromTemplate(tpl(RULE), { name: 'v', versionNumber: '1', productId: 'prd_a1b2c3d4' }, DANA, NOW);
  assert.strictEqual('riskRule' in doc, false);
  assert.strictEqual('riskRule' in doc.rules, false);
  assert.strictEqual(doc.origin.templateId, 'tpl_rule0001', 'the live lookup key');
});

// ---------- path, session, merge, label ----------

test('the riskRule path: parse, get and set on the top-level element; a conflict label in Hebrew', () => {
  assert.deepStrictEqual(P.parsePath('riskRule'), { kind: 'riskRule', whole: false });
  const t = tpl(RULE);
  assert.strictEqual(P.getAt(t, 'riskRule'), t.riskRule);
  const next = el({ blocked: true, soonRules: [{ stage: 'last', days: 1 }] });
  assert.strictEqual(P.setAt(t, 'riskRule', next), true);
  assert.strictEqual(t.riskRule, next);
  assert.strictEqual(FMT.pathLabel(t, 'riskRule'), 'כלל סיכון');
});

test('session + merge: a rule set on a template without one becomes a new element; a later edit bumps its rev; a parallel change of the same rule conflicts', () => {
  const base = tpl();
  const s = S.createSession(base, { actor: DANA, now: () => NOW });
  s.set('riskRule', RULE);
  assert.deepStrictEqual(Object.keys(s.dirty), ['riskRule']);
  assert.strictEqual(s.dirty.riskRule.baseRev, null);
  const first = M.mergeDirty(E.deepClone(base), s.dirty, { actor: DANA, now: NOW });
  assert.deepStrictEqual(first.conflicts, []);
  assert.deepStrictEqual(E.contentOf(first.merged.riskRule), RULE);
  assert.strictEqual(first.merged.riskRule.rev, 1);
  assert.strictEqual(first.merged.rev, base.rev + 1, 'the template rev goes up');
  const s2 = S.createSession(first.merged, { actor: DANA, now: () => NOW });
  s2.patch('riskRule', { soonRules: [{ stage: 'last', days: 5 }] });
  const second = M.mergeDirty(E.deepClone(first.merged), s2.dirty, { actor: DANA, now: NOW });
  assert.deepStrictEqual(E.contentOf(second.merged.riskRule), { blocked: false, soonRules: [{ stage: 'last', days: 5 }] });
  assert.strictEqual(second.merged.riskRule.rev, 2);
  assert.strictEqual(second.merged.riskRule.history.length, 1);
  const other = { id: 'usr_other001', name: 'אחר' };
  const s3 = S.createSession(first.merged, { actor: other, now: () => NOW });
  s3.patch('riskRule', { blocked: true });
  const clash = M.mergeDirty(E.deepClone(second.merged), s3.dirty, { actor: other, now: NOW });
  assert.deepStrictEqual(clash.conflicts.map((c) => c.path), ['riskRule']);
});

// ---------- the server's authorizer (enforcement on), through the API ----------

const EDITOR = { id: 'usr_editor01', name: 'עורך תבניות' }; // template.edit
const PRODUCTS = { id: 'usr_prod0001', name: 'מנהל מערכות' }; // products.manage only
const CREATOR = { id: 'usr_creat001', name: 'יוצר' }; // template.create
const FILE = 'templates/tpl_rule0001.json';

async function world() {
  const fs = createDataFolder();
  fs.put('config/permissions.json', JSON.stringify(makePerms({
    roles: { tpl: ['template.view', 'template.edit'], prod: ['products.manage'], create: ['template.create'] },
    positionRoles: { tplpos: ['tpl'], prodpos: ['prod'], createpos: ['create'] }
  })));
  fs.put('config/users.json', JSON.stringify(makeUsers({ [EDITOR.id]: { positions: ['tplpos'] }, [PRODUCTS.id]: { positions: ['prodpos'] }, [CREATOR.id]: { positions: ['createpos'] } })));
  fs.put('config/settings.json', JSON.stringify({ schemaVersion: 2, products: el({ list: [] }), positions: el({ list: [] }), roles: el({ list: [] }), archiveAfterDays: 30, refreshSeconds: 30 }));
  fs.put(FILE, JSON.stringify(tpl()));
  return { fs, store: await createServerStore(fs) }; // each call acts as the actor it names
}
const disk = (w, p) => JSON.parse(w.fs.files.get(p).text);
const saveRule = (w, who, content) => {
  const base = disk(w, FILE);
  const dirty = {};
  M.markDirty(dirty, base, 'riskRule', content, '');
  return w.store.save(FILE, { base, dirty, actor: who });
};

test('storage: saving the template risk rule needs template.edit; products.manage alone is forbidden; an invalid rule is forbidden even with template.edit', async () => {
  const w = await world();
  assert.strictEqual((await saveRule(w, PRODUCTS, RULE)).status, 'forbidden', 'products.manage does not govern the rule any more');
  for (const bad of [{ blocked: true, soonRules: [{ stage: 'last', days: 61 }] }, { blocked: 'no', soonRules: [{ stage: 'last', days: 7 }] }, { blocked: true, soon: true }, { blocked: true, soon: true, soonDays: 7, extra: 1 }]) {
    assert.strictEqual((await saveRule(w, EDITOR, bad)).status, 'forbidden', JSON.stringify(bad));
  }
  assert.strictEqual('riskRule' in disk(w, FILE), false, 'nothing was written by the refused saves');
  assert.strictEqual((await saveRule(w, EDITOR, RULE)).status, 'saved');
  const saved = disk(w, FILE).riskRule;
  assert.deepStrictEqual(E.contentOf(saved), RULE);
  assert.strictEqual(saved.by.id, EDITOR.id);
});

test('storage: creating a template file with a valid rule needs template.create; with an invalid rule it is refused', async () => {
  const w = await world();
  const doc = (rule) => Object.assign(tpl(rule), { id: 'tpl_new00001' });
  assert.strictEqual((await w.store.createDocument('templates/tpl_new00001.json', doc({ blocked: true }), { actor: CREATOR })).status, 'forbidden');
  assert.strictEqual(w.fs.files.has('templates/tpl_new00001.json'), false);
  assert.strictEqual((await w.store.createDocument('templates/tpl_new00001.json', doc(RULE), { actor: CREATOR })).status, 'created');
});
