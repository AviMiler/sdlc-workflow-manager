// Save flow shared by every editing screen: runs storage.save, loops through conflict choices, edits of deleted items and override notes via injected dialogs, reports failures visibly.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const F = isNode ? require('./format.js') : root.VT.format;
  const PERM = isNode ? require('../model/permissions.js') : root.VT.permissions;

  const DEFAULT_MAX_ROUNDS = 5;

  /**
   * @typedef {Object} SaveDialogs
   * @property {(conflicts:Object[], info:{fresh:Object,session:Object,viewer?:string})=>Promise<null|Object<string,{choice:'mine'|'theirs'|'edit', note?:string}>>} resolveConflicts
   *   one choice per conflict path, or null to cancel the save
   * @property {(labels:string[], othersLeft:boolean)=>Promise<boolean>} [confirmDropDeleted] edits of items someone else deleted can never be saved: true = give them up (and save the rest), false = keep everything; default: a modal
   * @property {(paths:string[], info:{fresh:Object,session:Object,viewer?:string})=>Promise<null|Object<string,string>>} askNote note per path, or null to cancel
   * @typedef {{status:'saved', doc:Object, applied:Object[], dropped:string[]} | {status:'cancelled'} | {status:'edit', paths:string[]} |
   *   {status:'forbidden', reason:string, denied:Object[], error:string, message:string} |
   *   {status:'failed'|'corrupt'|'readonly'|'missing', error:string, message:string}} SaveOutcome
   */

  const KEPT = '\nהשינויים נשארו בטופס.';
  /** What the access tiers are called in a refusal (the server's refusal `denied` list: a tier shows as "@<tier>"). */
  const TIER_LABELS = { '@manager': 'מנהל הגירסה', '@owner': 'אחראי המערכת', '@holders': 'מחזיק בתפקיד', '@perform': 'משובץ לתפקיד המבצע', '@slot': 'משובץ לתפקיד המבצע', '@member-or-manager': 'חבר בצוות הגירסה או מנהל הגירסה' };

  /** @param {{objects:string[]}[]} denied an 'in-use' refusal: each entry's objects name the places @returns {string} Hebrew: what blocks the deletion and where to remove it first */
  function inUseMessage(denied) {
    const places = [];
    (denied || []).forEach((d) => (d.objects || []).forEach((p) => { if (places.indexOf(p) === -1) places.push(p); }));
    return 'לא ניתן למחוק: הפריט עדיין בשימוש. יש להסיר אותו שם קודם:\n' + places.join('\n');
  }

  /** @param {{reason?:string, denied?:{objects:string[], reason:string}[]}} result a 'forbidden' save result @returns {string} Hebrew message naming what is missing */
  function forbiddenMessage(result) {
    const denied = result.denied || [];
    if (result.reason === 'in-use') return inUseMessage(denied) + KEPT;
    if (result.reason === 'locked') return 'קובץ ההרשאות פגום או נכתב בגירסה חדשה יותר, ולכן השמירה חסומה עד שיתוקן.' + KEPT;
    if (result.reason === 'lockout') {
      const noHolder = denied.some((d) => d.reason === 'enforcement-without-holder');
      return (noHolder ? 'לא ניתן להפעיל אכיפת הרשאות כשאין משתמש פעיל עם הרשאת ניהול הרשאות.' : 'לא ניתן לשמור: השינוי היה מסיר את בעל ניהול ההרשאות האחרון.') + KEPT;
    }
    if (denied.some((d) => d.cause === 'settings-unreadable')) return 'לא ניתן לקרוא את קובץ ההגדרות, ולכן לא ניתן לאמת מי אחראי המערכת.' + KEPT;
    if (denied.some((d) => d.cause === 'template-missing')) return 'התבנית לא נמצאה או מוסתרת, ולכן לא ניתן לפתוח גירסה ממנה.' + KEPT;
    if (result.reason === 'unknown-path') return 'הפעולה אינה מותרת.' + KEPT;
    if (result.reason === 'locked-version') return 'הגירסה שוחררה או בוטלה, ולכן הרכיבים שלה (כמו תוכנית העלייה) נעולים לעריכה.' + KEPT;
    if (denied.some((d) => d.reason === 'not-listed')) return 'אינך משובץ לתפקיד שמבצע את השדה, או שהתפקיד לא משובץ.' + KEPT;
    if (denied.some((d) => d.reason === 'not-version-position')) return 'התפקיד אינו בשימוש בגירסה הזו: יש להוסיף אותו לשדה לפני שמשבצים אליו.' + KEPT;
    if (denied.some((d) => (d.objects || []).indexOf('@holders') !== -1)) return 'המשתמש שנבחר אינו מחזיק בתפקיד או שאינו פעיל.' + KEPT;
    if (denied.some((d) => d.reason === 'gate-blocked')) return 'שער השחרור חוסם את המעבר לשחרור: יש שדות חובה שלא הושלמו.' + KEPT;
    const labels = [];
    denied.forEach((d) => d.objects.forEach((o) => {
      const label = PERM.CATALOG_BY_ID[o] ? PERM.CATALOG_BY_ID[o].label : TIER_LABELS[o] || o;
      if (labels.indexOf(label) === -1) labels.push(label);
    }));
    return 'אין לך הרשאה לבצע את הפעולה. נדרשת אחת מההרשאות: ' + labels.join(', ') + '.' + KEPT;
  }

  /** Technical error texts (the transport's and the JSON reader's, English) and what the user reads instead. */
  const TECHNICAL = [
    [/^JSON parse failed/, 'תוכן הקובץ אינו JSON תקין'],
    [/^The server did not answer/, 'השרת לא ענה'],
    [/^Unexpected answer from the server/, 'התקבלה תשובה לא צפויה מהשרת']
  ];

  /** @param {string} [error] @returns {string} Hebrew for a technical error; a message the server wrote itself is kept as it is */
  function errorText(error) {
    const err = String(error || '');
    const hit = TECHNICAL.find((t) => t[0].test(err));
    return hit ? hit[1] : err;
  }

  /** @param {{status:string, error?:string, reason?:string, denied?:Object[]}} result failed/corrupt/readonly/missing/forbidden @returns {string} Hebrew message; always says the edits stay in the form */
  function messageFor(result) {
    const err = errorText(result.error);
    switch (result.status) {
      case 'forbidden': return forbiddenMessage(result);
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

  function droppedMessage(doc, dropped, viewer) {
    return (dropped.length === 1 ? 'שינוי אחד שלך לא נשמר' : dropped.length + ' שינויים שלך לא נשמרו') + ', כי נבחר להשאיר את הערך של המשתמש האחר: ' + dropped.map((p) => F.pathLabel(doc, p, viewer)).join(', ');
  }

  /** A successful save closes the open error toasts of earlier failed attempts (QA 27). */
  function dismissStaleErrors() {
    const t = root.VT && root.VT.ui && root.VT.ui.toast;
    if (t && t.dismissErrors) t.dismissErrors();
  }

  function reportSaved(notify, r, viewer) {
    if (r.applied.some((a) => !a.already)) notify('success', 'נשמר');
    if (r.dropped.length) notify('warn', droppedMessage(r.doc, r.dropped, viewer));
  }

  const GONE = 'פריט שנמחק';

  /**
   * Name of an edit whose item someone else deleted, read from the user's own copy; never an internal path or id.
   * @param {Object} session @param {string} path @param {string} [viewer] @returns {string}
   */
  function goneLabel(session, path, viewer) {
    for (const doc of [session.working, session.base]) {
      const label = F.pathLabel(doc, path, viewer);
      // an unresolved path comes back as it is, or with the raw id of the missing row in it
      if (label !== path && !/(^|[^A-Za-z])[a-z]{2,5}_[a-z0-9_]{4,}/.test(label)) return label;
    }
    return GONE;
  }

  /** @param {string[]} labels @param {boolean} othersLeft other unsaved changes remain @returns {Promise<boolean>} */
  function defaultConfirmDrop(labels, othersLeft) {
    return root.VT.ui.modal.confirm('פריטים שנמחקו', 'מישהו אחר מחק לצמיתות פריטים שערכתם, ולכן אי אפשר לשמור את השינויים בהם:\n' + labels.join('\n') +
      '\n\n' + (othersLeft ? 'לוותר על השינויים האלה ולשמור את השאר?' : 'לוותר על השינויים האלה?'), { okLabel: othersLeft ? 'ויתור עליהם ושמירה' : 'ויתור על השינויים', cancelLabel: 'ביטול', danger: true });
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
    const viewerId = opts.actor ? opts.actor.id : undefined; // personal side lists of others are not named in messages
    const fail = (status, error, extra) => {
      const outcome = Object.assign({ status, error }, extra || {});
      outcome.message = messageFor(outcome);
      notify('error', outcome.message);
      return outcome;
    };

    for (let round = 0; round < (opts.maxRounds || DEFAULT_MAX_ROUNDS); round++) {
      const sent = JSON.parse(JSON.stringify(session.dirty)); // what this round sends; edits typed during the await are kept after accept
      const r = await opts.store.save(opts.path, {
        base: session.base, dirty: session.dirty, actor: opts.actor, resolutions, requireNoteOnOverride: opts.requireNoteOnOverride
      });
      if (r.status === 'saved') {
        session.accept(r.doc, sent);
        dismissStaleErrors();
        reportSaved(notify, r, viewerId);
        return { status: 'saved', doc: r.doc, applied: r.applied, dropped: r.dropped };
      }
      if (r.status === 'edit') {
        session.rebase(r.fresh, r.paths);
        notify('warn', 'הערכים הבאים רועננו לגרסה העדכנית, ערכו אותם מחדש ושמרו: ' + r.paths.map((p) => F.pathLabel(r.fresh, p, viewerId)).join(', '));
        return { status: 'edit', paths: r.paths };
      }
      if (r.status === 'conflicts') {
        const gone = r.conflicts.filter((c) => c.orphan).map((c) => c.path);
        if (gone.length) {
          const labels = Array.from(new Set(gone.map((p) => goneLabel(session, p, viewerId))));
          const othersLeft = Object.keys(session.dirty).some((p) => gone.indexOf(p) === -1);
          if (!(await (dialogs.confirmDropDeleted || defaultConfirmDrop)(labels, othersLeft))) return { status: 'cancelled' };
          session.rebase(r.fresh, gone); // the deleted items leave the screen; every other edit stays pending
          notify('warn', 'השינויים בפריטים שנמחקו לא נשמרו: ' + labels.join(', '));
          if (!session.isDirty()) return { status: 'saved', doc: r.fresh, applied: [], dropped: gone };
          continue;
        }
        const choices = await dialogs.resolveConflicts(r.conflicts, { fresh: r.fresh, session, viewer: viewerId });
        if (!choices) return { status: 'cancelled' };
        Object.assign(resolutions, buildResolutions(r.conflicts, choices));
        continue;
      }
      if (r.status === 'needs-note') {
        const notes = await dialogs.askNote(r.paths, { fresh: r.fresh, session, viewer: viewerId });
        if (!notes) return { status: 'cancelled' };
        applyNotes(session, resolutions, notes);
        continue;
      }
      return fail(r.status, r.error, r.status === 'forbidden' ? { reason: r.reason, denied: r.denied } : null);
    }
    return fail('failed', 'הנתונים השתנו שוב ושוב במהלך השמירה');
  }

  const api = { runSave, messageFor, inUseMessage, buildResolutions };
  const VT = (root.VT = root.VT || {});
  VT.saveFlow = api;
  if (isNode) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
