// Read-only view of a field the user may not edit (SPEC 5.10 "שדה שאינו ניתן לעריכה הוא נתון, לא שדה"): plain text (no input, select or button), "—" when empty; the link widget stays; also the due date line and the responsible people (derived from the field's team positions, never typed).
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const F = root.VT.fieldTypes;
  const L = root.VT.listTypes;
  const O = root.VT.ui.versionOptions;
  const SET = root.VT.settings;
  const TEAM = root.VT.team;
  const LB = root.VT.ui.linkButton;
  const FMT = root.VT.format;
  const VE = root.VT.versionEdit;

  const EMPTY = '—';
  const dataOf = (item) => (item.value && item.value.data) || {};
  const entryData = (item, key) => ((item.value && item.value.entries && item.value.entries[key]) || {}).data || {};
  const cfgOf = (item) => item.def.config || {};

  /** @param {Object} env FieldEnv @returns {{userName:(id:string)=>string, roleName:(id:string)=>string}} the name lookups the shared CSV/print text helpers need */
  const textCtx = (env) => ({ userName: (id) => O.userName(env.ctx, id), roleName: (id) => SET.roleName(env.ctx.settings, id) });

  /** @param {string} text @returns {HTMLElement} one value as plain text ("—" when blank); line breaks of a long text are kept by the stylesheet */
  const value = (text) => h('div', { class: 'ro-value' }, String(text || '').trim() === '' ? EMPTY : text);

  /** @param {string[]} lines @returns {HTMLElement} one plain line each ("—" when there are none) */
  const lines = (list) => (list.length ? h('div', { class: 'ro-value ro-lines' }, list.map((t) => h('div', { class: 'ro-line' }, t))) : value(''));

  /** @param {string} iso a stored date ("2026-12-25") or local date-time ("2026-12-25T23:59") @param {boolean} [withTime] @returns {string} "dd/mm/yyyy" / "dd/mm/yyyy hh:mm"; the stored text itself when it is not a valid date; '' when empty */
  function displayDate(iso, withTime) {
    const s = String(iso || '').trim();
    if (!s) return '';
    const local = /^\d{4}-\d{2}-\d{2}$/.test(s) ? s + 'T00:00' : s; // a bare date is parsed as UTC otherwise and can show the day before
    return (withTime ? FMT.formatDateTime(local) : FMT.formatDate(local)) || s;
  }

  /** Checklist: one line per entry (the visible ones, plus a hidden one that is already checked), "☑" / "☐" in front. */
  function checklist(item) {
    const entries = (cfgOf(item).entries || []).filter((e) => !e.hidden || entryData(item, e.id).checked === true);
    return lines(entries.map((e) => (entryData(item, e.id).checked === true ? '☑ ' : '☐ ') + e.label));
  }

  /** @param {Object} item @param {string} key @returns {string} " · <name>" of whoever recorded the slot's decision, or '' */
  function by(item, key) {
    const e = item.value && item.value.entries && item.value.entries[key];
    return e && e.by && e.by.name ? ' · ' + e.by.name : '';
  }

  /** Approval: the decision with its comment ("any"), or one line per position ("all"). */
  function approval(item, env) {
    const T = root.VT.ui.fieldRenderers.TEXTS;
    if (TEAM.approvalModeOf(item) !== 'all') return value(F.csvValue(item, textCtx(env)));
    return lines(TEAM.slotKeys(item).map((k) => {
      const d = entryData(item, k);
      const decision = d.decision || 'pending';
      return SET.roleName(env.ctx.settings, k) + ': ' + (T.DECISION_TEXT[decision] || decision) + (decision === 'approved' ? by(item, k) : '') + (d.comment ? ' (' + d.comment + ')' : '');
    }));
  }

  /** Go / No-Go: one line per position with its vote. */
  function gonogo(item, env) {
    const T = root.VT.ui.fieldRenderers.TEXTS;
    return lines(TEAM.slotKeys(item).map((k) => {
      const d = entryData(item, k);
      const vote = d.vote || 'pending';
      return SET.roleName(env.ctx.settings, k) + ': ' + (T.VOTE_TEXT[vote] || vote) + (vote !== 'pending' ? by(item, k) : '') + (d.comment ? ' (' + d.comment + ')' : '');
    }));
  }

  /** Status as text, with the reason under a blocked one. */
  function statusView(item, env) {
    const reason = dataOf(item).status === 'blocked' ? VE.blockedReason(item) : '';
    const main = value(F.csvValue(item, textCtx(env)));
    return reason ? h('div', null, main, h('div', { class: 'field-note status-reason' }, 'סיבה: ' + reason)) : main;
  }

  /** The link widget without editing: a button for a web address, text + copy otherwise, "—" when empty. */
  function link(item) {
    const d = dataOf(item);
    return LB.create({ url: d.url, label: d.label, withLabel: true, canEdit: false, onUrl: () => {} }).el;
  }

  /** List fields: counted rows as a plain table (the print/CSV text), link cells keep the link widget; "no content" shows its reason. */
  function list(item, env) {
    const type = item.def.type;
    const t = L.printTable(item, textCtx(env));
    if (!t.rows.length) return value(t.noContent !== null ? 'אין תוכן — ' + t.noContent : '');
    const cols = L.columnsFor(type, cfgOf(item));
    const rows = L.countedRows(item);
    const cell = (c, text, row) => {
      if (c.kind === 'url') return LB.create({ url: c.get(row.data), label: row.data.label, canEdit: false, onUrl: () => {} }).el;
      if (c.kind === 'link') { const v = c.get(row.data) || {}; return LB.create({ url: v.url, label: v.label, withLabel: true, canEdit: false, onUrl: () => {} }).el; }
      return text;
    };
    return h('div', { class: 'ro-value list-widget' }, h('table', { class: 'data ro-table' },
      h('thead', null, h('tr', null, t.headers.map((x) => h('th', null, x)))),
      h('tbody', null, t.rows.map((r, i) => h('tr', { class: 'lw-row' }, r.map((text, j) => h('td', null, cell(cols[j], text, rows[i]))))))));
  }

  /**
   * @param {Object} item version item (def + value) @param {import('./fieldRenderers.js').FieldEnv} env
   * @returns {HTMLElement} the item's value as read-only data; types without a special view use the CSV text of fieldTypes.js
   */
  function render(item, env) {
    const type = item.def.type;
    if (!F.isKnown(type)) return h('div', { class: 'muted' }, 'סוג שדה לא מוכר: ' + type);
    if (F.isList(type)) return list(item, env);
    switch (type) {
      case 'checklist': return checklist(item);
      case 'approval': return approval(item, env);
      case 'gonogo': return gonogo(item, env);
      case 'link': return link(item);
      case 'date': return value(displayDate(dataOf(item).date));
      case 'datetime': return value(displayDate(dataOf(item).datetime, true));
      case 'status': return statusView(item, env);
      default: return value(F.csvValue(item, textCtx(env)));
    }
  }

  /**
   * @param {Object} item @param {Object} env FieldEnv (env.doc() supplies the version team)
   * @returns {string} the people who perform the field, derived from its performers: the names of the holders of its positions, "כל חברי הגירסה" for "all", "—" when nobody (unstaffed, damaged)
   */
  function responsibleText(item, env) {
    const names = TEAM.performersOf(item, TEAM.teamIndex(env.doc())).map((id) => O.userName(env.ctx, id));
    if (!names.length) return EMPTY;
    return TEAM.performersSpec(item).mode === 'all' ? 'כל חברי הגירסה' : names.join(', ');
  }

  /** @param {Object} item @param {Object} env @returns {HTMLElement} "יעד: <date> · אחראי: <names>" as plain text ("—" for an empty one) */
  function planning(item, env) {
    const v = item.value || {};
    return h('span', { class: 'field-planning-ro' }, 'יעד: ' + (displayDate(v.dueDate) || EMPTY) + ' · אחראי: ' + responsibleText(item, env));
  }

  /** @param {Object} item @returns {HTMLElement|null} the "not relevant" reason as a note line, null when the field is relevant */
  function naNote(item) {
    const na = item.value && item.value.na;
    return na ? h('div', { class: 'field-note ro-na' }, 'לא רלוונטי' + (na.reason ? ': ' + na.reason : '')) : null;
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.fieldReadOnly = { render, planning, responsibleText, naNote, displayDate };
})(window);
