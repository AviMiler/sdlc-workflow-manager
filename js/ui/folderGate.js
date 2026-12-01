// Folder gate: restores the saved tool folder (one click to re-grant permission) or shows the pick screen; resolves with the directory handle.
(function (root) {
  'use strict';
  const fsa = root.VT.fsAccess;
  const toast = root.VT.ui.toast;

  const $ = (id) => root.document.getElementById(id);

  function showError(message) {
    const el = $('pick-error');
    el.textContent = message;
    el.hidden = false;
  }

  /** @returns {Promise<{status:string, handle:Object|null}>} saved-handle state; a failure to read it is shown and treated as "no saved folder" */
  async function savedFolder() {
    try {
      return await fsa.restoreHandle();
    } catch (e) {
      toast.reportError('קריאת התיקייה השמורה', e);
      return { status: 'none', handle: null };
    }
  }

  /**
   * Gets a granted directory handle: the saved one if permission is still granted, else via the pick screen.
   * Never resolves when the browser has no File System Access API (the screen explains that Chrome is required).
   * @returns {Promise<FileSystemDirectoryHandle>}
   */
  async function acquire() {
    const screen = $('pick-screen');
    if (typeof root.showDirectoryPicker !== 'function') {
      screen.hidden = false;
      showError('הדפדפן אינו תומך בגישה לתיקיות. יש לפתוח את הכלי ב-Chrome.');
      return new Promise(() => {});
    }
    const saved = await savedFolder();
    if (saved.status === 'granted') return saved.handle;

    return new Promise((resolve) => {
      const finish = (handle) => { screen.hidden = true; resolve(handle); };
      screen.hidden = false;
      $('pick-error').hidden = true;

      const restoreBtn = $('restore-btn');
      restoreBtn.hidden = saved.status !== 'prompt';
      restoreBtn.addEventListener('click', () => {
        fsa.restoreHandle({ request: true }).then((r) => {
          if (r.status === 'granted') finish(r.handle); else showError('ההרשאה לתיקייה לא ניתנה. אפשר לאשר שוב או לבחור תיקייה.');
        }).catch((e) => { root.console.error(e); showError('שחזור התיקייה נכשל: ' + toast.messageOf(e)); });
      });

      $('pick-btn').addEventListener('click', () => {
        fsa.pickFolder().then(finish).catch((e) => {
          if (e && e.name === 'AbortError') return; // the user closed the picker: nothing went wrong
          root.console.error(e);
          showError('בחירת התיקייה נכשלה: ' + toast.messageOf(e));
        });
      });
    });
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.folderGate = { acquire };
})(window);
