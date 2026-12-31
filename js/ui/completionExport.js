// The completion export (SPEC 5.9): after a version was saved as released, and from "ייצוא לתיקייה", builds its CSV and report from the SAVED version, has the server write them into the folders of the settings, and says what was saved and what was not. Never throws: a failed export never undoes a release.
(function (root) {
  'use strict';
  const O = root.VT.ui.versionOptions;
  const SET = root.VT.settings;
  const toast = root.VT.ui.toast;

  const FOLDER = { export: 'תיקיית הייצוא', backup: 'תיקיית הגיבוי' };
  const RETRY = 'לניסיון נוסף: "ייצוא לתיקייה" בתפריט הפעולות של הגירסה.';
  const FOLDER_PROBLEM = {
    'not-set': 'לא הוגדרה', invalid: 'הנתיב אינו נתיב מלא', 'data-folder': 'הנתיב הוא תיקיית נתונים של המערכת', missing: 'התיקייה לא נמצאה', denied: 'אין הרשאת כתיבה לתיקייה'
  };
  const FILE_PROBLEM = { locked: 'הקובץ פתוח בתוכנה אחרת', denied: 'אין הרשאת כתיבה', failed: 'הכתיבה נכשלה' };
  const PDF_PROBLEM = { 'no-browser': 'לא נמצאו Chrome או Edge במחשב', timeout: 'ההפקה ארכה יותר מדי זמן', failed: 'ההפקה נכשלה' };
  const REFUSED = {
    'not-released': 'הגירסה אינה בסטטוס שוחרר בקובץ השמור', 'version-unreadable': 'קובץ הגירסה לא נקרא', 'settings-unreadable': 'קובץ ההגדרות לא נקרא'
  };

  /** @param {{kind:string, status:string, path:string, files:{name:string, ok:boolean, reason?:string}[]}} t @returns {string} one line about one folder */
  function targetLine(t) {
    const name = FOLDER[t.kind] || t.kind;
    const saved = t.files.filter((f) => f.ok).map((f) => f.name);
    const failed = t.files.filter((f) => !f.ok).map((f) => f.name + ' (' + (FILE_PROBLEM[f.reason] || FILE_PROBLEM.failed) + ')');
    if (!t.files.length) return name + ': לא נשמר. ' + (FOLDER_PROBLEM[t.status] || 'השמירה נכשלה') + (t.path ? ' (' + t.path + ')' : '') + '.';
    return name + ': ' + (saved.length ? 'נשמרו ' + saved.join(', ') : '') + (saved.length && failed.length ? '. ' : '') + (failed.length ? 'לא נשמרו ' + failed.join(', ') : '') + '.';
  }

  /**
   * @param {Object} r the server's exportVersion answer @returns {{kind:'success'|'warn'|'error', text:string}} what the user is told: success only when both folders got both files
   */
  function describe(r) {
    if (r.status !== 'done') return { kind: 'error', text: 'קבצי הגירסה לא נשמרו: ' + (REFUSED[r.status] || 'השמירה נכשלה') + '.\n' + RETRY };
    if (r.targets.every((t) => t.status === 'not-set')) return { kind: 'warn', text: 'קבצי הגירסה לא נשמרו: לא הוגדרו תיקיות ייצוא במסך ההגדרות.\nאחרי ההגדרה: "ייצוא לתיקייה" בתפריט הפעולות של הגירסה.' };
    const lines = r.targets.map(targetLine);
    if (!r.pdf.ok) lines.push('קובץ ה-PDF לא הופק: ' + (PDF_PROBLEM[r.pdf.reason] || PDF_PROBLEM.failed) + '.');
    if (r.pdf.ok && r.targets.every((t) => t.status === 'ok')) return { kind: 'success', text: 'קבצי הגירסה נשמרו בתיקיית הייצוא ובתיקיית הגיבוי, תחת ' + r.folder };
    return { kind: 'error', text: ['חלק מקבצי הגירסה לא נשמרו (' + r.folder + '):'].concat(lines, RETRY).join('\n') };
  }

  async function templateNameOf(ctx, doc) {
    const id = doc.origin && doc.origin.templateId;
    if (!id) return '';
    try { const r = await ctx.store.readJson('templates/' + id + '.json'); return r.state === 'ok' ? r.doc.def.name : ''; } catch (e) { return ''; } // the report then shows the id
  }

  /** @param {Object} ctx @param {Object} doc the saved version @param {boolean} archived @returns {Promise<{csv:string, html:string}>} */
  async function contents(ctx, doc, archived) {
    const live = await root.VT.ui.componentLibrary.load(ctx);
    const lib = archived ? root.VT.componentLibrary.withSnapshot(doc.componentSnapshot, live) : live;
    const names = { userName: (id) => O.userName(ctx, id), roleName: (id) => SET.roleName(ctx.settings, id) };
    return { csv: root.VT.csv.versionCsv(doc, names), html: root.VT.ui.versionReport.build({ doc, ctx, lib, templateName: await templateNameOf(ctx, doc) }) };
  }

  const running = {}; // path -> true: a second click while the files are being written does nothing

  /**
   * Exports a released version and shows the result as a toast.
   * @param {Object} ctx app context @param {string} path the version's storage path @param {{doc?:Object, archived?:boolean, released?:boolean, unsaved?:boolean}} [o]
   *   doc = the document just saved (else it is read again); released = right after a release (the message says the release itself succeeded); unsaved = the page holds edits that are not in the files
   * @returns {Promise<void>}
   */
  async function run(ctx, path, o) {
    const opts = o || {};
    if (running[path]) return;
    running[path] = true;
    let out;
    try {
      toast.show('info', opts.released ? 'הגירסה שוחררה. קבצי הגירסה נשמרים בתיקיות…' : 'קבצי הגירסה נשמרים בתיקיות…');
      const read = opts.doc ? { state: 'ok', doc: opts.doc } : await ctx.store.readJson(path);
      if (read.state !== 'ok') out = describe({ status: 'version-unreadable' });
      else out = describe(await ctx.store.exportVersion(path, await contents(ctx, read.doc, !!opts.archived), ctx.user));
    } catch (e) {
      root.console.error('completion export', e);
      out = { kind: 'error', text: 'קבצי הגירסה לא נשמרו: ' + toast.messageOf(e) + '\n' + RETRY };
    } finally {
      delete running[path];
    }
    toast.show(out.kind, (opts.released && out.kind !== 'success' ? 'הגירסה שוחררה.\n' : '') + out.text + (opts.unsaved ? '\nשינויים שלא נשמרו אינם כלולים בקבצים.' : ''));
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.completionExport = { run, describe };
})(window);
