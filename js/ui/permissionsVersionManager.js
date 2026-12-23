// Permissions screen, "מנהל גירסה" tab (SPEC 5.2ב): a checklist of the seven version objects a version manager holds on the versions they manage (settings.versionManagerGrants); editable with permissions.manage, else a read-only list.
(function (root) {
  'use strict';
  const VT = root.VT;
  const h = VT.dom.h;
  const PERM = VT.permissions;
  const MG = VT.managerGrants;
  const C = VT.ui.controls;
  const K = VT.ui.permissionsKit;

  const PATH = 'versionManagerGrants';

  /** @param {Object} env permissions screen environment (ctx, settingsSession|null, nodes, redraw) @returns {boolean} the list may be edited: permissions.manage, an editable tool, and a settings file that was read for writing */
  function editable(env) {
    return !!env.settingsSession && !env.ctx.readOnly && VT.ui.access.can(env.ctx, 'permissions.manage');
  }

  /** @param {Object} env @returns {string[]} the grants as the working settings document holds them (allowed ids only) */
  function current(env) {
    return MG.grantsOf(env.settingsSession ? env.settingsSession.working : env.ctx.settings);
  }

  /**
   * @param {Object} env permissions screen environment (ctx, settingsSession (null when config/settings.json cannot be edited), nodes, redraw)
   * @returns {HTMLElement} the tab content: explanation, then one row per grantable object (checkbox with the catalog label and description), or the granted ones as plain data when read-only
   */
  function managerPanel(env) {
    const on = current(env);
    const can = editable(env);
    const intro = h('p', { class: 'muted' }, 'מנהל גירסה מנהל כברירת מחדל את הצוות ואת רשימת המנהלים של הגירסה, ומושך שדות חדשים מהתבנית. סמנו מה עוד הוא רשאי לעשות בגירסה שהוא מנהל שלה. ההגדרה גלובלית: היא חלה על כל הגירסאות ועל כל המערכות, ורק בגירסאות שבהן הוא ברשימת המנהלים.');
    const limits = h('p', { class: 'muted' }, 'ההענקה אינה כוללת מילוי שדות, אישורים והצבעות: אלה נשארים בידי המשובצים לתפקיד. אחראי מערכת ומי שמחזיק "גישה לכל המערכות והגירסאות" אינם מושפעים.');
    const objects = MG.ALLOWED.map((id) => PERM.CATALOG_BY_ID[id]);
    const set = (next) => { env.settingsSession.set(PATH, MG.content(next)); env.redraw(); };
    const rows = can
      ? objects.map((o) => {
        const box = C.checkbox(o.label, on.indexOf(o.id) !== -1, (checked) => set(checked ? on.concat([o.id]) : on.filter((x) => x !== o.id)));
        box.children[0].dataset.object = o.id;
        K.focusKey(env, 'vmg:' + o.id, box.children[0]);
        return h('div', { class: 'obj-row' }, box, h('div', { class: 'muted obj-desc' }, o.description), h('code', { class: 'obj-id' }, o.id));
      })
      : on.length ? objects.filter((o) => on.indexOf(o.id) !== -1).map((o) => h('div', { class: 'obj-row', dataset: { object: o.id } }, h('strong', null, o.label), h('div', { class: 'muted obj-desc' }, o.description), h('code', { class: 'obj-id' }, o.id)))
        : [h('p', { class: 'muted obj-empty' }, 'לא הוענקו הרשאות נוספות: מנהל גירסה מנהל את הצוות והמנהלים ומושך שדות חדשים מהתבנית.')];
    const bulk = can ? K.focusKey(env, 'vmg:bulk', h('button', { type: 'button', class: 'link-btn', onClick: () => set(on.length === objects.length ? [] : MG.ALLOWED.slice()) }, on.length === objects.length ? 'ניקוי הכול' : 'בחירת הכול')) : null;
    const unreadable = env.settingsSession ? null : h('p', { class: 'banner banner-readonly' }, 'קובץ ההגדרות לא נקרא לעריכה (פגום, או נכתב בגירסה חדשה יותר), ולכן ההרשאות מוצגות לקריאה בלבד.');
    return h('div', { class: 'card perm-version-manager' }, h('h3', null, 'מנהל גירסה'), intro, limits, unreadable,
      h('div', { class: 'obj-group' },
        h('div', { class: 'obj-group-head' }, h('h4', null, 'הרשאות נוספות למנהל גירסה'), h('span', { class: 'obj-group-count' }, on.length + '/' + objects.length), bulk),
        rows));
  }

  VT.ui.permissionsVersionManager = { managerPanel, editable };
})(window);
