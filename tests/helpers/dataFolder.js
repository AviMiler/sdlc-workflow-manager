// Test-only: the test API's scratch data folder as one test world (createDataFolder wipes it), with small helpers over the real files (put, peek, files, exists, list) and the fault hooks / write counter the page's requests honour (tests/helpers/serverFetch.js).
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const AS = require('./apiServer.js');
const SET = require('../../js/model/settings.js');
const D = require('../../js/model/defaults.js');
const SCH = require('../../js/core/schema.js');

/** The folders the API creates at its start-up (FolderBootstrap.EnsureFoldersAsync). */
const FOLDERS = ['config', 'templates', 'versions', 'archive', 'components'];

let generation = 0;
/** mtime of the next put: always moves forward, so loadDir's lastModified+size cache sees every put as a change. */
let clock = 0;

/**
 * @typedef {Object} DataFolder
 * @property {string} dir absolute path of the folder the test API serves
 * @property {{keys:()=>Iterator<string>, has:(p:string)=>boolean, get:(p:string)=>({text:string,lastModified:number}|undefined), delete:(p:string)=>boolean, entries:()=>Iterator<Array>}} files the files, by forward-slash path relative to the folder
 * @property {{failWrite?:(path:string)=>boolean, afterWrite?:(path:string, mem:DataFolder)=>Promise<void>, beforeRead?:(path:string, mem:DataFolder)=>Promise<void>, failList?:(dir:string)=>boolean}} hooks
 *   applied by the page's fetch: failWrite = that write request never reaches the API (a lost connection); afterWrite runs once the API answered a write; beforeRead runs before a read reaches it; failList = that folder listing never reaches it
 * @property {number} writeCount file writes the API confirmed (save, createDocument, writeVerified, migrate; a removal is no write)
 * @property {(p:string, text:string)=>void} put writes a file directly (the "disk"), bypassing the API
 * @property {(p:string)=>Object} peek the parsed JSON of a file
 * @property {(p:string)=>Promise<boolean>} exists
 * @property {(dir:string)=>Promise<{name:string, kind:'file'|'directory'}[]>} list
 */

/**
 * Starts a fresh world: wipes the test API's data folder and recreates its folders. Any earlier DataFolder stops working (one world at a time).
 * @returns {DataFolder}
 */
function createDataFolder() {
  const dir = AS.dataDir();
  const mine = ++generation;
  fs.readdirSync(dir).forEach((n) => fs.rmSync(path.join(dir, n), { recursive: true, force: true }));
  FOLDERS.forEach((f) => fs.mkdirSync(path.join(dir, f), { recursive: true }));

  const live = () => { if (mine !== generation) throw new Error('this test world was replaced by a newer createDataFolder() (one world at a time)'); };
  const abs = (p) => { live(); return path.join(dir, ...String(p).split('/')); };
  const isFile = (p) => { try { return fs.statSync(abs(p)).isFile(); } catch (e) { return false; } };

  /** @param {string} rel @returns {string[]} every file below rel, as forward-slash paths */
  function walk(rel) {
    const out = [];
    const base = rel ? abs(rel) : (live(), dir);
    for (const ent of fs.readdirSync(base, { withFileTypes: true })) {
      const p = rel ? rel + '/' + ent.name : ent.name;
      if (ent.isDirectory()) out.push(...walk(p)); else out.push(p);
    }
    return out.sort();
  }

  const get = (p) => {
    if (!isFile(p)) return undefined;
    return { text: fs.readFileSync(abs(p), 'utf8'), lastModified: fs.statSync(abs(p)).mtimeMs };
  };
  const files = {
    keys: () => walk('')[Symbol.iterator](),
    has: isFile,
    get,
    delete: (p) => { if (!isFile(p)) return false; fs.rmSync(abs(p)); return true; },
    entries: () => walk('').map((p) => [p, get(p)])[Symbol.iterator](),
    [Symbol.iterator]() { return this.entries(); }
  };

  const mem = {
    dir,
    files,
    hooks: {},
    writeCount: 0,
    put(p, text) {
      const file = abs(p);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text, 'utf8');
      clock = Math.max(clock + 1, Date.now() + 1000);
      fs.utimesSync(file, new Date(clock), new Date(clock));
    },
    peek: (p) => JSON.parse(fs.readFileSync(abs(p), 'utf8')),
    exists: async (p) => isFile(p),
    async list(d) {
      return fs.readdirSync(abs(d), { withFileTypes: true }).map((e) => ({ name: e.name, kind: e.isDirectory() ? 'directory' : 'file' }));
    }
  };
  return mem;
}

/**
 * What the API does at its start-up for a folder that lacks them: settings.json and users.json, only where missing (an existing file, even a corrupt one, is never touched).
 * Called when a page boots, because the test API started once for the whole run and the world was wiped since.
 * @param {DataFolder} mem @returns {void}
 */
function bootstrapConfig(mem) {
  const now = new Date().toISOString();
  if (!mem.files.has('config/settings.json')) mem.put('config/settings.json', JSON.stringify(SET.defaultSettings(D.SYSTEM_ACTOR, now), null, 2));
  if (!mem.files.has('config/users.json')) mem.put('config/users.json', JSON.stringify({ schemaVersion: SCH.CURRENT_SCHEMA_VERSION, users: {} }, null, 2));
}

module.exports = { createDataFolder, bootstrapConfig, FOLDERS };
