// Process builder field inspector (left panel): live preview of the draft, tabs כללי / הגדרות סוג / תלויות, inline validation and Apply/Cancel; also adds a new field from a picked type.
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
  const AL = root.VT.accessLists;
  const IDS = root.VT.ids;
  const DECISION = ['approval', 'gonogo'];
  const positionRows = (ids) => ids.map((id) => ({ kind: 'position', id }));

  /**
   * @typedef {{type:string, label:string, help:string, requirement:string, allowNA:boolean, dueOffsetDays:number|null,
   *   dependsOn:Object[], config:Object, fill:string[], approve:string[]}} FieldDraft fill / approve = the position ids of the responsible / approvers lists (template builder)
   */

  /** @param {string} type @returns {FieldDraft} an empty draft for a new field of `type` */
  function blankDraft(type) {
    return { type, label: '', help: '', requirement: 'warn', allowNA: false, dueOffsetDays: null, dependsOn: [], config: F.defaultConfig(type), fill: [], approve: [] };
  }

  /**
   * @param {Object} b builder @param {{kind:'item', id:string}|{kind:'new-item', stageId:string, type:string}} sel
   * @returns {FieldDraft|null} the draft for the selection (null when the field no longer exists)
   */
  function makeDraft(b, sel) {
    if (sel.kind === 'new-item') return blankDraft(sel.type);
    const f = P.findItem(b.session.working, sel.id);
    if (!f) return null;
    const def = E.contentOf(f.item.def);
    const draft = blankDraft(def.type);
    Object.keys(draft).forEach((k) => { if (def[k] !== undefined) draft[k] = E.deepClone(def[k]); });
    const lists = AL.accessOf(f.item);
    draft.fill = lists.responsible.filter((e) => e.kind === 'position').map((e) => e.id);
    draft.approve = lists.approvers.filter((e) => e.kind === 'position').map((e) => e.id);
    return draft;
  }

  /** @param {FieldDraft} d @returns {Object} def props for structure.addField / patchDef */
  function toProps(d) {
    const props = { label: String(d.label || '').trim(), help: d.help || '', config: FC.clean(d.type, d.config) };
    if (!F.isDisplayOnly(d.type)) Object.assign(props, { requirement: d.requirement, allowNA: !!d.allowNA, dueOffsetDays: d.dueOffsetDays, dependsOn: d.dependsOn });
    return props;
  }

  /** @param {FieldDraft} d @returns {{responsible:Object[], approvers?:Object[]}} the access content the draft's position lists stand for (template builder) */
  function draftAccess(d) {
    const out = { responsible: positionRows(d.fill) };
    if (DECISION.indexOf(d.type) !== -1) out.approvers = positionRows(d.approve);
    return out;
  }

  /** @param {Object} b @param {string} itemId @returns {(entryId:string)=>boolean} true for options/entries/table columns (and their options) present in the saved field */
  function savedEntries(b, itemId) {
    const f = itemId ? P.findItem(b.session.base, itemId) : null;
    const cfg = f ? f.item.def.config || {} : {};
    const columns = cfg.columns || [];
    const colOptions = columns.reduce((all, c) => all.concat(c.options || []), []);
    const ids = (cfg.options || []).concat(cfg.entries || [], columns, colOptions).map((x) => x.id);
    return (id) => ids.indexOf(id) !== -1;
  }

  /** @param {Object} item @returns {{responsible:Object[], approvers?:Object[]}} the lists of the field as stored, in the shape draftAccess produces */
  function accessNow(item) {
    const a = AL.accessOf(item);
    const out = { responsible: a.responsible.filter((e) => e.kind === 'position').map((e) => ({ kind: e.kind, id: e.id })) };
    if (DECISION.indexOf(item.def.type) !== -1) out.approvers = a.approvers.filter((e) => e.kind === 'position').map((e) => ({ kind: e.kind, id: e.id }));
    return out;
  }

  /**
   * The "who fills / who approves" rows. A template lists POSITIONS (checkbox groups; empty fill = every member of the version, empty approvers = nobody approves); inside a version the lists
   * belong to the "אחריות וחברים" tab, so they are shown read-only here.
   * @param {Object} b builder @param {FieldDraft} d @param {Object|null} item the stored field (null for a new one) @returns {HTMLElement}
   */
  function accessRows(b, d, item) {
    const CH = root.VT.ui.accessChips;
    const decision = DECISION.indexOf(d.type) !== -1;
    if (b.kind === 'template') {
      return h('div', null,
        C.row('תפקידים ממלאים', CH.positionChecks(b.ctx, d.fill), 'ריק: כל חברי הגירסה'),
        decision ? C.row('תפקידים מאשרים', CH.positionChecks(b.ctx, d.approve), 'ריק: אין מאשרים') : null);
    }
    const a = item ? AL.accessOf(item) : { responsible: [], approvers: [] };
    return h('div', null,
      C.row('ממלאים', CH.chips(b.ctx, a.responsible, { readOnly: true, emptyText: 'כל חברי הגירסה' }), 'מנוהל בטאב "אחריות וחברים"'),
      decision ? C.row('מאשרים', CH.chips(b.ctx, a.approvers, { readOnly: true, emptyText: 'לא הוגדרו מאשרים' })) : null);
  }

  /**
   * The inspector for the selected (or new) field. Edits stay in b.state.draft until Apply.
   * @param {Object} b builder (see structureEditor.js) @returns {HTMLElement}
   */
  function render(b) {
    const sel = b.state.selection;
    const adding = sel.kind === 'new-item';
    const d = b.state.draft;
    const display = F.isDisplayOnly(d.type);
    const roles = root.VT.settings.positionsOf(b.ctx.settings).list;
    const stage = P.findStage(b.session.working, adding ? sel.stageId : P.findItem(b.session.working, sel.id).stage.id);

    const stale = b.state.stale ? h('div', { class: 'banner banner-warn b-stale', role: 'alert' }, 'השדה עודכן בינתיים על ידי אחר — בדקו לפני החלה. ',
      h('button', { type: 'button', class: 'btn btn-small', onClick: () => b.reload() }, 'טען מחדש')) : null;
    const previewHost = h('div', { class: 'b-inspector-preview-body' });
    const drawPreview = () => root.VT.dom.mount(previewHost, PV.fieldPreview(d, b.ctx));
    drawPreview();
    const errorBox = h('div', { class: 'form-error', role: 'alert', hidden: true });
    const showErrors = (list) => { errorBox.textContent = list.join(' · '); errorBox.hidden = list.length === 0; };

    const general = [
      C.row(d.type === 'embed' ? 'כותרת המסך' : display ? 'שם פנימי (לא מוצג בטופס)' : 'שם השדה', C.text(d.label, (v) => { d.label = v; })),
      C.row('הסבר', C.textarea(d.help, (v) => { d.help = v; }, { rows: '2', placeholder: 'טקסט עזרה שמוצג מתחת לשם השדה' }))
    ];
    if (!display) {
      general.push(C.row('דרישה', C.seg(K.REQUIREMENTS, d.requirement, (v) => { d.requirement = v; }, { label: 'רמת הדרישה' })));
      general.push(accessRows(b, d, adding ? null : P.findItem(b.session.working, sel.id).item));
      if (b.kind === 'template') {
        general.push(C.row('מועד יעד (ימים ביחס לתאריך השחרור)', C.numberInput(d.dueOffsetDays, (n) => { d.dueOffsetDays = n; }, { int: true }), 'למשל ‎-5 = חמישה ימים לפני השחרור. ריק = ללא מועד.'));
      }
      general.push(C.switch('מותר לסמן "לא רלוונטי" (עם סיבה)', d.allowNA, (on) => { d.allowNA = on; }));
    }
    const schema = FC.schemaFor(d.type);
    const configPanel = schema.length ? root.VT.ui.configEditors.render(d.type, d.config, { roles, isSaved: savedEntries(b, adding ? null : sel.id) })
      : C.emptyState({ icon: 'settings', title: 'אין הגדרות נוספות', text: 'לסוג "' + K.typeLabel(d.type) + '" אין הגדרות ייחודיות.' });
    const depsPanel = display ? null : root.VT.ui.depsEditor.render({
      candidates: ST.itemCandidates(b.session.working, adding ? '__new__' : sel.id), deps: d.dependsOn, key: 'itemId', title: 'תלות בשדות אחרים',
      onChange: (deps) => { d.dependsOn = deps; }
    });

    const tabs = [{ id: 'general', label: 'כללי', body: general }, { id: 'config', label: 'הגדרות סוג', body: configPanel }];
    if (depsPanel) tabs.push({ id: 'deps', label: 'תלויות', body: depsPanel });
    if (!tabs.some((t) => t.id === b.state.tab)) b.state.tab = 'general';
    const panels = tabs.map((t) => h('div', { class: 'b-tab-panel', role: 'tabpanel', 'aria-label': t.label, hidden: t.id !== b.state.tab }, t.body));
    const tabBtns = tabs.map((t, i) => h('button', {
      type: 'button', role: 'tab', class: 'b-tab' + (t.id === b.state.tab ? ' is-active' : ''), 'aria-selected': t.id === b.state.tab ? 'true' : 'false',
      onClick: () => {
        b.state.tab = t.id;
        tabBtns.forEach((x, j) => { const on = j === i; x.className = 'b-tab' + (on ? ' is-active' : ''); x.setAttribute('aria-selected', on ? 'true' : 'false'); panels[j].hidden = !on; });
      }
    }, t.label));

    function apply() {
      const errs = ST.validateItemDef(d);
      showErrors(errs);
      if (errs.length) return;
      if (adding) {
        const props = toProps(d);
        const access = draftAccess(d);
        if (b.kind === 'template' && !F.isDisplayOnly(d.type) && (access.responsible.length || (access.approvers || []).length)) props.access = access;
        const id = ST.addField(b.session, sel.stageId, d.type, props, b.ctx.user, b.ctx.now());
        b.commit({ kind: 'item', id });
      } else {
        ST.patchDef(b.session, 'item', sel.id, toProps(d));
        if (b.kind === 'template' && !F.isDisplayOnly(d.type)) {
          const next = draftAccess(d);
          if (!E.contentEquals(next, accessNow(P.findItem(b.session.working, sel.id).item))) b.session.set('item:' + sel.id + '.access', next);
        }
        b.commit(sel);
      }
    }

    const form = h(b.readOnly ? 'fieldset' : 'div', { class: 'b-inspector-form', disabled: b.readOnly ? true : null },
      h('div', { class: 'b-tabs', role: 'tablist', 'aria-label': 'הגדרות השדה' }, tabBtns), panels);
    // live preview and validation follow every edit (input/change events bubble up from the controls)
    const onEdit = () => { drawPreview(); if (!errorBox.hidden) showErrors(ST.validateItemDef(d)); };
    form.addEventListener('input', onEdit);
    form.addEventListener('change', onEdit);
    form.addEventListener('click', onEdit);

    return h('div', { class: 'b-inspector-inner' },
      h('div', { class: 'b-inspector-head' },
        K.typeTile(d.type, 'lg'),
        h('div', { class: 'b-inspector-titles' },
          h('h3', null, adding ? 'שדה חדש' : (d.label || K.typeLabel(d.type))),
          h('span', { class: 'muted' }, K.typeLabel(d.type) + (stage ? ' · ' + (IDS.isDetailsStage(stage) ? 'בקבוצה' : 'בשלב') + ' "' + stage.def.title + '"' : adding && sel.stageId === IDS.DETAILS_STAGE_ID ? ' · בקבוצה "' + ST.DETAILS_TITLE + '"' : ''))),
        K.iconBtn('close', 'סגירת הפאנל', () => b.cancel())),
      stale,
      h('section', { class: 'b-inspector-preview', 'aria-label': 'תצוגה מקדימה' }, h('div', { class: 'b-inspector-label' }, 'תצוגה מקדימה'), previewHost),
      form,
      errorBox,
      b.readOnly ? null : h('div', { class: 'b-inspector-foot' },
        h('button', { type: 'button', class: 'btn btn-primary', onClick: apply }, adding ? 'הוספה' : 'החל'),
        h('button', { type: 'button', class: 'btn btn-ghost', onClick: () => b.cancel() }, 'ביטול'),
        adding ? null : h('span', { class: 'muted b-inspector-hint' }, 'סוג השדה אינו ניתן לשינוי. להחלפה: הסתירו והוסיפו שדה חדש.')));
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.builderFieldInspector = { makeDraft, render };
})(window);
