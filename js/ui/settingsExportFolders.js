// The "תיקיות ייצוא" card of the settings screen (SPEC 5.9): the shared export and backup folders of released versions. A typed path, "עיון…" (the Windows folder dialog, opened by the local server) and "בדיקה" (exists and writable). Saved with the screen's save.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const C = root.VT.ui.controls;
  const SET = root.VT.settings;

  const FIELDS = [['exportFolder', 'תיקיית ייצוא'], ['backupFolder', 'תיקיית גיבוי']];
  const NOT_FULL = 'יש להזין נתיב מלא, למשל M:\\exports או \\\\server\\share\\exports. הנתיב הזה לא יישמר.';
  const CHECK = {
    ok: ['ok', 'התיקייה קיימת וניתן לכתוב בה.'], missing: ['error', 'התיקייה לא נמצאה.'], denied: ['error', 'התיקייה קיימת, אבל אין לך הרשאת כתיבה בה.'],
    'data-folder': ['error', 'זו תיקיית נתונים של המערכת. בחרו תיקייה אחרת.'], invalid: ['error', 'יש להזין נתיב מלא.']
  };
  const PICK = {
    busy: ['error', 'חלון בחירת תיקייה כבר פתוח. סיימו בו את הבחירה, או סגרו אותו.'], unavailable: ['error', 'אי אפשר לפתוח חלון בחירה מהשרת הזה. הקלידו את הנתיב.'], cancelled: ['', '']
  };

  /**
   * @param {{session:Object, ctx:Object, readOnly:boolean, onChange:()=>void}} o session = the settings session; onChange runs after every edit
   * @returns {HTMLElement}
   */
  function create(o) {
    const { session, ctx } = o;

    function field(key, label) {
      const saved = () => session.base[key] || '';
      const message = h('div', { class: 'export-folder-msg', role: 'status' });
      const say = (kind, text) => { message.className = 'export-folder-msg' + (kind === 'ok' ? ' is-ok' : kind === 'error' ? ' form-error' : ' muted'); message.textContent = text; };
      let value = session.working[key] || '';

      /** Keeps a usable path in the session; an unusable one is shown as such and is not saved. */
      function set(text) {
        value = String(text).trim().replace(/^"(.*)"$/, '$1'); // "copy as path" in Windows adds quotes
        const ok = value === '' || SET.isFolderPath(value);
        input.setAttribute('aria-invalid', ok ? 'false' : 'true');
        if (ok && value !== saved()) session.set(key, value); else if (session.dirty[key]) session.discard(key);
        say(ok ? '' : 'error', ok ? '' : NOT_FULL);
        o.onChange();
      }

      /** Runs one server call with the buttons off; a failure is said in the field's own line. */
      async function ask(waiting, fn) {
        buttons.forEach((b) => { b.disabled = true; });
        say('', waiting);
        try { await fn(); } catch (e) { root.console.error(label, e); say('error', root.VT.ui.toast.messageOf(e)); }
        buttons.forEach((b) => { b.disabled = false; });
      }

      const check = () => ask('בודק…', async () => {
        if (value === '') { say('error', 'לא הוזנה תיקייה.'); return; }
        const r = await ctx.store.checkFolder(value, ctx.user);
        const m = CHECK[r.status] || ['error', 'הבדיקה נכשלה.'];
        say(m[0], m[1]);
      });

      const browse = () => ask('נפתח חלון בחירת תיקייה. אם הוא לא נראה, חפשו אותו בשורת המשימות.', async () => {
        const r = await ctx.store.pickFolder(value, ctx.user);
        if (r.status !== 'picked') { const m = PICK[r.status] || ['error', 'בחירת התיקייה נכשלה.']; say(m[0], m[1]); return; }
        input.value = r.folder;
        set(r.folder);
        if (SET.isFolderPath(value)) await check();
      });

      const input = C.text(value, set, { class: 'ltr', disabled: o.readOnly, placeholder: 'M:\\exports', dataset: { folder: key } });
      const button = (text, run) => h('button', { type: 'button', class: 'btn btn-small', 'aria-label': text + ': ' + label, onClick: run }, text);
      const buttons = o.readOnly ? [] : [button('עיון…', browse), button('בדיקה', check)];
      return h('div', { class: 'export-folder' }, C.row(label, input), buttons.length ? h('div', { class: 'export-folder-actions' }, buttons) : null, message);
    }

    return h('div', { class: 'card settings-panel is-wide' }, h('h3', null, 'תיקיות ייצוא'),
      h('p', { class: 'muted settings-hint' }, 'בכל שחרור של גירסה נשמרים אוטומטית קובץ CSV וקובץ PDF של הגירסה בשתי התיקיות, לפי שנה, חודש ו"מערכת - גירסה". ' +
        'התיקיות משותפות לכולם: כל מי שמשחרר גירסה צריך לגשת אליהן באותו נתיב, עם הרשאת כתיבה.'),
      FIELDS.map((f) => field(f[0], f[1])));
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.settingsExportFolders = { create };
})(window);
