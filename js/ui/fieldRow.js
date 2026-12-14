// One field row of the version form (checklist style: status icon, label with "חובה" and positions · type, then the editor): label, type editor (or, for a user who may not edit, the value as read-only data), "not relevant" with reason, due date and the responsible people (derived from the team), "updated by X, Y ago", performers and the "waiting for staffing" line, history popup, dirty / locked state.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const P = root.VT.paths;
  const R = root.VT.rules;
  const V = root.VT.versions;
  const F = root.VT.fieldTypes;
  const L = root.VT.listTypes;
  const VE = root.VT.versionEdit;
  const FMT = root.VT.format;
  const SET = root.VT.settings;
  const C = root.VT.ui.controls;
  const modal = root.VT.ui.modal;
  const TEAM = root.VT.team;
  const CMP = root.VT.compute;

  /**
   * @typedef {Object} FieldRowOptions
   * @property {string} itemId @property {Object} session @property {Object} ctx app context
   * @property {boolean} readOnly disable every editor (newer-schema file)
   * @property {(item:Object)=>boolean} [canEditPlanning] the user may set the due date of this field (version manager or performer); absent = like canPerform
   * @property {(item:Object)=>boolean} [canPerform] the user is a performer of this field (judged on the saved team); absent = everyone
   * @property {(item:Object, key:string)=>boolean} [canActForSlot] the user may act for this position's slot of an "all" approval / go-no-go; absent = everyone
   * @property {(item:Object)=>string[]} [waiting] the positions the field waits to have staffed (empty when nothing locks it)
   * @property {boolean} [lockDecisions] permissions are enforced: approval and go/no-go buttons are disabled for a user who is not a performer (or not on that slot's position)
   * @property {(()=>void)|null} [openTeam] opens the team tab (the "לשיבוץ" link of a field waiting for staffing); only given to a user who may manage the team
   * @property {()=>void} onChange called after each edit so the host can refresh stage / header state
   * @property {(itemId:string)=>boolean} isStale true when someone else saved this field while it is being edited
   */

  /** Label shown for a history source key: checklist entry label, the position name of an approval / go-no-go slot, or the key itself. */
  function sourceLabel(item, key, ctx) {
    if (key === null) return 'ערך';
    if (F.isList(item.def.type)) return 'שורה: ' + L.rowTitle(item, key);
    const cfg = item.def.config || {};
    const e = (cfg.entries || []).find((x) => x.id === key);
    if (e) return e.label;
    const slotted = item.def.type === 'gonogo' || item.def.type === 'approval';
    return slotted && /^[a-z][a-z0-9_]*$/.test(key) ? SET.roleName(ctx.settings, key) : key;
  }

  /** History popup: the current content and up to 10 previous ones for the value and each of its entries. */
  function showHistory(item, ctx) {
    const sections = VE.historySources(item).map((s) => h('div', { class: 'history-section' },
      h('h4', null, sourceLabel(item, s.key, ctx)),
      VE.historyRows(s.el).map((r) => h('div', { class: 'conflict' },
        h('div', { class: 'conflict-title' }, (r.current ? 'נוכחי' : 'גרסה ' + r.rev) + ' · ' + r.by.name + ' · ' + FMT.formatDateTime(r.at)),
        h('div', { class: 'conflict-col' }, h('div', { class: 'conflict-value' }, FMT.describeContent(r.content)), r.note ? h('div', { class: 'muted' }, 'הערה: ' + r.note) : null)))));
    return modal.open({ title: 'היסטוריה: ' + (item.def.label || ''), body: sections.length ? sections : h('p', { class: 'muted' }, 'אין היסטוריה'), buttons: [{ label: 'סגירה', value: true }], width: '700px' });
  }

  let typeNames = null;
  /** @param {string} type field type id @returns {string} its Hebrew name from the type catalog (the id when unknown) */
  function typeName(type) {
    if (!typeNames) { typeNames = {}; F.catalog().forEach((t) => { typeNames[t.id] = t.label; }); }
    return typeNames[type] || type;
  }

  /**
   * Builds the row. update() re-evaluates classes, lock state, texts from session.working without touching the editor widgets (so focus survives typing).
   * @param {FieldRowOptions} o @returns {{el:HTMLElement, update:()=>void}}
   */
  function create(o) {
    const { session, ctx, itemId } = o;
    const item = () => P.findItem(session.working, itemId).item;
    const valuePath = 'item:' + itemId + '.value';
    const display = F.isDisplayOnly(item().def.type);

    const env = {
      ctx, item, doc: () => session.working, readOnly: !!o.readOnly, lockDecisions: !!o.lockDecisions,
      /** per field: no valid performers (damaged), or the user is not one of them (a position nobody is assigned to locks the field for everyone) */
      get performReadOnly() { return TEAM.performersSpec(item()).damaged || (o.canPerform ? !o.canPerform(item()) : false); },
      /** @param {string} key a position id @returns {boolean} the user may act for that position's slot of an "all" approval / go-no-go */
      canActForSlot: (key) => (o.canActForSlot ? o.canActForSlot(item(), key) : true),
      setData(partial, note) {
        const cur = (item().value && item().value.data) || {};
        session.patch(valuePath, { data: VE.mergeData(cur, partial) }, note);
        o.onChange();
      },
      setEntry(key, partial, note) {
        const el = item().value && item().value.entries && item().value.entries[key];
        session.set(valuePath + '.entries.' + key, { data: VE.mergeData((el && el.data) || {}, partial) }, note);
        o.onChange();
      },
      decide(input) {
        const r = V.applyDecision(session, itemId, ctx.user, input);
        if (r.ok) o.onChange();
        return r;
      },
      // dynamic list rows (listWidget.js): a row is its own element, replaced whole (setEntry would drop hidden/order); item.value is not touched by a row edit
      setRow(rowId, content, note) {
        session.set(valuePath + '.entries.' + rowId, content, note);
        o.onChange();
      },
      patchValue(partial, note) {
        session.patch(valuePath, partial, note);
        o.onChange();
      },
      discardRow(rowId) {
        session.discard(valuePath + '.entries.' + rowId);
        o.onChange();
      },
      isSavedRow: (rowId) => !!P.getAt(session.base, valuePath + '.entries.' + rowId),
      now: () => ctx.now()
    };

    if (display) {
      const row = h('div', { class: 'field-row field-display' }, root.VT.ui.fieldRenderers.render(item(), env));
      return {
        el: row,
        update() { row.className = 'field-row field-display' + (VE.isItemDirty(session, itemId) ? ' dirty' : '') + (o.isStale(itemId) ? ' bg-changed' : ''); }
      };
    }

    const def = item().def;
    /** The editor (value editor + "not relevant") of a user who may edit: a fieldset built fresh whenever the field opens, so it shows the current value. */
    function buildEditorBox() {
      const na = item().value && item().value.na;
      const reason = C.text(na && na.reason, (v) => { session.patch(valuePath, { na: { reason: v } }); o.onChange(); }, { placeholder: 'סיבה (חובה)', 'aria-label': 'סיבת "לא רלוונטי"' });
      reason.hidden = !na;
      const naBox = def.allowNA && !TEAM.isSlotted(item()) ? h('div', { class: 'list-row na-row' }, C.switch('לא רלוונטי', !!na, (on) => {
        session.patch(valuePath, { na: on ? { reason: reason.value } : null });
        reason.hidden = !on;
        o.onChange();
      }), reason) : null;
      return h('fieldset', { class: 'field-editor' }, root.VT.ui.fieldRenderers.render(item(), env), naBox);
    }
    let responsible = null;
    const responsibleText = () => root.VT.ui.fieldReadOnly.responsibleText(item(), env);
    /** Due date input of a user who may edit planning data, beside the responsible people as text (derived from the team positions of the field). */
    function buildDetailsBox() {
      const due = h('input', { type: 'date', value: (item().value && item().value.dueDate) || '', 'aria-label': 'תאריך יעד', onChange: (e) => { session.patch(valuePath, { dueDate: e.target.value || null }); o.onChange(); } });
      responsible = h('span', { class: 'field-responsible' }, responsibleText());
      return h('fieldset', { class: 'field-editor field-details' }, 'יעד: ', due, ' אחראי: ', responsible);
    }
    // SPEC 5.10: what the user may not edit is shown as plain data, never as a disabled control. The editor is mounted only while the field is open to the user.
    const valueSlot = h('div', { class: 'field-value' });
    const detailsSlot = h('span', { class: 'field-planning' });
    const shown = { value: null, details: null };
    const valueLocked = () => R.itemEditState(session.working, itemId).locked || !!o.readOnly || env.performReadOnly;
    const detailsLocked = () => !!o.readOnly || (o.canEditPlanning ? !o.canEditPlanning(item()) : env.performReadOnly);
    function paintValue() {
      const locked = valueLocked();
      if (!locked) {
        if (shown.value === 'edit') return;
        root.VT.dom.mount(valueSlot, buildEditorBox());
        shown.value = 'edit';
        return;
      }
      root.VT.dom.mount(valueSlot, h('div', { class: 'field-readonly' }, root.VT.ui.fieldReadOnly.render(item(), env), root.VT.ui.fieldReadOnly.naNote(item())));
      shown.value = 'view';
    }
    function paintDetails() {
      if (detailsLocked()) {
        root.VT.dom.mount(detailsSlot, root.VT.ui.fieldReadOnly.planning(item(), env));
        shown.details = 'view';
      } else if (shown.details !== 'edit') {
        root.VT.dom.mount(detailsSlot, buildDetailsBox());
        shown.details = 'edit';
      } else {
        responsible.textContent = responsibleText();
      }
    }
    paintValue();
    paintDetails();
    const updated = h('span', { class: 'field-updated' });
    const history = h('button', { type: 'button', class: 'history-link', onClick: () => { showHistory(item(), ctx).catch((e) => root.VT.ui.toast.reportError('היסטוריה', e)); } }, 'היסטוריה');
    const note = h('div', { class: 'field-note' });
    const dirtyNote = h('span', { class: 'dirty-note', hidden: true }, 'שינוי שלך, טרם נשמר');
    const staleNote = h('span', { class: 'stale-note', hidden: true }, 'שונה ברקע');
    const dueChip = h('span', { class: 'due-chip', hidden: true });
    const markSlot = h('span', { class: 'field-mark' });
    const spec = () => TEAM.performersSpec(item());
    const performerNames = () => (spec().damaged ? 'ללא מבצעים' : spec().mode === 'all' ? 'כל חברי הגירסה' : spec().mode === 'positions' ? spec().positions.map((p) => root.VT.ui.teamChips.label(ctx, p)).join(', ') : '');
    const sub = h('span', { class: 'field-sub', title: performerNames() ? 'מבצעים: ' + performerNames() : null }, [performerNames(), typeName(def.type)].filter(Boolean).join(' · '));
    const label = h('div', { class: 'field-label' }, h('b', { class: 'field-name' }, def.label), def.requirement === 'block' ? h('span', { class: 'req', title: 'חובה חוסמת' }, 'חובה') : null, sub,
      def.help ? h('div', { class: 'muted field-help' }, def.help) : null,
      spec().damaged ? h('div', { class: 'banner banner-error field-damaged', role: 'alert' }, 'לשדה אין מבצעים תקינים, ולכן הוא סגור לעריכה. בעל הרשאת עריכת מבנה צריך לתקן אותם בלשונית "מבנה".') : null);
    const waitingText = h('span', { class: 'field-waiting-text' });
    const staffLink = o.openTeam ? h('button', { type: 'button', class: 'link-btn field-staff', onClick: () => o.openTeam() }, 'לשיבוץ') : null;
    const waitingLine = h('div', { class: 'field-waiting muted', role: 'status', hidden: true }, waitingText, staffLink);
    const row = h('div', { class: 'field-row' }, markSlot, h('div', { class: 'field-body' }, label, valueSlot, h('div', { class: 'field-meta' }, dirtyNote, staleNote, dueChip, updated, history, detailsSlot), waitingLine, note));
    let shownMark = null;

    function update() {
      const es = R.itemEditState(session.working, itemId);
      const waiting = o.waiting ? o.waiting(item()) : [];
      waitingText.textContent = root.VT.ui.teamChips.performerLine(ctx, waiting);
      waitingLine.hidden = !waiting.length;
      paintValue();
      // the due date stays editable at all times (dependency locks and "not applicable" do not close it) for whoever may edit planning data; others see it as text
      paintDetails();
      const info = VE.updateInfo(item());
      updated.textContent = info ? 'עודכן על ידי ' + info.by.name + ', ' + FMT.relativeTime(info.at, ctx.now()) : 'טרם עודכן';
      const lines = es.blocks.map((d) => 'נעול עד להשלמת ' + VE.dependencyText(d)).concat(es.warnings.map((d) => 'אזהרה: ' + VE.dependencyText(d) + ' טרם הושלם'));
      note.textContent = lines.join(' · ');
      note.hidden = lines.length === 0;
      const dirty = VE.isItemDirty(session, itemId);
      const stale = !!o.isStale(itemId);
      dirtyNote.hidden = !dirty;
      updated.hidden = dirty; // an unsaved edit must not wear the old "updated by" line (QA 26)
      staleNote.hidden = !stale;
      const overdue = CMP.isItemOverdue(item(), ctx.now());
      dueChip.hidden = !overdue;
      if (overdue) dueChip.textContent = 'יעד ' + FMT.shortDate(item().value.dueDate) + ' · עבר';
      const kind = VE.fieldMark(item(), { locked: es.locked, waiting });
      if (kind !== shownMark) { shownMark = kind; root.VT.dom.mount(markSlot, root.VT.ui.statusIcon.create(kind)); markSlot.className = 'field-mark mark-' + kind; }
      row.className = 'field-row' + (dirty ? ' dirty' : '') + (stale ? ' bg-changed' : '') + (es.locked ? ' is-disabled' : '') + (kind === 'locked' ? ' is-locked' : '') + (shown.value === 'view' ? ' is-readonly' : '') + (waiting.length ? ' is-waiting' : '');
    }
    return { el: row, update };
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.fieldRow = { create };
})(window);
