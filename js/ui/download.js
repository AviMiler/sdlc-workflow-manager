// File download from text (Blob + temporary link), used for CSV export; kept separate so tests can replace it.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;

  /**
   * Offers `text` as a file download. The text is encoded as UTF-8 (a leading BOM character becomes the UTF-8 BOM bytes).
   * @param {string} name file name @param {string} text content @param {string} [mime] default text/csv;charset=utf-8
   * @returns {void}
   */
  function downloadText(name, text, mime) {
    const blob = new root.Blob([text], { type: mime || 'text/csv;charset=utf-8' });
    const url = root.URL.createObjectURL(blob);
    h('a', { href: url, download: name }).click();
    root.setTimeout(() => root.URL.revokeObjectURL(url), 10000);
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.download = { downloadText };
})(window);
