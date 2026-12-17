// One section of a deployment plan in the team notebook (SPEC 5.13): a collapsible section with its table (number, the section's columns, responsible user, a status per environment), editing in the row, "+ רשומה", remove / restore (hidden), and reordering by drag or by keyboard (Alt+↑ / Alt+↓ on the row handle, or the row menu). Typing never rebuilds the table: only a change of the rows shown does.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const PL = root.VT.componentPlan;
  const C = root.VT.ui.controls;
  const O = root.VT.ui.versionOptions;
  const LB = root.VT.ui.linkButton;
  const K = root.VT.ui.permissionsKit;

  /**
   * @typedef {{filter:{responsible:string, env:string, status:string}, showHidden:boolean, collapsed:Object<string,boolean>, pinned:Object<string,boolean>}} PlanState
   * pinned: records added while a filter is on stay shown until the filter changes
   */

  /**
   * @param {{cmpId:string, section:Object, def:Object, envs:Object[], session:Object, ctx:Object, editable:boolean, state:PlanState, onChange:()=>void, isStale:(path:string)=>boolean, focus:{nodes:Object}}} o
   *   envs: the visible environments; editable: the user may edit the plan now (not read-only, not locked, member or manager); focus: the panel's focus registry (permissionsKit.focusKey)
   * @returns {{el:HTMLElement, update:()=>void, visibleCount:()=>number}}
   */
  function create(o) {
    const { cmpId, section, def, session, ctx, state } = o;
    const cols = PL.columnsOf(section);
    const statuses = def.statuses;
    const viewerId = ctx.user ? ctx.user.id : '';
    const textCtx = { userName: (id) => O.userName(ctx, id) };
    const path = (id) => PL.PATH(cmpId, id);
    const reorderOff = () => PL.isFiltering(state.filter);
    let shownKey = null;
    let dragId = null;

    const count = h('span', { class: 'plan-section-count' });
    const toggle = h('button', { type: 'button', class: 'plan-section-toggle', 'aria-expanded': 'true', onClick: () => { state.collapsed[section.id] = !state.collapsed[section.id]; paint(); } },
      C.icon('chevron'), h('h4', { class: 'plan-section-title' }, section.label || 'ללא שם'), count);
    const tbody = h('tbody');
    const headRow = h('tr', null,
      h('th', { class: 'plan-col-drag', scope: 'col' }, h('span', { class: 'visually-hidden' }, 'סדר')),
      h('th', { class: 'plan-col-num', scope: 'col' }, '#'),
      cols.map((c) => h('th', { scope: 'col', class: 'plan-col-' + c.kind }, c.label)),
      h('th', { scope: 'col', class: 'plan-col-person' }, 'אחראי'),
      o.envs.map((e) => h('th', { scope: 'col', class: 'plan-col-status' }, e.label)),
      h('th', { class: 'plan-col-actions', scope: 'col' }, h('span', { class: 'visually-hidden' }, 'פעולות')));
    const table = h('table', { class: 'plan-table' }, h('thead', null, headRow), tbody);
    const empty = h('p', { class: 'plan-empty muted', hidden: true });
    const addBtn = h('button', { type: 'button', class: 'btn btn-ghost btn-small plan-add', onClick: () => addRecord() }, C.icon('add'), 'רשומה');
    const body = h('div', { class: 'plan-section-body' },
      h('div', { class: 'plan-table-wrap', role: 'region', 'aria-label': 'טבלת ' + (section.label || 'החלק'), tabIndex: 0 }, table), empty, addBtn);
    const el = h('section', { class: 'plan-section', 'aria-label': section.label || 'חלק' }, h('div', { class: 'plan-section-head' }, toggle), body);

    /** @returns {Object[]} every record of the section in order (hidden ones too) */
    const all = () => PL.records(session.working, cmpId, { includeHidden: true, sectionId: section.id });
    const passes = (r) => !PL.isFiltering(state.filter) || state.pinned[r.id] || PL.matches(def, r, state.filter, o.envs, viewerId);
    /** @returns {Object[]} the rows on screen: visible records passing the filter, then (on request) the hidden ones */
    function shownRows() {
      const recs = all();
      const live = recs.filter((r) => !r.hidden && passes(r));
      return state.showHidden ? live.concat(recs.filter((r) => r.hidden && passes(r))) : live;
    }

    /** @param {string} id @param {Object|((cur:Object)=>Object)} patch the changed keys, or a function of the record's CURRENT content (a row is not rebuilt while typing: its closures must not use stale cells) */
    function commit(id, patch) {
      const cur = PL.contentOf(session.get(path(id)));
      session.set(path(id), Object.assign(cur, typeof patch === 'function' ? patch(cur) : patch));
      o.onChange();
    }

    function addRecord() {
      const n = PL.newRecord(session.working, cmpId, section.id);
      session.set(path(n.id), n.content);
      if (PL.isFiltering(state.filter)) state.pinned[n.id] = true; // a new record stays in view even if it does not match the filter yet
      state.collapsed[section.id] = false;
      o.onChange();
      const first = o.focus.nodes['cell:' + n.id + ':0'];
      if (first && first.focus) first.focus();
    }

    function setHidden(r, hidden) {
      const saved = !!PL.records(session.base, cmpId, { includeHidden: true }).find((x) => x.id === r.id);
      if (hidden && !saved) { session.discard(path(r.id)); o.onChange(); return; } // never saved: it simply goes away
      commit(r.id, { hidden });
    }

    /** @param {string} id @param {number} delta -1 up, +1 down @returns {void} */
    function move(id, delta) {
      if (reorderOff()) return;
      const visible = all().filter((r) => !r.hidden);
      const i = visible.findIndex((r) => r.id === id);
      const order = PL.moveOrder(visible, id, i + delta);
      if (order === null) return;
      commit(id, { order });
      const handle = o.focus.nodes['drag:' + id];
      if (handle && handle.focus) handle.focus();
    }

    function moveTo(id, index) {
      if (reorderOff()) return;
      const order = PL.moveOrder(all().filter((r) => !r.hidden), id, index);
      if (order !== null) commit(id, { order });
    }

    /** One cell editor by column kind (the list-field editors: listWidget). */
    function cellEditor(r, col, i) {
      const v = col.get({ cells: r.cells });
      const set = (x) => commit(r.id, (cur) => ({ cells: col.set({ cells: cur.cells }, x).cells }));
      const label = col.label + ' (רשומה ' + (r.num || '') + ')';
      const reg = (node) => { node.setAttribute('aria-label', label); return K.focusKey(o.focus, 'cell:' + r.id + ':' + i, node); };
      switch (col.kind) {
        case 'number': return reg(C.numberInput(v, (n) => set(n)));
        case 'date': return reg(h('input', { type: 'date', value: v || '', onChange: (e) => set(e.target.value || null) }));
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
      const cur = PL.statusOf(def, r, env.id);
      const done = PL.isDone(def, cur);
      if (!o.editable || r.hidden) return h('td', { class: 'plan-status-cell' }, h('span', { class: 'plan-status' + (done ? ' is-done' : '') }, PL.statusLabel(def, cur) || '—'));
      const opts = statuses.filter((s) => !s.hidden || s.id === cur).map((s) => ({ id: s.id, label: s.label }));
      const sel = C.select(opts, cur || '', (x) => commit(r.id, (now) => ({ status: Object.assign({}, now.status, { [env.id]: x }) })));
      sel.setAttribute('aria-label', 'סטטוס ב' + env.label + ' (רשומה ' + (r.num || '') + ')');
      sel.className = 'plan-status-select' + (done ? ' is-done' : '');
      return h('td', { class: 'plan-status-cell' }, K.focusKey(o.focus, 'status:' + r.id + ':' + env.id, sel));
    }

    function rowMenu(r) {
      const visible = all().filter((x) => !x.hidden);
      const i = visible.findIndex((x) => x.id === r.id);
      const off = reorderOff();
      const items = r.hidden
        ? [{ label: 'שחזור', icon: 'eye', onSelect: () => setHidden(r, false) }]
        : [{ label: 'הזזה למעלה', disabled: off || i <= 0, onSelect: () => move(r.id, -1) }, { label: 'הזזה למטה', disabled: off || i === visible.length - 1, onSelect: () => move(r.id, 1) }, 'separator',
          { label: 'הסרת הרשומה', icon: 'trash', danger: true, onSelect: () => setHidden(r, true) }];
      return C.menu({ icon: 'more', title: 'פעולות לרשומה ' + (r.num || '') }, items);
    }

    function dragHandle(r) {
      const off = reorderOff() || r.hidden;
      const b = h('button', {
        type: 'button', class: 'plan-drag', draggable: off ? 'false' : 'true', disabled: off, 'aria-label': 'הזזת רשומה ' + r.num + ' (Alt+חץ למעלה או למטה)', title: off ? 'הסידור אינו זמין בזמן סינון' : 'גררו לשינוי הסדר, או Alt+חצים',
        onKeydown: (e) => { if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); move(r.id, e.key === 'ArrowUp' ? -1 : 1); } },
        onDragstart: (e) => { dragId = r.id; if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', r.id); } catch (x) { /* some browsers refuse custom data */ } } },
        onDragend: () => { dragId = null; clearDropMarks(); }
      }, C.icon('drag'));
      return K.focusKey(o.focus, 'drag:' + r.id, b);
    }

    function clearDropMarks() { Array.from(tbody.children || []).forEach((tr) => { tr.className = tr.className.replace(/ is-drop-(before|after)/g, ''); }); }

    function buildRow(r, num) {
      r.num = num;
      const editable = o.editable && !r.hidden;
      const p = path(r.id);
      const tr = h('tr', {
        class: 'plan-row', dataset: { id: r.id },
        onDragover: (e) => { if (!dragId || dragId === r.id || r.hidden) return; e.preventDefault(); const after = isAfter(e, tr); clearDropMarks(); tr.className += after ? ' is-drop-after' : ' is-drop-before'; },
        onDrop: (e) => {
          if (!dragId || r.hidden) return;
          e.preventDefault();
          const visible = all().filter((x) => !x.hidden && x.id !== dragId);
          const at = visible.findIndex((x) => x.id === r.id) + (isAfter(e, tr) ? 1 : 0);
          const id = dragId; dragId = null; clearDropMarks();
          moveTo(id, at);
        }
      },
      h('td', { class: 'plan-drag-cell' }, o.editable ? dragHandle(r) : null),
      h('td', { class: 'plan-num' }, r.hidden ? '—' : String(num)),
      cols.map((c, i) => h('td', { class: 'plan-cell plan-col-' + c.kind }, editable ? cellEditor(r, c, i) : h('span', { class: 'plan-cell-text' }, root.VT.listTypes.cellText(c, c.get({ cells: r.cells }), textCtx) || '—'))),
      h('td', { class: 'plan-cell plan-col-person' }, editable
        ? root.VT.ui.userPicker.create(O.userOptions(ctx, r.responsible), r.responsible || '', (x) => commit(r.id, { responsible: x || null }), { clearLabel: '— ללא —', label: 'אחראי (רשומה ' + num + ')' })
        : h('span', { class: 'plan-cell-text' }, r.responsible ? O.userName(ctx, r.responsible) : '—')),
      o.envs.map((e) => statusCell(r, e)),
      h('td', { class: 'plan-actions' }, o.editable ? rowMenu(r) : null));
      tr.className = rowClass(r, p);
      return tr;
    }

    const isAfter = (e, tr) => { const b = tr.getBoundingClientRect ? tr.getBoundingClientRect() : null; return !!b && e.clientY > b.top + b.height / 2; };
    const rowClass = (r, p) => 'plan-row' + (r.hidden ? ' is-hidden' : '') + (session.dirty[p] ? ' is-dirty' : '') + (o.isStale(p) ? ' is-stale' : '');

    /** Rebuilds the rows only when the rows on screen (ids, order, hidden), the filter or the editing mode changed; otherwise refreshes numbers and marks in place. */
    function paint() {
      const rows = shownRows();
      const numbers = PL.numbers(all());
      const key = JSON.stringify([rows.map((r) => r.id + (r.hidden ? 'h' : '')), o.editable, reorderOff(), state.showHidden]);
      if (key !== shownKey) {
        const saved = K.captureFocus();
        shownKey = key;
        o.focus.nodes = o.focus.nodes || {};
        root.VT.dom.mount(tbody, rows.map((r) => buildRow(r, numbers[r.id])));
        K.restoreFocus(o.focus, saved);
      } else {
        Array.from(tbody.children || []).forEach((tr, i) => { const r = rows[i]; if (r) tr.className = rowClass(r, path(r.id)); });
      }
      const live = all().filter((r) => !r.hidden).length;
      const shownLive = rows.filter((r) => !r.hidden).length;
      count.textContent = PL.isFiltering(state.filter) ? shownLive + ' מתוך ' + live : live === 1 ? 'רשומה אחת' : live + ' רשומות';
      const collapsed = !!state.collapsed[section.id];
      toggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      el.className = 'plan-section' + (collapsed ? ' is-collapsed' : '');
      body.hidden = collapsed;
      table.hidden = !rows.length;
      empty.hidden = !!rows.length;
      empty.textContent = live && PL.isFiltering(state.filter) ? 'אין רשומות שתואמות לסינון.' : o.editable ? 'אין עדיין רשומות בחלק הזה. הוסיפו את הראשונה.' : 'אין רשומות בחלק הזה.';
      addBtn.hidden = !o.editable;
    }

    paint();
    return { el, update: paint, visibleCount: () => shownRows().filter((r) => !r.hidden).length };
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.planTable = { create };
})(window);
