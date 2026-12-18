// Smoke test page<->API (needs dotnet; not part of tests/run.js): runs server/start-local.ps1 -NoBrowser on free ports over a fresh temp data folder, checks what the web host serves and refuses, the API's CORS for both web-host origins, then boots the real app (uiHarness) in server mode against them over real HTTP and registers a user. Usage: node tests/smoke/serverSmoke.js
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn, execFileSync } = require('node:child_process');
const H = require('../helpers/uiHarness.js');
const { byText, textOf } = require('../helpers/fakeDom.js');

const ROOT = path.join(__dirname, '..', '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** @returns {Promise<number>} a free TCP port on 127.0.0.1 */
const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer();
  s.once('error', reject);
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
});

/** Polls `fn` (real timers + the harness flush) until it returns truthy. @returns {Promise<*>} */
async function waitFor(what, fn, ms) {
  const end = Date.now() + (ms || 15000);
  for (;;) {
    await H.flush();
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('timed out waiting for ' + what);
    await sleep(50);
  }
}

async function main() {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'vt-smoke-'));
  const apiPort = await freePort();
  let webPort = await freePort();
  while (webPort === apiPort) webPort = await freePort();
  const web = 'http://127.0.0.1:' + webPort;
  const api = 'http://127.0.0.1:' + apiPort;
  const origin = 'http://localhost:' + webPort;
  let log = '';
  const child = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(ROOT, 'server', 'start-local.ps1'),
    '-DataFolder', data, '-ApiPort', String(apiPort), '-WebPort', String(webPort), '-NoBrowser'], { cwd: ROOT, windowsHide: true });
  child.stdout.on('data', (d) => { log += d; });
  child.stderr.on('data', (d) => { log += d; });
  const results = [];
  const check = async (name, fn) => { await fn(); results.push('ok   ' + name); };
  try {
    await waitFor('start-local.ps1 to report both hosts up', () => /Server mode is up/.test(log) || (child.exitCode !== null && Promise.reject(new Error('start-local.ps1 exited:\n' + log))), 180000);

    await check('web host: / redirects to tracker.html; app files served; data, server/ and listings refused', async () => {
      const root = await fetch(web + '/', { redirect: 'manual' });
      assert.strictEqual(root.status, 302);
      assert.strictEqual(root.headers.get('location'), '/tracker.html');
      for (const p of ['/tracker.html', '/js/ui/httpStore.js', '/js/ui/app.js', '/css/app.css', '/assets/favicon.png']) assert.strictEqual((await fetch(web + p)).status, 200, p);
      for (const p of ['/config/users.json', '/config/settings.json', '/server/VersionTracker.sln', '/server/start-local.ps1', '/SPEC.md', '/js/', '/js', '/api/health', '/.git/config']) {
        assert.strictEqual((await fetch(web + p, { redirect: 'manual' })).status, 404, p);
      }
      assert.deepStrictEqual(await (await fetch(web + '/vt-server.json')).json(), { api });
    });

    await check('API: CORS allows both web-host origins, refuses others', async () => {
      const pre = (o) => fetch(api + '/api/readJson', { method: 'OPTIONS', headers: { Origin: o, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type,x-vt-user' } });
      for (const o of [origin, 'http://127.0.0.1:' + webPort]) assert.strictEqual((await pre(o)).headers.get('access-control-allow-origin'), o, o);
      for (const o of ['http://localhost:' + apiPort, 'null', 'http://evil.test']) assert.strictEqual((await pre(o)).headers.get('access-control-allow-origin'), null, o);
    });

    // The page as Chrome would run it: relative URLs resolve against the web host, every request carries the page's origin, and a cross-origin answer without the CORS header fails like in a browser.
    const pageFetch = async (url, init) => {
      const u = new URL(url, origin + '/tracker.html');
      const i = Object.assign({}, init || {});
      if (u.origin !== origin) i.headers = Object.assign({}, i.headers || {}, { Origin: origin });
      const target = u.origin === origin ? web + u.pathname : u.href; // localhost -> the web host on 127.0.0.1 (it binds 127.0.0.1 only)
      const res = await fetch(target, i);
      if (u.origin !== origin && res.headers.get('access-control-allow-origin') !== origin) throw new TypeError('Failed to fetch (CORS)');
      return res;
    };

    let app;
    await check('page: server mode over real HTTP, no folder picker, registration lands in the temp data folder', async () => {
      app = await H.boot({ protocol: 'http:', fetch: pageFetch, clean: true });
      const view = app.$('view');
      await waitFor('the registration form', () => byText(view, 'button', 'הרשמה והמשך'));
      assert.strictEqual(app.picks.count, 0);
      assert.strictEqual(app.VT.ui.app.ctx.mode, 'server');
      H.typeInto(H.inputs(view).find((n) => n.attrs.type === 'text'), 'בדיקת עשן');
      H.typeInto(H.inputs(view).find((n) => n.attrs.maxlength === '9'), '123456782');
      H.click(byText(view, 'button', 'הרשמה והמשך'));
      await waitFor('the rail with the server badge', () => H.ofClass(app.$('topbar'), 'badge-server')[0]);
      const users = JSON.parse(fs.readFileSync(path.join(data, 'config', 'users.json'), 'utf8')).users;
      assert.ok(Object.keys(users).some((k) => users[k].name === 'בדיקת עשן'), 'user saved by the API');
      await waitFor('the dashboard', () => /שחרורים/.test(textOf(app.$('topbar'))));
      assert.deepStrictEqual(app.errorToasts(), []);
    });

    await check('page store: create, loadDir with known/unchanged, refusal without identity', async () => {
      const ctx = app.VT.ui.app.ctx;
      const doc = { schemaVersion: 3, def: { name: 'smoke' } };
      assert.strictEqual((await ctx.store.createDocument('templates/tpl_smoke001.json', doc, { actor: ctx.user })).status, 'created');
      const first = await ctx.store.loadTemplates();
      assert.strictEqual(first.entries.map((e) => e.file).join(','), 'tpl_smoke001.json'); // arrays from the page's vm realm
      const second = await ctx.store.loadTemplates(first.cache);
      assert.strictEqual(second.entries[0], first.entries[0], 'unchanged file comes from the cache');
      assert.ok(fs.existsSync(path.join(data, 'templates', 'tpl_smoke001.json')));
      const anon = app.VT.ui.httpStore.createHttpStore({ api, fetch: pageFetch });
      await assert.rejects(anon.remove('templates/tpl_smoke001.json'), (e) => e.name === 'UnauthenticatedError');
      await assert.rejects(ctx.store.remove('templates/tpl_nothere1.json', { actor: ctx.user }), (e) => ctx.store.isNotFound(e));
    });
  } finally {
    try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) { /* already gone */ }
    await sleep(500);
    fs.rmSync(data, { recursive: true, force: true });
  }
  results.forEach((r) => console.log(r));
  console.log('\nserver smoke: ' + results.length + ' checks passed');
}

main().catch((e) => {
  console.error('server smoke FAILED: ' + (e && e.stack ? e.stack : e));
  process.exit(1);
});
