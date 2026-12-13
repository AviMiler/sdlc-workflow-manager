// Process builder outline (right column): the numbered stage list with title, field count, state/hidden/unsaved marks; click selects and scrolls, drag reorders stages (a field dropped on a stage moves there), "+ שלב".
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const ST = root.VT.structure;
  const CMP = root.VT.compute;
  const K = root.VT.ui.builderKit;

  const STATE_TEXT = { not_started: 'לא התחיל', in_progress: 'בתהליך', blocked: 'חסום', done: 'הושלם', hidden: 'מוסתר' };

  /** @param {number} n @returns {string} "שדה אחד" / "n שדות" */
  const fieldsText = (n) => (n === 1 ? 'שדה אחד' : n + ' שדות');

  /**
   * One outline row. Dragging it reorders stages (handled by the list); a field dragged over it can be dropped to move it to this stage's end.
   * @param {Object} b builder (see structureEditor.js) @param {Object} stage @param {number} i shown position @returns {HTMLLIElement}
   */
  function row(b, stage, i) {
    const d = stage.def;
    const shown = ST.itemsOf(stage).filter((x) => !x.def.hidden).length;
    const sel = b.state.selection;
    const selected = sel && (sel.kind === 'stage' && sel.id === stage.id || sel.kind === 'new-item' && sel.stageId === stage.id);
    const dirty = b.isDirty('stage:' + stage.id) || b.isDirty('stage:' + stage.id + '.def');
    const bad = K.invalidCount(b.session.working, stage.id);
    const state = b.kind === 'version' ? CMP.stageState(stage) : null;
    const li = h('li', {
      class: 'b-outline-item' + (selected ? ' is-selected' : '') + (d.hidden ? ' is-hidden' : '') + (dirty ? ' is-dirty' : '') + (bad ? ' is-invalid' : ''),
      draggable: b.readOnly ? null : 'true', dataset: { stageId: stage.id }
    },
    h('button', { type: 'button', class: 'b-outline-btn', 'aria-current': selected ? 'true' : null, onClick: () => { b.select({ kind: 'stage', id: stage.id }); b.reveal(stage.id); } },
      h('span', { class: 'b-num' }, String(i + 1)),
      h('span', { class: 'b-outline-text' },
        h('span', { class: 'b-outline-title' }, d.title),
        h('span', { class: 'b-outline-count' }, fieldsText(shown), d.hidden ? ' · מוסתר' : '', bad ? h('span', { class: 'b-outline-invalid' }, ' · ' + bad + ' ללא מבצעים') : null)),
      state ? h('span', { class: 'b-state b-state-' + state, title: STATE_TEXT[state] || state, 'aria-label': 'מצב: ' + (STATE_TEXT[state] || state) }) : null,
      dirty ? h('span', { class: 'b-dirty-dot', title: 'שונה, לא נשמר', 'aria-label': 'שונה, לא נשמר' }) : null));
    if (b.readOnly) return li;
    li.addEventListener('dragstart', (e) => {
      b.state.drag = { kind: 'stage', id: stage.id };
      if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', 'stage:' + stage.id); }
      li.className += ' is-dragging';
    });
    li.addEventListener('dragend', () => { if (!b.state.drag) return; b.state.drag = null; K.clearDrop(); b.refresh(); });
    li.addEventListener('dragover', (e) => {
      if (!b.state.drag || b.state.drag.kind !== 'item' || !ST.canMoveField(b.session.working, b.state.drag.id, stage.id)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      li.className = li.className.replace(/ is-drop-target/g, '') + ' is-drop-target';
    });
    li.addEventListener('dragleave', () => { li.className = li.className.replace(/ is-drop-target/g, ''); });
    li.addEventListener('drop', (e) => {
      const drag = b.state.drag;
      if (!drag || drag.kind !== 'item' || !ST.canMoveField(b.session.working, drag.id, stage.id)) return;
      e.preventDefault();
      b.state.drag = null;
      b.act('העברת שדה', () => ST.moveFieldToStage(b.session, drag.id, stage.id, Number.MAX_SAFE_INTEGER))();
    });
    return li;
  }

  /**
   * @param {Object} b builder @returns {HTMLElement} the outline panel
   */
  function render(b) {
    const all = ST.stagesOf(b.session.working);
    const stages = all.filter((s) => b.state.showHidden || !s.def.hidden);
    const rows = stages.map((s, i) => row(b, s, i));
    const list = h('ol', { class: 'b-outline-list', 'aria-label': 'שלבי התהליך' }, rows);
    if (!b.readOnly) {
      list.addEventListener('dragover', (e) => {
        if (!b.state.drag || b.state.drag.kind !== 'stage') return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
        const slot = K.dropSlot(rows, e.clientY);
        K.showDrop(list, rows[slot] || null, 'li');
      });
      list.addEventListener('drop', (e) => {
        const drag = b.state.drag;
        if (!drag || drag.kind !== 'stage') return;
        e.preventDefault();
        const slot = K.dropSlot(rows, e.clientY);
        b.state.drag = null;
        K.clearDrop();
        const index = K.slotToIndex(all.map((s) => s.id), stages.map((s) => s.id), slot, drag.id);
        b.act('סידור שלבים', () => ST.moveStageTo(b.session, drag.id, index))();
      });
    }
    return h('aside', { class: 'b-outline', 'aria-label': 'מתאר התהליך' },
      h('div', { class: 'b-panel-head' }, h('span', { class: 'b-panel-title' }, 'שלבים'), h('span', { class: 'b-panel-count' }, String(stages.length))),
      stages.length ? list : h('p', { class: 'muted b-outline-empty' }, 'אין עדיין שלבים'),
      b.readOnly ? null : h('button', { type: 'button', class: 'btn btn-secondary b-add-stage', 'data-tour': 'stage-add', onClick: () => b.select({ kind: 'new-stage' }) }, '+ שלב'));
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.builderOutline = { render };
})(window);
