// One table block of a component in the team notebook (SPEC 5.13): the table title, the rows (optional row number, the table's columns), editing in the row (a cell entered under an older column kind is shown frozen by that kind, with "עריכה" for an empty editor of the current kind), "+ שורה" at the end, and removing a row (hidden; a never-saved row just goes away) or restoring it. Typing never rebuilds the table: only a change of the rows shown does.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const CD = root.VT.componentData;
  const CB = root.VT.componentBlocks;
  const C = root.VT.ui.controls;
  const O = root.VT.ui.versionOptions;
  const LB = root.VT.ui.linkButton;
  const K = root.VT.ui.permissionsKit;

  /**
   * @param {{cmpId:string, block:Object, session:Object, ctx:Object, editable:boolean, showHidden:()=>boolean, onChange:()=>void, isStale:(path:string)=>boolean, focus:{nodes:Object}}} o
   *   editable: the user may edit now (not read-only, not locked, member or manager); showHidden: removed rows are shown for restoring; focus: the panel's focus registry (permissionsKit.focusKey)
   * @returns {{el:HTMLElement, update:()=>void}}
   */
  function create(o) {
    const { cmpId, block, session, ctx } = o;
    const cols = CB.tableColumns(block);
    const numbered = !!(block.config && block.config.numbered);
    const textCtx = { userName: (id) => O.userName(ctx, id) };
    const path = (id) => CD.ROW_PATH(cmpId, id);
    let shownKey = null;

    const tbody = h('tbody');
    const headRow = h('tr', null,
      numbered ? h('th', { class: 'cmp-col-num', scope: 'col' }, '#') : null,
      cols.map((c) => h('th', { scope: 'col', class: 'cmp-col-' + c.kind }, c.label)),
      h('th', { class: 'cmp-col-actions', scope: 'col' }, h('span', { class: 'visually-hidden' }, 'פעולות')));
    const table = h('table', { class: 'cmp-table' }, h('thead', null, headRow), tbody);
    const empty = h('p', { class: 'cmp-table-empty muted', hidden: true });
    const addBtn = h('button', { type: 'button', class: 'btn btn-ghost btn-small cmp-row-add', onClick: () => addRow() }, C.icon('add'), 'שורה');
    const noCols = !cols.length ? h('p', { class: 'muted' }, 'לטבלה עדיין לא הוגדרו עמודות.') : null;
    const el = h('section', { class: 'cmp-block cmp-block-table', 'aria-label': block.title || 'טבלה' },
      block.title ? h('h4', { class: 'cmp-block-title' }, block.title) : null,
      noCols || h('div', { class: 'cmp-table-wrap', role: 'region', 'aria-label': 'טבלת ' + (block.title || 'הרכיב'), tabIndex: 0 }, table),
      noCols ? null : empty, noCols ? null : addBtn);

    /** @returns {Object[]} every row of the table in order (hidden ones too) */
    const all = () => CD.rows(session.working, cmpId, block.id, { includeHidden: true });
    /** @returns {Object[]} the rows on screen: visible rows, then (on request) the removed ones */
    const shownRows = () => { const rows = all(); const live = rows.filter((r) => !r.hidden); return o.showHidden() ? live.concat(rows.filter((r) => r.hidden)) : live; };

    /** @param {string} id @param {(cur:Object)=>Object} patch the changed keys as a function of the row's CURRENT content (a row is not rebuilt while typing) */
    function commit(id, patch) {
      const cur = CD.contentOf(session.get(path(id)));
      session.set(path(id), Object.assign(cur, patch(cur)));
      o.onChange();
    }

    function addRow() {
      const n = CD.newRow(session.working, cmpId, block.id);
      session.set(path(n.id), n.content);
      o.onChange();
      const first = o.focus.nodes['cell:' + n.id + ':0'];
      if (first && first.focus) first.focus();
    }

    function setHidden(r, hidden) {
      const saved = !!root.VT.paths.getAt(session.base, path(r.id));
      if (hidden && !saved) { session.discard(path(r.id)); o.onChange(); return; } // never saved: it simply goes away
      commit(r.id, () => ({ hidden }));
    }

    /** @param {Object} col a listTypes column @param {string} kind an older kind @returns {Object} the column as it read under that kind (a select keeps its saved options, hidden ones too) */
    const asKind = (col, kind) => {
      const def = ((block.config && block.config.columns) || []).find((c) => c.id === col.key) || {};
      return Object.assign({}, col, { kind, options: def.options || [] });
    };

    /** @returns {string} a cell as display text by the kind it was entered under ('—' when empty) */
    const cellText = (r, c) => {
      const old = CD.frozenCellKind(r, { id: c.key, kind: c.kind });
      return root.VT.listTypes.cellText(old ? asKind(c, old) : c, c.get({ cells: r.cells }), textCtx) || '—';
    };

    /**
     * A cell entered under an older kind: its value read-only by that kind and "עריכה", which swaps in an EMPTY editor of the column's current kind (the first input replaces the old value).
     * @returns {HTMLElement}
     */
    function frozenCell(r, col, i, old) {
      const host = h('div', { class: 'cmp-cell-frozen' });
      const label = col.label + ' (שורה ' + (r.num || '') + ')';
      const edit = h('button', { type: 'button', class: 'btn btn-ghost btn-small cmp-frozen-edit', 'aria-label': 'עריכת ' + label + ' לפי הסוג החדש', title: 'הערך הוזן כ' + CB.columnLabel(old) + '. עריכה תחליף אותו לפי הסוג הנוכחי (' + CB.columnLabel(col.kind) + ').',
        onClick: () => { root.VT.dom.mount(host, cellEditor(r, col, i, true)); const n = o.focus.nodes['cell:' + r.id + ':' + i]; if (n && n.focus) n.focus(); } }, 'עריכה');
      root.VT.dom.mount(host, h('span', { class: 'cmp-cell-text', title: 'הוזן כ' + CB.columnLabel(old) }, cellText(r, col)), edit);
      return host;
    }

    /** One cell editor by column kind (fresh: an empty editor, replacing a frozen value). */
    function cellEditor(r, col, i, fresh) {
      const old = fresh ? null : CD.frozenCellKind(r, { id: col.key, kind: col.kind });
      if (old) return frozenCell(r, col, i, old);
      const v = fresh ? null : col.get({ cells: r.cells });
      const set = (x) => commit(r.id, (cur) => CD.setCell(cur, { id: col.key, kind: col.kind }, x));
      const label = col.label + ' (שורה ' + (r.num || '') + ')';
      const reg = (node) => { node.setAttribute('aria-label', label); return K.focusKey(o.focus, 'cell:' + r.id + ':' + i, node); };
      switch (col.kind) {
        case 'number': return reg(C.numberInput(v, (n) => set(n)));
        case 'date': return reg(h('input', { type: 'date', value: v || '', onChange: (e) => set(e.target.value || null) }));
        case 'bool': return reg(h('input', { type: 'checkbox', checked: v === true, onChange: (e) => set(e.target.checked) }));
        case 'person': return root.VT.ui.userPicker.create(O.userOptions(ctx, v), v || '', (x) => set(x || null), { clearLabel: '— ללא —', label });
        case 'select': return reg(C.select([{ id: '', label: '—' }].concat((col.options || []).filter((x) => !x.hidden || x.id === v)), v || '', (x) => set(x || null)));
        case 'link': {
          let pair = { url: (v && v.url) || '', label: (v && v.label) || '' };
          const push = (patch) => { pair = Object.assign({}, pair, patch); set(pair); };
          return LB.create({ url: pair.url, label: pair.label, withLabel: true, canEdit: true, onUrl: (x) => push({ url: x }), onLabel: (x) => push({ label: x }), urlProps: { 'aria-label': label }, labelProps: { 'aria-label': label + ' (תיאור)' } }).el;
        }
        default: return reg(C.text(v || '', (x) => set(x)));
      }
    }

    async function erase(r) {
      if (!(await root.VT.ui.permanentDelete.confirm('מחיקת שורה', 'את השורה ' + (r.num || ''), 'המחיקה תתבצע בשמירה.'))) return;
      session.remove(path(r.id));
      o.onChange();
    }

    function rowMenu(r) {
      const items = r.hidden ? [{ label: 'שחזור', icon: 'eye', onSelect: () => setHidden(r, false) }] : [{ label: 'הסרת השורה', icon: 'trash', danger: true, onSelect: () => setHidden(r, true) }];
      if (root.VT.paths.getAt(session.base, path(r.id))) items.push({ label: 'מחיקה', icon: 'x', danger: true, onSelect: () => { erase(r).catch((e) => root.VT.ui.toast.reportError('מחיקת שורה', e)); } });
      return C.menu({ icon: 'more', title: 'פעולות לשורה ' + (r.num || '') }, items);
    }

    function buildRow(r, num) {
      r.num = num;
      const editable = o.editable && !r.hidden;
      const tr = h('tr', { class: 'cmp-row', dataset: { id: r.id } },
        numbered ? h('td', { class: 'cmp-num' }, r.hidden ? '—' : String(num)) : null,
        cols.map((c, i) => h('td', { class: 'cmp-cell cmp-col-' + c.kind }, editable ? cellEditor(r, c, i) : h('span', { class: 'cmp-cell-text' }, cellText(r, c)))),
        h('td', { class: 'cmp-actions' }, o.editable ? rowMenu(r) : null));
      tr.className = rowClass(r);
      return tr;
    }

    const rowClass = (r) => 'cmp-row' + (r.hidden ? ' is-hidden' : '') + (session.dirty[path(r.id)] ? ' is-dirty' : '') + (o.isStale(path(r.id)) ? ' is-stale' : '');

    /** Rebuilds the rows only when the rows on screen (ids, hidden) or the editing mode changed; otherwise refreshes the marks in place. */
    function paint() {
      if (noCols) return;
      const rows = shownRows();
      const numbers = CD.numbers(all());
      const key = JSON.stringify([rows.map((r) => r.id + (r.hidden ? 'h' : '')), o.editable]);
      if (key !== shownKey) {
        const saved = K.captureFocus();
        shownKey = key;
        o.focus.nodes = o.focus.nodes || {};
        root.VT.dom.mount(tbody, rows.map((r) => buildRow(r, numbers[r.id])));
        K.restoreFocus(o.focus, saved);
      } else {
        Array.from(tbody.children || []).forEach((tr, i) => { const r = rows[i]; if (r) tr.className = rowClass(r); });
      }
      table.hidden = !rows.length;
      empty.hidden = !!rows.length;
      empty.textContent = o.editable ? 'אין עדיין שורות. הוסיפו את הראשונה.' : 'אין שורות.';
      addBtn.hidden = !o.editable;
    }

    paint();
    return { el, update: paint };
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.componentTable = { create };
})(window);
