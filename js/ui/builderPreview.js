// Process builder previews: a field's real value editor over a throw-away item (compact and disabled on cards, live in the inspector), and the whole-process "as a filler sees it" preview; nothing is ever saved.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const E = root.VT.elements;
  const F = root.VT.fieldTypes;
  const ST = root.VT.structure;
  const K = root.VT.ui.builderKit;

  /**
   * A FieldEnv (see fieldRenderers.js) that keeps edits on the throw-away item only, so editors behave but nothing reaches a session.
   * @param {Object} item throw-away item @param {Object} ctx app context @returns {Object}
   */
  function scratchEnv(item, ctx) {
    const merge = (cur, partial) => (root.VT.versionEdit ? root.VT.versionEdit.mergeData(cur, partial) : Object.assign({}, cur, partial));
    return {
      ctx,
      preview: true,
      item: () => item,
      setData: (partial) => { item.value.data = merge(item.value.data, partial); },
      setEntry: (key, partial) => {
        const cur = (item.value.entries[key] && item.value.entries[key].data) || {};
        item.value.entries[key] = { data: merge(cur, partial) };
      },
      setRow: (rowId, content) => { item.value.entries[rowId] = E.deepClone(content); },
      patchValue: (partial) => { Object.assign(item.value, E.deepClone(partial)); },
      discardRow: (rowId) => { delete item.value.entries[rowId]; },
      isSavedRow: () => false,
      now: () => new Date(),
      decide: (input) => {
        const answer = input.vote !== undefined ? { vote: input.vote } : { decision: input.decision };
        if (input.entryKey) item.value.entries[input.entryKey] = { data: Object.assign(answer, { comment: input.comment || '' }) };
        else item.value.data = { decision: input.decision, comment: input.comment || '' };
        return { ok: true };
      }
    };
  }

  /** @param {Object} def item def content (draft or element) @param {Object} [access] who performs it (go/no-go and "all" approvals draw a slot per position) @returns {Object} a throw-away item with an empty value */
  const scratchItem = (def, access) => ({ id: 'itm_preview0', def: Object.assign(E.contentOf(def), { config: E.deepClone(def.config || {}) }), access: access ? E.deepClone(access) : undefined, value: { data: {}, entries: {}, na: null } });

  /**
   * The real editor of a field type over an empty throw-away value.
   * @param {Object} def item def (draft or element) @param {Object} ctx app context @param {{live?:boolean, access?:Object}} [o] live = interactive (default: disabled, look only); access = the field's performers
   * @returns {HTMLElement}
   */
  function fieldPreview(def, ctx, o) {
    const live = !!(o && o.live);
    const item = scratchItem(def, o && o.access);
    let node;
    try {
      node = root.VT.ui.fieldRenderers.render(item, scratchEnv(item, ctx));
    } catch (e) {
      node = h('span', { class: 'muted' }, 'אין תצוגה מקדימה לשדה זה');
    }
    root.VT.ui.controls.nameFields(node, def.label || 'תצוגה מקדימה');
    if (!live) K.disableTree(node);
    return h('div', { class: 'b-field-preview' + (live ? ' is-live' : ''), inert: live ? null : '', 'aria-hidden': live ? null : 'true' }, node);
  }

  /** One field as the form shows it: label (with a required mark), help line and the live editor. */
  function previewRow(item, ctx) {
    const d = item.def;
    if (F.isDisplayOnly(d.type)) return h('div', { class: 'b-pv-row is-display' }, fieldPreview(d, ctx, { live: true }));
    return h('div', { class: 'b-pv-row' },
      h('div', { class: 'b-pv-label' }, d.label, d.requirement === 'block' ? h('span', { class: 'required-mark', 'aria-hidden': 'true' }, '*') : null),
      d.help ? h('div', { class: 'b-pv-help' }, d.help) : null,
      fieldPreview(d, ctx, { live: true, access: item.access }));
  }

  /**
   * The whole process (visible stages and fields) with empty values, as the version form would show it.
   * @param {Object} doc template or version document (session.working) @param {Object} ctx app context @returns {HTMLElement}
   */
  function processPreview(doc, ctx) {
    const stages = ST.stagesOf(doc).filter((s) => !s.def.hidden);
    let n = 0;
    return h('div', { class: 'b-preview-process' },
      h('div', { class: 'banner banner-info b-preview-note', role: 'note' }, 'תצוגה מקדימה: כך ייראה הטופס למי שממלא אותו. אפשר לנסות את השדות, דבר לא נשמר.'),
      stages.length ? stages.map((s) => {
        const items = ST.itemsOf(s).filter((x) => !x.def.hidden);
        return h('section', { class: 'b-pv-stage' },
          h('header', { class: 'b-pv-stage-head' }, h('span', { class: 'b-num' }, String(++n)), h('h3', null, s.def.title)),
          s.def.description ? h('p', { class: 'b-pv-help' }, s.def.description) : null,
          items.length ? items.map((x) => previewRow(x, ctx)) : h('p', { class: 'muted' }, 'אין שדות בשלב'));
      }) : h('p', { class: 'muted' }, 'אין שלבים להצגה'));
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.builderPreview = { fieldPreview, processPreview };
})(window);
