// Test runner: loads every tests/*.test.js, runs them, prints a summary. Usage: node tests/run.js [filter]
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const harness = require('./helpers/harness.js');

const filter = process.argv[2];
const files = fs.readdirSync(__dirname).filter((f) => f.endsWith('.test.js')).sort();

for (const f of files) {
  harness.setCurrentFile(f.replace('.test.js', ''));
  require(path.join(__dirname, f));
}

harness.runAll(filter).then((res) => {
  for (const f of res.failures) {
    console.log('FAIL ' + f.name + '\n     ' + String(f.error && f.error.stack || f.error).split('\n').slice(0, 4).join('\n     '));
  }
  console.log('\n' + res.passed + ' passed, ' + res.failed + ' failed');
  process.exit(res.failed ? 1 : 0);
});
