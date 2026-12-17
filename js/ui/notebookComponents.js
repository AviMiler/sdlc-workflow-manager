// The components of a version in the team notebook (SPEC 5.13): the fixed "סיכום" tab first, then one tab per component on the version's list (a "plan" tab, a "form" (מידע כללי) tab, or a "not available" tab when the definition cannot be read), the "+" after the tabs ("הוספת רכיב": the template's missing components first), the one-line suggestion of a component new in the template, and removing a component (its data is kept).
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const VC = root.VT.versionComponents;
  const C = root.VT.ui.controls;
  const PP = root.VT.ui.planPanel;
  const FP = root.VT.ui.formPanel;
  const SP = root.VT.ui.summaryPanel;

  const TAB_PREFIX = 'cmp:';
  const SUMMARY_TAB = 'summary'; // the fixed first tab: it belongs to every version, never to a component
  const UNAVAILABLE_WHY = {
    missing: 'קובץ הרכיב לא נמצא בספרייה.',
    damaged: 'קובץ הרכיב פגום או לא קריא, ולא נדרס.',
    newer: 'הרכיב נשמר בגירסה חדשה יותר של הכלי.',
    'unknown-kind': 'סוג הרכיב אינו מוכר בגירסה זו של הכלי.'
  };

  /** @returns {{plans:Object<string,Object>, dismissed:string[]}} the notebook's component view state (lives in the version form's view; nothing is saved) */
  const newState = () => ({ plans: {}, dismissed: [] });

  /**
   * @param {{session:Object, ctx:Object, lib:Object, templateIds:string[], readOnly:boolean, archived:boolean, memberOk:boolean, state:Object, drawerState:Object,
   *   onChange:()=>void, redraw:()=>void, isStale:(path:string)=>boolean, versionName:()=>string, drawer:()=>(Object|null), onEditDetails:(()=>void)|null}} o
   *   lib: the library to show (an archived version: its snapshot first); memberOk: the user may use the notebook's shared items (member or manager, judged on the saved team);
   *   drawerState: the notebook's state (the tab to open after adding a component); redraw: rebuilds the form (and the notebook, whose tabs change); drawer: the notebook built from these tabs (for the full screen); onEditDetails: opens the version's "עריכת פרטים" (null when the user may not edit the details)
   * @returns {{key:string, make:()=>{tabs:Object[], tabsEnd:HTMLElement|null, top:{el:HTMLElement, update:()=>void}|null}}} key changes whenever the tabs must be rebuilt; make builds them (only then: a kept notebook needs nothing new)
   */
  function build(o) {
    const { session, ctx, lib, state } = o;
    const locked = VC.isLocked(session.base);
    const canAdd = !o.readOnly && !o.archived && o.memberOk && !locked;
    const canManageLib = !ctx.readOnly && root.VT.ui.access.can(ctx, 'components.manage');
    const reason = (lockedText, noun) => (o.archived || o.readOnly ? '' : locked ? lockedText : !o.memberOk ? 'רק חברי הצוות של הגירסה ומנהליה יכולים לערוך את ' + noun + '.' : '');
    const why = reason('הגירסה שוחררה או בוטלה, ולכן התוכנית נעולה לעריכה.', 'התוכנית');
    const formWhy = reason('הגירסה שוחררה או בוטלה, ולכן המידע הכללי נעול לעריכה.', 'המידע הכללי');
    const fullScreen = { get: () => !!o.drawerState.fullScreen, set: (on) => { if (o.drawer()) o.drawer().setFullScreen(on); } };
    const tabsInfo = VC.tabs(session.working, lib);
    const hasForm = VC.hasForm(session.working, lib); // a version carries one general-info component: the summary reads it

    function add(id) {
      const listed = VC.isListed(session.working, id);
      const cur = listed ? session.working.components[id] : null;
      session.set(VC.PATH(id), { order: cur && typeof cur.order === 'number' ? cur.order : VC.nextOrder(session.working), hidden: false });
      o.drawerState.tab = TAB_PREFIX + id;
      o.redraw();
    }

    async function remove(id, name) {
      const ok = await root.VT.ui.modal.confirm('הסרת רכיב', 'להסיר את "' + name + '" מהגירסה?\nהרשומות נשמרות, ואפשר להחזיר את הרכיב דרך "+" בשורת הטאבים.', { okLabel: 'הסרה', danger: true });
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

    function unavailablePanel(t) {
      const name = t.name || 'רכיב';
      const el = h('div', { class: 'plan-panel plan-unavailable' }, C.emptyState({
        icon: 'warning', title: 'הגדרת הרכיב אינה זמינה', text: (UNAVAILABLE_WHY[t.why] || UNAVAILABLE_WHY.missing) + ' הנתונים של הגירסה נשמרים ולא נמחקים.',
        action: canAdd ? h('button', { type: 'button', class: 'btn btn-ghost', onClick: () => remove(t.id, name) }, 'הסרת הרכיב מהגירסה') : null
      }));
      return { el, update: () => {} };
    }

    function make() {
      const tabs = tabsInfo.map((t) => {
        if (t.state !== 'ok') return { id: TAB_PREFIX + t.id, label: t.name || 'רכיב לא זמין', panel: unavailablePanel(t) };
        if (t.def.kind === 'form') {
          return {
            id: TAB_PREFIX + t.id, label: t.def.name,
            panel: FP.create({
              cmpId: t.id, def: t.def, session, ctx, editable: canAdd, why: formWhy, onChange: o.onChange, onEditDetails: o.onEditDetails,
              onRemove: canAdd ? () => remove(t.id, t.def.name) : null, onEditComponent: canManageLib ? () => ctx.nav('component', { id: t.id }) : null
            })
          };
        }
        state.plans[t.id] = state.plans[t.id] || PP.newState();
        const panel = PP.create({
          cmpId: t.id, def: t.def, envs: lib.environments || [], session, ctx, editable: canAdd, why, state: state.plans[t.id], onChange: o.onChange,
          isStale: o.isStale, fullScreen, versionName: o.versionName,
          onRemove: canAdd ? () => remove(t.id, t.def.name) : null,
          onOpenLibrary: canManageLib ? () => ctx.nav('components') : null,
          onEditComponent: canManageLib ? () => ctx.nav('component', { id: t.id }) : null
        });
        return { id: TAB_PREFIX + t.id, label: t.def.name, panel };
      });

      const summary = { id: SUMMARY_TAB, label: 'סיכום', panel: SP.create({ session, ctx, lib: () => lib, openTab: (id) => { if (o.drawer()) o.drawer().select(TAB_PREFIX + id, true); } }) };
      let tabsEnd = null;
      if (canAdd) {
        const options = VC.addable(session.working, lib, o.templateIds);
        const fromTpl = options.filter((x) => x.fromTemplate);
        const rest = options.filter((x) => !x.fromTemplate);
        const item = (x) => (x.kind === 'form' && hasForm
          ? { label: x.name + ' (בגירסה כבר יש מידע כללי)', disabled: true, onSelect: () => {} }
          : { label: x.name + (x.removed ? ' (הוסר קודם, הנתונים נשמרו)' : ''), icon: 'add', onSelect: () => add(x.id) });
        const items = [].concat(fromTpl.map(item), fromTpl.length && rest.length ? ['separator'] : [], rest.map(item));
        if (!items.length) items.push({ label: 'אין רכיבים נוספים להוספה', disabled: true, onSelect: () => {} });
        if (canManageLib) items.push('separator', { label: 'ניהול ספריית הרכיבים', icon: 'components', onSelect: () => ctx.nav('components') });
        tabsEnd = C.menu({ icon: 'add', title: 'הוספת רכיב' }, items, { align: 'start' });
        tabsEnd.className += ' nb-add';
      }

      let top = null;
      if (canAdd) {
        const el = h('div', { class: 'nb-suggest', role: 'status' });
        const update = () => {
          const s = VC.suggestion(session.working, lib, o.templateIds, state.dismissed);
          el.hidden = !s;
          if (!s) { root.VT.dom.clear(el); return; }
          root.VT.dom.mount(el, C.icon('info'), h('span', { class: 'nb-suggest-text' }, 'בתבנית של הגירסה נוסף הרכיב "' + s.name + '".'),
            h('button', { type: 'button', class: 'btn btn-secondary btn-small', onClick: () => add(s.id) }, 'הוספה לגירסה'),
            h('button', { type: 'button', class: 'btn btn-ghost btn-small', onClick: () => { state.dismissed.push(s.id); update(); } }, 'לא עכשיו'));
        };
        update();
        top = { el, update };
      }

      return { tabs: [summary].concat(tabs), tabsEnd, top };
    }

    const key = JSON.stringify([canAdd, canManageLib, !!o.onEditDetails, why, formWhy, tabsInfo.map((t) => [t.id, t.state, t.def || t.why]), lib.environments || [], (o.templateIds || []).join(',')]);
    return { key, make };
  }

  /** @param {string} tabId a notebook tab id @returns {string|null} the component id of a component tab */
  const componentOfTab = (tabId) => (typeof tabId === 'string' && tabId.indexOf(TAB_PREFIX) === 0 ? tabId.slice(TAB_PREFIX.length) : null);

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.notebookComponents = { build, newState, componentOfTab };
})(window);
