// Modal dialogs (VT.ui.modal): open() with validated buttons, plus confirm() and prompt(); every dialog resolves null on Esc/cancel.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  let counter = 0;

  const FOCUSABLE = ['button', 'input', 'select', 'textarea', 'a', 'summary'];
  const FIELDS = ['input', 'select', 'textarea'];
  /** @param {Object} n @returns {string} the lower-case tag name ('' for a text node) */
  const tagOf = (n) => String((n && n.tagName) || '').toLowerCase();
  /** @param {Object} n @returns {boolean} the node is a text-like single-line input (Enter there means "submit") */
  function isLineInput(n) {
    return tagOf(n) === 'input' && ['text', 'search', 'number', 'url', 'email', 'tel', 'password', 'date', undefined, null, ''].indexOf(n.type || (n.getAttribute && n.getAttribute('type'))) !== -1;
  }
  /** @param {Object} n @returns {boolean} the node can take focus: enabled, not hidden itself or under a hidden ancestor, not tabindex=-1 */
  function canFocus(n) {
    const tag = tagOf(n);
    if (FOCUSABLE.indexOf(tag) === -1 || n.disabled) return false;
    if (tag === 'a' && !(n.getAttribute && n.getAttribute('href'))) return false;
    if (tag === 'input' && (n.type === 'hidden' || (n.getAttribute && n.getAttribute('type') === 'hidden'))) return false;
    if (n.getAttribute && n.getAttribute('tabindex') === '-1') return false;
    // elements only: the walk ends at the document, whose `hidden` says whether the browser tab is in the background
    for (let x = n; x && x.nodeType === 1; x = x.parentNode || x.parent) if (x.hidden) return false;
    return true;
  }
  /** @param {Object} node @returns {Object[]} focusable descendants in document order */
  function focusables(node) {
    const out = [];
    (function walk(n) { Array.from(n.children || []).forEach((c) => { if (c.nodeType === 1) { if (canFocus(c)) out.push(c); walk(c); } }); })(node);
    return out;
  }
  /** @param {Object} container @returns {void} focuses the first text-like field in it (after it is mounted) */
  function focusFirst(container) {
    const first = focusables(container).find((n) => FIELDS.indexOf(tagOf(n)) !== -1);
    if (first) first.focus();
  }
  /**
   * Enter in a single-line field of `container` runs onEnter (the form's primary action) instead of the browser default. Textareas, selects and buttons keep Enter.
   * @param {Object} container @param {()=>void} onEnter @returns {void}
   */
  function enterSubmits(container, onEnter) {
    container.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing || e.defaultPrevented || !isLineInput(e.target)) return;
      e.preventDefault();
      onEnter();
    });
  }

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
      let dialog = null;
      const opener = root.document.activeElement;
      const titleId = 'modal-title-' + (++counter);

      function close(value) {
        root.document.removeEventListener('keydown', onKey);
        backdrop.remove();
        if (opener && typeof opener.focus === 'function' && opener.isConnected !== false) opener.focus();
        resolve(value);
      }
      function onKey(e) {
        if (e.key === 'Escape') { close(null); return; }
        if (e.key === 'Tab') trap(e);
        else if (e.key === 'Enter' && !e.defaultPrevented && isLineInput(e.target) && dialog.contains(e.target)) {
          const primary = primaryBtn();
          if (primary) { e.preventDefault(); primary.click(); }
        }
      }
      function trap(e) {
        const list = focusables(dialog);
        if (!list.length) { e.preventDefault(); return; }
        const active = root.document.activeElement;
        const at = list.indexOf(active);
        if (e.shiftKey && at <= 0) { e.preventDefault(); list[list.length - 1].focus(); }
        else if (!e.shiftKey && (at === -1 || at === list.length - 1)) { e.preventDefault(); list[0].focus(); }
      }
      function submit(value) {
        const msg = opts.validate ? opts.validate(value) : null;
        errorEl.textContent = msg || '';
        errorEl.hidden = !msg;
        if (!msg) close(opts.result ? opts.result(value) : value);
      }

      const buttons = opts.buttons.map((b) => h('button', { type: 'button', class: 'btn' + (b.kind ? ' btn-' + b.kind : ''), onClick: () => submit(b.value) }, b.label));
      const primaryBtn = () => buttons[Math.max(0, opts.buttons.findIndex((b) => b.kind === 'primary'))] || null;
      dialog = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId, style: opts.width ? { width: 'min(' + opts.width + ', 100%)' } : null },
          h('div', { class: 'modal-header', id: titleId }, opts.title),
          h('div', { class: 'modal-body' }, opts.body, errorEl),
          h('div', { class: 'modal-footer' }, buttons));
      backdrop = h('div', { class: 'modal-backdrop' }, dialog);
      host.appendChild(backdrop);
      root.document.addEventListener('keydown', onKey);
      focusInitial();

      /** The first field; a dialog without one focuses its primary button, else its last harmless one (a destructive confirmation starts on "ביטול", so Enter does not destroy). */
      function focusInitial() {
        const field = focusables(dialog).find((n) => FIELDS.indexOf(tagOf(n)) !== -1);
        const harmless = buttons.filter((b, i) => opts.buttons[i].kind !== 'danger');
        const target = field || buttons[opts.buttons.findIndex((b) => b.kind === 'primary')] || harmless[harmless.length - 1] || buttons[0];
        if (target) target.focus();
      }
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
    const inputId = 'modal-field-' + (++counter);
    input.setAttribute('id', inputId);
    return open({
      title,
      body: h('div', { class: 'form-row' }, h('label', { for: inputId }, label), opts.help ? h('div', { class: 'muted' }, opts.help) : null, input),
      buttons: [{ label: opts.okLabel || 'אישור', kind: 'primary', value: 'ok' }, { label: 'ביטול', value: null }],
      validate: (v) => (v === 'ok' && opts.required !== false && !input.value.trim() ? 'יש למלא ערך' : null),
      result: (v) => (v === 'ok' ? input.value.trim() : null)
    });
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.modal = { open, confirm, prompt, enterSubmits, focusFirst };
})(window);
