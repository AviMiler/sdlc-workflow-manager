// Dependency editor (SPEC 5.5): pick the stages/fields something depends on, each as "blocks" or "warns"; used for stages and fields.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const C = root.VT.ui.controls;
  const ST = root.VT.structure;

  const MODES = [{ id: 'block', label: 'חוסם' }, { id: 'warn', label: 'אזהרה' }];

  /**
   * @param {{candidates:{id:string,label:string}[], deps:{mode:string}[], key:'stageId'|'itemId', title:string, onChange:(deps:Object[])=>void}} o
   *   candidates from structure.stageCandidates/itemCandidates; deps = current dependsOn; onChange gets the whole new list
   * @returns {HTMLElement} a collapsible block; dependencies that are no longer selectable stay listed (marked) so they can be removed
   */
  function render(o) {
    let current = (o.deps || []).map((d) => Object.assign({}, d));
    const rowsHost = h('div');
    const known = {};
    o.candidates.forEach((c) => { known[c.id] = c.label; });
    const stale = current.filter((d) => !known[d[o.key]]).map((d) => ({ id: d[o.key], label: d[o.key] + ' (לא זמין)' }));
    const all = o.candidates.concat(stale);
    const modeOf = (id) => { const d = current.find((x) => x[o.key] === id); return d ? d.mode : null; };
    const summary = h('summary', null, o.title + ' (' + current.length + ')');

    function set(id, mode) {
      current = ST.setDependency(current, o.key, id, mode);
      summary.textContent = o.title + ' (' + current.length + ')';
      o.onChange(current.map((d) => Object.assign({}, d)));
    }

    function draw() {
      const rows = all.map((c) => {
        const sel = C.select(MODES, modeOf(c.id) || 'warn', (m) => set(c.id, m), { disabled: modeOf(c.id) === null });
        const box = C.checkbox(c.label, modeOf(c.id) !== null, (on) => { set(c.id, on ? 'warn' : null); draw(); });
        return h('div', { class: 'list-row' }, box, sel);
      });
      root.VT.dom.mount(rowsHost, rows.length ? rows : h('span', { class: 'muted' }, 'אין אפשרויות זמינות'));
    }
    draw();
    return h('details', { class: 'deps-editor' }, summary, rowsHost);
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.depsEditor = { render };
})(window);
