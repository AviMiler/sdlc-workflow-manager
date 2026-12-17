// UI tests for the per-template risk rule (SPEC §6, 5.3, criterion 42): the dashboard, my tasks and the version header show the same health under the rule of the version's template
// (read live through origin.templateId), the template builder edits it in its own card (template.edit), and the settings systems card no longer has it.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const W = require('./helpers/permWorld.js');
const C = require('../js/model/compute.js');
const DEF = require('../js/model/defaults.js');
const { el } = require('./helpers/permFixtures.js');

const MEMBER = 'usr_sys00001'; // member of A1: has tasks
const BOSS = 'usr_boss0001'; // permissions.manage, products.manage, settings.manage, template.edit
const LEAD = 'usr_lead0001'; // manager of A1, template.view without template.edit
const REGULAR = 'tpl_default_regular'; // the template of A1 and A2
const HOTFIX = 'tpl_default_hotfix'; // the template of B1 in these tests
const cls = (n, c) => (' ' + (n.className || '') + ' ').indexOf(' ' + c + ' ') !== -1;
const inDays = (n) => C.addDays(C.todayStr(new Date()), n);
const pillsOf = (root) => findAll(root, (n) => n.tag === 'span' && cls(n, 'hpill')).map((n) => textOf(n).trim());

/** @param {string} id default template id @param {Object|null} rule riskRule element content (null: none) @param {boolean} [hidden] @returns {Object} the seeded default template with that rule */
function tplWith(id, rule, hidden) {
  const t = DEF.buildDefaultTemplates(W.T0).find((x) => x.doc.id === id).doc;
  if (rule) t.riskRule = el(rule);
  if (hidden) t.def.hidden = true;
  return t;
}

/** The permissions world with A1 and B1 planned in 3 days (nothing blocked, no overdue field), A2 far away; B1 made from the hotfix template; the given rule on the regular template. */
function worldWith(ruleA, o) {
  const x = o || {};
  const w = W.world();
  w.docs.a1.meta.plannedRelease.value = inDays(3);
  w.docs.b1.meta.plannedRelease.value = inDays(3);
  w.docs.a2.meta.plannedRelease.value = inDays(40);
  w.docs.b1.origin.templateId = HOTFIX;
  [w.docs.a1, w.docs.a2, w.docs.b1].forEach((d) => d.stages.forEach((st) => st.items.forEach((it) => { if (it.value) it.value.dueDate = null; }))); // no overdue field: the date alone decides
  w.templates = { [REGULAR]: tplWith(REGULAR, ruleA, x.hidden) };
  return w;
}
/** Like worldWith, but both versions are planned far away (the date alone never makes them risky) and A1 has a real blocked field (a status field set to "blocked"). */
function blockedWorld(ruleA) {
  const w = worldWith(ruleA);
  w.docs.a1.meta.plannedRelease.value = inDays(40);
  w.docs.b1.meta.plannedRelease.value = inDays(40);
  const status = w.docs.a1.stages.map((st) => st.items.find((it) => it.def.type === 'status')).filter(Boolean)[0];
  status.value.data = { status: 'blocked' };
  return w;
}
const rowOf = (app, name) => W.rows(app).filter((r) => textOf(r).indexOf(name) !== -1)[0];
const showAll = async (dash) => {
  H.click(findAll(dash.$('view'), (n) => n.tag === 'button' && /^הכל\d/.test(textOf(n).trim()))[0]); // the "all" view: the default one lists only my versions
  await H.flush();
};
const bootWith = async (user, w, hash, fakeFs) => { const app = await H.bootAs(user, { world: w, hash, fakeFs }); await H.flush(); return app; };
const healthsOn = async (w, user, fsFor) => {
  const dash = await bootWith(user, w, '#/dashboard', fsFor && fsFor());
  await showAll(dash);
  const tasks = await bootWith(user, w, '#/myTasks', fsFor && fsFor());
  const header = await bootWith(user, w, '#/version?file=' + encodeURIComponent(w.files.a1), fsFor && fsFor());
  return { dashboard: pillsOf(rowOf(dash, 'שם 4.0.0')).join(), tasks: pillsOf(tasks.$('view')).join(), header: pillsOf(header.$('view'))[0], dashB: pillsOf(rowOf(dash, 'שם 2.0.0')).join(), errors: dash.errorToasts().concat(tasks.errorToasts(), header.errorToasts()) };
};
const healths = (g) => [g.dashboard, g.tasks, g.header];

test('with no rule on the template, a release in 3 days is "בסיכון" everywhere (nothing changes without configuration)', async () => {
  const got = await healthsOn(worldWith(null), MEMBER);
  assert.deepStrictEqual([got.dashboard, got.tasks, got.header, got.dashB], ['בסיכון', 'בסיכון', 'בסיכון', 'בסיכון']);
});

test('a template with "שחרור קרוב" off makes its versions "בזמן" on the dashboard, in my tasks and in the version header, while a version of another template keeps the default', async () => {
  const got = await healthsOn(worldWith({ blocked: true, soonRules: [] }), MEMBER);
  assert.deepStrictEqual([got.dashboard, got.tasks, got.header, got.dashB], ['בזמן', 'בזמן', 'בזמן', 'בסיכון']);
});

test('soonDays decides the window of the template: 2 days misses a release in 3 days, 3 days catches it, in all three views alike', async () => {
  assert.deepStrictEqual(healths(await healthsOn(worldWith({ blocked: true, soonRules: [{ stage: 'last', days: 2 }] }), MEMBER)), ['בזמן', 'בזמן', 'בזמן']);
  assert.deepStrictEqual(healths(await healthsOn(worldWith({ blocked: true, soonRules: [{ stage: 'last', days: 3 }] }), MEMBER)), ['בסיכון', 'בסיכון', 'בסיכון']);
});

test('an invalid stored rule on the template (days 99, a duplicate stage, or the old 3-key shape) reads as the whole default in all three views', async () => {
  const bad = [{ blocked: true, soonRules: [{ stage: 'last', days: 99 }] }, { blocked: false, soonRules: [{ stage: 'last', days: 1 }, { stage: 'last', days: 2 }] }, { blocked: true, soon: false, soonDays: 0 }];
  for (const rule of bad) assert.deepStrictEqual(healths(await healthsOn(worldWith(rule), MEMBER)), ['בסיכון', 'בסיכון', 'בסיכון'], JSON.stringify(rule));
});

const DEV = 'tpl_stage_dev_placeholder';
const stageIds = DEF.buildDefaultTemplates(W.T0).find((x) => x.doc.id === REGULAR).doc.stages.map((s) => s.id);
const FIRST = stageIds[0];
const SECOND = stageIds[1];

test('a rule on a template stage: it fires while that stage is open and the date is in its days, in the dashboard, my tasks and the header alike; a different stage\'s rule works the same', async () => {
  const on = (stage, days) => healthsOn(worldWith({ blocked: true, soonRules: [{ stage, days }] }), MEMBER);
  assert.deepStrictEqual(healths(await on(SECOND, 3)), ['בסיכון', 'בסיכון', 'בסיכון']);
  assert.deepStrictEqual(healths(await on(SECOND, 2)), ['בזמן', 'בזמן', 'בזמן'], 'its own days: 2 misses a release in 3 days');
});

test('several rules: any one that fires makes the version risky (the last-stage rule is out of its days, the second stage rule is in)', async () => {
  const rules = { blocked: true, soonRules: [{ stage: 'last', days: 1 }, { stage: SECOND, days: 10 }] };
  assert.deepStrictEqual(healths(await healthsOn(worldWith(rules), MEMBER)), ['בסיכון', 'בסיכון', 'בסיכון']);
  const none = { blocked: true, soonRules: [{ stage: 'last', days: 1 }, { stage: SECOND, days: 2 }] };
  assert.deepStrictEqual(healths(await healthsOn(worldWith(none), MEMBER)), ['בזמן', 'בזמן', 'בזמן']);
});

test('a rule whose stage is hidden in the version, or does not exist there, is ignored without an error', async () => {
  const w = worldWith({ blocked: true, soonRules: [{ stage: SECOND, days: 30 }, { stage: DEV, days: 30 }] });
  const hidden = w.docs.a1.stages.find((st) => st.origin.templateStageId === SECOND);
  hidden.def.hidden = true;
  const got = await healthsOn(w, MEMBER);
  assert.deepStrictEqual(healths(got), ['בזמן', 'בזמן', 'בזמן']);
  assert.deepStrictEqual(got.errors, []);
});

test('a real blocked field: with "שדה חסום" off the version is "בזמן" in the dashboard, my tasks and the header; with it on (also by default) it is "בסיכון"', async () => {
  const off = await healthsOn(blockedWorld({ blocked: false, soonRules: [{ stage: 'last', days: 7 }] }), MEMBER);
  assert.deepStrictEqual([off.dashboard, off.tasks, off.header, off.dashB], ['בזמן', 'בזמן', 'בזמן', 'בזמן']);
  const on = await healthsOn(blockedWorld({ blocked: true, soonRules: [] }), MEMBER);
  assert.deepStrictEqual([on.dashboard, on.tasks, on.header, on.dashB], ['בסיכון', 'בסיכון', 'בסיכון', 'בזמן']);
  assert.deepStrictEqual(healths(await healthsOn(blockedWorld(null), MEMBER)), ['בסיכון', 'בסיכון', 'בסיכון']);
});

test('a hidden template: its rule is not used, its versions read the default', async () => {
  assert.deepStrictEqual(healths(await healthsOn(worldWith({ blocked: true, soonRules: [] }, { hidden: true }), MEMBER)), ['בסיכון', 'בסיכון', 'בסיכון']);
});

test('a version whose template was deleted reads the default, while a version of an existing template keeps that template\'s rule', async () => {
  const w = worldWith(null);
  w.docs.a1.origin.templateId = 'tpl_gone0001';
  w.templates[HOTFIX] = tplWith(HOTFIX, { blocked: false, soonRules: [] });
  const got = await healthsOn(w, MEMBER);
  assert.deepStrictEqual(healths(got), ['בסיכון', 'בסיכון', 'בסיכון']);
  assert.strictEqual(got.dashB, 'בזמן', 'the hotfix template\'s own rule');
  assert.deepStrictEqual(got.errors, []);
});

test('a corrupt template file reads as the default, without an error and without hiding the versions', async () => {
  const w = worldWith(null);
  w.templates[REGULAR] = '{"not json';
  w.templates[HOTFIX] = tplWith(HOTFIX, { blocked: true, soonRules: [] });
  const got = await healthsOn(w, MEMBER);
  assert.deepStrictEqual([got.dashboard, got.header, got.dashB], ['בסיכון', 'בסיכון', 'בזמן']);
});

test('a failed read of templates/ never blocks the dashboard, my tasks or the version page: every version reads the default rule', async () => {
  const w = worldWith({ blocked: true, soonRules: [] });
  const fsFor = () => {
    const mem = H.createFakeFs();
    const list = mem.list.bind(mem);
    mem.list = async (dir) => { if (dir === 'templates') throw new Error('M: is not reachable'); return list(dir); };
    return mem;
  };
  const got = await healthsOn(w, MEMBER, fsFor);
  assert.deepStrictEqual(healths(got), ['בסיכון', 'בסיכון', 'בסיכון'], 'the rule could not be read: the default');
  assert.strictEqual(got.errors.filter((t) => t.indexOf('טעינת') !== -1).length, 0, 'no load error: ' + got.errors.join(' | '));
});

test('an old per-system rule left in settings.products is ignored (not read)', async () => {
  const w = worldWith(null);
  w.products = W.PRODUCTS.map((p) => Object.assign({}, p, { riskRule: { blocked: false, soonRules: [] } }));
  const got = await healthsOn(w, MEMBER);
  assert.deepStrictEqual([got.dashboard, got.tasks, got.header, got.dashB], ['בסיכון', 'בסיכון', 'בסיכון', 'בסיכון']);
});

// ---------- settings screen: no risk rule any more ----------

const systemsCard = (app) => W.cardOf(app, 'מערכות');
const openSettings = async (user, w) => bootWith(user, w || W.world(), '#/settings');

test('settings: the systems card has no risk rule (no column, no checkboxes, no days input)', async () => {
  const app = await openSettings(BOSS);
  const card = systemsCard(app);
  assert.ok(card);
  assert.deepStrictEqual(findAll(card, (n) => n.tag === 'th').map((n) => textOf(n).trim()), ['מערכת', 'אחראים', 'פעולות']);
  assert.strictEqual(findAll(card, (n) => n.tag === 'input' && (n.attrs.type === 'checkbox' || n.attrs.type === 'number')).length, 0);
  assert.ok(textOf(card).indexOf('בבונה התבניות') !== -1, 'the hint points to the template builder');
});

test('settings: an old (even corrupt) riskRule on a system does not block a products save, and it is carried on untouched', async () => {
  const w = W.world();
  w.products = W.PRODUCTS.map((p) => (p.id === W.PRD_A ? Object.assign({}, p, { riskRule: { blocked: true } }) : p));
  const app = await openSettings(BOSS, w);
  app.VT.ui.modal.prompt = async () => 'חיוב חדש';
  const row = findAll(systemsCard(app), (n) => n.tag === 'tr' && textOf(n).indexOf('חיוב') !== -1)[0];
  H.click(findAll(row, (n) => n.tag === 'button' && textOf(n).trim() === 'שינוי שם')[0]);
  await H.flush();
  H.click(findAll(app.$('view'), (n) => n.tag === 'button' && textOf(n).trim() === 'שמירה')[0]);
  await H.flush();
  assert.deepStrictEqual(app.errorToasts(), []);
  const list = app.mem.peek('config/settings.json').products.list;
  assert.strictEqual(list.find((p) => p.id === W.PRD_B).name, 'חיוב חדש');
  assert.deepStrictEqual(list.find((p) => p.id === W.PRD_A).riskRule, { blocked: true }, 'neither read nor removed');
});

// ---------- template builder: the "כלל סיכון" card ----------

const riskCard = (app) => W.cardOf(app, 'כלל סיכון');
const boxes = (card) => findAll(card, (n) => n.tag === 'input' && n.attrs.type === 'checkbox');
const rowsOf = (card) => findAll(card, (n) => cls(n, 'risk-rule-row'));
const daysAll = (card) => findAll(card, (n) => n.tag === 'input' && n.attrs.type === 'number');
const days = (card) => daysAll(card)[0];
const stageSel = (card, i) => findAll(rowsOf(card)[i], (n) => n.tag === 'select')[0];
const btnByText = (root, t) => findAll(root, (n) => n.tag === 'button' && textOf(n).trim() === t);
const addBtn = (card) => btnByText(card, 'הוספת כלל')[0];
const removeBtn = (card, i) => btnByText(rowsOf(card)[i], 'הסרה')[0];
const typeDays = (card, v, i) => { const d = daysAll(card)[i || 0]; d.value = v; (d.listeners.input || []).forEach((fn) => fn({ target: d })); };
const openBuilder = async (user, w) => bootWith(user, w || worldWith(null), '#/templates?templateId=' + REGULAR);
const pendingBar = (app) => findAll(app.$('view'), (n) => cls(n, 'savebar') && !n.hidden).length;

test('builder: the process settings show a separate "כלל סיכון" card next to the enforcement rules, with the default (blocked on, one row: the last stage, 7 days) for a template without a rule', async () => {
  const app = await openBuilder(BOSS);
  const inspector = H.inspectorOf(app);
  const cards = findAll(inspector, (n) => n.tag === 'div' && cls(n, 'card')).map((c) => textOf(findAll(c, (x) => x.tag === 'h3')[0] || c).trim());
  assert.deepStrictEqual(cards.slice(-3), ['כללי אכיפה', 'כלל סיכון', 'רכיבים'], 'right after the release gate card, before the components card');
  const card = riskCard(app);
  assert.deepStrictEqual(boxes(card).map((b) => !!b.checked), [true]);
  assert.strictEqual(rowsOf(card).length, 1);
  assert.strictEqual(stageSel(card, 0).value, 'last');
  assert.strictEqual(days(card).value, '7');
  assert.ok(textOf(card).indexOf('שדה חסום') !== -1 && textOf(card).indexOf('השלב האחרון') !== -1);
  const labels = findAll(stageSel(card, 0), (n) => n.tag === 'option').map((o) => textOf(o).trim());
  assert.strictEqual(labels[0], 'השלב האחרון');
  assert.deepStrictEqual(labels.slice(1, 3), ['תכנון ופתיחה', 'פיתוח'], 'the template\'s stages in order');
});

test('builder: editing and saving writes the riskRule element on the template only (two rules), and the dashboard of the same session shows its versions under it at once', async () => {
  const w = worldWith(null);
  const app = await openBuilder(BOSS, w);
  typeDays(riskCard(app), '1', 0);
  H.click(addBtn(riskCard(app)));
  assert.strictEqual(rowsOf(riskCard(app)).length, 2);
  H.setSelect(stageSel(riskCard(app), 1), SECOND);
  typeDays(riskCard(app), '21', 1);
  await H.flush();
  H.click(findAll(H.savebarOf(app), (n) => n.tag === 'button' && textOf(n).trim() === 'שמירה')[0]);
  await H.flush();
  assert.deepStrictEqual(app.errorToasts(), []);
  const tpl = app.mem.peek('templates/' + REGULAR + '.json');
  assert.deepStrictEqual({ blocked: tpl.riskRule.blocked, soonRules: tpl.riskRule.soonRules, rev: tpl.riskRule.rev }, { blocked: true, soonRules: [{ stage: 'last', days: 1 }, { stage: SECOND, days: 21 }], rev: 1 });
  assert.strictEqual('riskRule' in tpl.rules, false, 'not inside rules (rules are copied into versions)');
  assert.strictEqual('riskRule' in app.mem.peek('versions/' + w.files.a1), false, 'no copy in the version');
  await H.goHash(app, '#/dashboard');
  await showAll(app);
  assert.strictEqual(pillsOf(rowOf(app, 'שם 4.0.0')).join(), 'בסיכון', 'live: the second stage\'s 21 days reach the release in 3 days');
  assert.strictEqual(pillsOf(rowOf(app, 'שם 2.0.0')).join(), 'בסיכון', 'a version of another template keeps the default');
});

test('builder: a days value outside 0-60 or not whole is refused (nothing dirty), stays while typing and goes back to the stored one on blur; 0 is allowed', async () => {
  const app = await openBuilder(BOSS, worldWith({ blocked: true, soonRules: [{ stage: 'last', days: 14 }] }));
  ['61', '-1', '2.5', ''].forEach((v) => {
    typeDays(riskCard(app), v);
    const d = days(riskCard(app));
    assert.strictEqual(d.value, v, 'typing is not overwritten: ' + JSON.stringify(v));
    assert.strictEqual(d.attrs['aria-invalid'], 'true');
    (d.listeners.change || []).forEach((fn) => fn({ target: d }));
    assert.strictEqual(d.value, '14', JSON.stringify(v));
  });
  await H.flush();
  assert.ok(textOf(riskCard(app)).indexOf('0 ל-60') !== -1, 'the message is shown');
  assert.strictEqual(pendingBar(app), 0, 'no pending change');
  typeDays(riskCard(app), '0');
  await H.flush();
  assert.strictEqual(pendingBar(app), 1, '0 is allowed (today only)');
});

test('builder: add and remove rules; a stage already used is not offered in another row; the add button is disabled at 10 rules and when every option is used', async () => {
  const app = await openBuilder(BOSS, worldWith({ blocked: true, soonRules: [] }));
  assert.strictEqual(rowsOf(riskCard(app)).length, 0, 'no rules = the criterion is off');
  assert.ok(!addBtn(riskCard(app)).disabled);
  H.click(addBtn(riskCard(app)));
  H.click(addBtn(riskCard(app)));
  const card = riskCard(app);
  assert.deepStrictEqual(rowsOf(card).map((r, i) => stageSel(card, i).value), ['last', FIRST], 'each add takes the first unused option');
  const optionsOf = (i) => findAll(stageSel(card, i), (n) => n.tag === 'option').map((o) => o.attrs.value);
  assert.ok(optionsOf(0).indexOf(FIRST) === -1 && optionsOf(1).indexOf('last') === -1, 'the other row\'s stage is not offered');
  for (let i = 0; i < 8; i++) H.click(addBtn(riskCard(app)));
  assert.strictEqual(rowsOf(riskCard(app)).length, 10);
  assert.ok(addBtn(riskCard(app)).disabled, 'at 10 rules');
  assert.ok(textOf(riskCard(app)).indexOf('מקסימום 10') !== -1);
  H.click(removeBtn(riskCard(app), 3));
  assert.strictEqual(rowsOf(riskCard(app)).length, 9);
  assert.ok(!addBtn(riskCard(app)).disabled);
  await H.flush();
  H.click(findAll(H.savebarOf(app), (n) => n.tag === 'button' && textOf(n).trim() === 'שמירה')[0]);
  await H.flush();
  assert.deepStrictEqual(app.errorToasts(), []);
  const saved = app.mem.peek('templates/' + REGULAR + '.json').riskRule.soonRules;
  assert.strictEqual(saved.length, 9);
  assert.strictEqual(new Set(saved.map((r) => r.stage)).size, 9, 'one rule per stage');
});

test('builder: when every option is used (the template has few stages) the add button is disabled with a hint, without reaching 10', async () => {
  const w = worldWith({ blocked: true, soonRules: [{ stage: 'last', days: 7 }] });
  const t = w.templates[REGULAR];
  t.stages.forEach((st, i) => { if (i >= 2) st.def.hidden = true; }); // only two visible stages: 3 options
  const app = await openBuilder(BOSS, w);
  H.click(addBtn(riskCard(app)));
  H.click(addBtn(riskCard(app)));
  assert.strictEqual(rowsOf(riskCard(app)).length, 3);
  assert.ok(addBtn(riskCard(app)).disabled);
  assert.ok(textOf(riskCard(app)).indexOf('לכל שלב כבר יש כלל') !== -1);
});

test('builder: a rule on a stage the template no longer has (or hides) is flagged, offers the real stages, is kept until the owner removes it, and is ignored by the health', async () => {
  const app = await openBuilder(BOSS, worldWith({ blocked: true, soonRules: [{ stage: 'stg_removed1', days: 30 }] }));
  const card = riskCard(app);
  assert.strictEqual(rowsOf(card).length, 1);
  assert.ok(cls(rowsOf(card)[0], 'is-missing'));
  assert.ok(textOf(rowsOf(card)[0]).indexOf('השלב אינו קיים בתבנית') !== -1);
  assert.strictEqual(stageSel(card, 0).value, 'stg_removed1');
  assert.strictEqual(pendingBar(app), 0, 'never auto-deleted');
  H.click(removeBtn(card, 0));
  assert.strictEqual(rowsOf(riskCard(app)).length, 0);
  assert.strictEqual(pendingBar(app), 1);
});

test('builder: the rows are keyboard operable (real buttons and form controls with accessible names); after add the new row\'s stage select is focused, after remove the add button', async () => {
  const app = await openBuilder(BOSS, worldWith(null));
  const card = riskCard(app);
  assert.strictEqual(addBtn(card).tag, 'button');
  assert.strictEqual(removeBtn(card, 0).tag, 'button');
  assert.ok(stageSel(card, 0).attrs['aria-label'] && days(card).attrs['aria-label'] && removeBtn(card, 0).attrs['aria-label']);
  H.click(addBtn(card));
  assert.strictEqual(app.doc.focused, stageSel(riskCard(app), 1));
  H.click(removeBtn(riskCard(app), 1));
  assert.strictEqual(app.doc.focused, addBtn(riskCard(app)));
});

test('builder: an old 3-key rule stored on the template shows as the default (not migrated), and editing it replaces it with a valid rule on disk', async () => {
  const app = await openBuilder(BOSS, worldWith({ blocked: false, soon: false, soonDays: 3 }));
  assert.deepStrictEqual(boxes(riskCard(app)).map((b) => !!b.checked), [true]);
  assert.strictEqual(days(riskCard(app)).value, '7');
  typeDays(riskCard(app), '9');
  await H.flush();
  H.click(findAll(H.savebarOf(app), (n) => n.tag === 'button' && textOf(n).trim() === 'שמירה')[0]);
  await H.flush();
  assert.deepStrictEqual(app.errorToasts(), []);
  const r = app.mem.peek('templates/' + REGULAR + '.json').riskRule;
  assert.deepStrictEqual({ blocked: r.blocked, soonRules: r.soonRules }, { blocked: true, soonRules: [{ stage: 'last', days: 9 }] });
  assert.strictEqual(Object.keys(r).filter((k) => ['blocked', 'soonRules'].indexOf(k) === -1 && ['rev', 'by', 'at', 'note', 'history'].indexOf(k) === -1).length, 0);
});

test('builder: without template.edit the risk controls are disabled (products.manage does not govern the rule any more)', async () => {
  const lead = await openBuilder(LEAD);
  assert.ok(riskCard(lead), 'shown read-only');
  assert.ok(boxes(riskCard(lead)).concat(days(riskCard(lead)), stageSel(riskCard(lead), 0), addBtn(riskCard(lead)), removeBtn(riskCard(lead), 0)).every((n) => n.disabled));
  const productsOnly = W.world({ extraRoles: { prodonly: ['products.manage', 'template.view'] }, extraUsers: { usr_prodonly: { name: 'מנהל מערכות', positions: ['prodpos'] } } });
  productsOnly.perms.positionRoles.prodpos = el({ roleIds: ['prodonly'] });
  const p = await openBuilder('usr_prodonly', productsOnly);
  assert.ok(boxes(riskCard(p)).concat(days(riskCard(p))).every((n) => n.disabled));
  const boss = await openBuilder(BOSS);
  assert.ok(boxes(riskCard(boss)).concat(days(riskCard(boss))).every((n) => !n.disabled));
});

test('version structure tab: there is no risk rule card (no version-level editing)', async () => {
  const w = worldWith(null);
  const app = await bootWith(BOSS, w, '#/version?file=' + encodeURIComponent(w.files.a1) + '&tab=structure');
  assert.ok(W.cardOf(app, 'כללי אכיפה'), 'the enforcement rules card is there');
  assert.strictEqual(riskCard(app), undefined);
});
