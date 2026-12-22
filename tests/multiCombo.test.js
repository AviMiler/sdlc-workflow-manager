// Tests for the multi-select combo (js/ui/multiCombo.js, SPEC 5.3 details / 5.7 filter): search, toggle, chips, keyboard, unknown ids, read-only, and its use in version details, the new-version form and the dashboard tag filter.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, fire, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const W = require('./helpers/permWorld.js');
const D = require('../js/model/dashboard.js');

const TAGS = [{ id: 'tag_a', label: 'קריטי' }, { id: 'tag_b', label: 'Security Fix' }, { id: 'tag_c', label: 'תשתית' }];
const cls = (n, c) => n.nodeType === 1 && String(n.className).split(' ').indexOf(c) !== -1;
const ofClass = (root, c) => findAll(root, (n) => cls(n, c));
const inputOf = (el) => findAll(el, (n) => n.tag === 'input')[0];
const optionsOf = (el) => findAll(el, (n) => n.attrs.role === 'option');
const optionTexts = (el) => optionsOf(el).map(textOf);
const chipTexts = (el) => ofClass(el, 'mc-chip-label').map(textOf);
const listOf = (el) => findAll(el, (n) => n.attrs.role === 'listbox')[0];
const key = (el, k) => fire(inputOf(el), 'keydown', { key: k });
const type = (el, v) => { const i = inputOf(el); i.value = v; fire(i, 'input'); };
const xBtn = (el, tag) => findAll(el, (n) => n.tag === 'button' && n.attrs['aria-label'] === 'הסר ' + tag)[0];

async function make(selected, o) {
  const app = await H.boot();
  const got = [];
  const el = app.VT.ui.multiCombo.create(TAGS, selected, (ids) => got.push(ids), o);
  return { app, el, got, doc: app.doc };
}

test('multiCombo: closed by default; focus opens a listbox with every option and aria-selected on the chosen ones', async () => {
  const { el } = await make(['tag_b']);
  assert.strictEqual(listOf(el).hidden, true);
  assert.strictEqual(inputOf(el).attrs['aria-expanded'], 'false');
  fire(inputOf(el), 'focus');
  assert.strictEqual(listOf(el).hidden, false);
  assert.strictEqual(inputOf(el).attrs['aria-expanded'], 'true');
  assert.deepStrictEqual(optionTexts(el), ['קריטי', 'Security Fix', 'תשתית']);
  assert.deepStrictEqual(optionsOf(el).map((o) => o.attrs['aria-selected']), ['false', 'true', 'false']);
  assert.strictEqual(inputOf(el).attrs.role, 'combobox');
});

test('multiCombo: typing filters by substring, case-insensitively and for Hebrew; no match shows "אין תוצאות"', async () => {
  const { el } = await make([]);
  type(el, 'secur');
  assert.deepStrictEqual(optionTexts(el), ['Security Fix']);
  type(el, 'SECURITY');
  assert.deepStrictEqual(optionTexts(el), ['Security Fix']);
  type(el, 'ריט');
  assert.deepStrictEqual(optionTexts(el), ['קריטי']);
  assert.strictEqual(listOf(el).hidden, false, 'typing opens the list');
  type(el, 'zzz');
  assert.deepStrictEqual(optionTexts(el), []);
  assert.ok(textOf(listOf(el)).indexOf('אין תוצאות') !== -1);
});

test('multiCombo: clicking an option toggles it, shows a chip with a labelled "×", reports ids in catalog order and clears the search', async () => {
  const { el, got } = await make([]);
  fire(inputOf(el), 'focus');
  H.click(optionsOf(el)[2]);
  H.click(optionsOf(el)[0]);
  assert.deepStrictEqual(got, [['tag_c'], ['tag_a', 'tag_c']], 'catalog order, as the checkboxes gave');
  assert.deepStrictEqual(chipTexts(el), ['קריטי', 'תשתית']);
  assert.ok(xBtn(el, 'קריטי') && textOf(xBtn(el, 'קריטי')) === '×');
  assert.deepStrictEqual(optionsOf(el).map((o) => o.attrs['aria-selected']), ['true', 'false', 'true']);
  H.click(optionsOf(el)[0]);
  assert.deepStrictEqual(got[2], ['tag_c'], 'clicking a chosen option removes it');
  type(el, 'תש');
  H.click(optionsOf(el)[0]);
  assert.strictEqual(inputOf(el).value, '', 'the search is cleared after a pick');
});

test('multiCombo: "×" removes just that chip', async () => {
  const { el, got } = await make(['tag_a', 'tag_b', 'tag_c']);
  H.click(xBtn(el, 'Security Fix'));
  assert.deepStrictEqual(got, [['tag_a', 'tag_c']]);
  assert.deepStrictEqual(chipTexts(el), ['קריטי', 'תשתית']);
  assert.strictEqual(listOf(el).hidden, true, 'removing a chip does not open the list');
});

test('multiCombo: Backspace on an empty search removes the last chip; with text it does not', async () => {
  const { el, got } = await make(['tag_a', 'tag_c']);
  type(el, 'x');
  key(el, 'Backspace');
  assert.deepStrictEqual(got, []);
  type(el, '');
  key(el, 'Backspace');
  assert.deepStrictEqual(got, [['tag_a']]);
  key(el, 'Backspace');
  key(el, 'Backspace');
  assert.deepStrictEqual(got, [['tag_a'], []], 'nothing left to remove');
});

test('multiCombo: arrows move the active option (aria-activedescendant), wrapping; Enter toggles it', async () => {
  const { el, got } = await make([]);
  key(el, 'ArrowDown'); // opens
  assert.strictEqual(listOf(el).hidden, false);
  const activeId = () => inputOf(el).attrs['aria-activedescendant'];
  assert.strictEqual(activeId(), optionsOf(el)[0].attrs.id);
  key(el, 'ArrowDown');
  assert.strictEqual(activeId(), optionsOf(el)[1].attrs.id);
  assert.ok(cls(optionsOf(el)[1], 'is-active'));
  key(el, 'Enter');
  assert.deepStrictEqual(got, [['tag_b']]);
  key(el, 'ArrowUp');
  key(el, 'ArrowUp');
  assert.strictEqual(activeId(), optionsOf(el)[2].attrs.id, 'wraps to the last option');
  type(el, 'קריטי');
  key(el, 'Enter');
  assert.deepStrictEqual(got[1], ['tag_a', 'tag_b'], 'Enter picks the first match of a search');
});

test('multiCombo: Esc closes the list; a click outside closes it, a click inside does not', async () => {
  const { el, doc } = await make([]);
  fire(inputOf(el), 'focus');
  key(el, 'Escape');
  assert.strictEqual(listOf(el).hidden, true);
  assert.strictEqual(inputOf(el).attrs['aria-activedescendant'], undefined);
  fire(inputOf(el), 'focus');
  (doc.listeners.mousedown || []).forEach((fn) => fn({ target: optionsOf(el)[0] }));
  assert.strictEqual(listOf(el).hidden, false, 'a press inside the control keeps it open');
  (doc.listeners.mousedown || []).forEach((fn) => fn({ target: doc.createElement('div') }));
  assert.strictEqual(listOf(el).hidden, true);
  assert.strictEqual((doc.listeners.mousedown || []).length, 0, 'the document listener is removed on close');
});

test('multiCombo: an id missing from the catalog shows as a chip that says it was deleted (never the id), can be removed, and survives other changes', async () => {
  const { el, got } = await make(['tag_gone', 'tag_a']);
  assert.deepStrictEqual(chipTexts(el), ['קריטי', 'תגית שנמחקה']);
  fire(inputOf(el), 'focus');
  assert.deepStrictEqual(optionTexts(el), ['קריטי', 'Security Fix', 'תשתית'], 'an unknown id is not offered');
  H.click(optionsOf(el)[1]);
  assert.deepStrictEqual(got[0], ['tag_a', 'tag_b', 'tag_gone']);
  H.click(xBtn(el, 'תגית שנמחקה'));
  assert.deepStrictEqual(got[1], ['tag_a', 'tag_b']);
});

test('multiCombo: garbage selections never crash; an empty catalog with nothing chosen shows the old hint', async () => {
  const { app } = await make([]);
  const M = app.VT.ui.multiCombo;
  assert.ok(M.create(TAGS, null, () => {}));
  assert.ok(M.create(TAGS, [1, null, 'tag_a', 'tag_a'], () => {}));
  assert.ok(textOf(M.create([], [], () => {})).indexOf('אין תגיות') !== -1);
  assert.deepStrictEqual(chipTexts(M.create([], ['tag_x'], () => {})), ['תגית שנמחקה']);
});

test('multiCombo: read-only is plain chips: no input, no "×", no buttons', async () => {
  const { el } = await make(['tag_a', 'tag_gone'], { readOnly: true });
  assert.deepStrictEqual(findAll(el, (n) => n.tag === 'input' || n.tag === 'button').length, 0);
  assert.strictEqual(textOf(el), 'קריטיתגית שנמחקה');
  const { el: none } = await make([], { readOnly: true });
  assert.strictEqual(textOf(none), '—');
});

// ---- the screens that use it -------------------------------------------------------------------------------------------------

const CATALOG = [{ id: 'tag_a', name: 'קריטי' }, { id: 'tag_b', name: 'Security Fix' }, { id: 'tag_c', name: 'תשתית' }];
async function bootWorld(setup, opts) {
  const w = W.world({ enforcement: 'off' });
  const o = opts || {};
  if (setup) setup(w);
  const mem = H.createDataFolder();
  H.seedWorld(mem, w);
  const settings = mem.peek('config/settings.json');
  settings.tags.list = CATALOG.map((t) => Object.assign({}, t));
  mem.put('config/settings.json', JSON.stringify(settings));
  const app = await H.boot({ fakeFs: mem, storage: { 'vt.userId': 'usr_lead0001' }, hash: o.hash });
  app.w = w;
  return app;
}

test('version details: the tags row is the combo; picking saves the same value shape as the checkboxes did; an unknown stored id shows and can be removed', async () => {
  const app = await bootWorld((w) => { w.docs.a1.meta.tags.value = ['tag_gone']; w.docs.a1.meta.tags.by = { id: 'usr_lead0001', name: 'ראש צוות' }; /* own edit: no override note */ }, { hash: '#/version?file=' + encodeURIComponent(W.world().files.a1) });
  const row = H.rowByLabel(app.$('view'), 'תגיות');
  assert.ok(inputOf(row) && listOf(row), 'a combo, not checkboxes');
  assert.strictEqual(findAll(row, (n) => n.tag === 'input' && n.attrs.type === 'checkbox').length, 0);
  assert.deepStrictEqual(chipTexts(row), ['תגית שנמחקה']);
  fire(inputOf(row), 'focus');
  H.click(optionsOf(row).find((o) => textOf(o) === 'תשתית'));
  H.click(optionsOf(row).find((o) => textOf(o) === 'קריטי'));
  H.click(xBtn(row, 'תגית שנמחקה'));
  const savebars = ofClass(app.$('view'), 'savebar'); // the structure editor has its own, hidden; the form's is the last
  H.click(byText(savebars[savebars.length - 1], 'button', 'שמירה'));
  await H.flush();
  assert.deepStrictEqual(app.mem.peek('versions/' + W.world().files.a1).meta.tags.value, ['tag_a', 'tag_c']);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('version details: a user who cannot edit the details sees plain chips', async () => {
  const w0 = W.world({ enforcement: 'off' });
  const app = await bootWorld((w) => { w.docs.a1.meta.tags.value = ['tag_a']; }, { hash: '#/version?file=' + encodeURIComponent(w0.files.a1) });
  assert.ok(inputOf(H.rowByLabel(app.$('view'), 'תגיות')), 'editable while enforcement is off');
  const ro = await H.bootAs('usr_sys00001', { world: Object.assign(W.world({ enforcement: 'on' }), {}), hash: '#/version?file=' + encodeURIComponent(w0.files.a1) });
  const row = H.rowByLabel(ro.$('view'), 'תגיות');
  assert.ok(row, 'the row is shown');
  assert.strictEqual(findAll(row, (n) => n.tag === 'input' || n.tag === 'button').length, 0, 'no input, no "×"');
});

test('new version form: the tags field is the combo and the created file stores the picked ids', async () => {
  const app = await bootWorld();
  await app.VT.ui.app.ctx.nav('versionNew');
  await H.flush();
  const view = app.$('view');
  const row = H.rowByLabel(view, 'תגיות');
  assert.ok(inputOf(row) && listOf(row));
  fire(inputOf(row), 'focus');
  H.click(optionsOf(row).find((o) => textOf(o) === 'תשתית'));
  H.click(optionsOf(row).find((o) => textOf(o) === 'קריטי'));
  H.typeInto(H.inputs(H.rowByLabel(view, 'שם הגירסה'))[0], 'עם תגיות');
  H.typeInto(H.inputs(H.rowByLabel(view, 'מספר גירסה'))[0], '9.9.9');
  H.chooseTemplate(view);
  H.click(byText(view, 'button', 'צור גירסה'));
  await H.flush();
  const file = Array.from(app.mem.files.keys()).find((k) => k.startsWith('versions/') && app.mem.peek(k).meta.versionNumber.value === '9.9.9');
  assert.ok(file, app.errorToasts().join('|'));
  assert.deepStrictEqual(app.mem.peek(file).meta.tags.value, ['tag_a', 'tag_c']);
});

const dataRows = (app) => findAll(app.$('view'), (n) => / vrow( |$)/.test(' ' + n.className));

test('dashboard filter: the tags filter is the combo; one tag gives the same rows as the old single select, several match any of them, "×" clears', async () => {
  const app = await bootWorld((w) => { w.docs.a1.meta.tags.value = ['tag_a']; w.docs.a2.meta.tags.value = ['tag_b']; w.docs.b1.meta.tags.value = ['tag_c']; });
  const pill = ofClass(app.$('view'), 'filter-tags')[0];
  assert.ok(pill && inputOf(pill) && listOf(pill), 'a combo in the filter bar');
  assert.strictEqual(findAll(pill, (n) => n.tag === 'select').length, 0);
  const all = dataRows(app).length;
  assert.strictEqual(all, 3);
  fire(inputOf(pill), 'focus');
  H.click(optionsOf(pill).find((o) => textOf(o) === 'קריטי'));
  await H.flush();
  assert.strictEqual(dataRows(app).length, 1);
  assert.deepStrictEqual(JSON.parse(app.store.get('vt.dashboardFilters')).tag, ['tag_a']);
  H.click(optionsOf(pill).find((o) => textOf(o) === 'תשתית'));
  await H.flush();
  assert.strictEqual(dataRows(app).length, 2, 'any of the chosen tags');
  H.click(xBtn(pill, 'קריטי'));
  H.click(xBtn(pill, 'תשתית'));
  await H.flush();
  assert.strictEqual(dataRows(app).length, all);
  assert.strictEqual(JSON.parse(app.store.get('vt.dashboardFilters')).tag, '', 'no tag = no restriction, as before');
});

test('dashboard model: tag filter keeps the single-id result and accepts a list (any match); stored text from the old single select still works', () => {
  const rows = [{ id: 'x', tagIds: ['t1'] }, { id: 'y', tagIds: ['t2', 't3'] }, { id: 'z', tagIds: [] }];
  const ids = (f) => D.filterRows(rows, f).map((r) => r.id).join('');
  assert.strictEqual(ids({ tag: 't2' }), 'y');
  assert.strictEqual(ids({ tag: ['t2'] }), 'y');
  assert.strictEqual(ids({ tag: ['t1', 't3'] }), 'xy');
  assert.strictEqual(ids({ tag: [] }), 'xyz');
  assert.strictEqual(ids({ tag: ['gone'] }), '');
  assert.strictEqual(D.parseFilters('{"tag":"t2"}').tag, 't2');
  assert.deepStrictEqual(D.parseFilters(D.serializeFilters({ tag: ['t1', ' ', 't1', 7, 't2'] })).tag, ['t1', 't2']);
  assert.strictEqual(D.parseFilters('{"tag":[]}').tag, '');
});
