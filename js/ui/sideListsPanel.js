// Tab "רשימות" of the team notebook (js/ui/sideDrawer.js): the version's informational lists (a הכל / משותף / אישי filter, add by type + name + scope, fill with the list-field widget, rename / hide / restore / delete, edit table columns), and their print section (shared lists only). All logic lives in VT.sideLists.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const P = root.VT.paths;
  const SL = root.VT.sideLists;
  const VE = root.VT.versionEdit;
  const F = root.VT.fieldTypes;
  const C = root.VT.ui.controls;
  const O = root.VT.ui.versionOptions;
  const K = root.VT.ui.builderKit;
  const CE = root.VT.ui.configEditors;
  const LW = root.VT.ui.listWidget;
  const FR = root.VT.ui.fieldReadOnly;
  const E = root.VT.elements;

  /**
   * View state that survives the form being rebuilt (it lives in versionForm's `view`).
   * @typedef {{showHidden:boolean, scope?:'all'|'shared'|'personal'}} SideListsState scope = the filter above the lists (default 'all' = shared + my personal lists)
   */

  /**
   * @param {{session:Object, ctx:Object, readOnly:boolean, editable:boolean, notice?:string|null, state:SideListsState, onChange:()=>void, isStale:(id:string)=>boolean}} o
   *   readOnly: archived / newer file (nobody edits); editable: the signed-in user may use the side lists (member or manager, judged on the saved team); notice: the line shown to a user who may not
   * @returns {{el:HTMLElement, update:()=>void, printSection:()=>HTMLElement}} el is the tab's content (the drawer owns the chrome: handle, tabs, close, open state)
   * update() refreshes the cards, the marks and the print section without rebuilding a list widget (typing keeps its focus); a widget is rebuilt only when its list's columns change.
   * printSection() is one persistent element that update() keeps in sync; it is empty (and prints nothing) while no list is visible.
   */
  function create(o) {
    const { session, state, ctx } = o;
    const canEdit = !o.readOnly && !!o.editable;
    const viewer = ctx && ctx.user ? ctx.user.id : '';  // personal lists of other users are never shown (an empty viewer sees shared lists only)
    const scope = () => state.scope || 'all';
    const SCOPES = [{ id: 'all', label: 'הכל' }, { id: 'shared', label: 'משותף' }, { id: 'personal', label: 'אישי' }];
    const cards = {}; // list id -> { el, headHost, body, headKey, widgetKey, last }
    let editing = null; // null (no form) | 'new' | { rename: id } | { columns: id }
    let listKey = null;
    let printKey = null;

    const warning = h('div', { class: 'banner banner-warn sidelists-warning', role: 'alert' });
    warning.hidden = true;
    const notice = !o.readOnly && !o.editable ? h('div', { class: 'banner banner-readonly sidelists-notice', role: 'status' }, o.notice || 'עריכת רשימות צד אינה מותרת כרגע.') : null;
    const listHost = h('ul', { class: 'sidelists-list' });
    const formHost = h('div', { class: 'sidelists-form-host' });
    const scopeBar = h('div', { class: 'sidelists-scope' }, C.seg(SCOPES, scope(), (id) => { state.scope = id; update(); }, { label: 'סינון רשימות לפי שיתוף', small: true }));
    const hiddenToggle = h('button', { type: 'button', class: 'btn btn-command sidelists-show-hidden', onClick: () => { state.showHidden = !state.showHidden; update(); } });
    // the ONE add button: centered inside the empty state while there are no lists, first in the tools row once there are (update() moves it)
    const addBtn = h('button', { type: 'button', class: 'btn btn-command sidelists-add', onClick: () => openAddForm() }, '+ הוספת רשימה');
    const toolsEl = h('div', { class: 'sidelists-tools' }, hiddenToggle);
    const emptyAction = h('div', { class: 'sidelists-empty-action' });
    const printEl = h('section', { class: 'print-block sidelists-print' });
    const emptyHost = h('div', { class: 'sidelists-empty-host' });
    const el = h('div', { class: 'sidelists-panel' },
      h('div', { class: 'sidelists-body' }, scopeBar, warning, notice, toolsEl, formHost, listHost, emptyHost));

    const textCtx = { userName: (id) => O.userName(ctx, id) };
    const currentOf = (id) => SL.list(session.working, { includeHidden: true }).find((x) => x.id === id) || null;

    // ---------- changes (all through the version session: the same save bar and save algorithm) ----------

    function writeList(id, content) {
      session.set(SL.PATH(id), content);
      o.onChange();
    }

    function hide(id) {
      if (P.getAt(session.base, SL.PATH(id))) writeList(id, Object.assign(SL.contentOf(session.get(SL.PATH(id))), { hidden: true }));
      else { session.discard(SL.PATH(id)); o.onChange(); } // never saved: it (and the rows added to it) just disappears
    }

    /** Deletes a list with its rows for good (applies at save; a never-saved one just goes away). */
    async function erase(sl) {
      if (!(await root.VT.ui.permanentDelete.confirm('מחיקת רשימה', 'את הרשימה "' + (sl.name || '(ללא שם)') + '" וכל השורות שבה', 'המחיקה תתבצע בשמירה.'))) return;
      session.remove(SL.PATH(sl.id));
      o.onChange();
      update();
    }

    function restore(id) {
      writeList(id, Object.assign(SL.contentOf(session.get(SL.PATH(id))), { hidden: false }));
    }

    // ---------- forms ----------

    function closeForm() {
      editing = null;
      root.VT.dom.clear(formHost);
      addBtn.hidden = !canEdit;
      emptyHost.hidden = false;
    }

    function showForm(el) { root.VT.dom.mount(formHost, el); root.VT.ui.modal.focusFirst(el); }

    function formShell(title, fields, errors, submitLabel, onSubmit) {
      const form = h('div', { class: 'sidelists-form' }, h('h4', null, title), fields, errors,
        h('div', { class: 'sidelists-form-actions' },
          h('button', { type: 'button', class: 'btn btn-primary', onClick: onSubmit }, submitLabel),
          h('button', { type: 'button', class: 'btn btn-command', onClick: () => closeForm() }, 'ביטול')));
      root.VT.ui.modal.enterSubmits(form, onSubmit);
      return form;
    }

    function showErrors(errors, problems) {
      errors.textContent = problems.join(' · ');
      errors.hidden = problems.length === 0;
      return problems.length > 0;
    }

    // simple types first (text, tasks, links, risks), then the "מתקדם" heading and the rest (table, checklist, key-value, runbook); QA decision 51
    const SIMPLE_TYPES = ['list_text', 'list_tasks', 'list_links', 'list_risks'];
    const ADVANCED_TYPES = ['list_table', 'list_checklist', 'list_kv', 'list_runbook'];

    /** The type picker: one tile per list type with the builder palette's icon, label and description; a "מתקדם" heading splits the groups. */
    function typePicker(onPick) {
      const byId = {};
      F.catalog().filter((t) => t.group === 'lists').forEach((t) => { byId[t.id] = t; });
      const tileOf = (id) => byId[id] ? h('button', { type: 'button', class: 'tp-tile sidelists-type', 'aria-pressed': 'false', dataset: { type: id }, onClick: () => onPick(id) },
        K.typeTile(id, 'lg'), h('span', { class: 'tp-text' }, h('span', { class: 'tp-label' }, byId[id].label), h('span', { class: 'tp-desc' }, byId[id].description || ''))) : null;
      const simple = SIMPLE_TYPES.map(tileOf).filter(Boolean);
      const advanced = ADVANCED_TYPES.map(tileOf).filter(Boolean);
      const el = h('div', { class: 'sidelists-types-wrap', role: 'group', 'aria-label': 'סוג הרשימה' },
        h('div', { class: 'tp-grid sidelists-types' }, simple),
        h('h5', { class: 'sidelists-types-advanced' }, 'מתקדם'),
        h('div', { class: 'tp-grid sidelists-types' }, advanced));
      return { el, tiles: simple.concat(advanced) };
    }

    function openAddForm() {
      editing = 'new';
      const draft = { type: null, config: { columns: [] }, scope: scope() === 'personal' && viewer ? 'personal' : 'shared' }; // a personal list needs a signed-in owner
      const errors = h('div', { class: 'form-error', role: 'alert', hidden: true });
      const name = C.text('', () => {}, { 'aria-label': 'שם הרשימה', placeholder: 'שם הרשימה' });
      const columnsHost = h('div', { class: 'sidelists-columns' });
      const picker = typePicker((type) => {
        draft.type = type;
        picker.tiles.forEach((t) => { const on = t.dataset.type === type; t.setAttribute('aria-pressed', on ? 'true' : 'false'); t.className = 'tp-tile sidelists-type' + (on ? ' is-selected' : ''); });
        root.VT.dom.mount(columnsHost, type === 'list_table' ? CE.renderColumns(draft.config, { roles: [] }) : null);
      });
      // the scope is chosen here and never changes afterwards (the owner of a personal list is fixed at creation)
      // without a signed-in user there is nobody to own a personal list: only "משותף" is offered, with the reason (never a silent fallback)
      const scopeOptions = viewer ? [{ id: 'shared', label: 'משותף' }, { id: 'personal', label: 'אישי' }] : [{ id: 'shared', label: 'משותף' }];
      const scopeChoice = h('div', { class: 'sidelists-scope-choice' }, C.seg(scopeOptions, draft.scope, (id) => { draft.scope = id; }, { label: 'שיתוף הרשימה', small: true }),
        viewer ? null : h('span', { class: 'sidelists-scope-note muted' }, 'רשימה אישית דורשת משתמש מחובר'));
      const submit = () => {
        const input = { name: name.value, type: draft.type, config: draft.config, owner: draft.scope === 'personal' ? viewer : undefined };
        if (draft.scope === 'personal' && !viewer) { showErrors(errors, ['לא ניתן ליצור רשימה אישית ללא משתמש מחובר']); return; }
        if (showErrors(errors, SL.validate(input))) return;
        const created = SL.newList(session.working, input);
        writeList(created.id, created.content);
        closeForm();
        update();
      };
      addBtn.hidden = true;
      emptyHost.hidden = true;
      showForm(formShell('רשימה חדשה', [picker.el, name, scopeChoice, columnsHost], errors, 'הוספה', submit));
    }

    function openRenameForm(id) {
      editing = { rename: id };
      const cur = SL.contentOf(session.get(SL.PATH(id)));
      const errors = h('div', { class: 'form-error', role: 'alert', hidden: true });
      const name = C.text(cur.name, () => {}, { 'aria-label': 'שם הרשימה', placeholder: 'שם הרשימה' });
      const submit = () => {
        if (showErrors(errors, SL.validate({ name: name.value, type: cur.type, config: cur.config }))) return;
        writeList(id, Object.assign(cur, { name: name.value.trim() }));
        closeForm();
        update();
      };
      addBtn.hidden = true;
      emptyHost.hidden = true;
      showForm(formShell('שינוי שם הרשימה', [name], errors, 'שמירה', submit));
    }

    function openColumnsForm(id) {
      editing = { columns: id };
      const cur = SL.contentOf(session.get(SL.PATH(id)));
      const draft = { columns: E.deepClone(cur.config.columns || []) };
      const errors = h('div', { class: 'form-error', role: 'alert', hidden: true });
      const submit = () => {
        if (showErrors(errors, SL.validate({ name: cur.name, type: cur.type, config: draft }))) return;
        writeList(id, Object.assign(cur, { config: SL.configFor(cur.type, draft) }));
        closeForm();
        update();
      };
      addBtn.hidden = true;
      emptyHost.hidden = true;
      showForm(formShell('עמודות הטבלה: ' + cur.name, [CE.renderColumns(draft, { roles: [] })], errors, 'שמירה', submit));
    }

    // ---------- cards ----------

    /** The list widget of one list (the same editor as a list field), over the working copy; every row edit is its own element under the list. */
    function buildWidget(sl) {
      const id = sl.id;
      const env = {
        ctx, item: () => { const c = currentOf(id); if (c) cards[id].last = SL.asItem(c); return cards[id].last; }, doc: () => session.working, readOnly: !canEdit,
        setRow(rowId, content, note) { session.set(SL.ENTRY_PATH(id, rowId), content, note); o.onChange(); },
        patchValue() { /* a side list has no value element: no "no content" mark */ },
        discardRow(rowId) { session.discard(SL.ENTRY_PATH(id, rowId)); o.onChange(); },
        deleteRow(rowId) { session.remove(SL.ENTRY_PATH(id, rowId)); o.onChange(); },
        isSavedRow: (rowId) => !!P.getAt(session.base, SL.ENTRY_PATH(id, rowId)),
        now: () => ctx.now()
      };
      return canEdit ? LW.render(SL.asItem(sl), env) : FR.render(SL.asItem(sl), env); // not editable: plain data (SPEC 5.10), like a read-only field
    }

    function headParts(sl) {
      const marks = [];
      if (VE.isSideListDirty(session, sl.id)) marks.push(h('span', { class: 'dirty-marker' }, '● לא נשמר'));
      if (o.isStale(sl.id)) marks.push(h('span', { class: 'badge badge-overdue' }, 'השתנה ברקע'));
      if (sl.owner) marks.push(h('span', { class: 'badge badge-readonly sidelist-personal' }, 'אישי'));
      if (sl.hidden) marks.push(h('span', { class: 'badge badge-readonly' }, 'מוסתרת'));
      const btn = (label, fn) => h('button', { type: 'button', class: 'btn btn-command', onClick: fn }, label);
      const actions = !canEdit ? [] : [
        btn('שינוי שם', () => openRenameForm(sl.id)),
        sl.type === 'list_table' ? btn('עריכת עמודות', () => openColumnsForm(sl.id)) : null,
        sl.hidden ? btn('שחזור', () => { restore(sl.id); update(); }) : btn('הסתרה', () => { hide(sl.id); update(); }),
        btn('מחיקה', () => { erase(sl).catch((e) => root.VT.ui.toast.reportError('מחיקת רשימה', e)); })];
      return [K.typeTile(sl.type, 'sm'), h('h4', { class: 'sidelist-name' }, sl.name || '(ללא שם)'), h('span', { class: 'sidelist-type muted' }, K.typeLabel(sl.type)), marks, h('span', { class: 'sidelist-actions row-hover-actions' }, actions)];
    }

    /** @returns {{el:HTMLElement}} the (cached) card of a list; its head is redrawn when its marks change, its widget only when its columns change */
    function cardFor(sl) {
      let c = cards[sl.id];
      if (!c) {
        c = { headHost: h('div', { class: 'sidelist-head' }), body: h('fieldset', { class: 'sidelist-body', disabled: !canEdit || sl.hidden }), headKey: null, widgetKey: null, last: SL.asItem(sl) };
        c.el = h('li', { class: 'sidelist-card' }, c.headHost, c.body);
        cards[sl.id] = c;
      }
      const headKey = JSON.stringify([sl.name, sl.type, sl.hidden, sl.owner, VE.isSideListDirty(session, sl.id), o.isStale(sl.id), canEdit]);
      if (headKey !== c.headKey) { c.headKey = headKey; root.VT.dom.mount(c.headHost, headParts(sl)); }
      c.el.className = 'sidelist-card' + (sl.hidden ? ' is-hidden' : '');
      c.body.disabled = !canEdit || sl.hidden;
      const widgetKey = JSON.stringify(canEdit ? [sl.type, sl.config] : [sl.type, sl.config, SL.asItem(sl).value.entries]); // plain data is static: rebuilt whenever the rows change
      if (widgetKey !== c.widgetKey) { c.widgetKey = widgetKey; root.VT.dom.mount(c.body, buildWidget(sl)); }
      return c;
    }

    function paintPrint() {
      const sections = SL.printSections(session.working, textCtx);
      const key = JSON.stringify(sections);
      if (key === printKey) return;
      printKey = key;
      root.VT.dom.clear(printEl);
      if (!sections.length) return;
      printEl.appendChild(h('h3', null, 'רשימות צד'));
      sections.forEach((s) => printEl.appendChild(h('div', { class: 'sidelists-print-item' },
        h('h4', null, s.name + ' (' + s.typeLabel + ')'),
        h('table', { class: 'data lw-print' },
          h('thead', null, h('tr', null, s.headers.map((x) => h('th', null, x)))),
          h('tbody', null, s.rows.length ? s.rows.map((r) => h('tr', null, r.map((x) => h('td', null, x)))) : h('tr', null, h('td', { colspan: String(Math.max(1, s.headers.length)) }, '(אין שורות)')))))));
    }

    function update() {
      const doc = session.working;
      const all = SL.list(doc, { includeHidden: true, viewer, scope: scope() });
      const hiddenCount = all.filter((s) => s.hidden).length;
      const shown = state.showHidden ? all : all.filter((s) => !s.hidden);
      const skipped = SL.skippedCount(doc);
      warning.hidden = skipped === 0;
      warning.textContent = skipped ? skipped + ' רשימות צד פגומות דולגו' : '';
      hiddenToggle.hidden = hiddenCount === 0;
      hiddenToggle.textContent = state.showHidden ? 'הסתר מוסתרות' : 'הצג מוסתרות';
      if (editing === null) addBtn.hidden = !canEdit;
      addBtn.className = 'btn sidelists-add ' + (shown.length === 0 ? 'btn-primary' : 'btn-command');
      const live = {};
      const built = shown.map((sl) => { live[sl.id] = true; return cardFor(sl); });
      Object.keys(cards).forEach((id) => { if (!live[id]) delete cards[id]; });
      const key = JSON.stringify(shown.map((s) => s.id));
      if (key !== listKey) {
        listKey = key;
        const add = canEdit ? addBtn : null; // nobody who may not add gets the button at all
        if (!built.length) { root.VT.dom.mount(toolsEl, [hiddenToggle]); root.VT.dom.mount(emptyAction, [add]); } else root.VT.dom.mount(toolsEl, [add, hiddenToggle]);
        root.VT.dom.mount(listHost, built.map((c) => c.el));
        // empty state: an explanation, and the primary add button only for whoever may add
        root.VT.dom.mount(emptyHost, built.length ? null : C.emptyState({
          icon: 'info', title: 'אין רשימות צד', text: 'רשימות צד הן רשימות מידע חופשיות של הגירסה (משימות, קישורים, סיכונים ועוד). הן לא משפיעות על חישוב מצב הגירסה.',
          action: canEdit ? emptyAction : null
        }));
      }
      emptyHost.hidden = editing !== null;
      paintPrint();
    }

    update();
    return { el, update, printSection: () => printEl };
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.sideListsPanel = { create };
})(window);
