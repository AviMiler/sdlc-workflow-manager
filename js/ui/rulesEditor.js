// Enforcement rules editor (SPEC 5.5, version/template level): release gate mode and "note required when overriding another user's value".
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const E = root.VT.elements;
  const C = root.VT.ui.controls;

  const GATES = [
    { id: 'enforce', label: 'אכיפה: שדות "חובה חוסמת" חוסמים את המעבר ל-released' },
    { id: 'warn', label: 'אזהרה בלבד: מוצגת רשימה והמשתמש יכול להמשיך' },
    { id: 'off', label: 'כבוי: אין בדיקה' }
  ];

  /**
   * Renders the rules of a template/version. Each change is applied to the session at once (one 'rules' element).
   * @param {{session:Object, readOnly?:boolean, onChange?:()=>void}} o
   * @returns {HTMLElement}
   */
  function render(o) {
    const rules = () => E.contentOf(o.session.get('rules'));
    const apply = (partial) => {
      o.session.patch('rules', partial);
      if (o.onChange) o.onChange();
    };
    const current = rules();
    return h('div', { class: 'card' },
      h('h3', null, 'כללי אכיפה'),
      C.row('שער שחרור (מעבר לסטטוס released)', C.select(GATES, current.releaseGate, (v) => apply({ releaseGate: v }), { disabled: !!o.readOnly })),
      C.checkbox('הערה חובה בדריסת ערך של משתמש אחר', current.requireNoteOnOverride !== false, (v) => apply({ requireNoteOnOverride: v }), !!o.readOnly),
      h('p', { class: 'muted' }, 'רמת הדרישה של כל שדה ותלויות בין שלבים ושדות מוגדרות בעריכת השדה או השלב.'));
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.rulesEditor = { render };
})(window);
