// A version with a bit of everything for the completion-export tests: filled fields, older values, shared and personal side lists, components and hidden parts. Everything that must never be exported holds the word SECRET.
'use strict';
const E = require('../../js/core/elements.js');
const W = require('./permWorld.js');
const { DANA, T0 } = require('./fixtures.js');

const SECRET = 'סודי';
const LATER = '2026-12-10T08:30:00.000Z';
const CMP = 'cmp_form0001';
const FLD = 'fld_text0001';
const TABLE = 'blk_tbl00001';
const el = (content) => E.newElement(content, DANA, T0);
/** An element that already had other contents: `list` oldest first, the last one is current. */
const changed = (...list) => list.slice(1).reduce((x, c, i) => E.applyChange(x, c, DANA, LATER, i === 0 ? 'הערת שינוי' : ''), el(list[0]));
const rowOf = (data, order) => el({ hidden: false, order: order || 10, data });
const value = (data) => ({ data, na: null });

const componentFile = {
  schemaVersion: 1, id: CMP, rev: 1, def: el({ name: 'טופס עלייה', description: 'הצעדים לעלייה', hidden: false }),
  blocks: {
    blk_fld00001: el({ type: 'fields', title: 'פרטים', order: 10, hidden: false, config: { layout: 2, fields: [{ id: FLD, label: 'מספר build', type: 'text' }, { id: 'fld_num00001', label: 'משך', type: 'number' }, { id: 'fld_hid00001', label: SECRET + ' שדה רכיב', type: 'text', hidden: true }] } }),
    [TABLE]: el({ type: 'table', title: 'צעדים', order: 20, hidden: false, config: { numbered: true, columns: [{ id: 'col_text0001', label: 'פעולה', kind: 'text' }, { id: 'col_hid00001', label: SECRET, kind: 'text', hidden: true }] } }),
    blk_hid00001: el({ type: 'fields', title: SECRET + ' בלוק', order: 30, hidden: false, config: { layout: 1, fields: [] } })
  }
};
componentFile.blocks.blk_hid00001.hidden = true;

const field = (id, type, label, config, val, def) => ({
  id, def: el(Object.assign({ type, label, help: '', requirement: 'optional', allowNA: true, order: 10, hidden: false, dependsOn: [], config: config || {} }, def || {})), access: el({ performers: ['dev'] }), value: Object.assign(val || el(value({})), {})
});

/** @returns {Object} the stage added to the regular template's stages */
function richStage() {
  const table = field('itm_table001', 'list_table', 'טבלת שרתים', { minRows: 1, allowNoContent: false, columns: [{ id: 'col_name0001', label: 'שרת', kind: 'text', hidden: false }, { id: 'col_secr0001', label: SECRET + ' עמודה', kind: 'text', hidden: true }] });
  const cells = (name) => ({ hidden: false, order: 10, data: { cells: { col_name0001: name, col_secr0001: SECRET + ' תא' } } });
  table.value.entries = { row_aaaaaaaa: changed(cells('srv-old'), cells('srv-new')), row_bbbbbbbb: Object.assign(changed(cells(SECRET + ' שורה'), cells(SECRET + ' שורה 2')), { hidden: true }) };
  const checks = field('itm_check001', 'checklist', 'בדיקות', { entries: [{ id: 'chk_aaaaaaaa', label: 'גיבוי בוצע' }, { id: 'chk_bbbbbbbb', label: SECRET + ' פריט', hidden: true }] });
  checks.value.entries = { chk_aaaaaaaa: changed({ data: { checked: false } }, { data: { checked: true } }), chk_bbbbbbbb: changed({ data: { checked: false } }, { data: { checked: true } }) };
  return {
    id: 'stg_rich0001', def: el({ title: 'שלב עשיר', description: 'תיאור השלב', order: 900, hidden: false, dependsOn: [], targetDate: '2026-12-18' }),
    items: [
      field('itm_head0001', 'heading', 'כותרת', { text: 'קבוצה ראשונה' }),
      field('itm_text0001', 'text', 'ענף <b>', {}, changed(value({ text: 'release/3' }), value({ text: 'release/4 <script>alert(1)</script>' })), { help: 'שם הענף' }),
      field('itm_empty001', 'date', 'תאריך ריק'),
      field('itm_link0001', 'link', 'מסמך', {}, el(value({ url: 'https://wiki.example/x?a=1&b=2', label: 'דף ויקי' }))),
      field('itm_na000001', 'text', 'לא נדרש', {}, el({ data: {}, na: { reason: 'אין צורך' } })),
      table, checks,
      field('itm_hidden01', 'text', SECRET + ' שדה', {}, changed(value({ text: SECRET + ' ישן' }), value({ text: SECRET + ' חדש' })), { hidden: true })
    ]
  };
}

const sideList = (name, over, rows) => Object.assign(el(Object.assign({ name, type: 'list_text', config: {}, hidden: false, order: 10 }, over)), { entries: rows });

/**
 * The permissions scenario of permWorld with version A1 made rich; its release gate and the note on overriding another user are off.
 * @param {Object} [o] options of permWorld.world @returns {Object} the world plus {file, doc}
 */
function exportWorld(o) {
  const w = W.world(o);
  const doc = w.docs.a1;
  Object.assign(doc.rules, { releaseGate: 'off', requireNoteOnOverride: false });
  doc.meta.notes = changed({ value: 'הערה ראשונה' }, { value: 'שורה א\nשורה ב' });
  doc.stages.push(richStage());
  doc.sideLists = {
    lst_shared01: sideList('נקודות פתוחות', {}, { row_aaaaaaaa: changed({ hidden: false, order: 10, data: { text: 'נוסח ישן' } }, { hidden: false, order: 10, data: { text: 'נוסח חדש' } }), row_bbbbbbbb: Object.assign(rowOf({ text: SECRET + ' שורה' }), { hidden: true }) }),
    lst_dana0001: sideList(SECRET + ' של דנה', { owner: 'usr_lead0001' }, { row_aaaaaaaa: changed({ hidden: false, order: 10, data: { text: SECRET + ' א' } }, { hidden: false, order: 10, data: { text: SECRET + ' ב' } }) }),
    lst_other001: sideList(SECRET + ' של אחר', { owner: 'usr_vers0001' }, { row_aaaaaaaa: rowOf({ text: SECRET + ' ג' }) }),
    lst_hidden01: sideList(SECRET + ' מוסתרת', { hidden: true }, { row_aaaaaaaa: rowOf({ text: SECRET + ' ד' }) })
  };
  doc.linkedScreens = { scr_aaaaaaaa: el({ hidden: false, order: 10, name: 'לוח בקרה', url: 'https://dash.example/' }), scr_bbbbbbbb: el({ hidden: true, order: 20, name: SECRET + ' מסך', url: 'https://secret.example/' }) };
  doc.components = { [CMP]: el({ order: 10, hidden: false }) };
  const cells = (t) => ({ blockId: TABLE, cells: { col_text0001: t, col_hid00001: SECRET }, kinds: { col_text0001: 'text', col_hid00001: 'text' }, order: 10, hidden: false });
  doc.componentData = { [CMP]: {
    fields: { [FLD]: changed({ data: { text: '1.0.1' }, kind: 'text' }, { data: { text: '1.0.2' }, kind: 'text' }), fld_num00001: el({ data: { text: 'שעה' }, kind: 'text' }), fld_hid00001: changed({ data: { text: SECRET }, kind: 'text' }, { data: { text: SECRET + '2' }, kind: 'text' }) },
    records: { rec_aaaaaaaa: changed(cells('עצירת שירות'), cells('הפעלת שירות')) }
  } };
  return Object.assign(w, { file: w.files.a1, doc });
}

module.exports = { exportWorld, componentFile, changed, el, SECRET, CMP };
