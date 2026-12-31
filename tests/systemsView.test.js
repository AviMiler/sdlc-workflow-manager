// The systems screen (SPEC 5.18) in the booted page over the real API: rail tab, owners, live and archived versions, history fold, chart to card, search, archive failure.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const W = require('./helpers/permWorld.js');

const LEAD = 'usr_lead0001'; // owner of system A
const BOSS = 'usr_boss0001'; // products.manage

/** permWorld plus seven released versions of system A in the archive. */
function world() {
  const w = W.world();
  w.archive = {};
  for (let i = 1; i <= 7; i += 1) {
    const v = W.makeVersion('prd_a1b2c3d4', '3.' + i + '.0', {}, { status: 'released' });
    v.doc.meta.status.at = '2025-0' + i + '-10T12:00:00.000Z';
    w.archive['2025/' + v.file] = v.doc;
  }
  return w;
}
const open = async (user, opts) => {
  const app = await H.bootAs(user, Object.assign({ world: world(), hash: '#/systems' }, opts || {}));
  await H.flush();
  return app;
};
const cards = (app) => H.ofClass(app.$('view'), 'sys-card');
const card = (app, id) => cards(app).find((c) => c.dataset.system === id);
const links = (root) => H.ofClass(root, 'sys-ver');

test('systems screen: deep link and rail tab; owners, a missing owner with a settings link, active and archived versions', async () => {
  const app = await open(BOSS);
  assert.ok(H.tab(app, 'מצב המערכות'));
  const a = card(app, 'prd_a1b2c3d4');
  const b = card(app, 'prd_bbbbbbbb');
  assert.ok(textOf(a).indexOf('ראש צוות') !== -1, 'the owner is named');
  assert.ok(textOf(b).indexOf('לא הוגדר אחראי') !== -1);
  assert.ok(findAll(b, (n) => n.tag === 'a' && textOf(n) === 'להגדרות').length === 1);
  assert.strictEqual(links(a).filter((n) => !H.hasClass(n, 'is-past')).length, 2);
  const past = links(a).filter((n) => H.hasClass(n, 'is-past'));
  assert.strictEqual(past.length, 5, 'long history is folded');
  assert.ok(past[0].attrs.href.indexOf('#/version?file=archive%2F2025%2F') === 0 && past[0].attrs.href.indexOf('archived=1') !== -1, past[0].attrs.href);
  H.click(H.btnNamed(a, 'הצגת כל ההיסטוריה (7)'));
  assert.strictEqual(links(a).filter((n) => H.hasClass(n, 'is-past')).length, 7);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('systems screen: no settings link for a user who may not edit systems', async () => {
  const app = await open(LEAD);
  assert.ok(textOf(card(app, 'prd_bbbbbbbb')).indexOf('לא הוגדר אחראי') !== -1);
  assert.strictEqual(findAll(app.$('view'), (n) => n.tag === 'a' && textOf(n) === 'להגדרות').length, 0);
});

test('systems screen: search filters the cards, and a click on the chart shows the system again and focuses its card', async () => {
  const app = await open(BOSS);
  const search = findAll(app.$('view'), (n) => n.tag === 'input')[0];
  H.typeInto(search, 'חיוב');
  assert.deepStrictEqual(cards(app).map((c) => c.dataset.system), ['prd_bbbbbbbb']);
  H.click(H.ofClass(app.$('view'), 'sys-bar-row').find((n) => n.dataset.system === 'prd_a1b2c3d4'));
  assert.strictEqual(cards(app).length, 2);
  assert.strictEqual(search.value, '');
});

test('systems screen: an archive that cannot be read is said, and no partial history or chart is shown as full', async () => {
  const mem = H.createDataFolder();
  mem.hooks.failList = (dir) => dir === 'archive';
  const app = await H.bootAs(BOSS, { fakeFs: mem, world: world(), hash: '#/systems' });
  await H.flush();
  const text = H.viewText(app);
  assert.ok(text.indexOf('הארכיון לא נקרא, ולכן ההיסטוריה המוצגת חלקית') !== -1);
  assert.ok(text.indexOf('ולכן הגרף אינו מוצג') !== -1);
  assert.ok(textOf(card(app, 'prd_a1b2c3d4')).indexOf('שחרור אחרוןלא ידוע') !== -1);
  assert.strictEqual(H.ofClass(app.$('view'), 'sys-months').length, 0);
});

test('systems screen: a corrupt version file gets a banner and the rest is shown', async () => {
  const mem = H.createDataFolder();
  mem.put('versions/broken.json', '{');
  const app = await H.bootAs(BOSS, { fakeFs: mem, world: world(), hash: '#/systems' });
  await H.flush();
  assert.ok(H.viewText(app).indexOf('broken.json') !== -1);
  assert.strictEqual(cards(app).length, 2);
});
