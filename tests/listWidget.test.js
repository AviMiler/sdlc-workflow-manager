// Tests for js/ui/listWidget.js through the real version form (fieldRow env + session): add / edit / hide / restore rows, "no content", print table, read-only.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText, fire } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const { bootSignedIn, flush, click, typeInto, setSelect, setChecked, inputs, selects, modalBtn, modalOpen } = H;
const { makeVersionDoc, item, DANA, T0 } = require('./helpers/fixtures.js');
const E = require('../js/core/elements.js');
const L = require('../js/model/listTypes.js');

const PRODUCT = { id: 'prd_test0001', name: 'גבייה', hidden: false };
const VFILE = 'ver_test.json';
const ITEM = 'itm_list0001';
const rowPath = (id) => 'item:' + ITEM + '.value.entries.' + id;
const rowEl = (data, over) => E.newElement(Object.assign({ hidden: false, order: 10, data }, over || {}), DANA, T0);
const plain = (x) => JSON.parse(JSON.stringify(x));

/** Signed-in app with a version holding one list field; app.session is the open form's session. */
async function open(type, cfg, rows, value, over, pre) {
  const app = await bootSignedIn();
  app.ctx = app.VT.ui.app.ctx;
  if (pre) pre(app);
  app.ctx.settings.products.list.push(PRODUCT);
  const track = app.ctx.trackSession;
  app.ctx.trackSession = (s) => { app.session = s; return track(s); };
  const doc = makeVersionDoc();
  doc.meta.productId.value = PRODUCT.id;
  const it = item(ITEM, type, 'רשימה', Object.assign({ config: Object.assign(L.defaultConfig(type), cfg || {}) }, over || {}));
  it.value = Object.assign(it.value, { entries: rows || {} }, value || {});
  doc.stages[0].items.push(it);
  app.mem.put('versions/' + VFILE, JSON.stringify(doc));
  await app.ctx.nav('version', { file: VFILE });
  await flush();
  return app;
}

const widget = (app) => findAll(app.$('view'), (n) => /(^| )list-widget( |$)/.test(n.className))[0];
const cls = (n, c) => String(n.className).split(' ').indexOf(c) !== -1;
const ofClass = (root, c) => findAll(root, (n) => n.nodeType === 1 && cls(n, c));
const rowsOf = (app) => ofClass(widget(app), 'lw-row');
const addBtn = (app) => byText(widget(app), 'button', '+ הוספת שורה');
const dirtyRows = (app) => app.session.dirtyPaths().filter((p) => p.indexOf('.entries.') !== -1);
const textInputs = (tr) => inputs(tr).filter((n) => n.attrs.type === 'text');
const onDisk = (app) => app.mem.peek('versions/' + VFILE);
const diskItem = (app) => onDisk(app).stages[0].items.find((i) => i.id === ITEM);
const save = async (app) => { click(byText(app.$('view'), 'button', 'שמירה')); await flush(); };
const switchOf = (app) => findAll(widget(app), (n) => n.tag === 'input' && n.attrs.role === 'switch')[0];

test('"+ הוספת שורה" adds one empty row: only the new row path is dirty, with order 10, and the field value keeps its rev', async () => {
  const app = await open('list_text');
  assert.strictEqual(rowsOf(app).length, 0);
  click(addBtn(app));
  assert.strictEqual(rowsOf(app).length, 1);
  const paths = dirtyRows(app);
  assert.strictEqual(paths.length, 1);
  assert.match(paths[0], new RegExp('^item:' + ITEM + '\\.value\\.entries\\.row_[a-z0-9]{8}$'));
  assert.deepStrictEqual(plain(app.session.dirtyPaths()), plain(paths), 'nothing but the row is dirty');
  const el = app.session.get(paths[0]);
  assert.deepStrictEqual([el.hidden, el.order, plain(el.data)], [false, 10, { text: '' }]);
  assert.strictEqual(app.session.get('item:' + ITEM + '.value').rev, 1);
  assert.strictEqual(app.session.dirty[paths[0]].baseRev, null);
});

test('typing in a row cell edits that row in the session without replacing the input (focus survives), and an empty row is not counted', async () => {
  const app = await open('list_text');
  click(addBtn(app));
  const input = textInputs(rowsOf(app)[0])[0];
  assert.match(textOf(widget(app)), /0 שורות/);
  typeInto(input, 'שורה ראשונה');
  assert.strictEqual(textInputs(rowsOf(app)[0])[0], input, 'same element after typing');
  assert.strictEqual(app.session.get(dirtyRows(app)[0]).data.text, 'שורה ראשונה');
  assert.match(textOf(widget(app)), /1 שורות|שורה אחת/);
});

test('save writes the new row as its own element (rev 1, by me) and a second row added after save gets a later order', async () => {
  const app = await open('list_text');
  click(addBtn(app));
  typeInto(textInputs(rowsOf(app)[0])[0], 'א');
  await save(app);
  const entries = diskItem(app).value.entries;
  const ids = Object.keys(entries);
  assert.strictEqual(ids.length, 1);
  assert.deepStrictEqual([entries[ids[0]].rev, entries[ids[0]].data.text, entries[ids[0]].order, entries[ids[0]].by.name], [1, 'א', 10, 'דנה כהן']);
  assert.strictEqual(diskItem(app).value.rev, 1, 'adding a row does not touch the field value');
  click(addBtn(app));
  const fresh = dirtyRows(app).find((p) => p.indexOf(ids[0]) === -1);
  assert.strictEqual(app.session.get(fresh).order, 20);
});

test('removing a saved row hides it (hidden:true, still on screen only through the hidden toggle) and "שחזור" brings it back; nothing is deleted', async () => {
  const app = await open('list_text', {}, { row_aaaaaaaa: rowEl({ text: 'שמורה' }) });
  assert.strictEqual(rowsOf(app).length, 1);
  click(byText(rowsOf(app)[0], 'button', 'הסרה'));
  assert.strictEqual(app.session.get(rowPath('row_aaaaaaaa')).hidden, true);
  assert.strictEqual(rowsOf(app).length, 0);
  click(byText(widget(app), 'button', 'שורה אחת מוסתרת'));
  assert.strictEqual(rowsOf(app).length, 1);
  click(byText(rowsOf(app)[0], 'button', 'שחזור'));
  assert.strictEqual(app.session.get(rowPath('row_aaaaaaaa')).hidden, false);
  assert.deepStrictEqual(plain(app.session.dirtyPaths()), [], 'restored to the saved content: no pending change');
  assert.strictEqual(rowsOf(app).length, 1);
});

test('removing a row that was never saved drops it with no trace in the session', async () => {
  const app = await open('list_text');
  click(addBtn(app));
  click(byText(rowsOf(app)[0], 'button', 'הסרה'));
  assert.strictEqual(rowsOf(app).length, 0);
  assert.deepStrictEqual(plain(app.session.dirtyPaths()), []);
});

test('a status row shows closed/total; ticking a checklist row moves the count; the toolbar follows without a redraw of the table', async () => {
  const app = await open('list_checklist', {}, { row_aaaaaaaa: rowEl({ label: 'גיבוי', checked: false }), row_bbbbbbbb: rowEl({ label: 'לוגים', checked: false }, { order: 20 }) });
  assert.strictEqual(textOf(ofClass(widget(app), 'check-progress')[0]).trim(), '0/2');
  const tr = rowsOf(app)[0];
  const box = inputs(tr).find((n) => n.attrs.type === 'checkbox');
  setChecked(box, true);
  assert.strictEqual(textOf(ofClass(widget(app), 'check-progress')[0]).trim(), '1/2');
  assert.strictEqual(rowsOf(app)[0], tr);
  assert.strictEqual(app.session.get(rowPath('row_aaaaaaaa')).data.checked, true);
});

test('a runbook step ticked done fills an empty actual time with the current time, and shows it in the row', async () => {
  const app = await open('list_runbook', {}, { row_aaaaaaaa: rowEl({ seq: 1, step: 'פריסה', performer: null, plannedTime: null, actualTime: null, done: false, rollback: '' }) });
  const tr = rowsOf(app)[0];
  setChecked(inputs(tr).find((n) => n.attrs.type === 'checkbox'), true);
  const data = app.session.get(rowPath('row_aaaaaaaa')).data;
  assert.strictEqual(data.done, true);
  assert.match(data.actualTime, /^\d{4}-\d\d-\d\dT\d\d:\d\d$/);
  assert.strictEqual(inputs(tr).find((n) => n.attrs.type === 'datetime-local' && n.value === data.actualTime) !== undefined, true, 'the actual-time input shows the filled value');
});

test('a task row edits assignee, due date and status through its own controls', async () => {
  const app = await open('list_tasks', {}, { row_aaaaaaaa: rowEl({ title: 'לעדכן DNS', assignee: null, dueDate: null, status: 'open' }) });
  const tr = rowsOf(app)[0];
  const statusSel = selects(tr).find((s) => findAll(s, (n) => n.tag === 'option').some((o) => textOf(o).trim() === 'בוצעה'));
  setSelect(statusSel, 'done');
  const date = inputs(tr).find((n) => n.attrs.type === 'date');
  date.value = '2026-12-25';
  fire(date, 'change');
  const userSel = selects(tr).find((s) => findAll(s, (n) => n.tag === 'option').some((o) => textOf(o).trim() === 'דנה כהן'));
  setSelect(userSel, app.ctx.user.id);
  assert.deepStrictEqual(plain(app.session.get(rowPath('row_aaaaaaaa')).data), { title: 'לעדכן DNS', assignee: app.ctx.user.id, dueDate: '2026-12-25', status: 'done' });
});

test('"no content" switch exists only when the builder allowed it; with a reason it completes the field; counted rows disable it', async () => {
  const none = await open('list_text');
  assert.strictEqual(switchOf(none), undefined);

  const app = await open('list_text', { allowNoContent: true });
  const sw = switchOf(app);
  assert.ok(sw);
  setChecked(sw, true);
  const reason = findAll(widget(app), (n) => n.tag === 'input' && n.attrs.type === 'text' && n.attrs['aria-label'] === 'סיבת "אין תוכן"')[0];
  typeInto(reason, 'אין תלויות');
  assert.deepStrictEqual(plain(app.session.get('item:' + ITEM + '.value').noContent), { reason: 'אין תלויות' });

  const withRows = await open('list_text', { allowNoContent: true }, { row_aaaaaaaa: rowEl({ text: 'x' }) });
  assert.strictEqual(switchOf(withRows).disabled, true);
});

test('a stale "no content" mark next to rows (parallel add) shows a banner whose button clears the mark', async () => {
  const app = await open('list_text', { allowNoContent: true }, { row_aaaaaaaa: rowEl({ text: 'x' }) }, { noContent: { reason: 'אין' } });
  assert.strictEqual(ofClass(widget(app), 'lw-stale')[0].hidden, false);
  click(byText(widget(app), 'button', 'בטל סימון'));
  assert.strictEqual(app.session.get('item:' + ITEM + '.value').noContent, null);
  assert.strictEqual(ofClass(widget(app), 'lw-stale')[0].hidden, true);
});

test('adding a row to a field marked "no content" asks first: cancel keeps the mark and adds nothing; confirm clears the mark and adds the row', async () => {
  const app = await open('list_text', { allowNoContent: true }, {}, { noContent: { reason: 'אין' } });
  click(addBtn(app));
  await flush();
  assert.strictEqual(modalOpen(app), true);
  click(modalBtn(app, 'ביטול'));
  await flush();
  assert.strictEqual(rowsOf(app).length, 0);
  assert.deepStrictEqual(plain(app.session.dirtyPaths()), []);
  click(addBtn(app));
  await flush();
  click(modalBtn(app, 'אישור'));
  await flush();
  assert.strictEqual(rowsOf(app).length, 1);
  assert.strictEqual(app.session.get('item:' + ITEM + '.value').noContent, null);
  assert.strictEqual(dirtyRows(app).length, 1);
});

test('list_table: columns come from the config (hidden ones not shown) and a cell edit lands under cells.<colId>', async () => {
  const cols = [{ id: 'col_aaaaaaaa', label: 'שירות', kind: 'text', hidden: false }, { id: 'col_bbbbbbbb', label: 'כמות', kind: 'number', hidden: false }, { id: 'col_cccccccc', label: 'ישן', kind: 'text', hidden: true }];
  const app = await open('list_table', { columns: cols });
  const heads = findAll(ofClass(widget(app), 'lw-table')[0], (n) => n.tag === 'th').map((n) => textOf(n).trim());
  assert.deepStrictEqual(heads.slice(0, 2), ['שירות', 'כמות']);
  assert.strictEqual(heads.indexOf('ישן'), -1);
  click(addBtn(app));
  typeInto(textInputs(rowsOf(app)[0])[0], 'billing');
  assert.deepStrictEqual(plain(app.session.get(dirtyRows(app)[0]).data), { cells: { col_aaaaaaaa: 'billing' } });
});

const anchors = (el) => findAll(el, (n) => n.tag === 'a');
const shown = (el, tag) => findAll(el, (n) => n.tag === tag && !hiddenUp(n, el));
/** true when the node or an ancestor below `root` is hidden (a hidden pane is not on screen) */
const hiddenUp = (n, top) => { for (let x = n; x && x !== top; x = x.parent) if (x.hidden) return true; return false; };
const visibleText = (el) => (function walk(n) { return n.nodeType === 3 ? n.text : n.hidden ? '' : (n.textContent ? String(n.textContent) : '') + n.children.map(walk).join(''); })(el);
const copyOf = (el) => findAll(el, (n) => cls(n, 'link-copy'))[0];

test('list_links: a valid url is a button labelled with the row caption (else the host), opening in a new window with rel noopener noreferrer', async () => {
  const app = await open('list_links', {}, { row_aaaaaaaa: rowEl({ url: 'https://jira.corp:8443/X-1?a=b', label: '' }), row_bbbbbbbb: rowEl({ url: 'https://wiki/x', label: 'ויקי' }, { order: 20 }) });
  const [a1, a2] = rowsOf(app).map((r) => anchors(r)[0]);
  assert.strictEqual(textOf(a1).trim(), 'jira.corp');
  assert.strictEqual(a1.attrs.href, 'https://jira.corp:8443/X-1?a=b');
  assert.strictEqual(a1.attrs.target, '_blank');
  assert.strictEqual(a1.attrs.rel, 'noopener noreferrer');
  assert.strictEqual(textOf(a2).trim(), 'ויקי');
  assert.strictEqual(shown(rowsOf(app)[0], 'input').filter((n) => n.attrs.type === 'text').length, 1, 'only the caption column input is visible, the url input is hidden');
});

test('list_links: "שינוי" (editors) reveals the url input and typing is stored as typed; the caption column keeps the button label in step', async () => {
  const app = await open('list_links', {}, { row_aaaaaaaa: rowEl({ url: 'https://wiki/x', label: '' }) });
  const tr = rowsOf(app)[0];
  assert.ok(byText(tr, 'button', 'שינוי'));
  click(byText(tr, 'button', 'שינוי'));
  const urlIn = textInputs(tr)[0];
  assert.strictEqual(hiddenUp(urlIn, tr), false);
  typeInto(urlIn, ' https://wiki/y ');
  assert.strictEqual(app.session.get(dirtyRows(app)[0]).data.url, ' https://wiki/y ');
  click(byText(tr, 'button', 'סיום'));
  assert.strictEqual(anchors(tr)[0].attrs.href, 'https://wiki/y');
  typeInto(textInputs(tr)[textInputs(tr).length - 1], 'כותרת');
  assert.strictEqual(textOf(anchors(tr)[0]).trim(), 'כותרת');
});

test('list_links: an empty value is a plain input for editors and "—" for a read-only form (no "שינוי")', async () => {
  const app = await open('list_links', {}, { row_aaaaaaaa: rowEl({ url: '', label: '' }) });
  const tr = rowsOf(app)[0];
  assert.strictEqual(anchors(tr).length, 0);
  assert.strictEqual(hiddenUp(textInputs(tr)[0], tr), false);
  const ro = await open('list_links', {}, { row_aaaaaaaa: rowEl({ url: '', label: '' }) }, null, null, (a) => { a.ctx.readOnly = true; });
  assert.strictEqual(byText(ro.$('view'), 'button', 'שינוי'), undefined);
  assert.strictEqual(rowsOf(ro).length, 0, 'a read-only list shows counted rows only: an empty one is not data');
  assert.match(visibleText(ro.$('view')), /רשימה[\s\S]*—/);
});

test('list_links: a drive path is text with "העתק" and never an anchor; javascript: and user:pass@ urls are not links either', async () => {
  const rows = { row_aaaaaaaa: rowEl({ url: 'M:\\docs\\x.docx', label: '' }), row_bbbbbbbb: rowEl({ url: 'javascript:alert(1)', label: '' }, { order: 20 }), row_cccccccc: rowEl({ url: 'https://trusted.com@evil.com/x', label: '' }, { order: 30 }), row_dddddddd: rowEl({ url: '\\\\server\\share', label: '' }, { order: 40 }) };
  const app = await open('list_links', {}, rows);
  rowsOf(app).forEach((tr) => {
    assert.strictEqual(anchors(tr).length, 0);
    assert.ok(copyOf(tr), 'a "העתק" control');
    assert.strictEqual(textOf(copyOf(tr)).trim(), 'העתק');
  });
  assert.match(visibleText(rowsOf(app)[0]), /M:\\docs\\x\.docx/);
  const ro = await open('list_links', {}, { row_aaaaaaaa: rowEl({ url: 'M:\\docs\\x.docx', label: '' }) }, null, null, (a) => { a.ctx.readOnly = true; });
  assert.ok(copyOf(rowsOf(ro)[0]));
  assert.strictEqual(byText(rowsOf(ro)[0], 'button', 'שינוי'), undefined);
});

test('list_table link cell: button with the caption (else host), "שינוי" reveals url + caption inputs, edits land under cells.<colId>', async () => {
  const cols = [{ id: 'col_aaaaaaaa', label: 'מסמך', kind: 'link', hidden: false }];
  const cell = (u, l) => ({ cells: { col_aaaaaaaa: { url: u, label: l } } });
  const app = await open('list_table', { columns: cols }, { row_aaaaaaaa: rowEl(cell('https://docs.corp/a', '')), row_bbbbbbbb: rowEl(cell('https://docs.corp/b', 'מסמך ב'), { order: 20 }), row_cccccccc: rowEl(cell('', ''), { order: 30 }) });
  const [r1, r2, r3] = rowsOf(app);
  assert.strictEqual(textOf(anchors(r1)[0]).trim(), 'docs.corp');
  assert.strictEqual(textOf(anchors(r2)[0]).trim(), 'מסמך ב');
  assert.strictEqual(anchors(r1)[0].attrs.target, '_blank');
  assert.strictEqual(anchors(r1)[0].attrs.rel, 'noopener noreferrer');
  assert.strictEqual(anchors(r3).length, 0);
  assert.strictEqual(textInputs(r3).filter((n) => !hiddenUp(n, r3)).length, 2, 'empty: url and caption inputs');
  assert.strictEqual(textInputs(r1).filter((n) => !hiddenUp(n, r1)).length, 0);
  click(byText(r1, 'button', 'שינוי'));
  assert.strictEqual(textInputs(r1).filter((n) => !hiddenUp(n, r1)).length, 2);
  typeInto(textInputs(r1)[0], 'M:\\share\\f.docx');
  assert.deepStrictEqual(plain(app.session.get(dirtyRows(app)[0]).data), cell('M:\\share\\f.docx', ''));
  click(byText(r1, 'button', 'סיום'));
  assert.strictEqual(anchors(r1).length, 0);
  assert.ok(copyOf(r1));
});

test('list_table link cell: read-only has no "שינוי"; a javascript: url is text + "העתק"', async () => {
  const cols = [{ id: 'col_aaaaaaaa', label: 'מסמך', kind: 'link', hidden: false }];
  const ro = await open('list_table', { columns: cols }, { row_aaaaaaaa: rowEl({ cells: { col_aaaaaaaa: { url: 'javascript:alert(1)', label: 'x' } } }) }, null, null, (a) => { a.ctx.readOnly = true; });
  const tr = rowsOf(ro)[0];
  assert.strictEqual(anchors(tr).length, 0);
  assert.ok(copyOf(tr));
  assert.strictEqual(byText(tr, 'button', 'שינוי'), undefined);
});

test('the print table lists only counted rows (no hidden, no empty ones) and repeats edits; "no content" prints its reason', async () => {
  const app = await open('list_text', { allowNoContent: true }, { row_aaaaaaaa: rowEl({ text: 'גלויה' }), row_bbbbbbbb: rowEl({ text: 'מוסתרת' }, { hidden: true, order: 20 }), row_cccccccc: rowEl({ text: '' }, { order: 30 }) });
  const printRows = () => findAll(ofClass(widget(app), 'lw-print')[0], (n) => n.tag === 'tr' && findAll(n, (x) => x.tag === 'td').length > 0).map((n) => textOf(n).trim());
  assert.deepStrictEqual(printRows(), ['גלויה']);
  typeInto(textInputs(rowsOf(app)[0])[0], 'שונתה');
  assert.deepStrictEqual(printRows(), ['שונתה']);
  assert.ok(cls(ofClass(widget(app), 'lw-print')[0], 'print-only'));
  assert.ok(ofClass(widget(app), 'lw-screen').length >= 1);

  const nc = await open('list_text', { allowNoContent: true }, {}, { noContent: { reason: 'אין צורך' } });
  assert.match(textOf(ofClass(widget(nc), 'lw-print')[0]), /אין תוכן — אין צורך/);
});

test('two sessions adding rows to the same field both save with no conflict dialog (acceptance 10)', async () => {
  const app = await open('list_text');
  click(addBtn(app));
  typeInto(textInputs(rowsOf(app)[0])[0], 'שלי');
  // someone else saves a different row first
  const doc = onDisk(app);
  const other = E.newElement({ hidden: false, order: 10, data: { text: 'שלהם' } }, { id: 'usr_other001', name: 'משה אחר' }, T0);
  doc.stages[0].items.find((i) => i.id === ITEM).value.entries = { row_zzzzzzzz: other };
  doc.rev = (doc.rev || 1) + 1;
  app.mem.put('versions/' + VFILE, JSON.stringify(doc));
  await save(app);
  assert.strictEqual(modalOpen(app), false);
  const texts = Object.keys(diskItem(app).value.entries).map((k) => diskItem(app).value.entries[k].data.text).sort();
  assert.deepStrictEqual(texts, ['שלהם', 'שלי'].sort());
});

test('the history popup of a list field names each row by its content, and a read-only form shows the list as data (no editor box, no add button)', async () => {
  const app = await open('list_text', {}, { row_aaaaaaaa: rowEl({ text: 'שורה להיסטוריה' }) });
  let fieldRow = widget(app);
  while (fieldRow && String(fieldRow.className).indexOf('field-row') !== 0) fieldRow = fieldRow.parent;
  click(byText(fieldRow, 'button', 'היסטוריה'));
  await flush();
  assert.match(textOf(app.$('modal-root')), /שורה: שורה להיסטוריה/);

  const ro = await bootSignedIn();
  ro.ctx = ro.VT.ui.app.ctx;
  ro.ctx.readOnly = true;
  ro.ctx.settings.products.list.push(PRODUCT);
  const doc = makeVersionDoc();
  doc.meta.productId.value = PRODUCT.id;
  const it = item(ITEM, 'list_text', 'רשימה', { config: L.defaultConfig('list_text') });
  doc.stages[0].items.push(it);
  ro.mem.put('versions/' + VFILE, JSON.stringify(doc));
  await ro.ctx.nav('version', { file: VFILE });
  await flush();
  assert.strictEqual(findAll(ro.$('view'), (n) => n.tag === 'fieldset' && findAll(n, (x) => /(^| )list-widget( |$)/.test(x.className)).length > 0).length, 0, 'no editor box');
  assert.strictEqual(findAll(findAll(ro.$('view'), (n) => cls(n, 'field-row') && textOf(n).indexOf('רשימה') !== -1)[0], (n) => cls(n, 'lw-add')).length, 0, 'no add button in the field');
});
