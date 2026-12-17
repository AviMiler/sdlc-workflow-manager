// General-info component logic (SPEC 5.13, pure): the fixed base of a "form" component (four groups; what is read from the version's own details and the few editable base fields), the allowed extra field types, a stored field value as a field item (so the field-type engine and the list widget are reused), the details read from a version, and the checks of an extra field definition.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const L = isNode ? require('./listTypes.js') : root.VT.listTypes;
  const F = isNode ? require('./fieldTypes.js') : root.VT.fieldTypes;
  const TEAM = isNode ? require('../core/team.js') : root.VT.team;
  const COMPUTE = isNode ? require('./compute.js') : root.VT.compute;

  /** The field types an extra field may have (owner decision מ3 / ט3 proposal): no approvals, go/no-go or requirements. */
  const EXTRA_TYPES = ['text', 'textarea', 'date', 'person', 'link', 'select', 'list_links', 'list_risks'];
  /** The ids of the three editable base fields: the same in every general-info component, so every version stores them the same way (`componentData.<cmp>.fields.<id>`). */
  const BASE = { PURPOSE: 'fld_basepurp', LINKS: 'fld_baselnks', RISKS: 'fld_baserisk' };
  /** The base groups, in display order (owner answer מ4 / scoping doc 6.5). */
  const GROUPS = [
    { id: 'purpose', label: 'מטרה ותיאור' },
    { id: 'dates', label: 'תאריכים ואחראים' },
    { id: 'links', label: 'קישורים' },
    { id: 'risks', label: 'הערות וסיכונים' }
  ];
  /** The base fields the user edits (everything else in the base is read from the version's details): the group each belongs to and its field type. */
  const BASE_FIELDS = [
    { id: BASE.PURPOSE, group: 'purpose', label: 'מטרה ותיאור הגירסה', type: 'textarea', config: { rows: 3 } },
    { id: BASE.LINKS, group: 'links', label: 'קישורים', type: 'list_links', config: {} },
    { id: BASE.RISKS, group: 'risks', label: 'סיכונים ובעיות', type: 'list_risks', config: {} }
  ];

  const isPlain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const nonBlank = (s) => typeof s === 'string' && s.trim() !== '';

  /** @param {string} cmpId @param {string} fieldId @returns {string} the dirty path of a field's value (not for a list field) */
  const PATH = (cmpId, fieldId) => 'cmp:' + cmpId + '.field:' + fieldId;
  /** @param {string} cmpId @param {string} fieldId @param {string} rowId @returns {string} the dirty path of one row of a list field */
  const ENTRY_PATH = (cmpId, fieldId, rowId) => PATH(cmpId, fieldId) + '.entries.' + rowId;

  /** @param {Object} doc a version @param {string} cmpId @param {string} fieldId @returns {Object|null} the stored holder of the field (value element, or {entries} of a list field); null when nothing was ever written */
  function holderOf(doc, cmpId, fieldId) {
    const d = doc && isPlain(doc.componentData) ? doc.componentData[cmpId] : null;
    const f = isPlain(d) && isPlain(d.fields) ? d.fields[fieldId] : null;
    return isPlain(f) ? f : null;
  }

  /**
   * A field of a general-info component as a field item, so fieldTypes / listTypes / the list widget work on it unchanged.
   * @param {Object} doc a version @param {string} cmpId @param {{id:string, type:string, label:string, config?:Object}} field a base or extra field
   * @returns {{id:string, def:{type:string, label:string, config:Object}, value:{data:Object, entries:Object}}}
   */
  function itemOf(doc, cmpId, field) {
    const h = holderOf(doc, cmpId, field.id);
    const isList = F.isList(field.type);
    return {
      id: field.id, def: { type: field.type, label: field.label, config: field.config || {} },
      value: { data: !isList && h && isPlain(h.data) ? h.data : {}, entries: isList && h && isPlain(h.entries) ? h.entries : {} }
    };
  }

  /** @param {Object} def a form definition @returns {Object[]} its visible extra fields in order */
  const visibleExtras = (def) => (def.fields || []).filter((f) => !f.hidden);

  /**
   * What a version's details show that the base reads (owner answer מ4: no duplication, no new base date or owner fields).
   * @param {Object} doc a version @param {string[]} ownerIds the system owners of the version's product (the header's "מנהלים" line adds the version managers to them)
   * @param {(doc:Object)=>string[]} managersOf versionAccess.managersOf
   * @returns {{plannedRelease:string, jira:string, notes:string, stages:{id:string, title:string, date:string}[], managers:string[], team:{position:string, users:string[]}[]}}
   *   stages = the visible stages' target dates (only those that have one); team = each position with its visible members
   */
  function detailsOf(doc, ownerIds, managersOf) {
    const meta = (k) => (doc && doc.meta && doc.meta[k] ? doc.meta[k].value : undefined);
    const idx = TEAM.teamIndex(doc);
    const planned = meta('plannedRelease');
    return {
      plannedRelease: /^\d{4}-\d{2}-\d{2}$/.test(planned || '') ? planned : '',
      jira: nonBlank(meta('jiraLink')) ? String(meta('jiraLink')).trim() : '',
      notes: nonBlank(meta('notes')) ? String(meta('notes')).trim() : '',
      stages: COMPUTE.visibleStages(doc).map((s) => ({ id: s.id, title: s.def.title || s.id, date: COMPUTE.stageTarget(s) || '' })).filter((s) => s.date),
      managers: (ownerIds || []).concat(managersOf ? managersOf(doc) : []).filter((id, i, all) => all.indexOf(id) === i),
      team: Object.keys(idx.byPosition).map((position) => ({ position, users: idx.byPosition[position] }))
    };
  }

  /**
   * The open items of a general-info component, for the version summary: the purpose text and the open risks (visible rows with a description that are not closed).
   * @param {Object} doc a version @param {string} cmpId
   * @returns {{purpose:string, risks:{id:string, text:string, severity:string, owner:string|null}[]}}
   */
  function openItems(doc, cmpId) {
    const purpose = itemOf(doc, cmpId, BASE_FIELDS[0]);
    const risks = itemOf(doc, cmpId, BASE_FIELDS[2]);
    return {
      purpose: nonBlank(purpose.value.data.text) ? purpose.value.data.text.trim() : '',
      risks: L.countedRows(risks).filter((r) => !L.isClosed('list_risks', r.data))
        .map((r) => ({ id: r.id, text: String(r.data.description || '').trim(), severity: r.data.severity || 'medium', owner: nonBlank(r.data.owner) ? r.data.owner : null }))
    };
  }

  /**
   * @param {{label:string, type:string, config:Object}} content an extra field being defined @returns {string[]} Hebrew problems that block saving (empty = valid)
   */
  function fieldProblems(content) {
    const out = [];
    if (!nonBlank(content.label)) out.push('לשדה חייב להיות שם');
    if (EXTRA_TYPES.indexOf(content.type) === -1) out.push('סוג שדה לא נתמך');
    if (content.type === 'select' && !((content.config && content.config.options) || []).some((o) => !o.hidden && nonBlank(o.label))) out.push('בשדה בחירה יש להגדיר לפחות אפשרות אחת');
    return out;
  }

  /** @param {string} type @returns {Object} the config a new extra field of that type starts with */
  const defaultConfig = (type) => (type === 'select' ? { options: [] } : {});

  /** @param {string} type @returns {string} the Hebrew label of an extra field type */
  function typeLabel(type) {
    const t = F.catalog().find((x) => x.id === type);
    return t ? t.label : String(type);
  }

  /** @param {string} id @returns {boolean} a base field id (the three editable base fields) */
  const isBaseId = (id) => BASE_FIELDS.some((b) => b.id === id);

  const api = { EXTRA_TYPES, BASE, GROUPS, BASE_FIELDS, PATH, ENTRY_PATH, holderOf, itemOf, visibleExtras, detailsOf, openItems, fieldProblems, defaultConfig, typeLabel, isBaseId };
  const VT = (root.VT = root.VT || {});
  VT.componentForm = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
