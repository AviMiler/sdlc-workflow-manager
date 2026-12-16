// Floating dropdown placement: pins a combo/picker listbox (.mc-list, position:fixed) under its anchor, flips it upward when there is no room below, clamps its height to the viewport, and follows scroll/resize while open, so modal bodies/footers and scroll containers never clip it.
(function (root) {
  'use strict';

  const GAP = 4;
  const MARGIN = 8;
  const WANT = 240;

  /**
   * @param {HTMLElement} anchor the element the list hangs from (its width is used)
   * @param {HTMLElement} list the listbox, a child of the anchor's wrapper
   * @returns {{place:()=>void, start:()=>void, stop:()=>void}} place = position now (call after the content changed); start/stop = place and follow scroll/resize while open
   */
  function attach(anchor, list) {
    const onMove = (e) => { if (e && e.target && e.target !== root.document && list.contains && list.contains(e.target)) return; place(); };

    function place() {
      if (typeof anchor.getBoundingClientRect !== 'function' || !list.style) return;
      const r = anchor.getBoundingClientRect();
      const vh = root.innerHeight || 0;
      if (!vh) return;
      const below = vh - r.bottom - GAP - MARGIN;
      const above = r.top - GAP - MARGIN;
      const natural = Math.min(list.scrollHeight || WANT, WANT);
      const up = below < natural && above > below;
      const room = Math.max(80, Math.min(WANT, up ? above : below));
      const s = list.style;
      s.position = 'fixed';
      s.left = r.left + 'px';
      s.width = r.width + 'px';
      s.right = 'auto';
      s.insetInlineStart = 'auto';
      s.insetInlineEnd = 'auto';
      s.marginTop = '0';
      s.maxHeight = room + 'px';
      if (up) { s.top = 'auto'; s.bottom = (vh - r.top + GAP) + 'px'; } else { s.bottom = 'auto'; s.top = (r.bottom + GAP) + 'px'; }
      // A transformed / contained ancestor (dialog pop animation, container-type) makes "fixed" relative to itself: shift by the measured error.
      if (typeof list.getBoundingClientRect === 'function') {
        const l = list.getBoundingClientRect();
        const dx = l.left - r.left;
        if (Math.abs(dx) > 0.5) s.left = (r.left - dx) + 'px';
        const dy = up ? l.bottom - (r.top - GAP) : l.top - (r.bottom + GAP);
        if (Math.abs(dy) > 0.5) {
          if (up) s.bottom = (vh - r.top + GAP + dy) + 'px'; else s.top = (r.bottom + GAP - dy) + 'px';
        }
      }
    }
    function start() {
      place();
      if (typeof root.addEventListener !== 'function') return;
      root.addEventListener('scroll', onMove, true);
      root.addEventListener('resize', onMove);
    }
    function stop() {
      if (typeof root.removeEventListener !== 'function') return;
      root.removeEventListener('scroll', onMove, true);
      root.removeEventListener('resize', onMove);
    }
    return { place, start, stop };
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.floatingList = { attach };
})(window);
