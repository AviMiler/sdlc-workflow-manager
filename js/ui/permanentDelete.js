// The page side of permanent deletion (VT.ui.permanentDelete): the confirmation that says it is permanent, the "still in use" message, a dry run of a removal before it is queued, and deleting a whole file as the user sees it.
(function (root) {
  'use strict';
  const modal = root.VT.ui.modal;

  const PERMANENT = 'המחיקה היא לצמיתות: אי אפשר לשחזר את מה שנמחק.';

  /** @param {string} title @param {string} what the thing, e.g. 'את התגית "x"' @param {string} [note] what goes with it @returns {Promise<boolean>} true when the user confirmed */
  function confirm(title, what, note) {
    return modal.confirm(title, 'למחוק לצמיתות ' + what + '?\n' + (note ? note + '\n' : '') + PERMANENT, { okLabel: 'מחיקה', cancelLabel: 'ביטול', danger: true });
  }

  /** @param {{name:string, onDelete:()=>void, onRestore?:(()=>void)|null}[]} items entries removed earlier (hidden in the file) @returns {HTMLElement|null} a line listing them, each with "שחזור" (when it can come back) and a permanent delete */
  function removed(items) {
    const h = root.VT.dom.h;
    if (!items.length) return null;
    const button = (label, x, onClick) => h('button', { type: 'button', class: 'btn btn-ghost btn-small', 'aria-label': label + ': ' + x.name, onClick }, label.split(' ')[0]);
    return h('div', { class: 'removed-list muted' }, 'הוסרו: ', items.map((x) => h('span', { class: 'removed-item' }, x.name + ' ',
      x.onRestore ? button('שחזור', x, x.onRestore) : null, button('מחיקה לצמיתות', x, x.onDelete))));
  }

  /** @param {string} message @returns {Promise<*>} a message the user closes */
  function tell(message) {
    return modal.open({ title: 'המחיקה לא בוצעה', body: root.VT.dom.h('p', { style: { whiteSpace: 'pre-wrap' } }, message), buttons: [{ label: 'סגירה', kind: 'primary', value: true }] });
  }

  /** @param {{status:string, reason?:string, denied?:Object[], error?:string}} r a refusal @returns {string} Hebrew */
  function refusal(r) {
    if (r.reason === 'in-use') return root.VT.saveFlow.inUseMessage(r.denied);
    if (r.status === 'conflict') return 'הפריט שונה בינתיים על ידי משתמש אחר, ולכן לא נמחק. רעננו ונסו שוב.';
    if (r.status === 'forbidden') return 'אין לך הרשאה למחוק את הפריט.';
    return 'המחיקה נכשלה: ' + root.VT.format.errorText(r.error || r.status);
  }

  /**
   * Asks the server whether a removal would be refused as "in use", before anything is queued; shows where it is used.
   * @param {Object} ctx @param {string} path the file @param {Object} base the saved document @param {(session:Object)=>void} apply makes only the removal on a session over base
   * @returns {Promise<boolean>} true when it is blocked (the caller stops)
   */
  async function inUse(ctx, path, base, apply) {
    const session = root.VT.session.createSession(base, { actor: ctx.user, now: ctx.now });
    apply(session);
    if (!ctx.store || !session.isDirty()) return false; // nothing saved yet: nothing can use it
    const r = await ctx.store.checkSave(path, { dirty: session.dirty, actor: ctx.user });
    if (r.reason !== 'in-use') return false; // any other refusal is reported by the save itself
    await tell(refusal(r));
    return true;
  }

  /**
   * Confirms and permanently deletes a whole file, only if nothing in it changed since it was loaded (deletion.docStamp).
   * @param {Object} ctx @param {string} path @param {Object} doc as loaded @param {{title:string, what:string, note?:string}} o
   * @returns {Promise<boolean>} true when the file is gone
   */
  async function file(ctx, path, doc, o) {
    const stamp = root.VT.deletion.docStamp(doc);
    const dry = await ctx.store.checkDelete(path, stamp, ctx.user);
    if (dry.status === 'missing') return true;
    if (dry.status !== 'ok') { await tell(refusal(dry)); return false; }
    if (!(await confirm(o.title, o.what, o.note))) return false;
    const r = await ctx.store.deleteDocument(path, stamp, ctx.user);
    if (r.status !== 'deleted' && r.status !== 'missing') { await tell(refusal(r)); return false; }
    root.VT.ui.toast.show('success', 'נמחק');
    return true;
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.permanentDelete = { confirm, inUse, file, removed };
})(window);
