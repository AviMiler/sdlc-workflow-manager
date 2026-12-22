// StructureEditor component (the process builder, SPEC §5.3): outline / canvas / inspector layout, selection and inspector drafts, edit vs preview mode, show-hidden, and the sticky save bar; used by the template builder and the version "structure" tab.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const C = root.VT.ui.controls;
  const toast = root.VT.ui.toast;
  const modal = root.VT.ui.modal;
  const DC = root.VT.dependencyCycles;

  const MODES = [{ id: 'edit', label: 'עריכה' }, { id: 'preview', label: 'תצוגה מקדימה' }];

  /**
   * @typedef {Object} StructureEditorOptions
   * @property {Object} session editing session over a template or version document (session.working is what is shown)
   * @property {'template'|'version'} kind template: no value elements; version: new fields also get a value element, stages show their state
   * @property {{user:{id:string,name:string}, settings:Object, now:()=>string}} ctx app context
   * @property {boolean} [readOnly] no editing controls (newer-schema or archived files, or no permission to edit the structure)
   * @property {boolean} [rulesReadOnly] the enforcement-rules editor is read-only (defaults to readOnly; the permissions feature lets a user edit rules without editing the structure)
   * @property {()=>void} [onChange] called after every edit so the host can update its own chrome
   * @property {()=>(void|Promise<void>)} [onSave] the host's save (saveFlow); when given, a sticky save bar appears while there are unsaved changes
   * @property {()=>void} [onDiscard] the host drops every unsaved change (asked for confirmation first by the save bar)
   * @property {(notify:()=>void)=>(Node|Node[])} [processExtras] extra controls at the top of "הגדרות תהליך" (template details); call notify() after each edit
   */

  /**
   * @typedef {{kind:'stage', id:string}|{kind:'item', id:string}|{kind:'new-stage'}|{kind:'new-item', stageId:string, type:string}} Selection
   * @typedef {Object} Builder shared by builderOutline / builderCanvas / builderInspector / builderFieldInspector
   * @property {Object} session @property {'template'|'version'} kind @property {Object} ctx @property {boolean} readOnly
   * @property {{selection:Selection|null, draft:Object|null, tab:string, mode:'edit'|'preview', showHidden:boolean, drag:{kind:'stage'|'item', id:string}|null}} state
   * @property {(sel:Selection|null)=>void} select change the selection; asks first when the inspector holds unapplied edits
   * @property {(sel:Selection|null)=>void} selectAfter set the selection inside an act() (act re-renders); asks first like select
   * @property {()=>void} reload rebuild the inspector draft from session.working (drops unapplied edits)
   * @property {(sel:Selection|null)=>void} commit after Apply: select `sel` with a fresh draft, re-render, notify the host
   * @property {()=>void} cancel drop the inspector draft and show the process settings
   * @property {(label:string, edit:(session:Object)=>*, done?:(result:*)=>void)=>()=>void} act wraps an edit made through the session it is given: refuse it if it introduces a dependency deadlock, else run it (done gets its result), re-render, notify; a failure becomes an error toast
   * @property {(edit:(session:Object)=>*)=>(string|null)} refusal why an edit must not be made (tried on a copy; see dependencyCycles.js), or null
   * @property {()=>void} notify update the save bar and tell the host (no re-render)
   * @property {()=>void} refresh re-render from session.working
   * @property {(path:string)=>boolean} isDirty @property {(stageId:string)=>void} addField opens the type palette for a stage
   * @property {(stageId:string)=>void} reveal scrolls the canvas to a stage card @property {Object<string,HTMLElement>} stageEls
   * @property {((notify:()=>void)=>(Node|Node[]))|null} processExtras
   */

  /**
   * Creates the builder. Every edit goes through the session (structure.js operations); saving is the host's saveFlow call.
   * @param {StructureEditorOptions} o
   * @returns {{el:HTMLElement, refresh:()=>void, markInvalid:(itemIds:string[])=>void}} refresh() re-renders from session.working (call after the session was rebased/accepted); markInvalid flags fields that block a save
   */
  function create(o) {
    const session = o.session;
    const el = h('div', { class: 'structure-editor' });
    const INS = root.VT.ui.builderInspector;
    const b = {
      session, kind: o.kind, ctx: o.ctx, readOnly: !!o.readOnly, rulesReadOnly: o.rulesReadOnly === undefined ? !!o.readOnly : !!o.rulesReadOnly, stageEls: {}, processExtras: o.processExtras || null,
      state: { selection: null, draft: null, draftBase: '', origin: null, pending: false, stale: false, tab: 'general', mode: 'edit', showHidden: false, drag: null, invalid: [] }
    };

    const isNew = (sel) => !!sel && (sel.kind === 'new-item' || sel.kind === 'new-stage');
    // A new field/stage is only in the session after "הוספה", so its draft can be unapplied; an existing one is applied on every valid edit (session.working always holds it), so only an invalid, rejected edit is "pending".
    const draftDirty = () => !!b.state.draft && (isNew(b.state.selection) ? JSON.stringify(b.state.draft) !== b.state.draftBase : b.state.pending);
    function setSelection(sel, keepTab, keepOpen) {
      const draft = INS.makeDraft(b, sel);
      b.state.selection = draft ? sel : null;
      b.state.draft = draft;
      b.state.draftBase = draft ? JSON.stringify(draft) : '';
      if (!keepOpen) b.state.origin = draft && !isNew(sel) ? INS.snapshot(b, sel) : null;
      b.state.pending = false;
      b.state.stale = false;
      if (!keepTab) b.state.tab = 'general';
    }

    /** True if the selected stage/field still exists and is shown (hidden ones only with "הצג מוסתרים"). */
    function selectionShown(sel) {
      if (sel.kind !== 'stage' && sel.kind !== 'item') return true;
      const el = sel.kind === 'stage' ? root.VT.paths.findStage(session.working, sel.id) : (root.VT.paths.findItem(session.working, sel.id) || {}).item;
      return !!el && (b.state.showHidden || !el.def.hidden);
    }

    /**
     * Keeps the inspector in step with session.working after edits, saves and rebases: a gone/hidden selection is cleared; when the
     * stored definition changed under the draft (e.g. another user's edit came in with a save), a clean draft is rebuilt and a dirty
     * one is kept but marked stale (the inspector warns and offers "טען מחדש").
     */
    function reconcile() {
      const sel = b.state.selection;
      if (!sel) return;
      const fresh = b.state.draft && selectionShown(sel) ? INS.makeDraft(b, sel) : null;
      if (!fresh) { setSelection(null); return; }
      const freshJson = JSON.stringify(fresh);
      const owner = (sel.kind === 'stage' ? 'stage:' : 'item:') + sel.id;
      // nothing of this element is pending (it was just saved): "ביטול" now goes back to the saved state
      if (!isNew(sel) && ['', '.def', '.access'].every((x) => !session.dirty[owner + x])) b.state.origin = INS.snapshot(b, sel);
      if (freshJson === b.state.draftBase) return;
      if (!draftDirty()) { setSelection(sel, true, true); return; }
      b.state.draftBase = freshJson === JSON.stringify(b.state.draft) ? freshJson : b.state.draftBase;
      b.state.stale = freshJson !== JSON.stringify(b.state.draft);
    }

    /** Runs `then` now, or after the user agreed to drop unapplied inspector edits. */
    function guarded(then) {
      if (!draftDirty()) { then(); return; }
      modal.confirm('שינויים שלא הוחלו', 'בפאנל המאפיינים יש שינויים שלא הוחלו. לבטל אותם ולעבור?', { okLabel: 'ביטול השינויים', cancelLabel: 'המשך עריכה', danger: true })
        .then((ok) => { if (ok) then(); })
        .catch((e) => toast.reportError('מעבר בחירה', e));
    }

    b.isDirty = (path) => !!session.dirty[path];
    b.notify = () => { updateSavebar(); if (o.onChange) o.onChange(); };
    b.refresh = () => render();
    b.selectAfter = (sel) => guarded(() => { const now = !draftDirty(); setSelection(sel); if (!now) render(); });
    b.reload = () => { setSelection(b.state.selection, true); render(); };
    b.commit = (sel) => { setSelection(sel); render(); b.notify(); };
    b.cancel = () => { setSelection(null); render(); };
    // "ביטול" of an existing field/stage: put it back as it was when the inspector opened (edits were applied as typed), then close the panel
    b.revert = () => {
      const sel = b.state.selection;
      if (sel && !isNew(sel) && b.state.origin) {
        try {
          const why = b.refusal((s) => INS.restore(b, sel, b.state.origin, s));
          if (why) { toast.show('error', 'ביטול השינויים: ' + why); return; }
          INS.restore(b, sel, b.state.origin);
        } catch (e) { toast.reportError('ביטול השינויים', e); }
      }
      setSelection(null);
      render();
      b.notify();
    };
    // after the inspector applied a valid edit to the session: re-base the draft, refresh the neighbouring panes (not the inspector: no focus loss while typing) and the save bar
    b.applied = () => {
      b.state.pending = false;
      b.state.stale = false;
      const fresh = INS.makeDraft(b, b.state.selection);
      b.state.draftBase = fresh ? JSON.stringify(fresh) : '';
      renderSides();
      b.notify();
    };
    b.select = (sel) => {
      const same = JSON.stringify(sel) === JSON.stringify(b.state.selection);
      if (same) return;
      guarded(() => { setSelection(sel); render(); });
    };
    b.refusal = (edit) => DC.refusal(session, edit);
    b.act = (label, edit, done) => () => {
      try {
        const why = b.refusal(edit);
        if (why) toast.show('error', label + ': ' + why);
        else {
          const result = edit(session);
          if (done) done(result);
        }
      } catch (e) { toast.reportError(label, e); }
      render();
      b.notify();
    };
    b.addField = (stageId) => {
      root.VT.ui.typePalette.open().then((type) => { if (type) b.select({ kind: 'new-item', stageId, type }); }).catch((e) => toast.reportError('הוספת שדה', e));
    };
    b.reveal = (stageId) => {
      const card = b.stageEls[stageId];
      if (!card) return;
      const canvas = typeof card.closest === 'function' ? card.closest('.b-canvas') : null;
      if (canvas && canvas.scrollHeight > canvas.clientHeight) { // desktop: the canvas is its own scroll pane, move only it (not the page)
        const top = canvas.scrollTop + card.getBoundingClientRect().top - canvas.getBoundingClientRect().top;
        canvas.scrollTo({ top: Math.max(0, top - 8), behavior: 'smooth' });
      } else if (typeof card.scrollIntoView === 'function') card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };

    const saveText = h('span', { class: 'savebar-text', role: 'status' });
    const savebar = o.onSave && !o.readOnly ? h('div', { class: 'savebar', hidden: true },
      saveText,
      h('button', { type: 'button', class: 'btn btn-ghost', onClick: () => discard().catch((e) => toast.reportError('ביטול שינויים', e)) }, 'ביטול'),
      h('button', Object.assign({ type: 'button', class: 'btn btn-primary', onClick: () => Promise.resolve().then(o.onSave).catch((e) => toast.reportError('שמירה', e)) }, root.VT.ui.shortcuts.saveAttrs()), 'שמירה')) : null;

    function updateSavebar() {
      if (!savebar) return;
      const n = session.dirtyPaths().length;
      saveText.textContent = 'שינויים שלא נשמרו: ' + n;
      savebar.hidden = n === 0;
    }

    async function discard() {
      const ok = await modal.confirm('ביטול שינויים', 'לבטל את כל השינויים שלא נשמרו? הפעולה אינה הפיכה.', { okLabel: 'ביטול השינויים', cancelLabel: 'חזרה', danger: true });
      if (!ok) return;
      setSelection(null);
      if (o.onDiscard) o.onDiscard();
      render();
      b.notify();
    }

    function toolbar() {
      return h('div', { class: 'b-toolbar' },
        C.seg(MODES, b.state.mode, (m) => { b.state.mode = m; render(); }, { label: 'מצב תצוגה' }),
        b.state.mode === 'edit' ? C.switch('הצג מוסתרים', b.state.showHidden, (on) => { b.state.showHidden = on; render(); }) : null,
        h('span', { class: 'topbar-spacer' }),
        b.readOnly ? C.chip('לקריאה בלבד', 'neutral') : h('span', { class: 'muted b-toolbar-hint' }, 'גררו שדות ושלבים כדי לסדר, או השתמשו בתפריט "⋯"'));
    }

    /** Redraws the outline and the canvas in place (the inspector stays, so typing keeps its focus). */
    function renderSides() {
      const kids = (n) => Array.prototype.slice.call(n.children || []);
      const hasClass = (n, c) => (' ' + (n.className || '') + ' ').indexOf(' ' + c + ' ') !== -1;
      const host = kids(el).filter((n) => hasClass(n, 'builder'))[0];
      const outline = host && kids(host).filter((n) => hasClass(n, 'b-outline'))[0];
      const canvas = host && kids(host).filter((n) => hasClass(n, 'b-canvas'))[0];
      if (!outline || !canvas || typeof outline.replaceWith !== 'function') { render(); return; }
      [[outline, root.VT.ui.builderOutline.render(b)], [canvas, root.VT.ui.builderCanvas.render(b)]].forEach(([old, fresh]) => { const top = old.scrollTop; old.replaceWith(fresh); fresh.scrollTop = top; });
      updateSavebar();
    }

    function render() {
      reconcile();
      const preview = b.state.mode === 'preview';
      const panes = ['.b-outline', '.b-canvas', '.b-inspector'];
      const saved = panes.map((s) => { const p = el.querySelector(s); return p ? p.scrollTop : 0; });
      const prevPreview = el.querySelector('.b-preview-process');
      const savedPreview = prevPreview ? prevPreview.scrollTop : 0;
      const selBefore = JSON.stringify(b.state.selection);
      root.VT.dom.mount(el,
        toolbar(),
        h('div', { class: 'builder' + (preview ? ' is-preview' : '') },
          root.VT.ui.builderOutline.render(b),
          preview ? root.VT.ui.builderPreview.processPreview(session.working, o.ctx) : root.VT.ui.builderCanvas.render(b),
          preview ? null : INS.render(b)),
        savebar);
      // each pane scrolls on its own: keep every position across the re-mount; a new selection starts the inspector at the top
      const selChanged = JSON.stringify(b.state.selection) !== selBefore;
      panes.forEach((s, i) => { const p = el.querySelector(s); if (p && !(selChanged && s === '.b-inspector')) p.scrollTop = saved[i]; });
      const pv = el.querySelector('.b-preview-process');
      if (pv) pv.scrollTop = savedPreview;
      updateSavebar();
    }

    /**
     * Highlights fields that block a save (e.g. no performers): they are listed in state.invalid (drawn "is-flagged" while still invalid) and the canvas scrolls to the first one.
     * @param {string[]} itemIds
     */
    function markInvalid(itemIds) {
      b.state.invalid = itemIds.slice();
      render();
      const f = itemIds.length ? root.VT.paths.findItem(session.working, itemIds[0]) : null;
      if (f) b.reveal(f.stage.id);
    }

    render();
    return { el, refresh: render, markInvalid };
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.StructureEditor = { create };
})(window);
