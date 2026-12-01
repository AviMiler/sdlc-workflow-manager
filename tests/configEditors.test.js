// Tests for js/ui/configEditors.js over the fake-DOM harness: list editors hide removed saved entries (restorable) and drop brand-new ones.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');

const plain = (x) => JSON.parse(JSON.stringify(x));
const ROLES = [{ id: 'qa', name: 'QA' }];

/** @returns {Promise<{el:Object, config:Object, rows:()=>Object[]}>} a config editor over a draft config */
async function setup(type, config, env) {
  const app = await H.boot();
  const el = app.VT.ui.configEditors.render(type, config, Object.assign({ roles: ROLES }, env || {}));
  const rows = () => findAll(el, (n) => /(^| )list-row( |$)/.test(n.className));
  return { el, config, rows };
}

test('removing a saved select option hides it (kept in config) and it can be restored', async () => {
  const r = await setup('select', { options: [{ id: 'opt_a', label: 'TEST' }, { id: 'opt_b', label: 'PROD' }], doneOptions: [] });
  H.click(byText(r.rows()[1], 'button', 'הסרה'));
  assert.deepStrictEqual(plain(r.config.options), [{ id: 'opt_a', label: 'TEST' }, { id: 'opt_b', label: 'PROD', hidden: true }]);
  assert.match(r.rows()[1].className, /is-hidden/);
  H.click(byText(r.rows()[1], 'button', 'שחזור'));
  assert.deepStrictEqual(plain(r.config.options), [{ id: 'opt_a', label: 'TEST' }, { id: 'opt_b', label: 'PROD' }]);
});

test('an entry added in this editor and removed again is dropped outright', async () => {
  const r = await setup('checklist', { entries: [{ id: 'ent_a', label: 'כניסה' }] });
  H.click(byText(r.el, 'button', '+ הוספה'));
  assert.strictEqual(r.config.entries.length, 2);
  H.click(byText(r.rows()[1], 'button', 'הסרה'));
  assert.deepStrictEqual(plain(r.config.entries), [{ id: 'ent_a', label: 'כניסה' }]);
});

test('env.isSaved decides which entries are saved: an unsaved one present at open is dropped, a saved one is hidden', async () => {
  const r = await setup('multiselect', { options: [{ id: 'opt_a', label: 'A' }, { id: 'opt_n', label: 'N' }], min: 1 }, { isSaved: (id) => id === 'opt_a' });
  H.click(byText(r.rows()[1], 'button', 'הסרה'));
  H.click(byText(r.rows()[0], 'button', 'הסרה'));
  assert.deepStrictEqual(plain(r.config.options), [{ id: 'opt_a', label: 'A', hidden: true }]);
});

test('the "done options" checkboxes skip hidden options unless already chosen', async () => {
  const r = await setup('select', { options: [{ id: 'opt_a', label: 'A' }, { id: 'opt_b', label: 'B', hidden: true }, { id: 'opt_c', label: 'C', hidden: true }], doneOptions: ['opt_c'] });
  const done = findAll(r.el, (n) => n.className === 'check-group')[0];
  assert.deepStrictEqual(findAll(done, (n) => n.tag === 'label').map((n) => textOf(n).trim()), ['A', 'C']);
});

// ---------- list_table columns editor ----------
const colRows = (el) => findAll(el, (n) => /(^| )col-row( |$)/.test(n.className));
const COLS = () => [
  { id: 'col_aaaaaaaa', label: 'שירות', kind: 'text', hidden: false },
  { id: 'col_bbbbbbbb', label: 'סביבה', kind: 'select', hidden: false, options: [{ id: 'opt_prod0001', label: 'ייצור' }] }
];
const listCfg = (columns) => ({ minRows: 1, allowNoContent: false, columns });

test('columns editor: "+ עמודה" adds an unsaved text column with a col_ id; typing sets its label', async () => {
  const r = await setup('list_table', listCfg([]));
  H.click(byText(r.el, 'button', '+ עמודה'));
  assert.strictEqual(r.config.columns.length, 1);
  assert.match(r.config.columns[0].id, /^col_[a-z0-9]{8}$/);
  assert.strictEqual(r.config.columns[0].kind, 'text');
  H.typeInto(findAll(colRows(r.el)[0], (n) => n.tag === 'input')[0], 'כמות');
  assert.strictEqual(r.config.columns[0].label, 'כמות');
});

test('columns editor: the kind of a saved column is locked, an unsaved one can change (a select column gets an options list, others lose it)', async () => {
  const r = await setup('list_table', listCfg(COLS()), { isSaved: (id) => id === 'col_aaaaaaaa' || id === 'col_bbbbbbbb' });
  assert.strictEqual(findAll(colRows(r.el)[0], (n) => n.tag === 'select')[0].disabled, true);
  H.click(byText(r.el, 'button', '+ עמודה'));
  const fresh = colRows(r.el)[2];
  const kind = findAll(fresh, (n) => n.tag === 'select')[0];
  assert.ok(!kind.disabled);
  H.setSelect(kind, 'select');
  assert.deepStrictEqual(plain(r.config.columns[2].options), []);
  H.setSelect(findAll(colRows(r.el)[2], (n) => n.tag === 'select')[0], 'number');
  assert.strictEqual(r.config.columns[2].kind, 'number');
  assert.strictEqual('options' in r.config.columns[2], false);
});

test('columns editor: removing a saved column hides it (restorable); an unsaved one is dropped outright', async () => {
  const r = await setup('list_table', listCfg(COLS()), { isSaved: (id) => id === 'col_aaaaaaaa' || id === 'col_bbbbbbbb' });
  H.click(byText(colRows(r.el)[0], 'button', 'הסרה'));
  assert.strictEqual(r.config.columns[0].hidden, true);
  assert.match(colRows(r.el)[0].className, /is-hidden/);
  H.click(byText(colRows(r.el)[0], 'button', 'שחזור'));
  assert.notStrictEqual(r.config.columns[0].hidden, true);
  H.click(byText(r.el, 'button', '+ עמודה'));
  H.click(byText(colRows(r.el)[2], 'button', 'הסרה'));
  assert.deepStrictEqual(r.config.columns.map((c) => c.id), ['col_aaaaaaaa', 'col_bbbbbbbb']);
});

test('columns editor: ↑/↓ reorder the columns', async () => {
  const r = await setup('list_table', listCfg(COLS()));
  H.click(byText(colRows(r.el)[1], 'button', '↑'));
  assert.deepStrictEqual(r.config.columns.map((c) => c.id), ['col_bbbbbbbb', 'col_aaaaaaaa']);
  H.click(byText(colRows(r.el)[0], 'button', '↓'));
  assert.deepStrictEqual(r.config.columns.map((c) => c.id), ['col_aaaaaaaa', 'col_bbbbbbbb']);
});

test('columns editor: a select column embeds the options editor (add an option, remove a saved one -> hidden)', async () => {
  const r = await setup('list_table', listCfg(COLS()), { isSaved: (id) => id !== 'opt_new' });
  const sel = colRows(r.el)[1];
  H.click(byText(sel, 'button', '+ הוספה'));
  assert.strictEqual(r.config.columns[1].options.length, 2);
  assert.match(r.config.columns[1].options[1].id, /^opt_[a-z0-9]{8}$/);
  const optRow = findAll(colRows(r.el)[1], (n) => /(^| )list-row( |$)/.test(n.className))[0];
  H.click(byText(optRow, 'button', 'הסרה'));
  assert.strictEqual(r.config.columns[1].options[0].hidden, true);
});

test('embed config editor: the height box carries the 200-1200 bounds from the schema and the url box edits config.url', async () => {
  const r = await setup('embed', { url: '', height: 480 });
  const inputs = findAll(r.el, (n) => n.tag === 'input');
  const num = inputs.find((n) => n.attrs.type === 'number');
  assert.strictEqual(num.attrs.min, '200');
  assert.strictEqual(num.attrs.max, '1200');
  H.typeInto(inputs.find((n) => n.attrs.type !== 'number'), 'https://a.b/x');
  assert.strictEqual(r.config.url, 'https://a.b/x');
});
