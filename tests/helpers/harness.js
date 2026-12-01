// Minimal dependency-free test harness: test(name, fn) registers async-capable tests; run.js executes them.
'use strict';

const registry = [];

/** @param {string} name @param {() => (void|Promise<void>)} fn */
function test(name, fn) {
  registry.push({ name, fn, file: currentFile });
}

let currentFile = '';
/** @param {string} file */
function setCurrentFile(file) {
  currentFile = file;
}

/**
 * Runs every registered test sequentially.
 * @param {string} [filter] substring filter on "file: name"
 * @returns {Promise<{passed:number, failed:number, failures:{name:string, error:Error}[]}>}
 */
async function runAll(filter) {
  let passed = 0;
  const failures = [];
  for (const t of registry) {
    const label = t.file + ': ' + t.name;
    if (filter && label.indexOf(filter) === -1) continue;
    try {
      await t.fn();
      passed++;
    } catch (error) {
      failures.push({ name: label, error });
    }
  }
  return { passed, failed: failures.length, failures };
}

module.exports = { test, runAll, setCurrentFile };
