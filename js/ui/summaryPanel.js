// The fixed "סיכום" tab of the team notebook (SPEC 5.13): a read-only snapshot computed on every render (nothing is stored): the purpose and dates and the open notes and risks of the version's general-info component (left out when it has none), and for every plan component "בוצע X מתוך Y" per environment with the records per section. Each card links to its component's tab.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const C = root.VT.ui.controls;
  const CS = root.VT.componentSummary;
  const PL = root.VT.componentPlan;
  const O = root.VT.ui.versionOptions;
  const VA = root.VT.versionAccess;

  const SEVERITY = { low: 'נמוכה', medium: 'בינונית', high: 'גבוהה' };
  const SEVERITY_TONE = { low: 'neutral', medium: 'warn', high: 'danger' };
  const recordsText = (n) => (n === 1 ? 'רשומה אחת' : n + ' רשומות');

  /**
   * @param {{session:Object, ctx:Object, lib:()=>Object, openTab:(componentId:string)=>void}} o lib = the library the version is shown with (read at each render); openTab selects a component's notebook tab
   * @returns {{el:HTMLElement, update:()=>void}}
   */
  function create(o) {
    const { session, ctx } = o;
    const body = h('div', { class: 'plan-body cmp-summary-body' });
    const el = h('div', { class: 'cmp-summary' },
      h('div', { class: 'plan-head' }, h('div', { class: 'plan-titles' }, h('h3', { class: 'plan-name' }, 'סיכום'),
        h('p', { class: 'plan-desc muted' }, 'תמונת מצב של הגירסה, מחושבת מחדש בכל פעם ולקריאה בלבד. העריכה נעשית בטאבים של הרכיבים.'))),
      body);

    const dmy = (ymd) => root.VT.ui.versionHeader.dmy(ymd);
    const openLink = (id, label) => h('button', { type: 'button', class: 'link-btn cmp-sum-open', onClick: () => o.openTab(id) }, label);
    const card = (title, link, ...children) => h('section', { class: 'cmp-sum-card' }, h('div', { class: 'cmp-sum-head' }, h('h4', null, title), link || null), children);
    const muted = (text) => h('p', { class: 'muted cmp-sum-empty' }, text);

    function formCards(f) {
      const dates = [f.plannedRelease ? h('li', null, 'שחרור מתוכנן: ', h('span', { class: 'ltr-num' }, dmy(f.plannedRelease))) : null]
        .concat(f.stages.map((s) => h('li', null, 'יעד ' + s.title + ': ', h('span', { class: 'ltr-num' }, dmy(s.date))))).filter(Boolean);
      const risks = f.risks.map((r) => h('li', { class: 'cmp-sum-risk' }, C.chip(SEVERITY[r.severity] || r.severity, SEVERITY_TONE[r.severity] || 'neutral'),
        h('span', { class: 'cmp-sum-risk-text' }, r.text), r.owner ? h('span', { class: 'muted' }, O.userName(ctx, r.owner)) : null));
      return [
        card('מטרה ותאריכים', openLink(f.cmpId, 'פתיחת ' + f.name),
          f.purpose ? h('p', { class: 'cmp-sum-purpose ro-value' }, f.purpose) : muted('עדיין לא הוזנה מטרה לגירסה.'),
          dates.length ? h('ul', { class: 'cmp-sum-dates' }, dates) : muted('לא הוגדרו תאריכים בפרטי הגירסה.')),
        card('הערות וסיכונים פתוחים', null,
          f.notes ? h('div', { class: 'cmp-sum-notes ro-value' }, f.notes) : null,
          risks.length ? h('ul', { class: 'cmp-sum-risks' }, risks) : null,
          !f.notes && !risks.length ? muted('אין הערות או סיכונים פתוחים.') : null)
      ];
    }

    function planCard(p) {
      const envs = p.envs.map((e) => {
        const pct = e.total ? Math.round((e.done / e.total) * 100) : 0;
        return h('li', { class: 'plan-env' + (e.total && e.done === e.total ? ' is-complete' : '') },
          h('span', { class: 'plan-env-name' }, e.label), h('span', { class: 'plan-env-count' }, PL.progressText(e)),
          h('span', { class: 'plan-env-bar', role: 'progressbar', 'aria-label': e.label, 'aria-valuemin': '0', 'aria-valuemax': String(e.total), 'aria-valuenow': String(e.done) }, h('span', { style: { width: pct + '%' } })));
      });
      return card(p.name, openLink(p.id, 'פתיחת התוכנית'),
        !p.sections.length ? muted('לתוכנית עדיין לא הוגדרו חלקים.') : !p.total ? muted('אין עדיין רשומות בתוכנית.') : null,
        p.sections.length && !p.envs.length ? muted('עדיין לא הוגדרו סביבות, ולכן אין התקדמות לפי סביבה.') : null,
        p.sections.length && p.envs.length ? h('ul', { class: 'plan-progress', 'aria-label': 'התקדמות לפי סביבה: ' + p.name }, envs) : null,
        p.sections.length ? h('ul', { class: 'cmp-sum-sections', 'aria-label': 'רשומות לפי חלק: ' + p.name }, p.sections.map((s) => h('li', null, h('span', null, s.label), h('span', { class: 'muted tabular' }, recordsText(s.count))))) : null);
    }

    function update() {
      const doc = session.working;
      const s = CS.summarize(doc, o.lib(), VA.ownersOf(ctx.settings, doc.meta.productId.value), VA.managersOf);
      const parts = [].concat(s.form ? formCards(s.form) : [], s.plans.map(planCard),
        s.unavailable.map((u) => card(u.name, null, muted('הגדרת הרכיב אינה זמינה, ולכן הוא לא נכלל בסיכום. הנתונים שלו נשמרים.'))));
      root.VT.dom.mount(body, parts.length ? parts : C.emptyState({ icon: 'info', title: 'אין עדיין מה לסכם', text: 'כשיצורפו לגירסה רכיבים, כמו מידע כללי או תוכנית עלייה, הסיכום שלהם יופיע כאן.' }));
    }

    update();
    return { el, update };
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.summaryPanel = { create };
})(window);
