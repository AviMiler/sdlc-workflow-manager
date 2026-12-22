// Tests of the compact field row (js/ui/fieldRow.js: which fields start as one line, opening, never collapsing while open, the "⋯" menu), of the `field` route param (js/ui/versionForm.js), of the My Tasks order (js/ui/myTasks.js) and of the stage dates group (js/ui/versionDetailsDrawer.js).
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, fire, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const E = require('../js/core/elements.js');
const { makeVersionDoc, item, DANA, T0 } = require('./helpers/fixtures.js');

const VFILE = 'ver_compact.json';
const withValue = (it, value) => { it.value = E.newElement(Object.assign({ data: {}, na: null }, value), DANA, T0); return it; };
const has = (n, cls) => String(n.className).split(' ').indexOf(cls) !== -1;
const all = (root, cls) => findAll(root, (n) => has(n, cls));

/** Signs in and opens a version whose first stage holds `items`; params are added to the route. */
async function open(items, edit, params) {
  const app = await H.bootSignedIn();
  app.win.setTimeout = () => 0;
  const doc = makeVersionDoc();
  doc.stages[0].items = items;
  if (edit) edit(doc);
  app.mem.put('versions/' + VFILE, JSON.stringify(doc));
  await app.VT.ui.app.ctx.nav('version', Object.assign({ file: VFILE }, params));
  await H.flush();
  return app;
}
const rowOf = (app, label) => all(app.$('view'), 'field-row').find((n) => all(n, 'field-name').some((x) => textOf(x) === label));
const compactValue = (app, label) => textOf(all(rowOf(app, label), 'field-compact-value')[0]);
const textInput = (row) => H.inputs(row).find((n) => n.attrs.type === 'text');
const menuItem = (row, label) => findAll(row, (n) => n.attrs.role === 'menuitem' && textOf(n).trim() === label)[0];

test('compact: a completed field starts as one line with its value as text; an incomplete one stays open', async () => {
  const app = await open([
    withValue(item('itm_text0001', 'text', 'ענף'), { data: { text: 'release/4.2' } }),
    withValue(item('itm_date0001', 'date', 'תאריך'), { data: { date: '2026-12-25' } }),
    withValue(item('itm_text0002', 'text', 'לא רלוונטי כאן', { allowNA: true }), { na: { reason: 'אין שינוי' } }),
    item('itm_text0003', 'text', 'ריק')
  ]);
  assert.ok(has(rowOf(app, 'ענף'), 'is-compact'));
  assert.strictEqual(compactValue(app, 'ענף'), 'release/4.2');
  assert.strictEqual(compactValue(app, 'תאריך'), '25/12/2026');
  assert.strictEqual(compactValue(app, 'לא רלוונטי כאן'), 'לא רלוונטי: אין שינוי');
  assert.ok(!has(rowOf(app, 'ריק'), 'is-compact'));
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('compact: a safe link is clickable in the line itself, beside the button (never inside it); the row stays compact', async () => {
  const app = await open([
    withValue(item('itm_link0001', 'link', 'קישור'), { data: { url: 'https://jira.corp/x', label: 'ABC-1' } }),
    withValue(item('itm_link0002', 'link', 'נתיב'), { data: { url: '\\\\server\\share' } }),
    withValue(item('itm_link0003', 'link', 'לא רלוונטי כאן', { allowNA: true }), { data: { url: 'https://jira.corp/y' }, na: { reason: 'אין' } })
  ]);
  const row = rowOf(app, 'קישור');
  assert.ok(has(row, 'is-compact'));
  const link = all(row, 'field-compact-link')[0];
  assert.strictEqual(link.tag, 'a');
  assert.strictEqual(link.hidden, false);
  assert.strictEqual(textOf(link), 'ABC-1');
  assert.strictEqual(link.attrs.href, 'https://jira.corp/x');
  assert.strictEqual(link.attrs.target, '_blank');
  assert.match(link.attrs.rel, /noopener/);
  assert.strictEqual(all(all(row, 'field-compact')[0], 'field-compact-link').length, 0);
  assert.strictEqual(compactValue(app, 'קישור'), '');
  H.click(link);
  assert.ok(has(row, 'is-compact'), 'following the link does not open the field');
  ['נתיב', 'לא רלוונטי כאן'].forEach((label) => {
    assert.strictEqual(all(rowOf(app, label), 'field-compact-link')[0].hidden, true, label);
    assert.notStrictEqual(compactValue(app, label), '', label);
  });
});

test('compact: warnings, locks and value problems keep a completed field open', async () => {
  const app = await open([
    item('itm_task0001', 'task', 'קודם'),
    withValue(item('itm_text0001', 'text', 'עם אזהרה', { dependsOn: [{ itemId: 'itm_task0001', mode: 'warn' }] }), { data: { text: 'א' } }),
    withValue(item('itm_text0002', 'text', 'נעול', { dependsOn: [{ itemId: 'itm_task0001', mode: 'block' }] }), { data: { text: 'ב' } }),
    withValue(item('itm_test0001', 'testResults', 'בדיקות', { config: { maxFailed: 0 } }), { data: { total: 1, passed: 5, failed: 0, blocked: 0 } })
  ]);
  ['עם אזהרה', 'נעול', 'בדיקות'].forEach((label) => assert.ok(!has(rowOf(app, label), 'is-compact'), label));
});

test('compact: clicking opens the editor and moves the focus into it; the field stays open after an edit and collapses again after the save', async () => {
  const app = await open([withValue(item('itm_text0001', 'text', 'ענף'), { data: { text: 'main' } })]);
  const row = () => rowOf(app, 'ענף');
  H.click(all(row(), 'field-compact')[0]);
  assert.ok(!has(row(), 'is-compact'));
  assert.strictEqual(app.win.document.activeElement, textInput(row()));
  H.typeInto(textInput(row()), 'release');
  assert.ok(!has(row(), 'is-compact'));
  assert.ok(has(row(), 'dirty'));
  H.click(H.btnNamed(H.savebarOf(app), 'שמירה'));
  await H.flush();
  findAll(app.$('modal-root'), (n) => n.tag === 'textarea').forEach((t) => H.typeInto(t, 'עדכון'));
  const confirm = byText(app.$('modal-root'), 'button', 'שמירה');
  if (confirm) { H.click(confirm); await H.flush(); }
  assert.strictEqual(app.mem.peek('versions/' + VFILE).stages[0].items[0].value.data.text, 'release');
  assert.ok(has(row(), 'is-compact'), 'the form was rebuilt after the save');
});

test('compact: an unsaved field is still open after a redraw, the others are one line', async () => {
  const app = await open([
    withValue(item('itm_text0001', 'text', 'ענף'), { data: { text: 'main' } }),
    withValue(item('itm_text0002', 'text', 'אחר'), { data: { text: 'x' } })
  ]);
  H.click(all(rowOf(app, 'ענף'), 'field-compact')[0]);
  H.typeInto(textInput(rowOf(app, 'ענף')), 'mine');
  H.click(byText(app.$('view'), 'button', 'טופס')); // tab click = redraw
  assert.ok(!has(rowOf(app, 'ענף'), 'is-compact'), 'unsaved data is never collapsed');
  assert.ok(has(rowOf(app, 'אחר'), 'is-compact'));
});

test('compact: "לא רלוונטי" from the menu of a compact field opens it and shows the reason input, which gets the focus; the menu then offers to cancel it', async () => {
  const app = await open([withValue(item('itm_text0001', 'text', 'ענף', { allowNA: true }), { data: { text: 'main' } })]);
  const row = () => rowOf(app, 'ענף');
  assert.ok(has(row(), 'is-compact'));
  fire(menuItem(row(), 'סימון כ"לא רלוונטי"'), 'click');
  assert.ok(!has(row(), 'is-compact'));
  const reason = H.inputs(row()).find((n) => n.attrs['aria-label'] === 'סיבת "לא רלוונטי"');
  assert.strictEqual(app.win.document.activeElement, reason);
  assert.strictEqual(all(row(), 'na-row')[0].hidden, false);
  fire(menuItem(row(), 'ביטול "לא רלוונטי"'), 'click');
  assert.strictEqual(all(row(), 'na-row')[0].hidden, true);
});

test('footer strip: hidden while there is nothing to say; the responsible people are on the label line', async () => {
  const app = await open([item('itm_text0001', 'text', 'ריק')]);
  const row = rowOf(app, 'ריק');
  assert.strictEqual(all(row, 'field-meta')[0].hidden, true);
  assert.match(textOf(all(row, 'field-label')[0]), /אחראי: /);
  H.typeInto(textInput(row), 'a');
  assert.strictEqual(all(row, 'field-meta')[0].hidden, false);
});

test('field route param: the field is opened, highlighted and focused; an unknown id is ignored', async () => {
  const items = () => [withValue(item('itm_text0001', 'text', 'ענף'), { data: { text: 'main' } })];
  const app = await open(items(), null, { field: 'itm_text0001' });
  const row = rowOf(app, 'ענף');
  assert.ok(has(row, 'is-target'));
  assert.ok(!has(row, 'is-compact'));
  assert.strictEqual(app.win.document.activeElement, row);
  const other = await open(items(), null, { field: 'itm_nothing1' });
  assert.ok(!has(rowOf(other, 'ענף'), 'is-target'));
  assert.ok(has(rowOf(other, 'ענף'), 'is-compact'));
  assert.deepStrictEqual(other.errorToasts(), []);
});

test('my tasks: groups come by planned release, earliest first, without a date last', async () => {
  const app = await H.bootSignedIn();
  const me = app.VT.ui.app.ctx.user.id;
  const make = (id, plannedRelease) => {
    const doc = makeVersionDoc();
    doc.id = id;
    doc.meta.name.value = id;
    doc.meta.plannedRelease.value = plannedRelease;
    doc.team = { ['dev:' + me]: E.newElement({ hidden: false }, DANA, T0) };
    doc.stages[0].items = [item('itm_text0001', 'text', 'שדה', { performers: ['dev'] })];
    return { state: 'ok', file: id + '.json', doc };
  };
  const groups = app.VT.ui.myTasks.groupTasks(app.VT.ui.app.ctx, [make('ver_none0001', ''), make('ver_late0001', '2027-02-01'), make('ver_soon0001', '2026-12-01')]);
  assert.deepStrictEqual(Array.from(groups, (g) => g.id), ['ver_soon0001', 'ver_late0001', 'ver_none0001']);
});

test('my tasks: one task reads "משימה אחת" on the group and in the subtitle', async () => {
  const app = await H.bootSignedIn();
  const me = app.VT.ui.app.ctx.user.id;
  const doc = makeVersionDoc();
  doc.team = { ['dev:' + me]: E.newElement({ hidden: false }, DANA, T0) };
  doc.stages[0].items = [item('itm_text0001', 'text', 'שדה', { performers: ['dev'] })];
  doc.stages.slice(1).forEach((s) => { s.items = []; });
  app.mem.put('versions/' + VFILE, JSON.stringify(doc));
  await app.VT.ui.app.ctx.nav('myTasks');
  await H.flush();
  assert.strictEqual(textOf(all(app.$('view'), 'task-group-n')[0]), 'משימה אחת');
  assert.match(textOf(all(app.$('view'), 'view-subtitle')[0]), /^משימה אחת בשלב הנוכחי/);
});

test('version details: the stage dates are one group, closed, counting the dates set; it opens by itself for an invalid stored date', async () => {
  const items = () => [item('itm_text0001', 'text', 'ריק')];
  const group = (app) => all(app.$('view'), 'vh-dates')[0];
  const app = await open(items(), (doc) => { doc.stages[0].def.targetDate = '2026-12-30'; });
  assert.strictEqual(group(app).tag, 'details');
  assert.strictEqual(group(app).open, false);
  assert.match(textOf(all(group(app), 'vh-dates-count')[0]), new RegExp('^1 מתוך ' + makeVersionDoc().stages.length + ' מוגדרים$'));
  const bad = await open(items(), (doc) => { doc.stages[0].def.targetDate = '2026-02-31'; });
  assert.strictEqual(group(bad).open, true);
  assert.match(textOf(group(bad)), /התאריך השמור אינו תקין: 2026-02-31/);
});
