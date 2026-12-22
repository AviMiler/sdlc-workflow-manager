// Small shared widgets of the value editors: segmented control (radio buttons), toggle chip, and a thin progress bar; each keeps its own state so editors never redraw. Also the print hook that copies the full text of the screen's text boxes for paper.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;

  /** @typedef {{id:string, label:string, tone?:'primary'|'ok'|'warn'|'danger'|'muted'}} SegOption */

  /**
   * Segmented control: one button per option, exactly one marked (aria-checked + .is-on). Picking only calls onPick; the caller decides
   * whether the pick is accepted and then calls set(), so a refused pick (e.g. waiting for a reason) leaves the mark where it was.
   * @param {SegOption[]} options @param {string} value currently selected id @param {(id:string)=>void} onPick @param {{label?:string}} [o] label = accessible group name
   * @returns {{el:HTMLElement, set:(id:string)=>void}}
   */
  function segmented(options, value, onPick, o) {
    const toneOf = (opt) => 'tone-' + (opt.tone || 'primary');
    const buttons = options.map((opt) => h('button', { type: 'button', role: 'radio', class: 'fseg-btn ' + toneOf(opt), 'aria-checked': 'false', onClick: () => onPick(opt.id) }, opt.label));
    const el = h('div', { class: 'fseg', role: 'radiogroup', 'aria-label': (o && o.label) || null }, buttons);
    function set(id) {
      buttons.forEach((b, i) => {
        const on = options[i].id === id;
        b.setAttribute('aria-checked', on ? 'true' : 'false');
        b.className = 'fseg-btn ' + toneOf(options[i]) + (on ? ' is-on' : '');
      });
    }
    set(value);
    return { el, set };
  }

  /**
   * Toggle chip (a button with aria-pressed) that flips itself on click and reports the new state.
   * @param {string} label @param {boolean} on @param {(on:boolean)=>void} onChange @returns {HTMLButtonElement}
   */
  function chipToggle(label, on, onChange) {
    let state = !!on;
    const b = h('button', { type: 'button', class: 'chip-toggle', 'aria-pressed': 'false', onClick: () => { state = !state; paint(); onChange(state); } }, label);
    function paint() {
      b.setAttribute('aria-pressed', state ? 'true' : 'false');
      b.className = 'chip-toggle' + (state ? ' is-on' : '');
    }
    paint();
    return b;
  }

  /** @param {number} done @param {number} total @returns {number} whole percent 0..100 ("0" when total is not positive) */
  const percentOf = (done, total) => (total > 0 ? Math.max(0, Math.min(100, Math.round((done / total) * 100))) : 0);

  /**
   * Thin progress bar with a "done/total" caption; update() redraws both.
   * @returns {{el:HTMLElement, update:(done:number, total:number)=>void}}
   */
  function miniProgress() {
    const caption = h('span', { class: 'check-progress' });
    const fill = h('span', { class: 'check-fill' });
    const el = h('div', { class: 'check-meter' }, h('span', { class: 'check-track', 'aria-hidden': 'true' }, fill), caption);
    function update(done, total) {
      caption.textContent = done + '/' + total;
      fill.style.width = percentOf(done, total) + '%';
      el.hidden = !(total > 0);
    }
    update(0, 0);
    return { el, update };
  }

  // ---------- print: the full text of every text box (a box is one line or a fixed height on paper) ----------
  const PRINT_BOXES = '#view textarea, #view input[type="text"]:not([role="combobox"])';

  /** Removes the copies made by addPrintMirrors. */
  function removePrintMirrors() {
    root.document.querySelectorAll('.print-mirror').forEach((m) => m.remove());
  }

  /** After every non-empty text box of the screen, a plain block with its current (also unsaved) text; css/print.css shows it instead of the box. */
  function addPrintMirrors() {
    removePrintMirrors();
    root.document.querySelectorAll(PRINT_BOXES).forEach((box) => {
      if (box.value) box.after(h('div', { class: 'print-mirror print-only' }, box.value));
    });
  }

  if (root.addEventListener) {
    root.addEventListener('beforeprint', addPrintMirrors);
    root.addEventListener('afterprint', removePrintMirrors);
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.fieldWidgets = { segmented, chipToggle, miniProgress, percentOf, addPrintMirrors, removePrintMirrors };
})(window);
