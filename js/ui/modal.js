// Modal dialogs (VT.ui.modal): open() with validated buttons, plus confirm() and prompt(); every dialog resolves null on Esc/cancel.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;

  /**
   * @typedef {Object} ModalOptions
   * @property {string} title
   * @property {Node|Node[]} body dialog content
   * @property {{label:string, kind?:'primary'|'danger', value:*}[]} buttons footer buttons, in order
   * @property {(value:*)=>(string|null)} [validate] return an error message to keep the dialog open; called with the clicked button's value
   * @property {(value:*)=>*} [result] maps the clicked button's value to the resolved value (e.g. read the form fields)
   * @property {string} [width] CSS width of the dialog, e.g. '900px'
   */

  /**
   * Opens a dialog in #modal-root. Resolves with the button's value (or result()), or null when closed with Esc.
   * @param {ModalOptions} opts
   * @returns {Promise<*>}
   */
  function open(opts) {
    return new Promise((resolve) => {
      const host = root.document.getElementById('modal-root');
      const errorEl = h('p', { class: 'form-error', role: 'alert', hidden: true });
      let backdrop = null;

      function close(value) {
        root.document.removeEventListener('keydown', onKey);
        backdrop.remove();
        resolve(value);
      }
      function onKey(e) {
        if (e.key === 'Escape') close(null);
      }
      function submit(value) {
        const msg = opts.validate ? opts.validate(value) : null;
        errorEl.textContent = msg || '';
        errorEl.hidden = !msg;
        if (!msg) close(opts.result ? opts.result(value) : value);
      }

      const buttons = opts.buttons.map((b) => h('button', { type: 'button', class: 'btn' + (b.kind ? ' btn-' + b.kind : ''), onClick: () => submit(b.value) }, b.label));
      backdrop = h('div', { class: 'modal-backdrop' },
        h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', style: opts.width ? { width: 'min(' + opts.width + ', 100%)' } : null },
          h('div', { class: 'modal-header' }, opts.title),
          h('div', { class: 'modal-body' }, opts.body, errorEl),
          h('div', { class: 'modal-footer' }, buttons)));
      host.appendChild(backdrop);
      root.document.addEventListener('keydown', onKey);
      const first = backdrop.querySelector('input, select, textarea');
      if (first) first.focus();
    });
  }

  /**
   * @param {string} title @param {string} message @param {{okLabel?:string, cancelLabel?:string, danger?:boolean}} [o]
   * @returns {Promise<boolean>} true only when the user confirmed
   */
  async function confirm(title, message, o) {
    const opts = o || {};
    const v = await open({
      title, body: h('p', { style: { whiteSpace: 'pre-wrap' } }, message),
      buttons: [{ label: opts.okLabel || 'אישור', kind: opts.danger ? 'danger' : 'primary', value: true }, { label: opts.cancelLabel || 'ביטול', value: false }]
    });
    return v === true;
  }

  /**
   * Asks for one text value.
   * @param {string} title @param {string} label @param {{initial?:string, required?:boolean, multiline?:boolean, okLabel?:string, help?:string}} [o]
   * @returns {Promise<string|null>} the text (trimmed), or null when cancelled
   */
  function prompt(title, label, o) {
    const opts = o || {};
    const input = opts.multiline ? h('textarea', { value: opts.initial || '' }) : h('input', { type: 'text', value: opts.initial || '' });
    return open({
      title,
      body: h('div', { class: 'form-row' }, h('label', null, label), opts.help ? h('div', { class: 'muted' }, opts.help) : null, input),
      buttons: [{ label: opts.okLabel || 'אישור', kind: 'primary', value: 'ok' }, { label: 'ביטול', value: null }],
      validate: (v) => (v === 'ok' && opts.required !== false && !input.value.trim() ? 'יש למלא ערך' : null),
      result: (v) => (v === 'ok' ? input.value.trim() : null)
    });
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.modal = { open, confirm, prompt };
})(window);
