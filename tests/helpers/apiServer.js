// Test-only: builds the real C# API (server/src/VersionTracker.Api) once per test run into its own output folder and runs ONE instance over a scratch data folder; started on first use, stopped when node exits. The data folder is wiped between test worlds (tests/helpers/dataFolder.js).
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn, execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..', '..');
const PROJECT = path.join(ROOT, 'server', 'src', 'VersionTracker.Api', 'VersionTracker.Api.csproj');
/** Own build output, so a server already running from bin/ (start-local.ps1) never locks the test build. */
const OUT = path.join(os.tmpdir(), 'vt-test-api-build');
const DLL = path.join(OUT, 'VersionTracker.Api.dll');
const START_TIMEOUT_MS = 30000;

/** @type {{api:string, dataDir:string, child:Object}|null} */
let running = null;
/** @type {string|null} the scratch data folder (created on first use, synchronously, so a test can seed it before the server starts) */
let scratch = null;
/** @type {Promise<{api:string, dataDir:string}>|null} */
let starting = null;

/** @returns {Promise<number>} a free TCP port on 127.0.0.1 */
const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer();
  s.once('error', reject);
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Builds the API (dotnet build, incremental). Set VT_TEST_SKIP_BUILD=1 to reuse the last build. @returns {void} throws when the build fails */
function build() {
  if (process.env.VT_TEST_SKIP_BUILD === '1' && fs.existsSync(DLL)) return;
  try {
    execFileSync('dotnet', ['build', PROJECT, '-c', 'Debug', '-nologo', '-v', 'q', '-o', OUT], { stdio: 'pipe', windowsHide: true });
  } catch (e) {
    throw new Error('dotnet build of the test API failed (the node UI tests need dotnet and the .NET 6+ SDK):\n' + String(e.stdout || '') + String(e.stderr || e.message));
  }
}

/** @param {string} api @returns {Promise<boolean>} */
async function healthy(api) {
  try {
    const r = await fetch(api + '/api/health');
    return r.ok && (await r.json()).mode === 'server';
  } catch (e) { return false; }
}

async function launch() {
  build();
  const dir = dataDir();
  const port = await freePort();
  const api = 'http://127.0.0.1:' + port;
  let log = '';
  const child = spawn('dotnet', [DLL, '--DataFolder=' + dir, '--Port=' + port], { cwd: OUT, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', (d) => { log += d; });
  child.stderr.on('data', (d) => { log += d; });
  const end = Date.now() + START_TIMEOUT_MS;
  while (!(await healthy(api))) {
    if (child.exitCode !== null) throw new Error('the test API exited during start-up:\n' + log);
    if (Date.now() > end) { child.kill(); throw new Error('the test API did not answer within ' + START_TIMEOUT_MS + ' ms:\n' + log); }
    await sleep(50);
  }
  child.stdout.removeAllListeners('data');
  child.stdout.resume();
  child.stderr.resume();
  // a script that simply ends (e.g. tools/parity/versionCases.js) must not be kept alive by the API: the 'exit' handler below stops it
  child.unref();
  child.stdout.unref();
  child.stderr.unref();
  process.on('exit', () => {
    try { child.kill(); } catch (e) { /* already gone */ }
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* best effort */ }
  });
  running = { api, dataDir: dir, child };
  return { api, dataDir: dir };
}

/** @returns {string} the scratch data folder the test API serves (created on the first call) */
function dataDir() {
  if (!scratch) scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'vt-test-data-'));
  return scratch;
}

/** @returns {Promise<{api:string, dataDir:string}>} the running test API (started, and built, on the first call) */
function ensureServer() {
  if (running) return Promise.resolve({ api: running.api, dataDir: running.dataDir });
  if (!starting) starting = launch();
  return starting;
}

/** @returns {{api:string, dataDir:string}|null} the running test API, or null before ensureServer() resolved */
const current = () => (running ? { api: running.api, dataDir: running.dataDir } : null);

module.exports = { ensureServer, current, dataDir };
