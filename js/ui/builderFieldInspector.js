// Process builder field inspector (left panel): live preview of the draft, tabs כללי (incl. who performs the field and the approval kind) / הגדרות סוג / תלויות, inline validation, auto-apply of edits to an existing field (Cancel reverts it) and the add button of a new one; also adds a new field from a picked type.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const E = root.VT.elements;
  const P = root.VT.paths;
  const F = root.VT.fieldTypes;
  const FC = root.VT.fieldConfig;
  const ST = root.VT.structure;
  const C = root.VT.ui.controls;
  const K = root.VT.ui.builderKit;
  const PV = root.VT.ui.builderPreview;
  const TEAM = root.VT.team;
  const APPROVAL_MODES = [{ id: 'any', label: 'אישור רגיל' }, { id: 'all', label: 'אישור של כולם' }];

  /**
   * @typedef {{type:string, label:string, help:string, requirement:string, allowNA:boolean,
   *   dependsOn:Object[], config:Object, performers:(null|'all'|string[])}} FieldDraft performers = who performs the field: null (not chosen yet), "all" (every team member) or position ids; the approval kind is config.approvalMode
   */

  /** @param {string} type @returns {FieldDraft} an empty draft for a new field of `type` */
  function blankDraft(type) {
    return { type, label: '', help: '', requirement: 'warn', allowNA: false, dependsOn: [], config: F.defaultConfig(type), performers: null };
  }

  /**
   * QA 42: a new value field starts with the performers of the field before it in the same stage (the last visible value field with valid performers);
   * the first field of a stage, or a display-only type, stays empty. `copiedFrom` (the source label) only drives the blue note and is never saved.
   * An "all" source is not copied to a field counted per position (go/no-go, approval of all), which cannot take it.
   * @param {Object} b builder @param {{stageId:string}} sel @param {FieldDraft} d @returns {FieldDraft} d
   */
  function withInheritedPerformers(b, sel, d) {
    if (F.isDisplayOnly(d.type)) return d;
    const stage = P.findStage(b.session.working, sel.stageId);
    const prev = stage ? ST.itemsOf(stage).filter((i) => !i.def.hidden && !F.isDisplayOnly(i.def.type) && !TEAM.performersSpec(i).damaged).pop() : null;
    if (!prev) return d;
    const spec = TEAM.performersSpec(prev);
    if (spec.mode === 'all' && slotted(d)) return d;
    d.performers = spec.mode === 'all' ? 'all' : spec.positions.slice();
    d.copiedFrom = prev.def.label || K.typeLabel(prev.def.type);
    return d;
  }

  /**
   * @param {Object} b builder @param {{kind:'item', id:string}|{kind:'new-item', stageId:string, type:string}} sel
   * @returns {FieldDraft|null} the draft for the selection (null when the field no longer exists)
   */
  function makeDraft(b, sel) {
    if (sel.kind === 'new-item') return withInheritedPerformers(b, sel, blankDraft(sel.type));
    const f = P.findItem(b.session.working, sel.id);
    if (!f) return null;
    const def = E.contentOf(f.item.def);
    const draft = blankDraft(def.type);
    Object.keys(draft).forEach((k) => { if (def[k] !== undefined) draft[k] = E.deepClone(def[k]); });
    const spec = TEAM.performersSpec(f.item);
    draft.performers = spec.damaged ? null : spec.mode === 'all' ? 'all' : spec.mode === 'positions' ? spec.positions.slice() : null;
    return draft;
  }

  /** @param {FieldDraft} d @returns {Object} def props for structure.addField / patchDef */
  function toProps(d) {
    const props = { label: String(d.label || '').trim(), help: d.help || '', config: FC.clean(d.type, d.config) };
    if (!F.isDisplayOnly(d.type)) Object.assign(props, { requirement: d.requirement, allowNA: !!d.allowNA && !slotted(d), dependsOn: d.dependsOn });
    return props;
  }

  /** @param {FieldDraft} d @returns {boolean} the field is counted per position (go/no-go, or an approval of kind "all"), so it cannot be given to "all members" */
  const slotted = (d) => d.type === 'gonogo' || (d.type === 'approval' && d.config.approvalMode === 'all');

  /**
   * @param {FieldDraft} d @returns {string[]} Hebrew problems with the chosen performers (none for a display-only field)
   */
  function performersErrors(d) {
    if (F.isDisplayOnly(d.type)) return [];
    if (d.performers === 'all') return slotted(d) ? ['"כל חברי הגירסה" אינו מתאים לשדה שנספר לפי תפקיד (אישור של כולם, go/no-go): בחרו תפקידים'] : [];
    if (!Array.isArray(d.performers) || !d.performers.length) return ['יש לבחור מי מבצע את השדה: תפקידים, או כל חברי הגירסה'];
    return [];
  }

  /** @param {FieldDraft} d @returns {{performers:'all'|string[]}} the access content the draft stands for */
  const draftAccess = (d) => ({ performers: d.performers === 'all' ? 'all' : d.performers.slice() });

  /** @param {Object} b @param {string} itemId @returns {(entryId:string)=>boolean} true for options/entries/table columns (and their options) present in the saved field */
  function savedEntries(b, itemId) {
    const f = itemId ? P.findItem(b.session.base, itemId) : null;
    const cfg = f ? f.item.def.config || {} : {};
    const columns = cfg.columns || [];
    const colOptions = columns.reduce((all, c) => all.concat(c.options || []), []);
    const ids = (cfg.options || []).concat(cfg.entries || [], columns, colOptions).map((x) => x.id);
    return (id) => ids.indexOf(id) !== -1;
  }

  /**
   * The "who performs" controls: the approval kind (approval fields), the "כל חברי הגירסה" switch (off and disabled where the field is counted per position), the position checks and the "not relevant" switch (likewise off and disabled there).
   * Redrawn when the kind or the switch changes (they constrain each other). Same in the template and the version builder; the version one is read-only without version.structure.edit (the whole form is then a disabled fieldset).
   * @param {Object} b builder @param {FieldDraft} d @returns {HTMLElement}
   */
  function performersRows(b, d) {
    const host = h('div', { class: 'b-performers', 'data-tour': 'field-performers' });
    let flagged = [];
    const TC = root.VT.ui.teamChips;
    function draw() {
      const per = slotted(d);
      const list = Array.isArray(d.performers) ? d.performers.slice() : [];
      const setList = () => { d.performers = list.length ? list.slice() : null; };
      root.VT.dom.mount(host,
        d.type === 'approval' ? C.row('סוג האישור', C.seg(APPROVAL_MODES, d.config.approvalMode === 'all' ? 'all' : 'any', (v) => {
          d.config.approvalMode = v;
          if (v === 'all' && d.performers === 'all') d.performers = null;
          draw();
        }, { label: 'סוג האישור' }), d.config.approvalMode === 'all' ? 'כל תפקיד של השדה חייב לאשר' : 'אישור של מבצע אחד מספיק') : null,
        d.copiedFrom ? h('div', { class: 'banner banner-info b-performers-note', role: 'note' }, 'הועתק מהשדה הקודם "' + d.copiedFrom + '". אפשר לשנות.') : null,
        C.row('מי מבצע', h('div', null,
          C.switch('כל חברי הגירסה', d.performers === 'all', (on) => { d.performers = on ? 'all' : null; draw(); }, per),
          d.performers === 'all' ? null : TC.positionChecks(b.ctx, list, { onChange: setList })),
        per ? 'שדה שנספר לפי תפקיד (אישור של כולם, go/no-go): חובה לבחור תפקידים' : 'תפקידים: כל משובץ לאחד מהם. כל חברי הגירסה: כל מי ששובץ לצוות'),
        // "Not relevant" never applies to a field counted per position (one position cannot clear the others, compute.hasValidNA): off and disabled there.
        C.switch('מותר לסמן "לא רלוונטי" (עם סיבה)', !per && d.allowNA, (on) => { d.allowNA = on; }, per),
        flagged.length ? h('div', { class: 'form-error b-performers-error', role: 'alert' }, flagged.join(' · ')) : null);
      host.className = 'b-performers' + (flagged.length ? ' is-invalid' : '');
    }
    /** Marks the block invalid with an inline message (empty list clears it); `focus` also moves focus to its first control. */
    host.flag = (messages, focus) => {
      if (flagged.join() === messages.join() && !focus) return;
      flagged = messages.slice();
      draw();
      if (focus && messages.length) root.VT.ui.modal.focusFirst(host);
    };
    draw();
    return host;
  }

  /**
   * Writes a (valid) draft of an EXISTING field into the session: its def, and its performers when they differ.
   * @param {Object} b builder @param {{kind:'item', id:string}} sel @param {FieldDraft} d @param {Object} [session] a trial copy, when only checking
   */
  function applyExisting(b, sel, d, session = b.session) {
    ST.patchDef(session, 'item', sel.id, toProps(d));
    const item = P.findItem(session.working, sel.id).item;
    if (!F.isDisplayOnly(d.type) && d.performers) {
      const next = draftAccess(d);
      if (TEAM.performersSpec(item).damaged || !E.contentEquals(next, E.contentOf(item.access))) session.set('item:' + sel.id + '.access', next);
    }
  }

  /**
   * The inspector for the selected (or new) field. A new field stays in b.state.draft until "הוספה"; an existing one is applied to the session on every valid edit.
   * @param {Object} b builder (see structureEditor.js) @returns {HTMLElement}
   */
  function render(b) {
    const sel = b.state.selection;
    const adding = sel.kind === 'new-item';
    const d = b.state.draft;
    const display = F.isDisplayOnly(d.type);
    const roles = root.VT.settings.positionsOf(b.ctx.settings).list;
    const stage = P.findStage(b.session.working, adding ? sel.stageId : P.findItem(b.session.working, sel.id).stage.id);

    const stale = b.state.stale ? h('div', { class: 'banner banner-warn b-stale', role: 'alert' }, 'השדה עודכן בינתיים על ידי אחר — בדקו לפני המשך עריכה. ',
      h('button', { type: 'button', class: 'btn btn-small', onClick: () => b.reload() }, 'טען מחדש')) : null;
    const previewHost = h('div', { class: 'b-inspector-preview-body' });
    const drawPreview = () => root.VT.dom.mount(previewHost, PV.fieldPreview(d, b.ctx, { access: d.performers ? draftAccess(d) : undefined }));
    drawPreview();
    const errorBox = h('div', { class: 'form-error', role: 'alert', hidden: true });
    const showErrors = (list) => { errorBox.textContent = list.join(' · '); errorBox.hidden = list.length === 0; };

    const general = [
      C.row(display ? 'שם פנימי (לא מוצג בטופס)' : 'שם השדה', C.text(d.label, (v) => { d.label = v; }, { 'data-tour': 'field-label' })),
      C.row('הסבר', C.textarea(d.help, (v) => { d.help = v; }, { rows: '2', placeholder: 'טקסט עזרה שמוצג מתחת לשם השדה' }))
    ];
    const performersBlock = display ? null : performersRows(b, d);
    if (!display) {
      general.push(C.row('דרישה', C.seg(K.REQUIREMENTS, d.requirement, (v) => { d.requirement = v; }, { label: 'רמת הדרישה' })));
      general.push(performersBlock);
    }
    const schema = FC.schemaFor(d.type);
    const configPanel = schema.length ? root.VT.ui.configEditors.render(d.type, d.config, { roles, isSaved: savedEntries(b, adding ? null : sel.id), changed: () => onEdit() })
      : C.emptyState({ icon: 'settings', title: 'אין הגדרות נוספות', text: 'לסוג "' + K.typeLabel(d.type) + '" אין הגדרות ייחודיות.' });
    const depsPanel = display ? null : h('div', null);
    let drawnRequirement = null;
    /** A new field's stage waits for it only when it counts (not optional), so its candidates follow the requirement chosen in the draft. */
    function drawDeps() {
      if (!depsPanel || d.requirement === drawnRequirement) return;
      drawnRequirement = d.requirement;
      root.VT.dom.mount(depsPanel, root.VT.ui.depsEditor.render({
        candidates: ST.itemCandidates(b.session.working, adding ? '__new__' : sel.id, adding && d.requirement !== 'optional' ? sel.stageId : undefined), deps: d.dependsOn, key: 'itemId', title: 'תלות בשדות אחרים',
        onChange: (deps) => { d.dependsOn = deps; }
      }));
    }
    drawDeps();

    const tabs = [{ id: 'general', label: 'כללי', body: general }, { id: 'config', label: 'הגדרות סוג', body: configPanel }];
    if (depsPanel) tabs.push({ id: 'deps', label: 'תלויות', body: depsPanel });
    if (!tabs.some((t) => t.id === b.state.tab)) b.state.tab = 'general';
    const panels = tabs.map((t) => h('div', { class: 'b-tab-panel', role: 'tabpanel', 'aria-label': t.label, hidden: t.id !== b.state.tab }, t.body));
    const selectTab = (i) => {
      b.state.tab = tabs[i].id;
      tabBtns.forEach((x, j) => { const on = j === i; x.className = 'b-tab' + (on ? ' is-active' : ''); x.setAttribute('aria-selected', on ? 'true' : 'false'); panels[j].hidden = !on; });
    };
    const tabBtns = tabs.map((t, i) => h('button', {
      type: 'button', role: 'tab', class: 'b-tab' + (t.id === b.state.tab ? ' is-active' : ''), 'aria-selected': t.id === b.state.tab ? 'true' : 'false',
      onClick: () => selectTab(i)
    }, t.label));

    const problems = () => ST.validateItemDef(d).concat(performersErrors(d));
    /** "הוספה" (new field only): validates, adds the field, selects it. */
    function add() {
      const errs = problems();
      showErrors(errs);
      const perErrs = performersErrors(d);
      if (performersBlock) performersBlock.flag(perErrs, perErrs.length > 0);
      if (perErrs.length) selectTab(tabs.findIndex((t) => t.id === 'general'));
      if (errs.length) return;
      const props = toProps(d);
      if (!F.isDisplayOnly(d.type)) props.access = draftAccess(d);
      const create = (session) => ST.addField(session, sel.stageId, d.type, props, b.ctx.user, b.ctx.now());
      const why = b.refusal(create);
      if (why) { showErrors([why]); return; }
      const id = create(b.session);
      b.commit({ kind: 'item', id });
    }
    /** Existing field: every valid edit goes into the session at once; an invalid one keeps the last valid value and shows the message. */
    let applied = JSON.stringify(d);
    function autoApply() {
      const errs = problems();
      showErrors(errs);
      if (errs.length) { b.state.pending = true; return; }
      const now = JSON.stringify(d);
      if (now === applied && !b.state.pending) return;
      try {
        const why = b.refusal((session) => applyExisting(b, sel, d, session));
        if (why) { showErrors([why]); b.state.pending = true; return; }
        applyExisting(b, sel, d);
      } catch (e) { showErrors([root.VT.ui.toast.messageOf(e)]); b.state.pending = true; return; }
      applied = now;
      b.applied();
    }

    const form = h(b.readOnly ? 'fieldset' : 'div', { class: 'b-inspector-form', disabled: b.readOnly ? true : null },
      h('div', { class: 'b-tabs', role: 'tablist', 'aria-label': 'הגדרות השדה' }, tabBtns), panels);
    // live preview and validation follow every edit (input/change events bubble up from the controls)
    const onEdit = () => { drawPreview(); if (adding) drawDeps(); if (adding) { if (!errorBox.hidden) { showErrors(problems()); if (performersBlock) performersBlock.flag(performersErrors(d), false); } } else if (!b.readOnly) autoApply(); };
    form.addEventListener('input', onEdit);
    form.addEventListener('change', onEdit);
    form.addEventListener('click', onEdit);

    if (adding && !b.readOnly) { root.VT.ui.modal.enterSubmits(form, add); setTimeout(() => root.VT.ui.modal.focusFirst(form), 0); }
    return h('div', { class: 'b-inspector-inner' },
      h('div', { class: 'b-inspector-head' },
        K.typeTile(d.type, 'lg'),
        h('div', { class: 'b-inspector-titles' },
          h('h3', null, adding ? 'שדה חדש' : (d.label || K.typeLabel(d.type))),
          h('span', { class: 'muted' }, K.typeLabel(d.type) + (stage ? ' · בשלב "' + stage.def.title + '"' : ''))),
        K.iconBtn('close', 'סגירת הפאנל', () => b.cancel())),
      stale,
      h('section', { class: 'b-inspector-preview', 'aria-label': 'תצוגה מקדימה' }, h('div', { class: 'b-inspector-label' }, 'תצוגה מקדימה'), previewHost),
      form,
      errorBox,
      b.readOnly ? null : h('div', { class: 'b-inspector-foot' },
        adding ? h('button', { type: 'button', class: 'btn btn-primary', 'data-tour': 'field-apply', onClick: add }, 'הוספה') : null,
        h('button', { type: 'button', class: adding ? 'btn btn-ghost' : 'btn', onClick: () => (adding ? b.cancel() : b.revert()) }, 'ביטול'),
        adding ? null : h('span', { class: 'muted b-inspector-hint' }, 'השינויים נשמרים בסשן מיד. "ביטול" מחזיר את השדה למצבו בפתיחה. סוג השדה אינו ניתן לשינוי: להחלפה, הסתירו והוסיפו שדה חדש.')));
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.builderFieldInspector = { makeDraft, render, performersErrors, applyExisting };
})(window);
