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
