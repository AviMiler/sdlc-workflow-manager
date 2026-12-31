// The systems screens (SPEC 5.18) in the booted page over the real API: the overview (rows and chart as links, search), one system's screen (route, figures, versions, history, unknown id), archive failure.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, fire } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const W = require('./helpers/permWorld.js');

const LEAD = 'usr_lead0001'; // owner of system A
const BOSS = 'usr_boss0001'; // products.manage
const A = 'prd_a1b2c3d4';
const B = 'prd_bbbbbbbb';

/** permWorld (2 active versions of A, 1 of B) plus, in the archive, seven releases and one cancellation of A in 2025 and one release of B. */
function world() {
  const w = W.world();
  w.archive = {};
  const add = (productId, number, status, at) => {
    const v = W.makeVersion(productId, number, {}, { status });
    v.doc.meta.status.at = at;
    w.archive[at.slice(0, 4) + '/' + v.file] = v.doc;
  };
  for (let i = 1; i <= 7; i += 1) add(A, '3.' + i + '.0', 'released', '2025-0' + i + '-10T12:00:00.000Z');
  add(A, '3.8.0', 'cancelled', '2025-08-10T12:00:00.000Z');
  add(B, '1.0.0', 'released', '2025-05-10T12:00:00.000Z');
  return w;
}
const open = async (hash, user, opts) => {
  const app = await H.bootAs(user || BOSS, Object.assign({ world: world(), hash }, opts || {}));
  await H.flush();
  return app;
};
const rows = (app) => H.ofClass(app.$('view'), 'sys-row');
const history = (app) => H.ofClass(app.$('view'), 'sys-ver');
const active = (app) => H.ofClass(app.$('view'), 'vrow');
const tiles = (app) => H.ofClass(app.$('view'), 'sys-tile').map(textOf);
const links = (root) => findAll(root, (n) => n.tag === 'a');
const markedTab = (app) => textOf(findAll(app.$('topbar'), (n) => n.tag === 'button' && H.hasClass(n, 'tab') && H.hasClass(n, 'active'))[0]).trim();

test('systems overview: one linked row per system with owners and counts, and no version lists', async () => {
  const app = await open('#/systems');
  assert.ok(H.tab(app, 'מצב המערכות'));
  assert.deepStrictEqual(rows(app).map((r) => [r.tag, r.attrs.href]).sort(), [['a', '#/system?id=' + A], ['a', '#/system?id=' + B]]);
  const a = rows(app).find((r) => r.dataset.system === A);
  const b = rows(app).find((r) => r.dataset.system === B);
  assert.ok(textOf(a).indexOf('ראש צוות') !== -1);
  assert.ok(textOf(a).indexOf('פעילות: 2') !== -1, textOf(a));
  assert.ok(textOf(b).indexOf('לא הוגדר אחראי') !== -1);
  rows(app).forEach((r) => assert.strictEqual(links(r).length, 1, 'no nested link'));
  assert.strictEqual(history(app).length + active(app).length, 0);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('systems overview: a row and a chart line open the system screen; search filters the rows', async () => {
  const app = await open('#/systems');
  H.typeInto(findAll(app.$('view'), (n) => n.tag === 'input')[0], 'חיוב');
  assert.deepStrictEqual(rows(app).map((r) => r.dataset.system), [B]);
  H.click(rows(app)[0]);
  await H.flush();
  assert.strictEqual(app.win.location.hash, '#/system?id=' + B);
  assert.strictEqual(textOf(findAll(app.$('view'), (n) => n.tag === 'h2')[0]), 'חיוב');
  await H.goHash(app, '#/systems');
  const bar = H.ofClass(app.$('view'), 'sys-bar-row').find((n) => n.dataset.system === A);
  assert.strictEqual(bar.attrs.href, '#/system?id=' + A);
  H.click(bar);
  await H.flush();
  assert.strictEqual(app.win.location.hash, '#/system?id=' + A);
});

test('system screen: from the hash, only that system - figures, active versions as release rows, history by year with archive links', async () => {
  const app = await open('#/system?id=' + A);
  assert.strictEqual(markedTab(app), 'מצב המערכות');
  assert.deepStrictEqual(tiles(app).filter((t) => t.indexOf('דורשות') === -1), ['גירסאות פעילות2', 'שוחררו בסך הכל7', 'בוטלו בסך הכל1']);
  assert.strictEqual(active(app).length, 2);
  assert.ok(active(app).every((r) => r.attrs.href.indexOf('#/version?file=') === 0));
  assert.strictEqual(history(app).length, 8, 'all of the history, none of system B');
  assert.ok(history(app)[0].attrs.href.indexOf('#/version?file=archive%2F2025%2F') === 0 && history(app)[0].attrs.href.indexOf('archived=1') !== -1, history(app)[0].attrs.href);
  const year = H.ofClass(app.$('view'), 'sys-year')[0];
  assert.strictEqual(year.dataset.year, '2025');
  assert.ok('open' in year.attrs, 'the newest year is open');
  fire(findAll(app.$('view'), (n) => n.tag === 'button' && textOf(n) === 'מצב המערכות' && H.hasClass(n, 'crumb-link'))[0], 'click');
  await H.flush();
  assert.strictEqual(app.win.location.hash, '#/systems');
});

test('system screen: a missing owner has a settings link only for who may edit systems', async () => {
  const settings = async (user) => links((await open('#/system?id=' + B, user)).$('view')).filter((n) => textOf(n) === 'להגדרות').length;
  assert.strictEqual(await settings(BOSS), 1);
  assert.strictEqual(await settings(LEAD), 0);
});

test('system screen: an unknown or missing id says so and leads back', async () => {
  for (const hash of ['#/system?id=prd_nothing0', '#/system']) {
    const app = await open(hash);
    assert.ok(H.viewText(app).indexOf('המערכת לא נמצאה') !== -1, hash);
    H.click(H.btnNamed(app.$('view'), 'למצב המערכות'));
    await H.flush();
    assert.strictEqual(app.win.location.hash, '#/systems');
    assert.deepStrictEqual(app.errorToasts(), []);
  }
});

test('systems screens: an archive that cannot be read is said, and no partial total, history or chart is shown as full', async () => {
  for (const hash of ['#/systems', '#/system?id=' + A]) {
    const mem = H.createDataFolder();
    mem.hooks.failList = (dir) => dir === 'archive';
    const app = await open(hash, BOSS, { fakeFs: mem });
    const text = H.viewText(app);
    assert.ok(text.indexOf('הארכיון לא נקרא, ולכן ההיסטוריה המוצגת חלקית') !== -1, hash);
    assert.ok(text.indexOf('ולכן הגרף אינו מוצג') !== -1, hash);
    assert.ok(text.indexOf('לא ידוע') !== -1, hash);
    assert.strictEqual(H.ofClass(app.$('view'), 'sys-months').length, 0);
    if (hash !== '#/systems') assert.deepStrictEqual(tiles(app).slice(2), ['שוחררו בסך הכללא ידוע', 'בוטלו בסך הכללא ידוע']);
  }
});

test('systems overview: a corrupt version file gets a banner and the rest is shown', async () => {
  const mem = H.createDataFolder();
  mem.put('versions/broken.json', '{');
  const app = await open('#/systems', BOSS, { fakeFs: mem });
  assert.ok(H.viewText(app).indexOf('broken.json') !== -1);
  assert.strictEqual(rows(app).length, 2);
});
