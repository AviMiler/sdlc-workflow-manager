// Tests for refresh-safe navigation (js/ui/app.js + router.js): the URL hash follows ctx.nav, start-up restores it, back/forward honours the unsaved-changes confirm, bad routes fall back to the dashboard.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const { boot, bootSignedIn, flush, click, goHash, tab, modalOpen, modalBtn, viewText } = H;
const { makeVersionDoc } = require('./helpers/fixtures.js');

const VFILE = 'ver_hash.json';
const calls = (app) => app.win.history.calls.map((c) => c.join(' '));

/** A second "page load" over the same disk and localStorage, with the given initial hash. */
async function reload(app, hash) {
  return boot({ fakeFs: app.mem, storage: Object.fromEntries(app.store), hash });
}
async function signedInWithVersion() {
  const app = await bootSignedIn();
  app.mem.put('versions/' + VFILE, JSON.stringify(makeVersionDoc()));
  return app;
}
const isDashboard = (app) => !!byText(app.$('topbar'), 'button', 'שחרורים') && app.win.location.hash === '#/dashboard';
const onVersionForm = (app) => require('./helpers/fakeDom.js').findAll(app.$('view'), (n) => n.className === 'vh-title').length === 1;

test('start-up with an empty hash opens the dashboard and writes #/dashboard with replaceState', async () => {
  const app = await bootSignedIn();
  assert.strictEqual(app.win.location.hash, '#/dashboard');
  assert.deepStrictEqual(calls(app), ['replace #/dashboard']);
});

test('user navigation pushes one history entry per view; re-opening the current view adds none', async () => {
  const app = await bootSignedIn();
  click(tab(app, 'תבניות'));
  await flush();
  click(tab(app, 'תבניות'));
  await flush();
  assert.deepStrictEqual(calls(app), ['replace #/dashboard', 'push #/templates']);
  await app.VT.ui.app.ctx.nav('version', { file: VFILE, archived: true });
  assert.strictEqual(app.win.location.hash, '#/version?file=' + VFILE + '&archived=1');
});

test('a refresh on a version URL reopens that version after the folder gate and identity', async () => {
  const app = await signedInWithVersion();
  const app2 = await reload(app, '#/version?file=' + encodeURIComponent(VFILE));
  assert.strictEqual(app2.win.location.hash, '#/version?file=' + VFILE);
  assert.deepStrictEqual(calls(app2), []); // already correct: nothing written
  assert.ok(onVersionForm(app2));
  assert.deepStrictEqual(app2.errorToasts(), []);
});

test('a refresh on a template URL reopens the template builder', async () => {
  const app = await bootSignedIn();
  const tplFile = Array.from(app.mem.files.keys()).find((k) => k.startsWith('templates/'));
  const id = tplFile.slice('templates/'.length, -'.json'.length);
  const app2 = await reload(app, '#/templates?templateId=' + id);
  assert.ok(viewText(app2).indexOf('לכל התבניות') !== -1);
  assert.deepStrictEqual(app2.errorToasts(), []);
});

test('a missing version file falls back to the dashboard with an error toast and replaces the bad entry', async () => {
  const app = await bootSignedIn();
  const app2 = await reload(app, '#/version?file=nope.json');
  assert.ok(isDashboard(app2));
  assert.deepStrictEqual(calls(app2), ['replace #/dashboard']);
  assert.strictEqual(app2.errorToasts().length, 1);
  assert.ok(app2.errorToasts()[0].indexOf('nope.json') !== -1);
});

test('unknown view, malformed hash, bad params and path tricks all land on the dashboard with a toast', async () => {
  const app = await bootSignedIn();
  for (const hash of ['#/nosuchview', '#/version?file=%E0%A4%A', '#/version', '#/version?file=..%2Fconfig%2Fusers.json', '#/templates?templateId=..%2Fx', '#/version?file=versions%2Fx.json']) {
    const app2 = await reload(app, hash);
    assert.ok(isDashboard(app2), hash);
    assert.strictEqual(app2.errorToasts().length, 1, hash);
  }
});

test('a hash without a route (just "#") opens the dashboard silently', async () => {
  const app = await bootSignedIn();
  const app2 = await reload(app, '#');
  assert.ok(isDashboard(app2));
  assert.deepStrictEqual(app2.errorToasts(), []);
});

test('back/forward (hashchange) shows the route without writing history again', async () => {
  const app = await signedInWithVersion();
  click(tab(app, 'תבניות'));
  await flush();
  const n = app.win.history.calls.length;
  await goHash(app, '#/dashboard');
  assert.ok(isDashboard(app));
  await goHash(app, '#/version?file=' + VFILE);
  assert.ok(onVersionForm(app));
  assert.strictEqual(app.win.history.calls.length, n);
});

test('hashchange to the route that is already shown does nothing (loop guard)', async () => {
  const app = await bootSignedIn();
  const before = app.win.history.calls.length;
  const kids = app.$('view').children.slice();
  await goHash(app, '#/dashboard');
  assert.strictEqual(app.win.history.calls.length, before);
  assert.deepStrictEqual(app.$('view').children, kids);
});

test('back to a missing file falls back to the dashboard and replaces that entry', async () => {
  const app = await bootSignedIn();
  click(tab(app, 'תבניות'));
  await flush();
  await goHash(app, '#/version?file=gone.json');
  assert.ok(isDashboard(app));
  assert.strictEqual(app.errorToasts().length, 1);
  assert.strictEqual(calls(app)[calls(app).length - 1], 'replace #/dashboard');
});

test('back with unsaved edits: declining the confirm restores the previous hash without a new entry; accepting leaves', async () => {
  const app = await signedInWithVersion();
  await app.VT.ui.app.ctx.nav('version', { file: VFILE });
  const here = app.win.location.hash;
  app.VT.ui.router.trackSession({ isDirty: () => true });
  const n = app.win.history.calls.length;

  await goHash(app, '#/templates');
  assert.ok(modalOpen(app));
  click(modalBtn(app, 'ביטול'));
  await flush();
  assert.strictEqual(app.win.location.hash, here);
  assert.deepStrictEqual(calls(app).slice(n), ['replace ' + here]);
  assert.ok(onVersionForm(app), 'still on the version form');

  await goHash(app, '#/templates');
  click(modalBtn(app, 'עזיבה ללא שמירה'));
  await flush();
  assert.strictEqual(app.win.location.hash, '#/templates');
  assert.ok(!onVersionForm(app));
});

test('leave dialog with a saver offers "שמירה ומעבר": it saves, then leaves; a save that leaves edits keeps the user here (QA 38)', async () => {
  const app = await signedInWithVersion();
  await app.VT.ui.app.ctx.nav('version', { file: VFILE });
  const here = app.win.location.hash;
  const flag = { dirty: true };
  let saves = 0;
  let fixes = false;
  app.VT.ui.router.trackSession({ isDirty: () => flag.dirty }, async () => { saves++; if (fixes) flag.dirty = false; });

  await goHash(app, '#/templates');
  assert.ok(modalOpen(app));
  click(modalBtn(app, 'שמירה ומעבר'));
  await flush();
  assert.strictEqual(saves, 1);
  assert.strictEqual(app.win.location.hash, here, 'save did not clear the edits: still here');
  assert.ok(onVersionForm(app));

  fixes = true;
  await goHash(app, '#/templates');
  click(modalBtn(app, 'שמירה ומעבר'));
  await flush();
  assert.strictEqual(saves, 2);
  assert.strictEqual(app.win.location.hash, '#/templates');
  assert.ok(!onVersionForm(app));
});

test('switchUser goes to the dashboard and records it', async () => {
  const app = await bootSignedIn();
  click(tab(app, 'תבניות'));
  await flush();
  assert.strictEqual(app.win.location.hash, '#/templates');
  app.VT.ui.identity.switchUser = async () => {};
  await app.VT.ui.app.ctx.switchUser();
  assert.strictEqual(app.win.location.hash, '#/dashboard');
});

const { textOf } = require('./helpers/fakeDom.js');
const textOfTop = (app) => textOf(app.$('topbar'));
const ARCHIVED = 'archive/2026/ver_old.json';
const activeTab = (app) => require('./helpers/fakeDom.js').findAll(app.$('topbar'), (n) => n.tag === 'button' && n.className === 'tab active' && textOf(n).trim() === 'ארכיון').length === 1;

test('archived must match the file location: an archive path without archived, or archived on a versions file, is rejected', async () => {
  const app = await signedInWithVersion();
  app.mem.put(ARCHIVED, JSON.stringify(makeVersionDoc()));
  for (const hash of ['#/version?file=' + encodeURIComponent(ARCHIVED), '#/version?file=' + VFILE + '&archived=1']) {
    const app2 = await reload(app, hash);
    assert.ok(isDashboard(app2), hash);
    assert.strictEqual(app2.errorToasts().length, 1, hash);
  }
});

test('a restored archived version opens read-only under the archive tab and breadcrumb', async () => {
  const app = await signedInWithVersion();
  app.mem.put(ARCHIVED, JSON.stringify(makeVersionDoc()));
  const app2 = await reload(app, '#/version?file=' + encodeURIComponent(ARCHIVED) + '&archived=1');
  assert.deepStrictEqual(app2.errorToasts(), []);
  assert.ok(activeTab(app2));
  assert.ok(viewText(app2).indexOf('גירסה בארכיון') !== -1);
  assert.ok(require('./helpers/fakeDom.js').findAll(app2.$('view'), (n) => n.className === 'crumb-link' && textOf(n) === 'ארכיון').length === 1, 'the breadcrumb goes back to the archive');
  assert.ok(textOfTop(app2).indexOf('ארכיון') !== -1);
});

test('linkProps: href is the route hash; only a plain primary click is intercepted (QA 43)', () => {
  const { linkProps } = require('../js/ui/router.js');
  let opened = 0; let prevented = 0;
  const p = linkProps('version', { file: 'a.json', archived: true }, () => { opened++; });
  assert.strictEqual(p.href, '#/version?file=a.json&archived=1');
  for (const extra of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }, { button: 2 }, { defaultPrevented: true }]) p.onClick(Object.assign({ preventDefault() { prevented++; } }, extra));
  assert.deepStrictEqual([opened, prevented], [0, 0]);
  p.onClick({ button: 0, preventDefault() { prevented++; } });
  assert.deepStrictEqual([opened, prevented], [1, 1]);
});
