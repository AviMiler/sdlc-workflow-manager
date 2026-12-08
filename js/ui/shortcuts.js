// Keyboard shortcuts (SPEC 5.12): Ctrl+S / Cmd+S saves the current screen by pressing its visible save button (any button marked data-shortcut="save"), and never opens the browser's "save page" dialog.
(function (root) {
  'use strict';

  /** @param {KeyboardEvent} e @returns {boolean} Ctrl+S or Cmd+S, on any keyboard layout (e.code), without Shift or Alt */
  function isSaveKey(e) {
    if (!e || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return false;
    return e.code === 'KeyS' || e.key === 's' || e.key === 'S';
  }

  /** @param {Object} node @returns {boolean} the node and all its ancestors are shown, and the node is enabled */
  function usable(node) {
    if (!node || node.disabled) return false;
    for (let n = node; n; n = n.parentNode || n.parent) if (n.hidden) return false;
    return true;
  }

  /** @param {Object} node @param {(n:Object)=>boolean} pred @returns {Object[]} matching descendants in document order */
  function findAll(node, pred) {
    const out = [];
    (function walk(n) { Array.from(n.children || []).forEach((c) => { if (pred(c)) out.push(c); walk(c); }); })(node);
    return out;
  }

  /** @param {Object} doc @returns {Object|null} the first visible, enabled save button of the screen; null while a dialog is open (its own buttons decide) */
  function saveButton(doc) {
    const modal = doc.getElementById('modal-root');
    if (modal && modal.children && modal.children.length) return null;
    const view = doc.getElementById('view');
    if (!view) return null;
    const mark = (n) => typeof n.getAttribute === 'function' && n.getAttribute('data-shortcut') === 'save';
    return findAll(view, mark).find(usable) || null;
  }

  /**
   * Keydown handler. Commits the focused input first (blur fires its change), then clicks the save button.
   * @param {KeyboardEvent} e @param {Object} doc @param {{show:Function}} toast
   * @returns {'saved'|'nothing'|'modal'|null} null when the key is not a save shortcut
   */
  function onKeydown(e, doc, toast) {
    if (!isSaveKey(e)) return null;
    e.preventDefault();
    const modal = doc.getElementById('modal-root');
    if (modal && modal.children && modal.children.length) return 'modal';
    const btn = saveButton(doc);
    if (!btn) { toast.show('info', 'אין שינויים לשמירה'); return 'nothing'; }
    const active = doc.activeElement;
    if (active && active !== btn && typeof active.blur === 'function') active.blur();
    btn.click();
    return 'saved';
  }

  /** Installs the document listener once. @param {Object} doc @param {Object} toast @returns {void} */
  let installed = false;
  function install(doc, toast) {
    if (installed || !doc || typeof doc.addEventListener !== 'function') return;
    installed = true;
    doc.addEventListener('keydown', (e) => onKeydown(e, doc, toast));
  }

  /** @returns {Object} attributes that mark a button as the screen's save button (with the shortcut in its tooltip) */
  const saveAttrs = () => ({ 'data-shortcut': 'save', title: 'שמירה (Ctrl+S)', 'aria-keyshortcuts': 'Control+S' });

  const api = { isSaveKey, saveButton, onKeydown, install, saveAttrs };
  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.shortcuts = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
