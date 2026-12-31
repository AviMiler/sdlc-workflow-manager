// The completion export in the page (SPEC 5.9): the report's contents (everything shared, nothing hidden or personal, also in the history), what starts an export and what does not, the messages, the menu item for everyone, and the folders card of the settings.
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, fire } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const X = require('./helpers/exportWorld.js');
const { click, flush } = H;

const OK = { status: 'done', folder: '2026/12/גבייה - 4.0.0', pdf: { ok: true }, targets: ['export', 'backup'].map((kind) => ({ kind, status: 'ok', path: 'M:\\' + kind, files: [{ name: 'a.csv', ok: true }, { name: 'a.pdf', ok: true }] })) };
const toasts = (app, kind) => findAll(app.$('toast-root'), (n) => String(n.className).indexOf('toast-' + kind) !== -1 && String(n.className).indexOf('toast ') === 0).map(textOf);
const menuLabels = (app) => { click(H.btnNamed(app.$('view'), 'פעולות נוספות')); return findAll(app.$('view'), (n) => n.attrs.role === 'menuitem').map((n) => textOf(n).trim()); };

/** Boots as a user on the rich version; exportVersion is recorded and answers `answer` unless it is null (then the real server runs). */
async function open(o) {
  const x = Object.assign({ user: 'usr_boss0001', answer: OK, enforcement: 'off' }, o || {});
  const w = X.exportWorld({ enforcement: x.enforcement });
  if (x.status) w.doc.meta.status = X.changed({ value: 'planning' }, { value: x.status });
  if (x.mutate) x.mutate(w);
  const archived = 'archive/2026/' + w.file;
  if (x.archived) { w.archive = { ['2026/' + w.file]: w.doc }; delete w.versions[w.file]; }
  const mem = H.createDataFolder();
  mem.put('components/' + X.CMP + '.json', JSON.stringify(X.componentFile));
  const app = await H.bootAs(x.user, { world: w, fakeFs: mem });
  app.ctx = app.VT.ui.app.ctx;
  app.calls = [];
  const real = app.ctx.store.exportVersion;
  app.ctx.store.exportVersion = (p, files, actor) => { app.calls.push({ path: p, files, actor }); return x.answer === null ? real(p, files, actor) : x.answer instanceof Error ? Promise.reject(x.answer) : Promise.resolve(x.answer); };
  await app.ctx.nav('version', x.archived ? { file: archived, archived: true } : { file: w.file });
  await flush();
  return Object.assign(app, { w, path: x.archived ? archived : 'versions/' + w.file });
}
const save = async (app) => { click(H.btnNamed(H.savebarOf(app), 'שמירה')); await flush(); };
const release = async (app) => { H.pickMenu(app.$('view'), 'פעולות נוספות', 'שחרור'); await flush(); await save(app); };

test('report: holds every shared part of the version, with empty fields marked, and escapes what users typed', async () => {
  const app = await open({ status: 'released' });
  H.pickMenu(app.$('view'), 'פעולות נוספות', 'ייצוא לתיקייה');
  await flush();
  const html = app.calls[0].files.html;
  ['גבייה — 4.0.0', 'שם 4.0.0', 'שורה א\nשורה ב', 'צוות הגירסה', 'שלב: שלב עשיר', 'תיאור השלב', 'תאריך יעד: 18/12/2026', 'קבוצה ראשונה', 'שם הענף', 'release/4 &lt;script&gt;', 'לא מולא', 'לא רלוונטי: אין צורך',
    'href="https://wiki.example/x?a=1&amp;b=2"', 'דף ויקי', 'srv-new', '☑ גיבוי בוצע', 'רכיב: טופס עלייה', 'הצעדים לעלייה', '1.0.2', 'הפעלת שירות', 'שעה', 'נקודות פתוחות', 'נוסח חדש', 'לוח בקרה', 'https://dash.example/'].forEach((t) => assert.ok(html.indexOf(t) !== -1, t));
  assert.ok(html.indexOf('<script') === -1 && html.indexOf('ענף <b>') === -1, 'typed markup is text');
  assert.ok(app.calls[0].files.csv.indexOf('srv-new') !== -1, 'the existing CSV goes with it');
});

test('report: the appendix holds older values with who, when and the note; hidden items, hidden columns and personal lists appear nowhere, not even the exporter\'s own', async () => {
  const app = await open({ status: 'released', user: 'usr_lead0001' });
  H.pickMenu(app.$('view'), 'פעולות נוספות', 'ייצוא לתיקייה');
  await flush();
  const { html, csv } = app.calls[0].files;
  const appendix = html.slice(html.indexOf('נספח: היסטוריית השינויים'));
  ['הערה ראשונה', 'release/3', 'srv-old', 'נוסח ישן', '1.0.1', 'עצירת שירות', 'הערת שינוי', 'בדיקות › גיבוי בוצע', 'שוחרר', '10/12/2026'].forEach((t) => assert.ok(appendix.indexOf(t) !== -1, t));
  assert.ok(appendix.indexOf('תאריך ריק') === -1, 'an untouched field has no history');
  assert.strictEqual(html.indexOf(X.SECRET), -1, html.slice(Math.max(0, html.indexOf(X.SECRET) - 200), html.indexOf(X.SECRET) + 80));
  assert.strictEqual(csv.indexOf(X.SECRET + ' של'), -1);
});

test('report: names the system owners but not its team leads, who are shown only in the settings card', async () => {
  const person = (name) => ({ name, nationalId: '', roles: [], hidden: false, status: 'active' });
  const app = await open({ status: 'released', mutate: (w) => {
    const prd = w.doc.meta.productId.value;
    Object.assign(w.users.users, { usr_ownr0009: Object.assign({}, w.users.users.usr_boss0001, person('אחראית לבדיקה')), usr_tled0009: Object.assign({}, w.users.users.usr_boss0001, person('ראש צוות לבדיקה')) });
    w.owners = (w.owners || []).concat(prd + ':usr_ownr0009');
  } });
  const prd = app.w.doc.meta.productId.value;
  app.ctx.settings.leads = { [prd + ':usr_tled0009']: { rev: 1, by: { id: 'usr_boss0001', name: 'x' }, at: '', history: [], hidden: false } };
  assert.deepStrictEqual([...app.VT.versionAccess.leadsOf(app.ctx.settings, prd)], ['usr_tled0009']);
  H.pickMenu(app.$('view'), 'פעולות נוספות', 'ייצוא לתיקייה');
  await flush();
  const { html } = app.calls[0].files;
  assert.ok(html.indexOf('אחראית לבדיקה') !== -1, 'the owner is named');
  assert.strictEqual(html.indexOf('ראש צוות לבדיקה'), -1);
});

test('releasing exports once, after the save, from the saved version; other saves and a cancel export nothing', async () => {
  const app = await open();
  assert.strictEqual(menuLabels(app).indexOf('ייצוא לתיקייה'), -1, 'not offered before the release');
  H.pickMenu(app.$('view'), 'פעולות נוספות', 'השהיה');
  await flush(); await save(app);
  H.pickMenu(app.$('view'), 'פעולות נוספות', 'חידוש');
  await flush(); await save(app);
  assert.strictEqual(app.calls.length, 0);
  H.pickMenu(app.$('view'), 'פעולות נוספות', 'שחרור');
  await flush();
  assert.strictEqual(app.calls.length, 0, 'not before the save');
  assert.strictEqual(menuLabels(app).indexOf('ייצוא לתיקייה'), -1, 'not while the release is unsaved');
  await save(app);
  assert.strictEqual(app.calls.length, 1);
  assert.strictEqual(app.calls[0].path, app.path);
  assert.strictEqual(app.calls[0].actor.id, 'usr_boss0001');
  assert.ok(app.calls[0].files.html.indexOf('שוחררה') !== -1);
  assert.strictEqual(app.mem.peek(app.path).meta.status.value, 'released');
  assert.ok(toasts(app, 'success').some((t) => t.indexOf('2026/12/גבייה - 4.0.0') !== -1));
  H.pickMenu(app.$('view'), 'פעולות נוספות', 'החזרה לפעילות');
  await flush(); await save(app);
  H.pickMenu(app.$('view'), 'פעולות נוספות', 'ביטול גירסה');
  await flush(); click(H.modalBtn(app, 'ביטול גירסה')); await flush(); await save(app);
  assert.strictEqual(app.calls.length, 1, 'cancelled versions are not exported');
});

test('a failed export keeps the release and says what was saved, what was not and how to retry', async () => {
  const partial = { status: 'done', folder: '2026/12/x', pdf: { ok: false, reason: 'no-browser' }, targets: [{ kind: 'export', status: 'missing', path: 'M:\\gone', files: [] }, { kind: 'backup', status: 'ok', path: 'M:\\b', files: [{ name: 'x.csv', ok: true }] }] };
  const app = await open({ answer: partial });
  await release(app);
  assert.strictEqual(app.mem.peek(app.path).meta.status.value, 'released');
  const text = toasts(app, 'error').join(' ');
  ['הגירסה שוחררה', 'תיקיית הייצוא: לא נשמר. התיקייה לא נמצאה (M:\\gone)', 'תיקיית הגיבוי: נשמרו x.csv', 'לא נמצאו Chrome או Edge', 'ייצוא לתיקייה'].forEach((t) => assert.ok(text.indexOf(t) !== -1, t + ' | ' + text));
  const lost = await open({ answer: Object.assign(new Error('השרת לא ענה.'), { name: 'NetworkError' }) });
  await release(lost);
  assert.strictEqual(lost.mem.peek(lost.path).meta.status.value, 'released');
  assert.ok(toasts(lost, 'error').join(' ').indexOf('השרת לא ענה') !== -1);
});

test('messages: no folders at all is a warning; a locked file and a missing backup are named', async () => {
  const app = await open();
  const say = app.VT.ui.completionExport.describe;
  const none = say({ status: 'done', folder: 'f', pdf: { ok: true }, targets: ['export', 'backup'].map((kind) => ({ kind, status: 'not-set', path: '', files: [] })) });
  assert.strictEqual(none.kind, 'warn');
  assert.ok(none.text.indexOf('לא הוגדרו תיקיות') !== -1);
  const mixed = say({ status: 'done', folder: 'f', pdf: { ok: true }, targets: [{ kind: 'export', status: 'failed', path: 'M:\\a', files: [{ name: 'x.csv', ok: true }, { name: 'x.pdf', ok: false, reason: 'locked' }] }, { kind: 'backup', status: 'not-set', path: '', files: [] }] });
  assert.strictEqual(mixed.kind, 'error');
  assert.ok(mixed.text.indexOf('נשמרו x.csv. לא נשמרו x.pdf (הקובץ פתוח בתוכנה אחרת)') !== -1 && mixed.text.indexOf('תיקיית הגיבוי: לא נשמר. לא הוגדרה.') !== -1, mixed.text);
});

test('"ייצוא לתיקייה" is offered to everyone on a released version, also read-only from the archive, and never on another status', async () => {
  const outsider = await open({ user: 'usr_none0001', status: 'released', enforcement: 'on' });
  assert.ok(menuLabels(outsider).indexOf('ייצוא לתיקייה') !== -1);
  const old = await open({ user: 'usr_none0001', status: 'released', enforcement: 'on', archived: true });
  H.pickMenu(old.$('view'), 'פעולות נוספות', 'ייצוא לתיקייה');
  await flush();
  assert.strictEqual(old.calls[0].path, old.path);
  assert.strictEqual(menuLabels(await open({ status: 'cancelled' })).indexOf('ייצוא לתיקייה'), -1);
});

test('through the real server: both folders get the files; the PDF is a PDF when this computer has a browser', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vt-export-'));
  try {
    const [main, backup] = ['main', 'backup'].map((n) => { const d = path.join(dir, n); fs.mkdirSync(d); return d; });
    const app = await open({ answer: null });
    const settings = app.mem.peek('config/settings.json');
    app.mem.put('config/settings.json', JSON.stringify(Object.assign(settings, { exportFolder: main, backupFolder: backup })));
    await release(app);
    const at = new Date(app.mem.peek(app.path).meta.status.at);
    const sub = [String(at.getFullYear()), String(at.getMonth() + 1).padStart(2, '0'), 'גבייה - 4.0.0'];
    const noBrowser = toasts(app, 'error').join(' ').indexOf('לא נמצאו Chrome או Edge') !== -1;
    [main, backup].forEach((d) => {
      const files = fs.readdirSync(path.join(d, ...sub)).sort();
      assert.deepStrictEqual(files, noBrowser ? ['גבייה_4.0.0.csv'] : ['גבייה_4.0.0.csv', 'גבייה_4.0.0.pdf']);
      if (!noBrowser) assert.strictEqual(fs.readFileSync(path.join(d, ...sub, 'גבייה_4.0.0.pdf')).subarray(0, 5).toString(), '%PDF-');
    });
    if (!noBrowser) assert.deepStrictEqual(app.errorToasts(), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/** The settings screen with the folder calls answered by `stub`. */
async function settingsScreen(user, stub, enforcement) {
  const app = await H.bootAs(user, { world: X.exportWorld({ enforcement: enforcement || 'off' }) });
  app.ctx = app.VT.ui.app.ctx;
  Object.assign(app.ctx.store, stub || {});
  await app.ctx.nav('settings');
  await flush();
  app.folder = (key) => findAll(app.$('view'), (n) => n.tag === 'input' && n.dataset.folder === key)[0];
  app.lines = () => H.ofClass(app.$('view'), 'export-folder-msg').map(textOf);
  app.act = async (label) => { click(H.btnNamed(app.$('view'), label)); await flush(); };
  return app;
}

test('settings: a typed folder is saved (quotes dropped), a relative path is refused, and clearing an unsaved path leaves nothing to save', async () => {
  const app = await settingsScreen('usr_boss0001');
  H.typeInto(app.folder('exportFolder'), 'exports');
  assert.ok(app.lines()[0].indexOf('נתיב מלא') !== -1);
  assert.strictEqual(app.VT.ui.router.hasUnsaved(), false);
  H.typeInto(app.folder('exportFolder'), 'M:\\exports');
  H.typeInto(app.folder('exportFolder'), '');
  assert.strictEqual(app.VT.ui.router.hasUnsaved(), false);
  H.typeInto(app.folder('exportFolder'), '"M:\\exports\\גירסאות"');
  H.typeInto(app.folder('backupFolder'), '\\\\srv\\backup');
  await save(app);
  const s = app.mem.peek('config/settings.json');
  assert.deepStrictEqual([s.exportFolder, s.backupFolder], ['M:\\exports\\גירסאות', '\\\\srv\\backup']);
  H.typeInto(app.folder('exportFolder'), '');
  await save(app);
  assert.strictEqual(app.mem.peek('config/settings.json').exportFolder, '');
});

test('settings: "בדיקה" reports the folder; "עיון…" fills the chosen one and checks it; cancelling changes nothing; a lost server is said', async () => {
  const asked = [];
  let pick = { status: 'picked', folder: 'M:\\new' };
  const app = await settingsScreen('usr_boss0001', { checkFolder: (f) => { asked.push(f); return Promise.resolve({ status: f === 'M:\\new' ? 'ok' : 'missing' }); }, pickFolder: () => (pick ? Promise.resolve(pick) : Promise.reject(new Error('השרת לא ענה.'))) });
  H.typeInto(app.folder('exportFolder'), 'M:\\old');
  await app.act('בדיקה: תיקיית ייצוא');
  assert.ok(app.lines()[0].indexOf('לא נמצאה') !== -1);
  await app.act('עיון…: תיקיית ייצוא');
  assert.strictEqual(app.folder('exportFolder').value, 'M:\\new');
  assert.ok(app.lines()[0].indexOf('ניתן לכתוב') !== -1);
  assert.deepStrictEqual(asked, ['M:\\old', 'M:\\new']);
  pick = { status: 'cancelled' };
  await app.act('עיון…: תיקיית ייצוא');
  assert.strictEqual(app.folder('exportFolder').value, 'M:\\new');
  pick = null;
  await app.act('עיון…: תיקיית גיבוי');
  assert.ok(app.lines()[1].indexOf('השרת לא ענה') !== -1);
  assert.strictEqual(H.btnNamed(app.$('view'), 'עיון…: תיקיית גיבוי').disabled, false, 'usable again');
});

test('settings: without settings.manage the folders are shown and cannot be changed', async () => {
  const app = await settingsScreen('usr_none0001', null, 'on');
  assert.strictEqual(app.folder('exportFolder').disabled, true);
  assert.strictEqual(H.btnNamed(app.$('view'), 'עיון…: תיקיית ייצוא'), undefined);
});
