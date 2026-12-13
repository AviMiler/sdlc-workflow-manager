// Tests for js/model/settings.js: default settings document, product/role list edits, tunable parameters.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const ST = require('../js/model/settings.js');
const S = require('../js/core/session.js');

const SYS = { id: 'usr_sys00001', name: 'מערכת' };
const NOW = '2026-11-30T10:00:00.000Z';

/** Settings with the eight roles these tests were written against (a clean folder has none). */
function withRoles() {
  const d = ST.defaultSettings(SYS, NOW);
  d.roles.list = [['dev', 'פיתוח'], ['qa', 'QA'], ['dba', 'DBA'], ['noc', 'NOC'], ['security', 'אבטחת מידע'], ['cab', 'CAB'], ['docs', 'תיעוד'], ['support', 'תמיכה']].map(([id, name]) => ({ id, name }));
  return d;
}

test('defaultSettings matches DATA_MODEL §3: empty products, empty roles, 30/30', () => {
  const d = ST.defaultSettings(SYS, NOW);
  assert.strictEqual(d.schemaVersion, 1);
  assert.deepStrictEqual(d.products.list, []);
  assert.strictEqual(d.products.rev, 1);
  assert.deepStrictEqual(d.roles.list, []);
  assert.deepStrictEqual(ST.activeRoles(d), []);
  assert.strictEqual(d.archiveAfterDays, 30);
  assert.strictEqual(d.refreshSeconds, 30);
  assert.deepStrictEqual(d.roles.by, SYS);
});

test('addProduct returns new list content with a prd_ id and rejects blank or duplicate names', () => {
  const d = ST.defaultSettings(SYS, NOW);
  const r = ST.addProduct(d, ' מערכת גבייה ');
  assert.strictEqual(r.ok, true);
  assert.match(r.id, /^prd_[a-z0-9]{8}$/);
  assert.deepStrictEqual(r.content.list, [{ id: r.id, name: 'מערכת גבייה', hidden: false }]);
  assert.strictEqual(d.products.list.length, 0);
  assert.deepStrictEqual(ST.addProduct(d, '  '), { ok: false, error: 'name' });
  const s = S.createSession(d, { actor: SYS, now: () => NOW });
  s.set('products', r.content, '');
  assert.deepStrictEqual(ST.addProduct(s.working, 'מערכת גבייה'), { ok: false, error: 'duplicate' });
});

test('renameProduct and setProductHidden keep ids; hidden products leave activeProducts but keep their name', () => {
  let d = ST.defaultSettings(SYS, NOW);
  const a = ST.addProduct(d, 'A');
  d.products.list = a.content.list;
  const renamed = ST.renameProduct(d, a.id, 'B');
  assert.strictEqual(renamed.content.list[0].id, a.id);
  assert.strictEqual(renamed.content.list[0].name, 'B');
  const hid = ST.setProductHidden(d, a.id, true);
  d.products.list = hid.content.list;
  assert.deepStrictEqual(ST.activeProducts(d), []);
  assert.strictEqual(ST.productName(d, a.id), 'A');
  assert.strictEqual(ST.productName(d, 'prd_unknown1'), 'prd_unknown1');
  assert.strictEqual(ST.renameProduct(d, 'prd_unknown1', 'x').ok, false);
});

test('addRole needs a unique slug id and a name; roleName falls back to the id', () => {
  const d = withRoles();
  const r = ST.addRole(d, 'legal', 'משפטי');
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(r.content.list[r.content.list.length - 1], { id: 'legal', name: 'משפטי' });
  assert.deepStrictEqual(ST.addRole(d, 'dev', 'x'), { ok: false, error: 'duplicate' });
  assert.deepStrictEqual(ST.addRole(d, 'Bad Id', 'x'), { ok: false, error: 'id' });
  assert.deepStrictEqual(ST.addRole(d, 'ok_id', ' '), { ok: false, error: 'name' });
  assert.strictEqual(ST.roleName(d, 'qa'), 'QA');
  assert.strictEqual(ST.roleName(d, 'zzz'), 'zzz');
});

test('getArchiveAfterDays and getRefreshSeconds fall back to defaults on missing or bad values', () => {
  assert.strictEqual(ST.getArchiveAfterDays({ archiveAfterDays: 45 }), 45);
  assert.strictEqual(ST.getArchiveAfterDays({}), 30);
  assert.strictEqual(ST.getArchiveAfterDays({ archiveAfterDays: -2 }), 30);
  assert.strictEqual(ST.getRefreshSeconds({ refreshSeconds: 60 }), 60);
  assert.strictEqual(ST.getRefreshSeconds({ refreshSeconds: 'x' }), 30);
  assert.strictEqual(ST.getRefreshSeconds({ refreshSeconds: 1 }), 5);
});

test('scalar settings can be edited through a session', () => {
  const d = withRoles();
  const s = S.createSession(d, { actor: SYS, now: () => NOW });
  s.set('archiveAfterDays', 45);
  assert.strictEqual(s.working.archiveAfterDays, 45);
  assert.strictEqual(s.dirty.archiveAfterDays.newContent, 45);
});

test('renameRole and setRoleHidden keep the id; hidden roles leave activeRoles but keep their name for display', () => {
  const d = withRoles();
  const renamed = ST.renameRole(d, 'qa', ' בקרת איכות ');
  assert.strictEqual(renamed.ok, true);
  assert.deepStrictEqual(renamed.content.list.find((r) => r.id === 'qa'), { id: 'qa', name: 'בקרת איכות' });
  assert.strictEqual(renamed.content.list.length, 8);
  const hidden = ST.setRoleHidden(d, 'dba', true);
  const after = { roles: { list: hidden.content.list } };
  assert.strictEqual(ST.activeRoles(after).some((r) => r.id === 'dba'), false);
  assert.strictEqual(ST.activeRoles(after).length, 7);
  assert.strictEqual(ST.roleName(after, 'dba'), 'DBA');
  assert.strictEqual(ST.setRoleHidden({ roles: { list: hidden.content.list } }, 'dba', false).content.list.find((r) => r.id === 'dba').hidden, false);
});

test('renameRole rejects a blank name and an unknown role; the input document is not changed', () => {
  const d = withRoles();
  assert.deepStrictEqual(ST.renameRole(d, 'qa', '  '), { ok: false, error: 'name' });
  assert.deepStrictEqual(ST.renameRole(d, 'nope', 'x'), { ok: false, error: 'unknown' });
  assert.deepStrictEqual(ST.setRoleHidden(d, 'nope', true), { ok: false, error: 'unknown' });
  assert.strictEqual(d.roles.list.find((r) => r.id === 'qa').name, 'QA');
});

test('validateParams accepts whole days >= 1 and refresh seconds >= 5, and names each bad field', () => {
  assert.deepStrictEqual(ST.validateParams({ archiveAfterDays: 30, refreshSeconds: 30 }), []);
  assert.deepStrictEqual(ST.validateParams({ archiveAfterDays: 0, refreshSeconds: 30 }), ['archiveAfterDays']);
  assert.deepStrictEqual(ST.validateParams({ archiveAfterDays: 2.5, refreshSeconds: 30 }), ['archiveAfterDays']);
  assert.deepStrictEqual(ST.validateParams({ archiveAfterDays: 30, refreshSeconds: 4 }), ['refreshSeconds']);
  assert.deepStrictEqual(ST.validateParams({ archiveAfterDays: 'x', refreshSeconds: null }), ['archiveAfterDays', 'refreshSeconds']);
});

test('deleteRole removes only the named role, does not mutate the input, and rejects unknown ids', () => {
  const d = withRoles();
  const before = JSON.stringify(d);
  const r = ST.deleteRole(d, 'qa');
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.content.list.length, 7);
  assert.strictEqual(r.content.list.some((x) => x.id === 'qa'), false);
  assert.strictEqual(ST.deleteRole(d, 'qa', { users: 0, templates: 0 }).ok, true);
  assert.deepStrictEqual(ST.deleteRole(d, 'nope'), { ok: false, error: 'unknown' });
  assert.strictEqual(JSON.stringify(d), before);
  r.content.list[0].name = 'changed';
  assert.strictEqual(d.roles.list[0].name, 'פיתוח');
});

test('deleteRole is blocked as in_use when any usage count is above zero', () => {
  const d = withRoles();
  assert.deepStrictEqual(ST.deleteRole(d, 'dev', { users: 1, templates: 0 }), { ok: false, error: 'in_use' });
  assert.deepStrictEqual(ST.deleteRole(d, 'dev', { users: 0, templates: 2, versions: 0 }), { ok: false, error: 'in_use' });
  assert.strictEqual(d.roles.list.length, 8);
});

test('roleUsage counts visible users and the templates / versions whose visible fields name the role as a performer, or whose team has someone in it', () => {
  const field = (performers, hidden, type) => ({ def: { type: type || 'task', hidden: !!hidden }, access: { performers } });
  const doc = (stageHidden, items, team) => Object.assign({ stages: [{ id: 's', def: { hidden: !!stageHidden }, items }] }, team ? { team } : {});
  const usersDoc = { users: { u1: { roles: ['qa'] }, u2: { roles: ['qa'], hidden: true }, u3: { roles: ['dev'] } } };
  const templates = [
    doc(false, [field(['qa'])]),
    doc(false, [field(['dba']), field(['qa'], false, 'approval')]),
    doc(true, [field(['qa'])]),
    doc(false, [field(['qa'], true)]),
    doc(false, [field(['cab', 'qa'], false, 'gonogo')]),
    doc(false, [field('all')]),
    doc(false, [field('garbage')])
  ];
  const u = ST.roleUsage('qa', { usersDoc, templates, versions: [templates[0]] });
  assert.deepStrictEqual(u, { users: 1, templates: 3, versions: 1 }, 'a performer, an approval and a go/no-go count; hidden stages and fields, "all" and damaged performers do not');
  const withTeam = doc(false, [], { 'qa:usr_aaaa0001': { hidden: false }, 'dev:usr_bbbb0001': { hidden: true } });
  assert.strictEqual(ST.roleUsage('qa', { versions: [withTeam] }).versions, 1, 'someone assigned to the position');
  assert.strictEqual(ST.roleUsage('dev', { versions: [withTeam] }).versions, 0, 'a removed (hidden) team entry does not count');
  assert.deepStrictEqual(ST.roleUsage('zzz', {}), { users: 0, templates: 0, versions: 0 });
});

test('tags: add, rename and delete in the settings catalog; a missing catalog reads as empty; names resolve only for existing tags', () => {
  const SET = require('../js/model/settings.js');
  const s = SET.defaultSettings({ id: 'usr_a1b2c3d4', name: 'דנה' }, '2026-12-01T00:00:00Z');
  const old = Object.assign({}, s); delete old.tags;
  assert.deepStrictEqual(SET.tagsOf(old), []);
  const a = SET.addTag(old, '  דחוף ');
  assert.ok(a.ok);
  const withA = Object.assign({}, old, { tags: { list: a.content.list } });
  assert.strictEqual(SET.addTag(withA, 'דחוף').error, 'duplicate');
  assert.strictEqual(SET.addTag(withA, ' ').error, 'name');
  const r = SET.renameTag(withA, a.id, 'קריטי');
  assert.strictEqual(r.content.list[0].name, 'קריטי');
  assert.deepStrictEqual(SET.tagNames(withA, [a.id, 'tag_gone']), ['דחוף']);
  const d = SET.deleteTag(withA, a.id);
  assert.deepStrictEqual(d.content.list, []);
  assert.strictEqual(SET.deleteTag(withA, 'tag_gone').error, 'unknown');
});

test('productTone: 1..8 by the product position in the settings list, distinct for up to 8 products, stable when one is hidden, 8 for an unknown id', () => {
  const list = [];
  for (let i = 0; i < 10; i++) list.push({ id: 'prd_' + i, name: 'מערכת ' + i, hidden: false });
  const settings = { products: { list } };
  const tones = list.slice(0, 8).map((p) => ST.productTone(settings, p.id));
  assert.deepStrictEqual(tones, [1, 2, 3, 4, 5, 6, 7, 8], 'the first eight systems all get different tones');
  assert.strictEqual(ST.productTone(settings, 'prd_8'), 1, 'the ninth wraps around');
  const hiddenFirst = { products: { list: list.map((p, i) => (i === 0 ? Object.assign({}, p, { hidden: true }) : p)) } };
  assert.strictEqual(ST.productTone(hiddenFirst, 'prd_1'), 2, 'hiding a system does not shift the others');
  assert.strictEqual(ST.productTone(settings, 'prd_gone'), 8, 'an unknown system gets the neutral last tone');
  assert.strictEqual(ST.productTone(undefined, 'prd_0'), 8, 'no settings loaded: neutral');
});

// ---------- risk rule per system ----------

const withProduct = (rule) => {
  const d = ST.defaultSettings(SYS, NOW);
  const a = ST.addProduct(d, 'A');
  d.products.list = a.content.list.map((p) => (rule === undefined ? p : Object.assign({}, p, { riskRule: rule })));
  return { d, id: a.id };
};

test('riskRuleOf: a system without a rule, an unknown system and missing settings read as the default; the default is not shared', () => {
  const { d, id } = withProduct();
  assert.deepStrictEqual(ST.DEFAULT_RISK_RULE, { blocked: true, soon: true, soonDays: 7 });
  assert.deepStrictEqual(ST.riskRuleOf(d, id), { blocked: true, soon: true, soonDays: 7 });
  assert.deepStrictEqual(ST.riskRuleOf(d, 'prd_unknown1'), ST.DEFAULT_RISK_RULE);
  assert.deepStrictEqual(ST.riskRuleOf(undefined, id), ST.DEFAULT_RISK_RULE);
  assert.deepStrictEqual(ST.riskRuleOf({}, id), ST.DEFAULT_RISK_RULE);
  const r = ST.riskRuleOf(d, id);
  r.soonDays = 30;
  assert.strictEqual(ST.riskRuleOf(d, id).soonDays, 7, 'mutating the result never changes the default');
});

test('riskRuleOf returns a stored valid rule, and falls back to the whole default for any invalid stored value', () => {
  const rule = { blocked: false, soon: true, soonDays: 14 };
  const ok = withProduct(rule);
  assert.deepStrictEqual(ST.riskRuleOf(ok.d, ok.id), rule);
  [{ blocked: false, soon: true, soonDays: 61 }, { blocked: false, soon: true, soonDays: 2.5 }, { blocked: 'no', soon: true, soonDays: 7 }, { soon: false, soonDays: 3 },
    { blocked: false, soon: false, soonDays: 3, x: 1 }, 'risk', null, []].forEach((bad) => {
    const w = withProduct(bad);
    assert.deepStrictEqual(ST.riskRuleOf(w.d, w.id), ST.DEFAULT_RISK_RULE, JSON.stringify(bad));
  });
});

test('setProductRiskRule returns new products content with the rule on that system only, validates, and does not mutate', () => {
  const d = ST.defaultSettings(SYS, NOW);
  const a = ST.addProduct(d, 'A');
  d.products.list = a.content.list;
  const b = ST.addProduct(d, 'B');
  d.products.list = b.content.list;
  const rule = { blocked: false, soon: true, soonDays: 0 };
  const r = ST.setProductRiskRule(d, a.id, rule);
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(r.content.list.find((p) => p.id === a.id).riskRule, rule);
  assert.strictEqual('riskRule' in r.content.list.find((p) => p.id === b.id), false);
  assert.strictEqual(r.content.list.find((p) => p.id === a.id).name, 'A', 'name and hidden are kept');
  assert.strictEqual('riskRule' in d.products.list[0], false, 'the input is not mutated');
  r.content.list[0].riskRule.soonDays = 9;
  assert.strictEqual(rule.soonDays, 0, 'the stored rule is a copy');
  assert.deepStrictEqual(ST.setProductRiskRule(d, 'prd_unknown1', rule), { ok: false, error: 'unknown' });
  assert.deepStrictEqual(ST.setProductRiskRule(d, a.id, { blocked: true, soon: true, soonDays: 61 }), { ok: false, error: 'rule' });
  assert.deepStrictEqual(ST.setProductRiskRule(d, a.id, { blocked: true, soon: 1, soonDays: 7 }), { ok: false, error: 'rule' });
  assert.deepStrictEqual(ST.setProductRiskRule(d, a.id, null), { ok: false, error: 'rule' });
});

test('a rule set through a session is read back by riskRuleOf and survives renaming and hiding the system', () => {
  const d = ST.defaultSettings(SYS, NOW);
  const a = ST.addProduct(d, 'A');
  d.products.list = a.content.list;
  const s = S.createSession(d, { actor: SYS, now: () => NOW });
  s.set('products', ST.setProductRiskRule(s.working, a.id, { blocked: true, soon: false, soonDays: 7 }).content);
  s.set('products', ST.renameProduct(s.working, a.id, 'B').content);
  s.set('products', ST.setProductHidden(s.working, a.id, true).content);
  assert.deepStrictEqual(ST.riskRuleOf(s.working, a.id), { blocked: true, soon: false, soonDays: 7 });
});

test('a corrupt stored riskRule is dropped from the list by every product edit (add, rename, hide, set rule), so the next save repairs it', () => {
  const d = ST.defaultSettings(SYS, NOW);
  d.products.list = [{ id: 'prd_aaaaaaa1', name: 'A', hidden: false, riskRule: { blocked: true } }, { id: 'prd_bbbbbbb2', name: 'B', hidden: false, riskRule: { blocked: false, soon: true, soonDays: 3 } }];
  const bad = (content) => content.list.find((p) => p.id === 'prd_aaaaaaa1');
  const good = (content) => content.list.find((p) => p.id === 'prd_bbbbbbb2');
  const renamed = ST.renameProduct(d, 'prd_bbbbbbb2', 'B2').content;
  assert.strictEqual('riskRule' in bad(renamed), false, 'rename of ANOTHER system drops the corrupt rule');
  assert.deepStrictEqual(good(renamed).riskRule, { blocked: false, soon: true, soonDays: 3 }, 'a valid rule is kept');
  assert.strictEqual('riskRule' in bad(ST.setProductHidden(d, 'prd_bbbbbbb2', true).content), false);
  assert.strictEqual('riskRule' in bad(ST.addProduct(d, 'C').content), false);
  assert.strictEqual('riskRule' in bad(ST.renameProduct(d, 'prd_aaaaaaa1', 'A2').content), false, 'also when the corrupt system itself is renamed');
  const fixed = ST.setProductRiskRule(d, 'prd_aaaaaaa1', { blocked: false, soon: false, soonDays: 1 }).content;
  assert.deepStrictEqual(bad(fixed).riskRule, { blocked: false, soon: false, soonDays: 1 }, 'setting a rule on the corrupt system replaces it');
  assert.deepStrictEqual(d.products.list[0].riskRule, { blocked: true }, 'the input is not mutated');
});
