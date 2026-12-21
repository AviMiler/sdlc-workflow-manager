// View 'component' (SPEC 5.13): the builder of one library component, laid out like the template builder: a toolbar (עריכה / תצוגה מקדימה, show hidden), the canvas of block cards (js/ui/componentBuilderCanvas.js) and the inspector beside it (js/ui/componentBuilderInspector.js), or the live preview of the component as a version shows it. Every edit goes into one session; its own save bar (Ctrl+S) checks the blocks first. Read-only without components.manage.
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const C = VT.ui.controls;
  const CL = VT.componentLibrary;
  const CB = VT.componentBlocks;
  const E = VT.elements;
  const S = VT.session;
  const toast = VT.ui.toast;

  const MODES = [{ id: 'edit', label: 'עריכה' }, { id: 'preview', label: 'תצוגה מקדימה' }];

  /**
   * @typedef {{kind:'block', id:string}|{kind:'field', blockId:string, id:string}} Selection
   * @typedef {Object} Builder the shared state of the canvas and the inspector
   * @property {Object} session @property {Object} ctx @property {boolean} readOnly
   * @property {{selection:Selection|null, mode:'edit'|'preview', showHidden:boolean}} state
   * @property {(id:string)=>Object} block a block's current content (a copy)
   * @property {(id:string, fn:(content:Object)=>void, o?:{redraw?:'all'|'canvas'})=>void} editBlock changes a copy of the block's content and puts it into the session
   * @property {(id:string)=>boolean} savedBlock @property {(blockId:string, list:string, id:string)=>boolean} savedPart a field / column / status / option id that exists in the saved block
   * @property {(sel:Selection|null)=>void} select @property {()=>void} refresh @property {()=>void} refreshCanvas @property {()=>void} touched
   */

  async function render(container, ctx, params) {
    const id = params && params.id;
    const path = CL.pathOf(id);
    const back = () => ctx.nav('components');
    const r = await ctx.store.readJson(path);
    const crumb = (current) => h('div', { class: 'view-header' }, C.crumb([{ label: 'ספריית רכיבים', onClick: back }], current));
    if ((r.state !== 'ok' && r.state !== 'newer') || !CL.normalize(r.doc)) {
      VT.dom.mount(container, crumb('רכיב'), h('div', { class: 'banner banner-error', role: 'alert' }, (r.state === 'missing' ? 'הרכיב לא נמצא: ' : 'קובץ הרכיב פגום או לא קריא ולא נדרס: ') + path));
      return undefined;
    }
    const readOnly = r.state === 'newer' || !!ctx.readOnly || !VT.ui.access.can(ctx, 'components.manage');
    const session = S.createSession(r.doc, { actor: ctx.user, now: ctx.now });
    ctx.trackSession(session, () => save());
    const view = { saveBar: null, invalid: {} };

    const BP = 'block:';
    const blockEl = (bid) => session.get(BP + bid);
    const savedBlockEl = (bid) => (session.base.blocks && session.base.blocks[bid]) || null;

    /** @type {Builder} */
    const b = {
      session, ctx, readOnly, state: { selection: null, mode: 'edit', showHidden: false },
      block: (bid) => E.deepClone(E.contentOf(blockEl(bid))),
      editBlock(bid, fn, o) {
        const c = b.block(bid);
        fn(c);
        session.set(BP + bid, c);
        b.touched();
        if (o && o.redraw === 'all') b.refresh(); else b.refreshCanvas();
      },
      savedBlock: (bid) => !!savedBlockEl(bid),
      savedPart(bid, list, pid) {
        const el = savedBlockEl(bid);
        const items = el && el.config ? el.config[list] || [] : [];
        return items.some((x) => x.id === pid || (x.options || []).some((opt) => opt.id === pid));
      },
      select(sel) { b.state.selection = sel; b.refresh(); },
      refresh: () => draw(),
      refreshCanvas: () => drawCanvas(),
      touched: () => { if (view.saveBar) view.saveBar.update(!readOnly); },
      invalid: (bid) => !!view.invalid[bid]
    };

    /** @returns {string[]} what blocks the save: an empty name, and every visible block's problems (the blocks with problems are marked on the canvas) */
    function problems() {
      const out = [];
      view.invalid = {};
      if (!String(E.contentOf(session.working.def).name || '').trim()) out.push('יש לתת לרכיב שם');
      CL.normalize(session.working).blocks.filter((x) => !x.hidden).forEach((x) => {
        const p = CB.blockProblems(x);
        if (p.length) { view.invalid[x.id] = true; p.forEach((t) => out.push(t)); }
      });
      return out.filter((x, i, all) => all.indexOf(x) === i);
    }

    async function save() {
      const p = problems();
      if (p.length) { drawCanvas(); toast.show('error', 'לא ניתן לשמור: ' + p.join('. ')); return; }
      const out = await ctx.save(path, session);
      if (out && out.status === 'saved') { await VT.ui.componentLibrary.load(ctx); draw(); }
    }
    const guard = (label, fn) => () => { Promise.resolve().then(fn).catch((e) => toast.reportError(label, e)); };

    const host = h('div', { class: 'cb' });
    let canvasHost = null;

    function drawCanvas() {
      if (!canvasHost) return;
      const fresh = VT.ui.componentBuilderCanvas.render(b);
      const top = canvasHost.scrollTop;
      if (typeof canvasHost.replaceWith === 'function') canvasHost.replaceWith(fresh);
      canvasHost = fresh;
      canvasHost.scrollTop = top;
    }

    /** The component as a version shows it, over a throw-away session: the fields and tables work, nothing is saved. */
    function preview() {
      const scratch = S.createSession({ schemaVersion: 3, componentData: {} }, { actor: ctx.user, now: ctx.now });
      const def = CL.normalize(session.working);
      let panel = null;
      panel = VT.ui.componentPanel.create({
        cmpId: id, def, envs: (VT.ui.componentLibrary.get(ctx).environments) || [], session: scratch, ctx, editable: true, why: '', state: { showHidden: false },
        onChange: () => { if (panel) panel.update(); }, preview: true
      });
      return h('div', { class: 'cb-preview' },
        h('div', { class: 'banner banner-info', role: 'note' }, 'תצוגה מקדימה: כך ייראה הרכיב במחברת של גירסה. אפשר לנסות את השדות והטבלאות, דבר לא נשמר.'), panel.el);
    }

    function toolbar() {
      return h('div', { class: 'b-toolbar' },
        C.seg(MODES, b.state.mode, (m) => { b.state.mode = m; draw(); }, { label: 'מצב תצוגה' }),
        b.state.mode === 'edit' ? C.switch('הצג מוסתרים', b.state.showHidden, (on) => { b.state.showHidden = on; draw(); }) : null,
        h('span', { class: 'topbar-spacer' }),
        readOnly ? C.chip('לקריאה בלבד', 'neutral') : h('span', { class: 'muted b-toolbar-hint' }, 'בחרו בלוק או שדה כדי לערוך אותו בחלונית שבצד'));
    }

    function draw() {
      const d = E.contentOf(session.working.def);
      if (view.saveBar && view.saveBar.el.remove) view.saveBar.el.remove();
      view.saveBar = readOnly ? null : VT.ui.versionSaveBar.create({ session, onSave: guard('שמירה', save), onDiscard: () => { session.accept(session.base); b.state.selection = null; draw(); } });
      const n = VT.ui.componentLibrary.templateUseCount(ctx, id);
      const editing = b.state.mode === 'edit';
      canvasHost = editing ? VT.ui.componentBuilderCanvas.render(b) : null;
      VT.dom.mount(host, toolbar(), editing ? h('div', { class: 'cb-layout' }, canvasHost, VT.ui.componentBuilderInspector.render(b)) : preview());
      VT.dom.mount(container,
        h('div', { class: 'view-header' }, C.crumb([{ label: 'ספריית רכיבים', onClick: back }], d.name || 'רכיב'),
          h('span', { class: 'topbar-spacer' }), d.hidden ? C.chip('מוסתר', 'neutral') : null),
        r.state === 'newer' ? h('div', { class: 'banner banner-readonly' }, 'הרכיב נשמר בגירסה חדשה יותר של הכלי ונפתח לקריאה בלבד.') : null,
        readOnly && r.state !== 'newer' ? h('div', { class: 'banner banner-readonly' }, 'לקריאה בלבד: עריכת רכיבים דורשת הרשאת "ניהול ספריית רכיבים".') : null,
        h('p', { class: 'muted cmp-ed-usage' }, n ? (n === 1 ? 'תבנית אחת משתמשת ברכיב.' : n + ' תבניות משתמשות ברכיב.') + ' שינוי כאן מופיע בכל הגירסאות שהרכיב מצורף אליהן.' : 'אף תבנית עדיין לא משתמשת ברכיב.'),
        host, view.saveBar ? view.saveBar.el : null);
      b.touched();
    }

    draw();
    return undefined;
  }

  VT.ui.componentEditor = { render };
  VT.ui.registerView('component', render);
})(window);
