// Process builder canvas (center column): the fixed "פרטי גירסה" group on top, then stage cards holding field cards (type tile, label, help, chips, disabled live preview), hover actions and "⋯" menus, "+ הוספת שדה", and field drag & drop within and across stages.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const ST = root.VT.structure;
  const F = root.VT.fieldTypes;
  const C = root.VT.ui.controls;
  const K = root.VT.ui.builderKit;
  const PV = root.VT.ui.builderPreview;
  const IDS = root.VT.ids;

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
   * The "מחיקה" menu entry of a TEMPLATE builder (versions only hide): asks for confirmation (permanent, irreversible) and then runs the deletion as one edit.
   * @param {Object} b builder @param {string} title dialog title @param {string} message @param {()=>void} run the structure deletion
   * @returns {Object[]} menu items to append (empty in a version or read-only builder)
   */
  function deleteItems(b, title, message, run) {
    if (b.kind !== 'template' || b.readOnly) return [];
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
    const moveTo = (index) => act('הזזת שדה', () => ST.moveFieldToStage(b.session, item.id, stage.id, index));
    const up = stepIndex(sib.all, sib.shown, item.id, -1);
    const down = stepIndex(sib.all, sib.shown, item.id, 1);
    const actions = b.readOnly ? null : h('div', { class: 'b-card-actions' },
      K.iconBtn('duplicate', 'שכפול', act('שכפול שדה', () => b.selectAfter({ kind: 'item', id: ST.duplicateField(b.session, item.id, b.ctx.user, b.ctx.now()) }))),
      K.iconBtn(d.hidden ? 'eye' : 'eye-off', d.hidden ? 'שחזור' : 'הסתרה', act('הסתרה', () => ST.setHidden(b.session, 'item', item.id, !d.hidden))),
      C.menu({ icon: 'more', title: 'פעולות נוספות' }, [
        { label: 'עריכה', icon: 'settings', onSelect: () => b.select({ kind: 'item', id: item.id }) },
        { label: 'הזז למעלה', disabled: up === null, onSelect: up === null ? () => {} : moveTo(up) },
        { label: 'הזז למטה', disabled: down === null, onSelect: down === null ? () => {} : moveTo(down) }
      ].concat(stages.filter((s) => s.id !== stage.id).length ? ['separator'] : [], stages.filter((s) => s.id !== stage.id).map((s) => ({
        label: 'העברה לשלב "' + s.def.title + '"',
        onSelect: act('העברת שדה', () => ST.moveFieldToStage(b.session, item.id, s.id, Number.MAX_SAFE_INTEGER))
      }))).concat(deleteItems(b, 'מחיקת שדה', 'למחוק לצמיתות את השדה "' + (d.label || K.typeLabel(d.type)) + '"? המחיקה סופית ואי אפשר לשחזר אותה. גירסאות שכבר נוצרו מהתבנית לא ישתנו.', () => ST.deleteField(b.session, item.id)))));
    const card = h('article', {
      class: 'b-field' + (selected ? ' is-selected' : '') + (d.hidden ? ' is-hidden' : '') + (dirty ? ' is-dirty' : '') + (F.isDisplayOnly(d.type) ? ' is-display' : '') + (invalid ? ' is-invalid' : '') + (flagged ? ' is-flagged' : ''),
      draggable: b.readOnly ? null : 'true', tabIndex: 0, dataset: { itemId: item.id }, 'aria-label': (d.label || K.typeLabel(d.type)) + ' (' + K.typeLabel(d.type) + ')',
      onKeydown: (e) => { if (e.target === card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); b.select({ kind: 'item', id: item.id }); } }
    },
    b.readOnly ? null : h('span', { class: 'b-handle', title: 'גררו כדי להזיז', 'aria-hidden': 'true' }, K.icon('drag')),
    K.typeTile(d.type),
    h('div', { class: 'b-field-main' },
      h('div', { class: 'b-field-head' },
        h('span', { class: 'b-field-label' }, d.label || '(' + K.typeLabel(d.type) + ')'),
        h('span', { class: 'b-field-type' }, K.typeLabel(d.type)),
        dirty ? h('span', { class: 'b-dirty-dot', title: 'שונה, לא נשמר', 'aria-label': 'שונה, לא נשמר' }) : null),
      d.help ? h('div', { class: 'b-field-help' }, d.help) : null,
      h('div', { class: 'b-chips' }, K.fieldChips(item, b.ctx, b.kind)),
      PV.fieldPreview(d, b.ctx)),
    actions);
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
      b.act('העברת שדה', () => ST.moveFieldToStage(b.session, drag.id, stage.id, index))();
    });
  }

  /**
   * One stage card with its field cards. The details group ("פרטי גירסה", also when it does not exist yet) is the same card without number, selection, actions or a stage inspector:
   * a fixed section with its fields and "+ הוספת שדה" (the first field creates the group).
   * @param {Object} b builder @param {Object} stage @param {number} i shown position (ignored for the details group) @param {Object[]} stages shown ordinary stages @param {{all:string[], shown:string[]}} stageSib
   * @returns {HTMLElement}
   */
  function stageCard(b, stage, i, stages, stageSib) {
    const details = IDS.isDetailsStage(stage);
    const d = stage.def;
    const sel = b.state.selection;
    const selected = sel && sel.kind === 'stage' && sel.id === stage.id;
    const dirty = b.isDirty('stage:' + stage.id) || b.isDirty('stage:' + stage.id + '.def');
    const allItems = ST.itemsOf(stage);
    const items = allItems.filter((x) => b.state.showHidden || !x.def.hidden);
    const sib = { all: allItems.map((x) => x.id), shown: items.map((x) => x.id) };
    const cards = items.map((x) => fieldCard(b, stage, x, sib, details ? [] : stages));
    const hiddenCount = allItems.length - allItems.filter((x) => !x.def.hidden).length;
    const emptyText = details ? 'אין שדות בקבוצה. השדות שיתווספו יוצגו בראש הטופס, לפני השלבים.' : b.readOnly ? 'אין שדות בשלב' : 'אין שדות בשלב. הוסיפו שדה או גררו לכאן שדה משלב אחר.';
    const body = h('div', { class: 'b-stage-body' }, cards.length ? cards : h('div', { class: 'b-stage-empty' }, emptyText));
    if (!b.readOnly) dropZone(b, stage, body, cards, sib);
    const act = b.act;
    const up = stepIndex(stageSib.all, stageSib.shown, stage.id, -1);
    const down = stepIndex(stageSib.all, stageSib.shown, stage.id, 1);
    const moveStage = (index) => act('סידור שלבים', () => ST.moveStageTo(b.session, stage.id, index));
    const actions = b.readOnly || details ? null : h('div', { class: 'b-card-actions' },
      K.iconBtn('duplicate', 'שכפול שלב', act('שכפול שלב', () => b.selectAfter({ kind: 'stage', id: ST.duplicateStage(b.session, stage.id, b.ctx.user, b.ctx.now()) }))),
      K.iconBtn(d.hidden ? 'eye' : 'eye-off', d.hidden ? 'שחזור שלב' : 'הסתרת שלב', act('הסתרת שלב', () => ST.setHidden(b.session, 'stage', stage.id, !d.hidden))),
      C.menu({ icon: 'more', title: 'פעולות שלב' }, [
        { label: 'עריכת שלב', icon: 'settings', onSelect: () => b.select({ kind: 'stage', id: stage.id }) },
        { label: 'הזז למעלה', disabled: up === null, onSelect: up === null ? () => {} : moveStage(up) },
        { label: 'הזז למטה', disabled: down === null, onSelect: down === null ? () => {} : moveStage(down) }
      ].concat(deleteItems(b, 'מחיקת שלב', 'למחוק לצמיתות את השלב "' + d.title + '" יחד עם כל ' + allItems.length + ' השדות שבו? המחיקה סופית ואי אפשר לשחזר אותה. גירסאות שכבר נוצרו מהתבנית לא ישתנו.', () => ST.deleteStage(b.session, stage.id)))));
    const head = h('header', { class: 'b-stage-head' },
      details ? null : h('span', { class: 'b-num b-num-lg' }, String(i + 1)),
      h('div', { class: 'b-stage-titles' },
        h('h3', { class: 'b-stage-title' }, d.title),
        details ? h('p', { class: 'b-stage-desc' }, 'קבוצה קבועה בראש הטופס, מחוץ לשלבים') : d.description ? h('p', { class: 'b-stage-desc' }, d.description) : null,
        h('div', { class: 'b-chips' }, K.stageChips(stage, b.ctx, b.session.working), hiddenCount && !b.state.showHidden ? C.chip(hiddenCount + ' מוסתרים', 'neutral') : null)),
      dirty ? h('span', { class: 'b-dirty-dot', title: 'שונה, לא נשמר', 'aria-label': 'שונה, לא נשמר' }) : null,
      actions);
    if (!details) head.addEventListener('click', (e) => { if (!fromControl(e, head)) b.select({ kind: 'stage', id: stage.id }); });
    const el = h('section', {
      class: 'b-stage' + (details ? ' b-stage-details' : '') + (selected ? ' is-selected' : '') + (d.hidden ? ' is-hidden' : '') + (dirty ? ' is-dirty' : ''), dataset: { stageId: stage.id },
      'aria-label': details ? d.title : 'שלב ' + (i + 1) + ': ' + d.title
    }, head, body,
    b.readOnly ? null : h('footer', { class: 'b-stage-foot' }, h('button', { type: 'button', class: 'btn btn-ghost b-add-field', 'data-tour': details ? null : 'field-add', onClick: () => b.addField(stage.id) }, '+ הוספת שדה')));
    b.stageEls[stage.id] = el;
    return el;
  }

  /** @param {Object} b builder @returns {Object|null} the details group to draw: the stored one, or (editing, nothing added yet) an unsaved stand-in; null when there is nothing to show */
  function detailsOf(b) {
    const stored = ST.detailsStageOf(b.session.working);
    if (stored) return stored.def.hidden && !b.state.showHidden ? null : b.readOnly && !ST.itemsOf(stored).some((x) => b.state.showHidden || !x.def.hidden) ? null : stored;
    return b.readOnly ? null : { id: IDS.DETAILS_STAGE_ID, def: { title: ST.DETAILS_TITLE, order: 0, kind: 'details', hidden: false, dependsOn: [] }, items: [] };
  }

  /**
   * @param {Object} b builder @returns {HTMLElement} the canvas: the details group, then every shown ordinary stage
   */
  function render(b) {
    const all = ST.regularStagesOf(b.session.working);
    const stages = all.filter((s) => b.state.showHidden || !s.def.hidden);
    const stageSib = { all: all.map((s) => s.id), shown: stages.map((s) => s.id) };
    const details = detailsOf(b);
    b.stageEls = {};
    return h('div', { class: 'b-canvas' },
      details ? stageCard(b, details, 0, stages, stageSib) : null,
      stages.length ? stages.map((s, i) => stageCard(b, s, i, stages, stageSib))
        : C.emptyState({ icon: 'templates', title: 'אין עדיין שלבים', text: 'תהליך בנוי משלבים, ובכל שלב שדות למילוי. התחילו בהוספת השלב הראשון.',
          action: b.readOnly ? null : h('button', { type: 'button', class: 'btn btn-primary', 'data-tour': 'stage-add', onClick: () => b.select({ kind: 'new-stage' }) }, '+ שלב ראשון') }));
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.builderCanvas = { render };
})(window);
