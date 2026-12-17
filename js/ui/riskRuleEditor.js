// Risk rule editor of a template (SPEC 5.3/§6): the "כלל סיכון" card of the template builder's process settings (blocked field, and a list of "release soon" rules: stage + days before release, "השלב האחרון" or a template stage, up to 10, one per stage); each valid change goes into the session at once as the one 'riskRule' element.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const E = root.VT.elements;
  const C = root.VT.ui.controls;
  const CMP = root.VT.compute;

  const DAYS_MESSAGE = 'ימים לשחרור קרוב: מספר שלם בין 0 ל-60';
  const LAST = { id: 'last', label: 'השלב האחרון' };

  /**
   * @param {{session:Object, readOnly?:boolean, onChange?:()=>void}} o session = the template's editing session
   * @returns {HTMLElement} the card; a missing or invalid stored rule (also the old {blocked,soon,soonDays} shape) shows (and is edited from) the whole default
   */
  function render(o) {
    const ro = !!o.readOnly;
    const current = () => { const el = o.session.get('riskRule'); return CMP.riskRuleOrDefault(el ? E.contentOf(el) : undefined); };
    const stageOptions = () => [LAST].concat(CMP.visibleStages(o.session.working).map((s) => ({ id: s.id, label: E.contentOf(s.def).title || s.id })));
    const error = h('p', { class: 'form-error', role: 'alert', hidden: true });
    const list = h('div', { class: 'risk-rules-list' });
    const addHolder = h('div', { class: 'risk-rules-add' });
    const save = (next) => {
      error.hidden = true;
      o.session.set('riskRule', next);
      if (o.onChange) o.onChange();
    };
    const setRules = (soonRules) => save({ blocked: current().blocked, soonRules });
    const reject = () => { error.textContent = DAYS_MESSAGE; error.hidden = false; }; // while typing: only the message; the field goes back to the stored value on blur (below)

    function rowFor(rule, i, options, used) {
      const known = options.some((x) => x.id === rule.stage);
      const choices = options.filter((x) => x.id === rule.stage || used.indexOf(x.id) === -1);
      if (!known) choices.unshift({ id: rule.stage, label: 'שלב שאינו קיים (' + rule.stage + ')' });
      const stage = C.select(choices, rule.stage, (id) => { setRules(current().soonRules.map((x, j) => (j === i ? { stage: id, days: x.days } : x))); draw(i); }, { disabled: ro });
      stage.setAttribute('aria-label', 'שלב לכלל ' + (i + 1));
      const days = C.numberInput(rule.days, (n) => {
        if (n === null) { reject(); days.setAttribute('aria-invalid', 'true'); return; }
        setRules(current().soonRules.map((x, j) => (j === i ? { stage: x.stage, days: n } : x)));
      }, { disabled: ro, int: true, min: 0, max: CMP.MAX_SOON_DAYS, onInvalid: reject });
      days.setAttribute('aria-label', 'ימים לפני השחרור לכלל ' + (i + 1));
      days.addEventListener('change', () => {
        if (days.getAttribute('aria-invalid') !== 'true') return;
        const stored = current().soonRules[i];
        days.value = String(stored ? stored.days : rule.days);
        days.setAttribute('aria-invalid', 'false');
      });
      const remove = h('button', { type: 'button', class: 'btn btn-small', disabled: ro, 'aria-label': 'הסרת כלל ' + (i + 1), onClick: () => { setRules(current().soonRules.filter((x, j) => j !== i)); draw('add'); } }, 'הסרה');
      return h('div', { class: 'risk-rule-row' + (known ? '' : ' is-missing') },
        stage, h('span', null, ' ימים לפני השחרור: '), days, ' ', remove,
        known ? null : h('p', { class: 'form-error', role: 'status' }, 'השלב אינו קיים בתבנית (או מוסתר): הכלל לא נבדק. אפשר לבחור שלב אחר או להסיר את הכלל.'));
    }

    const fill = (el, kids) => { root.VT.dom.clear(el); kids.forEach((k) => { if (k) el.appendChild(k); }); };
    /** @param {'add'|number} [focus] after a structural change: the add button, or the stage select of that row (keyboard users keep their place) */
    function draw(focus) {
      const rules = current().soonRules;
      const options = stageOptions();
      const used = rules.map((x) => x.stage);
      fill(list, rules.map((r, i) => rowFor(r, i, options, used)));
      const free = options.find((x) => used.indexOf(x.id) === -1);
      const add = h('button', { type: 'button', class: 'btn', disabled: ro || !free || rules.length >= CMP.MAX_SOON_RULES, onClick: () => { setRules(current().soonRules.concat([{ stage: free.id, days: 7 }])); draw(rules.length); } }, 'הוספת כלל');
      fill(addHolder, [add, rules.length >= CMP.MAX_SOON_RULES ? h('span', { class: 'muted' }, ' הגעת למקסימום ' + CMP.MAX_SOON_RULES + ' כללים') : !free ? h('span', { class: 'muted' }, ' לכל שלב כבר יש כלל') : null]);
      const target = focus === 'add' ? add : typeof focus === 'number' ? list.children[focus] && list.children[focus].children[0] : null;
      if (target && target.focus) target.focus();
    }
    draw();
    return h('div', { class: 'card risk-rule-card' },
      h('h3', null, 'כלל סיכון'),
      h('p', { class: 'muted' }, 'מתי גירסה שנוצרה מהתבנית מוצגת "בסיכון". "באיחור" ו"מושהה" לא משתנים. ברירת מחדל: שדה חסום, ושחרור בעוד 7 ימים כשהשלב האחרון לא הושלם. שינוי חל מיד על כל הגירסאות של התבנית.'),
      C.checkbox('שדה חסום', current().blocked, (on) => save({ blocked: on, soonRules: current().soonRules }), ro),
      h('h4', null, 'שחרור קרוב'),
      h('p', { class: 'muted' }, 'כלל מסמן סיכון כשהשחרור המתוכנן בטווח הימים שנקבע (0 = יום השחרור בלבד) והשלב שלו לא הושלם. כל כלל שמתקיים מספיק. בלי כללים: הקריטריון כבוי.'),
      list, addHolder, error);
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.riskRuleEditor = { render };
})(window);
