// View 'components' (SPEC 5.13): the component library. A card per component (name, kind, description, how many templates use it, parts: sections or extra fields; open, duplicate, hide / restore), "+ רכיב חדש" (kind, then name), the system-wide environments (add, rename, reorder, hide / restore), and notices for files that cannot be read. Open to everyone for reading; changes need components.manage (the store checks it too).
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const C = VT.ui.controls;
  const CL = VT.componentLibrary;
  const K = VT.componentKinds;
  const S = VT.session;
  const toast = VT.ui.toast;
  const modal = VT.ui.modal;

  const STATE_TEXT = { damaged: 'קובץ רכיב פגום או לא קריא, מדולג (לא נדרס)', newer: 'רכיב שנשמר בגירסה חדשה יותר של הכלי, אינו מוצג', 'unknown-kind': 'רכיב מסוג שאינו מוכר בגירסה זו של הכלי' };

  /**
   * Applies one change to a library file through a session and the normal save (conflicts, refusals and errors are reported by the save flow).
   * @param {Object} ctx @param {string} path @param {(session:Object)=>void} change @returns {Promise<boolean>} saved
   */
  async function saveChange(ctx, path, change) {
    const r = await ctx.store.readJson(path);
    if (r.state !== 'ok') { toast.show('error', (r.state === 'missing' ? 'הקובץ לא נמצא: ' : 'הקובץ אינו קריא ולא נדרס: ') + path); return false; }
    const session = S.createSession(r.doc, { actor: ctx.user, now: ctx.now });
    change(session);
    const out = await ctx.save(path, session);
    return !!out && out.status === 'saved';
  }

  /** @param {Object} ctx @param {string} path @param {Object} doc @param {string} what Hebrew noun for the messages @returns {Promise<boolean>} created */
  async function create(ctx, path, doc, what) {
    const r = await ctx.store.createDocument(path, doc, { actor: ctx.user });
    if (r.status === 'created') return true;
    toast.show('error', r.status === 'forbidden' ? 'אין לך הרשאה ליצור ' + what + ' (נדרשת הרשאת "ניהול ספריית רכיבים").' : 'יצירת ' + what + ' נכשלה' + (r.error ? ': ' + r.error : '.'));
    return false;
  }

  /** "+ רכיב חדש": the kind (one card per known kind), then the name and an optional description. @returns {Promise<{kind:string,name:string,description:string}|null>} */
  function askNew() {
    const kinds = K.list();
    let kind = kinds[0].id;
    const cards = kinds.map((k) => h('label', { class: 'cmp-kind-card' },
      h('input', { type: 'radio', name: 'cmp-kind', value: k.id, checked: k.id === kind, onChange: () => { kind = k.id; } }),
      h('span', { class: 'cmp-kind-icon' }, C.icon(k.icon)), h('span', { class: 'cmp-kind-text' }, h('b', null, k.label), h('span', { class: 'muted' }, k.description))));
    const name = h('input', { type: 'text', 'aria-label': 'שם הרכיב', placeholder: 'למשל: תוכנית עלייה לייצור' });
    const desc = h('textarea', { 'aria-label': 'תיאור', rows: 2, placeholder: 'אופציונלי: למה הרכיב משמש' });
    const body = h('div', { class: 'cmp-new' },
      h('fieldset', { class: 'cmp-kind-list' }, h('legend', null, 'סוג הרכיב'), cards),
      h('div', { class: 'form-row' }, h('label', null, 'שם'), name),
      h('div', { class: 'form-row' }, h('label', null, 'תיאור'), desc));
    return modal.open({
      title: 'רכיב חדש', body, buttons: [{ label: 'יצירה', kind: 'primary', value: 'ok' }, { label: 'ביטול', value: null }],
      validate: (v) => (v === 'ok' && !name.value.trim() ? 'יש לתת לרכיב שם' : null),
      result: (v) => (v === 'ok' ? { kind, name: name.value.trim(), description: desc.value.trim() } : null)
    });
  }

  function render(container, ctx) {
    const CLU = VT.ui.componentLibrary;
    const canManage = !ctx.readOnly && VT.ui.access.can(ctx, 'components.manage');
    const state = { showHidden: false };
    const body = h('div', { class: 'cmp-lib' });
    const loading = h('span', { class: 'loading-indicator', role: 'status' }, 'טוען…');
    let destroyed = false;
    const guard = (label, fn) => () => Promise.resolve().then(fn).catch((e) => toast.reportError(label, e));
    const reload = async () => { await CLU.load(ctx); if (!destroyed) draw(); };

    async function addComponent() {
      const a = await askNew();
      if (!a) return;
      const doc = CL.newComponent(a, ctx.user, ctx.now());
      if (await create(ctx, CL.pathOf(doc.id), doc, 'רכיב')) { toast.show('success', 'הרכיב "' + a.name + '" נוצר'); ctx.nav('component', { id: doc.id }); }
    }

    async function duplicate(def) {
      const r = await ctx.store.readJson(CL.pathOf(def.id));
      if (r.state !== 'ok') { toast.show('error', 'קובץ הרכיב אינו קריא ולא שוכפל.'); return; }
      const doc = CL.cloneComponent(r.doc, ctx.user, ctx.now());
      if (await create(ctx, CL.pathOf(doc.id), doc, 'רכיב')) { toast.show('success', 'נוצר עותק: ' + doc.def.name); await reload(); }
    }

    async function setHidden(def, hidden) {
      if (hidden) {
        const n = CLU.templateUseCount(ctx, def.id);
        const ok = await modal.confirm('הסתרת רכיב', 'יוסתר בכל הגירסאות (' + (n === 1 ? 'תבנית אחת משתמשת' : n + ' תבניות משתמשות') + ' ברכיב).\nהנתונים בגירסאות נשמרים, ושחזור הרכיב מחזיר אותם.', { okLabel: 'הסתרה', danger: true });
        if (!ok) return;
      }
      if (await saveChange(ctx, CL.pathOf(def.id), (s) => s.patch('def', { hidden }))) await reload();
    }

    function card(def) {
      const n = CLU.templateUseCount(ctx, def.id);
      const open = () => ctx.nav('component', { id: def.id });
      const menu = canManage ? C.menu({ icon: 'more', title: 'פעולות לרכיב ' + def.name }, [
        { label: 'עריכה', icon: 'settings', onSelect: open },
        { label: 'שכפול', icon: 'duplicate', onSelect: () => duplicate(def) },
        'separator',
        def.hidden ? { label: 'שחזור', icon: 'eye', onSelect: () => setHidden(def, false) } : { label: 'הסתרה', icon: 'eye-off', danger: true, onSelect: () => setHidden(def, true) }
      ]) : null;
      return h('article', { class: 'cmp-card' + (def.hidden ? ' is-hidden' : '') },
        h('div', { class: 'cmp-card-head' }, h('span', { class: 'cmp-card-icon' }, C.icon(K.iconOf(def.kind))),
          h('button', { type: 'button', class: 'cmp-card-name', onClick: open }, def.name), menu),
        h('div', { class: 'cmp-card-meta' }, C.chip(K.labelOf(def.kind), 'primary'), def.hidden ? C.chip('מוסתר', 'neutral') : null),
        def.description ? h('p', { class: 'cmp-card-desc muted' }, def.description) : null,
        h('div', { class: 'cmp-card-foot muted' }, n ? (n === 1 ? 'בשימוש בתבנית אחת' : 'בשימוש ב-' + n + ' תבניות') : 'אף תבנית עדיין לא משתמשת ברכיב',
          ' · ', def.kind === 'form' ? def.fields.filter((f) => !f.hidden).length + ' שדות נוספים' : def.sections.filter((s) => !s.hidden).length + ' חלקים'));
    }

    function envCard() {
      const all = CL.environmentsOf(CLU.environmentsDoc(ctx));
      const shown = all.filter((e) => state.showHidden || !e.hidden);
      const visible = all.filter((e) => !e.hidden);
      const change = (fn) => guard('עדכון סביבות', async () => { if (await saveChange(ctx, CL.ENV_PATH, fn)) await reload(); })();
      const rename = async (e) => {
        const name = await modal.prompt('שינוי שם סביבה', 'שם הסביבה', { initial: e.label, okLabel: 'שמירה' });
        if (name && name !== e.label) change((s) => s.patch('env:' + e.id, { label: name }));
      };
      const swap = (e, delta) => {
        const i = visible.findIndex((x) => x.id === e.id);
        const other = visible[i + delta];
        if (!other) return;
        const a = other.order;
        const b = e.order;
        change((s) => { s.patch('env:' + e.id, { order: a === b ? a + delta : a }); s.patch('env:' + other.id, { order: b }); }); // swap the two orders (equal ones are pulled apart)
      };
      const input = h('input', { type: 'text', 'aria-label': 'שם סביבה חדשה', placeholder: 'שם סביבה חדשה, למשל: בדיקות' });
      const add = guard('הוספת סביבה', async () => {
        const label = input.value.trim();
        if (!label) { input.focus(); return; }
        const doc = CLU.environmentsDoc(ctx);
        const n = CL.newEnvironment(doc, label);
        let ok;
        if (doc) ok = await saveChange(ctx, CL.ENV_PATH, (s) => s.set('env:' + n.id, n.content));
        else {
          const fresh = CL.newEnvironmentsDoc();
          fresh.environments[n.id] = VT.elements.newElement(n.content, ctx.user, ctx.now());
          ok = await create(ctx, CL.ENV_PATH, fresh, 'רשימת סביבות');
        }
        if (ok) { input.value = ''; await reload(); }
      });
      if (canManage) modal.enterSubmits(input, add);
      const rows = shown.map((e) => {
        const i = visible.findIndex((x) => x.id === e.id);
        return h('li', { class: 'env-row' + (e.hidden ? ' is-hidden' : '') }, h('span', { class: 'env-name' }, e.label), e.hidden ? C.chip('מוסתרת', 'neutral') : null,
          canManage ? h('span', { class: 'env-actions' },
            e.hidden ? null : h('button', { type: 'button', class: 'btn btn-ghost btn-small', 'aria-label': 'הזזת ' + e.label + ' למעלה', disabled: i <= 0, onClick: () => swap(e, -1) }, '↑'),
            e.hidden ? null : h('button', { type: 'button', class: 'btn btn-ghost btn-small', 'aria-label': 'הזזת ' + e.label + ' למטה', disabled: i === visible.length - 1, onClick: () => swap(e, 1) }, '↓'),
            h('button', { type: 'button', class: 'btn btn-ghost btn-small', onClick: guard('שינוי שם סביבה', () => rename(e)) }, 'שינוי שם'),
            h('button', { type: 'button', class: 'btn btn-ghost btn-small', onClick: () => change((s) => s.patch('env:' + e.id, { hidden: !e.hidden })) }, e.hidden ? 'שחזור' : 'הסתרה')) : null);
      });
      return h('section', { class: 'card env-card', 'aria-labelledby': 'env-title' },
        h('h3', { id: 'env-title' }, 'סביבות'),
        h('p', { class: 'muted' }, 'הסביבות משותפות לכל הרכיבים: בתוכנית עלייה יש עמודת סטטוס לכל סביבה. הסתרה מסירה את העמודה בכל הגירסאות, והנתונים נשמרים.'),
        rows.length ? h('ol', { class: 'env-list' }, rows) : h('p', { class: 'muted env-empty' }, 'עדיין לא הוגדרו סביבות.'),
        canManage ? h('div', { class: 'env-add' }, input, h('button', { type: 'button', class: 'btn btn-secondary', onClick: add }, C.icon('add'), 'הוספה')) : null);
    }

    function draw() {
      const lib = CLU.get(ctx);
      const defs = CL.definitions(lib, { includeHidden: true });
      const live = defs.filter((d) => !d.hidden);
      const hidden = defs.filter((d) => d.hidden);
      const bad = Object.keys(lib.components).filter((id) => lib.components[id].state !== 'ok');
      VT.dom.mount(body,
        bad.map((id) => h('div', { class: 'banner banner-warn', role: 'alert' }, STATE_TEXT[lib.components[id].state] + ': ' + CL.pathOf(id))),
        h('div', { class: 'cmp-lib-grid' },
          h('section', { class: 'cmp-lib-main', 'aria-label': 'רכיבים' },
            live.length ? h('div', { class: 'cmp-grid' }, live.map(card)) : h('div', { class: 'card' }, C.emptyState({
              icon: 'components', title: 'עדיין אין רכיבים בספרייה', text: 'רכיב הוא חלק שאפשר לצרף לתבנית, כמו תוכנית עלייה עם חלקים, אחראים וסטטוס לכל סביבה, או מידע כללי על הגירסה.',
              action: canManage ? h('button', { type: 'button', class: 'btn btn-primary', onClick: guard('רכיב חדש', addComponent) }, C.icon('add'), 'רכיב חדש') : null
            })),
            hidden.length ? h('div', { class: 'cmp-hidden-toggle' }, h('button', { type: 'button', class: 'link-btn', 'aria-expanded': state.showHidden ? 'true' : 'false', onClick: () => { state.showHidden = !state.showHidden; draw(); } },
              state.showHidden ? 'הסתרת המוסתרים' : 'הצגת מוסתרים (' + hidden.length + ')')) : null,
            state.showHidden && hidden.length ? h('div', { class: 'cmp-grid' }, hidden.map(card)) : null),
          envCard()));
    }

    VT.dom.mount(container,
      h('div', { class: 'view-header dash-head' },
        h('div', { class: 'view-title' }, h('h2', { class: 'page-title' }, 'ספריית רכיבים'),
          h('p', { class: 'view-subtitle muted' }, 'רכיבים שתבניות מצרפות לגירסאות, כמו תוכנית עלייה ומידע כללי. שינוי כאן מופיע בכל הגירסאות שמשתמשות ברכיב.')),
        loading, h('span', { class: 'topbar-spacer' }),
        canManage ? h('button', { type: 'button', class: 'btn btn-primary', onClick: guard('רכיב חדש', addComponent) }, C.icon('add'), 'רכיב חדש') : null),
      body);
    CLU.load(ctx).then(() => { if (!destroyed) { loading.hidden = true; draw(); } }).catch((e) => toast.reportError('טעינת ספריית הרכיבים', e));
    return () => { destroyed = true; };
  }

  VT.ui.componentLibraryView = { render, saveChange };
  VT.ui.registerView('components', render);
})(window);
