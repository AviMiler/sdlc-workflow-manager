// Process builder canvas (center column): stage cards holding field cards (type tile, label, help, chips, disabled live preview), hover actions and "⋯" menus, "+ הוספת שדה", and field drag & drop within and across stages.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const ST = root.VT.structure;
  const F = root.VT.fieldTypes;
  const C = root.VT.ui.controls;
  const K = root.VT.ui.builderKit;
  const PV = root.VT.ui.builderPreview;

  /** True when a click started on a control inside a card (it must not also select the card). */
  function fromControl(e, card) {
    const t = e && e.target;
    return !!(t && t !== card && typeof t.closest === 'function' && t.closest('button, a, input, select, textarea, label, .menu-wrap'));
  }

  /**
   * Up/down among the shown siblings (hidden ones skipped), as a target index among all siblings.
   * @param {string[]} allIds @param {string[]} shownIds @param {string} id @param {-1|1} dir @returns {number|null} null at the edge
   */
  function stepIndex(allIds, shownIds, id, dir) {
    const k = shownIds.indexOf(id);
    if (k === -1 || k + dir < 0 || k + dir >= shownIds.length) return null;
    return K.slotToIndex(allIds, shownIds, dir < 0 ? k - 1 : k + 2, id);
  }

  /**
   * The "מחיקה" menu entry of a builder: asks for confirmation (permanent, irreversible) and then runs the deletion as one edit.
   * @param {Object} b builder @param {string} title dialog title @param {string} message @param {(session:Object)=>void} run the structure deletion
   * @returns {Object[]} menu items to append (empty in a read-only builder)
   */
  function deleteItems(b, title, message, run) {
    if (b.readOnly) return [];
    const onSelect = () => root.VT.ui.modal.confirm(title, message, { okLabel: 'מחיקה', cancelLabel: 'ביטול', danger: true })
      .then((ok) => { if (ok) b.act(title, run)(); })
      .catch((e) => root.VT.ui.toast.reportError(title, e));
    return ['separator', { label: 'מחיקה', icon: 'x',danger: true, onSelect }];
  }

  /**
   * One field card.
   * @param {Object} b builder @param {Object} stage @param {Object} item @param {{all:string[], shown:string[]}} sib sibling ids @param {Object[]} stages shown stages
   * @returns {HTMLElement}
   */
  function fieldCard(b, stage, item, sib, stages) {
    const d = item.def;
    const sel = b.state.selection;
    const selected = sel && sel.kind === 'item' && sel.id === item.id;
    const dirty = b.isDirty('item:' + item.id) || b.isDirty('item:' + item.id + '.def') || b.isDirty('item:' + item.id + '.access');
    const invalid = K.isInvalid(item);
    const flagged = invalid && (b.state.invalid || []).indexOf(item.id) !== -1;
    const act = b.act;
    const moveTo = (index) => act('הזזת שדה', (s) => ST.moveFieldToStage(s, item.id, stage.id, index));
    const up = stepIndex(sib.all, sib.shown, item.id, -1);
    const down = stepIndex(sib.all, sib.shown, item.id, 1);
    const actions = b.readOnly ? null : h('div', { class: 'b-card-actions' },
      K.iconBtn('duplicate', 'שכפול', act('שכפול שדה', (s) => ST.duplicateField(s, item.id, b.ctx.user, b.ctx.now()), (id) => b.selectAfter({ kind: 'item', id }))),
      K.iconBtn(d.hidden ? 'eye' : 'eye-off', d.hidden ? 'שחזור' : 'הסתרה', act('הסתרה', (s) => ST.setHidden(s, 'item', item.id, !d.hidden))),
      C.menu({ icon: 'more', title: 'פעולות נוספות' }, [
        { label: 'עריכה', icon: 'settings', onSelect: () => b.select({ kind: 'item', id: item.id }) },
        { label: 'הזז למעלה', disabled: up === null, onSelect: up === null ? () => {} : moveTo(up) },
        { label: 'הזז למטה', disabled: down === null, onSelect: down === null ? () => {} : moveTo(down) }
      ].concat(stages.filter((s) => s.id !== stage.id).length ? ['separator'] : [], stages.filter((s) => s.id !== stage.id).map((target) => ({
        label: 'העברה לשלב "' + target.def.title + '"',
        onSelect: act('העברת שדה', (s) => ST.moveFieldToStage(s, item.id, target.id, Number.MAX_SAFE_INTEGER))
      }))).concat(deleteItems(b, 'מחיקת שדה', 'למחוק לצמיתות את השדה "' + (d.label || K.typeLabel(d.type)) + '"? המחיקה סופית ואי אפשר לשחזר אותה. ' + (b.kind === 'template' ? 'גירסאות שכבר נוצרו מהתבנית לא ישתנו.' : 'הערך שמולא בשדה נמחק איתו.'), (s) => ST.deleteField(s, item.id)))));
    const card = h('article', {
      class: 'b-field' + (selected ? ' is-selected' : '') + (d.hidden ? ' is-hidden' : '') + (dirty ? ' is-dirty' : '') + (F.isDisplayOnly(d.type) ? ' is-display' : '') + (invalid ? ' is-invalid' : '') + (flagged ? ' is-flagged' : ''),
      draggable: b.readOnly ? null : 'true', tabIndex: 0, dataset: { itemId: item.id }, 'aria-label': (d.label || K.typeLabel(d.type)) + ' (' + K.typeLabel(d.type) + ')',
      onKeydown: (e) => { if (e.target === card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); b.select({ kind: 'item', id: item.id }); } }
    },
    b.readOnly ? null : h('span', { class: 'b-handle', title: 'גררו כדי להזיז', 'aria-hidden': 'true' }, K.icon('drag')),
    K.typeTile(d.type),
    h('div', { class: 'b-field-main' },
      h('div', { class: 'b-field-head' },
        h('span', { class: 'b-field-label', title: d.label || null }, d.label || '(' + K.typeLabel(d.type) + ')'),
        h('span', { class: 'b-field-type', title: K.typeLabel(d.type) }, K.typeLabel(d.type)),
        dirty ? h('span', { class: 'b-dirty-dot', title: 'שונה, לא נשמר', 'aria-label': 'שונה, לא נשמר' }) : null,
        actions),
      d.help ? h('div', { class: 'b-field-help' }, d.help) : null,
      h('div', { class: 'b-chips' }, K.fieldChips(item, b.ctx, b.kind)),
      PV.fieldPreview(d, b.ctx, { access: item.access })));
    card.addEventListener('click', (e) => { if (!fromControl(e, card)) b.select({ kind: 'item', id: item.id }); });
    if (!b.readOnly) {
      card.addEventListener('dragstart', (e) => {
        b.state.drag = { kind: 'item', id: item.id };
        if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', 'item:' + item.id); }
        card.className += ' is-dragging';
      });
      card.addEventListener('dragend', () => { if (!b.state.drag) return; b.state.drag = null; K.clearDrop(); b.refresh(); });
    }
    return card;
  }

  /** Wires a stage body as a drop zone for field cards: shows the indicator and moves the dragged field to the slot. */
  function dropZone(b, stage, body, cards, sib) {
    body.addEventListener('dragover', (e) => {
      if (!b.state.drag || b.state.drag.kind !== 'item' || !ST.canMoveField(b.session.working, b.state.drag.id, stage.id)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      const slot = K.dropSlot(cards, e.clientY);
      K.showDrop(body, cards[slot] || null);
    });
    body.addEventListener('dragleave', (e) => { if (!e.relatedTarget || (typeof body.contains === 'function' && !body.contains(e.relatedTarget))) K.clearDrop(); });
    body.addEventListener('drop', (e) => {
      const drag = b.state.drag;
      if (!drag || drag.kind !== 'item' || !ST.canMoveField(b.session.working, drag.id, stage.id)) return;
      e.preventDefault();
      const slot = K.dropSlot(cards, e.clientY);
      b.state.drag = null;
      K.clearDrop();
      const index = K.slotToIndex(sib.all, sib.shown, slot, drag.id);
      b.act('העברת שדה', (s) => ST.moveFieldToStage(s, drag.id, stage.id, index))();
    });
  }

  /**
   * One stage card with its field cards.
   * @param {Object} b builder @param {Object} stage @param {number} i shown position @param {Object[]} stages shown stages @param {{all:string[], shown:string[]}} stageSib
   * @returns {HTMLElement}
   */
  function stageCard(b, stage, i, stages, stageSib) {
    const d = stage.def;
    const sel = b.state.selection;
    const selected = sel && sel.kind === 'stage' && sel.id === stage.id;
    const dirty = b.isDirty('stage:' + stage.id) || b.isDirty('stage:' + stage.id + '.def');
    const allItems = ST.itemsOf(stage);
    const items = allItems.filter((x) => b.state.showHidden || !x.def.hidden);
    const sib = { all: allItems.map((x) => x.id), shown: items.map((x) => x.id) };
    const cards = items.map((x) => fieldCard(b, stage, x, sib, stages));
    const hiddenCount = allItems.length - allItems.filter((x) => !x.def.hidden).length;
    const emptyText = b.readOnly ? 'אין שדות בשלב' : 'אין שדות בשלב. הוסיפו שדה או גררו לכאן שדה משלב אחר.';
    const body = h('div', { class: 'b-stage-body' }, cards.length ? cards : h('div', { class: 'b-stage-empty' }, emptyText));
    if (!b.readOnly) dropZone(b, stage, body, cards, sib);
    const act = b.act;
    const up = stepIndex(stageSib.all, stageSib.shown, stage.id, -1);
    const down = stepIndex(stageSib.all, stageSib.shown, stage.id, 1);
    const moveStage = (index) => act('סידור שלבים', (s) => ST.moveStageTo(s, stage.id, index));
    const actions = b.readOnly ? null : h('div', { class: 'b-card-actions' },
      K.iconBtn('duplicate', 'שכפול שלב', act('שכפול שלב', (s) => ST.duplicateStage(s, stage.id, b.ctx.user, b.ctx.now()), (id) => b.selectAfter({ kind: 'stage', id }))),
      K.iconBtn(d.hidden ? 'eye' : 'eye-off', d.hidden ? 'שחזור שלב' : 'הסתרת שלב', act('הסתרת שלב', (s) => ST.setHidden(s, 'stage', stage.id, !d.hidden))),
      C.menu({ icon: 'more', title: 'פעולות שלב' }, [
        { label: 'עריכת שלב', icon: 'settings', onSelect: () => b.select({ kind: 'stage', id: stage.id }) },
        { label: 'הזז למעלה', disabled: up === null, onSelect: up === null ? () => {} : moveStage(up) },
        { label: 'הזז למטה', disabled: down === null, onSelect: down === null ? () => {} : moveStage(down) }
      ].concat(deleteItems(b, 'מחיקת שלב', 'למחוק לצמיתות את השלב "' + d.title + '" יחד עם כל ' + allItems.length + ' השדות שבו? המחיקה סופית ואי אפשר לשחזר אותה. ' + (b.kind === 'template' ? 'גירסאות שכבר נוצרו מהתבנית לא ישתנו.' : 'הערכים שמולאו בשדות נמחקים איתם.'), (s) => ST.deleteStage(s, stage.id)))));
    const head = h('header', { class: 'b-stage-head' },
      h('span', { class: 'b-num b-num-lg' }, String(i + 1)),
      h('div', { class: 'b-stage-titles' },
        h('h3', { class: 'b-stage-title' }, d.title),
        d.description ? h('p', { class: 'b-stage-desc' }, d.description) : null,
        h('div', { class: 'b-chips' }, K.stageChips(stage, b.ctx, b.session.working), hiddenCount && !b.state.showHidden ? C.chip(hiddenCount + ' מוסתרים', 'neutral') : null)),
      dirty ? h('span', { class: 'b-dirty-dot', title: 'שונה, לא נשמר', 'aria-label': 'שונה, לא נשמר' }) : null,
      actions);
    head.addEventListener('click', (e) => { if (!fromControl(e, head)) b.select({ kind: 'stage', id: stage.id }); });
    const el = h('section', {
      class: 'b-stage' + (selected ? ' is-selected' : '') + (d.hidden ? ' is-hidden' : '') + (dirty ? ' is-dirty' : ''), dataset: { stageId: stage.id },
      'aria-label': 'שלב ' + (i + 1) + ': ' + d.title
    }, head, body,
    b.readOnly ? null : h('footer', { class: 'b-stage-foot' }, h('button', { type: 'button', class: 'btn btn-ghost b-add-field', 'data-tour': 'field-add', onClick: () => b.addField(stage.id) }, '+ הוספת שדה')));
    b.stageEls[stage.id] = el;
    return el;
  }

  /**
   * @param {Object} b builder @returns {HTMLElement} the canvas: every shown stage
   */
  function render(b) {
    const all = ST.stagesOf(b.session.working);
    const stages = all.filter((s) => b.state.showHidden || !s.def.hidden);
    const stageSib = { all: all.map((s) => s.id), shown: stages.map((s) => s.id) };
    b.stageEls = {};
    return h('div', { class: 'b-canvas' },
      stages.length ? stages.map((s, i) => stageCard(b, s, i, stages, stageSib))
        : C.emptyState({ icon: 'templates', title: 'אין עדיין שלבים', text: 'תהליך בנוי משלבים, ובכל שלב שדות למילוי. התחילו בהוספת השלב הראשון.',
          action: b.readOnly ? null : h('button', { type: 'button', class: 'btn btn-primary', 'data-tour': 'stage-add', onClick: () => b.select({ kind: 'new-stage' }) }, '+ שלב ראשון') }));
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.builderCanvas = { render };
})(window);
