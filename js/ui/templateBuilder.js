// Templates tab (SPEC 5.3): card grid (name, description, stage track, stage / field / active-version counts) with "פתח בבונה" and a "⋯" menu (clone, rename, hide, delete), a new-template card, a show-hidden switch and the selected template's structure (stages with their fields) under the grid; plus the template editor hosting the process builder with save via saveFlow.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const T = root.VT.templates;
  const S = root.VT.session;
  const ST = root.VT.structure;
  const C = root.VT.ui.controls;
  const FMT = root.VT.format;
  const modal = root.VT.ui.modal;
  const toast = root.VT.ui.toast;

  const pathOf = (id) => 'templates/' + id + '.json';

  /** Runs one session edit on a template file through saveFlow (used by rename/hide from the list). */
  async function editAndSave(ctx, doc, edit) {
    const session = S.createSession(doc, { actor: ctx.user, now: ctx.now });
    edit(session);
    return ctx.save(pathOf(doc.id), session);
  }

  async function createTemplate(ctx, doc, verb) {
    const r = await ctx.store.createDocument(pathOf(doc.id), doc, { actor: ctx.user });
    if (r.status === 'created') { toast.show('success', verb + ': ' + doc.def.name); return true; }
    toast.show('error', 'יצירת התבנית נכשלה: ' + (r.status === 'forbidden' ? root.VT.saveFlow.messageFor(r) : root.VT.format.errorText(r.error || r.status)));
    return false;
  }

  /**
   * @param {Object} doc template document
   * @returns {{stages:number, fields:number, updatedAt:string}} visible stage and field counts and the newest edit time of any element
   */
  function summary(doc) {
    const visible = ST.stagesOf(doc).filter((s) => !s.def.hidden);
    const stages = ST.stagesOf(doc).filter((s) => !s.def.hidden);
    const fields = visible.reduce((n, s) => n + ST.itemsOf(s).filter((i) => !i.def.hidden).length, 0);
    const times = [doc.def.at, doc.rules && doc.rules.at];
    (doc.stages || []).forEach((s) => { times.push(s.def.at); (s.items || []).forEach((i) => times.push(i.def.at)); });
    const updatedAt = times.filter(Boolean).sort().pop() || '';
    return { stages: stages.length, fields, updatedAt };
  }

  /** The card's "⋯" menu: clone needs template.create, rename, hide and delete need template.edit; no menu at all when nothing is allowed. */
  function menuEl(ctx, info, actions) {
    if (ctx.readOnly) return null;
    const A = root.VT.ui.access;
    const items = [];
    if (A.can(ctx, 'template.create')) items.push({ label: 'שכפול', icon: 'duplicate', onSelect: actions.clone });
    if (A.can(ctx, 'template.edit')) {
      if (items.length) items.push('separator');
      items.push({ label: 'שינוי שם', icon: 'edit', onSelect: actions.rename }, { label: info.hidden ? 'שחזור' : 'הסתרה', icon: info.hidden ? 'eye' : 'eye-off', onSelect: actions.hide },
        { label: 'מחיקה', icon: 'x', danger: true, onSelect: actions.remove });
    }
    return items.length ? C.menu({ icon: 'more', title: 'פעולות נוספות' }, items) : null;
  }

  /** One stage of the selected template's structure: number, title, field count and a chip per field (with its first performing position). */
  function structureStage(ctx, stage, n) {
    const items = ST.itemsOf(stage).filter((i) => !i.def.hidden);
    const who = (i) => {
      const p = i.access && Array.isArray(i.access.performers) ? i.access.performers[0] : '';
      return p && root.VT.settings ? root.VT.settings.roleName(ctx.settings, p) : '';
    };
    return h('section', { class: 'tpl-stage' },
      h('header', { class: 'tpl-stage-head' }, n ? h('span', { class: 'tpl-stage-n' }, String(n)) : null, h('b', null, stage.def.title), h('span', { class: 'tpl-stage-count' }, root.VT.format.countText(items.length, 'שדה אחד', 'שדות'))),
      h('div', { class: 'tpl-chips' }, items.map((i) => h('span', { class: 'tpl-chip' }, who(i) ? h('small', null, who(i)) : null, i.def.label))));
  }

  /** The structure panel under the grid. @param {Object} ctx @param {Object} doc the selected template @returns {HTMLElement} */
  function structurePanel(ctx, doc) {
    const stages = ST.stagesOf(doc).filter((s) => !s.def.hidden);
    return h('section', { class: 'tpl-structure', 'aria-label': 'מבנה התבנית' }, h('h3', { class: 'tpl-structure-title' }, 'מבנה: ' + doc.def.name),
      stages.length ? stages.map((s, i) => structureStage(ctx, s, i + 1)) : h('p', { class: 'muted' }, 'לתבנית אין עדיין שלבים. אפשר להוסיף אותם בבונה.'));
  }

  /** The card's stage track: one neutral bar per visible stage. */
  const trackEl = (stages) => h('div', { class: 'track tpl-track', 'aria-hidden': 'true' }, Array.from({ length: stages }, () => h('i')));

  function templateCard(ctx, entry, o) {
    const doc = entry.doc;
    const redraw = o.redraw;
    const info = T.listTemplates([doc], { includeHidden: true })[0];
    const sum = summary(doc);
    const act = (label, fn) => () => Promise.resolve().then(fn).then(redraw).catch((e) => toast.reportError(label, e));
    const rename = async () => {
      const name = await modal.prompt('שינוי שם תבנית', 'שם התבנית', { initial: info.name });
      if (name && name !== info.name) await editAndSave(ctx, doc, (s) => s.patch('def', { name }));
    };
    const clone = async () => { await createTemplate(ctx, T.cloneTemplate(doc, ctx.user, ctx.now()), 'נוצר עותק'); };
    const toggleHidden = () => editAndSave(ctx, doc, (s) => s.patch('def', { hidden: !info.hidden }));
    const remove = () => root.VT.ui.permanentDelete.file(ctx, pathOf(doc.id), doc, { title: 'מחיקת תבנית', what: 'את התבנית "' + info.name + '"', note: 'גירסאות בארכיון לא נבדקו.' });
    const stat = (label, value, title) => h('div', { class: 'tpl-stat', title: title || null }, h('dt', null, label), h('dd', { class: 'tabular' }, value));
    const active = o.activeCounts ? String(o.activeCounts[info.id] || 0) : '—';
    const card = h('article', { class: 'tpl-card' + (info.hidden ? ' is-hidden' : '') + (o.selected ? ' is-selected' : '') },
      h('header', { class: 'tpl-card-head' },
        h('div', { class: 'tpl-card-titles' }, h('h3', null, h('button', { type: 'button', class: 'tpl-pick', 'aria-pressed': o.selected ? 'true' : 'false', title: 'הצגת מבנה התבנית', onClick: () => o.select(info.id) }, info.name)),
          info.hidden ? h('div', { class: 'b-chips' }, C.chip('מוסתרת', 'warn')) : null),
        menuEl(ctx, info, { clone: act('שכפול', clone), rename: act('שינוי שם', rename), hide: act('הסתרה', toggleHidden), remove: act('מחיקת תבנית', remove) })),
      h('p', { class: 'tpl-desc' + (info.description ? '' : ' muted') }, info.description || 'ללא תיאור'),
      trackEl(sum.stages),
      h('dl', { class: 'tpl-stats' }, stat('שלבים', String(sum.stages)), stat('שדות', String(sum.fields)), stat('גירסאות פעילות', active, 'גירסאות פעילות שנוצרו מהתבנית'),
        stat('עודכנה', sum.updatedAt ? FMT.relativeTime(sum.updatedAt) : '—', 'רוויזיה ' + info.rev)),
      h('footer', { class: 'tpl-card-foot' },
        h('button', { type: 'button', class: 'btn', onClick: () => ctx.nav('templates', { templateId: info.id }) }, 'פתיחה בבונה')));
    // the whole card picks the template; its own controls (the name button, the "⋯" menu, the footer) keep their own action
    const controls = ['.tpl-card-titles h3', '.menu-wrap', '.tpl-card-foot button'];
    card.addEventListener('click', (e) => { if (!o.selected && !(e.target.closest && e.target.closest(controls.join(',')))) o.select(info.id); });
    return card;
  }

  function loadProblems(entries) {
    return entries.filter((e) => e.state !== 'ok').map((e) => h('div', { class: e.state === 'newer' ? 'banner banner-warn' : 'banner banner-error', role: 'alert' },
      (e.state === 'newer' ? 'תבנית מגירסת סכמה חדשה יותר, אינה מוצגת: ' : 'קובץ תבנית פגום או לא קריא, מדולג (לא נדרס): ') + e.file + (e.error ? ' - ' + root.VT.format.fileError(e.error) : '')));
  }

  /** The templates card grid with the selected template's structure below it. Returns a cleanup that stops late redraws (the versions count read, a pending redraw) from painting over the next screen. */
  async function renderList(container, ctx) {
    let showHidden = false;
    let cache;
    let selectedId = '';
    let activeCounts = null; // template id -> active versions; null until the versions were read (shown as "—")
    let counting = false;
    let destroyed = false;
    async function loadCounts() {
      if (counting || !ctx.store) return;
      counting = true;
      try {
        const entries = await root.VT.ui.dashboard.loadEntries(ctx);
        if (destroyed) return;
        activeCounts = T.activeVersionCounts(entries.filter((e) => e.state === 'ok').map((e) => e.doc));
        await draw();
      } catch (e) { /* the count is a nicety: stay on "—", no toast */ } finally { counting = false; }
    }
    async function draw() {
      const r = await ctx.store.loadTemplates(cache);
      cache = r.cache;
      if (destroyed) return;
      const docs = r.entries.filter((e) => e.state === 'ok');
      const byId = {};
      docs.forEach((e) => { byId[e.doc.id] = e; });
      const redraw = () => draw().catch((e) => toast.reportError('טעינת תבניות', e));
      const listed = T.listTemplates(docs.map((e) => e.doc), { includeHidden: showHidden });
      if (!listed.some((t) => t.id === selectedId)) selectedId = listed.length ? listed[0].id : '';
      const select = (id) => { selectedId = id; redraw(); };
      const cards = listed.map((t) => templateCard(ctx, byId[t.id], { redraw, select, selected: t.id === selectedId, activeCounts }));
      const create = async () => {
        const name = await modal.prompt('תבנית חדשה', 'שם התבנית');
        if (!name) return;
        const doc = T.newTemplate({ name }, ctx.user, ctx.now());
        if (await createTemplate(ctx, doc, 'נוצרה תבנית')) ctx.nav('templates', { templateId: doc.id });
      };
      const newCard = ctx.readOnly || !root.VT.ui.access.can(ctx, 'template.create') ? null : h('button', { type: 'button', class: 'tpl-card tpl-new', 'data-tour': 'tpl-new', onClick: () => create().catch((e) => toast.reportError('יצירת תבנית', e)) },
        h('span', { class: 'tpl-new-icon', 'aria-hidden': 'true' }, C.icon('add')), 'תבנית חדשה');
      root.VT.dom.mount(container,
        h('div', { class: 'view-header dash-head' },
          h('div', { class: 'view-title' }, h('h2', { class: 'page-title' }, 'תבניות'), h('p', { class: 'view-subtitle muted' }, 'תבנית מגדירה את שלבי התהליך ואת השדות בכל שלב. גירסה חדשה מקבלת עותק של התבנית.')),
          h('span', { class: 'topbar-spacer' }),
          C.switch('הצג מוסתרות', showHidden, (on) => { showHidden = on; redraw(); })),
        loadProblems(r.entries),
        cards.length || newCard ? h('div', { class: 'tpl-grid' }, newCard, cards) : C.emptyState({ icon: 'templates', title: 'אין תבניות להצגה' }),
        selectedId ? structurePanel(ctx, byId[selectedId].doc) : null);
    }
    await draw();
    loadCounts();
    return () => { destroyed = true; };
  }

  /** Template details (name, description) shown at the top of "הגדרות תהליך"; edits apply at once. */
  function detailsFields(session, readOnly, notify) {
    const def = () => session.get('def');
    const patch = (partial) => { session.patch('def', partial); notify(); };
    return h('div', { class: 'b-details' },
      h('h4', { class: 'b-section-title' }, 'פרטי התבנית'),
      C.row('שם התבנית', C.text(def().name, (v) => patch({ name: v }), { disabled: readOnly })),
      C.row('תיאור', C.textarea(def().description, (v) => patch({ description: v }), { disabled: readOnly, rows: '2' })));
  }

  /** The process builder for one template. Returns a cleanup function (stops tracking unsaved edits). */
  async function renderEditor(container, ctx, templateId) {
    const path = pathOf(templateId);
    const r = await ctx.store.readJson(path);
    const back = h('button', { type: 'button', class: 'btn btn-ghost', onClick: () => ctx.nav('templates') }, C.icon('back'), 'לכל התבניות');
    if (r.state !== 'ok' && r.state !== 'newer') {
      root.VT.dom.mount(container, h('div', { class: 'view-header' }, back), h('div', { class: 'banner banner-error', role: 'alert' }, 'לא ניתן לפתוח את התבנית (' + r.state + '): ' + (root.VT.format.fileError(r.error) || path)));
      return undefined;
    }
    const readOnly = r.state === 'newer' || !!ctx.readOnly || !root.VT.ui.access.can(ctx, 'template.edit');
    const session = S.createSession(r.doc, { actor: ctx.user, now: ctx.now });
    ctx.trackSession(session, () => save());
    const title = h('h2', null);
    const updateStatus = () => { title.textContent = 'עריכת תבנית: ' + session.get('def').name; };

    async function save() {
      if (!String(session.get('def').name || '').trim()) { toast.show('error', 'יש להזין שם לתבנית'); return; }
      const missing = root.VT.team.itemsWithoutPerformers(session.working);
      if (missing.length) { // a field with no performers (or "all" on a field counted per position) can never be filled: the template is not saved
        const names = missing.slice(0, 3).map((m) => '"' + (m.label || 'ללא שם') + '"').join(', ') + (missing.length > 3 ? ' ועוד ' + (missing.length - 3) : '');
        toast.show('error', 'לא ניתן לשמור: ' + (missing.length === 1 ? 'לשדה אחד' : 'ל-' + missing.length + ' שדות') + ' אין מבצעים תקינים (' + names + '). בחרו תפקידים או "כל חברי הגירסה".');
        editor.markInvalid(missing.map((m) => m.itemId));
        return;
      }
      await ctx.save(path, session);
      editor.refresh();
      updateStatus();
    }
    const discard = () => { session.accept(session.base); updateStatus(); };
    const editor = root.VT.ui.StructureEditor.create({
      session, kind: 'template', ctx, readOnly, onChange: updateStatus, onSave: save, onDiscard: discard,
      processExtras: (notify) => detailsFields(session, readOnly, notify)
    });

    root.VT.dom.mount(container,
      h('div', { class: 'view-header' }, back, title, h('span', { class: 'topbar-spacer' }), readOnly ? C.chip('לקריאה בלבד', 'neutral') : null),
      r.state === 'newer' ? h('div', { class: 'banner banner-readonly' }, 'התבנית נכתבה בגירסה חדשה יותר של הכלי ונפתחה לקריאה בלבד.') : null,
      editor.el);
    updateStatus();
    return () => ctx.untrackSession(session);
  }

  /**
   * View renderer for the 'templates' tab: params.templateId opens the builder, otherwise the card grid.
   * @param {HTMLElement} container @param {Object} ctx @param {{templateId?:string}} [params]
   * @returns {Promise<void|function():void>}
   */
  function render(container, ctx, params) {
    if (!root.VT.ui.access.can(ctx, 'template.view')) {
      root.VT.dom.mount(container, h('div', { class: 'view-header' }, h('h2', null, 'תבניות')), h('div', { class: 'banner banner-error', role: 'alert' }, 'אין לך הרשאה לצפות בתבניות.'));
      return undefined;
    }
    return params && params.templateId ? renderEditor(container, ctx, params.templateId) : renderList(container, ctx);
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.templateBuilder = { render, summary };
  VT.ui.registerView('templates', render);
})(window);
