// Tests for the dashboard list and timeline (js/ui/dashboardList.js, dashboardTimeline.js, dashboardFilters.js) over the fake-DOM harness: health pills, current stage, due text, team avatars, the note, grouping, the system chip, timeline overlap and 50-version performance.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText, fire } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const { bootSignedIn, flush, click, tab, viewText } = H;
const DEF = require('../js/model/defaults.js');
const V = require('../js/model/versions.js');
const { DANA, T0, T1 } = require('./helpers/fixtures.js');
const TEAM = require('../js/core/team.js');
const E = require('../js/core/elements.js');

const NOW = '2026-12-10T12:00:00.000Z';
const PRODUCT = 'prd_a1b2c3d4';
const PRODUCT_B = 'prd_bbbbbbbb';

async function boot() {
  const app = await bootSignedIn();
  const ctx = app.VT.ui.app.ctx;
  ctx.now = () => NOW;
  const s = app.mem.peek('config/settings.json');
  s.products.list = [{ id: PRODUCT, name: 'גבייה' }, { id: PRODUCT_B, name: 'חיוב' }];
  app.mem.put('config/settings.json', JSON.stringify(s));
  await ctx.reloadConfig();
  app.navs = [];
  app.VT.ui.registerView('version', (c, x, params) => { app.navs.push({ name: 'version', params }); });
  return app;
}

/** Writes a version built from the regular template (every position staffed by `members`, default one filler user; null = nobody). */
function addVersion(app, over) {
  const o = over || {};
  const tpl = DEF.buildDefaultTemplates(T0).find((t) => t.doc.id === 'tpl_default_regular').doc;
  const productId = o.productId || PRODUCT;
  const meta = Object.assign({ name: 'שם ' + (o.number || '1.0.0'), versionNumber: o.number || '1.0.0', productId, plannedRelease: '2027-03-01', status: 'development' }, o.meta);
  const doc = V.createVersionFromTemplate(tpl, meta, DANA, T1);
  const members = o.members === undefined ? ['usr_fill0001'] : o.members;
  if (members) TEAM.positionsOfDoc(doc).forEach((p) => members.forEach((u) => { doc.team[TEAM.teamKey(p, u)] = E.newElement({ hidden: false }, DANA, T1); }));
  if (o.edit) o.edit(doc);
  const file = V.versionFileName(productId, meta.versionNumber);
  app.mem.put('versions/' + file, JSON.stringify(doc));
  return file;
}

const open = async (app, label) => { click(tab(app, label)); await flush(); };
const withClass = (root, cls) => findAll(root, (n) => new RegExp('(^| )' + cls + '( |$)').test(n.className));
const rows = (app) => withClass(app.$('view'), 'vrow');
const rowOf = (app, number) => rows(app).find((r) => textOf(r).indexOf('גירסה ' + number) !== -1);
const first = (root, cls) => withClass(root, cls)[0];

test('list row: health pill (on time / late / on hold / released), current stage with n/m, relative due date coloured when late', async () => {
  const app = await boot();
  addVersion(app, { number: '1.0.0' });
  addVersion(app, { number: '2.0.0', meta: { plannedRelease: '2026-12-01' } });
  addVersion(app, { number: '3.0.0', meta: { status: 'on_hold' } });
  addVersion(app, { number: '4.0.0', meta: { status: 'released' } });
  await open(app, 'שחרורים');
  const pill = (n) => first(rowOf(app, n), 'hpill');
  assert.deepStrictEqual(['1.0.0', '2.0.0', '3.0.0', '4.0.0'].map((n) => [pill(n).className, textOf(pill(n))]),
    [['hpill h-ok', 'בזמן'], ['hpill h-late', 'באיחור'], ['hpill h-hold', 'מושהה'], ['hpill h-neutral', 'שוחרר']]);
  const stage = textOf(first(rowOf(app, '1.0.0'), 'vrow-stage'));
  assert.match(stage, /1\/\d+$/, stage);
  assert.match(textOf(first(rowOf(app, '1.0.0'), 'vrow-due')), /^בעוד 3 חודשים01\/03\/2027$/);
  const late = first(rowOf(app, '2.0.0'), 'vrow-due-rel');
  assert.match(late.className, /is-late/);
  assert.strictEqual(textOf(late), 'איחור של 9 ימים');
  assert.strictEqual(textOf(first(rowOf(app, '4.0.0'), 'vrow-due-rel')), '', 'a released version shows its date only');
});

test('list row: up to four team avatars with initials and a "+N" for the rest; the tooltip lists everybody', async () => {
  const app = await boot();
  addVersion(app, { number: '1.0.0', members: ['usr_a0000001', 'usr_b0000001'] });
  addVersion(app, { number: '2.0.0', members: ['usr_a0000001', 'usr_b0000001', 'usr_c0000001', 'usr_d0000001', 'usr_e0000001', 'usr_f0000001'] });
  await open(app, 'שחרורים');
  assert.strictEqual(withClass(rowOf(app, '1.0.0'), 'avatar').length, 2);
  assert.strictEqual(withClass(rowOf(app, '1.0.0'), 'vrow-team-more').length, 0);
  assert.strictEqual(withClass(rowOf(app, '2.0.0'), 'avatar').length, 4);
  assert.strictEqual(textOf(first(rowOf(app, '2.0.0'), 'vrow-team-more')), '+2');
  assert.ok(first(rowOf(app, '2.0.0'), 'vrow-team').attrs.title.indexOf('usr_f0000001') !== -1);
});

test('list row note: no team = "N תפקידים לא משובצים"; a damaged team wins over it; the other alert kinds count as "ועוד N"; the badges stay for assistive technology', async () => {
  const app = await boot();
  addVersion(app, { number: '1.0.0', members: null });
  addVersion(app, { number: '2.0.0', members: null, edit: (d) => { d.team = 'x'; } });
  addVersion(app, { number: '3.0.0', members: null, meta: { plannedRelease: '2026-12-01' } });
  await open(app, 'שחרורים');
  const note = (n) => textOf(first(rowOf(app, n), 'vrow-note'));
  assert.match(note('1.0.0'), /^\d+ תפקידים לא משובצים/);
  assert.match(note('2.0.0'), /^צוות פגום/);
  assert.match(note('3.0.0'), /ועוד \d/, 'unstaffed first, the late date and fields are "and more"');
  assert.ok(first(rowOf(app, '3.0.0'), 'vrow-note').attrs.title.indexOf('תאריך יעד עבר') !== -1, 'the tooltip has the full list');
  assert.ok(withClass(rowOf(app, '3.0.0'), 'badge-warn').length === 1 && withClass(rowOf(app, '3.0.0'), 'vrow-alerts').length === 1);
});

test('list: rows are grouped by system in settings order with a count; each row opens its version with a click or Enter', async () => {
  const app = await boot();
  const f1 = addVersion(app, { number: '1.0.0', productId: PRODUCT_B });
  addVersion(app, { number: '2.0.0', productId: PRODUCT });
  addVersion(app, { number: '3.0.0', productId: PRODUCT_B });
  await open(app, 'שחרורים');
  const heads = withClass(app.$('view'), 'vgroup-head').map((n) => textOf(n));
  assert.deepStrictEqual(heads, ['גבייה1', 'חיוב2']);
  const row = rowOf(app, '1.0.0');
  assert.strictEqual(row.dataset.file, f1);
  assert.strictEqual(row.tag, 'a');
  assert.strictEqual(row.attrs.href, '#/version?file=' + encodeURIComponent(f1));
  const calls = [];
  const ev = (extra) => Object.assign({ preventDefault() { calls.push('prevented'); } }, extra);
  fire(row, 'click', ev({ ctrlKey: true }));
  fire(row, 'click', ev({ metaKey: true }));
  fire(row, 'click', ev({ shiftKey: true }));
  fire(row, 'click', ev({ button: 1 }));
  await flush();
  assert.deepStrictEqual([calls.length, app.navs.length], [0, 0], 'modified and middle clicks are left to the browser (new tab)');
  fire(row, 'click', ev({ button: 0 }));
  await flush();
  click(row);
  await flush();
  assert.deepStrictEqual(app.navs.map((n) => n.params.file), [f1, f1], 'a plain click opens in place');
  assert.strictEqual(calls.length, 1, 'only the explicit plain click was intercepted');
});

test('the rail\'s system filter shows as a chip "מערכת: X" in the toolbar that removes it again; the list and counts follow', async () => {
  const app = await boot();
  addVersion(app, { number: '1.0.0', productId: PRODUCT });
  addVersion(app, { number: '2.0.0', productId: PRODUCT_B });
  await open(app, 'תבניות');
  app.store.set('vt.dashboardFilters', JSON.stringify({ product: PRODUCT_B }));
  await open(app, 'שחרורים');
  assert.strictEqual(rows(app).length, 1);
  const chip = first(app.$('view'), 'dash-chip');
  assert.match(textOf(chip), /^מערכת: חיוב/);
  click(chip);
  assert.strictEqual(rows(app).length, 2);
  assert.strictEqual(first(app.$('view'), 'dash-chip'), undefined);
  assert.strictEqual(JSON.parse(app.store.get('vt.dashboardFilters')).product, '');
});

test('filters saved by an older build (scope "mine") open on the "שלי" view', async () => {
  const app = await boot();
  addVersion(app, { number: '1.0.0' });
  await open(app, 'תבניות');
  app.store.set('vt.dashboardFilters', JSON.stringify({ scope: 'mine' }));
  await open(app, 'שחרורים');
  const sel = findAll(app.$('view'), (n) => n.attrs.role === 'tab' && n.attrs['aria-selected'] === 'true');
  assert.deepStrictEqual(sel.map((n) => n.dataset.view), ['mine']);
});

test('the "סינון נוסף" panel opens by itself when a filter other than the system is saved, and keeps every filter of SPEC 5.7', async () => {
  const app = await boot();
  addVersion(app, { number: '1.0.0' });
  await open(app, 'תבניות');
  app.store.set('vt.dashboardFilters', JSON.stringify({ status: 'on_hold' }));
  await open(app, 'שחרורים');
  const panel = first(app.$('view'), 'dash-more');
  assert.strictEqual(panel.hidden, false);
  const labels = findAll(panel, (n) => /filter-pill/.test(n.className)).map((n) => textOf(n).replace(/הכל.*/, '').trim());
  ['מערכת', 'סטטוס', 'תגיות', 'אחראי', 'מדד'].forEach((l) => assert.ok(labels.some((x) => x.indexOf(l) === 0), l));
  assert.strictEqual(findAll(panel, (n) => n.tag === 'input' && n.attrs.type === 'date').length, 2, 'date range');
  assert.strictEqual(rows(app).length, 0);
});

test('timeline: close dates stack on separate rows, a fifth pill folds into "+N", versions outside the window become markers, undated ones are counted', async () => {
  const app = await boot();
  ['1.0.0', '1.1.0', '1.2.0', '1.3.0', '1.4.0'].forEach((n) => addVersion(app, { number: n, meta: { plannedRelease: '2026-12-20' } }));
  addVersion(app, { number: '2.0.0', meta: { plannedRelease: '2026-11-01' } });
  addVersion(app, { number: '3.0.0', meta: { plannedRelease: '' } });
  await open(app, 'שחרורים');
  const tl = findAll(app.$('view'), (n) => n.tag === 'section' && n.attrs['aria-label'] === 'ציר שחרורים')[0];
  const pills = withClass(tl, 'tl-pill').filter((p) => !/tl-pill-flow/.test(p.className));
  assert.strictEqual(pills.length, 3);
  assert.deepStrictEqual(pills.map((p) => /--row:(\d)/.exec(p.attrs.style)[1]), ['0', '1', '2']);
  assert.strictEqual(textOf(first(tl, 'tl-pill-more')), '+2');
  assert.strictEqual(withClass(tl, 'is-before').length, 1);
  const und = first(tl, 'tl-undated');
  assert.ok(und, 'the "ללא תאריך" row exists');
  assert.strictEqual(withClass(und, 'tl-pill-flow').length, 1);
  assert.match(textOf(und), /3\.0\.0/);
  assert.match(pills[0].attrs.style, /inset-inline-start:\d/);
});

test('timeline: the "ללא תאריך" row shows three chips and "+N" that expands the rest, and appears even when no version has a date', async () => {
  const app = await boot();
  ['1.0.0', '1.1.0', '1.2.0', '1.3.0', '1.4.0'].forEach((n) => addVersion(app, { number: n, meta: { plannedRelease: '' } }));
  await open(app, 'שחרורים');
  const tl = () => findAll(app.$('view'), (n) => n.tag === 'section' && n.attrs['aria-label'] === 'ציר שחרורים')[0];
  assert.strictEqual(withClass(tl(), 'tl-name').filter((n) => textOf(n) === 'ללא תאריך').length, 1);
  assert.strictEqual(withClass(first(tl(), 'tl-undated'), 'tl-pill-flow').length, 3);
  const more = first(tl(), 'tl-more');
  assert.strictEqual(textOf(more), '+2');
  click(more);
  assert.strictEqual(withClass(first(tl(), 'tl-undated'), 'tl-pill-flow').length, 5);
});

test('timeline: a late version is drawn as a late pill and a version on hold as a hold pill; both open the version', async () => {
  const app = await boot();
  const late = addVersion(app, { number: '1.0.0', meta: { plannedRelease: '2026-12-08' } });
  addVersion(app, { number: '2.0.0', meta: { plannedRelease: '2026-12-30', status: 'on_hold' } });
  await open(app, 'שחרורים');
  const pills = withClass(app.$('view'), 'tl-pill');
  assert.deepStrictEqual(pills.map((p) => p.className.replace('tl-pill ', '')), ['h-late', 'h-hold']);
  click(pills[0]);
  await flush();
  assert.strictEqual(app.navs[0].params.file, late);
});

test('50 versions: every row is listed, grouped and drawn, and the view builds within a generous time budget', async () => {
  const app = await boot();
  for (let i = 0; i < 50; i++) addVersion(app, { number: '5.' + i + '.0', productId: i % 2 ? PRODUCT : PRODUCT_B, meta: { plannedRelease: '2026-12-' + String(10 + (i % 20)).padStart(2, '0'), name: 'גירסה מספר ' + i } });
  const t0 = Date.now();
  await open(app, 'שחרורים');
  const ms = Date.now() - t0;
  assert.strictEqual(rows(app).length, 50);
  assert.ok(withClass(app.$('view'), 'tl-pill').length > 0);
  assert.ok(ms < 8000, 'took ' + ms + 'ms');
  assert.match(viewText(app), /50 גירסאות פעילות/);
  assert.deepStrictEqual(app.errorToasts(), []);
});

test('empty folder (setup complete, no versions): the heading and an empty state with the create action, no timeline', async () => {
  const app = await boot();
  await open(app, 'שחרורים');
  assert.strictEqual(rows(app).length, 0);
  assert.strictEqual(first(app.$('view'), 'dash-timeline').hidden, true);
  assert.match(viewText(app), /אין גירסאות פעילות/);
  assert.ok(byText(app.$('view'), 'button', 'ייצוא'));
});

test('F4.10: cut names keep their full text in a tooltip; a long pill is capped by its room up to the system names; one unstaffed position is worded in the singular', async () => {
  const app = await boot();
  const longNumber = '1.0.0-' + 'x'.repeat(80);
  addVersion(app, { number: longNumber, meta: { name: 'n'.repeat(90), plannedRelease: '2026-12-20' } });
  await open(app, 'שחרורים');
  const row = rows(app)[0];
  assert.strictEqual(first(row, 'vrow-name').children[0].attrs.title, 'n'.repeat(90) + ' · ' + longNumber);
  const stage = first(row, 'vrow-stage-title');
  assert.strictEqual(stage.attrs.title, textOf(stage));
  const pill = first(app.$('view'), 'tl-pill');
  assert.match(pill.attrs.style, /--pct:\d+\.\d\d;/);
  assert.ok(pill.attrs.title.indexOf(longNumber) !== -1);
  const note = app.VT.ui.dashboardList.noteOf({ alertList: [{ kind: 'unstaffed', count: 1 }], unstaffedPositions: [] }, String);
  assert.strictEqual(note.text, 'תפקיד אחד לא משובץ');
});
