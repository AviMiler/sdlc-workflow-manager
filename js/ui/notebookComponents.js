// The components of a version in the team notebook (SPEC 5.13): one tab per component on the version's list (js/ui/componentPanel.js, or a "not available" tab when the definition cannot be read), the "+" after the tabs ("הוספת רכיב": the template's missing components first), the one-line suggestion of a component new in the template, and removing a component (its data is kept; removed ones are listed for restore or delete) or deleting it with its data.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const VC = root.VT.versionComponents;
  const C = root.VT.ui.controls;
  const CL = root.VT.componentLibrary;
  const CP = root.VT.ui.componentPanel;

  const TAB_PREFIX = 'cmp:';
  const UNAVAILABLE_WHY = {
    missing: 'קובץ הרכיב לא נמצא בספרייה.',
    damaged: 'קובץ הרכיב פגום או לא קריא, ולא נדרס.',
    newer: 'הרכיב נשמר בגירסה חדשה יותר של הכלי.'
  };

  /** @returns {{tabs:Object<string,Object>, dismissed:string[]}} the notebook's component view state (lives in the version form's view; nothing is saved) */
  const newState = () => ({ tabs: {}, dismissed: [] });

  /**
   * @param {{session:Object, ctx:Object, lib:Object, templateIds:string[], readOnly:boolean, archived:boolean, memberOk:boolean, state:Object, drawerState:Object,
   *   onChange:()=>void, redraw:()=>void, isStale:(path:string)=>boolean, drawer:()=>(Object|null)}} o
   *   lib: the library to show (an archived version: its snapshot first); memberOk: the user may use the notebook's shared items (member or manager, judged on the saved team);
   *   drawerState: the notebook's state (the tab to open after adding a component); redraw: rebuilds the form (and the notebook, whose tabs change); drawer: the notebook built from these tabs (for the full screen)
   * @returns {{key:string, make:()=>{tabs:Object[], tabsEnd:HTMLElement|null, top:{el:HTMLElement, update:()=>void}|null}}} key changes whenever the tabs must be rebuilt; make builds them (only then: a kept notebook needs nothing new)
   */
  function build(o) {
    const { session, ctx, lib, state } = o;
    const locked = VC.isLocked(session.base);
    const canAdd = !o.readOnly && !o.archived && o.memberOk && !locked;
    const canManageLib = !ctx.readOnly && root.VT.ui.access.can(ctx, 'components.manage');
    const reason = (lockedText, noun) => (o.archived || o.readOnly ? '' : locked ? lockedText : !o.memberOk ? 'רק חברי הצוות של הגירסה ומנהליה יכולים לערוך את ' + noun + '.' : '');
    const why = reason('הגירסה שוחררה או בוטלה, ולכן הרכיב נעול לעריכה.', 'הרכיב');
    const fullScreen = { get: () => !!o.drawerState.fullScreen, set: (on) => { if (o.drawer()) o.drawer().setFullScreen(on); } };
    const tabsInfo = VC.tabs(session.working, lib);
    const removedIds = VC.entries(session.working, { includeHidden: true }).filter((x) => x.hidden).map((x) => x.id);

    function add(id) {
      const listed = VC.isListed(session.working, id);
      const cur = listed ? session.working.components[id] : null;
      session.set(VC.PATH(id), { order: cur && typeof cur.order === 'number' ? cur.order : VC.nextOrder(session.working), hidden: false });
      o.drawerState.tab = TAB_PREFIX + id;
      o.redraw();
    }

    async function remove(id, name) {
      const ok = await root.VT.ui.modal.confirm('הסרת רכיב', 'להסיר את "' + name + '" מהגירסה?\nהנתונים נשמרים, ואפשר להחזיר את הרכיב דרך "+" בשורת הטאבים.', { okLabel: 'הסרה', danger: true });
      if (!ok) return;
      const path = VC.PATH(id);
      if (!VC.isListed(session.base, id)) {
        session.discard(path); // added in this session and never saved: it goes away with the records added to it
        Object.keys(session.dirty).filter((p) => p.indexOf('cmp:' + id + '.') === 0).forEach((p) => session.discard(p));
      } else {
        session.set(path, { order: session.working.components[id].order, hidden: true });
      }
      if (o.drawerState.tab === TAB_PREFIX + id) o.drawerState.tab = null;
      o.drawerState.fullScreen = false;
      o.redraw();
    }

    async function erase(id, name) {
      if (!(await root.VT.ui.permanentDelete.confirm('מחיקת רכיב מהגירסה', 'את הרכיב "' + name + '" מהגירסה', 'כל הנתונים שמולאו ברכיב בגירסה הזו נמחקים איתו. המחיקה תתבצע בשמירה.'))) return;
      session.remove(VC.PATH(id));
      if (o.drawerState.tab === TAB_PREFIX + id) o.drawerState.tab = null;
      o.drawerState.fullScreen = false;
      o.redraw();
    }

    function unavailablePanel(t) {
      const name = t.name || 'רכיב';
      const el = h('div', { class: 'cmp-tab cmp-unavailable' }, C.emptyState({
        icon: 'warning', title: 'הגדרת הרכיב אינה זמינה', text: (UNAVAILABLE_WHY[t.why] || UNAVAILABLE_WHY.missing) + ' הנתונים של הגירסה נשמרים ולא נמחקים.',
        action: canAdd ? h('div', { class: 'cmp-unavailable-actions' }, h('button', { type: 'button', class: 'btn btn-ghost', onClick: () => remove(t.id, name) }, 'הסרת הרכיב מהגירסה'),
          h('button', { type: 'button', class: 'btn btn-ghost', onClick: () => erase(t.id, name) }, 'מחיקה')) : null
      }));
      return { el, update: () => {} };
    }

    function make() {
      const tabs = tabsInfo.map((t) => {
        if (t.state !== 'ok') return { id: TAB_PREFIX + t.id, label: t.name || 'רכיב לא זמין', panel: unavailablePanel(t) };
        state.tabs[t.id] = state.tabs[t.id] || CP.newState();
        const panel = CP.create({
          cmpId: t.id, def: t.def, session, ctx, editable: canAdd, why, state: state.tabs[t.id], onChange: o.onChange, isStale: o.isStale, fullScreen,
          onRemove: canAdd ? () => remove(t.id, t.def.name) : null,
          onDelete: canAdd ? () => erase(t.id, t.def.name) : null,
          onEditComponent: canManageLib ? () => ctx.nav('component', { id: t.id }) : null
        });
        return { id: TAB_PREFIX + t.id, label: t.def.name, panel };
      });

      let tabsEnd = null;
      if (canAdd) {
        const options = VC.addable(session.working, lib, o.templateIds);
        const fromTpl = options.filter((x) => x.fromTemplate);
        const rest = options.filter((x) => !x.fromTemplate);
        const item = (x) => ({ label: x.name + (x.removed ? ' (הוסר קודם, הנתונים נשמרו)' : ''), icon: 'add', onSelect: () => add(x.id) });
        const items = [].concat(fromTpl.map(item), fromTpl.length && rest.length ? ['separator'] : [], rest.map(item));
        if (!items.length) items.push({ label: 'אין רכיבים נוספים להוספה', disabled: true, onSelect: () => {} });
        if (canManageLib) items.push('separator', { label: 'ניהול ספריית הרכיבים', icon: 'components', onSelect: () => ctx.nav('components') });
        tabsEnd = C.menu({ icon: 'add', title: 'הוספת רכיב' }, items, { align: 'start' });
        tabsEnd.className += ' nb-add';
      }

      let top = null;
      if (canAdd) {
        const el = h('div', { class: 'nb-suggest', role: 'status' });
        const line = h('div', { class: 'nb-removed' });
        const listRemoved = () => {
          const items = removedIds.map((id) => {
            const e = CL.entryOf(lib, id);
            const known = !!e && e.state === 'ok';
            const name = known ? e.def.name : (e && e.name) || 'רכיב לא זמין';
            return { name, onRestore: known && !e.def.hidden ? () => add(id) : null, onDelete: () => erase(id, name).catch((x) => root.VT.ui.toast.reportError('מחיקת רכיב', x)) };
          });
          root.VT.dom.mount(line, root.VT.ui.permanentDelete.removed(items));
        };
        const update = () => {
          const s = VC.suggestion(session.working, lib, o.templateIds, state.dismissed);
          el.hidden = !s;
          if (!s) { root.VT.dom.clear(el); return; }
          root.VT.dom.mount(el, C.icon('info'), h('span', { class: 'nb-suggest-text' }, 'בתבנית של הגירסה נוסף הרכיב "' + s.name + '".'),
            h('button', { type: 'button', class: 'btn btn-secondary btn-small', onClick: () => add(s.id) }, 'הוספה לגירסה'),
            h('button', { type: 'button', class: 'btn btn-ghost btn-small', onClick: () => { state.dismissed.push(s.id); update(); } }, 'לא עכשיו'));
        };
        update();
        listRemoved();
        top = { el: h('div', null, el, line), update };
      }

      return { tabs, tabsEnd, top };
    }

    const key = JSON.stringify([canAdd, canManageLib, why, tabsInfo.map((t) => [t.id, t.state, t.def || t.why]), (o.templateIds || []).join(','), removedIds]);
    return { key, make };
  }

  /** @param {string} tabId a notebook tab id @returns {string|null} the component id of a component tab */
  const componentOfTab = (tabId) => (typeof tabId === 'string' && tabId.indexOf(TAB_PREFIX) === 0 ? tabId.slice(TAB_PREFIX.length) : null);

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.notebookComponents = { build, newState, componentOfTab };
})(window);
