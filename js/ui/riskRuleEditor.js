// Risk rule editor of a template (SPEC 5.3/§6): the "כלל סיכון" card of the template builder's process settings (blocked field, release soon while the last stage is not done, the soon window 0-60 days); each valid change goes into the session at once as the one 'riskRule' element.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const E = root.VT.elements;
  const C = root.VT.ui.controls;
  const CMP = root.VT.compute;

  const DAYS_MESSAGE = 'ימים לשחרור קרוב: מספר שלם בין 0 ל-60';

  /**
   * @param {{session:Object, readOnly?:boolean, onChange?:()=>void}} o session = the template's editing session
   * @returns {HTMLElement} the card; a missing or invalid stored rule shows (and is edited from) the whole default
   */
  function render(o) {
    const current = () => { const el = o.session.get('riskRule'); return CMP.riskRuleOrDefault(el ? E.contentOf(el) : undefined); };
    const error = h('p', { class: 'form-error', role: 'alert', hidden: true });
    const apply = (partial) => {
      error.hidden = true;
      o.session.set('riskRule', Object.assign(current(), partial));
      if (o.onChange) o.onChange();
    };
    const rule = current();
    const reject = () => { error.textContent = DAYS_MESSAGE; error.hidden = false; }; // while typing: only the message; the field goes back to the stored value on blur (below)
    const days = C.numberInput(rule.soonDays, (n) => {
      if (n === null) { reject(); days.setAttribute('aria-invalid', 'true'); return; }
      apply({ soonDays: n });
    }, { disabled: !!o.readOnly, int: true, min: 0, max: CMP.MAX_SOON_DAYS, onInvalid: reject });
    days.addEventListener('change', () => {
      if (days.getAttribute('aria-invalid') !== 'true') return;
      days.value = String(current().soonDays);
      days.setAttribute('aria-invalid', 'false');
    });
    return h('div', { class: 'card risk-rule-card' },
      h('h3', null, 'כלל סיכון'),
      h('p', { class: 'muted' }, 'מתי גירסה שנוצרה מהתבנית מוצגת "בסיכון". "באיחור" ו"מושהה" לא משתנים. ברירת מחדל: שניהם פעילים, 7 ימים. שינוי חל מיד על כל הגירסאות של התבנית.'),
      C.checkbox('שדה חסום', rule.blocked, (on) => apply({ blocked: on }), !!o.readOnly),
      C.checkbox('שחרור קרוב כשהשלב האחרון לא הושלם', rule.soon, (on) => apply({ soon: on }), !!o.readOnly),
      C.row('ימים לשחרור קרוב (0 = היום בלבד)', days),
      error);
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.riskRuleEditor = { render };
})(window);
