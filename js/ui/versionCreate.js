// View 'versionNew' (SPEC 5.4): choose product + template, fill the version details, check for a duplicate, create the file from the template and open it.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const T = root.VT.templates;
  const V = root.VT.versions;
  const VE = root.VT.versionEdit;
  const C = root.VT.ui.controls;
  const O = root.VT.ui.versionOptions;
  const toast = root.VT.ui.toast;

  const ERROR_TEXT = {
    name: 'יש להזין שם', versionNumber: 'יש להזין מספר גירסה', productId: 'יש לבחור מערכת', templateId: 'יש לבחור תבנית', plannedRelease: 'תאריך שחרור לא תקין'
  };
  const MAX_NAME_TRIES = 3;

  /** Writes the new version under a fresh random file name (retrying on a name clash). @returns {Promise<{file:string}|{error:string}>} */
  async function writeNew(ctx, doc, productId, versionNumber) {
    for (let i = 0; i < MAX_NAME_TRIES; i++) {
      const file = V.versionFileName(productId, versionNumber);
      const r = await ctx.store.createDocument('versions/' + file, doc, { actor: ctx.user });
      if (r.status === 'created') return { file };
      if (r.status === 'failed') return { error: r.error || 'failed' };
      if (r.status === 'forbidden') return { error: root.VT.saveFlow.messageFor(r) };
    }
    return { error: 'שם קובץ תפוס, נסו שוב' };
  }

  /**
   * @param {HTMLElement} container @param {Object} ctx app context @param {{templateId?:string}} [params]
   * @returns {Promise<void>}
   */
  async function render(container, ctx, params) {
    const tpls = (await ctx.store.loadTemplates()).entries.filter((e) => e.state === 'ok').map((e) => e.doc);
    const templates = T.listTemplates(tpls);
    const allProducts = O.productOptions(ctx);
    const products = allProducts.filter((p) => root.VT.ui.access.can(ctx, 'version.create', { productId: p.id }));
    const back = h('button', { type: 'button', class: 'btn', onClick: () => ctx.nav('dashboard') }, '← לדשבורד');
    const problem = !allProducts.length ? 'אין מערכות. יש להוסיף מערכת בלשונית "הגדרות" לפני יצירת גירסה.' : !products.length ? 'אין לך הרשאה ליצור גירסה באף מערכת.' : !templates.length ? 'אין תבניות זמינות. יש ליצור תבנית בלשונית "תבניות".' : ctx.readOnly ? 'הכלי פתוח לקריאה בלבד, לא ניתן ליצור גירסה.' : '';
    if (problem) {
      root.VT.dom.mount(container, h('div', { class: 'view-header' }, back, h('h2', null, 'גירסה חדשה')), h('div', { class: 'banner banner-warn', role: 'alert' }, problem));
      return;
    }

    const preset = templates.find((t) => t.id === (params && params.templateId)) || templates[0];
    const f = { productId: products[0].id, templateId: preset.id, name: '', versionNumber: '', versionType: preset.versionType, plannedRelease: '', releaseManager: '', jiraLink: '', notes: '' };
    const errorBox = h('div', { class: 'form-error', role: 'alert', hidden: true });
    const setError = (nodes) => { root.VT.dom.mount(errorBox, nodes); errorBox.hidden = !nodes; };
    const set = (k) => (v) => { f[k] = v; };
    const typeSel = C.select(O.VERSION_TYPES, f.versionType, set('versionType'));

    async function create() {
      const bad = VE.validateNewVersion(f);
      if (bad.length) { setError(bad.map((k) => h('div', null, ERROR_TEXT[k]))); return; }
      const entries = (await ctx.store.loadVersions()).entries;
      const dup = V.findDuplicate(entries, f.productId, f.versionNumber.trim());
      if (dup) {
        setError([h('span', null, 'גירסה כזו כבר קיימת למערכת זו. '), h('button', { type: 'button', class: 'btn btn-small', onClick: () => ctx.nav('version', { file: dup }) }, 'פתח את הקיימת')]);
        return;
      }
      setError(null);
      const tpl = tpls.find((t) => t.id === f.templateId);
      const meta = Object.assign({}, f, { name: f.name.trim(), versionNumber: f.versionNumber.trim() });
      delete meta.templateId;
      const doc = V.createVersionFromTemplate(tpl, meta, ctx.user, ctx.now(), { withMembers: !!ctx.perms });
      const w = await writeNew(ctx, doc, f.productId, meta.versionNumber);
      if (w.error) { toast.show('error', 'יצירת הגירסה נכשלה: ' + w.error); return; }
      toast.show('success', 'הגירסה נוצרה: ' + meta.name);
      await ctx.nav('version', { file: w.file });
    }

    root.VT.dom.mount(container,
      h('div', { class: 'view-header' }, back, h('h2', null, 'גירסה חדשה')),
      h('div', { class: 'card form-grid' },
        C.row('מערכת', C.select(products, f.productId, set('productId'))),
        C.row('תבנית', C.select(templates.map((t) => ({ id: t.id, label: t.name })), f.templateId, (id) => {
          f.templateId = id;
          f.versionType = templates.find((t) => t.id === id).versionType;
          typeSel.value = f.versionType;
        })),
        C.row('שם הגירסה', C.text('', set('name'))),
        C.row('מספר גירסה', C.text('', set('versionNumber'), { class: 'ltr' })),
        C.row('סוג', typeSel),
        C.row('תאריך שחרור מתוכנן', h('input', { type: 'date', onChange: (e) => { f.plannedRelease = e.target.value; } })),
        C.row('מנהל שחרור', C.select(O.userOptions(ctx), '', set('releaseManager'))),
        C.row('קישור Jira / Epic', C.text('', set('jiraLink'), { class: 'ltr' })),
        C.row('הערות', C.textarea('', set('notes')))),
      errorBox,
      h('div', { class: 'form-actions' },
        h('button', { type: 'button', class: 'btn btn-primary', onClick: () => { create().catch((e) => toast.reportError('יצירת גירסה', e)); } }, 'צור גירסה'),
        h('button', { type: 'button', class: 'btn', onClick: () => ctx.nav('dashboard') }, 'ביטול')));
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.versionCreate = { render };
  VT.ui.registerView('versionNew', render);
})(window);
