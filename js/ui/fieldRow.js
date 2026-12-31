// One field row of the version form (checklist style): a completed field is one compact line (label + value as text, a safe link field as a link) until opened; otherwise label with "חובה", positions · type and the responsible people, the type editor (read-only data for a user who may not edit), the "not relevant" reason, the "updated by" footer, notices, dirty / locked state, and a "⋯" menu (history, "not relevant").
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

  /** History popup: the current content and up to 10 previous ones for the value and each of its entries (stored codes shown as the form's labels; doc = the version document). */
  function showHistory(item, ctx, doc) {
    const content = FMT.contentContext(doc, 'item:' + item.id + '.value');
    const sections = VE.historySources(item).map((s) => h('div', { class: 'history-section' },
      h('h4', null, sourceLabel(item, s.key, ctx)),
      VE.historyRows(s.el).map((r) => h('div', { class: 'conflict' },
        h('div', { class: 'conflict-title' }, (r.current ? 'נוכחי' : 'גרסה ' + r.rev) + ' · ' + r.by.name + ' · ' + FMT.formatDateTime(r.at)),
        h('div', { class: 'conflict-col' }, h('div', { class: 'conflict-value' }, FMT.describeContent(r.content, content)), r.note ? h('div', { class: 'muted' }, 'הערה: ' + r.note) : null)))));
    return modal.open({ title: 'היסטוריה: ' + (item.def.label || ''), body: sections.length ? sections : h('p', { class: 'muted' }, 'אין היסטוריה'), buttons: [{ label: 'סגירה', value: true }], width: '700px' });
  }

  /** A target link (My Tasks) keeps the field highlighted this long. */
  const HIGHLIGHT_MS = 2500;

  /** @param {Object} item @returns {boolean} the field shows a warning about what was entered (it must stay open even when it counts as completed) */
  function hasValueWarning(item) {
    if (F.valueProblem(item)) return true;
    if (item.def.type !== 'testResults') return false;
    const d = (item.value && item.value.data) || {};
    const n = (k) => (typeof d[k] === 'number' && d[k] > 0 ? d[k] : 0);
    const max = item.def.config && typeof item.def.config.maxFailed === 'number' ? item.def.config.maxFailed : 0;
    return (n('total') > 0 && n('total') < n('passed') + n('failed') + n('blocked')) || n('failed') > max;
  }

  let typeNames = null;
  /** @param {string} type field type id @returns {string} its Hebrew name from the type catalog (the id when unknown) */
  function typeName(type) {
    if (!typeNames) { typeNames = {}; F.catalog().forEach((t) => { typeNames[t.id] = t.label; }); }
    return typeNames[type] || type;
  }

  /**
   * Builds the row. update() re-evaluates classes, lock state, texts from session.working without touching the editor widgets (so focus survives typing).
   * A completed field with nothing to say (no lock, waiting, warning, damage, unsaved or background change) starts compact; it is never collapsed again once open, until the form is rebuilt.
   * @param {FieldRowOptions} o @returns {{id:string, el:HTMLElement, update:()=>void, reveal:()=>void}} reveal() opens, highlights, focuses and scrolls to the field (a link to it)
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
      deleteRow(rowId) {
        session.remove(valuePath + '.entries.' + rowId);
        o.onChange();
      },
      isSavedRow: (rowId) => !!P.getAt(session.base, valuePath + '.entries.' + rowId),
      savedElement: (entryKey) => P.getAt(session.base, entryKey ? valuePath + '.entries.' + entryKey : valuePath),
      now: () => ctx.now()
    };

    if (display) {
      const row = h('div', { class: 'field-row field-display' }, root.VT.ui.fieldRenderers.render(item(), env));
      return {
        id: itemId,
        el: row,
        reveal() { if (typeof row.scrollIntoView === 'function') row.scrollIntoView({ block: 'center' }); },
        update() { row.className = 'field-row field-display' + (VE.isItemDirty(session, itemId) ? ' dirty' : '') + (o.isStale(itemId) ? ' bg-changed' : ''); }
      };
    }

    const def = item().def;
    let lastReason = (item().value && item().value.na && item().value.na.reason) || '';
    let naUi = null; // the "not relevant" line of the mounted editor
    /** The editor (value editor + the "not relevant" reason) of a user who may edit: a fieldset built fresh whenever the field opens, so it shows the current value. */
    function buildEditorBox() {
      const na = item().value && item().value.na;
      // the field counts as completed only once the reason is typed (SPEC 5.4): the cue stays until then
      const cue = h('p', { class: 'muted na-cue', role: 'status' }, 'המשימה תיחשב כהושלמה רק אחרי שתוזן סיבה');
      const showCue = (on, text) => { cue.hidden = !on || String(text || '').trim() !== ''; };
      const reason = C.text(na && na.reason, (v) => { lastReason = v; session.patch(valuePath, { na: { reason: v } }); showCue(true, v); o.onChange(); }, { placeholder: 'סיבה (חובה)', 'aria-label': 'סיבת "לא רלוונטי"' });
      const naRow = h('div', { class: 'list-row na-row', hidden: !na }, h('span', { class: 'na-label' }, 'לא רלוונטי'), reason, cue);
      showCue(!!na, na && na.reason);
      naUi = { reason, show: (on) => { naRow.hidden = !on; reason.value = on ? lastReason : ''; showCue(on, lastReason); } };
      const box = h('fieldset', { class: 'field-editor', 'aria-label': def.label }, root.VT.ui.fieldRenderers.render(item(), env), def.allowNA && !TEAM.isSlotted(item()) ? naRow : null);
      C.nameFields(box, def.label);
      return box;
    }
    // SPEC 5.10: what the user may not edit is shown as plain data, never as a disabled control. The editor is mounted only while the field is open to the user.
    const valueSlot = h('div', { class: 'field-value' });
    const detailsSlot = h('span', { class: 'field-planning' });
    const shown = { value: null };
    const valueLocked = () => R.itemEditState(session.working, itemId).locked || !!o.readOnly || env.performReadOnly;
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
      root.VT.dom.mount(detailsSlot, root.VT.ui.fieldReadOnly.planning(item(), env));
      detailsSlot.hidden = root.VT.ui.fieldReadOnly.responsibleText(item(), env) === performerNames(); // "כל חברי הגירסה" is already on the line
    }
    const updated = h('span', { class: 'field-updated' });
    const note = h('div', { class: 'field-note' });
    const dirtyNote = h('span', { class: 'dirty-note', hidden: true }, 'לא נשמר');
    const staleNote = h('span', { class: 'stale-note', hidden: true }, 'שונה ברקע');
    const markSlot = h('span', { class: 'field-mark' });
    const spec = () => TEAM.performersSpec(item());
    const performerNames = () => (spec().damaged ? 'ללא מבצעים' : spec().mode === 'all' ? 'כל חברי הגירסה' : spec().mode === 'positions' ? spec().positions.map((p) => root.VT.ui.teamChips.label(ctx, p)).join(', ') : '');
    const sub = h('span', { class: 'field-sub', title: performerNames() ? 'מבצעים: ' + performerNames() : null }, [performerNames(), typeName(def.type)].filter(Boolean).join(' · '));
    const label = h('div', { class: 'field-label' }, h('b', { class: 'field-name' }, def.label), def.requirement === 'block' ? h('span', { class: 'req', title: 'חובה חוסמת' }, 'חובה') : null, sub, detailsSlot,
      def.help ? h('div', { class: 'muted field-help' }, def.help) : null,
      spec().damaged ? h('div', { class: 'banner banner-error field-damaged', role: 'alert' }, 'לשדה אין מבצעים תקינים, ולכן הוא סגור לעריכה. בעל הרשאת עריכת מבנה צריך לתקן אותם בלשונית "מבנה".') : null);
    paintValue();
    paintDetails();
    const waitingText = h('span', { class: 'field-waiting-text' });
    const staffLink = o.openTeam ? h('button', { type: 'button', class: 'link-btn field-staff', onClick: () => o.openTeam() }, 'לשיבוץ') : null;
    const waitingLine = h('div', { class: 'field-waiting muted', role: 'status', hidden: true }, waitingText, staffLink);
    const meta = h('div', { class: 'field-meta' }, dirtyNote, staleNote, updated);
    const compactValue = h('span', { class: 'field-compact-value' });
    const compactBtn = h('button', { type: 'button', class: 'field-compact', 'aria-expanded': 'false', onClick: () => open() }, h('span', { class: 'field-compact-name' }, def.label), compactValue);
    // a sibling of the button, never inside it: the link opens in a new tab and leaves the row compact
    const compactLink = h('a', { class: 'field-compact-link', target: '_blank', rel: 'noopener noreferrer', hidden: true });
    let linked = false;
    const menuSlot = h('div', { class: 'field-menu' });
    const row = h('div', { class: 'field-row' }, markSlot, h('div', { class: 'field-body' }, compactBtn, compactLink, label, valueSlot, meta, waitingLine, note), menuSlot);
    let shownMark = null;
    let shownMenu = null;
    let compact = null; // decided by the first update(); after that it can only turn off
    let highlighted = false;
    let baseClass = 'field-row';
    const paintClass = () => { row.className = baseClass + (compact ? ' is-compact' : '') + (compact && linked ? ' has-compact-link' : '') + (highlighted ? ' is-target' : ''); };

    /** @param {Object} el gives it the keyboard focus without moving the page */
    const focusOn = (el) => { if (el && typeof el.focus === 'function') el.focus({ preventScroll: true }); };
    const focusRow = () => { row.setAttribute('tabindex', '-1'); focusOn(row); };
    /** Opens a compact field and moves the focus into it (the first control, else the row). */
    function open() {
      compact = false;
      paintClass();
      const first = valueSlot.querySelector ? valueSlot.querySelector('input,select,textarea,button') : null;
      if (first) focusOn(first); else focusRow();
    }

    function setNA(on) {
      compact = false;
      session.patch(valuePath, { na: on ? { reason: lastReason } : null });
      if (naUi) naUi.show(on);
      o.onChange();
      if (on && naUi) focusOn(naUi.reason);
    }

    /** The "⋯" menu, rebuilt only when what it offers changes. */
    function paintMenu() {
      const naOn = !!(item().value && item().value.na);
      const offerNA = !!def.allowNA && !TEAM.isSlotted(item()) && shown.value === 'edit';
      const key = offerNA ? String(naOn) : 'history';
      if (key === shownMenu) return;
      shownMenu = key;
      const items = [{ label: 'היסטוריה', onSelect: () => showHistory(item(), ctx, env.doc()) }];
      if (offerNA) items.push({ label: naOn ? 'ביטול "לא רלוונטי"' : 'סימון כ"לא רלוונטי"', onSelect: () => setNA(!naOn) });
      root.VT.dom.mount(menuSlot, C.menu({ icon: 'more', title: 'פעולות לשדה ' + def.label }, items));
    }

    function update() {
      const es = R.itemEditState(session.working, itemId);
      const waiting = o.waiting ? o.waiting(item()) : [];
      waitingText.textContent = root.VT.ui.teamChips.performerLine(ctx, waiting);
      waitingLine.hidden = !waiting.length;
      paintValue();
      // the due date stays editable at all times (dependency locks and "not applicable" do not close it) for whoever may edit planning data; others see it as text
      paintDetails();
      paintMenu();
      const info = VE.updateInfo(item());
      updated.textContent = info ? 'עודכן על ידי ' + info.by.name + ', ' + FMT.relativeTime(info.at, ctx.now()) : '';
      const lines = es.blocks.map((d) => 'נעול עד להשלמת ' + VE.dependencyText(d)).concat(es.warnings.map((d) => 'אזהרה: ' + VE.dependencyText(d) + ' טרם הושלם'));
      note.textContent = lines.join(' · ');
      note.hidden = lines.length === 0;
      const dirty = VE.isItemDirty(session, itemId);
      const stale = !!o.isStale(itemId);
      dirtyNote.hidden = !dirty;
      updated.hidden = dirty || !info; // an unsaved edit must not wear the old "updated by" line (QA 26)
      staleNote.hidden = !stale;
      meta.hidden = !dirty && !stale && !info; // no footer strip with nothing to say
      const kind = VE.fieldMark(item(), { locked: es.locked, waiting });
      if (kind !== shownMark) { shownMark = kind; root.VT.dom.mount(markSlot, root.VT.ui.statusIcon.create(kind)); markSlot.className = 'field-mark mark-' + kind; }
      const quiet = (kind === 'done' || kind === 'na') && !lines.length && !spec().damaged && !dirty && !stale && !hasValueWarning(item());
      compact = compact === null ? quiet : compact && quiet;
      if (compact) {
        const text = root.VT.ui.fieldReadOnly.summary(item(), env);
        const url = root.VT.ui.fieldReadOnly.summaryUrl(item());
        linked = url !== null;
        compactValue.textContent = linked ? '' : text;
        compactLink.textContent = linked ? text : '';
        compactLink.hidden = !linked;
        if (linked) { compactLink.setAttribute('href', url); compactLink.setAttribute('title', url); }
        compactBtn.title = 'אחראי: ' + root.VT.ui.fieldReadOnly.responsibleText(item(), env);
      }
      baseClass = 'field-row' + (dirty ? ' dirty' : '') + (stale ? ' bg-changed' : '') + (es.locked ? ' is-disabled' : '') + (kind === 'locked' ? ' is-locked' : '') + (shown.value === 'view' ? ' is-readonly' : '') + (waiting.length ? ' is-waiting' : '');
      paintClass();
    }

    function reveal() {
      compact = false;
      highlighted = true;
      paintClass();
      if (typeof row.scrollIntoView === 'function') row.scrollIntoView({ block: 'center' });
      focusRow();
      root.setTimeout(() => { highlighted = false; paintClass(); }, HIGHLIGHT_MS);
    }
    return { id: itemId, el: row, update, reveal };
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.fieldRow = { create };
})(window);
