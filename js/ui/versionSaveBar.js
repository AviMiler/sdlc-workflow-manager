// Save bar of the version page: "N שינויים שלא נשמרו", "ביטול" (asks first, then the host drops every pending edit) and "שמור". The floating bar (form and team tabs) carries data-shortcut="save" for Ctrl+S; its inline variant is the footer of a side drawer and has no shortcut mark, so Ctrl+S always finds one button.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const VE = root.VT.versionEdit;
  const modal = root.VT.ui.modal;
  const toast = root.VT.ui.toast;

  /** @param {number} n @returns {string} "שינוי אחד שלא נשמר" / "N שינויים שלא נשמרו" */
  const countText = (n) => (n === 1 ? 'שינוי אחד שלא נשמר' : n + ' שינויים שלא נשמרו');

  /**
   * @param {{session:Object, onSave:()=>void, onDiscard:()=>void, inline?:boolean, countOf?:(session:Object)=>number, discardText?:string}} o onSave runs from the "שמור" button (the host guards errors); onDiscard runs after the user confirmed;
   *   inline: the bar sits inside a drawer (static position, class `savebar-inline`) and its save button is NOT the Ctrl+S target;
   *   countOf: what the bar counts and shows for (default: every pending change of the page; the notebook's footer counts only its own); discardText: the confirmation question
   * @returns {{el:HTMLElement, saveBtn:HTMLButtonElement, update:(visible:boolean)=>void}} update(visible): shown only when visible and something is pending; the saveBtn stays enabled while pending
   */
  function create(o) {
    const count = o.countOf || VE.dirtyCount;
    const text = h('span', { class: 'savebar-text', role: 'status' });
    const shortcut = o.inline ? {} : root.VT.ui.shortcuts.saveAttrs();
    const saveBtn = h('button', Object.assign({ type: 'button', class: 'btn btn-primary', onClick: () => o.onSave() }, shortcut), 'שמירה');
    async function discard() {
      const ok = await modal.confirm('ביטול שינויים', o.discardText || 'לבטל את כל השינויים שלא נשמרו? הפעולה אינה הפיכה.', { okLabel: 'ביטול השינויים', cancelLabel: 'חזרה', danger: true });
      if (ok) o.onDiscard();
    }
    const cancel = h('button', { type: 'button', class: 'btn btn-ghost', onClick: () => discard().catch((e) => toast.reportError('ביטול שינויים', e)) }, 'ביטול');
    const el = h('div', { class: 'savebar no-print' + (o.inline ? ' savebar-inline' : ''), hidden: true }, text, cancel, saveBtn);
    function update(visible) {
      const n = count(o.session);
      text.textContent = countText(n);
      saveBtn.disabled = n === 0;
      el.hidden = !visible || n === 0;
    }
    return { el, saveBtn, update };
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.versionSaveBar = { create, countText };
})(window);
