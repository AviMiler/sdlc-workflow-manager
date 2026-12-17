// A "form" (מידע כללי) component's tab in the team notebook (SPEC 5.13): the four fixed groups (purpose; dates and people; links; notes and risks) and the component's extra fields. What the version's details already hold (release date, stage target dates, managers, team, Jira, notes) is shown read-only with an "עריכת פרטים" link; the few editable base fields and the extra fields are edited in place through the notebook's session (the field engine and the list widget of the version form), or shown as plain text when the user may not edit.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const CF = root.VT.componentForm;
  const C = root.VT.ui.controls;
  const O = root.VT.ui.versionOptions;
  const VE = root.VT.versionEdit;
  const VA = root.VT.versionAccess;
  const SET = root.VT.settings;

  const EMPTY = '—';

  /**
   * @param {{cmpId:string, def:Object, session:Object, ctx:Object, editable:boolean, why:string, onChange:()=>void,
   *   onEditDetails:(()=>void)|null, onRemove:(()=>void)|null, onEditComponent:(()=>void)|null}} o
   *   editable: the user may edit now; why: the line shown when the tab is read-only for a reason the user should know ('' for none); onEditDetails: opens the version's "עריכת פרטים" (null when the user may not edit the details);
   *   onRemove: "הסרת הרכיב מהגירסה" (null when the user may not); onEditComponent: this component's library editor (components.manage holders, null otherwise)
   * @returns {{el:HTMLElement, update:()=>void}}
   */
  function create(o) {
    const { cmpId, def, session, ctx } = o;
    const fields = {}; // field id -> { host, sig, dirty, field }: the control currently built for it and the stored value it was built from
    const sigOf = (f) => JSON.stringify(CF.holderOf(session.working, cmpId, f.id));
    const pathsOf = (f) => Object.keys(session.dirty).filter((p) => p === CF.PATH(cmpId, f.id) || p.indexOf(CF.PATH(cmpId, f.id) + '.entries.') === 0);

    /** The field engine's environment over this component's data: every edit goes through the session and the notebook's save. */
    function envFor(f) {
      const item = () => CF.itemOf(session.working, cmpId, f);
      const wrote = () => { fields[f.id].sig = sigOf(f); o.onChange(); };
      return {
        ctx, item, doc: () => session.working, readOnly: !o.editable, now: () => ctx.now(),
        setData(partial, note) {
          const cur = item().value.data;
          session.set(CF.PATH(cmpId, f.id), { data: VE.mergeData(cur, partial) }, note);
          wrote();
        },
        setRow(rowId, content, note) { session.set(CF.ENTRY_PATH(cmpId, f.id, rowId), content, note); wrote(); },
        discardRow(rowId) { session.discard(CF.ENTRY_PATH(cmpId, f.id, rowId)); wrote(); },
        isSavedRow: (rowId) => !!root.VT.paths.getAt(session.base, CF.ENTRY_PATH(cmpId, f.id, rowId)),
        patchValue() { /* a general-info list has no "no content" mark */ }
      };
    }

    /** @returns {HTMLElement} the editor (or the plain value) of one field, built over its stored value now */
    function control(f) {
      const item = CF.itemOf(session.working, cmpId, f);
      const env = envFor(f);
      if (!o.editable) return root.VT.ui.fieldReadOnly.render(item, env);
      return root.VT.fieldTypes.isList(f.type) ? root.VT.ui.listWidget.render(item, env) : root.VT.ui.fieldRenderers.render(item, env);
    }

    function fieldBlock(f) {
      const host = h('div', { class: 'cmp-form-control' });
      const dirty = h('span', { class: 'dirty-marker', hidden: true });
      fields[f.id] = { host, dirty, field: f, sig: sigOf(f) };
      host.appendChild(control(f));
      return h('div', { class: 'cmp-form-field', role: 'group', 'aria-label': f.label }, h('div', { class: 'cmp-form-label' }, h('span', null, f.label), dirty), host);
    }

    // ---------- the parts read from the version's details ----------

    const dmy = (ymd) => root.VT.ui.versionHeader.dmy(ymd);
    const details = () => CF.detailsOf(session.working, VA.ownersOf(ctx.settings, session.working.meta.productId.value), VA.managersOf);
    const fact = (label, value) => h('div', { class: 'cmp-fact' }, h('dt', null, label), h('dd', null, value));
    const ltr = (text) => h('span', { class: 'ltr-num' }, text);

    function jiraNode(jira) {
      if (!jira) return EMPTY;
      return root.VT.ui.linkButton.create({ url: jira, label: '', canEdit: false, onUrl: () => {} }).el;
    }

    /** The "dates and people" facts. */
    function datesFacts(d) {
      const names = (ids) => ids.map((id) => O.userName(ctx, id)).join(', ');
      return h('dl', { class: 'cmp-facts' },
        fact('תאריך שחרור מתוכנן', d.plannedRelease ? ltr(dmy(d.plannedRelease)) : EMPTY),
        d.stages.length ? fact('יעדי השלבים', h('ul', { class: 'cmp-stage-dates' }, d.stages.map((s) => h('li', null, s.title + ': ', ltr(dmy(s.date)))))) : fact('יעדי השלבים', EMPTY),
        fact('מנהלי הגירסה', names(d.managers) || EMPTY),
        fact('צוות', d.team.length ? h('ul', { class: 'cmp-team' }, d.team.map((t) => h('li', null, SET.roleName(ctx.settings, t.position) + ': ' + names(t.users)))) : EMPTY));
    }

    const detailsLink = o.onEditDetails ? h('button', { type: 'button', class: 'link-btn cmp-edit-details', onClick: () => o.onEditDetails() }, 'עריכת פרטים') : null;
    const datesBody = h('div', { class: 'cmp-from-details' });
    const jiraBody = h('div', { class: 'cmp-from-details' });
    const notesBody = h('div', { class: 'cmp-from-details' });

    function paintDetails() {
      const d = details();
      root.VT.dom.mount(datesBody, datesFacts(d), h('p', { class: 'muted cmp-from-note' }, 'מפרטי הגירסה', detailsLink ? ' · ' : null, detailsLink));
      root.VT.dom.mount(jiraBody, h('dl', { class: 'cmp-facts' }, fact('קישור Jira', jiraNode(d.jira))));
      root.VT.dom.mount(notesBody, h('dl', { class: 'cmp-facts' }, fact('הערות הגירסה', d.notes ? h('div', { class: 'ro-value' }, d.notes) : EMPTY)));
    }

    // ---------- groups ----------

    const group = (id, label, ...children) => h('section', { class: 'cmp-form-group', 'aria-labelledby': 'cmp-grp-' + cmpId + '-' + id }, h('h4', { id: 'cmp-grp-' + cmpId + '-' + id, class: 'cmp-form-group-title' }, label), children);
    const baseBlock = (id) => fieldBlock(CF.BASE_FIELDS.find((b) => b.id === id));
    const extras = CF.visibleExtras(def);

    const el = h('div', { class: 'cmp-form' },
      h('div', { class: 'plan-head' },
        h('div', { class: 'plan-title-row' }, h('div', { class: 'plan-titles' }, h('h3', { class: 'plan-name' }, def.name), def.description ? h('p', { class: 'plan-desc muted' }, def.description) : null),
          o.onRemove || o.onEditComponent ? h('div', { class: 'plan-tools' }, C.menu({ icon: 'more', title: 'פעולות נוספות' }, [
            o.onEditComponent ? { label: 'עריכת הרכיב בספרייה', icon: 'settings', onSelect: o.onEditComponent } : null,
            o.onRemove && o.onEditComponent ? 'separator' : null,
            o.onRemove ? { label: 'הסרת הרכיב מהגירסה', icon: 'trash', danger: true, onSelect: o.onRemove } : null
          ].filter(Boolean))) : null),
        o.why ? h('div', { class: 'plan-readonly', role: 'note' }, C.icon('info'), h('span', null, o.why)) : null),
      h('div', { class: 'plan-body cmp-form-body' },
        group('purpose', CF.GROUPS[0].label, baseBlock(CF.BASE.PURPOSE)),
        group('dates', CF.GROUPS[1].label, datesBody),
        group('links', CF.GROUPS[2].label, jiraBody, baseBlock(CF.BASE.LINKS)),
        group('risks', CF.GROUPS[3].label, notesBody, baseBlock(CF.BASE.RISKS)),
        extras.length ? group('extra', 'שדות נוספים', extras.map(fieldBlock)) : null));

    function update() {
      paintDetails();
      Object.keys(fields).forEach((id) => {
        const x = fields[id];
        if (sigOf(x.field) !== x.sig) { // changed from outside this tab (discard, refresh, a saved merge): the control is rebuilt over the stored value
          x.sig = sigOf(x.field);
          root.VT.dom.mount(x.host, control(x.field));
        }
        const n = o.editable ? pathsOf(x.field).length : 0;
        x.dirty.hidden = !n;
        x.dirty.textContent = n ? '● לא נשמר' : '';
      });
    }

    update();
    return { el, update };
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.formPanel = { create };
})(window);
