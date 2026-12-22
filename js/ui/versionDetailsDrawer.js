// "עריכת פרטים" drawer of the version page (SPEC 5.4): every editable meta field plus one target date per visible stage in one collapsible group (name, number, system, tags, planned date, Jira, notes; the status lives in the page's "⋯" menu, not here); edits go to the version session and the floating save bar saves them (the footer "שמור" runs the same save). Lives inside the view (not #modal-root) so Ctrl+S and the tour still find it.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const V = root.VT.versions;
  const C = root.VT.ui.controls;
  const O = root.VT.ui.versionOptions;
  const modal = root.VT.ui.modal;
  const toast = root.VT.ui.toast;

  const BLANK_TEXT = { name: 'יש להזין שם', versionNumber: 'יש להזין מספר גירסה' };
  const entryText = (e) => e.stageTitle + ' › ' + e.label;

  /** @param {*} v @returns {boolean} a real calendar date written "YYYY-MM-DD" */
  function isDate(v) {
    if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
    const t = new Date(v + 'T00:00:00Z');
    return !isNaN(t.getTime()) && t.toISOString().slice(0, 10) === v;
  }

  /**
   * Moves meta.status through versions.changeStatus: a blocking gate explains what is missing, a warning gate asks for confirmation.
   * @param {Object} session @param {string} newStatus @param {{gateOverride?:boolean}} [perm] without gateOverride a warning gate is reported as blocking (overriding it needs version.gate.override)
   * @returns {Promise<boolean>} true if the status was changed in the session
   */
  async function requestStatus(session, newStatus, perm) {
    const r = V.changeStatus(session, newStatus);
    if (r.ok) return true;
    if (r.reason === 'blocked') {
      await modal.open({
        title: 'לא ניתן לעבור לסטטוס "שוחרר"',
        body: [h('p', null, 'השדות הבאים חובה ולא הושלמו:'), h('ul', null, r.gate.blockers.map((e) => h('li', null, entryText(e))))],
        buttons: [{ label: 'סגירה', value: true }]
      });
      return false;
    }
    if (perm && perm.gateOverride === false) {
      await modal.open({
        title: 'לא ניתן לעבור לסטטוס "שוחרר"',
        body: [h('p', null, 'השדות הבאים לא הושלמו, ועקיפת שער השחרור דורשת הרשאה (עקיפת שער שחרור) שאין לך:'), h('ul', null, r.gate.warnings.map((e) => h('li', null, entryText(e))))],
        buttons: [{ label: 'סגירה', value: true }]
      });
      return false;
    }
    const ok = await modal.confirm('שדות שלא הושלמו', 'השדות הבאים לא הושלמו:\n' + r.gate.warnings.map((e) => '• ' + entryText(e)).join('\n') + '\n\nלעבור ל"שוחרר" בכל זאת?', { okLabel: 'המשך בכל זאת' });
    if (!ok) return false;
    return V.changeStatus(session, newStatus, { confirmed: true }).ok;
  }

  /**
   * @param {{session:Object, ctx:Object, readOnly:boolean, perm?:Object, open?:boolean, onChange:()=>void, onSave:()=>void, onClose:()=>void, datesOpen?:boolean}} o perm = what the user may do (meta, status, release, gateOverride); open = start open; onSave runs the page's save from the footer "שמור"; onClose is called after it closed (give the focus back there)
   * @returns {{el:HTMLElement, update:()=>void, showProblems:(p:{blank:string[], duplicate:string|null}|null)=>void, open:()=>void, close:()=>void, focusFirst:()=>void, isOpen:()=>boolean, datesOpen:()=>boolean, destroy:()=>void}} update() marks the edited rows and syncs the status select without rebuilding inputs; showProblems() says why the details could not be saved (null clears)
   */
  function create(o) {
    const { session, ctx } = o;
    const meta = (k) => (session.working.meta[k] ? session.working.meta[k].value : undefined);
    const rows = {};
    const setMeta = (k) => (v) => {
      session.set('meta.' + k, { value: v });
      o.onChange();
    };
    const field = (k, label, control) => { rows[k] = C.row(label, control); return rows[k]; };
    const perm = o.perm || { meta: true, status: true, release: true, gateOverride: true };
    const dis = { disabled: !!o.readOnly || !perm.meta };

    // SPEC 5.4/§6: the target date of each visible stage (stage.def.targetDate); editing it is a stage-def edit, so it needs the structure permission
    const stageDis = !!o.readOnly || perm.structure === false;
    const stageRows = root.VT.compute.visibleStages(session.working).map((s) => {
      const k = 'stage:' + s.id + '.def';
      const input = h('input', { type: 'date', value: root.VT.compute.stageTarget(s) || '', disabled: stageDis, 'aria-label': 'תאריך יעד לשלב ' + (s.def.title || s.id),
        onChange: (e) => { session.patch(k, { targetDate: e.target.value || null }); o.onChange(); } });
      const stored = s.def.targetDate;
      const bad = !!stored && !isDate(stored);
      if (bad) input.setAttribute('aria-invalid', 'true');
      rows[k] = C.row('יעד לשלב: ' + (s.def.title || s.id), input);
      if (bad) rows[k].appendChild(h('div', { class: 'form-error' }, 'התאריך השמור אינו תקין: ' + stored));
      return rows[k];
    });
    const datesCount = h('span', { class: 'vh-dates-count' });
    const datesSummary = h('summary', { class: 'vh-dates-head' }, h('span', null, 'תאריכי יעד לשלבים'), datesCount);
    const dates = stageRows.length ? h('details', { class: 'vh-dates' }, datesSummary, stageRows) : null;
    const stages = () => root.VT.compute.visibleStages(session.working);
    if (dates) dates.open = !!o.datesOpen || stages().some((s) => !!s.def.targetDate && !isDate(s.def.targetDate));
    const grid = h('div', { class: 'vh-fields form-grid' },
      field('name', 'שם', C.text(meta('name'), setMeta('name'), dis)),
      field('versionNumber', 'מספר גירסה', C.text(meta('versionNumber'), setMeta('versionNumber'), dis)),
      field('productId', 'מערכת', C.select(O.productOptions(ctx, meta('productId')), meta('productId'), setMeta('productId'), dis)),
      field('plannedRelease', 'תאריך שחרור מתוכנן', h('input', { type: 'date', value: meta('plannedRelease'), disabled: dis.disabled, onChange: (e) => setMeta('plannedRelease')(e.target.value) })),
      field('jiraLink', 'קישור Jira / Epic', C.text(meta('jiraLink'), setMeta('jiraLink'), Object.assign({ class: 'ltr' }, dis))),
      field('tags', 'תגיות', root.VT.ui.multiCombo.create(O.tagOptions(ctx), meta('tags') || [], setMeta('tags'), { readOnly: dis.disabled, label: 'תגיות' })),
      field('notes', 'הערות', C.textarea(meta('notes'), setMeta('notes'), dis)),
      dates);

    let opened = !!o.open;
    const onDocKey = (e) => { if (e.key === 'Escape' && !modalOpen()) close(); };
    const modalOpen = () => { const m = root.document.getElementById('modal-root'); return !!(m && m.children && m.children.length); };
    const closeBtn = h('button', { type: 'button', class: 'btn', onClick: () => close() }, 'סגירה');
    // same save as the floating bar (the host's guarded save); no data-shortcut here, so Ctrl+S still finds exactly one button (the floating bar's)
    const saveBtn = h('button', { type: 'button', class: 'btn btn-primary', onClick: () => o.onSave() }, 'שמירה');
    const errorBox = h('div', { class: 'form-error', role: 'alert', hidden: true });
    function showProblems(p) {
      const nodes = [];
      if (p) {
        p.blank.forEach((k) => nodes.push(h('div', null, BLANK_TEXT[k])));
        if (p.duplicate) nodes.push(h('div', null, h('span', null, 'גירסה כזו כבר קיימת למערכת זו. '), h('button', { type: 'button', class: 'btn btn-small', onClick: () => ctx.nav('version', { file: p.duplicate }) }, 'פתח את הקיימת')));
      }
      root.VT.dom.mount(errorBox, nodes);
      errorBox.hidden = !nodes.length;
    }
    const aside = h('aside', { class: 'drawer vh-drawer', role: 'dialog', 'aria-modal': 'false', 'aria-label': 'פרטי גירסה' },
      h('h2', { class: 'vh-drawer-title' }, 'פרטי גירסה'),
      grid, errorBox, h('div', { class: 'vh-drawer-foot' }, o.readOnly ? null : saveBtn, closeBtn));
    const el = h('div', { class: 'vh-drawer-wrap no-print', hidden: !opened }, h('div', { class: 'drawer-scrim', onClick: () => close() }), aside);

    function open() {
      if (opened && !el.hidden) return;
      opened = true;
      el.hidden = false;
      root.document.addEventListener('keydown', onDocKey);
      focusFirst();
    }
    function focusFirst() {
      const first = grid.querySelector ? grid.querySelector('input,select,textarea') : null;
      if (first && typeof first.focus === 'function') first.focus();
    }
    function close() {
      if (!opened) return;
      opened = false;
      el.hidden = true;
      root.document.removeEventListener('keydown', onDocKey);
      o.onClose();
    }
    if (opened) root.document.addEventListener('keydown', onDocKey);

    function update() {
      saveBtn.disabled = root.VT.versionEdit.dirtyCount(session) === 0;
      Object.keys(rows).forEach((k) => { rows[k].className = 'form-row' + (k === 'notes' ? ' form-row-wide' : '') + (session.dirty[k.indexOf('stage:') === 0 ? k : 'meta.' + k] ? ' dirty' : ''); });
      if (dates) {
        const all = stages();
        datesCount.textContent = all.filter((s) => isDate(s.def.targetDate)).length + ' מתוך ' + all.length + ' מוגדרים';
        datesSummary.className = 'vh-dates-head' + (all.some((s) => session.dirty['stage:' + s.id + '.def']) ? ' dirty' : '');
      }
    }
    update();
    return { el, update, showProblems, open, close, focusFirst, isOpen: () => opened, datesOpen: () => !!dates && dates.open === true, destroy: () => root.document.removeEventListener('keydown', onDocKey) };
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.versionDetailsDrawer = { create, requestStatus };
})(window);
