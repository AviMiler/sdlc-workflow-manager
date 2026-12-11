// One stage of the version form as a panel (SPEC 5.10): head (kicker "שלב n מתוך N", title, progress), the stage dependency notice, its field rows and the previous / next links; the form builds every panel and shows one at a time with the `hidden` attribute (print shows all).
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const ST = root.VT.structure;
  const CMP = root.VT.compute;
  const R = root.VT.rules;
  const IDS = root.VT.ids;

  /**
   * @typedef {Object} StagePanelOptions
   * @property {Object} stage the stage as shown when the form was built @property {number} n 1-based position among the ordinary stages (ignored for the details group) @property {number} total number of ordinary stages
   * @property {Object} session @property {Object} rowOptions options shared by every field row (session, ctx, readOnly, canPerform ...) @property {boolean} hidden start hidden (not the current stage)
   * @property {{id:string,title:string}|null} prev stage shown before this one in the pipeline @property {{id:string,title:string}|null} next stage shown after it @property {(stageId:string)=>void} onGo user picked a neighbour
   */

  /**
   * @param {StagePanelOptions} o
   * @returns {{id:string, el:HTMLElement, rows:Object[], update:()=>void, setHidden:(hidden:boolean)=>void}} update() recomputes progress, notice and rows from session.working
   */
  function create(o) {
    const { stage, session } = o;
    const details = IDS.isDetailsStage(stage);
    const rows = ST.itemsOf(stage).filter((i) => !i.def.hidden).map((i) => root.VT.ui.fieldRow.create(Object.assign({ itemId: i.id }, o.rowOptions)));
    const prog = h('span', { class: 'stage-prog' });
    const bar = h('i', { class: 'stage-bar', 'aria-hidden': 'true' }, h('b', null));
    const warn = h('div', { class: 'stage-warn field-note stage-note', role: 'status', hidden: true });
    const nav = (dir, target) => (target ? h('button', { type: 'button', class: 'link-btn stage-' + dir, onClick: () => o.onGo(target.id) }, dir === 'prev' ? '→ ' + target.title : target.title + ' ←') : h('span', null));
    const el = h('section', { class: 'stage' + (details ? ' stage-details' : ''), dataset: { stageId: stage.id }, hidden: !!o.hidden },
      h('div', { class: 'stage-head' },
        h('div', { class: 'stage-headline' },
          details ? h('div', { class: 'stage-kicker' }, 'פרטים כלליים של הגירסה') : h('div', { class: 'stage-kicker' }, 'שלב ', h('span', { class: 'stage-num' }, String(o.n)), ' מתוך ' + o.total),
          h('h2', { class: 'stage-title' }, stage.def.title)),
        h('div', { class: 'stage-progress' }, prog, bar)),
      warn,
      rows.length ? h('ul', { class: 'stage-fields' }, rows.map((r) => h('li', { class: 'stage-field' }, r.el))) : h('p', { class: 'muted stage-empty' }, 'אין שדות בשלב'),
      h('div', { class: 'stage-pager no-print' }, nav('prev', o.prev), nav('next', o.next)));
    let locked = false;
    const setClass = () => { el.className = 'stage' + (details ? ' stage-details' : '') + (locked ? ' is-locked' : ''); };

    function update() {
      const cur = session.working.stages.find((s) => s.id === stage.id);
      const progress = CMP.stageProgress(cur);
      prog.textContent = progress.total ? progress.done + ' מתוך ' + progress.total : '';
      bar.hidden = !progress.total;
      bar.firstChild.style.width = (progress.total ? Math.round((progress.done / progress.total) * 100) : 0) + '%';
      if (!details) {
        const deps = R.stageDependencies(session.working, stage.id);
        const lines = deps.blocks.map((d) => 'נעול עד להשלמת השלב "' + d.title + '"').concat(deps.warnings.map((d) => 'אזהרה: השלב "' + d.title + '" טרם הושלם'));
        warn.textContent = lines.join(' · ');
        warn.hidden = lines.length === 0;
        locked = deps.locked;
      }
      setClass();
      rows.forEach((r) => r.update());
    }

    return { id: stage.id, el, rows, update, setHidden: (hidden) => { el.hidden = hidden; } };
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.stagePanel = { create };
})(window);
