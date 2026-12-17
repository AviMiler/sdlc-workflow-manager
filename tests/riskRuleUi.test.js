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
  const got = await healthsOn(worldWith({ blocked: true, soon: false, soonDays: 7 }), MEMBER);
  assert.deepStrictEqual([got.dashboard, got.tasks, got.header, got.dashB], ['בזמן', 'בזמן', 'בזמן', 'בסיכון']);
});

test('soonDays decides the window of the template: 2 days misses a release in 3 days, 3 days catches it, in all three views alike', async () => {
  assert.deepStrictEqual(healths(await healthsOn(worldWith({ blocked: true, soon: true, soonDays: 2 }), MEMBER)), ['בזמן', 'בזמן', 'בזמן']);
  assert.deepStrictEqual(healths(await healthsOn(worldWith({ blocked: true, soon: true, soonDays: 3 }), MEMBER)), ['בסיכון', 'בסיכון', 'בסיכון']);
});

test('an invalid stored rule on the template (days 99) reads as the whole default in all three views', async () => {
  assert.deepStrictEqual(healths(await healthsOn(worldWith({ blocked: true, soon: false, soonDays: 99 }), MEMBER)), ['בסיכון', 'בסיכון', 'בסיכון']);
});

test('a real blocked field: with "שדה חסום" off the version is "בזמן" in the dashboard, my tasks and the header; with it on (also by default) it is "בסיכון"', async () => {
  const off = await healthsOn(blockedWorld({ blocked: false, soon: true, soonDays: 7 }), MEMBER);
  assert.deepStrictEqual([off.dashboard, off.tasks, off.header, off.dashB], ['בזמן', 'בזמן', 'בזמן', 'בזמן']);
  const on = await healthsOn(blockedWorld({ blocked: true, soon: false, soonDays: 7 }), MEMBER);
  assert.deepStrictEqual([on.dashboard, on.tasks, on.header, on.dashB], ['בסיכון', 'בסיכון', 'בסיכון', 'בזמן']);
  assert.deepStrictEqual(healths(await healthsOn(blockedWorld(null), MEMBER)), ['בסיכון', 'בסיכון', 'בסיכון']);
});

test('a hidden template: its rule is not used, its versions read the default', async () => {
  assert.deepStrictEqual(healths(await healthsOn(worldWith({ blocked: true, soon: false, soonDays: 7 }, { hidden: true }), MEMBER)), ['בסיכון', 'בסיכון', 'בסיכון']);
});

test('a version whose template was deleted reads the default, while a version of an existing template keeps that template\'s rule', async () => {
  const w = worldWith(null);
  w.docs.a1.origin.templateId = 'tpl_gone0001';
  w.templates[HOTFIX] = tplWith(HOTFIX, { blocked: false, soon: false, soonDays: 0 });
  const got = await healthsOn(w, MEMBER);
  assert.deepStrictEqual(healths(got), ['בסיכון', 'בסיכון', 'בסיכון']);
  assert.strictEqual(got.dashB, 'בזמן', 'the hotfix template\'s own rule');
  assert.deepStrictEqual(got.errors, []);
});

test('a corrupt template file reads as the default, without an error and without hiding the versions', async () => {
  const w = worldWith(null);
  w.templates[REGULAR] = '{"not json';
  w.templates[HOTFIX] = tplWith(HOTFIX, { blocked: true, soon: false, soonDays: 7 });
  const got = await healthsOn(w, MEMBER);
  assert.deepStrictEqual([got.dashboard, got.header, got.dashB], ['בסיכון', 'בסיכון', 'בזמן']);
});

test('a failed read of templates/ never blocks the dashboard, my tasks or the version page: every version reads the default rule', async () => {
  const w = worldWith({ blocked: true, soon: false, soonDays: 7 });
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
  w.products = W.PRODUCTS.map((p) => Object.assign({}, p, { riskRule: { blocked: false, soon: false, soonDays: 0 } }));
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
const days = (card) => findAll(card, (n) => n.tag === 'input' && n.attrs.type === 'number')[0];
const typeDays = (card, v) => { const d = days(card); d.value = v; (d.listeners.input || []).forEach((fn) => fn({ target: d })); };
const openBuilder = async (user, w) => bootWith(user, w || worldWith(null), '#/templates?templateId=' + REGULAR);
const pendingBar = (app) => findAll(app.$('view'), (n) => cls(n, 'savebar') && !n.hidden).length;

test('builder: the process settings show a separate "כלל סיכון" card next to the enforcement rules, with the default (both on, 7 days) for a template without a rule', async () => {
  const app = await openBuilder(BOSS);
  const inspector = H.inspectorOf(app);
  const cards = findAll(inspector, (n) => n.tag === 'div' && cls(n, 'card')).map((c) => textOf(findAll(c, (x) => x.tag === 'h3')[0] || c).trim());
  assert.deepStrictEqual(cards.slice(-2), ['כללי אכיפה', 'כלל סיכון'], 'right after the release gate card');
  assert.deepStrictEqual(boxes(riskCard(app)).map((b) => !!b.checked), [true, true]);
  assert.strictEqual(days(riskCard(app)).value, '7');
  assert.ok(textOf(riskCard(app)).indexOf('שדה חסום') !== -1 && textOf(riskCard(app)).indexOf('שחרור קרוב כשהשלב האחרון לא הושלם') !== -1);
});

test('builder: editing and saving writes the riskRule element on the template only, and the dashboard of the same session shows its versions under it at once', async () => {
  const w = worldWith(null);
  const app = await openBuilder(BOSS, w);
  H.setChecked(boxes(riskCard(app))[1], false);
  typeDays(riskCard(app), '21');
  await H.flush();
  H.click(findAll(H.savebarOf(app), (n) => n.tag === 'button' && textOf(n).trim() === 'שמירה')[0]);
  await H.flush();
  assert.deepStrictEqual(app.errorToasts(), []);
  const tpl = app.mem.peek('templates/' + REGULAR + '.json');
  assert.deepStrictEqual({ blocked: tpl.riskRule.blocked, soon: tpl.riskRule.soon, soonDays: tpl.riskRule.soonDays, rev: tpl.riskRule.rev }, { blocked: true, soon: false, soonDays: 21, rev: 1 });
  assert.strictEqual('riskRule' in tpl.rules, false, 'not inside rules (rules are copied into versions)');
  assert.strictEqual('riskRule' in app.mem.peek('versions/' + w.files.a1), false, 'no copy in the version');
  await H.goHash(app, '#/dashboard');
  await showAll(app);
  assert.strictEqual(pillsOf(rowOf(app, 'שם 4.0.0')).join(), 'בזמן', 'live: the version of the template follows the new rule');
  assert.strictEqual(pillsOf(rowOf(app, 'שם 2.0.0')).join(), 'בסיכון', 'a version of another template keeps the default');
});

test('builder: a days value outside 0-60 or not whole is refused (nothing dirty), stays while typing and goes back to the stored one on blur; 0 is allowed', async () => {
  const app = await openBuilder(BOSS, worldWith({ blocked: true, soon: true, soonDays: 14 }));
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

test('builder: an invalid stored rule shows as the default, and editing it replaces it with a valid rule on disk', async () => {
  const app = await openBuilder(BOSS, worldWith({ blocked: false }));
  assert.deepStrictEqual(boxes(riskCard(app)).map((b) => !!b.checked), [true, true]);
  assert.strictEqual(days(riskCard(app)).value, '7');
  typeDays(riskCard(app), '9');
  await H.flush();
  H.click(findAll(H.savebarOf(app), (n) => n.tag === 'button' && textOf(n).trim() === 'שמירה')[0]);
  await H.flush();
  assert.deepStrictEqual(app.errorToasts(), []);
  const r = app.mem.peek('templates/' + REGULAR + '.json').riskRule;
  assert.deepStrictEqual({ blocked: r.blocked, soon: r.soon, soonDays: r.soonDays }, { blocked: true, soon: true, soonDays: 9 });
  assert.strictEqual(Object.keys(r).filter((k) => ['blocked', 'soon', 'soonDays'].indexOf(k) === -1 && ['rev', 'by', 'at', 'note', 'history'].indexOf(k) === -1).length, 0);
});

test('builder: without template.edit the risk controls are disabled (products.manage does not govern the rule any more)', async () => {
  const lead = await openBuilder(LEAD);
  assert.ok(riskCard(lead), 'shown read-only');
  assert.ok(boxes(riskCard(lead)).concat(days(riskCard(lead))).every((n) => n.disabled));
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
