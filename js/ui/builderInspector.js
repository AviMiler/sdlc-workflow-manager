// Process builder inspector (left, sticky): shows the field inspector, the stage inspector (title, description, owner role, stage dependencies; add or edit), or with nothing selected the process settings (host extras, enforcement rules) and summary stats.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const E = root.VT.elements;
  const P = root.VT.paths;
  const F = root.VT.fieldTypes;
  const ST = root.VT.structure;
  const C = root.VT.ui.controls;
  const K = root.VT.ui.builderKit;
  const IDS = root.VT.ids;

  /** @typedef {{title:string, description:string, responsible:string[], dependsOn:Object[]}} StageDraft responsible = position ids (template builder) */

  /**
   * @param {Object} b builder @param {Object|null} sel selection
   * @returns {Object|null} the draft the inspector edits for `sel` (null: nothing to edit, or the stage/field no longer exists)
   */
  function makeDraft(b, sel) {
    if (!sel) return null;
    if (sel.kind === 'new-item' && !P.findStage(b.session.working, sel.stageId) && sel.stageId !== IDS.DETAILS_STAGE_ID) return null; // the details group is created by its first field
    if (sel.kind === 'item' || sel.kind === 'new-item') return root.VT.ui.builderFieldInspector.makeDraft(b, sel);
    if (sel.kind === 'new-stage') return { title: '', description: '', responsible: [], dependsOn: [] };
    const stage = P.findStage(b.session.working, sel.id);
    if (!stage) return null;
    const def = E.contentOf(stage.def);
    return { title: def.title || '', description: def.description || '', responsible: root.VT.accessLists.accessOf(stage).responsible.filter((e) => e.kind === 'position').map((e) => e.id), dependsOn: E.deepClone(def.dependsOn || []) };
  }

  /** Stage add/edit panel. */
  function stagePanel(b) {
    const sel = b.state.selection;
    const adding = sel.kind === 'new-stage';
    const d = b.state.draft;
    const errorBox = h('div', { class: 'form-error', role: 'alert', hidden: true });
    function apply() {
      if (!d.title.trim()) { errorBox.textContent = 'יש להזין שם לשלב'; errorBox.hidden = false; return; }
      const props = { title: d.title.trim(), description: d.description, dependsOn: d.dependsOn };
      const rows = d.responsible.map((id) => ({ kind: 'position', id }));
      if (adding) {
        if (b.kind === 'template' && rows.length) props.access = { responsible: rows };
        b.commit({ kind: 'stage', id: ST.addStage(b.session, props, b.ctx.user, b.ctx.now()) });
      } else {
        ST.patchDef(b.session, 'stage', sel.id, props);
        if (b.kind === 'template') {
          const now = root.VT.accessLists.accessOf(P.findStage(b.session.working, sel.id)).responsible.filter((e) => e.kind === 'position').map((e) => ({ kind: e.kind, id: e.id }));
          if (!E.contentEquals(now, rows)) b.session.set('stage:' + sel.id + '.access', { responsible: rows });
        }
        b.commit(sel);
      }
    }
    const stale = b.state.stale ? h('div', { class: 'banner banner-warn b-stale', role: 'alert' }, 'השלב עודכן בינתיים על ידי אחר — בדקו לפני החלה. ',
      h('button', { type: 'button', class: 'btn btn-small', onClick: () => b.reload() }, 'טען מחדש')) : null;
    const stage = adding ? null : P.findStage(b.session.working, sel.id);
    const count = stage ? ST.itemsOf(stage).filter((i) => !i.def.hidden).length : 0;
    return h('div', { class: 'b-inspector-inner' },
      h('div', { class: 'b-inspector-head' },
        h('span', { class: 'icon-tile icon-tile-lg', 'aria-hidden': 'true' }, K.icon('templates')),
        h('div', { class: 'b-inspector-titles' }, h('h3', null, adding ? 'שלב חדש' : d.title || stage.def.title), h('span', { class: 'muted' }, adding ? 'הגדרת שלב בתהליך' : 'שלב · ' + (count === 1 ? 'שדה אחד' : count + ' שדות'))),
        K.iconBtn('close', 'סגירת הפאנל', () => b.cancel())),
      stale,
      h(b.readOnly ? 'fieldset' : 'div', { class: 'b-inspector-form', disabled: b.readOnly ? true : null },
        C.row('שם השלב', C.text(d.title, (v) => { d.title = v; }, { placeholder: 'למשל: בדיקות QA' })),
        C.row('תיאור', C.textarea(d.description, (v) => { d.description = v; }, { rows: '2' })),
        b.kind === 'template'
          ? C.row('תפקידים אחראים', root.VT.ui.accessChips.positionChecks(b.ctx, d.responsible), 'אחראים על השלב (תצוגה בלבד, אינם קובעים מי ממלא)')
          : C.row('אחראים', root.VT.ui.accessChips.chips(b.ctx, stage ? root.VT.accessLists.accessOf(stage).responsible : [], { readOnly: true, emptyText: 'לא הוגדרו אחראים' }), 'מנוהל בטאב "אחריות וחברים"'),
        root.VT.ui.depsEditor.render({
          candidates: ST.stageCandidates(b.session.working, adding ? '__new__' : sel.id), deps: d.dependsOn, key: 'stageId', title: 'תלות בשלבים קודמים',
          onChange: (deps) => { d.dependsOn = deps; }
        })),
      errorBox,
      b.readOnly ? null : h('div', { class: 'b-inspector-foot' },
        h('button', { type: 'button', class: 'btn btn-primary', onClick: apply }, adding ? 'הוספה' : 'החל'),
        h('button', { type: 'button', class: 'btn btn-ghost', onClick: () => b.cancel() }, 'ביטול')));
  }

  /** @param {Object} doc @returns {{label:string, value:number}[]} summary numbers of the process (visible stages and fields; the details group counts its fields but is not a stage) */
  function stats(doc) {
    const stages = ST.regularStagesOf(doc).filter((s) => !s.def.hidden);
    const items = ST.stagesOf(doc).filter((s) => !s.def.hidden).reduce((all, s) => all.concat(ST.itemsOf(s).filter((i) => !i.def.hidden)), []);
    const hidden = ST.stagesOf(doc).reduce((n, s) => n + (s.def.hidden ? 1 : 0) + ST.itemsOf(s).filter((i) => i.def.hidden).length, 0);
    return [
      { label: 'שלבים', value: stages.length },
      { label: 'שדות', value: items.filter((i) => !F.isDisplayOnly(i.def.type)).length },
      { label: 'חובה חוסמת', value: items.filter((i) => !F.isDisplayOnly(i.def.type) && i.def.requirement === 'block').length },
      { label: 'תלויות', value: items.reduce((n, i) => n + (i.def.dependsOn || []).length, 0) + stages.reduce((n, s) => n + (s.def.dependsOn || []).length, 0) },
      { label: 'מוסתרים', value: hidden }
    ];
  }

  /** Nothing selected: process settings (host extras such as template details, then enforcement rules) and summary stats. */
  function processPanel(b) {
    return h('div', { class: 'b-inspector-inner' },
      h('div', { class: 'b-inspector-head' },
        h('span', { class: 'icon-tile icon-tile-lg', 'aria-hidden': 'true' }, K.icon('settings')),
        h('div', { class: 'b-inspector-titles' }, h('h3', null, 'הגדרות תהליך'), h('span', { class: 'muted' }, 'בחרו שלב או שדה כדי לערוך אותו כאן'))),
      h('dl', { class: 'b-stats' }, stats(b.session.working).map((s) => h('div', { class: 'b-stat' }, h('dt', null, s.label), h('dd', { class: 'tabular' }, String(s.value))))),
      b.processExtras ? h('section', { class: 'b-inspector-section' }, b.processExtras(b.notify)) : null,
      h('section', { class: 'b-inspector-section' }, root.VT.ui.rulesEditor.render({ session: b.session, readOnly: b.rulesReadOnly, onChange: b.notify })));
  }

  /**
   * @param {Object} b builder @returns {HTMLElement} the inspector panel for the current selection
   */
  function render(b) {
    const sel = b.state.selection;
    let body;
    if (sel && b.state.draft && (sel.kind === 'item' || sel.kind === 'new-item')) body = root.VT.ui.builderFieldInspector.render(b);
    else if (sel && b.state.draft) body = stagePanel(b);
    else body = processPanel(b);
    return h('aside', { class: 'b-inspector', 'aria-label': 'פאנל מאפיינים' }, body);
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.builderInspector = { makeDraft, render };
})(window);
