// Setup guide UI (SPEC 5.11): view 'setup' (#/setup) and the guide card the dashboard shows until the first version exists; steps and their state come from VT.setupSteps, each step offers its guided tour (VT.ui.setupTours) or just the screen.
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const C = VT.ui.controls;
  const A = VT.ui.access;
  const toast = VT.ui.toast;
  const STEP_ICON = { folder: 'folder', products: 'settings', roles: 'person', people: 'person', template: 'templates', permissions: 'permissions', version: 'flow' };

  /** @param {Object} ctx @returns {Promise<Object>} SetupFacts for VT.setupSteps.computeSteps (templates and versions are read now; an archived version counts) */
  async function loadFacts(ctx) {
    const [t, v] = await Promise.all([ctx.store.loadTemplates(), ctx.store.loadVersions()]);
    let hasVersion = v.entries.length > 0;
    if (!hasVersion) hasVersion = (await VT.archive.listArchive(ctx.store)).entries.length > 0;
    return {
      settings: ctx.settings, usersDoc: ctx.usersDoc, permsState: ctx.permsState, hasVersion,
      templates: t.entries.filter((e) => e.state === 'ok').map((e) => e.doc)
    };
  }

  /** @param {Object} ctx @param {Object} step @returns {string} empty when the user may act on the step, else why not */
  function blockedReason(ctx, step) {
    const need = 'נדרשת הרשאה. פנו למנהל הכלי.';
    if (ctx.readOnly && step.action !== 'editRoles') return 'הכלי פתוח לקריאה בלבד.';
    if (step.id === 'products') return A.canAnywhere(ctx, 'products.manage') ? '' : need;
    if (step.id === 'roles') return A.canAnywhere(ctx, 'settings.manage') ? '' : need;
    if (step.id === 'template') return A.canAnywhere(ctx, 'template.create') || A.canAnywhere(ctx, 'template.edit') ? '' : need;
    if (step.id === 'permissions') return A.can(ctx, 'permissions.manage') ? '' : need;
    if (step.id === 'version') return A.ownsAny(ctx) ? '' : 'רק אחראי מערכת יכול לפתוח גירסה. פנו למנהל הכלי.';
    return '';
  }

  /** @param {Object} ctx @param {Object} step runs the step's action (a view switch, or the "my roles" dialog, after which the guide redraws) */
  function runAction(ctx, step, after) {
    const go = step.action === 'editRoles' ? Promise.resolve(ctx.editRoles()).then(after) : ctx.nav(step.action);
    Promise.resolve(go).catch((e) => toast.reportError(step.title, e));
  }

  /**
   * The guide card: header with progress, then the numbered steps. The current step is open (explanation, how-to, action), and so is a reached optional step; done steps fold to one line.
   * @param {Object} ctx @param {Object} model computeSteps result @param {{onChange?:()=>void, primary?:boolean}} [opts] primary=false keeps the current step's button secondary (the dashboard has one primary action)
   * @returns {HTMLElement}
   */
  function card(ctx, model, opts) {
    const o = opts || {};
    const percent = Math.round((model.done / model.total) * 100);
    const stepEl = (s, i) => {
      const current = s.id === model.currentId;
      // an optional step is never "current": it opens once every required step before it is done
      const open = current || (s.optional && !s.done && model.steps.slice(0, i).every((x) => x.optional || x.done));
      const blocked = !open || !s.action ? '' : blockedReason(ctx, s);
      const cls = 'setup-step' + (s.done ? ' is-done' : '') + (current ? ' is-current' : '') + (s.optional ? ' is-optional' : '');
      return h('li', { class: cls, 'aria-current': current ? 'step' : null },
        h('span', { class: 'setup-num', 'aria-hidden': 'true' }, s.done ? C.icon('check') : String(i + 1)),
        h('div', { class: 'setup-body' },
          h('div', { class: 'setup-step-head' }, C.icon(STEP_ICON[s.id] || 'info'), h('span', { class: 'setup-step-title' }, s.title),
            s.optional ? h('span', { class: 'badge' }, 'רשות') : null,
            s.done ? h('span', { class: 'setup-state setup-state-done' }, 'הושלם') : current ? h('span', { class: 'setup-state' }, 'השלב הבא') : null,
            s.detail ? h('span', { class: 'setup-detail' }, s.detail) : null,
            s.done && s.action ? h('button', { type: 'button', class: 'btn btn-ghost setup-open', onClick: () => runAction(ctx, s, o.onChange) }, 'פתיחה') : null),
          open ? h('p', { class: 'setup-text' }, s.text) : null,
          open && s.tips.length ? h('ul', { class: 'setup-tips' }, s.tips.map((t) => h('li', null, t))) : null,
          open && s.action ? h('div', { class: 'setup-actions' },
            h('button', { type: 'button', class: 'btn ' + (current && o.primary !== false ? 'btn-primary' : 'btn-secondary'), disabled: !!blocked,
              onClick: () => Promise.resolve(VT.ui.setupTours.startPart(ctx, s.id)).catch((e) => toast.reportError('הדרכה', e)) }, C.icon('flow'), 'הדרכה צעד אחר צעד'),
            h('button', { type: 'button', class: 'btn btn-ghost', disabled: !!blocked, onClick: () => runAction(ctx, s, o.onChange) }, s.actionLabel),
            blocked ? h('span', { class: 'setup-blocked' }, blocked) : null) : null));
    };
    return h('section', { class: 'card setup-card', 'aria-label': 'הקמת המערכת' },
      h('div', { class: 'setup-head' },
        h('div', { class: 'setup-head-text' },
          h('h3', null, model.complete ? 'המערכת מוכנה' : 'הקמת המערכת'),
          h('p', { class: 'view-subtitle' }, model.complete
            ? 'כל שלבי ההקמה הושלמו. אפשר לחזור לכאן בכל עת מתפריט המשתמש.'
            : 'ממערכת ריקה ועד הגירסה הראשונה. עברו על השלבים לפי הסדר; כל שלב מסומן כשהוא הושלם.')),
        h('div', { class: 'setup-progress' },
          h('span', { class: 'setup-progress-text' }, model.done + ' מתוך ' + model.total + ' חובה' + (model.optionalTotal ? ' · ' + model.optionalTotal + ' רשות' : '')),
          h('span', { class: 'setup-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(model.total), 'aria-valuenow': String(model.done), 'aria-label': 'התקדמות ההקמה' }, h('span', { style: { width: percent + '%' } })))),
      h('ol', { class: 'setup-steps' }, model.steps.map(stepEl)));
  }

  /**
   * Mounts the guide into `slot` (dashboard): reads the folder, and shows the card only while no version exists (a folder already in use never gets it, even with a step left open).
   * @param {HTMLElement} slot @param {Object} ctx @returns {Promise<boolean>} true when the card is shown
   */
  async function mountIfIncomplete(slot, ctx) {
    const facts = await loadFacts(ctx);
    const model = VT.setupSteps.computeSteps(facts);
    if (model.complete || facts.hasVersion) { VT.dom.clear(slot); return false; }
    VT.dom.mount(slot, card(ctx, model, { primary: false, onChange: () => { mountIfIncomplete(slot, ctx).catch((e) => toast.reportError('מדריך ההקמה', e)); } }));
    if (model.done <= 1 && !ctx.readOnly) await VT.ui.setupTours.welcome(ctx); // a fresh folder: offer the guided tour once
    return true;
  }

  /** View renderer for 'setup'. @param {HTMLElement} container @param {Object} ctx @returns {Promise<void>} */
  async function render(container, ctx) {
    const slot = h('div');
    const draw = async () => VT.dom.mount(slot, card(ctx, VT.setupSteps.computeSteps(await loadFacts(ctx)), { onChange: () => { draw().catch((e) => toast.reportError('מדריך ההקמה', e)); } }));
    VT.dom.mount(container,
      h('div', { class: 'view-header' }, VT.ui.controls.crumb([{ label: 'שחרורים', onClick: () => ctx.nav('dashboard') }], 'הקמת המערכת'), h('div', { class: 'view-title' }, h('h2', null, 'הקמת המערכת'), h('p', { class: 'view-subtitle' }, 'מדריך צעד אחר צעד עד הגירסה הראשונה'))),
      slot);
    await draw();
  }

  VT.ui.setupGuide = { loadFacts, card, mountIfIncomplete, render, blockedReason };
  VT.ui.registerView('setup', render);
})(window);
