// UI tests for the per-system risk rule: the dashboard, my tasks and the version header show the same health under the system's rule, and the settings screen edits the rule (products.manage only).
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const W = require('./helpers/permWorld.js');
const C = require('../js/model/compute.js');
const { el } = require('./helpers/permFixtures.js');

const MEMBER = 'usr_sys00001'; // member of A1: has tasks
const BOSS = 'usr_boss0001'; // permissions.manage, products.manage, settings.manage
const LEAD = 'usr_lead0001'; // manager of A1, no products.manage
const cls = (n, c) => (' ' + (n.className || '') + ' ').indexOf(' ' + c + ' ') !== -1;
const inDays = (n) => C.addDays(C.todayStr(new Date()), n);
const pillsOf = (root) => findAll(root, (n) => n.tag === 'span' && cls(n, 'hpill')).map((n) => textOf(n).trim());

/** The permissions world with A1 planned in 3 days (status development, nothing blocked), B1 too, and the given rule on system A. */
function worldWith(ruleA) {
  const w = W.world();
  w.docs.a1.meta.plannedRelease.value = inDays(3);
  w.docs.b1.meta.plannedRelease.value = inDays(3);
  w.docs.a2.meta.plannedRelease.value = inDays(40);
  [w.docs.a1, w.docs.a2, w.docs.b1].forEach((d) => d.stages.forEach((st) => st.items.forEach((it) => { if (it.value) it.value.dueDate = null; }))); // no overdue field: the date alone decides
  w.products = W.PRODUCTS.map((p) => (p.id === W.PRD_A && ruleA ? Object.assign({}, p, { riskRule: ruleA }) : p));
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
const healthsOn = async (w, user) => {
  const dash = await H.bootAs(user, { world: w, hash: '#/dashboard' });
  await H.flush();
  H.click(findAll(dash.$('view'), (n) => n.tag === 'button' && /^הכל\d/.test(textOf(n).trim()))[0]); // the "all" view: the default one lists only my versions
  await H.flush();
  const tasks = await H.bootAs(user, { world: w, hash: '#/myTasks' });
  await H.flush();
  const header = await H.bootAs(user, { world: w, hash: '#/version?file=' + encodeURIComponent(w.files.a1) });
  await H.flush();
  return { dashboard: pillsOf(rowOf(dash, 'שם 4.0.0')).join(), tasks: pillsOf(tasks.$('view')).join(), header: pillsOf(header.$('view'))[0], dashB: pillsOf(rowOf(dash, 'שם 2.0.0')).join() };
};

test('with no rule configured, a release in 3 days is "בסיכון" everywhere (nothing changes without configuration)', async () => {
  const got = await healthsOn(worldWith(null), MEMBER);
  assert.deepStrictEqual(got, { dashboard: 'בסיכון', tasks: 'בסיכון', header: 'בסיכון', dashB: 'בסיכון' });
});

test('a system with "שחרור קרוב" off is "בזמן" on the dashboard, in my tasks and in the version header, while another system keeps the default', async () => {
  const got = await healthsOn(worldWith({ blocked: true, soon: false, soonDays: 7 }), MEMBER);
  assert.deepStrictEqual(got, { dashboard: 'בזמן', tasks: 'בזמן', header: 'בזמן', dashB: 'בסיכון' });
});

test('soonDays decides the window of the system: 2 days misses a release in 3 days, 3 days catches it, in all three views alike', async () => {
  const miss = await healthsOn(worldWith({ blocked: true, soon: true, soonDays: 2 }), MEMBER);
  assert.deepStrictEqual([miss.dashboard, miss.tasks, miss.header], ['בזמן', 'בזמן', 'בזמן']);
  const hit = await healthsOn(worldWith({ blocked: true, soon: true, soonDays: 3 }), MEMBER);
  assert.deepStrictEqual([hit.dashboard, hit.tasks, hit.header], ['בסיכון', 'בסיכון', 'בסיכון']);
});

test('an invalid stored rule (days 99) reads as the whole default in all three views', async () => {
  const got = await healthsOn(worldWith({ blocked: true, soon: false, soonDays: 99 }), MEMBER);
  assert.deepStrictEqual([got.dashboard, got.tasks, got.header], ['בסיכון', 'בסיכון', 'בסיכון']);
});

test('a real blocked field: with "שדה חסום" off the version is "בזמן" in the dashboard, my tasks and the header; with it on (also by default) it is "בסיכון"', async () => {
  const off = await healthsOn(blockedWorld({ blocked: false, soon: true, soonDays: 7 }), MEMBER);
  assert.deepStrictEqual(off, { dashboard: 'בזמן', tasks: 'בזמן', header: 'בזמן', dashB: 'בזמן' });
  const on = await healthsOn(blockedWorld({ blocked: true, soon: false, soonDays: 7 }), MEMBER);
  assert.deepStrictEqual([on.dashboard, on.tasks, on.header, on.dashB], ['בסיכון', 'בסיכון', 'בסיכון', 'בזמן']);
  const dflt = await healthsOn(blockedWorld(null), MEMBER);
  assert.deepStrictEqual([dflt.dashboard, dflt.tasks, dflt.header], ['בסיכון', 'בסיכון', 'בסיכון']);
});

test('a version whose system is missing from the settings uses the default rule (in my tasks and the header too), whatever the other systems say', async () => {
  const w = worldWith(null);
  w.products = [{ id: W.PRD_B, name: 'חיוב', riskRule: { blocked: false, soon: false, soonDays: 0 } }];
  const got = await healthsOn(w, MEMBER);
  assert.deepStrictEqual([got.dashboard, got.tasks, got.header], ['בסיכון', 'בסיכון', 'בסיכון']);
  assert.strictEqual(got.dashB, 'בזמן', 'the system that is in the settings keeps its own rule');
});

// ---------- settings screen ----------

const card = (app) => W.cardOf(app, 'כלל סיכון לפי מערכת');
const rowFor = (app, productId) => findAll(card(app), (n) => n.tag === 'tr' && n.dataset.product === productId)[0];
const boxes = (row) => findAll(row, (n) => n.tag === 'input' && n.attrs.type === 'checkbox');
const days = (row) => findAll(row, (n) => n.tag === 'input' && n.attrs.type === 'number')[0];
const openSettings = async (user, w) => { const app = await H.bootAs(user, { world: w || W.world(), hash: '#/settings' }); await H.flush(); return app; };

test('settings: every active system has two checkboxes and a days input holding its rule (default 7 days, both on)', async () => {
  const app = await openSettings(BOSS, worldWith({ blocked: false, soon: true, soonDays: 14 }));
  assert.ok(card(app), 'the risk card exists');
  const a = rowFor(app, W.PRD_A);
  assert.deepStrictEqual(boxes(a).map((b) => !!b.checked), [false, true]);
  assert.strictEqual(days(a).value, '14');
  const b = rowFor(app, W.PRD_B);
  assert.deepStrictEqual(boxes(b).map((x) => !!x.checked), [true, true]);
  assert.strictEqual(days(b).value, '7');
  assert.ok(textOf(card(app)).indexOf('שדה חסום') !== -1 && textOf(card(app)).indexOf('שחרור קרוב כשלא מוכן') !== -1);
});

test('settings: editing the checkboxes and the days and saving writes riskRule on that system only', async () => {
  const w = W.world();
  const app = await openSettings(BOSS, w);
  const a = rowFor(app, W.PRD_A);
  H.setChecked(boxes(a)[0], false);
  days(a).value = '21';
  (days(a).listeners.input || []).forEach((fn) => fn({ target: days(a) }));
  await H.flush();
  H.click(findAll(app.$('view'), (n) => n.tag === 'button' && textOf(n).trim() === 'שמירה')[0]);
  await H.flush();
  const saved = app.mem.peek('config/settings.json').products.list;
  assert.deepStrictEqual(saved.find((p) => p.id === W.PRD_A).riskRule, { blocked: false, soon: true, soonDays: 21 });
  assert.strictEqual('riskRule' in saved.find((p) => p.id === W.PRD_B), false, 'the other system is untouched');
});

test('settings: a days value outside 0-60 or not whole is refused and nothing becomes dirty', async () => {
  const app = await openSettings(BOSS);
  const a = rowFor(app, W.PRD_A);
  ['61', '-1', '2.5'].forEach((v) => {
    days(a).value = v;
    (days(a).listeners.input || []).forEach((fn) => fn({ target: days(a) }));
  });
  await H.flush();
  assert.strictEqual(findAll(app.$('view'), (n) => cls(n, 'savebar') && !n.hidden).length, 0, 'no pending change');
  days(a).value = '0';
  (days(a).listeners.input || []).forEach((fn) => fn({ target: days(a) }));
  await H.flush();
  assert.strictEqual(findAll(app.$('view'), (n) => cls(n, 'savebar') && !n.hidden).length, 1, '0 is allowed (today only)');
});

test('settings: without products.manage the risk controls are disabled (settings.manage alone, or a viewer), with it they are enabled', async () => {
  const isDisabled = (app) => [].concat(...W.PRODUCTS.map((p) => boxes(rowFor(app, p.id)).concat(days(rowFor(app, p.id))))).every((n) => n.disabled);
  const only = (objects) => {
    const w = W.world({ extraRoles: { setonly: objects }, extraUsers: { usr_setonly1: { name: 'מנהל הגדרות', positions: ['setpos'] } } });
    w.perms.positionRoles.setpos = el({ roleIds: ['setonly'] });
    return w;
  };
  const settingsOnly = await openSettings('usr_setonly1', only(['settings.manage']));
  assert.strictEqual(isDisabled(settingsOnly), true);
  const productsOnly = await openSettings('usr_setonly1', only(['products.manage']));
  assert.strictEqual(isDisabled(productsOnly), false);
});

test('settings: an invalid stored rule shows as the default (both checked, 7 days), and editing that system replaces it with a valid rule on disk', async () => {
  const w = worldWith({ blocked: true });
  const app = await openSettings(BOSS, w);
  const a = rowFor(app, W.PRD_A);
  assert.deepStrictEqual(boxes(a).map((b) => !!b.checked), [true, true]);
  assert.strictEqual(days(a).value, '7');
  days(a).value = '9';
  (days(a).listeners.input || []).forEach((fn) => fn({ target: days(a) }));
  await H.flush();
  H.click(findAll(app.$('view'), (n) => n.tag === 'button' && textOf(n).trim() === 'שמירה')[0]);
  await H.flush();
  assert.deepStrictEqual(app.errorToasts(), []);
  assert.deepStrictEqual(app.mem.peek('config/settings.json').products.list.find((p) => p.id === W.PRD_A).riskRule, { blocked: true, soon: true, soonDays: 9 });
});

test('settings: renaming ANOTHER system while one has a corrupt stored rule still saves, and the corrupt rule is gone from the file', async () => {
  const w = worldWith({ blocked: true });
  const app = await openSettings(BOSS, w);
  app.VT.ui.modal.prompt = async () => 'חיוב חדש';
  const row = findAll(W.cardOf(app, 'מערכות'), (n) => n.tag === 'tr' && textOf(n).indexOf('חיוב') !== -1)[0];
  H.click(findAll(row, (n) => n.tag === 'button' && textOf(n).trim() === 'שינוי שם')[0]);
  await H.flush();
  H.click(findAll(app.$('view'), (n) => n.tag === 'button' && textOf(n).trim() === 'שמירה')[0]);
  await H.flush();
  assert.deepStrictEqual(app.errorToasts(), []);
  const list = app.mem.peek('config/settings.json').products.list;
  assert.strictEqual(list.find((p) => p.id === W.PRD_B).name, 'חיוב חדש');
  assert.strictEqual('riskRule' in list.find((p) => p.id === W.PRD_A), false);
});

test('settings: a rejected days value stays while typing (aria-invalid) and goes back to the stored one on blur', async () => {
  const app = await openSettings(BOSS, worldWith({ blocked: true, soon: true, soonDays: 14 }));
  const a = rowFor(app, W.PRD_A);
  ['61', '-1', '2.5', ''].forEach((v) => {
    days(a).value = v;
    (days(a).listeners.input || []).forEach((fn) => fn({ target: days(a) }));
    assert.strictEqual(days(a).value, v, 'typing is not overwritten: ' + JSON.stringify(v));
    assert.strictEqual(days(a).attrs['aria-invalid'], 'true');
    (days(a).listeners.change || []).forEach((fn) => fn({ target: days(a) }));
    assert.strictEqual(days(a).value, '14', JSON.stringify(v));
    assert.strictEqual(days(a).attrs['aria-invalid'], 'false');
  });
  assert.ok(textOf(card(app)).indexOf('0 ל-60') !== -1, 'the message is shown');
});
