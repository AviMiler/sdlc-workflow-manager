// Tab "מסכים" (linked screens, always shared: no owner) of the team notebook (js/ui/sideDrawer.js): list of linked screens (add / edit / hide / restore / delete), a viewer for the selected one, and the print list. All logic lives in VT.linkedScreens.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const P = root.VT.paths;
  const LS = root.VT.linkedScreens;
  const VE = root.VT.versionEdit;
  const C = root.VT.ui.controls;
  const EF = root.VT.ui.embedFrame;

  /**
   * View state that survives the form being rebuilt (it lives in versionForm's `view`).
   * @typedef {{selectedId:string|null, showHidden:boolean}} ScreensState
   */

  /**
   * @param {{session:Object, readOnly:boolean, state:ScreensState, onChange:()=>void, isStale:(id:string)=>boolean}} o
   * @returns {{el:HTMLElement, update:()=>void, printSection:()=>HTMLElement}} el is the tab's content (the drawer owns the chrome: handle, tabs, close, open state)
   * update() refreshes the list, the viewer and the print list without rebuilding the add/edit form (typing keeps its focus) or reloading an unchanged viewer.
   * printSection() is one persistent element that update() keeps in sync; it is empty (and prints nothing) while no screen is visible.
   */
  function create(o) {
    const { session, state } = o;
    let editing = null; // null (no form) | 'new' | screen id
    let viewerKey = null;
    let viewer = null;
    let listKey = null;

    const warning = h('div', { class: 'banner banner-warn screens-warning', role: 'alert' });
    warning.hidden = true;
    const list = h('ul', { class: 'screens-list' });
    const viewerHost = h('div', { class: 'screens-viewer' });
    const formHost = h('div', { class: 'screens-form-host' });
    const hiddenToggle = h('button', { type: 'button', class: 'btn btn-command screens-show-hidden', onClick: () => { state.showHidden = !state.showHidden; update(); } });
    const addBtn = h('button', { type: 'button', class: 'btn btn-command screens-add', onClick: () => openForm('new') }, '+ הוספת מסך');
    const printEl = h('section', { class: 'print-block screens-print' });
    const emptyHost = h('div', { class: 'screens-empty-host' });
    const listView = h('div', { class: 'screens-list-view' }, list, emptyHost, h('div', { class: 'screens-tools' }, o.readOnly ? null : addBtn, hiddenToggle), formHost);
    const backBtn = h('button', { type: 'button', class: 'btn btn-command screens-back', onClick: () => { state.selectedId = null; update(); } }, C.icon('back'), 'חזרה לרשימה');
    const viewerView = h('div', { class: 'screens-viewer-view' }, backBtn, viewerHost);
    const el = h('div', { class: 'screens-panel' }, h('div', { class: 'screens-body' }, warning, listView, viewerView));

    const pathOf = (id) => LS.PATH(id);

    function save(id, content) {
      session.set(pathOf(id), content);
      o.onChange();
    }

    function hide(id) {
      if (P.getAt(session.base, pathOf(id))) save(id, Object.assign(LS.contentOf(session.get(pathOf(id))), { hidden: true }));
      else { session.discard(pathOf(id)); o.onChange(); }
    }

    async function erase(s) {
      if (!(await root.VT.ui.permanentDelete.confirm('מחיקת מסך', 'את המסך "' + s.name + '"', 'המחיקה תתבצע בשמירה.'))) return;
      session.remove(pathOf(s.id));
      o.onChange();
      update();
    }

    function restore(id) {
      save(id, Object.assign(LS.contentOf(session.get(pathOf(id))), { hidden: false }));
    }

    function closeForm() {
      editing = null;
      root.VT.dom.clear(formHost);
      addBtn.hidden = !!o.readOnly;
      emptyHost.hidden = false;
    }

    function openForm(which) {
      editing = which;
      const cur = which === 'new' ? { name: '', url: '' } : LS.contentOf(session.get(pathOf(which)));
      const errors = h('div', { class: 'form-error', role: 'alert', hidden: true });
      const name = C.text(cur.name, () => {}, { 'aria-label': 'שם המסך', placeholder: 'שם המסך' });
      const url = C.text(cur.url, () => {}, { 'aria-label': 'כתובת המסך', class: 'ltr', placeholder: 'https://' });
      const submit = () => {
        const input = { name: name.value, url: url.value };
        const problems = LS.validate(input);
        errors.textContent = problems.join(' · ');
        errors.hidden = problems.length === 0;
        if (problems.length) return;
        if (which === 'new') {
          const s = LS.newScreen(session.working, input);
          save(s.id, s.content);
          state.selectedId = s.id;
        } else {
          save(which, Object.assign(LS.contentOf(session.get(pathOf(which))), { name: input.name.trim(), url: input.url.trim() }));
        }
        closeForm();
        update();
      };
      addBtn.hidden = true;
      emptyHost.hidden = true;
      const form = h('div', { class: 'screens-form' }, name, url, errors,
        h('div', { class: 'screens-form-actions' },
          h('button', { type: 'button', class: 'btn btn-primary', onClick: submit }, 'שמירה'),
          h('button', { type: 'button', class: 'btn btn-command', onClick: () => closeForm() }, 'ביטול')));
      root.VT.ui.modal.enterSubmits(form, submit);
      root.VT.dom.mount(formHost, form);
      root.VT.ui.modal.focusFirst(form);
    }

    function rowEl(s) {
      const id = s.id;
      const marks = [];
      if (VE.isScreenDirty(session, id)) marks.push(h('span', { class: 'dirty-marker' }, '● לא נשמר'));
      if (o.isStale(id)) marks.push(h('span', { class: 'badge badge-overdue' }, 'השתנה ברקע'));
      if (s.hidden) marks.push(h('span', { class: 'badge badge-readonly' }, 'מוסתר'));
      const actions = o.readOnly ? [] : [
        h('button', { type: 'button', class: 'btn btn-command', onClick: () => openForm(id) }, 'עריכה'),
        s.hidden ? h('button', { type: 'button', class: 'btn btn-command', onClick: () => { restore(id); update(); } }, 'שחזור')
          : h('button', { type: 'button', class: 'btn btn-command', onClick: () => { hide(id); update(); } }, 'הסתרה'),
        h('button', { type: 'button', class: 'btn btn-command', onClick: () => { erase(s).catch((e) => root.VT.ui.toast.reportError('מחיקת מסך', e)); } }, 'מחיקה')];
      return h('li', { class: 'screens-row' + (state.selectedId === id ? ' is-selected' : '') },
        h('button', { type: 'button', class: 'screens-name', onClick: () => { state.selectedId = id; update(); } }, s.name),
        marks, h('span', { class: 'screens-actions row-hover-actions' }, actions));
    }

    function paintViewer(rows) {
      const sel = rows.find((s) => s.id === state.selectedId);
      const key = sel ? JSON.stringify([sel.id, sel.name, sel.url]) : '';
      if (key === viewerKey) return;
      viewerKey = key;
      if (viewer) viewer.destroy();
      viewer = sel ? EF.frame({ url: sel.url, title: sel.name }) : null;
      root.VT.dom.mount(viewerHost, viewer ? viewer.el : null);
    }

    function paintPrint() {
      const items = LS.printList(session.working);
      root.VT.dom.clear(printEl);
      if (!items.length) return;
      printEl.appendChild(h('h3', null, 'מסכים מקושרים'));
      printEl.appendChild(h('ul', null, items.map((i) => h('li', { class: 'screens-print-item' }, i.name + ' — ' + i.url))));
    }

    function update() {
      const doc = session.working;
      const all = LS.list(doc, { includeHidden: true });
      const hiddenCount = all.filter((s) => s.hidden).length;
      const rows = state.showHidden ? all : all.filter((s) => !s.hidden);
      if (state.selectedId && !rows.some((s) => s.id === state.selectedId)) state.selectedId = null;
      const skipped = LS.skippedCount(doc);
      warning.hidden = skipped === 0;
      warning.textContent = skipped ? skipped + ' מסכים מקושרים פגומים דולגו' : '';
      hiddenToggle.hidden = hiddenCount === 0;
      hiddenToggle.textContent = (state.showHidden ? 'הסתר מוסתרים (' : 'הצג מוסתרים (') + hiddenCount + ')';
      if (editing === null) addBtn.hidden = !!o.readOnly;
      const key = JSON.stringify([rows.map((s) => [s.id, s.name, s.url, s.hidden, VE.isScreenDirty(session, s.id), o.isStale(s.id)]), state.selectedId, state.showHidden, !!o.readOnly]);
      if (key !== listKey) {
        listKey = key;
        root.VT.dom.mount(list, rows.map(rowEl));
        // empty state: an explanation, and the primary add button only for whoever may add
        root.VT.dom.mount(emptyHost, rows.length ? null : C.emptyState({
          icon: 'info', title: 'אין מסכים מקושרים', text: 'מסך מקושר מציג מערכת חיצונית (כתובת http/https) בתוך הגירסה, בלי לעזוב את הטופס.',
          action: o.readOnly ? null : h('button', { type: 'button', class: 'btn btn-primary screens-empty-add', onClick: () => openForm('new') }, 'הוספה')
        }));
      }
      emptyHost.hidden = editing !== null;
      const viewing = !!state.selectedId;
      listView.hidden = viewing;
      viewerView.hidden = !viewing;
      paintViewer(rows);
      paintPrint();
    }

    update();
    return { el, update, printSection: () => printEl };
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.screensPanel = { create };
})(window);
