// Quick-jump palette logic (pure, no DOM): builds the list of screens and versions, matches a typed query (every word, case-insensitive), and moves the selection.
(function (root) {
  'use strict';

  /**
   * @typedef {{kind:'screen'|'version', id:string, label:string, sub:string, search:string, date:string}} PaletteItem
   * id = view name for a screen, version file name for a version; search = lower-cased text the query is matched against; date = planned release ("" for screens and undated versions)
   */

  const lower = (s) => String(s === undefined || s === null ? '' : s).toLowerCase();

  /**
   * @param {{id:string, label:string}[]} screens the screens the user may open, in display order
   * @param {{file:string, name:string, versionNumber:string, productName:string, plannedRelease?:string}[]} rows dashboard rows
   * @returns {PaletteItem[]} screens first, then one item per version (label "name number", sub = system name)
   */
  function buildItems(screens, rows) {
    const out = (screens || []).map((s) => ({ kind: 'screen', id: s.id, label: s.label, sub: 'מסך', search: lower(s.label), date: '' }));
    (rows || []).forEach((r) => {
      out.push({
        kind: 'version', id: r.file, label: r.name + ' ' + r.versionNumber, sub: r.productName || '',
        search: lower([r.name, r.versionNumber, r.productName].join(' ')), date: r.plannedRelease || ''
      });
    });
    return out;
  }

  /** Versions by planned release (undated last), same-date ones keep their input order. */
  const byDate = (a, b) => (a.date === b.date ? 0 : !a.date ? 1 : !b.date ? -1 : a.date < b.date ? -1 : 1);

  /**
   * @param {PaletteItem[]} items @param {string} query words separated by spaces; every word must occur in the item (case-insensitive); blank = everything
   * @returns {PaletteItem[]} matching screens first (input order), then matching versions by planned release
   */
  function match(items, query) {
    const words = lower(query).split(/\s+/).filter(Boolean);
    const hits = (items || []).filter((it) => words.every((w) => it.search.indexOf(w) !== -1));
    const screens = hits.filter((it) => it.kind === 'screen');
    const versions = hits.filter((it) => it.kind === 'version').map((it, i) => ({ it, i })).sort((a, b) => byDate(a.it, b.it) || a.i - b.i).map((x) => x.it);
    return screens.concat(versions);
  }

  /** @param {number} index current selection @param {number} delta +1 / -1 @param {number} length list length @returns {number} the new selection, kept inside 0..length-1 (0 for an empty list) */
  function moveSelection(index, delta, length) {
    if (length <= 0) return 0;
    return Math.max(0, Math.min(length - 1, index + delta));
  }

  const api = { buildItems, match, moveSelection };
  const VT = (root.VT = root.VT || {});
  VT.palette = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
