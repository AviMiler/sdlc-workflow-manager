// Small QA fixes of 2026-12-14 (docs/QA_DECISIONS_2026-12-14.md): 4 archive year (local), 22 name tooltip, 23 link placeholder, 24 team heading outside form-grid, 25 my-tasks counter after save, 26 dirty row wording, 27 save closes error toasts, 29 setup guide text, 30 no Jira field in the default template, 31 "ללא תאריך" row.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const E = require('../js/core/elements.js');
const A = require('../js/model/archive.js');
const DEF = require('../js/model/defaults.js');
const TL = require('../js/model/timeline.js');
const SS = require('../js/model/setupSteps.js');
const { makeVersionDoc, item, DANA, T0 } = require('./helpers/fixtures.js');

const hasCls = (n, c) => (' ' + (n.className || '') + ' ').indexOf(' ' + c + ' ') !== -1;

test('QA 4: the archive year is the local year of meta.status.at (not UTC)', () => {
  const at = (d) => { const doc = makeVersionDoc(); doc.meta.status = E.applyChange(doc.meta.status, { value: 'released' }, DANA, d.toISOString(), ''); return doc; };
  assert.strictEqual(A.archivePathFor('a.json', at(new Date(2027, 0, 1, 0, 30))), 'archive/2027/a.json', 'just after local midnight on 1 January');
  assert.strictEqual(A.archivePathFor('a.json', at(new Date(2026, 11, 31, 23, 30))), 'archive/2026/a.json');
});

test('QA 30: the default templates have no "קישור Epic / Jira" field (meta.jiraLink stays)', () => {
  DEF.buildDefaultTemplates(T0).forEach((t) => t.doc.stages.forEach((s) => s.items.forEach((i) => assert.ok(!/Epic|Jira/.test(i.def.label), t.doc.id + ': ' + i.def.label))));
});

test('QA 29: the setup guide points at the user menu at the bottom of the side rail', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '../js/model/setupSteps.js'), 'utf8');
  assert.ok(src.indexOf('תפריט המשתמש (בתחתית סרגל הצד)') !== -1);
  assert.ok(src.indexOf('תפריט המשתמש (למעלה)') === -1);
  assert.ok(SS);
});

test('QA 31: the timeline model lists active versions without a valid date in undatedMarks (by version number)', () => {
  const mk = (n, over) => Object.assign({ id: n, file: n + '.json', versionNumber: n, name: 'v' + n, status: 'development', plannedRelease: '', health: 'ok', productId: 'prd_a1b2c3d4' }, over || {});
  const m = TL.build([mk('1.10.0'), mk('1.2.0'), mk('3.0.0', { plannedRelease: '2026-12-20' }), mk('9.0.0', { status: 'released' })], '2026-12-14T10:00:00Z', {});
  assert.deepStrictEqual(m.undatedMarks.map((x) => x.versionNumber), ['1.2.0', '1.10.0']);
  assert.strictEqual(m.undated, 2);
});

test('QA 27: dismissErrors closes error toasts only', async () => {
  const app = await H.bootSignedIn();
  const t = app.VT.ui.toast;
  t.show('error', 'שגיאה ישנה');
  t.show('warn', 'אזהרה');
  assert.strictEqual(app.errorToasts().length, 1);
  t.dismissErrors();
  assert.strictEqual(app.errorToasts().length, 0);
  assert.strictEqual(findAll(app.$('toast-root'), (n) => hasCls(n, 'toast-warn')).length, 1);
});

test('QA 23: the link field placeholder is "https://… / \\\\server\\share"', async () => {
  const app = await H.bootSignedIn();
  const w = app.VT.ui.linkButton.create({ canEdit: true, url: '', onUrl: () => {} });
  const input = findAll(w.el, (n) => n.tag === 'input')[0];
  assert.strictEqual(input.attrs.placeholder, 'https://… / \\\\server\\share');
});

async function openVersion(items) {
  const app = await H.bootSignedIn();
  app.win.setTimeout = () => 0;
  const doc = makeVersionDoc();
  doc.stages[0].items = items;
  app.mem.put('versions/ver_qamisc.json', JSON.stringify(doc));
  await app.VT.ui.app.ctx.nav('version', { file: 'ver_qamisc.json' });
  await H.flush();
  return app;
}
const rowOf = (app, label) => findAll(app.$('view'), (n) => hasCls(n, 'field-row') && n.tag === 'div' && textOf(n).indexOf(label) !== -1)[0];

test('QA 26: an unsaved field shows "לא נשמר" in place of the "updated by" line', async () => {
  const it = item('itm_text0001', 'text', 'שדה טקסט');
  it.value = E.newElement({ data: { text: 'ישן' }, na: null, dueDate: null }, DANA, T0);
  const app = await openVersion([it]);
  const note = () => findAll(rowOf(app, 'שדה טקסט'), (n) => hasCls(n, 'dirty-note'))[0];
  const updated = () => findAll(rowOf(app, 'שדה טקסט'), (n) => hasCls(n, 'field-updated'))[0];
  assert.ok(note().hidden && !updated().hidden, 'clean: the updated line');
  H.typeInto(H.inputs(rowOf(app, 'שדה טקסט')).find((n) => n.attrs.type === 'text'), 'חדש');
  assert.ok(!note().hidden && updated().hidden, 'dirty: the unsaved note only');
  assert.strictEqual(textOf(note()), 'לא נשמר');
});

// ---- dashboard / create / rail (world of permWorld, as rail.test.js) ----
const W = require('./helpers/permWorld.js');
const SEE_ALL = { 'vt.dashboardFilters': JSON.stringify({ scope: 'all' }) };
async function bootWorld(hash, setup) {
  const w = W.world({ enforcement: 'off' });
  if (setup) setup(w);
  const app = await H.bootAs('usr_boss0001', { world: w, hash, storage: SEE_ALL });
  await H.flush();
  app.w = w;
  return app;
}
const count = (app, label) => findAll(app.$('topbar'), (n) => n.tag === 'button' && hasCls(n, 'tab') && textOf(n).trim() === label)[0].getAttribute('data-count');

test('QA 22: the version name in the dashboard list has a tooltip with the full name', async () => {
  const app = await bootWorld('#/dashboard', (w) => { w.docs.a1.meta.name.value = 'שם ארוך מאוד של גירסה לבדיקה'; });
  const names = findAll(app.$('view'), (n) => n.tag === 'b' && n.attrs.title && /שם ארוך מאוד/.test(n.attrs.title));
  assert.ok(names.length >= 1);
});

test('QA 24: the "צוות הגירסה" heading on the new-version screen is outside the form-grid', async () => {
  const app = await bootWorld('#/dashboard');
  await app.VT.ui.app.ctx.nav('versionNew');
  await H.flush();
  H.chooseTemplate(app.$('view'));
  const heading = findAll(app.$('view'), (n) => n.tag === 'h3' && textOf(n) === 'צוות הגירסה')[0];
  assert.ok(heading, 'heading shown');
  assert.ok(!hasCls(heading.parent, 'form-grid'));
  assert.ok(hasCls(heading.parent, 'team-create'));
  assert.ok(findAll(heading.parent, (n) => hasCls(n, 'form-grid')).length >= 1, 'the rows sit in their own grid');
});

test('QA 25: noteSaved repaints the "המשימות שלי" counter from the saved document', async () => {
  const app = await bootWorld('#/dashboard');
  const D = app.VT.ui.dashboard;
  const ctx = app.VT.ui.app.ctx;
  const entry = (await D.loadEntries(ctx)).find((e) => e.state === 'ok');
  D.publishCounts(ctx);
  const before = Number(count(app, 'המשימות שלי') || 0);
  const saved = JSON.parse(JSON.stringify(entry.doc));
  saved.stages.forEach((s) => s.items.forEach((i) => { if (i.value && i.value.data) i.value.data = Object.assign({}, i.value.data); }));
  let probe = null;
  const realSet = app.VT.ui.topbar.setCounts;
  app.VT.ui.topbar.setCounts = (c) => { probe = c; return realSet(c); };
  D.noteSaved(ctx, entry.file, saved);
  app.VT.ui.topbar.setCounts = realSet;
  assert.ok(probe, 'the rail numbers were recomputed');
  assert.strictEqual(typeof probe.myTasks, 'number');
  assert.ok(Number.isFinite(before));
  D.noteSaved(ctx, 'does-not-exist.json', saved); // unknown file: no error
});
