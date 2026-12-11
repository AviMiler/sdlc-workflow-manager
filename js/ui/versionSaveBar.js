// Floating save bar of the version page (form and team tabs): "N שינויים לא שמורים", "ביטול" (asks first, then the host drops every pending edit) and the "שמור" button that Ctrl+S finds (data-shortcut="save").
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const VE = root.VT.versionEdit;
  const modal = root.VT.ui.modal;
  const toast = root.VT.ui.toast;

  /** @param {number} n @returns {string} "שינוי אחד לא שמור" / "N שינויים לא שמורים" */
  const countText = (n) => (n === 1 ? 'שינוי אחד לא שמור' : n + ' שינויים לא שמורים');

  /**
   * @param {{session:Object, onSave:()=>void, onDiscard:()=>void}} o onSave runs from the "שמור" button (the host guards errors); onDiscard runs after the user confirmed
   * @returns {{el:HTMLElement, saveBtn:HTMLButtonElement, update:(visible:boolean)=>void}} update(visible): shown only when visible and something is pending; the saveBtn stays enabled while pending
   */
  function create(o) {
    const text = h('span', { class: 'savebar-text', role: 'status' });
    const saveBtn = h('button', Object.assign({ type: 'button', class: 'btn btn-primary', onClick: () => o.onSave() }, root.VT.ui.shortcuts.saveAttrs()), 'שמור');
    async function discard() {
      const ok = await modal.confirm('ביטול שינויים', 'לבטל את כל השינויים שלא נשמרו? הפעולה אינה הפיכה.', { okLabel: 'ביטול השינויים', cancelLabel: 'חזרה', danger: true });
      if (ok) o.onDiscard();
    }
    const cancel = h('button', { type: 'button', class: 'btn btn-ghost', onClick: () => discard().catch((e) => toast.reportError('ביטול שינויים', e)) }, 'ביטול');
    const el = h('div', { class: 'savebar no-print', hidden: true }, text, cancel, saveBtn);
    function update(visible) {
      const n = VE.dirtyCount(o.session);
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
