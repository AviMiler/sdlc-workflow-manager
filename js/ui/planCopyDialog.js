// "העתקת תוכנית מגירסה אחרת" (SPEC 5.13): a dialog in two steps (pick any version, active or archived, from a searchable list; then a preview of what is copied and, when the plan already has records, "הוספה" or "החלפה"), and the copy into the notebook's unsaved changes. Reads other versions only (damaged or newer files are skipped with a note); never writes to them.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const PCC = root.VT.componentPlanCopy;
  const PL = root.VT.componentPlan;
  const C = root.VT.ui.controls;
  const VO = root.VT.ui.versionOptions;

  /** @param {Object} doc a version @param {string} cmpId @param {{settings:Object}} ctx @param {boolean} archived @param {string} ownSystem the system of the version being edited @returns {Object} a row of the list */
  function rowOf(doc, cmpId, ctx, archived, ownSystem) {
    const m = (k) => (doc.meta[k] ? doc.meta[k].value : '') || '';
    const stage = root.VT.compute.stageForNow(doc);
    const system = root.VT.settings.productName(ctx.settings, m('productId'));
    const state = VO.statusLabel(m('status')) + (stage && root.VT.compute.isActiveStatus(m('status')) ? ' · שלב ' + stage.title : '');
    const records = PCC.sourceCount(doc, cmpId);
    const name = [m('name'), m('versionNumber')].filter(Boolean).join(' ') || '(ללא שם)';
    return { doc, archived, name, system, state, records, sameSystem: m('productId') === ownSystem, search: [name, system, state].join('\n').toLowerCase() };
  }

  /** @returns {number} sort order: versions with a plan first, then the same system, then live before archived, then by name */
  const compareRows = (a, b) => (b.records > 0) - (a.records > 0) || b.sameSystem - a.sameSystem || a.archived - b.archived || a.name.localeCompare(b.name, 'he');

  /**
   * @param {{ctx:Object, cmpId:string, session:Object}} o @returns {Promise<{rows:Object[], skipped:string[]}>} every readable version except this one; files that could not be used, by name
   */
  async function loadSources(o) {
    const { ctx, cmpId, session } = o;
    const D = root.VT.dashboard;
    const ownSystem = session.working.meta.productId.value;
    const rows = [];
    const skipped = [];
    const take = (entries, archived, label) => (entries || []).forEach((e) => {
      if (e.state !== 'ok' || !D.isVersionDoc(e.doc)) { skipped.push(label + e.file); return; }
      if (e.doc.id === session.working.id) return;
      rows.push(rowOf(e.doc, cmpId, ctx, archived, ownSystem));
    });
    take(await root.VT.ui.dashboard.loadEntries(ctx), false, '');
    try { take((await root.VT.archive.listArchive(ctx.store)).entries, true, 'ארכיון/'); } catch (e) { skipped.push('ארכיון (לא נקרא)'); }
    return { rows: rows.sort(compareRows), skipped };
  }

  /** Step 1. @returns {Promise<Object|null>} the chosen row, null when cancelled */
  function pickVersion(o) {
    let chosen = null;
    let all = [];
    let text = '';
    const list = h('div', { class: 'pcd-list', role: 'radiogroup', 'aria-label': 'גירסאות להעתקה' }, h('p', { class: 'muted pcd-loading' }, 'טוען גירסאות…'));
    const notes = h('div', { class: 'pcd-notes' });
    function draw() {
      const words = text.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const shown = all.filter((r) => words.every((w) => r.search.indexOf(w) !== -1));
      root.VT.dom.mount(list, shown.length ? shown.map((r) => {
        const on = chosen === r;
        return h('button', {
          type: 'button', role: 'radio', 'aria-checked': on ? 'true' : 'false', disabled: r.records === 0,
          class: 'pcd-row' + (on ? ' is-selected' : '') + (r.records === 0 ? ' is-empty' : ''),
          onClick: () => { chosen = r; draw(); }
        },
        h('span', { class: 'pcd-row-main' }, h('b', null, r.name), h('span', { class: 'pcd-row-sub muted' }, [r.system, r.state, r.archived ? 'בארכיון' : ''].filter(Boolean).join(' · '))),
        h('span', { class: 'pcd-row-count' }, r.records ? r.records + ' רשומות' : 'אין בה תוכנית'));
      }) : h('p', { class: 'muted pcd-loading' }, all.length ? 'לא נמצאו גירסאות. נסו חיפוש אחר.' : 'אין גירסאות אחרות להעתקה.'));
    }
    const search = h('label', { class: 'dash-search pcd-search' }, C.icon('search'), h('span', { class: 'visually-hidden' }, 'חיפוש גירסה'),
      C.text('', (v) => { text = v; draw(); }, { placeholder: 'חיפוש לפי שם, גירסה, מערכת או שלב' }));
    loadSources(o).then((r) => {
      all = r.rows;
      if (r.skipped.length) root.VT.dom.mount(notes, h('div', { class: 'banner banner-warn', role: 'status' }, 'קבצים שאינם נקראים (פגומים או מגירסה חדשה יותר) מדולגים ולא נדרסים: ' + r.skipped.join(', ')));
      draw();
    }).catch((e) => { root.VT.dom.mount(list, h('p', { class: 'form-error', role: 'alert' }, 'טעינת הגירסאות נכשלה: ' + root.VT.ui.toast.messageOf(e))); });
    return root.VT.ui.modal.open({
      title: 'העתקת תוכנית מגירסה אחרת', width: '720px',
      body: h('div', { class: 'pcd' }, h('p', { class: 'muted' }, 'בחרו גירסה, מכל מערכת וגם מהארכיון. נעתיק את החלקים, התאים, האחראי והסדר. הסטטוסים יתאפסו.'), search, notes, list),
      buttons: [{ label: 'המשך', kind: 'primary', value: 'next' }, { label: 'ביטול', value: null }],
      validate: (v) => (v === 'next' && !chosen ? 'יש לבחור גירסה' : null),
      result: (v) => (v === 'next' ? chosen : null)
    });
  }

  /** Step 2. @returns {Promise<{mode:'append'|'replace'}|'back'|null>} */
  function confirmCopy(o, row, copy, existing) {
    const p = copy.preview;
    let mode = 'append';
    const notes = [];
    if (p.skippedRecords) notes.push(p.skippedRecords + ' רשומות בחלקים שאינם מוגדרים (או מוסתרים) בתוכנית הזו לא יועתקו.');
    if (p.skippedCells) notes.push(p.skippedCells + ' תאים בעמודות שאינן מוגדרות בחלק לא יועתקו.');
    if (p.clearedPeople) notes.push(p.clearedPeople + ' רשומות עם אחראי שאינו משתמש רשום כאן יועתקו בלי אחראי.');
    if (p.damaged) notes.push(p.damaged + ' רשומות פגומות בגירסת המקור מדולגות.');
    if (p.removedInSource) notes.push(p.removedInSource + ' רשומות שהוסרו בגירסת המקור לא יועתקו.');
    const modeNote = h('p', { class: 'muted pcd-mode-note' });
    const paintMode = () => { modeNote.textContent = mode === 'replace' ? existing + ' הרשומות הקיימות יסומנו כמוסרות (שום דבר לא נמחק), והחדשות יתווספו.' : 'הרשומות החדשות יתווספו אחרי הקיימות, והמספור ימשיך.'; };
    paintMode();
    const body = h('div', { class: 'pcd' },
      h('p', null, 'מקור: ', h('b', null, row.name), h('span', { class: 'muted' }, ' · ' + [row.system, row.archived ? 'בארכיון' : ''].filter(Boolean).join(' · '))),
      p.total ? h('div', { class: 'pcd-summary' }, h('strong', null, 'יועתקו ' + p.total + ' רשומות'),
        h('ul', { class: 'pcd-sections' }, p.sections.map((s) => h('li', null, h('span', null, s.label), h('span', { class: 'pcd-row-count' }, String(s.count))))),
        h('p', { class: 'muted' }, 'הרשומות מקבלות מזהים חדשים, והסטטוס בכל סביבה מתאפס לברירת המחדל.'))
        : h('div', { class: 'banner banner-warn', role: 'status' }, 'אין בגירסה הזו רשומות שמתאימות לחלקים של התוכנית.'),
      notes.length ? h('ul', { class: 'pcd-warnings', role: 'status' }, notes.map((n) => h('li', null, n))) : null,
      existing && p.total ? h('div', { class: 'pcd-mode' }, h('strong', null, 'בתוכנית כבר יש ' + existing + ' רשומות. מה לעשות?'),
        C.seg([{ id: 'append', label: 'הוספה' }, { id: 'replace', label: 'החלפה' }], mode, (id) => { mode = id; paintMode(); }, { label: 'הוספה או החלפה' }), modeNote) : null);
    return root.VT.ui.modal.open({
      title: 'תצוגה מקדימה', width: '560px', body,
      buttons: [{ label: 'העתקה', kind: 'primary', value: 'copy' }, { label: 'חזרה', value: 'back' }, { label: 'ביטול', value: null }],
      validate: (v) => (v === 'copy' && !p.total ? 'אין מה להעתיק' : null),
      result: (v) => (v === 'copy' ? { mode } : v)
    });
  }

  /**
   * @param {{ctx:Object, session:Object, cmpId:string, def:Object}} o the plan being edited @returns {Promise<{added:number, hidden:number}|null>} what was put into the session (nothing saved yet); null when cancelled
   */
  async function run(o) {
    const known = (id) => !!(o.ctx.usersDoc && o.ctx.usersDoc.users && o.ctx.usersDoc.users[id]);
    for (;;) {
      const row = await pickVersion(o);
      if (!row) return null;
      const copy = PCC.plan(row.doc, o.session.working, o.cmpId, o.def, known);
      const r = await confirmCopy(o, row, copy, PL.records(o.session.working, o.cmpId).length);
      if (r === 'back') continue;
      if (!r) return null;
      return PCC.apply(o.session, o.cmpId, copy, r.mode);
    }
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.planCopyDialog = { run };
})(window);
