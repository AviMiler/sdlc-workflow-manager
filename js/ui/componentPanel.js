// A component's tab in the team notebook (SPEC 5.13): its name and description, then its visible blocks in the builder's order: a field group (1, 2 or 3 columns; a wide field takes the full row) edited in place through the field-type engine (a value entered under an older field type is shown frozen by that type, with "עריכה" for an empty editor of the current type), or a table (js/ui/componentTable.js). Full screen, the tab's "⋯" (show removed rows, edit the component in the library, remove it from the version). Also draws the builder's live preview (over a throw-away session, no tools).
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const CL = root.VT.componentLibrary;
  const CB = root.VT.componentBlocks;
  const CD = root.VT.componentData;
  const C = root.VT.ui.controls;

  /** @returns {{showHidden:boolean}} a fresh per-component view state (lives in the version form's view, not saved) */
  const newState = () => ({ showHidden: false });

  /**
   * @param {{cmpId:string, def:Object, session:Object, ctx:Object, editable:boolean, why:string, state:{showHidden:boolean}, onChange:()=>void, isStale?:(path:string)=>boolean,
   *   fullScreen?:{get:()=>boolean, set:(on:boolean)=>void}|null, onRemove?:(()=>void)|null, onDelete?:(()=>void)|null, onEditComponent?:(()=>void)|null, preview?:boolean}} o
   *   editable: the user may edit now; why: the line shown when the tab is read-only for a reason the user should know ('' for none);
   *   onRemove: "הסרת הרכיב מהגירסה", onDelete: "מחיקה" of it with its data (both null when the user may not); onEditComponent: a link to this component's editor (components.manage holders, null otherwise); preview: the builder's preview (no tools)
   * @returns {{el:HTMLElement, update:()=>void}}
   */
  function create(o) {
    const { cmpId, def, session, ctx, state } = o;
    const blocks = CL.visibleBlocks(def);
    const focus = { nodes: {} };
    const isStale = o.isStale || (() => false);
    const fields = {}; // field id -> { host, dirty, field, sig }: the control built for it and the stored value it was built from
    const sigOf = (f) => JSON.stringify([CD.valueOf(session.working, cmpId, f.id), CD.valueKindOf(session.working, cmpId, f.id)]);

    const fullBtn = o.fullScreen ? h('button', { type: 'button', class: 'btn btn-command cmp-full', onClick: () => o.fullScreen.set(!o.fullScreen.get()) }) : null;
    const hasTable = blocks.some((b) => b.type === 'table');
    const menuItems = [
      hasTable ? { label: state.showHidden ? 'הסתרת שורות שהוסרו' : 'הצגת שורות שהוסרו', icon: 'eye', onSelect: () => { state.showHidden = !state.showHidden; o.onChange(); } } : null,
      o.onEditComponent ? { label: 'עריכת הרכיב בספרייה', icon: 'settings', onSelect: o.onEditComponent } : null,
      o.onRemove ? 'separator' : null,
      o.onRemove ? { label: 'הסרת הרכיב מהגירסה', icon: 'trash', danger: true, onSelect: o.onRemove } : null,
      o.onDelete ? { label: 'מחיקה', icon: 'x', danger: true, onSelect: o.onDelete } : null
    ].filter(Boolean);
    const tools = o.preview ? null : h('div', { class: 'cmp-tab-tools' }, fullBtn, menuItems.length ? C.menu({ icon: 'more', title: 'פעולות נוספות' }, menuItems) : null);

    /** The field-type engine's environment over this component's data: every edit goes through the session and the notebook's save. */
    function envFor(f) {
      const item = () => CD.fieldItem(session.working, cmpId, f);
      return {
        ctx, item, doc: () => session.working, readOnly: !o.editable, now: () => ctx.now(), preview: !!o.preview,
        setData(partial, note) {
          const merge = root.VT.versionEdit ? root.VT.versionEdit.mergeData : (cur, p) => Object.assign({}, cur, p);
          session.set(CD.FIELD_PATH(cmpId, f.id), CD.valueContent(session.working, cmpId, f, partial, merge), note);
          fields[f.id].sig = sigOf(f);
          o.onChange();
        },
        setEntry() { /* no component field has entries */ }, setRow() {}, discardRow() {}, isSavedRow: () => false, patchValue() {}
      };
    }

    /**
     * @param {boolean} [fresh] the user chose "עריכה" on a frozen value: an empty editor of the current type
     * @returns {HTMLElement} the editor (or the plain value) of one field, built over its stored value now; a value entered under an older type is shown read-only by that type, with "עריכה"
     */
    function control(f, fresh) {
      const env = envFor(f);
      const frozen = fresh ? null : CD.frozenItem(session.working, cmpId, f);
      if (frozen) {
        const old = CD.frozenFieldKind(session.working, cmpId, f);
        const host = h('div', { class: 'cmp-field-frozen' });
        const note = h('div', { class: 'muted cmp-frozen-note' }, 'הוזן כ' + CB.fieldLabel(old) + '. עריכה תחליף את הערך לפי הסוג הנוכחי (' + CB.fieldLabel(f.type) + ').');
        const edit = o.editable ? h('button', { type: 'button', class: 'btn btn-ghost btn-small cmp-frozen-edit', 'aria-label': 'עריכת ' + f.label + ' לפי הסוג החדש', onClick: () => root.VT.dom.mount(host, control(f, true)) }, 'עריכה') : null;
        root.VT.dom.mount(host, root.VT.ui.fieldReadOnly.render(frozen, Object.assign({}, env, { readOnly: true, item: () => frozen })), note, edit);
        return host;
      }
      const item = CD.fieldItem(session.working, cmpId, f);
      return o.editable ? root.VT.ui.fieldRenderers.render(item, env) : root.VT.ui.fieldReadOnly.render(item, env);
    }

    function fieldCell(f) {
      const host = h('div', { class: 'cmp-field-control' });
      const dirty = h('span', { class: 'dirty-marker', hidden: true });
      fields[f.id] = { host, dirty, field: f, sig: sigOf(f) };
      host.appendChild(control(f));
      return h('div', { class: 'cmp-field' + (f.wide ? ' is-wide' : ''), role: 'group', 'aria-label': f.label }, h('div', { class: 'cmp-field-label' }, h('span', null, f.label), dirty), host);
    }

    function fieldsBlock(b) {
      const list = CB.visibleFields(b);
      const layout = b.config && CB.LAYOUTS.indexOf(b.config.layout) !== -1 ? b.config.layout : 1;
      return h('section', { class: 'cmp-block cmp-block-fields', 'aria-label': b.title || 'שדות' },
        b.title ? h('h4', { class: 'cmp-block-title' }, b.title) : null,
        list.length ? h('div', { class: 'cmp-fields cmp-cols-' + layout }, list.map(fieldCell)) : h('p', { class: 'muted' }, 'בקבוצה עדיין אין שדות.'));
    }

    const tables = [];
    const blockEls = blocks.map((b) => {
      if (b.type === 'fields') return fieldsBlock(b);
      const t = root.VT.ui.componentTable.create({ cmpId, block: b, session, ctx, editable: o.editable, showHidden: () => state.showHidden, onChange: o.onChange, isStale, focus });
      tables.push(t);
      return t.el;
    });

    const noBlocks = blocks.length ? null : C.emptyState({
      icon: 'components', title: 'ברכיב עדיין אין תוכן', text: 'השדות והטבלאות מוגדרים בספריית הרכיבים, ומשם הם מופיעים בכל הגירסאות.',
      action: o.onEditComponent ? h('button', { type: 'button', class: 'btn btn-secondary', onClick: o.onEditComponent }, 'עריכת הרכיב') : null
    });
    const skipped = h('div', { class: 'banner banner-warn cmp-skipped', role: 'status', hidden: true });

    const el = h('div', { class: 'cmp-tab' + (o.preview ? ' is-preview' : '') },
      h('div', { class: 'cmp-tab-head' },
        h('div', { class: 'cmp-tab-title-row' }, h('div', { class: 'cmp-tab-titles' }, h('h3', { class: 'cmp-tab-name' }, def.name || 'רכיב'), def.description ? h('p', { class: 'cmp-tab-desc muted' }, def.description) : null), tools),
        o.why ? h('div', { class: 'cmp-tab-readonly', role: 'note' }, C.icon('info'), h('span', null, o.why)) : null),
      h('div', { class: 'cmp-tab-body' }, skipped, noBlocks, blockEls));

    function update() {
      if (fullBtn) {
        const full = o.fullScreen.get();
        root.VT.dom.mount(fullBtn, C.icon(full ? 'collapse' : 'expand'), full ? 'חזרה' : 'מסך מלא');
        fullBtn.setAttribute('aria-pressed', full ? 'true' : 'false');
      }
      Object.keys(fields).forEach((id) => {
        const x = fields[id];
        if (sigOf(x.field) !== x.sig) { // changed from outside this tab (discard, refresh, a saved merge): the control is rebuilt over the stored value
          x.sig = sigOf(x.field);
          root.VT.dom.mount(x.host, control(x.field));
        }
        const dirty = o.editable && !o.preview && !!session.dirty[CD.FIELD_PATH(cmpId, id)];
        x.dirty.hidden = !dirty;
        x.dirty.textContent = dirty ? '● לא נשמר' : '';
      });
      tables.forEach((t) => t.update());
      const bad = CD.skippedCount(session.working, cmpId);
      skipped.hidden = !bad;
      skipped.textContent = bad ? (bad === 1 ? 'שורה אחת פגומה ולא מוצגת.' : bad + ' שורות פגומות ולא מוצגות.') + ' הקובץ לא נדרס.' : '';
    }

    update();
    return { el, update };
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.componentPanel = { create, newState };
})(window);
