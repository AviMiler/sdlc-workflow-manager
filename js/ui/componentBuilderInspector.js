// Component builder inspector (SPEC 5.13): beside the canvas. With nothing selected: the component's name and description and its counts. A field group: title and layout (1, 2 or 3 columns). A field: a live preview of its real editor, its name, its type (changeable also once saved: values already entered stay frozen in the old type until edited), its width (one column or the full row) and a select's options. A table: title, columns (the list_table columns editor plus a checkbox kind; a saved column's kind may change), and row numbers on / off. Edits apply at once; problems that block saving are shown under the part.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const E = root.VT.elements;
  const C = root.VT.ui.controls;
  const PV = root.VT.ui.builderPreview;
  const CL = root.VT.componentLibrary;
  const CB = root.VT.componentBlocks;

  const LAYOUT_OPTIONS = [{ id: '1', label: 'עמודה אחת' }, { id: '2', label: '2 עמודות' }, { id: '3', label: '3 עמודות' }];
  const WIDTH_OPTIONS = [{ id: 'col', label: 'עמודה' }, { id: 'wide', label: 'שורה מלאה' }];
  const TYPE_HINT = 'שינוי הסוג לא ממיר ערכים שכבר הוזנו: הם מוצגים לפי הסוג הקודם עד שעורכים אותם.';

  const field = (label, control, hint) => {
    const el = root.VT.ui.controls.row(label, control);
    if (hint) el.appendChild(h('div', { class: 'muted b-inspector-hint' }, hint));
    return el;
  };
  const errors = (list) => (list.length ? h('div', { class: 'form-error', role: 'alert' }, list.join('. ')) : null);
  const panel = (title, sub, ...body) => h('div', { class: 'b-inspector-inner' },
    h('div', { class: 'b-inspector-head' }, h('div', { class: 'b-inspector-titles' }, h('h3', null, title), sub ? h('span', { class: 'muted' }, sub) : null)), body);

  /** @param {Object} b builder @returns {HTMLElement} the component's settings (nothing selected) */
  function settings(b) {
    const s = b.session;
    const d = E.contentOf(s.working.def);
    const msg = h('div', { class: 'form-error', role: 'alert', hidden: !!String(d.name || '').trim() }, 'יש לתת לרכיב שם');
    const name = C.text(d.name, (v) => { msg.hidden = !!v.trim(); s.patch('def', { name: v.trim() }); b.touched(); }, { 'aria-label': 'שם הרכיב', disabled: b.readOnly });
    const desc = C.textarea(d.description, (v) => { s.patch('def', { description: v }); b.touched(); }, { 'aria-label': 'תיאור', rows: 3, disabled: b.readOnly });
    const blocks = CL.normalize(s.working).blocks.filter((x) => !x.hidden);
    const fields = blocks.filter((x) => x.type === 'fields').reduce((n, x) => n + CB.visibleFields(x).length, 0);
    const stat = (label, n) => h('div', { class: 'b-stat' }, h('dt', null, label), h('dd', null, String(n)));
    return panel('הגדרות הרכיב', 'בחרו בלוק או שדה כדי לערוך אותו',
      field('שם', h('div', null, name, msg)),
      field('תיאור', desc),
      h('dl', { class: 'b-stats' }, stat('בלוקים', blocks.length), stat('שדות', fields), stat('טבלאות', blocks.filter((x) => x.type === 'table').length)));
  }

  /** @param {Object} b builder @param {string} id @returns {HTMLElement} a field group's title and layout */
  function fieldsBlock(b, id) {
    const c = b.block(id);
    return panel(c.title || CB.blockLabel(c.type), c.title ? CB.blockLabel(c.type) : null,
      field('כותרת', C.text(c.title, (v) => b.editBlock(id, (x) => { x.title = v; }), { 'aria-label': 'כותרת הקבוצה', placeholder: 'אופציונלי', disabled: b.readOnly || c.hidden })),
      field('פריסה', C.seg(LAYOUT_OPTIONS, String(c.config.layout || 1), (v) => b.editBlock(id, (x) => { x.config.layout = Number(v); }, { redraw: 'all' }), { label: 'פריסת הקבוצה', disabled: b.readOnly || c.hidden }),
        'כל שדה תופס עמודה אחת או שורה מלאה (בוחרים בשדה עצמו).'),
      errors(CB.blockProblems(c)));
  }

  /** @param {Object} b builder @param {string} blockId @param {string} id @returns {HTMLElement|null} a field's preview and settings (null when it is gone) */
  function fieldPanel(b, blockId, id) {
    const c = b.block(blockId);
    const f = (c.config.fields || []).find((x) => x.id === id);
    if (!f) return null;
    const ro = b.readOnly || f.hidden || c.hidden;
    const set = (patch, redraw) => b.editBlock(blockId, (x) => { x.config.fields = x.config.fields.map((y) => (y.id === id ? Object.assign({}, y, patch) : y)); }, { redraw });
    const problems = h('div', { class: 'form-error', role: 'alert', hidden: true });
    const check = (content) => {
      const p = CB.blockProblems({ type: 'fields', config: { fields: [content] } });
      problems.hidden = !p.length;
      problems.textContent = p.join('. ');
    };
    const draft = { options: E.deepClone(f.options || []) };
    const previewHost = h('div', { class: 'b-inspector-preview' }, h('div', { class: 'b-inspector-label' }, 'תצוגה מקדימה'), PV.fieldPreview(CB.fieldItem(f, {}).def, b.ctx, { live: true }));
    const options = f.type === 'select'
      ? (ro ? h('p', { class: 'muted' }, 'אפשרויות: ' + ((f.options || []).filter((o) => !o.hidden).map((o) => o.label).join(' · ') || 'אין'))
        : root.VT.ui.configEditors.renderOptions(draft, { roles: [], isSaved: (oid) => b.savedPart(blockId, 'fields', oid) }, () => { set({ options: E.deepClone(draft.options) }); check(Object.assign({}, f, { options: draft.options })); }))
      : null;
    const layout = c.config.layout || 1;
    check(f);
    /** A new type: a select gets its kept options back (or none yet); other types keep saved options untouched, for frozen select values and for switching back. */
    const setType = (type) => set(type === 'select' ? { type, options: f.options || [] } : { type }, 'all');
    const saved = b.savedPart(blockId, 'fields', id);
    const typeSelect = C.select(CB.FIELD_TYPES, f.type, setType, { disabled: ro });
    typeSelect.setAttribute('aria-label', 'סוג השדה');
    return panel(f.label || '(ללא שם)', f.label && f.label !== CB.fieldLabel(f.type) ? CB.fieldLabel(f.type) : null,
      previewHost,
      field('שם השדה', C.text(f.label, (v) => { set({ label: v }); check(Object.assign({}, f, { label: v, options: draft.options })); }, { 'aria-label': 'שם השדה', disabled: ro })),
      field('סוג', typeSelect, saved ? TYPE_HINT : null),
      layout > 1 ? field('רוחב', C.seg(WIDTH_OPTIONS, f.wide ? 'wide' : 'col', (v) => set({ wide: v === 'wide' }, 'all'), { label: 'רוחב השדה', disabled: ro })) : null,
      options, problems,
      h('div', { class: 'b-inspector-foot' }, h('button', { type: 'button', class: 'btn btn-secondary', onClick: () => b.select({ kind: 'block', id: blockId }) }, '→ חזרה לקבוצה')));
  }

  /** @param {Object} b builder @param {string} id @returns {HTMLElement} a table's title, columns and row numbers */
  function tableBlock(b, id) {
    const c = b.block(id);
    const ro = b.readOnly || c.hidden;
    const draft = { columns: E.deepClone(c.config.columns || []) };
    const problems = h('div', { class: 'form-error', role: 'alert', hidden: true });
    const check = () => { const p = CB.blockProblems(b.block(id)); problems.hidden = !p.length; problems.textContent = p.join('. '); };
    const columns = ro
      ? h('p', { class: 'muted' }, CB.visibleColumns(c).map((x) => x.label).join(' · ') || 'אין עמודות')
      : root.VT.ui.configEditors.renderColumns(draft, { roles: [], isSaved: (cid) => b.savedPart(id, 'columns', cid), columnKinds: CB.COLUMN_KINDS, kindEditable: true }, () => {
        b.editBlock(id, (x) => { x.config.columns = E.deepClone(draft.columns); });
        check();
      });
    check();
    return panel(c.title || CB.blockLabel(c.type), c.title ? CB.blockLabel(c.type) : null,
      field('כותרת', C.text(c.title, (v) => b.editBlock(id, (x) => { x.title = v; }), { 'aria-label': 'כותרת הטבלה', placeholder: 'אופציונלי', disabled: ro })),
      columns,
      ro ? null : h('div', { class: 'muted b-inspector-hint' }, 'אפשר לשנות גם את הסוג של עמודה שמורה. ' + TYPE_HINT),
      C.checkbox('מספור שורות (1, 2, 3...)', !!c.config.numbered, (on) => b.editBlock(id, (x) => { x.config.numbered = on; }), ro),
      problems);
  }

  /** @param {Object} b builder @returns {HTMLElement} the inspector for the current selection */
  function render(b) {
    const sel = b.state.selection;
    let body = null;
    if (sel && sel.kind === 'field' && b.session.get('block:' + sel.blockId)) body = fieldPanel(b, sel.blockId, sel.id);
    else if (sel && sel.kind === 'block' && b.session.get('block:' + sel.id)) body = b.block(sel.id).type === 'table' ? tableBlock(b, sel.id) : fieldsBlock(b, sel.id);
    if (!body) { b.state.selection = null; body = settings(b); }
    return h('aside', { class: 'b-inspector cb-inspector', 'aria-label': 'מאפיינים' }, body);
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.componentBuilderInspector = { render };
})(window);
