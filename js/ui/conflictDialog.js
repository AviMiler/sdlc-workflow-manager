// Conflict dialogs for saveFlow: per-conflict "theirs vs mine" choice (who/when/why) and the override-note prompt.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const F = root.VT.format;
  const modal = root.VT.ui.modal;

  const CHOICES = [
    { id: 'mine', label: 'שמור את שלי (דורס את שלהם)' },
    { id: 'theirs', label: 'השאר את שלהם (השינוי שלי לא יישמר)' },
    { id: 'edit', label: 'ערוך מחדש (טען את הערך העדכני לטופס)' }
  ];

  function byline(c) {
    const who = c.by && c.by.name ? c.by.name : 'משתמש לא ידוע';
    return who + (c.at ? ', ' + F.relativeTime(c.at) + ' (' + F.formatDateTime(c.at) + ')' : '');
  }

  /** One conflict block; returns {el, read()} where read() gives {choice, note}|null (null = nothing chosen yet). */
  function conflictBlock(c, index, doc, viewer) {
    const name = 'conflict-' + index;
    const ctx = F.contentContext(doc, c.path);
    const radios = CHOICES.map((ch) => h('label', { style: { display: 'block' } }, h('input', { type: 'radio', name, value: ch.id }), ' ' + ch.label));
    const note = h('textarea', { placeholder: 'הערה (למה הערך שלי נכון) - נדרשת בדריסה של ערך של אחר' });
    const theirs = h('div', { class: 'conflict-col' },
      h('h4', null, 'הערך הנוכחי, של ' + byline(c)),
      h('div', { class: 'conflict-value' }, F.describeContent(c.theirs, ctx)),
      c.note ? h('div', { class: 'muted' }, 'הערה: ' + c.note) : null);
    const mine = h('div', { class: 'conflict-col' }, h('h4', null, 'הערך שלי'), h('div', { class: 'conflict-value' }, F.describeContent(c.mine, ctx)));
    const el = h('div', { class: 'conflict' },
      h('div', { class: 'conflict-title' }, F.pathLabel(doc, c.path, viewer)),
      h('div', { class: 'conflict-cols' }, theirs, mine),
      h('div', { class: 'conflict-col' }, radios, note));
    const read = () => {
      const picked = radios.map((r) => r.firstChild).find((i) => i.checked);
      return picked ? { choice: picked.value, note: picked.value === 'mine' && note.value.trim() ? note.value.trim() : undefined } : null;
    };
    return { el, read };
  }

  /**
   * saveFlow dialog: shows each conflict and collects one choice per path.
   * @param {Object[]} conflicts storage conflicts (path, mine, theirs, by, at, note) @param {{fresh:Object, session:Object}} info
   * @returns {Promise<null|Object<string,{choice:string, note?:string}>>} null when cancelled
   */
  function resolveConflicts(conflicts, info) {
    const blocks = conflicts.map((c, i) => conflictBlock(c, i, info.session.working, info.viewer));
    const read = () => {
      const out = {};
      blocks.forEach((b, i) => { const v = b.read(); if (v) out[conflicts[i].path] = v; });
      return out;
    };
    return modal.open({
      title: 'התנגשות שמירה: מישהו אחר שינה את אותו ערך',
      width: '860px',
      body: [h('p', null, 'הערכים הבאים שונו על ידי משתמש אחר מאז שנטענו. בחרו לכל אחד מה לעשות. שום ערך לא נמחק בשקט.')].concat(blocks.map((b) => b.el)),
      buttons: [{ label: 'המשך', kind: 'primary', value: 'ok' }, { label: 'ביטול (לא לשמור עכשיו)', value: null }],
      validate: (v) => (v === 'ok' && Object.keys(read()).length < conflicts.length ? 'יש לבחור פעולה לכל התנגשות' : null),
      result: (v) => (v === 'ok' ? read() : null)
    });
  }

  /**
   * saveFlow dialog: asks for a note for each element that overrides another user's value.
   * @param {string[]} paths @param {{fresh:Object, session:Object}} info
   * @returns {Promise<null|Object<string,string>>} note per path, or null when cancelled
   */
  function askNote(paths, info) {
    const fields = paths.map((p) => ({ path: p, input: h('textarea', { placeholder: 'למה את/ה מחליף/ה את הערך של מישהו אחר?' }) }));
    return modal.open({
      title: 'נדרשת הערה לדריסת ערך של משתמש אחר',
      body: fields.map((f) => h('div', { class: 'form-row' }, h('label', null, F.pathLabel(info.session.working, f.path, info.viewer)), f.input)),
      buttons: [{ label: 'שמירה', kind: 'primary', value: 'ok' }, { label: 'ביטול', value: null }],
      validate: (v) => (v === 'ok' && fields.some((f) => !f.input.value.trim()) ? 'יש למלא הערה לכל ערך' : null),
      result: (v) => {
        if (v !== 'ok') return null;
        const out = {};
        fields.forEach((f) => { out[f.path] = f.input.value.trim(); });
        return out;
      }
    });
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.conflictDialog = { resolveConflicts, askNote };
})(window);
