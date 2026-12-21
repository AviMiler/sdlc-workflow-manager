// One table block of a component in the team notebook (SPEC 5.13): the table title, the rows (optional row number, the table's columns, a status column per visible environment when the table has statuses), editing in the row, "+ שורה" at the end, and removing a row (hidden; a never-saved row just goes away) or restoring it. Typing never rebuilds the table: only a change of the rows shown does.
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
   * @param {{cmpId:string, block:Object, envs:Object[], session:Object, ctx:Object, editable:boolean, showHidden:()=>boolean, onChange:()=>void, isStale:(path:string)=>boolean, focus:{nodes:Object}}} o
   *   envs: the visible environments; editable: the user may edit now (not read-only, not locked, member or manager); showHidden: removed rows are shown for restoring; focus: the panel's focus registry (permissionsKit.focusKey)
   * @returns {{el:HTMLElement, update:()=>void}}
   */
  function create(o) {
    const { cmpId, block, session, ctx } = o;
    const cols = CB.tableColumns(block);
    const envs = CB.hasStatus(block) ? o.envs : [];
    const numbered = !!(block.config && block.config.numbered);
    const textCtx = { userName: (id) => O.userName(ctx, id) };
    const path = (id) => CD.ROW_PATH(cmpId, id);
    let shownKey = null;

    const tbody = h('tbody');
    const headRow = h('tr', null,
      numbered ? h('th', { class: 'cmp-col-num', scope: 'col' }, '#') : null,
      cols.map((c) => h('th', { scope: 'col', class: 'cmp-col-' + c.kind }, c.label)),
      envs.map((e) => h('th', { scope: 'col', class: 'cmp-col-status' }, e.label)),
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

    /** One cell editor by column kind. */
    function cellEditor(r, col, i) {
      const v = col.get({ cells: r.cells });
      const set = (x) => commit(r.id, (cur) => ({ cells: col.set({ cells: cur.cells }, x).cells }));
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

    function statusCell(r, env) {
      const cur = CD.statusOf(block, r, env.id);
      if (!o.editable || r.hidden) return h('td', { class: 'cmp-status-cell' }, h('span', { class: 'cmp-status' }, CD.statusLabel(block, cur) || '—'));
      const opts = ((block.config && block.config.statuses) || []).filter((s) => !s.hidden || s.id === cur).map((s) => ({ id: s.id, label: s.label }));
      const sel = C.select(opts, cur || '', (x) => commit(r.id, (now) => ({ status: Object.assign({}, now.status, { [env.id]: x }) })));
      sel.setAttribute('aria-label', 'סטטוס ב' + env.label + ' (שורה ' + (r.num || '') + ')');
      sel.className = 'cmp-status-select';
      return h('td', { class: 'cmp-status-cell' }, K.focusKey(o.focus, 'status:' + r.id + ':' + env.id, sel));
    }

    function rowMenu(r) {
      const items = r.hidden ? [{ label: 'שחזור', icon: 'eye', onSelect: () => setHidden(r, false) }] : [{ label: 'הסרת השורה', icon: 'trash', danger: true, onSelect: () => setHidden(r, true) }];
      return C.menu({ icon: 'more', title: 'פעולות לשורה ' + (r.num || '') }, items);
    }

    function buildRow(r, num) {
      r.num = num;
      const editable = o.editable && !r.hidden;
      const tr = h('tr', { class: 'cmp-row', dataset: { id: r.id } },
        numbered ? h('td', { class: 'cmp-num' }, r.hidden ? '—' : String(num)) : null,
        cols.map((c, i) => h('td', { class: 'cmp-cell cmp-col-' + c.kind }, editable ? cellEditor(r, c, i) : h('span', { class: 'cmp-cell-text' }, root.VT.listTypes.cellText(c, c.get({ cells: r.cells }), textCtx) || '—'))),
        envs.map((e) => statusCell(r, e)),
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
