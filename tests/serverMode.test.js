// Mode detection (js/ui/serverMode.js) and the app in server mode (js/ui/app.js, topbar.js) over an in-process stand-in for the API (the JS store with the authorizer behind a fake fetch): no folder picker, no folder set-up, "מצב שרת" badge, no "החלף תיקייה", self-registration through the API, the "השרת לא זמין" screen, the reload button on broken config.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const SM = require('../js/ui/serverMode.js');
const ST = require('../js/core/storage.js');
const AUTH = require('../js/model/authorize.js');
const CFG = require('../js/model/config.js');

const API = 'http://api.test';
const reply = (status, json) => ({ ok: status >= 200 && status < 300, status, text: async () => (typeof json === 'string' ? json : JSON.stringify(json)) });

/** A fake window for detect(): protocol + fetch(url) -> answers[url] (a reply, or an Error to throw). */
function win(protocol, answers) {
  const calls = [];
  return { calls, location: { protocol }, fetch: async (url) => { calls.push(url); const a = answers[url]; if (a instanceof Error) throw a; return a || reply(404, ''); } };
}
const HEALTH = API + '/api/health';

test('serverMode.detect: file:// (or no fetch) is folder mode and sends no request', async () => {
  const w = win('file:', {});
  assert.deepStrictEqual(await SM.detect(w), { mode: 'folder' });
  assert.deepStrictEqual(w.calls, []);
  assert.deepStrictEqual(await SM.detect({ location: { protocol: 'http:' } }), { mode: 'folder' });
  assert.deepStrictEqual(await SM.detect({}), { mode: 'folder' });
});

test('serverMode.detect: served over http with vt-server.json and a healthy API = server mode', async () => {
  const w = win('http:', { 'vt-server.json': reply(200, { api: API + '/' }), [HEALTH]: reply(200, { ok: true, mode: 'server', version: '0.1.0' }) });
  assert.deepStrictEqual(await SM.detect(w), { mode: 'server', api: API, version: '0.1.0' });
  assert.deepStrictEqual(w.calls, ['vt-server.json', HEALTH]);
});

test('serverMode.detect: http without vt-server.json (not the app web host) stays folder mode', async () => {
  assert.deepStrictEqual(await SM.detect(win('http:', {})), { mode: 'folder' });
  assert.deepStrictEqual(await SM.detect(win('https:', { 'vt-server.json': new TypeError('Failed to fetch') })), { mode: 'folder' });
});

test('serverMode.detect: the web host names an API that does not answer as the server = unavailable (never folder mode)', async () => {
  const cfg = { 'vt-server.json': reply(200, { api: API }) };
  const down = await SM.detect(win('http:', Object.assign({ [HEALTH]: new TypeError('Failed to fetch') }, cfg)));
  assert.deepStrictEqual(down, { mode: 'unavailable', api: API, error: 'Failed to fetch' });
  const other = await SM.detect(win('http:', Object.assign({ [HEALTH]: reply(200, '<html></html>') }, cfg)));
  assert.strictEqual(other.mode, 'unavailable');
  assert.match(other.error, /not the Version Tracker server/);
  assert.strictEqual((await SM.detect(win('http:', Object.assign({ [HEALTH]: reply(200, { ok: true, mode: 'folder' }) }, cfg)))).mode, 'unavailable');
  assert.strictEqual((await SM.detect(win('http:', Object.assign({ [HEALTH]: reply(500, { error: {} }) }, cfg)))).mode, 'unavailable');
  for (const bad of ['not json', { api: 'ftp://x' }, { api: API + '/api' }, {}]) {
    const r = await SM.detect(win('http:', { 'vt-server.json': reply(200, bad) }));
    assert.strictEqual(r.mode, 'unavailable', JSON.stringify(bad));
  }
});

test('serverMode.detect: the health check is aborted after TIMEOUT_MS', async () => {
  let aborted = false;
  let fire = null;
  const w = {
    location: { protocol: 'http:' },
    AbortController: function () { this.signal = {}; this.abort = () => { aborted = true; }; },
    setTimeout: (fn, ms) => { assert.strictEqual(ms, SM.TIMEOUT_MS); fire = fn; return 7; },
    clearTimeout: () => {},
    fetch: async (url) => {
      if (url === 'vt-server.json') return reply(200, { api: API });
      fire();
      throw new Error('aborted');
    }
  };
  const r = await SM.detect(w);
  assert.ok(aborted);
  assert.deepStrictEqual(r, { mode: 'unavailable', api: API, error: 'aborted' });
});

/**
 * An in-process stand-in for VersionTracker.Api over `mem`: the JS store with the authorizer, actor from X-VT-User + users.json (or actorName for a self-registration save).
 * @returns {{fetch:Function, calls:{method:string, user?:string, body:Object}[]}}
 */
function fakeServer(mem, opts) {
  const o = opts || {};
  const store = ST.createStorage(mem, { authorizer: AUTH.createAuthorizer() });
  const calls = [];
  const fetch = async (url, init) => {
    if (url === 'vt-server.json') return reply(200, { api: API });
    if (url === HEALTH) return o.down ? Promise.reject(new TypeError('Failed to fetch')) : reply(200, { ok: true, mode: 'server', version: '0.1.0' });
    const method = url.replace(API + '/api/', '');
    const body = JSON.parse(init.body);
    const user = init.headers['X-VT-User'];
    calls.push({ method, user, body });
    const users = await store.readJson('config/users.json');
    const rec = user && users.doc && users.doc.users ? users.doc.users[user] : null;
    const actor = rec ? { id: user, name: rec.name } : user ? { id: user, name: body.actorName } : undefined;
    try {
      switch (method) {
        case 'readJson': return reply(200, await store.readJson(body.path));
        case 'save': return reply(200, await store.save(body.path, { dirty: body.dirty, actor, resolutions: body.resolutions, requireNoteOnOverride: body.requireNoteOnOverride }));
        case 'createDocument': return reply(200, await store.createDocument(body.path, body.doc, { actor }));
        case 'writeVerified': return reply(200, await store.writeVerified(body.path, body.doc, { actor }));
        case 'migrate': return reply(200, await store.migrate(body.path));
        case 'list': return reply(200, await store.list(body.dir));
        case 'exists': return reply(200, await store.exists(body.path));
        case 'remove': await store.remove(body.path, { actor }); return reply(200, {});
        case 'loadDir': {
          const r = await store.loadDir(body.dir);
          const known = body.known || {};
          const same = (e) => known[e.file] && known[e.file][0] === e.lastModified && known[e.file][1] === e.size;
          return reply(200, { entries: r.entries.filter((e) => !same(e)), unchanged: r.entries.filter(same).map((e) => e.file) });
        }
        default: return reply(404, { error: { name: 'UnknownMethodError', message: method } });
      }
    } catch (e) {
      return reply(e.name === 'NotFoundError' ? 404 : e.name === 'ForbiddenError' ? 403 : 500, { error: { name: e.name, message: e.message, verdict: e.verdict } });
    }
  };
  return { fetch, calls };
}

/** Boots the app over http with the fake API in front of a fresh in-memory folder (seeded like the harness does). */
async function bootServer(opts) {
  const o = opts || {};
  const mem = H.createFakeFs();
  mem.mkdir = async () => {};
  if (o.seed) o.seed(mem);
  else H.seedWorld(mem, { products: [] }); // fixture roles (QA, ...) in settings; the harness adds the default templates at boot
  // what VersionTracker.Api does at its start-up (FolderBootstrap): folders, then settings/users only where missing
  await CFG.ensureFolders(mem);
  await CFG.ensureConfig(ST.createStorage(mem), '2026-12-18T09:00:00.000Z');
  const srv = fakeServer(mem, o);
  const app = await H.boot(Object.assign({ fakeFs: mem, protocol: 'http:', fetch: srv.fetch }, o.boot || {}));
  app.srv = srv;
  return app;
}

const menuLabels = (app) => {
  H.click(findAll(app.$('topbar'), (n) => n.tag === 'button' && H.hasClass(n, 'user-btn'))[0]);
  return findAll(app.$('topbar'), (n) => n.attrs.role === 'menuitem').map((n) => textOf(n).trim());
};

test('server mode: no folder picker, no folder set-up calls; registration goes through the API with the new user as X-VT-User; badge and menu', async () => {
  const app = await bootServer();
  assert.strictEqual(app.picks.count, 0, 'the folder gate was never asked');
  assert.strictEqual(app.$('pick-screen').hidden, true);
  assert.ok(!app.srv.calls.some((c) => c.method === 'createDocument' || c.method === 'writeVerified'), 'no ensureConfig through the API');
  const view = app.$('view');
  H.typeInto(H.inputs(view).find((n) => n.attrs.type === 'text'), 'דנה כהן');
  H.typeInto(H.inputs(view).find((n) => n.attrs.maxlength === '9'), '123456782');
  H.setChecked(H.checkboxOf(view, 'QA'), true);
  H.click(byText(view, 'button', 'הרשמה והמשך'));
  await H.flush();
  const save = app.srv.calls.find((c) => c.method === 'save' && c.body.path === 'config/users.json');
  assert.ok(save, 'registration saved through the API');
  assert.strictEqual(save.body.actorName, 'דנה כהן');
  const users = app.mem.peek('config/users.json').users;
  const id = Object.keys(users).find((k) => users[k].name === 'דנה כהן');
  assert.ok(id);
  assert.strictEqual(save.user, id);
  assert.deepStrictEqual(app.errorToasts(), []);
  const badge = H.ofClass(app.$('topbar'), 'badge-server')[0];
  assert.ok(badge, 'server badge in the rail');
  assert.strictEqual(textOf(badge).trim(), 'מצב שרת');
  assert.strictEqual(badge.attrs.title, 'שרת הנתונים: ' + API);
  assert.strictEqual(app.VT.ui.app.ctx.mode, 'server');
  const labels = menuLabels(app);
  assert.ok(labels.includes('החלף משתמש'));
  assert.ok(!labels.includes('החלף תיקייה'), 'no change-folder in server mode');
  // later calls carry the signed-in user
  const later = app.srv.calls.filter((c) => c.method === 'loadDir');
  assert.ok(later.length > 0 && later.every((c) => c.user === id));
});

test('folder mode is unchanged: picker asked, no badge, "החלף תיקייה" kept; file:// never probes', async () => {
  let fetched = 0;
  const app = await H.bootSignedIn();
  assert.strictEqual(app.picks.count, 1);
  assert.strictEqual(H.ofClass(app.$('topbar'), 'badge-server').length, 0);
  assert.ok(menuLabels(app).includes('החלף תיקייה'));
  const fileApp = await H.boot({ protocol: 'file:', fetch: async () => { fetched++; return reply(200, {}); } });
  assert.strictEqual(fileApp.picks.count, 1);
  assert.strictEqual(fetched, 0);
});

test('server mode: the API does not answer -> "השרת לא זמין" with the address and "נסו שוב" (reload); never the folder picker', async () => {
  const app = await bootServer({ down: true });
  assert.strictEqual(app.picks.count, 0);
  assert.strictEqual(app.$('pick-screen').hidden, true);
  const text = textOf(app.$('view'));
  assert.ok(text.includes('השרת לא זמין'));
  assert.ok(text.includes(API));
  assert.strictEqual(app.$('topbar').children.length, 0);
  H.click(byText(app.$('view'), 'button', 'נסו שוב'));
  assert.strictEqual(app.win.location.reloads, 1);
});

test('server mode: broken config files show "טעינה מחדש" instead of "בחירת תיקייה אחרת"', async () => {
  const app = await bootServer({ seed: (mem) => mem.put('config/settings.json', '{broken') });
  const view = app.$('view');
  assert.ok(textOf(view).includes('קובצי הגדרות פגומים'));
  assert.ok(byText(view, 'button', 'טעינה מחדש'));
  assert.ok(!findAll(view, (n) => n.tag === 'button' && textOf(n).trim() === 'בחירת תיקייה אחרת').length);
  H.click(byText(view, 'button', 'טעינה מחדש'));
  assert.strictEqual(app.win.location.reloads, 1);
});

test('folder mode: broken config files keep "בחירת תיקייה אחרת"', async () => {
  const mem = H.createFakeFs();
  mem.put('config/settings.json', '{broken');
  const app = await H.boot({ fakeFs: mem });
  assert.ok(byText(app.$('view'), 'button', 'בחירת תיקייה אחרת'));
});
