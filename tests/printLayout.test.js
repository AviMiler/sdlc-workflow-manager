// Print and layout faults of manual testing (D4.7, D4.9, C1.9/F4.10, F4.1): the print copy of text boxes (js/ui/fieldWidgets.js) and the stylesheet rules that keep values, tables and long names on the page.
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('./helpers/harness.js');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');

/** Loads fieldWidgets.js over a minimal page holding the given text boxes. */
function loadWithBoxes(boxes) {
  const handlers = {};
  let mirrors = [];
  let asked = '';
  boxes.forEach((b) => { b.after = (node) => { node.remove = () => { mirrors = mirrors.filter((m) => m !== node); }; mirrors.push(node); }; });
  const win = {
    VT: { dom: { h: (tag, props, text) => ({ tag, className: props.class, text }) } },
    document: { querySelectorAll: (sel) => { if (sel === '.print-mirror') return mirrors.slice(); asked = sel; return boxes; } },
    addEventListener: (type, fn) => { handlers[type] = fn; }
  };
  win.window = win;
  vm.runInContext(read('js/ui/fieldWidgets.js'), vm.createContext(win));
  return { handlers, mirrors: () => mirrors, asked: () => asked };
}

test('D4.7: before printing every non-empty text box gets one copy with its full current text, removed afterwards', () => {
  const long = 'line\n'.repeat(200) + 'end';
  const page = loadWithBoxes([{ value: long }, { value: '' }, { value: 'typed, not saved' }]);
  page.handlers.beforeprint();
  page.handlers.beforeprint(); // a second print without afterprint does not double them
  assert.deepStrictEqual(page.mirrors().map((m) => m.text), [long, 'typed, not saved']);
  assert.ok(page.mirrors().every((m) => m.className === 'print-mirror print-only'));
  assert.ok(/textarea/.test(page.asked()) && /input\[type="text"\]/.test(page.asked()));
  page.handlers.afterprint();
  assert.strictEqual(page.mirrors().length, 0);
});

test('D4.7: print shows the chosen status / multi-select buttons and the text copies instead of the boxes', () => {
  const css = read('css/print.css');
  assert.ok(/\.fseg-btn\.is-on, \.chip-toggle\.is-on \{ display: inline-block !important;/.test(css));
  assert.ok(/textarea:has\(\+ \.print-mirror\), input:has\(\+ \.print-mirror\) \{ display: none !important; \}/.test(css));
  assert.ok(/\.print-mirror \{[^}]*white-space: pre-wrap;[^}]*overflow-wrap: anywhere;/.test(css));
});

test('D4.9: printed tables wrap their cells and do not scroll, so no column is cut off', () => {
  const css = read('css/print.css');
  assert.ok(/\.table-wrap \{ overflow: visible !important; \}/.test(css));
  assert.ok(/table\.data th, table\.data td \{[^}]*min-width: 0 !important;[^}]*white-space: normal !important;/.test(css));
});

test('C1.9 / F4.10: long names without spaces break; the version header never widens to them', () => {
  assert.ok(/\.vh, .*\.field-name, .*\.vgroup-head, .*\{ min-width: 0; overflow-wrap: anywhere; \}/.test(read('css/app.css')));
  assert.ok(/\.vh \{[^}]*flex-wrap: nowrap;/.test(read('css/version.css')));
});

test('F4.1: the narrow rail and the MCP approvals log wrap instead of scrolling sideways', () => {
  const rail = read('css/shell.css').split('\n').find((l) => l.startsWith('  .rail { flex: none;'));
  assert.ok(/flex-wrap: wrap;/.test(rail) && !/overflow-x/.test(rail));
  assert.ok(/table\.data\.mcp-log th, table\.data\.mcp-log td \{[^}]*white-space: normal;/.test(read('css/permissions.css')));
});

test('long header notes print in full: the cut text is for the screen only; the timeline pill is capped', () => {
  const print = read('css/print.css');
  assert.ok(/\.vh-notes-short \{ display: none; \}/.test(print));
  assert.ok(/\.vh-notes-full \{ display: inline;/.test(print));
  assert.ok(/\.vh-notes-full \{ display: none; \}/.test(read('css/version.css')));
  assert.ok(/\.tl-track \.tl-pill \{ max-width: calc\(2 \* \(var\(--pct\) \* 1% \+ var\(--sp-10\)\)\); \}/.test(read('css/dashboard.css')));
});
