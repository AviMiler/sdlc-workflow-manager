// Side rail (js/ui/topbar.js): navigation tabs and the user menu inside #topbar, live counts that never re-render, the systems list that filters the dashboard, tab state for archived versions.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const W = require('./helpers/permWorld.js');
const { makeVersionDoc } = require('./helpers/fixtures.js');

const BOSS = 'usr_boss0001';
const NONE = 'usr_none0001';
const hasCls = (n, c) => (' ' + (n.className || '') + ' ').indexOf(' ' + c + ' ') !== -1;
const tabs = (app) => findAll(app.$('topbar'), (n) => n.tag === 'button' && hasCls(n, 'tab'));
const tabNamed = (app, label) => tabs(app).find((n) => textOf(n).trim() === label);
const systems = (app) => H.ofClass(app.$('topbar'), 'rail-sys');
const systemNamed = (app, name) => systems(app).find((n) => textOf(n).trim() === name);
const count = (n) => n.getAttribute('data-count');
const SEE_ALL = { 'vt.dashboardFilters': JSON.stringify({ scope: 'all' }) }; // the boss has no membership: the default "mine" scope would list nothing
async function boot(user, hash, over) {
  const w = Object.assign(W.world(), over || {});
  const app = await H.bootAs(user, { world: w, hash: hash || '#/dashboard', storage: SEE_ALL });
  await H.flush();
  app.w = w;
  return app;
}

test('the rail is #topbar itself: tabs in order, permissions and MCP tabs kept for their manager, the user button is the last block', async () => {
  const app = await boot(BOSS);
  assert.deepStrictEqual(tabs(app).map((n) => textOf(n).trim()), ['שחרורים', 'מצב המערכות', 'המשימות שלי', 'תבניות', 'ספריית רכיבים', 'ארכיון', 'אישורי AI', 'הגדרות', 'הרשאות', 'MCP']);
  const last = app.$('topbar').children[app.$('topbar').children.length - 1];
  assert.strictEqual(findAll(last, (n) => hasCls(n, 'user-btn')).length, 1);
});

test('a user without settings/permissions/MCP rights is not offered those tabs', async () => {
  const app = await boot(NONE);
  assert.deepStrictEqual(tabs(app).map((n) => textOf(n).trim()), ['שחרורים', 'מצב המערכות', 'המשימות שלי', 'תבניות', 'ספריית רכיבים', 'ארכיון', 'אישורי AI']);
});

test('exactly one tab is active, with the two classes "tab active" and aria-current', async () => {
  const app = await boot(BOSS, '#/archive');
  const active = tabs(app).filter((n) => n.className === 'tab active');
  assert.deepStrictEqual(active.map((n) => textOf(n).trim()), ['ארכיון']);
  assert.strictEqual(active[0].getAttribute('aria-current'), 'page');
});

test('the rail shows the user name with the first role, and the search trigger opens the palette', async () => {
  const app = await boot(BOSS);
  const btn = H.ofClass(app.$('topbar'), 'user-btn')[0];
  assert.match(textOf(btn), /מנהל על/);
  H.click(H.ofClass(app.$('topbar'), 'rail-find')[0]);
  assert.ok(H.ofClass(app.$('modal-root'), 'palette')[0], 'palette opened');
});

test('counts are published at start: active versions, per system (inactive ones left out), without changing any tab text', async () => {
  const app = await boot(BOSS);
  assert.strictEqual(count(tabNamed(app, 'שחרורים')), '3');
  assert.strictEqual(count(systemNamed(app, 'גבייה')), '2');
  assert.strictEqual(count(systemNamed(app, 'חיוב')), '1');
  assert.strictEqual(textOf(tabNamed(app, 'שחרורים')).trim(), 'שחרורים');
});

test('counts are also published when the first screen is not the dashboard', async () => {
  const app = await boot(BOSS, '#/archive');
  assert.strictEqual(count(tabNamed(app, 'שחרורים')), '3');
  assert.strictEqual(count(systemNamed(app, 'חיוב')), '1');
});

test('a released version is not counted', async () => {
  const w = W.world();
  w.docs.b1.meta.status.value = 'released';
  const app = await H.bootAs(BOSS, { world: w, hash: '#/archive' });
  await H.flush();
  assert.strictEqual(count(tabNamed(app, 'שחרורים')), '2');
  assert.strictEqual(count(systemNamed(app, 'חיוב')), null, 'a system without active versions shows no number');
});

test('setCounts repaints only the numbers: an open user menu stays open and the same buttons stay in place', async () => {
  const app = await boot(BOSS);
  const btn = H.ofClass(app.$('topbar'), 'user-btn')[0];
  H.click(btn);
  const menu = H.ofClass(app.$('topbar'), 'user-menu')[0];
  assert.strictEqual(menu.hidden, false);
  const dash = tabNamed(app, 'שחרורים');
  app.VT.ui.topbar.setCounts({ versions: 7, myTasks: 12, byProduct: { [W.PRD_A]: 4, [W.PRD_B]: 0 } });
  assert.strictEqual(menu.hidden, false, 'menu still open');
  assert.strictEqual(tabNamed(app, 'שחרורים'), dash, 'tab not rebuilt');
  assert.strictEqual(count(dash), '7');
  assert.strictEqual(count(tabNamed(app, 'המשימות שלי')), '12');
  assert.strictEqual(count(systemNamed(app, 'גבייה')), '4');
  assert.strictEqual(count(systemNamed(app, 'חיוב')), null, 'zero shows nothing');
});

test('counts survive moving to another screen (the rail is re-rendered there)', async () => {
  const app = await boot(BOSS);
  app.VT.ui.topbar.setCounts({ versions: 9, myTasks: 1, byProduct: {} });
  H.click(tabNamed(app, 'ארכיון'));
  await H.flush();
  assert.strictEqual(count(tabNamed(app, 'שחרורים')), '9');
});

test('clicking a system sets the dashboard product filter, opens the dashboard and marks the system', async () => {
  const app = await boot(BOSS, '#/archive');
  H.click(systemNamed(app, 'חיוב'));
  await H.flush();
  assert.strictEqual(JSON.parse(app.store.get('vt.dashboardFilters')).product, W.PRD_B);
  assert.strictEqual(app.win.location.hash, '#/dashboard');
  assert.strictEqual(tabNamed(app, 'שחרורים').className, 'tab active');
  assert.ok(hasCls(systemNamed(app, 'חיוב'), 'active'));
  assert.ok(!hasCls(systemNamed(app, 'גבייה'), 'active'));
  assert.strictEqual(W.rows(app).length, 1, 'only the system\'s version is listed');
});

test('clicking the marked system again clears the product filter', async () => {
  const app = await boot(BOSS);
  H.click(systemNamed(app, 'חיוב'));
  await H.flush();
  H.click(systemNamed(app, 'חיוב'));
  await H.flush();
  assert.strictEqual(JSON.parse(app.store.get('vt.dashboardFilters')).product, '');
  assert.ok(!hasCls(systemNamed(app, 'חיוב'), 'active'));
  assert.strictEqual(W.rows(app).length, 3);
});

test('an archived version opened from the address bar keeps the archive tab active', async () => {
  const file = 'archive/2026/ver_old.json';
  const app = await boot(BOSS, '#/version?file=' + encodeURIComponent(file) + '&archived=1', { archive: { '2026/ver_old.json': makeVersionDoc() } });
  assert.deepStrictEqual(app.errorToasts(), []);
  assert.deepStrictEqual(tabs(app).filter((n) => n.className === 'tab active').map((n) => textOf(n).trim()), ['ארכיון']);
});

test('while the folder or sign-in screen is shown the rail is empty (no buttons at all)', async () => {
  const app = await H.boot();
  assert.strictEqual(findAll(app.$('topbar'), (n) => n.tag === 'button').length, 0);
});

test('choosing a system in the dashboard filter bar marks that system in the rail too', async () => {
  const app = await boot(BOSS);
  const label = findAll(app.$('view'), (n) => n.tag === 'label' && /(^| )filter-pill( |$)/.test(n.className) && textOf(n).indexOf('מערכת') === 0)[0];
  H.setSelect(findAll(label, (n) => n.tag === 'select')[0], W.PRD_A);
  assert.ok(hasCls(systemNamed(app, 'גבייה'), 'active'));
  assert.ok(!hasCls(systemNamed(app, 'חיוב'), 'active'));
});

test('system dots take their tone from the product position: distinct in the rail and the same tone in the dashboard list groups', async () => {
  const app = await boot(BOSS);
  const tone = (n) => (H.ofClass(n, 'sys-dot')[0].className.match(/sys-(\d)/) || [])[1];
  const rail = systems(app).map((n) => [textOf(n).trim(), tone(n)]);
  assert.deepStrictEqual(rail.map((r) => r[0]), ['גבייה', 'חיוב']);
  assert.deepStrictEqual(rail.map((r) => r[1]), ['1', '2'], 'settings order, not an id hash');
  const heads = H.ofClass(app.$('view'), 'vgroup-head');
  assert.ok(heads.length >= 2);
  heads.forEach((hd) => {
    const r = rail.find((x) => textOf(hd).indexOf(x[0]) !== -1);
    assert.strictEqual(tone(hd), r[1], 'list group dot matches the rail dot for ' + r[0]);
  });
});
