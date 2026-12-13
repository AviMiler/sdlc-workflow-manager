// Round status icon (22px SVG) shared by the stage pipeline and the field rows of the version form: done check, blocked dash, half-filled in progress, lock, not-relevant dash, dashed decision circle, empty ring. Colors come from css/version.css (.si-*).
(function (root) {
  'use strict';
  const svg = root.VT.dom.svg;

  const KINDS = ['done', 'blocked', 'in_progress', 'locked', 'na', 'decision', 'empty'];

  /**
   * @param {'done'|'blocked'|'in_progress'|'locked'|'na'|'decision'|'empty'} kind unknown kinds draw the empty ring
   * @returns {SVGElement} decorative icon (aria-hidden), class `si si-<kind>`
   */
  function create(kind) {
    const k = KINDS.indexOf(kind) === -1 ? 'empty' : kind;
    const circle = (cls, r) => svg('circle', { class: cls, cx: 11, cy: 11, r });
    const parts = {
      done: [circle('si-disc', 10), svg('path', { class: 'si-glyph', d: 'M6.8 11.3l2.8 2.8 5.6-5.9' })],
      blocked: [circle('si-disc', 10), svg('path', { class: 'si-glyph', d: 'M7.5 11h7' })],
      in_progress: [circle('si-ring', 9.2), svg('path', { class: 'si-half', d: 'M11 1.8a9.2 9.2 0 0 1 0 18.4z' })],
      locked: [circle('si-soft', 10), svg('rect', { class: 'si-line', x: 7.5, y: 10, width: 7, height: 5.5, rx: 1.2 }), svg('path', { class: 'si-line', d: 'M9 10V8.6a2 2 0 0 1 4 0V10' })],
      na: [circle('si-soft', 10), svg('path', { class: 'si-line', d: 'M8 11h6' })],
      decision: [svg('circle', { class: 'si-ring si-dashed', cx: 11, cy: 11, r: 9.2, 'stroke-dasharray': '3 3' })],
      empty: [circle('si-ring', 9.2)]
    };
    return svg.apply(null, ['svg', { class: 'si si-' + k, width: 22, height: 22, viewBox: '0 0 22 22', 'aria-hidden': 'true', focusable: 'false' }].concat(parts[k]));
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.statusIcon = { create, KINDS };
})(window);
