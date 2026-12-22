// Smoke tests for the dashboard, my-tasks and archive views (js/ui/dashboard*.js, myTasks.js, archiveView.js) over the fake-DOM harness.
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const { bootSignedIn, flush, click, typeInto, setSelect, inputs, selects, tab, viewText } = H;
const DEF = require('../js/model/defaults.js');
const V = require('../js/model/versions.js');
const { DANA, T0, T1 } = require('./helpers/fixtures.js');
const TEAM = require('../js/core/team.js');
const E = require('../js/core/elements.js');

const ROOT = path.join(__dirname, '..');
const VIEW_FILES = ['js/ui/dashboardFilters.js', 'js/ui/dashboard.js', 'js/ui/myTasks.js', 'js/ui/archiveView.js'];
const NOW = '2026-12-01T12:00:00.000Z';
const PRODUCT = 'prd_a1b2c3d4';

/** Boots a signed-in app, loads the view scripts on top (tracker.html is not edited by this feature), fixes the clock, adds one product. */
async function boot() {
  const app = await bootSignedIn();
  if (!app.VT.ui.dashboard) VIEW_FILES.forEach((f) => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), app.win, { filename: f }));
  const ctx = app.VT.ui.app.ctx;
  ctx.now = () => NOW;
  const s = app.mem.peek('config/settings.json');
  s.products.list = [{ id: PRODUCT, name: 'גבייה' }];
  app.mem.put('config/settings.json', JSON.stringify(s));
  await ctx.reloadConfig();
  app.navs = [];
  ['version', 'versionNew'].forEach((name) => app.VT.ui.registerView(name, (c, x, params) => { app.navs.push({ name, params }); }));
  app.ctx = ctx;
  return app;
}

/** Writes a version file built from the regular template; returns its file name. */
function addVersion(app, over) {
  const o = over || {};
  const tpl = DEF.buildDefaultTemplates(T0).find((t) => t.doc.id === 'tpl_default_regular').doc;
  const meta = Object.assign({ name: 'גבייה 4.2', versionNumber: '4.2.0', productId: PRODUCT, plannedRelease: '2026-12-20', status: 'development' }, o.meta);
  const doc = V.createVersionFromTemplate(tpl, meta, DANA, T1);
  // every position of the version is staffed (by `o.members`, default a filler user), so no "unstaffed" alert shows unless a test asks for it
  const members = o.members || ['usr_fill0001'];
  if (o.members !== null) TEAM.positionsOfDoc(doc).forEach((p) => members.forEach((u) => { doc.team[TEAM.teamKey(p, u)] = E.newElement({ hidden: false }, DANA, T1); }));
  if (o.statusAt) doc.meta.status.at = o.statusAt;
  if (o.edit) o.edit(doc);
  const file = V.versionFileName(PRODUCT, meta.versionNumber);
  app.mem.put((o.dir || 'versions') + '/' + file, JSON.stringify(doc));
  return file;
}

const open = async (app, label) => { click(tab(app, label)); await flush(); };
const trs = (app) => findAll(app.$('view'), (n) => / vrow( |$)/.test(' ' + n.className));
const labelStarting = (app, text) => findAll(app.$('view'), (n) => n.tag === 'label' && textOf(n).trim().indexOf(text) === 0)[0];
const filterInput = (app, label) => inputs(labelStarting(app, label))[0];

test('dashboard: the list shows the system as a group, the version name and number, status text, due date and a track bar per stage with a tooltip', async () => {
  const app = await boot();
  addVersion(app);
  await open(app, 'שחרורים');
  assert.strictEqual(trs(app).length, 1);
  const text = textOf(trs(app)[0]);
  ['גבייה 4.2', 'גירסה 4.2.0', '20/12/2026'].forEach((s) => assert.ok(text.indexOf(s) !== -1, s));
  assert.match(textOf(findAll(app.$('view'), (n) => n.className === 'vgroup-head')[0]), /גבייה/);
  const cells = findAll(trs(app)[0], (n) => n.tag === 'i' && /\bst-/.test(n.className));
  assert.ok(cells.length >= 3);
  assert.match(cells[0].attrs.title, /לא התחיל/);
  assert.match(findAll(trs(app)[0], (n) => /\bvrow-stage\b/.test(n.className))[0].attrs.title, /0%/);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('dashboard: a past-due version gets an alert badge and the has-alert row class; a healthy one does not', async () => {
  const app = await boot();
  addVersion(app, { meta: { versionNumber: '1.0.0', plannedRelease: '2026-11-01' } });
  addVersion(app, { meta: { versionNumber: '2.0.0', plannedRelease: '2027-03-01' } });
  await open(app, 'שחרורים');
  const alerted = trs(app).filter((r) => String(r.className).indexOf('has-alert') !== -1);
  assert.strictEqual(alerted.length, 1);
  assert.match(textOf(alerted[0]), /1\.0\.0/);
  assert.match(textOf(alerted[0]), /תאריך יעד עבר/);
});

test('dashboard: a version with a damaged team shows a "צוות פגום" badge with an explaining tooltip, and no unstaffed badge for a non-object team', async () => {
  const app = await boot();
  addVersion(app, { meta: { versionNumber: '1.0.0' }, edit: (d) => { d.team = 'x'; } });
  await open(app, 'שחרורים');
  const row = trs(app)[0];
  assert.match(textOf(row), /צוות פגום/);
  assert.doesNotMatch(textOf(row), /עמדות ללא משובץ/);
  const badge = findAll(row, (n) => String(n.className).indexOf('badge-teamDamaged') !== -1)[0];
  assert.match(badge.attrs.title, /רשימת הצוות בקובץ פגומה/);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('dashboard: corrupt and newer-schema files are warned about visibly, left untouched, and the other versions still show', async () => {
  const app = await boot();
  addVersion(app);
  app.mem.put('versions/broken.json', '{"schemaVersion":1,');
  const newer = JSON.stringify({ schemaVersion: 99 });
  app.mem.put('versions/future.json', newer);
  await open(app, 'שחרורים');
  assert.strictEqual(trs(app).length, 1);
  assert.match(viewText(app), /broken\.json/);
  assert.match(viewText(app), /future\.json/);
  assert.strictEqual(app.mem.files.get('versions/broken.json').text, '{"schemaVersion":1,');
  assert.strictEqual(app.mem.files.get('versions/future.json').text, newer);
});

test('dashboard: free-text filter narrows the rows, is saved in localStorage, and is restored when the view is opened again', async () => {
  const app = await boot();
  addVersion(app, { meta: { versionNumber: '1.0.0', name: 'אלפא' } });
  addVersion(app, { meta: { versionNumber: '2.0.0', name: 'בטא' } });
  await open(app, 'שחרורים');
  assert.strictEqual(trs(app).length, 2);
  typeInto(filterInput(app, 'חיפוש חופשי'), 'בטא');
  assert.strictEqual(trs(app).length, 1);
  assert.match(textOf(trs(app)[0]), /2\.0\.0/);
  assert.strictEqual(JSON.parse(app.store.get('vt.dashboardFilters')).text, 'בטא');
  await open(app, 'תבניות');
  await open(app, 'שחרורים');
  assert.strictEqual(trs(app).length, 1);
  assert.strictEqual(filterInput(app, 'חיפוש חופשי').value, 'בטא');
  click(byText(app.$('view'), 'button', 'נקה סינון'));
  assert.strictEqual(trs(app).length, 2);
});

test('dashboard: a status filter works and clicking a sortable header sorts both ways', async () => {
  const app = await boot();
  addVersion(app, { meta: { versionNumber: '1.0.0' } });
  addVersion(app, { meta: { versionNumber: '2.0.0', status: 'on_hold' } });
  await open(app, 'שחרורים');
  const order = () => trs(app).map((r) => (textOf(r).match(/\d\.0\.0/) || [])[0]);
  const th = () => findAll(app.$('view'), (n) => n.tag === 'button' && /\bvlist-sort\b/.test(n.className) && textOf(n).trim().indexOf('גירסה') === 0)[0];
  click(th());
  assert.deepStrictEqual(order(), ['1.0.0', '2.0.0']);
  click(th());
  assert.deepStrictEqual(order(), ['2.0.0', '1.0.0']);
  setSelect(selects(labelStarting(app, 'סטטוס'))[0], 'on_hold');
  assert.deepStrictEqual(order(), ['2.0.0']);
});

test('dashboard: row click opens the version form, the new-version button opens the creation view', async () => {
  const app = await boot();
  const file = addVersion(app);
  await open(app, 'שחרורים');
  click(trs(app)[0]);
  await flush();
  await open(app, 'שחרורים');
  click(byText(app.$('view'), 'button', 'גירסה חדשה'));
  await flush();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(app.navs)), [{ name: 'version', params: { file } }, { name: 'versionNew', params: {} }]);
});

test('dashboard: CSV export gives the filtered rows only, as one string that starts with the BOM', async () => {
  const app = await boot();
  addVersion(app, { meta: { versionNumber: '1.0.0', name: 'אלפא' } });
  addVersion(app, { meta: { versionNumber: '2.0.0', name: 'בטא' } });
  await open(app, 'שחרורים');
  typeInto(filterInput(app, 'חיפוש חופשי'), 'בטא');
  const saved = [];
  app.VT.ui.dashboard.downloadText = (text, name) => saved.push({ text, name });
  click(byText(app.$('view'), 'button', 'ייצוא'));
  assert.strictEqual(saved.length, 1);
  assert.strictEqual(saved[0].text.charCodeAt(0), 0xFEFF);
  assert.ok(saved[0].text.indexOf('2.0.0') !== -1 && saved[0].text.indexOf('1.0.0') === -1);
  assert.match(saved[0].name, /^dashboard-2026-12-01\.csv$/);
});

test('dashboard: auto-refresh picks up a new file after the configured seconds and stops when the view is left', async () => {
  const app = await boot();
  addVersion(app);
  const timers = [];
  app.win.setTimeout = (fn, ms) => { timers.push({ fn, ms }); return timers.length; };
  await open(app, 'שחרורים');
  assert.strictEqual(trs(app).length, 1);
  const refresh = timers.find((t) => t.ms === 30000);
  assert.ok(refresh, 'refresh timer scheduled at refreshSeconds');
  addVersion(app, { meta: { versionNumber: '3.0.0' } });
  refresh.fn();
  await flush();
  assert.strictEqual(trs(app).length, 2);
  const next = timers.filter((t) => t.ms === 30000).pop();
  await open(app, 'תבניות');
  let loads = 0;
  const orig = app.ctx.store.loadVersions;
  app.ctx.store.loadVersions = (c) => { loads++; return orig(c); };
  next.fn();
  await flush();
  assert.strictEqual(loads, 0, 'no loading after the view was left');
});

test('dashboard: an eligible released version is archived on load; a failing archive write shows an error toast and the view stays usable', async () => {
  const app = await boot();
  addVersion(app, { meta: { versionNumber: '1.0.0', status: 'released' }, statusAt: '2026-09-01T10:00:00.000Z' });
  addVersion(app, { meta: { versionNumber: '2.0.0' } });
  await open(app, 'שחרורים');
  assert.deepStrictEqual(Array.from(app.mem.files.keys()).filter((k) => k.startsWith('versions/')).length, 1);
  assert.ok(Array.from(app.mem.files.keys()).some((k) => k.startsWith('archive/2026/')));
  assert.strictEqual(trs(app).length, 1);

  addVersion(app, { meta: { versionNumber: '3.0.0', status: 'cancelled' }, statusAt: '2026-08-01T10:00:00.000Z' });
  app.mem.hooks.failWrite = (p) => p.startsWith('archive/');
  await open(app, 'תבניות');
  await open(app, 'שחרורים');
  assert.match(app.errorToasts().join(' '), /simulated write failure/);
  assert.match(viewText(app), /2\.0\.0/);
});

/** @returns {string} id of the stage holding the item */
const stageOf = (doc, item) => doc.stages.find((s) => s.items.some((i) => i.id === item.id)).id;

test('my tasks: open fields I am assigned to on the version team are grouped by version, highlighted when overdue, and a click opens the version', async () => {
  const app = await boot();
  const me = app.ctx.user.id;
  const file = addVersion(app, { meta: { name: 'גרסת משימות', plannedRelease: '2026-12-05' }, members: [me] });
  const doc = app.mem.peek('versions/' + file);
  const item = doc.stages.map((s) => s.items).reduce((a, b) => a.concat(b)).find((i) => i.value && i.access && Array.isArray(i.access.performers) && i.access.performers.indexOf('qa') !== -1);
  assert.ok(item, 'template has a QA-performed field');
  doc.stages.find((st) => st.items.indexOf(item) !== -1).def.targetDate = '2026-11-20';
  app.mem.put('versions/' + file, JSON.stringify(doc));
  await open(app, 'המשימות שלי');
  assert.match(viewText(app), /גרסת משימות/);
  const rows = findAll(app.$('view'), (n) => /(^| )task-row( |$)/.test(n.className));
  assert.ok(rows.length >= 1);
  const late = rows.filter((r) => String(r.className).indexOf('has-alert') !== -1);
  const mine = late.find((r) => textOf(r).indexOf(item.def.label) !== -1);
  assert.ok(mine, 'the overdue QA field is highlighted');
  assert.doesNotMatch(textOf(mine), /לפי הצוות/, 'the usual reason has no badge');
  assert.strictEqual(mine.tag, 'a', 'the whole row is the link');
  assert.strictEqual(mine.attrs.href, '#/version?file=' + encodeURIComponent(file) + '&stage=' + stageOf(doc, item) + '&field=' + item.id, 'a real link (QA 43)');
  click(mine);
  await flush();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(app.navs)), [{ name: 'version', params: { file, stage: stageOf(doc, item), field: item.id } }], 'opens the stage at the field');
});

test('my tasks: a manager of a version with an unstaffed position gets a "לשבץ <תפקיד>" entry that opens the version on its team tab', async () => {
  const app = await boot();
  const me = app.ctx.user.id;
  const file = addVersion(app, { meta: { name: 'גרסה ללא צוות' }, members: null });
  const doc = app.mem.peek('versions/' + file);
  doc.managers = { [me]: E.newElement({ hidden: false }, DANA, T1) };
  app.mem.put('versions/' + file, JSON.stringify(doc));
  await open(app, 'המשימות שלי');
  const staff = findAll(app.$('view'), (n) => /(^| )task-staff( |$)/.test(n.className));
  assert.strictEqual(staff.length, TEAM.positionsOfDoc(doc).length, 'one entry per unstaffed position');
  assert.ok(staff.some((r) => /לשבץ QA/.test(textOf(r)) && /נעול/.test(textOf(r))));
  click(staff.find((r) => /לשבץ QA/.test(textOf(r))));
  await flush();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(app.navs)), [{ name: 'version', params: { file, tab: 'team' } }]);
});

test('my tasks: the version card shows number and health; a side-list row opens the version itself (it has no stage)', async () => {
  const app = await boot();
  const me = app.ctx.user.id;
  const file = addVersion(app, { meta: { name: 'גרסת רשימות צד', versionNumber: '7.1.0' }, members: null });
  const doc = app.mem.peek('versions/' + file);
  const content = (t) => ({ hidden: false, order: 10, data: { title: t, assignee: me, dueDate: null, status: 'open' } });
  doc.sideLists = { lst_aaaaaaaa: Object.assign(E.newElement({ name: 'סיכונים', type: 'list_tasks', config: { minRows: 0, allowNoContent: true }, hidden: false, order: 10 }, DANA, T0), { entries: { row_aaaaaaaa: E.newElement(content('לבדוק רישוי'), DANA, T0) } }) };
  app.mem.put('versions/' + file, JSON.stringify(doc));
  await open(app, 'המשימות שלי');
  const card = findAll(app.$('view'), (n) => /(^| )task-group( |$)/.test(n.className) && textOf(n).indexOf('גרסת רשימות צד') !== -1)[0];
  assert.ok(card, 'a card for the version');
  assert.match(textOf(card), /v7\.1\.0/);
  assert.ok(findAll(card, (n) => /(^| )hpill( |$)/.test(n.className)).length === 1, 'one health pill in the card head');
  const line = findAll(card, (n) => /(^| )task-row( |$)/.test(n.className) && textOf(n).indexOf('לבדוק רישוי') !== -1)[0];
  assert.ok(line, 'the side-list row is listed');
  click(line);
  await flush();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(app.navs)), [{ name: 'version', params: { file } }]);
});

test('archive: lists by year, searches, opens read-only with the path, and restores (asking for a new status when it would be archived again)', async () => {
  const app = await boot();
  addVersion(app, { dir: 'archive/2026', meta: { versionNumber: '1.0.0', name: 'אלפא', status: 'released' }, statusAt: '2026-09-01T10:00:00.000Z' });
  addVersion(app, { dir: 'archive/2025', meta: { versionNumber: '0.9.0', name: 'ישנה', status: 'cancelled' }, statusAt: '2025-05-01T10:00:00.000Z' });
  app.mem.put('archive/2026/bad.json', '{"x":');
  await open(app, 'ארכיון');
  assert.match(viewText(app), /2026/);
  assert.match(viewText(app), /2025/);
  assert.match(viewText(app), /bad\.json/);
  const rowsOf = () => findAll(app.$('view'), (n) => n.tag === 'tr' && byText(n, 'button', 'שחזר לפעילות'));
  assert.strictEqual(rowsOf().length, 2);
  typeInto(inputs(labelStarting(app, 'חיפוש'))[0], 'אלפא');
  assert.strictEqual(rowsOf().length, 1);

  click(byText(rowsOf()[0], 'a', 'פתיחה'));
  await flush();
  const archivedFile = Array.from(app.mem.files.keys()).find((k) => k.startsWith('archive/2026/') && !k.endsWith('bad.json'));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(app.navs)), [{ name: 'version', params: { file: archivedFile, archived: true } }]);

  await open(app, 'ארכיון');
  typeInto(inputs(labelStarting(app, 'חיפוש'))[0], 'אלפא');
  click(byText(rowsOf()[0], 'button', 'שחזר לפעילות'));
  await flush();
  assert.match(textOf(app.$('modal-root')), /סטטוס חדש/);
  setSelect(selects(app.$('modal-root'))[0], 'testing');
  click(byText(app.$('modal-root'), 'button', 'שחזור'));
  await flush();
  const live = Array.from(app.mem.files.keys()).filter((k) => k.startsWith('versions/'));
  assert.strictEqual(live.length, 1);
  assert.strictEqual(app.mem.peek(live[0]).meta.status.value, 'testing');
  assert.strictEqual(app.mem.files.has(archivedFile), false);
  assert.deepStrictEqual(app.errorToasts(), []);
});

const viewBtn = (app, label) => findAll(app.$('view'), (n) => n.tag === 'button' && n.attrs.role === 'tab' && textOf(n).indexOf(label) === 0)[0];
const viewN = (app, label) => textOf(findAll(viewBtn(app, label), (n) => n.className === 'seg-n')[0]);

test('dashboard views: הכל / שלי / דורש טיפול / השבוע carry the counts of what a click shows', async () => {
  const app = await boot();
  addVersion(app, { meta: { versionNumber: '1.0.0', plannedRelease: '2026-12-05' } });
  addVersion(app, { meta: { versionNumber: '2.0.0', status: 'testing', plannedRelease: '2027-03-01' } });
  addVersion(app, { meta: { versionNumber: '3.0.0', plannedRelease: '2026-11-01' } });
  await open(app, 'שחרורים');
  // 3.0.0 is past its date and 1.0.0 has a template field due 14 days before release (2026-11-21): both are late; 1.0.0 is also this week
  assert.deepStrictEqual(['הכל', 'שלי', 'דורש טיפול', 'השבוע'].map((l) => viewN(app, l)), ['3', '3', '2', '1']);
  assert.strictEqual(viewBtn(app, 'הכל').attrs['aria-selected'], 'true');
});

test('dashboard views: a click filters the list and is saved, "הצגת הכל" and "נקה סינון" bring everything back', async () => {
  const app = await boot();
  addVersion(app, { meta: { versionNumber: '1.0.0', plannedRelease: '2027-02-01' } });
  addVersion(app, { meta: { versionNumber: '3.0.0', plannedRelease: '2026-11-01' } });
  await open(app, 'שחרורים');
  assert.strictEqual(trs(app).length, 2);
  click(viewBtn(app, 'דורש טיפול'));
  assert.strictEqual(trs(app).length, 1);
  assert.match(textOf(trs(app)[0]), /3\.0\.0/);
  assert.strictEqual(viewBtn(app, 'דורש טיפול').attrs['aria-selected'], 'true');
  assert.strictEqual(JSON.parse(app.store.get('vt.dashboardFilters')).view, 'attention');
  click(viewBtn(app, 'השבוע'));
  assert.strictEqual(trs(app).length, 0);
  assert.match(viewText(app), /אין גירסאות שמתאימות לסינון/);
  click(byText(app.$('view'), 'button', 'הצגת הכל'));
  assert.strictEqual(trs(app).length, 2);
  assert.strictEqual(JSON.parse(app.store.get('vt.dashboardFilters')).view, 'all');
  assert.strictEqual(viewBtn(app, 'הכל').attrs['aria-selected'], 'true');
  click(viewBtn(app, 'דורש טיפול'));
  click(byText(app.$('view'), 'button', 'נקה סינון'));
  assert.strictEqual(JSON.parse(app.store.get('vt.dashboardFilters')).view, 'all');
  assert.strictEqual(trs(app).length, 2);
});

test('dashboard filters: the old KPI filter is a select under "סינון נוסף"; the button shows how many extra filters are on', async () => {
  const app = await boot();
  addVersion(app, { meta: { versionNumber: '1.0.0', plannedRelease: '2027-02-01' } });
  addVersion(app, { meta: { versionNumber: '3.0.0', plannedRelease: '2026-11-01' } });
  await open(app, 'שחרורים');
  const more = () => findAll(app.$('view'), (n) => n.tag === 'button' && /\bdash-more-btn\b/.test(n.className))[0];
  assert.strictEqual(more().attrs['aria-expanded'], 'false');
  click(more());
  assert.strictEqual(more().attrs['aria-expanded'], 'true');
  setSelect(selects(labelStarting(app, 'מדד'))[0], 'overdue');
  assert.strictEqual(trs(app).length, 1);
  assert.strictEqual(JSON.parse(app.store.get('vt.dashboardFilters')).kpi, 'overdue');
  assert.match(textOf(more()), /1/);
  assert.strictEqual(viewN(app, 'הכל'), '1', 'the view counts follow the other filters');
  click(byText(app.$('view'), 'button', 'נקה סינון'));
  assert.strictEqual(JSON.parse(app.store.get('vt.dashboardFilters')).kpi, '');
  assert.strictEqual(trs(app).length, 2);
});

test('dashboard: the heading, the narrative subtitle (active, needing attention, next release) and the timeline with a pill per version that opens it', async () => {
  const app = await boot();
  const file = addVersion(app, { meta: { versionNumber: '1.0.0', plannedRelease: '2026-12-05' } });
  addVersion(app, { meta: { versionNumber: '2.0.0', status: 'testing', plannedRelease: '2027-03-01' } });
  await open(app, 'שחרורים');
  assert.match(textOf(findAll(app.$('view'), (n) => n.tag === 'h2')[0]), /^שחרורים$/);
  const sub = textOf(findAll(app.$('view'), (n) => /\bview-subtitle\b/.test(n.className))[0]);
  assert.match(sub, /2 גירסאות פעילות\. אחת דורשת טיפול, והשחרור הבא בעוד 4 ימים \(1\.0\.0\)\./);
  const tl = findAll(app.$('view'), (n) => n.tag === 'section' && n.attrs['aria-label'] === 'ציר שחרורים')[0];
  const pills = findAll(tl, (n) => n.tag === 'button' && /\btl-pill\b/.test(n.className));
  assert.strictEqual(pills.length, 1, 'only 1.0.0 (5 Dec) is inside the seven weeks; 2.0.0 is after the end');
  assert.match(pills[0].className, /h-late|h-risk/);
  assert.match(pills[0].attrs['aria-label'], /1\.0\.0/);
  assert.strictEqual(findAll(tl, (n) => n.tag === 'button' && /\btl-out\b/.test(n.className)).length, 1);
  click(pills[0]);
  await flush();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(app.navs)), [{ name: 'version', params: { file } }]);
});

test('my tasks: an open row of a list_tasks field assigned to me is its own line ("field › row", badge, the row\'s due date, overdue highlight) and opens the version', async () => {
  const app = await boot();
  const file = addVersion(app, { meta: { name: 'גרסת רשימות', plannedRelease: '2026-12-30' } });
  const me = app.store.get('vt.userId');
  const doc = app.mem.peek('versions/' + file);
  const E = require('../js/core/elements.js');
  const { item } = require('./helpers/fixtures.js');
  const list = item('itm_list0001', 'list_tasks', 'משימות פריסה', { ownerRole: 'nobody', config: { minRows: 1, allowNoContent: false } });
  const row = (title, who, status, due) => E.newElement({ hidden: false, order: 10, data: { title, assignee: who, dueDate: due, status } }, DANA, T0);
  list.value.entries = {
    row_aaaaaaaa: row('לעדכן DNS', me, 'open', '2026-11-20'),
    row_bbbbbbbb: row('כבר בוצע', me, 'done', null),
    row_cccccccc: row('של מישהו אחר', 'usr_other001', 'open', null)
  };
  doc.stages[0].items.push(list);
  app.mem.put('versions/' + file, JSON.stringify(doc));
  await open(app, 'המשימות שלי');
  const lines = findAll(app.$('view'), (n) => /(^| )task-row( |$)/.test(n.className) && textOf(n).indexOf('משימות פריסה') !== -1);
  assert.strictEqual(lines.length, 1, 'one line for the open row; the field itself is not mine by role');
  const text = textOf(lines[0]);
  assert.match(text, /משימות פריסה › לעדכן DNS/);
  assert.match(text, /משימה ברשימה/);
  assert.match(text, /20\/11\/2026/);
  assert.match(String(lines[0].className), /has-alert/);
  assert.doesNotMatch(viewText(app), /כבר בוצע|של מישהו אחר/);
  click(lines[0]);
  await flush();
  assert.deepStrictEqual(JSON.parse(JSON.stringify(app.navs)), [{ name: 'version', params: { file, stage: doc.stages[0].id, field: list.id } }], 'a list row opens the stage at its field');
});

test('dashboard (QA 44): "N need attention" in the subtitle is a link that selects the attention view and scrolls to the list', async () => {
  const app = await boot();
  addVersion(app, { meta: { versionNumber: '1.0.0', plannedRelease: '2027-02-01' } });
  addVersion(app, { meta: { versionNumber: '3.0.0', plannedRelease: '2026-11-01' } });
  await open(app, 'שחרורים');
  assert.strictEqual(trs(app).length, 2);
  const link = findAll(app.$('view'), (n) => n.tag === 'button' && /\bdash-attention-link\b/.test(n.className))[0];
  assert.ok(link, 'the attention count is a button');
  assert.match(textOf(link), /דורשת טיפול/);
  const list = findAll(app.$('view'), (n) => /\bdash-list\b/.test(n.className))[0];
  let scrolled = 0;
  list.scrollIntoView = () => { scrolled += 1; };
  click(link);
  assert.strictEqual(viewBtn(app, 'דורש טיפול').attrs['aria-selected'], 'true');
  assert.strictEqual(trs(app).length, 1);
  assert.strictEqual(JSON.parse(app.store.get('vt.dashboardFilters')).view, 'attention');
  assert.strictEqual(scrolled, 1);
});

test('dashboard (QA 44): the release timeline can be folded; the choice is saved in localStorage and restored', async () => {
  const app = await boot();
  addVersion(app, { meta: { versionNumber: '1.0.0', plannedRelease: '2026-12-05' } });
  await open(app, 'שחרורים');
  const tl = () => findAll(app.$('view'), (n) => n.tag === 'section' && n.attrs['aria-label'] === 'ציר שחרורים')[0];
  const body = () => findAll(tl(), (n) => /\btl-body\b/.test(n.className))[0];
  const toggle = () => findAll(tl(), (n) => n.tag === 'button' && /\btl-toggle\b/.test(n.className))[0];
  assert.ok(!body().hidden);
  assert.strictEqual(toggle().attrs['aria-expanded'], 'true');
  click(toggle());
  assert.ok(body().hidden, 'folded');
  assert.strictEqual(toggle().attrs['aria-expanded'], 'false');
  assert.strictEqual(app.store.get('vt.timelineCollapsed'), '1');
  await open(app, 'ארכיון');
  await open(app, 'שחרורים');
  assert.ok(body().hidden, 'restored folded after leaving and returning');
  click(toggle());
  assert.ok(!body().hidden);
  assert.strictEqual(app.store.get('vt.timelineCollapsed'), '0');
});
