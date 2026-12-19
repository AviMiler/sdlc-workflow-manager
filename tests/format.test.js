// Tests for js/ui/format.js: Hebrew relative time, date-time text, content description for conflicts, human labels for dirty paths.
'use strict';
const assert = require('node:assert');
const { test } = require('./helpers/harness.js');
const F = require('../js/ui/format.js');
const { makeVersionDoc } = require('./helpers/fixtures.js');

const NOW = '2026-11-30T12:00:00.000Z';
const ago = (ms) => new Date(Date.parse(NOW) - ms).toISOString();
const MIN = 60000, HOUR = 3600000, DAY = 86400000;

test('relativeTime uses Hebrew singular/dual/plural forms by unit', () => {
  assert.strictEqual(F.relativeTime(ago(20000), NOW), 'הרגע');
  assert.strictEqual(F.relativeTime(ago(MIN), NOW), 'לפני דקה');
  assert.strictEqual(F.relativeTime(ago(5 * MIN), NOW), 'לפני 5 דקות');
  assert.strictEqual(F.relativeTime(ago(HOUR), NOW), 'לפני שעה');
  assert.strictEqual(F.relativeTime(ago(2 * HOUR), NOW), 'לפני שעתיים');
  assert.strictEqual(F.relativeTime(ago(7 * HOUR), NOW), 'לפני 7 שעות');
  assert.strictEqual(F.relativeTime(ago(DAY), NOW), 'לפני יום');
  assert.strictEqual(F.relativeTime(ago(2 * DAY), NOW), 'לפני יומיים');
  assert.strictEqual(F.relativeTime(ago(9 * DAY), NOW), 'לפני 9 ימים');
});

test('relativeTime falls back to a date for old timestamps and to empty text for garbage', () => {
  assert.strictEqual(F.relativeTime(new Date(2026, 0, 5, 10, 0).toISOString(), NOW), '05/01/2026');
  assert.strictEqual(F.relativeTime('not a date', NOW), '');
  assert.strictEqual(F.relativeTime(null, NOW), '');
});

test('formatDateTime renders local dd/mm/yyyy hh:mm', () => {
  assert.strictEqual(F.formatDateTime(new Date(2026, 10, 30, 9, 4).toISOString()), '30/11/2026 09:04');
  assert.strictEqual(F.formatDateTime(''), '');
});

test('describeContent shows a lone value plainly and labels data fields with Hebrew booleans', () => {
  assert.strictEqual(F.describeContent({ value: 'testing' }), 'testing');
  assert.strictEqual(F.describeContent({ data: { done: true }, na: null, dueDate: null }), 'בוצע: כן');
  assert.strictEqual(F.describeContent({ data: { done: false } }), 'בוצע: לא');
});

test('describeContent shows N/A with its reason, skips empty fields, and joins list items by name', () => {
  assert.strictEqual(F.describeContent({ data: {}, na: { reason: 'אין שינויי DB' } }), 'לא רלוונטי: אין שינויי DB');
  assert.strictEqual(F.describeContent({ data: {}, na: null, dueDate: null }), '(ריק)');
  assert.strictEqual(F.describeContent({ list: [{ id: 'a', name: 'גבייה' }, { id: 'b', name: 'חיוב' }] }), 'רשימה: גבייה, חיוב');
});

test('describeContent of undefined (the element no longer exists) says so', () => {
  assert.strictEqual(F.describeContent(undefined), '(לא קיים)');
});

test('pathLabel names meta fields, items under their stage, and singletons in Hebrew', () => {
  const doc = makeVersionDoc();
  assert.strictEqual(F.pathLabel(doc, 'meta.status'), 'פרט גירסה: סטטוס');
  assert.strictEqual(F.pathLabel(doc, 'item:itm_task0001.value'), 'פיתוח › Code Review (ערך)');
  assert.strictEqual(F.pathLabel(doc, 'item:itm_task0001.def'), 'פיתוח › Code Review (הגדרה)');
  assert.strictEqual(F.pathLabel(doc, 'item:itm_gng00001.value.entries.qa'), 'שחרור › Go/No-Go (ערך: qa)');
  assert.strictEqual(F.pathLabel(doc, 'stage:stg_bbbbbbbb.def'), 'שלב: שחרור (הגדרה)');
  assert.strictEqual(F.pathLabel(doc, 'rules'), 'כללי אכיפה');
  assert.strictEqual(F.pathLabel({}, 'products'), 'מערכות');
  assert.strictEqual(F.pathLabel({ users: { usr_a: { name: 'דנה' } } }, 'user:usr_a'), 'משתמש: דנה');
});

test('pathLabel falls back to the raw path for unknown or missing parents instead of throwing', () => {
  assert.strictEqual(F.pathLabel(makeVersionDoc(), 'item:itm_gone0000.value'), 'item:itm_gone0000.value');
  assert.strictEqual(F.pathLabel(makeVersionDoc(), '???'), '???');
});

test('pathLabel names a linked screen by its name, falling back to its id', () => {
  const doc = makeVersionDoc();
  doc.linkedScreens = { scr_aaaaaaaa: { rev: 1, name: 'קופה', url: 'https://a.b', hidden: false, order: 10 } };
  assert.strictEqual(F.pathLabel(doc, 'screen:scr_aaaaaaaa'), 'מסך מקושר: קופה');
  assert.strictEqual(F.pathLabel(doc, 'screen:scr_bbbbbbbb'), 'מסך מקושר: scr_bbbbbbbb');
});

test('describeContent of a screen shows name, url and "הוסתר", but never the order bookkeeping', () => {
  const shown = F.describeContent({ hidden: false, order: 10, name: 'קופה', url: 'https://a.b' });
  assert.strictEqual(shown, 'שם: קופה\nקישור: https://a.b');
  const hidden = F.describeContent({ hidden: true, order: 10, name: 'קופה', url: 'https://a.b' });
  assert.strictEqual(hidden, 'הוסתר\nשם: קופה\nקישור: https://a.b');
});

test('pathLabel names the performers, team, manager and owner paths', () => {
  const doc = require('./helpers/fixtures.js').makeVersionDoc();
  assert.ok(F.pathLabel(doc, 'item:itm_text0001.access').indexOf('מבצעי השדה') !== -1);
  assert.ok(F.pathLabel(doc, 'team:qa:usr_a').indexOf('שיבוץ בצוות') !== -1);
  assert.ok(F.pathLabel(doc, 'manager:usr_a').indexOf('מנהל גירסה') !== -1);
  assert.ok(F.pathLabel({}, 'owner:prd_a:usr_a').indexOf('אחראי מערכת') !== -1);
});

test('describeContent never shows raw JSON: links, table cells, nested config and dependency lists read as text', () => {
  const noJson = (s) => assert.ok(!/[{}"]/.test(s), s);
  const link = F.describeContent({ data: { url: 'https://x.y/1', label: 'טיקט' } });
  assert.strictEqual(link, 'קישור: https://x.y/1\nתווית: טיקט');
  const row = F.describeContent({ hidden: false, order: 10, data: { cells: { col_a: 'שרת', col_b: { url: 'https://x.y', label: 'לוג' } } } });
  noJson(row);
  assert.match(row, /תאים: col_a: שרת; col_b: לוג — https:\/\/x\.y/);
  const def = F.describeContent({ label: 'אישור', config: { approvalMode: 'all', options: [{ id: 'o1', label: 'א' }] }, dependsOn: [{ itemId: 'itm_1' }] });
  noJson(def);
  assert.match(def, /הגדרות: סוג אישור: all; אפשרויות: א/);
  assert.match(def, /תלויות: שדה: itm_1/);
  const deep = F.describeContent({ data: { a: { b: { c: { d: { e: 1 } } } } } });
  noJson(deep);
  assert.match(deep, /…/);
});

test('toneIndex hashes an id to a stable index below n (31-multiplier string hash)', () => {
  assert.strictEqual(F.toneIndex('a', 6), 1); // 97 % 6
  assert.strictEqual(F.toneIndex('ab', 6), 3); // (97*31 + 98) = 3105 % 6
  assert.strictEqual(F.toneIndex('ab', 8), 1); // 3105 % 8
  assert.strictEqual(F.toneIndex('ab', 6), F.toneIndex('ab', 6));
});

test('toneIndex gives 0 for an empty or missing id, and never leaves 0..n-1 for a long id', () => {
  assert.strictEqual(F.toneIndex('', 6), 0);
  assert.strictEqual(F.toneIndex(undefined, 6), 0);
  for (let i = 0; i < 50; i++) { const t = F.toneIndex('usr_' + i + 'abcdefgh', 6); assert.ok(t >= 0 && t < 6, String(t)); }
});

test('dueText: relative wording of a planned date against today (late, today, tomorrow, days, weeks, month, months)', () => {
  const t = (planned) => F.dueText(planned, '2026-12-10');
  assert.strictEqual(t('2026-12-09'), 'איחור של יום');
  assert.strictEqual(t('2026-12-08'), 'איחור של 2 ימים');
  assert.strictEqual(t('2026-11-10'), 'איחור של 30 ימים');
  assert.strictEqual(t('2026-12-10'), 'היום');
  assert.strictEqual(t('2026-12-11'), 'מחר');
  assert.strictEqual(t('2026-12-12'), 'בעוד יומיים');
  assert.strictEqual(t('2026-12-16'), 'בעוד 6 ימים');
  assert.strictEqual(t('2026-12-23'), 'בעוד 13 ימים');
  assert.strictEqual(t('2026-12-24'), 'בעוד 2 שבועות');
  assert.strictEqual(t('2027-01-06'), 'בעוד 4 שבועות');
  assert.strictEqual(t('2027-01-07'), 'בעוד כחודש');
  assert.strictEqual(t('2027-01-23'), 'בעוד כחודש');
  assert.strictEqual(t('2027-01-24'), 'בעוד 2 חודשים');
  assert.strictEqual(t('2027-06-10'), 'בעוד 6 חודשים');
});

test('dueText gives an empty text for a missing or malformed date', () => {
  assert.strictEqual(F.dueText('', '2026-12-10'), '');
  assert.strictEqual(F.dueText('soon', '2026-12-10'), '');
  assert.strictEqual(F.dueText(undefined, '2026-12-10'), '');
});

test('dayDiff counts calendar days between two YYYY-MM-DD dates across months and years, ignoring daylight saving', () => {
  assert.strictEqual(F.dayDiff('2026-12-10', '2026-12-10'), 0);
  assert.strictEqual(F.dayDiff('2027-01-02', '2026-12-30'), 3);
  assert.strictEqual(F.dayDiff('2026-03-29', '2026-03-27'), 2);
  assert.strictEqual(F.dayDiff('2026-12-01', '2026-12-10'), -9);
});

test('shortDate: day and abbreviated Hebrew month, empty for a bad date', () => {
  assert.strictEqual(F.shortDate('2026-12-03'), '3 דצמ׳');
  assert.strictEqual(F.shortDate('2027-01-14'), '14 ינו׳');
  assert.strictEqual(F.shortDate('2027-03-01'), '1 מרץ');
  assert.strictEqual(F.shortDate('nope'), '');
});

test('agoText: how long ago a past date was ("היום", "אתמול", N days, weeks, months, years); a future or malformed date gives nothing', () => {
  const t = (d) => F.agoText(d, '2026-12-10');
  assert.strictEqual(t('2026-12-10'), 'היום');
  assert.strictEqual(t('2026-12-09'), 'אתמול');
  assert.strictEqual(t('2026-12-08'), 'לפני 2 ימים');
  assert.strictEqual(t('2026-11-27'), 'לפני 13 ימים');
  assert.strictEqual(t('2026-11-26'), 'לפני 2 שבועות');
  assert.strictEqual(t('2026-10-30'), 'לפני 6 שבועות');
  assert.strictEqual(t('2026-10-09'), 'לפני 2 חודשים');
  assert.strictEqual(t('2025-12-10'), 'לפני שנה');
  assert.strictEqual(t('2023-12-10'), 'לפני 3 שנים');
  assert.strictEqual(t('2026-12-11'), '');
  assert.strictEqual(t(''), '');
  assert.strictEqual(F.agoText('2026-12-09', 'x'), '');
});

test('describeContent shows the form labels for stored codes, with the raw value when a code has no label', () => {
  const doc = makeVersionDoc();
  const it = doc.stages[0].items[0];
  it.def.type = 'select';
  it.def.config = { options: [{ id: 'opt_1', label: 'ירוק' }] };
  const ctx = F.contentContext(doc, 'item:' + it.id + '.value');
  assert.strictEqual(F.describeContent({ data: { selected: 'opt_1' } }, ctx), 'נבחר: ירוק');
  assert.strictEqual(F.describeContent({ data: { selected: ['opt_1', 'opt_x'] } }, ctx), 'נבחר: ירוק, opt_x');
  assert.strictEqual(F.describeContent({ data: { status: 'done' } }, ctx), 'סטטוס: הושלם');
  assert.strictEqual(F.describeContent({ data: { status: 'not_started' } }), 'סטטוס: לא התחיל');
  assert.strictEqual(F.describeContent({ data: { status: 'legacy_x' } }), 'סטטוס: legacy_x');
  assert.strictEqual(F.describeContent({ data: { decision: 'approved', comment: 'ok' } }), 'החלטה: אושר\nהערה: ok');
  assert.strictEqual(F.describeContent({ data: { vote: 'no_go' } }), 'הצבעה: No-Go');
  assert.strictEqual(F.describeContent({ data: { userId: 'usr_zz' } }), 'משתמש: usr_zz');
});

test('describeContent labels list-row enum cells and table cells by their column', () => {
  const doc = makeVersionDoc();
  const it = doc.stages[0].items[0];
  it.def.type = 'list_table';
  it.def.config = { columns: [{ id: 'col_a', label: 'חומרה', kind: 'select', options: [{ id: 'o1', label: 'גבוהה' }] }, { id: 'col_b', label: 'שם', kind: 'text' }] };
  const ctx = F.contentContext(doc, 'item:' + it.id + '.value.entries.row_aaaaaaaa');
  const row = F.describeContent({ hidden: false, order: 1, data: { cells: { col_a: 'o1', col_b: 'שרת' } } }, ctx);
  assert.strictEqual(row, 'תאים: חומרה: גבוהה; שם: שרת');
  it.def.type = 'list_tasks';
  const tasks = F.contentContext(doc, 'item:' + it.id + '.value.entries.row_aaaaaaaa');
  assert.strictEqual(F.describeContent({ hidden: false, order: 1, data: { status: 'in_progress', title: 'x' } }, tasks), 'סטטוס: בתהליך\nכותרת: x');
});
