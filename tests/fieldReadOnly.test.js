// Tests for js/ui/fieldReadOnly.js + fieldRow.js (SPEC 5.10 "a field that cannot be edited is data, not a field"): a non-editor gets plain text ("—" when empty), no controls; editors are unchanged.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const E = require('../js/core/elements.js');
const L = require('../js/model/listTypes.js');
const { makeVersionDoc, item, DANA, YOSI, T0 } = require('./helpers/fixtures.js');

const VFILE = 'ver_ro.json';
const withValue = (it, value) => { it.value = E.newElement(Object.assign({ data: {}, na: null, dueDate: null }, value), DANA, T0); return it; };
const entry = (data) => E.newElement({ data }, DANA, T0);
const options = [{ id: 'o1', label: 'אפשרות א', hidden: false }, { id: 'o2', label: 'אפשרות ב', hidden: false }];

/** Items of the representative types; `filled` decides whether they carry values. */
function items(filled) {
  const v = (value) => (filled ? value : {});
  return [
    withValue(item('itm_text0001', 'text', 'שדה טקסט'), v({ data: { text: 'main' } })),
    withValue(item('itm_date0001', 'date', 'שדה תאריך'), v({ data: { date: '2026-12-24' } })),
    withValue(item('itm_sel00001', 'select', 'שדה בחירה', { config: { options, doneOptions: [] } }), v({ data: { selected: 'o2' } })),
    withValue(item('itm_task0001', 'task', 'שדה משימה'), v({ data: { done: true } })),
    withValue(item('itm_chk00001', 'checklist', 'שדה צקליסט', { config: { entries: [{ id: 'e1', label: 'פריט ראשון', hidden: false }, { id: 'e2', label: 'פריט שני', hidden: false }] } }),
      v({ entries: { e1: entry({ checked: true }) } })),
    withValue(item('itm_list0001', 'list_text', 'שדה רשימה', { config: L.defaultConfig('list_text') }), v({ entries: { row_aaaaaaaa: E.newElement({ hidden: false, order: 10, data: { text: 'שורה ראשונה' } }, DANA, T0) } })),
    withValue(item('itm_appr0001', 'approval', 'שדה אישור', { performers: ['qa'] }), v({ data: { decision: 'approved' } })),
    withValue(item('itm_gng00001', 'gonogo', 'שדה החלטה', { performers: ['qa', 'dev'] }), v({ entries: { qa: entry({ vote: 'go' }) } }))
  ];
}

/** Opens the version with the given items; `readOnly` = the user may not edit anything (like a newer-schema file). */
async function open(filled, readOnly) {
  const app = await H.bootSignedIn();
  app.win.setTimeout = () => 0;
  app.VT.ui.app.ctx.readOnly = !!readOnly;
  const doc = makeVersionDoc();
  doc.stages[0].items = items(filled);
  app.mem.put('versions/' + VFILE, JSON.stringify(doc));
  await app.VT.ui.app.ctx.nav('version', { file: VFILE });
  await H.flush();
  return app;
}
const rowOf = (app, label) => findAll(app.$('view'), (n) => /(^| )field-row( |$)/.test(n.className) && textOf(n).indexOf(label) !== -1)[0];
const controls = (el) => findAll(el, (n) => ['input', 'select', 'textarea', 'fieldset'].indexOf(n.tag) !== -1 || (n.tag === 'button' && ['field-compact', 'menu-item', 'btn btn-ghost btn-icon menu-trigger'].indexOf(n.className) === -1)); // opening the row and its "⋯" menu are not editors
const LABELS = ['שדה טקסט', 'שדה תאריך', 'שדה בחירה', 'שדה משימה', 'שדה צקליסט', 'שדה רשימה', 'שדה אישור', 'שדה החלטה'];

test('a non-editor sees every representative type as text: no input, select, button or fieldset (the due date and the responsible people included)', async () => {
  const app = await open(true, true);
  LABELS.forEach((label) => {
    const row = rowOf(app, label);
    assert.ok(row, label);
    assert.deepStrictEqual(controls(row).map((n) => n.tag + '.' + n.className), [], label + ': no controls');
    assert.match(String(row.className), /is-readonly/);
  });
  const text = (label) => textOf(findAll(rowOf(app, label), (n) => n.className === 'field-value')[0]);
  assert.match(text('שדה טקסט'), /main/);
  assert.match(text('שדה תאריך'), /24\/12\/2026/);
  assert.match(text('שדה בחירה'), /אפשרות ב/);
  assert.match(text('שדה משימה'), /בוצע/);
  assert.match(text('שדה צקליסט'), /☑ פריט ראשון/);
  assert.match(text('שדה צקליסט'), /☐ פריט שני/);
  assert.match(text('שדה רשימה'), /שורה ראשונה/);
  assert.match(text('שדה אישור'), /אושר/);
  assert.match(text('שדה החלטה'), /QA: Go/);
  assert.match(text('שדה החלטה'), /: ממתין/);
  assert.match(textOf(rowOf(app, 'שדה טקסט')), /אחראי: —/);
});

test('an empty value is a dash, for every representative type', async () => {
  const app = await open(false, true);
  ['שדה טקסט', 'שדה תאריך', 'שדה בחירה', 'שדה רשימה'].forEach((label) => {
    assert.strictEqual(textOf(findAll(rowOf(app, label), (n) => n.className === 'field-value')[0]).trim(), '—', label);
  });
  assert.match(textOf(findAll(rowOf(app, 'שדה משימה'), (n) => n.className === 'field-value')[0]), /לא בוצע/);
});

test('a due date and the responsible people (derived from the team positions of the field) are text for a user who may not edit them; a legacy value.assignee is ignored', async () => {
  const app = await H.bootSignedIn();
  app.win.setTimeout = () => 0;
  app.VT.ui.app.ctx.readOnly = true;
  const doc = makeVersionDoc();
  doc.stages[0].items = [withValue(item('itm_text0001', 'text', 'שדה טקסט'), { data: { text: 'x' }, dueDate: '2026-12-30', assignee: YOSI.id })];
  doc.team = { ['dev:' + DANA.id]: E.newElement({ hidden: false }, DANA, T0) };
  app.mem.put('versions/' + VFILE, JSON.stringify(doc));
  await app.VT.ui.app.ctx.nav('version', { file: VFILE });
  await H.flush();
  const planning = findAll(rowOf(app, 'שדה טקסט'), (n) => n.className === 'field-planning-ro')[0];
  assert.ok(planning);
  assert.match(textOf(planning), /^אחראי: /);
  assert.doesNotMatch(textOf(planning), /יעד|30\/12\/2026/, 'a legacy field dueDate is ignored, no per-field date is shown');
  assert.ok(textOf(planning).indexOf(DANA.name) !== -1 || textOf(planning).indexOf(DANA.id) !== -1, 'the holder of the dev position: ' + textOf(planning));
  assert.ok(textOf(planning).indexOf(YOSI.id) === -1 && textOf(planning).indexOf(YOSI.name) === -1, 'the stale key names nobody');
});

test('an editor gets no input in the planning line (no date, no person picker): the responsible people are plain text', async () => {
  const app = await H.bootSignedIn();
  app.win.setTimeout = () => 0;
  const doc = makeVersionDoc();
  doc.stages[0].items = [withValue(item('itm_text0001', 'text', 'שדה טקסט'), { data: { text: 'x' } })];
  doc.team = { ['dev:' + app.VT.ui.app.ctx.user.id]: E.newElement({ hidden: false }, DANA, T0) };
  app.mem.put('versions/' + VFILE, JSON.stringify(doc));
  await app.VT.ui.app.ctx.nav('version', { file: VFILE });
  await H.flush();
  const box = findAll(rowOf(app, 'שדה טקסט'), (n) => n.className === 'field-planning-ro')[0];
  assert.ok(box, 'the planning line is text for everyone');
  assert.deepStrictEqual(findAll(box, (n) => n.tag === 'select' || n.tag === 'input').length, 0);
  assert.strictEqual(findAll(rowOf(app, 'שדה טקסט'), (n) => n.tag === 'input' && n.attrs.type === 'date').length, 0, 'no per-field date input');
  assert.match(textOf(box), /אחראי: /);
  assert.ok(textOf(box).indexOf(app.VT.ui.app.ctx.user.name) !== -1 || textOf(box).indexOf(app.VT.ui.app.ctx.user.id) !== -1, textOf(box));
});

test('editors see the editors as before: inputs, a fieldset, vote buttons, no per-field date input', async () => {
  const app = await open(true, false);
  const text = rowOf(app, 'שדה טקסט');
  assert.ok(findAll(text, (n) => n.tag === 'fieldset' && n.className === 'field-editor').length === 1);
  assert.ok(H.inputs(text).some((n) => n.attrs.type === 'text'));
  assert.strictEqual(findAll(text, (n) => n.tag === 'input' && n.attrs.type === 'date').length, 0, 'no per-field date input');
  assert.ok(findAll(rowOf(app, 'שדה החלטה'), (n) => n.tag === 'button' && textOf(n) === 'Go').length >= 1);
  assert.doesNotMatch(String(text.className), /is-readonly/);
});

test('the link widget stays: a read-only web address is a button, a path is text with "העתק", empty is a dash, and it has no inputs', async () => {
  const mk = async (url) => {
    const app = await H.bootSignedIn();
    app.win.setTimeout = () => 0;
    app.VT.ui.app.ctx.readOnly = true;
    const doc = makeVersionDoc();
    doc.stages[0].items = [withValue(item('itm_link0001', 'link', 'שדה קישור'), { data: { url, label: '' } })];
    app.mem.put('versions/' + VFILE, JSON.stringify(doc));
    await app.VT.ui.app.ctx.nav('version', { file: VFILE });
    await H.flush();
    return findAll(rowOf(app, 'שדה קישור'), (n) => n.className === 'field-value')[0];
  };
  const web = await mk('https://jira.corp/X-1');
  assert.strictEqual(findAll(web, (n) => n.tag === 'a').length, 1);
  assert.deepStrictEqual(controls(web).map((n) => n.tag), []);
  const path = await mk('M:\\docs\\x.docx');
  assert.match(textOf(path), /העתק/);
  assert.deepStrictEqual(controls(path).map((n) => n.tag), []);
  assert.match(textOf(await mk('')), /—/);
});

test('QA 13/16: read-only date and datetime show formatted (invalid kept as typed); a blocked status shows its reason', async () => {
  const app = await H.boot();
  const RO = app.VT.ui.fieldReadOnly;
  assert.strictEqual(RO.displayDate('2026-12-25'), '25/12/2026');
  assert.strictEqual(RO.displayDate('2026-12-25T23:59', true), '25/12/2026 23:59');
  assert.strictEqual(RO.displayDate('לא תאריך'), 'לא תאריך');
  assert.strictEqual(RO.displayDate(''), '');
  const it = withValue(item('itm_stat0001', 'status', 'סטטוס'), { data: { status: 'blocked' }, note: 'ממתין לסביבה' });
  const env = { ctx: { settings: { roles: { list: [] } }, usersDoc: { users: {} } }, item: () => it };
  assert.match(textOf(RO.render(it, env)), /סיבה: ממתין לסביבה/);
  it.value.data.status = 'done';
  assert.doesNotMatch(textOf(RO.render(it, env)), /סיבה/);
});
