// Toasts (VT.ui.toast): visible, never-silent messages; errors stay until dismissed. reportError logs to console and shows the message.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;

  const AUTO_CLOSE_MS = { success: 4000, warn: 10000, info: 6000 };

  /** @param {*} err @returns {string} message of an Error or any thrown value: the server's and known English texts in Hebrew, the page's own exceptions as they are (the original is what gets logged) */
  function messageOf(err) {
    const text = err && err.message ? err.message : String(err);
    if (err && err.fromServer) return root.VT.format.errorText(text);
    const known = root.VT.format.knownError(text);
    return known === null ? text : known;
  }

  /**
   * Shows a toast in #toast-root. 'error' toasts never close by themselves.
   * @param {'success'|'warn'|'error'|'info'} kind @param {string} message
   * @returns {void}
   */
  function show(kind, message) {
    const host = root.document.getElementById('toast-root');
    const el = h('div', { class: 'toast toast-' + kind, role: kind === 'error' ? 'alert' : 'status' },
      h('div', { class: 'toast-body' }, message),
      h('button', { type: 'button', class: 'toast-close', 'aria-label': 'סגירה', onClick: () => el.remove() }, '×'));
    host.appendChild(el);
    if (AUTO_CLOSE_MS[kind]) root.setTimeout(() => el.remove(), AUTO_CLOSE_MS[kind]);
  }

  /** Closes every open error toast (a successful save makes the old failure messages stale). */
  function dismissErrors() {
    const host = root.document.getElementById('toast-root');
    if (!host) return;
    Array.prototype.slice.call(host.children).forEach((el) => { if (String(el.className).split(' ').indexOf('toast-error') !== -1) el.remove(); });
  }

  /**
   * Logs the error and shows "<context>: <message>" as an error toast.
   * @param {string} context what was being done, e.g. "טעינת תבניות" @param {*} err
   * @returns {void}
   */
  function reportError(context, err) {
    root.console.error(context, err);
    show('error', context + ': ' + messageOf(err));
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.toast = { show, reportError, dismissErrors, messageOf };
})(window);
