// Stage pipeline of the version form (SPEC 5.10): a vertical list of the visible stages, "פרטי גירסה" first (no number, not counted), each with its state icon, "n מתוך m" progress and the dirty / stale badge of fields edited in it; the current stage is marked and clicking a step asks the host to show it.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const ST = root.VT.structure;
  const CMP = root.VT.compute;
  const IDS = root.VT.ids;

  const STATE_TEXT = { not_started: 'לא התחיל', in_progress: 'בתהליך', blocked: 'חסום', done: 'הושלם' };
  const ICON_OF = { not_started: 'empty', in_progress: 'in_progress', blocked: 'blocked', done: 'done' };

  /**
   * Builds the pipeline for the stages shown when it is created (the details group only while it has a visible field); update() repaints states, counts, the current step and the badges from session.working without rebuilding.
   * @param {{session:Object, currentId:string|null, marks?:Object<string,{dirty:number,stale:number}>, onPick:(stageId:string)=>void}} o marks: VE.stageMarks()
   * @returns {{el:HTMLElement, update:(currentId:string|null, marks?:Object)=>void}}
   */
  function create(o) {
    const shown = ST.stagesOf(o.session.working).filter((s) => !s.def.hidden && (!IDS.isDetailsStage(s) || ST.itemsOf(s).some((i) => !i.def.hidden)));
    let regularNo = 0;
    const steps = shown.map((s) => {
      const details = IDS.isDetailsStage(s);
      const n = details ? 0 : ++regularNo;
      const iconSlot = h('span', { class: 'pipe-icon' });
      const small = h('small', { class: 'pipe-sub' });
      const badge = h('span', { class: 'pipe-badge', hidden: true });
      const btn = h('button', { type: 'button', class: 'pipe-step', dataset: { stageId: s.id }, onClick: () => o.onPick(s.id) }, iconSlot, h('span', { class: 'pipe-text' }, h('b', null, s.def.title), small), badge);
      return { id: s.id, title: s.def.title, details, n, btn, iconSlot, small, badge, li: h('li', { class: 'pipe-item' + (details ? ' is-details' : '') }, btn), shownIcon: null };
    });
    const cap = h('p', { class: 'pipe-cap' });
    const el = h('nav', { class: 'pipe no-print', 'aria-label': 'שלבי התהליך' }, cap, h('ol', { class: 'pipe-list' }, steps.map((x) => x.li)));

    function update(currentId, marks) {
      let done = 0;
      const regular = steps.filter((x) => !x.details).length;
      steps.forEach((x) => {
        const cur = o.session.working.stages.find((s) => s.id === x.id);
        const state = cur ? CMP.stageState(cur) : 'not_started';
        const progress = cur ? CMP.stageProgress(cur) : { done: 0, total: 0 };
        if (!x.details && state === 'done') done++;
        const iconKind = x.details ? (progress.total && progress.done === progress.total ? 'done' : 'empty') : ICON_OF[state] || 'empty';
        if (x.shownIcon !== iconKind) { x.shownIcon = iconKind; root.VT.dom.mount(x.iconSlot, root.VT.ui.statusIcon.create(iconKind)); }
        const current = x.id === currentId;
        x.li.className = 'pipe-item st-' + state + (x.details ? ' is-details' : '');
        x.btn.className = 'pipe-step' + (current ? ' is-current' : '');
        if (current) x.btn.setAttribute('aria-current', 'step'); else x.btn.removeAttribute('aria-current');
        x.small.textContent = (state === 'blocked' ? 'חסום · ' : '') + (progress.total ? progress.done + ' מתוך ' + progress.total : x.details ? 'פרטים כלליים' : 'ללא שדות חובה');
        const mark = (marks && marks[x.id]) || { dirty: 0, stale: 0 };
        const parts = [];
        if (mark.stale) parts.push(mark.stale === 1 ? 'שדה אחד שונה ברקע' : mark.stale + ' שדות שונו ברקע');
        if (mark.dirty) parts.push(mark.dirty === 1 ? 'שדה אחד שונה ולא נשמר' : mark.dirty + ' שדות שונו ולא נשמרו');
        x.badge.hidden = parts.length === 0;
        x.badge.className = 'pipe-badge' + (mark.stale ? ' is-stale' : ' is-dirty');
        x.badge.textContent = mark.stale ? String(mark.stale) : mark.dirty ? '●' : '';
        if (parts.length) x.badge.setAttribute('aria-label', parts.join(', ')); else x.badge.removeAttribute('aria-label');
        x.btn.setAttribute('aria-label', (x.details ? '' : 'שלב ' + x.n + ': ') + x.title + ' (' + (STATE_TEXT[state] || state) + ')' + (parts.length ? ', ' + parts.join(', ') : ''));
      });
      cap.textContent = done + ' מתוך ' + regular + ' שלבים הושלמו';
    }
    update(o.currentId, o.marks);
    return { el, update };
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.stageStepper = { create };
})(window);
