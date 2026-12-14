// Settings tab (SPEC 5.1/5.4): panels in a grid (systems with their colour dot, tags, system owners, per-system risk rule, roles, parameters) for products (add/rename/hide), the risk rule of each system, tags (add/rename/delete), roles (add/rename/hide/guarded delete), archive-after-days and refresh seconds; saved to config/settings.json via saveFlow.
(function (root) {
  'use strict';
  const h = root.VT.dom.h;
  const S = root.VT.session;
  const SET = root.VT.settings;
  const C = root.VT.ui.controls;
  const modal = root.VT.ui.modal;
  const toast = root.VT.ui.toast;

  const PATH = 'config/settings.json';
  const PRODUCT_ERRORS = { name: 'יש להזין שם', duplicate: 'מערכת בשם הזה כבר קיימת', unknown: 'המערכת לא נמצאה' };
  const TAG_ERRORS = { name: 'יש להזין שם', duplicate: 'תגית בשם הזה כבר קיימת', unknown: 'התגית לא נמצאה' };
  const RISK_ERRORS = { unknown: 'המערכת לא נמצאה', rule: 'כלל סיכון לא תקין' };
  const RISK_DAYS_MESSAGE = 'ימים לשחרור קרוב: מספר שלם בין 0 ל-60';
  const ROLE_ERRORS = { id: 'מזהה תפקיד: אותיות לטיניות קטנות, ספרות וקו תחתון, מתחיל באות', name: 'יש להזין שם', duplicate: 'תפקיד עם המזהה הזה כבר קיים', unknown: 'התפקיד לא נמצא', in_use: 'התפקיד בשימוש ולא ניתן למחוק אותו. אפשר להסתיר אותו במקום (הסתרה).' };

  /** Applies a settings-model result to the session, or shows its error. @returns {boolean} true when applied */
  function applyResult(session, path, result, errors) {
    if (!result.ok) { toast.show('error', errors[result.error] || result.error); return false; }
    session.set(path, result.content);
    return true;
  }

  /**
   * A card with a table of items (name, optional id, hidden badge, actions) and the add form under it.
   * @param {string} title @param {{id:string,name:string,hidden?:boolean}[]} items
   * @param {{readOnly:boolean, showId?:boolean, onRename:function, onToggle:function, onDelete?:function, addForm:Node, hint?:string, dot?:(x:Object)=>Node, wide?:boolean}} o onDelete adds a delete button; hint = a line under the title; dot = a marker before the name; wide = the panel spans the whole grid row
   */
  function listCard(title, items, o) {
    const actions = (x) => h('td', { class: 'settings-actions' }, h('div', { class: 'settings-actions-row' },
      h('button', { type: 'button', class: 'btn btn-small', onClick: () => o.onRename(x) }, 'שינוי שם'),
      o.onToggle ? h('button', { type: 'button', class: 'btn btn-small', onClick: () => o.onToggle(x) }, x.hidden ? 'שחזור' : 'הסתרה') : null,
      o.onDelete ? h('button', { type: 'button', class: 'btn btn-small settings-delete', onClick: () => o.onDelete(x) }, 'מחיקה') : null));
    const rows = items.map((x) => h('tr', { class: x.hidden ? 'is-hidden' : '' },
      h('td', { class: 'settings-name' }, o.dot ? o.dot(x) : null, x.name),
      o.showId ? h('td', { class: 'settings-id' }, h('code', null, x.id)) : null,
      h('td', { class: 'settings-status' }, x.hidden ? h('span', { class: 'badge badge-readonly' }, 'מוסתר') : null),
      o.readOnly ? null : actions(x)));
    const table = h('div', { class: 'table-wrap' }, h('table', { class: 'data settings-table' },
      h('thead', null, h('tr', null,
        h('th', { class: 'settings-name' }, 'שם'), o.showId ? h('th', { class: 'settings-id' }, 'מזהה') : null,
        h('th', { class: 'settings-status' }, 'סטטוס'), o.readOnly ? null : h('th', { class: 'settings-actions' }, 'פעולות'))),
      h('tbody', null, rows)));
    return h('div', { class: 'card settings-panel' + (o.wide ? ' is-wide' : '') }, h('h3', null, title), o.hint ? h('p', { class: 'muted settings-hint' }, o.hint) : null, rows.length ? table : h('p', { class: 'muted' }, 'אין פריטים'), o.readOnly ? null : o.addForm);
  }

  /** View renderer for the 'settings' tab. @param {HTMLElement} container @param {Object} ctx @returns {function():void} cleanup */
  function render(container, ctx) {
    const session = S.createSession(ctx.settings, { actor: ctx.user, now: ctx.now });
    ctx.trackSession(session);
    const readOnly = !!ctx.readOnly;
    const A = root.VT.ui.access;
    const productsReadOnly = readOnly || !A.can(ctx, 'products.manage');
    const settingsReadOnly = readOnly || !A.can(ctx, 'settings.manage');
    const guard = (label, fn) => (arg) => Promise.resolve().then(() => fn(arg)).then(draw).catch((e) => toast.reportError(label, e));
    const settings = () => session.working;

    async function renameProduct(p) {
      const name = await modal.prompt('שינוי שם מערכת', 'שם המערכת', { initial: p.name });
      if (name) applyResult(session, 'products', SET.renameProduct(settings(), p.id, name), PRODUCT_ERRORS);
    }
    async function renameTag(t) {
      const name = await modal.prompt('שינוי שם תגית', 'שם התגית', { initial: t.name });
      if (name) applyResult(session, 'tags', SET.renameTag(settings(), t.id, name), TAG_ERRORS);
    }
    async function deleteTag(t) {
      const ok = await modal.confirm('מחיקת תגית', 'למחוק את התגית "' + t.name + '"?\nהתגית תפסיק להופיע בגירסאות שהשתמשו בה.', { okLabel: 'מחיקה', danger: true });
      if (ok) applyResult(session, 'tags', SET.deleteTag(settings(), t.id), TAG_ERRORS);
    }
    async function renameRole(r) {
      const name = await modal.prompt('שינוי שם תפקיד', 'שם התפקיד', { initial: r.name });
      if (name) applyResult(session, SET.positionsPath(settings()), SET.renameRole(settings(), r.id, name), ROLE_ERRORS);
    }

    /** Loads templates and active versions to count references. @returns {Promise<{templates:Object[], versions:Object[], unreadable:number}>} */
    async function loadReferenceDocs() {
      if (!ctx.store) return { templates: [], versions: [], unreadable: 0 };
      const [t, v] = await Promise.all([ctx.store.loadTemplates(), ctx.store.loadVersions()]);
      const all = t.entries.concat(v.entries);
      return { templates: t.entries.filter((e) => e.state === 'ok').map((e) => e.doc), versions: v.entries.filter((e) => e.state === 'ok').map((e) => e.doc), unreadable: all.filter((e) => e.state !== 'ok').length };
    }

    async function deleteRole(r) {
      const docs = await loadReferenceDocs();
      const usage = SET.roleUsage(r.id, { usersDoc: ctx.usersDoc, templates: docs.templates, versions: docs.versions });
      const blocked = SET.deleteRole(settings(), r.id, usage);
      if (!blocked.ok) {
        if (blocked.error === 'in_use') {
          const parts = [usage.users ? usage.users + ' משתמשים' : '', usage.templates ? usage.templates + ' תבניות' : '', usage.versions ? usage.versions + ' גירסאות פעילות' : ''].filter(Boolean);
          toast.show('error', ROLE_ERRORS.in_use + ' בשימוש אצל: ' + parts.join(', ') + '.');
        } else applyResult(session, SET.positionsPath(settings()), blocked, ROLE_ERRORS);
        return;
      }
      const notes = ['בדקנו משתמשים, תבניות וגירסאות פעילות, ולא נמצא שימוש בתפקיד.'];
      if (docs.unreadable) notes.push('שימו לב: ' + docs.unreadable + ' קבצים לא נקראו ולא נבדקו.');
      const ok = await modal.confirm('מחיקת תפקיד', 'למחוק את התפקיד "' + r.name + '" (' + r.id + ')?\n' + notes.join(' ') +
        '\nהמחיקה היא סופית. גירסאות בארכיון ותבניות מוסתרות לא נבדקו ועדיין עשויות להפנות לתפקיד, ולכן הסתרה בטוחה יותר.' +
        '\nאין להוסיף מחדש תפקיד עם אותו מזהה.', { okLabel: 'מחיקה', danger: true });
      if (ok) applyResult(session, SET.positionsPath(settings()), SET.deleteRole(settings(), r.id, usage), ROLE_ERRORS);
    }

    function productForm() {
      const input = C.text('', () => {}, { placeholder: 'שם מערכת חדשה', 'data-tour': 'product-name' });
      const add = () => { if (applyResult(session, 'products', SET.addProduct(settings(), input.value), PRODUCT_ERRORS)) input.value = ''; };
      return h('div', { class: 'list-row' }, input, h('button', { type: 'button', class: 'btn btn-small', 'data-tour': 'product-add', onClick: guard('הוספת מערכת', add) }, '+ הוספה'));
    }

    function tagForm() {
      const input = C.text('', () => {}, { placeholder: 'שם תגית חדשה' });
      const add = () => { if (applyResult(session, 'tags', SET.addTag(settings(), input.value), TAG_ERRORS)) input.value = ''; };
      return h('div', { class: 'list-row' }, input, h('button', { type: 'button', class: 'btn btn-small', onClick: guard('הוספת תגית', add) }, '+ הוספה'));
    }

    function roleForm() {
      const id = C.text('', () => {}, { placeholder: 'מזהה (למשל team_lead)', class: 'ltr', 'data-tour': 'role-id' });
      const name = C.text('', () => {}, { placeholder: 'שם תפקיד', 'data-tour': 'role-name' });
      const add = () => { if (applyResult(session, SET.positionsPath(settings()), SET.addRole(settings(), id.value.trim(), name.value), ROLE_ERRORS)) { id.value = ''; name.value = ''; } };
      return h('div', { class: 'list-row' }, id, name, h('button', { type: 'button', class: 'btn btn-small', 'data-tour': 'role-add', onClick: guard('הוספת תפקיד', add) }, '+ הוספה'));
    }

    function paramsCard() {
      const params = { archiveAfterDays: SET.getArchiveAfterDays(settings()), refreshSeconds: SET.getRefreshSeconds(settings()) };
      const error = h('p', { class: 'form-error', role: 'alert', hidden: true });
      const MESSAGES = { archiveAfterDays: 'ימים לארכוב: מספר שלם, לפחות 1', refreshSeconds: 'רענון: לפחות ' + SET.MIN_REFRESH_SECONDS + ' שניות' };
      const showError = (key) => { error.textContent = MESSAGES[key]; error.hidden = false; };
      const change = (key) => (n) => {
        const next = Object.assign({}, params, { [key]: n === null ? NaN : n });
        if (SET.validateParams(next).indexOf(key) !== -1) { showError(key); return; }
        error.hidden = true;
        params[key] = n;
        session.set(key, n);
        updateStatus();
      };
      const numberOpts = (key, extra) => Object.assign({ disabled: settingsReadOnly, onInvalid: () => showError(key) }, extra);
      return h('div', { class: 'card form-grid settings-panel' }, h('h3', { style: { gridColumn: '1 / -1' } }, 'פרמטרים'),
        C.row('ארכוב גירסאות released/cancelled אחרי (ימים)', C.numberInput(params.archiveAfterDays, change('archiveAfterDays'), numberOpts('archiveAfterDays', { int: true, min: 1 }))),
        C.row('רענון אוטומטי (שניות)', C.numberInput(params.refreshSeconds, change('refreshSeconds'), numberOpts('refreshSeconds', { min: SET.MIN_REFRESH_SECONDS }))),
        error);
    }

    const status = h('span', { class: 'dirty-marker' });
    let savebar = null;
    function updateStatus() {
      status.textContent = session.isDirty() ? '● שינויים שלא נשמרו' : '';
      if (savebar) savebar.hidden = !session.isDirty();
    }

    async function save() {
      const out = await ctx.save(PATH, session);
      if (out.status === 'saved') ctx.setSettings(session.base);
    }
    const discard = () => { session.accept(session.base); };

    /** "אחראי מערכת": per system the owners (chips with remove) and a picker to add one; edits are owner:<prd>:<usr> elements saved with the rest of the settings. */
    function ownersCard() {
      const users = (ctx.usersDoc && ctx.usersDoc.users) || {};
      const nameOf = (id) => (users[id] ? users[id].name : id);
      const active = Object.keys(users).filter((id) => !users[id].hidden && root.VT.users.statusOf(users[id]) === 'active');
      const rows = SET.activeProducts(settings()).map((p) => {
        const owners = root.VT.versionAccess.ownersOf(settings(), p.id);
        const select = root.VT.ui.userPicker.create(active.filter((id) => owners.indexOf(id) === -1).map((id) => ({ id, label: nameOf(id), hint: root.VT.ui.versionOptions.positionNames({ settings: settings() }, users[id] || {}) })), '', () => {}, { placeholder: 'בחרו משתמש', label: 'אחראי מערכת ' + p.name });
        const set = (id, hidden) => { session.set(SET.ownerPath(p.id, id), SET.ownerContent(hidden)); draw(); };
        return h('tr', null, h('td', null, p.name),
          h('td', null, owners.length ? owners.map((id) => h('span', { class: 'chip chip-primary' }, nameOf(id), productsReadOnly ? null : h('button', { type: 'button', class: 'link-btn', onClick: () => set(id, true) }, 'הסרה'))) : h('span', { class: 'muted' }, 'אין אחראי')),
          productsReadOnly ? null : h('td', null, select, h('button', { type: 'button', class: 'btn btn-small', onClick: () => { if (select.value) set(select.value, false); } }, 'הוספת אחראי')));
      });
      const skipped = root.VT.versionAccess.malformedOwners(settings());
      return h('div', { class: 'card settings-panel is-wide' }, h('h3', null, 'אחראי מערכת'),
        skipped.length ? h('div', { class: 'banner banner-warn', role: 'alert' }, 'ערכי אחראי מערכת פגומים דולגו: ' + skipped.join(', ')) : null,
        h('p', { class: 'muted' }, 'אחראי מערכת פותח גירסאות במערכת ומנהל את כל גירסאותיה. מינוי מוסיף ולא מחליף.'),
        rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'data' }, h('thead', null, h('tr', null, h('th', null, 'מערכת'), h('th', null, 'אחראי מערכת'), productsReadOnly ? null : h('th', null, 'הוספה'))), h('tbody', null, rows))) : h('p', { class: 'muted' }, 'אין מערכות'));
    }

    const sysDot = (p) => h('span', { class: 'sys-dot sys-' + SET.productTone(settings(), p.id), 'aria-hidden': 'true' });

    /** "כלל סיכון לפי מערכת": per active system two checkboxes (blocked field / release soon while not ready) and the "soon" window in days (0-60); the rule is the `riskRule` of the settings.products entry. */
    function riskCard() {
      const error = h('p', { class: 'form-error', role: 'alert', hidden: true });
      const apply = (p, patch) => { error.hidden = true; applyResult(session, 'products', SET.setProductRiskRule(settings(), p.id, Object.assign({}, SET.riskRuleOf(settings(), p.id), patch)), RISK_ERRORS); };
      const rows = SET.activeProducts(settings()).map((p) => {
        const rule = SET.riskRuleOf(settings(), p.id);
        const reject = () => { error.textContent = RISK_DAYS_MESSAGE; error.hidden = false; }; // while typing: only the message; the field goes back to the stored value on blur (below)
        const daysInput = C.numberInput(rule.soonDays, (n) => { if (n === null) { reject(); daysInput.setAttribute('aria-invalid', 'true'); return; } guard('כלל סיכון', () => apply(p, { soonDays: n }))(); },
          { disabled: productsReadOnly, int: true, min: 0, max: 60, onInvalid: reject });
        daysInput.addEventListener('change', () => { if (daysInput.getAttribute('aria-invalid') === 'true') { daysInput.value = String(SET.riskRuleOf(settings(), p.id).soonDays); daysInput.setAttribute('aria-invalid', 'false'); } });
        daysInput.style.width = '6rem';
        return h('tr', { dataset: { product: p.id } },
          h('td', { class: 'settings-name' }, sysDot(p), p.name),
          h('td', null, C.checkbox('שדה חסום', rule.blocked, (on) => guard('כלל סיכון', () => apply(p, { blocked: on }))(), productsReadOnly)),
          h('td', null, C.checkbox('שחרור קרוב כשלא מוכן', rule.soon, (on) => guard('כלל סיכון', () => apply(p, { soon: on }))(), productsReadOnly)),
          h('td', null, daysInput));
      });
      return h('div', { class: 'card settings-panel is-wide' }, h('h3', null, 'כלל סיכון לפי מערכת'),
        h('p', { class: 'muted settings-hint' }, 'גירסה מוצגת "בסיכון" כשיש בה שדה חסום, או כשהשחרור המתוכנן בתוך מספר הימים שנקבע והגירסה עדיין לא במצב "מוכן". "באיחור" ו"מושהה" לא משתנים. ברירת מחדל: שניהם פעילים, 7 ימים.'),
        rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'data settings-table' }, h('thead', null, h('tr', null, h('th', { class: 'settings-name' }, 'מערכת'), h('th', null, 'שדה חסום'), h('th', null, 'שחרור קרוב'), h('th', null, 'ימים לשחרור קרוב'))), h('tbody', null, rows))) : h('p', { class: 'muted' }, 'אין מערכות'),
        error);
    }

    function draw() {
      root.VT.dom.mount(container,
        h('div', { class: 'view-header dash-head' }, h('div', { class: 'view-title' }, h('h2', { class: 'page-title' }, 'הגדרות'), h('p', { class: 'view-subtitle muted' }, 'מערכות, תגיות, תפקידים ופרמטרים. שינוי כאן חל על כל הגירסאות.')), status, h('span', { class: 'topbar-spacer' }),
          productsReadOnly && settingsReadOnly ? h('span', { class: 'badge badge-readonly' }, 'לקריאה בלבד') : null),
        h('div', { class: 'settings-grid' },
          listCard('מערכות', settings().products.list, { readOnly: productsReadOnly, hint: 'לכל מערכת אחראי אחד או יותר שפותחים בה גירסאות.', dot: sysDot, onRename: guard('שינוי שם מערכת', renameProduct), onToggle: guard('הסתרת מערכת', (p) => { applyResult(session, 'products', SET.setProductHidden(settings(), p.id, !p.hidden), PRODUCT_ERRORS); }), addForm: productForm() }),
          listCard('תגיות', SET.tagsOf(settings()), { readOnly: productsReadOnly, hint: 'לסינון ולקיבוץ בדשבורד.', onRename: guard('שינוי שם תגית', renameTag), onDelete: guard('מחיקת תגית', deleteTag), addForm: tagForm() }),
          ownersCard(),
          riskCard(),
          listCard('תפקידים', SET.positionsOf(settings()).list, { readOnly: settingsReadOnly, wide: true, showId: true, onDelete: guard('מחיקת תפקיד', deleteRole), onRename: guard('שינוי שם תפקיד', renameRole), onToggle: guard('הסתרת תפקיד', (r) => { applyResult(session, SET.positionsPath(settings()), SET.setRoleHidden(settings(), r.id, !r.hidden), ROLE_ERRORS); }), addForm: roleForm() }),
          paramsCard()),
        productsReadOnly && settingsReadOnly ? null : (savebar = h('div', { class: 'savebar', hidden: true },
          h('span', { class: 'savebar-text', role: 'status' }, '● שינויים שלא נשמרו'),
          h('button', { type: 'button', class: 'btn btn-ghost', onClick: guard('ביטול שינויים', discard) }, 'בטל שינויים'),
          h('button', Object.assign({ type: 'button', class: 'btn btn-primary', onClick: guard('שמירת הגדרות', save) }, root.VT.ui.shortcuts.saveAttrs()), 'שמירה'))));
      updateStatus();
    }
    draw();
    return () => ctx.untrackSession(session);
  }

  const VT = (root.VT = root.VT || {});
  VT.ui = VT.ui || {};
  VT.ui.settings = { render };
  VT.ui.registerView('settings', render);
})(window);
