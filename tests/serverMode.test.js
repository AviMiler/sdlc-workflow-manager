// Server detection (js/ui/serverMode.js) and the app's start-up (js/ui/app.js, topbar.js) against the real test API: the page works only through the server; without the app's web host it shows "הכלי עובד דרך השרת בלבד" and asks nothing; "השרת לא זמין"; self-registration through the API; no server badge, no "החלף תיקייה"; the reload button on broken config.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const { findAll, textOf, byText } = require('./helpers/fakeDom.js');
const H = require('./helpers/uiHarness.js');
const SM = require('../js/ui/serverMode.js');
const NET = require('./helpers/serverFetch.js');

const API = 'http://api.test';
const reply = (status, json) => ({ ok: status >= 200 && status < 300, status, text: async () => (typeof json === 'string' ? json : JSON.stringify(json)) });

/** A fake window for detect(): protocol + fetch(url) -> answers[url] (a reply, or an Error to throw). */
function win(protocol, answers) {
  const calls = [];
  return { calls, location: { protocol }, fetch: async (url) => { calls.push(url); const a = answers[url]; if (a instanceof Error) throw a; return a || reply(404, ''); } };
}
const HEALTH = API + '/api/health';

test('serverMode.detect: file:// (or no fetch) has no server and sends no request', async () => {
  const w = win('file:', {});
  assert.deepStrictEqual(await SM.detect(w), { mode: 'no-server' });
  assert.deepStrictEqual(w.calls, []);
  assert.deepStrictEqual(await SM.detect({ location: { protocol: 'http:' } }), { mode: 'no-server' });
  assert.deepStrictEqual(await SM.detect({}), { mode: 'no-server' });
});

test('serverMode.detect: served over http with vt-server.json and a healthy API = server mode', async () => {
  const w = win('http:', { 'vt-server.json': reply(200, { api: API + '/' }), [HEALTH]: reply(200, { ok: true, mode: 'server', version: '0.1.0' }) });
  assert.deepStrictEqual(await SM.detect(w), { mode: 'server', api: API, version: '0.1.0' });
  assert.deepStrictEqual(w.calls, ['vt-server.json', HEALTH]);
});

test('serverMode.detect: http without vt-server.json (not the app web host) has no server', async () => {
  assert.deepStrictEqual(await SM.detect(win('http:', {})), { mode: 'no-server' });
  assert.deepStrictEqual(await SM.detect(win('https:', { 'vt-server.json': new TypeError('Failed to fetch') })), { mode: 'no-server' });
});

test('serverMode.detect: the web host names an API that does not answer as the server = unavailable', async () => {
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

/** Boots the app over http against the real test API, recording every API call (method, X-VT-User, body). */
async function bootRecorded(opts) {
  const o = opts || {};
  const mem = H.createDataFolder();
  if (o.seed) o.seed(mem);
  else H.seedWorld(mem, { products: [] }); // fixture roles (QA, ...) in settings; the harness adds the default templates at boot
  const calls = [];
  let inner = null;
  const fetch = (url, init) => {
    if (url !== 'vt-server.json' && init && init.body) {
      const api = url.slice(0, url.indexOf('/api/'));
      calls.push({ method: url.slice(api.length + '/api/'.length), user: init.headers['X-VT-User'], body: JSON.parse(init.body) });
    }
    return inner(url, init);
  };
  const { ensureServer } = require('./helpers/apiServer.js');
  inner = NET.createFetch(mem, (await ensureServer()).api);
  require('./helpers/dataFolder.js').bootstrapConfig(mem); // what the API does at its start-up
  const app = await H.boot({ fakeFs: mem, fetch });
  app.calls = calls;
  return app;
}

const menuLabels = (app) => {
  H.click(findAll(app.$('topbar'), (n) => n.tag === 'button' && H.hasClass(n, 'user-btn'))[0]);
  return findAll(app.$('topbar'), (n) => n.attrs.role === 'menuitem').map((n) => textOf(n).trim());
};

test('the page works through the API: no set-up writes from the page; registration goes through the API with the new user as X-VT-User; no server badge and no "החלף תיקייה"', async () => {
  const app = await bootRecorded();
  assert.ok(!app.calls.some((c) => c.method === 'createDocument' || c.method === 'writeVerified'), 'the page creates no config files (the server does at its start-up)');
  const view = app.$('view');
  H.typeInto(H.inputs(view).find((n) => n.attrs.type === 'text'), 'דנה כהן');
  H.typeInto(H.inputs(view).find((n) => n.attrs.maxlength === '9'), '123456782');
  H.setChecked(H.checkboxOf(view, 'QA'), true);
  H.click(byText(view, 'button', 'הרשמה והמשך'));
  await H.flush();
  const save = app.calls.find((c) => c.method === 'save' && c.body.path === 'config/users.json');
  assert.ok(save, 'registration saved through the API');
  assert.strictEqual(save.body.actorName, 'דנה כהן');
  const users = app.mem.peek('config/users.json').users;
  const id = Object.keys(users).find((k) => users[k].name === 'דנה כהן');
  assert.ok(id);
  assert.strictEqual(save.user, id);
  assert.deepStrictEqual(app.errorToasts(), []);
  assert.strictEqual(H.ofClass(app.$('topbar'), 'badge-server').length, 0, 'no server badge: there is no other mode');
  assert.strictEqual(app.VT.ui.app.ctx.mode, undefined);
  const labels = menuLabels(app);
  assert.ok(labels.includes('החלף משתמש'));
  assert.ok(!labels.includes('החלף תיקייה'));
  const later = app.calls.filter((c) => c.method === 'loadDir');
  assert.ok(later.length > 0 && later.every((c) => c.user === id), 'later calls carry the signed-in user');
});

test('opened from file:// (or a host without vt-server.json): "הכלי עובד דרך השרת בלבד", no button, no rail, no request', async () => {
  for (const o of [{ protocol: 'file:' }, { protocol: 'http:' }]) {
    let fetched = 0;
    const app = await H.boot(Object.assign({ fetch: async () => { fetched++; return reply(404, ''); } }, o));
    const text = textOf(app.$('view'));
    assert.ok(text.includes('הכלי עובד דרך השרת בלבד'), o.protocol);
    assert.ok(text.includes('server/start-local.ps1') && text.includes('http://localhost:5081'), o.protocol);
    assert.strictEqual(findAll(app.$('view'), (n) => n.tag === 'button').length, 0, 'no button');
    assert.strictEqual(app.$('topbar').children.length, 0);
    assert.strictEqual(fetched, o.protocol === 'file:' ? 0 : 1, 'file:// asks nothing; http asks only its own host for vt-server.json');
  }
});

test('the API does not answer -> "השרת לא זמין" with the address and "נסו שוב" (reload)', async () => {
  const fetch = async (url) => { if (url === 'vt-server.json') return reply(200, { api: API }); throw new TypeError('Failed to fetch'); };
  const app = await H.boot({ fetch });
  const text = textOf(app.$('view'));
  assert.ok(text.includes('השרת לא זמין'));
  assert.ok(text.includes(API));
  assert.strictEqual(app.$('topbar').children.length, 0);
  H.click(byText(app.$('view'), 'button', 'נסו שוב'));
  assert.strictEqual(app.win.location.reloads, 1);
});

test('broken config files show "טעינה מחדש" (the data folder is the server\'s; nothing to pick)', async () => {
  const app = await bootRecorded({ seed: (mem) => mem.put('config/settings.json', '{broken') });
  const view = app.$('view');
  assert.ok(textOf(view).includes('קובצי הגדרות פגומים'));
  assert.ok(byText(view, 'button', 'טעינה מחדש'));
  assert.ok(!findAll(view, (n) => n.tag === 'button' && textOf(n).trim() === 'בחירת תיקייה אחרת').length);
  H.click(byText(view, 'button', 'טעינה מחדש'));
  assert.strictEqual(app.win.location.reloads, 1);
});
