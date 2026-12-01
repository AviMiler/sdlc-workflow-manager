// File System Access layer: folder picking, IndexedDB handle persistence, and an fs adapter (nested paths) over a DirectoryHandle.
(function (root) {
  'use strict';

  var DB_NAME = 'versionTracker';
  var STORE = 'handles';
  var KEY = 'rootDir';

  function notFound(path, cause) {
    var e = new Error('Not found: ' + path);
    e.name = 'NotFoundError';
    if (cause) e.cause = cause;
    return e;
  }

  /** @param {string} path @returns {string[]} non-empty segments, rejecting '..' */
  function splitPath(path) {
    var parts = String(path || '').split('/').filter(function (s) { return s !== '' && s !== '.'; });
    if (parts.indexOf('..') !== -1) throw new Error('Invalid path: ' + path);
    return parts;
  }

  /**
   * Walks to the directory handle for segments.
   * @param {FileSystemDirectoryHandle} rootHandle @param {string[]} segs @param {boolean} create
   * @returns {Promise<FileSystemDirectoryHandle>}
   */
  async function walkDirs(rootHandle, segs, create) {
    var dir = rootHandle;
    for (var i = 0; i < segs.length; i++) {
      try {
        dir = await dir.getDirectoryHandle(segs[i], { create: create });
      } catch (e) {
        if (e && e.name === 'NotFoundError') throw notFound(segs.slice(0, i + 1).join('/'), e);
        throw e;
      }
    }
    return dir;
  }

  /**
   * Builds the storage fs adapter over a root directory handle. All methods reject on failure; nothing is swallowed
   * except the documented NotFound -> false result of exists().
   * @param {FileSystemDirectoryHandle} rootHandle
   * @returns {{readText:Function,writeText:Function,list:Function,remove:Function,exists:Function,mkdir:Function,lastModified:Function}}
   */
  function createFs(rootHandle) {
    if (!rootHandle) throw new Error('createFs: rootHandle is required');

    async function getFile(path) {
      var segs = splitPath(path);
      if (!segs.length) throw new Error('Invalid file path: ' + path);
      var name = segs.pop();
      var dir = await walkDirs(rootHandle, segs, false);
      try {
        var fh = await dir.getFileHandle(name);
        return await fh.getFile();
      } catch (e) {
        if (e && e.name === 'NotFoundError') throw notFound(path, e);
        throw e;
      }
    }

    return {
      /** @param {string} path @returns {Promise<string>} */
      async readText(path) {
        var file = await getFile(path);
        return file.text();
      },
      /** Creates missing parent directories. @param {string} path @param {string} text @returns {Promise<void>} */
      async writeText(path, text) {
        var segs = splitPath(path);
        if (!segs.length) throw new Error('Invalid file path: ' + path);
        var name = segs.pop();
        var dir = await walkDirs(rootHandle, segs, true);
        var fh = await dir.getFileHandle(name, { create: true });
        var w = await fh.createWritable();
        try {
          await w.write(text);
        } catch (e) {
          try { await w.abort(); } catch (_) { /* original error is rethrown below */ }
          throw e;
        }
        await w.close();
      },
      /** @param {string} dir @returns {Promise<{name:string,kind:'file'|'directory',lastModified:number,size:number}[]>} */
      async list(dir) {
        var d = await walkDirs(rootHandle, splitPath(dir), false);
        var out = [];
        for await (var entry of d.values()) {
          if (entry.kind === 'file') {
            var f = await entry.getFile();
            out.push({ name: entry.name, kind: 'file', lastModified: f.lastModified, size: f.size });
          } else {
            out.push({ name: entry.name, kind: 'directory', lastModified: 0, size: 0 });
          }
        }
        return out;
      },
      /** Removes a file (or an empty directory). Throws NotFoundError if absent. @param {string} path @returns {Promise<void>} */
      async remove(path) {
        var segs = splitPath(path);
        if (!segs.length) throw new Error('Invalid path: ' + path);
        var name = segs.pop();
        var dir = await walkDirs(rootHandle, segs, false);
        try {
          await dir.removeEntry(name);
        } catch (e) {
          if (e && e.name === 'NotFoundError') throw notFound(path, e);
          throw e;
        }
      },
      /** @param {string} path @returns {Promise<boolean>} true for a file or directory */
      async exists(path) {
        var segs = splitPath(path);
        if (!segs.length) return true;
        var name = segs.pop();
        var dir;
        try { dir = await walkDirs(rootHandle, segs, false); } catch (e) {
          if (e && e.name === 'NotFoundError') return false;
          throw e;
        }
        try { await dir.getFileHandle(name); return true; } catch (e) {
          if (!e || (e.name !== 'NotFoundError' && e.name !== 'TypeMismatchError')) throw e;
        }
        try { await dir.getDirectoryHandle(name); return true; } catch (e) {
          if (e && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError')) return false;
          throw e;
        }
      },
      /** Creates the directory and any missing parents. @param {string} path @returns {Promise<void>} */
      async mkdir(path) {
        await walkDirs(rootHandle, splitPath(path), true);
      },
      /** @param {string} path @returns {Promise<number>} epoch ms */
      async lastModified(path) {
        var file = await getFile(path);
        return file.lastModified;
      }
    };
  }

  /** @returns {Promise<IDBDatabase>} */
  function openDb() {
    return new Promise(function (resolve, reject) {
      if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB is not available')); return; }
      var req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function () { req.result.createObjectStore(STORE); };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('IndexedDB open failed')); };
    });
  }

  /** @param {'readonly'|'readwrite'} mode @param {function(IDBObjectStore):IDBRequest} fn @returns {Promise<any>} */
  async function withStore(mode, fn) {
    var db = await openDb();
    try {
      return await new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, mode);
        var req = fn(tx.objectStore(STORE));
        tx.oncomplete = function () { resolve(req.result); };
        tx.onerror = function () { reject(tx.error || new Error('IndexedDB transaction failed')); };
        tx.onabort = function () { reject(tx.error || new Error('IndexedDB transaction aborted')); };
      });
    } finally {
      db.close();
    }
  }

  /** @param {FileSystemDirectoryHandle} handle @returns {Promise<void>} */
  function saveHandle(handle) { return withStore('readwrite', function (s) { return s.put(handle, KEY); }); }

  /** @returns {Promise<FileSystemDirectoryHandle|null>} */
  async function loadHandle() {
    var h = await withStore('readonly', function (s) { return s.get(KEY); });
    return h || null;
  }

  /** @returns {Promise<void>} */
  function forgetHandle() { return withStore('readwrite', function (s) { return s.delete(KEY); }); }

  /**
   * Shows the directory picker and persists the chosen handle. Must be called from a user gesture.
   * Rejects with AbortError if the user cancels.
   * @returns {Promise<FileSystemDirectoryHandle>}
   */
  async function pickFolder() {
    if (typeof root.showDirectoryPicker !== 'function') throw new Error('showDirectoryPicker is not supported (Chrome required)');
    var handle = await root.showDirectoryPicker({ mode: 'readwrite' });
    await saveHandle(handle);
    return handle;
  }

  /**
   * Loads the saved handle and checks readwrite permission. Requesting permission needs a user gesture, so call this
   * from a click handler when status is 'prompt'.
   * @param {{request?:boolean}} [opts] request=true asks the browser to re-grant permission (user click required)
   * @returns {Promise<{status:'none'|'granted'|'prompt'|'denied', handle:FileSystemDirectoryHandle|null}>}
   */
  async function restoreHandle(opts) {
    var handle = await loadHandle();
    if (!handle) return { status: 'none', handle: null };
    var o = { mode: 'readwrite' };
    var state = await handle.queryPermission(o);
    if (state !== 'granted' && opts && opts.request) state = await handle.requestPermission(o);
    return { status: state, handle: handle };
  }

  var api = {
    pickFolder: pickFolder,
    restoreHandle: restoreHandle,
    saveHandle: saveHandle,
    loadHandle: loadHandle,
    forgetHandle: forgetHandle,
    createFs: createFs
  };

  root.VT = root.VT || {};
  root.VT.fsAccess = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
