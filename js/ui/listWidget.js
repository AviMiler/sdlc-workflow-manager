// Value editor of the dynamic list field types (FIELD_TYPES "רשימות דינמיות"): an editable table of rows (add / edit / remove / restore), "no content" mark, closed/total meter and a static print table.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const L = root.VT.listTypes;
  const C = root.VT.ui.controls;
  const O = root.VT.ui.versionOptions;
  const W = root.VT.ui.fieldWidgets;

  const LB = root.VT.ui.linkButton;
  const rowsText = (n) => (n === 1 ? 'שורה אחת' : n + ' שורות');
  const hiddenText = (n) => (n === 1 ? 'שורה אחת מוסתרת' : n + ' שורות מוסתרות');

  /**
   * The list editor. Built once and never redrawn on a keystroke (the cell inputs keep focus); only the table body is redrawn when a row is added, removed or restored.
   * Every edit goes through env.setRow (whole row content), so adding a row writes only that row's element and never touches the field value (parallel adds never conflict).
   * @param {Object} item the list item (type + config) @param {import('./fieldRenderers.js').FieldEnv} env FieldEnv plus setRow / patchValue / discardRow / deleteRow / isSavedRow / now
   * @returns {HTMLElement}
   */
  /** @param {{key:string, kind:string, main?:boolean}[]} cols @returns {?string} the key of the one wide column: the type's main column, else (list_table) the first text column; null when there is none (QA 37) */
  function mainColumnKey(cols) {
    const m = cols.find((c) => c.main) || cols.find((c) => c.kind === 'text');
    return m ? m.key : null;
  }

  function render(item, env) {
    const type = item.def.type;
    const cur = () => env.item();
    const cfg = () => cur().def.config || {};
    const entries = () => (cur().value && cur().value.entries) || {};
    const textCtx = { userName: (id) => O.userName(env.ctx, id) };
    const allRows = () => L.rowsOf(entries(), type, { includeHidden: true });
    const state = { showHidden: false };
    const controls = {}; // rowId -> { key -> { kind, el } } so a change to one cell can refresh the others (e.g. runbook "done" fills "actual time")
    const trs = {};

    // ---------- chrome: count, meter, "no content", banner, print table ----------
    const count = h('span', { class: 'lw-count' });
    const meter = L.hasStatus(type) ? W.miniProgress() : null;
    const toggleHidden = h('button', { type: 'button', class: 'btn btn-small btn-ghost lw-toggle-hidden', onClick: () => { state.showHidden = !state.showHidden; drawBody(); paintChrome(); } });
    const ncReason = C.text((cur().value && cur().value.noContent && cur().value.noContent.reason) || '', (v) => { env.patchValue({ noContent: { reason: v } }); paintChrome(); },
      { placeholder: 'סיבה (חובה)', 'aria-label': 'סיבת "אין תוכן"' });
    const ncSwitch = cfg().allowNoContent ? C.switch('אין תוכן', !!(cur().value && cur().value.noContent), (on) => {
      ncReason.hidden = !on;
      env.patchValue({ noContent: on ? { reason: ncReason.value } : null });
      paintChrome();
    }) : null;
    const ncInput = ncSwitch ? ncSwitch.children[0] : null;
    const ncHint = h('span', { class: 'muted lw-nc-hint' }, 'אי אפשר לסמן "אין תוכן" כשיש שורות');
    const staleBanner = h('div', { class: 'banner banner-warn lw-stale', role: 'alert', hidden: true },
      'השדה סומן "אין תוכן" אך נוספו שורות. ',
      h('button', { type: 'button', class: 'btn btn-small', onClick: () => { env.patchValue({ noContent: null }); if (ncInput) ncInput.checked = false; ncReason.hidden = true; paintChrome(); } }, 'בטל סימון'));
    const printHead = h('thead');
    const printBody = h('tbody');
    const printTable = h('table', { class: 'data lw-print print-only' }, printHead, printBody);

    function paintPrint() {
      const t = L.printTable(cur(), textCtx);
      const span = Math.max(1, t.headers.length);
      root.VT.dom.mount(printHead, h('tr', null, t.headers.map((x) => h('th', null, x))));
      const lines = t.rows.map((r) => h('tr', null, r.map((x) => h('td', null, x))));
      if (t.noContent !== null) lines.push(h('tr', null, h('td', { colspan: String(span) }, 'אין תוכן — ' + t.noContent)));
      else if (!t.rows.length) lines.push(h('tr', null, h('td', { colspan: String(span) }, '(אין שורות)')));
      root.VT.dom.mount(printBody, lines);
    }

    function paintChrome() {
      const counted = L.countedRows(cur()).length;
      const min = cfg().minRows;
      count.textContent = rowsText(counted) + (Number.isInteger(min) && min > 1 ? ' · נדרשות לפחות ' + min : '');
      const p = L.rowProgress(cur());
      if (meter && p) meter.update(p.closed, p.total);
      const nc = cur().value && cur().value.noContent;
      if (ncInput) { ncInput.disabled = counted > 0; ncInput.checked = !!nc; ncReason.hidden = !nc; ncHint.hidden = counted === 0; }
      staleBanner.hidden = !(nc && counted > 0);
      const hiddenN = allRows().filter((r) => r.hidden).length;
      toggleHidden.hidden = hiddenN === 0;
      toggleHidden.textContent = state.showHidden ? 'הסתר שורות מוסתרות' : hiddenText(hiddenN);
      paintPrint();
    }

    // ---------- rows ----------
    const rowClass = (row) => 'lw-row' + (row.hidden ? ' is-hidden' : '') + (L.isClosed(type, row.data) ? ' is-closed' : '') + (type === 'list_risks' ? ' lw-sev-' + (row.data.severity || 'medium') : '');
    const rowOf = (id) => allRows().find((r) => r.id === id);

    function commit(id, patch) {
      const row = rowOf(id);
      if (!row) return;
      env.setRow(id, Object.assign(L.rowContent(row.el), patch));
    }

    function syncRow(id, exceptKey) {
      const row = rowOf(id);
      if (!row || !controls[id]) return;
      if (controls[id].url && controls[id].url.widget) controls[id].url.widget.setLabel(row.data.label); // list_links: the button shows the caption column
      Object.keys(controls[id]).forEach((key) => {
        const c = controls[id][key];
        if (key === exceptKey || c.kind === 'link' || c.kind === 'url') return;
        const v = (L.columnsFor(type, cfg(), { includeHidden: true }).find((x) => x.key === key) || { get: () => undefined }).get(row.data);
        if (c.kind === 'bool') c.el.checked = v === true; else c.el.value = v === null || v === undefined ? '' : String(v);
      });
      if (trs[id]) trs[id].className = rowClass(row);
    }

    function edit(id, key, value) {
      const row = rowOf(id);
      if (!row) return;
      const content = L.rowContent(row.el);
      content.data = L.editRow(type, cfg(), content.data, key, value, L.localNow(env.now()));
      env.setRow(id, content);
      syncRow(id, key);
      paintChrome();
    }

    const canEdit = !env.readOnly && !env.performReadOnly;

    function cellEditor(id, col, data) {
      const v = col.get(data);
      const label = { 'aria-label': col.label };
      const reg = (kind, el) => { C.nameFields(el, col.label); controls[id][col.key] = { kind, el }; return el; };
      switch (col.kind) {
        case 'bool': return reg('bool', h('input', { type: 'checkbox', checked: v === true, onChange: (e) => edit(id, col.key, e.target.checked), 'aria-label': col.label }));
        case 'number': return reg('number', C.numberInput(v, (n) => edit(id, col.key, n), { int: col.key === 'seq' }));
        case 'date': return reg('date', h('input', Object.assign({ type: 'date', value: v || '', onChange: (e) => edit(id, col.key, e.target.value || null) }, label)));
        case 'datetime': return reg('datetime', h('input', Object.assign({ type: 'datetime-local', value: v || '', onChange: (e) => edit(id, col.key, e.target.value || null) }, label)));
        case 'person': return reg('person', root.VT.ui.userPicker.create(O.userOptions(env.ctx, v), v || '', (x) => edit(id, col.key, x || null), { clearLabel: '— ללא —' }));
        case 'enum': return reg('enum', C.select(col.options, v || '', (x) => edit(id, col.key, x)));
        case 'select': {
          const offered = (col.options || []).filter((o) => !o.hidden || o.id === v);
          return reg('select', C.select([{ id: '', label: '—' }].concat(offered), v || '', (x) => edit(id, col.key, x || null)));
        }
        case 'url': {
          const w = LB.create({ url: v, label: data.label, canEdit, onUrl: (x) => edit(id, col.key, x), urlProps: label });
          controls[id][col.key] = { kind: 'url', el: w.el, widget: w };
          return w.el;
        }
        case 'link': {
          const val = v || {};
          let pair = { url: val.url || '', label: val.label || '' };
          const push = (patch) => { pair = Object.assign({}, pair, patch); edit(id, col.key, pair); };
          const w = LB.create({
            url: pair.url, label: pair.label, withLabel: true, canEdit, onUrl: (x) => push({ url: x }), onLabel: (x) => push({ label: x }),
            urlProps: { 'aria-label': col.label }, labelProps: { 'aria-label': col.label + ' (תיאור)' }
          });
          controls[id][col.key] = { kind: 'link', el: w.el };
          return w.el;
        }
        default: return reg('text', C.text(v || '', (x) => edit(id, col.key, x), label));
      }
    }

    function removeRow(id) {
      if (env.isSavedRow(id)) commit(id, { hidden: true }); else env.discardRow(id);
      drawBody();
      paintChrome();
    }

    async function eraseRow(id) {
      if (!(await root.VT.ui.permanentDelete.confirm('מחיקת שורה', 'את השורה', 'המחיקה תתבצע בשמירה.'))) return;
      env.deleteRow(id);
      drawBody();
      paintChrome();
    }

    function buildRow(row, cols) {
      controls[row.id] = {};
      const act = row.hidden
        ? h('button', { type: 'button', class: 'btn btn-small btn-ghost', onClick: () => { commit(row.id, { hidden: false }); drawBody(); paintChrome(); } }, 'שחזור')
        : C.removeButton({ onClick: () => removeRow(row.id) });
      const erase = env.isSavedRow(row.id) ? h('button', { type: 'button', class: 'btn btn-small btn-ghost', 'aria-label': 'מחיקת שורה לצמיתות', onClick: () => { eraseRow(row.id).catch((e) => root.VT.ui.toast.reportError('מחיקת שורה', e)); } }, 'מחיקה') : null;
      const mainKey = mainColumnKey(cols);
      const tr = h('tr', { class: rowClass(row) }, cols.map((c) => h('td', { class: 'lw-cell lw-kind-' + c.kind + (c.key === mainKey ? ' lw-main' : '') + (c.key === 'seq' ? ' lw-seq' : '') }, cellEditor(row.id, c, row.data))), h('td', { class: 'lw-actions' }, act, erase));
      trs[row.id] = tr;
      return tr;
    }

    const body = h('tbody');
    const head = h('thead');
    const empty = h('p', { class: 'muted lw-empty' }, 'אין שורות עדיין. אפשר להוסיף שורה.');

    function drawBody() {
      const cols = L.columnsFor(type, cfg());
      Object.keys(trs).forEach((k) => delete trs[k]);
      Object.keys(controls).forEach((k) => delete controls[k]);
      const rows = L.rowsOf(entries(), type, { includeHidden: state.showHidden });
      const mainKey = mainColumnKey(cols);
      root.VT.dom.mount(head, h('tr', null, cols.map((c) => h('th', { class: c.key === mainKey ? 'lw-main' : null }, c.label)), h('th', { class: 'lw-actions' }, '')));
      root.VT.dom.mount(body, rows.map((r) => buildRow(r, cols)));
      empty.hidden = rows.length > 0;
      empty.textContent = cols.length ? 'אין שורות עדיין. אפשר להוסיף שורה.' : 'לא הוגדרו עמודות לטבלה.';
      add.hidden = cols.length === 0;
      head.hidden = cols.length === 0;
    }

    async function addRow() {
      const nc = cur().value && cur().value.noContent;
      if (nc && L.countedRows(cur()).length === 0) {
        const ok = await root.VT.ui.modal.confirm('הוספת שורה', 'השדה מסומן "אין תוכן". הוספת שורה תבטל את הסימון. להמשיך?');
        if (!ok) return;
      }
      if (nc) env.patchValue({ noContent: null });
      const nr = L.newRow(type, cfg(), entries());
      env.setRow(nr.id, nr.content);
      drawBody();
      paintChrome();
      const first = trs[nr.id] && trs[nr.id].querySelector('input,select');
      if (first) first.focus();
    }
    const add = h('button', { type: 'button', class: 'btn btn-small lw-add', onClick: () => { addRow().catch((e) => root.VT.ui.toast.reportError('הוספת שורה', e)); } }, '+ הוספת שורה');

    const toolbar = h('div', { class: 'lw-toolbar' }, count, meter ? meter.el : null, ncSwitch ? h('span', { class: 'lw-nc' }, ncSwitch, ncReason, ncHint) : null);
    const root_ = h('div', { class: 'list-widget' },
      toolbar, staleBanner,
      h('div', { class: 'lw-screen' }, h('div', { class: 'table-wrap' }, h('table', { class: 'data lw-table' }, head, body)), empty, h('div', { class: 'lw-foot' }, add, toggleHidden)),
      printTable);
    drawBody();
    paintChrome();
    return root_;
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.listWidget = { render, mainColumnKey };
})(window);
