// Stage stepper of the version form (SPEC 5.10): one numbered step per visible ordinary stage (the details group has none), colored by its computed state; clicking a step asks the host to show that stage.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const ST = root.VT.structure;
  const CMP = root.VT.compute;

  const STATE_TEXT = { not_started: 'לא התחיל', in_progress: 'בתהליך', blocked: 'חסום', done: 'הושלם', hidden: 'מוסתר' };

  /**
   * Builds the stepper for the stages visible when it is created; update() recolors the steps from session.working without rebuilding.
   * @param {{session:Object, onPick:(stageId:string)=>void}} o
   * @returns {{el:HTMLElement, update:()=>void}}
   */
  function create(o) {
    const steps = ST.regularStagesOf(o.session.working).filter((s) => !s.def.hidden).map((s, i) => {
      const btn = h('button', { type: 'button', class: 'step', onClick: () => o.onPick(s.id) },
        h('span', { class: 'step-num', 'aria-hidden': 'true' }, String(i + 1)), h('span', { class: 'step-title' }, s.def.title));
      return { id: s.id, title: s.def.title, n: i + 1, btn, li: h('li', { class: 'stepper-item' }, btn) };
    });
    const el = h('nav', { class: 'stepper no-print', 'aria-label': 'שלבי הגירסה' }, h('ol', { class: 'stepper-list' }, steps.map((x) => x.li)));

    function update() {
      steps.forEach((x) => {
        const cur = o.session.working.stages.find((s) => s.id === x.id);
        const state = cur ? CMP.stageState(cur) : 'not_started';
        x.btn.className = 'step st-' + state;
        x.li.className = 'stepper-item st-' + state;
        x.btn.setAttribute('aria-label', 'מעבר לשלב ' + x.n + ': ' + x.title + ' (' + (STATE_TEXT[state] || state) + ')');
      });
    }
    update();
    return { el, update };
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.stageStepper = { create };
})(window);
