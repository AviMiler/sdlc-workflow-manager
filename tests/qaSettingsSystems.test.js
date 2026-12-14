// QA 52: one "מערכות" card per system (name+colour, owners with search, risk rule, actions); form errors in the settings screen are a line in the card, never a toast.
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const W = require('./helpers/permWorld.js');

const BOSS = 'usr_boss0001';
const open = async () => { const app = await H.bootAs(BOSS, { world: W.world(), hash: '#/settings' }); await H.flush(); return app; };
const titles = (app) => findAll(app.$('view'), (n) => n.tag === 'h3').map((n) => textOf(n).trim());

test('settings: systems, owners and risk rule are ONE card; no separate owners / risk cards', async () => {
  const app = await open();
  const t = titles(app);
  assert.strictEqual(t.filter((x) => x === 'מערכות').length, 1);
  assert.ok(t.indexOf('אחראי מערכת') === -1 && t.indexOf('כלל סיכון לפי מערכת') === -1, t.join('|'));
  const row = findAll(W.cardOf(app, 'מערכות'), (n) => n.tag === 'tr' && n.dataset.product === W.PRD_A)[0];
  assert.ok(row, 'a row per system');
  assert.ok(findAll(row, (n) => n.tag === 'input' && n.attrs.type === 'number').length === 1, 'risk days in the same row');
  assert.ok(findAll(row, (n) => n.tag === 'input' && n.attrs.type === 'checkbox').length === 2);
  assert.ok(textOf(row).indexOf('שינוי שם') !== -1, 'actions in the same row');
});

test('settings: a duplicate system name shows an inline error in the card, not a toast', async () => {
  const app = await open();
  const card = W.cardOf(app, 'מערכות');
  const input = findAll(card, (n) => n.tag === 'input' && n.attrs.type !== 'number' && n.attrs.type !== 'checkbox' && /מערכת חדשה/.test(n.attrs.placeholder || ''))[0];
  input.value = W.PRODUCTS[0].name;
  H.click(findAll(card, (n) => n.tag === 'button' && textOf(n).trim() === '+ הוספה')[0]);
  await H.flush();
  assert.deepStrictEqual(app.errorToasts(), []);
  const alerts = findAll(W.cardOf(app, 'מערכות'), (n) => n.attrs.role === 'alert' && !n.hidden);
  assert.ok(alerts.some((n) => /כבר קיימת/.test(textOf(n))), 'inline message');
});
