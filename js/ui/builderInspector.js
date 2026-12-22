// Process builder inspector (left, sticky): shows the field inspector, the stage inspector (title, description, the read-only positions of its fields, stage dependencies; add or edit), or with nothing selected the process settings (host extras, enforcement rules, and in a template the separate risk rule card and the "רכיבים" card) and summary stats.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const E = root.VT.elements;
  const P = root.VT.paths;
  const F = root.VT.fieldTypes;
  const ST = root.VT.structure;
  const C = root.VT.ui.controls;
  const K = root.VT.ui.builderKit;

  /** @typedef {{title:string, description:string, dependsOn:Object[]}} StageDraft a stage has no list of its own: the positions shown on it come from its fields */

  /**
   * @param {Object} b builder @param {Object|null} sel selection
   * @returns {Object|null} the draft the inspector edits for `sel` (null: nothing to edit, or the stage/field no longer exists)
   */
  function makeDraft(b, sel) {
    if (!sel) return null;
    if (sel.kind === 'new-item' && !P.findStage(b.session.working, sel.stageId)) return null;
    if (sel.kind === 'item' || sel.kind === 'new-item') return root.VT.ui.builderFieldInspector.makeDraft(b, sel);
    if (sel.kind === 'new-stage') return { title: '', description: '', dependsOn: [] };
    const stage = P.findStage(b.session.working, sel.id);
    if (!stage) return null;
    const def = E.contentOf(stage.def);
    return { title: def.title || '', description: def.description || '', dependsOn: E.deepClone(def.dependsOn || []) };
  }

  /** Stage add/edit panel. */
  function stagePanel(b) {
    const sel = b.state.selection;
    const adding = sel.kind === 'new-stage';
    const d = b.state.draft;
    const errorBox = h('div', { class: 'form-error', role: 'alert', hidden: true });
    const propsOf = () => ({ title: d.title.trim(), description: d.description, dependsOn: d.dependsOn });
    const titleError = () => (d.title.trim() ? '' : 'יש להזין שם לשלב');
    /** "הוספה" (new stage only). */
    function add() {
      const err = titleError();
      errorBox.textContent = err; errorBox.hidden = !err;
      if (err) return;
      b.commit({ kind: 'stage', id: ST.addStage(b.session, propsOf(), b.ctx.user, b.ctx.now()) });
    }
    /** Existing stage: every valid edit goes into the session at once; an empty title keeps the last valid one and shows the message. */
    let applied = JSON.stringify(d);
    const autoApply = () => {
      const err = titleError();
      errorBox.textContent = err; errorBox.hidden = !err;
      if (err) { b.state.pending = true; return; }
      const now = JSON.stringify(d);
      if (now === applied && !b.state.pending) return;
      const why = b.refusal((s) => applyExisting(b, sel, d, s));
      if (why) { errorBox.textContent = why; errorBox.hidden = false; b.state.pending = true; return; }
      applyExisting(b, sel, d);
      applied = now;
      b.applied();
    };
    const stale = b.state.stale ? h('div', { class: 'banner banner-warn b-stale', role: 'alert' }, 'השלב עודכן בינתיים על ידי אחר — בדקו לפני המשך עריכה. ',
      h('button', { type: 'button', class: 'btn btn-small', onClick: () => b.reload() }, 'טען מחדש')) : null;
    const stage = adding ? null : P.findStage(b.session.working, sel.id);
    const count = stage ? ST.itemsOf(stage).filter((i) => !i.def.hidden).length : 0;
    const positions = stage ? root.VT.team.stagePositions(stage) : [];
    const form = h(b.readOnly ? 'fieldset' : 'div', { class: 'b-inspector-form', disabled: b.readOnly ? true : null },
      C.row('שם השלב', C.text(d.title, (v) => { d.title = v; }, { placeholder: 'למשל: בדיקות QA', 'data-tour': 'stage-title' })),
      C.row('תיאור', C.textarea(d.description, (v) => { d.description = v; }, { rows: '2' })),
      stage ? C.row('תפקידים בשלב', h('span', { class: 'chip-group', role: 'group' }, positions.length ? positions.map((p) => C.chip(root.VT.settings.roleName(b.ctx.settings, p), 'info')) : h('span', { class: 'muted' }, 'אין תפקידים בשדות השלב')), 'נגזר מהשדות של השלב. משנים אותם בכל שדה') : null,
      root.VT.ui.depsEditor.render({
        candidates: ST.stageCandidates(b.session.working, adding ? '__new__' : sel.id), deps: d.dependsOn, key: 'stageId', title: 'תלות בשלבים קודמים',
        onChange: (deps) => { d.dependsOn = deps; }
      }));
    if (!adding && !b.readOnly) { // edits of an existing stage reach the session as they are made (input/change/click events bubble from the controls)
      form.addEventListener('input', autoApply);
      form.addEventListener('change', autoApply);
      form.addEventListener('click', autoApply);
    }
    if (adding && !b.readOnly) { root.VT.ui.modal.enterSubmits(form, add); setTimeout(() => root.VT.ui.modal.focusFirst(form), 0); }
    return h('div', { class: 'b-inspector-inner' },
      h('div', { class: 'b-inspector-head' },
        h('span', { class: 'icon-tile icon-tile-lg', 'aria-hidden': 'true' }, K.icon('templates')),
        h('div', { class: 'b-inspector-titles' }, h('h3', null, adding ? 'שלב חדש' : d.title || stage.def.title), h('span', { class: 'muted' }, adding ? 'הגדרת שלב בתהליך' : 'שלב · ' + (count === 1 ? 'שדה אחד' : count + ' שדות'))),
        K.iconBtn('close', 'סגירת הפאנל', () => b.cancel())),
      stale,
      form,
      errorBox,
      b.readOnly ? null : h('div', { class: 'b-inspector-foot' },
        adding ? h('button', { type: 'button', class: 'btn btn-primary', 'data-tour': 'stage-apply', onClick: add }, 'הוספה') : null,
        h('button', { type: 'button', class: adding ? 'btn btn-ghost' : 'btn', onClick: () => (adding ? b.cancel() : b.revert()) }, 'ביטול'),
        adding ? null : h('span', { class: 'muted b-inspector-hint' }, 'השינויים נשמרים בסשן מיד. "ביטול" מחזיר את השלב למצבו בפתיחה.')));
  }

  /** @param {Object} b builder @param {{kind:'stage'|'item', id:string}} sel @returns {{def:Object, access?:Object}} the stored contents of the stage/field as they are now (for "ביטול") */
  function snapshot(b, sel) {
    if (sel.kind === 'item') {
      const item = P.findItem(b.session.working, sel.id).item;
      return { def: E.deepClone(E.contentOf(item.def)), access: item.access ? E.deepClone(E.contentOf(item.access)) : null };
    }
    return { def: E.deepClone(E.contentOf(P.findStage(b.session.working, sel.id).def)) };
  }

  /** Puts a snapshot back (an element equal to its saved one stops being dirty). `session` = a trial copy, when only checking. */
  function restore(b, sel, snap, session = b.session) {
    const prefix = (sel.kind === 'item' ? 'item:' : 'stage:') + sel.id;
    session.set(prefix + '.def', E.deepClone(snap.def));
    if (snap.access) session.set(prefix + '.access', E.deepClone(snap.access));
  }

  /**
   * Writes a (valid) draft of an EXISTING stage or field into the session.
   * @param {Object} b builder @param {{kind:'stage'|'item', id:string}} sel @param {Object} d draft @param {Object} [session] a trial copy, when only checking
   */
  function applyExisting(b, sel, d, session = b.session) {
    if (sel.kind === 'item') { root.VT.ui.builderFieldInspector.applyExisting(b, sel, d, session); return; }
    ST.patchDef(session, 'stage', sel.id, { title: d.title.trim(), description: d.description, dependsOn: d.dependsOn });
  }

  /** @param {Object} doc @returns {{label:string, value:number}[]} summary numbers of the process (visible stages and fields) */
  function stats(doc) {
    const stages = ST.stagesOf(doc).filter((s) => !s.def.hidden);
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

  /** Nothing selected: process settings (host extras such as template details, then enforcement rules, then (template only) the risk rule card) and summary stats. */
  function processPanel(b) {
    return h('div', { class: 'b-inspector-inner' },
      h('div', { class: 'b-inspector-head' },
        h('span', { class: 'icon-tile icon-tile-lg', 'aria-hidden': 'true' }, K.icon('settings')),
        h('div', { class: 'b-inspector-titles' }, h('h3', null, 'הגדרות תהליך'), h('span', { class: 'muted' }, 'בחרו שלב או שדה כדי לערוך אותו כאן'))),
      h('dl', { class: 'b-stats' }, stats(b.session.working).map((s) => h('div', { class: 'b-stat' }, h('dt', null, s.label), h('dd', { class: 'tabular' }, String(s.value))))),
      b.processExtras ? h('section', { class: 'b-inspector-section' }, b.processExtras(b.notify)) : null,
      h('section', { class: 'b-inspector-section' }, root.VT.ui.rulesEditor.render({ session: b.session, readOnly: b.rulesReadOnly, onChange: b.notify })),
      // the risk rule lives on the template only (read live by its versions, never copied): no such card in a version's structure tab
      b.kind === 'template' ? h('section', { class: 'b-inspector-section' }, root.VT.ui.riskRuleEditor.render({ session: b.session, readOnly: b.readOnly, onChange: b.notify })) : null,
      // the template's components (SPEC 5.13): copied to a new version's own list at creation, so a version's structure tab has no such card
      b.kind === 'template' ? h('section', { class: 'b-inspector-section' }, root.VT.ui.templateComponentsCard.render({ session: b.session, ctx: b.ctx, readOnly: b.readOnly, onChange: b.notify })) : null);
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
  VT.ui.builderInspector = { makeDraft, render, applyExisting, snapshot, restore };
})(window);
