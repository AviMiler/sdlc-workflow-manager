// Color theme (SPEC 5.10): light / dark / system choice kept in localStorage "vt.theme" and applied as data-theme on <html> as soon as this script runs.
(function (root) {
  'use strict';

  const STORAGE_KEY = 'vt.theme';
  /** "system" follows prefers-color-scheme through css/app.css; light and dark force a theme. */
  const MODES = ['light', 'dark', 'system'];

  /** @returns {'light'|'dark'|'system'} the saved mode; "system" when nothing usable is stored or localStorage is blocked */
  function get() {
    try {
      const v = root.localStorage.getItem(STORAGE_KEY);
      return MODES.indexOf(v) !== -1 ? v : 'system';
    } catch (e) {
      return 'system'; // the theme is a convenience: a blocked storage just means the default
    }
  }

  /** @param {'light'|'dark'|'system'} mode sets data-theme on <html> (css/app.css reads it) @returns {void} */
  function apply(mode) {
    const html = root.document && root.document.documentElement;
    if (html) html.setAttribute('data-theme', mode);
  }

  /**
   * Applies a mode and remembers it (a blocked localStorage still applies it for this page).
   * @param {string} mode one of MODES @returns {boolean} false for an unknown mode (nothing changes)
   */
  function set(mode) {
    if (MODES.indexOf(mode) === -1) return false;
    apply(mode);
    try { root.localStorage.setItem(STORAGE_KEY, mode); } catch (e) { /* not persisted */ }
    return true;
  }

  apply(get());

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.theme = { MODES, STORAGE_KEY, get, set, apply };
})(window);
