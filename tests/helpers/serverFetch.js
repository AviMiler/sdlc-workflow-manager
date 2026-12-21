// Test-only: the page's fetch against the test API (vt-server.json answered with the API address, everything else over real HTTP), with the data folder's fault hooks and write counter, and tracking of requests in flight so the harness can wait until the page is idle.
'use strict';
const AS = require('./apiServer.js');
const HS = require('../../js/ui/httpStore.js');

const WRITES = ['save', 'createDocument', 'writeVerified', 'remove', 'migrate'];
const READS = ['readJson', 'loadDir', 'list', 'exists'];

/** @type {Set<Promise<void>>} requests that have not answered yet (all pages, all stores) */
const inflight = new Set();

/** @returns {boolean} some request is still on its way */
const pending = () => inflight.size > 0;

/** @returns {Promise<void>} resolves when at least one request in flight settled (never rejects) */
const someSettled = () => Promise.race(Array.from(inflight));

/** @param {string} method @param {Object} res parsed 200 answer @returns {boolean} the API reports that it wrote a file (a removal is no write) */
function wrote(method, res) {
  if (method === 'save') return !!res && res.status === 'saved' && res.attempts > 0;
  if (method === 'createDocument') return !!res && res.status === 'created';
  if (method === 'writeVerified') return !!res && res.ok === true;
  if (method === 'migrate') return !!res && res.status === 'migrated';
  return false; // remove deletes, it writes nothing
}

/**
 * @param {import('./dataFolder.js').DataFolder} mem the world (its hooks and writeCount) @param {string} api the test API address
 * @returns {(url:string, init?:Object)=>Promise<Object>} a window.fetch for the page (or for httpStore in a node test)
 */
function createFetch(mem, api) {
  async function run(url, init) {
    if (url === 'vt-server.json') return new Response(JSON.stringify({ api }), { status: 200 });
    const method = url.indexOf(api + '/api/') === 0 ? url.slice((api + '/api/').length) : '';
    const body = init && typeof init.body === 'string' ? JSON.parse(init.body) : {};
    const target = body.path || body.dir || '';
    const h = mem.hooks || {};
    if (WRITES.includes(method) && h.failWrite && h.failWrite(target)) throw new TypeError('Failed to fetch (simulated write failure: ' + target + ')');
    if ((method === 'list' || method === 'loadDir') && h.failList && h.failList(target)) throw new TypeError('Failed to fetch (simulated listing failure: ' + target + ')');
    if (READS.includes(method) && h.beforeRead) await h.beforeRead(target, mem);
    const res = await fetch(url, init);
    const text = await res.text();
    if (WRITES.includes(method) && res.ok) {
      let parsed = null;
      try { parsed = JSON.parse(text); } catch (e) { parsed = null; }
      if (wrote(method, parsed)) mem.writeCount++;
      if (h.afterWrite) await h.afterWrite(target, mem);
    }
    return new Response(text, { status: res.status });
  }
  return (url, init) => {
    const p = run(url, init);
    const done = p.then(() => {}, () => {});
    inflight.add(done);
    done.then(() => inflight.delete(done));
    return p;
  };
}

/**
 * A store over the test API for node tests that drive model code without a page (archive moves, save flows, several clients).
 * @param {import('./dataFolder.js').DataFolder} mem @param {string|null|{id:string}} [user] who acts when a call names no actor (X-VT-User)
 * @returns {Promise<Object>} the httpStore API
 */
async function createServerStore(mem, user) {
  const { api } = await AS.ensureServer();
  const id = user && typeof user === 'object' ? user.id : user || null;
  return HS.createHttpStore({ api, fetch: createFetch(mem, api), userId: () => id });
}

module.exports = { createFetch, createServerStore, pending, someSettled };
