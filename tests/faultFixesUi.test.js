// Regression tests for reported faults on the screens: double create, switching user from a version page, saving invalid version details, archive search by manager, the dashboard CSV file name.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText, fire } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const W = require('./helpers/permWorld.js');
const { makeVersionDoc } = require('./helpers/fixtures.js');

const { bootAs, bootSignedIn, flush, click, typeInto, setSelect, selects, inputs, rowByLabel } = H;
const LEAD = 'usr_lead0001';
const VFILE = 'ver_fault.json';
const versionFiles = (app) => Array.from(app.mem.files.keys()).filter((k) => k.startsWith('versions/'));

test('clicking "צור גירסה" twice creates one version and the button is disabled while creating', async () => {
  const app = await bootAs(LEAD, { world: W.world() });
  await app.VT.ui.app.ctx.nav('versionNew');
  await flush();
  const view = app.$('view');
  setSelect(selects(rowByLabel(view, 'תבנית'))[0], 'tpl_default_regular');
  typeInto(inputs(rowByLabel(view, 'שם הגירסה'))[0], 'כפולה');
  typeInto(inputs(rowByLabel(view, 'מספר גירסה'))[0], '9.9.9');
  const btn = byText(view, 'button', 'צור גירסה');
  const before = versionFiles(app).length;
  click(btn);
  assert.strictEqual(btn.disabled, true);
  click(btn);
  await flush();
  assert.strictEqual(versionFiles(app).length, before + 1);
});

async function signedInOnVersion() {
  const app = await bootSignedIn();
  app.mem.put('versions/' + VFILE, JSON.stringify(makeVersionDoc()));
  const timers = [];
  app.win.setTimeout = (fn) => { timers.push(fn); return timers.length; };
  const cleared = [];
  app.win.clearTimeout = (id) => cleared.push(id);
  return { app, timers, cleared };
}
const onVersionForm = (app) => findAll(app.$('view'), (n) => n.className === 'vh-title').length === 1;

test('switching user from a version page stops its auto-refresh: nothing is drawn over the identity screen', async () => {
  const { app, timers, cleared } = await signedInOnVersion();
  await app.VT.ui.app.ctx.nav('version', { file: VFILE });
  await flush();
  assert.ok(onVersionForm(app));
  app.VT.ui.app.ctx.switchUser(); // resolves only once a user is chosen
  await flush();
  assert.ok(cleared.length > 0, 'the refresh timer is cleared');
  const changed = makeVersionDoc();
  changed.meta.name.value = 'השתנה';
  changed.meta.name.rev += 1;
  app.mem.put('versions/' + VFILE, JSON.stringify(changed));
  timers.forEach((fn) => fn());
  await flush();
  assert.ok(!onVersionForm(app));
  assert.ok(H.viewText(app).indexOf('מי אתם?') !== -1, H.viewText(app));
});

test('switching user while the version page is still loading: the late page does not replace the identity screen', async () => {
  const { app } = await signedInOnVersion();
  const store = app.VT.ui.app.ctx.store;
  const read = store.readJson.bind(store);
  let release;
  const held = new Promise((r) => { release = r; });
  store.readJson = async (path) => { if (path === 'versions/' + VFILE) await held; return read(path); };
  const nav = app.VT.ui.app.ctx.nav('version', { file: VFILE });
  await flush();
  app.VT.ui.app.ctx.switchUser();
  await flush();
  assert.ok(H.viewText(app).indexOf('מי אתם?') !== -1);
  release();
  await nav;
  await flush();
  assert.ok(!onVersionForm(app));
  assert.ok(H.viewText(app).indexOf('מי אתם?') !== -1);
});

async function openDetails() {
  const app = await bootSignedIn();
  app.mem.put('versions/' + VFILE, JSON.stringify(makeVersionDoc()));
  const other = makeVersionDoc();
  other.id = 'ver_test0002';
  other.meta.versionNumber.value = '5.0.0';
  app.mem.put('versions/ver_other.json', JSON.stringify(other));
  await app.VT.ui.app.ctx.nav('version', { file: VFILE });
  await flush();
  click(byText(app.$('view'), 'button', 'עריכת פרטים'));
  const drawer = () => findAll(app.$('view'), (n) => String(n.className).indexOf('vh-drawer-wrap') !== -1)[0];
  const field = (label) => inputs(H.ofClass(drawer(), 'form-row').find((r) => textOf(r.children[0]).trim() === label))[0]; // an edited row also has the class "dirty"
  const save = async () => { click(byText(drawer(), 'button', 'שמירה')); await flush(); };
  const stored = () => app.mem.peek('versions/' + VFILE).meta;
  return { app, drawer, field, save, stored };
}

test('the version details cannot be saved with a blank name or number, or with another version\'s number', async () => {
  const d = await openDetails();
  typeInto(d.field('שם'), '   ');
  await d.save();
  assert.strictEqual(d.stored().name.value, 'גבייה 4.2');
  assert.ok(textOf(d.drawer()).indexOf('יש להזין שם') !== -1);
  typeInto(d.field('שם'), 'גבייה 4.2');
  typeInto(d.field('מספר גירסה'), '');
  await d.save();
  assert.strictEqual(d.stored().versionNumber.value, '4.2.0');
  assert.ok(textOf(d.drawer()).indexOf('יש להזין מספר גירסה') !== -1);
  typeInto(d.field('מספר גירסה'), ' 5.0.0 ');
  await d.save();
  assert.strictEqual(d.stored().versionNumber.value, '4.2.0');
  assert.ok(textOf(d.drawer()).indexOf('גירסה כזו כבר קיימת למערכת זו') !== -1);
  assert.ok(byText(d.drawer(), 'button', 'פתח את הקיימת'));
  typeInto(d.field('מספר גירסה'), ' 5.0.1 ');
  await d.save();
  // the value was written by another user, so the save asks for a note before it overrides it
  const note = findAll(d.app.$('modal-root'), (n) => n.tag === 'textarea' || n.tag === 'input')[0];
  typeInto(note, 'תיקון');
  click(H.modalBtn(d.app, 'שמירה'));
  await flush();
  assert.strictEqual(d.stored().versionNumber.value, '5.0.1', 'saved trimmed');
  assert.deepStrictEqual(d.app.errorToasts(), []);
});

test('the archive search finds a version by the name of its manager', async () => {
  const app = await bootAs(LEAD, { world: W.world() });
  const doc = makeVersionDoc();
  doc.meta.status.value = 'released';
  doc.meta.name.value = 'ארכיונית';
  doc.managers = { usr_vers0001: { rev: 1, by: { id: 'system', name: 'מערכת' }, at: '2026-11-30T09:00:00.000Z', note: '', history: [], hidden: false } };
  app.mem.put('archive/2026/ver_old.json', JSON.stringify(doc));
  await app.VT.ui.app.ctx.nav('archive');
  await flush();
  const search = inputs(app.$('view'))[0];
  typeInto(search, 'משתמש גירסה');
  await flush();
  assert.ok(H.viewText(app).indexOf('ארכיונית') !== -1, H.viewText(app));
});

test('the dashboard CSV file is named by the local date', async () => {
  const app = await bootSignedIn();
  const names = [];
  app.VT.ui.dashboard.downloadText = (text, name) => names.push(name);
  app.VT.ui.app.ctx.now = () => '2026-12-20T23:30:00.000Z'; // already the 21st in Asia/Jerusalem
  await app.VT.ui.app.ctx.nav('dashboard');
  await flush();
  click(findAll(app.$('view'), (n) => n.tag === 'button' && textOf(n).trim() === 'ייצוא')[0]);
  await flush();
  assert.strictEqual(names.length, 1);
  assert.ok(names[0].indexOf('2026-12-21') !== -1, names[0]);
});

test('the team tab marks a member who cannot act and shows the position as unstaffed', async () => {
  const app = await bootSignedIn();
  const doc = makeVersionDoc();
  doc.team = { 'dev:usr_gone0001': { rev: 1, by: { id: 'system', name: 'מערכת' }, at: '2026-11-30T09:00:00.000Z', note: '', history: [], hidden: false } };
  app.mem.put('versions/' + VFILE, JSON.stringify(doc));
  const users = app.mem.peek('config/users.json');
  const me = Object.values(users.users)[0];
  users.users.usr_gone0001 = Object.assign(JSON.parse(JSON.stringify(me)), { name: 'עזב', roles: ['dev'], positions: ['dev'], hidden: true });
  app.mem.put('config/users.json', JSON.stringify(users));
  await app.VT.ui.app.ctx.reloadConfig();
  await app.VT.ui.app.ctx.nav('version', { file: VFILE });
  await flush();
  click(findAll(app.$('view'), (n) => n.tag === 'button' && textOf(n).indexOf('צוות') === 0)[0]);
  await flush();
  assert.ok(findAll(app.$('view'), (n) => String(n.className).split(' ').indexOf('team-inactive') !== -1).length === 1, H.viewText(app));
});

test('a field whose position is held only by a user who cannot act shows "ממתין לשיבוץ"', async () => {
  const w = W.world({ extraUsers: { usr_wait0001: { name: 'ממתין', positions: ['dev'], status: 'pending' } } });
  w.versions[w.files.a2].team = { 'dev:usr_wait0001': { rev: 1, by: { id: 'system', name: 'מערכת' }, at: '2026-11-30T09:00:00.000Z', note: '', history: [], hidden: false } };
  const app = await bootAs(LEAD, { world: w });
  await app.VT.ui.app.ctx.nav('version', { file: w.files.a2 });
  await flush();
  const lines = H.ofClass(app.$('view'), 'field-waiting').filter((n) => !n.hidden);
  assert.ok(lines.some((n) => textOf(n).indexOf('פיתוח') !== -1), 'the dev position is not awaited: ' + lines.map(textOf).join(' | '));
});
