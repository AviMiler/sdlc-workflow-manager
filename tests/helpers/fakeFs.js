// In-memory fake of the storage fs interface (readText/writeText/remove/list/exists) with fault-injection hooks for tests.
'use strict';

function notFound(path) {
  const e = new Error('Not found: ' + path);
  e.name = 'NotFoundError';
  return e;
}

/**
 * @returns {{
 *  files: Map<string,{text:string,lastModified:number}>, hooks: {afterWrite?:Function, beforeRead?:Function, failWrite?:Function},
 *  writeCount: number, readText:Function, writeText:Function, remove:Function, list:Function, exists:Function, put:Function, peek:Function
 * }}
 */
function createFakeFs() {
  const files = new Map();
  let clock = 1000;
  const fs = {
    files,
    hooks: {},
    writeCount: 0,
    async readText(path) {
      if (fs.hooks.beforeRead) await fs.hooks.beforeRead(path, fs);
      if (!files.has(path)) throw notFound(path);
      return files.get(path).text;
    },
    async writeText(path, text) {
      if (fs.hooks.failWrite && fs.hooks.failWrite(path)) throw new Error('simulated write failure');
      files.set(path, { text, lastModified: ++clock });
      fs.writeCount++;
      if (fs.hooks.afterWrite) await fs.hooks.afterWrite(path, fs);
    },
    async remove(path) {
      if (!files.has(path)) throw notFound(path);
      files.delete(path);
    },
    async exists(path) {
      return files.has(path);
    },
    /** @param {string} dir @returns {Promise<{name:string,kind:'file'|'directory',lastModified:number,size:number}[]>} */
    async list(dir) {
      const prefix = dir ? dir.replace(/\/$/, '') + '/' : '';
      const out = new Map();
      for (const [p, f] of files) {
        if (!p.startsWith(prefix)) continue;
        const rest = p.slice(prefix.length);
        const slash = rest.indexOf('/');
        if (slash === -1) out.set(rest, { name: rest, kind: 'file', lastModified: f.lastModified, size: f.text.length });
        else out.set(rest.slice(0, slash), { name: rest.slice(0, slash), kind: 'directory', lastModified: 0, size: 0 });
      }
      return Array.from(out.values());
    },
    /** Test helper: write directly, bypassing hooks and counters. */
    put(path, text) {
      files.set(path, { text, lastModified: ++clock });
    },
    /** Test helper: parsed JSON of a file. */
    peek(path) {
      return JSON.parse(files.get(path).text);
    }
  };
  return fs;
}

module.exports = { createFakeFs };
