// Templates tab (SPEC 5.3): card grid (name, version type, description, stage/field counts, rev, last updated) with "פתח בבונה" and a "⋯" menu (clone, rename, hide), a new-template card and a show-hidden switch; plus the template editor hosting the process builder with save via saveFlow.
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

  const VERSION_TYPES = [{ id: 'major', label: 'Major' }, { id: 'minor', label: 'Minor' }, { id: 'hotfix', label: 'Hotfix' }, { id: 'emergency', label: 'חירום' }];
  const typeText = (id) => { const t = VERSION_TYPES.find((x) => x.id === id); return t ? t.label : id; };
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
    toast.show('error', 'יצירת התבנית נכשלה: ' + (r.status === 'forbidden' ? root.VT.saveFlow.messageFor(r) : r.error || r.status));
    return false;
  }

  /**
   * @param {Object} doc template document
   * @returns {{stages:number, fields:number, updatedAt:string}} visible stage (the details group is not one) and field (its fields count) counts and the newest edit time of any element
   */
  function summary(doc) {
    const visible = ST.stagesOf(doc).filter((s) => !s.def.hidden);
    const stages = ST.regularStagesOf(doc).filter((s) => !s.def.hidden);
    const fields = visible.reduce((n, s) => n + ST.itemsOf(s).filter((i) => !i.def.hidden).length, 0);
    const times = [doc.def.at, doc.rules && doc.rules.at];
    (doc.stages || []).forEach((s) => { times.push(s.def.at); (s.items || []).forEach((i) => times.push(i.def.at)); });
    const updatedAt = times.filter(Boolean).sort().pop() || '';
    return { stages: stages.length, fields, updatedAt };
  }

  /** The card's "⋯" menu: clone needs template.create, rename and hide need template.edit; no menu at all when nothing is allowed. */
  function menuEl(ctx, info, actions) {
    if (ctx.readOnly) return null;
    const A = root.VT.ui.access;
    const items = [];
    if (A.can(ctx, 'template.create')) items.push({ label: 'שכפול', icon: 'duplicate', onSelect: actions.clone });
    if (A.can(ctx, 'template.edit')) {
      if (items.length) items.push('separator');
      items.push({ label: 'שינוי שם', icon: 'edit', onSelect: actions.rename }, { label: info.hidden ? 'שחזור' : 'הסתרה', icon: info.hidden ? 'eye' : 'eye-off', onSelect: actions.hide });
    }
    return items.length ? C.menu({ icon: 'more', title: 'פעולות נוספות' }, items) : null;
  }

  function templateCard(ctx, entry, redraw) {
    const doc = entry.doc;
    const info = T.listTemplates([doc], { includeHidden: true })[0];
    const sum = summary(doc);
    const act = (label, fn) => () => Promise.resolve().then(fn).then(redraw).catch((e) => toast.reportError(label, e));
    const rename = async () => {
      const name = await modal.prompt('שינוי שם תבנית', 'שם התבנית', { initial: info.name });
      if (name && name !== info.name) await editAndSave(ctx, doc, (s) => s.patch('def', { name }));
    };
    const clone = async () => { await createTemplate(ctx, T.cloneTemplate(doc, ctx.user, ctx.now()), 'נוצר עותק'); };
    const toggleHidden = () => editAndSave(ctx, doc, (s) => s.patch('def', { hidden: !info.hidden }));
    const stat = (label, value) => h('div', { class: 'tpl-stat' }, h('dt', null, label), h('dd', { class: 'tabular' }, value));
    return h('article', { class: 'tpl-card' + (info.hidden ? ' is-hidden' : '') },
      h('header', { class: 'tpl-card-head' },
        h('span', { class: 'icon-tile icon-tile-lg', 'aria-hidden': 'true' }, C.icon('templates')),
        h('div', { class: 'tpl-card-titles' }, h('h3', null, info.name),
          h('div', { class: 'b-chips' }, C.chip(typeText(info.versionType), 'primary'), info.hidden ? C.chip('מוסתרת', 'warn') : null))),
      h('p', { class: 'tpl-desc' + (info.description ? '' : ' muted') }, info.description || 'ללא תיאור'),
      h('dl', { class: 'tpl-stats' }, stat('שלבים', String(sum.stages)), stat('שדות', String(sum.fields)), stat('רוויזיה', String(info.rev)),
        stat('עודכנה', sum.updatedAt ? FMT.relativeTime(sum.updatedAt) : '—')),
      h('footer', { class: 'tpl-card-foot' },
        h('button', { type: 'button', class: 'btn btn-primary', onClick: () => ctx.nav('templates', { templateId: info.id }) }, 'פתח בבונה'),
        h('span', { class: 'topbar-spacer' }),
        menuEl(ctx, info, { clone: act('שכפול', clone), rename: act('שינוי שם', rename), hide: act('הסתרה', toggleHidden) })));
  }

  function loadProblems(entries) {
    return entries.filter((e) => e.state !== 'ok').map((e) => h('div', { class: e.state === 'newer' ? 'banner banner-warn' : 'banner banner-error', role: 'alert' },
      (e.state === 'newer' ? 'תבנית מגירסת סכמה חדשה יותר, אינה מוצגת: ' : 'קובץ תבנית פגום או לא קריא, מדולג (לא נדרס): ') + e.file + (e.error ? ' - ' + e.error : '')));
  }

  /** The templates card grid. Returns nothing to clean up. */
  async function renderList(container, ctx) {
    let showHidden = false;
    let cache;
    async function draw() {
      const r = await ctx.store.loadTemplates(cache);
      cache = r.cache;
      const docs = r.entries.filter((e) => e.state === 'ok');
      const byId = {};
      docs.forEach((e) => { byId[e.doc.id] = e; });
      const redraw = () => draw().catch((e) => toast.reportError('טעינת תבניות', e));
      const cards = T.listTemplates(docs.map((e) => e.doc), { includeHidden: showHidden }).map((t) => templateCard(ctx, byId[t.id], redraw));
      const create = async () => {
        const name = await modal.prompt('תבנית חדשה', 'שם התבנית');
        if (!name) return;
        const doc = T.newTemplate({ name }, ctx.user, ctx.now());
        if (await createTemplate(ctx, doc, 'נוצרה תבנית')) ctx.nav('templates', { templateId: doc.id });
      };
      const newCard = ctx.readOnly || !root.VT.ui.access.can(ctx, 'template.create') ? null : h('button', { type: 'button', class: 'tpl-card tpl-new', onClick: () => create().catch((e) => toast.reportError('יצירת תבנית', e)) },
        h('span', { class: 'tpl-new-icon', 'aria-hidden': 'true' }, C.icon('add')), '+ תבנית חדשה');
      root.VT.dom.mount(container,
        h('div', { class: 'view-header' },
          h('div', null, h('h2', null, 'תבניות'), h('p', { class: 'muted' }, 'תבנית מגדירה את שלבי התהליך ואת השדות בכל שלב. גירסה חדשה מקבלת עותק של התבנית.')),
          h('span', { class: 'topbar-spacer' }),
          C.switch('הצג מוסתרות', showHidden, (on) => { showHidden = on; redraw(); })),
        loadProblems(r.entries),
        cards.length || newCard ? h('div', { class: 'tpl-grid' }, newCard, cards) : C.emptyState({ icon: 'templates', title: 'אין תבניות להצגה' }));
    }
    await draw();
  }

  /** Template details (name, default version type, description) shown at the top of "הגדרות תהליך"; edits apply at once. */
  function detailsFields(session, readOnly, notify) {
    const def = () => session.get('def');
    const patch = (partial) => { session.patch('def', partial); notify(); };
    return h('div', { class: 'b-details' },
      h('h4', { class: 'b-section-title' }, 'פרטי התבנית'),
      C.row('שם התבנית', C.text(def().name, (v) => patch({ name: v }), { disabled: readOnly })),
      C.row('סוג גירסה ברירת מחדל', C.select(VERSION_TYPES, def().versionType, (v) => patch({ versionType: v }), { disabled: readOnly })),
      C.row('תיאור', C.textarea(def().description, (v) => patch({ description: v }), { disabled: readOnly, rows: '2' })));
  }

  /** The process builder for one template. Returns a cleanup function (stops tracking unsaved edits). */
  async function renderEditor(container, ctx, templateId) {
    const path = pathOf(templateId);
    const r = await ctx.store.readJson(path);
    const back = h('button', { type: 'button', class: 'btn btn-ghost', onClick: () => ctx.nav('templates') }, C.icon('back'), 'לכל התבניות');
    if (r.state !== 'ok' && r.state !== 'newer') {
      root.VT.dom.mount(container, h('div', { class: 'view-header' }, back), h('div', { class: 'banner banner-error', role: 'alert' }, 'לא ניתן לפתוח את התבנית (' + r.state + '): ' + (r.error || path)));
      return undefined;
    }
    const readOnly = r.state === 'newer' || !!ctx.readOnly || !root.VT.ui.access.can(ctx, 'template.edit');
    const session = S.createSession(r.doc, { actor: ctx.user, now: ctx.now });
    ctx.trackSession(session);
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
