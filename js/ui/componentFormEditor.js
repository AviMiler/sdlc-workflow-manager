// The library editor's two cards for a "form" (מידע כללי) component (SPEC 5.13): the fixed base (read-only: what the four groups show and where it comes from) and the extra fields (add with a type, rename, reorder, a select's options, hide / restore a saved field or remove a new one). Edits go to the component editor's session; the editor owns the save bar.
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const C = VT.ui.controls;
  const CL = VT.componentLibrary;
  const CF = VT.componentForm;
  const E = VT.elements;
  const modal = VT.ui.modal;

  /** What each base group shows, in the order of CF.GROUPS (Hebrew; "מפרטי הגירסה" = read from the version, never copied). */
  const BASE_TEXT = {
    purpose: [{ text: 'מטרה ותיאור הגירסה', note: 'טקסט חופשי, נערך בגירסה' }],
    dates: [
      { text: 'תאריך שחרור מתוכנן', note: 'מפרטי הגירסה' }, { text: 'תאריך יעד לכל שלב', note: 'מפרטי הגירסה' },
      { text: 'מנהלי הגירסה והצוות', note: 'מפרטי הגירסה' }
    ],
    links: [{ text: 'קישור Jira', note: 'מפרטי הגירסה' }, { text: 'קישורים נוספים', note: 'רשימה שנערכת בגירסה' }],
    risks: [{ text: 'הערות הגירסה', note: 'מפרטי הגירסה' }, { text: 'סיכונים ובעיות', note: 'רשימה שנערכת בגירסה; הסיכונים הפתוחים מופיעים ב"סיכום"' }]
  };

  /** @returns {HTMLElement} the base card: the four groups with what each one shows and which parts come from the version's details */
  function baseCard() {
    const groups = CF.GROUPS.map((g) => h('li', { class: 'cmp-base-group' },
      h('b', null, g.label),
      h('ul', { class: 'cmp-base-items' }, BASE_TEXT[g.id].map((x) => h('li', null, x.text, ' ', h('span', { class: 'muted' }, '· ' + x.note))))));
    return h('section', { class: 'card cmp-ed-card cmp-base', 'aria-labelledby': 'cmp-base-title' },
      h('h3', { id: 'cmp-base-title' }, 'בסיס קבוע'),
      h('p', { class: 'muted' }, 'הבסיס זהה בכל רכיבי "מידע כללי" ואינו ניתן לשינוי. תאריכים, אחראים, קישור Jira והערות מוצגים לקריאה מתוך פרטי הגירסה, בלי שכפול. אחרי הבסיס מופיעים השדות הנוספים שמוגדרים כאן.'),
      h('ol', { class: 'cmp-base-groups' }, groups));
  }

  /** @returns {Promise<{label:string, type:string}|null>} the name and type of a new extra field (a modal) */
  function askNewField() {
    let type = CF.EXTRA_TYPES[0];
    const name = h('input', { type: 'text', 'aria-label': 'שם השדה', placeholder: 'למשל: מספר build' });
    const types = C.select(CF.EXTRA_TYPES.map((t) => ({ id: t, label: CF.typeLabel(t) })), type, (v) => { type = v; });
    types.setAttribute('aria-label', 'סוג השדה');
    const body = h('div', { class: 'cmp-new' }, h('div', { class: 'form-row' }, h('label', null, 'שם'), name), h('div', { class: 'form-row' }, h('label', null, 'סוג'), types),
      h('p', { class: 'muted' }, 'סוג השדה לא משתנה אחרי היצירה.'));
    return modal.open({
      title: 'שדה חדש', body, buttons: [{ label: 'הוספה', kind: 'primary', value: 'ok' }, { label: 'ביטול', value: null }],
      validate: (v) => (v === 'ok' && !name.value.trim() ? 'יש לתת לשדה שם' : null),
      result: (v) => (v === 'ok' ? { label: name.value.trim(), type } : null)
    });
  }

  /**
   * @param {{session:Object, readOnly:boolean, setError:(key:string, msg:HTMLElement, text:string)=>void, touched:()=>void, draw:()=>void, guard:(label:string, fn:()=>*)=>()=>void}} ed the component editor's shared parts
   * @returns {HTMLElement} the extra-fields card
   */
  function fieldsCard(ed) {
    const { session, readOnly } = ed;
    const all = () => CL.normalize(session.working).fields;
    const saved = (id) => !!(session.base.fields && session.base.fields[id]);
    const cur = (id) => E.contentOf(session.get('field:' + id));

    function fieldRow(f, i, list) {
      const msg = h('div', { class: 'form-error', role: 'alert', hidden: true });
      const draft = { options: E.deepClone((f.config && f.config.options) || []) };
      const check = () => ed.setError('field:' + f.id, msg, CF.fieldProblems({ label: cur(f.id).label, type: f.type, config: { options: draft.options } }).join('. '));
      const push = (patch) => { session.set('field:' + f.id, Object.assign(cur(f.id), patch)); ed.touched(); };
      const wasSavedOption = (oid) => !!(saved(f.id) && ((E.contentOf(session.base.fields[f.id]).config || {}).options || []).some((o) => o.id === oid));
      const options = f.type === 'select' && !f.hidden && !readOnly
        ? VT.ui.configEditors.renderOptions(draft, { roles: [], isSaved: wasSavedOption }, () => { push({ config: { options: E.deepClone(draft.options) } }); check(); })
        : f.type === 'select' ? h('p', { class: 'muted' }, 'אפשרויות: ' + ((f.config.options || []).filter((o) => !o.hidden).map((o) => o.label).join(' · ') || 'אין')) : null;
      const swapWith = (other) => {
        const a = cur(f.id).order;
        const b = cur(other.id).order;
        session.patch('field:' + f.id, { order: a === b ? b + (list.indexOf(other) > i ? 1 : -1) : b });
        session.patch('field:' + other.id, { order: a });
        ed.touched();
        ed.draw();
      };
      const remove = () => {
        if (saved(f.id)) { push({ hidden: !f.hidden }); ed.draw(); return; }
        session.discard('field:' + f.id);
        ed.touched();
        ed.draw();
      };
      check();
      return h('li', { class: 'cmp-field' + (f.hidden ? ' is-hidden' : '') },
        h('div', { class: 'cmp-field-head' },
          C.text(f.label, (v) => { push({ label: v.trim() }); check(); }, { 'aria-label': 'שם השדה', disabled: readOnly || f.hidden, class: 'cmp-field-name' }),
          C.chip(CF.typeLabel(f.type), 'neutral'), f.hidden ? C.chip('מוסתר', 'neutral') : null,
          readOnly ? null : h('span', { class: 'cmp-field-actions' },
            h('button', { type: 'button', class: 'btn btn-ghost btn-small', 'aria-label': 'הזזת השדה למעלה', disabled: f.hidden || i === 0 || list[i - 1].hidden, onClick: () => swapWith(list[i - 1]) }, '↑'),
            h('button', { type: 'button', class: 'btn btn-ghost btn-small', 'aria-label': 'הזזת השדה למטה', disabled: f.hidden || i === list.length - 1 || list[i + 1].hidden, onClick: () => swapWith(list[i + 1]) }, '↓'),
            h('button', { type: 'button', class: 'btn btn-ghost btn-small', onClick: remove }, saved(f.id) ? (f.hidden ? 'שחזור' : 'הסתרה') : 'הסרה'))),
        f.hidden ? h('p', { class: 'muted' }, 'השדה מוסתר: הוא לא מוצג בגירסאות. הנתונים שמולאו נשמרים.') : options, msg);
    }

    const add = ed.guard('שדה חדש', async () => {
      const a = await askNewField();
      if (!a) return;
      const n = CL.newField(session.working, a.label, a.type, CF.defaultConfig(a.type));
      session.set('field:' + n.id, n.content);
      ed.touched();
      ed.draw();
    });
    const list = all();
    return h('section', { class: 'card cmp-ed-card cmp-fields', 'aria-labelledby': 'cmp-fields-title' },
      h('div', { class: 'cmp-ed-sections-head' }, h('h3', { id: 'cmp-fields-title' }, 'שדות נוספים'),
        readOnly ? null : h('button', { type: 'button', class: 'btn btn-secondary btn-small', onClick: add }, C.icon('add'), 'שדה')),
      h('p', { class: 'muted' }, 'שדות שמתווספים אחרי הבסיס בכל גירסה שמשתמשת ברכיב: טקסט, תאריך, משתמש, קישור, בחירה, רשימת קישורים או רשימת סיכונים.'),
      list.length ? h('ol', { class: 'cmp-field-list' }, list.map((f, i) => fieldRow(f, i, list))) : C.emptyState({ icon: 'components', title: 'עדיין אין שדות נוספים', text: 'הבסיס מספיק לרוב הגירסאות. אפשר להוסיף שדה, למשל "מספר build".' }));
  }

  VT.ui.componentFormEditor = { baseCard, fieldsCard };
})(window);
