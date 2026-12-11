// CSS lint (SPEC 5.10): no raw colors outside the token definitions in css/app.css, no raw border-radius / font-size / spacing literals where a token exists.
'use strict';
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('./helpers/harness.js');

const DIR = path.join(__dirname, '..', 'css');
const FILES = fs.readdirSync(DIR).filter((f) => f.endsWith('.css'));
const COLOR = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;
const TOKEN_DEF = /^\s*--[\w-]+\s*:/; // a custom-property definition (tokens, icon data URIs)
const DOCUMENTED_EXCEPTIONS = []; // "<file>:<trimmed line>" entries, each with a reason; empty on purpose
const lines = (f) => fs.readFileSync(path.join(DIR, f), 'utf8').split('\n').map((text, i) => ({ f, n: i + 1, text }));
const noComment = (s) => s.replace(/\/\*.*?\*\//g, '');

test('css files use raw colors only inside custom-property (token) definitions', () => {
  const bad = [];
  FILES.forEach((f) => lines(f).forEach((l) => {
    const t = noComment(l.text);
    if (!COLOR.test(t.replace(/url\("data:[^)]*\)/g, ''))) return;
    if (TOKEN_DEF.test(t) && f === 'app.css') return;
    if (DOCUMENTED_EXCEPTIONS.indexOf(f + ':' + l.text.trim()) !== -1) return;
    bad.push(f + ':' + l.n + ' ' + l.text.trim());
  }));
  assert.deepStrictEqual(bad, []);
});

test('no raw pixel radius, and no raw font-size px (tokens: --radius*, --fs-*), outside app.css token definitions and print.css', () => {
  const bad = [];
  FILES.filter((f) => f !== 'print.css').forEach((f) => lines(f).forEach((l) => {
    const t = noComment(l.text);
    if (TOKEN_DEF.test(t)) return;
    if (/border-radius:\s*[1-9]\d*px|(^|[\s;{])font-size:\s*\d+px/.test(t)) bad.push(f + ':' + l.n + ' ' + l.text.trim());
  }));
  assert.deepStrictEqual(bad, []);
});

test('padding / margin / gap use spacing tokens for every on-grid value (4 8 12 16 20 24 32 40 and the half steps 2 6 10 14)', () => {
  const bad = [];
  FILES.filter((f) => f !== 'print.css').forEach((f) => lines(f).forEach((l) => {
    const t = noComment(l.text);
    if (TOKEN_DEF.test(t)) return;
    const re = /(?:^|[\s;{])(?:padding|margin|gap|row-gap|column-gap)[a-z-]*\s*:\s*([^;}]*)/g;
    let m;
    while ((m = re.exec(t))) if (/(^|\s)(2|4|6|8|10|12|14|16|20|24|32|40)px(?=\s|$)/.test(m[1])) bad.push(f + ':' + l.n + ' ' + l.text.trim());
  }));
  assert.deepStrictEqual(bad, []);
});

// ---------- print.css (every stage prints, chrome does not) ----------
/** @returns {{sel:string[], body:string}[]} the rules inside print.css's @media print block (comments stripped) */
function printRules() {
  const text = fs.readFileSync(path.join(DIR, 'print.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const at = text.indexOf('@media print');
  assert.ok(at !== -1, 'print.css has an @media print block');
  const rules = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  re.lastIndex = text.indexOf('{', at) + 1;
  while ((m = re.exec(text))) rules.push({ sel: m[1].split(',').map((s) => s.trim().replace(/\s+/g, ' ')), body: m[2].replace(/\s+/g, ' ') });
  return rules;
}

test('print.css: a rule for .stage[hidden] forces display:block !important, so hidden stages still print', () => {
  const rule = printRules().find((r) => r.sel.includes('.stage[hidden]'));
  assert.ok(rule, 'a print rule lists .stage[hidden]');
  assert.match(rule.body, /(^|;|\s)display:\s*block\s*!important/);
});

test('print.css: the on-screen chrome is display:none !important (every class is emitted by the JS or tracker.html)', () => {
  const hiding = printRules().filter((r) => /(^|;|\s)display:\s*none\s*!important/.test(r.body)).flatMap((r) => r.sel);
  ['.rail', '.pipe', '.stage-pager', '.vh-drawer-wrap', '.drawer-scrim', '.palette-scrim', '.team-host', '.structure-host', '.savebar', '.vh-actions']
    .forEach((c) => assert.ok(hiding.includes(c), c + ' is hidden in print'));
});

test('print.css: the details group and the first stage share a page (.stage-details + .stage keeps break-before:auto)', () => {
  const rule = printRules().find((r) => r.sel.includes('.stage-details + .stage'));
  assert.ok(rule, 'a print rule for .stage-details + .stage');
  assert.match(rule.body, /(^|[;\s{])break-before:\s*auto/);
});
