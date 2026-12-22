// Component builder canvas (SPEC 5.13): a card per block in order (number, type, title, chips, move up / down, hide or remove), field cards inside a field group (type tile, label, type, a disabled preview of the real editor; hide or remove, move up / down), the columns of a table as a header preview, "+ הוספת שדה" and "+ הוספת בלוק". A click selects a block or a field for the inspector. A saved block or field can be hidden, or deleted from its menu (refused while a version holds data in it).
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const C = root.VT.ui.controls;
  const K = root.VT.ui.builderKit;
  const PV = root.VT.ui.builderPreview;
  const CL = root.VT.componentLibrary;
  const CB = root.VT.componentBlocks;

  /** True when a click started on a control inside a card (it must not also select the card). */
  function fromControl(e, card) {
    const t = e && e.target;
    return !!(t && t !== card && typeof t.closest === 'function' && t.closest('button, a, input, select, textarea, label, .menu-wrap'));
  }

  /** @param {Object[]} list @param {string} id @param {-1|1} dir @returns {Object[]|null} the list with the entry swapped with its shown neighbour (hidden ones skipped); null at the edge */
  function swapped(list, id, dir) {
    const shown = list.filter((x) => !x.hidden);
    const k = shown.findIndex((x) => x.id === id);
    const other = shown[k + dir];
    if (k === -1 || !other) return null;
    const out = list.slice();
    const i = out.findIndex((x) => x.id === id);
    const j = out.findIndex((x) => x.id === other.id);
    out[i] = list[j];
    out[j] = list[i];
    return out;
  }

  /**
   * Permanent delete of a saved block or field: refused with the places that hold data in it, else confirmed; applies at save.
   * @param {Object} b builder @param {string} what Hebrew phrase for the dialog @param {(session:Object)=>void} remove the removal on a session
   */
  function erase(b, what, remove) {
    const PD = root.VT.ui.permanentDelete;
    const run = async () => {
      if (await PD.inUse(b.ctx, CL.pathOf(b.session.base.id), b.session.base, remove)) return;
      if (!(await PD.confirm('מחיקה', what, 'המחיקה תתבצע בשמירה.'))) return;
      b.state.selection = null;
      remove(b.session);
      b.touched();
      b.refresh();
    };
    run().catch((e) => root.VT.ui.toast.reportError('מחיקה', e));
  }

  /** @param {Object} session @param {string} blockId @param {string} fieldId drops one field from the block's content */
  function removeField(session, blockId, fieldId) {
    const c = root.VT.elements.deepClone(root.VT.elements.contentOf(session.get('block:' + blockId)));
    c.config.fields = c.config.fields.filter((x) => x.id !== fieldId);
    session.set('block:' + blockId, c);
  }

  /** @param {Object} b builder @param {Object} block @param {Object} f @param {Object[]} all every field of the block @returns {HTMLElement} one field card */
  function fieldCard(b, block, f, all) {
    const sel = b.state.selection;
    const selected = sel && sel.kind === 'field' && sel.id === f.id;
    const saved = b.savedPart(block.id, 'fields', f.id);
    const edit = (fn, redraw) => b.editBlock(block.id, (c) => fn(c.config), { redraw });
    const move = (dir) => () => edit((cfg) => { const next = swapped(cfg.fields, f.id, dir); if (next) cfg.fields = next; }, 'all');
    const hideOrRemove = () => {
      if (saved) edit((cfg) => { cfg.fields = cfg.fields.map((x) => (x.id === f.id ? Object.assign({}, x, { hidden: !f.hidden }) : x)); }, 'all');
      else { if (selected) b.state.selection = null; edit((cfg) => { cfg.fields = cfg.fields.filter((x) => x.id !== f.id); }, 'all'); }
    };
    const shown = all.filter((x) => !x.hidden);
    const k = shown.findIndex((x) => x.id === f.id);
    const renderAs = CB.fieldItem(f, {}).def;
    const actions = b.readOnly ? null : h('div', { class: 'b-card-actions' },
      K.iconBtn(saved ? (f.hidden ? 'eye' : 'eye-off') : 'x', saved ? (f.hidden ? 'שחזור' : 'הסתרה') : 'הסרה', hideOrRemove),
      f.hidden && !saved ? null : C.menu({ icon: 'more', title: 'פעולות נוספות' }, (f.hidden ? [] : [
        { label: 'עריכה', icon: 'settings', onSelect: () => b.select({ kind: 'field', blockId: block.id, id: f.id }) },
        { label: 'הזז למעלה', disabled: k <= 0, onSelect: k <= 0 ? () => {} : move(-1) },
        { label: 'הזז למטה', disabled: k === shown.length - 1, onSelect: k === shown.length - 1 ? () => {} : move(1) }
      ]).concat(saved ? [{ label: 'מחיקה', icon: 'x', danger: true, onSelect: () => erase(b, 'את השדה "' + (f.label || CB.fieldLabel(f.type)) + '"', (s) => removeField(s, block.id, f.id)) }] : [])));
    const card = h('article', {
      class: 'b-field cb-field' + (selected ? ' is-selected' : '') + (f.hidden ? ' is-hidden' : '') + (f.wide ? ' is-wide' : ''), tabIndex: 0, 'aria-label': (f.label || CB.fieldLabel(f.type)) + ' (' + CB.fieldLabel(f.type) + ')',
      onKeydown: (e) => { if (e.target === card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); b.select({ kind: 'field', blockId: block.id, id: f.id }); } }
    },
    K.typeTile(renderAs.type),
    h('div', { class: 'b-field-main' },
      h('div', { class: 'b-field-head' }, h('span', { class: 'b-field-label', title: f.label || null }, f.label || '(ללא שם)'), f.label && f.label !== CB.fieldLabel(f.type) ? h('span', { class: 'b-field-type', title: CB.fieldLabel(f.type) }, CB.fieldLabel(f.type)) : null),
      h('div', { class: 'b-chips' }, f.wide ? C.chip('שורה מלאה', 'neutral') : null, f.hidden ? C.chip('מוסתר', 'warn') : null),
      f.hidden ? null : PV.fieldPreview(renderAs, b.ctx)),
    actions);
    card.addEventListener('click', (e) => { if (!fromControl(e, card)) b.select({ kind: 'field', blockId: block.id, id: f.id }); });
    return card;
  }

  /** @param {Object} b builder @param {Object} block @returns {HTMLElement} the body of a field group: its field cards and "+ הוספת שדה" */
  function fieldsBody(b, block) {
    const all = (block.config.fields || []);
    const shown = all.filter((f) => b.state.showHidden || !f.hidden);
    const add = (type) => () => {
      const f = CB.newField(type, CB.fieldLabel(type));
      b.state.selection = { kind: 'field', blockId: block.id, id: f.id };
      b.editBlock(block.id, (c) => { c.config.fields = (c.config.fields || []).concat([f]); }, { redraw: 'all' });
    };
    return h('div', { class: 'b-stage-body' },
      shown.length ? h('div', { class: 'cb-fields cb-cols-' + (block.config.layout || 1) }, shown.map((f) => fieldCard(b, block, f, all))) : h('div', { class: 'b-stage-empty' }, 'אין שדות בקבוצה.'),
      b.readOnly ? null : C.menu({ label: 'הוספת שדה', icon: 'add' }, CB.FIELD_TYPES.map((t) => ({ label: t.label, onSelect: add(t.id) })), { align: 'start' }));
  }

  /** @param {Object} block @returns {HTMLElement} the body of a table: its columns as a header preview and row numbers */
  function tableBody(block) {
    const cols = CB.visibleColumns(block);
    const heads = [].concat(block.config.numbered ? [h('th', null, '#')] : [], cols.map((c) => h('th', null, c.label || '(ללא שם)', h('span', { class: 'muted cb-col-kind' }, ' · ' + CB.columnLabel(c.kind)))));
    return h('div', { class: 'b-stage-body' },
      cols.length ? h('div', { class: 'cb-table-wrap' }, h('table', { class: 'cb-table-preview' }, h('thead', null, h('tr', null, heads)))) : h('div', { class: 'b-stage-empty' }, 'אין עמודות בטבלה. בחרו את הטבלה והוסיפו עמודות בחלונית.'));
  }

  /** @param {Object} b builder @param {Object} block @param {number} i shown position @param {Object[]} blocks every block @returns {HTMLElement} one block card */
  function blockCard(b, block, i, blocks) {
    const sel = b.state.selection;
    const selected = sel && sel.kind === 'block' && sel.id === block.id;
    const saved = b.savedBlock(block.id);
    const shown = blocks.filter((x) => !x.hidden);
    const k = shown.findIndex((x) => x.id === block.id);
    const swapOrder = (dir) => () => {
      const other = shown[k + dir];
      if (!other) return;
      const a = block.order;
      const o = other.order;
      b.session.patch('block:' + other.id, { order: a });
      b.editBlock(block.id, (c) => { c.order = a === o ? o + dir : o; }, { redraw: 'all' });
    };
    const hideOrRemove = () => {
      if (saved) { b.editBlock(block.id, (c) => { c.hidden = !block.hidden; }, { redraw: 'all' }); return; }
      if (sel && (sel.id === block.id || sel.blockId === block.id)) b.state.selection = null;
      b.session.discard('block:' + block.id);
      b.touched();
      b.refresh();
    };
    const actions = b.readOnly ? null : h('div', { class: 'b-card-actions' },
      K.iconBtn(saved ? (block.hidden ? 'eye' : 'eye-off') : 'x', saved ? (block.hidden ? 'שחזור בלוק' : 'הסתרת בלוק') : 'הסרת בלוק', hideOrRemove),
      block.hidden && !saved ? null : C.menu({ icon: 'more', title: 'פעולות בלוק' }, (block.hidden ? [] : [
        { label: 'עריכת בלוק', icon: 'settings', onSelect: () => b.select({ kind: 'block', id: block.id }) },
        { label: 'הזז למעלה', disabled: k <= 0, onSelect: k <= 0 ? () => {} : swapOrder(-1) },
        { label: 'הזז למטה', disabled: k === shown.length - 1, onSelect: k === shown.length - 1 ? () => {} : swapOrder(1) }
      ]).concat(saved ? [{ label: 'מחיקה', icon: 'x', danger: true, onSelect: () => erase(b, 'את הבלוק "' + (block.title || CB.blockLabel(block.type)) + '"', (s) => s.remove('block:' + block.id)) }] : [])));
    const title = block.title || CB.blockLabel(block.type);
    const chips = block.title && block.title !== CB.blockLabel(block.type) ? [C.chip(CB.blockLabel(block.type), 'primary')] : [];
    if (block.type === 'fields' && (block.config.layout || 1) > 1) chips.push(C.chip(block.config.layout + ' עמודות', 'neutral'));
    if (block.type === 'table' && block.config.numbered) chips.push(C.chip('מספור שורות', 'neutral'));
    if (block.hidden) chips.push(C.chip('מוסתר', 'warn'));
    if (b.invalid(block.id)) chips.push(C.chip('יש לתקן לפני השמירה', 'danger'));
    const head = h('header', { class: 'b-stage-head' },
      h('span', { class: 'b-num b-num-lg' }, block.hidden ? '–' : String(k + 1)),
      h('div', { class: 'b-stage-titles' }, h('div', { class: 'cb-head-line' },
        h('h3', { class: 'b-stage-title' }, title),
        b.session.dirty['block:' + block.id] ? h('span', { class: 'b-dirty-dot', role: 'img', title: 'שונה, לא נשמר', 'aria-label': 'שונה, לא נשמר' }) : null,
        chips)),
      actions);
    head.addEventListener('click', (e) => { if (!fromControl(e, head)) b.select({ kind: 'block', id: block.id }); });
    return h('section', {
      class: 'b-stage cb-block' + (selected ? ' is-selected' : '') + (block.hidden ? ' is-hidden' : '') + (b.invalid(block.id) ? ' is-invalid' : ''), dataset: { blockId: block.id },
      'aria-label': CB.blockLabel(block.type) + ': ' + (block.title || '')
    }, head, block.hidden ? null : block.type === 'fields' ? fieldsBody(b, block) : tableBody(block));
  }

  /** @param {Object} b builder @returns {HTMLElement} the canvas: every block (hidden ones on request) and "+ הוספת בלוק" */
  function render(b) {
    const blocks = CL.normalize(b.session.working).blocks;
    const shown = blocks.filter((x) => b.state.showHidden || !x.hidden);
    const addBlock = (type) => () => {
      const n = CL.newBlock(b.session.working, type);
      b.session.set('block:' + n.id, n.content);
      b.touched();
      b.select({ kind: 'block', id: n.id });
    };
    const addMenu = b.readOnly ? null : C.menu({ label: 'הוספת בלוק', icon: 'add' }, CB.BLOCK_TYPES.map((t) => ({ label: t.label, onSelect: addBlock(t.id) })), { align: 'start' });
    return h('div', { class: 'b-canvas cb-canvas' },
      shown.length ? shown.map((x, i) => blockCard(b, x, i, blocks))
        : C.emptyState({ icon: 'components', title: 'הרכיב עדיין ריק', text: 'רכיב בנוי מבלוקים: קבוצות שדות למילוי וטבלאות פשוטות. התחילו בהוספת בלוק.', action: addMenu }),
      shown.length && addMenu ? h('div', { class: 'cb-add-block' }, addMenu) : null);
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.componentBuilderCanvas = { render };
})(window);
