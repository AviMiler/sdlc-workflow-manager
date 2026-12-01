// Save flow shared by every editing screen: runs storage.save, loops through conflict choices and override notes via injected dialogs, reports failures visibly.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const F = isNode ? require('./format.js') : root.VT.format;

  const DEFAULT_MAX_ROUNDS = 5;

  /**
   * @typedef {Object} SaveDialogs
   * @property {(conflicts:Object[], info:{fresh:Object,session:Object})=>Promise<null|Object<string,{choice:'mine'|'theirs'|'edit', note?:string}>>} resolveConflicts
   *   one choice per conflict path, or null to cancel the save
   * @property {(paths:string[], info:{fresh:Object,session:Object})=>Promise<null|Object<string,string>>} askNote note per path, or null to cancel
   * @typedef {{status:'saved', doc:Object, applied:Object[], dropped:string[]} | {status:'cancelled'} | {status:'edit', paths:string[]} |
   *   {status:'failed'|'corrupt'|'readonly'|'missing', error:string, message:string}} SaveOutcome
   */

  /** @param {{status:string, error?:string}} result failed/corrupt/readonly/missing @returns {string} Hebrew message; always says the edits stay in the form */
  function messageFor(result) {
    const err = result.error || '';
    switch (result.status) {
      case 'corrupt': return 'הקובץ פגום ולא נדרס: ' + err + '\nהשינויים נשארו בטופס, אך לא ניתן לשמור אותם עד שהקובץ יתוקן.';
      case 'readonly': return 'הקובץ נכתב בגירסה חדשה יותר של הכלי ונפתח לקריאה בלבד. לא ניתן לשמור. השינויים נשארו בטופס.';
      case 'missing': return 'הקובץ כבר לא קיים (נמחק או הועבר לארכיון). השינויים נשארו בטופס, אך לא ניתן לשמור אותם.';
      default: return 'השמירה נכשלה: ' + err + '\nהשינויים נשארו בטופס. אפשר לנסות לשמור שוב.';
    }
  }

  /**
   * Turns the dialog's choices into storage resolutions, tagging each with the rev the user decided against.
   * @param {{path:string, theirRev:number}[]} conflicts @param {Object<string,{choice:string, note?:string}>} choices
   * @returns {Object<string,{choice:string, rev:number, note:string|undefined}>}
   * @throws {Error} when a conflict has no choice (a dialog bug: never guess)
   */
  function buildResolutions(conflicts, choices) {
    const out = {};
    conflicts.forEach((c) => {
      const ch = choices && choices[c.path];
      if (!ch || !ch.choice) throw new Error('saveFlow: no choice given for conflict at ' + c.path);
      out[c.path] = { choice: ch.choice, rev: c.theirRev, note: ch.note };
    });
    return out;
  }

  /** Puts a typed override note where the next storage.save will read it: on the resolution if there is one, else on the dirty entry. */
  function applyNotes(session, resolutions, notes) {
    Object.keys(notes).forEach((path) => {
      if (resolutions[path]) resolutions[path].note = notes[path];
      else session.patch(path, {}, notes[path]);
    });
  }

  function defaultDialogs() {
    const d = root.VT && root.VT.ui && root.VT.ui.conflictDialog;
    if (!d) throw new Error('saveFlow: no dialogs given and VT.ui.conflictDialog is not loaded');
    return d;
  }

  function defaultNotify() {
    const t = root.VT && root.VT.ui && root.VT.ui.toast;
    if (!t) throw new Error('saveFlow: no notify given and VT.ui.toast is not loaded');
    return t.show;
  }

  function droppedMessage(doc, dropped) {
    return dropped.length + ' שינויים שלך לא נשמרו, כי נבחר להשאיר את הערך של המשתמש האחר: ' + dropped.map((p) => F.pathLabel(doc, p)).join(', ');
  }

  function reportSaved(notify, r) {
    if (r.applied.some((a) => !a.already)) notify('success', 'נשמר');
    if (r.dropped.length) notify('warn', droppedMessage(r.doc, r.dropped));
  }

  /**
   * Saves the session's dirty edits to `path` (DATA_MODEL §7), asking the user whenever storage needs a decision.
   * Edits are never discarded except by an explicit "theirs" choice; after any non-'saved' outcome they remain in the session.
   * @param {{store:Object, path:string, session:Object, actor:{id:string,name:string}, dialogs?:SaveDialogs,
   *   notify?:(kind:'success'|'warn'|'error', message:string)=>void, requireNoteOnOverride?:boolean, maxRounds?:number}} opts
   * @returns {Promise<SaveOutcome>}
   */
  async function runSave(opts) {
    const session = opts.session;
    const dialogs = opts.dialogs || defaultDialogs();
    const notify = opts.notify || defaultNotify();
    const resolutions = {};
    const fail = (status, error) => {
      const outcome = { status, error, message: messageFor({ status, error }) };
      notify('error', outcome.message);
      return outcome;
    };

    for (let round = 0; round < (opts.maxRounds || DEFAULT_MAX_ROUNDS); round++) {
      const r = await opts.store.save(opts.path, {
        base: session.base, dirty: session.dirty, actor: opts.actor, resolutions, requireNoteOnOverride: opts.requireNoteOnOverride
      });
      if (r.status === 'saved') {
        session.accept(r.doc);
        reportSaved(notify, r);
        return { status: 'saved', doc: r.doc, applied: r.applied, dropped: r.dropped };
      }
      if (r.status === 'edit') {
        session.rebase(r.fresh, r.paths);
        notify('warn', 'הערכים הבאים רועננו לגרסה העדכנית, ערכו אותם מחדש ושמרו: ' + r.paths.map((p) => F.pathLabel(r.fresh, p)).join(', '));
        return { status: 'edit', paths: r.paths };
      }
      if (r.status === 'conflicts') {
        if (r.conflicts.some((c) => c.orphan)) return fail('failed', 'הפריט שהשינוי שייך אליו כבר לא קיים בקובץ: ' + r.conflicts.filter((c) => c.orphan).map((c) => c.path).join(', '));
        const choices = await dialogs.resolveConflicts(r.conflicts, { fresh: r.fresh, session });
        if (!choices) return { status: 'cancelled' };
        Object.assign(resolutions, buildResolutions(r.conflicts, choices));
        continue;
      }
      if (r.status === 'needs-note') {
        const notes = await dialogs.askNote(r.paths, { fresh: r.fresh, session });
        if (!notes) return { status: 'cancelled' };
        applyNotes(session, resolutions, notes);
        continue;
      }
      return fail(r.status, r.error);
    }
    return fail('failed', 'הנתונים השתנו שוב ושוב במהלך השמירה');
  }

  const api = { runSave, messageFor, buildResolutions };
  const VT = (root.VT = root.VT || {});
  VT.saveFlow = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
