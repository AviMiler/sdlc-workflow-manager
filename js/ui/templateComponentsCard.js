// The "רכיבים" card of the template builder's process settings (SPEC 5.13): the library components the template attaches to its new versions (their order = the notebook's tab order), "+ הוספת רכיב" from the visible library components, reorder, and removal (removing a saved entry hides it and lists it under "הוסרו" for restore; "מחיקה" deletes it). Edits go into the template's session at once.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const C = root.VT.ui.controls;
  const VC = root.VT.versionComponents;
  const CL = root.VT.componentLibrary;

  /**
   * @param {{session:Object, ctx:Object, readOnly:boolean, onChange?:()=>void}} o the template's builder session
   * @returns {HTMLElement} the card (it reads the library itself and repaints when it arrives)
   */
  function render(o) {
    const { session, ctx } = o;
    const CLU = root.VT.ui.componentLibrary;
    const ro = !!o.readOnly;
    const body = h('div', { class: 'tpl-cmp-body' });
    const el = h('div', { class: 'card tpl-cmp-card' }, h('h3', null, 'רכיבים'),
      h('p', { class: 'muted' }, 'רכיבים מהספרייה שיצורפו לכל גירסה חדשה מהתבנית, לפי הסדר הזה. גירסה קיימת מקבלת הצעה להוסיף רכיב חדש.'), body);
    const changed = () => { paint(); if (o.onChange) o.onChange(); };

    function paint() {
      const lib = CLU.get(ctx);
      const list = VC.entries(session.working);
      const nameOf = (id) => { const e = CL.entryOf(lib, id); return e && e.state === 'ok' ? e.def.name : CLU.nameOf(id) || 'רכיב לא זמין'; };
      const move = (i, j) => {
        const a = list[i];
        const b = list[j];
        session.patch(VC.PATH(a.id), { order: b.order === a.order ? b.order + (j > i ? 1 : -1) : b.order });
        session.patch(VC.PATH(b.id), { order: a.order });
        changed();
      };
      const remove = (x) => {
        if (VC.isListed(session.base, x.id)) session.patch(VC.PATH(x.id), { hidden: true });
        else session.discard(VC.PATH(x.id));
        changed();
      };
      const erase = async (x) => {
        if (!(await root.VT.ui.permanentDelete.confirm('מחיקת רכיב מהתבנית', 'את הרכיב "' + nameOf(x.id) + '" מהתבנית', 'הרכיב עצמו נשאר בספרייה. המחיקה תתבצע בשמירה.'))) return;
        session.remove(VC.PATH(x.id));
        changed();
      };
      const rows = list.map((x, i) => {
        const e = CL.entryOf(lib, x.id);
        const hiddenInLib = e && e.state === 'ok' && e.def.hidden;
        return h('li', { class: 'tpl-cmp-row' },
          h('span', { class: 'tpl-cmp-n tabular' }, String(i + 1)),
          h('span', { class: 'tpl-cmp-name' }, nameOf(x.id)),
          hiddenInLib ? C.chip('מוסתר בספרייה', 'warn') : null,
          ro ? null : h('span', { class: 'tpl-cmp-actions' },
            h('button', { type: 'button', class: 'btn btn-ghost btn-small', 'aria-label': 'הזזת ' + nameOf(x.id) + ' למעלה', disabled: i === 0, onClick: () => move(i, i - 1) }, '↑'),
            h('button', { type: 'button', class: 'btn btn-ghost btn-small', 'aria-label': 'הזזת ' + nameOf(x.id) + ' למטה', disabled: i === list.length - 1, onClick: () => move(i, i + 1) }, '↓'),
            C.removeButton({ onClick: () => remove(x), ariaLabel: 'הסרת ' + nameOf(x.id) }),
            h('button', { type: 'button', class: 'btn btn-ghost btn-small', 'aria-label': 'מחיקה לצמיתות: ' + nameOf(x.id), onClick: () => erase(x) }, 'מחיקה')));
      });
      const gone = VC.entries(session.working, { includeHidden: true }).filter((x) => x.hidden);
      const restorable = (id) => { const e = CL.entryOf(lib, id); return !!e && e.state === 'ok' && !e.def.hidden; };
      const removed = ro ? null : root.VT.ui.permanentDelete.removed(gone.map((x) => ({
        name: nameOf(x.id),
        onRestore: restorable(x.id) ? () => { session.patch(VC.PATH(x.id), { hidden: false }); changed(); } : null,
        onDelete: () => erase(x)
      })));
      const shown = {};
      list.forEach((x) => { shown[x.id] = true; });
      const candidates = CL.definitions(lib).filter((d) => !shown[d.id]);
      const add = ro || !candidates.length ? null : C.menu({ label: 'הוספת רכיב', icon: 'add' }, candidates.map((d) => ({
        label: d.name, onSelect: () => {
          const cur = VC.isListed(session.working, d.id) ? session.working.components[d.id] : null;
          session.set(VC.PATH(d.id), { order: cur ? cur.order : VC.nextOrder(session.working), hidden: false });
          changed();
        }
      })), { align: 'start' });
      root.VT.dom.mount(body,
        rows.length ? h('ol', { class: 'tpl-cmp-list' }, rows) : h('p', { class: 'muted tpl-cmp-empty' }, 'לא נבחרו רכיבים.'),
        add,
        removed,
        !ro && !candidates.length && !CL.definitions(lib).length ? h('p', { class: 'muted' }, 'אין עדיין רכיבים בספרייה.', ' ',
          h('button', { type: 'button', class: 'link-btn', onClick: () => ctx.nav('components') }, 'לספריית הרכיבים')) : null);
    }

    paint();
    CLU.load(ctx).then(paint).catch(() => { /* the card stays as it is: the library is shown when it can be read */ });
    return el;
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.templateComponentsCard = { render };
})(window);
