// View 'versionNew' (SPEC 5.4): choose product + template, fill the version details, pick the version team (per position of the template, active holders only; an empty position stays unstaffed), check for a duplicate, create the file from the template and open it.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const T = root.VT.templates;
  const V = root.VT.versions;
  const VE = root.VT.versionEdit;
  const C = root.VT.ui.controls;
  const O = root.VT.ui.versionOptions;
  const toast = root.VT.ui.toast;
  const TEAM = root.VT.team;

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

  /** @param {Object<string,string[]>} picks position -> chosen user ids @returns {Object} the picks in the shape of a team index (so TEAM.lockedCount can count what would stay locked) */
  function indexOfPicks(picks) {
    const byPosition = {};
    const members = [];
    Object.keys(picks).forEach((pos) => { if (picks[pos].length) { byPosition[pos] = picks[pos].slice(); picks[pos].forEach((u) => { if (members.indexOf(u) === -1) members.push(u); }); } });
    return { byPosition, members, damagedKeys: [], damagedMap: false };
  }

  /**
   * "צוות הגירסה": a row per position the template's fields use, with a checkbox per active user who holds it (nobody else can be picked). An empty position is allowed and says
   * how many fields stay locked ("יישאר לא משובץ, N שדות יהיו נעולים"), recomputed at every pick. `picks` is mutated.
   * @param {Object} ctx @param {Object} tpl @param {Object<string,string[]>} picks @returns {HTMLElement}
   */
  function teamSection(ctx, tpl, picks) {
    const positions = TEAM.positionsOfDoc(tpl);
    const noteOf = {};
    const updateNotes = () => {
      const idx = indexOfPicks(picks);
      positions.forEach((pos) => {
        const n = (picks[pos] || []).length ? 0 : TEAM.lockedCount(tpl, pos, idx);
        const text = (picks[pos] || []).length ? '' : 'יישאר לא משובץ, ' + (n === 1 ? 'שדה אחד יהיה נעול' : n + ' שדות יהיו נעולים');
        root.VT.dom.mount(noteOf[pos], text ? h('span', { class: 'chip chip-warn' }, text) : null);
      });
    };
    const rows = positions.map((pos) => {
      const holders = root.VT.ui.teamChips.holders(ctx, pos);
      noteOf[pos] = h('div', { class: 'team-note' });
      return h('div', { class: 'team-create-row', dataset: { position: pos } },
        h('div', { class: 'team-create-pos' }, root.VT.ui.teamChips.label(ctx, pos)),
        holders.length
          ? h('div', { class: 'chip-group' }, holders.map((u) => C.checkbox(u.label, (picks[pos] || []).indexOf(u.id) !== -1, (on) => {
            picks[pos] = (picks[pos] || []).filter((x) => x !== u.id).concat(on ? [u.id] : []);
            updateNotes();
          })))
          : h('span', { class: 'muted' }, 'אין משתמשים בתפקיד זה'),
        noteOf[pos]);
    });
    const el = h('div', { class: 'card team-create' }, h('h3', null, 'צוות הגירסה'),
      h('p', { class: 'muted' }, 'משבצים לכל תפקיד את מי שיבצע את שדותיו. אפשר להשאיר תפקיד ריק: שדותיו יהיו נעולים עד שישובץ מישהו.'),
      h('div', { class: 'form-grid' }, rows.length ? rows : h('p', { class: 'muted' }, 'התבנית אינה מגדירה תפקידים.')));
    updateNotes();
    return el;
  }

  /**
   * @param {HTMLElement} container @param {Object} ctx app context @param {{templateId?:string}} [params]
   * @returns {Promise<void>}
   */
  async function render(container, ctx, params) {
    const tpls = (await ctx.store.loadTemplates()).entries.filter((e) => e.state === 'ok').map((e) => e.doc);
    const templates = T.listTemplates(tpls);
    const allProducts = O.productOptions(ctx);
    const products = allProducts.filter((p) => root.VT.ui.access.isOwner(ctx, p.id));
    const back = h('button', { type: 'button', class: 'btn', onClick: () => ctx.nav('dashboard') }, '→ לדשבורד');
    const headCrumb = C.crumb([{ label: 'שחרורים', onClick: () => ctx.nav('dashboard') }], 'גירסה חדשה');
    const problem = !allProducts.length ? 'אין מערכות. יש להוסיף מערכת בלשונית "הגדרות" לפני יצירת גירסה.' : !products.length ? 'אינך אחראי של אף מערכת, ולכן אינך יכול לפתוח גירסה.' : !templates.length ? 'אין תבניות זמינות. יש ליצור תבנית בלשונית "תבניות".' : ctx.readOnly ? 'הכלי פתוח לקריאה בלבד, לא ניתן ליצור גירסה.' : '';
    if (problem) {
      root.VT.dom.mount(container, h('div', { class: 'view-header' }, headCrumb, back, h('h2', null, 'גירסה חדשה')), h('div', { class: 'banner banner-warn', role: 'alert' }, problem),
        ctx.readOnly ? null : h('button', { type: 'button', class: 'btn btn-primary', onClick: () => Promise.resolve(ctx.nav('setup')).catch((e) => toast.reportError('מדריך ההקמה', e)) }, 'למדריך ההקמה'));
      return;
    }

    const preset = templates.find((t) => t.id === (params && params.templateId)) || templates[0];
    const f = { productId: products[0].id, templateId: preset.id, name: '', versionNumber: '', tags: [], plannedRelease: '', jiraLink: '', notes: '' };
    const picks = {};
    let creating = false; // a second click while a create is under way must not write a second file
    const picksSlot = h('div', { 'data-tour': 'version-team' });
    const createBtn = h('button', { type: 'button', class: 'btn btn-primary', 'data-tour': 'version-create', onClick: () => { create().catch((e) => toast.reportError('יצירת גירסה', e)); } }, 'צור גירסה');
    /** @returns {{stageId:string,itemId:string,label:string}[]} fields of the chosen template that have no valid performers (a version cannot be opened from it) */
    const brokenFields = () => TEAM.itemsWithoutPerformers(tpls.find((t) => t.id === f.templateId));
    const drawPicks = () => {
      Object.keys(picks).forEach((k) => delete picks[k]);
      const broken = brokenFields();
      createBtn.disabled = creating || broken.length > 0;
      if (broken.length) {
        root.VT.dom.mount(picksSlot, h('div', { class: 'banner banner-error', role: 'alert' },
          'לא ניתן לפתוח גירסה מהתבנית: ' + (broken.length === 1 ? 'לשדה אחד' : 'ל-' + broken.length + ' שדות') + ' אין מבצעים (' + broken.slice(0, 3).map((m) => '"' + (m.label || 'ללא שם') + '"').join(', ') + '). יש לתקן את התבנית בלשונית "תבניות".'));
        return;
      }
      root.VT.dom.mount(picksSlot, teamSection(ctx, tpls.find((t) => t.id === f.templateId), picks));
    };
    const errorBox = h('div', { class: 'form-error', role: 'alert', hidden: true });
    const setError = (nodes) => { root.VT.dom.mount(errorBox, nodes); errorBox.hidden = !nodes; };
    const set = (k) => (v) => { f[k] = v; };

    async function create() {
      if (creating || brokenFields().length) return;
      creating = true;
      createBtn.disabled = true;
      try {
        await createOnce();
      } finally {
        creating = false;
        createBtn.disabled = brokenFields().length > 0;
      }
    }

    async function createOnce() {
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
      const doc = V.createVersionFromTemplate(tpl, meta, ctx.user, ctx.now(), { picks });
      const w = await writeNew(ctx, doc, f.productId, meta.versionNumber);
      if (w.error) { toast.show('error', 'יצירת הגירסה נכשלה: ' + w.error); return; }
      toast.show('success', 'הגירסה נוצרה: ' + meta.name);
      await ctx.nav('version', { file: w.file });
    }

    root.VT.dom.mount(container,
      h('div', { class: 'view-header' }, headCrumb, back, h('h2', null, 'גירסה חדשה')),
      h('div', { class: 'card form-grid', 'data-tour': 'version-form' },
        C.row('מערכת', C.select(products, f.productId, set('productId'))),
        C.row('תבנית', C.select(templates.map((t) => ({ id: t.id, label: t.name })), f.templateId, (id) => {
          f.templateId = id;
          drawPicks();
        })),
        C.row('שם הגירסה', C.text('', set('name'), { 'data-tour': 'version-name' })),
        C.row('מספר גירסה', C.text('', set('versionNumber'), { class: 'ltr', 'data-tour': 'version-number' })),
        C.row('תגיות', root.VT.ui.multiCombo.create(O.tagOptions(ctx), f.tags, set('tags'), { label: 'תגיות' })),
        C.row('תאריך שחרור מתוכנן', h('input', { type: 'date', onChange: (e) => { f.plannedRelease = e.target.value; } })),
        C.row('קישור Jira / Epic', C.text('', set('jiraLink'), { class: 'ltr' })),
        C.row('הערות', C.textarea('', set('notes')))),
      picksSlot,
      errorBox,
      h('div', { class: 'form-actions' },
        createBtn,
        h('button', { type: 'button', class: 'btn', onClick: () => ctx.nav('dashboard') }, 'ביטול')));
    drawPicks();
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.versionCreate = { render };
  VT.ui.registerView('versionNew', render);
})(window);
