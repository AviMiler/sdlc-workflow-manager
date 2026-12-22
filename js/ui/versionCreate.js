// View 'versionNew' (SPEC 5.4): choose product + template (none is preselected unless the route names one or only one exists), fill the version details (required fields marked, each error next to its field), pick the version team once a template is chosen (per position of the template, active holders only; an empty position stays unstaffed), check for a duplicate, create the file from the template and open it.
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
  const NO_TEMPLATE = { id: '', label: 'בחרו תבנית' };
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
    const el = h('div', { class: 'card team-create', 'data-tour': 'version-team' }, h('h3', null, 'צוות הגירסה'),
      h('p', { class: 'muted' }, 'משבצים לכל תפקיד את מי שיבצע את שדותיו. אפשר להשאיר תפקיד ריק: שדותיו יהיו נעולים עד שישובץ מישהו.'),
      h('div', { class: 'form-grid' }, rows.length ? rows : h('p', { class: 'muted' }, 'התבנית אינה מגדירה תפקידים.')));
    updateNotes();
    return el;
  }

  /**
   * The validated fields of the form: each gets a labelled control, its own error line and, when required, the mark (css [data-required]) and aria-required.
   * Register them in screen order: showErrors() focuses the first wrong one. A shown error clears as soon as its field passes validation.
   * @param {Object} values the form values VE.validateNewVersion reads
   * @returns {{row:(key:string, label:string, control:HTMLElement, required:boolean, attrs?:Object<string,string>)=>HTMLElement, showErrors:(bad:string[])=>void}}
   */
  function validatedFields(values) {
    const fields = [];
    const mark = (x, bad) => {
      root.VT.dom.mount(x.error, bad ? ERROR_TEXT[x.key] : null);
      x.error.hidden = !bad;
      if (bad) {
        x.control.setAttribute('aria-invalid', 'true');
        x.control.setAttribute('aria-describedby', x.error.getAttribute('id'));
      } else {
        x.control.removeAttribute('aria-invalid');
        x.control.removeAttribute('aria-describedby');
      }
    };
    function row(key, label, control, required, attrs) {
      const el = C.row(label, control);
      Object.keys(attrs || {}).forEach((name) => el.setAttribute(name, attrs[name]));
      const x = { key, control, error: h('div', { class: 'form-error field-error', id: 'vnew-' + key + '-error', hidden: true }) };
      control.setAttribute('id', 'vnew-' + key);
      el.children[0].setAttribute('for', 'vnew-' + key);
      if (required) {
        el.setAttribute('data-required', 'true');
        control.setAttribute('aria-required', 'true');
      }
      el.appendChild(x.error);
      const recheck = () => { if (!x.error.hidden && VE.validateNewVersion(values).indexOf(key) === -1) mark(x, false); };
      control.addEventListener('input', recheck);
      control.addEventListener('change', recheck);
      fields.push(x);
      return el;
    }
    function showErrors(bad) {
      fields.forEach((x) => mark(x, bad.indexOf(x.key) !== -1));
      const first = fields.find((x) => bad.indexOf(x.key) !== -1);
      if (first) first.control.focus();
    }
    return { row, showErrors };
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
    const back = h('button', { type: 'button', class: 'btn', onClick: () => ctx.nav('dashboard') }, '→ לשחרורים');
    const headCrumb = C.crumb([{ label: 'שחרורים', onClick: () => ctx.nav('dashboard') }], 'גירסה חדשה');
    const problem = !allProducts.length ? 'אין מערכות. יש להוסיף מערכת בלשונית "הגדרות" לפני יצירת גירסה.' : !products.length ? 'אינך אחראי של אף מערכת, ולכן אינך יכול לפתוח גירסה.' : !templates.length ? 'אין תבניות זמינות. יש ליצור תבנית בלשונית "תבניות".' : ctx.readOnly ? 'הכלי פתוח לקריאה בלבד, לא ניתן ליצור גירסה.' : '';
    if (problem) {
      root.VT.dom.mount(container, h('div', { class: 'view-header' }, headCrumb, back, h('h2', null, 'גירסה חדשה')), h('div', { class: 'banner banner-warn', role: 'alert' }, problem),
        ctx.readOnly ? null : h('button', { type: 'button', class: 'btn btn-primary', onClick: () => Promise.resolve(ctx.nav('setup')).catch((e) => toast.reportError('מדריך ההקמה', e)) }, 'למדריך ההקמה'));
      return;
    }

    const preset = templates.find((t) => t.id === (params && params.templateId)) || (templates.length === 1 ? templates[0] : null);
    const f = { productId: products[0].id, templateId: preset ? preset.id : '', name: '', versionNumber: '', tags: [], plannedRelease: '', jiraLink: '', notes: '' };
    const picks = {};
    let creating = false; // a second click while a create is under way must not write a second file
    const picksSlot = h('div');
    const createBtn = h('button', { type: 'button', class: 'btn btn-primary', 'data-tour': 'version-create', onClick: () => { create().catch((e) => toast.reportError('יצירת גירסה', e)); } }, 'צור גירסה');
    const chosenTemplate = () => tpls.find((t) => t.id === f.templateId);
    /** @returns {{stageId:string,itemId:string,label:string}[]} fields of the chosen template that have no valid performers (a version cannot be opened from it) */
    const brokenFields = () => (f.templateId ? TEAM.itemsWithoutPerformers(chosenTemplate()) : []);
    const drawPicks = () => {
      Object.keys(picks).forEach((k) => delete picks[k]);
      const broken = brokenFields();
      createBtn.disabled = creating || broken.length > 0;
      if (broken.length) {
        root.VT.dom.mount(picksSlot, h('div', { class: 'banner banner-error', role: 'alert' },
          'לא ניתן לפתוח גירסה מהתבנית: ' + (broken.length === 1 ? 'לשדה אחד' : 'ל-' + broken.length + ' שדות') + ' אין מבצעים (' + broken.slice(0, 3).map((m) => '"' + (m.label || 'ללא שם') + '"').join(', ') + '). יש לתקן את התבנית בלשונית "תבניות".'));
        return;
      }
      root.VT.dom.mount(picksSlot, f.templateId ? teamSection(ctx, chosenTemplate(), picks) : null);
    };
    const errorBox = h('div', { class: 'form-error', role: 'alert', hidden: true });
    const setError = (nodes) => { root.VT.dom.mount(errorBox, nodes); errorBox.hidden = !nodes; };
    const set = (k) => (v) => { f[k] = v; };
    const checked = validatedFields(f);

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
      checked.showErrors(bad);
      if (bad.length) { setError(null); return; }
      const entries = (await ctx.store.loadVersions()).entries;
      const dup = V.findDuplicate(entries, f.productId, f.versionNumber.trim());
      if (dup) {
        setError([h('span', null, 'גירסה כזו כבר קיימת למערכת זו. '), h('button', { type: 'button', class: 'btn btn-small', onClick: () => ctx.nav('version', { file: dup }) }, 'פתח את הקיימת')]);
        return;
      }
      setError(null);
      const tpl = chosenTemplate();
      const meta = Object.assign({}, f, { name: f.name.trim(), versionNumber: f.versionNumber.trim() });
      delete meta.templateId;
      const doc = V.createVersionFromTemplate(tpl, meta, ctx.user, ctx.now(), { picks });
      const w = await writeNew(ctx, doc, f.productId, meta.versionNumber);
      if (w.error) { toast.show('error', 'יצירת הגירסה נכשלה: ' + root.VT.format.errorText(w.error)); return; }
      toast.show('success', 'הגירסה נוצרה: ' + meta.name);
      await ctx.nav('version', { file: w.file });
    }

    const templateOptions = (preset ? [] : [NO_TEMPLATE]).concat(templates.map((t) => ({ id: t.id, label: t.name })));
    const templateRow = checked.row('templateId', 'תבנית', C.select(templateOptions, f.templateId, (id) => {
      f.templateId = id;
      drawPicks();
    }), true, { 'data-tour': 'version-template' });

    root.VT.dom.mount(container,
      h('div', { class: 'view-header' }, headCrumb, back, h('h2', null, 'גירסה חדשה')),
      h('div', { class: 'card form-grid', 'data-tour': 'version-form' },
        checked.row('productId', 'מערכת', C.select(products, f.productId, set('productId')), true),
        templateRow,
        checked.row('name', 'שם הגירסה', C.text('', set('name'), { 'data-tour': 'version-name' }), true),
        checked.row('versionNumber', 'מספר גירסה', C.text('', set('versionNumber'), { class: 'ltr', 'data-tour': 'version-number' }), true),
        C.row('תגיות', root.VT.ui.multiCombo.create(O.tagOptions(ctx), f.tags, set('tags'), { label: 'תגיות' })),
        checked.row('plannedRelease', 'תאריך שחרור מתוכנן', h('input', { type: 'date', onChange: (e) => { f.plannedRelease = e.target.value; } }), false),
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
