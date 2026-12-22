// Link widget (`VT.ui.linkButton`) shared by the link field, list_links and list_table link cells: a valid web URL is a button that opens in a new window, anything else is text with "העתק"; editing is the secondary action "שינוי".
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const C = root.VT.ui.controls;
  const U = root.VT.urls;

  const NOT_CLICKABLE = 'רק כתובת http/https נפתחת כקישור';
  const isEmpty = (v) => String(v || '').trim() === '';

  /** @param {string} url a valid web url @returns {string} its host without port ("https://jira.corp:8443/x" gives "jira.corp") */
  function hostOf(url) {
    const authority = /^https?:\/\/([^/?#]*)/i.exec(String(url).trim());
    return authority ? authority[1].replace(/:\d*$/, '') : String(url).trim();
  }

  /** Copies text with the Clipboard API, falling back to a hidden textarea + execCommand; never throws. @param {string} text @returns {Promise<boolean>} whether it was copied */
  function copyText(text) {
    const fallback = () => {
      try {
        const doc = root.document;
        const ta = h('textarea', { readOnly: true, style: { position: 'fixed', opacity: '0' } });
        ta.value = text;
        doc.body.appendChild(ta);
        if (typeof ta.select === 'function') ta.select();
        const ok = typeof doc.execCommand === 'function' && doc.execCommand('copy') === true;
        ta.remove();
        return ok;
      } catch (e) {
        return false;
      }
    };
    try {
      const nav = root.navigator;
      if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') {
        return Promise.resolve(nav.clipboard.writeText(text)).then(() => true, () => fallback());
      }
    } catch (e) { /* fall through to the fallback */ }
    return Promise.resolve(fallback());
  }

  /**
   * @typedef {Object} LinkButtonOptions
   * @property {string} [url] current value (saved as typed)
   * @property {string} [label] caption (the button text); '' = show the host
   * @property {boolean} canEdit the user may edit (shows "שינוי" and the inputs); false = only the button / text + copy, or "—" when empty
   * @property {boolean} [withLabel] the widget owns a caption input (the link field, list_table link cells); false when the caption is another column (list_links)
   * @property {(url:string)=>void} onUrl called on every change of the url input
   * @property {(label:string)=>void} [onLabel] called on every change of the caption input
   * @property {Object} [urlProps] extra props of the url input (aria-label)
   * @property {Object} [labelProps] extra props of the caption input
   */

  /**
   * Builds the widget once; inputs keep focus (only the view pane is redrawn when the mode changes).
   * An empty value (for an editor) starts in edit mode; otherwise the inputs appear after "שינוי".
   * @param {LinkButtonOptions} o
   * @returns {{el:HTMLElement, setLabel:(label:string)=>void}}
   */
  function create(o) {
    const canEdit = !!o.canEdit;
    let url = o.url || '';
    let label = o.label || '';
    let editing = canEdit && isEmpty(url);
    let snapshot = { url, label };

    // a read-only widget has no inputs or buttons of the edit pane at all (SPEC 5.10: a field the user may not edit is data)
    /** Enter finishes (when there is a url), Escape cancels (back to the value as it was; a new, still empty link has nothing to go back to). */
    const keys = (e) => {
      if (e.key === 'Enter' && !isEmpty(url)) { if (e.preventDefault) e.preventDefault(); editing = false; paint(); }
      else if (e.key === 'Escape' && !isEmpty(snapshot.url)) { if (e.preventDefault) e.preventDefault(); if (e.stopPropagation) e.stopPropagation(); revert(); }
    };
    const urlInput = canEdit ? C.text(url, (v) => { url = v; o.onUrl(v); paintDone(); paintPrint(); }, Object.assign({ class: 'ltr', placeholder: 'https://… / \\\\server\\share', onKeydown: keys }, o.urlProps || {})) : null;
    const labelInput = canEdit && o.withLabel
      ? C.text(label, (v) => { label = v; if (o.onLabel) o.onLabel(v); paintPrint(); }, Object.assign({ placeholder: 'תיאור (רשות)', onKeydown: keys }, o.labelProps || {}))
      : null;
    const done = canEdit ? h('button', { type: 'button', class: 'btn btn-small link-done', onClick: () => { editing = false; paint(); } }, 'סיום') : null;
    const cancel = canEdit ? h('button', { type: 'button', class: 'btn btn-small btn-ghost link-cancel', onClick: revert }, 'ביטול') : null;
    const editPane = canEdit ? h('span', { class: 'link-edit' }, urlInput, labelInput, done, cancel) : null;
    const viewPane = h('span', { class: 'link-view' });
    const printText = h('span', { class: 'link-print ltr' });
    const el = h('span', { class: 'link-widget' }, editPane, viewPane, printText);

    function paintDone() {
      if (!canEdit) return;
      done.hidden = isEmpty(url);
      cancel.hidden = isEmpty(snapshot.url);
    }

    /** The plain text printed instead of the button: the url (with the caption when there is one). */
    function paintPrint() {
      printText.textContent = isEmpty(url) ? '—' : (isEmpty(label) ? '' : label.trim() + ': ') + url.trim();
    }

    function begin() {
      snapshot = { url, label };
      editing = true;
      paint();
      urlInput.focus();
    }

    function revert() {
      if (url !== snapshot.url) { url = snapshot.url; urlInput.value = url; o.onUrl(url); }
      if (labelInput && label !== snapshot.label) { label = snapshot.label; labelInput.value = label; if (o.onLabel) o.onLabel(label); }
      editing = false;
      paint();
    }

    /** "העתק" is not a <button>: a disabled <fieldset> (a field the user may not edit) would disable a real button, and read-only users must still be able to copy. */
    function copyControl() {
      const label_ = h('span', null, 'העתק');
      const run = () => {
        copyText(url.trim()).then((ok) => {
          if (ok) root.VT.ui.toast.show('success', 'הועתק');
          else root.VT.ui.toast.show('warn', 'ההעתקה נכשלה. אפשר לסמן את הטקסט ולהעתיק ידנית.');
        }).catch(() => {});
      };
      return h('span', {
        class: 'btn btn-small btn-ghost link-copy', role: 'button', tabindex: '0', onClick: run,
        onKeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { if (e.preventDefault) e.preventDefault(); run(); } }
      }, C.icon('duplicate'), label_);
    }

    function paintView() {
      const change = canEdit ? h('button', { type: 'button', class: 'btn btn-small btn-ghost link-change', onClick: begin }, C.icon('edit'), 'שינוי') : null;
      const safe = U.webUrl(url);
      if (isEmpty(url)) {
        root.VT.dom.mount(viewPane, h('span', { class: 'link-empty muted' }, '—'));
      } else if (safe) {
        root.VT.dom.mount(viewPane,
          h('a', { class: 'btn btn-small btn-primary link-open', href: safe, target: '_blank', rel: 'noopener noreferrer', title: (isEmpty(label) ? '' : label.trim() + '\n') + safe }, isEmpty(label) ? hostOf(safe) : label.trim()),
          change);
      } else {
        root.VT.dom.mount(viewPane, h('span', { class: 'link-text ltr', title: url.trim() + '\n' + NOT_CLICKABLE }, url.trim()), copyControl(), h('span', { class: 'link-note muted', title: NOT_CLICKABLE }, 'לא לחיץ', h('span', { class: 'link-why' }, ': ' + NOT_CLICKABLE)), change);
      }
    }

    function paint() {
      if (editPane) editPane.hidden = !(canEdit && editing);
      viewPane.hidden = canEdit && editing;
      paintDone();
      paintPrint();
      if (!viewPane.hidden) paintView();
    }
    paint();

    return { el, setLabel(v) { label = v || ''; if (labelInput) labelInput.value = label; paintPrint(); if (!viewPane.hidden) paintView(); } };
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.linkButton = { create, hostOf, copyText };
})(window);
