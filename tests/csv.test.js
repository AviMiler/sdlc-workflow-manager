// Tests for js/model/csv.js: CSV escaping, UTF-8 BOM, version CSV (row per field), dashboard CSV.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const CSV = require('../js/model/csv.js');
const E = require('../js/core/elements.js');
const P = require('../js/core/paths.js');
const { DANA, T1, makeVersionDoc } = require('./helpers/fixtures.js');

const ctx = { userName: (id) => id, roleName: (id) => id };

test('output starts with a UTF-8 BOM so Excel reads Hebrew', () => {
  const out = CSV.toCsv([['שלב', 'שדה']]);
  assert.strictEqual(out.charCodeAt(0), 0xfeff);
  assert.strictEqual(out.slice(1), 'שלב,שדה');
});

test('written as UTF-8 bytes the file begins with EF BB BF and keeps Hebrew intact', () => {
  const bytes = Buffer.from(CSV.toCsv([['גירסה']]), 'utf8');
  assert.deepStrictEqual(Array.from(bytes.slice(0, 3)), [0xef, 0xbb, 0xbf]);
  assert.strictEqual(bytes.slice(3).toString('utf8'), 'גירסה');
});

test('rows are CRLF separated; commas, quotes and newlines are quoted and escaped', () => {
  const out = CSV.toCsv([['a,b', 'say "hi"', 'line1\nline2'], ['x', null, undefined, 5, true]]).slice(1);
  assert.strictEqual(out, '"a,b","say ""hi""","line1\nline2"\r\nx,,,5,true');
});

test('cells that Excel would run as formulas are neutralised, plain numbers are not', () => {
  assert.strictEqual(CSV.escapeCell('=SUM(A1)'), "'=SUM(A1)");
  assert.strictEqual(CSV.escapeCell('+1+1'), "'+1+1");
  assert.strictEqual(CSV.escapeCell('@cmd'), "'@cmd");
  assert.strictEqual(CSV.escapeCell('-cmd'), "'-cmd");
  assert.strictEqual(CSV.escapeCell('-5'), '-5');
  assert.strictEqual(CSV.escapeCell('+12.5'), '+12.5');
  assert.strictEqual(CSV.escapeCell(-5), '-5');
});

test('versionCsv: header plus one row per visible value field with all spec columns', () => {
  const doc = makeVersionDoc();
  const f = P.findItem(doc, 'itm_task0001').item;
  f.value = E.applyChange(f.value, { data: { done: true }, na: null, dueDate: null, assignee: null }, DANA, T1, 'בוצע');
  const out = CSV.versionCsv(doc, ctx);
  assert.strictEqual(out.charCodeAt(0), 0xfeff);
  const lines = out.slice(1).split('\r\n');
  assert.strictEqual(lines[0], 'שלב,שדה,סוג,ערך,סטטוס השלמה,עודכן על ידי,מתי,הערה');
  assert.strictEqual(lines.length, 1 + 5);
  const row = lines.find((l) => l.indexOf('Code Review') !== -1).split(',');
  assert.deepStrictEqual(row.slice(0, 2), ['פיתוח', 'Code Review']);
  assert.strictEqual(row[3], 'בוצע');
  assert.strictEqual(row[4], 'הושלם');
  assert.strictEqual(row[5], DANA.name);
  assert.strictEqual(row[6], T1);
  assert.strictEqual(row[7], 'בוצע');
});

test('versionCsv: untouched fields show no editor, hidden fields and stages are left out, NA/blocked statuses are spelled out', () => {
  const doc = makeVersionDoc();
  const hide = (el) => E.applyChange(el, Object.assign(E.contentOf(el), { hidden: true }), DANA, T1, '');
  P.findItem(doc, 'itm_text0001').item.def = hide(P.findItem(doc, 'itm_text0001').item.def);
  const appr = P.findItem(doc, 'itm_appr0001').item;
  appr.value = E.applyChange(appr.value, { data: { decision: 'rejected', comment: 'x' }, na: null }, DANA, T1, '');
  const dev = P.findItem(doc, 'itm_task0001').item;
  dev.def = E.applyChange(dev.def, Object.assign(E.contentOf(dev.def), { allowNA: true }), DANA, T1, '');
  dev.value = E.applyChange(dev.value, { data: {}, na: { reason: 'אין צורך' } }, DANA, T1, '');
  const rows = CSV.versionRows(doc, ctx);
  const find = (label) => rows.find((r) => r[1] === label);
  assert.strictEqual(find('Branch'), undefined);
  assert.strictEqual(find('Go/No-Go')[5], '');
  assert.strictEqual(find('Go/No-Go')[4], 'לא התחיל');
  assert.strictEqual(find('אישור QA')[4], 'חסום');
  assert.strictEqual(find('Code Review')[4], 'לא רלוונטי');
  assert.strictEqual(find('Code Review')[3], 'לא רלוונטי: אין צורך');
  const hiddenStage = E.applyChange(doc.stages[1].def, Object.assign(E.contentOf(doc.stages[1].def), { hidden: true }), DANA, T1, '');
  doc.stages[1].def = hiddenStage;
  assert.strictEqual(CSV.versionRows(doc, ctx).find((r) => r[1] === 'Smoke'), undefined);
});

test('versionCsv: NA counts only when valid (non-blank reason, not a per-position field), like the progress count', () => {
  const doc = makeVersionDoc();
  const allowNA = (it) => { it.def = E.applyChange(it.def, Object.assign(E.contentOf(it.def), { allowNA: true }), DANA, T1, ''); };
  const dev = P.findItem(doc, 'itm_task0001').item;
  allowNA(dev);
  dev.value = E.applyChange(dev.value, { data: {}, na: { reason: '   ' } }, DANA, T1, '');
  const gng = P.findItem(doc, 'itm_gng00001').item;
  allowNA(gng);
  gng.value = E.applyChange(gng.value, { data: {}, na: { reason: 'לא צריך' } }, DANA, T1, '');
  const rows = CSV.versionRows(doc, ctx);
  const find = (label) => rows.find((r) => r[1] === label);
  assert.notStrictEqual(find('Code Review')[4], 'לא רלוונטי');
  assert.ok(find('Code Review')[3].indexOf('לא רלוונטי') === -1);
  assert.notStrictEqual(find('Go/No-Go')[4], 'לא רלוונטי');
  assert.ok(find('Go/No-Go')[3].indexOf('לא רלוונטי') === -1);
  dev.value = E.applyChange(dev.value, { data: {}, na: { reason: '  אין צורך ' } }, DANA, T1, '');
  assert.strictEqual(CSV.versionRows(doc, ctx).find((r) => r[1] === 'Code Review')[3], 'לא רלוונטי: אין צורך');
});

test('dashboardCsv writes one row per summary with Hebrew headers and a BOM', () => {
  const out = CSV.dashboardCsv([
    { productName: 'גבייה', name: '4.2', versionNumber: '4.2.0', tags: ['דחוף', 'ליבה'], status: 'development', plannedRelease: '2026-12-20', progressPercent: 40, alerts: ['חסום', 'באיחור'] }
  ]);
  const lines = out.slice(1).split('\r\n');
  assert.strictEqual(out.charCodeAt(0), 0xfeff);
  assert.strictEqual(lines[0], 'מערכת,גירסה,מספר גירסה,תגיות,סטטוס,תאריך יעד,התקדמות %,התראות');
  assert.strictEqual(lines[1], 'גבייה,4.2,4.2.0,דחוף; ליבה,development,2026-12-20,40,חסום; באיחור');
});

test('versionCsv never contains a linked screen url or name', () => {
  const doc = makeVersionDoc();
  doc.linkedScreens = { scr_aaaaaaaa: E.newElement({ hidden: false, order: 10, name: 'דוחות', url: 'https://linked.example/y' }, DANA, T1) };
  const out = CSV.versionCsv(doc, ctx);
  assert.ok(out.indexOf('linked.example') === -1);
  assert.ok(out.indexOf('דוחות') === -1);
});
